import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, User, Building2, Eye, EyeOff, ArrowRight } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { resolveApiUrl } from '../lib/api';

export default function LoginPage() {
  const { login, settings } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (!username.trim() || !password) {
      setError('Please enter both username and password.');
      return;
    }
    setLoading(true);
    try {
      await login(username.trim(), password);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-royal-900 via-royal-800 to-slate-900 flex items-center justify-center p-4">
      <div className="w-full max-w-4xl bg-white rounded-2xl shadow-2xl overflow-hidden grid grid-cols-1 md:grid-cols-12 border border-gold-500/25">
        {/* Left Royal Hospitality Branding */}
        <div className="md:col-span-5 bg-royal-800 text-white p-8 flex flex-col justify-between relative overflow-hidden">
          <div className="absolute -right-14 -top-14 w-44 h-44 rounded-full bg-gold-500/10 pointer-events-none" />
          <div className="absolute -left-10 -bottom-12 w-36 h-36 rounded-full bg-white/5 pointer-events-none" />

          <div className="relative z-10">
            {settings.logoPath ? (
              <img
                src={resolveApiUrl(settings.logoPath)}
                alt={settings.hotelName || 'Hotel Logo'}
                className="w-16 h-16 rounded-2xl object-cover bg-white p-1 border-2 border-gold-400/60 shadow-lg mb-5"
              />
            ) : (
              <div className="w-16 h-16 rounded-2xl bg-gold-500 text-royal-900 font-black text-2xl flex items-center justify-center shadow-lg mb-5">
                <Building2 className="w-8 h-8" />
              </div>
            )}
            <h1 className="text-2xl font-extrabold tracking-wide text-gold-400">
              {settings.hotelName || 'ROYAL STAY HOTEL'}
            </h1>
            <p className="text-xs uppercase tracking-[0.2em] text-slate-300 mt-1.5">
              Reception Management System
            </p>
            <div className="w-12 h-0.5 bg-gold-500/70 my-5" />
            <p className="text-sm text-slate-200 leading-relaxed">
              Welcome to the front-desk operations portal. Manage guest check-ins, room availability, billing, and daily reconciliation securely.
            </p>
          </div>

          <div className="relative z-10 mt-8 pt-4 border-t border-royal-700/80 text-xs text-slate-300 space-y-1">
            {settings.address ? <div className="truncate">Address: {settings.address}</div> : <div className="truncate text-slate-400">Front-Desk Operations Portal</div>}
            {settings.contact && <div className="truncate">Contact: {settings.contact}</div>}
            {settings.email && <div className="truncate">Email: {settings.email}</div>}
          </div>
        </div>

        {/* Right Sign In Form — Clean, Empty Inputs, No Prefill */}
        <div className="md:col-span-7 p-8 sm:p-10 flex flex-col justify-center bg-white">
          <div className="mb-7">
            <span className="text-[11px] font-bold uppercase tracking-widest text-gold-600">
              Authorized Staff Portal
            </span>
            <h2 className="text-2xl font-extrabold text-royal-800 mt-1">Sign in to your account</h2>
            <p className="text-sm text-slate-500 mt-1">
              Enter your staff credentials to access your assigned workspace.
            </p>
          </div>

          {error && (
            <div className="mb-5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm font-medium">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate autoComplete="off" className="space-y-5">
            <div>
              <label htmlFor="login-username" className="label-text">
                Username <span className="text-red-600">*</span>
              </label>
              <div className="flex items-center h-11 rounded-lg border border-slate-300 bg-white focus-within:border-royal-700 focus-within:ring-2 focus-within:ring-royal-700/15 overflow-hidden transition-colors">
                <span className="pl-3.5 pr-2 text-slate-400">
                  <User className="w-4 h-4" />
                </span>
                <input
                  id="login-username"
                  type="text"
                  autoFocus
                  autoComplete="username"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter username"
                  className="flex-1 h-full pr-3.5 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="login-password" className="label-text">
                Password <span className="text-red-600">*</span>
              </label>
              <div className="flex items-center h-11 rounded-lg border border-slate-300 bg-white focus-within:border-royal-700 focus-within:ring-2 focus-within:ring-royal-700/15 overflow-hidden transition-colors">
                <span className="pl-3.5 pr-2 text-slate-400">
                  <Lock className="w-4 h-4" />
                </span>
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="flex-1 h-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="px-3.5 h-full text-slate-400 hover:text-royal-800 transition-colors"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full btn-primary h-11 text-sm font-bold shadow-md"
            >
              <span>{loading ? 'Verifying Credentials...' : 'Sign In'}</span>
              {!loading && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>

          <div className="mt-8 pt-4 border-t border-slate-100 text-xs text-slate-400 flex items-center justify-between">
            <span>Protected Role-Based Session</span>
            <span>IST (Asia/Kolkata)</span>
          </div>
        </div>
      </div>
    </div>
  );
}
