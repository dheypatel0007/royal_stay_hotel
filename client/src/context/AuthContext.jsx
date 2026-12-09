import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { apiFetch, clearSession, getSavedUser, getToken, setSession } from '../lib/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => getSavedUser());
  const [settings, setSettings] = useState({
    hotelName: 'ROYAL STAY HOTEL',
    address: 'DUMMY',
    email: 'DUMMY',
    contact: 'DUMMY',
    currencySymbol: '₹',
    checkInTime: '12:00',
    checkOutTime: '11:00',
    taxEnabled: false,
    taxRatePercent: 12,
    idProofRetentionDays: 730,
    idProofAutoPurgeEnabled: false,
    idProofAuthorizedRoles: ['ADMIN', 'RECEPTIONIST'],
  });
  const [toast, setToast] = useState(null);
  const [loadingAuth, setLoadingAuth] = useState(Boolean(getToken()));

  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type, id: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const refreshSettings = useCallback(async () => {
    try {
      if (getToken()) {
        const s = await apiFetch('/api/settings');
        setSettings(s);
      } else {
        const s = await apiFetch('/api/settings/public');
        setSettings((prev) => ({ ...prev, ...s }));
      }
    } catch {
      // ignore if offline
    }
  }, []);

  const refreshUser = useCallback(async () => {
    if (!getToken()) return null;
    const me = await apiFetch('/api/auth/me');
    setSession(getToken(), me);
    setUser(me);
    return me;
  }, []);

  useEffect(() => {
    const onUnauth = () => setUser(null);
    window.addEventListener('rsh-unauthorized', onUnauth);
    return () => window.removeEventListener('rsh-unauthorized', onUnauth);
  }, []);

  useEffect(() => {
    async function init() {
      await refreshSettings();
      if (getToken()) {
        try {
          await refreshUser();
        } catch (err) {
          if (!err || [401, 403, 404].includes(err.status)) {
            clearSession();
            setUser(null);
          }
        }
      }
      setLoadingAuth(false);
    }
    init();
  }, [refreshSettings, refreshUser]);

  const login = async (username, password) => {
    const res = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    if (!res?.token || !res?.user?.role) {
      throw new Error('Invalid login response from server. Please check API configuration.');
    }
    setSession(res.token, res.user);
    setUser(res.user);
    await refreshSettings();
    return res.user;
  };

  const logout = () => {
    clearSession();
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        settings,
        refreshSettings,
        refreshUser,
        login,
        logout,
        loadingAuth,
        toast,
        showToast,
      }}
    >
      {children}
      {toast && (
        <div
          className={`no-print fixed bottom-5 right-5 z-[100] max-w-md rounded-xl px-4 py-3 text-sm font-semibold shadow-xl border transition-all ${
            toast.type === 'error'
              ? 'bg-red-600 text-white border-red-700'
              : toast.type === 'info'
              ? 'bg-royal-800 text-white border-royal-900'
              : 'bg-emerald-600 text-white border-emerald-700'
          }`}
        >
          {toast.message}
        </div>
      )}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
