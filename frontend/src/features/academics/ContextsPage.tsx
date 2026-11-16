import { Link } from 'react-router-dom';
import { Archive, ArchiveRestore, CheckCircle2, GraduationCap, Plus, Repeat } from 'lucide-react';
import type { AcademicContext, LearningPreferences } from '../../types';
import { Badge, Button, buttonClass, Card, CardBody, CardHeader, EmptyState, ErrorState, Skeleton } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/toast';
import { useContextAction, useContexts, usePreferences, useSavePreferences } from './hooks';
import { PreferenceToggles } from './PreferenceToggles';

function describe(c: AcademicContext): string {
  const parts = [c.level_name, c.curriculum_name, c.department_name, c.stream];
  if (c.term && c.term_kind && c.term_kind !== 'none') {
    parts.push(`${c.term_kind[0].toUpperCase()}${c.term_kind.slice(1)} ${c.term}`);
  }
  return parts.filter(Boolean).join(' · ');
}

function ContextRow({ ctx }: { ctx: AcademicContext }) {
  const { notify } = useToast();
  const activate = useContextAction('activate');
  const archive = useContextAction('archive');
  const restore = useContextAction('restore');
  const fail = (title: string) => (e: unknown) => notify({ kind: 'error', title, description: (e as Error).message });
  return (
    <li className={`rounded-xl border p-4 ${ctx.is_active ? 'border-nexora-primary bg-nexora-surface-secondary' : 'border-nexora-border bg-white'}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 font-medium text-nexora-text-main">
            {ctx.title}
            {ctx.is_active && <Badge tone="primary"><CheckCircle2 className="w-3.5 h-3.5" aria-hidden /> Active</Badge>}
            {ctx.archived_at && <Badge>Archived</Badge>}
          </p>
          <p className="mt-0.5 text-xs text-nexora-text-secondary">{describe(ctx)}</p>
          <p className="mt-0.5 text-xs text-nexora-text-secondary">
            {ctx.subject_count} subject{ctx.subject_count === 1 ? '' : 's'}{ctx.institution ? ` · ${ctx.institution}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!ctx.is_active && !ctx.archived_at && (
            <Button size="sm" variant="secondary" loading={activate.isPending} icon={<Repeat className="w-3.5 h-3.5" aria-hidden />}
                    onClick={() => activate.mutate(ctx.id, {
                      onSuccess: () => notify({ kind: 'success', title: `Switched to ${ctx.title}` }),
                      onError: fail('Could not switch'),
                    })}>
              Switch to this
            </Button>
          )}
          {!ctx.is_active && !ctx.archived_at && (
            <Button size="sm" variant="ghost" loading={archive.isPending} icon={<Archive className="w-3.5 h-3.5" aria-hidden />}
                    onClick={() => archive.mutate(ctx.id, { onError: fail('Could not archive') })}>Archive</Button>
          )}
          {ctx.archived_at && (
            <Button size="sm" variant="secondary" loading={restore.isPending} icon={<ArchiveRestore className="w-3.5 h-3.5" aria-hidden />}
                    onClick={() => restore.mutate(ctx.id, { onError: fail('Could not restore') })}>Restore</Button>
          )}
        </div>
      </div>
    </li>
  );
}

export function PreferencesCard() {
  const prefs = usePreferences();
  const save = useSavePreferences();
  const { notify } = useToast();
  return (
    <Card>
      <CardHeader title="Learning preferences" description="All three are on by default; at least one must stay enabled. Used to personalise recommendations." />
      <CardBody>
        {prefs.isLoading && <Skeleton className="h-40" />}
        {prefs.isError && <ErrorState error={prefs.error} onRetry={() => void prefs.refetch()} />}
        {prefs.data && (
          <PreferenceToggles value={prefs.data} onChange={(next: LearningPreferences) => save.mutate(next, {
            onSuccess: () => notify({ kind: 'success', title: 'Preferences saved' }),
            onError: (e) => notify({ kind: 'error', title: 'Preferences not saved', description: (e as Error).message }),
          })} />
        )}
      </CardBody>
    </Card>
  );
}

export function ContextsPage() {
  const contexts = useContexts();
  const current = contexts.data?.filter((c) => !c.archived_at) ?? [];
  const archived = contexts.data?.filter((c) => c.archived_at) ?? [];
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader icon={<GraduationCap className="w-5 h-5" aria-hidden />} title="Academic contexts"
                    description="Each context keeps its own subjects, materials, chats and progress. Switching never deletes history."
                    action={<Link to="/onboarding?mode=new" className={buttonClass('primary', 'sm')}><Plus className="w-4 h-4" aria-hidden /> New context</Link>} />
        <CardBody>
          {contexts.isLoading && <div className="space-y-3"><Skeleton className="h-20" /><Skeleton className="h-20" /></div>}
          {contexts.isError && <ErrorState error={contexts.error} onRetry={() => void contexts.refetch()} />}
          {contexts.data?.length === 0 && <EmptyState title="No academic contexts yet" description="Create one to start learning." />}
          <ul className="space-y-3">{current.map((c) => <ContextRow key={c.id} ctx={c} />)}</ul>
          {archived.length > 0 && (
            <>
              <h3 className="mt-6 mb-2 text-sm font-medium text-nexora-text-secondary">Archived</h3>
              <ul className="space-y-3">{archived.map((c) => <ContextRow key={c.id} ctx={c} />)}</ul>
            </>
          )}
        </CardBody>
      </Card>
      <PreferencesCard />
    </div>
  );
}
