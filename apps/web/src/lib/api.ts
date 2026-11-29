import { useAppStore } from '../store/useAppStore';

export const API_BASE = ((import.meta as any).env?.VITE_API_URL || '').replace(/\/+$/, '');

export function apiUrl(path: string): string {
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  return `${API_BASE}${path}`;
}

function formatApiError(errBody: any, fallback: string): string {
  if (!errBody?.error) return fallback;
  if (typeof errBody.error === 'string') return errBody.error;
  const fieldErrors = errBody.error?.fieldErrors;
  if (fieldErrors && typeof fieldErrors === 'object') {
    const msgs = Object.entries(fieldErrors)
      .flatMap(([field, list]) =>
        Array.isArray(list) ? list.map((m) => `${field}: ${m}`) : []
      );
    if (msgs.length > 0) return msgs.join(' · ');
  }
  return fallback;
}

export async function apiFetch<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const token = useAppStore.getState().token;
  const headers = new Headers(options.headers);
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(apiUrl(path), { ...options, headers });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({ error: res.statusText }));
    if (
      token &&
      !path.startsWith('/api/auth/login') &&
      !path.startsWith('/api/auth/signup') &&
      (res.status === 401 || (res.status === 403 && errBody?.accountStatus))
    ) {
      useAppStore.getState().logout();
    }
    throw new Error(formatApiError(errBody, res.statusText));
  }
  return res.json() as Promise<T>;
}
