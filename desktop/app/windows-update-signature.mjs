import { execFileSync } from "node:child_process";
import path from "node:path";

const POWERSHELL_VERIFY_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
try {
  $payload = ConvertFrom-Json -InputObject ([Console]::In.ReadToEnd())
  if (-not [System.IO.Path]::IsPathRooted([string]$payload.path)) { throw 'Update path must be absolute.' }
  $signature = Get-AuthenticodeSignature -LiteralPath ([string]$payload.path)
  if ($signature.Status -ne [System.Management.Automation.SignatureStatus]::Valid) {
    throw ('Authenticode verification status: ' + [string]$signature.Status)
  }
  if ($null -eq $signature.SignerCertificate) { throw 'The update has no embedded signing certificate.' }
  $certificate = $signature.SignerCertificate
  $commonName = $certificate.GetNameInfo([System.Security.Cryptography.X509Certificates.X509NameType]::SimpleName, $false)
  $accepted = $false
  foreach ($candidate in @($payload.publisherNames)) {
    if ($candidate -and (
      [string]::Equals([string]$candidate, [string]$certificate.Subject, [System.StringComparison]::OrdinalIgnoreCase) -or
      [string]::Equals([string]$candidate, [string]$commonName, [System.StringComparison]::OrdinalIgnoreCase) -or
      [string]::Equals([string]$candidate, ('CN=' + [string]$commonName), [System.StringComparison]::OrdinalIgnoreCase)
    )) { $accepted = $true }
  }
  if (-not $accepted) { throw 'The update signer does not match the installed application publisher.' }
  [Console]::Out.Write('VERIFIED')
  exit 0
} catch {
  [Console]::Error.Write([string]$_.Exception.Message)
  exit 1
}
`;

export async function verifyWindowsUpdateSignature(publisherNames, filePath, {
  execute = execFileSync,
  powershellExecutable = "powershell.exe"
} = {}) {
  if (typeof filePath !== "string" || !path.isAbsolute(filePath)) {
    return "The downloaded update path is invalid.";
  }
  const names = Array.isArray(publisherNames) ? publisherNames : [publisherNames];
  const trustedNames = names.filter(name => typeof name === "string" && name.trim()).map(name => name.trim());
  if (trustedNames.length === 0) return "The installed application has no trusted Windows publisher identity.";
  try {
    const output = execute(powershellExecutable, [
      "-NoLogo",
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      POWERSHELL_VERIFY_SCRIPT
    ], {
      input: JSON.stringify({ path: filePath, publisherNames: trustedNames }),
      encoding: "utf8",
      timeout: 30_000,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"]
    });
    if (String(output).trim() !== "VERIFIED") return "Windows could not verify the downloaded update signature.";
    return null;
  } catch {
    return "Windows could not verify the downloaded update signature or publisher identity.";
  }
}
