import {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  type ReactNode,
  type FormEvent
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { SessionInfo, User } from '../../shared/types.ts';
import { request, post, setSession, ApiError } from './api';

const AuthContext = createContext<{
  user: User | null;
  loading: boolean;
  accept: (info: SessionInfo, broadcast?: boolean) => void;
  logout: () => Promise<void>;
} | null>(null);
const channelName = 'equipment-room-session';

export function AuthProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const userRef = useRef<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [expired, setExpired] = useState(false);
  const [error, setError] = useState('');
  const channel = useRef<BroadcastChannel | null>(null);
  const sessionCheck = useRef(0);
  function accept(info: SessionInfo, broadcast = true) {
    // A completed sign-in supersedes session checks that started before it.
    sessionCheck.current++;
    if (setSession(info.user?.id || null, info.csrfToken)) {
      void client.cancelQueries();
      client.clear();
    }
    userRef.current = info.user;
    setUser(info.user);
    setLoading(false);
    setExpired(false);
    setError('');
    if (broadcast) channel.current?.postMessage({ kind: info.user ? 'login' : 'logout' });
  }
  useEffect(
    () => {
      let alive = true;
      const sync = async (logout = false) => {
        const current = ++sessionCheck.current;
        try {
          const info = await request<SessionInfo>('/auth/session');
          if (!alive || current !== sessionCheck.current) return;
          if (!info.user && userRef.current && !logout) {
            setSession(userRef.current.id, info.csrfToken);
            setExpired(true);
          } else accept(info, false);
          setError('');
        } catch (cause) {
          if (alive && current === sessionCheck.current && !(cause instanceof ApiError && cause.code === 'ACCOUNT_CHANGED')) {
            setError(cause instanceof Error ? cause.message : 'Could not load your session.');
          }
        } finally {
          if (alive && current === sessionCheck.current) setLoading(false);
        }
      };
      void sync();
      const onFocus = () => void sync();
      const onExpired = () => void sync();
      if ('BroadcastChannel' in window) {
        channel.current = new BroadcastChannel(channelName);
        channel.current.onmessage = (event) => void sync(event.data?.kind === 'logout');
      }
      window.addEventListener('focus', onFocus);
      window.addEventListener('session-expired', onExpired);
      return () => {
        alive = false;
        window.removeEventListener('focus', onFocus);
        window.removeEventListener('session-expired', onExpired);
        channel.current?.close();
      };
    },
    [client]
  );
  async function logout() {
    await post('/auth/logout', {});
    accept({ user: null, csrfToken: '' });
    const session = await request<SessionInfo>('/auth/session');
    accept(session, false);
  }
  return (
    <AuthContext.Provider value={{ user, loading, accept, logout }}>
      {error && (
        <div className="global-error" role="alert">{error} <button onClick={() => window.location.reload()}>Reload</button></div>
      )}
      {children}
      {expired && (
        <SessionDialog>
          <h2 id="session-title">Sign in again</h2>
          <p>Your session ended. Signing into the same account will keep this form open.</p>
          <SignInForm />
        </SessionDialog>
      )}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('AuthProvider is missing.');
  return value;
}

export function SignInForm({ signup = false }: { signup?: boolean }) {
  const auth = useAuth();
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const info = await post<SessionInfo>(
        signup ? '/auth/register' : '/auth/login',
        signup ? { email, password, name } : { email, password }
      );
      auth.accept(info);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Sign in failed.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit}>
      <fieldset disabled={busy}>
        {signup && (
          <label>
            Name
            <input
              autoComplete="name"
              required
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
        )}
        <label>
          Email
          <input
            type="email"
            autoComplete="username"
            required
            maxLength={254}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label>
          Password
          <input
            type="password"
            required
            minLength={signup ? 12 : undefined}
            maxLength={128}
            autoComplete={signup ? 'new-password' : 'current-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {signup && <p className="muted">Use at least 12 characters. New accounts are members, not staff.</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" type="submit">
          {busy ? 'Please wait...' : signup ? 'Create account' : 'Sign in'}
        </button>
      </fieldset>
    </form>
  );
}

function SessionDialog({ children }: { children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(
    () => {
      const element = dialog.current;
      element?.showModal();
      return () => element?.close();
    },
    []
  );
  return (
    <dialog
      ref={dialog}
      className="modal"
      aria-labelledby="session-title"
      onCancel={(event) => event.preventDefault()}
    >
      {children}
    </dialog>
  );
}
