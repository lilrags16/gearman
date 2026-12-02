# Gearman

Gearman is a garage-friendly project tracker for cars, bikes, shop upgrades, and any other hands-on build. It keeps the plan, parts, photos, notes, and task dependencies together behind a private owner account.

**Live app:** [bragsdale.net/tools/gearman](https://bragsdale.net/tools/gearman/)

## What it does

- Manages multiple projects from one project switcher
- Tracks work orders with status, priority, due dates, and ordered subtasks
- Gives subtasks their own notes, target dates, progress, reordering, and batch entry
- Assigns work orders to the owner or a member of the project crew
- Locks dependent tasks until their prerequisite work is complete
- Tracks part numbers, suppliers, fitment notes, purchase links, quantities, and unit costs
- Assigns or reassigns parts to work orders while preserving a general project list
- Separates parts into **Need to buy**, **Ordered**, and **On hand** procurement lanes
- Rolls every task's parts into one focused project shopping list with extended costs
- Stores task photos and timestamped shop notes
- Turns any work order into a reusable personal template and includes four garage-ready starters
- Shows task and subtask deadlines on a responsive shop calendar
- Keeps a project history of task, part, assignment, template, and project changes
- Shares selected projects through expiring, one-time crew links without exposing private projects
- Lets an invited collaborator create an account, edit the shared project, and enroll a passkey
- Detects stale shared-project edits before they overwrite a crewmate's newer work
- Supports a password recovery login and phishing-resistant passkeys
- Syncs the workspace between signed-in devices through server-side SQLite
- Exports the entire workspace as a JSON backup
- Adapts to phones, tablets, and desktop screens

## Data and privacy

Project data is stored in `/var/lib/gearman/gearman.sqlite` on the server. Projects are private to their account until their owner creates a one-time crew link. A shared project has one canonical copy with an owner and editors; every other project remains isolated. The browser keeps a local IndexedDB cache so an existing pre-account workspace can be migrated on first sign-in, but SQLite is the source of truth after that migration. Use **Export backup** for a portable JSON copy.

Crew links expire after seven days and stop working as soon as one person accepts. New accounts can only be created from a valid invitation. Removing a crew member revokes server access and clears that member's task assignments. Shared writes carry a project revision, so a stale browser receives a conflict instead of silently overwriting current work.

Passwords are hashed with scrypt. Sign-in sessions use opaque, random HttpOnly/Secure cookies, writes require a same-origin CSRF token, and repeated password failures are rate-limited. Passkeys use WebAuthn with required user verification and are scoped to `bragsdale.net`.

## Architecture

- React and Vite frontend at `/tools/gearman/`
- Small Node.js HTTP API at `/tools/gearman/api/*`
- SQLite private workspaces, canonical shared projects, memberships, invitations, accounts, sessions, and passkeys
- `@simplewebauthn/server` for WebAuthn verification
- Caddy reverse proxy and a hardened systemd service

## Development

Gearman requires Node.js 22.12 or newer.

```bash
npm ci
npm run dev
```

The Vite development server proxies API calls to `127.0.0.1:4195`. In another terminal, create a local owner and run the API:

```bash
export GEARMAN_DATA_DIR=/tmp/gearman-local-data
export GEARMAN_TRUSTED_ORIGIN=http://127.0.0.1:4173
export GEARMAN_RP_ID=127.0.0.1
printf '%s' 'choose-a-local-password' | npm run user:create -- \
  --username owner --display-name 'Shop Owner' --password-stdin
npm run server
```

The production build is configured for the `/tools/gearman/` base path:

```bash
npm test
npm run build
```

`npm test` runs both the frontend unit suite and API integration tests. The test suite covers dependencies, procurement, subtask and template normalization, session protection, CSRF rejection, password rotation, passkey enrollment policy, SQLite persistence, one-time invitations, canonical shared updates, access revocation, and collaborative write conflicts.

## Account administration

Create an owner with a generated one-time password:

```bash
sudo -u www-data GEARMAN_DATA_DIR=/var/lib/gearman \
  /usr/local/bin/node22 server/manage-user.mjs create \
  --username owner --display-name 'Shop Owner' --generate
```

Reset a locked-out owner's recovery password and revoke existing sessions:

```bash
sudo -u www-data GEARMAN_DATA_DIR=/var/lib/gearman \
  /usr/local/bin/node22 server/manage-user.mjs password \
  --username owner --generate
```

Generated passwords are one-time values: Gearman requires the user to replace one before passkey enrollment.

## Deployment

Pushes to `main` run the test/build gate and retain the generated `dist/` directory as a workflow artifact. Production assets are served from `/var/www/bragsdale.net/tools/gearman`; the API runs from `/opt/gearman/current`; durable state lives in `/var/lib/gearman`. The tracked [systemd unit](deploy/gearman.service) and [Caddy snippet](deploy/Caddyfile.snippet) document the host integration.
