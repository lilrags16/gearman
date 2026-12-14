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
const INVITE_LIFETIME_SECONDS = 7 * 24 * 60 * 60;
const PROJECT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
// Run scrypt for unknown users too, to reduce timing differences between
// a missing account and an incorrect password.
const dummyPasswordHash = hashPassword('Gearman timing equalizer password');

// These messages, headers and details go directly to the caller. Keep
// internal failures in the server log.
export class ApiError extends Error {
  constructor(status, message, headers = {}, details = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.headers = headers;
    this.details = details;
  }
}

function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}

function nowIso() {
  return new Date().toISOString();
}

function assertProjectId(value) {
  if (typeof value !== 'string' || !PROJECT_ID_PATTERN.test(value)) {
    throw new ApiError(400, 'That project identifier is invalid.');
  }
  return value;
}

function parseStoredJson(value, message) {
  try {
    return JSON.parse(value);
  } catch {
    throw new ApiError(500, message);
  }
}

// Derive access, membership and revisions from SQLite for each viewer.
// Never persist client-supplied permissions inside a project.
function stripCollaboration(project) {
  const { collaboration: _collaboration, ...stored } = project;
  return stored;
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

// The trusted proxy overwrites X-Real-IP for login throttling. Keep the
// API on loopback so clients cannot supply this header directly.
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

  // Bound the stream too. Chunked requests can omit Content-Length.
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
  // Throttle writes on frequent reads. The original expiry stays fixed.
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

// Only a digest of the session cookie goes into SQLite. Give the browser
// a separate CSRF token that JavaScript can read for signed-in writes.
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

// Sign-in and enrollment share a single flow cookie. A new prompt
// replaces the previous pending challenge, even across browser tabs.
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

// Claim a matching challenge before awaiting WebAuthn verification so two
// responses cannot redeem it. For enrollment, also require the user and
// session that started the flow.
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

// The authenticator chooses a discoverable credential. Its ID determines
// which account and public key to load when the assertion arrives.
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

function projectMembers(database, projectId) {
  return database.prepare(`SELECT
      u.id, u.username, u.display_name AS displayName, pm.role, pm.joined_at AS joinedAt
      FROM project_members pm
      JOIN users u ON u.id=pm.user_id
      WHERE pm.project_id=?
      ORDER BY CASE pm.role WHEN 'owner' THEN 0 ELSE 1 END, lower(u.display_name)`)
    .all(projectId);
}

function sharedProjectRows(database, userId) {
  return database.prepare(`SELECT
      sp.project_id AS projectId, sp.owner_user_id AS ownerUserId,
      sp.data_json AS dataJson, sp.revision, sp.updated_at AS updatedAt,
      pm.role, owner.display_name AS ownerName
      FROM project_members pm
      JOIN shared_projects sp ON sp.project_id=pm.project_id
      JOIN users owner ON owner.id=sp.owner_user_id
      WHERE pm.user_id=?
      ORDER BY sp.created_at`)
    .all(userId);
}

function decorateSharedProject(database, row) {
  const project = parseStoredJson(
    row.dataJson,
    'A shared project could not be read. Restore a backup or contact the server administrator.',
  );
  return {
    ...project,
    collaboration: {
      role: row.role,
      ownerId: row.ownerUserId,
      ownerName: row.ownerName,
      revision: row.revision,
      updatedAt: row.updatedAt,
      members: projectMembers(database, row.projectId),
    },
  };
}

// A null workspace permits first-run setup only when there is no private
// row or membership. Preserve an empty list after the last project is deleted.
function mergedWorkspace(database, userId) {
  const personalRow = database.prepare(`SELECT data_json AS dataJson, revision, updated_at AS updatedAt
      FROM workspaces WHERE user_id=?`).get(userId);
  const sharedRows = sharedProjectRows(database, userId);
  if (!personalRow && !sharedRows.length) {
    return { workspace: null, revision: 0, updatedAt: null, sharedRevisions: {} };
  }

  const personal = personalRow
    ? parseStoredJson(
        personalRow.dataJson,
        'The saved workspace could not be read. Restore a backup or contact the server administrator.',
      )
    : { version: 3, activeProjectId: null, projects: [], templates: [] };
  const sharedIds = new Set(sharedRows.map((row) => row.projectId));
  const projects = [
    ...(Array.isArray(personal.projects) ? personal.projects : [])
      .filter((project) => !sharedIds.has(project?.id)),
    ...sharedRows.map((row) => decorateSharedProject(database, row)),
  ];
  const activeProjectId = projects.some((project) => project.id === personal.activeProjectId)
    ? personal.activeProjectId
    : projects[0]?.id || null;

  return {
    workspace: {
      ...personal,
      version: Math.max(Number(personal.version) || 0, 3),
      activeProjectId,
      projects,
      templates: Array.isArray(personal.templates) ? personal.templates : [],
    },
    revision: personalRow?.revision || 0,
    updatedAt: personalRow?.updatedAt || null,
    sharedRevisions: Object.fromEntries(sharedRows.map((row) => [row.projectId, row.revision])),
  };
}

async function getWorkspace(database, res, session) {
  json(res, 200, mergedWorkspace(database, session.userId));
}

function validateWorkspace(workspace) {
  if (!workspace || typeof workspace !== 'object' || Array.isArray(workspace) || !Array.isArray(workspace.projects)) {
    throw new ApiError(400, 'The workspace is missing its project list.');
  }
  const projectIds = new Set();
  for (const project of workspace.projects) {
    if (!project || typeof project !== 'object' || Array.isArray(project)) {
      throw new ApiError(400, 'One of the projects is malformed.');
    }
    const projectId = assertProjectId(project.id);
    if (projectIds.has(projectId)) throw new ApiError(400, 'The project list contains a duplicate project.');
    projectIds.add(projectId);
    if (!Array.isArray(project.tasks)) throw new ApiError(400, 'One of the projects is missing its task list.');
  }
  return workspace;
}

async function putWorkspace(database, config, req, res, session) {
  const body = await readJson(req, config.maxWorkspaceBytes);
  const workspace = validateWorkspace(body.workspace);
  // Older clients omit this field and submit all shared projects. An
  // explicit empty list means the save only updates private data.
  let changedProjectIds = null;
  if (body.changedProjectIds !== undefined) {
    if (!Array.isArray(body.changedProjectIds) || body.changedProjectIds.length > 500) {
      throw new ApiError(400, 'The changed project list is malformed.');
    }
    changedProjectIds = new Set(body.changedProjectIds.map(assertProjectId));
  }
  const inputById = new Map(workspace.projects.map((project) => [project.id, project]));
  const memberships = sharedProjectRows(database, session.userId);
  const sharedIds = new Set(memberships.map((row) => row.projectId));
  // Reject a stale copy after access was revoked before it can accidentally
  // be saved as a private project.
  const revokedProject = workspace.projects.find((project) => project.collaboration && !sharedIds.has(project.id));
  if (revokedProject) {
    throw new ApiError(
      409,
      'Your access to this shared project changed. Reload Gearman to update your project list.',
      {},
      { code: 'PROJECT_ACCESS_CHANGED', projectId: revokedProject.id },
    );
  }
  const personalWorkspace = {
    ...workspace,
    version: Math.max(Number(workspace.version) || 0, 3),
    projects: workspace.projects
      .filter((project) => !sharedIds.has(project.id))
      .map(stripCollaboration),
    templates: Array.isArray(workspace.templates) ? workspace.templates : [],
  };
  const personalJson = JSON.stringify(personalWorkspace);
  if (Buffer.byteLength(personalJson) > config.maxWorkspaceBytes) {
    throw new ApiError(413, 'This workspace is too large to save. Remove a few photos and try again.');
  }

  const timestamp = nowIso();
  database.transaction(() => {
    // Shared edits and the private snapshot commit together. A stale edit
    // rolls the entire save back. Omitting a project does not delete it.
    for (const membership of memberships) {
      const submitted = inputById.get(membership.projectId);
      if (!submitted) continue;
      if (changedProjectIds && !changedProjectIds.has(membership.projectId)) continue;
      const projectJson = JSON.stringify(stripCollaboration(submitted));
      if (Buffer.byteLength(projectJson) > config.maxWorkspaceBytes) {
        throw new ApiError(413, 'This shared project is too large to save. Remove a few photos and try again.');
      }
      // A retry after a successful write can still carry the old revision.
      // Identical content needs no further revision increment.
      if (projectJson === membership.dataJson) continue;
      if (!['owner', 'editor'].includes(membership.role)) {
        throw new ApiError(403, 'You do not have permission to edit this shared project.');
      }
      const expectedRevision = Number(submitted.collaboration?.revision);
      if (!Number.isInteger(expectedRevision) || expectedRevision !== membership.revision) {
        throw new ApiError(
          409,
          'This project changed on another device. Reload the latest copy before editing again.',
          {},
          {
            code: 'PROJECT_CONFLICT',
            projectId: membership.projectId,
            currentRevision: membership.revision,
          },
        );
      }
      database.prepare(`UPDATE shared_projects SET data_json=?, revision=revision+1, updated_at=?
          WHERE project_id=? AND revision=?`)
        .run(projectJson, timestamp, membership.projectId, membership.revision);
    }

    database.prepare(`INSERT INTO workspaces (user_id, data_json, revision, updated_at)
        VALUES (?, ?, 1, ?)
        ON CONFLICT(user_id) DO UPDATE SET
          data_json=excluded.data_json,
          revision=workspaces.revision+1,
          updated_at=excluded.updated_at`)
      .run(session.userId, personalJson, timestamp);
  })();

  json(res, 200, { saved: true, ...mergedWorkspace(database, session.userId) });
}

function inviteFromToken(database, token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
    throw new ApiError(404, 'That crew invitation is invalid or has expired.');
  }
  const row = database.prepare(`SELECT
      pi.token_hash AS tokenHash, pi.project_id AS projectId, pi.role,
      pi.expires_at AS expiresAt, sp.data_json AS dataJson,
      inviter.display_name AS inviterName
      FROM project_invites pi
      JOIN shared_projects sp ON sp.project_id=pi.project_id
      JOIN users inviter ON inviter.id=pi.invited_by_user_id
      WHERE pi.token_hash=? AND pi.expires_at>?`)
    .get(sha256(token), nowSeconds());
  if (!row) throw new ApiError(404, 'That crew invitation is invalid or has expired.');
  const project = parseStoredJson(row.dataJson, 'The invited project could not be read.');
  return { ...row, projectName: project.name || 'Untitled project' };
}

