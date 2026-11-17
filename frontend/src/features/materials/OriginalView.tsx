/**
 * The material exactly as it was uploaded: PDF pages, images, PowerPoint slides (pptx-preview) and Word pages
 * (docx-preview), rendered in the browser from a short-lived private link. The two Office viewers are loaded only
 * when such a file is opened, so they never slow down the rest of Nexora.
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Material } from '../../types';
import { Alert, Button, Spinner } from '../../components/ui/primitives';
import { openMaterialFile } from './hooks';

/** The last few opened Office/text files, so reopening one (or switching tabs) is instant. */
const fileCache = new Map<string, ArrayBuffer | string>();
function remember(key: string, value: ArrayBuffer | string) {
  fileCache.delete(key);
  fileCache.set(key, value);
  while (fileCache.size > 4) fileCache.delete(fileCache.keys().next().value as string);
}

type Previewer = { renderSingleSlide: (i: number) => void; slideCount: number; destroy: () => void };

/** Links inside a rendered Office file must never run script; open real links in a new tab. */
function harden(root: HTMLElement) {
  root.querySelectorAll('a[href]').forEach((a) => {
    const href = a.getAttribute('href') ?? '';
    if (!/^(https?:|mailto:|#)/i.test(href.trim())) a.removeAttribute('href');
    else if (!href.startsWith('#')) { a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener noreferrer'); }
  });
}

/** Height ÷ width of the deck's slides (4:3, 16:9, …) from ppt/presentation.xml, so slides are never cropped. */
async function slideRatio(data: ArrayBuffer): Promise<number> {
  try {
    const { default: JSZip } = await import('jszip');
    const xml = await (await JSZip.loadAsync(data)).file('ppt/presentation.xml')?.async('string');
    const tag = xml ? /<p:sldSz\b[^>]*>/.exec(xml)?.[0] ?? '' : '';  // attribute order varies between apps
    const cx = Number(/\bcx="(\d+)"/.exec(tag)?.[1]);
    const cy = Number(/\bcy="(\d+)"/.exec(tag)?.[1]);
    if (cx > 0 && cy > 0) return cy / cx;
  } catch { /* fall back to widescreen */ }
  return 9 / 16;
}

function SlidesView({ data, slide, onSlide }: { data: ArrayBuffer; slide: number; onSlide: (n: number) => void }) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  const viewer = useRef<Previewer | null>(null);
  const [count, setCount] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const el = box.current;
    if (!el) return undefined;
    void Promise.all([import('pptx-preview'), slideRatio(data)]).then(async ([{ init }, ratio]) => {
      if (cancelled) return;
      const width = el.clientWidth || 640;
      const p = init(el, { width, height: Math.round(width * ratio), mode: 'slide' }) as unknown as Previewer & { load: (b: ArrayBuffer) => Promise<unknown> };
      viewer.current = p;
      await p.load(data);
      if (cancelled) return;
      setCount(p.slideCount);
      p.renderSingleSlide(Math.max(0, Math.min(slide, p.slideCount) - 1));
      harden(el);
    }).catch((e: Error) => setError(e.message));
    return () => { cancelled = true; viewer.current?.destroy(); viewer.current = null; };
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps -- re-render slides only when the file changes

  useEffect(() => {
    if (viewer.current && count) {
      viewer.current.renderSingleSlide(Math.max(0, Math.min(slide, count) - 1));
      if (box.current) harden(box.current);
    }
  }, [slide, count]);

  if (error) return <Alert tone="danger">{t('viewer.failed')} {error}</Alert>;
  return (
    <div className="space-y-2">
      <div ref={box} className="overflow-hidden rounded-xl border border-nexora-border bg-white" data-testid="slides-view" />
      {count > 0 && (
        <div className="flex items-center justify-center gap-2 text-sm">
          <Button size="sm" variant="ghost" aria-label={t('doc.prev')} disabled={slide <= 1}
                  icon={<ChevronLeft className="h-4 w-4" aria-hidden />} onClick={() => onSlide(slide - 1)} />
          <span>{t('viewer.slide_of', { n: Math.min(slide, count), count })}</span>
          <Button size="sm" variant="ghost" aria-label={t('doc.next')} disabled={slide >= count}
                  icon={<ChevronRight className="h-4 w-4" aria-hidden />} onClick={() => onSlide(slide + 1)} />
        </div>
      )}
    </div>
  );
}

function WordView({ data }: { data: ArrayBuffer }) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.innerHTML = '';
    void import('docx-preview')
      .then(({ renderAsync }) => renderAsync(data, el, undefined, {
        inWrapper: true, breakPages: true, ignoreLastRenderedPageBreak: false, renderComments: false,
        renderChanges: false, useBase64URL: true, experimental: false,
      }))
      .then(() => harden(el))
      .catch((e: Error) => setError(e.message));
  }, [data]);
  if (error) return <Alert tone="danger">{t('viewer.failed')} {error}</Alert>;
  return <div ref={box} className="max-h-[70vh] overflow-auto rounded-xl border border-nexora-border bg-nexora-surface-subtle" data-testid="word-view" />;
}

