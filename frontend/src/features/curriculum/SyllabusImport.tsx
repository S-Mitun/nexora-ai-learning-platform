/**
 * Syllabus import: file or pasted text → parse (preview only) → review each detected course, confirm
 * which subject it belongs to and correct the structure → save as new versions.
 * Uncertain, wrong-curriculum or unmatched courses are never saved without an explicit decision.
 */
import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, FileUp, Sparkles } from 'lucide-react';
import type { ParseResponse, SyllabusExtras } from '../../types';
import { Alert, Badge, Button, Card, CardBody, CardHeader, Select, Textarea } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/toast';
import { useCreateSubject, useParseSyllabus, useSaveSyllabus, useSubjects, type SyllabusPayload } from '../subjects/hooks';
import { setFocusSubject } from '../subjects/focus';
import { cleanPayloadUnits, extrasFrom, levelWord, SyllabusEditor } from '../subjects/syllabus';

interface Draft {
  include: boolean;
  target: string;            // subject id | 'new' | ''
  confirmed: boolean;
  open: boolean;
  units: SyllabusPayload['units'];
  outcomes: SyllabusPayload['outcomes'];
  extras: SyllabusExtras;
}

const ENGINE_NAMES: Record<string, string> = { sarvam: 'Sarvam Vision', tesseract: 'Tesseract', rapidocr: 'local OCR' };

