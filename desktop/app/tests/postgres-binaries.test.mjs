import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { resolveLocalPostgresBinaries } from "../../database/local-postgres.mjs";

test("desktop package contains the pinned PostgreSQL tools for this platform", async () => {
  const packageDirectory = process.platform === "win32" && process.arch === "x64"
    ? "windows-x64"
    : process.platform === "darwin" && process.arch === "x64"
      ? "darwin-x64"
      : process.platform === "darwin" && process.arch === "arm64"
        ? "darwin-arm64"
        : null;
  assert.ok(packageDirectory, "This target must be in the supported desktop platform matrix.");
  const binaryDirectory = path.resolve(import.meta.dirname, "../node_modules/@embedded-postgres", packageDirectory, "native", "bin");
  const backupBinaryDirectory = path.resolve(import.meta.dirname, "../../backup/tools", packageDirectory, "bin");
  const binaries = await resolveLocalPostgresBinaries({ binaryDirectory, backupBinaryDirectory });
  for (const executable of Object.values(binaries)) {
    assert.ok(path.isAbsolute(executable));
  }
});
