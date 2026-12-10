import React from 'react';
import { ShieldAlert, RotateCcw, Home } from 'lucide-react';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error, errorInfo) {
    if (import.meta.env.DEV) {
      // eslint-disable-next-line no-console
      console.error('Royal Stay UI ErrorBoundary caught error:', error, errorInfo);
    }
  }

  handleReload = () => {
    this.setState({ hasError: false, errorMessage: '' });
    window.location.reload();
  };

  handleGoHome = () => {
    this.setState({ hasError: false, errorMessage: '' });
    window.location.assign('/dashboard');
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-2xl bg-white border border-slate-200 shadow-xl p-8 text-center">
            <div className="mx-auto w-14 h-14 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center mb-4">
              <ShieldAlert className="w-7 h-7" />
            </div>
            <p className="text-xs font-semibold uppercase tracking-widest text-amber-600">
              Royal Stay Hotel
            </p>
            <h1 className="text-xl font-bold text-slate-900 mt-1">
              Something went wrong on this screen
            </h1>
            <p className="text-sm text-slate-500 mt-2">
              Your hotel data is safe. You can reload this page or return to the dashboard.
            </p>
            {import.meta.env.DEV && this.state.errorMessage ? (
              <div className="mt-4 rounded-xl bg-slate-100 border border-slate-200 px-3 py-2 text-xs text-slate-700 text-left break-words">
                {this.state.errorMessage}
              </div>
            ) : null}
            <div className="mt-6 flex flex-wrap gap-3 justify-center">
              <button
                type="button"
                onClick={this.handleReload}
                className="btn-primary inline-flex items-center gap-2"
              >
                <RotateCcw className="w-4 h-4" />
                Reload Page
              </button>
              <button
                type="button"
                onClick={this.handleGoHome}
                className="btn-secondary inline-flex items-center gap-2"
              >
                <Home className="w-4 h-4" />
                Go to Dashboard
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
