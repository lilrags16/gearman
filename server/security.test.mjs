import assert from 'node:assert/strict';
import test from 'node:test';
import {
  hashPassword,
  normalizeUsername,
  parseCookies,
  verifyPassword,
} from './security.mjs';

test('password hashes verify the original password only', () => {
  const hash = hashPassword('a sufficiently long shop password');
  assert.equal(verifyPassword('a sufficiently long shop password', hash), true);
  assert.equal(verifyPassword('the wrong shop password', hash), false);
});

test('usernames are normalized and restricted', () => {
  assert.equal(normalizeUsername(' Owner.Name '), 'owner.name');
  assert.throws(() => normalizeUsername('no spaces allowed'));
});

test('cookie parsing does not overwrite the first value', () => {
  assert.deepEqual(parseCookies('session=first; theme=dark; session=second'), {
    session: 'first',
    theme: 'dark',
  });
});
