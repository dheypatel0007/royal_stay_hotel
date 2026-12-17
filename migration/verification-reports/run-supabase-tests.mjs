import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');

const { createClient } = await import(
  pathToFileURL(path.join(ROOT, 'client', 'node_modules', '@supabase', 'supabase-js', 'dist', 'index.mjs')).href
);

function loadEnvLocal(filePath) {
  const out = {};
  if (!fs.existsSync(filePath)) return out;
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq > 0) out[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return out;
}

const env = {
  ...loadEnvLocal(path.join(ROOT, 'client', '.env.development.local')),
  ...process.env,
};

const SUPABASE_URL = env.VITE_SUPABASE_URL || env.SUPABASE_URL;
const SUPABASE_KEY = env.VITE_SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY;

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error('Missing development VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY');
  process.exit(1);
}

const projectRef = new URL(SUPABASE_URL).hostname.split('.')[0];
if (projectRef === 'xsidjoaswwawbckiydjj') {
  console.error('Refusing to run Supabase integration tests against the production project.');
  process.exit(1);
}
if (!env.SUPABASE_TEST_PROJECT_REF || env.SUPABASE_TEST_PROJECT_REF !== projectRef) {
  console.error('Set SUPABASE_TEST_PROJECT_REF to the confirmed development project reference.');
  process.exit(1);
}

const anonClient = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const results = [];
async function runCase(name, fn) {
  try {
    const detail = await fn();
    results.push({ name, passed: true, detail });
  } catch (err) {
    results.push({ name, passed: false, error: err.message });
  }
}

