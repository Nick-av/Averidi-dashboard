import { execFileSync } from "node:child_process";

const SYSTEM_SID = "S-1-5-18";
const ADMINISTRATORS_SID = "S-1-5-32-544";

function currentUserSid() {
  const output = execFileSync("whoami.exe", ["/user", "/fo", "csv", "/nh"], {
    encoding: "utf8", windowsHide: true, shell: false, timeout: 5000
  });
  const sid = output.match(/S-1-(?:\d+-){1,14}\d+/)?.[0];
  if (!sid) throw new Error("DASHBOARD_STORAGE_WINDOWS_USER_SID_UNAVAILABLE");
  return sid;
}
function quotePowerShell(value) {
  return "'" + value.replace(/'/g, "''") + "'";
}

/** Require exactly three explicit FullControl allow ACEs: current user, SYSTEM and Administrators. */
export function verifyPrivateWindowsStorageDirectory(directory, userSid = currentUserSid()) {
  if (process.platform !== "win32") throw new Error("WINDOWS_STORAGE_ACL_CHECK_ON_NON_WINDOWS");
  const expected = [userSid, SYSTEM_SID, ADMINISTRATORS_SID];
  const script = [
    "$ErrorActionPreference = 'Stop'",
    "$acl = Get-Acl -LiteralPath " + quotePowerShell(directory),
    "$expected = @(" + expected.map(quotePowerShell).join(", ") + ")",
    "if (-not $acl.AreAccessRulesProtected) { throw 'DACL inheritance is enabled' }",
    "$rules = $acl.GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier])",
    "if ($rules.Count -ne 3) { throw 'Unexpected number of ACL entries' }",
    "$seen = @()",
    "foreach ($rule in $rules) {",
    "  $sid = $rule.IdentityReference.Value",
    "  if ($expected -notcontains $sid) { throw 'Unexpected ACL principal' }",
    "  if ($rule.AccessControlType -ne [System.Security.AccessControl.AccessControlType]::Allow) { throw 'Unexpected deny ACE' }",
    "  if ($rule.IsInherited) { throw 'Inherited ACE is not permitted' }",
    "  if ([int]$rule.FileSystemRights -ne [int][System.Security.AccessControl.FileSystemRights]::FullControl) { throw 'FullControl is required' }",
    "  if (($rule.InheritanceFlags -band [System.Security.AccessControl.InheritanceFlags]::ContainerInherit) -eq 0 -or ($rule.InheritanceFlags -band [System.Security.AccessControl.InheritanceFlags]::ObjectInherit) -eq 0) { throw 'Child inheritance is required' }",
    "  if ($rule.PropagationFlags -ne [System.Security.AccessControl.PropagationFlags]::None) { throw 'Unexpected propagation flags' }",
    "  if ($seen -contains $sid) { throw 'Duplicate ACL principal' }",
    "  $seen += $sid",
    "}",
    "foreach ($sid in $expected) { if ($seen -notcontains $sid) { throw 'Required ACL principal is missing' } }",
    "Write-Output 'OK'"
  ].join("; ");
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  const output = execFileSync("powershell.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand", encoded], {
    encoding: "utf8", windowsHide: true, shell: false, timeout: 10000
  }).trim();
  if (output !== "OK") throw new Error("DASHBOARD_STORAGE_WINDOWS_ACL_NOT_PRIVATE");
}
