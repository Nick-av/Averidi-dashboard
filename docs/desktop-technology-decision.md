# Desktop technology decision — implementation-plan item 24

**Repository:** Nick-av/Averidi-dashboard  
**Branch:** app-creation  
**Decision scope:** desktop framework and Windows/macOS packaging approach only  
**Evidence baseline:** Item 23 assessment and current source tree inspected for Item 24

## 1. Decision

Select **Electron** as the Windows/macOS desktop application shell and **electron-builder** as the initial packaging toolchain.

The selection is conditional on a specific process boundary: Electron hosts the native window and trusted desktop lifecycle; the existing Dashboard application server and worker must run as separately packaged **Node.js 22** processes. Do not load the Dashboard's Prisma client, DuckDB, Sharp, resvg or other application-native modules into Electron's embedded Node runtime.

This is the best fit for the current repository because it already depends heavily on Node.js, Next.js server routes, native Node packages and a separate Node worker. Electron provides a bundled Chromium renderer and Node-capable main process with a mature packaging ecosystem. It avoids introducing Rust or Go as a second application backend language and avoids depending on the operating system's installed WebView version for the Dashboard UI.

The Electron shell POC is in desktop/poc/electron/. It is intentionally isolated from the root application dependencies and product runtime.

## 2. Repository constraints that determine the choice

The existing application is not a static website:

- Next.js App Router requires a local Node server for server routes and server-side modules.
- The root project targets Node.js 22 (engines >=22 <23); the release builder explicitly rejects other Node major versions.
- Prisma is generated for PostgreSQL and the current data boundary rejects other database protocols. Item 25 must solve the local database separately.
- The application includes native or platform-sensitive dependencies: DuckDB Node bindings, sharp, @resvg/resvg-js, and Prisma's generated runtime.
- The worker is a separate Node process with durable queue and lease behaviour.
- The offline desktop must use local data, storage and processing; a remote hosted URL in a desktop window is not acceptable.

A desktop framework must therefore accommodate a local server and worker, platform-specific native modules, a secure local UI boundary, app lifecycle management and Windows/macOS installers.

## 3. Framework comparison

| Candidate | Existing-stack compatibility | Security and runtime model | Maintenance / packaging | Assessment |
| --- | --- | --- | --- | --- |
| **Electron** | Strongest direct fit for the React/Next.js UI and Node ecosystem. The app server and worker can remain Node processes. Native modules still need target-specific packaging and ABI validation. | Bundled Chromium gives a consistent renderer. The main process is privileged, so renderer sandboxing, context isolation, disabled Node integration, restrictive navigation and narrow IPC are mandatory. | Mature Windows/macOS distribution ecosystem. electron-builder supports NSIS on Windows and DMG/ZIP on macOS. Bundles are larger because Chromium is included; Electron, Chromium and Node security updates become an ongoing release responsibility. | **Selected.** Lowest architectural friction for this Node-heavy product and predictable rendering. |
| **Tauri 2** | Web frontend support is good. Local Node services would need a packaged Node sidecar or embedded runtime; the Rust host would be an additional language and IPC boundary. | Rust host and capability permissions provide a strong security model; uses OS WebViews (WebView2 on Windows, WKWebView on macOS), so rendering/runtime differences need platform testing. | Smaller shell distribution, but sidecar lifecycle, IPC, signing and native dependency packaging remain product responsibilities. | Strong alternative if package size becomes a decisive constraint, but adds Rust and sidecar complexity without removing the need to ship Node 22. |
| **Wails** | Web UI supported, but the host is Go. The Next.js server and worker still need a Node sidecar. | Go/native host plus OS WebView; explicit bridge/API design required. | Windows/macOS packaging supported, but a Go host and Node sidecar create two runtime stacks. | No material advantage over Tauri for this existing Node application. |
| **Neutralino** | Can host web UI but does not provide a comparable integrated Node application runtime. Node server/worker still need external packaged runtimes and process management. | Small native bridge; privileged APIs need a carefully constrained boundary. | Small shell footprint, but more integration work is pushed onto this project. | Too minimal for a local full-stack application with worker and native Node dependencies. |
| **NW.js** | Node integration is close to the existing ecosystem. | Chromium/Node integration requires a carefully hardened renderer boundary. | Bundled Chromium/Node and packaging overlap with Electron, with a less compelling fit for this project. | Electron has the clearer ecosystem and security guidance for this use case. |

### Trade-offs

Electron is not selected because it is the smallest or lightest option. It is selected because the dominant complexity is not drawing a window: it is running the existing server-side Node application, worker and native dependencies locally without rewriting the business layer. Electron's larger distribution and bundled Chromium are accepted trade-offs for a consistent renderer and mature ecosystem.

