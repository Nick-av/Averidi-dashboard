import { createPublicKey, randomBytes } from "node:crypto";
import { open, lstat, rename, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const input = process.env.AVERIDI_DESKTOP_LICENSE_PUBLIC_KEY;
if (!input?.trim()) throw new Error("AVERIDI_DESKTOP_LICENSE_PUBLIC_KEY is required for a desktop release build.");
const key = createPublicKey(input);
if (key.asymmetricKeyType !== "ed25519") throw new Error("Desktop licence verification key must be Ed25519.");
const pem = key.export({ type: "spki", format: "pem" });
const output = path.join(path.dirname(fileURLToPath(import.meta.url)), "license-public.pem");
const existing = await lstat(output).catch(error => error.code === "ENOENT" ? null : Promise.reject(error));
if (existing?.isSymbolicLink() || (existing && !existing.isFile())) throw new Error("DESKTOP_LICENSE_PUBLIC_KEY_FILE_INVALID");
const temporary = output + ".tmp-" + randomBytes(12).toString("hex");
const handle = await open(temporary, "wx", 0o644);
try {
  await handle.writeFile(pem, "utf8");
  await handle.sync();
} finally { await handle.close(); }
try { await rename(temporary, output); }
catch (error) { await rm(temporary, { force: true }); throw error; }
console.log("Prepared public desktop licence verification key.");
