// Supabase: accounts (email + password, magic link, Google) and the firm's workspace data.
// Only the public URL and anon key reach the browser; row-level security in
// supabase/schema.sql decides what each signed-in person can read or write.

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { setAuthTokenGetter } from './askAI';

const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();

/** Null when this deployment has no Supabase project configured. */
export const supabase: SupabaseClient | null =
  url && anonKey ? createClient(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' } }) : null;

if (supabase) {
  setAuthTokenGetter(async () => (await supabase.auth.getSession()).data.session?.access_token ?? null);
}

/** Where email links and Google sign-in come back to. */
export const authRedirect = () => `${window.location.origin}/app`;

let googleCheck: Promise<boolean> | null = null;
/** Whether Google sign-in is turned on for this Supabase project (its public settings say so). */
export function googleSignInEnabled(): Promise<boolean> {
  if (!url || !anonKey) return Promise.resolve(false);
  googleCheck ??= fetch(`${url}/auth/v1/settings`, { headers: { apikey: anonKey } })
    .then((r) => (r.ok ? r.json() : null))
    .then((s: { external?: { google?: boolean } } | null) => s?.external?.google === true)
    .catch(() => false);
  return googleCheck;
}
