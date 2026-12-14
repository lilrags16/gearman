#!/usr/bin/env node
import process from 'node:process';
import { createUser, replaceUserPassword } from './app.mjs';
import { config } from './config.mjs';
import { openDatabase } from './database.mjs';
import { randomToken } from './security.mjs';

function option(name, fallback = '') {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] || fallback : fallback;
}

async function stdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8').replace(/[\r\n]+$/, '');
}

const command = process.argv[2];
const username = option('--username');
// Generate or read from stdin to keep passwords out of shell history
// and process arguments.
const generated = process.argv.includes('--generate');
const passwordFromStdin = process.argv.includes('--password-stdin');
if (!['create', 'password'].includes(command) || !username || (generated === passwordFromStdin)) {
  console.error('Usage:');
  console.error('  node server/manage-user.mjs create --username owner --display-name "Owner" (--generate|--password-stdin)');
  console.error('  node server/manage-user.mjs password --username owner (--generate|--password-stdin)');
  process.exit(2);
}

const password = generated ? randomToken(24) : await stdin();
const database = openDatabase(config.databasePath);
try {
  if (command === 'create') {
    const displayName = option('--display-name', username);
    const user = createUser(database, { username, displayName, password, mustChangePassword: true });
    console.log(`Created Gearman user ${user.username}.`);
  } else {
    replaceUserPassword(database, username, password, true);
    console.log(`Reset the password for ${username} and revoked existing sessions.`);
  }
  if (generated) console.log(`One-time password: ${password}`);
} finally {
  database.close();
}
