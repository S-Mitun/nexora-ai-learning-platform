/** Two things side by side (18R). Every cell shows where it comes from, or says that the sources do not cover it. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Trash2 } from 'lucide-react';
import { Alert, Badge, Button, Card, CardBody, EmptyState, ErrorState, Field, IconButton, Input, Select, Skeleton } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/toast';
import { renderMath } from '../../components/ui/mathLite';
import type { Level } from '../labs/engine/spec';
import { LevelPicker } from '../labs/ui/parts';
import { useSubjects } from '../subjects/hooks';
import { useComparisons, useVisualActions } from './hooks';
import type { Cell, Comparison, Language, VisualSource } from './types';

export const uiLanguage = (lng: string): Language => (lng === 'ta' || lng === 'te' ? lng : 'en');

/** "Your pages: DS book, p. 4" as a link to the page, or the open source with its licence. */
export function SourceLink({ source }: { source: VisualSource }) {
  const { t } = useTranslation();
  if (source.material_id) {
    const page = source.page_from;
    return (
      <Link to={`/subjects?tab=files&open=${source.material_id}${page ? `&page=${page}` : ''}`} className="text-nexora-primary hover:underline">
        {source.title}{page ? `, ${t('visuals.cmp.page', { page })}` : ''}
      </Link>
    );
  }
  // only a web address is ever made into a link
  const url = source.url && /^https?:\/\//i.test(source.url) ? source.url : null;
  return <>{url ? <a href={url} target="_blank" rel="noreferrer" className="text-nexora-primary hover:underline">{source.title ?? url}</a> : source.title}{source.license && ` (${source.license})`}</>;
}

/** Maths between $…$ is written as maths, the rest as plain text. */
const rich = (text: string, key: string) => text.split(/(\$[^$]+\$)/).map((part, i) => (/^\$[^$]+\$$/.test(part) ? <span key={i}>{renderMath(part.slice(1, -1), `${key}${i}`)}</span> : part));

function CellBox({ cell, source, place }: { cell: Cell | null; source?: VisualSource; place: string }) {
  const { t } = useTranslation();
  if (!cell) return <span className="text-sm italic text-nexora-text-secondary">{t('visuals.cmp.not_covered')}</span>;
  return (
    <div className="space-y-1">
      <p className="text-sm text-nexora-text-main">{rich(cell.text, place)}</p>
      <details className="text-xs text-nexora-text-secondary">
        <summary className="cursor-pointer"><Badge tone={cell.origin === 'material' ? 'primary' : 'warning'}>{t(cell.origin === 'material' ? 'visuals.cmp.material' : 'visuals.cmp.openly')}</Badge> {cell.ref}</summary>
        <p className="mt-1">{t('visuals.cmp.quote')}: “{cell.quote}”</p>
        {source && <p className="mt-0.5"><SourceLink source={source} /></p>}
      </details>
    </div>
  );
}

