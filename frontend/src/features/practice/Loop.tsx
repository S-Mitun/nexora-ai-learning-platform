/** The loop's small parts of a practice test: how sure are you, show the page (counts as help), and after a wrong answer
 *  the way to fix it. Also "Report this question". */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { BookOpenText, Flag, FlaskConical, LifeBuoy } from 'lucide-react';
import type { PracticeAnswer, PracticeQuestion, ReportReason } from '../../types';
import { Badge, Button, buttonClass } from '../../components/ui/primitives';
import { DropdownContent, DropdownItem, DropdownMenu, DropdownTrigger } from '../../components/ui/overlays';
import { useToast } from '../../components/ui/toast';
import { cn } from '../../lib/cn';
import { openOutside } from '../../lib/safeUrl';
import { mistakeLab } from '../gaps/next';
import { usePracticeActions } from './hooks';

export const SURE = [1, 2, 3] as const;

/** One tap. Not asked twice and never required. */
export function HowSure({ value, onChange, disabled }: { value: number | null; onChange: (v: number) => void; disabled?: boolean }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label={t('loop.sure')}>
      <span className="text-sm text-nexora-text-secondary">{t('loop.sure')}</span>
      {SURE.map((v) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} disabled={disabled} onClick={() => onChange(v)}
                className={cn('rounded-full border px-3 py-1 text-xs font-medium', value === v
                  ? 'border-nexora-primary bg-nexora-primary text-white' : 'border-nexora-border bg-white text-nexora-text-main hover:bg-nexora-surface-secondary')}>
          {t(`loop.sure_${v}`)}
        </button>
      ))}
    </div>
  );
}

/** Opens the page a question comes from, before answering. The answer then counts as given with help, and it says so. */
export function ShowPage({ q, used, onShow, openPage }: { q: PracticeQuestion; used: boolean; onShow: () => void; openPage: (id: string, page: number) => void }) {
  const { t } = useTranslation();
  const source = q.sources.find((s) => s.material_id || s.url);
  if (!source) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" variant="ghost" icon={<BookOpenText className="h-4 w-4" aria-hidden />} onClick={() => {
        onShow();
        if (source.material_id) openPage(source.material_id, source.page_from ?? 1); else openOutside(source.url);
      }}>{t('loop.show_page')}</Button>
      <span className="text-xs text-nexora-text-secondary">{used ? t('loop.helped') : t('loop.show_page_note')}</span>
    </div>
  );
}

/** Under a wrong answer: the lab that runs the mistake when the topic has one. */
export function FixIt({ q, answer, topic }: { q: PracticeQuestion; answer?: PracticeAnswer; topic?: string }) {
  const { t } = useTranslation();
  const lab = topic ? mistakeLab(topic) : null;
  const wrong = Boolean(answer) && !answer!.correct && answer!.graded_by !== 'pending';
  return (
    <div className="flex flex-wrap items-center gap-2">
      {answer?.help === 'page' && <Badge tone="warning"><LifeBuoy className="h-3.5 w-3.5" aria-hidden />{t('loop.helped')}</Badge>}
      {wrong && answer?.sure === 3 && <Badge tone="danger">{t('gaps.sure_wrong')}</Badge>}
      {wrong && lab && q.subject_id && (
        <Link to={`/labs/${lab}?subject=${q.subject_id}&topic=${q.topic_id}`} className={buttonClass('primary', 'sm')}>
          <FlaskConical className="h-4 w-4" aria-hidden />{t('gaps.n_run_mistake')}
        </Link>
      )}
    </div>
  );
}

const REASONS: ReportReason[] = ['wrong_key', 'unclear', 'not_in_syllabus', 'other'];

export function ReportQuestion({ q, setId }: { q: PracticeQuestion; setId: string }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const { report } = usePracticeActions();
  const [sent, setSent] = useState(false);
  if (q.reported || sent) return <span className="text-xs text-nexora-text-secondary">{t('loop.reported')}</span>;
  return (
    <DropdownMenu>
      <DropdownTrigger asChild>
        <Button size="sm" variant="ghost" loading={report.isPending} icon={<Flag className="h-3.5 w-3.5" aria-hidden />}>{t('loop.report')}</Button>
      </DropdownTrigger>
      <DropdownContent>
        {REASONS.map((reason) => (
          <DropdownItem key={reason} onSelect={() => report.mutate({ questionId: q.id, setId, reason }, {
            onSuccess: () => { setSent(true); notify({ kind: 'success', title: t('loop.reported') }); },
            onError: (err) => notify({ kind: 'error', title: (err as Error).message }),
          })}>{t(`loop.reason_${reason}`)}</DropdownItem>
        ))}
      </DropdownContent>
    </DropdownMenu>
  );
}
