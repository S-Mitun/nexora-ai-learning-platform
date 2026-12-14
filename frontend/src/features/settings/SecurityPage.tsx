/** Settings › Security (23R): password, connected accounts and where the student is signed in. Shows only what Supabase
 * Auth really offers: other devices can be signed out together, one single device cannot. */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { KeyRound, Link2, MonitorSmartphone } from 'lucide-react';
import type { UserIdentity } from '@supabase/supabase-js';
import { api } from '../../lib/api';
import { useAuth } from '../auth/AuthProvider';
import { Alert, Badge, Button, Card, CardBody, CardHeader, ErrorState, Skeleton } from '../../components/ui/primitives';
import { Dialog } from '../../components/ui/overlays';
import { useToast } from '../../components/ui/toast';
import { PasswordForm } from './PasswordForm';

export interface OpenSession { id: string; created_at: string; last_used_at: string | null; device: string | null; address: string | null; current: boolean }
export interface SecurityFacts { available: boolean; has_password: boolean | null; sessions: OpenSession[]; providers: string[] }

/** "Firefox · Windows" from the browser's own long description. */
export function deviceName(agent: string | null): string | null {
  if (!agent) return null;
  const browser = /Edg\//.test(agent) ? 'Edge' : /OPR\//.test(agent) ? 'Opera' : /Firefox\//.test(agent) ? 'Firefox'
    : /Chrome\//.test(agent) ? 'Chrome' : /Safari\//.test(agent) ? 'Safari' : null;
  const system = /iPhone|iPad/.test(agent) ? 'iOS' : /Android/.test(agent) ? 'Android' : /Windows/.test(agent) ? 'Windows'
    : /Mac OS/.test(agent) ? 'macOS' : /Linux/.test(agent) ? 'Linux' : null;
  return [browser, system].filter(Boolean).join(' · ') || null;
}

/** Google may only go when the student can still get in another way: another account, or an e-mail identity with a password. */
export function canDisconnect(identity: UserIdentity, all: UserIdentity[], hasPassword: boolean | null): 'yes' | 'only_way' | 'cannot_check' {
  const others = all.filter((i) => i.identity_id !== identity.identity_id);
  if (others.some((i) => i.provider !== 'email')) return 'yes';
  if (others.length === 0 || hasPassword === false) return 'only_way';
  return hasPassword ? 'yes' : 'cannot_check';
}

function Connected({ facts }: { facts: SecurityFacts }) {
  const { t, i18n } = useTranslation();
  const { user, identities, connectGoogle, disconnect } = useAuth();
  const { notify } = useToast();
  const qc = useQueryClient();
  const [asking, setAsking] = useState<UserIdentity | null>(null);
  const list = useQuery({ queryKey: ['security', 'identities'], queryFn: identities });
  const failed = (e: unknown) => notify({ kind: 'error', title: (e as Error).message });
  const connect = useMutation({ mutationFn: connectGoogle, onError: failed });
  const remove = useMutation({
    mutationFn: disconnect, onError: failed,
    onSuccess: () => { notify({ kind: 'success', title: t('security.disconnected') }); void qc.invalidateQueries({ queryKey: ['security'] }); },
    onSettled: () => setAsking(null),
  });
  const day = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString(i18n.language, { day: 'numeric', month: 'short', year: 'numeric' }) : null);
  const google = list.data?.find((i) => i.provider === 'google');
  const allowed = google ? canDisconnect(google, list.data ?? [], facts.has_password) : null;
  return (
    <Card>
      <CardHeader icon={<Link2 className="h-5 w-5" aria-hidden />} title={t('security.connected')} description={t('security.connected_text')} />
      <CardBody>
        {list.isLoading && <Skeleton className="h-16" />}
        {list.error && <Alert tone="danger">{t('security.cannot_load')}</Alert>}
        {list.data && (
          <ul className="divide-y divide-nexora-border text-sm">
            <li className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{t('security.google')}</p>
                <p className="break-all text-xs text-nexora-text-secondary">
                  {google ? [google.identity_data?.email as string | undefined, day(google.created_at) && t('security.linked_on', { date: day(google.created_at) }),
                    day(google.last_sign_in_at) && t('security.last_used', { date: day(google.last_sign_in_at) })].filter(Boolean).join(' · ') : t('security.not_connected')}
                </p>
                {allowed && allowed !== 'yes' && <p className="mt-1 text-xs text-nexora-text-secondary">{t(`security.${allowed}`)}</p>}
              </div>
              {google
                ? <Button size="sm" variant="secondary" disabled={allowed !== 'yes'} onClick={() => setAsking(google)}>{t('security.disconnect')}</Button>
                : <Button size="sm" variant="secondary" loading={connect.isPending} onClick={() => connect.mutate()}>{t('security.connect')}</Button>}
            </li>
            <li className="py-3">
              <p className="font-medium">{t('security.email')}</p>
              <p className="break-all text-xs text-nexora-text-secondary">
                {[user?.email, facts.has_password === null ? null : t(facts.has_password ? 'security.password_set' : 'security.password_missing')].filter(Boolean).join(' · ')}
              </p>
            </li>
          </ul>
        )}
      </CardBody>
      <Dialog open={asking !== null} onOpenChange={(open) => { if (!open) setAsking(null); }} title={t('security.disconnect_title')}
              description={t('security.disconnect_text', { email: user?.email ?? '' })}
              footer={(
                <>
                  <Button variant="secondary" onClick={() => setAsking(null)}>{t('security.cancel')}</Button>
                  <Button variant="danger" loading={remove.isPending} onClick={() => { if (asking) remove.mutate(asking); }}>{t('security.disconnect')}</Button>
                </>
              )} />
    </Card>
  );
}

