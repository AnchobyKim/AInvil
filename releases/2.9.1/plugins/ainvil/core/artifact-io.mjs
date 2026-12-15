import { mkdir, writeFile, rename, unlink, link, readFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

// Windows readers/watchers can temporarily deny replacement. Never truncate a live report.
export async function writeArtifact(file, data, options = "utf8") {
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await retry(() => writeFile(temporary, data, options));
    await retry(() => rename(temporary, file));
  } finally { await unlink(temporary).catch((error) => { if (error.code !== "ENOENT") throw error; }); }
}

// Atomic publish without replacement. Partial temporary files are never commits.
export async function writeImmutableArtifact(file, data) {
  const bytes = Buffer.isBuffer(data) ? data : Buffer.from(data);
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, bytes);
    try { await link(temporary, file); }
    catch (error) {
      if (error.code !== "EEXIST") throw error;
      if (!(await readFile(file)).equals(bytes)) throw Object.assign(new Error("Immutable artifact conflict"), { code: "ArtifactConflict" });
    }
  } finally { await unlink(temporary).catch((error) => { if (error.code !== "ENOENT") throw error; }); }
}

async function retry(operation) {
  for (let attempt = 0; ; attempt++) {
    try { return await operation(); }
    catch (error) {
      if (attempt >= 15 || !["UNKNOWN", "EPERM", "EBUSY", "EACCES"].includes(error.code)) throw error;
      await new Promise((resolve) => setTimeout(resolve, Math.min(250, 20 * 2 ** attempt)));
    }
  }
}
