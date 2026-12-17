import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const EMAIL_PROVIDER_API_KEY = Deno.env.get('EMAIL_PROVIDER_API_KEY') ?? '';
const EMAIL_FROM = Deno.env.get('EMAIL_FROM') ?? 'Royal Stay Hotel <no-reply@royalstayhotel.com>';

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

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (req.method !== 'POST') return jsonResponse(req, 405, { message: 'Method not allowed' });

  const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!jwt) return jsonResponse(req, 401, { message: 'Authentication required' });

  const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userRes } = await supabaseAdmin.auth.getUser(jwt);
  if (!userRes?.user) return jsonResponse(req, 401, { message: 'Invalid session' });

  const { data: staff } = await supabaseAdmin
    .from('staff_profiles')
    .select('id, role, is_active')
    .eq('id', userRes.user.id)
    .maybeSingle();

  if (!staff?.is_active || !['SUPER_ADMIN', 'ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'].includes(staff.role)) {
    return jsonResponse(req, 403, { message: 'Only authorized hotel staff can trigger external notifications' });
  }

  try {
    const body = await req.json();
    const to = String(body?.to || '').trim();
    const subject = String(body?.subject || '').trim();
    const text = String(body?.text || '').trim();

    if (!EMAIL_PROVIDER_API_KEY) {
      return jsonResponse(req, 200, {
        configured: false,
        sent: false,
        message: 'External email provider API key is not configured. In-app Realtime notifications remain active.',
      });
    }

    if (!to || !subject || !text) {
      return jsonResponse(req, 400, { message: 'Recipient email, subject, and message body are required' });
    }

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${EMAIL_PROVIDER_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from: EMAIL_FROM, to: [to], subject, text }),
    });
    const out = await res.json();
    if (!res.ok) {
      return jsonResponse(req, 502, { configured: true, sent: false, message: out?.message || 'Email delivery failed' });
    }
    return jsonResponse(req, 200, { configured: true, sent: true, id: out.id });
  } catch (err) {
    console.error('[send-notification error]', err);
    return jsonResponse(req, 500, { message: 'Notification error' });
  }
});
