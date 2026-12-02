import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const directory = path.resolve(process.argv[2] || path.join(root,"release-assets"));
const bucket = process.env.AVERIDI_DESKTOP_STORAGE_BUCKET?.trim();
const endpoint = process.env.AVERIDI_DESKTOP_STORAGE_ENDPOINT?.trim();
const prefix = (process.env.AVERIDI_DESKTOP_STORAGE_PREFIX || "desktop").replace(/^\/+|\/+$/g,"");
const region = process.env.AWS_REGION || "auto";
const publicUrl = process.env.AVERIDI_DESKTOP_PUBLIC_DOWNLOAD_URL || "https://downloads.averidi.com/desktop";

function fail(code) { throw new Error(code); }
function run(args) {
  const result = spawnSync(process.platform === "win32" ? "aws.exe" : "aws", args, { cwd:root, env:process.env, stdio:"inherit", shell:false, windowsHide:true });
  if (result.error) throw result.error;
  if (result.status !== 0) fail("AVERIDI_DESKTOP_UPLOAD_FAILED");
}
if (!bucket || !endpoint || !process.env.AWS_ACCESS_KEY_ID || !process.env.AWS_SECRET_ACCESS_KEY) {
  fail("AVERIDI_DESKTOP_OBJECT_STORAGE_CREDENTIALS_REQUIRED");
}
const url = new URL(publicUrl);
if (url.protocol !== "https:" || url.hostname !== "downloads.averidi.com" || url.search || url.hash) fail("AVERIDI_DESKTOP_PUBLIC_URL_INVALID");
const required = [
  "Averidi-Dashboard-Windows-x64.exe",
  "Averidi-Dashboard-macOS-arm64.dmg",
  "Averidi-Dashboard-macOS-x64.dmg",
  "Averidi-Dashboard-macOS-arm64.zip",
  "Averidi-Dashboard-macOS-x64.zip",
  "latest.yml",
  "latest-mac.yml",
  "SHA256SUMS.txt"
];
const names = await readdir(directory);
for (const name of required) {
  if (!names.includes(name)) fail("AVERIDI_DESKTOP_PUBLISH_ASSET_MISSING_" + name.replace(/[^A-Za-z0-9]+/g,"_"));
  const info = await stat(path.join(directory,name));
  if (!info.isFile() || info.size === 0) fail("AVERIDI_DESKTOP_PUBLISH_ASSET_EMPTY");
}
const checksumText = await readFile(path.join(directory,"SHA256SUMS.txt"),"utf8");
for (const name of required.filter(name => name !== "SHA256SUMS.txt" && name !== "latest.yml" && name !== "latest-mac.yml")) {
  const expected = checksumText.split(/\r?\n/).find(line => line.endsWith("  " + name))?.split(/\s+/)[0];
  if (!expected) fail("AVERIDI_DESKTOP_CHECKSUM_ENTRY_MISSING");
  const actual = createHash("sha256").update(await readFile(path.join(directory,name))).digest("hex");
  if (actual !== expected) fail("AVERIDI_DESKTOP_CHECKSUM_MISMATCH");
}
const base = ["s3","cp"];
const endpointArgs = ["--endpoint-url",endpoint,"--region",region,"--only-show-errors"];
const destination = "s3://" + bucket + "/" + prefix + "/";
const metadata = ["latest.yml","latest-mac.yml","SHA256SUMS.txt"];
const upload = name => run([...base,path.join(directory,name),destination+name,...endpointArgs,"--cache-control",metadata.includes(name) ? "no-cache, no-store, must-revalidate" : "public, max-age=300"]);
for (const name of names.filter(name => !metadata.includes(name) && name !== "SHA256SUMS.txt").sort()) {
  if ((await stat(path.join(directory,name))).isFile()) upload(name);
}
upload("SHA256SUMS.txt");
// Publish update manifests last so clients never see metadata for files not yet uploaded.
upload("latest-mac.yml");
upload("latest.yml");
for (const name of required) {
  const response = await fetch(publicUrl.replace(/\/$/, "") + "/" + name, { method: "HEAD", redirect: "error" });
  if (!response.ok) fail("AVERIDI_DESKTOP_PUBLIC_ASSET_NOT_REACHABLE_" + name.replace(/[^A-Za-z0-9]+/g,"_"));
  const length = Number(response.headers.get("content-length") || 0);
  if (response.headers.has("content-length") && (!Number.isFinite(length) || length <= 0)) fail("AVERIDI_DESKTOP_PUBLIC_ASSET_EMPTY_" + name.replace(/[^A-Za-z0-9]+/g,"_"));
}
process.stdout.write(JSON.stringify({ status:"uploaded-and-publicly-verified", bucket, prefix, publicUrl, files:required }) + "\n");
