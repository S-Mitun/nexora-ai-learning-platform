/** Articles at night (U5): off until the student switches it on; a few a night, within the daily AI budget. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api';
import { LANGUAGES } from '../../i18n';
import { Field, Select } from '../../components/ui/primitives';
import { Switch } from '../../components/ui/overlays';
import { useToast } from '../../components/ui/toast';

export interface NightSettings {
  enabled: boolean; level: 'easy' | 'moderate' | 'difficult' | 'advanced'; language: string; per_night: number;
}
const KEY = ['syllabus', 'night-articles'] as const;

export function NightArticles() {
  const { t } = useTranslation();
  const { notify } = useToast();
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: KEY, queryFn: () => api.get<NightSettings>('/syllabus/night-articles') });
  const save = useMutation({
    mutationFn: (body: NightSettings) => api.put<NightSettings>('/syllabus/night-articles', body),
    onSuccess: (data) => { qc.setQueryData(KEY, data); notify({ kind: 'success', title: t('night.saved') }); },
    onError: (e) => notify({ kind: 'error', title: (e as Error).message }),
  });
  const s = settings.data;
  if (!s || typeof s.enabled !== 'boolean') return null;
  const set = (patch: Partial<NightSettings>) => save.mutate({ ...s, ...patch });
  return (
    <section aria-label={t('night.title')} className="w-full space-y-3 border-t border-nexora-border pt-3 text-sm">
      <div className="flex items-start gap-3">
        <Switch checked={s.enabled} disabled={save.isPending} onCheckedChange={(enabled) => set({ enabled })} label={t('night.enabled')} />
        <div>
          <p className="font-medium">{t('night.title')}</p>
          <p className="text-xs text-nexora-text-secondary">{s.enabled ? t('night.on') : t('night.text')}</p>
        </div>
      </div>
      {s.enabled && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t('night.level')}>{(p) => (
            <Select {...p} value={s.level} disabled={save.isPending} onChange={(e) => set({ level: e.target.value as NightSettings['level'] })}>
              {(['easy', 'moderate', 'difficult', 'advanced'] as const).map((l) => <option key={l} value={l}>{t(`jobs.level_${l}`)}</option>)}
            </Select>
          )}</Field>
          <Field label={t('night.language')}>{(p) => (
            <Select {...p} value={s.language} disabled={save.isPending} onChange={(e) => set({ language: e.target.value })}>
              {LANGUAGES.map((l) => <option key={l.value} value={`${l.value}-IN`}>{l.native}</option>)}
            </Select>
          )}</Field>
          <Field label={t('night.per_night')}>{(p) => (
            <Select {...p} value={s.per_night} disabled={save.isPending} onChange={(e) => set({ per_night: Number(e.target.value) })}>
              {[1, 2, 3, 4, 6, 8, 10].map((n) => <option key={n} value={n}>{n}</option>)}
            </Select>
          )}</Field>
        </div>
      )}
    </section>
  );
}
