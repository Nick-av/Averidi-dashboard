# Codespaces local-authentication preview

The Codespaces preview now uses the same local email/password authentication as the Dashboard application. The previous external identity-provider fixture, callback routing, identity containers and TLS sidecar have been removed.

Run `npm run dev:setup`, then `npm run dev:codespaces:setup` and `npm run dev:serve -- --codespaces`. Setup provisions a verified local developer account and one preview workspace in the isolated Dashboard development database. The generated email and password are printed to the terminal. Port 3000 should remain Private.

The preview launcher enables BETA only for the generated preview workspace. It does not alter production settings, create external identity infrastructure, connect another Averidi application or enable billing/connectors.

The new local-auth preview still requires execution in the user's Codespace to confirm forwarded-port behavior. The test suite validates local settings, origin restrictions and workspace scoping; it does not claim that the live Codespace browser run has been performed.
