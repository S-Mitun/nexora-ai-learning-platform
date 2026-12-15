/** A revision session: front → "Show answer" → Again / Hard / Good / Easy, each button saying when the card comes
 * back. Cards whose next step is minutes away come back later in the same session. Optional read-aloud (Sarvam). */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Volume2, VolumeX } from 'lucide-react';
import { Alert, Button, Card, CardBody, EmptyState, ErrorState, ProgressBar, Skeleton } from '../../components/ui/primitives';
import { Markdown } from '../../components/ui/Markdown';
import { cn } from '../../lib/cn';
import type { RevisionCard, RevisionRating } from '../../types';
import { type AiLanguage, useSpeak } from '../ai/hooks';
import { LevelBadge } from '../practice/QuestionView';
import { gapText, useRevisionActions, useRevisionQueue } from './hooks';
import { SourceLabel, StageBadge } from './RevisionParts';

const RATINGS: RevisionRating[] = ['again', 'hard', 'good', 'easy'];
const SAME_SESSION_S = 20 * 60; // a card due again within 20 minutes is shown again before the session ends
const TONE: Record<RevisionRating, string> = {
  again: 'border-nexora-danger hover:bg-nexora-danger-bg', hard: 'border-nexora-warning hover:bg-nexora-warning-bg',
  good: 'border-nexora-success hover:bg-nexora-success-bg', easy: 'border-nexora-primary hover:bg-nexora-surface-highlight',
};
const SPEECH: Record<string, AiLanguage> = { en: 'en-IN', ta: 'ta-IN', te: 'te-IN' };