// The preview is accessible before sign-in. Keep project content and
// crew details out of this response.
function publicInvite(row) {
  return {
    projectId: row.projectId,
    projectName: row.projectName,
    inviterName: row.inviterName,
    role: row.role,
    expiresAt: new Date(row.expiresAt * 1000).toISOString(),
  };
}

async function getProjectInvite(database, res, token) {
  json(res, 200, { invite: publicInvite(inviteFromToken(database, token)) });
}

// Check validity and use the link under one write lock. A successful
// preview cannot establish that the invitation is still available.
function consumeProjectInvite(database, token, userId) {
  return database.transaction(() => {
    const invite = inviteFromToken(database, token);
    database.prepare(`INSERT INTO project_members (project_id, user_id, role, joined_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(project_id, user_id) DO NOTHING`)
      .run(invite.projectId, userId, invite.role, nowIso());
    database.prepare('DELETE FROM project_invites WHERE token_hash=?').run(invite.tokenHash);
    return invite;
  })();
}

async function registerFromInvite(database, config, req, res, token) {
  const body = await readJson(req, 32 * 1024);
  let username;
  let displayName;
  try {
    username = normalizeUsername(body.username);
    displayName = normalizeDisplayName(body.displayName);
    assertPassword(body.password);
  } catch (error) {
    throw new ApiError(400, error.message);
  }

  let user;
  let invite;
  try {
    database.transaction(() => {
      // Register and join in one transaction. A duplicate username must
      // leave the invitation available for the existing account.
      invite = inviteFromToken(database, token);
      user = createUser(database, {
        username,
        displayName,
        password: body.password,
        mustChangePassword: false,
      });
      database.prepare(`INSERT INTO project_members (project_id, user_id, role, joined_at)
          VALUES (?, ?, ?, ?)`)
        .run(invite.projectId, user.id, invite.role, nowIso());
      database.prepare('DELETE FROM project_invites WHERE token_hash=?').run(invite.tokenHash);
    })();
  } catch (error) {
    if (String(error?.message || '').includes('UNIQUE constraint failed: users.username')) {
      throw new ApiError(409, 'That username is already in use. Sign in to accept the invitation with that account.');
    }
    throw error;
  }

  const created = createSession(database, config, user.id, 'password');
  json(res, 201, {
    ...publicSession(database, created.session),
    joinedProjectId: invite.projectId,
  }, { cookies: [created.cookie] });
}

