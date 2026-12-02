# Gearman

Gearman is a garage-friendly project tracker for cars, bikes, shop upgrades, and any other hands-on build. It keeps the plan, parts, photos, notes, and task dependencies together without requiring an account.

**Live app:** [bragsdale.net/tools/gearman](https://bragsdale.net/tools/gearman/)

## What it does

- Manages multiple projects from one project switcher
- Tracks work orders with status, priority, due dates, and nested steps
- Locks dependent tasks until their prerequisite work is complete
- Tracks part numbers, suppliers, fitment notes, purchase links, quantities, and unit costs
- Assigns or reassigns parts to work orders while preserving a general project list
- Separates parts into **Need to buy**, **Ordered**, and **On hand** procurement lanes
- Rolls every task's parts into one focused project shopping list with extended costs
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

Pushes to `main` run the test/build gate and retain the generated `dist/` directory as a workflow artifact. Production is served by Caddy from `/var/www/bragsdale.net/tools/gearman` on the bragsdale.net host.
