import React, { createContext, useContext, useEffect, useState, useCallback, useMemo } from 'react';
import { apiFetch, clearSession, getSavedUser, getToken, setSession } from '../lib/api';
import { supabase } from '../lib/supabaseClient';
import { useOnlineStatus } from '../lib/useOnlineStatus';
import { mapStaff } from '../lib/supabaseMappers';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const online = useOnlineStatus();
  const [user, setUser] = useState(() => getSavedUser());
  const [settings, setSettings] = useState({
    hotelName: 'ROYAL STAY HOTEL',
    tagline: 'Your Comfort, Our Royal Hospitality.',
    address: '',
    email: '',
    contact: '',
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
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [realtimeTick, setRealtimeTick] = useState(0);

  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type, id: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  const refreshSettings = useCallback(async () => {
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      if (sessionData?.session) {
        const s = await apiFetch('/api/settings');
        setSettings(s);
      } else {
        const s = await apiFetch('/api/settings/public');
        setSettings((prev) => ({ ...prev, ...s }));
      }
    } catch {
      // keep existing settings if offline
    }
  }, []);

  const syncFromSupabaseSession = useCallback(async (session) => {
    if (!session?.user) {
      clearSession();
      setUser(null);
      return null;
    }
    const { data: prof, error } = await supabase
      .from('staff_profiles')
      .select('*')
      .eq('id', session.user.id)
      .maybeSingle();

    if (error || !prof || !prof.is_active) {
      clearSession();
      setUser(null);
      return null;
    }
    const mapped = mapStaff(prof);
    setSession(session.access_token, mapped);
    setUser(mapped);
    return mapped;
  }, []);

  const refreshUser = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    return syncFromSupabaseSession(data?.session || null);
  }, [syncFromSupabaseSession]);

  useEffect(() => {
    const onUnauth = () => setUser(null);
    window.addEventListener('rsh-unauthorized', onUnauth);
    return () => window.removeEventListener('rsh-unauthorized', onUnauth);
  }, []);

  useEffect(() => {
    let active = true;
    const scheduleSessionSync = (session) => {
      window.setTimeout(() => {
        if (!active) return;
        Promise.resolve()
          .then(async () => {
            await syncFromSupabaseSession(session);
            await refreshSettings();
          })
          .catch((error) => {
            showToast(error.message || 'Unable to refresh the staff session.', 'error');
          });
      }, 0);
    };
    async function init() {
      const { data } = await supabase.auth.getSession();
      if (!active) return;
      if (data?.session) {
        await syncFromSupabaseSession(data.session);
      } else if (getToken()) {
        clearSession();
        setUser(null);
      }
      await refreshSettings();
      if (active) setLoadingAuth(false);
    }
    init();

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'SIGNED_OUT') {
        clearSession();
        setUser(null);
      } else if (session && (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED')) {
        scheduleSessionSync(session);
      }
    });

    return () => {
      active = false;
      sub?.subscription?.unsubscribe();
    };
  }, [refreshSettings, showToast, syncFromSupabaseSession]);

  // Global Supabase Realtime subscription for authenticated staff
  useEffect(() => {
    if (!user?.id || !online) return;
    const channel = supabase
      .channel('rsh-staff-live')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications' }, (payload) => {
        const n = payload.new;
        if (n?.title) showToast(n.title, 'info');
        setRealtimeTick((t) => t + 1);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, () => {
        setRealtimeTick((t) => t + 1);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms' }, () => {
        setRealtimeTick((t) => t + 1);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'transactions' }, () => {
        setRealtimeTick((t) => t + 1);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user?.id, online, showToast]);

  const login = useCallback(
    async (username, password, rememberMe = false) => {
      const res = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password, rememberMe }),
      });
      if (!res?.token || !res?.user?.role) {
        throw new Error('Invalid login response from authentication service.');
      }
      setSession(res.token, res.user, rememberMe);
      setUser(res.user);
      await refreshSettings();
      return res.user;
    },
    [refreshSettings]
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Clear local session even if server is offline
    } finally {
      clearSession();
      setUser(null);
    }
  }, []);

  const value = useMemo(
    () => ({
      user,
      settings,
      online,
      realtimeTick,
      refreshSettings,
      refreshUser,
      login,
      logout,
      loadingAuth,
      toast,
      showToast,
    }),
    [user, settings, online, realtimeTick, refreshSettings, refreshUser, login, logout, loadingAuth, toast, showToast]
  );

  return (
    <AuthContext.Provider value={value}>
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
