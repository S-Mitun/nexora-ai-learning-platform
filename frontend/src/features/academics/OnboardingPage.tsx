import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Check, ChevronLeft, GraduationCap, Plus, X } from 'lucide-react';
import { api } from '../../lib/api';
import type { Language, LearningPreferences } from '../../types';
import { Notice, PrimaryButton } from '../auth/AuthLayout';
import { useCatalog, useCatalogSubjects, useCreateContext, useMeContext, useSavePreferences } from './hooks';
import { PreferenceToggles } from './PreferenceToggles';

const STEPS = ['Level', 'Board / University', 'Programme', 'Subjects', 'Language & learning style', 'Review'] as const;
const TERM_LABEL: Record<string, string> = { class: 'Class', semester: 'Semester', year: 'Year' };
const LANGS: { value: Language; label: string }[] = [
  { value: 'en', label: 'English' }, { value: 'ta', label: 'தமிழ் (Tamil)' }, { value: 'te', label: 'తెలుగు (Telugu)' },
];
const select = 'mt-1 w-full rounded-lg border border-nexora-border bg-nexora-surface-subtle px-3 py-2 text-sm';

function Choice({ selected, onClick, title, hint }: { selected: boolean; onClick: () => void; title: string; hint?: string }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={selected}
            className={`text-left rounded-xl border px-4 py-3 transition-colors ${selected
              ? 'border-nexora-primary bg-nexora-surface-secondary' : 'border-nexora-border bg-white hover:bg-nexora-surface-subtle'}`}>
      <span className="flex items-center justify-between gap-2 text-sm font-medium text-nexora-text-main">
        {title}{selected && <Check className="w-4 h-4 text-nexora-primary" aria-hidden />}
      </span>
      {hint && <span className="block text-xs text-nexora-text-secondary mt-0.5">{hint}</span>}
    </button>
  );
}