/** Plain words for speech: no Markdown marks or LaTeX dollar signs. */
function spoken(text: string): string {
  return text.replace(/[#*_`>|$\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 1500);
}

/** `unfiled`: the session also takes the cards in no subject (a session on the Revision hub's own subject). */
export function ReviewSession({ subjectId, topicId, mode = 'today', unfiled = false, onClose }: {
  subjectId?: string; topicId?: string; mode?: 'today' | 'difficult'; unfiled?: boolean; onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const queue = useRevisionQueue({ subject_id: subjectId, topic_id: topicId, mode, unfiled: unfiled ? 'true' : undefined });
  const { review, finish } = useRevisionActions();
  const speak = useSpeak();
  const [cards, setCards] = useState<RevisionCard[] | null>(null);
  const [index, setIndex] = useState(0);
  const [shown, setShown] = useState(false);
  const [aloud, setAloud] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [summary, setSummary] = useState<{ reviewed: number; forgotten: number; again?: number; minutes: number } | null>(null);
  const started = useRef(new Date().toISOString());
  const shownAt = useRef(Date.now());
  const audio = useRef<HTMLAudioElement | null>(null);

  useEffect(() => { if (queue.data && cards === null) setCards(queue.data.cards); }, [queue.data, cards]);
  const card = cards?.[index];

  const say = useCallback((text: string, language: string) => {
    audio.current?.pause();
    speak.mutateAsync({ text: spoken(text), language: SPEECH[language] ?? 'en-IN' })
      .then((url) => {
        const player = new Audio(url);
        player.onended = () => URL.revokeObjectURL(url);
        audio.current = player;
        void player.play().catch(() => undefined);
      })
      .catch(() => undefined); // read-aloud is a help; the card is on screen either way
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => () => audio.current?.pause(), []);
  useEffect(() => { // read the front when a card appears
    if (aloud && card && !shown) say(card.front, card.language);
  }, [aloud, card, shown, say]);

  const reveal = () => {
    setShown(true);
    if (aloud && card) say(card.back, card.language);
  };

  const end = useCallback(() => {
    finish.mutate({ started_at: started.current, subject_id: subjectId ?? null }, {
      onSuccess: (data) => setSummary(data),
      onError: () => setSummary({ reviewed: 0, forgotten: 0, minutes: 0 }),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subjectId]);

  const rate = (rating: RevisionRating) => {
    if (!card || !cards || review.isPending) return;
    review.mutate({ id: card.id, rating, duration_ms: Math.min(Date.now() - shownAt.current, 3_600_000) }, {
      onSuccess: (data) => {
        const next = data.interval_s <= SAME_SESSION_S ? [...cards, data.card] : cards;
        setNote(data.interval_s <= SAME_SESSION_S ? t('revision.back_soon', { when: gapText(data.interval_s, i18n.language) }) : null);
        setCards(next);
        if (index + 1 >= next.length) { end(); return; }
        setIndex(index + 1);
        setShown(false);
        shownAt.current = Date.now();
      },
    });
  };

  useEffect(() => { // Space / Enter shows the answer, 1-4 choose
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (summary || !card || (el && ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))) return;
      if (!shown && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); reveal(); return; }
      const n = Number(e.key);
      if (shown && n >= 1 && n <= 4) { e.preventDefault(); rate(RATINGS[n - 1]); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (queue.isLoading || (queue.data && cards === null)) return <Skeleton className="h-64" />;
  if (queue.error) return <ErrorState error={queue.error} onRetry={() => void queue.refetch()} />;
  if (summary || finish.isPending) {
    return (
      <Card>
        <CardBody className="space-y-3 text-center">
          <CheckCircle2 className="mx-auto h-10 w-10 text-nexora-success" aria-hidden />
          <h2 className="text-lg font-semibold">{t('revision.done_title')}</h2>
          {summary && <p className="text-sm text-nexora-text-secondary">{t('revision.done_text', { count: summary.reviewed, minutes: summary.minutes })}</p>}
          {/* "Again" (I forgot) on any card, new ones included — not only lapses of learned cards */}
          {summary && (summary.again ?? summary.forgotten) > 0 && (
            <p className="text-sm text-nexora-text-secondary">{t('revision.done_forgot', { count: summary.again ?? summary.forgotten })}</p>
          )}
          <div className="flex justify-center gap-2">
            <Button variant="secondary" onClick={onClose}>{t('revision.done_back')}</Button>
          </div>
        </CardBody>
      </Card>
    );
  }
  if (!cards || cards.length === 0 || !card) {
    return <EmptyState title={t('revision.empty_session')} action={<Button variant="secondary" onClick={onClose}>{t('revision.done_back')}</Button>} />;
  }

  return (
    <div className="space-y-3" data-testid="review-session">
      <div className="flex flex-wrap items-center gap-2 text-sm text-nexora-text-secondary">
        <span>{t('revision.card_n', { n: index + 1, total: cards.length })}</span>
        <div className="min-w-[8rem] flex-1"><ProgressBar value={index} max={cards.length} label={t('revision.card_n', { n: index + 1, total: cards.length })} /></div>
        <Button size="sm" variant="ghost" aria-pressed={aloud} loading={speak.isPending}
          icon={aloud ? <Volume2 className="h-4 w-4" aria-hidden /> : <VolumeX className="h-4 w-4" aria-hidden />}
          onClick={() => { setAloud((a) => !a); audio.current?.pause(); }}>{t('revision.read_aloud')}</Button>
        <Button size="sm" variant="secondary" onClick={end}>{t('revision.stop')}</Button>
      </div>
      {note && <Alert tone="primary">{note}</Alert>}
      <Card>
        <CardBody className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {card.origin === 'ai' && <LevelBadge level={card.level} />}
            <StageBadge card={card} />
            <SourceLabel card={card} />
          </div>
          <div className="text-lg font-medium text-nexora-text-main" lang={card.language}><Markdown text={card.front} /></div>
          {shown ? (
            <div className="border-t border-nexora-border pt-4" lang={card.language} data-testid="card-back"><Markdown text={card.back} /></div>
          ) : (
            <Button onClick={reveal}>{t('revision.show_answer')}</Button>
          )}
        </CardBody>
      </Card>
      {shown && (
        <div className="space-y-2">
          <p className="text-sm font-medium">{t('revision.how_well')}</p>
          <div className="grid gap-2 sm:grid-cols-4">
            {RATINGS.map((r, i) => {
              const when = card.preview ? gapText(card.preview[r], i18n.language) : '';
              return (
                <button key={r} type="button" disabled={review.isPending} onClick={() => rate(r)}
                  aria-label={t('revision.comes_back', { rating: t(`revision.r_${r}`), when })}
                  className={cn('rounded-xl border bg-nexora-surface-main p-3 text-left transition-colors disabled:opacity-50', TONE[r])}>
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="font-semibold">{t(`revision.r_${r}`)}</span>
                    <kbd className="text-[10px] text-nexora-text-secondary">{i + 1}</kbd>
                  </span>
                  <span className="block text-xs text-nexora-text-secondary">{t(`revision.rh_${r}`)}</span>
                  <span className="block text-xs font-medium text-nexora-text-main">{when}</span>
                </button>
              );
            })}
          </div>
          <p className="text-xs text-nexora-text-secondary">{t('revision.keys')}</p>
        </div>
      )}
    </div>
  );
}
