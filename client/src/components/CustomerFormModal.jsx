import React, { useEffect, useState } from 'react';
import { X, Upload, UserPlus, BedDouble, ShieldAlert } from 'lucide-react';
import { apiFetch, apiUploadWithProgress } from '../lib/api';
import { todayIST, addDaysIST, nowTimeIST, validateScheduleClientIST } from '../lib/istTime';
import {
  ID_PROOF_OPTIONS,
  isAadhaarOption,
  validateDocumentFileClient,
  validateIdProofClient,
  getIdPlaceholder,
} from '../lib/idProofValidator';
import { useAuth } from '../context/AuthContext';
import { FormField, validateMobileNumber, validateEmailAddress } from './FormField';

export default function CustomerFormModal({ initialData = null, allowOptionalBooking = false, onClose, onSaved }) {
  const { user, settings, showToast } = useAuth();
  const isEdit = Boolean(initialData && initialData._id);
  const isAdmin = ['SUPER_ADMIN', 'ADMIN'].includes(user?.role);

  const [form, setForm] = useState({
    fullName: initialData?.fullName || '',
    mobile: initialData?.mobile || '',
    alternateMobile: initialData?.alternateMobile || '',
    email: initialData?.email || '',
    address: initialData?.address || '',
    city: initialData?.city || '',
    state: initialData?.state || '',
    pinCode: initialData?.pinCode || '',
    nationality: initialData?.nationality || 'Indian',
    idProofType:
      initialData?.idProofType === 'Other'
        ? 'Other Government ID'
        : initialData?.idProofType || 'Aadhaar Card',
    idProofNumber: initialData?.idProofNumber || '',
    adults: initialData?.adults ?? 1,
    children: initialData?.children ?? 0,
    notes: initialData?.notes || '',
  });

  const [adminException, setAdminException] = useState(Boolean(initialData?.idProofExceptionApproved));
  const [exceptionReason, setExceptionReason] = useState(initialData?.idProofExceptionReason || '');
  const [consentObtained, setConsentObtained] = useState(initialData ? Boolean(initialData.consentObtained !== false) : true);
  const [consentPurpose, setConsentPurpose] = useState(
    initialData?.consentPurpose || 'Guest Identity Verification & Statutory Hotel Register'
  );

  const [createBookingNow, setCreateBookingNow] = useState(false);
  const [rooms, setRooms] = useState([]);
  const [bookingFields, setBookingFields] = useState({
    roomId: '',
    bookingType: 'Walk-In',
    checkInDate: todayIST(),
    checkInTimeStr: nowTimeIST(),
    expectedCheckOutDate: addDaysIST(1),
    expectedCheckOutTimeStr: settings.checkOutTime || '11:00',
  });

  const [idFile, setIdFile] = useState(null);
  const [aadhaarMaskStatus, setAadhaarMaskStatus] = useState(
    initialData?.idProofType === 'Non-Masked Aadhaar' ? 'Non-Masked' : 'Masked'
  );
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadSuccess, setUploadSuccess] = useState('');
  const [saving, setSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');

  // If editing an existing customer whose raw ID wasn't returned in list response, reveal it for authorized editor
  useEffect(() => {
    if (isEdit && !initialData.idProofNumber && initialData._id) {
      apiFetch(`/api/customers/${initialData._id}/reveal-id`, { method: 'POST' })
        .then((res) => {
          if (res?.idProofNumber) {
            setForm((p) => ({ ...p, idProofNumber: res.idProofNumber }));
          }
        })
        .catch(() => {});
    }
  }, [isEdit, initialData]);

  useEffect(() => {
    if (allowOptionalBooking && createBookingNow) {
      apiFetch(`/api/rooms?checkInDate=${bookingFields.checkInDate}&expectedCheckOutDate=${bookingFields.expectedCheckOutDate}`)
        .then((list) => setRooms(list.filter((r) => r.status === 'Available' && r.housekeepingStatus === 'Clean' && r.isAvailableForDates)))
        .catch(() => {});
    }
  }, [allowOptionalBooking, createBookingNow, bookingFields.checkInDate, bookingFields.expectedCheckOutDate]);

  const update = (k, v) => {
    setForm((p) => ({ ...p, [k]: v }));
    setFieldErrors((p) => ({ ...p, [k]: '' }));
  };

  function validateForm() {
    const errs = {};
    if (!form.fullName.trim()) errs.fullName = 'Customer Full Name is required.';
    const mobErr = validateMobileNumber(form.mobile);
    if (mobErr) errs.mobile = mobErr;
    if (form.alternateMobile.trim()) {
      const altErr = validateMobileNumber(form.alternateMobile);
      if (altErr) errs.alternateMobile = altErr;
    }
    const emailErr = validateEmailAddress(form.email);
    if (emailErr) errs.email = emailErr;
    if (!form.address.trim()) errs.address = 'Address is required.';
    if (!form.city.trim()) errs.city = 'City is required.';
    if (!form.state.trim()) errs.state = 'State is required.';
    if (!form.pinCode.trim()) errs.pinCode = 'PIN Code is required.';

    const idCheck = validateIdProofClient({
      idProofType: form.idProofType,
      idProofNumber: form.idProofNumber,
      adminException,
      exceptionReason,
      isAdmin,
      aadhaarLegalAuthorization: Boolean(settings?.aadhaarLegalAuthorization),
    });
    if (!idCheck.valid) {
      errs.idProofNumber = idCheck.message;
    }
    if (idFile) {
      const fileCheck = validateDocumentFileClient(idFile);
      if (!fileCheck.valid) {
        errs.idDocument = fileCheck.message;
      } else if (isAadhaarOption(form.idProofType)) {
        const effectiveMask =
          form.idProofType === 'Masked Aadhaar'
            ? 'Masked'
            : form.idProofType === 'Non-Masked Aadhaar'
            ? 'Non-Masked'
            : aadhaarMaskStatus;
        if (effectiveMask === 'Non-Masked' && !settings?.aadhaarLegalAuthorization) {
          errs.idDocument =
            'Non-Masked Aadhaar uploads require Admin Legal Authorization in Settings. Select Masked Aadhaar or another government ID.';
        }
      }
    }
    if (!consentObtained) {
      errs.consent = 'Please confirm guest consent for identity record storage.';
    }

    if (allowOptionalBooking && createBookingNow) {
      if (!bookingFields.roomId) errs.roomId = 'Please select an available room.';
      const schedErr = validateScheduleClientIST({
        checkInDate: bookingFields.checkInDate,
        expectedCheckOutDate: bookingFields.expectedCheckOutDate,
        checkInTimeStr: bookingFields.checkInTimeStr,
        expectedCheckOutTimeStr: bookingFields.expectedCheckOutTimeStr,
        isAdmin,
      });
      if (schedErr) errs.schedule = schedErr;
    }

    setFieldErrors(errs);
    return { ok: Object.keys(errs).length === 0, normalizedId: idCheck.normalized };
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (saving) return;
    setError('');
    const { ok, normalizedId } = validateForm();
    if (!ok) return;

    setSaving(true);
    setUploadProgress(0);
    setUploadSuccess('');
    try {
      const fd = new FormData();
      const effectiveMask = !isAadhaarOption(form.idProofType)
        ? 'Not Applicable'
        : form.idProofType === 'Masked Aadhaar'
        ? 'Masked'
        : form.idProofType === 'Non-Masked Aadhaar'
        ? 'Non-Masked'
        : aadhaarMaskStatus;
      const payload = {
        ...form,
        idProofNumber: normalizedId || form.idProofNumber.trim(),
        aadhaarMaskStatus: effectiveMask,
        consentObtained: 'true',
        consentPurpose,
      };
      Object.entries(payload).forEach(([k, v]) => fd.append(k, String(v)));
      if (isAdmin && adminException) {
        fd.append('adminException', 'true');
        fd.append('exceptionReason', exceptionReason.trim());
      }
      if (idFile) {
        fd.append('idDocument', idFile);
        if (isEdit && initialData?.idDocumentOriginalName) {
          fd.append('replaceExistingDocument', 'true');
        }
      }

      const endpoint = isEdit ? `/api/customers/${initialData._id}` : '/api/customers';
      const method = isEdit ? 'PUT' : 'POST';
      const saved = idFile
        ? await apiUploadWithProgress(endpoint, fd, {
            method,
            onProgress: (pct) => setUploadProgress(pct),
          })
        : await apiFetch(endpoint, { method, body: fd });
      if (idFile) setUploadSuccess(`Uploaded ${idFile.name} to AES-256 encrypted vault.`);

      if (!isEdit && allowOptionalBooking && createBookingNow && bookingFields.roomId) {
        await apiFetch('/api/bookings', {
          method: 'POST',
          body: JSON.stringify({
            bookingType: bookingFields.bookingType,
            customerId: saved._id,
            roomId: bookingFields.roomId,
            checkInDate: bookingFields.checkInDate,
            expectedCheckOutDate: bookingFields.expectedCheckOutDate,
            checkInTimeStr: bookingFields.checkInTimeStr,
            expectedCheckOutTimeStr: bookingFields.expectedCheckOutTimeStr,
            adults: Number(form.adults) || 1,
            children: Number(form.children) || 0,
            idempotencyKey: `cust-modal-bk-${saved._id}-${Date.now()}`,
          }),
        });
        showToast('Customer registered and room booking confirmed.');
      } else {
        showToast(isEdit ? 'Customer record updated.' : 'Customer registered successfully.');
      }
      onSaved(saved);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[92vh] overflow-y-auto border border-slate-200">
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 bg-royal-800 text-white rounded-t-2xl sticky top-0 z-10">
          <div className="flex items-center gap-2.5">
            <UserPlus className="w-5 h-5 text-gold-400" />
            <div>
              <h2 className="text-base font-bold">{isEdit ? 'Edit Customer Record' : 'Customer Registration'}</h2>
              <p className="text-[11px] text-slate-300">Mandatory personal & government ID proof validation</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/10">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="p-5 sm:p-6 space-y-6">
          {error && (
            <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm font-medium">
              {error}
            </div>
          )}

          {/* SECTION A – PERSONAL DETAILS */}
          <section className="space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
              <span className="px-2 py-0.5 rounded bg-royal-800 text-gold-400 text-[11px] font-bold">SECTION A</span>
              <h3 className="text-sm font-bold text-royal-800 uppercase tracking-wider">Personal Details</h3>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormField label="Full Name" required error={fieldErrors.fullName}>
                <input
                  autoFocus
                  className={`input-field ${fieldErrors.fullName ? 'input-error' : ''}`}
                  value={form.fullName}
                  onChange={(e) => update('fullName', e.target.value)}
                  placeholder="Enter customer full name"
                />
              </FormField>
              <FormField label="Mobile Number" required error={fieldErrors.mobile}>
                <input
                  type="tel"
                  className={`input-field ${fieldErrors.mobile ? 'input-error' : ''}`}
                  value={form.mobile}
                  onChange={(e) => update('mobile', e.target.value)}
                  placeholder="10-digit mobile number"
                />
              </FormField>
              <FormField label="Alternate Mobile" error={fieldErrors.alternateMobile}>
                <input
                  type="tel"
                  className={`input-field ${fieldErrors.alternateMobile ? 'input-error' : ''}`}
                  value={form.alternateMobile}
                  onChange={(e) => update('alternateMobile', e.target.value)}
                  placeholder="Optional alternate number"
                />
              </FormField>
              <FormField label="Email" error={fieldErrors.email}>
                <input
                  type="email"
                  className={`input-field ${fieldErrors.email ? 'input-error' : ''}`}
                  value={form.email}
                  onChange={(e) => update('email', e.target.value)}
                  placeholder="guest@example.com (optional)"
                />
              </FormField>
              <FormField label="Complete Address" required error={fieldErrors.address} className="md:col-span-2">
                <input
                  className={`input-field ${fieldErrors.address ? 'input-error' : ''}`}
                  value={form.address}
                  onChange={(e) => update('address', e.target.value)}
                  placeholder="House / Street / Locality"
                />
              </FormField>
              <FormField label="City" required error={fieldErrors.city}>
                <input
                  className={`input-field ${fieldErrors.city ? 'input-error' : ''}`}
                  value={form.city}
                  onChange={(e) => update('city', e.target.value)}
                  placeholder="Enter city"
                />
              </FormField>
              <div className="grid grid-cols-2 gap-3">
                <FormField label="State" required error={fieldErrors.state}>
                  <input
                    className={`input-field ${fieldErrors.state ? 'input-error' : ''}`}
                    value={form.state}
                    onChange={(e) => update('state', e.target.value)}
                    placeholder="Enter state"
                  />
                </FormField>
                <FormField label="PIN Code" required error={fieldErrors.pinCode}>
                  <input
                    className={`input-field ${fieldErrors.pinCode ? 'input-error' : ''}`}
                    value={form.pinCode}
                    onChange={(e) => update('pinCode', e.target.value)}
                    placeholder="6-digit PIN"
                  />
                </FormField>
              </div>
              <FormField label="Nationality" required>
                <input className="input-field" value={form.nationality} onChange={(e) => update('nationality', e.target.value)} />
              </FormField>
            </div>
          </section>

          {/* SECTION B – IDENTIFICATION DETAILS */}
          <section className="space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
              <span className="px-2 py-0.5 rounded bg-royal-800 text-gold-400 text-[11px] font-bold">SECTION B</span>
              <h3 className="text-sm font-bold text-royal-800 uppercase tracking-wider">Identification Details (Mandatory)</h3>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormField label="ID Proof Type" required>
                <select
                  className="input-field"
                  value={form.idProofType}
                  onChange={(e) => {
                    const nextType = e.target.value;
                    update('idProofType', nextType);
                    if (nextType === 'Masked Aadhaar') setAadhaarMaskStatus('Masked');
                    else if (nextType === 'Non-Masked Aadhaar') setAadhaarMaskStatus('Non-Masked');
                    setFieldErrors((p) => ({ ...p, idProofNumber: '', idDocument: '' }));
                  }}
                >
                  {ID_PROOF_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label="ID Proof Number" required error={fieldErrors.idProofNumber}>
                <input
                  className={`input-field font-mono ${fieldErrors.idProofNumber ? 'input-error' : ''}`}
                  value={form.idProofNumber}
                  onChange={(e) => update('idProofNumber', e.target.value)}
                  placeholder={getIdPlaceholder(form.idProofType)}
                />
              </FormField>

              {isAdmin && (
                <div className="md:col-span-2 p-3 rounded-lg bg-amber-50 border border-amber-200 space-y-2">
                  <label className="inline-flex items-center gap-2 text-xs font-bold text-amber-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={adminException}
                      onChange={(e) => {
                        setAdminException(e.target.checked);
                        setFieldErrors((p) => ({ ...p, idProofNumber: '' }));
                      }}
                    />
                    <ShieldAlert className="w-4 h-4 text-amber-700" />
                    Admin Exception: Approve Alternative / Non-Standard ID Format (Logged in Audit Trail)
                  </label>
                  {adminException && (
                    <input
                      className="input-field h-9 text-xs"
                      value={exceptionReason}
                      onChange={(e) => setExceptionReason(e.target.value)}
                      placeholder="Mandatory audit reason (e.g., Foreign diplomat ID / verified offline document)"
                    />
                  )}
                </div>
              )}

              {form.idProofType === 'Aadhaar Card' && (
                <FormField label="Aadhaar Document Version" className="md:col-span-2">
                  <div className="flex flex-wrap gap-3 text-xs font-semibold pt-1">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name="custAadhaarMask"
                        checked={aadhaarMaskStatus === 'Masked'}
                        onChange={() => {
                          setAadhaarMaskStatus('Masked');
                          setFieldErrors((p) => ({ ...p, idDocument: '' }));
                        }}
                      />
                      Masked Aadhaar (UIDAI Compliant — Always Permitted)
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name="custAadhaarMask"
                        checked={aadhaarMaskStatus === 'Non-Masked'}
                        onChange={() => {
                          setAadhaarMaskStatus('Non-Masked');
                          setFieldErrors((p) => ({ ...p, idDocument: '' }));
                        }}
                      />
                      Non-Masked Aadhaar {settings?.aadhaarLegalAuthorization ? '(Legally Authorized)' : '(Requires Admin Legal Authorization)'}
                    </label>
                  </div>
                </FormField>
              )}

              <FormField
                label="Upload Identity Document (JPG / JPEG / PNG / PDF — AES-256 Encrypted Vault)"
                error={fieldErrors.idDocument}
                hint={
                  isAadhaarOption(form.idProofType)
                    ? settings?.aadhaarLegalAuthorization
                      ? 'Masked and legally authorized Non-Masked Aadhaar uploads supported (max 10 MB).'
                      : 'Masked Aadhaar uploads supported (max 10 MB). Non-Masked Aadhaar requires Admin Legal Authorization.'
                    : 'Accepted formats: JPG, JPEG, PNG, PDF (max 10 MB).'
                }
                className="md:col-span-2"
              >
                <div className="flex items-center gap-2">
                  <label className="flex-1 flex items-center gap-2.5 input-field cursor-pointer hover:bg-slate-50 min-w-0">
                    <Upload className="w-4 h-4 text-royal-700 shrink-0" />
                    <span className="truncate text-xs text-slate-700 font-medium">
                      {idFile
                        ? `${idFile.name} (${Math.max(1, Math.round(idFile.size / 1024))} KB)`
                        : initialData?.idDocumentOriginalName
                        ? `Current: ${initialData.idDocumentOriginalName} (click to replace)`
                        : 'Choose JPG, JPEG, PNG, or PDF document'}
                    </span>
                    <input
                      type="file"
                      accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0] || null;
                        setUploadSuccess('');
                        if (file) {
                          const check = validateDocumentFileClient(file);
                          if (!check.valid) {
                            setIdFile(null);
                            setFieldErrors((p) => ({ ...p, idDocument: check.message }));
                            return;
                          }
                        }
                        setIdFile(file);
                        setFieldErrors((p) => ({ ...p, idDocument: '' }));
                      }}
                    />
                  </label>
                  {idFile && (
                    <button
                      type="button"
                      onClick={() => setIdFile(null)}
                      className="btn-secondary h-10 px-3 text-xs shrink-0"
                    >
                      Clear
                    </button>
                  )}
                </div>
                {saving && idFile && (
                  <div className="mt-2 space-y-1">
                    <div className="flex justify-between text-[11px] font-semibold text-royal-800">
                      <span>Encrypting &amp; uploading {idFile.name}...</span>
                      <span>{uploadProgress}%</span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                      <div className="h-full bg-royal-800 transition-all" style={{ width: `${uploadProgress}%` }} />
                    </div>
                  </div>
                )}
                {uploadSuccess && (
                  <div className="mt-2 text-xs font-semibold text-emerald-700">{uploadSuccess}</div>
                )}
              </FormField>

              <div className="md:col-span-2 p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                <label className="flex items-start gap-2 text-xs text-slate-700 font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={consentObtained}
                    onChange={(e) => {
                      setConsentObtained(e.target.checked);
                      setFieldErrors((p) => ({ ...p, consent: '' }));
                    }}
                    className="mt-0.5"
                  />
                  <span>
                    Guest Consent Confirmed: Guest consents to storing their identity record for{' '}
                    <b>{consentPurpose}</b> (No biometric data collected).
                  </span>
                </label>
                {fieldErrors.consent && <p className="text-xs font-medium text-red-600">{fieldErrors.consent}</p>}
              </div>
            </div>
          </section>

          {/* SECTION C – BOOKING DETAILS */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded bg-royal-800 text-gold-400 text-[11px] font-bold">SECTION C</span>
                <h3 className="text-sm font-bold text-royal-800 uppercase tracking-wider">Booking & Guest Count Details</h3>
              </div>
              {allowOptionalBooking && !isEdit && (
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-royal-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={createBookingNow}
                    onChange={(e) => setCreateBookingNow(e.target.checked)}
                  />
                  <BedDouble className="w-4 h-4 text-gold-600" />
                  Assign Room & Create Booking Now
                </label>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormField label="Number of Adults" required>
                <input type="number" min="1" className="input-field" value={form.adults} onChange={(e) => update('adults', e.target.value)} />
              </FormField>
              <FormField label="Number of Children">
                <input type="number" min="0" className="input-field" value={form.children} onChange={(e) => update('children', e.target.value)} />
              </FormField>

              {allowOptionalBooking && createBookingNow && !isEdit && (
                <>
                  <FormField label="Room Number" required error={fieldErrors.roomId}>
                    <select
                      className={`input-field ${fieldErrors.roomId ? 'input-error' : ''}`}
                      value={bookingFields.roomId}
                      onChange={(e) => setBookingFields({ ...bookingFields, roomId: e.target.value })}
                    >
                      <option value="">Select Clean & Available Room</option>
                      {rooms.map((r) => (
                        <option key={r._id} value={r._id}>
                          Room {r.roomNumber} — {r.acType} Room (Standard)
                        </option>
                      ))}
                    </select>
                  </FormField>
                  <FormField label="Booking Mode">
                    <select
                      className="input-field"
                      value={bookingFields.bookingType}
                      onChange={(e) => setBookingFields({ ...bookingFields, bookingType: e.target.value })}
                    >
                      <option value="Walk-In">Walk-In (Check-In Now)</option>
                      <option value="Reservation">Reservation</option>
                    </select>
                  </FormField>
                  <FormField label="Check-in Date (IST)" required>
                    <input
                      type="date"
                      className="input-field"
                      min={isAdmin ? undefined : todayIST()}
                      value={bookingFields.checkInDate}
                      onChange={(e) => setBookingFields({ ...bookingFields, checkInDate: e.target.value })}
                    />
                  </FormField>
                  <FormField label="Check-in Time (IST)" required>
                    <input
                      type="time"
                      className="input-field"
                      value={bookingFields.checkInTimeStr}
                      onChange={(e) => setBookingFields({ ...bookingFields, checkInTimeStr: e.target.value })}
                    />
                  </FormField>
                  <FormField label="Expected Check-out Date (IST)" required>
                    <input
                      type="date"
                      className="input-field"
                      min={bookingFields.checkInDate}
                      value={bookingFields.expectedCheckOutDate}
                      onChange={(e) => setBookingFields({ ...bookingFields, expectedCheckOutDate: e.target.value })}
                    />
                  </FormField>
                  <FormField label="Expected Check-out Time (IST)" required error={fieldErrors.schedule}>
                    <input
                      type="time"
                      className="input-field"
                      value={bookingFields.expectedCheckOutTimeStr}
                      onChange={(e) => setBookingFields({ ...bookingFields, expectedCheckOutTimeStr: e.target.value })}
                    />
                  </FormField>
                </>
              )}
            </div>
          </section>

          <div className="flex flex-wrap justify-end gap-3 pt-4 border-t border-slate-200">
            <button type="button" onClick={onClose} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? 'Saving...' : 'Save Customer'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
