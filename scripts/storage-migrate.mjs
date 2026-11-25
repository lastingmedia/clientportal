#!/usr/bin/env node
// Copies uploaded files from the local volume to S3 (or any S3-compatible store) so you can switch to
// STORAGE=s3 without losing anything. Safe to re-run: files already in the bucket with the same size
// are skipped. It NEVER deletes anything, local or remote.
//
//   S3_BUCKET=… [S3_ENDPOINT=…] [S3_REGION=…] [S3_PREFIX=uploads/] node scripts/storage-migrate.mjs [--dry-run]
//
// Uses the same environment variables and key layout as the app (lib/storage.ts).
import fs from "node:fs";
import path from "node:path";
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

const dry = process.argv.includes("--dry-run");
const dataDir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(process.cwd(), "data");
const dir = path.join(dataDir, "uploads");
const bucket = process.env.S3_BUCKET;
const prefix = (process.env.S3_PREFIX ?? "uploads/").replace(/^\/+/, "");
if (!bucket) { console.error("S3_BUCKET is not set."); process.exit(2); }
if (!fs.existsSync(dir)) { console.error(`No local uploads directory at ${dir}; nothing to migrate.`); process.exit(2); }

const SAFE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\.thumb)?\.(png|jpg|webp|gif|pdf)$/;
const TYPES = { ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".pdf": "application/pdf" };
const s3 = new S3Client({
  region: process.env.S3_REGION ?? process.env.AWS_REGION ?? "us-east-1",
  endpoint: process.env.S3_ENDPOINT || undefined,
  forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "1",
  maxAttempts: 3,
});

const names = fs.readdirSync(dir).filter((n) => SAFE.test(n));
const skipped = fs.readdirSync(dir).filter((n) => !SAFE.test(n) && !n.startsWith(".")).length;
let copied = 0, same = 0, failed = 0, bytes = 0;
console.log(`${dry ? "[dry run] " : ""}${names.length} files in ${dir} -> s3://${bucket}/${prefix}`);
for (const name of names) {
  const file = path.join(dir, name), size = fs.statSync(file).size, Key = `${prefix}${name}`;
  try {
    const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key })).catch((e) => (e.$metadata?.httpStatusCode === 404 || e.name === "NotFound" ? null : Promise.reject(e)));
    if (head && head.ContentLength === size) { same++; continue; }
    if (dry) { copied++; bytes += size; continue; }
    await s3.send(new PutObjectCommand({ Bucket: bucket, Key, Body: fs.readFileSync(file), ContentType: TYPES[path.extname(name)], ServerSideEncryption: process.env.S3_SSE || undefined }));
    // read it back and compare, so "copied" means "verified", not "sent"
    const back = await s3.send(new GetObjectCommand({ Bucket: bucket, Key }));
    if ((await back.Body.transformToByteArray()).length !== size) throw new Error("size mismatch after upload");
    copied++; bytes += size;
  } catch (e) { failed++; console.error(`  ✗ ${name}: ${e.name}: ${e.message}`); }
}
console.log(`${dry ? "would copy" : "copied"} ${copied} (${(bytes / 1e6).toFixed(1)} MB), already there ${same}, failed ${failed}${skipped ? `, ignored ${skipped} unrecognised file(s)` : ""}`);
if (!dry && !failed) console.log("Done. Switch with STORAGE=s3. The local files were left in place; delete them yourself once you have verified the app.");
process.exit(failed ? 1 : 0);
