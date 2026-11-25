import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { dataDir } from "./db";

// Where uploaded files and thumbnails live. Everything in the app goes through this interface, so the
// choice between the local volume and S3 (or any S3-compatible store) is configuration, not code.
export interface Storage {
  readonly kind: "local" | "s3";
  put(name: string, data: Buffer, contentType?: string): Promise<void>;
  get(name: string): Promise<Buffer | null>;
  remove(name: string): Promise<void>;
  // large files (video) are never held in memory: they go in from a file on disk and come out as a stream
  putFile(name: string, filePath: string, contentType?: string): Promise<void>;
  size(name: string): Promise<number | null>;
  stream(name: string, range?: { start: number; end: number }): Promise<Readable | null>;
  ping(): Promise<boolean>;
}

// Names are always server-generated; refuse anything else here too, so a bug elsewhere can never turn
// into a path traversal on disk or an arbitrary key in the bucket.
const SAFE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\.thumb)?\.(png|jpg|webp|gif|pdf|bin|mp4|mov|webm)$/;
export const isStorageName = (n: string) => SAFE.test(n);
const check = (n: string) => { if (!SAFE.test(n)) throw new Error("invalid storage name"); return n; };

class LocalStorage implements Storage {
  readonly kind = "local" as const;
  readonly dir = path.join(dataDir, "uploads");
  async put(name: string, data: Buffer) {
    fs.mkdirSync(this.dir, { recursive: true });
    const tmp = path.join(this.dir, `.${check(name)}.tmp`);
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, path.join(this.dir, name)); // atomic: readers never see a half-written file
  }
  async get(name: string) {
    try { return fs.readFileSync(path.join(this.dir, check(name))); } catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return null; throw e; }
  }
  async remove(name: string) { fs.rmSync(path.join(this.dir, check(name)), { force: true }); }
  async putFile(name: string, filePath: string) {
    fs.mkdirSync(this.dir, { recursive: true });
    const dest = path.join(this.dir, check(name));
    try { fs.renameSync(filePath, dest); } catch { // another volume: copy, then remove the source
      const tmp = path.join(this.dir, `.${name}.tmp`);
      fs.copyFileSync(filePath, tmp); fs.renameSync(tmp, dest); fs.rmSync(filePath, { force: true });
    }
  }
  async size(name: string) { try { return fs.statSync(path.join(this.dir, check(name))).size; } catch { return null; } }
  async stream(name: string, range?: { start: number; end: number }) {
    const f = path.join(this.dir, check(name));
    if (!fs.existsSync(f)) return null;
    return fs.createReadStream(f, range);
  }
  async ping() {
    fs.mkdirSync(this.dir, { recursive: true });
    fs.accessSync(this.dir, fs.constants.W_OK);
    return true;
  }
}

class S3Storage implements Storage {
  readonly kind = "s3" as const;
  private client?: import("@aws-sdk/client-s3").S3Client;
  private sdk?: typeof import("@aws-sdk/client-s3");
  private bucket = process.env.S3_BUCKET!;
  private prefix = (process.env.S3_PREFIX ?? "uploads/").replace(/^\/+/, "");

  private async s3() {
    if (!this.client) {
      this.sdk = await import("@aws-sdk/client-s3");
      this.client = new this.sdk.S3Client({
        region: process.env.S3_REGION ?? process.env.AWS_REGION ?? "us-east-1",
        endpoint: process.env.S3_ENDPOINT || undefined, // R2, Backblaze, MinIO, Spaces, …
        forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "1",
        // credentials come from the SDK's default chain: env vars, shared config, or an instance/task role
        maxAttempts: 3,
      });
    }
    return { c: this.client, s: this.sdk! };
  }
  private key = (name: string) => `${this.prefix}${check(name)}`;

  async put(name: string, data: Buffer, contentType?: string) {
    const { c, s } = await this.s3();
    await c.send(new s.PutObjectCommand({
      Bucket: this.bucket, Key: this.key(name), Body: data, ContentType: contentType,
      ServerSideEncryption: (process.env.S3_SSE as "AES256" | "aws:kms" | undefined) || undefined,
    }));
  }
  async get(name: string) {
    const { c, s } = await this.s3();
    try {
      const r = await c.send(new s.GetObjectCommand({ Bucket: this.bucket, Key: this.key(name) }));
      return Buffer.from(await r.Body!.transformToByteArray());
    } catch (e) {
      const n = (e as { name?: string; $metadata?: { httpStatusCode?: number } });
      if (n.name === "NoSuchKey" || n.$metadata?.httpStatusCode === 404) return null;
      throw e;
    }
  }
  async putFile(name: string, filePath: string, contentType?: string) {
    const { c, s } = await this.s3();
    const fs_ = await import("node:fs");
    await c.send(new s.PutObjectCommand({
      Bucket: this.bucket, Key: this.key(name), Body: fs_.createReadStream(filePath), ContentLength: fs_.statSync(filePath).size, ContentType: contentType,
      ServerSideEncryption: (process.env.S3_SSE as "AES256" | "aws:kms" | undefined) || undefined,
    }));
    fs_.rmSync(filePath, { force: true });
  }
  async size(name: string) {
    const { c, s } = await this.s3();
    try { return (await c.send(new s.HeadObjectCommand({ Bucket: this.bucket, Key: this.key(name) }))).ContentLength ?? null; } catch { return null; }
  }
  async stream(name: string, range?: { start: number; end: number }) {
    const { c, s } = await this.s3();
    try {
      const r = await c.send(new s.GetObjectCommand({ Bucket: this.bucket, Key: this.key(name), Range: range ? `bytes=${range.start}-${range.end}` : undefined }));
      return r.Body ? (r.Body as Readable) : null;
    } catch { return null; }
  }
  async remove(name: string) {
    const { c, s } = await this.s3();
    await c.send(new s.DeleteObjectCommand({ Bucket: this.bucket, Key: this.key(name) }));
  }
  async ping() {
    const { c, s } = await this.s3();
    await c.send(new s.HeadBucketCommand({ Bucket: this.bucket }));
    return true;
  }
}

let impl: Storage | undefined;
const get = (): Storage => (impl ??= process.env.STORAGE === "s3" ? new S3Storage() : new LocalStorage());

export const storage: Storage = {
  get kind() { return get().kind; },
  put: (n, d, t) => get().put(n, d, t),
  get: (n) => get().get(n),
  remove: (n) => get().remove(n),
  putFile: (n, f, t) => get().putFile(n, f, t),
  size: (n) => get().size(n),
  stream: (n, r) => get().stream(n, r),
  ping: () => get().ping(),
};
