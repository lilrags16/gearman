import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createRequestHandler, createUser } from './app.mjs';
import { openDatabase } from './database.mjs';

// Node fetch has no browser cookie jar. Replay just the name and value
// and keep each simulated user's session separate.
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
  assert.deepEqual((await response.json()).workspace, { ...workspace, version: 3, templates: [] });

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

test('one-time crew invites share a canonical project and reject stale writes', async (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'gearman-collaboration-test-'));
  const database = openDatabase(path.join(directory, 'test.sqlite'));
  createUser(database, {
    username: 'owner',
    displayName: 'Shop Owner',
    password: 'temporary test password',
    mustChangePassword: false,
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

  let response = await fetch(`${base}/session/password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: config.trustedOrigin },
    body: JSON.stringify({ username: 'owner', password: 'temporary test password' }),
  });
  const ownerCookie = firstCookie(response);
  const ownerSession = await response.json();
  const project = {
    id: 'project-shared',
    name: 'Shared C10',
    color: '#f28c28',
    tasks: [],
    unassignedMaterials: [],
  };
  const workspace = { version: 3, activeProjectId: project.id, projects: [project], templates: [] };
  response = await fetch(`${base}/workspace`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Origin: config.trustedOrigin,
      Cookie: ownerCookie,
      'X-CSRF-Token': ownerSession.csrfToken,
    },
    body: JSON.stringify({ workspace }),
  });
  assert.equal(response.status, 200);

  response = await fetch(`${base}/projects/${project.id}/invites`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: config.trustedOrigin,
      Cookie: ownerCookie,
      'X-CSRF-Token': ownerSession.csrfToken,
    },
    body: JSON.stringify({ project }),
  });
  assert.equal(response.status, 201);
  const invitation = await response.json();
  const token = new URL(invitation.inviteUrl).searchParams.get('invite');
  assert.equal(invitation.workspace.projects[0].collaboration.role, 'owner');
  assert.equal(invitation.workspace.projects[0].collaboration.members.length, 1);
  assert.equal(JSON.parse(database.prepare('SELECT data_json AS dataJson FROM workspaces WHERE user_id=?')
    .get(ownerSession.user.id).dataJson).projects.length, 0);

  response = await fetch(`${base}/invites/${token}`);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).invite.projectName, 'Shared C10');

  response = await fetch(`${base}/invites/${token}/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: config.trustedOrigin },
    body: JSON.stringify({
      username: 'helper',
      displayName: 'Garage Helper',
      password: 'a strong helper password',
    }),
  });
  assert.equal(response.status, 201);
  const helperCookie = firstCookie(response);
  const helperSession = await response.json();
  assert.equal(helperSession.user.username, 'helper');

  response = await fetch(`${base}/invites/${token}`);
  assert.equal(response.status, 404);

  response = await fetch(`${base}/workspace`, { headers: { Cookie: helperCookie } });
  const helperWorkspaceResult = await response.json();
  const helperProject = helperWorkspaceResult.workspace.projects[0];
  assert.equal(helperProject.collaboration.role, 'editor');
  assert.equal(helperProject.collaboration.members.length, 2);

  helperProject.name = 'Shared C10 Updated';
  response = await fetch(`${base}/workspace`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Origin: config.trustedOrigin,
      Cookie: helperCookie,
      'X-CSRF-Token': helperSession.csrfToken,
    },
    body: JSON.stringify({ workspace: helperWorkspaceResult.workspace }),
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).sharedRevisions[project.id], 2);

  response = await fetch(`${base}/workspace`, { headers: { Cookie: ownerCookie } });
  const currentOwnerWorkspace = await response.json();
  assert.equal(currentOwnerWorkspace.workspace.projects[0].name, 'Shared C10 Updated');

  // Save the same stale view twice. Personal edits should succeed, while
  // an explicit shared change must produce a conflict.
  const staleWorkspace = invitation.workspace;
  response = await fetch(`${base}/workspace`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Origin: config.trustedOrigin,
      Cookie: ownerCookie,
      'X-CSRF-Token': ownerSession.csrfToken,
    },
    body: JSON.stringify({ workspace: staleWorkspace, changedProjectIds: [] }),
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).workspace.projects[0].name, 'Shared C10 Updated');

  staleWorkspace.projects[0].name = 'Stale owner edit';
  response = await fetch(`${base}/workspace`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Origin: config.trustedOrigin,
      Cookie: ownerCookie,
      'X-CSRF-Token': ownerSession.csrfToken,
    },
    body: JSON.stringify({ workspace: staleWorkspace, changedProjectIds: [project.id] }),
  });
  assert.equal(response.status, 409);
  const conflict = await response.json();
  assert.equal(conflict.code, 'PROJECT_CONFLICT');
  assert.equal(conflict.currentRevision, 2);

  response = await fetch(`${base}/projects/${project.id}/members/${helperSession.user.id}`, {
    method: 'DELETE',
    headers: {
      Origin: config.trustedOrigin,
      Cookie: ownerCookie,
      'X-CSRF-Token': ownerSession.csrfToken,
    },
  });
  assert.equal(response.status, 200);

  response = await fetch(`${base}/workspace`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Origin: config.trustedOrigin,
      Cookie: helperCookie,
      'X-CSRF-Token': helperSession.csrfToken,
    },
    body: JSON.stringify({ workspace: helperWorkspaceResult.workspace }),
  });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, 'PROJECT_ACCESS_CHANGED');

  response = await fetch(`${base}/workspace`, { headers: { Cookie: helperCookie } });
  assert.equal((await response.json()).workspace.projects.length, 0);
});
