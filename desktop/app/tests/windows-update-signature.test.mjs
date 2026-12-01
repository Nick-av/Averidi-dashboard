import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { tmpdir } from "node:os";
import { verifyWindowsUpdateSignature } from "../windows-update-signature.mjs";

test("requires an absolute update path and an installed publisher identity", async () => {
  assert.match(await verifyWindowsUpdateSignature(["CN=Averidi"], "relative.exe"), /path is invalid/);
  assert.match(await verifyWindowsUpdateSignature([], path.join(tmpdir(), "update.exe")), /no trusted Windows publisher/);
});

test("passes the downloaded installer and trusted publisher names to Authenticode verification", async () => {
  let captured;
  const filePath = path.join(tmpdir(), "Averidi Dashboard Setup.exe");
  const result = await verifyWindowsUpdateSignature(["CN=Averidi", "CN=Previous Averidi"], filePath, {
    execute: (executable, args, options) => {
      captured = { executable, args, payload: JSON.parse(options.input), options };
      return "VERIFIED";
    }
  });
  assert.equal(result, null);
  assert.equal(captured.executable, "powershell.exe");
  assert.equal(captured.payload.path, filePath);
  assert.deepEqual(captured.payload.publisherNames, ["CN=Averidi", "CN=Previous Averidi"]);
  assert.equal(captured.options.timeout, 30_000);
  assert.equal(captured.options.windowsHide, true);
  assert.match(captured.args.at(-1), /Get-AuthenticodeSignature/);
});

test("fails closed when PowerShell cannot verify the signature or publisher", async () => {
  const result = await verifyWindowsUpdateSignature(["CN=Averidi"], path.join(tmpdir(), "update.exe"), {
    execute: () => { throw new Error("PowerShell blocked"); }
  });
  assert.match(result, /could not verify/);
});

test("fails closed when the verifier does not return its explicit success marker", async () => {
  const result = await verifyWindowsUpdateSignature(["CN=Averidi"], path.join(tmpdir(), "update.exe"), {
    execute: () => "unverified"
  });
  assert.match(result, /could not verify/);
});

test("Windows CI executes the native Authenticode verifier and rejects a different publisher", async () => {
  if (process.platform !== "win32") return;
  const result = await verifyWindowsUpdateSignature(
    ["CN=Not the Averidi Dashboard publisher"],
    process.execPath
  );
  assert.equal(typeof result, "string");
  assert.match(result, /could not verify|does not match/i);
});
