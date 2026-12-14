/** The same shape for every lab: See it, Step through it, Try it, Check it. The part is in the address (?part=). */
import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Card, CardBody } from '../../../components/ui/primitives';
import { CheckPart } from './CheckPart';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../components/ui/overlays';
import type { ChangeTask, Task } from '../engine/model';
import type { Rand } from '../engine/rng';
import type { Level } from '../engine/spec';

/** What a lab gives to "Check it": questions, and either a change to predict or a number to guess. */
export interface CheckSource {
  question?: (rand: Rand) => Task | undefined; change?: (rand: Rand) => ChangeTask | undefined; guess?: Task;
  topicLab?: { id: string; title: string }; // a lab the AI designed: the server marks its predictions
}
export interface LabProps { level: Level }

const PARTS = ['see', 'step', 'try', 'check'] as const;
type Part = (typeof PARTS)[number];

export function LabFrame({ labId, level, parts, check }: { labId: string; level: Level; parts: { see: ReactNode; step: ReactNode; try: ReactNode }; check?: CheckSource }) {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const shown: Record<Part, ReactNode> = { ...parts, check: check ? <CheckPart key={level} labId={labId} level={level} check={check} /> : null };
  const open = PARTS.filter((p) => shown[p]);
  const wanted = params.get('part') as Part;
  const part = open.includes(wanted) ? wanted : 'see';
  return (
    <Tabs value={part} onValueChange={(v) => setParams((old) => { const next = new URLSearchParams(old); next.set('part', v); return next; }, { replace: true })}>
      <TabsList label={t('nav.labs')}>{open.map((p) => <TabsTrigger key={p} value={p}>{t(`labs.part.${p}`)}</TabsTrigger>)}</TabsList>
      {open.map((p) => <TabsContent key={p} value={p}>{p === 'check' ? shown[p] : <Card><CardBody className="space-y-5">{shown[p]}</CardBody></Card>}</TabsContent>)}
    </Tabs>
  );
}
