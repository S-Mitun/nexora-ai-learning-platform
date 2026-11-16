import { Link } from 'react-router-dom';
import { Archive, ArchiveRestore, CheckCircle2, Plus, Repeat } from 'lucide-react';
import type { AcademicContext, LearningPreferences } from '../../types';
import { Notice } from '../auth/AuthLayout';
import { useContextAction, useContexts, usePreferences, useSavePreferences } from './hooks';
import { PreferenceToggles } from './PreferenceToggles';

function describe(c: AcademicContext): string {
  const parts = [c.level_name, c.curriculum_name, c.department_name, c.stream];
  if (c.term && c.term_kind && c.term_kind !== 'none') {
    parts.push(`${c.term_kind[0].toUpperCase()}${c.term_kind.slice(1)} ${c.term}`);
  }
  return parts.filter(Boolean).join(' · ');
}

function ContextCard({ ctx }: { ctx: AcademicContext }) {
  const activate = useContextAction('activate');
  const archive = useContextAction('archive');
  const restore = useContextAction('restore');
  const error = activate.error ?? archive.error ?? restore.error;
  const btn = 'inline-flex items-center gap-1 rounded-lg border border-nexora-border px-3 py-1.5 text-xs hover:bg-nexora-surface-subtle disabled:opacity-50';
  return (
    <li className={`rounded-xl border p-4 ${ctx.is_active ? 'border-nexora-primary bg-nexora-surface-secondary' : 'border-nexora-border bg-white'}
                    ${ctx.archived_at ? 'opacity-70' : ''}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-medium text-nexora-text-main flex items-center gap-2">
            {ctx.title}
            {ctx.is_active && <span className="inline-flex items-center gap-1 text-xs text-nexora-primary">
              <CheckCircle2 className="w-4 h-4" aria-hidden /> Active</span>}
            {ctx.archived_at && <span className="text-xs text-nexora-text-secondary">Archived</span>}
          </p>
          <p className="text-xs text-nexora-text-secondary mt-0.5">{describe(ctx)}</p>
          <p className="text-xs text-nexora-text-secondary mt-0.5">
            {ctx.subject_count} subject{ctx.subject_count === 1 ? '' : 's'}
            {ctx.institution ? ` · ${ctx.institution}` : ''}
          </p>
        </div>
        <div className="flex gap-2">
          {!ctx.is_active && !ctx.archived_at && (
            <button type="button" className={btn} disabled={activate.isPending} onClick={() => activate.mutate(ctx.id)}>
              <Repeat className="w-3.5 h-3.5" aria-hidden /> Switch to this
            </button>
          )}
          {!ctx.is_active && !ctx.archived_at && (
            <button type="button" className={btn} disabled={archive.isPending} onClick={() => archive.mutate(ctx.id)}>
              <Archive className="w-3.5 h-3.5" aria-hidden /> Archive
            </button>
          )}
          {ctx.archived_at && (
            <button type="button" className={btn} disabled={restore.isPending} onClick={() => restore.mutate(ctx.id)}>
              <ArchiveRestore className="w-3.5 h-3.5" aria-hidden /> Restore
            </button>
          )}
        </div>
      </div>
      {error && <div className="mt-2"><Notice kind="error">{(error as Error).message}</Notice></div>}
    </li>
  );
}

function PreferencesSection() {
  const prefs = usePreferences();
  const save = useSavePreferences();
  if (!prefs.data) return null;
  return (
    <section className="bg-white border border-nexora-border rounded-2xl p-6 shadow-sm">
      <h2 className="text-base font-semibold text-nexora-text-main">Learning preferences</h2>
      <p className="text-sm text-nexora-text-secondary mb-4">Used to personalise recommendations. Saved instantly.</p>
      <PreferenceToggles value={prefs.data} onChange={(next: LearningPreferences) => save.mutate(next)} />
      {save.isError && <div className="mt-3"><Notice kind="error">{(save.error as Error).message}</Notice></div>}
    </section>
  );
}

export function ContextsPage() {
  const contexts = useContexts();
  const active = contexts.data?.filter((c) => !c.archived_at) ?? [];
  const archived = contexts.data?.filter((c) => c.archived_at) ?? [];
  return (
    <main className="max-w-3xl mx-auto px-4 py-8 space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-nexora-text-main">Academic contexts</h1>
          <p className="text-sm text-nexora-text-secondary">
            Each context has its own subjects, materials, chats and progress. Switching never deletes history.
          </p>
        </div>
        <Link to="/onboarding?mode=new"
              className="inline-flex items-center gap-2 rounded-lg bg-nexora-primary hover:bg-nexora-primary-hover px-3 py-2 text-sm text-white">
          <Plus className="w-4 h-4" aria-hidden /> New context
        </Link>
      </header>
      {contexts.isLoading && <p className="text-sm" role="status">Loading…</p>}
      {contexts.isError && <Notice kind="error">{(contexts.error as Error).message}</Notice>}
      <ul className="space-y-3">{active.map((c) => <ContextCard key={c.id} ctx={c} />)}</ul>
      {archived.length > 0 && (
        <section>
          <h2 className="text-sm font-medium text-nexora-text-secondary mb-2">Archived</h2>
          <ul className="space-y-3">{archived.map((c) => <ContextCard key={c.id} ctx={c} />)}</ul>
        </section>
      )}
      <PreferencesSection />
    </main>
  );
}
