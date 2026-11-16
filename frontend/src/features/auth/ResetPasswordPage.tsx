import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useAuth } from './AuthProvider';
import { AuthLayout, Field, Notice, PrimaryButton } from './AuthLayout';

/** Landing page of the password-recovery e-mail: exchange the code, then set a new password. */
export function ResetPasswordPage() {
  const { setPassword } = useAuth();
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [password, setPw] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const code = new URLSearchParams(window.location.search).get('code');
    if (!code) {
      supabase.auth.getSession().then(({ data }) => {
        if (data.session) setReady(true);
        else setError('This reset link is invalid or has expired. Request a new one.');
      });
      return;
    }
    supabase.auth.exchangeCodeForSession(code).then(({ error: e }) => {
      if (e) setError(e.message);
      else setReady(true);
    });
  }, []);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (password.length < 8) return setError('Use at least 8 characters.');
    if (password !== confirm) return setError('The passwords do not match.');
    setBusy(true);
    setError(null);
    try {
      await setPassword(password);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update the password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout title="Choose a new password">
      {!ready && !error && <p className="text-sm text-nexora-text-secondary" role="status">Verifying link…</p>}
      {ready && (
        <form onSubmit={onSubmit} className="space-y-4">
          <Field label="New password" id="new_password" type="password" value={password}
                 onChange={(e) => setPw(e.target.value)} autoComplete="new-password" />
          <Field label="Confirm password" id="confirm_password" type="password" value={confirm}
                 onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
          {error && <Notice kind="error">{error}</Notice>}
          <PrimaryButton type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save password'}</PrimaryButton>
        </form>
      )}
      {!ready && error && (
        <div className="space-y-4">
          <Notice kind="error">{error}</Notice>
          <Link to="/login" className="text-sm text-nexora-primary hover:underline">Back to sign in</Link>
        </div>
      )}
    </AuthLayout>
  );
}
