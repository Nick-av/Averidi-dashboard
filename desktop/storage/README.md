# Desktop local storage architecture — implementation-plan item 26

## Decision

Use the operating system's per-user application-data location supplied by Electron's trusted main process through `app.getPath("userData")`. Create a dedicated `data` subtree beneath it. Keep PostgreSQL data and Dashboard file objects in separate directories:

```text
<userData>/
  data/
    database/   # Item 25: local PostgreSQL cluster data directory
    storage/    # Existing Dashboard local object store
```

The installation directory, application bundle, repository, website upload directory and operating-system temporary directory are never customer-data locations. The main process passes the resolved paths only to trusted local server/database processes. The renderer receives no filesystem root, database path, storage path or credentials.

The layout helper is `desktop/storage/local-data-directory.mjs`. It receives the trusted absolute user-data path, creates and validates the directory tree, and returns the environment values required by the existing Dashboard storage adapter. It does not import Electron, so the directory policy can be tested independently before the shell is wired in during Item 29.

## Platform location and permissions

Electron resolves the application-data parent for the current OS user:

- Windows: per-user application data (normally under `%APPDATA%`).
- macOS: per-user Application Support (normally under `~/Library/Application Support`).

The application creates only its own `data`, `database` and `storage` children. It does not change permissions on the shared parent returned by Electron.

- **macOS:** directories are explicitly set to mode `0700`; the helper verifies the mode and current-user ownership. Existing Dashboard file writes retain the storage adapter's `0600` file creation mode.
- **Windows:** the helper resets pre-existing explicit grants, disables inherited ACL entries on each managed directory, then grants full control only to the current user's SID, Local System and the built-in Administrators group. `src/server/windows-storage-acl.mjs` verifies the protected DACL by SID and requires exactly those three explicit FullControl allow entries with child inheritance enabled. Inherited entries, deny entries, duplicate principals and any additional principal (including Users or Everyone) are rejected.
- Both platforms reject a data root or child directory that is a symbolic link, canonicalize the root and verify that the database and storage paths remain beneath it.

The Windows ACL policy intentionally retains SYSTEM and Administrators access for OS servicing and recovery. It is not a claim that local administrators are unable to access the files.

## Reuse of the existing Dashboard storage implementation

The desktop server uses the existing `src/server/storage.ts` and `src/server/workspace-storage.ts` APIs with:

- `DASHBOARD_STORAGE_BACKEND=local`
- `DASHBOARD_STORAGE_ROOT=<userData>/data/storage`

No separate desktop file format or object namespace is introduced. Existing keys and workspace authorization remain authoritative:

| Existing namespace | Local use |
| --- | --- |
| `uploads/<workspace>/<dataset>/<version>/source.bin` | Original uploaded files, immutable by version |
| `processed/<workspace>/<artifact>.bin` | Processed dataset objects |
| `snapshots/<workspace>/<artifact>.bin` | Dataset snapshots |
| `reports/<workspace>/<artifact>.bin` | Stored report artifacts |
| `exports/<workspace>/<artifact>.bin` | Exports |
| `temporary/<workspace>/<artifact>.bin` | Temporary objects subject to existing cleanup rules |

The existing storage abstraction validates object keys, prevents traversal, writes immutable files, checks containment and rejects symlinked files/directories. On Windows, it verifies the storage-root DACL before local writes, reads and uncommitted-upload deletion; on macOS/Linux, the existing POSIX `0700` root check remains unchanged. Workspace-facing operations continue to authorize the actor and workspace before storage I/O. The desktop runtime must never enable the hosted S3/object backend for offline customer data.

## Document handling

Uploads remain byte-for-byte source objects in the existing immutable upload namespace. The database continues to store the object key, size and checksum; it does not store an absolute machine path. Processed data, snapshots, reports and exports use their existing namespaces and metadata. This keeps database references portable and allows the existing ingestion, analytics and reporting code to be reused unchanged.

The application must not open arbitrary paths supplied by the renderer. File selection/import and export destinations are mediated by the trusted desktop main process; only validated bytes and application-generated storage keys cross into the local server. Export to a user-selected destination is a copy/export operation, not a change to the canonical managed object path.

## Lifecycle, migration and recovery boundaries

- Database and storage directories are independent siblings under the same per-user data root. A database reset or migration must never implicitly delete file objects.
- Reinstallation or application upgrades must preserve the data root. Uninstall must not silently remove customer data; data deletion/export is an explicit later workflow.
- Existing files are not automatically moved, overwritten, pruned or imported from hosted website storage.
- Disk-full, permission-denied, unavailable-directory and corrupt-object failures must be surfaced as errors; never report a successful upload/export when persistence failed.
- Local backup, restore, data export/migration and recovery are implemented and tested in Item 33. This item does not create backup copies inside the active storage root.
- The PostgreSQL wrapper's Windows process-shutdown caveat from Item 25 remains separate; this item does not approve or work around that database lifecycle issue.

## Verification

`desktop/storage/tests/local-data-directory.test.mjs` checks the per-user directory layout, platform permission policy and a real write/read/immutable-replacement round trip through the existing Dashboard storage module. The cross-platform workflow runs on Windows x64, macOS Intel and macOS Apple Silicon.

**Current result:** the initial cross-platform run confirmed that the existing shared storage adapter rejected Windows directories because it required POSIX `0700` mode bits. With explicit approval, the adapter now preserves that check on macOS/Linux and uses a strict SID-based NTFS DACL verifier on Windows. The Windows test also adds an unauthorized Users ACE and confirms that verification rejects it before the helper resets the directory to the approved allowlist. The updated Windows x64, macOS Intel and macOS Apple Silicon workflow is the acceptance check for this change; its result is reported separately from the earlier run.

The helper and tests are not yet wired into Electron startup. That integration belongs to Item 29, when the desktop shell is connected to the trusted local runtime. The proof does not claim backup/recovery, installer, upgrade/uninstall or full desktop acceptance; those remain later plan items.