Tauri remains a viable alternative if later measured package-size or memory requirements justify introducing Rust and a separately managed Node sidecar. Reconsideration should be based on a working cross-platform comparison, not generic empty-window benchmark sizes.

## 4. Packaging decision

Use **electron-builder 26.x stable** for the initial packaging path:

- Windows: NSIS installer; per-user installation by default, with the installer allowing the customer to choose an installation directory.
- macOS: DMG for direct installation and ZIP for update/distribution workflows.
- Build on native Windows and macOS runners for the matching target; do not treat cross-compilation from Linux as proof of native installer correctness.
- Keep code signing and macOS notarization credentials outside source control and inject them only in the later authorized release pipeline.
- Keep auto-update implementation and signing/integrity policy in Item 32, not in this proof of concept.
- Keep branded application icons and final product identity pending review of the existing Averidi logo assets. The POC uses no production icon.

The POC pins Electron 45.5.0 (stable release dated 24 November 2026) and electron-builder 26.18.0 in its isolated package manifest. These are proof-of-concept pins, not a permanent release policy. The desktop release process must track supported Electron security releases and validate upgrades before distribution.

## 5. Runtime and native-module boundary

Electron 45 embeds Node.js 24.22.3, while the current Dashboard release builder and package engine target Node.js 22. The application must not assume Electron's embedded Node is a drop-in replacement.

The selected architecture is:

1. Electron main process owns the window, application lifecycle, local protocol and narrowly scoped desktop IPC.
2. A separately packaged Node.js 22 runtime launches the existing Next.js server locally.
3. The same packaged Node.js 22 runtime launches the existing worker as a separate child process.
4. The local server and worker use only the local database/storage architecture selected and tested in Items 25–28.
5. The renderer connects only to the app's authenticated local origin. It receives no general filesystem, shell or arbitrary process API.
6. Native modules and Prisma artifacts are installed/built and verified for each target OS and CPU architecture against Node.js 22.
7. The Electron renderer is sandboxed with Node integration disabled and context isolation enabled. Any future preload bridge must expose only specific validated operations and must verify IPC sender identity.

This avoids coupling Prisma, DuckDB, Sharp and resvg to Electron's embedded Node ABI. The Node 22 sidecar is a deliberate packaging cost and must be included in later bundle-size and startup measurements.

## 6. Proof of concept

The isolated POC at desktop/poc/electron/ demonstrates:

- Electron main process and a native desktop window.
- A private secure custom application protocol serving only the packaged local entry page.
- Renderer settings with Node integration disabled, context isolation enabled, sandboxing enabled and web security enabled.
- Navigation and new-window restrictions.
- A restrictive Content Security Policy and no-store response.
- electron-builder configuration for Windows NSIS and macOS DMG/ZIP.
- Node built-in regression tests for the shell security configuration and scope boundary.
- A native-platform CI matrix that runs the POC tests and creates an unpacked package on Windows and macOS.

The POC does **not** start Next.js, PostgreSQL, Prisma or the worker. It does not demonstrate offline Dashboard workflows, local authentication, database compatibility, native-module compatibility, signing/notarization or final installer behaviour. Those are explicitly later items.

## 7. Acceptance and remaining gates

| Requirement | Item 24 result |
| --- | --- |
| Compare suitable frameworks | Completed in this decision record |
| Compare Windows/macOS packaging | Completed; NSIS and DMG/ZIP selected |
| Provide working technical proof of concept | Electron shell source, isolated package manifest, security tests and native-platform packaging CI added |
| Avoid changing existing product behaviour | No root application code, dependencies, database, business logic, billing, permissions or customer workflows changed |
| Select local database | **Not part of Item 24**; remains Item 25 |
| Prove complete offline Dashboard | **Not part of Item 24**; later implementation and acceptance items |
| Build and launch on Windows/macOS | Pending successful native-platform CI runs |
| Production signing, notarization, distribution | Deferred to release preparation and authorized production stages |

## 8. References

- Electron stable releases: https://releases.electronjs.org/
- Electron security guidance: https://www.electronjs.org/docs/latest/tutorial/security/
- Electron code signing: https://www.electronjs.org/docs/latest/tutorial/code-signing
- electron-builder Windows/macOS packaging: https://www.electron.build/
- Tauri Node.js sidecar guide: https://v2.tauri.app/learn/sidecar-nodejs/
- Tauri external binary guide: https://tauri.app/develop/sidecar/

**Decision status:** Electron + electron-builder selected for the next desktop implementation stages, subject to successful Windows/macOS POC CI. Item 25 remains a separate database decision. No production or staging resources were accessed or changed.
