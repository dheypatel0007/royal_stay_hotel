import React from 'react';

export function FormField({ label, required = false, error = '', hint = '', className = '', children }) {
  return (
    <div className={className}>
      {label && (
        <label className="label-text">
          {label}
          {required && <span className="text-red-600 ml-0.5">*</span>}
        </label>
      )}
      {children}
      {error ? (
        <p className="mt-1 text-xs font-medium text-red-600">{error}</p>
      ) : hint ? (
        <p className="mt-1 text-[11px] text-slate-400">{hint}</p>
      ) : null}
    </div>
  );
}

export function validateMobileNumber(val) {
  const digits = String(val || '').replace(/[\s\-+()]/g, '');
  if (!digits) return 'Mobile number is required.';
  if (!/^\d{10,13}$/.test(digits)) {
    return 'Enter a valid 10 to 13 digit mobile number.';
  }
  return '';
}

export function validateEmailAddress(val) {
  const s = String(val || '').trim();
  if (!s) return '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) {
    return 'Enter a valid email address.';
  }
  return '';
}
