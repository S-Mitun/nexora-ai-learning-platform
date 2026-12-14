/** Settings › Your data (23R): download everything, what Nexora deletes by itself, and deleting the account. */
import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Archive, Download, Trash2 } from 'lucide-react';
import { api, apiFile, ApiException } from '../../lib/api';
import { useAuth } from '../auth/AuthProvider';
import { Alert, Button, Card, CardBody, CardHeader, ErrorState, Field, Input, Select, Skeleton } from '../../components/ui/primitives';
import { Dialog, Switch } from '../../components/ui/overlays';
import { useToast } from '../../components/ui/toast';
import { TrashRuleDialog } from '../materials/TrashNotice';
import { useChangeDataSettings, useDataSettings, type DataSettingsChange } from './dataSettings';

function ExportCard() {
  const { t } = useTranslation();
  const { notify } = useToast();
  const download = useMutation({
    mutationFn: async () => {
      const { blob, name } = await apiFile('/users/me/export');
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = name ?? 'nexora-data.zip';
      link.click();
      URL.revokeObjectURL(url);
    },
    onSuccess: () => notify({ kind: 'success', title: t('data.export_done') }),
    onError: (e) => notify({ kind: 'error', title: (e as Error).message }),
  });
  return (
    <Card>
      <CardHeader icon={<Download className="h-5 w-5" aria-hidden />} title={t('data.export_title')} description={t('data.export_text')} />
      <CardBody className="space-y-3 text-sm">
        <p className="text-nexora-text-secondary">{t('data.export_files')}</p>
        <Button loading={download.isPending} onClick={() => download.mutate()}>{t('data.export_button')}</Button>
        {download.isPending && <p role="status">{t('data.export_working')}</p>}
      </CardBody>
    </Card>
  );
}

function KeepCard() {
  const { t, i18n } = useTranslation();
  const { notify } = useToast();
  const settings = useDataSettings();
  const change = useChangeDataSettings();
  const [askTrash, setAskTrash] = useState(false);
  const [askChats, setAskChats] = useState<6 | 12 | 24 | null>(null);
  if (settings.isLoading) return <Skeleton className="h-40" />;
  if (settings.error || typeof settings.data?.trash_purge !== 'boolean') return <ErrorState error={settings.error} onRetry={() => void settings.refetch()} />;
  const s = settings.data;
  const save = (body: DataSettingsChange) => change.mutate(body, {
    onSuccess: () => { setAskChats(null); notify({ kind: 'success', title: t('data.saved') }); },
    onError: (e) => notify({ kind: 'error', title: (e as Error).message }),
  });
  const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(i18n.language, { day: 'numeric', month: 'long', year: 'numeric' }) : '');
  return (
    <Card>
      <CardHeader icon={<Archive className="h-5 w-5" aria-hidden />} title={t('data.keep_title')} description={t('data.keep_text')} />
      <CardBody className="space-y-5 text-sm">
        <div className="flex items-start gap-3">
          <Switch checked={s.trash_purge} disabled={change.isPending} label={t('data.trash')}
                  onCheckedChange={(on) => (on ? setAskTrash(true) : save({ trash_purge: false }))} />
          <div>
            <p className="font-medium">{t('data.trash')}</p>
            <p className="text-xs text-nexora-text-secondary">{s.trash_purge ? t('data.trash_on', { date: day(s.trash_starts_at) }) : t('data.trash_off')}</p>
          </div>
        </div>
        <div className="max-w-sm">
          <Field label={t('data.chats')} hint={s.chat_keep_months ? t('data.chats_on', { date: day(s.chat_starts_at) }) : undefined}>{(p) => (
            <Select {...p} value={s.chat_keep_months ?? ''} disabled={change.isPending} onChange={(e) => {
              const months = Number(e.target.value) as 6 | 12 | 24;
              if (months) setAskChats(months); else save({ chat_keep_months: null });
            }}>
              <option value="">{t('data.chats_keep')}</option>
              {[6, 12, 24].map((n) => <option key={n} value={n}>{t('data.months', { count: n })}</option>)}
            </Select>
          )}</Field>
        </div>
        <TrashRuleDialog open={askTrash} onOpenChange={setAskTrash} />
        <Dialog open={askChats !== null} onOpenChange={(open) => { if (!open) setAskChats(null); }} title={t('data.chats_title')}
                description={t('data.chats_text', { count: askChats ?? 0 })}
                footer={(
                  <>
                    <Button variant="secondary" onClick={() => setAskChats(null)}>{t('security.cancel')}</Button>
                    <Button variant="danger" loading={change.isPending} onClick={() => save({ chat_keep_months: askChats })}>{t('data.chats_confirm')}</Button>
                  </>
                )} />
      </CardBody>
    </Card>
  );
}

function DeleteCard() {
  const { t } = useTranslation();
  const { user, signOut } = useAuth();
  const { notify } = useToast();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const email = user?.email ?? '';
  const matches = email !== '' && typed.trim().toLowerCase() === email.toLowerCase();
  const erase = useMutation({
    mutationFn: () => api.del<void>('/users/me', { confirm_email: typed.trim() }),
    onSuccess: async () => {
      notify({ kind: 'success', title: t('data.deleted') });
      await signOut('local').catch(() => undefined); // the account is gone; this browser forgets it either way
    },
  });
  const signInAgain = erase.error instanceof ApiException && erase.error.code === 'SIGN_IN_AGAIN';
  const close = (next: boolean) => { setOpen(next); if (!next) { setTyped(''); erase.reset(); } };
  return (
    <Card>
      <CardHeader icon={<Trash2 className="h-5 w-5" aria-hidden />} title={t('data.delete_title')} description={t('data.delete_text')} />
      <CardBody className="space-y-3 text-sm">
        <p className="text-nexora-text-secondary">{t('data.delete_tip')}</p>
        <Button variant="danger" onClick={() => setOpen(true)}>{t('data.delete_open')}</Button>
        <Dialog open={open} onOpenChange={close} title={t('data.delete_title')} description={t('data.delete_text')}>
          <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); if (matches) erase.mutate(); }}>
            <Field label={t('data.delete_type', { email })}>{(p) => (
              <Input {...p} value={typed} autoComplete="off" spellCheck={false} onChange={(e) => setTyped(e.target.value)} />
            )}</Field>
            {erase.error && (
              <Alert tone="danger">
                {signInAgain ? t('data.delete_signin') : (erase.error as Error).message}
                {signInAgain && <Button size="sm" variant="secondary" type="button" className="mt-2" onClick={() => void signOut('local')}>{t('data.sign_out')}</Button>}
              </Alert>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => close(false)}>{t('security.cancel')}</Button>
              <Button type="submit" variant="danger" disabled={!matches} loading={erase.isPending}>{t('data.delete_final')}</Button>
            </div>
          </form>
        </Dialog>
      </CardBody>
    </Card>
  );
}

export function DataPage() {
  return <div className="space-y-6"><ExportCard /><KeepCard /><DeleteCard /></div>;
}
