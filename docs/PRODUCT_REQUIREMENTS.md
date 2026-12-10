# Product Requirements — Nexora

## 1. Product statement
Nexora turns a student's **own** learning materials (textbooks, reference books, research
papers, lecture PDFs, slides, scanned/handwritten notes) into a searchable, conversational,
visual and interactive knowledge environment, organised by the student's academic context
and usable in **English, Tamil and Telugu**.

Nexora is **not** a generic chatbot, a PDF summariser or a dashboard of fabricated numbers.
The old generic "Learn it / Test it" approach is removed; learning happens through dedicated,
interconnected modules.

## 2. Users and academic scope
| Segment | Examples |
|---|---|
| School | CBSE/NCERT, Tamil Nadu State Board, AP/Telangana boards — classes 6–12 |
| Higher education | B.E./B.Tech (Anna University, JNTU, AICTE model), B.Sc, B.Com, B.A, M.E./M.Tech, M.Sc |
| Professional | certification and competitive-exam preparation |
| Independent | self-directed learners and researchers |

A user can hold **several academic contexts** (e.g. B.Tech CSE Sem 5 and a GATE prep context).
Exactly one is active. Switching never deletes the other contexts' history.

## 3. Modules and functional requirements
The authoritative per-hub responsibilities (10 hubs since U2, no duplication) are in `docs/HUB_SPECIFICATIONS.md`.

| Module | Must do |
|---|---|
| **Auth & Account** | Google + email/password, verify email, reset password, add a password to a Google account under the same UUID, profile, data export/erase |
| **Onboarding & Contexts** | Level → board/university → programme → department → term → subjects → language → preferences; context switcher; archived history |
| **Home / My Learning** | Real recent activity, continue-learning, materials, chats, notes, practice due, revision due, genuine statistics, recommendations |
| **Subjects** | Subject → unit → topic → subtopic hierarchy; syllabus import; tags; resource-topic links; subject progress |
| **Materials** | Drag-drop multi-upload with progress, folders, previews, versions, duplicate detection, indexing status, trash/restore, private storage |
| **Document intelligence** | PDF/DOCX/PPTX/images/scans; OCR (Tamil/Telugu/English); tables, headings, slides, page provenance; language detection; keyphrases; topic classification |
| **Relevance guard** | Detect materials unrelated to the active context → notify, quarantine, user chooses Remove / Move / Keep |
| **AI Study Assistant** | One or many documents; follow-ups; streaming; page/slide citations; source-grounded vs learning mode; answer language; explanation level; save to notes; rename/delete chats |
| **Notes Studio** | Detailed/revision notes, summaries, definitions, formula sheets, comparison tables, worked examples, glossaries; editable; source-linked; versions; export |
| **Practice** | MCQ (single/multi), true/false, fill-blank, short, long, application, numerical, scenario; grounded; graded; attempts & analysis |
| **Revision** | Auto + manual flashcards; FSRS spaced repetition; due queue; difficult/forgotten tracking |
| **Virtual Labs** | Registry of real simulations (physics, chemistry, maths, CS, data science, deep learning, engineering) with controls, results, steps, observations, assessment, saved sessions |
| **Visual Learning** | Algorithm step tracing, NN/CNN/autoencoder visualisation, PCA/clustering/regression, maths graphs, diagrams |
| **Mind Maps** | Generated from materials, editable, expandable, source-linked, exportable; comparative studio with cited cells |
| **Progress** | Event-driven analytics: subject progress, topic mastery, assessment trends, revision completion, knowledge gaps |
| **Recommendations** | Explainable, dismissible, based on real activity and preferences |
| **Settings** | UI language, AI language, learning preferences, academic contexts, account |

## 4. Non-negotiable rules
1. **No fabricated data** anywhere (no sample charts, fake streaks, invented percentages).
2. **Document-grounded AI**: source-grounded answers cite `[Doc: title, P. n]` or slide; if
   evidence is insufficient the assistant says so. Supplemental knowledge is explicitly labelled.
3. **Isolation**: every record is owned by `auth.uid()`; workspace data is scoped by academic context.
4. **Persistence**: materials, chats, notes, quizzes, cards, labs and progress survive logout/login.
5. **Learning preferences**: three categories — *Reading & Notes*, *Practice & Assessment*,
   *Interactive & Visual* — all enabled by default; at most two may be disabled.
6. **Languages**: English, Tamil, Telugu across UI, AI output, notes, practice and flashcards;
   preference persists across devices.
7. **Light-blue design identity** (`PROJECT_RULES.md` §4), WCAG 2.2 AA.

## 5. Non-functional requirements
| Area | Target |
|---|---|
| Upload | ≤ 50 MB per file (configurable); UI never blocks during processing |
| Ingestion | 300-page PDF indexed < 5 min on dev hardware with cloud embeddings |
| Chat latency | first streamed token < 3 s (Groq) |
| Retrieval quality | Recall@5 ≥ 0.80 on SciQ/IndicQA eval; citation page accuracy ≥ 0.9 |
| Availability | Worker survives restarts; jobs resume from the failed stage |
| Security | JWKS ES256 verification, RLS on every table, private storage, rate limits, prompt-injection defences |
| Privacy | No documents/keys/tokens in git or logs; export + erase endpoints |
| Cost | Free tiers by default; per-user AI budgets; provider usage tracked |

## 6. Primary user journeys
1. **First run**: Google sign-in → onboarding → empty Home with guided next steps.
2. **Study a book**: upload NCERT Physics PDF → live indexing status → ask in Tamil
   "Explain Ohm's law" → cited Tamil answer → save to notes → generate a quiz → review flashcards.
3. **Off-context upload**: biology PDF in a CSE context → quarantine notice → Move to the right context.
4. **Switch programme**: create "M.Tech AI" context → fresh workspace; B.Tech history intact.
5. **Explore**: open PCA visualiser from a recommendation after a weak quiz score.
