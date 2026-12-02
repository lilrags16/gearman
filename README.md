# Gearman

Gearman is a garage-friendly project tracker for cars, bikes, shop upgrades, and any other hands-on build. It keeps the plan, parts, photos, notes, and task dependencies together without requiring an account.

**Live app:** [bragsdale.net/tools/gearman](https://bragsdale.net/tools/gearman/)

## What it does

- Manages multiple projects from one project switcher
- Tracks work orders with status, priority, due dates, and nested steps
- Locks dependent tasks until their prerequisite work is complete
- Rolls every task's materials into one project shopping list
- Stores task photos and timestamped shop notes
- Exports the entire workspace as a JSON backup
- Adapts to phones, tablets, and desktop screens

## Data and privacy

Project data is stored in the browser's IndexedDB database. Nothing is sent to a server, and no login is required. That also means data does not automatically sync between browsers or devices. Use **Export backup** before clearing browser storage or moving to another device.

## Development

Gearman requires Node.js 22.12 or newer.

```bash
npm ci
npm run dev
```

The production build is configured for the `/tools/gearman/` base path:

```bash
npm test
npm run build
```

## Deployment

Pushes to `main` run the test/build gate and deploy the generated `dist/` directory to `/var/www/bragsdale.net/tools/gearman` over the repository's configured deployment connection. The workflow then checks the public URL before completing.
