import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
} from '@simplewebauthn/browser';

const API_BASE = `${import.meta.env.BASE_URL}api`;

export class ApiRequestError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
  }
}

async function request(path, { method = 'GET', body, csrfToken } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (csrfToken) headers['X-CSRF-Token'] = csrfToken;
  const response = await fetch(`${API_BASE}${path}`, {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiRequestError(
      payload?.error || 'Gearman could not reach the server. Try again.',
      response.status,
    );
  }
  return payload;
}

export function supportsPasskeys() {
  return browserSupportsWebAuthn();
}

export function getSession() {
  return request('/session');
}

export function signInWithPassword(username, password) {
  return request('/session/password', {
    method: 'POST',
    body: { username, password },
  });
}

export async function signInWithPasskey() {
  if (!supportsPasskeys()) throw new Error('This browser does not support passkeys.');
  const started = await request('/passkeys/authentication/options', {
    method: 'POST',
    body: {},
  });
  const response = await startAuthentication({ optionsJSON: started.options });
  return request('/passkeys/authentication/verify', {
    method: 'POST',
    body: { response },
  });
}

export function signOut(csrfToken) {
  return request('/session/logout', {
    method: 'POST',
    body: {},
    csrfToken,
  });
}

export function changePassword(csrfToken, currentPassword, newPassword) {
  return request('/session/password/change', {
    method: 'POST',
    body: { currentPassword, newPassword },
    csrfToken,
  });
}

export function getServerWorkspace() {
  return request('/workspace');
}

export function saveServerWorkspace(csrfToken, workspace) {
  return request('/workspace', {
    method: 'PUT',
    body: { workspace },
    csrfToken,
  });
}

export function getPasskeys() {
  return request('/passkeys');
}

export async function addPasskey(csrfToken, label) {
  if (!supportsPasskeys()) throw new Error('This browser does not support passkeys.');
  const started = await request('/passkeys/registration/options', {
    method: 'POST',
    body: {},
    csrfToken,
  });
  const response = await startRegistration({ optionsJSON: started.options });
  return request('/passkeys/registration/verify', {
    method: 'POST',
    body: { response, label },
    csrfToken,
  });
}

export function removePasskey(csrfToken, credentialId) {
  return request(`/passkeys/${encodeURIComponent(credentialId)}`, {
    method: 'DELETE',
    csrfToken,
  });
}
