let csrf = '';
let identity = '';
let generation = 0;

export class ApiError extends Error {
  public status: number;
  public code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.name = 'ApiError';
  }
}

export function setSession(userId: string | null, token: string): boolean {
  const changed = identity !== (userId || '');
  if (changed) {
    generation++;
    identity = userId || '';
  }
  csrf = token;
  return changed;
}

export async function request<T>(url: string, init: RequestInit = {}): Promise<T> {
  const started = generation;
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData)) headers.set('Content-Type', 'application/json');
  if (init.method && !['GET', 'HEAD'].includes(init.method.toUpperCase())) headers.set('X-CSRF-Token', csrf);
  const response = await fetch(`/api${url}`, { ...init, headers, credentials: 'same-origin' });
  if (generation !== started) throw new ApiError(409, 'ACCOUNT_CHANGED', 'The active account changed.');
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    if (generation !== started) throw new ApiError(409, 'ACCOUNT_CHANGED', 'The active account changed.');
    const loginRequired = response.status === 401 && !url.startsWith('/auth/');
    const csrfChanged = response.status === 403 && body?.error?.code === 'CSRF_INVALID';
    if (loginRequired || csrfChanged) window.dispatchEvent(new Event('session-expired'));
    throw new ApiError(
      response.status,
      body?.error?.code || 'REQUEST_FAILED',
      body?.error?.message || 'The request failed. Try again.'
    );
  }
  if (response.status === 204) return undefined as T;
  const body = await response.json() as T;
  if (generation !== started) throw new ApiError(409, 'ACCOUNT_CHANGED', 'The active account changed.');
  return body;
}

export function post<T>(url: string, body: unknown): Promise<T> {
  return request<T>(url, { method: 'POST', body: JSON.stringify(body) });
}

export function queryString(values: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) if (value !== undefined && value !== '') search.set(key, String(value));
  return search.size ? `?${search}` : '';
}