export function OnboardingPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const addMode = params.get('mode') === 'new';
  const catalog = useCatalog();
  const me = useMeContext();
  const createContext = useCreateContext();
  const savePrefs = useSavePreferences();

  const [step, setStep] = useState(0);
  const [level, setLevel] = useState('');
  const [curriculumId, setCurriculumId] = useState('');
  const [customCurriculum, setCustomCurriculum] = useState('');
  const [programmeId, setProgrammeId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [stream, setStream] = useState('');
  const [term, setTerm] = useState<number | ''>('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [custom, setCustom] = useState<string[]>([]);
  const [customInput, setCustomInput] = useState('');
  const [uiLang, setUiLang] = useState<Language>('en');
  const [aiLang, setAiLang] = useState<Language>('en');
  const [prefs, setPrefs] = useState<LearningPreferences>({ reading_notes: true, practice_assessment: true, interactive_visual: true });
  const [title, setTitle] = useState('');
  const [institution, setInstitution] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (me.data) {
      setUiLang(me.data.profile.ui_language);
      setAiLang(me.data.profile.ai_language);
    }
  }, [me.data]);

  const data = catalog.data;
  const levelObj = data?.levels.find((l) => l.code === level);
  const curricula = useMemo(() => {
    if (!data) return [];
    const universityLevels = ['ug', 'pg', 'doctoral'];
    return data.curricula.filter((c) => c.level_code === level
      || (universityLevels.includes(level) && universityLevels.includes(c.level_code) && c.kind === 'university'));
  }, [data, level]);
  const programmes = data?.programmes.filter((p) => p.level_code === level) ?? [];
  const programme = programmes.find((p) => p.id === programmeId);
  const departments = data?.departments.filter((d) => d.programme_id === programmeId) ?? [];
  const department = departments.find((d) => d.id === departmentId);
  const curriculum = data?.curricula.find((c) => c.id === curriculumId);
  const examStream = programme?.code === 'EXAM_PREP' && curriculum?.kind === 'exam' ? curriculum.code : '';
  const effectiveStream = examStream || stream;

  const suggestions = useCatalogSubjects({
    programme_id: programmeId || undefined,
    department_id: departmentId || undefined,
    stream: effectiveStream || undefined,
    term: term === '' ? undefined : term,
  });

  // Pre-select every suggestion whenever the programme selection changes.
  useEffect(() => {
    if (suggestions.data) setPicked(new Set(suggestions.data.map((s) => s.id)));
  }, [suggestions.data]);

  useEffect(() => {
    const parts = [programme?.name ?? levelObj?.name];
    if (department) parts.push(department.code);
    if (effectiveStream) parts.push(effectiveStream);
    if (term !== '' && programme && TERM_LABEL[programme.term_kind]) parts.push(`${TERM_LABEL[programme.term_kind]} ${term}`);
    setTitle(parts.filter(Boolean).join(' · '));
  }, [programme, department, effectiveStream, term, levelObj]);

  const terms = programme && programme.term_min !== null && programme.term_max !== null
    ? Array.from({ length: programme.term_max - programme.term_min + 1 }, (_, i) => programme.term_min! + i) : [];

  const canNext = [
    Boolean(level),
    Boolean(curriculumId || customCurriculum.trim() || level === 'independent'),
    Boolean(programmeId) && (departments.length === 0 || Boolean(departmentId))
      && (!programme?.streams.length || programme.code === 'EXAM_PREP' || Boolean(stream))
      && (terms.length === 0 || term !== ''),
    picked.size + custom.length > 0,
    true,
    title.trim().length > 0,
  ][step];

  const addCustom = () => {
    const name = customInput.trim();
    if (name && !custom.includes(name)) setCustom([...custom, name]);
    setCustomInput('');
  };

  const submit = async () => {
    setError(null);
    try {
      await api.patch('/users/me', { ui_language: uiLang, ai_language: aiLang });
      await savePrefs.mutateAsync(prefs);
      await createContext.mutateAsync({
        level_code: level,
        title: title.trim(),
        curriculum_id: curriculumId || null,
        custom_curriculum: curriculumId ? null : customCurriculum.trim() || null,
        programme_id: programmeId || null,
        department_id: departmentId || null,
        stream: effectiveStream || null,
        term: term === '' ? null : term,
        institution: institution.trim() || null,
        catalog_subject_ids: Array.from(picked),
        custom_subjects: custom,
      });
      navigate(addMode ? '/settings/academics' : '/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create your workspace.');
    }
  };

  if (catalog.isLoading) return <p className="p-8 text-sm text-nexora-text-secondary" role="status">Loading curricula…</p>;
  if (catalog.isError || !data) return <div className="p-8"><Notice kind="error">Could not load the curriculum catalog.</Notice></div>;

  return (
    <main className="min-h-screen bg-nexora-bg px-4 py-8">
      <div className="max-w-3xl mx-auto">
        <header className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-xl bg-nexora-primary text-white grid place-items-center">
            <GraduationCap className="w-5 h-5" aria-hidden />
          </div>
          <div>
            <h1 className="text-xl font-semibold text-nexora-text-main">
              {addMode ? 'Add an academic context' : 'Set up your learning workspace'}
            </h1>
            <p className="text-sm text-nexora-text-secondary">
              Everything in Nexora — materials, chats, notes and progress — is organised by this context.
            </p>
          </div>
        </header>

        <ol className="flex flex-wrap gap-2 mb-6" aria-label="Progress">
          {STEPS.map((s, i) => (
            <li key={s} aria-current={i === step ? 'step' : undefined}
                className={`text-xs rounded-full px-3 py-1 border ${i === step ? 'bg-nexora-primary text-white border-nexora-primary'
                  : i < step ? 'bg-nexora-surface-highlight border-nexora-border text-nexora-text-main'
                    : 'bg-white border-nexora-border text-nexora-text-secondary'}`}>
              {i + 1}. {s}
            </li>
          ))}
        </ol>

        <section className="bg-white border border-nexora-border rounded-2xl p-6 shadow-sm space-y-5">
          {step === 0 && (
            <div className="grid sm:grid-cols-2 gap-3">
              {data.levels.map((l) => (
                <Choice key={l.code} selected={level === l.code} title={l.name}
                        onClick={() => { setLevel(l.code); setCurriculumId(''); setProgrammeId(''); setDepartmentId(''); setTerm(''); setStream(''); }} />
              ))}
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <div className="grid sm:grid-cols-2 gap-3">
                {curricula.map((c) => (
                  <Choice key={c.id} selected={curriculumId === c.id} title={c.name} hint={c.region ?? undefined}
                          onClick={() => { setCurriculumId(c.id); setCustomCurriculum(''); }} />
                ))}
              </div>
              <label className="block text-sm font-medium text-nexora-text-main">
                Not listed? Type your board / university
                <input className={select} value={customCurriculum} maxLength={120}
                       onChange={(e) => { setCustomCurriculum(e.target.value); setCurriculumId(''); }} />
              </label>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="grid sm:grid-cols-2 gap-3">
                {programmes.map((p) => (
                  <Choice key={p.id} selected={programmeId === p.id} title={p.name}
                          onClick={() => { setProgrammeId(p.id); setDepartmentId(''); setTerm(''); setStream(''); }} />
                ))}
              </div>
              {departments.length > 0 && (
                <label className="block text-sm font-medium text-nexora-text-main">Department
                  <select className={select} value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
                    <option value="">Choose…</option>
                    {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                </label>
              )}
              {programme && programme.streams.length > 0 && programme.code !== 'EXAM_PREP' && (
                <label className="block text-sm font-medium text-nexora-text-main">Stream
                  <select className={select} value={stream} onChange={(e) => setStream(e.target.value)}>
                    <option value="">Choose…</option>
                    {programme.streams.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </label>
              )}
              {terms.length > 0 && programme && (
                <label className="block text-sm font-medium text-nexora-text-main">{TERM_LABEL[programme.term_kind]}
                  <select className={select} value={term} onChange={(e) => setTerm(e.target.value ? Number(e.target.value) : '')}>
                    <option value="">Choose…</option>
                    {terms.map((t) => <option key={t} value={t}>{TERM_LABEL[programme.term_kind]} {t}</option>)}
                  </select>
                </label>
              )}
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <p className="text-sm text-nexora-text-secondary">
                Suggested subjects for your selection. Untick anything you don’t study and add your own.
              </p>
              {suggestions.isLoading && <p className="text-sm" role="status">Loading suggestions…</p>}
              <div className="grid sm:grid-cols-2 gap-2">
                {suggestions.data?.map((s) => (
                  <label key={s.id} className="flex items-center gap-2 rounded-lg border border-nexora-border px-3 py-2 text-sm">
                    <input type="checkbox" className="accent-[#2F6DB5]" checked={picked.has(s.id)}
                           onChange={() => {
                             const next = new Set(picked);
                             if (next.has(s.id)) next.delete(s.id); else next.add(s.id);
                             setPicked(next);
                           }} />
                    {s.name}
                  </label>
                ))}
              </div>
              {suggestions.data?.length === 0 && (
                <p className="text-sm text-nexora-text-secondary">No suggestions for this combination — add your subjects below.</p>
              )}
              <div className="flex gap-2">
                <input className={select} placeholder="Add a subject (e.g. Compiler Design Lab)" value={customInput}
                       maxLength={160} onChange={(e) => setCustomInput(e.target.value)}
                       onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCustom(); } }} aria-label="Custom subject" />
                <button type="button" onClick={addCustom}
                        className="mt-1 inline-flex items-center gap-1 rounded-lg border border-nexora-border px-3 text-sm">
                  <Plus className="w-4 h-4" aria-hidden /> Add
                </button>
              </div>
              {custom.length > 0 && (
                <ul className="flex flex-wrap gap-2">
                  {custom.map((c) => (
                    <li key={c} className="inline-flex items-center gap-1 rounded-full bg-nexora-surface-highlight px-3 py-1 text-xs">
                      {c}
                      <button type="button" aria-label={`Remove ${c}`} onClick={() => setCustom(custom.filter((x) => x !== c))}>
                        <X className="w-3 h-3" aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {step === 4 && (
            <div className="space-y-5">
              <div className="grid sm:grid-cols-2 gap-4">
                <label className="block text-sm font-medium text-nexora-text-main">Interface language
                  <select className={select} value={uiLang} onChange={(e) => setUiLang(e.target.value as Language)}>
                    {LANGS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
                  </select>
                </label>
                <label className="block text-sm font-medium text-nexora-text-main">AI answer language
                  <select className={select} value={aiLang} onChange={(e) => setAiLang(e.target.value as Language)}>
                    {LANGS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
                  </select>
                </label>
              </div>
              <div>
                <h2 className="text-sm font-medium text-nexora-text-main mb-2">How do you like to learn?</h2>
                <PreferenceToggles value={prefs} onChange={setPrefs} />
              </div>
            </div>
          )}

          {step === 5 && (
            <div className="space-y-4">
              <label className="block text-sm font-medium text-nexora-text-main">Workspace name
                <input className={select} value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} />
              </label>
              <label className="block text-sm font-medium text-nexora-text-main">Institution (optional)
                <input className={select} value={institution} maxLength={160} onChange={(e) => setInstitution(e.target.value)} />
              </label>
              <dl className="grid sm:grid-cols-2 gap-3 text-sm bg-nexora-surface-subtle rounded-xl p-4">
                <div><dt className="text-nexora-text-secondary">Level</dt><dd>{levelObj?.name}</dd></div>
                <div><dt className="text-nexora-text-secondary">Board / University</dt><dd>{curriculum?.name ?? (customCurriculum || '—')}</dd></div>
                <div><dt className="text-nexora-text-secondary">Programme</dt><dd>{programme?.name}{department ? ` — ${department.name}` : ''}</dd></div>
                <div><dt className="text-nexora-text-secondary">Subjects</dt><dd>{picked.size + custom.length}</dd></div>
              </dl>
            </div>
          )}

          {error && <Notice kind="error">{error}</Notice>}

          <div className="flex items-center justify-between pt-2">
            <button type="button" disabled={step === 0}
                    onClick={() => setStep(step - 1)}
                    className="inline-flex items-center gap-1 text-sm text-nexora-primary disabled:opacity-40">
              <ChevronLeft className="w-4 h-4" aria-hidden /> Back
            </button>
            <div className="w-44">
              {step < STEPS.length - 1 ? (
                <PrimaryButton type="button" disabled={!canNext} onClick={() => setStep(step + 1)}>Continue</PrimaryButton>
              ) : (
                <PrimaryButton type="button" disabled={!canNext || createContext.isPending} onClick={submit}>
                  {createContext.isPending ? 'Creating…' : 'Create workspace'}
                </PrimaryButton>
              )}
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