function todayIST() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function addDays(baseIso, days) {
  const [y, m, d] = baseIso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

await runCase('Anon can read public_hotel_info', async () => {
  const { data, error } = await anonClient.from('public_hotel_info').select('hotel_name, ac_room_price, non_ac_room_price').limit(1).single();
  if (error) throw error;
  return data;
});

await runCase('Anon can read active room_types (Non-AC 1600 / AC 2400)', async () => {
  const { data, error } = await anonClient.from('room_types').select('code, ac_type, base_price_per_night').order('base_price_per_night');
  if (error) throw error;
  if (!data || data.length !== 2) throw new Error(`Expected 2 room_types, got ${data?.length}`);
  return data;
});

for (const pubTable of ['hotel_facilities', 'hotel_gallery', 'hotel_reviews', 'room_images']) {
  await runCase(`Anon can read public CMS table: ${pubTable}`, async () => {
    const { data, error } = await anonClient.from(pubTable).select('id').limit(5);
    if (error) throw error;
    return { count: (data || []).length };
  });
}

for (const privTable of [
  'staff_profiles',
  'hotel_settings',
  'customers',
  'customer_documents',
  'bookings',
  'transactions',
  'expenses',
  'audit_logs',
  'backup_records',
  'id_migration_map',
]) {
  await runCase(`Anon cannot read private rows: ${privTable}`, async () => {
    const { data, error } = await anonClient.from(privTable).select('*').limit(5);
    if (error) {
      if (error.code === '42501') return `Access denied as expected (${error.code})`;
      throw error;
    }
    if (Array.isArray(data) && data.length === 0) return 'No rows visible; table may be empty or RLS-filtered';
    throw new Error(`SECURITY VIOLATION: Anon read ${data.length} row(s) from ${privTable}`);
  });
}

await runCase('Public RPC get_available_room_options returns live counts', async () => {
  const ci = todayIST();
  const co = addDays(ci, 1);
  const { data, error } = await anonClient.rpc('get_available_room_options', {
    p_check_in: ci,
    p_check_out: co,
    p_adults: 2,
    p_children: 0,
  });
  if (error) throw error;
  if (!Array.isArray(data) || data.length !== 2) throw new Error('Expected 2 room options');
  return data.map((d) => ({ code: d.code, available: d.available_count, total: d.estimated_total }));
});

await runCase('Public RPC get_available_room_options rejects invalid dates', async () => {
  const ci = todayIST();
  const { error } = await anonClient.rpc('get_available_room_options', {
    p_check_in: ci,
    p_check_out: ci,
    p_adults: 1,
    p_children: 0,
  });
  if (!error || !/check-out date must be after check-in date/i.test(error.message)) {
    throw new Error(`Expected the RPC to reject the invalid date range, got: ${error?.message || 'no error'}`);
  }
  return `Rejected as expected: ${error.message}`;
});

await runCase('Public booking RPC rejects a past stay before writing', async () => {
  const { error } = await anonClient.rpc('submit_online_booking_request', {
    p_payload: {
      check_in_date: addDays(todayIST(), -1),
      check_out_date: todayIST(),
      room_type_id: '00000000-0000-0000-0000-000000000000',
      rooms_requested: 1,
      adults: 1,
      children: 0,
      full_name: 'Read Only Validation Fixture',
      mobile: '9999999999',
    },
  });
  if (!error || !/cannot be in the past/i.test(error.message)) {
    throw new Error(`Expected past-date validation to reject the request before persistence, got: ${error?.message || 'no error'}`);
  }
  return `Rejected before persistence: ${error.message}`;
});

await runCase('Public RPC track_booking_secure rejects bogus lookup', async () => {
  const { error } = await anonClient.rpc('track_booking_secure', {
    p_booking_code: 'BK-99999999-9999',
    p_contact: '0000000000',
  });
  if (!error || !/no booking matches that reference and contact information/i.test(error.message)) {
    throw new Error(`Expected the tracking RPC to reject the bogus lookup, got: ${error?.message || 'no error'}`);
  }
  return `Rejected as expected: ${error.message}`;
});

await runCase('Public cannot call staff RPC create_reception_booking_tx', async () => {
  const { error } = await anonClient.rpc('create_reception_booking_tx', { p_payload: {} });
  if (!error) throw new Error('SECURITY VIOLATION: Anon called staff RPC');
  if (error.code !== '42501' && !/permission denied|unauthorized/i.test(error.message)) {
    throw new Error(`Could not verify staff RPC authorization, got: ${error.message}`);
  }
  return `Denied as expected: ${error.message}`;
});

// Optional authenticated full concurrency + online-to-reception workflow test when service role key is provided
const SERVICE_KEY = env.SUPABASE_SERVICE_ROLE_KEY || '';
const mutationTestsAllowed =
  env.ALLOW_SUPABASE_MUTATION_TESTS === '1' &&
  env.SUPABASE_TEST_PROJECT_REF === projectRef &&
  projectRef !== 'xsidjoaswwawbckiydjj';

if (SERVICE_KEY && mutationTestsAllowed) {
  const adminClient = createClient(SUPABASE_URL, SERVICE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  await runCase('Concurrent room assignment exclusion prevents double booking of same room', async () => {
    const ci = addDays(todayIST(), 10);
    const co = addDays(todayIST(), 12);
    const { data: room } = await adminClient.from('rooms').select('id, room_type_id, room_number').eq('room_number', '103').single();
    const { data: cust } = await adminClient.from('customers').insert({
      customer_code: `CUST-TST-${Date.now()}`,
      full_name: 'Temp Concurrency Verification Guest',
      mobile: '9999988888',
      id_proof_type: 'Masked Aadhaar',
      id_proof_number: 'XXXX-XXXX-9999',
      id_proof_number_masked: 'XXXX-XXXX-9999',
    }).select().single();

    try {
      const insertBooking = (suffix) =>
        adminClient.from('bookings').insert({
          booking_code: `BK-TST-${Date.now()}-${suffix}`,
          booking_source: 'Reception',
          booking_type: 'Reservation',
          customer_id: cust.id,
          room_type_id: room.room_type_id,
          room_id: room.id,
          room_number: room.room_number,
          ac_type: 'AC',
          check_in_date: `${ci}T12:00:00+05:30`,
          expected_check_out_date: `${co}T11:00:00+05:30`,
          nights: 2,
          room_rate_per_night: 2400,
          room_charges: 4800,
          total_amount: 4800,
          remaining_amount: 4800,
          status: 'Reserved',
        });

      const [r1, r2] = await Promise.all([insertBooking('A'), insertBooking('B')]);
      const successes = [r1, r2].filter((r) => !r.error);
      const failures = [r1, r2].filter((r) => r.error);
      if (successes.length !== 1 || failures.length !== 1) {
        throw new Error(`Expected exactly 1 success & 1 GiST conflict, got ${successes.length} success, ${failures.length} fail`);
      }
      return `1 committed, 1 rejected atomically: ${failures[0].error.message}`;
    } finally {
      await adminClient.from('bookings').delete().eq('customer_id', cust.id);
      await adminClient.from('customers').delete().eq('id', cust.id);
    }
  });
} else if (SERVICE_KEY) {
  console.log('Skipped mutation-based concurrency fixture: set explicit test-project opt-in; production projects are blocked.');
}

const failed = results.filter((r) => !r.passed);
console.log(JSON.stringify({ total: results.length, passed: results.length - failed.length, failed: failed.length, results }, null, 2));
if (failed.length > 0) process.exit(1);
