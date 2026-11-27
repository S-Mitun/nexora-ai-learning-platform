import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { KeyRound, ShieldCheck, UserRound } from 'lucide-react';
import { api } from '../../lib/api';
import { LANGUAGES, applyUiLanguage } from '../../i18n';
import type { AiLevel, AiMode, Language, MeWithContext } from '../../types';
import { useAuth } from '../auth/AuthProvider';
import { keys, useMeContext } from '../academics/hooks';
import { Alert, Button, Card, CardBody, CardHeader, ErrorState, Field, Input, PasswordInput, Select, Skeleton } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/toast';

function ProfileForm({ me }: { me: MeWithContext }) {
  const qc = useQueryClient();
  const { notify } = useToast();
  const [fullName, setFullName] = useState(me.profile.full_name ?? '');
  const [ui, setUi] = useState<Language>(me.profile.ui_language);
  const [ai, setAi] = useState<Language>(me.profile.ai_language);
  const [level, setLevel] = useState<AiLevel>(me.profile.ai_level ?? 'detailed');
  const [mode, setMode] = useState<AiMode>(me.profile.ai_mode ?? 'grounded');
  const { t } = useTranslation();
  useEffect(() => {
    setFullName(me.profile.full_name ?? '');
    setUi(me.profile.ui_language);
    setAi(me.profile.ai_language);
    setLevel(me.profile.ai_level ?? 'detailed');
    setMode(me.profile.ai_mode ?? 'grounded');
  }, [me]);

  const save = useMutation({
    mutationFn: () => api.patch<MeWithContext>('/users/me', { full_name: fullName.trim() || undefined, ui_language: ui, ai_language: ai,
      ai_level: level, ai_mode: mode }),
    onSuccess: (data) => {
      qc.setQueryData(keys.me, data);
      applyUiLanguage(data.profile.ui_language);
      notify({ kind: 'success', title: 'Profile saved' });
    },
    onError: (e) => notify({ kind: 'error', title: 'Profile not saved', description: (e as Error).message }),
  });

  return (
    <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }}>
      <Field label="Full name">{(p) => <Input {...p} value={fullName} maxLength={120} onChange={(e) => setFullName(e.target.value)} />}</Field>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Interface language" hint="Menus and labels.">
          {(p) => (
            <Select {...p} value={ui} onChange={(e) => setUi(e.target.value as Language)}>
              {LANGUAGES.map((l) => <option key={l.value} value={l.value}>{l.native} ({l.label})</option>)}
            </Select>
          )}
        </Field>
        <Field label="AI answer language" hint="Answers, notes and questions.">
          {(p) => (
            <Select {...p} value={ai} onChange={(e) => setAi(e.target.value as Language)}>
              {LANGUAGES.map((l) => <option key={l.value} value={l.value}>{l.native} ({l.label})</option>)}
            </Select>
          )}
        </Field>
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold text-nexora-text-main">{t('settings_ai.title')}</legend>
        <p className="text-xs text-nexora-text-secondary">{t('settings_ai.hint')}</p>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label={t('settings_ai.level')}>
            {(p) => (
              <Select {...p} value={level} onChange={(e) => setLevel(e.target.value as AiLevel)}>
                {(['simple', 'detailed', 'technical', 'exam'] as const).map((l) => <option key={l} value={l}>{t(`assistant.level_${l}`)}</option>)}
              </Select>
            )}
          </Field>
          <Field label={t('settings_ai.mode')}>
            {(p) => (
              <Select {...p} value={mode} onChange={(e) => setMode(e.target.value as AiMode)}>
                {(['grounded', 'learning'] as const).map((m) => <option key={m} value={m}>{t(`assistant.mode_${m}`)}</option>)}
              </Select>
            )}
          </Field>
        </div>
      </fieldset>
      <Button type="submit" loading={save.isPending}>Save profile</Button>
    </form>
  );
}

function PasswordForm({ providers }: { providers: string[] }) {
  const { setPassword, requestReauthentication } = useAuth();
  const { notify } = useToast();
  const [password, setPw] = useState('');
  const [nonce, setNonce] = useState('');
  const [needsNonce, setNeedsNonce] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const googleOnly = providers.length > 0 && !providers.includes('email');

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (password.length < 8) return setError('Use at least 8 characters.');
    setBusy(true);
    setError(null);
    try {
      await setPassword(password, needsNonce ? nonce.trim() : undefined);
      setPw('');
      setNonce('');
      setNeedsNonce(false);
      notify({ kind: 'success', title: 'Password saved', description: 'You can now also sign in with e-mail and password.' });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not save the password.';
      if (/reauthenticat/i.test(message)) {
        await requestReauthentication();
        setNeedsNonce(true);
        notify({ kind: 'info', title: 'Verification code sent', description: 'Check your e-mail and enter the code.' });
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
        {googleOnly
          ? 'You signed up with Google. Add a password to also sign in with e-mail — your account, files and progress stay the same.'
          : 'Change the password used for e-mail sign-in.'}
      </p>
      <Field label="New password" error={error}>
        {(p) => <PasswordInput {...p} value={password} autoComplete="new-password" onChange={(e) => setPw(e.target.value)} />}
      </Field>
      {needsNonce && (
        <Field label="Verification code">
          {(p) => <Input {...p} value={nonce} autoComplete="one-time-code" onChange={(e) => setNonce(e.target.value)} />}
        </Field>
      )}
      <Button type="submit" loading={busy} disabled={!password}>{googleOnly ? 'Add password' : 'Change password'}</Button>
    </form>
  );
}

export function AccountPage() {
  const { user } = useAuth();
  const me = useMeContext();
  const providers = (user?.app_metadata?.providers as string[] | undefined) ?? [];

  if (me.isLoading) return <div className="space-y-4"><Skeleton className="h-36" /><Skeleton className="h-64" /></div>;
  if (me.isError || !me.data) return <ErrorState error={me.error} onRetry={() => void me.refetch()} />;
  const ids = me.data.identity.providers.length ? me.data.identity.providers : providers;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader icon={<ShieldCheck className="w-5 h-5" aria-hidden />} title="Verified identity"
                    description="Verified by the Nexora server from your signed session token." />
        <CardBody>
          <dl className="grid sm:grid-cols-2 gap-4 text-sm" data-testid="identity">
            <div><dt className="text-nexora-text-secondary">E-mail</dt><dd className="font-medium">{me.data.identity.email}</dd></div>
            <div><dt className="text-nexora-text-secondary">Sign-in methods</dt><dd className="font-medium">{ids.join(', ') || '—'}</dd></div>
            <div className="sm:col-span-2"><dt className="text-nexora-text-secondary">Account ID</dt>
              <dd className="font-mono text-xs break-all">{me.data.identity.id}</dd></div>
          </dl>
        </CardBody>
      </Card>
      <Card>
        <CardHeader icon={<UserRound className="w-5 h-5" aria-hidden />} title="Profile & languages" />
        <CardBody><ProfileForm me={me.data} /></CardBody>
      </Card>
      <Card>
        <CardHeader icon={<KeyRound className="w-5 h-5" aria-hidden />} title="Password" />
        <CardBody><PasswordForm providers={ids} /></CardBody>
      </Card>
      {me.data.active_context === null && <Alert tone="warning">No active academic context.</Alert>}
    </div>
  );
}
