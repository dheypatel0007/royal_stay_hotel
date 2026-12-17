import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

const ALLOWED_ORIGIN_PATTERNS = [
  /^https:\/\/royal-stay-hotel[a-z0-9-]*\.vercel\.app$/i,
  /^http:\/\/localhost:\d+$/i,
  /^http:\/\/127\.0\.0\.1:\d+$/i,
];

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') || '';
  const extra = (Deno.env.get('ALLOWED_ORIGINS') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const allowed =
    extra.includes(origin) || ALLOWED_ORIGIN_PATTERNS.some((rx) => rx.test(origin));
  return {
    'Access-Control-Allow-Origin': allowed ? origin : 'https://royal-stay-hotel-self.vercel.app',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}

function jsonResponse(req: Request, status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
  });
}

const BUCKET_ALLOWED_ROLES: Record<string, string[]> = {
  'documents': ['SUPER_ADMIN', 'ADMIN', 'RECEPTIONIST'],
  'expense-receipts': ['SUPER_ADMIN', 'ADMIN', 'ACCOUNTANT'],
  'invoices': ['SUPER_ADMIN', 'ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'],
};

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (req.method !== 'POST') return jsonResponse(req, 405, { message: 'Method not allowed' });

  const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!jwt) return jsonResponse(req, 401, { message: 'Authentication required' });

  const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userRes, error: userErr } = await supabaseAdmin.auth.getUser(jwt);
  if (userErr || !userRes?.user) return jsonResponse(req, 401, { message: 'Invalid session' });

  try {
    const body = await req.json();
    const bucket = String(body?.bucket || '').trim();
    const objectPath = String(body?.path || '').trim().replace(/^\/+/, '');
    const expiresIn = Math.min(300, Math.max(30, Number(body?.expiresIn || 120)));

    if (!BUCKET_ALLOWED_ROLES[bucket] || !objectPath) {
      return jsonResponse(req, 400, { message: 'Invalid storage bucket or path' });
    }

    const { data: staff } = await supabaseAdmin
      .from('staff_profiles')
      .select('id, full_name, role, is_active')
      .eq('id', userRes.user.id)
      .maybeSingle();

    let authorized = Boolean(staff?.is_active && BUCKET_ALLOWED_ROLES[bucket].includes(staff.role));

    if (!authorized && bucket === 'invoices') {
      const { data: inv } = await supabaseAdmin
        .from('invoices')
        .select('booking_id, bookings!inner(auth_user_id)')
        .eq('pdf_storage_path', objectPath)
        .maybeSingle();
      if (inv && (inv.bookings as { auth_user_id?: string })?.auth_user_id === userRes.user.id) {
        authorized = true;
      }
    }

    if (!authorized) {
      return jsonResponse(req, 403, { message: 'Unauthorized storage access' });
    }

    const { data, error } = await supabaseAdmin.storage
      .from(bucket)
      .createSignedUrl(objectPath, expiresIn);

    if (error || !data?.signedUrl) {
      return jsonResponse(req, 404, { message: error?.message || 'File not found' });
    }

    if (bucket === 'documents' && staff) {
      await supabaseAdmin.from('audit_logs').insert({
        user_id: staff.id,
        user_name: staff.full_name,
        user_role: staff.role,
        action: 'VIEW_ID_DOCUMENT',
        entity_type: 'CustomerDocument',
        entity_id: objectPath,
        details: `Generated signed view URL for ${objectPath}`,
      });
    }

    return jsonResponse(req, 200, { signedUrl: data.signedUrl, expiresIn });
  } catch (err) {
    console.error('[signed-storage-url error]', err);
    return jsonResponse(req, 500, { message: 'Failed to sign storage URL' });
  }
});
