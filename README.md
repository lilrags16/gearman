# Gearman

[Open Gearman](https://bragsdale.net/tools/gearman/) · [Using Gearman](docs/USER_GUIDE.md) · [Development](docs/DEVELOPMENT.md) · [Server operations](docs/OPERATIONS.md)

Gearman tracks hands-on projects, from a car restoration to a workshop remodel. Each project has work orders, ordered checklists, dependencies, a parts budget, photos, notes, a calendar and a history. Keep projects private or invite a crew to work on selected jobs.

| I want to… | Start here |
| --- | --- |
| Sign in, add a passkey or plan a job | [User guide](docs/USER_GUIDE.md) |
| Track costs, orders and parts on hand | [Parts and costs](docs/USER_GUIDE.md#parts-and-costs) |
| Invite someone or handle a conflicting edit | [Working with a crew](docs/USER_GUIDE.md#working-with-a-crew) |
| Run my own copy | [Local setup](#local-setup) |
| Find code, configure the API or run tests | [Developer guide](docs/DEVELOPMENT.md) |
| Create an account or reset a password | [Account administration](docs/OPERATIONS.md#account-administration) |
| Deploy, check or roll back a release | [Server operations](docs/OPERATIONS.md) |
| Back up or restore the whole application | [SQLite backups and recovery](docs/OPERATIONS.md#sqlite-backups-and-recovery) |

## Local setup

Use Git, Bash, npm and **Node.js 22.12 or newer**. Node includes SQLite. Use a current desktop browser and a fresh profile for testing. Two processes run locally, the Node API and the React app served by Vite.

### Terminal 1 — API

Clone and install once.

```bash
git clone https://github.com/lilrags16/gearman.git
cd gearman
node --version
npm ci
```

Set these variables **in every new API or account-management shell** before running Gearman. This keeps development data outside the checkout and uses port 4295 to avoid the production service on 4195. The API and account commands read the process environment directly.

```bash
unset GEARMAN_DATABASE_PATH GEARMAN_API_BASE GEARMAN_APP_PATH
export GEARMAN_DATA_DIR="$HOME/.local/state/gearman-dev"
export GEARMAN_HOST=127.0.0.1 GEARMAN_PORT=4295
export GEARMAN_TRUSTED_ORIGIN=http://localhost:4173 GEARMAN_RP_ID=localhost
mkdir -p -m 700 "$GEARMAN_DATA_DIR"
```

Create the first local account once. Keep the generated password private.

```bash
npm run user:create -- --username owner --display-name "Shop Owner" --generate
```

Start the API in that same shell.

```bash
npm run server
```

### Terminal 2 — web app

From the repository root, start Vite with the matching API address.

```bash
GEARMAN_DEV_API=http://127.0.0.1:4295 npm run dev -- --host localhost --strictPort
```

Open [http://localhost:4173/tools/gearman/](http://localhost:4173/tools/gearman/). Use the exact hostname and port for cookies, origin checks and passkeys. Sign in as `owner`, replace the temporary password, and optionally choose **Add passkey**. Create a project, wait for **Saved to server**, and refresh to check persistence.

Stop both processes with Ctrl+C. To return later, repeat the environment setup and start the two servers. Your local database stays at `$HOME/.local/state/gearman-dev/gearman.sqlite`.

## Before pushing

```bash
npm test
npm run build
```

[GitHub Actions](.github/workflows/ci.yml) runs the tests and build on pull requests, pushes to `main` and manual runs. The `gearman-dist` artifact contains the frontend for 14 days. [Production deployment](docs/OPERATIONS.md#deploy-a-release) is manual and also requires the API.

## Data and privacy

The API saves workspaces, accounts, passkey public keys and project memberships in SQLite. This app needs a running API. The browser keeps a per-account IndexedDB cache, which persists after sign-out. Use separate browser profiles on shared computers.

**Export backup** downloads a readable JSON copy of the current workspace, including shared projects and photos. There is no JSON import screen. Use [SQLite snapshots](docs/OPERATIONS.md#sqlite-backups-and-recovery) for full recovery. Keep passwords, crew links, database files, exports and private photos out of Git, issues and CI logs.
