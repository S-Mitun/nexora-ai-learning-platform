/**
 * The material exactly as it was uploaded. PDFs and images open directly. PowerPoint and Word files (also old
 * .ppt/.doc) are shown from the PDF that PowerPoint/Word or LibreOffice made of them on the server - exactly as the
 * author made them. Until that exact view is ready (or when no converter is installed) a quick in-browser preview
 * (pptx-preview / docx-preview) is shown and labelled as approximate. Those viewers load only when needed.
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Material } from '../../types';
import { Alert, Button, Spinner } from '../../components/ui/primitives';
import { api } from '../../lib/api';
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

type Rendition = { status: 'missing' | 'pending' | 'ready' | 'failed' | 'unavailable'; url: string | null; available: boolean; slides?: number };

/** Slides of the exact view as pictures (drawn from the PowerPoint/LibreOffice PDF): one clean slide at a time,
 * with the previous/next slides loaded ahead so moving between them is instant. Arrow keys move too. */
function ExactSlides({ materialId, title, page, onPage }: {
  materialId: string; title: string; page: number; onPage: (p: number) => void;
}) {
  const { t } = useTranslation();
  const [urls, setUrls] = useState<(string | null)[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    api.get<{ count: number; urls: (string | null)[] }>(`/materials/${materialId}/slides`)
      .then((r) => { if (!cancelled) setUrls(r.urls); })
      .catch((e: Error) => !cancelled && setError(e.message));
    return () => { cancelled = true; };
  }, [materialId]);
  const count = urls?.length ?? 0;
  const n = count ? Math.min(Math.max(page, 1), count) : 1;
  useEffect(() => {  // load the neighbours ahead
    for (const i of [n, n - 2]) if (urls?.[i]) { const img = new Image(); img.src = urls[i]!; }
  }, [n, urls]);
  if (error) return <Alert tone="danger">{t('viewer.failed')} {error}</Alert>;
  if (!urls) return <div className="grid h-64 place-items-center"><Spinner label={t('materials.opening')} /></div>;
  return (
    <div className="space-y-2 outline-none" tabIndex={0} aria-label={title}
         onKeyDown={(e) => {
           if (e.key === 'ArrowRight' && n < count) { e.preventDefault(); onPage(n + 1); }
           if (e.key === 'ArrowLeft' && n > 1) { e.preventDefault(); onPage(n - 1); }
         }}>
      <div className="overflow-hidden rounded-xl border border-nexora-border bg-white">
        {urls[n - 1]
          ? <img src={urls[n - 1]!} alt={t('viewer.slide_of', { n, count })} data-testid="exact-slide" className="block h-auto w-full" />
          : <div className="grid h-64 place-items-center text-sm text-nexora-text-secondary">{t('viewer.failed')}</div>}
      </div>
      <div className="flex items-center justify-center gap-2 text-sm">
        <Button size="sm" variant="ghost" aria-label={t('doc.prev')} disabled={n <= 1}
                icon={<ChevronLeft className="h-4 w-4" aria-hidden />} onClick={() => onPage(n - 1)} />
        <span>{t('viewer.slide_of', { n, count })}</span>
        <Button size="sm" variant="ghost" aria-label={t('doc.next')} disabled={n >= count}
                icon={<ChevronRight className="h-4 w-4" aria-hidden />} onClick={() => onPage(n + 1)} />
      </div>
    </div>
  );
}

/** Slides / pages from the server-made PDF: what PowerPoint or Word shows, page for page. */
function ExactView({ url, title, page, count, onPage, slides }: {
  url: string; title: string; page: number; count: number | null; onPage: (p: number) => void; slides: boolean;
}) {
  const { t } = useTranslation();
  const n = count ? Math.min(Math.max(page, 1), count) : Math.max(page, 1);
  return (
    <div className="space-y-2">
      {/* a new frame per slide: the browser keeps the PDF cached, and #page is honoured on load */}
      <iframe key={slides ? n : 'doc'} title={title} data-testid="exact-view"
              src={`${url}#page=${n}${slides ? '&view=Fit&toolbar=0&navpanes=0' : ''}`}
              className={`w-full rounded-xl border border-nexora-border bg-white ${slides ? 'aspect-[4/3] max-h-[70vh]' : 'h-[70vh]'}`} />
      {slides && count ? (
        <div className="flex items-center justify-center gap-2 text-sm">
          <Button size="sm" variant="ghost" aria-label={t('doc.prev')} disabled={n <= 1}
                  icon={<ChevronLeft className="h-4 w-4" aria-hidden />} onClick={() => onPage(n - 1)} />
          <span>{t('viewer.slide_of', { n, count })}</span>
          <Button size="sm" variant="ghost" aria-label={t('doc.next')} disabled={n >= count}
                  icon={<ChevronRight className="h-4 w-4" aria-hidden />} onClick={() => onPage(n + 1)} />
        </div>
      ) : null}
    </div>
  );
}

