/**
 * Small, safe Markdown renderer for generated study text: headings, paragraphs, bullet/numbered lists, **bold**,
 * *italic*, `code`, inline $math$ (readable symbols, superscripts, fractions) and fenced code blocks.
 * Output is React elements only — no HTML from the text is ever injected. The one exception is opt-in (`diagrams`):
 * a ```mermaid block becomes a picture drawn by Mermaid in strict mode and cleaned by DOMPurify (MermaidDiagram).
 */
import { createContext, Fragment, useContext, type ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { renderMath } from './mathLite';
import { MermaidDiagram } from './MermaidDiagram';

/** Lets a page make citations clickable: the assistant's [S1] and the topic article's [M1]/[W1]/[R1] open their
 *  source (the file at its page, or the open-licence page). `known` says which ids the page can open. */
export const CiteContext = createContext<{
  onCite: (ref: string) => void; label: (ref: string) => string; known?: (ref: string) => boolean;
} | null>(null);

function Cite({ token }: { token: string }) {
  const ctx = useContext(CiteContext);
  const refs = token.slice(1, -1).split(/\s*[,;]\s*/);
  if (!ctx || !refs.every((r) => (ctx.known ? ctx.known(r) : r.startsWith('S')))) {
    return <sup className="ml-0.5 text-[10px] font-medium text-nexora-text-secondary">{token.slice(1, -1).replace(/\s+/g, '')}</sup>;
  }
  return (
    <>
      {refs.map((r) => (
        <button key={r} type="button" onClick={() => ctx.onCite(r)} title={ctx.label(r)} aria-label={ctx.label(r)}
                className="mx-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded bg-nexora-primary/10 px-1 align-super text-[10px] font-semibold text-nexora-primary hover:bg-nexora-primary/20">
          {r.startsWith('S') ? r.slice(1) : r}
        </button>
      ))}
    </>
  );
}

function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  // Emphasis follows CommonMark's flanking rule: the opening * or _ is not glued to a word on its left and the
  // closing one is not glued to a word on its right, so "IDA* … SMA*" and snake_case stay plain text.
  // Maths: $…$, $$…$$, \(…\) and \[…\]; citations like [M3] or [M1, W2] become small superscripts.
  const re = /(\$\$[^$]+\$\$|\$[^$\n]+\$|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\]|\[(?:[MWRAS]\d+)(?:\s*[,;]\s*[MWRAS]\d+)*\]|\*\*[^*\n]+\*\*|`[^`]+`|(?<![\w*])\*(?![\s*])[^*\n]*?[^\s*]\*(?![\w*])|(?<![\w*])\*[^\s*]\*(?![\w*])|(?<![\w_])_(?![\s_])[^_\n]*?[^\s_]_(?![\w_]))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    const math = tok.startsWith('$$') ? tok.slice(2, -2) : tok.startsWith('$') ? tok.slice(1, -1)
      : tok.startsWith('\\(') || tok.startsWith('\\[') ? tok.slice(2, -2) : null;
    if (math !== null) out.push(<span key={`${key}-${i}`} className="font-serif">{renderMath(math.trim(), `${key}-${i}`)}</span>);
    else if (/^\[[MWRAS]\d/.test(tok)) out.push(<Cite key={`${key}-${i}`} token={tok} />);
    else if (tok.startsWith('**')) out.push(<strong key={`${key}-${i}`}>{tok.slice(2, -2)}</strong>);
    else if (tok.startsWith('`')) out.push(<code key={`${key}-${i}`} className="rounded bg-nexora-surface-secondary px-1 text-[0.9em]">{tok.slice(1, -1)}</code>);
    else out.push(<em key={`${key}-${i}`}>{tok.slice(1, -1)}</em>);
    last = m.index + tok.length;
    i += 1;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** What sits under a list item, in order: sub-points, code blocks and plain lines. */
type Part = { sub: string } | { code: string; lang: string } | { para: string };

function codeBlock(code: string, lang: string, key: string, diagrams: boolean): ReactNode {
  if (diagrams && lang === 'mermaid') return <MermaidDiagram key={key} code={code} />;
  return <pre key={key} className="overflow-x-auto rounded-lg bg-nexora-surface-secondary p-3 text-xs"><code>{code}</code></pre>;
}

function itemParts(parts: Part[], key: string, diagrams: boolean): ReactNode[] {
  const out: ReactNode[] = [];
  let subs: string[] = [];
  const flush = () => {
    if (!subs.length) return;
    const k = `${key}-u${out.length}`;
    const items = subs;
    out.push(
      <ul key={k} className="mt-1 list-[circle] space-y-1 pl-5">
        {items.map((sub, n) => <li key={n}>{inline(sub, `${k}-${n}`)}</li>)}
      </ul>,
    );
    subs = [];
  };
  parts.forEach((part, n) => {
    if ('sub' in part) { subs.push(part.sub); return; }
    flush();
    if ('code' in part) out.push(<div key={`${key}-c${n}`} className="mt-1">{codeBlock(part.code, part.lang, `${key}-cb${n}`, diagrams)}</div>);
    else out.push(<p key={`${key}-p${n}`} className="mt-1">{inline(part.para, `${key}-p${n}`)}</p>);
  });
  flush();
  return out;
}

