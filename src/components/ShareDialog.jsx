import { useEffect, useState } from 'react';
import {
  Check,
  CircleAlert,
  Copy,
  Link2,
  LoaderCircle,
  LogOut,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';

function displayExpiry(value) {
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? 'in 7 days'
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

export default function ShareDialog({
  project,
  currentUser,
  onClose,
  onCreateInvite,
  onRemoveMember,
  onLeaveProject,
}) {
  // Keep the one-time URL in this dialog only. Saving it to the project
  // would make the link visible to every editor and include it in exports.
  const [invite, setInvite] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const collaboration = project.collaboration;
  const members = collaboration?.members || [{ ...currentUser, role: 'owner' }];
  const isOwner = !collaboration || collaboration.role === 'owner';

  useEffect(() => {
    const handleKey = (event) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', handleKey);
    document.body.classList.add('drawer-open');
    return () => {
      window.removeEventListener('keydown', handleKey);
      document.body.classList.remove('drawer-open');
    };
  }, [onClose]);

  const createInvite = async () => {
    if (busy) return;
    setBusy('invite');
    setError('');
    try {
      const result = await onCreateInvite(project);
      setInvite({ url: result.inviteUrl, expiresAt: result.expiresAt });
      setCopied(false);
    } catch (cause) {
      setError(cause.message || 'The crew link could not be created.');
    } finally {
      setBusy('');
    }
  };

  const copyInvite = async () => {
    if (!invite?.url) return;
    try {
      await navigator.clipboard.writeText(invite.url);
      setCopied(true);
    } catch {
      setError('Copy was blocked by the browser. Select the link and copy it manually.');
    }
  };

  const removeMember = async (member) => {
    if (busy) return;
    setBusy(member.id);
    setError('');
    try {
      await onRemoveMember(project.id, member.id);
    } catch (cause) {
      setError(cause.message || 'That crew member could not be removed.');
    } finally {
      setBusy('');
    }
  };

  const leaveProject = async () => {
    if (busy) return;
    setBusy('leave');
    setError('');
    try {
      await onLeaveProject(project.id);
      onClose();
    } catch (cause) {
      setError(cause.message || 'The project could not be left.');
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="modal-scrim" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="share-dialog" role="dialog" aria-modal="true" aria-labelledby="share-title">
        <header>
          <div className="share-dialog__heading">
            <span><Users size={20} /></span>
            <div>
              <p className="eyebrow">Project crew</p>
              <h2 id="share-title">Share {project.name}</h2>
            </div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close crew settings"><X size={20} /></button>
        </header>

        <div className="share-dialog__body">
          {isOwner && (
            <section className="share-invite">
              <div className="share-section-title">
                <span><UserPlus size={18} /></span>
                <div><h3>Invite a wrenching partner</h3><p>Create a one-time link. They can sign in or make a crew account, then edit and take assignments.</p></div>
              </div>
              {!invite ? (
                <button className="btn btn--primary" onClick={createInvite} disabled={Boolean(busy)}>
                  {busy === 'invite' ? <LoaderCircle className="spin" size={17} /> : <Link2 size={17} />}
                  {busy === 'invite' ? 'Creating link…' : 'Create crew link'}
                </button>
              ) : (
                <div className="share-link-box">
                  <label>
                    <span>One-time invitation</span>
                    <input value={invite.url} readOnly onFocus={(event) => event.target.select()} />
                  </label>
                  <button onClick={copyInvite}>{copied ? <Check size={17} /> : <Copy size={17} />}{copied ? 'Copied' : 'Copy'}</button>
                  <small>Expires {displayExpiry(invite.expiresAt)}. The link stops working after one person joins.</small>
                </div>
              )}
            </section>
          )}

          <section className="share-members">
            <div className="share-section-title">
              <span><Users size={18} /></span>
              <div><h3>Crew with access</h3><p>{members.length} {members.length === 1 ? 'person can' : 'people can'} open this project.</p></div>
            </div>
            <div className="member-list">
              {members.map((member) => (
                <div className="member-row" key={member.id}>
                  <span className="member-avatar">{member.displayName?.charAt(0).toUpperCase()}</span>
                  <span className="member-copy">
                    <strong>{member.displayName}{member.id === currentUser.id ? ' (you)' : ''}</strong>
                    <small>@{member.username}</small>
                  </span>
                  <span className={`member-role member-role--${member.role}`}><ShieldCheck size={13} /> {member.role === 'owner' ? 'Owner' : 'Editor'}</span>
                  {isOwner && member.role !== 'owner' && (
                    <button className="member-remove" onClick={() => removeMember(member)} disabled={Boolean(busy)} aria-label={`Remove ${member.displayName}`} title="Remove from project">
                      {busy === member.id ? <LoaderCircle className="spin" size={16} /> : <Trash2 size={16} />}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>

          {!isOwner && (
            <section className="share-leave">
              <div><strong>Leave this project</strong><span>It will disappear from your shop, but the owner keeps all project data.</span></div>
              <button onClick={leaveProject} disabled={Boolean(busy)}>{busy === 'leave' ? <LoaderCircle className="spin" size={16} /> : <LogOut size={16} />} Leave</button>
            </section>
          )}

          {error && <p className="auth-message auth-message--error" role="alert"><CircleAlert size={17} /> {error}</p>}
        </div>

        <footer><button className="btn btn--primary" onClick={onClose}>Done</button></footer>
      </section>
    </div>
  );
}
