import { useState, type FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './AuthProvider';
import { AuthLayout, Field, Notice, PrimaryButton } from './AuthLayout';
import { supabaseConfigured } from '../../lib/supabase';
import { innerPath } from '../../lib/safeUrl';

type Mode = 'signin' | 'signup' | 'forgot';

function GoogleIcon() {
  return (
    <svg viewBox="0 0 48 48" className="w-5 h-5" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.3 0-9.7-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

export function LoginPage() {
  const { session, loading, signInWithGoogle, signInWithPassword, signUp, sendPasswordReset } = useAuth();
  const location = useLocation();
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const from = (location.state as { from?: string } | null)?.from ?? '/';
  if (!loading && session) return <Navigate to={innerPath(from)} replace />;

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (mode === 'signin') return run(() => signInWithPassword(email.trim(), password));
    if (mode === 'forgot') {
      return run(async () => {
        await sendPasswordReset(email.trim());
        setInfo('If an account exists for this e-mail, a reset link has been sent.');
      });
    }
    if (password.length < 8) {
      setError('Use at least 8 characters for your password.');
      return;
    }
    return run(async () => {
      const { needsConfirmation } = await signUp(email.trim(), password, fullName.trim());
      if (needsConfirmation) setInfo('Check your inbox to confirm your e-mail address, then sign in.');
    });
  };

  const titles: Record<Mode, [string, string]> = {
    signin: ['Welcome back', 'Sign in to continue learning from your own materials.'],
    signup: ['Create your account', 'Start your personal learning workspace.'],
    forgot: ['Reset your password', 'We will e-mail you a secure reset link.'],
  };

  return (
    <AuthLayout title={titles[mode][0]} subtitle={titles[mode][1]}>
      {!supabaseConfigured && (
        <div className="mb-4"><Notice kind="error">Supabase is not configured for this build.</Notice></div>
      )}
      {mode !== 'forgot' && (
        <>
          <button
            type="button"
            onClick={() => run(signInWithGoogle)}
            disabled={busy}
            className="w-full flex items-center justify-center gap-3 rounded-lg border border-nexora-border bg-white
                       hover:bg-nexora-surface-subtle py-2.5 text-sm font-medium text-nexora-text-main disabled:opacity-60"
          >
            <GoogleIcon /> Continue with Google
          </button>
          <div className="my-5 flex items-center gap-3 text-xs text-nexora-text-secondary">
            <span className="h-px flex-1 bg-nexora-border" /> or with e-mail <span className="h-px flex-1 bg-nexora-border" />
          </div>
        </>
      )}

      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {mode === 'signup' && (
          <Field label="Full name" id="full_name" value={fullName} onChange={(e) => setFullName(e.target.value)}
                 autoComplete="name" maxLength={120} />
        )}
        <Field label="E-mail" id="email" type="email" required value={email}
               onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        {mode !== 'forgot' && (
          <Field label="Password" id="password" type="password" required value={password}
                 onChange={(e) => setPassword(e.target.value)}
                 autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} />
        )}
        {error && <Notice kind="error">{error}</Notice>}
        {info && <Notice kind="success">{info}</Notice>}
        <PrimaryButton type="submit" disabled={busy || !email || (mode !== 'forgot' && !password)}>
          {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Send reset link'}
        </PrimaryButton>
      </form>

      <div className="mt-5 flex flex-wrap justify-between gap-2 text-sm">
        {mode === 'signin' ? (
          <>
            <button type="button" className="text-nexora-primary hover:underline" onClick={() => setMode('signup')}>
              Create an account
            </button>
            <button type="button" className="text-nexora-primary hover:underline" onClick={() => setMode('forgot')}>
              Forgot password?
            </button>
          </>
        ) : (
          <button type="button" className="text-nexora-primary hover:underline" onClick={() => setMode('signin')}>
            Back to sign in
          </button>
        )}
      </div>
    </AuthLayout>
  );
}
