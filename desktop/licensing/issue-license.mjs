#!/usr/bin/env node
import { readFile, writeFile, open, rename, rm } from "node:fs/promises";
import path from "node:path";
import { signDesktopLicensePayload } from "./license.mjs";

function args(argv) {
  const result = {};
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i];
    if (!["--payload", "--private-key", "--output"].includes(key) || !argv[i + 1] || result[key]) {
      throw new Error("Usage: node issue-license.mjs --payload payload.json --private-key private.pem --output license.lic");
    }
    result[key] = argv[i + 1];
  }
  if (Object.keys(result).length !== 3) throw new Error("DESKTOP_LICENSE_ISSUER_ARGUMENTS_INVALID");
  return result;
}

const options = args(process.argv.slice(2));
const payloadPath = path.resolve(options["--payload"]);
const privateKeyPath = path.resolve(options["--private-key"]);
const outputPath = path.resolve(options["--output"]);
const [payloadText, privateKey] = await Promise.all([
  readFile(payloadPath, "utf8"),
  readFile(privateKeyPath, "utf8")
]);
const payload = JSON.parse(payloadText);
const token = signDesktopLicensePayload(payload, privateKey);
const directory = path.dirname(outputPath);
const temporary = outputPath + ".tmp-" + process.pid;
await import("node:fs/promises").then(fs => fs.mkdir(directory, { recursive: true }));
const handle = await open(temporary, "wx", 0o600);
try {
  await handle.writeFile(token + "\n", "utf8");
  await handle.sync();
} finally { await handle.close(); }
try { await rename(temporary, outputPath); }
catch (error) { await rm(temporary, { force: true }); throw error; }
console.log("Signed Averidi Desktop license written:", outputPath);
