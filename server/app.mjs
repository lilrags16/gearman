import { randomUUID } from 'node:crypto';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { cleanExpired } from './database.mjs';
import {
  assertPassword,
  cookie,
  hashPassword,
  normalizeDisplayName,
  normalizePasskeyLabel,
  normalizeUsername,
  parseCookies,
  randomToken,
  safeEqual,
  sha256,
  verifyPassword,
} from './security.mjs';

const SESSION_COOKIE = 'gearman_session';
const FLOW_COOKIE = 'gearman_passkey_flow';
const LOGIN_WINDOW_SECONDS = 15 * 60;
const LOGIN_MAX_ATTEMPTS = 5;
const LOGIN_LOCK_SECONDS = 15 * 60;
const MAX_CHALLENGES = 2_048;
const dummyPasswordHash = hashPassword('Gearman timing equalizer password');

export class ApiError extends Error {
  constructor(status, message, headers = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.headers = headers;
  }
}

function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}

function nowIso() {
  return new Date().toISOString();
}

function routePath(pathname, basePath) {
  if (pathname === basePath) return '/';
  if (!pathname.startsWith(`${basePath}/`)) return null;
  return pathname.slice(basePath.length);
}

function json(res, status, payload, { cookies = [], headers = {} } = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
    ...(cookies.length ? { 'Set-Cookie': cookies } : {}),
  });
  res.end(body);
}

function requestIp(req) {
  const forwarded = req.headers['x-real-ip'];
  const value = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return String(value || req.socket.remoteAddress || 'unknown').slice(0, 128);
}

function assertSameOrigin(req, trustedOrigin) {
  const origin = req.headers.origin;
  const fetchSite = req.headers['sec-fetch-site'];
  if (origin !== trustedOrigin || (fetchSite && !['same-origin', 'none'].includes(fetchSite))) {
    throw new ApiError(403, 'This request did not come from Gearman. Refresh the page and try again.');
  }
}

async function readJson(req, maxBytes = 128 * 1024) {
  const contentType = String(req.headers['content-type'] || '').split(';', 1)[0].trim().toLowerCase();
  if (contentType !== 'application/json') throw new ApiError(415, 'Send this request as JSON.');
  const declared = Number.parseInt(String(req.headers['content-length'] || ''), 10);
  if (Number.isFinite(declared) && declared > maxBytes) throw new ApiError(413, 'This request is too large.');

  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) throw new ApiError(413, 'This request is too large.');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  let value;
  try {
    value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new ApiError(400, 'The request contains invalid JSON.');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ApiError(400, 'The request must contain a JSON object.');
  }
  return value;
}

function parseTransports(value) {
  try {
    const parsed = JSON.parse(value || '[]');
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string').slice(0, 8) : [];
  } catch {
    return [];
  }
}

function userFromRow(row) {
  return {
    id: row.userId,
    username: row.username,
    displayName: row.displayName,
    mustChangePassword: Boolean(row.mustChangePassword),
  };
}

function passkeyFromRow(row) {
  return {
    id: row.credentialId,
    label: row.label,
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt || null,
    deviceType: row.deviceType,
    backedUp: Boolean(row.backedUp),
  };
}

function sessionCookie(config, value, maxAge) {
  return cookie(SESSION_COOKIE, value, { path: config.appPath, maxAge });
}

function flowCookie(config, value, maxAge) {
  return cookie(FLOW_COOKIE, value, { path: config.appPath, maxAge });
}

function sessionFromRequest(database, req) {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const tokenHash = sha256(token);
  const now = nowSeconds();
  const row = database.prepare(`
    SELECT
      s.token_hash AS tokenHash,
      s.csrf_token AS csrfToken,
      s.auth_method AS authMethod,
      s.created_at AS sessionCreatedAt,
      s.expires_at AS expiresAt,
      s.last_seen_at AS lastSeenAt,
      u.id AS userId,
      u.username,
      u.display_name AS displayName,
      u.must_change_password AS mustChangePassword,
      u.passkey_user_id AS passkeyUserId,
      (SELECT COUNT(*) FROM passkeys p WHERE p.user_id=u.id) AS passkeyCount
    FROM sessions s
    JOIN users u ON u.id=s.user_id
    WHERE s.token_hash=? AND s.expires_at>?
  `).get(tokenHash, now);
  if (!row) return null;
  if (row.lastSeenAt < now - 5 * 60) {
    database.prepare('UPDATE sessions SET last_seen_at=? WHERE token_hash=?').run(now, tokenHash);
  }
  return { ...row, mustChangePassword: Boolean(row.mustChangePassword) };
}