async function acceptProjectInvite(database, req, res, session, token) {
  await readJson(req, 4 * 1024);
  const invite = consumeProjectInvite(database, token, session.userId);
  json(res, 200, {
    joinedProjectId: invite.projectId,
    ...mergedWorkspace(database, session.userId),
  });
}

function ownerMembership(database, projectId, userId) {
  const row = database.prepare(`SELECT sp.owner_user_id AS ownerUserId, pm.role
      FROM shared_projects sp
      LEFT JOIN project_members pm ON pm.project_id=sp.project_id AND pm.user_id=?
      WHERE sp.project_id=?`).get(userId, projectId);
  if (!row || row.ownerUserId !== userId || row.role !== 'owner') {
    throw new ApiError(403, 'Only the project owner can manage crew access.');
  }
  return row;
}

async function createProjectInvite(database, config, req, res, session, projectId) {
  const body = await readJson(req, config.maxWorkspaceBytes);
  const project = body.project;
  if (!project || typeof project !== 'object' || Array.isArray(project) || project.id !== projectId) {
    throw new ApiError(400, 'The project invitation is missing its project data.');
  }
  validateWorkspace({ projects: [project] });
  const projectJson = JSON.stringify(stripCollaboration(project));
  if (Buffer.byteLength(projectJson) > config.maxWorkspaceBytes) {
    throw new ApiError(413, 'This project is too large to share. Remove a few photos and try again.');
  }

  const timestamp = nowIso();
  const token = randomToken();
  const expiresAt = nowSeconds() + INVITE_LIFETIME_SECONDS;
  database.transaction(() => {
    database.prepare('DELETE FROM project_invites WHERE expires_at<=?').run(nowSeconds());
    // The first link moves a saved private project into shared storage.
    // Later invitations leave the current shared copy untouched.
    const existing = database.prepare('SELECT owner_user_id AS ownerUserId FROM shared_projects WHERE project_id=?')
      .get(projectId);
    if (existing) {
      ownerMembership(database, projectId, session.userId);
    } else {
      const personalRow = database.prepare('SELECT data_json AS dataJson FROM workspaces WHERE user_id=?')
        .get(session.userId);
      const personal = personalRow
        ? parseStoredJson(personalRow.dataJson, 'The saved workspace could not be read.')
        : null;
      if (!personal?.projects?.some((candidate) => candidate?.id === projectId)) {
        throw new ApiError(409, 'Wait for this project to finish saving before inviting crew.');
      }
      database.prepare(`INSERT INTO shared_projects
          (project_id, owner_user_id, data_json, revision, created_at, updated_at)
          VALUES (?, ?, ?, 1, ?, ?)`)
        .run(projectId, session.userId, projectJson, timestamp, timestamp);
      database.prepare(`INSERT INTO project_members (project_id, user_id, role, joined_at)
          VALUES (?, ?, 'owner', ?)`)
        .run(projectId, session.userId, timestamp);
      const personalWithoutSharedProject = {
        ...personal,
        projects: personal.projects.filter((candidate) => candidate?.id !== projectId),
      };
      database.prepare(`UPDATE workspaces SET data_json=?, revision=revision+1, updated_at=? WHERE user_id=?`)
        .run(JSON.stringify(personalWithoutSharedProject), timestamp, session.userId);
    }
    const inviteCount = database.prepare('SELECT COUNT(*) AS count FROM project_invites WHERE project_id=?')
      .get(projectId).count;
    if (inviteCount >= 25) {
      throw new ApiError(429, 'This project already has several active invitations. Let one expire or be used before creating another.');
    }
    database.prepare(`INSERT INTO project_invites
        (token_hash, project_id, invited_by_user_id, role, created_at, expires_at)
        VALUES (?, ?, ?, 'editor', ?, ?)`)
      .run(sha256(token), projectId, session.userId, timestamp, expiresAt);
  })();

  const inviteUrl = new URL(config.appPath, config.trustedOrigin);
  inviteUrl.searchParams.set('invite', token);
  json(res, 201, {
    inviteUrl: inviteUrl.toString(),
    expiresAt: new Date(expiresAt * 1000).toISOString(),
    ...mergedWorkspace(database, session.userId),
  });
}

