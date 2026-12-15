import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck, UserRound } from 'lucide-react';
import { api } from '../../lib/api';
import { LANGUAGES, applyUiLanguage } from '../../i18n';
import type { AiLevel, AiMode, Language, MeWithContext } from '../../types';
import { useAuth } from '../auth/AuthProvider';
import { keys, useMeContext } from '../academics/hooks';
import { modeOf } from '../assistant/hooks';
import { Alert, Button, Card, CardBody, CardHeader, ErrorState, Field, Input, Select, Skeleton } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/toast';
import { AiUsageCard } from '../settings/AiUsageCard';

function ProfileForm({ me }: { me: MeWithContext }) {
  const qc = useQueryClient();
  const { notify } = useToast();
  const [fullName, setFullName] = useState(me.profile.full_name ?? '');
  const [ui, setUi] = useState<Language>(me.profile.ui_language);
  const [ai, setAi] = useState<Language>(me.profile.ai_language);
  const [level, setLevel] = useState<AiLevel>(me.profile.ai_level ?? 'detailed');
  const [mode, setMode] = useState<AiMode>(modeOf(me.profile.ai_mode));
  const { t } = useTranslation();
  useEffect(() => {
    setFullName(me.profile.full_name ?? '');
    setUi(me.profile.ui_language);
    setAi(me.profile.ai_language);
    setLevel(me.profile.ai_level ?? 'detailed');
    setMode(modeOf(me.profile.ai_mode));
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
                {(['syllabus', 'notes'] as const).map((m) => <option key={m} value={m}>{t(`assistant.mode_${m}`)}</option>)}
              </Select>
            )}
          </Field>
        </div>
      </fieldset>
      <Button type="submit" loading={save.isPending}>Save profile</Button>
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
            <div><dt className="text-nexora-text-secondary">Sign-in methods</dt><dd className="font-medium">{ids.join(', ') || '-'}</dd></div>
            <div className="sm:col-span-2"><dt className="text-nexora-text-secondary">Account ID</dt>
              <dd className="font-mono text-xs break-all">{me.data.identity.id}</dd></div>
          </dl>
        </CardBody>
      </Card>
      <Card>
        <CardHeader icon={<UserRound className="w-5 h-5" aria-hidden />} title="Profile & languages" />
        <CardBody><ProfileForm me={me.data} /></CardBody>
      </Card>
      <AiUsageCard />
      {me.data.active_context === null && <Alert tone="warning">No active academic context.</Alert>}
    </div>
  );
}