function requireSession(database, req) {
  const session = sessionFromRequest(database, req);
  if (!session) throw new ApiError(401, 'Your session has ended. Sign in again.');
  return session;
}

function requireCsrf(req, session) {
  const token = req.headers['x-csrf-token'];
  const value = Array.isArray(token) ? token[0] : token;
  if (!safeEqual(value, session.csrfToken)) {
    throw new ApiError(403, 'Your security token has expired. Refresh the page and try again.');
  }
}

function publicSession(database, session) {
  const passkeyCount = database.prepare('SELECT COUNT(*) AS count FROM passkeys WHERE user_id=?')
    .get(session.userId).count;
  return {
    authenticated: true,
    user: userFromRow(session),
    authMethod: session.authMethod,
    csrfToken: session.csrfToken,
    expiresAt: new Date(session.expiresAt * 1000).toISOString(),
    passkeyCount,
  };
}

function createSession(database, config, userId, authMethod) {
  const token = randomToken();
  const csrfToken = randomToken();
  const now = nowSeconds();
  const expiresAt = now + config.sessionDays * 24 * 60 * 60;
  database.prepare(`INSERT INTO sessions
      (token_hash, user_id, csrf_token, auth_method, created_at, expires_at, last_seen_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(sha256(token), userId, csrfToken, authMethod, now, expiresAt, now);
  const row = database.prepare(`
    SELECT
      ? AS tokenHash, ? AS csrfToken, ? AS authMethod, ? AS expiresAt,
      u.id AS userId, u.username, u.display_name AS displayName,
      u.must_change_password AS mustChangePassword
    FROM users u WHERE u.id=?
  `).get(sha256(token), csrfToken, authMethod, expiresAt, userId);
  return {
    token,
    session: { ...row, mustChangePassword: Boolean(row.mustChangePassword) },
    cookie: sessionCookie(config, token, config.sessionDays * 24 * 60 * 60),
  };
}

function loginAttemptKey(req, username) {
  return sha256(`${requestIp(req)}\0${username}`);
}

function assertLoginAllowed(database, key, now) {
  const row = database.prepare('SELECT * FROM login_attempts WHERE key_hash=?').get(key);
  if (row?.locked_until > now) {
    throw new ApiError(429, 'Too many sign-in attempts. Wait 15 minutes and try again.', {
      'Retry-After': String(row.locked_until - now),
    });
  }
}

function recordLoginFailure(database, key, now) {
  const row = database.prepare('SELECT * FROM login_attempts WHERE key_hash=?').get(key);
  const inWindow = row && row.window_started_at > now - LOGIN_WINDOW_SECONDS;
  const attempts = inWindow ? row.attempts + 1 : 1;
  const windowStartedAt = inWindow ? row.window_started_at : now;
  const lockedUntil = attempts >= LOGIN_MAX_ATTEMPTS ? now + LOGIN_LOCK_SECONDS : 0;
  database.prepare(`INSERT INTO login_attempts
      (key_hash, attempts, window_started_at, locked_until, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(key_hash) DO UPDATE SET
        attempts=excluded.attempts,
        window_started_at=excluded.window_started_at,
        locked_until=excluded.locked_until,
        updated_at=excluded.updated_at`)
    .run(key, attempts, windowStartedAt, lockedUntil, now);
  return lockedUntil;
}

function saveChallenge(database, config, req, { purpose, challenge, userId = null, sessionHash = null }) {
  const flow = randomToken();
  const flowHash = sha256(flow);
  const now = nowSeconds();
  const previous = parseCookies(req.headers.cookie)[FLOW_COOKIE];
  const transaction = database.transaction(() => {
    database.prepare('DELETE FROM webauthn_challenges WHERE expires_at<=?').run(now);
    if (previous && /^[A-Za-z0-9_-]{43}$/.test(previous)) {
      database.prepare('DELETE FROM webauthn_challenges WHERE flow_hash=?').run(sha256(previous));
    }
    const count = database.prepare('SELECT COUNT(*) AS count FROM webauthn_challenges').get().count;
    if (count >= MAX_CHALLENGES) throw new ApiError(429, 'Too many passkey requests are in progress. Try again shortly.');
    database.prepare(`INSERT INTO webauthn_challenges
        (flow_hash, purpose, challenge, user_id, session_hash, expires_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(flowHash, purpose, challenge, userId, sessionHash, now + config.challengeSeconds, now);
  });
  transaction();
  return { flow, cookie: flowCookie(config, flow, config.challengeSeconds) };
}

function consumeChallenge(database, req, { purpose, userId = null, sessionHash = null }) {
  const flow = parseCookies(req.headers.cookie)[FLOW_COOKIE];
  if (!flow || !/^[A-Za-z0-9_-]{43}$/.test(flow)) {
    throw new ApiError(400, 'This passkey request expired. Start again.');
  }
  const flowHash = sha256(flow);
  const now = nowSeconds();
  return database.transaction(() => {
    const row = database.prepare(`SELECT
        flow_hash AS flowHash, purpose, challenge, user_id AS userId,
        session_hash AS sessionHash, expires_at AS expiresAt
        FROM webauthn_challenges WHERE flow_hash=?`).get(flowHash);
    database.prepare('DELETE FROM webauthn_challenges WHERE flow_hash=?').run(flowHash);
    if (!row || row.expiresAt <= now || row.purpose !== purpose) {
      throw new ApiError(400, 'This passkey request expired or was already used. Start again.');
    }
    if ((userId !== null && row.userId !== userId) || (sessionHash !== null && row.sessionHash !== sessionHash)) {
      throw new ApiError(400, 'This passkey request does not match your session. Start again.');
    }
    return row;
  })();
}

function listPasskeys(database, userId) {
  return database.prepare(`SELECT
      credential_id AS credentialId, label, created_at AS createdAt,
      last_used_at AS lastUsedAt, device_type AS deviceType, backed_up AS backedUp
      FROM passkeys WHERE user_id=? ORDER BY created_at DESC`)
    .all(userId).map(passkeyFromRow);
}

async function passwordLogin(database, config, req, res) {
  const body = await readJson(req, 16 * 1024);
  let username = '';
  try {
    username = normalizeUsername(body.username);
  } catch {
    username = String(body.username || '').trim().toLowerCase().slice(0, 40);
  }
  const password = typeof body.password === 'string' ? body.password : '';
  const now = nowSeconds();
  const attemptKey = loginAttemptKey(req, username);
  assertLoginAllowed(database, attemptKey, now);

  const user = database.prepare(`SELECT
      id AS userId, username, display_name AS displayName,
      password_hash AS passwordHash, must_change_password AS mustChangePassword
      FROM users WHERE username=?`).get(username);
  const passwordMatches = verifyPassword(password, user?.passwordHash || dummyPasswordHash);
  if (!user || !passwordMatches) {
    const lockedUntil = recordLoginFailure(database, attemptKey, now);
    if (lockedUntil) {
      throw new ApiError(429, 'Too many sign-in attempts. Wait 15 minutes and try again.', {
        'Retry-After': String(LOGIN_LOCK_SECONDS),
      });
    }
    throw new ApiError(401, 'The username or password is incorrect.');
  }

  database.prepare('DELETE FROM login_attempts WHERE key_hash=?').run(attemptKey);
  const created = createSession(database, config, user.userId, 'password');
  json(res, 200, publicSession(database, created.session), { cookies: [created.cookie] });
}

async function changePassword(database, req, res, session) {
  const body = await readJson(req, 16 * 1024);
  const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
  const nextPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
  let nextHash;
  try {
    assertPassword(nextPassword);
    nextHash = hashPassword(nextPassword);
  } catch (error) {
    throw new ApiError(400, error.message);
  }
  const user = database.prepare('SELECT password_hash AS passwordHash FROM users WHERE id=?').get(session.userId);
  if (!user || !verifyPassword(currentPassword, user.passwordHash)) {
    throw new ApiError(403, 'Your current password is incorrect.');
  }
  if (verifyPassword(nextPassword, user.passwordHash)) {
    throw new ApiError(400, 'Choose a new password that is different from the current one.');
  }
  const timestamp = nowIso();
  database.transaction(() => {
    database.prepare(`UPDATE users SET password_hash=?, must_change_password=0, updated_at=? WHERE id=?`)
      .run(nextHash, timestamp, session.userId);
    database.prepare('DELETE FROM sessions WHERE user_id=? AND token_hash<>?').run(session.userId, session.tokenHash);
  })();
  const refreshed = sessionFromRequest(database, req);
  json(res, 200, publicSession(database, refreshed));
}

async function registrationOptions(database, config, req, res, session) {
  if (session.mustChangePassword) throw new ApiError(403, 'Change the temporary password before adding a passkey.');
  const credentials = database.prepare('SELECT credential_id AS id, transports FROM passkeys WHERE user_id=?')
    .all(session.userId);
  const options = await generateRegistrationOptions({
    rpName: config.rpName,
    rpID: config.rpId,
    userID: Buffer.from(session.passkeyUserId, 'base64url'),
    userName: session.username,
    userDisplayName: session.displayName,
    timeout: config.challengeSeconds * 1_000,
    attestationType: 'none',
    excludeCredentials: credentials.map((credential) => ({
      id: credential.id,
      transports: parseTransports(credential.transports),
    })),
    authenticatorSelection: {
      residentKey: 'required',
      requireResidentKey: true,
      userVerification: 'required',
    },
  });
  const challenge = saveChallenge(database, config, req, {
    purpose: 'registration',
    challenge: options.challenge,
    userId: session.userId,
    sessionHash: session.tokenHash,
  });
  json(res, 200, { options }, { cookies: [challenge.cookie] });
}

async function verifyRegistration(database, config, req, res, session) {
  const body = await readJson(req, 256 * 1024);
  const response = body.response;
  if (!response || typeof response !== 'object' || Array.isArray(response)) {
    throw new ApiError(400, 'The passkey response is malformed.');
  }
  let label;
  try {
    label = normalizePasskeyLabel(body.label);
  } catch (error) {
    throw new ApiError(400, error.message);
  }
  const challenge = consumeChallenge(database, req, {
    purpose: 'registration',
    userId: session.userId,
    sessionHash: session.tokenHash,
  });
  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response,
      expectedChallenge: challenge.challenge,
      expectedOrigin: config.trustedOrigin,
      expectedRPID: config.rpId,
      requireUserPresence: true,
      requireUserVerification: true,
    });
  } catch {
    throw new ApiError(400, 'That passkey could not be verified. Start again and complete the device prompt.');
  }
  if (!verification.verified || !verification.registrationInfo) {
    throw new ApiError(400, 'That passkey could not be verified. Start again and complete the device prompt.');
  }
  const info = verification.registrationInfo;
  const credential = info.credential;
  const timestamp = nowIso();
  try {
    database.prepare(`INSERT INTO passkeys
        (credential_id, user_id, public_key, counter, transports, device_type, backed_up, label, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(
        credential.id,
        session.userId,
        Buffer.from(credential.publicKey).toString('base64url'),
        credential.counter,
        JSON.stringify(Array.isArray(response.response?.transports) ? response.response.transports.slice(0, 8) : []),
        info.credentialDeviceType,
        info.credentialBackedUp ? 1 : 0,
        label,
        timestamp,
      );
  } catch (error) {
    if (String(error.code).includes('SQLITE_CONSTRAINT')) {
      throw new ApiError(409, 'That passkey is already registered.');
    }
    throw error;
  }
  json(res, 201, { passkeys: listPasskeys(database, session.userId) }, {
    cookies: [flowCookie(config, '', 0)],
  });
}

async function authenticationOptions(database, config, req, res) {
  const options = await generateAuthenticationOptions({
    rpID: config.rpId,
    timeout: config.challengeSeconds * 1_000,
    userVerification: 'required',
  });
  const challenge = saveChallenge(database, config, req, {
    purpose: 'authentication',
    challenge: options.challenge,
  });
  json(res, 200, { options }, { cookies: [challenge.cookie] });
}

async function verifyAuthentication(database, config, req, res) {
  const body = await readJson(req, 256 * 1024);
  const response = body.response;
  if (!response || typeof response !== 'object' || Array.isArray(response) || typeof response.id !== 'string') {
    throw new ApiError(400, 'The passkey response is malformed.');
  }
  const challenge = consumeChallenge(database, req, { purpose: 'authentication' });
  const passkey = database.prepare(`SELECT
      p.credential_id AS credentialId, p.user_id AS userId, p.public_key AS publicKey,
      p.counter, p.transports, p.device_type AS deviceType, p.backed_up AS backedUp,
      u.passkey_user_id AS passkeyUserId
      FROM passkeys p JOIN users u ON u.id=p.user_id WHERE p.credential_id=?`).get(response.id);
  if (!passkey) throw new ApiError(401, 'That passkey is not registered with Gearman.');
  if (response.response?.userHandle && !safeEqual(response.response.userHandle, passkey.passkeyUserId)) {
    throw new ApiError(401, 'That passkey does not belong to this Gearman account.');
  }

  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challenge.challenge,
      expectedOrigin: config.trustedOrigin,
      expectedRPID: config.rpId,
      credential: {
        id: passkey.credentialId,
        publicKey: Buffer.from(passkey.publicKey, 'base64url'),
        counter: passkey.counter,
        transports: parseTransports(passkey.transports),
      },
      requireUserVerification: true,
    });
  } catch {
    throw new ApiError(401, 'That passkey could not be verified. Start again and complete the device prompt.');
  }
  if (!verification.verified) throw new ApiError(401, 'That passkey could not be verified.');

  const info = verification.authenticationInfo;
  database.prepare(`UPDATE passkeys SET counter=?, device_type=?, backed_up=?, last_used_at=? WHERE credential_id=?`)
    .run(info.newCounter, info.credentialDeviceType, info.credentialBackedUp ? 1 : 0, nowIso(), passkey.credentialId);
  const created = createSession(database, config, passkey.userId, 'passkey');
  json(res, 200, publicSession(database, created.session), {
    cookies: [created.cookie, flowCookie(config, '', 0)],
  });
}

async function getWorkspace(database, res, session) {
  const row = database.prepare(`SELECT data_json AS dataJson, revision, updated_at AS updatedAt
      FROM workspaces WHERE user_id=?`).get(session.userId);
  if (!row) {
    json(res, 200, { workspace: null, revision: 0, updatedAt: null });
    return;
  }
  let workspace;
  try {
    workspace = JSON.parse(row.dataJson);
  } catch {
    throw new ApiError(500, 'The saved workspace could not be read. Restore a backup or contact the server administrator.');
  }
  json(res, 200, { workspace, revision: row.revision, updatedAt: row.updatedAt });
}

async function putWorkspace(database, config, req, res, session) {
  const body = await readJson(req, config.maxWorkspaceBytes);
  const workspace = body.workspace;
  if (!workspace || typeof workspace !== 'object' || Array.isArray(workspace) || !Array.isArray(workspace.projects)) {
    throw new ApiError(400, 'The workspace is missing its project list.');
  }
  const dataJson = JSON.stringify(workspace);
  if (Buffer.byteLength(dataJson) > config.maxWorkspaceBytes) {
    throw new ApiError(413, 'This workspace is too large to save. Remove a few photos and try again.');
  }
  const timestamp = nowIso();
  database.prepare(`INSERT INTO workspaces (user_id, data_json, revision, updated_at)
      VALUES (?, ?, 1, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        data_json=excluded.data_json,
        revision=workspaces.revision+1,
        updated_at=excluded.updated_at`)
    .run(session.userId, dataJson, timestamp);
  const row = database.prepare('SELECT revision, updated_at AS updatedAt FROM workspaces WHERE user_id=?')
    .get(session.userId);
  json(res, 200, { saved: true, revision: row.revision, updatedAt: row.updatedAt });
}

export function createRequestHandler({ database, config, logger = console }) {
  cleanExpired(database);
  const cleanup = setInterval(() => cleanExpired(database), 15 * 60 * 1_000);
  cleanup.unref();

  return async function requestHandler(req, res) {
    try {
      const url = new URL(req.url, config.trustedOrigin);
      const route = routePath(url.pathname, config.basePath);
      if (route === null) throw new ApiError(404, 'Not found.');

      if (req.method === 'GET' && route === '/health') {
        database.prepare('SELECT 1').get();
        json(res, 200, { ok: true });
        return;
      }

      if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
        assertSameOrigin(req, config.trustedOrigin);
      }

      if (req.method === 'GET' && route === '/session') {
        const session = sessionFromRequest(database, req);
        json(res, 200, session ? publicSession(database, session) : { authenticated: false });
        return;
      }

      if (req.method === 'POST' && route === '/session/password') {
        await passwordLogin(database, config, req, res);
        return;
      }

      if (req.method === 'POST' && route === '/passkeys/authentication/options') {
        await readJson(req, 4 * 1024);
        await authenticationOptions(database, config, req, res);
        return;
      }

      if (req.method === 'POST' && route === '/passkeys/authentication/verify') {
        await verifyAuthentication(database, config, req, res);
        return;
      }

      const session = requireSession(database, req);

      if (req.method === 'GET' && route === '/workspace') {
        await getWorkspace(database, res, session);
        return;
      }

      if (req.method === 'GET' && route === '/passkeys') {
        json(res, 200, { passkeys: listPasskeys(database, session.userId), rpId: config.rpId });
        return;
      }

      requireCsrf(req, session);

      if (req.method === 'POST' && route === '/session/logout') {
        database.prepare('DELETE FROM sessions WHERE token_hash=?').run(session.tokenHash);
        json(res, 200, { authenticated: false }, { cookies: [sessionCookie(config, '', 0)] });
        return;
      }

      if (req.method === 'POST' && route === '/session/password/change') {
        await changePassword(database, req, res, session);
        return;
      }

      if (req.method === 'PUT' && route === '/workspace') {
        await putWorkspace(database, config, req, res, session);
        return;
      }

      if (req.method === 'POST' && route === '/passkeys/registration/options') {
        await readJson(req, 4 * 1024);
        await registrationOptions(database, config, req, res, session);
        return;
      }

      if (req.method === 'POST' && route === '/passkeys/registration/verify') {
        await verifyRegistration(database, config, req, res, session);
        return;
      }

      const passkeyMatch = route.match(/^\/passkeys\/([A-Za-z0-9_-]{1,1024})$/);
      if (req.method === 'DELETE' && passkeyMatch) {
        const result = database.prepare('DELETE FROM passkeys WHERE credential_id=? AND user_id=?')
          .run(passkeyMatch[1], session.userId);
        if (!result.changes) throw new ApiError(404, 'That passkey was not found.');
        json(res, 200, { passkeys: listPasskeys(database, session.userId) });
        return;
      }

      throw new ApiError(404, 'Not found.');
    } catch (error) {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      if (error instanceof ApiError) {
        json(res, error.status, { error: error.message }, { headers: error.headers });
        return;
      }
      logger.error('Gearman API error', error);
      json(res, 500, { error: 'Gearman hit a server error. Try again in a moment.' });
    }
  };
}

export function createUser(database, { username, displayName, password, mustChangePassword = true }) {
  const normalizedUsername = normalizeUsername(username);
  const normalizedDisplayName = normalizeDisplayName(displayName);
  const passwordHash = hashPassword(password);
  const timestamp = nowIso();
  const userId = `usr_${randomUUID()}`;
  database.prepare(`INSERT INTO users
      (id, username, display_name, password_hash, must_change_password, passkey_user_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(
      userId,
      normalizedUsername,
      normalizedDisplayName,
      passwordHash,
      mustChangePassword ? 1 : 0,
      randomToken(),
      timestamp,
      timestamp,
    );
  return { id: userId, username: normalizedUsername, displayName: normalizedDisplayName };
}

export function replaceUserPassword(database, username, password, mustChangePassword = true) {
  const normalizedUsername = normalizeUsername(username);
  const passwordHash = hashPassword(password);
  const result = database.prepare(`UPDATE users SET
      password_hash=?, must_change_password=?, updated_at=? WHERE username=?`)
    .run(passwordHash, mustChangePassword ? 1 : 0, nowIso(), normalizedUsername);
  if (!result.changes) throw new Error(`User ${normalizedUsername} does not exist.`);
  const user = database.prepare('SELECT id FROM users WHERE username=?').get(normalizedUsername);
  database.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id);
}
