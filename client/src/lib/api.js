import {
  todayIST,
  addDaysIST,
  nowTimeIST,
  formatDateDDMMYYYY,
  formatTime12h,
  formatDateTimeIST,
} from './istTime';

const TOKEN_KEY = 'rsh_token';
const USER_KEY = 'rsh_user';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setSession(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export function getSavedUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function apiFetch(url, options = {}) {
  const token = getToken();
  const isFormData = options.body instanceof FormData;
  const headers = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };

  let res;
  try {
    res = await fetch(url, { ...options, headers });
  } catch {
    throw new Error('Cannot connect to ROYAL STAY HOTEL server. Please make sure the server is running.');
  }
  if (res.status === 401 && !url.includes('/api/auth/login')) {
    clearSession();
    window.dispatchEvent(new Event('rsh-unauthorized'));
  }

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();
  if (!res.ok) {
    const message =
      (data && data.message) ||
      (typeof data === 'string' && data.trim() && !data.includes('<html') ? data : '') ||
      (res.status >= 500 ? 'Server unavailable. Please start the backend server (npm start).' : 'Request failed');
    throw new Error(message);
  }
  return data;
}

export function authUrl(path) {
  const token = getToken();
  const sep = path.includes('?') ? '&' : '?';
  return `${path}${sep}token=${encodeURIComponent(token)}`;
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
