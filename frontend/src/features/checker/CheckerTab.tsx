/** The checker of the Labs hub (25R), one component to mount: <CheckerTab subjectId={...} />. No AI: algebra, test points
 * and unit rules only. */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Trash2 } from 'lucide-react';
import { Button, Card, CardBody, CardHeader } from '../../components/ui/primitives';
import { cn } from '../../lib/cn';
import { relativeTime } from '../workspace/activity';
import { NumberCheck } from './NumberCheck';
import { StepsCheck } from './StepsCheck';
import { useChecker, useCheckHistory, type SavedCheck } from './hooks';

export function CheckerTab({ subjectId }: { subjectId?: string }) {
  const { t, i18n } = useTranslation();
  const [mode, setMode] = useState<'steps' | 'number'>('steps');
  const [saved, setSaved] = useState<SavedCheck | null>(null);
  const history = useCheckHistory();
  const { open, remove } = useChecker();
  const show = (id: string) => open.mutate(id, { onSuccess: ({ check }) => { setSaved(check); setMode(check.kind); } });
  const rows = history.data?.checks ?? [];
  return (
    <div className="space-y-4">
      <p className="text-sm text-nexora-text-secondary">{t('checker.about')}</p>
      <div className="flex flex-wrap gap-2" role="group" aria-label={t('checker.title')}>
        {(['steps', 'number'] as const).map((m) => (
          <button key={m} type="button" aria-pressed={mode === m} onClick={() => { setMode(m); setSaved(null); }}
            className={cn('rounded-lg border px-4 py-2 text-sm font-medium', mode === m ? 'border-nexora-primary bg-nexora-surface-highlight' : 'border-nexora-border')}>
            {t(`checker.mode_${m}`)}
          </button>
        ))}
      </div>
      {mode === 'steps'
        ? <StepsCheck key={saved?.id ?? 'new'} subjectId={subjectId} saved={saved?.kind === 'steps' ? saved : undefined} />
        : <NumberCheck key={saved?.id ?? 'new'} subjectId={subjectId} saved={saved?.kind === 'number' ? saved : undefined} />}
      {rows.length > 0 && (
        <Card>
          <CardHeader title={t('checker.history')} />
          <CardBody>
            <ul className="divide-y divide-nexora-border text-sm">
              {rows.map((row) => (
                <li key={row.id} className="flex items-center gap-2 py-2">
                  <button type="button" className="min-w-0 flex-1 truncate text-left hover:text-nexora-primary" onClick={() => show(row.id)}><code>{row.title}</code></button>
                  <span className="text-xs text-nexora-text-secondary">{t(`checker.mode_${row.kind}`)} · {relativeTime(row.created_at, i18n.language)}</span>
                  <Button size="sm" variant="ghost" aria-label={`${t('checker.delete')}: ${row.title}`} icon={<Trash2 className="h-4 w-4" aria-hidden />} onClick={() => remove.mutate(row.id)} />
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      )}
    </div>
  );
}
