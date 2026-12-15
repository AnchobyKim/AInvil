import { open } from "node:fs/promises";
import { runProductionQa } from "../core/production-qa.mjs";

const [file, extra] = process.argv.slice(2);
if (!file || extra !== undefined) {
  console.error("Usage: node run-production-qa.mjs <request.json>");
  process.exitCode = 2;
} else {
  try {
    const limit = 32 * 1024 * 1024;
    const handle = await open(file, "r");
    let request;
    try {
      const info = await handle.stat();
      if (!info.isFile() || info.size > limit) throw new Error("Expected a regular JSON file up to 32 MiB");
      const buffer = Buffer.alloc(info.size + 1);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      if (bytesRead !== info.size) throw new Error("Request changed while it was being read");
      request = JSON.parse(buffer.toString("utf8", 0, bytesRead).replace(/^\uFEFF/, ""));
    } finally {
      await handle.close();
    }
    const result = runProductionQa(request.action, request.parameters);
    console.log(JSON.stringify(result, null, 2));
    if (result.status === "Fail" || result.status === "Incomplete" || result.status === "MissingInputs") process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