const TABLE_RULE =/^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;
const BULLET = /^\s*[-*•]\s+/;
const NUMBER = /^\s*\d+[.)]\s+/;

export function Markdown({ text, className, diagrams = false }: { text: string; className?: string; diagrams?: boolean }) {
  const lines = text.replace(/\r/g, '').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const key = `b${i}`;
    if (line.trim().startsWith('```')) {
      const lang = line.trim().slice(3).trim().toLowerCase();
      const code: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) { code.push(lines[i]); i += 1; }
      i += 1;
      blocks.push(codeBlock(code.join('\n'), lang, key, diagrams));
      continue;
    }
    // tables: a | header | row, a |---|---| separator, then | cell | rows (comparison notes, articles, answers)
    if (line.trim().startsWith('|') && i + 1 < lines.length && TABLE_RULE.test(lines[i + 1])) {
      const cells = (row: string) => row.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const head = cells(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith('|')) { rows.push(cells(lines[i])); i += 1; }
      blocks.push(
        <div key={key} className="overflow-x-auto">
          <table className="min-w-full border-collapse text-left text-sm">
            <thead><tr>{head.map((h, j) => (
              <th key={j} className="border border-nexora-border bg-nexora-surface-secondary px-2 py-1 font-semibold">{inline(h, `${key}-h${j}`)}</th>
            ))}</tr></thead>
            <tbody>{rows.map((r, ri) => (
              <tr key={ri}>{head.map((_, j) => (
                <td key={j} className="border border-nexora-border px-2 py-1 align-top">{inline(r[j] ?? '', `${key}-${ri}-${j}`)}</td>
              ))}</tr>
            ))}</tbody>
          </table>
        </div>,
      );
      continue;
    }
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      blocks.push(<p key={key} className="mt-2 font-semibold text-nexora-text-main">{inline(heading[2], key)}</p>);
      i += 1;
      continue;
    }
    if (BULLET.test(line) || NUMBER.test(line)) {
      const ordered = NUMBER.test(line) && !/^\s{2,}/.test(line);
      const marker = ordered ? NUMBER : BULLET;
      const start = ordered ? Number(/\d+/.exec(line)?.[0] ?? 1) : 1;
      const items: { text: string; parts: Part[] }[] = [];
      while (i < lines.length) {
        const cur = lines[i];
        if (marker.test(cur) && !/^\s{2,}/.test(cur)) {
          items.push({ text: cur.replace(marker, ''), parts: [] });
        } else if (items.length && /^\s+```/.test(cur)) {
          // a code block inside an item (worked steps: binary, commands, code) stays one block in its place — not
          // broken into list items, where "192.168.10.75" would read as item number 192 (found 2026-12-06)
          const indent = cur.length - cur.trimStart().length;
          const lang = cur.trim().slice(3).trim().toLowerCase();
          const code: string[] = [];
          i += 1;
          while (i < lines.length && !lines[i].trim().startsWith('```')) {
            const own = lines[i].length - lines[i].trimStart().length;
            code.push(lines[i].slice(Math.min(indent, own)));
            i += 1;
          }
          items[items.length - 1].parts.push({ code: code.join('\n'), lang });
        } else if (items.length && /^\s{2,}\S/.test(cur)) {
          // indented under the last item: a sub-point, or a continuation of its text
          const last = items[items.length - 1];
          const prev = last.parts[last.parts.length - 1];
          if (BULLET.test(cur) || NUMBER.test(cur)) last.parts.push({ sub: cur.replace(BULLET.test(cur) ? BULLET : NUMBER, '') });
          else if (prev && 'sub' in prev) prev.sub += ` ${cur.trim()}`;
          else if (prev) last.parts.push({ para: cur.trim() });
          else last.text += ` ${cur.trim()}`;
        } else if (!cur.trim()) {
          // a blank line between items does not end the list (generated text often spaces items out)
          let next = i + 1;
          while (next < lines.length && !lines[next].trim()) next += 1;
          if (next >= lines.length || !(marker.test(lines[next]) || /^\s{2,}\S/.test(lines[next]))) break;
        } else break;
        i += 1;
      }
      const List = ordered ? 'ol' : 'ul';
      blocks.push(
        <List key={key} start={ordered && start !== 1 ? start : undefined} className={cn('space-y-1 pl-5', ordered ? 'list-decimal' : 'list-disc')}>
          {items.map((it, j) => (
            <li key={j}>
              {inline(it.text, `${key}-${j}`)}
              {itemParts(it.parts, `${key}-${j}`, diagrams)}
            </li>
          ))}
        </List>,
      );
      continue;
    }
    if (!line.trim()) { i += 1; continue; }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^\s*\|.*\||^(#{1,4})\s|^\s*([-*•]|\d+[.)])\s+|^\s*```/.test(lines[i])) {
      para.push(lines[i].trim());
      i += 1;
    }
    blocks.push(<p key={key}>{inline(para.join(' '), key)}</p>);
  }
  return <div className={cn('space-y-2 leading-relaxed', className)}>{blocks.map((b, j) => <Fragment key={j}>{b}</Fragment>)}</div>;
}
