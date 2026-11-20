import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { authRedirect, supabase } from '../../lib/supabase';
import { setTokenProvider } from '../../lib/api';
import { assertNotLeaked } from '../../lib/pwned';

interface AuthState {
  session: Session | null;
  user: User | null;
  loading: boolean;
  signInWithGoogle: () => Promise<void>;
  signInWithPassword: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, fullName: string) => Promise<{ needsConfirmation: boolean }>;
  sendPasswordReset: (email: string) => Promise<void>;
  setPassword: (password: string, nonce?: string) => Promise<void>;
  requestReauthentication: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

function fail(error: { message: string } | null): void {
  if (error) throw new Error(error.message);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active) {
        setSession(data.session);
        setLoading(false);
      }
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      setLoading(false);
    });
    // The API client always asks Supabase for the current (auto-refreshed) access token.
    setTokenProvider(async () => (await supabase.auth.getSession()).data.session?.access_token ?? null);
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const signInWithGoogle = useCallback(async () => {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: authRedirect('/auth/callback'), queryParams: { prompt: 'select_account' } },
    });
    fail(error);
  }, []);

  const signInWithPassword = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    fail(error);
  }, []);

  const signUp = useCallback(async (email: string, password: string, fullName: string) => {
    await assertNotLeaked(password);  // free k-anonymity check (Supabase's own is a paid feature)
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: authRedirect('/auth/callback'), data: { full_name: fullName } },
    });
    fail(error);
    return { needsConfirmation: !data.session };
  }, []);

  const sendPasswordReset = useCallback(async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: authRedirect('/auth/reset') });
    fail(error);
  }, []);

  // Adds or changes the password on the *existing* identity (same UUID) — never signUp.
  const setPassword = useCallback(async (password: string, nonce?: string) => {
    await assertNotLeaked(password);
    const { error } = await supabase.auth.updateUser(nonce ? { password, nonce } : { password });
    fail(error);
  }, []);

  const requestReauthentication = useCallback(async () => {
    const { error } = await supabase.auth.reauthenticate();
    fail(error);
  }, []);

  const signOut = useCallback(async () => {
    const { error } = await supabase.auth.signOut();
    fail(error);
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      session,
      user: session?.user ?? null,
      loading,
      signInWithGoogle,
      signInWithPassword,
      signUp,
      sendPasswordReset,
      setPassword,
      requestReauthentication,
      signOut,
    }),
    [session, loading, signInWithGoogle, signInWithPassword, signUp, sendPasswordReset, setPassword,
      requestReauthentication, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
