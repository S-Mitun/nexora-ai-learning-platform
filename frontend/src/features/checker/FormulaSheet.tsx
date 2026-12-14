/** Formula sheet of the Notes hub (25R), one component to mount: <FormulaSheet subjectId={...} />. Formulas found on the
 * student's own pages (with the page) and their own, with the units of both sides compared. Print (PDF) and Markdown. */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Download, FileText, Pencil, Plus, Printer, SearchCheck, Sigma, Trash2 } from 'lucide-react';
import { Alert, Badge, Button, Card, CardBody, CardHeader, EmptyState, ErrorState, Field, IconButton, Input, Select, Skeleton } from '../../components/ui/primitives';
import { Dialog } from '../../components/ui/overlays';
import { useToast } from '../../components/ui/toast';
import { fileLink } from '../materials/links';
import { useSubjects } from '../subjects/hooks';
import { AskWord, Formula, UNIT_TONE, useProblemText, useUnitText } from './parts';
import { previewFormula, useFormulaActions, useFormulas, useFoundFormulas, type FormulaBody, type FormulaRow, type FormulaSymbol, type FoundFormula,
  type Reading, type UnitCheck, type Words } from './hooks';

type Draft = FormulaBody & { id?: string; file?: string | null };

/** The sheet as Markdown, with LaTeX formulas and where each one comes from. */
export function sheetMarkdown(title: string, rows: FormulaRow[], words: { page: (row: FormulaRow) => string; mine: string; units: (u: UnitCheck) => string }): string {
  const out = [`# ${title}`, ''];
  for (const row of rows) {
    if (row.name) out.push(`## ${row.name}`, '');
    out.push(row.latex ? `$$${row.latex}$$` : `\`${row.formula}\``, '');
    for (const s of row.symbols) if (s.meaning || s.unit) out.push(`- ${s.symbol}: ${[s.meaning, s.unit && `(${s.unit})`].filter(Boolean).join(' ')}`);
    if (row.symbols.some((s) => s.meaning || s.unit)) out.push('');
    out.push(`_${row.origin === 'page' ? words.page(row) : words.mine} · ${words.units(row.units)}_`, '');
  }
  return out.join('\n');
}

function FormulaDialog({ draft, onClose }: { draft: Draft; onClose: () => void }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const problem = useProblemText();
  const unitText = useUnitText();
  const subjects = useSubjects();
  const { save } = useFormulaActions();
  const [formula, setFormula] = useState(draft.formula);
  const [name, setName] = useState(draft.name);
  const [subject, setSubject] = useState(draft.subject_id ?? '');
  const [symbols, setSymbols] = useState<FormulaSymbol[]>(draft.symbols);
  const [words, setWords] = useState<Words>(draft.words);
  const [seen, setSeen] = useState<(Reading & { units: UnitCheck }) | null>(null);
  useEffect(() => {
    if (formula.trim().length < 3) { setSeen(null); return undefined; }
    let live = true;
    const id = window.setTimeout(() => {
      previewFormula({ formula, symbols: symbols.filter((s) => s.unit.trim()), words }).then((got) => {
        if (!live) return;
        setSeen(got);
        if (got.read) { // one row for each letter of the formula; what was typed stays
          setSymbols((now) => (got.names.length === now.length && got.names.every((n, i) => now[i].symbol === n) ? now
            : got.names.map((n) => now.find((s) => s.symbol === n) ?? { symbol: n, meaning: '', unit: '' })));
        }
      }, () => { if (live) setSeen(null); });
    }, 350);
    return () => { live = false; window.clearTimeout(id); };
  }, [formula, symbols, words]);
  const set = (i: number, part: Partial<FormulaSymbol>) => setSymbols((all) => all.map((s, j) => (j === i ? { ...s, ...part } : s)));
  const keep = () => save.mutate({
    id: draft.id, formula: formula.trim(), name: name.trim(), subject_id: subject || null, symbols, words,
    ...(draft.id || !draft.material_id ? {} : { material_id: draft.material_id, page_no: draft.page_no, page_text: draft.page_text }),
  }, { onSuccess: () => { notify({ kind: 'success', title: t('formulas.saved') }); onClose(); } });
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} wide title={t(draft.id ? 'formulas.edit' : 'formulas.add')}
      footer={<Button onClick={keep} loading={save.isPending} disabled={formula.trim().length < 3}>{t('formulas.save')}</Button>}>
      <div className="max-h-[60vh] space-y-3 overflow-y-auto pr-1">
        {draft.page_text && <p className="text-sm text-nexora-text-secondary">{t('formulas.on_page', { text: draft.page_text, file: draft.file ?? '', page: draft.page_no })}</p>}
        <Field label={t('formulas.formula')} hint={t('formulas.formula_hint')}>{(p) => (
          <Input {...p} className="font-mono" spellCheck={false} maxLength={400} value={formula} onChange={(e) => setFormula(e.target.value)} />
        )}</Field>
        {seen?.latex && <p className="rounded-lg bg-nexora-surface-subtle p-3 text-lg"><Formula latex={seen.latex} /></p>}
        {seen?.ask ? <AskWord word={seen.ask} onChoose={(w) => setWords((now) => ({ ...now, ...w }))} />
          : seen?.error && <Alert tone="warning">{problem(seen.error.code, seen.error.detail)} {t('formulas.can_still_save')}</Alert>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('formulas.name')}>{(p) => <Input {...p} maxLength={160} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
          <Field label={t('practice.subject')}>{(p) => (
            <Select {...p} value={subject} onChange={(e) => setSubject(e.target.value)}>
              <option value="">{t('formulas.no_subject')}</option>
              {subjects.data?.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          )}</Field>
        </div>
        {symbols.length > 0 && (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{t('formulas.symbols')}</legend>
            {symbols.map((s, i) => (
              <div key={s.symbol} className="flex items-center gap-2">
                <code className="w-16 truncate text-sm">{s.symbol}</code>
                <Input aria-label={t('formulas.meaning_of', { name: s.symbol })} placeholder={t('formulas.meaning')} maxLength={160} value={s.meaning} onChange={(e) => set(i, { meaning: e.target.value })} />
                <Input className="w-28 shrink-0" aria-label={t('formulas.unit_of', { name: s.symbol })} placeholder={t('checker.unit')} maxLength={60} value={s.unit} onChange={(e) => set(i, { unit: e.target.value })} />
              </div>
            ))}
            <p className="text-xs text-nexora-text-secondary">{t('formulas.unit_hint')}</p>
          </fieldset>
        )}
        {seen && <Badge tone={UNIT_TONE[seen.units.status]}>{unitText(seen.units)}</Badge>}
        {save.error && <Alert tone="danger">{save.error.message}</Alert>}
      </div>
    </Dialog>
  );
}