async function removeProjectMember(database, res, session, projectId, memberId) {
  ownerMembership(database, projectId, session.userId);
  const member = database.prepare(`SELECT pm.role, u.display_name AS displayName
      FROM project_members pm JOIN users u ON u.id=pm.user_id
      WHERE pm.project_id=? AND pm.user_id=?`).get(projectId, memberId);
  if (!member) throw new ApiError(404, 'That crew member is not on this project.');
  if (member.role === 'owner') throw new ApiError(400, 'The project owner cannot be removed.');
  database.transaction(() => {
    database.prepare('DELETE FROM project_members WHERE project_id=? AND user_id=?').run(projectId, memberId);
    clearMemberAssignments(database, projectId, memberId);
  })();
  json(res, 200, {
    removed: true,
    removedDisplayName: member.displayName,
    ...mergedWorkspace(database, session.userId),
  });
}

async function leaveSharedProject(database, res, session, projectId) {
  const membership = database.prepare('SELECT role FROM project_members WHERE project_id=? AND user_id=?')
    .get(projectId, session.userId);
  if (!membership) throw new ApiError(404, 'That shared project was not found.');
  if (membership.role === 'owner') throw new ApiError(400, 'Owners must delete the shared project instead of leaving it.');
  database.transaction(() => {
    database.prepare('DELETE FROM project_members WHERE project_id=? AND user_id=?').run(projectId, session.userId);
    clearMemberAssignments(database, projectId, session.userId);
  })();
  json(res, 200, { left: true, ...mergedWorkspace(database, session.userId) });
}

