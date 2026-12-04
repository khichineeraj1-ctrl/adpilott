import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { Storage } from "@google-cloud/storage";

/**
 * Key-value storage for users, Google tokens, synced data and logs.
 *
 * - Hosted: set STORAGE_BUCKET to a private Cloud Storage bucket. Each key is
 *   one object, `<name>.json`. DATA_ENCRYPTION_KEY is then required.
 * - Local development: without STORAGE_BUCKET, JSON files under `.data/`
 *   (git-ignored), as before.
 *
 * When DATA_ENCRYPTION_KEY is set (base64 of 32 random bytes), every value is
 * encrypted with AES-256-GCM before it is written, in either backend. Values
 * written before a key was set are still read as plain JSON, so turning
 * encryption on needs no migration; they are encrypted on their next write.
 */

// --- Encryption -----------------------------------------------------------

type Envelope = { enc: "aes-256-gcm"; iv: string; tag: string; data: string };

let cachedKey: Buffer | null | undefined;
function key(): Buffer | null {
  if (cachedKey !== undefined) return cachedKey;
  const raw = process.env.DATA_ENCRYPTION_KEY;
  if (!raw) return (cachedKey = null);
  const k = Buffer.from(raw, "base64");
  if (k.length !== 32) throw new Error("DATA_ENCRYPTION_KEY must be base64 of exactly 32 bytes.");
  return (cachedKey = k);
}

function seal(value: unknown): string {
  const json = JSON.stringify(value);
  const k = key();
  if (!k) return json;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", k, iv);
  const data = Buffer.concat([cipher.update(json, "utf8"), cipher.final()]);
  const envelope: Envelope = {
    enc: "aes-256-gcm",
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    data: data.toString("base64"),
  };
  return JSON.stringify(envelope);
}

function open<T>(text: string): T {
  const parsed = JSON.parse(text) as unknown;
  const env = parsed as Partial<Envelope> | null;
  if (!env || typeof env !== "object" || env.enc !== "aes-256-gcm") return parsed as T; // plain JSON, written before encryption was on
  const k = key();
  if (!k) throw new Error("Stored data is encrypted but DATA_ENCRYPTION_KEY is not set.");
  const decipher = createDecipheriv("aes-256-gcm", k, Buffer.from(env.iv!, "base64"));
  decipher.setAuthTag(Buffer.from(env.tag!, "base64"));
  const json = Buffer.concat([decipher.update(Buffer.from(env.data!, "base64")), decipher.final()]).toString("utf8");
  return JSON.parse(json) as T;
}

// --- Backends -------------------------------------------------------------

interface Backend {
  /** The stored text, or null when the key does not exist. Any other failure throws. */
  read(name: string): Promise<string | null>;
  write(name: string, text: string): Promise<void>;
  remove(name: string): Promise<void>;
}

const DIR = path.join(process.cwd(), ".data");
const file = (name: string) => path.join(DIR, `${name}.json`);

const local: Backend = {
  async read(name) {
    try {
      return await readFile(file(name), "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw e;
    }
  },
  async write(name, text) {
    await mkdir(DIR, { recursive: true });
    await writeFile(file(name), text, { mode: 0o600 });
  },
  async remove(name) {
    await rm(file(name), { force: true });
  },
};

function bucketBackend(bucketName: string): Backend {
  const bucket = new Storage().bucket(bucketName);
  const obj = (name: string) => bucket.file(`${name}.json`);
  return {
    async read(name) {
      try {
        const [buf] = await obj(name).download();
        return buf.toString("utf8");
      } catch (e) {
        if ((e as { code?: number }).code === 404) return null;
        throw e;
      }
    },
    async write(name, text) {
      await obj(name).save(text, { resumable: false, contentType: "application/json" });
    },
    async remove(name) {
      await obj(name).delete({ ignoreNotFound: true });
    },
  };
}

let cachedBackend: Backend | undefined;
function backend(): Backend {
  if (cachedBackend) return cachedBackend;
  const bucket = process.env.STORAGE_BUCKET;
  if (!bucket) return (cachedBackend = local);
  // Never put Google tokens in a hosted bucket unencrypted.
  if (!key()) throw new Error("STORAGE_BUCKET is set but DATA_ENCRYPTION_KEY is not. Refusing to store data unencrypted.");
  return (cachedBackend = bucketBackend(bucket));
}

// --- API ------------------------------------------------------------------

/**
 * The stored value, or null when nothing is stored under `name`. Unlike the
 * old file store, a read that fails for any other reason (network, bad key)
 * throws: treating it as "no users" could hand admin to the next sign-in.
 */
export async function readJson<T>(name: string): Promise<T | null> {
  const text = await backend().read(name);
  return text === null ? null : open<T>(text);
}

export async function writeJson(name: string, value: unknown) {
  await backend().write(name, seal(value));
}

export async function removeJson(name: string) {
  await backend().remove(name);
}
