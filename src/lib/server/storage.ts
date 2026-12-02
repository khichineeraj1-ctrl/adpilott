import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * File-backed storage for the prototype: JSON files under `.data/`, which is
 * git-ignored. This holds the Google refresh token in plain text, which is
 * acceptable on a developer's machine only. Before hosting this for real
 * users, replace it with a database and encrypt tokens at rest.
 */
const DIR = path.join(process.cwd(), ".data");
const file = (name: string) => path.join(DIR, `${name}.json`);

export async function readJson<T>(name: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(file(name), "utf8")) as T;
  } catch {
    return null;
  }
}

export async function writeJson(name: string, value: unknown) {
  await mkdir(DIR, { recursive: true });
  await writeFile(file(name), JSON.stringify(value), { mode: 0o600 });
}

export async function removeJson(name: string) {
  await rm(file(name), { force: true });
}
