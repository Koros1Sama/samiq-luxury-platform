import { createClient, SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '';
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '';
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

let publicClient: SupabaseClient | null = null;
let adminClient: SupabaseClient | null = null;
let warnedMissingServiceKey = false;

export function getSupabaseClient(): SupabaseClient | null {
  if (publicClient) return publicClient;
  if (supabaseUrl && supabaseAnonKey) {
    try {
      publicClient = createClient(supabaseUrl, supabaseAnonKey, {
        auth: { persistSession: false },
      });
      return publicClient;
    } catch (err) {
      console.warn('Failed to initialize Supabase client:', err);
      return null;
    }
  }
  return null;
}

/**
 * Server-only Supabase client requiring SUPABASE_SERVICE_ROLE_KEY
 * (never falls back to anon key which is blocked by deny_anon_all RLS).
 */
export function getSupabaseAdminClient(): SupabaseClient | null {
  if (adminClient) return adminClient;
  if (!supabaseUrl) return null;
  if (!supabaseServiceKey) {
    if (!warnedMissingServiceKey) {
      warnedMissingServiceKey = true;
      console.warn('[SAMIQ DB] SUPABASE_URL is set without SUPABASE_SERVICE_ROLE_KEY; skipping Supabase KV sync.');
    }
    return null;
  }
  try {
    adminClient = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    return adminClient;
  } catch (err) {
    console.warn('Failed to initialize Supabase admin client:', err);
    return null;
  }
}

export const isSupabaseConfigured = (): boolean => {
  return Boolean(supabaseUrl && supabaseServiceKey);
};
