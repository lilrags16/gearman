import path from 'node:path';

const port = Number.parseInt(process.env.GEARMAN_PORT || '4195', 10);

// The API and account CLI read this at startup. An explicit database file
// overrides the directory for both.
export const config = Object.freeze({
  port: Number.isInteger(port) && port > 0 && port < 65536 ? port : 4195,
  host: process.env.GEARMAN_HOST || '127.0.0.1',
  dataDirectory: process.env.GEARMAN_DATA_DIR || '/var/lib/gearman',
  databasePath: process.env.GEARMAN_DATABASE_PATH
    || path.join(process.env.GEARMAN_DATA_DIR || '/var/lib/gearman', 'gearman.sqlite'),
  basePath: process.env.GEARMAN_API_BASE || '/tools/gearman/api',
  appPath: process.env.GEARMAN_APP_PATH || '/tools/gearman/',
  trustedOrigin: process.env.GEARMAN_TRUSTED_ORIGIN || 'https://bragsdale.net',
  rpId: process.env.GEARMAN_RP_ID || 'bragsdale.net',
  rpName: process.env.GEARMAN_RP_NAME || 'Gearman',
  sessionDays: 30,
  challengeSeconds: 5 * 60,
  maxWorkspaceBytes: 25 * 1024 * 1024,
});

// The origin is matched against browser and WebAuthn requests. The app
// path scopes cookies and invite links while basePath routes the API.
export function validateConfig(value = config) {
  const origin = new URL(value.trustedOrigin);
  if (!['https:', 'http:'].includes(origin.protocol) || origin.pathname !== '/') {
    throw new Error('GEARMAN_TRUSTED_ORIGIN must be an origin without a path.');
  }
  if (origin.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(origin.hostname)) {
    throw new Error('Gearman requires HTTPS outside local tests.');
  }
  if (!value.basePath.startsWith('/') || value.basePath.endsWith('/')) {
    throw new Error('GEARMAN_API_BASE must start with / and must not end with /.');
  }
  if (!value.appPath.startsWith('/') || !value.appPath.endsWith('/')) {
    throw new Error('GEARMAN_APP_PATH must start and end with /.');
  }
  return value;
}
