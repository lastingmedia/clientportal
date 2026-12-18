# Durable storage plan

Status: **decided and implemented for files (S3 driver) and database durability (verified backups, restore,
optional Litestream); Postgres is a documented migration plan, deliberately not built yet.**

## 1. Where state lives today

| State | Where | Durability story |
|---|---|---|
| Application data: assets, versions, comments, shares, reviewers, notifications, sessions, rate limits, leases | SQLite file `$DATA_DIR/review.db` (WAL mode) | volume + daily verified backup (+ optional Litestream) |
| Uploaded files and thumbnails | `STORAGE=local`: `$DATA_DIR/uploads`; `STORAGE=s3`: a bucket | local: same volume; S3: bucket versioning |
| Secrets for signed unsubscribe links | `secrets` table in the same database | restored with the database |

All file access goes through one interface (`lib/storage.ts`: `put / get / remove / ping`), used from 6 call
sites. Changing where files live is configuration. The database is *not* behind an interface yet: it is called
synchronously from **22 files / 86 query sites / 110 `.get/.all/.run` calls**.

## 2. Options considered

| | A. SQLite on a volume (+ backups, optional Litestream) | B. Managed SQLite (Turso / libSQL) | C. Postgres |
|---|---|---|---|
| Works with the current code | **yes, unchanged** | no: async client, remote latency per query | no: async + dialect work |
| Multiple hosts | no | yes | yes |
| Several processes, one host | yes (tested) | n/a | yes |
| Ops burden | lowest | low (vendor) | medium (or a managed service) |
| Recovery point | backup interval; seconds with Litestream | vendor | seconds–minutes (PITR on managed) |
| Cost to adopt now | 0 | a data-layer rewrite | a data-layer rewrite + a migration |

**Decision: A now.** The original storage decision was based on the review module for a team: tens of users, thousands of assets, writes measured in
a handful per second at the very most. SQLite in WAL mode handled ~900 API writes during online backups with a
9 ms worst case. The expensive move (B or C) buys *multi-host scaling*, which nothing here needs yet, and costs a
rewrite that can't be verified without the target database.

Because the multi-process problems (rate limiting, the digest worker, double-sends) are **already solved in
the shared database**, "more than one process" no longer forces the move.

## 3. Triggers: when to move to Postgres

Move when **any** of these becomes true; they are all about *hosts*, not users:

1. You need **more than one machine** serving the app (high availability across hosts, autoscaling).
2. You need a **recovery point under a minute without running Litestream**, or point-in-time recovery from a vendor.
3. Sustained write load causes `SQLITE_BUSY` errors despite the 5 s busy timeout (watch the logs; none seen in testing).
4. You are on a platform with an **ephemeral filesystem** and don't want to manage a volume (e.g. many PaaS).
5. Compliance asks for database-level audit, encryption or access controls SQLite can't provide.

## 4. File storage: done

- `STORAGE=s3` works with AWS S3 and S3-compatible stores (`S3_ENDPOINT`, `S3_FORCE_PATH_STYLE`).
- `npm run storage:migrate`: dry-run, copy **and read-back verify**, idempotent, never deletes.
- Outage behaviour: clean 503, no orphan rows (the object is written before any row refers to it), health goes red.
- Replacement deletes the old thumbnail object; a failed delete leaves a harmless orphan, never a dangling pointer.
- Tested against an S3-protocol server with the real AWS SDK (34 checks). **Not** tested against AWS/R2 itself.

Recommended bucket setup: private, public access blocked, versioning on, default encryption, lifecycle expiry of
non-current versions after ~30 days, least-privilege IAM (see `docs/DEPLOY.md`).

## 5. Database durability on SQLite: done

- `npm run backup`: online backup API (consistent snapshot while writing), verified before it is trusted, pruned, gzip optional.
- `npm run restore`: verifies first, refuses damaged files, refuses while an instance runs, keeps the old database.
- Litestream example for continuous replication to S3.
- Graceful shutdown checkpoints the WAL; WAL-mode pragmas (`busy_timeout`, `synchronous=NORMAL`) are set explicitly.

## 6. Postgres migration plan (not implemented)

I can't run Postgres on the development machine, and a data-layer rewrite I can't test would be a liability, so this is
a plan with the work scoped from the actual code rather than a branch of untested code.

### 6.1 Inventory (measured)