function Found({ subjectId, onAdd }: { subjectId: string; onAdd: (f: FoundFormula) => void }) {
  const { t } = useTranslation();
  const [offset, setOffset] = useState(0);
  const found = useFoundFormulas(subjectId, offset, true);
  return (
    <Card className="no-print">
      <CardHeader title={t('formulas.found')} description={t('formulas.found_hint')} />
      <CardBody className="space-y-3">
        {found.isLoading && <Skeleton className="h-24" />}
        {found.error && <ErrorState error={found.error} onRetry={() => void found.refetch()} />}
        {found.data && <p className="text-xs text-nexora-text-secondary">{t('formulas.pages_read', { n: found.data.pages_read })}</p>}
        {found.data?.found.length === 0 && <p className="text-sm text-nexora-text-secondary">{t('formulas.none_found')}</p>}
        <ul className="divide-y divide-nexora-border">
          {found.data?.found.map((f) => (
            <li key={f.text} className="flex flex-wrap items-center gap-2 py-2 text-sm">
              <code className="min-w-0 flex-1 break-words">{f.text}</code>
              {f.pages.slice(0, 2).map((p) => (
                <Link key={`${p.material_id}-${p.page_no}`} to={fileLink(p.material_id, p.page_no)} className="text-xs text-nexora-primary hover:underline">
                  {p.file} · {t('practice.page', { page: p.page_no })}
                </Link>
              ))}
              <Button size="sm" variant="secondary" aria-label={`${t('formulas.add_this')}: ${f.text}`} onClick={() => onAdd(f)}>{t('formulas.add_this')}</Button>
            </li>
          ))}
        </ul>
        <div className="flex gap-2">
          {offset > 0 && <Button size="sm" variant="ghost" onClick={() => setOffset(0)}>{t('formulas.first_pages')}</Button>}
          {found.data?.next_offset != null && <Button size="sm" variant="secondary" onClick={() => setOffset(found.data!.next_offset!)}>{t('formulas.more_pages')}</Button>}
        </div>
      </CardBody>
    </Card>
  );
}

