/** One visual: its level, its examples, the player, the formulas at Advanced and where the numbers come from. */
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Bookmark, Check } from 'lucide-react';
import { Alert, Badge, Button, Card, CardBody, EmptyState, ErrorState, Field, Input, Skeleton } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/toast';
import { cn } from '../../lib/cn';
import { parse, show } from '../labs/engine/expr';
import type { Level } from '../labs/engine/spec';
import { LevelPicker, MathLine } from '../labs/ui/parts';
import { cnnFrames, runCnn, type CnnState } from './engine/cnn';
import { DATA } from './engine/data';
import { useCnn, useVisualActions } from './hooks';
import { Player } from './Player';
import { checkFormula, OWN, type Visual } from './registry';
import type { CnnAnswer } from './types';
import { CnnView, MapCanvas } from './views/networks';

export interface VisualChoice { level: Level; example: string; formula: string }

export function VisualPage({ visual, choice, onChoice, onBack, subjectId }: {
  visual: Visual; choice: VisualChoice; onChoice: (next: Partial<VisualChoice>) => void; onBack?: () => void; subjectId?: string | null;
}) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const { save } = useVisualActions();
  const { level, formula } = choice;
  const title = t(`visuals.v.${visual.id}.title`);
  const formulaOk = visual.formula && choice.example === OWN && checkFormula(visual, formula) === null;
  const example = visual.examples.includes(choice.example) || formulaOk ? choice.example : visual.examples[0] ?? '';
  const frames = useMemo(() => visual.frames?.(example, formula) ?? [], [visual, example, formula]);
  const key = `${visual.id}|${level}|${example}|${example === OWN ? formula : ''}`;
  useEffect(() => { save.reset(); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps -- a new picture can be saved again
  const keep = () => save.mutate({ visual_id: visual.id, level, example, formula: example === OWN ? formula : null, subject_id: subjectId ?? null },
    { onSuccess: () => notify({ kind: 'success', title: t('visuals.saved') }), onError: (e) => notify({ kind: 'error', title: e.message }) });
  return (
    <div className="space-y-4">
      {onBack && <Button variant="ghost" size="sm" icon={<ArrowLeft className="h-4 w-4" aria-hidden />} onClick={onBack}>{t('visuals.back')}</Button>}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-nexora-text-main">{title}</h2>
          <p className="text-sm text-nexora-text-secondary">{t(`visuals.v.${visual.id}.shows`)}</p>
        </div>
        <Button variant="secondary" size="sm" onClick={keep} loading={save.isPending} disabled={save.isSuccess}
                icon={save.isSuccess ? <Check className="h-4 w-4" aria-hidden /> : <Bookmark className="h-4 w-4" aria-hidden />}>{t(save.isSuccess ? 'visuals.saved' : 'visuals.save')}</Button>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <LevelPicker value={level} onChange={(l) => onChoice({ level: l })} />
        <span className="text-xs text-nexora-text-secondary">{t(`visuals.depth.${level}`)}</span>
      </div>
      {visual.model === 'cnn' ? <DigitNetwork level={level} title={title} example={choice.example} onExample={(e) => onChoice({ example: e })} /> : (
        <>
          <Examples visual={visual} example={example} formula={formula} onChoice={onChoice} />
          <Card><CardBody>
            <Player key={key} frames={frames} level={level} View={visual.View as never} title={title} />
          </CardBody></Card>
        </>
      )}
      {level === 'advanced' && (
        <Card><CardBody className="space-y-2">
          <h3 className="text-sm font-semibold text-nexora-text-main">{t('visuals.formal')}</h3>
          {visual.formal.map((line) => <p key={line} className="overflow-x-auto"><MathLine>{line}</MathLine></p>)}
          <p className="text-sm text-nexora-text-secondary">{t(`visuals.v.${visual.id}.formal`)}</p>
        </CardBody></Card>
      )}
      {visual.model !== 'cnn' && <p className="text-xs text-nexora-text-secondary">{t(visual.network ? 'visuals.cnn.your_browser' : 'visuals.computed')}</p>}
      {visual.data && <DataNote name={visual.data(example)} />}
    </div>
  );
}

function Examples({ visual, example, formula, onChoice }: { visual: Visual; example: string; formula: string; onChoice: (next: Partial<VisualChoice>) => void }) {
  const { t } = useTranslation();
  const [typing, setTyping] = useState(example === OWN);
  const [text, setText] = useState(formula);
  const [problem, setProblem] = useState<string | null>(null);
  if (visual.examples.length < 2 && !visual.formula) return null;
  const draw = () => {
    const wrong = checkFormula(visual, text);
    setProblem(wrong);
    if (!wrong) onChoice({ example: OWN, formula: text });
  };
  const chip = (on: boolean) => cn('rounded-full border px-3 py-1 text-xs font-medium', on ? 'border-nexora-primary bg-nexora-surface-highlight text-nexora-primary' : 'border-nexora-border bg-white text-nexora-text-secondary hover:bg-nexora-surface-secondary');
  return (
    <div className="space-y-3">
      <div role="radiogroup" aria-label={t('visuals.example')} className="flex flex-wrap items-center gap-1.5">
        {visual.examples.map((e) => (
          <button key={e} type="button" role="radio" aria-checked={!typing && example === e} className={chip(!typing && example === e)} onClick={() => { setTyping(false); onChoice({ example: e }); }}>
            {visual.formula ? <MathLine className="text-xs text-inherit">{show(parse(visual.names![e]))}</MathLine> : visual.names?.[e] ?? t(`visuals.ex.${e}`)}
          </button>
        ))}
        {visual.formula && <button type="button" role="radio" aria-checked={typing} className={chip(typing)} onClick={() => setTyping(true)}>{t('visuals.own')}</button>}
      </div>
      {typing && (
        <form className="flex max-w-md flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); draw(); }}>
          <div className="min-w-[12rem] flex-1">
            <Field label={t('visuals.own_label')} hint={t('visuals.own_hint')} error={problem ? t(`visuals.${problem}`) : undefined}>
              {(p) => <Input {...p} value={text} maxLength={200} spellCheck={false} autoCapitalize="none" onChange={(e) => setText(e.target.value)} />}
            </Field>
          </div>
          <Button type="submit" variant="secondary">{t('visuals.use')}</Button>
        </form>
      )}
    </div>
  );
}

function DataNote({ name }: { name: 'iris' | 'wine' }) {
  const { t } = useTranslation();
  const s = DATA[name].source;
  return (
    <p className="text-xs text-nexora-text-secondary">
      {t('visuals.from_data')}: <a href={s.url} target="_blank" rel="noreferrer" className="text-nexora-primary hover:underline">{s.title}</a>, {s.by}. {s.via}. {s.license}.
    </p>
  );
}

type Installed = Extract<CnnAnswer, { installed: true }>;

function DigitNetwork({ level, title, example, onExample }: { level: Level; title: string; example: string; onExample: (e: string) => void }) {
  const { t } = useTranslation();
  const cnn = useCnn();
  if (cnn.isPending) return <div role="status" aria-label={t('visuals.loading')}><Skeleton className="h-64" /></div>;
  if (cnn.isError) return <ErrorState error={cnn.error} onRetry={() => void cnn.refetch()} />;
  if (!cnn.data.installed) {
    const broken = cnn.data.reason === 'broken';
    return <Card><EmptyState title={t(broken ? 'visuals.cnn.broken' : 'visuals.cnn.missing')} description={t(broken ? 'visuals.cnn.broken_text' : 'visuals.cnn.missing_text')} /></Card>;
  }
  return <DigitReader data={cnn.data} level={level} title={title} example={example} onExample={onExample} />;
}

function DigitReader({ data, level, title, example, onExample }: { data: Installed; level: Level; title: string; example: string; onExample: (e: string) => void }) {
  const { t } = useTranslation();
  const { model, digits, card } = data;
  // every digit is read here once: it shows which ones the network gets wrong, and a model that does not fit is refused
  const read = useMemo(() => {
    try {
      return digits.map((d) => { const { probs, stages } = runCnn(model, d.pixels); return { wrong: probs.indexOf(Math.max(...probs)) !== d.label, picture: stages[0] }; });
    } catch { return null; }
  }, [model, digits]);
  const at = Math.max(0, digits.findIndex((d) => String(d.index) === example));
  const frames = useMemo(() => (read ? cnnFrames(model, digits[at]) : []), [read, model, digits, at]);
  if (!read) return <Alert tone="warning" title={t('visuals.cnn.broken')}>{t('visuals.cnn.broken_text')}</Alert>;
  return (
    <div className="space-y-4">
      <div role="radiogroup" aria-label={t('visuals.cnn.digit')} className="flex flex-wrap gap-2">
        {digits.map((d, i) => (
          <button key={d.index} type="button" role="radio" aria-checked={i === at} onClick={() => onExample(String(d.index))} title={read[i].wrong ? t('visuals.cnn.hard') : undefined}
                  aria-label={`${t('visuals.pic.digit', { d: model.classes[d.label] })}${read[i].wrong ? `. ${t('visuals.cnn.hard')}` : ''}`}
                  className={cn('rounded-lg border-2 p-0.5', i === at ? 'border-nexora-primary' : read[i].wrong ? 'border-dashed border-[#C2571A]' : 'border-transparent')}>
            <MapCanvas maps={read[i].picture} at={0} ink className="h-10 w-10" />
          </button>
        ))}
      </div>
      {read[at].wrong && <Badge tone="warning">{t('visuals.cnn.hard')}</Badge>}
      <Card><CardBody><Player<CnnState> key={`${level}|${at}`} frames={frames} level={level} View={CnnView} title={title} /></CardBody></Card>
      <p className="text-xs text-nexora-text-secondary">
        {t('visuals.cnn.card', { n: card.learned_from.toLocaleString('en-IN'), e: card.epochs, p: (card.test_accuracy * 100).toFixed(1), t: card.test_digits.toLocaleString('en-IN') })}{' '}
        {t('visuals.cnn.your_browser')} <a href={card.source} target="_blank" rel="noreferrer" className="text-nexora-primary hover:underline">{card.data}</a>, {card.license}.
      </p>
    </div>
  );
}
