import { useState } from 'react';
import {
  CheckCircle2,
  CircleAlert,
  KeyRound,
  LoaderCircle,
  ShieldCheck,
  UserPlus,
  Users,
  Wrench,
} from 'lucide-react';
import Logo from './Logo';

export default function InviteScreen({
  invite,
  session,
  onRegister,
  onAccept,
  onUseExistingAccount,
  onCancel,
}) {
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const register = async (event) => {
    event.preventDefault();
    if (busy) return;
    if (password !== confirmPassword) {
      setError('The passwords do not match.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onRegister({ displayName, username, password });
    } catch (cause) {
      setError(cause.message || 'Your crew account could not be created.');
    } finally {
      setBusy(false);
    }
  };

  const accept = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await onAccept();
    } catch (cause) {
      setError(cause.message || 'The project could not be joined.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="login-screen invite-screen">
      <section className="login-pitch invite-pitch" aria-label="Project invitation">
        <Logo />
        <div className="login-pitch__copy">
          <p className="eyebrow">Crew invitation</p>
          <h1>{invite.inviterName} opened a bay for you.</h1>
          <p>Join the project, claim work orders, update the parts run, and keep the build log moving.</p>
        </div>
        <div className="invite-project-plate">
          <span><Wrench size={22} /></span>
          <div><small>Shared project</small><strong>{invite.projectName}</strong></div>
          <em>Editor</em>
        </div>
        <div className="login-benefits">
          <div><Users size={19} /><span><strong>One shared plan</strong>Everyone sees the same tasks and parts.</span></div>
          <div><CheckCircle2 size={19} /><span><strong>Clear assignments</strong>Know who owns the next move.</span></div>
          <div><ShieldCheck size={19} /><span><strong>Account protected</strong>Add a passkey after joining.</span></div>
        </div>
      </section>

      <section className="login-panel" aria-labelledby="invite-title">
        <div className="login-card invite-card">
          <div className="login-card__mark"><UserPlus size={22} /></div>
          <p className="eyebrow">Join the project</p>
          <h2 id="invite-title">{session ? `Ready, ${session.user.displayName}?` : 'Create your crew account'}</h2>
          <p className="login-card__intro">
            {session
              ? `Accept access to ${invite.projectName} with @${session.user.username}.`
              : 'This one-time invitation is the only way to create a new Gearman account.'}
          </p>

          {session ? (
            <div className="invite-accept-actions">
              <button className="btn btn--primary" onClick={accept} disabled={busy}>
                {busy ? <LoaderCircle className="spin" size={18} /> : <Users size={18} />}
                {busy ? 'Joining project…' : 'Join shared project'}
              </button>
              <button className="btn btn--ghost" onClick={onCancel} disabled={busy}>Not now</button>
            </div>
          ) : (
            <>
              <form className="login-form invite-register-form" onSubmit={register}>
                <label className="field">
                  <span>Your name</span>
                  <input value={displayName} onChange={(event) => setDisplayName(event.target.value)} autoComplete="name" maxLength="80" required autoFocus />
                </label>
                <label className="field">
                  <span>Username</span>
                  <input value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" autoCapitalize="none" spellCheck="false" minLength="3" maxLength="40" required />
                </label>
                <label className="field">
                  <span>Password</span>
                  <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" minLength="12" required />
                </label>
                <label className="field">
                  <span>Confirm password</span>
                  <input type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} autoComplete="new-password" minLength="12" required />
                </label>
                <button className="btn btn--primary login-submit" disabled={busy}>
                  {busy ? <LoaderCircle className="spin" size={18} /> : <KeyRound size={18} />}
                  {busy ? 'Creating account…' : 'Create account and join'}
                </button>
              </form>
              <div className="invite-existing">
                <span>Already have a Gearman account?</span>
                <button onClick={onUseExistingAccount}>Sign in first</button>
              </div>
            </>
          )}

          {error && <p className="auth-message auth-message--error" role="alert"><CircleAlert size={17} />{error}</p>}
          <p className="login-card__security"><ShieldCheck size={15} /> One-time link · expires automatically · server-side access control</p>
        </div>
      </section>
    </main>
  );
}