function Sessions({ facts }: { facts: SecurityFacts }) {
  const { t, i18n } = useTranslation();
  const { signOut } = useAuth();
  const { notify } = useToast();
  const qc = useQueryClient();
  const [asking, setAsking] = useState(false);
  const end = useMutation({
    mutationFn: (scope: 'others' | 'global') => signOut(scope),
    onSuccess: (_, scope) => {
      if (scope === 'others') { notify({ kind: 'success', title: t('security.others_done') }); void qc.invalidateQueries({ queryKey: ['security'] }); }
    },
    onError: (e) => notify({ kind: 'error', title: (e as Error).message }),
  });
  const when = (iso: string) => new Date(iso).toLocaleString(i18n.language, { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <Card>
      <CardHeader icon={<MonitorSmartphone className="h-5 w-5" aria-hidden />} title={t('security.sessions')} />
      <CardBody className="space-y-4 text-sm">
        {!facts.available ? <p className="text-nexora-text-secondary">{t('security.sessions_missing')}</p> : (
          <ul className="divide-y divide-nexora-border">
            {facts.sessions.map((s) => (
              <li key={s.id} className="py-2">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {deviceName(s.device) ?? t('security.unknown_device')}
                  {s.current && <Badge tone="success">{t('security.this_device')}</Badge>}
                </p>
                <p className="text-xs text-nexora-text-secondary">
                  {[t('security.used', { when: when(s.last_used_at ?? s.created_at) }), t('security.since', { date: new Date(s.created_at).toLocaleDateString(i18n.language) }), s.address].filter(Boolean).join(' · ')}
                </p>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" loading={end.isPending && end.variables === 'others'} onClick={() => end.mutate('others')}>{t('security.others')}</Button>
          <Button variant="danger" onClick={() => setAsking(true)}>{t('security.everywhere')}</Button>
        </div>
        <p className="text-xs text-nexora-text-secondary">{t('security.delay')}</p>
        <Dialog open={asking} onOpenChange={setAsking} title={t('security.everywhere_title')} description={t('security.everywhere_text')}
                footer={(
                  <>
                    <Button variant="secondary" onClick={() => setAsking(false)}>{t('security.cancel')}</Button>
                    <Button variant="danger" loading={end.isPending} onClick={() => end.mutate('global')}>{t('security.everywhere')}</Button>
                  </>
                )} />
      </CardBody>
    </Card>
  );
}

export function SecurityPage() {
  const { t } = useTranslation();
  const facts = useQuery({ queryKey: ['security', 'facts'], queryFn: () => api.get<SecurityFacts>('/users/me/security'), staleTime: 0 });
  if (facts.isLoading) return <div className="space-y-4"><Skeleton className="h-36" /><Skeleton className="h-48" /></div>;
  if (facts.error || !facts.data?.sessions) return <ErrorState error={facts.error} onRetry={() => void facts.refetch()} />;
  const hasPassword = facts.data.has_password ?? facts.data.providers.includes('email');
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader icon={<KeyRound className="h-5 w-5" aria-hidden />} title={t('security.password')} />
        <CardBody><PasswordForm hasPassword={hasPassword} /></CardBody>
      </Card>
      <Connected facts={facts.data} />
      <Sessions facts={facts.data} />
    </div>
  );
}
