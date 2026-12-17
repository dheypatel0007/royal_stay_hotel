import {
  todayIST,
  addDaysIST,
  nowTimeIST,
  formatDateDDMMYYYY,
  formatTime12h,
  formatDateTimeIST,
} from './istTime';
import {
  publicStorageUrl,
  supabaseApiRequest,
  supabaseUploadDocuments,
} from './supabaseApi';

const TOKEN_KEY = 'rsh_token';
const USER_KEY = 'rsh_user';

export function getApiBaseUrl() {
  return '';
}

export function resolveApiUrl(path) {
  if (!path) return '';
  if (/^(https?:|blob:|data:)/i.test(path)) return path;
  if (path.startsWith('/uploads/') || path.startsWith('hotel-assets/')) {
    return publicStorageUrl('hotel-assets', path.replace(/^\/+/, ''));
  }
  return path;
}

export function getToken() {
  return sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY) || '';
}

export function setSession(token, user, rememberMe) {
  if (!token || !user || typeof user !== 'object') {
    clearSession();
    return;
  }
  const useLocal =
    typeof rememberMe === 'boolean'
      ? rememberMe
      : localStorage.getItem(TOKEN_KEY) !== null || sessionStorage.getItem(TOKEN_KEY) === null;
  const target = useLocal ? localStorage : sessionStorage;
  const other = useLocal ? sessionStorage : localStorage;
  other.removeItem(TOKEN_KEY);
  other.removeItem(USER_KEY);
  target.setItem(TOKEN_KEY, token);
  target.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(USER_KEY);
}

export function getSavedUser() {
  try {
    const token = getToken();
    const raw = sessionStorage.getItem(USER_KEY) || localStorage.getItem(USER_KEY);
    if (!token || !raw) {
      if (raw && !token) clearSession();
      return null;
    }
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.role) {
      clearSession();
      return null;
    }
    return parsed;
  } catch {
    clearSession();
    return null;
  }
}

const inFlightGets = new Map();

export async function apiFetch(url, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const token = getToken();
  const canDeduplicate = method === 'GET' && !options.signal && !options.skipDedup;
  const dedupKey = canDeduplicate ? `${token ? 'auth' : 'anon'}:${url}` : '';
  if (canDeduplicate && inFlightGets.has(dedupKey)) {
    return inFlightGets.get(dedupKey);
  }

  const execute = async () => {
    try {
      return await supabaseApiRequest(url, options);
    } catch (err) {
      if (err?.status === 401 && !url.includes('/api/auth/login') && !url.includes('/api/auth/logout')) {
        clearSession();
        window.dispatchEvent(new Event('rsh-unauthorized'));
      }
      throw err;
    }
  };

  if (!canDeduplicate) {
    return execute();
  }

  const pending = execute().finally(() => {
    inFlightGets.delete(dedupKey);
  });
  inFlightGets.set(dedupKey, pending);
  return pending;
}

export function authUrl(path) {
  return resolveApiUrl(path);
}

export function apiUploadWithProgress(url, formData, { method = 'POST', onProgress = null } = {}) {
  return supabaseUploadDocuments(url, formData, { method, onProgress });
}

export function formatMoney(amount, symbol = '₹') {
  const n = Number(amount) || 0;
  return `${symbol}${n.toLocaleString('en-IN')}`;
}

export function formatDate(d) {
  return formatDateDDMMYYYY(d);
}

export function formatDateTime(d) {
  return formatDateTimeIST(d);
}

export function formatTime(t) {
  return formatTime12h(t);
}

export function todayISO() {
  return todayIST();
}

export function addDaysISO(days = 1) {
  return addDaysIST(days);
}

export { nowTimeIST };
