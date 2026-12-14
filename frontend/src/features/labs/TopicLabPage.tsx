/** A lab the AI designed for one topic (/labs/topic/:designId). The plan is checked again here before it is drawn, and
 *  every number comes from our engine. */
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowDown, ArrowUp, FileText } from 'lucide-react';
import { Alert, Badge, Button, Card, CardBody, EmptyState, ErrorState, IconButton, PageHeader, Skeleton } from '../../components/ui/primitives';
import { fileLink } from '../materials/links';
import { labFromSpec } from './engine/fromSpec';
import { num } from './engine/expr';
import { working, type Run } from './engine/model';
import { rng, type Rand } from './engine/rng';
import { computeSpec, readSpec, type LabSpec } from './engine/spec';
import { useLabActions, useLabOpened, useTopicLab } from './hooks';
import { BackToLabs, LabPanel } from './LabPage';
import { FormulaLab } from './labs/ModelLabView';
import type { LabSource, TopicLab } from './types';
import { Diagram } from './ui/Diagram';
import { StepPlayer } from './ui/parts';
import { useWords, Working } from './ui/words';
import { useToast } from '../../components/ui/toast';
import { safeUrl } from '../../lib/safeUrl';

function Source({ source }: { source: LabSource }) {
  const { t } = useWords();
  const pages = source.page_from ? ` · ${t('labs.design.page', { page: source.page_to && source.page_to !== source.page_from ? `${source.page_from}-${source.page_to}` : source.page_from })}` : '';
  const text = `${source.title ?? source.ref}${pages}`;
  if (source.material_id) return <Link className="text-nexora-primary hover:underline" to={fileLink(source.material_id, source.page_from)}>{text}</Link>;
  return safeUrl(source.url) ? <a className="text-nexora-primary hover:underline" href={safeUrl(source.url)} target="_blank" rel="noopener noreferrer nofollow">{text}</a> : <span>{text}</span>;
}

function Steps({ spec, sources, run }: { spec: LabSpec; sources: LabSource[]; run?: Run }) {
  const [at, setAt] = useState(0);
  const step = spec.steps[at];
  const source = sources.find((s) => s.ref === step.cite);
  const lines = run && step.output ? working(run.chain, run.env, step.output).slice(-1) : [];
  return (
    <StepPlayer count={spec.steps.length} index={at} onIndex={setAt} speed={2600}>
      {spec.diagram && <Diagram diagram={spec.diagram} lit={step.nodes} label={spec.title} />}
      <div className="space-y-2 rounded-xl border border-nexora-border bg-nexora-surface-subtle p-4" aria-live="polite">
        <h3 className="font-semibold text-nexora-text-main">{step.title}</h3>
        <p className="text-sm">{step.text}</p>
        {lines.length > 0 && <Working steps={lines} />}
        {source && <p className="flex items-center gap-1.5 text-xs"><FileText className="h-3.5 w-3.5 text-nexora-text-secondary" aria-hidden /><Source source={source} /></p>}
      </div>
    </StepPlayer>
  );
}

/** A start order that is never already right. Drawn from the lab's id, so a reload keeps the same puzzle. */
export function mixed(n: number, rand: Rand): number[] {
  const order = [...Array(n).keys()];
  for (let i = n - 1; i > 0; i -= 1) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  return order.every((x, i) => x === i) ? [...order.slice(1), order[0]] : order;
}

