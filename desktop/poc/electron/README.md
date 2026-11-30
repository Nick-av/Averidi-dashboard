# Electron desktop-shell proof of concept

This is an isolated Item 24 experiment. It does not alter the hosted Next.js application, root dependencies, database, authentication, billing, worker, or customer workflows.

## Requirements

- Node.js 22 or later (the repository's root project remains pinned to Node 22)
- npm
- A Windows or macOS development machine for native packaging validation

## Run

```sh
cd desktop/poc/electron
npm install
npm test
npm start
npm run pack
```

The application opens a local Electron window using a private `averidi-poc://` protocol. The renderer has Node integration disabled, context isolation and Chromium sandboxing enabled, and navigation/window creation restricted. The packaged-directory build is a smoke test of Electron packaging on the current operating system.

## Scope boundary

This POC deliberately does not start Next.js, PostgreSQL, Prisma, the worker, or any Dashboard workflow. It is evidence for the desktop shell and packaging approach only. Item 25 must separately select and test the local database architecture. Later items must package the local Node 22 application runtime and worker, preserve the existing business logic, and implement offline authentication, storage, licensing, backup and updates.

## Selected direction

Use **Electron** for the desktop shell, with **electron-builder** for Windows NSIS and macOS DMG/ZIP packaging. Keep the existing Dashboard server and worker in a separately bundled Node 22 runtime rather than loading application native modules into Electron's own Node runtime. This avoids silently coupling the application's native modules and Prisma generation to Electron's embedded Node ABI. This runtime arrangement is a design constraint for later items, not implemented by this shell POC.
