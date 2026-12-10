import { useEffect, useState } from 'react';
import { getSession, logout, type Session } from './auth';
import AdminPanel from './components/AdminPanel';
import AuthPanel from './components/AuthPanel';
import WorkshopList from './components/WorkshopList';

type View = 'list' | 'auth' | 'admin';

export default function App() {
  const [view, setView] = useState<View>('list');
  const [session, setSession] = useState<Session | null>(null);

  const refreshSession = async () => setSession(await getSession());
  useEffect(() => { void refreshSession(); }, []);

  const isAdmin = session?.groups.includes('admin') ?? false;

  return (
    <>
      <nav className="navbar navbar-dark bg-dark mb-4">
        <div className="container">
          <button className="navbar-brand btn btn-link text-white text-decoration-none" onClick={() => setView('list')}>
            Talleres
          </button>
          <div className="d-flex gap-2 align-items-center">
            {isAdmin && (
              <button className="btn btn-outline-warning btn-sm" onClick={() => setView('admin')}>Panel admin</button>
            )}
            {session ? (
              <>
                <span className="text-white small">{session.email}{isAdmin && ' (admin)'}</span>
                <button className="btn btn-outline-light btn-sm"
                  onClick={async () => { await logout(); await refreshSession(); setView('list'); }}>
                  Salir
                </button>
              </>
            ) : (
              <button className="btn btn-primary btn-sm" onClick={() => setView('auth')}>Ingresar</button>
            )}
          </div>
        </div>
      </nav>

      <main className="container pb-5">
        {view === 'list' && <WorkshopList session={session} onNeedLogin={() => setView('auth')} />}
        {view === 'auth' && <AuthPanel onDone={async () => { await refreshSession(); setView('list'); }} />}
        {view === 'admin' && isAdmin && <AdminPanel />}
      </main>
    </>
  );
}
