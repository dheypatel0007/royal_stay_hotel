import { supabase, supabaseUrl } from './supabaseClient';
import {
  mapBackupRecord,
  mapBooking,
  mapCashRegister,
  mapCustomer,
  mapCustomerDocument,
  mapExpense,
  mapHousekeepingLog,
  mapInvoice,
  mapRecurringExpense,
  mapRoom,
  mapServiceCharge,
  mapSettings,
  mapStaff,
  mapTransaction,
} from './supabaseMappers';
import { addDaysIST, calculateNightsIST, todayIST } from './istTime';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

async function extractEdgeFunctionMessage(error, fallback = '') {
  if (!error) return fallback;
  try {
    if (error.context && typeof error.context.json === 'function') {
      const detail = await error.context.json();
      if (detail?.message) return detail.message;
    }
  } catch {
    // ignore non-JSON error bodies
  }
  return error.message || fallback;
}

function assertOnline() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const err = new Error('Offline: internet connectivity is required to save or modify live Supabase hotel records.');
    err.status = 0;
    throw err;
  }
}

export function publicStorageUrl(bucket, storagePath) {
  if (!storagePath) return '';
  if (/^https?:\/\//i.test(storagePath)) return storagePath;
  const { data } = supabase.storage.from(bucket).getPublicUrl(storagePath);
  return data?.publicUrl || '';
}

export async function getSignedStorageUrl(bucket, storagePath, expiresIn = 120) {
  if (!storagePath) throw new Error('Document storage path is missing.');
  const { data: fnData, error: fnErr } = await supabase.functions.invoke('signed-storage-url', {
    body: { bucket, path: storagePath, expiresIn },
  });
  if (!fnErr && fnData?.signedUrl) {
    return fnData.signedUrl;
  }
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(storagePath, expiresIn);
  if (error || !data?.signedUrl) {
    throw new Error(error?.message || 'Unable to generate secure file link.');
  }
  return data.signedUrl;
}

function parseJsonBody(options) {
  if (!options?.body) return {};
  if (options.body instanceof FormData) return options.body;
  if (typeof options.body === 'string') {
    try {
      return JSON.parse(options.body);
    } catch {
      return {};
    }
  }
  return options.body;
}

function maskIdNumber(type, rawVal) {
  const s = String(rawVal || '').trim();
  if (!s) return '';
  if (type === 'Masked Aadhaar' && /^[Xx*-\s]*\d{4}$/.test(s)) {
    return `XXXX-XXXX-${s.slice(-4)}`;
  }
  if (s.length <= 4) return s;
  return `${'X'.repeat(Math.max(4, s.length - 4))}${s.slice(-4)}`;
}

async function getCurrentStaffContext() {
  const { data: userData } = await supabase.auth.getUser();
  const uid = userData?.user?.id || null;
  if (!uid) return { uid: null, profile: null };
  const { data: profile } = await supabase
    .from('staff_profiles')
    .select('*')
    .eq('id', uid)
    .maybeSingle();
  return { uid, profile };
}

function istDateKey(d = new Date()) {
  const dt = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(dt.getTime())) return todayIST();
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(dt);
}

function istTimestamp(dateStr, timeStr = '12:00') {
  return `${dateStr}T${timeStr || '12:00'}:00+05:30`;
}

