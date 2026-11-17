/**
 * "What Nexora read" (09R): the document's outline, language, difficulty, OCR quality and safety check, then each
 * page's text as Nexora understood it — headings, paragraphs, lists, tables, pictures and speaker notes.
 * Plain words on screen; the numbers behind them are in tooltips.
 */
import { Fragment, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { BookOpenText, ChevronLeft, ChevronRight, Eye, Languages, ListTree, RefreshCw, ShieldAlert, ShieldCheck, Sparkles } from 'lucide-react';
import type { DocumentElement, DocumentPageInfo, DocumentReading } from '../../types';
import { Alert, Badge, Button, Select, Spinner } from '../../components/ui/primitives';
import { Tooltip } from '../../components/ui/overlays';
import { HelpHint } from '../../components/ui/HelpHint';
import { cn } from '../../lib/cn';
import { useDocument, useDocumentPage, useReadAgain } from './hooks';

const LANG = (code: string | null | undefined) => (code ? `doc.lang_${code.slice(0, 2)}` : '');
/** Below this share no level clearly leads (e.g. slides mixing simple bullets with formal ones): say so honestly. */
const MIXED_BELOW = 0.45;

function Chip({ icon, children, tip }: { icon?: ReactNode; children: ReactNode; tip?: string }) {
  const body = (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-nexora-border bg-white px-2.5 py-1 text-xs text-nexora-text-main">
      {icon}{children}
    </span>
  );
  return tip ? <Tooltip content={tip}><span tabIndex={0} aria-label={tip}>{body}</span></Tooltip> : body;
}

function Overview({ reading }: { reading: DocumentReading }) {
  const { t } = useTranslation();
  const s = reading.summary!;
  const slides = reading.kind === 'pptx';
  const flagged = s.screening?.flagged_pages ?? [];
  const probs = s.level ? Object.entries(s.level.probabilities).map(([k, v]) => `${t(`level.${k}`)} ${Math.round(v * 100)}%`).join(', ') : '';
  return (
    <section aria-label={t('doc.overview')} className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Chip icon={<BookOpenText className="h-3.5 w-3.5 text-nexora-primary" aria-hidden />}>
          {t(slides ? 'doc.slides_read' : 'doc.pages_read', { count: s.page_count })}
        </Chip>
        {s.language && (
          <Chip icon={<Languages className="h-3.5 w-3.5 text-nexora-primary" aria-hidden />}
                tip={s.language_checked_by ? t('doc.checked_by') : undefined}>
            {t('doc.language')}: {t(LANG(s.language))}
            {s.mixed_script_pages > 0 && <span className="text-nexora-text-secondary"> · {t('doc.mixed', { count: s.mixed_script_pages })}</span>}
          </Chip>
        )}
        {s.level ? (
          <Chip icon={<Sparkles className="h-3.5 w-3.5 text-nexora-primary" aria-hidden />} tip={t('doc.level_tip', { list: probs })}>
            {t('doc.level')}: {s.level.confidence >= MIXED_BELOW ? t(`level.${s.level.label}`) : t('doc.level_mixed')}
          </Chip>
        ) : (
          <span className="text-xs text-nexora-text-secondary">{t('doc.level_missing')}</span>
        )}
        {s.ocr.pages > 0 && (
          <Chip tip={s.ocr.confidence != null ? t('doc.ocr_tip', { value: Math.round(s.ocr.confidence * 100) }) : undefined}>
            {t('doc.ocr_pages', { count: s.ocr.pages })}{s.ocr.quality && <> · {t(`doc.quality_${s.ocr.quality}`)}</>}
          </Chip>
        )}
      </div>
      {flagged.length > 0 ? (
        <Alert tone="warning">{t('doc.safety_flagged', { count: flagged.length })} ({flagged.join(', ')})</Alert>
      ) : (
        <p className="flex items-center gap-1.5 text-xs text-nexora-success">
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden />{t('doc.safety_ok')}
          <span className="text-nexora-text-secondary">· {t(s.screening?.by === 'prompt-guard' ? 'doc.safety_by_guard' : 'doc.safety_by_phrases')}</span>
        </p>
      )}
      {s.keyphrases.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-medium text-nexora-text-secondary">{t('doc.keyphrases')}</p>
          <div className="flex flex-wrap gap-1.5">{s.keyphrases.map((k) => <Badge key={k}>{k}</Badge>)}</div>
        </div>
      )}
      {s.furniture_removed > 0 && <p className="text-xs text-nexora-text-secondary">{t('doc.furniture', { count: s.furniture_removed })}</p>}
      {(s.notes ?? []).map((n) => <p key={n} className="text-xs text-nexora-warning">{n}</p>)}
    </section>
  );
}