export function FormulaSheet({ subjectId }: { subjectId?: string }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const unitText = useUnitText();
  const subjects = useSubjects();
  const { remove } = useFormulaActions();
  const [subject, setSubject] = useState(subjectId ?? '');
  const [find, setFind] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const sheet = useFormulas(subject);
  const rows = sheet.data?.formulas ?? [];
  const subjectName = subjects.data?.subjects.find((s) => s.id === subject)?.name;
  const title = subjectName ? t('formulas.title_for', { subject: subjectName }) : t('formulas.title');
  const from = (row: FormulaRow) => `${row.file ?? t('formulas.file_gone')} · ${t('practice.page', { page: row.page_no })}`;
  const download = () => {
    const text = sheetMarkdown(title, rows, { page: from, mine: t('formulas.mine'), units: unitText });
    const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.replace(/[^\p{L}\p{M}\p{N} _-]+/gu, '').trim() || 'formulas'}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center gap-2">
        <Select aria-label={t('practice.subject')} className="max-w-xs" value={subject} onChange={(e) => setSubject(e.target.value)}>
          <option value="">{t('formulas.all_subjects')}</option>
          {subjects.data?.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
        <Button icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => setDraft({ formula: '', name: '', subject_id: subject || null, symbols: [], words: {} })}>{t('formulas.add')}</Button>
        <Button variant="secondary" aria-expanded={find} icon={<SearchCheck className="h-4 w-4" aria-hidden />} onClick={() => setFind((v) => !v)}>{t('formulas.find')}</Button>
        <Button variant="ghost" icon={<Download className="h-4 w-4" aria-hidden />} disabled={rows.length === 0} onClick={download}>{t('notes.export_md')}</Button>
        <Button variant="ghost" icon={<Printer className="h-4 w-4" aria-hidden />} disabled={rows.length === 0} onClick={() => window.print()}>{t('notes.print')}</Button>
      </div>
      {find && <Found key={subject} subjectId={subject} onAdd={(f) => setDraft({ formula: f.text, name: '', subject_id: subject || null, symbols: [], words: {},
        material_id: f.pages[0].material_id, page_no: f.pages[0].page_no, page_text: f.text, file: f.pages[0].file })} />}
      <Card>
        <CardHeader title={title} />
        <CardBody>
          {sheet.isLoading && <Skeleton className="h-32" />}
          {sheet.error && <ErrorState error={sheet.error} onRetry={() => void sheet.refetch()} />}
          {sheet.data && rows.length === 0 && (
            <EmptyState icon={<Sigma className="h-6 w-6" aria-hidden />} title={t('formulas.empty_title')} description={t('formulas.empty_text')} />
          )}
          <ul className="divide-y divide-nexora-border">
            {rows.map((row) => (
              <li key={row.id} className="print-break-avoid space-y-1 py-4">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    {row.name && <h3 className="text-sm font-semibold">{row.name}</h3>}
                    <p className="break-words text-lg">{row.latex ? <Formula latex={row.latex} /> : <code className="text-base">{row.formula}</code>}</p>
                  </div>
                  <div className="no-print flex shrink-0">
                    <IconButton label={`${t('formulas.edit')}: ${row.formula}`} onClick={() => setDraft({ ...row, page_no: row.page_no ?? undefined, page_text: row.page_text ?? undefined, material_id: row.material_id ?? undefined })}><Pencil className="h-4 w-4" aria-hidden /></IconButton>
                    <IconButton label={`${t('formulas.delete')}: ${row.formula}`} onClick={() => {
                      if (window.confirm(t('formulas.delete_confirm'))) remove.mutate(row.id, { onSuccess: () => notify({ kind: 'success', title: t('formulas.deleted') }) });
                    }}><Trash2 className="h-4 w-4" aria-hidden /></IconButton>
                  </div>
                </div>
                {row.symbols.some((s) => s.meaning || s.unit) && (
                  <p className="text-sm text-nexora-text-secondary">
                    {row.symbols.filter((s) => s.meaning || s.unit).map((s) => `${s.symbol}: ${[s.meaning, s.unit && `(${s.unit})`].filter(Boolean).join(' ')}`).join(' · ')}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2 text-xs text-nexora-text-secondary">
                  <Badge tone={UNIT_TONE[row.units.status] ?? 'neutral'}>{unitText(row.units)}</Badge>
                  {row.origin === 'mine' ? <span>{t('formulas.mine')}</span>
                    : row.material_id ? <Link to={fileLink(row.material_id, row.page_no)} className="text-nexora-primary hover:underline"><FileText className="mr-1 inline h-3 w-3" aria-hidden />{from(row)}</Link>
                      : <span>{from(row)}</span>}
                </div>
              </li>
            ))}
          </ul>
        </CardBody>
      </Card>
      {draft && <FormulaDialog key={draft.id ?? draft.formula} draft={draft} onClose={() => setDraft(null)} />}
    </div>
  );
}
