# Running the Gearman server

[README](../README.md) · [Configuration](DEVELOPMENT.md#configuration) · [User guide](USER_GUIDE.md)

The production URL is [bragsdale.net/tools/gearman/](https://bragsdale.net/tools/gearman/). The instructions below assume Linux, systemd, Caddy, Bash and the paths in the tracked service. Use the [local setup](../README.md#local-setup) for development.

| Location | Contents |
| --- | --- |
| `/var/www/bragsdale.net/tools/gearman/` | Contents of the frontend build, including `index.html` and `assets/` |
| `/opt/gearman/releases/<commit>/` | Server source, package files and production dependencies |
| `/opt/gearman/current` | Symlink to the active server release |
| `/var/lib/gearman/gearman.sqlite` | Persistent database, writable by `www-data` |
| `/etc/systemd/system/gearman.service` | [API service](../deploy/gearman.service) |
| `/etc/caddy/Caddyfile` | Existing HTTPS site with [Gearman directives](../deploy/Caddyfile.snippet) |

## Deploy a release

GitHub Actions tests and builds each push to `main`. It retains the static bundle for 14 days. Deployment is a separate operation. Pick a commit with passing checks. Back up SQLite before upgrades and record the current release, static files and configuration for rollback.

### Build and stage

Use a clean checkout of the selected commit on the target platform. Use a normal build account with Node 22.12 or newer and npm on its PATH. The systemd unit expects a compatible executable at `/usr/local/bin/node22`. Adjust the unit and commands if your installation differs. The commands assume sudo access for installation and a shell that stops on errors.

```bash
set -e
release=$(git rev-parse HEAD)
npm ci
npm test
npm run build
stage=$(mktemp -d)
cp -R server package.json package-lock.json "$stage/"
npm ci --omit=dev --prefix "$stage"
```

Keep the shell open for the following commands. Stage the API outside the public web root. The data directory must remain writable for SQLite's journal and shared memory files. Use a new release directory for each commit.

```bash
sudo install -d -o www-data -g www-data -m 0750 /var/lib/gearman
sudo install -d -m 0755 /opt/gearman/releases
target="/opt/gearman/releases/$release"
sudo mkdir -m 0755 "$target"
sudo cp -R "$stage/." "$target/"
sudo chmod -R a+rX "$target"
sudo ln -s "$target" "/opt/gearman/current.$release"
sudo mv -Tf "/opt/gearman/current.$release" /opt/gearman/current
```

### Start the API and publish assets

On first install or when changing the service, review any host-specific settings before installing the [unit](../deploy/gearman.service). Its writable path must match the database directory. Skip the unit copy on routine updates if the unit is unchanged.

```bash
sudo install -m 0644 deploy/gearman.service /etc/systemd/system/gearman.service
sudo systemctl daemon-reload
sudo systemctl enable gearman.service
sudo systemctl restart gearman.service
curl -fsS --retry 10 --retry-connrefused --retry-delay 1 http://127.0.0.1:4195/tools/gearman/api/health
```

Wait for `{"ok":true}`. On a fresh installation, [create the first account](#account-administration). Publish the matching build after the API check passes. Copy hashed assets first, then replace the HTML entry point. Keep the preceding assets for clients with an older page open.

```bash
web=/var/www/bragsdale.net/tools/gearman
sudo install -d -m 0755 "$web/assets"
sudo install -m 0644 dist/assets/* "$web/assets/"
sudo install -m 0644 dist/favicon.svg dist/manifest.webmanifest "$web/"
sudo install -m 0644 dist/index.html "$web/index.html.new"
sudo mv -f "$web/index.html.new" "$web/index.html"
```

For the first installation or a proxy change, insert the [Caddy snippet](../deploy/Caddyfile.snippet) inside the `bragsdale.net` site before its final catch-all handler. The site needs a document root of `/var/www/bragsdale.net` and a file server for the static path. Preserve the API prefix, HTTPS and proxy-set `X-Real-IP`. Keep Node bound to loopback. The proxy allows 28 MB and Node limits workspace requests to 25 MiB. Treat logs containing invitation URLs as private.

```bash
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

### Verify and roll back

```bash
sudo systemctl is-active gearman.service
curl -fsSI https://bragsdale.net/tools/gearman/
curl -fsS https://bragsdale.net/tools/gearman/api/health
curl -fsS https://bragsdale.net/tools/gearman/api/session
```

Expect HTTP 200 for the page, `{"ok":true}` for health and `{"authenticated":false}` for an anonymous session. Check that the page loads its assets, then use a test account to verify sign-in, a saved project after refresh and sign-out. Health alone only checks that SQLite can execute a query.

- For startup failures, run `sudo journalctl -u gearman.service -n 80 --no-pager`. Check the Node executable, release symlink, dependency install, database ownership and systemd writable paths.
- If loopback works but HTTPS fails, check the Caddy route order and upstream port. A login 403 usually calls for comparing the public origin with [configuration](DEVELOPMENT.md#configuration).
- To roll back, confirm the previous server supports the current database schema. Point `/opt/gearman/current` back to the recorded release, restore the matching static bundle and any changed configuration, restart the API and repeat the checks. Preserve current data. Restoring an old database discards later writes.

## Account administration

On the production host, use the active release and the same database as the service. The examples set the database file explicitly. For local use, set the [development environment](../README.md#local-setup) and use `npm run user:create --` or `npm run user:password --` followed by the same options.

Create the first account in a private terminal. Replace the example username and display name as needed. Ownership is per project. The name `owner` grants no special site-wide privileges.

```bash
cd /opt/gearman/current
sudo -u www-data env GEARMAN_DATABASE_PATH=/var/lib/gearman/gearman.sqlite \
  /usr/local/bin/node22 server/manage-user.mjs create \
  --username owner --display-name "Shop Owner" --generate
```

For a verified account holder who has lost access, reset the recovery password and revoke all sessions.

```bash
cd /opt/gearman/current
sudo -u www-data env GEARMAN_DATABASE_PATH=/var/lib/gearman/gearman.sqlite \
  /usr/local/bin/node22 server/manage-user.mjs password --username owner --generate
```

- Deliver the generated temporary password privately. The account screen requires replacement before adding a passkey. Existing passkeys remain registered after a reset. Remove lost or unknown credentials through **Account & passkeys**.
- For automation, replace `--generate` with `--password-stdin` and pipe a secret from a trusted source. The CLI reads until EOF and strips trailing newlines. Avoid plaintext command arguments and logs.
- Usernames use 3–40 ASCII letters, digits, dots, dashes or underscores, starting with a letter or digit. They are stored lowercase. Display names use 1–80 characters on one line. Passwords use 12–200 characters.
- Five failed password attempts within 15 minutes trigger a 15-minute lock for that username and client address. Wait for the lock to expire. Crew members can create their own accounts through [one-time invitations](USER_GUIDE.md#working-with-a-crew).

## SQLite backups and recovery

Schedule snapshots separately and take one before upgrades. The repository has no backup scheduler. Store encrypted copies off the server with restricted access. Backups contain every user's project data, password hashes, passkey records and session information. The user's JSON export cannot rebuild the server.

### Create and verify a snapshot

SQLite uses write-ahead logging. A live copy of the main file alone can omit committed writes. This example uses the bundled Node SQLite module and `VACUUM INTO` to make a consistent snapshot while Gearman runs. It opens the source read-only and creates a fresh output directory each time.

```bash
set -e
sudo install -d -m 0700 /var/backups/gearman
snapshot=$(sudo mktemp -d /var/backups/gearman/snapshot.XXXXXXXX)
sudo /usr/local/bin/node22 --input-type=module - /var/lib/gearman/gearman.sqlite "$snapshot/gearman.sqlite" <<'NODE'
import { DatabaseSync } from 'node:sqlite';
const [source, destination] = process.argv.slice(2);
const db = new DatabaseSync(source, { readOnly: true });
db.prepare('VACUUM INTO ?').run(destination);
db.close();
const copy = new DatabaseSync(destination, { readOnly: true });
const checks = copy.prepare('PRAGMA integrity_check').all();
const violations = copy.prepare('PRAGMA foreign_key_check').all();
copy.close();
if (checks.length !== 1 || checks[0].integrity_check !== 'ok' || violations.length) {
  throw new Error('Snapshot validation failed');
}
console.log('Verified', destination);
NODE
```

Record the verified file path, date and deployed commit together. Test restores periodically in an isolated environment with a separate database path and loopback port.

### Restore a snapshot

1. Confirm the recovery point with the operator. Verify the snapshot on an isolated copy first. A restore affects **every account** and can revive old passwords, passkeys and memberships. Review changes since the backup before allowing access.
2. Put the site into maintenance, stop other writers including account commands, and run `sudo systemctl stop gearman.service`. Confirm it is inactive. Preserve the current data directory, including any `-wal` and `-shm` files, under a separate private path.
3. Create a fresh `/var/lib/gearman` owned by `www-data:www-data` with mode `0750`. Copy the verified file into it as `gearman.sqlite` owned by that user and group with mode `0640`. Keep the original snapshot unchanged. Never pair a restored database with old journal files.
4. Before reopening access, clear sessions, pending passkey challenges and outstanding invitations in the **restored copy**. Run the following only with Gearman stopped and the database path verified.

```bash
sudo -u www-data /usr/local/bin/node22 --input-type=module - /var/lib/gearman/gearman.sqlite <<'NODE'
import { accessSync, constants } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
const file = process.argv[2];
accessSync(file, constants.R_OK | constants.W_OK);
const db = new DatabaseSync(file);
db.exec('BEGIN IMMEDIATE; DELETE FROM sessions; DELETE FROM webauthn_challenges; DELETE FROM project_invites; COMMIT;');
db.close();
NODE
```

5. Start the compatible release with `sudo systemctl start gearman.service`. Repeat the [verification checks](#verify-and-roll-back), review project access and confirm expected projects and photos. Have users close stale tabs and sign in again. Reissue needed crew links. If validation fails, stop the service and return the original data directory and matching release together.