export function SyllabusImport() {
  const { t } = useTranslation();
  const { notify } = useToast();
  const subjects = useSubjects();
  const parse = useParseSyllabus();
  const save = useSaveSyllabus();
  const createSubject = useCreateSubject();
  const fileRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [result, setResult] = useState<ParseResponse | null>(null);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [saving, setSaving] = useState(false);

  const run = (input: { file?: File; text?: string }) => parse.mutate(input, {
    onSuccess: (r) => {
      setResult(r);
      setDrafts(r.courses.map((c, i) => {
        const s = r.suggestions.find((x) => x.course_index === i);
        return {
          include: c.units.length > 0, target: s?.subject_id ?? '', confirmed: s?.status === 'matched', open: false,
          units: c.units.map((u, ui) => ({ number: u.number ?? ui + 1, title: u.title, hours: u.hours, tools: u.tools ?? [],
            topics: u.topics.map((tp) => ({ title: tp.title, subtopics: tp.subtopics ?? [] })) })),
          outcomes: c.outcomes.map((o) => ({ code: o.code, description: o.description, level: o.level ?? null })),
          extras: extrasFrom(c),
        };
      }));
    },
    onError: (e) => notify({ kind: 'error', title: t('import.parse_failed'), description: (e as Error).message }),
  });

  const usedTargets = useMemo(() => drafts.filter((d) => d.include && d.target && d.target !== 'new').map((d) => d.target), [drafts]);
  const problems = drafts.map((d, i) => {
    if (!d.include) return null;
    if (!d.target) return t('import.problem_no_subject');
    if (d.target !== 'new' && usedTargets.filter((x) => x === d.target).length > 1) return t('import.problem_duplicate');
    const s = result?.suggestions.find((x) => x.course_index === i);
    const decided = d.target === s?.subject_id;
    if (decided && s && s.status !== 'matched' && !d.confirmed) return t('import.problem_confirm');
    if (cleanPayloadUnits(d.units).every((u) => u.topics.length === 0)) return t('import.problem_empty');
    return null;
  });
  const included = drafts.filter((d) => d.include).length;
  const canSave = included > 0 && problems.every((p) => p === null);

  const saveAll = async () => {
    if (!result) return;
    setSaving(true);
    let saved = 0;
    try {
      for (const [i, d] of drafts.entries()) {
        if (!d.include) continue;
        const course = result.courses[i];
        let subjectId = d.target;
        if (subjectId === 'new') {
          const created = await createSubject.mutateAsync({
            name: titleCase(course.course_title ?? `Course ${i + 1}`), code: course.course_code ?? undefined });
          subjectId = created.id;
        }
        await save.mutateAsync({ subjectId, payload: {
          regulation: course.regulation ?? result.regulation, course_code: course.course_code, course_title: course.course_title,
          source: result.method === 'ai' ? 'import_ai' : 'import', source_filename: result.source_filename,
          source_text: result.source_text, units: cleanPayloadUnits(d.units),
          outcomes: d.outcomes.filter((o) => o.description.trim()), ...d.extras,
        } });
        saved += 1;
        if (saved === 1) setFocusSubject(subjects.data?.context_id, subjectId);
      }
      notify({ kind: 'success', title: t('import.saved', { count: saved }) });
      setResult(null); setDrafts([]); setText('');
    } catch (e) {
      notify({ kind: 'error', title: t('import.save_failed', { count: saved }), description: (e as Error).message });
    } finally {
      setSaving(false);
    }
  };

  const update = (i: number, patch: Partial<Draft>) => setDrafts((all) => all.map((d, j) => (j === i ? { ...d, ...patch } : d)));

  return (
    <Card id="import">
      <CardHeader icon={<FileUp className="w-5 h-5" aria-hidden />} title={t('import.title')} description={t('import.description')} />
      <CardBody className="space-y-4">
        {!result && (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <input ref={fileRef} type="file" accept=".pdf,.docx,.txt,application/pdf,text/plain" className="sr-only"
                     aria-label={t('import.choose_file')}
                     onChange={(e) => { const f = e.target.files?.[0]; if (f) run({ file: f }); e.target.value = ''; }} />
              <Button icon={<FileUp className="w-4 h-4" aria-hidden />} loading={parse.isPending} onClick={() => fileRef.current?.click()}>
                {t('import.choose_file')}
              </Button>
              <span className="text-xs text-nexora-text-secondary">{t('import.file_hint')}</span>
            </div>
            {parse.isPending && <p role="status" className="text-sm text-nexora-text-secondary">{t('details.reading_wait')}</p>}
            <div>
              <label htmlFor="syllabus-text" className="text-sm font-medium text-nexora-text-main">{t('import.or_paste')}</label>
              <Textarea id="syllabus-text" className="mt-1 min-h-[10rem] font-mono text-xs" value={text} maxLength={200000}
                        placeholder={'CS3492 DATABASE MANAGEMENT SYSTEMS\nUNIT I RELATIONAL DATABASES 10\nPurpose of Database System – Views of data – …'}
                        onChange={(e) => setText(e.target.value)} />
              <Button className="mt-2" variant="secondary" disabled={!text.trim()} loading={parse.isPending} onClick={() => run({ text })}>
                {t('import.analyse')}
              </Button>
            </div>
          </>
        )}

        {result && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {result.method === 'ai' ? <Badge tone="warning"><Sparkles className="w-3 h-3" aria-hidden /> {t('import.method_ai')}</Badge>
                : <Badge tone="primary">{t('import.method_rules')}</Badge>}
              <span>{t('import.found', { count: result.courses.length })}</span>
              {result.regulation && <Badge>{result.regulation}</Badge>}
              {result.source_filename && <span className="text-nexora-text-secondary">· {result.source_filename}</span>}
            </div>
            {result.pages && result.pages.length > 0 && (
              <p className="flex flex-wrap gap-1.5 text-xs text-nexora-text-secondary" aria-label={t('details.pages_label')}>
                {result.pages.map((p) => (
                  <Badge key={p.page} tone={p.method === 'text' ? 'success' : p.method === 'ocr' ? 'warning' : 'danger'}>
                    {t(`details.page_${p.method}`, { page: p.page, engine: ENGINE_NAMES[p.engine ?? ''] ?? p.engine })}
                  </Badge>
                ))}
              </p>
            )}
            {result.warnings.map((w) => <Alert key={w} tone="warning">{w}</Alert>)}

            {result.courses.map((c, i) => {
              const d = drafts[i];
              const s = result.suggestions.find((x) => x.course_index === i);
              if (!d) return null;
              const problem = problems[i];
              const topics = d.units.reduce((n, u) => n + u.topics.length, 0);
              return (
                <section key={i} className={`rounded-xl border p-4 ${d.include ? 'border-nexora-border bg-white' : 'border-dashed border-nexora-border bg-nexora-surface-subtle'}`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <label className="flex items-start gap-2">
                      <input type="checkbox" className="mt-1 accent-[#2F6DB5]" checked={d.include} onChange={(e) => update(i, { include: e.target.checked })} />
                      <span>
                        <span className="block font-medium text-nexora-text-main">{c.course_code ?? t('import.no_code')} · {c.course_title ?? t('import.untitled')}</span>
                        <span className="block text-xs text-nexora-text-secondary">{t('import.structure', { units: d.units.length, topics, outcomes: d.outcomes.length })}
                          {` · ${t('details.found_extras', { labs: d.extras.practicals.length, books: d.extras.resources.filter((r) => r.kind !== 'tool').length })}`}
                          {d.extras.credits !== null ? ` · ${t('details.credits_short', { count: d.extras.credits })}` : ''}</span>
                        {d.outcomes.some((o) => o.level) && (
                          <span className="block text-xs text-nexora-text-secondary">{d.outcomes.filter((o) => o.level).map((o) => `${o.code}: ${levelWord(o.level ?? '', t)}`).join(' · ')}</span>
                        )}
                      </span>
                    </label>
                    {s && (s.status === 'matched' ? <Badge tone="success"><CheckCircle2 className="w-3 h-3" aria-hidden /> {t('import.status_matched')}</Badge>
                      : s.status === 'needs_confirmation' ? <Badge tone="warning">{t('import.status_confirm')}</Badge>
                        : <Badge>{t('import.status_unmatched')}</Badge>)}
                  </div>
                  {[...(s?.warnings ?? []), ...c.warnings].map((w) => (
                    <p key={w} className="mt-2 flex items-start gap-1 text-xs text-nexora-warning"><AlertTriangle className="w-3.5 h-3.5 mt-0.5" aria-hidden />{w}</p>
                  ))}
                  {d.include && (
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <label className="text-sm">
                        <span className="font-medium text-nexora-text-main">{t('import.belongs_to')}</span>
                        <Select className="mt-1" value={d.target} onChange={(e) => update(i, { target: e.target.value, confirmed: false })}>
                          <option value="">{t('import.choose_subject')}</option>
                          {subjects.data?.subjects.map((sub) => (
                            <option key={sub.id} value={sub.id}>{sub.name}{sub.syllabus?.version_id ? ` (${t('import.has_syllabus')})` : ''}</option>
                          ))}
                          <option value="new">{t('import.new_subject', { name: titleCase(c.course_title ?? '') })}</option>
                        </Select>
                        {s?.reasons.length ? <span className="mt-1 block text-xs text-nexora-text-secondary">{t('import.why')}: {s.reasons.join(', ')}</span> : null}
                      </label>
                      {s && s.status !== 'matched' && d.target && d.target === s.subject_id && (
                        <label className="flex items-start gap-2 self-end text-sm">
                          <input type="checkbox" className="mt-1 accent-[#2F6DB5]" checked={d.confirmed} onChange={(e) => update(i, { confirmed: e.target.checked })} />
                          {t('import.confirm_mapping')}
                        </label>
                      )}
                    </div>
                  )}
                  {problem && <p role="alert" className="mt-2 text-xs text-nexora-danger">{problem}</p>}
                  {d.include && (
                    <>
                      <button type="button" className="mt-3 inline-flex items-center gap-1 text-sm text-nexora-primary" aria-expanded={d.open}
                              onClick={() => update(i, { open: !d.open })}>
                        {d.open ? <ChevronDown className="w-4 h-4" aria-hidden /> : <ChevronRight className="w-4 h-4" aria-hidden />} {t('import.review_structure')}
                      </button>
                      {d.open && (
                        <div className="mt-3">
                          <SyllabusEditor units={d.units} onChange={(units) => update(i, { units })}
                                          outcomes={d.outcomes} onOutcomesChange={(outcomes) => update(i, { outcomes })}
                                          extras={d.extras} onExtrasChange={(extras) => update(i, { extras })} />
                        </div>
                      )}
                    </>
                  )}
                </section>
              );
            })}

            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" onClick={() => { setResult(null); setDrafts([]); }}>{t('common.cancel')}</Button>
              <Button disabled={!canSave} loading={saving} onClick={() => void saveAll()}>{t('import.save', { count: included })}</Button>
            </div>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

function titleCase(s: string): string {
  return s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/\b(And|Of|The|To|In|For)\b/g, (m) => m.toLowerCase()).trim();
}
