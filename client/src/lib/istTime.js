const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function toISTShifted(dateInput = new Date()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(d.getTime() + IST_OFFSET_MS);
}

export function toISTDateISO(dateInput = new Date()) {
  if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput.trim())) {
    return dateInput.trim();
  }
  const s = toISTShifted(dateInput);
  if (!s) return '';
  const y = s.getUTCFullYear();
  const m = String(s.getUTCMonth() + 1).padStart(2, '0');
  const d = String(s.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function todayIST() {
  return toISTDateISO(new Date());
}

export function addDaysIST(days = 1, baseDateISO = null) {
  const baseISO = baseDateISO ? toISTDateISO(baseDateISO) : todayIST();
  const baseMs = new Date(`${baseISO}T00:00:00+05:30`).getTime();
  return toISTDateISO(new Date(baseMs + days * 86400000));
}

export function nowTimeIST() {
  const s = toISTShifted(new Date());
  if (!s) return '12:00';
  const hh = String(s.getUTCHours()).padStart(2, '0');
  const mm = String(s.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function formatDateDDMMYYYY(dateInput) {
  if (!dateInput) return '-';
  const iso = toISTDateISO(dateInput);
  if (!iso) return '-';
  const [y, m, d] = iso.split('-');
  return `${d}-${m}-${y}`;
}

export function formatTime12h(input) {
  if (!input) return '-';
  let hh = 0;
  let mm = 0;
  if (typeof input === 'string' && /^\d{2}:\d{2}/.test(input.trim())) {
    const [h, m] = input.trim().split(':');
    hh = Number(h);
    mm = Number(m);
  } else {
    const s = toISTShifted(input);
    if (!s) return '-';
    hh = s.getUTCHours();
    mm = s.getUTCMinutes();
  }
  const period = hh >= 12 ? 'PM' : 'AM';
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${String(h12).padStart(2, '0')}:${String(mm).padStart(2, '0')} ${period}`;
}

export function formatDateTimeIST(dateInput) {
  if (!dateInput) return '-';
  return `${formatDateDDMMYYYY(dateInput)} ${formatTime12h(dateInput)}`;
}

export function parseISTInstant(dateISO, timeHHmm = '00:00') {
  const d = toISTDateISO(dateISO);
  if (!d) return null;
  const t = /^\d{2}:\d{2}/.test(String(timeHHmm || '')) ? String(timeHHmm).slice(0, 5) : '00:00';
  const dt = new Date(`${d}T${t}:00+05:30`);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

export function calculateNightsIST(checkInISO, checkOutISO) {
  const inMs = new Date(`${toISTDateISO(checkInISO)}T00:00:00+05:30`).getTime();
  const outMs = new Date(`${toISTDateISO(checkOutISO)}T00:00:00+05:30`).getTime();
  if (Number.isNaN(inMs) || Number.isNaN(outMs)) return 1;
  return Math.max(1, Math.round((outMs - inMs) / 86400000));
}

export function validateScheduleClientIST({
  checkInDate,
  expectedCheckOutDate,
  checkInTimeStr,
  expectedCheckOutTimeStr,
  isAdmin = false,
}) {
  const inDt = parseISTInstant(checkInDate, checkInTimeStr);
  const outDt = parseISTInstant(expectedCheckOutDate, expectedCheckOutTimeStr);
  if (!inDt || !outDt) return 'Invalid check-in or check-out date/time.';
  if (outDt.getTime() <= inDt.getTime()) {
    return 'Check-out date and time must be later than check-in date and time.';
  }
  const today = todayIST();
  const nowMs = Date.now();
  if (!isAdmin) {
    if (checkInDate < today) {
      return 'Past dates cannot be selected for bookings.';
    }
    if (checkInDate === today && inDt.getTime() < nowMs - 2 * 60 * 1000) {
      return 'Check-in time for today cannot be in the past (IST).';
    }
  }
  return '';
}
