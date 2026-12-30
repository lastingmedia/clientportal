import Database from "better-sqlite3";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

// DATA_DIR is the persistent volume (database, and uploads unless STORAGE=s3).
export const dataDir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(process.cwd(), "data");

const g = globalThis as unknown as { __db?: Database.Database };

function open() {
  fs.mkdirSync(dataDir, { recursive: true });
  const db = new Database(path.join(dataDir, "review.db"));
  db.pragma("journal_mode = WAL");
  db.pragma("busy_timeout = 5000"); // wait for another process's write lock instead of failing
  db.pragma("synchronous = NORMAL"); // safe with WAL; far fewer fsyncs
  db.pragma("foreign_keys = ON");
  db.exec(`
    CREATE TABLE IF NOT EXISTS assets (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'needs_review',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS versions (
      id TEXT PRIMARY KEY,
      asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
      number INTEGER NOT NULL,
      file_name TEXT NOT NULL,
      mime TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (asset_id, number)
    );
    CREATE TABLE IF NOT EXISTS comments (
      id TEXT PRIMARY KEY,
      version_id TEXT NOT NULL REFERENCES versions(id) ON DELETE CASCADE,
      parent_id TEXT REFERENCES comments(id) ON DELETE CASCADE,
      author TEXT NOT NULL,
      text TEXT NOT NULL,
      -- anchor in normalized 0..1 image coordinates; w/h set only for rectangles
      x REAL, y REAL, w REAL, h REAL,
      completed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS comments_version ON comments(version_id);
    CREATE TABLE IF NOT EXISTS login_tokens (
      token_hash TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      used_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS shares (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      expires_at INTEGER,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS share_assets (
      share_id TEXT NOT NULL REFERENCES shares(id) ON DELETE CASCADE,
      asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
      PRIMARY KEY (share_id, asset_id)
    );
    CREATE TABLE IF NOT EXISTS share_reviewers (
      share_id TEXT NOT NULL REFERENCES shares(id) ON DELETE CASCADE,
      email TEXT NOT NULL,
      PRIMARY KEY (share_id, email)
    );
    CREATE INDEX IF NOT EXISTS share_reviewers_email ON share_reviewers(email);
    CREATE TABLE IF NOT EXISTS secrets (
      name TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS notification_prefs (
      email TEXT PRIMARY KEY,
      frequency TEXT NOT NULL
    );
    -- One row per (event, recipient). sent_at is set when handled; outcome says how.
    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recipient TEXT NOT NULL,
      asset_id TEXT REFERENCES assets(id) ON DELETE CASCADE,        -- null for project-level events
      project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,    -- set for project-level events
      type TEXT NOT NULL,            -- comment | reply | status | resolved | reopened | version | project_status
      actor TEXT NOT NULL,
      comment_id TEXT,
      snippet TEXT,
      detail TEXT,
      created_at INTEGER NOT NULL,
      sent_at INTEGER,
      outcome TEXT,                  -- sent | discarded | failed
      attempts INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS notifications_pending ON notifications(recipient) WHERE sent_at IS NULL;
    -- coordination between processes that share this database file
    CREATE TABLE IF NOT EXISTS leases (
      name TEXT PRIMARY KEY,
      holder TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS rate_limits (
      key TEXT NOT NULL,
      ts INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS rate_limits_key ON rate_limits(key, ts);
    -- projects > folders > assets (the Frame.io-style hierarchy)
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      archived INTEGER NOT NULL DEFAULT 0,
      is_default INTEGER NOT NULL DEFAULT 0,   -- the catch-all "Unsorted" project
      cover_asset_id TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS folders (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      parent_id TEXT REFERENCES folders(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      created_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS folders_project ON folders(project_id, parent_id);
  `);
  // additive migrations for databases created before PDF support
  db.exec("CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
  // accounts: team members and clients sign in with email + password
  const hadUsers = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'users'").get();
  db.exec(`CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT,
    role TEXT NOT NULL,              -- admin | team | client
    password_hash TEXT,              -- null until they accept their invitation
    active INTEGER NOT NULL DEFAULT 1,
    created_by TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_login INTEGER
  )`);
  const has = (table: string, col: string) => (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === col);
  if (!has("comments", "page")) db.exec("ALTER TABLE comments ADD COLUMN page INTEGER");
  if (!has("login_tokens", "purpose")) db.exec("ALTER TABLE login_tokens ADD COLUMN purpose TEXT NOT NULL DEFAULT 'reset'");
  if (!hadUsers) {
    // people who were already invited to review become client accounts (they set a password via "Forgot password")
    const owners = (process.env.OWNER_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
    const ins = db.prepare("INSERT OR IGNORE INTO users (id, email, role) VALUES (?, ?, 'client')");
    for (const r of db.prepare("SELECT DISTINCT email FROM share_reviewers").all() as { email: string }[]) if (!owners.includes(r.email)) ins.run(crypto.randomUUID(), r.email);
  }
  if (!has("shares", "scope_type")) { db.exec("ALTER TABLE shares ADD COLUMN scope_type TEXT"); db.exec("ALTER TABLE shares ADD COLUMN scope_id TEXT"); }
  db.exec(`CREATE TABLE IF NOT EXISTS comment_mentions (
    comment_id TEXT NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    label TEXT NOT NULL,
    PRIMARY KEY (comment_id, email)
  )`);
  if (!has("users", "avatar")) db.exec("ALTER TABLE users ADD COLUMN avatar TEXT");
  if (!has("comments", "internal")) db.exec("ALTER TABLE comments ADD COLUMN internal INTEGER NOT NULL DEFAULT 0");
  if (!has("assets", "approval_from")) {
    db.exec("ALTER TABLE assets ADD COLUMN approval_from TEXT");
    db.exec("ALTER TABLE assets ADD COLUMN approval_by TEXT");
    db.exec("ALTER TABLE assets ADD COLUMN approval_at INTEGER");
  }
  db.exec(`CREATE TABLE IF NOT EXISTS status_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
    version INTEGER,
    from_status TEXT,
    to_status TEXT NOT NULL,
    actor TEXT NOT NULL,            -- an email, or 'system' when a new version reset the status
    created_at INTEGER NOT NULL
  ); CREATE INDEX IF NOT EXISTS status_history_asset ON status_history(asset_id, created_at);`);
  if (!has("shares", "allow_download")) {
    db.exec("ALTER TABLE shares ADD COLUMN allow_download INTEGER NOT NULL DEFAULT 1");
    db.exec("ALTER TABLE shares ADD COLUMN watermark INTEGER NOT NULL DEFAULT 0");
  }
  if (!has("comments", "shape")) { db.exec("ALTER TABLE comments ADD COLUMN shape TEXT"); db.exec("ALTER TABLE comments ADD COLUMN path TEXT"); }
  if (!has("comments", "edited_at")) db.exec("ALTER TABLE comments ADD COLUMN edited_at INTEGER");
  // Reports: each client signs in with their own Google account. One grant (tokens, never returned) covers their YouTube;
  // the targets are the property and channel they chose; the cache keeps the last figures for a few hours.
  db.exec(`CREATE TABLE IF NOT EXISTS report_grants (client_id TEXT PRIMARY KEY REFERENCES clients(id) ON DELETE CASCADE, tokens TEXT NOT NULL, connected_at INTEGER NOT NULL)`);
  db.exec(`CREATE TABLE IF NOT EXISTS report_targets (client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE, provider TEXT NOT NULL, target_id TEXT NOT NULL, target_name TEXT NOT NULL, PRIMARY KEY (client_id, provider))`);
  // Vista Social: which Vista profiles belong to which client, and one weekly snapshot of their figures per client (pushed in by the weekly import)
  db.exec(`CREATE TABLE IF NOT EXISTS vista_profiles (profile_id INTEGER PRIMARY KEY, client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE)`);
  db.exec(`CREATE TABLE IF NOT EXISTS vista_snapshots (id INTEGER PRIMARY KEY AUTOINCREMENT, client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE, week_start TEXT NOT NULL, week_end TEXT NOT NULL, taken_at INTEGER NOT NULL, profiles TEXT NOT NULL, UNIQUE (client_id, week_end))`);
  db.exec(`CREATE TABLE IF NOT EXISTS report_oauth_state (state TEXT PRIMARY KEY, client_id TEXT NOT NULL, user_email TEXT NOT NULL, created_at INTEGER NOT NULL)`);
  db.exec(`CREATE TABLE IF NOT EXISTS report_cache (client_id TEXT PRIMARY KEY REFERENCES clients(id) ON DELETE CASCADE, payload TEXT NOT NULL, fetched_at INTEGER NOT NULL)`);
  db.exec("CREATE TABLE IF NOT EXISTS asset_seen (email TEXT NOT NULL, asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE, seen_at INTEGER NOT NULL, PRIMARY KEY (email, asset_id))");
  // messages a client sends the team from their home page (the team is also emailed)
  db.exec("CREATE TABLE IF NOT EXISTS client_messages (id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE, author_email TEXT NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL)");
  if (!has("users", "totp_secret")) {
    db.exec("ALTER TABLE users ADD COLUMN totp_secret TEXT");          // encrypted; set while setting up, active once totp_enabled = 1
    db.exec("ALTER TABLE users ADD COLUMN totp_enabled INTEGER NOT NULL DEFAULT 0");
    db.exec("ALTER TABLE users ADD COLUMN totp_last INTEGER");         // the last 30-second step accepted, so a code can't be replayed
    db.exec("ALTER TABLE users ADD COLUMN backup_codes TEXT");         // JSON array of sha256 hashes
  }
  // clients: the layer above projects. People who belong to a client see all of its projects.
  const hadClients = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'clients'").get();
  db.exec(`CREATE TABLE IF NOT EXISTS clients (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    internal INTEGER NOT NULL DEFAULT 0,   -- the team's own work: never shared with outside people
    archived INTEGER NOT NULL DEFAULT 0,
    notes TEXT,
    created_by TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at INTEGER NOT NULL DEFAULT 0
  );
  CREATE UNIQUE INDEX IF NOT EXISTS clients_name ON clients(lower(name));
  CREATE TABLE IF NOT EXISTS client_members (
    client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    PRIMARY KEY (client_id, email)
  );
  CREATE INDEX IF NOT EXISTS client_members_email ON client_members(email);`);
  // services: which modules (review, booking, ...) are switched on for each client. Clients that existed before this
  // table get "review", the only module there was, so nobody loses anything on upgrade.
  const hadServices = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'client_services'").get();
  db.exec(`CREATE TABLE IF NOT EXISTS client_services (
    client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    service TEXT NOT NULL,
    enabled_at INTEGER NOT NULL,
    PRIMARY KEY (client_id, service)
  )`);
  if (!hadServices) db.prepare("INSERT OR IGNORE INTO client_services (client_id, service, enabled_at) SELECT id, 'review', ? FROM clients WHERE internal = 0").run(Date.now());
  // onboarding: one row per client and checklist step (the steps themselves are defined in lib/onboarding.ts)
  db.exec(`CREATE TABLE IF NOT EXISTS onboarding_steps (
    client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    step_key TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',   -- pending | done
    answers TEXT,                              -- JSON of the client's answers
    completed_at INTEGER,
    completed_by TEXT,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (client_id, step_key)
  )`);
  // project dashboard: a stage and dates on each project, a deliverables checklist and short status notes from the team
  if (!has("projects", "stage")) {
    db.exec("ALTER TABLE projects ADD COLUMN stage TEXT NOT NULL DEFAULT 'planning'");  // planning | in_production | in_review | delivered
    db.exec("ALTER TABLE projects ADD COLUMN start_date TEXT");                          // YYYY-MM-DD
    db.exec("ALTER TABLE projects ADD COLUMN due_date TEXT");
  }
  db.exec(`CREATE TABLE IF NOT EXISTS deliverables (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    due_date TEXT,
    status TEXT NOT NULL DEFAULT 'todo',        -- todo | in_progress | ready | approved
    position INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS deliverables_project ON deliverables(project_id, position);
  CREATE TABLE IF NOT EXISTS project_updates (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    created_by TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS project_updates_project ON project_updates(project_id, created_at);`);
  // studio booking (ported from the WordPress plugin). Times are naive studio wall-clock strings, "YYYY-MM-DD HH:mm:ss".
  db.exec(`CREATE TABLE IF NOT EXISTS studio_rooms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    code TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    hourly_rate_cents INTEGER NOT NULL DEFAULT 0,
    half_day_rate_cents INTEGER NOT NULL DEFAULT 0,
    full_day_rate_cents INTEGER NOT NULL DEFAULT 0,
    deposit_percent INTEGER NOT NULL DEFAULT 100,
    min_notice_hours INTEGER NOT NULL DEFAULT 12,
    session_increment_minutes INTEGER NOT NULL DEFAULT 60,
    public_bookable INTEGER NOT NULL DEFAULT 0,
    google_calendar_id TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS studio_availability_rules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id INTEGER NOT NULL REFERENCES studio_rooms(id) ON DELETE CASCADE,
    day_of_week INTEGER NOT NULL,           -- 0 = Sunday
    start_time TEXT NOT NULL,               -- HH:MM
    end_time TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1
  );
  CREATE INDEX IF NOT EXISTS studio_rules_room_day ON studio_availability_rules(room_id, day_of_week);
  CREATE TABLE IF NOT EXISTS studio_blackouts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id INTEGER REFERENCES studio_rooms(id) ON DELETE CASCADE,   -- null = every room
    start_at TEXT NOT NULL,
    end_at TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT ''
  );
  -- NOT USED: this app has no engineers any more. The table (and engineer_id on bookings) stays so existing data is never deleted.
  CREATE TABLE IF NOT EXISTS studio_engineers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL DEFAULT '',
    calendar_id TEXT NOT NULL DEFAULT '',
    room_ids TEXT NOT NULL DEFAULT '',      -- comma-separated room ids; empty = every room
    priority INTEGER NOT NULL DEFAULT 100,  -- lower is assigned first
    active INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS studio_bookings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id INTEGER NOT NULL REFERENCES studio_rooms(id),
    status TEXT NOT NULL,                   -- pending (holding, unpaid) | confirmed | cancelled | abandoned
    booking_type TEXT NOT NULL DEFAULT 'public',   -- public | walkin
    start_at TEXT NOT NULL,
    end_at TEXT NOT NULL,
    engineer_id INTEGER REFERENCES studio_engineers(id) ON DELETE SET NULL,
    client_id TEXT REFERENCES clients(id) ON DELETE SET NULL,
    client_name TEXT NOT NULL,
    client_email TEXT NOT NULL,
    client_phone TEXT NOT NULL DEFAULT '',
    show_title TEXT NOT NULL DEFAULT '',
    show_description TEXT NOT NULL DEFAULT '',
    attendee_count INTEGER NOT NULL DEFAULT 1,
    notes TEXT NOT NULL DEFAULT '',
    amount_due_cents INTEGER NOT NULL DEFAULT 0,
    deposit_cents INTEGER NOT NULL DEFAULT 0,
    hold_expires_at TEXT,
    manage_token TEXT NOT NULL UNIQUE,
    balance_charge_status TEXT NOT NULL DEFAULT 'not_applicable',
    created_by TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS studio_bookings_room_time ON studio_bookings(room_id, start_at, status);
  CREATE INDEX IF NOT EXISTS studio_bookings_engineer_time ON studio_bookings(engineer_id, start_at);
  CREATE TABLE IF NOT EXISTS studio_event_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    booking_id INTEGER,
    event TEXT NOT NULL,
    detail TEXT,
    actor TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS studio_event_log_booking ON studio_event_log(booking_id);`);
  // payments (phase 2). The ledger has one row per Stripe PaymentIntent; the booking keeps the customer and card for later off-session charges.
  db.exec(`CREATE TABLE IF NOT EXISTS studio_charges (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    booking_id INTEGER NOT NULL REFERENCES studio_bookings(id) ON DELETE CASCADE,
    charge_type TEXT NOT NULL,                 -- deposit | full | balance | overage | addon | custom
    dedupe_key TEXT NOT NULL UNIQUE,           -- the same logical charge can never be created twice
    line_items TEXT,                           -- JSON
    amount_cents INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending',    -- pending | processing | succeeded | failed | cancelled
    stripe_payment_intent_id TEXT,
    failure_code TEXT NOT NULL DEFAULT '',
    failure_message TEXT NOT NULL DEFAULT '',
    attempts INTEGER NOT NULL DEFAULT 0,
    payment_link_id TEXT,
    payment_link_url TEXT,
    failed_at INTEGER,
    reminders_sent INTEGER NOT NULL DEFAULT 0,
    next_reminder_at INTEGER,
    escalated_at INTEGER,
    paid_at INTEGER,
    paid_via TEXT NOT NULL DEFAULT '',         -- checkout | card_on_file | payment_link
    refunded_cents INTEGER NOT NULL DEFAULT 0,
    created_by TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS studio_charges_booking ON studio_charges(booking_id);
  CREATE INDEX IF NOT EXISTS studio_charges_pi ON studio_charges(stripe_payment_intent_id);
  CREATE INDEX IF NOT EXISTS studio_charges_status ON studio_charges(status, next_reminder_at);`);
  for (const [col, ddl] of [
    ["stripe_customer_id", "TEXT"], ["stripe_payment_intent_id", "TEXT"], ["stripe_payment_method_id", "TEXT"],
    ["balance_due_at", "TEXT"],                                   // studio wall-clock time the remaining balance is charged
    ["payment_flag", "TEXT NOT NULL DEFAULT ''"],                 // balance_unpaid | charge_unpaid
    ["consent_at", "INTEGER"], ["consent_ip", "TEXT NOT NULL DEFAULT ''"], ["consent_version", "TEXT NOT NULL DEFAULT ''"],
    ["stripe_livemode", "INTEGER"],                                // 1 live, 0 test, null until first Stripe call (see stripe.pinnedMode)
  ] as const) if (!has("studio_bookings", col)) db.exec(`ALTER TABLE studio_bookings ADD COLUMN ${col} ${ddl}`);
  db.exec("CREATE INDEX IF NOT EXISTS studio_bookings_balance ON studio_bookings(balance_charge_status, balance_due_at)");
  // google calendar (phase 3): where a booking's event lives, whether it still needs syncing, and the engineer-calendar conflict flag
  for (const [col, ddl] of [["google_event_id", "TEXT"], ["google_calendar_id", "TEXT"], ["google_dirty", "INTEGER NOT NULL DEFAULT 0"], ["google_claim_at", "INTEGER"], ["engineer_conflict_at", "INTEGER"], ["reminder_5d_sent_at", "INTEGER"], ["reminder_sent_at", "INTEGER"], ["reminder_morning_sent_at", "INTEGER"]] as const)
    if (!has("studio_bookings", col)) db.exec(`ALTER TABLE studio_bookings ADD COLUMN ${col} ${ddl}`);
  // details that came over from the WordPress plugin and have no screen of their own yet; shown read-only to the team
  for (const [col, ddl] of [["studio_look", "TEXT NOT NULL DEFAULT ''"], ["shoot_type", "TEXT NOT NULL DEFAULT ''"], ["deliverables", "TEXT NOT NULL DEFAULT ''"], ["legacy", "TEXT"]] as const)
    if (!has("studio_bookings", col)) db.exec(`ALTER TABLE studio_bookings ADD COLUMN ${col} ${ddl}`);
  db.exec(`CREATE TABLE IF NOT EXISTS studio_busy_cache (
    calendar_id TEXT PRIMARY KEY,
    busy TEXT,                      -- JSON of the last good answer from Google, or null if there has never been one
    good_at INTEGER,                -- when that answer was fetched
    error TEXT,                     -- why the latest lookup failed, if it did
    fetched_at INTEGER NOT NULL     -- last attempt; 0 = stale, fetch again
  );
  CREATE TABLE IF NOT EXISTS studio_oauth_state (
    state TEXT PRIMARY KEY,
    user_email TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );`);
  // close-out (phase 2b): the add-on catalog, and previews held server-side so "Charge card" can only charge exactly what was previewed
  db.exec(`CREATE TABLE IF NOT EXISTS studio_addons (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    price_cents INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS studio_closeout_previews (
    token TEXT PRIMARY KEY,
    booking_id INTEGER NOT NULL REFERENCES studio_bookings(id) ON DELETE CASCADE,
    user_email TEXT NOT NULL,
    built TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );`);
  // development only: emails that would have been sent are kept here so they can be read at /dev/mail instead of in the server's terminal
  db.exec(`CREATE TABLE IF NOT EXISTS dev_mail (id INTEGER PRIMARY KEY AUTOINCREMENT, to_addr TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL, extra TEXT, created_at INTEGER NOT NULL)`);
  if (!has("users", "phone")) db.exec("ALTER TABLE users ADD COLUMN phone TEXT"); // optional contact number, used to pre-fill the booking form
  // Chrome alerts: each team member's browser subscription (the keys are generated once, and kept with the other secrets)
  db.exec(`CREATE TABLE IF NOT EXISTS push_subscriptions (endpoint TEXT PRIMARY KEY, email TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_at INTEGER NOT NULL)`);
  if (!has("client_messages", "from_team")) {
    db.exec("ALTER TABLE client_messages ADD COLUMN from_team INTEGER NOT NULL DEFAULT 0"); // 1 when the team wrote it
    db.exec("ALTER TABLE client_messages ADD COLUMN seen_by_team INTEGER NOT NULL DEFAULT 0");
    db.exec("ALTER TABLE client_messages ADD COLUMN seen_by_client INTEGER NOT NULL DEFAULT 0");
  }
  if (!has("clients", "showcase")) db.exec("ALTER TABLE clients ADD COLUMN showcase TEXT");
  if (!has("clients", "shows")) db.exec("ALTER TABLE clients ADD COLUMN shows TEXT"); // the shows this client records with us, as a JSON list of titles // the services we give this client, as a JSON list of keys from lib/clients.ts SHOWCASE
  if (!has("users", "home_seen_at")) db.exec("ALTER TABLE users ADD COLUMN home_seen_at INTEGER"); // when the person last opened their home page, for "since your last visit"
  if (!has("users", "tour_done_at")) db.exec("ALTER TABLE users ADD COLUMN tour_done_at INTEGER"); // when the first-visit tour was finished or exited
  // marketing consent: opt-in only, recorded with when and where it was given
  if (!has("users", "marketing_opt_in")) {
    db.exec("ALTER TABLE users ADD COLUMN marketing_opt_in INTEGER NOT NULL DEFAULT 0");
    db.exec("ALTER TABLE users ADD COLUMN marketing_opt_in_at INTEGER");
    db.exec("ALTER TABLE users ADD COLUMN marketing_source TEXT");
  }
  if (!has("versions", "duration")) db.exec("ALTER TABLE versions ADD COLUMN duration REAL");
  if (!has("comments", "ts")) db.exec("ALTER TABLE comments ADD COLUMN ts REAL");
  db.exec(`CREATE TABLE IF NOT EXISTS uploads (
    id TEXT PRIMARY KEY, email TEXT NOT NULL, name TEXT NOT NULL, size INTEGER NOT NULL, received INTEGER NOT NULL DEFAULT 0,
    project_id TEXT, folder_id TEXT, asset_id TEXT, created_at INTEGER NOT NULL
  )`);
  if (!has("clients", "logo")) db.exec("ALTER TABLE clients ADD COLUMN logo TEXT");
  if (!has("clients", "client_type")) db.exec("ALTER TABLE clients ADD COLUMN client_type TEXT NOT NULL DEFAULT ''");
  if (!has("clients", "slack_webhook")) db.exec("ALTER TABLE clients ADD COLUMN slack_webhook TEXT");
  if (!has("clients", "slack_channel_id")) db.exec("ALTER TABLE clients ADD COLUMN slack_channel_id TEXT"); // the private Slack channel for this client (Slack app)
  if (!has("clients", "slack_channel_name")) db.exec("ALTER TABLE clients ADD COLUMN slack_channel_name TEXT");
  if (!has("client_messages", "slack_ts")) {
    db.exec("ALTER TABLE client_messages ADD COLUMN slack_ts TEXT"); // channel:ts of a Slack reply, so a redelivered event is stored once
    db.exec("CREATE UNIQUE INDEX IF NOT EXISTS client_messages_slack_ts ON client_messages(slack_ts)");
  }
  db.exec("CREATE TABLE IF NOT EXISTS client_conversations (id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE, title TEXT NOT NULL, created_by TEXT NOT NULL, created_at INTEGER NOT NULL)");
  if (!has("client_messages", "conversation_id")) db.exec("ALTER TABLE client_messages ADD COLUMN conversation_id TEXT"); // null = the General conversation
  // Each conversation (General included, as "general") is a thread in its client's Slack channel
  db.exec("CREATE TABLE IF NOT EXISTS client_slack_threads (client_id TEXT NOT NULL, conversation_id TEXT NOT NULL, thread_ts TEXT NOT NULL, PRIMARY KEY (client_id, conversation_id))");
  db.exec("CREATE INDEX IF NOT EXISTS client_slack_threads_ts ON client_slack_threads(client_id, thread_ts)");
  if (!has("projects", "client")) db.exec("ALTER TABLE projects ADD COLUMN client TEXT");
  if (!has("projects", "description")) db.exec("ALTER TABLE projects ADD COLUMN description TEXT");
  db.exec(`CREATE TABLE IF NOT EXISTS comment_files (
    id TEXT PRIMARY KEY,
    comment_id TEXT NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
    file_name TEXT NOT NULL,        -- storage key (server-generated)
    original_name TEXT NOT NULL,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  ); CREATE INDEX IF NOT EXISTS comment_files_comment ON comment_files(comment_id);`);
  if (!has("versions", "pages")) db.exec("ALTER TABLE versions ADD COLUMN pages INTEGER");
  if (!has("versions", "thumb")) db.exec("ALTER TABLE versions ADD COLUMN thumb TEXT");
  if (!has("notifications", "claimed_at")) db.exec("ALTER TABLE notifications ADD COLUMN claimed_at INTEGER");
  if (!has("notifications", "claimed_by")) db.exec("ALTER TABLE notifications ADD COLUMN claimed_by TEXT");
  // project-level notifications have no asset: rebuild older tables where asset_id was NOT NULL
  const nInfo = db.prepare("PRAGMA table_info(notifications)").all() as { name: string; notnull: number }[];
  if (nInfo.find((c) => c.name === "asset_id")?.notnull) {
    db.exec(`BEGIN;
      CREATE TABLE notifications_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT, recipient TEXT NOT NULL,
        asset_id TEXT REFERENCES assets(id) ON DELETE CASCADE, project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
        type TEXT NOT NULL, actor TEXT NOT NULL, comment_id TEXT, snippet TEXT, detail TEXT, created_at INTEGER NOT NULL,
        sent_at INTEGER, outcome TEXT, attempts INTEGER NOT NULL DEFAULT 0, claimed_at INTEGER, claimed_by TEXT);
      INSERT INTO notifications_new (id, recipient, asset_id, type, actor, comment_id, snippet, detail, created_at, sent_at, outcome, attempts, claimed_at, claimed_by)
        SELECT id, recipient, asset_id, type, actor, comment_id, snippet, detail, created_at, sent_at, outcome, attempts, claimed_at, claimed_by FROM notifications;
      DROP TABLE notifications;
      ALTER TABLE notifications_new RENAME TO notifications;
      CREATE INDEX IF NOT EXISTS notifications_pending ON notifications(recipient) WHERE sent_at IS NULL;
      COMMIT;`);
  }
  if (!has("notifications", "read_at")) {
    // the in-app bell: what existed before it was introduced counts as already read
    db.exec("ALTER TABLE notifications ADD COLUMN read_at INTEGER");
    db.exec("UPDATE notifications SET read_at = created_at");
  }
  db.exec("CREATE INDEX IF NOT EXISTS notifications_inbox ON notifications(recipient, created_at)");
  // alerts about a client (onboarding) rather than an asset or project (lib/alerts.ts)
  if (!has("notifications", "client_id")) db.exec("ALTER TABLE notifications ADD COLUMN client_id TEXT REFERENCES clients(id) ON DELETE CASCADE");
  // when someone joined a client; people who joined before this existed have none and are never chased about onboarding
  if (!has("client_members", "added_at")) db.exec("ALTER TABLE client_members ADD COLUMN added_at INTEGER");
  if (!has("projects", "status")) db.exec("ALTER TABLE projects ADD COLUMN status TEXT NOT NULL DEFAULT 'active'");
  if (!has("assets", "project_id")) db.exec("ALTER TABLE assets ADD COLUMN project_id TEXT");
  if (!has("assets", "folder_id")) db.exec("ALTER TABLE assets ADD COLUMN folder_id TEXT");
  if (!has("assets", "created_by")) db.exec("ALTER TABLE assets ADD COLUMN created_by TEXT");
  if (!has("assets", "updated_at")) db.exec("ALTER TABLE assets ADD COLUMN updated_at INTEGER");
  if (!has("assets", "deleted_at")) db.exec("ALTER TABLE assets ADD COLUMN deleted_at INTEGER"); // soft delete: "Recently Deleted"
  if (!has("versions", "size")) db.exec("ALTER TABLE versions ADD COLUMN size INTEGER");
  db.exec("CREATE INDEX IF NOT EXISTS assets_project ON assets(project_id, folder_id)");

  // Assets that predate projects land in one catch-all project, and get an activity time from their creation date.
  const orphans = (db.prepare("SELECT COUNT(*) AS n FROM assets WHERE project_id IS NULL").get() as { n: number }).n;
  if (orphans) {
    let def = db.prepare("SELECT id FROM projects WHERE is_default = 1").get() as { id: string } | undefined;
    if (!def) {
      def = { id: crypto.randomUUID() };
      db.prepare("INSERT INTO projects (id, name, is_default, updated_at) VALUES (?, 'Unsorted', 1, ?)").run(def.id, Date.now());
    }
    db.prepare("UPDATE assets SET project_id = ? WHERE project_id IS NULL").run(def.id);
  }
  if (!has("projects", "client_id")) db.exec("ALTER TABLE projects ADD COLUMN client_id TEXT REFERENCES clients(id)");
  if (!hadClients) {
    // first start with clients: the free-text "client" labels become real clients, and everything without one
    // goes to the team's internal client, which is never shared. Nothing becomes visible to anyone new.
    const site = (db.prepare("SELECT value FROM settings WHERE key = 'workspace_name'").get() as { value: string } | undefined)?.value || process.env.WORKSPACE_NAME || "Lasting Media";
    const internalId = crypto.randomUUID();
    db.prepare("INSERT INTO clients (id, name, internal, updated_at) VALUES (?, ?, 1, ?)").run(internalId, `${site} Internal`, Date.now());
    const seen = new Map<string, string>();
    for (const p of db.prepare("SELECT id, TRIM(client) AS c FROM projects WHERE client IS NOT NULL AND TRIM(client) != ''").all() as { id: string; c: string }[]) {
      const key = p.c.toLowerCase();
      let cid = seen.get(key);
      if (!cid) {
        cid = crypto.randomUUID(); seen.set(key, cid);
        const name = key === `${site} internal`.toLowerCase() ? `${p.c} (client)` : p.c;
        db.prepare("INSERT INTO clients (id, name, updated_at) VALUES (?, ?, ?)").run(cid, name, Date.now());
      }
      db.prepare("UPDATE projects SET client_id = ? WHERE id = ?").run(cid, p.id);
    }
    db.prepare("UPDATE projects SET client_id = ? WHERE client_id IS NULL").run(internalId);
    db.exec("UPDATE projects SET client = (SELECT name FROM clients c WHERE c.id = projects.client_id)");
  }
  db.exec("UPDATE assets SET updated_at = CAST(strftime('%s', created_at) AS INTEGER) * 1000 WHERE updated_at IS NULL");
  return db;
}

// Opened on first use so build-time module evaluation never touches the file.
export const db = new Proxy({} as Database.Database, {
  get(_, prop) {
    const real = (g.__db ??= open());
    const v = real[prop as keyof Database.Database];
    return typeof v === "function" ? v.bind(real) : v;
  },
});

// Flush and release the database file; called on shutdown so WAL contents are checkpointed.
export function closeDb() {
  const real = g.__db;
  if (!real) return;
  try { real.pragma("wal_checkpoint(TRUNCATE)"); real.close(); } catch {}
  g.__db = undefined;
}
