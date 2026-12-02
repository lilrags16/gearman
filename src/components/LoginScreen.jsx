import { useMemo, useState } from 'react';
import {
  CircleAlert,
  Fingerprint,
  Gauge,
  KeyRound,
  LoaderCircle,
  PackageCheck,
  ShieldCheck,
  Users,
} from 'lucide-react';
import Logo from './Logo';
import {
  signInWithPasskey,
  signInWithPassword,
  supportsPasskeys,
} from '../lib/api';

function friendlyError(error, fallback) {
  if (error instanceof DOMException && error.name === 'NotAllowedError') {
    return 'Passkey sign-in was canceled, timed out, or no Gearman passkey was available.';
  }
  return error?.message || fallback;
}

export default function LoginScreen({ onAuthenticated, invitation = null, onBackToInvite = null }) {
  const [username, setUsername] = useState(invitation ? '' : 'owner');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const passkeysAvailable = useMemo(() => supportsPasskeys(), []);

  const passwordLogin = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy('password');
    setError('');
    try {
      onAuthenticated(await signInWithPassword(username, password));
    } catch (cause) {
      setError(friendlyError(cause, 'Gearman could not sign you in.'));
    } finally {
      setBusy('');
    }
  };

  const passkeyLogin = async () => {
    if (busy || !passkeysAvailable) return;
    setBusy('passkey');
    setError('');
    try {
      onAuthenticated(await signInWithPasskey());
    } catch (cause) {
      setError(friendlyError(cause, 'Gearman could not verify that passkey.'));
    } finally {
      setBusy('');
    }
  };

  return (
    <main className="login-screen">
      <section className="login-pitch" aria-label="Gearman overview">
        <Logo />
        <div className="login-pitch__copy">
          <p className="eyebrow">Project command center</p>
          <h1>Keep every job, part, and next move in one bay.</h1>
          <p>Built for the way garage projects actually happen—from the first teardown photo to the last part on the bench.</p>
        </div>
        <div className="login-benefits">
          <div><Gauge size={19} /><span><strong>See what’s ready</strong>Dependencies make the next job obvious.</span></div>
          <div><PackageCheck size={19} /><span><strong>Finish the parts run</strong>Track needed, ordered, and received parts.</span></div>
          <div><ShieldCheck size={19} /><span><strong>Private shop data</strong>Your projects live in server-side SQLite.</span></div>
        </div>
      </section>

      <section className="login-panel" aria-labelledby="login-title">
        <div className="login-card">
          {invitation && (
            <div className="login-invite-note">
              <Users size={18} />
              <span><strong>Sign in to join {invitation.projectName}</strong>Your invitation will be waiting after sign-in.</span>
              {onBackToInvite && <button onClick={onBackToInvite}>Create account</button>}
            </div>
          )}
          <div className="login-card__mark"><KeyRound size={22} /></div>
          <p className="eyebrow">Authorized crew only</p>
          <h2 id="login-title">Unlock the shop</h2>
          <p className="login-card__intro">Use a passkey for the quickest sign-in, or the owner password as a backup.</p>

          <button
            type="button"
            className="passkey-login"
            onClick={passkeyLogin}
            disabled={Boolean(busy) || !passkeysAvailable}
          >
            {busy === 'passkey' ? <LoaderCircle className="spin" size={20} /> : <Fingerprint size={21} />}
            {busy === 'passkey' ? 'Waiting for your device…' : 'Sign in with a passkey'}
          </button>
          {!passkeysAvailable && <p className="login-support-note">Passkeys are unavailable in this browser. Use the owner password.</p>}

          <div className="login-divider"><span>or use the recovery password</span></div>

          <form onSubmit={passwordLogin} className="login-form">
            <label className="field">
              <span>Username</span>
              <input
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                autoComplete="username webauthn"
                autoCapitalize="none"
                spellCheck="false"
                required
              />
            </label>
            <label className="field">
              <span>Password</span>
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                required
              />
            </label>
            <button className="btn btn--primary login-submit" disabled={Boolean(busy)}>
              {busy === 'password' ? <LoaderCircle className="spin" size={18} /> : <KeyRound size={18} />}
              {busy === 'password' ? 'Signing in…' : 'Sign in with password'}
            </button>
          </form>

          {error && <p className="auth-message auth-message--error" role="alert"><CircleAlert size={17} />{error}</p>}
          <p className="login-card__security"><ShieldCheck size={15} /> Secured with server-side sessions and phishing-resistant passkeys.</p>
        </div>
      </section>
    </main>
  );
}