export function OriginalView({ material, page, onPage }: { material: Material; page: number; onPage: (p: number) => void }) {
  const { t } = useTranslation();
  const [link, setLink] = useState<{ url: string; mime: string } | null>(null);
  const [bytes, setBytes] = useState<ArrayBuffer | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const kind = material.kind;
  const office = kind === 'pptx' || kind === 'docx';

  // PDFs reopen at the requested page (the link records where you are); Office files load once and move in place.
  const linkPage = kind === 'pdf' ? page : undefined;
  const cacheKey = `${material.id}:${material.current_version?.id ?? ''}`;
  useEffect(() => {
    setError(null);
    if (material.deleted_at || kind === 'doc' || kind === 'ppt') return;
    const cached = fileCache.get(cacheKey);
    if (cached !== undefined && (office || kind === 'txt')) {
      setLink({ url: '', mime: '' });
      if (typeof cached === 'string') setText(cached); else setBytes(cached);
      return;
    }
    let cancelled = false;
    openMaterialFile(material.id, linkPage).then(async (l) => {
      if (cancelled) return;
      setLink(l);
      if (office || kind === 'txt') {
        const res = await fetch(l.url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = kind === 'txt' ? await res.text() : await res.arrayBuffer();
        remember(cacheKey, body);
        if (cancelled) return;
        if (typeof body === 'string') setText(body); else setBytes(body);
      }
    }).catch((e: Error) => !cancelled && setError(e.message));
    return () => { cancelled = true; };
  }, [material.id, cacheKey, material.deleted_at, kind, linkPage, office]);

  if (kind === 'doc' || kind === 'ppt') return <Alert tone="primary">{t('materials.conversion_later')}</Alert>;
  if (error) return <Alert tone="danger">{t('viewer.failed')} {error}</Alert>;
  if (!link || (office && !bytes) || (kind === 'txt' && text == null)) {
    return <div className="grid h-64 place-items-center"><Spinner label={t('materials.opening')} /></div>;
  }
  if (kind === 'image') return <img src={link.url} alt={material.title} className="max-h-[70vh] w-full rounded-xl border border-nexora-border object-contain" />;
  if (kind === 'pdf') return <iframe title={material.title} src={`${link.url}#page=${page}`} className="h-[70vh] w-full rounded-xl border border-nexora-border" />;
  if (kind === 'pptx') return <SlidesView data={bytes!} slide={page} onSlide={onPage} />;
  if (kind === 'docx') return <WordView data={bytes!} />;
  return <pre className="max-h-[70vh] overflow-auto whitespace-pre-wrap rounded-xl border border-nexora-border bg-white p-4 text-sm">{text}</pre>;
}
