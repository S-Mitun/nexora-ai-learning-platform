/** Notes › "Turn into revision cards": AI cards from the saved note, linked to it. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Layers } from 'lucide-react';
import { Alert, Button, buttonClass, Field, Select } from '../../components/ui/primitives';
import { Dialog } from '../../components/ui/overlays';
import { cn } from '../../lib/cn';
import type { PracticeLevel, RevisionMade } from '../../types';
import { useRevisionActions } from './hooks';
import { LEVELS, MadeSummary } from './RevisionParts';

export function NoteToCards({ noteId, disabled }: { noteId: string; disabled?: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [level, setLevel] = useState<PracticeLevel>('moderate');
  const [count, setCount] = useState(10);
  const [made, setMade] = useState<RevisionMade['made'] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { fromNote } = useRevisionActions();
  const make = () => {
    setError(null);
    fromNote.mutate({ noteId, level, count }, { onSuccess: (data) => setMade(data.made), onError: (e) => setError((e as Error).message) });
  };
  return (
    <>
      <Button size="sm" variant="ghost" icon={<Layers className="h-3.5 w-3.5" aria-hidden />} disabled={disabled}
              onClick={() => { setMade(null); setError(null); setOpen(true); }}>{t('revision.from_note')}</Button>
      <Dialog open={open} onOpenChange={setOpen} title={t('revision.from_note')} description={t('revision.from_note_text')}
        footer={made
          ? <Link to={`/revision?tab=cards&note=${noteId}`} className={buttonClass('primary')}>{t('revision.tab_cards')}</Link>
          : <>
              <Button variant="secondary" onClick={() => setOpen(false)}>{t('revision.cancel')}</Button>
              <Button onClick={make} loading={fromNote.isPending}>{t('revision.make')}</Button>
            </>}>
        <div className="space-y-3">
          <fieldset>
            <legend className="mb-2 text-sm font-medium">{t('revision.level')}</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {LEVELS.map((lv) => (
                <label key={lv} className={cn('cursor-pointer rounded-lg border p-2 text-sm',
                  level === lv ? 'border-nexora-primary bg-nexora-surface-highlight' : 'border-nexora-border')}>
                  <input type="radio" name="note-card-level" className="sr-only" checked={level === lv} onChange={() => setLevel(lv)} />
                  <span className="block font-medium">{t(`revision.l_${lv}`)}</span>
                  <span className="block text-xs text-nexora-text-secondary">{t(`revision.lh_${lv}`)}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <Field label={t('revision.count')}>{(p) => (
            <Select {...p} value={count} onChange={(e) => setCount(Number(e.target.value))}>
              {[5, 10, 15, 20].map((n) => <option key={n} value={n}>{n}</option>)}
            </Select>
          )}</Field>
          {fromNote.isPending && <p className="text-sm text-nexora-text-secondary" role="status">{t('revision.making')}</p>}
          {error && <Alert tone="danger">{error}</Alert>}
          {made && <MadeSummary made={made} />}
        </div>
      </Dialog>
    </>
  );
}
