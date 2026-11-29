import { getSupabaseAdminClient, isSupabaseConfigured } from './supabaseClient';

const KV_TABLE = 'samiq_kv_store';
const PRIMARY_STATE_KEY = 'primary_db';
const SUPABASE_TIMEOUT_MS = 4000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error('Supabase operation timed out')), ms)
    ),
  ]);
}

/**
 * Persists the serialized database snapshot to Supabase when configured.
 * Bounded by a 4s timeout so transient Supabase issues degrade gracefully.
 */
export async function persistStateToSupabase<T>(state: T): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  const client = getSupabaseAdminClient();
  if (!client) return false;

  try {
    const { error } = await withTimeout(
      Promise.resolve(
        client.from(KV_TABLE).upsert(
          {
            key: PRIMARY_STATE_KEY,
            payload: state,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'key' }
        )
      ),
      SUPABASE_TIMEOUT_MS
    );
    if (error) {
      console.warn('Supabase state persist warning:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('Supabase state persist failed:', err);
    return false;
  }
}

/**
 * Loads the persisted database snapshot from Supabase when configured.
 */
export async function loadStateFromSupabase<T>(): Promise<T | null> {
  if (!isSupabaseConfigured()) return null;
  const client = getSupabaseAdminClient();
  if (!client) return null;

  try {
    const { data, error } = await withTimeout(
      Promise.resolve(
        client
          .from(KV_TABLE)
          .select('payload')
          .eq('key', PRIMARY_STATE_KEY)
          .maybeSingle()
      ),
      SUPABASE_TIMEOUT_MS
    );

    if (error || !data?.payload) {
      return null;
    }
    return data.payload as T;
  } catch (err) {
    console.warn('Supabase state load failed:', err);
    return null;
  }
}