// Run inside the membership change so affected assignments and the next
// project revision become visible to other editors together.
function clearMemberAssignments(database, projectId, userId) {
  const row = database.prepare('SELECT data_json AS dataJson FROM shared_projects WHERE project_id=?').get(projectId);
  if (!row) return;
  const project = parseStoredJson(row.dataJson, 'The shared project could not be read.');
  let changed = false;
  const tasks = (project.tasks || []).map((task) => {
    if (task.assigneeId !== userId) return task;
    changed = true;
    return { ...task, assigneeId: '', updatedAt: nowIso() };
  });
  if (!changed) return;
  database.prepare(`UPDATE shared_projects SET data_json=?, revision=revision+1, updated_at=? WHERE project_id=?`)
    .run(JSON.stringify({ ...project, tasks }), nowIso(), projectId);
}

async function deleteSharedProject(database, res, session, projectId) {
  ownerMembership(database, projectId, session.userId);
  database.prepare('DELETE FROM shared_projects WHERE project_id=?').run(projectId);
  json(res, 200, { deleted: true, ...mergedWorkspace(database, session.userId) });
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

      // Check the origin of every mutation, including sign-in and registration.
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

      const publicInviteMatch = route.match(/^\/invites\/([A-Za-z0-9_-]{43})$/);
      if (req.method === 'GET' && publicInviteMatch) {
        await getProjectInvite(database, res, publicInviteMatch[1]);
        return;
      }

      const inviteRegistrationMatch = route.match(/^\/invites\/([A-Za-z0-9_-]{43})\/register$/);
      if (req.method === 'POST' && inviteRegistrationMatch) {
        await registerFromInvite(database, config, req, res, inviteRegistrationMatch[1]);
        return;
      }

      // All routes below require a session. Keep authenticated reads above
      // the CSRF check and authenticated writes below it.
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

      const inviteAcceptanceMatch = route.match(/^\/invites\/([A-Za-z0-9_-]{43})\/accept$/);
      if (req.method === 'POST' && inviteAcceptanceMatch) {
        await acceptProjectInvite(database, req, res, session, inviteAcceptanceMatch[1]);
        return;
      }

      const projectInviteMatch = route.match(/^\/projects\/([A-Za-z0-9][A-Za-z0-9_-]{0,127})\/invites$/);
      if (req.method === 'POST' && projectInviteMatch) {
        await createProjectInvite(database, config, req, res, session, assertProjectId(projectInviteMatch[1]));
        return;
      }

      const leaveProjectMatch = route.match(/^\/projects\/([A-Za-z0-9][A-Za-z0-9_-]{0,127})\/members\/me$/);
      if (req.method === 'DELETE' && leaveProjectMatch) {
        await leaveSharedProject(database, res, session, assertProjectId(leaveProjectMatch[1]));
        return;
      }

      const memberRemovalMatch = route.match(/^\/projects\/([A-Za-z0-9][A-Za-z0-9_-]{0,127})\/members\/(usr_[A-Za-z0-9-]{1,128})$/);
      if (req.method === 'DELETE' && memberRemovalMatch) {
        await removeProjectMember(
          database,
          res,
          session,
          assertProjectId(memberRemovalMatch[1]),
          memberRemovalMatch[2],
        );
        return;
      }

      const sharedProjectMatch = route.match(/^\/projects\/([A-Za-z0-9][A-Za-z0-9_-]{0,127})$/);
      if (req.method === 'DELETE' && sharedProjectMatch) {
        await deleteSharedProject(database, res, session, assertProjectId(sharedProjectMatch[1]));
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
        json(res, error.status, { error: error.message, ...error.details }, { headers: error.headers });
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

// The CLI reset revokes sessions. Registered passkeys must be removed
// separately if a device was lost.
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
