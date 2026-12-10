import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import Layout from './components/Layout';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import BookingFlowPage from './pages/BookingFlowPage';
import CheckInPage from './pages/CheckInPage';
import CheckOutPage from './pages/CheckOutPage';
import RoomsPage from './pages/RoomsPage';
import CustomersPage from './pages/CustomersPage';
import CustomerIdRecordsPage from './pages/CustomerIdRecordsPage';
import CustomerDocumentVaultPage from './pages/CustomerDocumentVaultPage';
import BillingPage from './pages/BillingPage';
import PaymentsPage from './pages/PaymentsPage';
import ReceptionRegisterPage from './pages/ReceptionRegisterPage';
import DailyCashReportPage from './pages/DailyCashReportPage';
import HousekeepingPage from './pages/HousekeepingPage';
import ReportsPage from './pages/ReportsPage';
import ExpensesPage from './pages/ExpensesPage';
import BackupRestorePage from './pages/BackupRestorePage';
import SettingsPage from './pages/SettingsPage';

function ProtectedRoute({ roles, children }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) {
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

function AppRoutes() {
  const { user, loadingAuth } = useAuth();

  if (loadingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-royal-800 text-gold-400 font-bold text-lg">
        Loading ROYAL STAY HOTEL...
      </div>
    );
  }

  return (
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
                  path="/document-vault"
                  element={
                    <ProtectedRoute roles={['ADMIN', 'RECEPTIONIST']}>
                      <CustomerDocumentVaultPage />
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
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </AuthProvider>
  );
}
