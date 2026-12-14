import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Wrench } from 'lucide-react';
import App from './App';
import AccountDialog from './components/AccountDialog';
import InviteScreen from './components/InviteScreen';
import LoginScreen from './components/LoginScreen';
import {
  acceptProjectInvite,
  getProjectInvite,
  getSession,
  registerWithInvite,
  signOut,
} from './lib/api';

export default function AuthApp() {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [serverError, setServerError] = useState('');
  const [accountOpen, setAccountOpen] = useState(false);
  // Keep the invite across sign-in. Looking it up only previews the project.
  // Joining requires registration or explicit acceptance by the signed-in user.
  const [inviteToken, setInviteToken] = useState(() => new URLSearchParams(window.location.search).get('invite') || '');
  const [invite, setInvite] = useState(null);
  const [inviteLoading, setInviteLoading] = useState(Boolean(inviteToken));
  const [inviteError, setInviteError] = useState('');
  const [inviteLoginMode, setInviteLoginMode] = useState(false);

  const refreshSession = useCallback(() => {
    setLoading(true);
    setServerError('');
    getSession()
      .then((result) => {
        setSession(result.authenticated ? result : null);
        setAccountOpen(Boolean(result.authenticated && result.user.mustChangePassword));
      })
      .catch((error) => setServerError(error.message || 'Gearman could not reach its server.'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(refreshSession, [refreshSession]);

  useEffect(() => {
    if (!inviteToken) return undefined;
    let active = true;
    setInviteLoading(true);
    setInviteError('');
    getProjectInvite(inviteToken)
      .then((result) => {
        if (active) setInvite(result.invite);
      })
      .catch((error) => {
        if (active) setInviteError(error.message || 'That invitation could not be opened.');
      })
      .finally(() => {
        if (active) setInviteLoading(false);
      });
    return () => {
      active = false;
    };
  }, [inviteToken]);

  useEffect(() => {
    if (session?.user.mustChangePassword) setAccountOpen(true);
  }, [session?.user.mustChangePassword]);

  const handleSignOut = async () => {
    if (!session) return;
    await signOut(session.csrfToken);
    setAccountOpen(false);
    setSession(null);
  };

  const handleSessionExpired = useCallback(() => {
    setAccountOpen(false);
    setSession(null);
  }, []);

  const handleOpenAccount = useCallback(() => setAccountOpen(true), []);

  // Remove the single-use token from the current history entry on exit.
  const clearInvite = useCallback(() => {
    const url = new URL(window.location.href);
    url.searchParams.delete('invite');
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    setInviteToken('');
    setInvite(null);
    setInviteError('');
    setInviteLoginMode(false);
  }, []);

  if (loading || inviteLoading) {
    return (
      <div className="boot-screen">
        <span className="boot-screen__mark"><Wrench size={28} /></span>
        <strong>Opening the shop…</strong>
      </div>
    );
  }

  if (serverError) {
    return (
      <div className="auth-unavailable">
        <span><Wrench size={28} /></span>
        <p className="eyebrow">Shop connection</p>
        <h1>The server is off the lift</h1>
        <p>{serverError}</p>
        <button className="btn btn--primary" onClick={refreshSession}>
          <RefreshCw size={17} /> Try again
        </button>
      </div>
    );
  }

  if (inviteToken && inviteError) {
    return (
      <div className="auth-unavailable">
        <span><Wrench size={28} /></span>
        <p className="eyebrow">Crew invitation</p>
        <h1>That shop link has expired</h1>
        <p>{inviteError}</p>
        <button className="btn btn--primary" onClick={clearInvite}>Open Gearman</button>
      </div>
    );
  }

  if (inviteToken && invite) {
    if (!session && inviteLoginMode) {
      return (
        <LoginScreen
          invitation={invite}
          onBackToInvite={() => setInviteLoginMode(false)}
          onAuthenticated={(result) => setSession(result)}
        />
      );
    }
    return (
      <InviteScreen
        invite={invite}
        session={session}
        onUseExistingAccount={() => setInviteLoginMode(true)}
        onCancel={clearInvite}
        onRegister={async (account) => {
          const result = await registerWithInvite(inviteToken, account);
          setSession(result);
          clearInvite();
        }}
        onAccept={async () => {
          await acceptProjectInvite(session.csrfToken, inviteToken);
          clearInvite();
        }}
      />
    );
  }

  if (!session) {
    return <LoginScreen onAuthenticated={(result) => {
      setSession(result);
      setAccountOpen(Boolean(result.user.mustChangePassword));
    }} />;
  }

  return (
    <>
      <App
        session={session}
        onSessionExpired={handleSessionExpired}
        onOpenAccount={handleOpenAccount}
      />
      {accountOpen && (
        <AccountDialog
          session={session}
          required={session.user.mustChangePassword}
          onClose={() => setAccountOpen(false)}
          onSessionChange={setSession}
          onSignOut={handleSignOut}
        />
      )}
    </>
  );
}
