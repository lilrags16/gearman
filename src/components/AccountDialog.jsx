import { useEffect, useMemo, useState } from 'react';
import {
  CircleAlert,
  Fingerprint,
  KeyRound,
  LoaderCircle,
  LockKeyhole,
  LogOut,
  Plus,
  ShieldCheck,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import {
  addPasskey,
  changePassword,
  getPasskeys,
  removePasskey,
  supportsPasskeys,
} from '../lib/api';

function displayDate(value) {
  if (!value) return 'Never used';
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? 'Recently'
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date);
}

function friendlyPasskeyError(error, fallback) {
  if (error instanceof DOMException && error.name === 'NotAllowedError') {
    return 'Passkey setup was canceled or timed out.';
  }
  return error?.message || fallback;
}

export default function AccountDialog({ session, required, onClose, onSessionChange, onSignOut }) {
  const [passkeys, setPasskeys] = useState([]);
  const [loadingPasskeys, setLoadingPasskeys] = useState(true);
  const [passkeyLabel, setPasskeyLabel] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState(null);
  const passkeySupport = useMemo(() => supportsPasskeys(), []);

  useEffect(() => {
    document.body.classList.add('drawer-open');
    getPasskeys()
      .then((result) => setPasskeys(result.passkeys || []))
      .catch((error) => setMessage({ tone: 'error', text: error.message }))
      .finally(() => setLoadingPasskeys(false));
    return () => document.body.classList.remove('drawer-open');
  }, []);

  const savePassword = async (event) => {
    event.preventDefault();
    if (busy) return;
    if (newPassword !== confirmPassword) {
      setMessage({ tone: 'error', text: 'The new passwords do not match.' });
      return;
    }
    setBusy('password');
    setMessage(null);
    try {
      const updated = await changePassword(session.csrfToken, currentPassword, newPassword);
      // Use the server's refreshed mustChangePassword flag to unlock passkey
      // enrollment only after the password update has succeeded.
      onSessionChange(updated);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setMessage({ tone: 'success', text: 'Recovery password updated. Other signed-in devices were logged out.' });
    } catch (error) {
      setMessage({ tone: 'error', text: error.message || 'The password could not be changed.' });
    } finally {
      setBusy('');
    }
  };

  const createPasskey = async () => {
    if (busy || !passkeySupport || required) return;
    setBusy('passkey');
    setMessage(null);
    try {
      const result = await addPasskey(session.csrfToken, passkeyLabel);
      const next = result.passkeys || [];
      setPasskeys(next);
      setPasskeyLabel('');
      onSessionChange({ ...session, passkeyCount: next.length });
      setMessage({ tone: 'success', text: 'Passkey added. It is ready for your next sign-in.' });
    } catch (error) {
      setMessage({ tone: 'error', text: friendlyPasskeyError(error, 'The passkey could not be added.') });
    } finally {
      setBusy('');
    }
  };

  const deletePasskey = async (credentialId) => {
    if (busy) return;
    setBusy(credentialId);
    setMessage(null);
    try {
      const result = await removePasskey(session.csrfToken, credentialId);
      const next = result.passkeys || [];
      setPasskeys(next);
      onSessionChange({ ...session, passkeyCount: next.length });
      setMessage({ tone: 'success', text: 'Passkey removed.' });
    } catch (error) {
      setMessage({ tone: 'error', text: error.message || 'The passkey could not be removed.' });
    } finally {
      setBusy('');
    }
  };

  const logout = async () => {
    if (busy) return;
    setBusy('logout');
    setMessage(null);
    try {
      await onSignOut();
    } catch (error) {
      setMessage({ tone: 'error', text: error.message || 'Gearman could not sign out.' });
      setBusy('');
    }
  };

  return (
    <>
      <button className="modal-scrim account-scrim" onClick={required ? undefined : onClose} aria-label={required ? undefined : 'Close account settings'} />
      <section className="account-dialog" role="dialog" aria-modal="true" aria-labelledby="account-title">
        <header>
          <div className="account-heading">
            <span><UserRound size={20} /></span>
            <div>
              <p className="eyebrow">Shop access</p>
              <h2 id="account-title">Account & security</h2>
            </div>
          </div>
          {!required && <button className="icon-btn" onClick={onClose} aria-label="Close account settings"><X size={20} /></button>}
        </header>

        <div className="account-dialog__body">
          {required && (
            <div className="account-required" role="alert">
              <LockKeyhole size={20} />
              <span><strong>Replace the temporary password.</strong> This one-time security step is required before you can add a passkey.</span>
            </div>
          )}

          <section className="account-identity">
            <span className="account-avatar">{session.user.displayName.charAt(0).toUpperCase()}</span>
            <div><strong>{session.user.displayName}</strong><span>@{session.user.username}</span></div>
            <span className="account-role"><ShieldCheck size={14} /> Gearman account</span>
          </section>

          <section className="account-section" aria-labelledby="password-title">
            <div className="account-section__title">
              <span><KeyRound size={18} /></span>
              <div><h3 id="password-title">Recovery password</h3><p>Keep a strong password for devices that cannot use your passkey.</p></div>
            </div>
            <form className="account-password-form" onSubmit={savePassword}>
              <label className="field">
                <span>Current password</span>
                <input type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required />
              </label>
              <div className="field-row">
                <label className="field">
                  <span>New password</span>
                  <input type="password" minLength="12" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required />
                </label>
                <label className="field">
                  <span>Confirm new password</span>
                  <input type="password" minLength="12" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required />
                </label>
              </div>
              <div className="account-form-action">
                <small>12 characters minimum</small>
                <button className="btn btn--primary" disabled={Boolean(busy)}>
                  {busy === 'password' ? <LoaderCircle className="spin" size={17} /> : <KeyRound size={17} />}
                  {busy === 'password' ? 'Updating…' : 'Update password'}
                </button>
              </div>
            </form>
          </section>

          <section className={`account-section ${required ? 'account-section--locked' : ''}`} aria-labelledby="passkeys-title">
            <div className="account-section__title">
              <span><Fingerprint size={19} /></span>
              <div><h3 id="passkeys-title">Passkeys</h3><p>Use Face ID, a fingerprint, device PIN, or hardware security key.</p></div>
            </div>

            {loadingPasskeys ? (
              <div className="passkey-loading"><LoaderCircle className="spin" size={17} /> Loading passkeys…</div>
            ) : (
              <div className="account-passkey-list">
                {passkeys.map((passkey) => (
                  <div className="account-passkey" key={passkey.id}>
                    <span><KeyRound size={18} /></span>
                    <div>
                      <strong>{passkey.label}</strong>
                      <small>{passkey.lastUsedAt ? `Last used ${displayDate(passkey.lastUsedAt)}` : `Added ${displayDate(passkey.createdAt)}`}{passkey.backedUp ? ' · Synced' : ''}</small>
                    </div>
                    <button type="button" onClick={() => deletePasskey(passkey.id)} disabled={Boolean(busy)} aria-label={`Remove ${passkey.label}`}>
                      {busy === passkey.id ? <LoaderCircle className="spin" size={16} /> : <Trash2 size={16} />}
                    </button>
                  </div>
                ))}
                {!passkeys.length && <p className="account-passkey-empty"><ShieldCheck size={17} /> No passkey enrolled yet. Your password remains the recovery method.</p>}
              </div>
            )}

            <div className="passkey-create">
              <input value={passkeyLabel} onChange={(event) => setPasskeyLabel(event.target.value)} maxLength="60" placeholder="Name this passkey (optional)" aria-label="Passkey name" disabled={required || Boolean(busy)} />
              <button type="button" className="btn btn--ghost" onClick={createPasskey} disabled={required || Boolean(busy) || !passkeySupport}>
                {busy === 'passkey' ? <LoaderCircle className="spin" size={17} /> : <Plus size={17} />}
                {busy === 'passkey' ? 'Adding…' : 'Add passkey'}
              </button>
            </div>
            {!passkeySupport && <p className="account-support-note">Open Gearman in an up-to-date browser to add a passkey.</p>}
          </section>

          {message && (
            <p className={`auth-message ${message.tone === 'error' ? 'auth-message--error' : 'auth-message--success'}`} role={message.tone === 'error' ? 'alert' : 'status'}>
              {message.tone === 'error' ? <CircleAlert size={17} /> : <ShieldCheck size={17} />}{message.text}
            </p>
          )}
        </div>

        <footer>
          <button type="button" className="account-signout" onClick={logout} disabled={Boolean(busy)}>
            {busy === 'logout' ? <LoaderCircle className="spin" size={17} /> : <LogOut size={17} />} Sign out
          </button>
          {!required && <button type="button" className="btn btn--primary" onClick={onClose}>Done</button>}
        </footer>
      </section>
    </>
  );
}
