const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function toISTShiftedDate(dateInput = new Date()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(d.getTime() + IST_OFFSET_MS);
}

/**
 * Returns YYYY-MM-DD in Asia/Kolkata (IST)
 */
function toISTDateISO(dateInput = new Date()) {
  if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput.trim())) {
    return dateInput.trim();
  }
  const shifted = toISTShiftedDate(dateInput);
  if (!shifted) return '';
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Returns HH:mm (24-hr) in Asia/Kolkata (IST)
 */
function toISTTimeHHmm(dateInput = new Date()) {
  const shifted = toISTShiftedDate(dateInput);
  if (!shifted) return '00:00';
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Parses a YYYY-MM-DD and optional HH:mm string explicitly as IST (+05:30) Date instant.
 */
function parseISTDateTime(dateStr, timeStr = '00:00') {
  const cleanDate = toISTDateISO(dateStr);
  if (!cleanDate) return null;
  const cleanTime = /^\d{2}:\d{2}/.test(String(timeStr || '')) ? String(timeStr).slice(0, 5) : '00:00';
  const dt = new Date(`${cleanDate}T${cleanTime}:00+05:30`);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

/**
 * Day-start UTC timestamp for an IST calendar date (00:00:00+05:30)
 */
function toISTDayStartMs(dateInput) {
  const iso = toISTDateISO(dateInput);
  if (!iso) return 0;
  return new Date(`${iso}T00:00:00+05:30`).getTime();
}

/**
 * Formats Date or YYYY-MM-DD as DD-MM-YYYY in IST
 */
function formatISTDateDDMMYYYY(dateInput) {
  if (!dateInput) return '-';
  const iso = toISTDateISO(dateInput);
  if (!iso) return '-';
  const [y, m, d] = iso.split('-');
  return `${d}-${m}-${y}`;
}

/**
 * Formats Date or HH:mm string as 12-hour hh:mm AM/PM in IST
 */
function formatISTTime12h(input) {
  if (!input) return '-';
  let hh = 0;
  let mm = 0;
  if (typeof input === 'string' && /^\d{2}:\d{2}/.test(input.trim())) {
    const parts = input.trim().split(':');
    hh = Number(parts[0]);
    mm = Number(parts[1]);
  } else {
    const shifted = toISTShiftedDate(input);
    if (!shifted) return '-';
    hh = shifted.getUTCHours();
    mm = shifted.getUTCMinutes();
  }
  const period = hh >= 12 ? 'PM' : 'AM';
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${String(h12).padStart(2, '0')}:${String(mm).padStart(2, '0')} ${period}`;
}

/**
 * Formats Date as DD-MM-YYYY hh:mm AM/PM in IST
 */
function formatISTDateTime(dateInput) {
  if (!dateInput) return '-';
  return `${formatISTDateDDMMYYYY(dateInput)} ${formatISTTime12h(dateInput)}`;
}

module.exports = {
  toISTDateISO,
  toISTTimeHHmm,
  parseISTDateTime,
  toISTDayStartMs,
  formatISTDateDDMMYYYY,
  formatISTTime12h,
  formatISTDateTime,
};
