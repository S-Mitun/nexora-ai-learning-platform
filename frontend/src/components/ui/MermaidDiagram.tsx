/**
 * A diagram written in Mermaid (```mermaid … ``` in a note), drawn as a picture (14R).
 *
 * Safety: Mermaid text is a *description* of a diagram, never run as code. Mermaid runs with securityLevel
 * "strict" (no click handlers, no links to scripts, labels as plain SVG text), and the picture it returns is cleaned
 * again with DOMPurify's SVG profile before it is placed on the page. Mermaid (~2 MB of code) is downloaded by the
 * browser only when a page actually shows a diagram.
 */
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

export const MAX_DIAGRAM_CHARS = 5000;

type Mermaid = (typeof import('mermaid'))['default'];
let loading: Promise<Mermaid> | null = null;

function loadMermaid(): Promise<Mermaid> {
  loading ??= import('mermaid').then(({ default: mermaid }) => {
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      htmlLabels: false,
      flowchart: { htmlLabels: false },
      theme: 'neutral',
      maxTextSize: MAX_DIAGRAM_CHARS,
      maxEdges: 300,
      suppressErrorRendering: true,
    });
    return mermaid;
  }).catch((err) => { loading = null; throw err; });
  return loading;
}

async function clean(svg: string): Promise<string> {
  const { default: DOMPurify } = await import('dompurify');
  const safe = DOMPurify.sanitize(svg, { USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: ['foreignObject', 'script', 'a', 'image', 'feImage'] });
  // a diagram is drawn from its text alone: nothing in it may load from, or tell, another site (23R)
  return safe.replace(/@import[^;]*;?/gi, '').replace(/url\(\s*(?!["']?#)[^)]*\)/gi, 'none');
}

export function MermaidDiagram({ code }: { code: string }) {
  const { t } = useTranslation();
  const id = `diagram-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const [state, setState] = useState<{ svg?: string; failed?: boolean }>({});

  useEffect(() => {
    let alive = true;
    setState({});
    if (!code.trim() || code.length > MAX_DIAGRAM_CHARS) { setState({ failed: true }); return; }
    (async () => {
      try {
        const mermaid = await loadMermaid();
        const { svg } = await mermaid.render(id, code);
        const safe = await clean(svg);
        if (alive) setState(safe ? { svg: safe } : { failed: true });
      } catch {
        document.getElementById(`d${id}`)?.remove(); // Mermaid's scratch element, if a failed render left one
        if (alive) setState({ failed: true });
      }
    })();
    return () => { alive = false; };
  }, [code, id]);

  if (state.failed) {
    return (
      <figure className="rounded-lg border border-nexora-warning/40 bg-nexora-surface-secondary p-3 text-xs">
        <figcaption className="mb-2 font-medium text-nexora-warning">{t('diagram.failed')}</figcaption>
        <pre className="overflow-x-auto"><code>{code}</code></pre>
      </figure>
    );
  }
  if (!state.svg) {
    return <div className="h-24 animate-pulse rounded-lg bg-nexora-surface-secondary" aria-label={t('diagram.drawing')} role="status" />;
  }
  return (
    <figure role="img" aria-label={t('diagram.label')}
            className="overflow-x-auto rounded-lg border border-nexora-border bg-white p-3 [&_svg]:mx-auto [&_svg]:h-auto [&_svg]:max-w-full"
            dangerouslySetInnerHTML={{ __html: state.svg }} />
  );
}
