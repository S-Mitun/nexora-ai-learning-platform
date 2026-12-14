/** Lab cards: title, what it teaches, and the syllabus topics it belongs to. */
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Atom, Binary, BrainCircuit, ChartScatter, CircuitBoard, FlaskConical, Sigma, type LucideIcon } from 'lucide-react';
import { Badge } from '../../components/ui/primitives';
import type { Discipline } from './engine/model';
import type { LabEntry } from './registry';

export const DISCIPLINE_ICON: Record<Discipline, LucideIcon> = {
  physics: Atom, chemistry: FlaskConical, maths: Sigma, cs: Binary, data: ChartScatter, ai: BrainCircuit, engineering: CircuitBoard,
};

export function labLink(id: string, subjectId?: string): string {
  return `/labs/${id}${subjectId ? `?subject=${subjectId}` : ''}`;
}

export function LabCard({ lab, topics, subjectId }: { lab: LabEntry; topics?: string[]; subjectId?: string }) {
  const { t } = useTranslation();
  const Icon = DISCIPLINE_ICON[lab.discipline];
  return (
    <Link to={labLink(lab.id, subjectId)} className="flex h-full flex-col gap-2 rounded-2xl border border-nexora-border bg-white p-4 shadow-card transition-colors hover:bg-nexora-surface-subtle">
      <span className="flex items-start gap-2">
        <Icon className="mt-0.5 h-5 w-5 shrink-0 text-nexora-primary" aria-hidden />
        <span className="font-semibold text-nexora-text-main">{t(`labs.lab.${lab.id}.title`)}</span>
      </span>
      <span className="text-sm text-nexora-text-secondary">{t(`labs.lab.${lab.id}.learn`)}</span>
      {topics && topics.length > 0 && (
        <span className="mt-auto flex flex-wrap gap-1 pt-1">
          {topics.slice(0, 3).map((x) => <Badge key={x} tone="primary" className="max-w-full"><span className="truncate">{x}</span></Badge>)}
          {topics.length > 3 && <Badge>+{topics.length - 3}</Badge>}
        </span>
      )}
    </Link>
  );
}