export function ComparisonTable({ comparison: c }: { comparison: Comparison }) {
  const { t } = useTranslation();
  const source = (cell: Cell | null) => (cell ? c.sources.find((s) => s.ref === cell.ref) : undefined);
  const gaps = c.rows.reduce((n, r) => n + (r.a ? 0 : 1) + (r.b ? 0 : 1), 0);
  const head = (name: string, kind: 'a' | 'b') => <>{c.kind === 'old_new' && <span className="block text-xs font-normal text-nexora-text-secondary">{t(kind === 'a' ? 'visuals.cmp.old' : 'visuals.cmp.new')}</span>}{name}</>;
  return (
    <div className="space-y-3">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[34rem] border-collapse text-left align-top">
          <caption className="sr-only">{t('visuals.cmp.caption', { a: c.a, b: c.b })}</caption>
          <thead>
            <tr className="border-b-2 border-nexora-border text-sm text-nexora-text-main">
              <th scope="col" className="w-1/5 py-2 pr-3 font-medium">{t('visuals.cmp.aspect')}</th>
              <th scope="col" className="w-2/5 py-2 pr-3 font-semibold">{head(c.a, 'a')}</th>
              <th scope="col" className="w-2/5 py-2 font-semibold">{head(c.b, 'b')}</th>
            </tr>
          </thead>
          <tbody>
            {c.rows.map((r, i) => (
              <tr key={r.aspect} className="border-b border-nexora-border align-top">
                <th scope="row" className="py-3 pr-3 text-sm font-medium text-nexora-text-main">{r.aspect}</th>
                <td className="py-3 pr-3"><CellBox cell={r.a} source={source(r.a)} place={`a${i}`} /></td>
                <td className="py-3"><CellBox cell={r.b} source={source(r.b)} place={`b${i}`} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {gaps > 0 && <p className="text-xs text-nexora-text-secondary">{t('visuals.cmp.gaps', { count: gaps })}</p>}
      {c.level_match === 'nearest' && <p className="text-xs text-nexora-text-secondary">{t('visuals.cmp.level_fallback')}</p>}
      <div className="text-xs text-nexora-text-secondary">
        <p>{t('visuals.cmp.made_from')}</p>
        <h4 className="mt-2 font-medium text-nexora-text-main">{t('visuals.cmp.sources')}</h4>
        <ul className="space-y-0.5">{c.sources.map((s) => <li key={s.ref}>{s.ref}: <SourceLink source={s} /></li>)}</ul>
      </div>
    </div>
  );
}

export function ComparePanel({ subjectId, onSubject, level, onLevel }: { subjectId: string; onSubject?: (id: string) => void; level: Level; onLevel: (l: Level) => void }) {
  const { t, i18n } = useTranslation();
  const { notify } = useToast();
  const subjects = useSubjects();
  const list = useComparisons(subjectId || undefined);
  const { compare, removeComparison } = useVisualActions();
  const [kind, setKind] = useState<'versus' | 'old_new'>('versus');
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const plain = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
  const make = () => {
    const wrong = !plain(a) || !plain(b) ? 'short' : plain(a) === plain(b) ? 'same' : null;
    setProblem(wrong);
    if (wrong) return;
    compare.mutate({ a: a.trim(), b: b.trim(), kind, level, language: uiLanguage(i18n.language), subject_id: subjectId || null }, { onSuccess: (r) => setOpen(r.comparison.id) });
  };
  const rows = list.data?.comparisons ?? [];
  const fresh = compare.data?.comparison;
  const all = fresh && !rows.some((c) => c.id === fresh.id) && !removeComparison.isSuccess ? [fresh, ...rows] : rows;
  return (
    <div className="space-y-5">
      <Card><CardBody className="space-y-4">
        <div>
          <h2 className="text-base font-semibold text-nexora-text-main">{t('visuals.cmp.title')}</h2>
          <p className="text-sm text-nexora-text-secondary">{t('visuals.cmp.text')}</p>
        </div>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); make(); }}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t(kind === 'versus' ? 'visuals.cmp.a' : 'visuals.cmp.old')}>{(p) => <Input {...p} value={a} maxLength={80} placeholder={t('visuals.cmp.a_hint')} onChange={(e) => setA(e.target.value)} />}</Field>
            <Field label={t(kind === 'versus' ? 'visuals.cmp.b' : 'visuals.cmp.new')}>{(p) => <Input {...p} value={b} maxLength={80} placeholder={t('visuals.cmp.b_hint')} onChange={(e) => setB(e.target.value)} />}</Field>
            <Field label={t('visuals.dia.kind')}>{(p) => (
              <Select {...p} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
                <option value="versus">{t('visuals.cmp.versus')}</option>
                <option value="old_new">{t('visuals.cmp.old_new')}</option>
              </Select>
            )}</Field>
            {onSubject && (
              <Field label={t('visuals.subject')}>{(p) => (
                <Select {...p} value={subjectId} onChange={(e) => onSubject(e.target.value)}>
                  <option value="">{t('visuals.all_subjects')}</option>
                  {subjects.data?.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </Select>
              )}</Field>
            )}
          </div>
          <LevelPicker value={level} onChange={onLevel} />
          <Button type="submit" loading={compare.isPending}>{t(compare.isPending ? 'visuals.cmp.making' : 'visuals.cmp.make')}</Button>
          {problem && <p role="alert" className="text-sm text-nexora-danger">{t(`visuals.cmp.${problem}`)}</p>}
          {compare.isError && <Alert tone="danger">{compare.error.message}</Alert>}
        </form>
      </CardBody></Card>
      <section className="space-y-3" aria-labelledby="cmp-mine">
        <h2 id="cmp-mine" className="text-sm font-semibold text-nexora-text-main">{t('visuals.cmp.mine')}</h2>
        {list.isPending ? <Skeleton className="h-24" /> : list.isError ? <ErrorState error={list.error} onRetry={() => void list.refetch()} />
          : all.length === 0 ? <Card><EmptyState title={t('visuals.cmp.none')} /></Card> : all.map((c) => (
            <Card key={c.id}><CardBody className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <button type="button" aria-expanded={open === c.id} onClick={() => setOpen(open === c.id ? null : c.id)} className="min-w-0 text-left font-medium text-nexora-text-main hover:text-nexora-primary">
                  {c.a} · {c.b} <Badge className="ml-1">{t(`labs.level.${c.level}`)}</Badge>
                </button>
                <IconButton label={t('visuals.cmp.delete')} onClick={() => { if (window.confirm(t('visuals.cmp.confirm_delete'))) removeComparison.mutate(c.id, { onSuccess: () => notify({ kind: 'success', title: t('visuals.cmp.deleted') }) }); }}><Trash2 className="h-4 w-4" aria-hidden /></IconButton>
              </div>
              {open === c.id && <ComparisonTable comparison={c} />}
            </CardBody></Card>
          ))}
      </section>
    </div>
  );
}
