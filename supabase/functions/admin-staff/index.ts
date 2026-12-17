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

function validateStrongPassword(pw: string): string {
  if (pw.length < 8 || pw.length > 128) return 'Password must be 8-128 characters long.';
  if (!/[A-Z]/.test(pw) || !/[a-z]/.test(pw) || !/[0-9]/.test(pw) || !/[^A-Za-z0-9]/.test(pw)) {
    return 'Password must include uppercase, lowercase, a digit, and a special character.';
  }
  return '';
}

const VALID_ROLES = new Set(['SUPER_ADMIN', 'ADMIN', 'RECEPTIONIST', 'ACCOUNTANT', 'HOUSEKEEPING']);

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (req.method !== 'POST') return jsonResponse(req, 405, { message: 'Method not allowed' });

  const authHeader = req.headers.get('authorization') || '';
  const jwt = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!jwt) return jsonResponse(req, 401, { message: 'Authentication required' });

  const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: callerAuth, error: authErr } = await supabaseAdmin.auth.getUser(jwt);
  if (authErr || !callerAuth?.user) {
    return jsonResponse(req, 401, { message: 'Invalid or expired session' });
  }

  const { data: callerProfile } = await supabaseAdmin
    .from('staff_profiles')
    .select('*')
    .eq('id', callerAuth.user.id)
    .maybeSingle();

  if (!callerProfile || !callerProfile.is_active || !['ADMIN', 'SUPER_ADMIN'].includes(callerProfile.role)) {
    return jsonResponse(req, 403, { message: 'Only authorized Administrators can manage staff accounts' });
  }

  try {
    const body = await req.json();
    const action = String(body?.action || '').trim();

    if (action === 'list') {
      const { data, error } = await supabaseAdmin
        .from('staff_profiles')
        .select('id, username, full_name, email, phone, role, role_title, is_active, must_change_password, last_login_at, lock_until, failed_login_attempts, created_at')
        .order('created_at', { ascending: true });
      if (error) throw error;
      return jsonResponse(req, 200, { staff: data || [] });
    }

    if (action === 'create') {
      const username = String(body?.username || '').trim().toLowerCase();
      const fullName = String(body?.fullName || body?.full_name || '').trim();
      const emailInput = String(body?.email || '').trim().toLowerCase();
      const phone = String(body?.phone || '').trim();
      const role = String(body?.role || '').trim().toUpperCase();
      const roleTitle = String(body?.roleTitle || body?.role_title || role).trim();
      const password = String(body?.password || '');

      if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
        return jsonResponse(req, 400, { message: 'Username must be 3-32 lowercase letters, numbers, dots, underscores, or hyphens.' });
      }
      if (!fullName || fullName.length < 2) {
        return jsonResponse(req, 400, { message: 'Full name is required.' });
      }
      if (!VALID_ROLES.has(role)) {
        return jsonResponse(req, 400, { message: 'Invalid staff role.' });
      }
      if (role === 'SUPER_ADMIN' && callerProfile.role !== 'SUPER_ADMIN') {
        return jsonResponse(req, 403, { message: 'Only Super Admin can create a Super Admin account.' });
      }

      const pwErr = validateStrongPassword(password);
      if (pwErr) return jsonResponse(req, 400, { message: pwErr });

      const authEmail = emailInput || `${username}@staff.royalstayhotel.local`;

      const { data: createdAuth, error: createAuthErr } = await supabaseAdmin.auth.admin.createUser({
        email: authEmail,
        password,
        email_confirm: true,
        app_metadata: { role },
        user_metadata: { full_name: fullName, username },
      });

      if (createAuthErr || !createdAuth?.user) {
        return jsonResponse(req, 400, { message: createAuthErr?.message || 'Failed to create staff auth user' });
      }

      const { data: profile, error: profErr } = await supabaseAdmin
        .from('staff_profiles')
        .insert({
          id: createdAuth.user.id,
          username,
          full_name: fullName,
          email: emailInput || null,
          phone,
          role,
          role_title: roleTitle,
          is_active: true,
          must_change_password: Boolean(body?.mustChangePassword ?? true),
        })
        .select()
        .single();

      if (profErr) {
        await supabaseAdmin.auth.admin.deleteUser(createdAuth.user.id);
        return jsonResponse(req, 400, { message: profErr.message });
      }

      await supabaseAdmin.from('audit_logs').insert({
        user_id: callerProfile.id,
        user_name: callerProfile.full_name,
        user_role: callerProfile.role,
        action: 'CREATE_STAFF',
        entity_type: 'Staff',
        entity_id: profile.id,
        details: `Created staff ${username} (${role})`,
      });

      return jsonResponse(req, 201, { staff: profile });
    }

    if (action === 'update') {
      const targetId = String(body?.id || '').trim();
      if (!targetId) return jsonResponse(req, 400, { message: 'Staff ID is required.' });

      const { data: target } = await supabaseAdmin.from('staff_profiles').select('*').eq('id', targetId).maybeSingle();
      if (!target) return jsonResponse(req, 404, { message: 'Staff member not found.' });

      if (target.id === callerProfile.id && body?.isActive === false) {
        return jsonResponse(req, 400, { message: 'You cannot deactivate your own active administrator account.' });
      }

      const nextRole = body?.role ? String(body.role).trim().toUpperCase() : target.role;
      if (!VALID_ROLES.has(nextRole)) return jsonResponse(req, 400, { message: 'Invalid role.' });
      if (nextRole === 'SUPER_ADMIN' && callerProfile.role !== 'SUPER_ADMIN') {
        return jsonResponse(req, 403, { message: 'Only Super Admin can assign Super Admin role.' });
      }
      if (target.id === callerProfile.id && !['ADMIN', 'SUPER_ADMIN'].includes(nextRole)) {
        return jsonResponse(req, 400, { message: 'You cannot remove your own Administrator privileges.' });
      }

      const updates: Record<string, unknown> = {
        full_name: body?.fullName ? String(body.fullName).trim() : target.full_name,
        phone: typeof body?.phone === 'string' ? body.phone.trim() : target.phone,
        role: nextRole,
        role_title: typeof body?.roleTitle === 'string' ? body.roleTitle.trim() : target.role_title,
        is_active: typeof body?.isActive === 'boolean' ? body.isActive : target.is_active,
      };
      if (typeof body?.email === 'string') {
        const cleanEmail = body.email.trim().toLowerCase();
        updates.email = cleanEmail || null;
        if (cleanEmail) {
          await supabaseAdmin.auth.admin.updateUserById(target.id, { email: cleanEmail, email_confirm: true, app_metadata: { role: nextRole } });
        }
      } else if (nextRole !== target.role) {
        await supabaseAdmin.auth.admin.updateUserById(target.id, { app_metadata: { role: nextRole } });
      }

      const { data: updated, error: updErr } = await supabaseAdmin
        .from('staff_profiles')
        .update(updates)
        .eq('id', target.id)
        .select()
        .single();
      if (updErr) return jsonResponse(req, 400, { message: updErr.message });

      await supabaseAdmin.from('audit_logs').insert({
        user_id: callerProfile.id,
        user_name: callerProfile.full_name,
        user_role: callerProfile.role,
        action: 'UPDATE_STAFF',
        entity_type: 'Staff',
        entity_id: target.id,
        details: `Updated staff ${target.username}: role=${nextRole}, active=${updates.is_active}`,
      });

      return jsonResponse(req, 200, { staff: updated });
    }

    if (action === 'reset_password') {
      const targetId = String(body?.id || '').trim();
      const newPassword = String(body?.newPassword || '');
      if (!targetId) return jsonResponse(req, 400, { message: 'Staff ID is required.' });
      const pwErr = validateStrongPassword(newPassword);
      if (pwErr) return jsonResponse(req, 400, { message: pwErr });

      const { error: pwUpdErr } = await supabaseAdmin.auth.admin.updateUserById(targetId, { password: newPassword });
      if (pwUpdErr) return jsonResponse(req, 400, { message: pwUpdErr.message });

      await supabaseAdmin
        .from('staff_profiles')
        .update({ must_change_password: true, failed_login_attempts: 0, lock_until: null })
        .eq('id', targetId);

      await supabaseAdmin.from('audit_logs').insert({
        user_id: callerProfile.id,
        user_name: callerProfile.full_name,
        user_role: callerProfile.role,
        action: 'RESET_STAFF_PASSWORD',
        entity_type: 'Staff',
        entity_id: targetId,
        details: `Administrator reset password for staff ${targetId}`,
      });

      return jsonResponse(req, 200, { ok: true, message: 'Password updated successfully.' });
    }

    if (action === 'unlock') {
      const targetId = String(body?.id || '').trim();
      if (!targetId) return jsonResponse(req, 400, { message: 'Staff ID is required.' });
      await supabaseAdmin
        .from('staff_profiles')
        .update({ failed_login_attempts: 0, lock_until: null })
        .eq('id', targetId);
      return jsonResponse(req, 200, { ok: true });
    }

    return jsonResponse(req, 400, { message: `Unknown action: ${action}` });
  } catch (err) {
    console.error('[admin-staff error]', err);
    return jsonResponse(req, 500, { message: 'Staff management operation failed' });
  }
});
