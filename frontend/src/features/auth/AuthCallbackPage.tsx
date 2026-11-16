import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { AuthLayout, Notice } from './AuthLayout';

/** Completes the PKCE flow: exchanges the `code` returned by Supabase for a session. */
export function AuthCallbackPage({ next = '/' }: { next?: string }) {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return; // StrictMode double-invoke: a code can only be exchanged once
    started.current = true;
    const params = new URLSearchParams(window.location.search);
    const providerError = params.get('error_description') || params.get('error');
    if (providerError) {
      setError(providerError);
      return;
    }
    const code = params.get('code');
    if (!code) {
      setError('The sign-in link is missing its authorisation code. Please try again.');
      return;
    }
    supabase.auth.exchangeCodeForSession(code).then(({ error: exchangeError }) => {
      if (exchangeError) setError(exchangeError.message);
      else navigate(next, { replace: true });
    });
  }, [navigate, next]);

  return (
    <AuthLayout title={error ? 'Sign-in failed' : 'Signing you in…'}>
      {error ? (
        <div className="space-y-4">
          <Notice kind="error">{error}</Notice>
          <Link to="/login" className="text-sm text-nexora-primary hover:underline">Back to sign in</Link>
        </div>
      ) : (
        <p className="text-sm text-nexora-text-secondary" role="status">Completing secure sign-in.</p>
      )}
    </AuthLayout>
  );
}
