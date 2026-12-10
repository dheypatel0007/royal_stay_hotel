import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Lock,
  User,
  Building2,
  Eye,
  EyeOff,
  ArrowRight,
  Mail,
  ShieldCheck,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  ArrowLeft,
  Loader2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiFetch, resolveApiUrl } from '../lib/api';
import hotelLobbyBg from '../assets/hotel-lobby-bg.jpg';

export default function LoginPage() {
  const { login, settings } = useAuth();
  const navigate = useNavigate();

  const [mode, setMode] = useState('login'); // 'login' | 'forgot'
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [loading, setLoading] = useState(false);

  // Login state
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  // Forgot password state
  const [forgotIdentifier, setForgotIdentifier] = useState('');

  function switchMode(nextMode) {
    if (loading) return;
    setError('');
    setSuccessMsg('');
    setMode(nextMode);
  }

  async function handleLoginSubmit(e) {
    e.preventDefault();
    if (loading) return;
    setError('');
    setSuccessMsg('');
    if (!username.trim() || !password) {
      setError('Please enter both username and password.');
      return;
    }
    setLoading(true);
    try {
      await login(username.trim(), password, rememberMe);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err.message || 'Unable to sign in. Please verify your credentials.');
    } finally {
      setLoading(false);
    }
  }

  async function handleForgotSubmit(e) {
    e.preventDefault();
    if (loading) return;
    setError('');
    setSuccessMsg('');
    if (!forgotIdentifier.trim()) {
      setError('Please enter your registered username or email address.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ identifier: forgotIdentifier.trim() }),
      });
      setSuccessMsg(
        res?.message ||
          'If an account matches that identifier, reset instructions have been initiated. Contact your Hotel Administrator if urgent.'
      );
    } catch (err) {
      setError(err.message || 'Unable to submit recovery request.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="relative min-h-screen w-full flex items-center justify-center p-4 sm:p-6 lg:p-8 overflow-y-auto">
      {/* Full-screen Luxury Hotel Lobby Photograph */}
      <img
        src={hotelLobbyBg}
        alt="Royal Stay Hotel Grand Lobby"
        className="fixed inset-0 w-full h-full object-cover object-center select-none pointer-events-none"
      />
      {/* Subtle Five-Star Navy & Gold Atmosphere Overlay */}
      <div
        className="fixed inset-0 bg-gradient-to-br from-royal-900/85 via-slate-950/70 to-royal-900/90 pointer-events-none"
        aria-hidden="true"
      />
      <div
        className="fixed inset-0 bg-[radial-gradient(circle_at_top_right,rgba(224,185,75,0.16),transparent_45%)] pointer-events-none"
        aria-hidden="true"
      />

      {/* Main Glass-Effect Hospitality Portal Card */}
      <div className="relative z-10 w-full max-w-4xl rounded-3xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 shadow-[0_28px_80px_rgba(3,9,23,0.68)] border border-gold-400/35 animate-fade-up my-auto">
        {/* Left Luxury Brand Column */}
        <div className="lg:col-span-5 glass-luxury border-0 lg:border-r lg:border-gold-400/20 text-white p-7 sm:p-9 flex flex-col justify-between gap-8 relative overflow-hidden">
          <div className="absolute -right-16 -top-16 w-48 h-48 rounded-full bg-gold-500/10 blur-xl pointer-events-none" />
          <div className="absolute -left-14 -bottom-14 w-44 h-44 rounded-full bg-gold-400/10 blur-xl pointer-events-none" />

          <div className="relative z-10 space-y-5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-gold-500/15 border border-gold-400/35 text-gold-400 text-[11px] font-semibold uppercase tracking-[0.2em]">
              <Sparkles className="w-3.5 h-3.5" />
              Five-Star Hospitality Suite
            </div>

            <div className="flex items-center gap-4">
              {settings.logoPath ? (
                <img
                  src={resolveApiUrl(settings.logoPath)}
                  alt={settings.hotelName || 'Hotel Logo'}
                  className="w-16 h-16 rounded-2xl object-cover bg-white p-1 border-2 border-gold-400/70 shadow-lg shrink-0"
                />
              ) : (
                <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-gold-400 to-gold-600 text-royal-900 font-black flex items-center justify-center shadow-lg shrink-0">
                  <Building2 className="w-8 h-8" />
                </div>
              )}
              <div>
                <h1 className="text-2xl sm:text-[26px] font-extrabold tracking-wide text-gold-400 leading-tight">
                  {settings.hotelName || 'ROYAL STAY HOTEL'}
                </h1>
                <p className="text-[11px] uppercase tracking-[0.22em] text-slate-200/90 mt-1">
                  Operations &amp; Concierge Portal
                </p>
              </div>
            </div>

            <div className="w-16 h-0.5 bg-gradient-to-r from-gold-400 to-transparent" />

            <p className="text-sm text-slate-200 leading-relaxed">
              Manage guest check-ins, room readiness, encrypted identity verification, invoicing, and daily financial reconciliation from one unified portal.
            </p>
          </div>

          <div className="relative z-10 pt-4 border-t border-white/15 text-xs text-slate-300 space-y-1">
            {settings.address ? (
              <div className="truncate">{settings.address}</div>
            ) : (
              <div className="truncate text-slate-300/90">Authorized Staff Access Only</div>
            )}
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-slate-300/80">
              {settings.contact && <span>Tel: {settings.contact}</span>}
              {settings.email && <span>{settings.email}</span>}
            </div>
          </div>
        </div>

        {/* Right Frosted Form Surface */}
        <div className="lg:col-span-7 bg-white/95 backdrop-blur-xl p-6 sm:p-9 lg:p-10 flex flex-col justify-center">
          {/* Single Sign In Tab */}
          {mode !== 'forgot' && (
            <div className="inline-flex p-1 rounded-xl bg-slate-100 border border-slate-200/80 mb-5 self-start">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-royal-800 text-white shadow-sm"
              >
                Sign In
              </button>
            </div>
          )}

          {/* Header */}
          <div className="mb-5">
            <span className="text-[11px] font-bold uppercase tracking-[0.18em] text-gold-600">
              {mode === 'login' ? 'Authorized Staff Portal' : 'Account Recovery'}
            </span>
            <h2 className="text-2xl font-extrabold text-royal-900 mt-1">
              {mode === 'login' ? 'Sign In' : 'Reset Password'}
            </h2>
            <p className="text-sm text-slate-500 mt-1">
              {mode === 'login'
                ? 'Sign in with your verified credentials to access your Royal Stay Hotel portal.'
                : 'Enter your username or email to request password recovery support.'}
            </p>
          </div>

          {successMsg && (
            <div
              role="status"
              className="mb-5 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-medium flex items-start gap-2.5 animate-fade-in"
            >
              <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600" />
              <span>{successMsg}</span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mb-5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-medium flex items-start gap-2.5 animate-fade-in"
            >
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          {/* MODE 1: SIGN IN */}
          {mode === 'login' && (
            <form onSubmit={handleLoginSubmit} noValidate autoComplete="off" className="space-y-4">
              <div>
                <label htmlFor="login-username" className="label-text">
                  Username <span className="text-red-600">*</span>
                </label>
                <div className="flex items-center h-11 rounded-xl border border-slate-300 bg-white focus-within:border-royal-700 focus-within:ring-2 focus-within:ring-royal-700/15 overflow-hidden transition-all">
                  <span className="pl-3.5 pr-2 text-slate-400">
                    <User className="w-4 h-4" />
                  </span>
                  <input
                    id="login-username"
                    name="rsh_username"
                    type="text"
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Enter username"
                    className="w-full h-full pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none bg-transparent"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="login-password" className="text-xs font-semibold text-slate-700">
                    Password <span className="text-red-600">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => switchMode('forgot')}
                    className="text-xs font-semibold text-royal-700 hover:text-gold-600 transition-colors"
                  >
                    Forgot Password?
                  </button>
                </div>
                <div className="flex items-center h-11 rounded-xl border border-slate-300 bg-white focus-within:border-royal-700 focus-within:ring-2 focus-within:ring-royal-700/15 overflow-hidden transition-all">
                  <span className="pl-3.5 pr-2 text-slate-400">
                    <Lock className="w-4 h-4" />
                  </span>
                  <input
                    id="login-password"
                    name="rsh_password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="w-full h-full text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none bg-transparent"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="px-3 text-slate-400 hover:text-royal-800 transition-colors"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between pt-0.5">
                <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-royal-800 focus:ring-royal-700"
                  />
                  <span>Remember me on this trusted terminal (7 days)</span>
                </label>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full h-11 rounded-xl bg-gradient-to-r from-royal-800 via-royal-700 to-royal-800 hover:from-royal-700 hover:to-royal-900 text-white font-semibold text-sm shadow-lg shadow-royal-900/15 flex items-center justify-center gap-2 transition-all disabled:opacity-60 disabled:cursor-not-allowed mt-2"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Authenticating...
                  </>
                ) : (
                  <>
                    Sign In to Workspace
                    <ArrowRight className="w-4 h-4 text-gold-400" />
                  </>
                )}
              </button>
            </form>
          )}

          {/* MODE 2: FORGOT PASSWORD */}
          {mode === 'forgot' && (
            <form onSubmit={handleForgotSubmit} noValidate className="space-y-4">
              <div>
                <label htmlFor="forgot-identifier" className="label-text">
                  Username or Registered Email <span className="text-red-600">*</span>
                </label>
                <div className="flex items-center h-11 rounded-xl border border-slate-300 bg-white focus-within:border-royal-700 focus-within:ring-2 focus-within:ring-royal-700/15 overflow-hidden">
                  <span className="pl-3.5 pr-2 text-slate-400">
                    <Mail className="w-4 h-4" />
                  </span>
                  <input
                    id="forgot-identifier"
                    type="text"
                    value={forgotIdentifier}
                    onChange={(e) => setForgotIdentifier(e.target.value)}
                    placeholder="Enter username or email"
                    className="w-full h-full pr-3.5 text-sm focus:outline-none bg-transparent"
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  type="submit"
                  disabled={loading}
                  className="flex-1 h-11 rounded-xl bg-royal-800 hover:bg-royal-700 text-white font-semibold text-sm shadow-md flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Sending Request...
                    </>
                  ) : (
                    'Request Password Reset'
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="btn-secondary h-11 inline-flex items-center justify-center gap-2"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Back to Sign In
                </button>
              </div>
            </form>
          )}

          <div className="mt-7 pt-4 border-t border-slate-200/80 flex items-center justify-between text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-gold-600" />
              Protected Role-Based Session
            </span>
            <span>IST (Asia/Kolkata)</span>
          </div>
        </div>
      </div>
    </div>
  );
}
