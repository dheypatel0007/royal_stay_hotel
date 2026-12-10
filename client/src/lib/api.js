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

const DEFAULT_PROD_API_URL = 'https://royal-stay-hotel-dwlp.onrender.com';

const RAW_API_BASE = (
  import.meta.env.VITE_API_URL ||
  import.meta.env.VITE_API_BASE_URL ||
  (typeof window !== 'undefined' && /\.vercel\.app$/i.test(window.location.hostname)
    ? DEFAULT_PROD_API_URL
    : '')
)
  .trim()
  .replace(/\/+$/, '');

export function getApiBaseUrl() {
  return RAW_API_BASE;
}

export function resolveApiUrl(path) {
  if (!path) return '';
  if (/^https?:\/\//i.test(path)) return path;
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return RAW_API_BASE ? `${RAW_API_BASE}${normalized}` : normalized;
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
  const token = getToken();
  const isFormData = options.body instanceof FormData;
  const targetUrl = resolveApiUrl(url);
  const method = (options.method || 'GET').toUpperCase();
  const headers = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };

  const canDeduplicate = method === 'GET' && !options.signal && !options.skipDedup;
  const dedupKey = canDeduplicate ? `${token ? 'auth' : 'anon'}:${targetUrl}` : '';
  if (canDeduplicate && inFlightGets.has(dedupKey)) {
    return inFlightGets.get(dedupKey);
  }

  const execute = async () => {
    let res;
    try {
      res = await fetch(targetUrl, {
        ...options,
        method,
        credentials: 'include',
        headers,
      });
    } catch {
      const err = new Error('Cannot connect to ROYAL STAY HOTEL backend server. Please verify the API URL and server status.');
      err.status = 0;
      throw err;
    }
    if (res.status === 401 && !url.includes('/api/auth/login') && !url.includes('/api/auth/logout')) {
      clearSession();
      window.dispatchEvent(new Event('rsh-unauthorized'));
    }

    const contentType = res.headers.get('content-type') || '';
    const isJson = contentType.includes('application/json');
    const data = isJson ? await res.json() : await res.text();

    const looksLikeHtml =
      !isJson &&
      typeof data === 'string' &&
      (contentType.includes('text/html') || /^\s*<!doctype\s+html/i.test(data) || /<html[\s>]/i.test(data));

    if (looksLikeHtml) {
      const err = new Error(
        'API request received HTML instead of JSON. Ensure VITE_API_URL is configured to point to the Render backend.'
      );
      err.status = res.status || 502;
      throw err;
    }

    if (!res.ok) {
      const isVercelWithoutApiUrl =
        !RAW_API_BASE &&
        typeof window !== 'undefined' &&
        /\.vercel\.app$/i.test(window.location.hostname);

      const fallbackMsg = isVercelWithoutApiUrl
        ? `API request failed (HTTP ${res.status} on ${url}). VITE_API_URL is not set on Vercel—configure it to your Render backend URL and redeploy.`
        : res.status >= 500
        ? `Backend server error (HTTP ${res.status}). Please check the Render API service and logs.`
        : `Request failed (HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ''} on ${targetUrl})`;

      const message =
        (data && data.message) ||
        (typeof data === 'string' && data.trim() ? data : '') ||
        fallbackMsg;
      const err = new Error(message);
      err.status = res.status;
      throw err;
    }
    return data;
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
  const token = getToken();
  const resolved = resolveApiUrl(path);
  const sep = resolved.includes('?') ? '&' : '?';
  return `${resolved}${sep}token=${encodeURIComponent(token)}`;
}

/**
 * Uploads FormData with real byte-level progress tracking (0-100) via XMLHttpRequest.
 */
export function apiUploadWithProgress(url, formData, { method = 'POST', onProgress = null } = {}) {
  return new Promise((resolve, reject) => {
    const token = getToken();
    const targetUrl = resolveApiUrl(url);
    const xhr = new XMLHttpRequest();
    xhr.open(method, targetUrl, true);
    xhr.withCredentials = true;
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }

    if (xhr.upload && typeof onProgress === 'function') {
      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable && evt.total > 0) {
          const pct = Math.min(100, Math.max(0, Math.round((evt.loaded / evt.total) * 100)));
          onProgress(pct);
        }
      };
    }

    xhr.onload = () => {
      if (xhr.status === 401 && !url.includes('/api/auth/login')) {
        clearSession();
        window.dispatchEvent(new Event('rsh-unauthorized'));
      }
      const contentType = xhr.getResponseHeader('content-type') || '';
      const rawText = xhr.responseText || '';
      const isJson = contentType.includes('application/json');
      let data = rawText;
      if (isJson) {
        try {
          data = JSON.parse(rawText);
        } catch {
          data = rawText;
        }
      }

      const looksLikeHtml =
        !isJson &&
        typeof data === 'string' &&
        (contentType.includes('text/html') || /^\s*<!doctype\s+html/i.test(data) || /<html[\s>]/i.test(data));
      if (looksLikeHtml) {
        const err = new Error('API request received HTML instead of JSON. Ensure VITE_API_URL points to the backend server.');
        err.status = xhr.status || 502;
        reject(err);
        return;
      }

      if (xhr.status >= 200 && xhr.status < 300) {
        if (typeof onProgress === 'function') onProgress(100);
        resolve(data);
        return;
      }

      const msg =
        (data && data.message) ||
        (typeof data === 'string' && data.trim() ? data : '') ||
        `Upload failed (HTTP ${xhr.status})`;
      const err = new Error(msg);
      err.status = xhr.status;
      reject(err);
    };

    xhr.onerror = () => {
      const err = new Error('Network error while uploading document. Please verify backend server connectivity.');
      err.status = 0;
      reject(err);
    };

    xhr.send(formData);
  });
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