function OrderSteps({ lab, spec }: { lab: TopicLab; spec: LabSpec }) {
  const { t } = useWords();
  const { notify } = useToast();
  const { save } = useLabActions();
  const [order, setOrder] = useState(() => mixed(spec.steps.length, rng([...lab.id].reduce((s, c) => s * 31 + c.charCodeAt(0), 7))));
  const [checked, setChecked] = useState(false);
  const right = order.filter((x, i) => x === i).length;
  const move = (i: number, by: number) => { setChecked(false); setOrder((o) => { const next = [...o]; [next[i], next[i + by]] = [next[i + by], next[i]]; return next; }); };
  return (
    <div className="space-y-3">
      <h3 className="font-semibold">{t('labs.design.order_title')}</h3>
      <p className="text-sm text-nexora-text-secondary">{t('labs.design.order_hint')}</p>
      <ol className="space-y-2">
        {order.map((x, i) => (
          <li key={x} className="flex items-center gap-2 rounded-lg border border-nexora-border bg-white px-3 py-2 text-sm">
            <span className="w-5 text-nexora-text-secondary">{i + 1}</span><span className="min-w-0 flex-1">{spec.steps[x].title}</span>
            <IconButton label={`${t('labs.design.up')}: ${spec.steps[x].title}`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="h-4 w-4" aria-hidden /></IconButton>
            <IconButton label={`${t('labs.design.down')}: ${spec.steps[x].title}`} disabled={i === order.length - 1} onClick={() => move(i, 1)}><ArrowDown className="h-4 w-4" aria-hidden /></IconButton>
          </li>
        ))}
      </ol>
      <Button loading={save.isPending} onClick={() => {
        setChecked(true);
        save.mutate({ lab_key: 'topic_lab', topic_lab_id: lab.id, kind: 'question', help: 'own', level: lab.level, title: `${t('labs.design.order_title')}: ${lab.title}`.slice(0, 200),
          settings: {}, prediction: null, correct: right === order.length, result: { text: t('labs.design.order_some', { right, total: order.length }) } },
        { onError: (err) => notify({ kind: 'error', title: t('labs.check.save_failed'), description: (err as Error).message }) });
      }}>{t('labs.design.order_check')}</Button>
      {checked && <Alert tone={right === order.length ? 'success' : 'warning'}>{right === order.length ? t('labs.design.order_right') : t('labs.design.order_some', { right, total: order.length })}</Alert>}
    </div>
  );
}

function Plan({ lab, spec }: { lab: TopicLab; spec: LabSpec }) {
  const { t } = useWords();
  const model = useMemo(() => (spec.kind === 'model' ? labFromSpec(spec) : null), [spec]);
  useLabOpened('topic_lab', lab.level, lab.subject_id);
  const picture = spec.diagram && <Diagram diagram={spec.diagram} label={spec.title} />;
  return (
    <>
      <LabPanel learn={spec.learn} how={[t(`labs.way.${lab.level}`)]} observe={spec.observe} />
      {model ? (
        <FormulaLab lab={model} level={lab.level} topicLab={{ id: lab.id, title: lab.title }} planned={spec.predict} see={picture ?? undefined} step={(r) => <Steps spec={spec} sources={lab.sources} run={r} />} />
      ) : (
        <div className="space-y-4">
          <Alert>{t('labs.design.process_note')}</Alert>
          <Card><CardBody><Steps spec={spec} sources={lab.sources} /></CardBody></Card>
          <Card><CardBody><OrderSteps lab={lab} spec={spec} /></CardBody></Card>
        </div>
      )}
      <Card className="mt-5">
        <CardBody className="space-y-3 text-sm">
          {spec.assumptions.length > 0 && <div><h2 className="font-semibold">{t('labs.design.assumptions')}</h2><ul className="list-disc pl-5">{spec.assumptions.map((a) => <li key={a}>{a}</li>)}</ul></div>}
          {spec.examples.map((e, i) => {
            const out = spec.outputs.find((o) => o.key === e.output);
            return <p key={i}>{out?.label}: {t('labs.design.examples_ok', { expected: num(e.expected), got: num(computeSpec(spec, e.values)[e.output]) })}</p>;
          })}
          <div><h2 className="font-semibold">{t('labs.design.sources')}</h2><ul className="space-y-1">{lab.sources.map((s) => <li key={s.ref}><Source source={s} /></li>)}</ul></div>
          <p className="text-xs text-nexora-text-secondary">{t('labs.design.designed_by')}{lab.level_match && !['exact', 'unknown'].includes(lab.level_match) && ` ${t('labs.design.level_fallback')}`}</p>
        </CardBody>
      </Card>
    </>
  );
}

export function TopicLabPage() {
  const { t } = useWords();
  const query = useTopicLab(useParams().designId ?? '');
  const lab = query.data?.design;
  const spec = useMemo(() => {
    if (!lab?.spec) return null;
    try { return readSpec(lab.spec); } catch { return null; } // a plan that does not pass here is never drawn
  }, [lab]);
  if (query.isLoading) return <Skeleton className="h-72" />;
  if (query.error || !lab) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  return (
    <>
      <BackToLabs />
      <PageHeader eyebrow={t(`labs.level.${lab.level}`)} title={lab.title}
                  actions={<><Badge tone={lab.outcome === 'model' ? 'primary' : 'neutral'}>{t(lab.outcome === 'none' ? 'labs.design.no_fit' : `labs.design.${lab.outcome}`)}</Badge>
                    <Badge tone={lab.grounding === 'material' ? 'success' : 'warning'}>{t(`labs.design.from_${lab.grounding}`)}</Badge></>} />
      {lab.outcome === 'none' ? <Card><EmptyState title={t('labs.design.no_fit')} description={lab.reason} /></Card>
        : spec ? <Plan lab={lab} spec={spec} /> : <Alert tone="warning">{t('labs.design.broken')}</Alert>}
    </>
  );
}
