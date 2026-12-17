import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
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

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders(req) });
  }
  if (req.method !== 'POST') {
    return jsonResponse(req, 405, { message: 'Method not allowed' });
  }

  const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const supabasePublic = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const body = await req.json();
    const action = String(body?.action || 'login').trim();
    const identifier = String(body?.identifier || body?.username || '').trim().toLowerCase();

    if (action === 'forgot_password') {
      if (!identifier) {
        return jsonResponse(req, 400, { message: 'Please enter your registered username or email.' });
      }
      const isEmail = identifier.includes('@');
      const forgotQuery = supabaseAdmin
        .from('staff_profiles')
        .select('id, username, email, is_active');
      const { data: staff, error: forgotLookupErr } = await (isEmail
        ? forgotQuery.eq('email', identifier)
        : forgotQuery.eq('username', identifier)).maybeSingle();
      if (forgotLookupErr) {
        console.error('[staff-login forgot_password lookup error]', forgotLookupErr);
        return jsonResponse(req, 500, { message: 'Authentication profile lookup failed on server.' });
      }

      if (staff?.id && staff.is_active) {
        const { data: authData } = await supabaseAdmin.auth.admin.getUserById(staff.id);
        const targetEmail = authData?.user?.email || staff.email || '';
        if (targetEmail && !targetEmail.endsWith('.local')) {
          const redirectTo = typeof body?.redirectTo === 'string' && body.redirectTo.startsWith('http')
            ? body.redirectTo
            : undefined;
          await supabasePublic.auth.resetPasswordForEmail(targetEmail, redirectTo ? { redirectTo } : undefined);
        }
        await supabaseAdmin.from('audit_logs').insert({
          user_id: staff.id,
          user_name: staff.username,
          user_role: 'STAFF',
          action: 'FORGOT_PASSWORD_REQUEST',
          entity_type: 'Staff',
          entity_id: staff.id,
          details: `Password reset requested for ${staff.username}`,
        });
      }

      return jsonResponse(req, 200, {
        message: 'If an email address is registered for that account, password reset instructions have been sent. Contact your Hotel Administrator if no recovery email is configured.',
      });
    }

    const password = String(body?.password || '');
    if (!identifier || !password) {
      return jsonResponse(req, 400, { message: 'Username/email and password are required.' });
    }

    const isEmail = identifier.includes('@');
    const query = supabaseAdmin.from('staff_profiles').select('*');
    const { data: staff, error: staffLookupErr } = await (isEmail ? query.eq('email', identifier) : query.eq('username', identifier)).maybeSingle();

    if (staffLookupErr) {
      console.error('[staff-login lookup error]', staffLookupErr);
      return jsonResponse(req, 500, { message: 'Authentication profile lookup failed on server.' });
    }

    if (!staff) {
      await supabaseAdmin.from('audit_logs').insert({
        user_name: 'Anonymous',
        user_role: 'PUBLIC',
        action: 'AUTH_LOGIN_FAILED',
        entity_type: 'Staff',
        details: `Failed login attempt for "${identifier}"`,
      });
      return jsonResponse(req, 401, { message: 'Invalid username or password.' });
    }

    if (staff.lock_until && new Date(staff.lock_until).getTime() > Date.now()) {
      return jsonResponse(req, 429, {
        message: 'Too many failed login attempts. Account temporarily locked for 15 minutes.',
      });
    }

    if (!staff.is_active) {
      return jsonResponse(req, 401, { message: 'Invalid username or password.' });
    }

    const { data: authUserRes, error: getUserErr } = await supabaseAdmin.auth.admin.getUserById(staff.id);
    if (getUserErr || !authUserRes?.user?.email) {
      return jsonResponse(req, 401, { message: 'Invalid username or password.' });
    }

    const { data: signInData, error: signInErr } = await supabasePublic.auth.signInWithPassword({
      email: authUserRes.user.email,
      password,
    });

    if (signInErr || !signInData?.session) {
      const nextAttempts = Number(staff.failed_login_attempts || 0) + 1;
      const lockUntil = nextAttempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null;
      await supabaseAdmin
        .from('staff_profiles')
        .update({ failed_login_attempts: nextAttempts, lock_until: lockUntil })
        .eq('id', staff.id);

      await supabaseAdmin.from('audit_logs').insert({
        user_id: staff.id,
        user_name: staff.full_name,
        user_role: staff.role,
        action: 'AUTH_LOGIN_FAILED',
        entity_type: 'Staff',
        entity_id: staff.id,
        details: `Invalid password attempt #${nextAttempts} for ${staff.username}`,
      });

      if (nextAttempts >= 5) {
        return jsonResponse(req, 429, {
          message: 'Too many failed login attempts. Account temporarily locked for 15 minutes.',
        });
      }
      return jsonResponse(req, 401, { message: 'Invalid username or password.' });
    }

    await supabaseAdmin
      .from('staff_profiles')
      .update({
        failed_login_attempts: 0,
        lock_until: null,
        last_login_at: new Date().toISOString(),
      })
      .eq('id', staff.id);

    await supabaseAdmin.from('audit_logs').insert({
      user_id: staff.id,
      user_name: staff.full_name,
      user_role: staff.role,
      action: 'STAFF_LOGIN',
      entity_type: 'Staff',
      entity_id: staff.id,
      details: `${staff.full_name} (${staff.role}) signed in via Supabase Auth`,
    });

    return jsonResponse(req, 200, {
      session: {
        access_token: signInData.session.access_token,
        refresh_token: signInData.session.refresh_token,
      },
      profile: {
        id: staff.id,
        username: staff.username,
        full_name: staff.full_name,
        email: staff.email || authUserRes.user.email,
        phone: staff.phone,
        role: staff.role,
        role_title: staff.role_title || staff.role,
        is_active: staff.is_active,
        must_change_password: staff.must_change_password,
      },
    });
  } catch (err) {
    console.error('[staff-login error]', err);
    return jsonResponse(req, 500, { message: 'Authentication service error' });
  }
});
