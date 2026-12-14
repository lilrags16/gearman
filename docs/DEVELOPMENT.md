# Developing Gearman

[Local setup](../README.md#local-setup) · [User guide](USER_GUIDE.md) · [Deployment and recovery](OPERATIONS.md)

Run the two processes in the README first. The React client and API share a browser origin. Vite forwards `/tools/gearman/api/*` to Node during development. Caddy handles the same path in production. The API serves JSON and opens SQLite at startup.

## Where to change things

| Area | Files and responsibilities |
| --- | --- |
| Sign-in and invitations | [AuthApp.jsx](../src/AuthApp.jsx) checks the session and preserves invitations through sign-in. [AccountDialog.jsx](../src/components/AccountDialog.jsx) handles recovery passwords and passkeys. |
| Projects and saving | [App.jsx](../src/App.jsx) owns workspace state, history, part placement, export and the save queue. [storage.js](../src/lib/storage.js) manages the IndexedDB cache. |
| Work orders | [TaskDrawer.jsx](../src/components/TaskDrawer.jsx) edits a draft. [TaskCard.jsx](../src/components/TaskCard.jsx) shows progress. [utils.js](../src/lib/utils.js) handles dependencies, procurement, metrics, dates and image compression. |
| Project views | [MaterialsView](../src/components/MaterialsView.jsx), [CalendarView](../src/components/CalendarView.jsx), [ActivityView](../src/components/ActivityView.jsx) and [ShareDialog](../src/components/ShareDialog.jsx) use the selected project. [styles.css](../src/styles.css) contains responsive rules. |
| Example data | [seed.js](../src/lib/seed.js) supplies first-run projects. [templates.js](../src/lib/templates.js) defines starters, captures templates and generates fresh task and part IDs. |
| HTTP | [api.js](../src/lib/api.js) is the browser client. [index.mjs](../server/index.mjs) starts and stops Node. [app.mjs](../server/app.mjs) implements routing, access checks, WebAuthn and workspace transactions. |
| Accounts and storage | [security.mjs](../server/security.mjs) handles scrypt, tokens and validation. [manage-user.mjs](../server/manage-user.mjs) manages accounts. [database.mjs](../server/database.mjs) owns the schema and transaction wrapper. |

## Configuration

Set variables in the shell or systemd before starting the process. Restart after changing them. [Server defaults](../server/config.mjs) target the deployed site. The CLI uses the same database resolution as the API.

| Variable | Default | Purpose |
| --- | --- | --- |
| `GEARMAN_HOST` | `127.0.0.1` | API bind address. Keep behind the reverse proxy. |
| `GEARMAN_PORT` | `4195` | API port. The local guide uses `4295`. |
| `GEARMAN_DATA_DIR` | `/var/lib/gearman` | Directory for `gearman.sqlite` and SQLite sidecar files. |
| `GEARMAN_DATABASE_PATH` | Unset | Explicit database file, overriding the directory setting. |
| `GEARMAN_API_BASE` | `/tools/gearman/api` | API prefix without a trailing slash. |
| `GEARMAN_APP_PATH` | `/tools/gearman/` | Cookie scope and invitation path with trailing slash. |
| `GEARMAN_TRUSTED_ORIGIN` | `https://bragsdale.net` | Exact browser origin, including any nonstandard port, without a path or trailing slash. |
| `GEARMAN_RP_ID` | `bragsdale.net` | WebAuthn relying party domain, without scheme, port or path. Use `localhost` for development. |
| `GEARMAN_RP_NAME` | `Gearman` | Display name for passkey enrollment. |
| `GEARMAN_DEV_API` | `http://127.0.0.1:4195` | [Vite](../vite.config.js) proxy target, set in the frontend shell. |

For another host use HTTPS and update the origin, relying party ID, reverse proxy and systemd environment together. Passkeys are scoped to the relying party. Keep recovery passwords available before moving domains. A path change also requires updating the Vite base and proxy, [HTML](../index.html), [manifest](../public/manifest.webmanifest), Caddy routes, health checks and cookie scope. Rebuild the frontend.

## Request and save flow

1. `GET /session` returns the sign-in state. Password sign-in uses `POST /session/password`. Passkey sign-in and registration each request options, prompt the authenticator, then verify the response. Challenges last five minutes and require user verification. One browser flow can be pending at a time.
2. The API checks the exact origin on mutations. Authenticated writes also carry the session's `X-CSRF-Token`. The opaque cookie is Secure, HttpOnly and SameSite=Strict with a fixed 30-day expiry. SQLite stores its digest. Use the client in [api.js](../src/lib/api.js) for request bodies and paths.
3. `GET /workspace` merges personal data and shared projects based on current membership. A successful `workspace: null` permits a browser cache or sample data. An empty project list is intentional. The legacy IndexedDB `main` record can be claimed by one account. A failed network request shows an error.
4. The client waits 350 ms after a change and queues `PUT /workspace` snapshots. Each includes all visible projects, even if only one part changed. `changedProjectIds` selects shared projects to write. An empty list writes only personal state. Omitting the field considers every submitted shared project.
5. Shared content changes require the current `collaboration.revision`. One transaction updates changed shared rows and the personal snapshot. A stale change returns `409 PROJECT_CONFLICT`. A stale membership returns `409 PROJECT_ACCESS_CHANGED`. The client pauses autosave and offers a full reload. Private snapshots use last-write-wins. [Save recovery](USER_GUIDE.md#save-problems-and-exports) explains what to preserve first.

When adding fields, supply defaults for older records, update editors and decide what templates should copy. Preserve unknown project fields and keep each part ID in one list. Changes to existing SQLite columns need an explicit migration. Run synchronous transactions only. The schema creation statements leave existing columns untouched.

## Tests and troubleshooting

From the repository root, run `npm ci` after a clean checkout or lockfile change. Run `npm test` and `npm run build` before pushing. To isolate failures, run the suites separately.

```bash
npx vitest run
node --test server/*.test.mjs
```

Vitest covers project logic and templates. Node tests run against disposable SQLite databases on loopback, covering sessions, CSRF, persistence, password rotation, invitations, revocation and conflicts. For UI changes, check desktop and mobile layouts, save and reload a project, move a part between tasks, and try a shared edit from two browser profiles. Verify actual passkey enrollment and sign-in with a compatible authenticator.

Check the Vite proxy while both local processes run.

```bash
curl -fsS http://localhost:4173/tools/gearman/api/health
curl -fsS http://localhost:4173/tools/gearman/api/session
```

Expect `{"ok":true}` and `{"authenticated":false}` without a cookie. For a proxy error check port 4295 directly and the Vite process environment. For a 403 check the exact browser origin and reload the session. For a missing `node:sqlite` module check `node --version` in both shells. Node 22 can print an experimental SQLite warning even when the database works.