- 22 files, 86 `prepare()` sites, 110 `.get/.all/.run` calls. Heaviest: `lib/notify.ts` (19), `lib/auth.ts` (6),
  `app/api/assets/route.ts` (6), `lib/assets.ts` (5), `app/api/shares/route.ts` (5), `app/api/shares/[id]/route.ts` (5).
- SQLite-specific constructs to translate:

| Construct | Count | Postgres equivalent |
|---|---|---|
| `rowid` used as a stable tiebreaker in `ORDER BY` | 7 | add an identity column (`bigint generated always as identity`) to `assets`, `comments`, `versions`, or order by `(created_at, id)` |
| `DEFAULT (datetime('now'))` text timestamps | 5 | `timestamptz DEFAULT now()` (and convert existing text) |
| `INSERT OR IGNORE` | 3 | `INSERT … ON CONFLICT DO NOTHING` |
| `ON CONFLICT … DO UPDATE` (already portable) | 2 | works as is (check `WHERE` placement in the lease upsert) |
| `COLLATE NOCASE` name sort | 1 | `citext` column, or `ORDER BY lower(name)` |
| `LIKE ? ESCAPE '\'` search | 1 | portable; consider `ILIKE` (case-insensitive) instead of lowercasing |
| `db.transaction(...).immediate()` | 2 | `BEGIN` + `SELECT … FOR UPDATE` / an advisory lock |
| `pragma(...)` | 5 | remove (WAL, busy timeout, foreign keys are server concerns) |
| `AUTOINCREMENT` (notifications id) | 1 | `bigserial` / identity |
| `?` placeholders | all | `$1, $2, …` |
| Integer booleans (`enabled`, `completed`) and epoch-millisecond integers | many | keep as `boolean` / `bigint`; the TypeScript types change |

### 6.2 Steps

1. **Introduce an async data-access seam first, on SQLite.** Create `lib/repo/*.ts` (assets, comments, shares,
   notifications, auth, limits, leases) exposing async functions; move every `prepare()` behind them. Run the
   existing suites after each module. This is the bulk of the work and is **independently valuable and fully testable today**.
2. **Make the SQL portable** where cheap (explicit `ORDER BY (created_at, id)`, `ON CONFLICT DO NOTHING`), keeping SQLite green.
3. **Add a Postgres implementation of the seam** (`pg` or `postgres.js`), schema as a migration file, behind `DATABASE_URL`.
4. **Replace the coordination primitives with Postgres-native ones**, which are better than the SQLite versions:
   - leases → `pg_try_advisory_lock` (released automatically when the connection dies);
   - notification claims → `SELECT … FOR UPDATE SKIP LOCKED`;
   - rate limits → a table (as now), or Redis if you already run it.
5. **Data move**: a script that reads SQLite and bulk-inserts into Postgres in dependency order, converting timestamps and
   booleans, then verifies row counts and a checksum per table. Run it against a *copy*, rehearse, then cut over during a
   short read-only window (stop app → final backup → migrate → switch `DATABASE_URL` → start).
6. **Re-run every suite** against Postgres (they are black-box HTTP tests: thumbnails 50, listing 59, pagination 34,
   multi-process 21, SMTP end-to-end 32, S3 34, backups 24, standalone 20).
7. Replace the file-based backup with managed PITR (or `pg_dump` + WAL archiving); keep `npm run backup` for the SQLite path.

### 6.3 Effort and risk

- Step 1 is the large one: roughly 86 call sites to move behind async functions, mechanical but wide. Plan on a few
  focused days, with the existing suites as the safety net.
- Highest-risk spots: the digest claim logic (`lib/notify.ts`), the listing query (`lib/assets.ts`) and its
  ordering/pagination, and the lease. Each has dedicated tests to port.
- Data migration risk is low if rehearsed on a copy with per-table checksums.

### 6.4 What changes for users

Nothing visible. Sessions can be invalidated at cutover (everyone signs in again by email link) if you'd rather not migrate that table.

## 7. Operational checklist for the chosen setup

- [ ] `npm run mail:test -- you@…` passes against your real provider
- [ ] Backups run daily and are **copied off the host**; the newest is < 25 h old
- [ ] You have done one **restore drill** on a copy
- [ ] Bucket (if used) is private, versioned and encrypted; IAM is least-privilege
- [ ] Alerts on `level:"error"` logs and on `/api/health` returning 503
- [ ] You know the Postgres triggers in section 3 and someone owns watching them
