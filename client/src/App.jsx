import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import Layout from './components/Layout';
import ErrorBoundary from './components/ErrorBoundary';
import { PageLoader } from './components/LoadingSkeleton';

const LoginPage = lazy(() => import('./pages/LoginPage'));
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const OnlineRequestsPage = lazy(() => import('./pages/OnlineRequestsPage'));
const BookingFlowPage = lazy(() => import('./pages/BookingFlowPage'));
const CheckInPage = lazy(() => import('./pages/CheckInPage'));
const CheckOutPage = lazy(() => import('./pages/CheckOutPage'));
const RoomsPage = lazy(() => import('./pages/RoomsPage'));
const CustomersPage = lazy(() => import('./pages/CustomersPage'));
const CustomerIdRecordsPage = lazy(() => import('./pages/CustomerIdRecordsPage'));
const BillingPage = lazy(() => import('./pages/BillingPage'));
const PaymentsPage = lazy(() => import('./pages/PaymentsPage'));
const ReceptionRegisterPage = lazy(() => import('./pages/ReceptionRegisterPage'));
const DailyCashReportPage = lazy(() => import('./pages/DailyCashReportPage'));
const HousekeepingPage = lazy(() => import('./pages/HousekeepingPage'));
const ReportsPage = lazy(() => import('./pages/ReportsPage'));
const ExpensesPage = lazy(() => import('./pages/ExpensesPage'));
const BackupRestorePage = lazy(() => import('./pages/BackupRestorePage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));

function isRoleAllowed(userRole, roles) {
  if (!roles) return true;
  if (roles.includes(userRole)) return true;
  if (userRole === 'SUPER_ADMIN' && roles.includes('ADMIN')) return true;
  return false;
}

function ProtectedRoute({ roles, children }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (!isRoleAllowed(user.role, roles)) {
    return (
      <div className="card-premium p-8 max-w-lg mx-auto mt-12 text-center space-y-2">
        <h2 className="text-xl font-extrabold text-rose-700">Access Restricted</h2>
        <p className="text-sm text-slate-600">
          Your role (<b>{user.roleTitle || user.role}</b>) does not have permission to access this module.
        </p>
      </div>
    );
  }
  return children;
}

function CustomerPortalScreen() {
  const { user, settings, logout } = useAuth();
  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="max-w-lg w-full bg-white rounded-2xl border border-slate-200 shadow-xl p-7 space-y-5 text-center">
        <div className="inline-flex px-3 py-1 rounded-full bg-royal-50 text-royal-800 text-xs font-bold uppercase tracking-wider">
          Guest Portal
        </div>
        <h1 className="text-2xl font-extrabold text-royal-900">{settings.hotelName || 'ROYAL STAY HOTEL'}</h1>
        <p className="text-sm text-slate-600">
          Welcome, <b>{user?.name || user?.username}</b>. Your customer account is signed in.
        </p>
        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1 text-left">
          <div><b>Check-In Time:</b> {settings.checkInTime || '12:00'} IST</div>
          <div><b>Check-Out Time:</b> {settings.checkOutTime || '11:00'} IST</div>
          {settings.contact && <div><b>Reception Desk:</b> {settings.contact}</div>}
          {settings.address && <div><b>Address:</b> {settings.address}</div>}
        </div>
        <p className="text-xs text-slate-400">
          Hotel staff operations are restricted to authorized personnel. Contact Front Desk for reservations or assistance.
        </p>
        <button type="button" onClick={logout} className="btn-primary w-full justify-center">
          Sign Out
        </button>
      </div>
    </div>
  );
}

function AppRoutes() {
  const { user, loadingAuth } = useAuth();

  if (loadingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <PageLoader message="Verifying Royal Stay session..." />
      </div>
    );
  }

  if (user?.role === 'CUSTOMER') {
    return (
      <Routes>
        <Route path="*" element={<CustomerPortalScreen />} />
      </Routes>
    );
  }

  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-slate-50">
          <PageLoader />
        </div>
      }
    >
      <Routes>
      <Route path="/login" element={user ? <Navigate to="/dashboard" replace /> : <LoginPage />} />
      <Route path="/" element={<Navigate to={user ? '/dashboard' : '/login'} replace />} />
      <Route
        path="/*"
        element={
          !user ? (
            <Navigate to="/login" replace />
          ) : (
            <Layout>
              <Routes>
                <Route path="/dashboard" element={<DashboardPage />} />
                <Route
                  path="/online-requests"
                  element={
                    <ProtectedRoute roles={['ADMIN', 'RECEPTIONIST']}>
                      <OnlineRequestsPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/new-booking"
                  element={
                    <ProtectedRoute roles={['ADMIN', 'RECEPTIONIST']}>
                      <BookingFlowPage key="reservation" mode="Reservation" />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/walk-in"
                  element={
                    <ProtectedRoute roles={['ADMIN', 'RECEPTIONIST']}>
                      <BookingFlowPage key="walkin" mode="Walk-In" />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/check-in"
                  element={
                    <ProtectedRoute roles={['ADMIN', 'RECEPTIONIST']}>
                      <CheckInPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/check-out"
                  element={
                    <ProtectedRoute roles={['ADMIN', 'RECEPTIONIST']}>
                      <CheckOutPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/rooms"
                  element={
                    <ProtectedRoute roles={['ADMIN', 'RECEPTIONIST']}>
                      <RoomsPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/customers"
                  element={
                    <ProtectedRoute roles={['ADMIN', 'RECEPTIONIST']}>
                      <CustomersPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/id-proof-records"
                  element={
                    <ProtectedRoute roles={['ADMIN', 'RECEPTIONIST']}>
                      <CustomerIdRecordsPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/billing"
                  element={
                    <ProtectedRoute roles={['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT']}>
                      <BillingPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/payments"
                  element={
                    <ProtectedRoute roles={['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT']}>
                      <PaymentsPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/reception-register"
                  element={
                    <ProtectedRoute roles={['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT']}>
                      <ReceptionRegisterPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/daily-cash-report"
                  element={
                    <ProtectedRoute roles={['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT']}>
                      <DailyCashReportPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/housekeeping"
                  element={
                    <ProtectedRoute roles={['ADMIN', 'HOUSEKEEPING', 'RECEPTIONIST']}>
                      <HousekeepingPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/expenses"
                  element={
                    <ProtectedRoute roles={['ADMIN', 'ACCOUNTANT']}>
                      <ExpensesPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/reports"
                  element={
                    <ProtectedRoute roles={['ADMIN', 'ACCOUNTANT']}>
                      <ReportsPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/backups"
                  element={
                    <ProtectedRoute roles={['ADMIN']}>
                      <BackupRestorePage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/settings"
                  element={
                    <ProtectedRoute roles={['ADMIN']}>
                      <SettingsPage />
                    </ProtectedRoute>
                  }
                />
                <Route path="*" element={<Navigate to="/dashboard" replace />} />
              </Routes>
            </Layout>
          )
        }
      />
      </Routes>
    </Suspense>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
}
