/** Change the password, or add one to an account made with Google (same account, same data). */
import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/AuthProvider';
import { Button, Field, Input, PasswordInput } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/toast';

export function PasswordForm({ hasPassword }: { hasPassword: boolean }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { setPassword, requestReauthentication } = useAuth();
  const { notify } = useToast();
  const [password, setPw] = useState('');
  const [nonce, setNonce] = useState('');
  const [needsNonce, setNeedsNonce] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (password.length < 8) return setError(t('password.short'));
    setBusy(true);
    setError(null);
    try {
      await setPassword(password, needsNonce ? nonce.trim() : undefined);
      setPw('');
      setNonce('');
      setNeedsNonce(false);
      void qc.invalidateQueries({ queryKey: ['security'] });
      notify({ kind: 'success', title: t('password.saved'), description: t('password.saved_text') });
    } catch (err) {
      const message = err instanceof Error ? err.message : t('password.failed');
      if (/reauthenticat/i.test(message)) {
        await requestReauthentication();
        setNeedsNonce(true);
        notify({ kind: 'info', title: t('password.code_sent'), description: t('password.code_text') });
      } else {
        setError(message);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <p className="text-sm text-nexora-text-secondary">
        {!hasPassword
          ? t('password.add_text')
          : t('password.change_text')}
      </p>
      <Field label={t('password.new')} error={error}>
        {(p) => <PasswordInput {...p} value={password} autoComplete="new-password" onChange={(e) => setPw(e.target.value)} />}
      </Field>
      {needsNonce && (
        <Field label={t('password.code')}>
          {(p) => <Input {...p} value={nonce} autoComplete="one-time-code" onChange={(e) => setNonce(e.target.value)} />}
        </Field>
      )}
      <Button type="submit" loading={busy} disabled={!password}>{t(hasPassword ? 'password.change' : 'password.add')}</Button>
    </form>
  );
}
