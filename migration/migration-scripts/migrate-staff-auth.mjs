import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');

function randomStrongTempPassword() {
  const bytes = crypto.randomBytes(24).toString('base64url');
  return `Rsh!${bytes}9aZ`;
}

async function main() {
  const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variables.');
    console.error('Set them in your terminal session before running this script (never commit service-role keys).');
    process.exit(1);
  }
  const projectRef = new URL(SUPABASE_URL).hostname.split('.')[0];
  if (projectRef === 'xsidjoaswwawbckiydjj') {
    throw new Error('Refusing to migrate staff identities into the production Supabase project.');
  }
  if (!process.env.SUPABASE_DEV_PROJECT_REF || process.env.SUPABASE_DEV_PROJECT_REF !== projectRef) {
    throw new Error('SUPABASE_DEV_PROJECT_REF must explicitly match the non-production target URL.');
  }
  if (process.env.ALLOW_DEV_STAFF_MIGRATION !== '1') {
    throw new Error('This script reads legacy staff identities. Set ALLOW_DEV_STAFF_MIGRATION=1 only after verifying the source contains test accounts.');
  }

  let createClient;
  try {
    ({ createClient } = await import('@supabase/supabase-js'));
  } catch {
    ({ createClient } = await import(pathToFileURL(path.join(ROOT, 'client', 'node_modules', '@supabase', 'supabase-js', 'dist', 'index.mjs')).href));
  }

  const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const usersPath = path.join(ROOT, 'server', 'data', 'db', 'users.json');
  const rawUsers = JSON.parse(fs.readFileSync(usersPath, 'utf8'));
  const staffList = rawUsers.map(({ password, passwordHash, ...safe }) => safe);

  const { data: listed } = await supabase.auth.admin.listUsers({ perPage: 200 });
  const existingUsers = listed?.users || [];

  const onboardingLines = [
    '# ROYAL STAY HOTEL — One-Time Staff Password Setup Links (DO NOT COMMIT)',
    `# Generated at: ${new Date().toISOString()}`,
    '',
  ];

  for (const s of staffList) {
    const username = String(s.username || '').trim().toLowerCase();
    const role = String(s.role || 'RECEPTIONIST').trim().toUpperCase();
    const targetEmail = (s.email && s.email.includes('@'))
      ? s.email.trim().toLowerCase()
      : `${username}@staff.royalstayhotel.local`;

    let authUser = existingUsers.find((u) => (u.email || '').toLowerCase() === targetEmail);
    if (!authUser) {
      const { data: created, error: createErr } = await supabase.auth.admin.createUser({
        email: targetEmail,
        password: randomStrongTempPassword(),
        email_confirm: true,
        app_metadata: { role },
        user_metadata: { username, full_name: s.name || username },
      });
      if (createErr) throw new Error(`Failed creating auth user ${username}: ${createErr.message}`);
      authUser = created.user;
    } else {
      await supabase.auth.admin.updateUserById(authUser.id, { app_metadata: { role } });
    }

    const { error: profErr } = await supabase.from('staff_profiles').upsert({
      id: authUser.id,
      username,
      full_name: s.name || username,
      email: s.email ? s.email.trim().toLowerCase() : null,
      phone: s.phone || '',
      role,
      role_title: s.roleTitle || role,
      is_active: s.isActive !== false,
      must_change_password: true,
      last_login_at: s.lastLoginAt || null,
      legacy_mongo_id: String(s._id),
    }, { onConflict: 'id' });
    if (profErr) throw new Error(`Failed upserting staff_profile ${username}: ${profErr.message}`);

    await supabase.from('id_migration_map').upsert({
      collection_name: 'users',
      mongo_id: String(s._id),
      pg_table: 'staff_profiles',
      pg_id: authUser.id,
    }, { onConflict: 'collection_name,mongo_id' });

    const { data: linkData } = await supabase.auth.admin.generateLink({
      type: 'recovery',
      email: targetEmail,
    });
    onboardingLines.push(`${username} (${role}) [${targetEmail}] -> ${linkData?.properties?.action_link || '(use Admin Reset Password)'}`);
    console.log(`Migrated staff identity: ${username} (${role}) -> ${authUser.id}`);
  }

  const outFile = path.join(ROOT, 'migration', 'verification-reports', '.staff-onboarding-links.local.txt');
  fs.writeFileSync(outFile, onboardingLines.join('\n'), 'utf8');
  console.log(`Saved one-time recovery links locally to ${path.relative(ROOT, outFile)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
