import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

export const supabaseConfigured = Boolean(url && publishableKey);

/**
 * Browser Supabase client. Uses only the publishable key (safe to expose); every data request
 * is authorised by the signed-in user's JWT and Row Level Security.
 * PKCE flow; the auth code is exchanged explicitly on /auth/callback and /auth/reset.
 */
export const supabase: SupabaseClient = createClient(
  url ?? 'http://localhost:54321',
  publishableKey ?? 'missing-publishable-key',
  {
    auth: {
      flowType: 'pkce',
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  },
);

export function authRedirect(path: string): string {
  return `${window.location.origin}${path}`;
}
