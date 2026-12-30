// Small API client. The token lives in sessionStorage: it is gone when the tab closes.
import { lang, t, ts } from './i18n.js';
const KEY = 'btm.token';
const EMAIL = 'btm.email';

export const session = {
  get token() { return sessionStorage.getItem(KEY); },
  get email() { return sessionStorage.getItem(EMAIL); },
  set(token, email) { sessionStorage.setItem(KEY, token); sessionStorage.setItem(EMAIL, email); },
  clear() { sessionStorage.removeItem(KEY); sessionStorage.removeItem(EMAIL); },
};

export class ApiError extends Error {
  constructor(message, status, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

let onUnauthorized = () => {};
export const setUnauthorizedHandler = fn => { onUnauthorized = fn; };

export async function api(path, { method = 'GET', body, raw = false } = {}) {
  const headers = { Accept: 'application/json', 'X-Language': lang };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (session.token) headers.Authorization = `Bearer ${session.token}`;
  let res;
  try {
    res = await fetch(`/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(t('Can\'t reach the server. Is it running?'), 0);
  }
  if (res.status === 401 && session.token) {
    session.clear();
    onUnauthorized();
    throw new ApiError(t('You\'ve been signed out. Please sign in again.'), 401);
  }
  if (raw) return res;
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const details = data.details ? Object.entries(data.details).map(([k, v]) => `${k}: ${[].concat(v).map(x => ts(x)).join(', ')}`).join('; ') : '';
    throw new ApiError(details ? `${ts(data.error)}: ${details}` : ts(data.error) ?? t`Request failed (${res.status})`, res.status, data.details);
  }
  return data;
}

// Downloads a JSON response as a file.
export async function download(path, fallbackName) {
  const res = await api(path, { raw: true });
  if (!res.ok) throw new ApiError(t('Download failed'), res.status);
  const blob = await res.blob();
  const name = res.headers.get('Content-Disposition')?.match(/filename="?([^";]+)"?/)?.[1] ?? fallbackName;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function saveJson(obj, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
