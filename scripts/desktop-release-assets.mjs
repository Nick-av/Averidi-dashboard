import { copyFile, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import updateFeed from "../desktop/app/update-feed.cjs";
const { validateDesktopReleaseVersion, validateDesktopUpdateManifestVersions } = updateFeed;

function fail(code) {
  throw new Error(code);
}

async function walk(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    if (entry.isFile()) {
      files.push(absolute);
      continue;
    }
    // Averidi native build staging directories are one level deep. Do not traverse
    // packaged .app bundles: they contain framework symlinks unrelated to
    // the top-level installer and updater assets being published.
    if (!entry.isDirectory()) continue;
    for (const child of await readdir(absolute, { withFileTypes: true })) {
      if (child.isFile()) files.push(path.join(absolute, child.name));
    }
  }
  return files;
}

function metadataParts(content, expectedVersion, code) {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const version = lines.find(line => /^version:\s*/.test(line));
  if (!version || version.slice("version:".length).trim().replace(/^['"]|['"]$/g, "") !== expectedVersion) {
    fail(code + "_VERSION_MISMATCH");
  }
  const filesIndex = lines.findIndex(line => line === "files:");
  if (filesIndex < 0) fail(code + "_FILES_MISSING");
  let end = filesIndex + 1;
  while (end < lines.length && (lines[end] === "" || /^\s/.test(lines[end]))) end++;
  const fileLines = lines.slice(filesIndex + 1, end);
  if (!fileLines.some(line => /^\s+-\s+url:\s*\S/.test(line))) fail(code + "_FILE_ENTRIES_MISSING");
  const entries = [];
  let current = [];
  for (const line of fileLines) {
    if (/^\s+-\s+/.test(line)) {
      if (current.length) entries.push(current);
      current = [line.replace(/^\s+-\s+/, "  - ")];
    } else if (current.length && line.trim()) {
      current.push(line.startsWith("    ") ? line : "    " + line.trimStart());
    }
  }
  if (current.length) entries.push(current);
  for (const entry of entries) {
    if (!entry.some(line => /^\s+-\s+url:\s*\S/.test(line)) ||
        !entry.some(line => /^\s+sha512:\s*\S/.test(line))) fail(code + "_ENTRY_INCOMPLETE");
  }
  const firstUrl = entries[0].find(line => /^\s+-\s+url:/.test(line)).replace(/^\s+-\s+url:\s*/, "");
  const firstSha512 = entries[0].find(line => /^\s+sha512:/.test(line)).trim().replace(/^sha512:\s*/, "");
  const releaseDate = lines.find(line => /^releaseDate:\s*/.test(line));
  return { version, entries, firstUrl, firstSha512, releaseDate };
}

export async function prepareDesktopReleaseAssets({ inputDirectory, outputDirectory, version, channel = "production" }) {
  if (!inputDirectory || !outputDirectory || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version || "")) {
    fail("DESKTOP_RELEASE_ASSET_ARGUMENTS_INVALID");
  }
  validateDesktopReleaseVersion(version, channel);
  const sourceFiles = await walk(path.resolve(inputDirectory));
  const byName = new Map();
  for (const file of sourceFiles) {
    const name = path.basename(file);
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(file);
  }

  const required = [
    "Averidi-Dashboard-Windows-x64.exe",
    "Averidi-Dashboard-macOS-arm64.dmg",
    "Averidi-Dashboard-macOS-x64.dmg",
    "Averidi-Dashboard-macOS-arm64.zip",
    "Averidi-Dashboard-macOS-x64.zip",
    "latest.yml"
  ];
  for (const name of required) {
    if (byName.get(name)?.length !== 1) fail("DESKTOP_RELEASE_ASSET_REQUIRED_" + name.replace(/[^A-Za-z0-9]+/g, "_"));
  }
  if (byName.get("latest-mac.yml")?.length !== 2) fail("DESKTOP_RELEASE_MAC_UPDATE_METADATA_COUNT_INVALID");

  const windowsManifest = await readFile(byName.get("latest.yml")[0], "utf8");
  const windowsMetadata = metadataParts(windowsManifest, version, "DESKTOP_RELEASE_WINDOWS_METADATA");
  const windowsUrls = windowsMetadata.entries.map(entry => entry.find(line => /^\s+-\s+url:/.test(line))?.replace(/^\s+-\s+url:\s*/, "").trim());
  if (windowsUrls.length !== 1 || windowsUrls[0] !== "Averidi-Dashboard-Windows-x64.exe") {
    fail("DESKTOP_RELEASE_WINDOWS_INSTALLER_NOT_REFERENCED");
  }
  const macMetadataFiles = await Promise.all(byName.get("latest-mac.yml").map(file => readFile(file, "utf8")));
  const macMetadata = macMetadataFiles.map(value => metadataParts(value, version, "DESKTOP_RELEASE_MAC_METADATA"));
  const macEntries = macMetadata.flatMap(value => value.entries);
  const uniqueMacUrls = new Set(macEntries.map(entry => entry.find(line => /^\s+-\s+url:/.test(line))));
  if (uniqueMacUrls.size !== macEntries.length || macEntries.length !== 2 ||
      !macEntries.some(entry => entry.some(line => line.includes("Averidi-Dashboard-macOS-arm64.zip"))) ||
      !macEntries.some(entry => entry.some(line => line.includes("Averidi-Dashboard-macOS-x64.zip")))) {
    fail("DESKTOP_RELEASE_MAC_METADATA_ARCHITECTURES_INCOMPLETE");
  }

  const resolvedInput = path.resolve(inputDirectory);
  const resolvedOutput = path.resolve(outputDirectory);
  if (resolvedInput === resolvedOutput || resolvedInput.startsWith(resolvedOutput + path.sep) || resolvedOutput.startsWith(resolvedInput + path.sep)) {
    fail("DESKTOP_RELEASE_OUTPUT_PATH_UNSAFE");
  }
  await rm(resolvedOutput, { recursive: true, force: true });
  await mkdir(resolvedOutput, { recursive: true });
  const selected = new Set(required.filter(name => name !== "latest.yml"));
  selected.add("latest.yml");
  selected.add("latest-mac.yml");
  for (const file of sourceFiles) {
    const name = path.basename(file);
    if (name.endsWith(".blockmap")) selected.add(name);
  }
  for (const name of selected) {
    if (name === "latest-mac.yml") continue;
    const candidates = byName.get(name) || [];
    if (candidates.length !== 1) fail("DESKTOP_RELEASE_ASSET_DUPLICATE_OR_MISSING_" + name.replace(/[^A-Za-z0-9]+/g, "_"));
    await copyFile(candidates[0], path.join(resolvedOutput, name));
  }

  const mergedMac = [
    macMetadata[0].version,
    "files:",
    ...macEntries.flat(),
    "path: " + macMetadata[0].firstUrl,
    "sha512: " + macMetadata[0].firstSha512,
    macMetadata.find(value => value.releaseDate)?.releaseDate || ""
  ].filter(Boolean).join("\n") + "\n";
  validateDesktopUpdateManifestVersions([windowsManifest, mergedMac], channel);
  await writeFile(path.join(resolvedOutput, "latest-mac.yml"), mergedMac, { mode: 0o644 });

  const outputFiles = await readdir(outputDirectory);
  for (const name of outputFiles) {
    const info = await stat(path.join(resolvedOutput, name));
    if (!info.isFile() || info.size === 0) fail("DESKTOP_RELEASE_EMPTY_ASSET_" + name);
  }
  const checksumNames = outputFiles.filter(name => name !== "SHA256SUMS.txt").sort();
  const { createHash } = await import("node:crypto");
  const checksums = [];
  for (const name of checksumNames) {
    const bytes = await readFile(path.join(resolvedOutput, name));
    checksums.push(createHash("sha256").update(bytes).digest("hex") + "  " + name);
  }
  await writeFile(path.join(resolvedOutput, "SHA256SUMS.txt"), checksums.join("\n") + "\n", { mode: 0o644 });
  return { version, channel, assetCount: checksumNames.length + 1, outputDirectory: resolvedOutput };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , inputDirectory, outputDirectory, version, channel = "production"] = process.argv;
  prepareDesktopReleaseAssets({ inputDirectory, outputDirectory, version, channel })
    .then(result => process.stdout.write(JSON.stringify(result) + "\n"))
    .catch(error => {
      process.stderr.write((error?.message || "DESKTOP_RELEASE_ASSET_PREPARATION_FAILED") + "\n");
      process.exitCode = 1;
    });
}
