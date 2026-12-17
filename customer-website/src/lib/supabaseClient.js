import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').trim();
const SUPABASE_KEY = (
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  ''
).trim();

const PRODUCTION_PROJECT_REF = 'xsidjoaswwawbckiydjj';
const expectedDevelopmentProjectRef = (import.meta.env.VITE_SUPABASE_DEV_PROJECT_REF || '').trim();
const projectUrl = SUPABASE_URL ? new URL(SUPABASE_URL) : null;
if (projectUrl && (projectUrl.pathname !== '/' || projectUrl.search || projectUrl.hash)) {
  throw new Error('VITE_SUPABASE_URL must be the project origin, without /rest/v1 or other paths.');
}
const projectRef = projectUrl?.hostname.split('.')[0] || '';
if (import.meta.env.DEV && (
  projectRef === PRODUCTION_PROJECT_REF ||
  !expectedDevelopmentProjectRef ||
  expectedDevelopmentProjectRef === PRODUCTION_PROJECT_REF ||
  expectedDevelopmentProjectRef !== projectRef
)) {
  throw new Error('Development mode requires an explicitly confirmed non-production Supabase project reference.');
}

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error('[ROYAL STAY HOTEL Website] Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY.');
}

export const supabase = createClient(
  SUPABASE_URL || 'https://invalid.supabase.co',
  SUPABASE_KEY || 'missing-publishable-key',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      storageKey: 'rsh_customer_supabase_auth',
    },
  }
);

export function publicBucketUrl(bucket, path) {
  if (!path) return '';
  if (/^(https?:|blob:|data:)/i.test(path)) return path;
  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  return data?.publicUrl || '';
}
