import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Wrench } from 'lucide-react';
import App from './App';
import AccountDialog from './components/AccountDialog';
import LoginScreen from './components/LoginScreen';
import { getSession, signOut } from './lib/api';

export default function AuthApp() {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [serverError, setServerError] = useState('');
  const [accountOpen, setAccountOpen] = useState(false);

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

  if (loading) {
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
