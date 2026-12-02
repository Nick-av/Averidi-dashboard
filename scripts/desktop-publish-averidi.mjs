import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import updateFeed from "../desktop/app/update-feed.cjs";
const { desktopChannelConfig, validateDesktopChannelFeedUrl, validateDesktopReleaseVersion } = updateFeed;

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const directory = path.resolve(process.argv[2] || path.join(root,"release-assets"));
const bucket = process.env.AVERIDI_DESKTOP_STORAGE_BUCKET?.trim();
const endpoint = process.env.AVERIDI_DESKTOP_STORAGE_ENDPOINT?.trim();
const channel = process.env.AVERIDI_DESKTOP_CHANNEL || "production";
const channelConfig = desktopChannelConfig(channel);
const expectedPrefix = channelConfig.storagePrefix;
const prefix = (process.env.AVERIDI_DESKTOP_STORAGE_PREFIX || expectedPrefix).replace(/^\/+|\/+$/g,"");
const region = process.env.AWS_REGION || "auto";
const publicUrl = process.env.AVERIDI_DESKTOP_PUBLIC_DOWNLOAD_URL || channelConfig.updateUrl;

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
try { validateDesktopChannelFeedUrl(publicUrl, channel); } catch { fail("AVERIDI_DESKTOP_PUBLIC_URL_CHANNEL_MISMATCH"); }
const endpointUrl = new URL(endpoint);
if (endpointUrl.protocol !== "https:" || endpointUrl.username || endpointUrl.password) fail("AVERIDI_DESKTOP_STORAGE_ENDPOINT_INVALID");
if (prefix !== expectedPrefix) fail("AVERIDI_DESKTOP_STORAGE_PREFIX_INVALID");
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
const allowedBlockmaps = new Set([
  "Averidi-Dashboard-Windows-x64.exe.blockmap",
  "Averidi-Dashboard-macOS-arm64.dmg.blockmap",
  "Averidi-Dashboard-macOS-x64.dmg.blockmap",
  "Averidi-Dashboard-macOS-arm64.zip.blockmap",
  "Averidi-Dashboard-macOS-x64.zip.blockmap"
]);
const fileNames = [];
for (const name of names) {
  const info = await stat(path.join(directory,name));
  if (!info.isFile()) fail("AVERIDI_DESKTOP_PUBLISH_NON_FILE_ASSET");
  if (!required.includes(name) && !allowedBlockmaps.has(name)) fail("AVERIDI_DESKTOP_PUBLISH_UNEXPECTED_ASSET_" + name.replace(/[^A-Za-z0-9]+/g,"_"));
  if (info.size === 0) fail("AVERIDI_DESKTOP_PUBLISH_ASSET_EMPTY");
  fileNames.push(name);
}
for (const name of required) {
  if (!fileNames.includes(name)) fail("AVERIDI_DESKTOP_PUBLISH_ASSET_MISSING_" + name.replace(/[^A-Za-z0-9]+/g,"_"));
}
const manifestVersions = [];
for (const manifestName of ["latest.yml", "latest-mac.yml"]) {
  const manifest = await readFile(path.join(directory, manifestName), "utf8");
  const match = /^version:\\s*["']?([^"'\\r\\n]+)["']?\\s*$/m.exec(manifest);
  if (!match) fail("AVERIDI_DESKTOP_UPDATE_MANIFEST_VERSION_MISSING");
  const manifestVersion = match[1].trim();
  try { validateDesktopReleaseVersion(manifestVersion, channel); }
  catch { fail("AVERIDI_DESKTOP_UPDATE_MANIFEST_CHANNEL_MISMATCH"); }
  manifestVersions.push(manifestVersion);
}
if (manifestVersions[0] !== manifestVersions[1]) fail("AVERIDI_DESKTOP_UPDATE_MANIFEST_VERSION_MISMATCH");
const checksumText = await readFile(path.join(directory,"SHA256SUMS.txt"),"utf8");
for (const name of fileNames.filter(name => name !== "SHA256SUMS.txt")) {
  const expected = checksumText.split(/\r?\n/).find(line => line.endsWith("  " + name))?.split(/\s+/)[0];
  if (!expected) fail("AVERIDI_DESKTOP_CHECKSUM_ENTRY_MISSING");
  const actual = createHash("sha256").update(await readFile(path.join(directory,name))).digest("hex");
  if (actual !== expected) fail("AVERIDI_DESKTOP_CHECKSUM_MISMATCH");
}
const base = ["s3","cp"];
const endpointArgs = ["--endpoint-url",endpoint,"--region",region,"--only-show-errors"];
const destination = "s3://" + bucket + "/" + prefix + "/";
const metadata = ["latest.yml","latest-mac.yml","SHA256SUMS.txt"];
const upload = name => run([...base,path.join(directory,name),destination+name,...endpointArgs,"--cache-control","no-cache, no-store, must-revalidate"]);
for (const name of fileNames.filter(name => !metadata.includes(name)).sort()) upload(name);
upload("SHA256SUMS.txt");
// Publish update manifests last so clients never see metadata for files not yet uploaded.
upload("latest-mac.yml");
upload("latest.yml");
for (const name of fileNames) {
  const response = await fetch(publicUrl.replace(/\/$/, "") + "/" + name, { method: "HEAD", redirect: "error" });
  if (!response.ok) fail("AVERIDI_DESKTOP_PUBLIC_ASSET_NOT_REACHABLE_" + name.replace(/[^A-Za-z0-9]+/g,"_"));
  const lengthHeader = response.headers.get("content-length");
  if (lengthHeader !== null && Number(lengthHeader) !== (await stat(path.join(directory,name))).size) {
    fail("AVERIDI_DESKTOP_PUBLIC_ASSET_SIZE_MISMATCH_" + name.replace(/[^A-Za-z0-9]+/g,"_"));
  }
}
process.stdout.write(JSON.stringify({ status:"uploaded-and-publicly-verified", bucket, prefix, publicUrl, files:required }) + "\n");
