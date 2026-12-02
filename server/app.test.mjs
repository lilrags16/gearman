import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createRequestHandler, createUser } from './app.mjs';
import { openDatabase } from './database.mjs';

function firstCookie(response) {
  const values = response.headers.getSetCookie();
  return values[0]?.split(';', 1)[0] || '';
}

test('password sessions protect and persist a SQLite workspace', async (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'gearman-test-'));
  const database = openDatabase(path.join(directory, 'test.sqlite'));
  createUser(database, {
    username: 'owner',
    displayName: 'Shop Owner',
    password: 'temporary test password',
    mustChangePassword: true,
  });

  const config = {
    port: 0,
    host: '127.0.0.1',
    dataDirectory: directory,
    databasePath: path.join(directory, 'test.sqlite'),
    basePath: '/api',
    appPath: '/',
    trustedOrigin: 'http://127.0.0.1',
    rpId: '127.0.0.1',
    rpName: 'Gearman Test',
    sessionDays: 30,
    challengeSeconds: 300,
    maxWorkspaceBytes: 1024 * 1024,
  };
  const server = http.createServer(createRequestHandler({ database, config }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api`;

  context.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    database.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  let response = await fetch(`${base}/session`);
  assert.deepEqual(await response.json(), { authenticated: false });

  response = await fetch(`${base}/session/password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://malicious.invalid' },
    body: JSON.stringify({ username: 'owner', password: 'temporary test password' }),
  });
  assert.equal(response.status, 403);

  response = await fetch(`${base}/session/password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: config.trustedOrigin },
    body: JSON.stringify({ username: 'owner', password: 'temporary test password' }),
  });
  assert.equal(response.status, 200);
  const sessionCookie = firstCookie(response);
  const session = await response.json();
  assert.equal(session.authenticated, true);
  assert.equal(session.user.mustChangePassword, true);

  response = await fetch(`${base}/workspace`, { headers: { Cookie: sessionCookie } });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).workspace, null);

  const workspace = { version: 2, activeProjectId: 'project-1', projects: [{ id: 'project-1', tasks: [] }] };
  response = await fetch(`${base}/workspace`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Origin: config.trustedOrigin,
      Cookie: sessionCookie,
      'X-CSRF-Token': session.csrfToken,
    },
    body: JSON.stringify({ workspace }),
  });
  assert.equal(response.status, 200);

  response = await fetch(`${base}/workspace`, { headers: { Cookie: sessionCookie } });
  assert.deepEqual((await response.json()).workspace, workspace);

  response = await fetch(`${base}/passkeys/registration/options`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: config.trustedOrigin,
      Cookie: sessionCookie,
      'X-CSRF-Token': session.csrfToken,
    },
    body: '{}',
  });
  assert.equal(response.status, 403);

  response = await fetch(`${base}/session/password/change`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: config.trustedOrigin,
      Cookie: sessionCookie,
      'X-CSRF-Token': session.csrfToken,
    },
    body: JSON.stringify({
      currentPassword: 'temporary test password',
      newPassword: 'a new and long test password',
    }),
  });
  assert.equal(response.status, 200);
  const changedSession = await response.json();
  assert.equal(changedSession.user.mustChangePassword, false);

  response = await fetch(`${base}/passkeys/registration/options`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: config.trustedOrigin,
      Cookie: sessionCookie,
      'X-CSRF-Token': session.csrfToken,
    },
    body: '{}',
  });
  assert.equal(response.status, 200);
  const registration = await response.json();
  assert.equal(registration.options.rp.id, '127.0.0.1');
  assert.equal(registration.options.authenticatorSelection.userVerification, 'required');
});