function dailyCode(prefix) {
  const d = todayIST().replace(/-/g, '');
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${d}-${rand}`;
}

function parseUrlParts(rawUrl) {
  const clean = String(rawUrl || '').replace(/^https?:\/\/[^/]+/i, '');
  const [pathname, search = ''] = clean.split('?');
  return { pathname: pathname.replace(/\/+$/, '') || '/', params: new URLSearchParams(search) };
}

async function fetchHotelSettings() {
  const { data, error } = await supabase.from('hotel_settings').select('*').limit(1).maybeSingle();
  if (error) {
    const { data: pubData } = await supabase.from('public_hotel_info').select('*').limit(1).maybeSingle();
    return mapSettings(pubData);
  }
  return mapSettings(data);
}

async function fetchRoomsWithAvailability(params) {
  const { data: rooms, error } = await supabase
    .from('rooms')
    .select('*')
    .order('room_number', { ascending: true });
  if (error) throw new Error(error.message);

  const acType = params.get('acType');
  const status = params.get('status');
  const checkInDate = params.get('checkInDate');
  const expectedCheckOutDate = params.get('expectedCheckOutDate');

  const activeIds = rooms.map((r) => r.current_booking_id).filter(Boolean);
  let activeMap = {};
  if (activeIds.length > 0) {
    const { data: activeBookings } = await supabase
      .from('bookings')
      .select('*, customers(*)')
      .in('id', activeIds);
    for (const b of activeBookings || []) {
      activeMap[b.id] = b;
    }
  }

  let busyRoomIds = new Set();
  if (checkInDate && expectedCheckOutDate) {
    const reqIn = new Date(istTimestamp(checkInDate, '12:00')).toISOString();
    const reqOut = new Date(istTimestamp(expectedCheckOutDate, '11:00')).toISOString();
    const [{ data: overlapBks }, { data: overlapBlocks }] = await Promise.all([
      supabase
        .from('bookings')
        .select('room_id, check_in_date, expected_check_out_date, status')
        .in('status', ['Approved', 'Reserved', 'Checked-In', 'Cancellation Requested'])
        .not('room_id', 'is', null)
        .lt('check_in_date', reqOut)
        .gt('expected_check_out_date', reqIn),
      supabase
        .from('room_blocks')
        .select('room_id')
        .eq('is_active', true)
        .lt('block_start', reqOut)
        .gt('block_end', reqIn),
    ]);
    for (const b of overlapBks || []) busyRoomIds.add(b.room_id);
    for (const bl of overlapBlocks || []) busyRoomIds.add(bl.room_id);
  }

  return rooms
    .filter((r) => (!acType || r.ac_type === acType) && (!status || r.status === status))
    .map((r) => {
      const mapped = mapRoom(r, r.current_booking_id ? activeMap[r.current_booking_id] : null);
      mapped.isAvailableForDates =
        r.is_active !== false &&
        r.status !== 'Maintenance' &&
        r.housekeeping_status !== 'Maintenance' &&
        !busyRoomIds.has(r.id);
      return mapped;
    });
}

async function handleExpensesRoutes(pathname, method, params, body) {
  const settings = await fetchHotelSettings();
  const categories = settings.expenseCategories || [];
  const today = todayIST();
  const yearNum = Number(params.get('year') || today.slice(0, 4));
  const monthNum = Number(params.get('month') || today.slice(5, 7));
  const monthKey = `${yearNum}-${String(monthNum).padStart(2, '0')}`;
  const yearPrefix = `${yearNum}-`;

  if (pathname === '/api/expenses/categories' && method === 'GET') {
    return categories;
  }
  if (pathname === '/api/expenses/categories' && method === 'PUT') {
    assertOnline();
    const nextCats = Array.isArray(body?.categories)
      ? body.categories.map((c) => String(c || '').trim()).filter(Boolean)
      : categories;
    const { data, error } = await supabase
      .from('hotel_settings')
      .update({ expense_categories: nextCats })
      .eq('singleton_key', true)
      .select('expense_categories')
      .single();
    if (error) throw new Error(error.message);
    return data.expense_categories;
  }

  if (pathname === '/api/expenses/dashboard') {
    const [{ data: yearExps }, { data: rules }] = await Promise.all([
      supabase.from('expenses').select('*').ilike('month_key', `${yearPrefix}%`).order('expense_date_iso', { ascending: false }),
      supabase.from('recurring_expenses').select('*').eq('is_active', true).eq('reminder_enabled', true),
    ]);
    const list = (yearExps || []).map(mapExpense);
    const monthExps = list.filter((e) => e.monthKey === monthKey);
    const todaysExpenses = list.filter((e) => e.expenseDateISO === today).reduce((s, e) => s + e.amount, 0);
    const thisMonthExpenses = monthExps.reduce((s, e) => s + e.amount, 0);
    const thisYearExpenses = list.reduce((s, e) => s + e.amount, 0);
    const unpaidAll = monthExps.filter((e) => e.paymentStatus === 'Unpaid');
    const pendingPayments = unpaidAll.reduce((s, e) => s + e.amount, 0);
    const totalEmployeeSalaries = monthExps.filter((e) => e.category === 'Employee Salary').reduce((s, e) => s + e.amount, 0);
    const totalEmployeeSalariesYear = list.filter((e) => e.category === 'Employee Salary').reduce((s, e) => s + e.amount, 0);

    const catMap = {};
    for (const e of monthExps) {
      if (!catMap[e.category]) catMap[e.category] = { category: e.category, count: 0, totalAmount: 0, paidAmount: 0, unpaidAmount: 0 };
      catMap[e.category].count += 1;
      catMap[e.category].totalAmount += e.amount;
      if (e.paymentStatus === 'Paid') catMap[e.category].paidAmount += e.amount;
      else catMap[e.category].unpaidAmount += e.amount;
    }

    const reminders = (rules || []).map(mapRecurringExpense).map((r) => {
      const existing = monthExps.find((e) => e.recurringRuleId === r._id);
      return {
        ...r,
        expenseStatusThisMonth: existing ? existing.paymentStatus : 'Not Generated',
      };
    }).filter((r) => r.expenseStatusThisMonth !== 'Paid');

    return {
      currentYear: yearNum,
      kpis: {
        todaysExpenses,
        thisMonthExpenses,
        thisYearExpenses,
        pendingPayments,
        pendingCount: unpaidAll.length,
        totalEmployeeSalaries,
        totalEmployeeSalariesYear,
      },
      categorySummary: Object.values(catMap).sort((a, b) => b.totalAmount - a.totalAmount),
      recentExpenses: monthExps.slice(0, 10),
      reminders,
    };
  }

  if (pathname === '/api/expenses/monthly') {
    let query = supabase.from('expenses').select('*').eq('month_key', monthKey).order('expense_date_iso', { ascending: false });
    if (params.get('category')) query = query.eq('category', params.get('category'));
    if (params.get('paymentStatus')) query = query.eq('payment_status', params.get('paymentStatus'));
    const { data, error } = await query;
    if (error) throw new Error(error.message);

    const q = (params.get('q') || '').trim().toLowerCase();
    const mapped = (data || [])
      .map(mapExpense)
      .filter((e) => !q || `${e.title} ${e.vendorName} ${e.expenseCode} ${e.category}`.toLowerCase().includes(q));

    const paidExpenses = mapped.filter((e) => e.paymentStatus === 'Paid');
    const unpaidExpenses = mapped.filter((e) => e.paymentStatus === 'Unpaid');
    const paidTotal = paidExpenses.reduce((s, e) => s + e.amount, 0);
    const unpaidTotal = unpaidExpenses.reduce((s, e) => s + e.amount, 0);
    const salaryTotal = mapped.filter((e) => e.category === 'Employee Salary').reduce((s, e) => s + e.amount, 0);

    const catMap = {};
    for (const e of mapped) {
      if (!catMap[e.category]) catMap[e.category] = { category: e.category, count: 0, totalAmount: 0, paidAmount: 0, unpaidAmount: 0 };
      catMap[e.category].count += 1;
      catMap[e.category].totalAmount += e.amount;
      if (e.paymentStatus === 'Paid') catMap[e.category].paidAmount += e.amount;
      else catMap[e.category].unpaidAmount += e.amount;
    }

    return {
      monthKey,
      monthLabel: `${MONTH_NAMES[monthNum - 1] || ''} ${yearNum}`,
      expenses: mapped,
      paidExpenses,
      unpaidExpenses,
      categoryBreakdown: Object.values(catMap).sort((a, b) => b.totalAmount - a.totalAmount),
      summary: {
        count: mapped.length,
        totalMonthlyExpenses: paidTotal + unpaidTotal,
        paidCount: paidExpenses.length,
        paidTotal,
        unpaidCount: unpaidExpenses.length,
        unpaidTotal,
        salaryTotal,
      },
    };
  }

  if (pathname === '/api/expenses/recurring' && method === 'GET') {
    const [{ data: rules }, { data: exps }] = await Promise.all([
      supabase.from('recurring_expenses').select('*').order('due_day_of_month', { ascending: true }),
      supabase.from('expenses').select('recurring_rule_id, payment_status').eq('month_key', monthKey).not('recurring_rule_id', 'is', null),
    ]);
    const expByRule = {};
    for (const e of exps || []) expByRule[e.recurring_rule_id] = e.payment_status;
    return {
      monthKey,
      rules: (rules || []).map((r) => ({
        ...mapRecurringExpense(r),
        generatedThisMonth: Boolean(expByRule[r.id]),
        monthStatus: expByRule[r.id] || 'Pending',
      })),
    };
  }

  if (pathname === '/api/expenses/profit-loss') {
    const startTs = new Date(istTimestamp(`${monthKey}-01`, '00:00')).toISOString();
    const lastDay = new Date(yearNum, monthNum, 0).getDate();
    const endTs = new Date(istTimestamp(`${monthKey}-${String(lastDay).padStart(2, '0')}`, '23:59')).toISOString();

    const [{ data: txns }, { data: monthExps }, { data: completedBks }, { data: openBks }] = await Promise.all([
      supabase.from('transactions').select('*').gte('payment_date', startTs).lte('payment_date', endTs),
      supabase.from('expenses').select('*').eq('month_key', monthKey),
      supabase.from('bookings').select('*').eq('status', 'Checked-Out').gte('actual_check_out_at', startTs).lte('actual_check_out_at', endTs),
      supabase.from('bookings').select('*, customers(full_name)').gt('remaining_amount', 0).in('status', ['Reserved', 'Approved', 'Checked-In', 'Checked-Out']),
    ]);

    const seenTxn = new Set();
    let grossReceivedPayments = 0;
    let totalRefunds = 0;
    const byMethod = {};
    let txnCount = 0;

    for (const t of txns || []) {
      if (seenTxn.has(t.id)) continue;
      seenTxn.add(t.id);
      const amt = Number(t.amount || 0);
      if (t.status === 'Refunded' || t.payment_type === 'Refund') {
        totalRefunds += amt;
      } else if (t.status === 'Completed') {
        grossReceivedPayments += amt;
        byMethod[t.payment_method] = (byMethod[t.payment_method] || 0) + amt;
        txnCount += 1;
      }
    }

    const actualRevenueReceived = Math.max(0, grossReceivedPayments - totalRefunds);
    const expList = (monthExps || []).map(mapExpense);
    const paidExpensesTotal = expList.filter((e) => e.paymentStatus === 'Paid').reduce((s, e) => s + e.amount, 0);
    const unpaidExpensesTotal = expList.filter((e) => e.paymentStatus === 'Unpaid').reduce((s, e) => s + e.amount, 0);
    const totalMonthlyExpenses = paidExpensesTotal + unpaidExpensesTotal;
    const pendingList = (openBks || []).map((b) => mapBooking(b));
    const totalActivePendingReceivables = pendingList.reduce((s, b) => s + b.remainingAmount, 0);
    const monthPendingCustomerPayments = pendingList
      .filter((b) => istDateKey(b.checkInDate).startsWith(monthKey))
      .reduce((s, b) => s + b.remainingAmount, 0);

    return {
      monthKey,
      monthLabel: `${MONTH_NAMES[monthNum - 1] || ''} ${yearNum}`,
      revenue: {
        actualRevenueReceived,
        grossReceivedPayments,
        totalRefunds,
        transactionCount: txnCount,
        completedBookingsCount: (completedBks || []).length,
        completedBookingsBilled: (completedBks || []).reduce((s, b) => s + Number(b.total_amount || 0), 0),
        revenueByMethod: Object.entries(byMethod).map(([m, amount]) => ({ method: m, amount })),
      },
      expenses: {
        totalMonthlyExpenses,
        paidExpensesTotal,
        unpaidExpensesTotal,
      },
      netOperatingBalance: actualRevenueReceived - totalMonthlyExpenses,
      pendingCustomerPayments: {
        monthPendingCustomerPayments,
        totalActivePendingReceivables,
        pendingBookings: pendingList,
      },
    };
  }

  if (pathname === '/api/expenses' && method === 'POST') {
    assertOnline();
    const { uid, profile } = await getCurrentStaffContext();
    const isFD = body instanceof FormData;
    const getVal = (k) => (isFD ? body.get(k) : body?.[k]);
    const expDateIso = String(getVal('expenseDate') || today).slice(0, 10);
    const mKey = expDateIso.slice(0, 7);
    const paymentStatus = getVal('paymentStatus') === 'Unpaid' ? 'Unpaid' : 'Paid';
    const receiptFile = isFD ? body.get('receipt') : null;

    let receiptMeta = {};
    if (receiptFile && receiptFile instanceof File) {
      const safeName = receiptFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const objPath = `${mKey}/${Date.now()}-${safeName}`;
      const { error: upErr } = await supabase.storage.from('expense-receipts').upload(objPath, receiptFile, { upsert: true });
      if (upErr) throw new Error(upErr.message);
      receiptMeta = {
        receipt_storage_bucket: 'expense-receipts',
        receipt_storage_path: objPath,
        receipt_original_name: receiptFile.name,
        receipt_mime_type: receiptFile.type || '',
        receipt_size_bytes: receiptFile.size || 0,
      };
    }

    let recurringRuleId = null;
    const wantRecurring = String(getVal('isRecurring')) === 'true';
    if (wantRecurring) {
      const { data: rule } = await supabase.from('recurring_expenses').insert({
        rule_code: dailyCode('REC'),
        title: String(getVal('title') || '').trim(),
        category: String(getVal('category') || 'Other Expenses'),
        amount: Number(getVal('amount') || 0),
        due_day_of_month: Math.min(31, Math.max(1, Number(getVal('dueDayOfMonth') || 5))),
        payment_method: String(getVal('paymentMethod') || 'Bank Transfer'),
        vendor_name: String(getVal('vendorName') || '').trim(),
        notes: String(getVal('notes') || '').trim(),
        last_generated_month: mKey,
        created_by: uid,
        created_by_name: profile?.full_name || 'Staff',
      }).select().single();
      recurringRuleId = rule?.id || null;
    }

    const { data, error } = await supabase.from('expenses').insert({
      expense_code: dailyCode('EXP'),
      title: String(getVal('title') || '').trim(),
      category: String(getVal('category') || 'Other Expenses'),
      amount: Number(getVal('amount') || 0),
      expense_date: istTimestamp(expDateIso, '12:00'),
      expense_date_iso: expDateIso,
      month_key: mKey,
      payment_method: String(getVal('paymentMethod') || 'Cash'),
      payment_status: paymentStatus,
      paid_at: paymentStatus === 'Paid' ? new Date().toISOString() : null,
      paid_by_name: String(getVal('paidByName') || profile?.full_name || '').trim(),
      recorded_by: uid,
      recorded_by_name: profile?.full_name || 'Staff',
      vendor_name: String(getVal('vendorName') || '').trim(),
      notes: String(getVal('notes') || '').trim(),
      is_recurring: wantRecurring,
      recurring_rule_id: recurringRuleId,
      ...receiptMeta,
    }).select().single();
    if (error) throw new Error(error.message);
    return mapExpense(data);
  }

  const expMatch = pathname.match(/^\/api\/expenses\/([^/]+)$/);
  if (expMatch && method === 'PUT') {
    assertOnline();
    const expId = expMatch[1];
    const isFD = body instanceof FormData;
    const getVal = (k) => (isFD ? body.get(k) : body?.[k]);
    const expDateIso = String(getVal('expenseDate') || today).slice(0, 10);
    const paymentStatus = getVal('paymentStatus') === 'Unpaid' ? 'Unpaid' : 'Paid';
    const receiptFile = isFD ? body.get('receipt') : null;
    const updates = {
      title: String(getVal('title') || '').trim(),
      category: String(getVal('category') || 'Other Expenses'),
      amount: Number(getVal('amount') || 0),
      expense_date: istTimestamp(expDateIso, '12:00'),
      expense_date_iso: expDateIso,
      month_key: expDateIso.slice(0, 7),
      payment_method: String(getVal('paymentMethod') || 'Cash'),
      payment_status: paymentStatus,
      paid_at: paymentStatus === 'Paid' ? new Date().toISOString() : null,
      paid_by_name: String(getVal('paidByName') || '').trim(),
      vendor_name: String(getVal('vendorName') || '').trim(),
      notes: String(getVal('notes') || '').trim(),
    };
    if (receiptFile && receiptFile instanceof File) {
      const safeName = receiptFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const objPath = `${expDateIso.slice(0, 7)}/${Date.now()}-${safeName}`;
      const { error: upErr } = await supabase.storage.from('expense-receipts').upload(objPath, receiptFile, { upsert: true });
      if (upErr) throw new Error(upErr.message);
      updates.receipt_storage_bucket = 'expense-receipts';
      updates.receipt_storage_path = objPath;
      updates.receipt_original_name = receiptFile.name;
      updates.receipt_mime_type = receiptFile.type || '';
      updates.receipt_size_bytes = receiptFile.size || 0;
    }
    const { data, error } = await supabase.from('expenses').update(updates).eq('id', expId).select().single();
    if (error) throw new Error(error.message);
    return mapExpense(data);
  }

  if (expMatch && method === 'DELETE') {
    assertOnline();
    const { error } = await supabase.from('expenses').delete().eq('id', expMatch[1]);
    if (error) throw new Error(error.message);
    return { deleted: true };
  }

  const statusMatch = pathname.match(/^\/api\/expenses\/([^/]+)\/status$/);
  if (statusMatch && method === 'PATCH') {
    assertOnline();
    const st = body?.paymentStatus === 'Paid' ? 'Paid' : 'Unpaid';
    const { data, error } = await supabase
      .from('expenses')
      .update({ payment_status: st, paid_at: st === 'Paid' ? new Date().toISOString() : null })
      .eq('id', statusMatch[1])
      .select()
      .single();
    if (error) throw new Error(error.message);
    return mapExpense(data);
  }

  const receiptSignMatch = pathname.match(/^\/api\/expenses\/([^/]+)\/receipt\/signed-url$/);
  if (receiptSignMatch) {
    const { data: exp, error } = await supabase.from('expenses').select('receipt_storage_bucket, receipt_storage_path').eq('id', receiptSignMatch[1]).single();
    if (error || !exp?.receipt_storage_path) throw new Error('Receipt file not found');
    const url = await getSignedStorageUrl(exp.receipt_storage_bucket || 'expense-receipts', exp.receipt_storage_path, 120);
    return { url };
  }

  if (pathname === '/api/expenses/recurring' && method === 'POST') {
    assertOnline();
    const { uid, profile } = await getCurrentStaffContext();
    const { data, error } = await supabase.from('recurring_expenses').insert({
      rule_code: dailyCode('REC'),
      title: String(body?.title || '').trim(),
      category: String(body?.category || 'Other Expenses'),
      amount: Number(body?.amount || 0),
      due_day_of_month: Math.min(31, Math.max(1, Number(body?.dueDayOfMonth || 5))),
      payment_method: String(body?.paymentMethod || 'Bank Transfer'),
      vendor_name: String(body?.vendorName || '').trim(),
      notes: String(body?.notes || '').trim(),
      reminder_enabled: body?.reminderEnabled !== false,
      created_by: uid,
      created_by_name: profile?.full_name || 'Staff',
    }).select().single();
    if (error) throw new Error(error.message);
    return mapRecurringExpense(data);
  }

  if (pathname === '/api/expenses/recurring/generate-due' && method === 'POST') {
    assertOnline();
    const targetMonthKey = body?.year && body?.month
      ? `${body.year}-${String(body.month).padStart(2, '0')}`
      : monthKey;
    const { uid, profile } = await getCurrentStaffContext();
    const [{ data: rules }, { data: existing }] = await Promise.all([
      supabase.from('recurring_expenses').select('*').eq('is_active', true),
      supabase.from('expenses').select('recurring_rule_id').eq('month_key', targetMonthKey).not('recurring_rule_id', 'is', null),
    ]);
    const existingSet = new Set((existing || []).map((x) => x.recurring_rule_id));
    let createdCount = 0;
    for (const r of rules || []) {
      if (existingSet.has(r.id)) continue;
      const dayStr = String(Math.min(28, r.due_day_of_month || 1)).padStart(2, '0');
      const expIso = `${targetMonthKey}-${dayStr}`;
      await supabase.from('expenses').insert({
        expense_code: dailyCode('EXP'),
        title: r.title,
        category: r.category,
        amount: r.amount,
        expense_date: istTimestamp(expIso, '10:00'),
        expense_date_iso: expIso,
        month_key: targetMonthKey,
        payment_method: r.payment_method,
        payment_status: 'Unpaid',
        recorded_by: uid,
        recorded_by_name: profile?.full_name || 'Staff',
        vendor_name: r.vendor_name,
        notes: r.notes ? `${r.notes} (Recurring monthly due)` : 'Recurring monthly entry (Unpaid)',
        is_recurring: true,
        recurring_rule_id: r.id,
      });
      await supabase.from('recurring_expenses').update({ last_generated_month: targetMonthKey }).eq('id', r.id);
      createdCount += 1;
    }
    return { createdCount, monthKey: targetMonthKey };
  }

  const recGenMatch = pathname.match(/^\/api\/expenses\/recurring\/([^/]+)\/generate$/);
  if (recGenMatch && method === 'POST') {
    assertOnline();
    const ruleId = recGenMatch[1];
    const targetMonthKey = body?.year && body?.month
      ? `${body.year}-${String(body.month).padStart(2, '0')}`
      : monthKey;
    const { data: dup } = await supabase.from('expenses').select('id').eq('recurring_rule_id', ruleId).eq('month_key', targetMonthKey).maybeSingle();
    if (dup) throw new Error(`Entry for ${targetMonthKey} already exists (duplicate blocked).`);
    const { data: r } = await supabase.from('recurring_expenses').select('*').eq('id', ruleId).single();
    const { uid, profile } = await getCurrentStaffContext();
    const dayStr = String(Math.min(28, r.due_day_of_month || 1)).padStart(2, '0');
    const expIso = `${targetMonthKey}-${dayStr}`;
    const { data: inserted, error } = await supabase.from('expenses').insert({
      expense_code: dailyCode('EXP'),
      title: r.title,
      category: r.category,
      amount: r.amount,
      expense_date: istTimestamp(expIso, '10:00'),
      expense_date_iso: expIso,
      month_key: targetMonthKey,
      payment_method: r.payment_method,
      payment_status: 'Unpaid',
      recorded_by: uid,
      recorded_by_name: profile?.full_name || 'Staff',
      vendor_name: r.vendor_name,
      notes: r.notes || 'Generated recurring entry (Unpaid)',
      is_recurring: true,
      recurring_rule_id: r.id,
    }).select().single();
    if (error) throw new Error(error.message);
    await supabase.from('recurring_expenses').update({ last_generated_month: targetMonthKey }).eq('id', r.id);
    return mapExpense(inserted);
  }

  const recMatch = pathname.match(/^\/api\/expenses\/recurring\/([^/]+)$/);
  if (recMatch && method === 'DELETE') {
    assertOnline();
    const { error } = await supabase.from('recurring_expenses').delete().eq('id', recMatch[1]);
    if (error) throw new Error(error.message);
    return { deleted: true };
  }

  throw new Error(`Unsupported expenses route: ${method} ${pathname}`);
}

export async function supabaseApiRequest(url, options = {}) {
  const { pathname, params } = parseUrlParts(url);
  const method = (options.method || 'GET').toUpperCase();
  const body = parseJsonBody(options);

  // ---------------- SETTINGS & WEBSITE CMS ----------------
  if (pathname === '/api/settings/public') {
    const { data } = await supabase.from('public_hotel_info').select('*').limit(1).maybeSingle();
    return mapSettings(data);
  }
  if (pathname === '/api/settings' && method === 'GET') {
    return fetchHotelSettings();
  }
  if (pathname === '/api/settings' && method === 'PUT') {
    assertOnline();
    const updates = {
      hotel_name: String(body.hotelName || 'ROYAL STAY HOTEL').trim(),
      tagline: String(body.tagline || 'Your Comfort, Our Royal Hospitality.').trim(),
      about_summary: String(body.aboutSummary || '').trim(),
      address: String(body.address || '').trim(),
      city: String(body.city || '').trim(),
      state: String(body.state || '').trim(),
      pin_code: String(body.pinCode || '').trim(),
      country: String(body.country || 'India').trim(),
      map_embed_url: String(body.mapEmbedUrl || '').trim(),
      email: String(body.email || '').trim(),
      contact: String(body.contact || '').trim(),
      whatsapp_number: String(body.whatsappNumber || '').trim(),
      check_in_time: String(body.checkInTime || '12:00'),
      check_out_time: String(body.checkOutTime || '11:00'),
      currency_symbol: String(body.currencySymbol || '₹'),
      tax_enabled: Boolean(body.taxEnabled),
      tax_rate_percent: Number(body.taxRatePercent ?? 12),
      gst_number: String(body.gstNumber || '').trim(),
      invoice_prefix: String(body.invoicePrefix || 'RSH-INV').trim(),
      invoice_header_note: String(body.invoiceHeaderNote || ''),
      invoice_footer_note: String(body.invoiceFooterNote || ''),
      invoice_terms: String(body.invoiceTerms || ''),
      auto_confirm_online_bookings: Boolean(body.autoConfirmOnlineBookings),
      online_booking_enabled: body.onlineBookingEnabled !== false,
      booking_policy: String(body.bookingPolicy || ''),
      cancellation_policy: String(body.cancellationPolicy || ''),
      auto_backup_enabled: body.autoBackupEnabled !== false,
      id_proof_retention_days: Number(body.idProofRetentionDays ?? 730),
      id_proof_auto_purge_enabled: Boolean(body.idProofAutoPurgeEnabled),
      id_proof_authorized_roles: Array.isArray(body.idProofAuthorizedRoles) ? body.idProofAuthorizedRoles : ['ADMIN', 'RECEPTIONIST'],
      aadhaar_legal_authorization: Boolean(body.aadhaarLegalAuthorization),
      aadhaar_authorization_note: String(body.aadhaarAuthorizationNote || ''),
    };
    const { data, error } = await supabase
      .from('hotel_settings')
      .update(updates)
      .eq('singleton_key', true)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return mapSettings(data);
  }
  if (pathname === '/api/settings/logo' && method === 'POST') {
    assertOnline();
    const file = body instanceof FormData ? body.get('logo') : null;
    if (!file) throw new Error('Logo image file is required');
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const objPath = `logo/${Date.now()}-${safeName}`;
    const { error: upErr } = await supabase.storage.from('hotel-assets').upload(objPath, file, { upsert: true });
    if (upErr) throw new Error(upErr.message);
    const pubUrl = publicStorageUrl('hotel-assets', objPath);
    const { data, error } = await supabase
      .from('hotel_settings')
      .update({ logo_storage_path: pubUrl })
      .eq('singleton_key', true)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return mapSettings(data);
  }

  // ---------------- AUTH & STAFF MANAGEMENT ----------------
  if (pathname === '/api/auth/login' && method === 'POST') {
    assertOnline();
    const identifier = String(body.username || body.identifier || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!identifier || !password) throw new Error('Username and password are required.');

    const { data: fnData, error: fnErr } = await supabase.functions.invoke('staff-login', {
      body: { action: 'login', identifier, password },
    });

    if (!fnErr && fnData?.session?.access_token) {
      await supabase.auth.setSession(fnData.session);
      const u = mapStaff(fnData.profile);
      return { token: fnData.session.access_token, user: u };
    }

    const edgeErrorMessage = await extractEdgeFunctionMessage(fnErr, fnData?.message || '');

    // Native Supabase Auth email login path if identifier is an email and edge function failed or isn't deployed
    if (identifier.includes('@')) {
      const { data: signInData, error: signInErr } = await supabase.auth.signInWithPassword({
        email: identifier,
        password,
      });
      if (signInErr || !signInData?.session) {
        throw new Error(edgeErrorMessage || 'Invalid username or password.');
      }
      const { data: prof } = await supabase.from('staff_profiles').select('*').eq('id', signInData.user.id).maybeSingle();
      if (!prof || !prof.is_active) {
        await supabase.auth.signOut();
        throw new Error('Account is not an active hotel staff profile.');
      }
      return { token: signInData.session.access_token, user: mapStaff(prof) };
    }

    throw new Error(edgeErrorMessage || 'Unable to sign in. Ensure Edge Functions are deployed and staff credentials exist in Supabase Auth.');
  }

  if (pathname === '/api/auth/logout' && method === 'POST') {
    await supabase.auth.signOut();
    return { ok: true };
  }

  if (pathname === '/api/auth/me' && method === 'GET') {
    const { profile } = await getCurrentStaffContext();
    if (!profile || !profile.is_active) {
      const err = new Error('Unauthorized');
      err.status = 401;
      throw err;
    }
    return mapStaff(profile);
  }

  if (pathname === '/api/auth/change-password' && method === 'POST') {
    assertOnline();
    const { uid } = await getCurrentStaffContext();
    if (!uid) throw new Error('Not authenticated');
    const newPassword = String(body.newPassword || '');
    if (newPassword.length < 8) throw new Error('Password must be at least 8 characters.');
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw new Error(error.message);
    await supabase.from('staff_profiles').update({ must_change_password: false }).eq('id', uid);
    return { ok: true, message: 'Password updated successfully.' };
  }

  if (pathname === '/api/auth/forgot-password' && method === 'POST') {
    assertOnline();
    const identifier = String(body.identifier || '').trim().toLowerCase();
    const { data, error } = await supabase.functions.invoke('staff-login', {
      body: { action: 'forgot_password', identifier, redirectTo: `${window.location.origin}/login` },
    });
    if (!error && data?.message) return data;
    if (identifier.includes('@')) {
      await supabase.auth.resetPasswordForEmail(identifier, { redirectTo: `${window.location.origin}/login` });
    }
    return {
      message: 'If an email address is registered for that account, reset instructions have been sent.',
    };
  }

  if (pathname === '/api/auth/users' && method === 'GET') {
    const { data: fnData, error: fnErr } = await supabase.functions.invoke('admin-staff', { body: { action: 'list' } });
    if (!fnErr && Array.isArray(fnData?.staff)) return fnData.staff.map(mapStaff);
    const { data, error } = await supabase.from('staff_profiles').select('*').order('created_at', { ascending: true });
    if (error) throw new Error(error.message);
    return (data || []).map(mapStaff);
  }

  if (pathname === '/api/auth/users' && method === 'POST') {
    assertOnline();
    const { data, error } = await supabase.functions.invoke('admin-staff', {
      body: { action: 'create', ...body, fullName: body.name || body.fullName },
    });
    if (error || data?.message) {
      const msg = await extractEdgeFunctionMessage(error, data?.message || 'Failed to create staff user. Ensure admin-staff Edge Function is deployed.');
      throw new Error(msg);
    }
    return mapStaff(data.staff);
  }

  const userUpdateMatch = pathname.match(/^\/api\/auth\/users\/([^/]+)$/);
  if (userUpdateMatch && method === 'PUT') {
    assertOnline();
    const { data, error } = await supabase.functions.invoke('admin-staff', {
      body: { action: 'update', id: userUpdateMatch[1], ...body },
    });
    if (!error && data?.staff) return mapStaff(data.staff);
    const updates = {};
    if (typeof body.isActive === 'boolean') updates.is_active = body.isActive;
    if (body.role) updates.role = body.role;
    const { data: upd, error: updErr } = await supabase.from('staff_profiles').update(updates).eq('id', userUpdateMatch[1]).select().single();
    if (updErr) throw new Error(updErr.message);
    return mapStaff(upd);
  }

  const userResetMatch = pathname.match(/^\/api\/auth\/users\/([^/]+)\/reset-password$/);
  if (userResetMatch && method === 'POST') {
    assertOnline();
    const { data, error } = await supabase.functions.invoke('admin-staff', {
      body: { action: 'reset_password', id: userResetMatch[1], newPassword: body.newPassword },
    });
    if (error || !data?.ok) {
      const msg = await extractEdgeFunctionMessage(error, data?.message || 'Failed to reset staff password.');
      throw new Error(msg);
    }
    return data;
  }

  // ---------------- DASHBOARD ----------------
  if (pathname === '/api/dashboard') {
    const today = todayIST();
    const [{ data: rooms }, { data: bookings }, { data: txns }, { count: custCount }] = await Promise.all([
      supabase.from('rooms').select('*').order('room_number', { ascending: true }),
      supabase.from('bookings').select('*, customers(*)').order('created_at', { ascending: false }).limit(200),
      supabase.from('transactions').select('*').order('payment_date', { ascending: false }).limit(200),
      supabase.from('customers').select('id', { count: 'exact', head: true }),
    ]);
    const mappedRooms = (rooms || []).map((r) => mapRoom(r));
    const mappedBookings = (bookings || []).map((b) => mapBooking(b));
    const mappedTxns = (txns || []).map(mapTransaction);

    const todaysArrivals = mappedBookings.filter(
      (b) => ['Reserved', 'Approved', 'Pending'].includes(b.status) && istDateKey(b.checkInDate) === today
    );
    const todaysDepartures = mappedBookings.filter(
      (b) => b.status === 'Checked-In' && istDateKey(b.expectedCheckOutDate) === today
    );
    const todaysCollections = mappedTxns
      .filter((t) => t.status === 'Completed' && t.paymentType !== 'Refund' && istDateKey(t.paymentDate) === today)
      .reduce((s, t) => s + t.amount, 0);
    const pendingPayments = mappedBookings
      .filter((b) => ['Reserved', 'Approved', 'Checked-In', 'Checked-Out'].includes(b.status) && b.remainingAmount > 0)
      .reduce((s, b) => s + b.remainingAmount, 0);

    return {
      stats: {
        totalRooms: mappedRooms.length,
        availableRooms: mappedRooms.filter((r) => r.status === 'Available').length,
        occupiedRooms: mappedRooms.filter((r) => r.status === 'Occupied').length,
        reservedRooms: mappedRooms.filter((r) => r.status === 'Reserved').length,
        cleaningRooms: mappedRooms.filter((r) => r.status === 'Cleaning').length,
        maintenanceRooms: mappedRooms.filter((r) => r.status === 'Maintenance').length,
        todaysCheckIns: mappedBookings.filter((b) => b.actualCheckInAt && istDateKey(b.actualCheckInAt) === today).length,
        todaysCheckOuts: mappedBookings.filter((b) => b.actualCheckOutAt && istDateKey(b.actualCheckOutAt) === today).length,
        todaysCollections,
        pendingPayments,
        totalCustomers: custCount ?? 0,
        totalBookings: mappedBookings.length,
        pendingOnlineRequests: mappedBookings.filter((b) => b.status === 'Pending').length,
        cancellationRequests: mappedBookings.filter((b) => b.status === 'Cancellation Requested').length,
      },
      rooms: mappedRooms,
      todaysArrivals,
      todaysDepartures,
      recentBookings: mappedBookings.slice(0, 8),
      recentTransactions: mappedTxns.slice(0, 8),
      onlineRequests: mappedBookings.filter((b) => ['Pending', 'Cancellation Requested'].includes(b.status)),
    };
  }

  // ---------------- GLOBAL SEARCH ----------------
  if (pathname === '/api/search') {
    const q = (params.get('q') || '').trim();
    if (!q) return { customers: [], bookings: [], rooms: [] };
    const like = `%${q}%`;
    const [{ data: custs }, { data: bks }, { data: rms }] = await Promise.all([
      supabase.from('customers').select('*').or(`full_name.ilike.${like},mobile.ilike.${like},customer_code.ilike.${like}`).limit(10),
      supabase.from('bookings').select('*, customers(*)').or(`booking_code.ilike.${like},guest_name_snapshot.ilike.${like},room_number.ilike.${like}`).limit(10),
      supabase.from('rooms').select('*').ilike('room_number', like).limit(10),
    ]);
    return {
      customers: (custs || []).map((c) => mapCustomer(c)),
      bookings: (bks || []).map((b) => mapBooking(b)),
      rooms: (rms || []).map((r) => mapRoom(r)),
    };
  }

  // ---------------- ROOMS, HOUSEKEEPING & ROOM BLOCKS ----------------
  if (pathname === '/api/rooms' && method === 'GET') {
    return fetchRoomsWithAvailability(params);
  }
  if (pathname === '/api/rooms/housekeeping/logs' && method === 'GET') {
    const { data, error } = await supabase.from('housekeeping_tasks').select('*').order('created_at', { ascending: false }).limit(80);
    if (error) throw new Error(error.message);
    return (data || []).map(mapHousekeepingLog);
  }
  if (pathname === '/api/rooms/pricing' && method === 'PATCH') {
    assertOnline();
    const acPrice = Number(body.acRoomPrice);
    const nonAcPrice = Number(body.nonAcRoomPrice);
    const { error } = await supabase.rpc('update_room_pricing_tx', {
      p_ac_price: acPrice,
      p_non_ac_price: nonAcPrice,
    });
    if (error) throw new Error(error.message);
    return { acRoomPrice: acPrice, nonAcRoomPrice: nonAcPrice };
  }
  const hkMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/housekeeping$/);
  if (hkMatch && method === 'PATCH') {
    assertOnline();
    const { data, error } = await supabase.rpc('update_room_housekeeping_tx', {
      p_room_id: hkMatch[1],
      p_new_status: body.housekeepingStatus,
      p_notes: body.notes || '',
    });
    if (error) throw new Error(error.message);
    return mapRoom(data);
  }
  const roomUpdateMatch = pathname.match(/^\/api\/rooms\/([^/]+)$/);
  if (roomUpdateMatch && method === 'PUT') {
    assertOnline();
    const settings = await fetchHotelSettings();
    const acType = body.acType === 'Non-AC' ? 'Non-AC' : 'AC';
    const { data: rt } = await supabase.from('room_types').select('id').eq('ac_type', acType).single();
    const nextPrice = body.syncPriceWithAcType
      ? (acType === 'AC' ? settings.acRoomPrice : settings.nonAcRoomPrice)
      : Number(body.pricePerNight);

    const { data, error } = await supabase
      .from('rooms')
      .update({
        ac_type: acType,
        room_type_id: rt?.id,
        price_per_night: nextPrice,
        status: body.status,
        housekeeping_status: body.housekeepingStatus,
        notes: body.notes || '',
      })
      .eq('id', roomUpdateMatch[1])
      .select()
      .single();
    if (error) throw new Error(error.message);
    return mapRoom(data);
  }

  // ---------------- CUSTOMERS & IDENTITY DOCUMENTS ----------------
  if (pathname === '/api/customers/id-proof-records' && method === 'GET') {
    const settings = await fetchHotelSettings();
    const range = params.get('range') || 'all';
    const docStatus = params.get('docStatus') || 'all';
    const idType = params.get('idType') || '';
    const q = (params.get('q') || '').trim().toLowerCase();

    const [{ data: custs }, { data: docs }] = await Promise.all([
      supabase.from('customers').select('*').order('created_at', { ascending: false }),
      supabase.from('customer_documents').select('*').eq('is_deleted', false).order('upload_date', { ascending: false }),
    ]);

    const docsByCust = {};
    for (const d of docs || []) {
      if (!docsByCust[d.customer_id]) docsByCust[d.customer_id] = [];
      docsByCust[d.customer_id].push(d);
    }

    const nowMs = Date.now();
    const dayMs = 86400000;
    const rangeDays = { '7d': 7, '30d': 30, '3m': 90, '6m': 180, '1y': 365, '2y': 730 }[range];

    const records = (custs || [])
      .filter((c) => {
        if (idType && c.id_proof_type !== idType) return false;
        if (rangeDays && nowMs - new Date(c.created_at).getTime() > rangeDays * dayMs) return false;
        if (range === 'custom') {
          const dIso = istDateKey(c.created_at);
          if (params.get('startDate') && dIso < params.get('startDate')) return false;
          if (params.get('endDate') && dIso > params.get('endDate')) return false;
        }
        const cDocs = docsByCust[c.id] || [];
        const hasUploaded = cDocs.length > 0 || Boolean(c.id_document_path);
        if (docStatus === 'uploaded' && !hasUploaded) return false;
        if (docStatus === 'missing' && hasUploaded) return false;
        if (q && !`${c.full_name} ${c.mobile} ${c.customer_code} ${c.id_proof_type}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .map((c) => {
        const cDocs = (docsByCust[c.id] || []).map(mapCustomerDocument);
        const latest = cDocs[0] || null;
        return {
          customerId: c.id,
          customerCode: c.customer_code || '',
          fullName: c.full_name,
          mobile: c.mobile,
          idProofType: c.id_proof_type,
          idProofNumberMasked: c.id_proof_number_masked || c.id_proof_number || '',
          registrationDate: c.created_at,
          documentsCount: cDocs.length,
          hasDocument: cDocs.length > 0 || Boolean(c.id_document_path),
          latestDocument: latest,
          latestVerificationStatus: latest?.verificationStatus || (c.id_document_path ? 'Verified' : 'Missing'),
          aadhaarMaskStatus: latest?.aadhaarMaskStatus || 'Not Applicable',
        };
      });

    return {
      records,
      retentionPolicy: {
        idProofRetentionDays: settings.idProofRetentionDays,
        idProofAutoPurgeEnabled: settings.idProofAutoPurgeEnabled,
        idProofAuthorizedRoles: settings.idProofAuthorizedRoles,
        aadhaarLegalAuthorization: settings.aadhaarLegalAuthorization,
      },
    };
  }

  if (pathname === '/api/customers' && method === 'GET') {
    const q = (params.get('q') || '').trim();
    let query = supabase.from('customers').select('*').order('created_at', { ascending: false }).limit(250);
    if (q) {
      const like = `%${q}%`;
      query = query.or(`full_name.ilike.${like},mobile.ilike.${like},customer_code.ilike.${like},email.ilike.${like}`);
    }
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return (data || []).map((c) => mapCustomer(c));
  }

  if (pathname === '/api/customers' && method === 'POST') {
    assertOnline();
    const { uid } = await getCurrentStaffContext();
    const { data, error } = await supabase.from('customers').insert({
      customer_code: dailyCode('CUST'),
      full_name: String(body.fullName || '').trim(),
      mobile: String(body.mobile || '').trim(),
      alternate_mobile: String(body.alternateMobile || '').trim(),
      email: String(body.email || '').trim().toLowerCase(),
      address: String(body.address || '').trim(),
      city: String(body.city || '').trim(),
      state: String(body.state || '').trim(),
      pin_code: String(body.pinCode || '').trim(),
      nationality: String(body.nationality || 'Indian').trim(),
      id_proof_type: String(body.idProofType || 'Aadhaar Card'),
      id_proof_number: String(body.idProofNumber || '').trim(),
      id_proof_number_masked: maskIdNumber(body.idProofType, body.idProofNumber),
      adults: Math.max(1, Number(body.adults ?? 1)),
      children: Math.max(0, Number(body.children ?? 0)),
      notes: String(body.notes || '').trim(),
      consent_obtained: body.consentObtained !== false,
      consent_recorded_by: uid,
      created_by: uid,
    }).select().single();
    if (error) throw new Error(error.message);
    return mapCustomer(data, []);
  }

  const custDocSingleMatch = pathname.match(/^\/api\/customers\/([^/]+)\/document$/);
  if (custDocSingleMatch && method === 'GET') {
    const { data: cust } = await supabase.from('customers').select('id_document_path').eq('id', custDocSingleMatch[1]).single();
    if (!cust?.id_document_path) throw new Error('No document found for customer');
    const signedUrl = await getSignedStorageUrl('documents', cust.id_document_path, 120);
    return { signedUrl };
  }

  const custDocsVerifyMatch = pathname.match(/^\/api\/customers\/([^/]+)\/documents\/([^/]+)\/verify$/);
  if (custDocsVerifyMatch && method === 'PATCH') {
    assertOnline();
    const { uid } = await getCurrentStaffContext();
    const { data, error } = await supabase
      .from('customer_documents')
      .update({ verification_status: body.verificationStatus, verified_by: uid, verified_at: new Date().toISOString() })
      .eq('id', custDocsVerifyMatch[2])
      .eq('customer_id', custDocsVerifyMatch[1])
      .select()
      .single();
    if (error) throw new Error(error.message);
    return mapCustomerDocument(data);
  }

  const custDocsFileMatch = pathname.match(/^\/api\/customers\/([^/]+)\/documents\/([^/]+)\/file$/);
  if (custDocsFileMatch && method === 'GET') {
    const { data: doc } = await supabase
      .from('customer_documents')
      .select('storage_bucket, storage_path, mime_type')
      .eq('id', custDocsFileMatch[2])
      .eq('customer_id', custDocsFileMatch[1])
      .single();
    if (!doc?.storage_path) throw new Error('Document file not found');
    const signedUrl = await getSignedStorageUrl(doc.storage_bucket || 'documents', doc.storage_path, 120);
    return { signedUrl, mimeType: doc.mime_type };
  }

  const custDocIdMatch = pathname.match(/^\/api\/customers\/([^/]+)\/documents\/([^/]+)$/);
  if (custDocIdMatch && method === 'DELETE') {
    assertOnline();
    const { uid, profile } = await getCurrentStaffContext();
    const { error } = await supabase
      .from('customer_documents')
      .update({
        is_deleted: true,
        deleted_at: new Date().toISOString(),
        deleted_by: uid,
        deleted_by_name: profile?.full_name || 'Admin',
        deletion_reason: String(body.reason || 'Removed by Administrator'),
      })
      .eq('id', custDocIdMatch[2])
      .eq('customer_id', custDocIdMatch[1]);
    if (error) throw new Error(error.message);
    return { deleted: true };
  }

  const custRevealMatch = pathname.match(/^\/api\/customers\/([^/]+)\/reveal-id$/);
  if (custRevealMatch && method === 'POST') {
    assertOnline();
    const { uid, profile } = await getCurrentStaffContext();
    const { data: c, error } = await supabase
      .from('customers')
      .select('id, id_proof_number, full_name')
      .eq('id', custRevealMatch[1])
      .single();
    if (error) throw new Error(error.message);
    await supabase.from('audit_logs').insert({
      user_id: uid,
      user_name: profile?.full_name || 'Staff',
      user_role: profile?.role || 'STAFF',
      action: 'REVEAL_FULL_ID_NUMBER',
      entity_type: 'Customer',
      entity_id: c.id,
      details: `Viewed full ID proof number for guest ${c.full_name}`,
    });
    return { idProofNumber: c.id_proof_number };
  }

  const custIdMatch = pathname.match(/^\/api\/customers\/([^/]+)$/);
  if (custIdMatch && method === 'GET') {
    const cid = custIdMatch[1];
    const [{ data: c, error }, { data: docs }, { data: bks }] = await Promise.all([
      supabase.from('customers').select('*').eq('id', cid).single(),
      supabase.from('customer_documents').select('*').eq('customer_id', cid).eq('is_deleted', false).order('upload_date', { ascending: false }),
      supabase.from('bookings').select('*').eq('customer_id', cid).order('created_at', { ascending: false }),
    ]);
    if (error) throw new Error(error.message);
    const out = mapCustomer(c, docs || []);
    out.bookings = (bks || []).map((b) => mapBooking(b));
    return out;
  }
  if (custIdMatch && method === 'PUT') {
    assertOnline();
    const { data, error } = await supabase.rpc('update_customer_staff_tx', {
      p_customer_id: custIdMatch[1],
      p_payload: {
        full_name: String(body.fullName || '').trim(),
        mobile: String(body.mobile || '').trim(),
        alternate_mobile: String(body.alternateMobile || '').trim(),
        email: String(body.email || '').trim().toLowerCase(),
        address: String(body.address || '').trim(),
        city: String(body.city || '').trim(),
        state: String(body.state || '').trim(),
        pin_code: String(body.pinCode || '').trim(),
        nationality: String(body.nationality || 'Indian').trim(),
        id_proof_type: String(body.idProofType || 'Aadhaar Card'),
        id_proof_number: String(body.idProofNumber || '').trim(),
        id_proof_number_masked: maskIdNumber(body.idProofType, body.idProofNumber),
        adults: Math.max(1, Number(body.adults ?? 1)),
        children: Math.max(0, Number(body.children ?? 0)),
        notes: String(body.notes || '').trim(),
      },
    });
    if (error) throw new Error(error.message);
    return mapCustomer(data);
  }

  // ---------------- BOOKINGS, WALK-IN, CHECK-IN, CHECK-OUT ----------------
  if (pathname === '/api/bookings' && method === 'GET') {
    const statusesRaw = params.get('status') || '';
    const q = (params.get('q') || '').trim().toLowerCase();
    let query = supabase.from('bookings').select('*, customers(*)').order('created_at', { ascending: false }).limit(250);
    if (statusesRaw) {
      query = query.in('status', statusesRaw.split(',').map((s) => s.trim()).filter(Boolean));
    }
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return (data || [])
      .map((b) => mapBooking(b))
      .filter((b) => !q || `${b.bookingCode} ${b.guestNameSnapshot} ${b.guestMobileSnapshot} ${b.roomNumber} ${b.customerId?.fullName || ''} ${b.customerId?.mobile || ''}`.toLowerCase().includes(q));
  }

  if (pathname === '/api/bookings' && method === 'POST') {
    assertOnline();
    const { data, error } = await supabase.rpc('create_reception_booking_tx', {
      p_payload: {
        booking_type: body.bookingType || 'Reservation',
        customer_id: body.customerId,
        room_id: body.roomId,
        check_in_date: body.checkInDate,
        expected_check_out_date: body.expectedCheckOutDate,
        check_in_time_str: body.checkInTimeStr || '12:00',
        expected_check_out_time_str: body.expectedCheckOutTimeStr || '11:00',
        adults: Number(body.adults || 1),
        children: Number(body.children || 0),
        room_rate_per_night: body.roomRatePerNight,
        discount: Number(body.discount || 0),
        advance_amount: Number(body.advanceAmount || 0),
        payment_method: body.paymentMethod || 'Cash',
        reference_number: body.referenceNumber || '',
        special_instructions: body.specialInstructions || '',
        idempotency_key: body.idempotencyKey || '',
      },
    });
    if (error) throw new Error(error.message);
    return mapBooking(data);
  }

  const bkReviewMatch = pathname.match(/^\/api\/bookings\/([^/]+)\/review$/);
  if (bkReviewMatch && method === 'POST') {
    assertOnline();
    const { data, error } = await supabase.rpc('review_online_booking_tx', {
      p_booking_id: bkReviewMatch[1],
      p_action: body.action,
      p_room_id: body.roomId || null,
      p_reason: body.reason || '',
    });
    if (error) throw new Error(error.message);
    return mapBooking(data);
  }

  const bkCheckInMatch = pathname.match(/^\/api\/bookings\/([^/]+)\/check-in$/);
  if (bkCheckInMatch && method === 'POST') {
    assertOnline();
    const { data, error } = await supabase.rpc('check_in_booking_tx', {
      p_booking_id: bkCheckInMatch[1],
      p_check_in_time_str: body.checkInTimeStr || null,
    });
    if (error) throw new Error(error.message);
    return mapBooking(data);
  }

  const bkCheckOutMatch = pathname.match(/^\/api\/bookings\/([^/]+)\/check-out$/);
  if (bkCheckOutMatch && method === 'POST') {
    assertOnline();
    const { data, error } = await supabase.rpc('check_out_booking_tx', {
      p_booking_id: bkCheckOutMatch[1],
      p_discount: body.discount ?? null,
      p_collect_amount: Number(body.collectAmount || 0),
      p_payment_method: body.paymentMethod || 'Cash',
      p_reference_number: body.referenceNumber || '',
      p_notes: body.paymentNotes || '',
      p_idempotency_key: body.idempotencyKey || '',
    });
    if (error) throw new Error(error.message);
    return {
      booking: mapBooking(data.booking),
      invoice: mapInvoice(data.invoice),
    };
  }

  const bkCancelMatch = pathname.match(/^\/api\/bookings\/([^/]+)\/cancel$/);
  if (bkCancelMatch && method === 'POST') {
    assertOnline();
    const { data: existing } = await supabase.from('bookings').select('status').eq('id', bkCancelMatch[1]).single();
    const action = existing?.status === 'Pending' ? 'reject' : 'approve_cancellation';
    const { data, error } = await supabase.rpc('review_online_booking_tx', {
      p_booking_id: bkCancelMatch[1],
      p_action: action,
      p_room_id: null,
      p_reason: body.reason || 'Cancelled at reception desk',
    });
    if (error) throw new Error(error.message);
    return mapBooking(data);
  }

  const bkScheduleMatch = pathname.match(/^\/api\/bookings\/([^/]+)\/schedule$/);
  if (bkScheduleMatch && ['PATCH', 'PUT'].includes(method)) {
    assertOnline();
    const settings = await fetchHotelSettings();
    const { data: bk } = await supabase.from('bookings').select('*').eq('id', bkScheduleMatch[1]).single();
    const nights = calculateNightsIST(body.checkInDate, body.expectedCheckOutDate);
    const roomCharges = Number(bk.room_rate_per_night) * nights;
    const taxable = Math.max(0, roomCharges + Number(bk.extra_charges_total || 0) - Number(bk.discount || 0));
    const taxAmount = settings.taxEnabled ? Math.round((taxable * settings.taxRatePercent) / 100) : 0;
    const totalAmount = taxable + taxAmount;
    const remainingAmount = Math.max(0, totalAmount - Number(bk.paid_amount || 0));
    const { data: updated, error } = await supabase
      .from('bookings')
      .update({
        check_in_date: istTimestamp(body.checkInDate, body.checkInTimeStr || '12:00'),
        expected_check_out_date: istTimestamp(body.expectedCheckOutDate, body.expectedCheckOutTimeStr || '11:00'),
        check_in_time_str: body.checkInTimeStr || bk.check_in_time_str,
        expected_check_out_time_str: body.expectedCheckOutTimeStr || bk.expected_check_out_time_str,
        nights,
        room_charges: roomCharges,
        tax_amount: taxAmount,
        total_amount: totalAmount,
        remaining_amount: remainingAmount,
      })
      .eq('id', bkScheduleMatch[1])
      .select()
      .single();
    if (error) throw new Error(error.message);
    return mapBooking(updated);
  }

  const bkSvcIdMatch = pathname.match(/^\/api\/bookings\/([^/]+)\/services\/([^/]+)$/);
  if (bkSvcIdMatch && method === 'DELETE') {
    assertOnline();
    const { data, error } = await supabase.rpc('remove_service_charge_tx', {
      p_booking_id: bkSvcIdMatch[1],
      p_service_id: bkSvcIdMatch[2],
    });
    if (error) throw new Error(error.message);
    return mapBooking(data);
  }

  const bkSvcMatch = pathname.match(/^\/api\/bookings\/([^/]+)\/services$/);
  if (bkSvcMatch && method === 'POST') {
    assertOnline();
    const { data, error } = await supabase.rpc('add_service_charge_tx', {
      p_booking_id: bkSvcMatch[1],
      p_category: body.category,
      p_description: body.description,
      p_quantity: Number(body.quantity || 1),
      p_unit_price: Number(body.unitPrice || 0),
      p_idempotency_key: body.idempotencyKey,
    });
    if (error) throw new Error(error.message);
    return { service: mapServiceCharge(data.service), booking: mapBooking(data.booking) };
  }

  const bkChangeRoomMatch = pathname.match(/^\/api\/bookings\/([^/]+)\/change-room$/);
  if (bkChangeRoomMatch && method === 'POST') {
    assertOnline();
    const { data, error } = await supabase.rpc('change_booking_room_tx', {
      p_booking_id: bkChangeRoomMatch[1],
      p_new_room_id: body.roomId,
    });
    if (error) throw new Error(error.message);
    return mapBooking(data);
  }

  const bkIdMatch = pathname.match(/^\/api\/bookings\/([^/]+)$/);
  if (bkIdMatch && method === 'GET') {
    const id = bkIdMatch[1];
    const [{ data: b, error }, { data: svcs }, { data: txns }, { data: hist }] = await Promise.all([
      supabase.from('bookings').select('*, customers(*), rooms(*)').eq('id', id).single(),
      supabase.from('service_charges').select('*').eq('booking_id', id).order('created_at', { ascending: true }),
      supabase.from('transactions').select('*').eq('booking_id', id).order('payment_date', { ascending: false }),
      supabase.from('booking_status_history').select('*').eq('booking_id', id).order('created_at', { ascending: false }),
    ]);
    if (error) throw new Error(error.message);
    const out = mapBooking(b, b.customers ? mapCustomer(b.customers) : null, b.rooms);
    out.services = (svcs || []).map(mapServiceCharge);
    out.transactions = (txns || []).map(mapTransaction);
    out.statusHistory = hist || [];
    return out;
  }

  // ---------------- TRANSACTIONS & REFUNDS ----------------
  if (pathname === '/api/transactions' && method === 'GET') {
    const q = (params.get('q') || '').trim().toLowerCase();
    const methodFilter = params.get('method') || '';
    let query = supabase.from('transactions').select('*').order('payment_date', { ascending: false }).limit(300);
    if (methodFilter) query = query.eq('payment_method', methodFilter);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    const list = (data || [])
      .map(mapTransaction)
      .filter((t) => !q || `${t.transactionCode} ${t.bookingCode} ${t.customerName} ${t.referenceNumber} ${t.roomNumber}`.toLowerCase().includes(q));

    const totalCollected = list.filter((t) => t.status === 'Completed' && t.paymentType !== 'Refund').reduce((s, t) => s + t.amount, 0);
    const totalRefunded = list.filter((t) => t.status === 'Refunded' || t.paymentType === 'Refund').reduce((s, t) => s + t.amount, 0);
    return {
      transactions: list,
      summary: { totalCollected, totalRefunded, netCollected: Math.max(0, totalCollected - totalRefunded), count: list.length },
    };
  }

  if (pathname === '/api/transactions' && method === 'POST') {
    assertOnline();
    const { data, error } = await supabase.rpc('record_payment_tx', {
      p_booking_id: body.bookingId,
      p_amount: Number(body.amount),
      p_payment_type: body.paymentType || 'Partial',
      p_payment_method: body.paymentMethod || 'Cash',
      p_reference_number: body.referenceNumber || '',
      p_notes: body.notes || '',
      p_idempotency_key: body.idempotencyKey || '',
    });
    if (error) throw new Error(error.message);
    return { transaction: mapTransaction(data.transaction), booking: mapBooking(data.booking) };
  }

  const txnRefundMatch = pathname.match(/^\/api\/transactions\/([^/]+)\/refund$/);
  if (txnRefundMatch && method === 'POST') {
    assertOnline();
    const { data, error } = await supabase.rpc('record_refund_tx', {
      p_original_transaction_id: txnRefundMatch[1],
      p_amount: body.amount ?? null,
      p_reason: body.reason || '',
      p_reference_number: body.referenceNumber || '',
    });
    if (error) throw new Error(error.message);
    return { refund: data.refund, transaction: mapTransaction(data.transaction), booking: mapBooking(data.booking) };
  }

  const txnDelMatch = pathname.match(/^\/api\/transactions\/([^/]+)$/);
  if (txnDelMatch && method === 'DELETE') {
    assertOnline();
    const { data, error } = await supabase.rpc('delete_transaction_admin_tx', {
      p_transaction_id: txnDelMatch[1],
    });
    if (error) throw new Error(error.message);
    return data;
  }

  // ---------------- INVOICES ----------------
  if (pathname === '/api/invoices' && method === 'GET') {
    const q = (params.get('q') || '').trim().toLowerCase();
    const { data, error } = await supabase.from('invoices').select('*').order('issued_at', { ascending: false }).limit(250);
    if (error) throw new Error(error.message);
    const rows = data || [];
    const invoiceIds = rows.map((row) => row.id);
    const bookingIds = [...new Set(rows.map((row) => row.booking_id))];
    if (bookingIds.length === 0) return [];

    const [
      { data: creditNotes, error: creditNotesError },
      { data: transactions, error: transactionsError },
      { data: refunds, error: refundsError },
    ] = await Promise.all([
      supabase.from('invoice_credit_notes').select('*').in('invoice_id', invoiceIds),
      supabase.from('transactions').select('booking_id, amount, payment_type, status').in('booking_id', bookingIds),
      supabase.from('refunds').select('booking_id, amount, status').in('booking_id', bookingIds),
    ]);
    if (creditNotesError) throw new Error(creditNotesError.message);
    if (transactionsError) throw new Error(transactionsError.message);
    if (refundsError) throw new Error(refundsError.message);

    const invoicesWithAdjustments = rows.map((row) => {
      const invoiceNotes = (creditNotes || []).filter((note) => note.invoice_id === row.id);
      const paid = (transactions || [])
        .filter((transaction) => transaction.booking_id === row.booking_id
          && transaction.status === 'Completed'
          && transaction.payment_type !== 'Refund')
        .reduce((sum, transaction) => sum + Number(transaction.amount || 0), 0);
      const refunded = (refunds || [])
        .filter((refund) => refund.booking_id === row.booking_id && refund.status === 'Completed')
        .reduce((sum, refund) => sum + Number(refund.amount || 0), 0);
      return {
        ...row,
        credit_notes: invoiceNotes,
        current_net_paid: Math.max(0, paid - refunded),
      };
    });

    return invoicesWithAdjustments
      .map(mapInvoice)
      .filter((i) => !q || `${i.invoiceNumber} ${i.bookingCode} ${i.customerSnapshot?.fullName || ''} ${i.roomNumber}`.toLowerCase().includes(q));
  }

  const invGenMatch = pathname.match(/^\/api\/invoices\/from-booking\/([^/]+)$/);
  if (invGenMatch && method === 'POST') {
    assertOnline();
    const { data, error } = await supabase.rpc('generate_invoice_from_booking_tx', { p_booking_id: invGenMatch[1] });
    if (error) throw new Error(error.message);
    return mapInvoice(data);
  }

  // ---------------- EXPENSES MODULE ----------------
  if (pathname.startsWith('/api/expenses')) {
    return handleExpensesRoutes(pathname, method, params, body);
  }

  // ---------------- REPORTS & CASH REGISTER ----------------
  if (pathname === '/api/reports/cash-register/history') {
    const { data, error } = await supabase.from('cash_registers').select('*').order('date_key', { ascending: false }).limit(60);
    if (error) throw new Error(error.message);
    return (data || []).map((r) => mapCashRegister(r));
  }

  if (pathname === '/api/reports/cash-register' && method === 'GET') {
    const dateKey = params.get('date') || todayIST();
    const startTs = new Date(istTimestamp(dateKey, '00:00')).toISOString();
    const endTs = new Date(istTimestamp(dateKey, '23:59')).toISOString();
    const [{ data: reg }, { data: txns }] = await Promise.all([
      supabase.from('cash_registers').select('*').eq('date_key', dateKey).maybeSingle(),
      supabase.from('transactions').select('*').gte('payment_date', startTs).lte('payment_date', endTs).order('payment_date', { ascending: false }),
    ]);
    let cashExpenses = [];
    if (reg?.id) {
      const { data: exps } = await supabase.from('cash_register_expenses').select('*').eq('cash_register_id', reg.id).order('added_at', { ascending: false });
      cashExpenses = exps || [];
    }
    const mappedTxns = (txns || []).map(mapTransaction);
    const liveCash = mappedTxns.filter((t) => t.status === 'Completed' && t.paymentMethod === 'Cash').reduce((s, t) => s + t.amount, 0);
    const liveUpi = mappedTxns.filter((t) => t.status === 'Completed' && ['UPI', 'Google Pay', 'PhonePe', 'Paytm'].includes(t.paymentMethod)).reduce((s, t) => s + t.amount, 0);
    const liveCard = mappedTxns.filter((t) => t.status === 'Completed' && ['Debit Card', 'Credit Card', 'Razorpay'].includes(t.paymentMethod)).reduce((s, t) => s + t.amount, 0);
    const liveBank = mappedTxns.filter((t) => t.status === 'Completed' && t.paymentMethod === 'Bank Transfer').reduce((s, t) => s + t.amount, 0);
    const liveRef = mappedTxns.filter((t) => t.status === 'Refunded' || t.paymentType === 'Refund').reduce((s, t) => s + t.amount, 0);
    const expSum = cashExpenses.reduce((s, e) => s + Number(e.amount || 0), 0);
    const opening = Number(reg?.opening_cash_balance || 0);

    const register = reg
      ? mapCashRegister({ ...reg, cash_received: liveCash, upi_received: liveUpi, card_received: liveCard, bank_transfer_received: liveBank, refunds: liveRef, total_expenses: expSum, closing_cash_balance: opening + liveCash - liveRef - expSum }, cashExpenses)
      : { dateKey, openingCashBalance: 0, cashReceived: liveCash, upiReceived: liveUpi, cardReceived: liveCard, bankTransferReceived: liveBank, refunds: liveRef, totalExpenses: 0, closingCashBalance: liveCash - liveRef, status: 'Open', expenses: [] };

    return { register, transactions: mappedTxns };
  }

  if (pathname === '/api/reports/cash-register/opening' && method === 'POST') {
    assertOnline();
    const { uid, profile } = await getCurrentStaffContext();
    const dateKey = body.dateKey || todayIST();
    const opening = Number(body.openingCashBalance || 0);
    const { data, error } = await supabase
      .from('cash_registers')
      .upsert({ date_key: dateKey, opening_cash_balance: opening, opened_by: uid, opened_by_name: profile?.full_name || 'Staff' }, { onConflict: 'date_key' })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return mapCashRegister(data);
  }

  if (pathname === '/api/reports/cash-register/expense' && method === 'POST') {
    assertOnline();
    const { uid, profile } = await getCurrentStaffContext();
    const dateKey = body.dateKey || todayIST();
    let { data: reg } = await supabase.from('cash_registers').select('*').eq('date_key', dateKey).maybeSingle();
    if (!reg) {
      const res = await supabase.from('cash_registers').insert({ date_key: dateKey, opened_by: uid, opened_by_name: profile?.full_name || 'Staff' }).select().single();
      reg = res.data;
    }
    const { error } = await supabase.from('cash_register_expenses').insert({
      cash_register_id: reg.id,
      title: String(body.title || '').trim(),
      amount: Number(body.amount || 0),
      notes: String(body.notes || '').trim(),
      added_by: uid,
      added_by_name: profile?.full_name || 'Staff',
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  }

  if (pathname === '/api/reports/cash-register/close' && method === 'POST') {
    assertOnline();
    const { uid, profile } = await getCurrentStaffContext();
    const dateKey = body.dateKey || todayIST();
    const { data, error } = await supabase
      .from('cash_registers')
      .upsert({ date_key: dateKey, status: 'Closed', closed_by: uid, closed_by_name: profile?.full_name || 'Staff', closed_at: new Date().toISOString() }, { onConflict: 'date_key' })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return mapCashRegister(data);
  }

  if (pathname === '/api/reports/reception-register') {
    const range = params.get('range') || 'all';
    const statusFilter = params.get('status') || '';
    const q = (params.get('q') || '').trim().toLowerCase();
    const today = todayIST();
    const yesterday = addDaysIST(-1, today);
    const [{ data: bks }, { data: invs }] = await Promise.all([
      supabase.from('bookings').select('*, customers(*)').order('created_at', { ascending: true }),
      supabase.from('invoices').select('booking_id, invoice_number'),
    ]);
    const invMap = {};
    for (const i of invs || []) invMap[i.booking_id] = i.invoice_number;

    const filtered = (bks || []).filter((b) => {
      if (statusFilter && b.status !== statusFilter) return false;
      const dIso = istDateKey(b.check_in_date);
      if (range === 'today' && dIso !== today) return false;
      if (range === 'yesterday' && dIso !== yesterday) return false;
      if (range === '7d' && dIso < addDaysIST(-7, today)) return false;
      if (range === '30d' && dIso < addDaysIST(-30, today)) return false;
      if (range === 'thisMonth' && !dIso.startsWith(today.slice(0, 7))) return false;
      if (range === 'lastMonth') {
        const dt = new Date();
        dt.setMonth(dt.getMonth() - 1);
        const lm = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
        if (!dIso.startsWith(lm)) return false;
      }
      if (range === 'custom') {
        if (params.get('startDate') && dIso < params.get('startDate')) return false;
        if (params.get('endDate') && dIso > params.get('endDate')) return false;
      }
      const c = b.customers || {};
      if (q && !`${b.booking_code} ${c.full_name || b.guest_name_snapshot} ${c.mobile || b.guest_mobile_snapshot} ${b.room_number}`.toLowerCase().includes(q)) return false;
      return true;
    });

    return filtered.map((b, idx) => {
      const c = b.customers || {};
      return {
        serialNumber: idx + 1,
        bookingId: b.id,
        bookingCode: b.booking_code,
        bookingSource: b.booking_source || 'Reception',
        bookingType: b.booking_type || 'Reservation',
        acType: b.ac_type || 'AC',
        invoiceNumber: invMap[b.id] || '-',
        customerName: c.full_name || b.guest_name_snapshot || 'Guest',
        mobile: c.mobile || b.guest_mobile_snapshot || '-',
        idProofType: c.id_proof_type || '-',
        roomNumber: b.room_number || '-',
        checkInDateStr: istDateKey(b.check_in_date),
        checkInTimeStr: b.check_in_time_str || '-',
        expectedCheckOutStr: istDateKey(b.expected_check_out_date),
        actualCheckOutStr: b.actual_check_out_at ? istDateKey(b.actual_check_out_at) : '-',
        guestsSummary: `${b.adults}A + ${b.children}C`,
        bookingAmount: Number(b.total_amount || 0),
        advancePaid: Number(b.advance_amount || 0),
        paidAmount: Number(b.paid_amount || 0),
        remainingAmount: Number(b.remaining_amount || 0),
        bookingStatus: b.status,
      };
    });
  }

  if (pathname === '/api/reports/summary') {
    const startDate = params.get('startDate') || '';
    const endDate = params.get('endDate') || '';
    const [{ data: bks }, { data: txns }, { data: exps }, { data: logs }] = await Promise.all([
      supabase.from('bookings').select('*'),
      supabase.from('transactions').select('*'),
      supabase.from('expenses').select('*'),
      supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(25),
    ]);

    const inRange = (dt) => {
      if (!dt) return false;
      const d = istDateKey(dt);
      if (startDate && d < startDate) return false;
      if (endDate && d > endDate) return false;
      return true;
    };

    const filteredBks = (bks || []).filter((b) => (!startDate && !endDate) || inRange(b.check_in_date));
    const filteredTxns = (txns || []).filter((t) => (!startDate && !endDate) || inRange(t.payment_date));
    const filteredExps = (exps || []).filter((e) => {
      if (!startDate && !endDate) return true;
      return (!startDate || e.expense_date_iso >= startDate) && (!endDate || e.expense_date_iso <= endDate);
    });

    const totalBilled = filteredBks.filter((b) => !['Cancelled', 'Rejected'].includes(b.status)).reduce((s, b) => s + Number(b.total_amount || 0), 0);
    const totalPending = filteredBks.filter((b) => ['Reserved', 'Approved', 'Checked-In', 'Checked-Out'].includes(b.status)).reduce((s, b) => s + Number(b.remaining_amount || 0), 0);
    const grossCollected = filteredTxns.filter((t) => t.status === 'Completed' && t.payment_type !== 'Refund').reduce((s, t) => s + Number(t.amount || 0), 0);
    const totalRefunds = filteredTxns.filter((t) => t.status === 'Refunded' || t.payment_type === 'Refund').reduce((s, t) => s + Number(t.amount || 0), 0);
    const totalExpenses = filteredExps.reduce((s, e) => s + Number(e.amount || 0), 0);

    const byMethod = {};
    for (const t of filteredTxns) {
      if (t.status === 'Completed' && t.payment_type !== 'Refund') {
        byMethod[t.payment_method] = (byMethod[t.payment_method] || 0) + Number(t.amount || 0);
      }
    }
    const catMap = {};
    for (const b of filteredBks) {
      const key = `Standard ${b.ac_type || 'AC'} Room`;
      if (!catMap[key]) catMap[key] = { category: key, bookings: 0, nights: 0, revenue: 0 };
      catMap[key].bookings += 1;
      catMap[key].nights += Number(b.nights || 1);
      catMap[key].revenue += Number(b.total_amount || 0);
    }

    return {
      totals: {
        totalBilled,
        bookingsCount: filteredBks.length,
        totalNights: filteredBks.reduce((s, b) => s + Number(b.nights || 0), 0),
        grossCollected,
        totalRefunds,
        totalExpenses,
        netRevenue: grossCollected - totalRefunds - totalExpenses,
        totalPending,
      },
      methodBreakdown: Object.entries(byMethod).map(([m, amount]) => ({ method: m, amount })),
      roomCategoryStats: Object.values(catMap),
      recentLogs: (logs || []).map((l) => ({
        _id: l.id,
        action: l.action,
        details: l.details,
        userName: l.user_name,
        userRole: l.user_role,
        createdAt: l.created_at,
      })),
    };
  }

  // ---------------- BACKUPS ----------------
  if (pathname === '/api/backups' && method === 'GET') {
    const [{ data: hist }, settings] = await Promise.all([
      supabase.from('backup_records').select('*').order('created_at', { ascending: false }).limit(50),
      fetchHotelSettings(),
    ]);
    const list = (hist || []).map(mapBackupRecord);
    const latestSuccess = list.find((b) => b.status === 'Success');
    return {
      lastSuccessfulBackup: latestSuccess?.createdAt || settings.lastBackupAt,
      nextScheduledBackup: settings.autoBackupEnabled && latestSuccess?.createdAt
        ? new Date(new Date(latestSuccess.createdAt).getTime() + (settings.backupIntervalHours || 24) * 3600000).toISOString()
        : null,
      latestBackupSizeBytes: latestSuccess?.sizeBytes || 0,
      totalSizeBytes: list.reduce((s, b) => s + b.sizeBytes, 0),
      latestStatus: settings.lastBackupStatus || 'Supabase Managed PITR + JSON Snapshot',
      primaryLocation: `Supabase PostgreSQL (${supabaseUrl})`,
      secondaryLocation: 'Admin JSON Snapshot Export Download',
      history: list,
    };
  }

  if (pathname === '/api/backups' && method === 'POST') {
    assertOnline();
    const { uid, profile } = await getCurrentStaffContext();
    const [
      { data: hs }, { data: rms }, { data: rts }, { data: custs }, { data: docs },
      { data: bks }, { data: svcs }, { data: txns }, { data: invs },
      { data: exps }, { data: recExps }, { data: regs }, { data: hk },
    ] = await Promise.all([
      supabase.from('hotel_settings').select('*'),
      supabase.from('rooms').select('*'),
      supabase.from('room_types').select('*'),
      supabase.from('customers').select('*'),
      supabase.from('customer_documents').select('*'),
      supabase.from('bookings').select('*'),
      supabase.from('service_charges').select('*'),
      supabase.from('transactions').select('*'),
      supabase.from('invoices').select('*'),
      supabase.from('expenses').select('*'),
      supabase.from('recurring_expenses').select('*'),
      supabase.from('cash_registers').select('*'),
      supabase.from('housekeeping_tasks').select('*'),
    ]);

    const snapshot = {
      exportedAt: new Date().toISOString(),
      source: 'Supabase PostgreSQL',
      hotelSettings: hs || [],
      roomTypes: rts || [],
      rooms: rms || [],
      customers: custs || [],
      customerDocuments: docs || [],
      bookings: bks || [],
      serviceCharges: svcs || [],
      transactions: txns || [],
      invoices: invs || [],
      expenses: exps || [],
      recurringExpenses: recExps || [],
      cashRegisters: regs || [],
      housekeepingTasks: hk || [],
    };
    const jsonText = JSON.stringify(snapshot, null, 2);
    const bytes = new Blob([jsonText]).size;
    const code = dailyCode('BKP');
    const fileName = `${code}-supabase-snapshot.json`;
    const counts = {
      rooms: (rms || []).length,
      customers: (custs || []).length,
      bookings: (bks || []).length,
      transactions: (txns || []).length,
      customerDocuments: (docs || []).length,
      expenses: (exps || []).length,
    };

    const { data: rec, error } = await supabase.from('backup_records').insert({
      backup_code: code,
      trigger_type: 'manual',
      status: 'Success',
      file_name: fileName,
      storage_path: 'supabase-postgresql',
      size_bytes: bytes,
      counts,
      created_by: uid,
      created_by_name: profile?.full_name || 'Admin',
    }).select().single();
    if (error) throw new Error(error.message);

    await supabase.from('hotel_settings').update({ last_backup_at: new Date().toISOString(), last_backup_status: 'Success' }).eq('singleton_key', true);
    const mapped = mapBackupRecord(rec);
    mapped._snapshotJson = jsonText;
    return mapped;
  }

  const bkpDelMatch = pathname.match(/^\/api\/backups\/([^/]+)$/);
  if (bkpDelMatch && method === 'DELETE') {
    assertOnline();
    const { error } = await supabase.from('backup_records').delete().eq('id', bkpDelMatch[1]);
    if (error) throw new Error(error.message);
    return { deleted: true };
  }

  // ---------------- WEBSITE CMS ----------------
  if (pathname === '/api/cms' && method === 'GET') {
    const [{ data: facilities }, { data: gallery }, { data: reviews }] = await Promise.all([
      supabase.from('hotel_facilities').select('*').order('display_order', { ascending: true }),
      supabase.from('hotel_gallery').select('*').order('display_order', { ascending: true }),
      supabase.from('hotel_reviews').select('*').order('created_at', { ascending: false }),
    ]);
    return { facilities: facilities || [], gallery: gallery || [], reviews: reviews || [] };
  }

  throw new Error(`Unsupported endpoint in Supabase adapter: ${method} ${pathname}`);
}

export async function supabaseUploadDocuments(url, formData, { method = 'POST', onProgress = null } = {}) {
  assertOnline();
  const { pathname } = parseUrlParts(url);
  const { uid, profile } = await getCurrentStaffContext();

  const addMatch = pathname.match(/^\/api\/customers\/([^/]+)\/documents$/);
  const replaceMatch = pathname.match(/^\/api\/customers\/([^/]+)\/documents\/([^/]+)$/);

  const customerId = addMatch?.[1] || replaceMatch?.[1];
  if (!customerId) throw new Error('Invalid customer document upload path.');

  const docType = String(formData.get('documentType') || 'Aadhaar Card');
  const aadhaarMaskStatus = String(formData.get('aadhaarMaskStatus') || 'Not Applicable');
  const files = replaceMatch
    ? [formData.get('document')].filter(Boolean)
    : formData.getAll('documents').filter(Boolean);

  if (files.length === 0) throw new Error('Please choose a valid document file.');

  const uploadedDocs = [];
  for (let idx = 0; idx < files.length; idx += 1) {
    const file = files[idx];
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const code = dailyCode('DOC') + (files.length > 1 ? `-${idx + 1}` : '');
    const storagePath = `${customerId}/${code}-${safeName}`;
    if (onProgress) onProgress(Math.round(((idx + 0.3) / files.length) * 100));

    const { error: upErr } = await supabase.storage.from('documents').upload(storagePath, file, {
      upsert: true,
      contentType: file.type || undefined,
    });
    if (upErr) throw new Error(upErr.message);

    const ext = (file.name.split('.').pop() || '').toUpperCase();
    if (replaceMatch && idx === 0) {
      const { data: updated, error: dbErr } = await supabase
        .from('customer_documents')
        .update({
          document_type: docType,
          aadhaar_mask_status: aadhaarMaskStatus,
          storage_bucket: 'documents',
          storage_path: storagePath,
          original_name: file.name,
          file_format: ext,
          mime_type: file.type || '',
          size_bytes: file.size || 0,
          upload_date: new Date().toISOString(),
          uploaded_by: uid,
          uploaded_by_name: profile?.full_name || 'Staff',
          verification_status: 'Pending',
        })
        .eq('id', replaceMatch[2])
        .eq('customer_id', customerId)
        .select()
        .single();
      if (dbErr) throw new Error(dbErr.message);
      uploadedDocs.push(mapCustomerDocument(updated));
    } else {
      const { data: inserted, error: dbErr } = await supabase
        .from('customer_documents')
        .insert({
          document_code: code,
          customer_id: customerId,
          document_type: docType,
          aadhaar_mask_status: aadhaarMaskStatus,
          storage_bucket: 'documents',
          storage_path: storagePath,
          original_name: file.name,
          file_format: ext,
          mime_type: file.type || '',
          size_bytes: file.size || 0,
          uploaded_by: uid,
          uploaded_by_name: profile?.full_name || 'Staff',
          verification_status: 'Pending',
        })
        .select()
        .single();
      if (dbErr) throw new Error(dbErr.message);
      uploadedDocs.push(mapCustomerDocument(inserted));
    }

    if (idx === files.length - 1) {
      const { error: customerUpdateError } = await supabase.rpc('update_customer_staff_tx', {
        p_customer_id: customerId,
        p_payload: {
          id_document_path: storagePath,
          id_document_original_name: file.name,
          id_document_mime_type: file.type || '',
          id_proof_type: docType,
        },
      });
      if (customerUpdateError) throw new Error(customerUpdateError.message);
    }

    if (onProgress) onProgress(Math.round(((idx + 1) / files.length) * 100));
  }

  return { documents: uploadedDocs };
}
