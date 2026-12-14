/** One lab (/labs/:labId): the level, what you will learn, how to use it, what to observe, and the lab itself. */
import { Suspense } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Eye, GraduationCap, MousePointerClick } from 'lucide-react';
import { buttonClass, Card, EmptyState, PageHeader, Skeleton } from '../../components/ui/primitives';
import { LEVELS, type Level } from './engine/spec';
import { useLabOpened } from './hooks';
import { labEntry, type LabEntry } from './registry';
import { LevelPicker } from './ui/parts';

/** The level in the address (?level=), shared by every lab page. */
export function useLevel(): [Level, (l: Level) => void] {
  const [params, setParams] = useSearchParams();
  const level = LEVELS.find((l) => l === params.get('level')) ?? 'moderate';
  return [level, (l) => setParams((old) => { const next = new URLSearchParams(old); next.set('level', l); return next; }, { replace: true })];
}

export function BackToLabs() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const subject = params.get('subject');
  return <Link to={subject ? `/labs?subject=${subject}` : '/labs'} className="mb-3 inline-flex items-center gap-1.5 text-sm text-nexora-primary hover:underline"><ArrowLeft className="h-4 w-4" aria-hidden /> {t('labs.back')}</Link>;
}

export function LabPanel({ learn, how, observe }: { learn: string[]; how: string[]; observe: string[] }) {
  const { t } = useTranslation();
  return (
    <div className="mb-5 grid gap-3 md:grid-cols-3">
      {([['learn', learn, GraduationCap], ['how', how, MousePointerClick], ['observe', observe, Eye]] as const).map(([key, lines, Icon]) => (
        <Card key={key} className="p-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-nexora-text-main"><Icon className="h-4 w-4 text-nexora-primary" aria-hidden />{t(`labs.panel.${key}`)}</h2>
          {lines.map((l, i) => <p key={i} className="mt-1 text-sm text-nexora-text-secondary">{l}</p>)}
        </Card>
      ))}
    </div>
  );
}

function Lab({ lab }: { lab: LabEntry }) {
  const { t } = useTranslation();
  const [level, setLevel] = useLevel();
  const [params] = useSearchParams();
  useLabOpened(lab.id, level, params.get('subject') ?? undefined);
  const words = `labs.lab.${lab.id}`;
  return (
    <>
      <BackToLabs />
      <PageHeader eyebrow={t(`labs.d.${lab.discipline}`)} title={t(`${words}.title`)} actions={<LevelPicker value={level} onChange={setLevel} />} />
      <LabPanel learn={[t(`${words}.learn`)]} how={[t(`${words}.how`), t(`labs.way.${level}`)]} observe={[t(`${words}.o_${level}`)]} />
      <Suspense fallback={<Skeleton className="h-72" />}><lab.Component key={lab.id} id={lab.id} level={level} /></Suspense>
    </>
  );
}

export function LabPage() {
  const { t } = useTranslation();
  const lab = labEntry(useParams().labId);
  if (!lab) return <Card><EmptyState title={t('labs.not_found')} action={<Link to="/labs" className={buttonClass('secondary')}>{t('labs.see_all')}</Link>} /></Card>;
  return <Lab key={lab.id} lab={lab} />;
}
