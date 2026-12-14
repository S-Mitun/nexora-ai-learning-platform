/** Settings › Notifications: due-revision reminders (on/off, time, time zone), new cards per day, target retention. */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Bell } from 'lucide-react';
import { Button, Card, CardBody, CardHeader, ErrorState, Field, Input, Select, Skeleton } from '../../components/ui/primitives';
import { Switch } from '../../components/ui/overlays';
import { useToast } from '../../components/ui/toast';
import type { RevisionSettings } from '../../types';
import { useRevisionActions, useRevisionSettings } from '../revision/hooks';
import { OwnTiming } from '../revision/OwnTiming';

const ZONES = ['Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Asia/Colombo', 'Europe/London', 'America/New_York', 'UTC'];

export function NotificationsPage() {
  const { t } = useTranslation();
  const { notify } = useToast();
  const settings = useRevisionSettings();
  const { saveSettings } = useRevisionActions();
  const [form, setForm] = useState<RevisionSettings | null>(null);
  useEffect(() => { if (settings.data && !form) setForm(settings.data); }, [settings.data, form]);
  if (settings.isLoading || (settings.data && !form)) return <Skeleton className="h-48" />;
  if (settings.error || !form) return <ErrorState error={settings.error} onRetry={() => void settings.refetch()} />;
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const zones = Array.from(new Set([form.timezone, here, ...ZONES].filter(Boolean)));
  const set = (patch: Partial<RevisionSettings>) => setForm({ ...form, ...patch });
  const save = () => saveSettings.mutate({ ...form, reminder_time: form.reminder_time.slice(0, 5) }, {
    onSuccess: (data) => { setForm(data); notify({ kind: 'success', title: t('notify.saved') }); },
    onError: (e) => notify({ kind: 'error', title: (e as Error).message }),
  });
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader icon={<Bell className="h-5 w-5" aria-hidden />} title={t('notify.title')} />
        <CardBody className="space-y-4">
          <label className="flex items-center gap-3 text-sm">
            <Switch checked={form.reminders_enabled} onCheckedChange={(v) => set({ reminders_enabled: v })} label={t('notify.enabled')} />
            <span>{t('notify.enabled')}</span>
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('notify.time')}>{(p) => (
              <Input {...p} type="time" value={form.reminder_time.slice(0, 5)} disabled={!form.reminders_enabled}
                     onChange={(e) => set({ reminder_time: e.target.value })} />
            )}</Field>
            <Field label={t('notify.timezone')}>{(p) => (
              <Select {...p} value={form.timezone} onChange={(e) => set({ timezone: e.target.value })}>
                {zones.map((z) => <option key={z} value={z}>{z}</option>)}
              </Select>
            )}</Field>
            <Field label={t('notify.new_per_day')}>{(p) => (
              <Select {...p} value={form.new_per_day} onChange={(e) => set({ new_per_day: Number(e.target.value) })}>
                {[0, 5, 10, 15, 20, 30, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
              </Select>
            )}</Field>
            <Field label={t('notify.retention')} hint={t('notify.retention_hint')}>{(p) => (
              <Select {...p} value={form.retention} onChange={(e) => set({ retention: Number(e.target.value) })}>
                {[0.8, 0.85, 0.9, 0.95].map((n) => <option key={n} value={n}>{Math.round(n * 100)}%</option>)}
              </Select>
            )}</Field>
          </div>
          <Button onClick={save} loading={saveSettings.isPending}>{t('notify.save')}</Button>
        </CardBody>
      </Card>
      <OwnTiming />
    </div>
  );
}
