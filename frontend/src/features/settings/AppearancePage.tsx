/** Settings, Appearance (20R): text size, spacing, less movement, stronger focus. Each choice is shown and saved at once. */
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { Accessibility } from 'lucide-react';
import { api } from '../../lib/api';
import { DENSITIES, NORMAL_LOOK, TEXT_SIZES, applyLook, readLook, storedLook, type Appearance } from '../../lib/appearance';
import type { MeWithContext } from '../../types';
import { Button, Card, CardBody, CardHeader, Skeleton } from '../../components/ui/primitives';
import { Switch } from '../../components/ui/overlays';
import { useToast } from '../../components/ui/toast';
import { cn } from '../../lib/cn';
import { keys, useMeContext } from '../academics/hooks';

function Choice<T extends string>({ legend, name, options, value, onChange }: {
  legend: string; name: string; value: T; onChange: (v: T) => void;
  options: { value: T; label: string; hint?: string; className?: string }[];
}) {
  const id = useId();
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium text-nexora-text-main">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <label key={o.value} className={cn('flex min-w-32 cursor-pointer items-start gap-2 rounded-xl border px-3 py-2',
            value === o.value ? 'border-nexora-primary bg-nexora-surface-secondary' : 'border-nexora-border bg-white hover:bg-nexora-surface-subtle')}>
            <input type="radio" name={`${id}-${name}`} value={o.value} checked={value === o.value} className="mt-1"
                   onChange={() => onChange(o.value)} />
            <span>
              <span className={cn('block text-nexora-text-main', o.className ?? 'text-sm')}>{o.label}</span>
              {o.hint && <span className="block text-xs text-nexora-text-secondary">{o.hint}</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const SIZE_CLASS: Record<Appearance['text_size'], string> = { normal: 'text-sm', large: 'text-base', larger: 'text-lg', largest: 'text-xl' };

export function AppearancePage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const me = useMeContext();
  const { notify } = useToast();
  const [look, setLook] = useState<Appearance | null>(null);
  const turn = useRef(0);
  if (me.isLoading) return <Skeleton className="h-64" />;
  const now = look ?? (me.data?.appearance ? readLook(me.data.appearance) : storedLook());

  const choose = async (patch: Partial<Appearance>) => {
    const next = { ...now, ...patch };
    const mine = ++turn.current; // two quick choices: only the answer to the last one counts
    setLook(next);
    applyLook(next);
    try {
      const saved = await api.put<Appearance>('/users/me/appearance', next);
      if (mine === turn.current) qc.setQueryData<MeWithContext>(keys.me, (old) => (old ? { ...old, appearance: saved } : old));
    } catch {
      if (mine === turn.current) notify({ kind: 'error', title: t('look.not_saved'), description: t('look.not_saved_text') });
    }
  };
  const normal = JSON.stringify(now) === JSON.stringify(NORMAL_LOOK);

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader icon={<Accessibility className="h-5 w-5" aria-hidden />} title={t('look.title')} description={t('look.about')} />
        <CardBody className="space-y-6">
          <Choice legend={t('look.text')} name="text" value={now.text_size} onChange={(v) => void choose({ text_size: v })}
                  options={TEXT_SIZES.map((v) => ({ value: v, label: t(`look.text_${v}`), className: SIZE_CLASS[v] }))} />
          <Choice legend={t('look.density')} name="density" value={now.density} onChange={(v) => void choose({ density: v })}
                  options={DENSITIES.map((v) => ({ value: v, label: t(`look.density_${v}`), hint: t(`look.density_${v}_hint`) }))} />
          {([['reduce_motion', 'motion'], ['strong_focus', 'focus']] as const).map(([field, key]) => (
            <div key={field} className="flex items-start gap-3">
              <Switch checked={now[field]} onCheckedChange={(v) => void choose({ [field]: v })} label={t(`look.${key}`)} />
              <div className="min-w-0 text-sm">
                <p className="font-medium text-nexora-text-main">{t(`look.${key}`)}</p>
                <p className="text-nexora-text-secondary">{t(`look.${key}_hint`)}</p>
              </div>
            </div>
          ))}
          {!normal && <Button variant="secondary" onClick={() => void choose(NORMAL_LOOK)}>{t('look.reset')}</Button>}
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={t('look.sample')} />
        <CardBody className="space-y-2">
          <h3 className="text-base font-semibold text-nexora-text-main">{t('look.sample_heading')}</h3>
          <p className="text-sm text-nexora-text-secondary">{t('look.sample_text')}</p>
          <Button variant="secondary" size="sm">{t('look.sample_button')}</Button>
        </CardBody>
      </Card>
    </div>
  );
}