function Outline({ reading, onPage, current }: { reading: DocumentReading; onPage: (p: number) => void; current: number }) {
  const { t } = useTranslation();
  const s = reading.summary!;
  return (
    <details className="rounded-xl border border-nexora-border bg-nexora-surface-subtle px-3 py-2" open={s.outline.length > 0 && s.outline.length <= 30}>
      <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium text-nexora-text-main">
        <ListTree className="h-4 w-4 text-nexora-primary" aria-hidden />{t('doc.outline')}
        {s.outline.length > 0 && <span className="text-xs font-normal text-nexora-text-secondary">· {t(`doc.outline_${s.outline_source}`)}</span>}
      </summary>
      {s.outline.length === 0 ? <p className="mt-2 text-xs text-nexora-text-secondary">{t('doc.no_outline')}</p> : (
        <ul className="mt-2 max-h-56 space-y-0.5 overflow-y-auto text-sm">
          {s.outline.map((o, i) => (
            <li key={`${o.page}-${i}`} style={{ paddingLeft: `${(o.level - 1) * 14}px` }}>
              <button type="button" onClick={() => onPage(o.page)}
                      className={cn('w-full truncate rounded px-1.5 py-0.5 text-left hover:bg-white',
                        o.page === current && 'text-nexora-primary')}>
                {o.title} <span className="text-xs text-nexora-text-secondary">· {o.page}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}

function Table({ text }: { text: string }) {
  const rows = text.split('\n').map((r) => r.split(' | '));
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-xs">
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className={i === 0 ? 'bg-nexora-surface-secondary font-medium' : ''}>
              {r.map((c, j) => <td key={j} className="border border-nexora-border px-2 py-1">{c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Elements in reading order; consecutive list items are grouped into one list. */
export function PageElements({ elements }: { elements: DocumentElement[] }) {
  const { t } = useTranslation();
  const out: ReactNode[] = [];
  for (let i = 0; i < elements.length; i += 1) {
    const e = elements[i];
    if (e.kind === 'list_item') {
      const items: DocumentElement[] = [];
      while (i < elements.length && elements[i].kind === 'list_item') { items.push(elements[i]); i += 1; }
      i -= 1;
      out.push(<ul key={`l${e.seq}`} className="list-disc space-y-1 pl-5">{items.map((it) => <li key={it.seq}>{it.text}</li>)}</ul>);
    } else if (e.kind === 'heading') {
      const level = e.heading_level ?? 2;
      out.push(<p key={e.seq} role="heading" aria-level={Math.min(level + 3, 6)}
                  className={cn('font-semibold text-nexora-text-main', level === 1 ? 'text-base' : 'text-sm')}>{e.text}</p>);
    } else if (e.kind === 'table') {
      out.push(<Table key={e.seq} text={e.text} />);
    } else if (e.kind === 'figure') {
      out.push(<p key={e.seq} className="text-xs italic text-nexora-text-secondary">{e.text}</p>);
    } else if (e.kind === 'notes') {
      out.push(
        <div key={e.seq} className="rounded-lg border border-dashed border-nexora-border bg-nexora-surface-subtle p-2 text-xs">
          <p className="mb-1 font-medium text-nexora-text-secondary">{t('doc.notes')}</p>{e.text.replace(/^Notes:\s*/, '')}
        </div>,
      );
    } else {
      out.push(<p key={e.seq}>{e.text}</p>);
    }
  }
  return <div className="space-y-2 text-sm leading-relaxed text-nexora-text-main">{out.map((n, i) => <Fragment key={i}>{n}</Fragment>)}</div>;
}

function PageMeta({ info }: { info: DocumentPageInfo }) {
  const { t } = useTranslation();
  const how = info.method === 'ocr'
    ? t('doc.how_read_ocr', { engine: t(`doc.engine_${info.engine ?? 'rapidocr'}`) })
    : t(`doc.how_read_${info.method}`);
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <Chip tip={info.ocr_confidence != null ? t('doc.ocr_tip', { value: Math.round(info.ocr_confidence * 100) }) : undefined}>
        {how}{info.ocr_quality && <> · {t(`doc.quality_${info.ocr_quality}`)}</>}
      </Chip>
      {info.language && <Chip>{t(LANG(info.language))}</Chip>}
      {info.level && (
        <Chip tip={info.level_confidence != null ? `${Math.round(info.level_confidence * 100)}%` : undefined}>
          {t('doc.level')}: {t(`level.${info.level}`)}
        </Chip>
      )}
      {info.flagged && (
        <Badge tone="warning"><ShieldAlert className="mr-1 inline h-3 w-3" aria-hidden />{t('doc.flagged_page')}</Badge>
      )}
      {info.keyphrases.slice(0, 5).map((k) => <Badge key={k}>{k}</Badge>)}
    </div>
  );
}

export function DocumentView({ materialId, page, onPage, onShowOriginal }: {
  materialId: string; page: number; onPage: (p: number) => void; onShowOriginal?: (p: number) => void;
}) {
  const { t } = useTranslation();
  const doc = useDocument(materialId);
  const read = useReadAgain(materialId);
  const reading = doc.data;
  const pages = reading?.pages ?? [];
  const current = pages.some((p) => p.page_no === page) ? page : pages[0]?.page_no ?? 0;
  const detail = useDocumentPage(materialId, current, reading?.status === 'ready');
  const idx = pages.findIndex((p) => p.page_no === current);
  const unit = reading?.kind === 'pptx' ? t('doc.slide') : reading?.kind === 'docx' || reading?.kind === 'txt' ? t('doc.section') : t('doc.page');

  if (doc.isLoading || !reading) return <div className="grid h-40 place-items-center"><Spinner /></div>;
  const again = (
    <Button size="sm" variant="secondary" loading={read.isPending} icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden />}
            onClick={() => read.mutate()}>
      {reading.status === 'not_read' ? t('doc.read_now') : t('doc.read_again')}
    </Button>
  );

  return (
    <div className="space-y-4">
      <HelpHint title={t('doc.how_title')} steps={[t('doc.how_1'), t('doc.how_2'), t('doc.how_3')]} />
      {reading.status === 'not_readable' && <Alert tone="primary">{t('doc.not_readable')}</Alert>}
      {reading.status === 'not_read' && <Alert tone="primary"><span className="mr-3">{t('doc.not_read')}</span>{again}</Alert>}
      {reading.status === 'reading' && <Spinner label={t('doc.reading')} />}
      {reading.status === 'failed' && (
        <Alert tone="danger"><span className="mr-3">{t('doc.failed')} {reading.error}</span>{again}</Alert>
      )}
      {reading.status === 'ready' && reading.summary && (
        <>
          <Overview reading={reading} />
          <Outline reading={reading} onPage={onPage} current={current} />
          {pages.length > 0 && (
            <section className="space-y-3 rounded-xl border border-nexora-border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="ghost" aria-label={t('doc.prev')} disabled={idx <= 0}
                        icon={<ChevronLeft className="h-4 w-4" aria-hidden />} onClick={() => onPage(pages[idx - 1].page_no)} />
                <Select aria-label={t('doc.choose_page')} value={current} onChange={(e) => onPage(Number(e.target.value))} className="w-auto">
                  {pages.map((p) => <option key={p.page_no} value={p.page_no}>{unit} {p.page_no}</option>)}
                </Select>
                <Button size="sm" variant="ghost" aria-label={t('doc.next')} disabled={idx < 0 || idx >= pages.length - 1}
                        icon={<ChevronRight className="h-4 w-4" aria-hidden />} onClick={() => onPage(pages[idx + 1].page_no)} />
                {onShowOriginal && (reading.kind === 'pdf' || reading.kind === 'pptx') && (
                  <Button size="sm" variant="ghost" icon={<Eye className="h-3.5 w-3.5" aria-hidden />} onClick={() => onShowOriginal(current)}>
                    {t('doc.show_original')}
                  </Button>
                )}
              </div>
              {idx >= 0 && <PageMeta info={pages[idx]} />}
              {detail.isLoading ? <Spinner /> : detail.data?.elements.length
                ? <PageElements elements={detail.data.elements} />
                : <p className="text-sm text-nexora-text-secondary">{t('doc.empty_page')}</p>}
            </section>
          )}
          <div>{again}</div>
        </>
      )}
    </div>
  );
}
