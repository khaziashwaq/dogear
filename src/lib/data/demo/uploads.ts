import "server-only";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const DIR = path.join(process.cwd(), ".data", "uploads");
const g = globalThis as unknown as { __dogearUploads?: Map<string, Buffer> };
const memory = (g.__dogearUploads ??= new Map());

export function saveDemoUpload(userId: string, name: string, bytes: Buffer): string {
  const file = `${userId}-${name}`.replace(/[^a-zA-Z0-9._-]/g, "");
  memory.set(file, bytes);
  try {
    if (!existsSync(DIR)) mkdirSync(DIR, { recursive: true });
    writeFileSync(path.join(DIR, file), bytes);
  } catch {
    // in-memory only on read-only filesystems
  }
  return `/api/demo-media/${file}`;
}

export function readDemoUpload(file: string): Buffer | null {
  const safe = file.replace(/[^a-zA-Z0-9._-]/g, "");
  if (memory.has(safe)) return memory.get(safe)!;
  try {
    return readFileSync(path.join(DIR, safe));
  } catch {
    return null;
  }
}

/** Remove a reader's uploads: all of them (account deletion), or those whose name `which` picks. */
export function removeDemoUploads(userId: string, which: (name: string) => boolean = () => true) {
  const prefix = `${userId}-`.replace(/[^a-zA-Z0-9._-]/g, "");
  const doomed = (f: string) => f.startsWith(prefix) && which(f.slice(prefix.length));
  for (const key of [...memory.keys()]) if (doomed(key)) memory.delete(key);
  try {
    for (const f of readdirSync(DIR)) if (doomed(f)) rmSync(path.join(DIR, f), { force: true });
  } catch {
    // nothing on disk
  }
}
