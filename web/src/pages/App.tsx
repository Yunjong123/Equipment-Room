import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { useAuth, SignInForm } from '../auth';
import { useSettings } from '../hooks';
import { ErrorNotice, Loading } from '../components/ui';

export function App() {
  const auth = useAuth();
  const settings = useSettings();
  const [signup, setSignup] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (auth.user) window.scrollTo(0, 0);
  }, [auth.user?.id]);
  if (auth.loading)
    return (
      <main className="container">
        <Loading />
      </main>
    );
  if (!auth.user)
    return (
      <div className="sign-in-page">
        <header className="lobby-header">
          <span>Community equipment library</span>
          <span>{settings.data?.name || 'Equipment Room'}</span>
        </header>
        <main className="sign-in-layout">
          <section className="introduction">
            <div className="room-ticket" aria-hidden="true">
              <span>ER</span>
              <strong>01</strong>
            </div>
            <p className="eyebrow">Member lending desk</p>
            <h1>Borrow club equipment</h1>
            <p className="introduction-copy">
              Cameras, microphones, lights, and the practical things that make a project possible.
            </p>
            <dl className="desk-notes">
              <div>
                <dt>Reserve</dt>
                <dd>Choose the exact item and dates you need.</dd>
              </div>
              <div>
                <dt>Collect</dt>
                <dd>Bring your member details to the club desk.</dd>
              </div>
              <div>
                <dt>Return</dt>
                <dd>Staff check the item back in with you.</dd>
              </div>
            </dl>
          </section>
          <section className="sign-in-card">
            <header className="sign-in-card-header">
              <span>Desk access</span>
              <h2>{signup ? 'Create an account' : 'Sign in'}</h2>
            </header>
            <SignInForm key={signup ? 'signup' : 'login'} signup={signup} />
            {settings.data?.allowSignup && (
              <button className="text-button" onClick={() => setSignup(!signup)}>
                {signup ? 'Back to sign in' : 'Create a member account'}
              </button>
            )}
            {settings.data?.demo && (
              <aside className="demo-box">
                <p className="demo-title">Practice accounts</p>
                <dl>
                  <div>
                    <dt>Member</dt>
                    <dd>jordan@example.com</dd>
                  </div>
                  <div>
                    <dt>Staff</dt>
                    <dd>casey@example.com</dd>
                  </div>
                  <div>
                    <dt>Password</dt>
                    <dd>DemoRoom2026!</dd>
                  </div>
                </dl>
              </aside>
            )}
          </section>
        </main>
      </div>
    );
  async function logout() {
    if (!window.confirm('Sign out? Unsaved changes on this page will be discarded.')) return;
    setLeaving(true);
    setError(null);
    try {
      await auth.logout();
    } catch (cause) {
      setError(cause);
    } finally {
      setLeaving(false);
    }
  }
  return (
    <div key={auth.user.id}>
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <header className="site-header">
        <div className="container header-inner">
          <Link to="/" className="brand">
            <span className="brand-mark" aria-hidden="true">
              ER
            </span>
            <span className="brand-copy">
              <strong>Equipment Room</strong>
              <small>{settings.data?.name}</small>
            </span>
          </Link>
          <nav aria-label="Main navigation">
            <NavLink to="/" end>
              Equipment
            </NavLink>
            <NavLink to="/bookings">My reservations</NavLink>
            <NavLink to="/issues">Condition reports</NavLink>
            {auth.user.role === 'staff' && <NavLink to="/staff">Staff desk</NavLink>}
          </nav>
          <div className="account">
            <span className="account-label">Signed in as</span>
            <strong>{auth.user.name}</strong>
            <button className="text-button" disabled={leaving} onClick={() => void logout()}>
              Sign out
            </button>
          </div>
        </div>
      </header>
      <div className="context-bar">
        <div className="container">
          {settings.data?.demo && <span className="context-label">Local demo</span>}
          <span>Desk calendar: {settings.data?.timeZone || 'club time zone'}</span>
        </div>
      </div>
      <main className="container main" id="main">
        <ErrorNotice error={error} />
        <Outlet />
      </main>
      <footer className="container footer">
        Equipment Room
        <span>Club equipment reservations</span>
      </footer>
    </div>
  );
}
export function RouteError() {
  return (
    <main className="container main">
      <h1>This page is unavailable.</h1>
      <p>The address may be incorrect, or something could not be loaded.</p>
      <Link to="/">Back to equipment</Link>
    </main>
  );
}