export function OriginalView({ material, page, onPage }: { material: Material; page: number; onPage: (p: number) => void }) {
  const { t } = useTranslation();
  const [link, setLink] = useState<{ url: string; mime: string } | null>(null);
  const [rendition, setRendition] = useState<Rendition | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [bytes, setBytes] = useState<ArrayBuffer | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const kind = material.kind;
  const office = kind === 'pptx' || kind === 'docx';
  const convertible = office || kind === 'ppt' || kind === 'doc';

  // PDFs reopen at the requested page (the link records where you are); Office files load once and move in place.
  const linkPage = kind === 'pdf' ? page : undefined;
  const cacheKey = `${material.id}:${material.current_version?.id ?? ''}`;
  // 1. Office files: is the exact view (server-made PDF) ready? Ask for it when it is missing.
  useEffect(() => {
    if (material.deleted_at || !convertible) return undefined;
    let cancelled = false;
    openMaterialFile(material.id, undefined, undefined, { record: refresh === 0 }).then(async (l) => {
      if (cancelled) return;
      const r = l.rendition ?? null;
      setRendition(r ?? { status: 'unavailable', url: null, available: false });
      const noPictures = r?.status === 'ready' && (kind === 'pptx' || kind === 'ppt') && !r.slides;
      if (r && r.available && (r.status === 'missing' || r.status === 'failed' || noPictures) && refresh === 0) {
        await api.post(`/materials/${material.id}/render`, {});
      }
    }).catch((e: Error) => !cancelled && setError(e.message));
    return () => { cancelled = true; };
  }, [material.id, material.deleted_at, convertible, cacheKey, refresh, kind]);

  // 2. The file itself: PDFs/images/text always; Office files only while their exact view is not ready
  const needBytes = !convertible || (rendition !== null && rendition.status !== 'ready' && (kind === 'pptx' || kind === 'docx'));
  useEffect(() => {
    setError(null);
    if (material.deleted_at || !needBytes) return undefined;
    let cancelled = false;
    const cached = fileCache.get(cacheKey);
    if (cached !== undefined && (office || kind === 'txt')) {
      setLink({ url: '', mime: '' });
      if (typeof cached === 'string') setText(cached); else setBytes(cached);
      return undefined;
    }
    openMaterialFile(material.id, linkPage, undefined, { record: !convertible }).then(async (l) => {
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
  }, [material.id, cacheKey, material.deleted_at, kind, linkPage, office, convertible, needBytes]);

  // while the exact view is being made, look again every few seconds (it takes about 10-60 s)
  const waiting = Boolean(convertible && rendition?.available && rendition.status !== 'ready');
  useEffect(() => {
    if (!waiting || refresh > 40) return undefined;
    const id = window.setTimeout(() => setRefresh((n) => n + 1), 4000);
    return () => window.clearTimeout(id);
  }, [waiting, refresh]);

  if (error) return <Alert tone="danger">{t('viewer.failed')} {error}</Alert>;
  const slideDeck = kind === 'pptx' || kind === 'ppt';
  if (slideDeck && rendition?.status === 'ready' && rendition.slides) {
    return <ExactSlides materialId={material.id} title={material.title} page={page} onPage={onPage} />;
  }
  if (convertible && rendition?.status === 'ready' && rendition.url) {
    return <ExactView url={rendition.url} title={material.title} page={page} onPage={onPage}
                      count={material.current_version?.page_count ?? null} slides={kind === 'pptx' || kind === 'ppt'} />;
  }
  if (convertible && rendition === null) {
    return <div className="grid h-64 place-items-center"><Spinner label={t('materials.opening')} /></div>;
  }
  if (kind === 'doc' || kind === 'ppt') {
    return <Alert tone="primary">{rendition && !rendition.available ? t('viewer.no_converter_legacy') : t('viewer.converting')}</Alert>;
  }
  if (!link || (office && !bytes) || (kind === 'txt' && text == null)) {
    return <div className="grid h-64 place-items-center"><Spinner label={t('materials.opening')} /></div>;
  }
  if (kind === 'image') return <img src={link.url} alt={material.title} className="max-h-[70vh] w-full rounded-xl border border-nexora-border object-contain" />;
  if (kind === 'pdf') return <iframe title={material.title} src={`${link.url}#page=${page}`} className="h-[70vh] w-full rounded-xl border border-nexora-border" />;
  const note = rendition && (rendition.available ? t('viewer.preparing_exact') : t('viewer.approximate'));
  if (kind === 'pptx' || kind === 'docx') {
    return (
      <div className="space-y-2">
        {note && <p className="text-xs text-nexora-text-secondary" role="status">{note}</p>}
        {kind === 'pptx' ? <SlidesView data={bytes!} slide={page} onSlide={onPage} /> : <WordView data={bytes!} />}
      </div>
    );
  }
  return <pre className="max-h-[70vh] overflow-auto whitespace-pre-wrap rounded-xl border border-nexora-border bg-white p-4 text-sm">{text}</pre>;
}
