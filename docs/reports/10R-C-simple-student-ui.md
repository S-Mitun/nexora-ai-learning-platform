# 10R-C — A simple, student-facing interface across every hub

**What you asked:** articles showed raw maths such as `\((\mathcal{S},\mathcal{A},\mathcal{M},\Pi)\)`. Across the whole app, the screens looked like an AI agent's work: build codes, provider names, guide panels. You wanted a simple layout that still keeps every real detail, for every level, board, syllabus, subject, topic and hub.

**The rule now applied everywhere:**
- **Keep:** every feature and real detail, including your data, pages and slides, topics, statuses, levels, sources and progress.
- **Remove:** anything about how Nexora is built (stage codes, provider and model names, scores, engine names), guide panels, teasers for unbuilt features, and raw errors.

## 1. Maths and citations in articles
| Before | After |
|---|---|
| `\((\mathcal{S},\mathcal{A},\mathcal{M},\Pi)\)` | (𝒮, 𝒜, ℳ, Π) |
| `hats_{t+1}` (broken `\hat{s}_{t+1}`) | ŝₜ₊₁ |
| `\mathbb{E}[x] \le \frac{a+b}{2}` | 𝔼[x] ≤ (a+b)/2 |
| `… agents [M5, M6].` | … agents ᴹ⁵˒ᴹ⁶ (small superscript; source chips under each section) |

How:
- The renderer reads all four maths styles: `$…$`, `$$…$$`, `\(…\)` and `\[…\]`.
- It turns these commands into readable symbols:
  - script and blackboard letters (`\mathcal`, `\mathbb`);
  - accents (`\hat`, `\bar`, `\tilde`, `\vec`);
  - fractions and square roots;
  - all Greek letters and common symbols.
- An unknown command shows its name without the backslash, never as raw code.
- New articles are told to write formulas in plain text (`P(s' | s, a)`, `x²`, `≤`) with no LaTeX, and to keep source ids out of the text.

Checked live on your *model-based → Difficult* article: about 29,000 characters, no raw TeX and no bracketed codes. The Bellman equation reads "V*(s) = maxₐ[R(s,a) + γ Σ T(s,a,s′) V*(s′)]".

## 2. What was removed (and what replaced it)
| Where | Removed | Now |
|---|---|---|
| Sidebar and search | stage codes "13R" … "22R" on unbuilt hubs | "Soon" |
| Unbuilt hub page | "This module is built in stage 13R" + a Settings link | "Coming soon — This part of Nexora is not ready yet." + Back to Home |
| Home | "Available in 13R/14R/17R" quick actions; "(Revision 16R · Practice 15R)"; an always-empty reminders card | only actions that work; repeated activity grouped ("Opened 'Introduction to AI' ×8") |
| My Learning / Progress | placeholder cards for pathways, saved knowledge and "analytics arrive in 21R" | removed (they appear when those hubs exist) |
| Subject workspace | 6 empty tabs (Assistant, Notes, Practice, Labs, Visual, Mind Maps) | only tabs that work; a hub's tab appears when it is built |
| Topic page | two language selectors and a translate box; "Translation and voice by Sarvam AI"; "written by gemini-3.8-flash"; "Nexora's level model reads it as…"; "Linked because both mention…" lines; long hints; footer note | **one** language control (the article is shown in it, Read aloud reads it); "From 6 parts of your materials and 2 other sources"; "Machine translation — check technical terms" only when not English |
| Where to study it / material panel | "How Nexora links materials" panel; "mapping model: 87% sure" tooltips | likelihood in words only (very likely / likely / possible) |
| What Nexora read | "How Nexora reads your file" panel; OCR engine names; "checked by Groq prompt-guard"; probability tooltips; key phrases like "http www" | "Scanned page", "Safety check passed"; links and e-mails are never key phrases |
| Materials, Processing | "How this works" panels | the one-line purpose stays |
| Settings | the developer "AI services" page (provider list, models, keys status) | removed |
| Errors | raw messages ("groq: HTTP 429…", "RuntimeError: …") | plain text with what to do ("The writing service was busy. Press the button to try again.") — the technical error stays in the job record |

## 3. Languages
- 104 unused strings were deleted, so only live text needs translating.
- **139 strings each in Tamil and Telugu** were added for the topic page, the article, "Where to study it", "What Nexora read", Home's next step and the Progress calendar. These screens no longer fall back to English in those languages.
- Every `{{placeholder}}` was kept, and plural forms use one/other.
- Button names quoted inside hints match the buttons exactly (e.g. Telugu "నెక్సోరా చదివింది" → "ఇప్పుడు చదువు").

## Files
| Area | Files |
|---|---|
| Maths and citations | `frontend/src/components/ui/{mathLite,Markdown}.tsx`, `backend/app/knowledge/articles.py` (writer rules) |
| Topic page and article | `frontend/src/features/subjects/TopicPage.tsx`, `features/knowledge/TopicArticle.tsx` |
| Hubs and shell | `app/shell/{Sidebar,ModulePage,CommandPalette}.tsx`, `features/workspace/{HomePage,MyLearningPage,ProgressPage,activity}.tsx`, `features/subjects/SubjectWorkspacePage.tsx`, `features/settings/SettingsPage.tsx`, `App.tsx` |
| Materials | `features/documents/DocumentView.tsx`, `features/linking/{LinkCard,WhereToStudy}.tsx`, `features/jobs/ProcessingView.tsx`, `features/materials/MaterialsPage.tsx`, `features/curriculum/SyllabusImport.tsx` |
| Removed | `features/ai/AiServicesPage.tsx`, `components/ui/HelpHint.tsx` |
| Key phrases | `backend/app/documents/nlp.py` (links and e-mails removed before phrases are picked) |
| Plain failure texts | `backend/app/worker/runner.py` |
| Strings | `frontend/src/i18n/*.ts` (en/ta/te) |
| Tests | `markdown.test.tsx` (+2), and `shell`, `workspace`, `curriculum`, `documents`, `materials`, `topic` tests now check that removed jargon stays gone; backend `test_documents.py` (+1), `test_jobs.py` (failure text) |

## Checks
- Backend pytest **231 passed**, ruff clean.
- Frontend vitest **62 passed**; typecheck, lint and build pass.
- In the browser, 11 pages were scanned for stage codes, provider/engine names and guide panels, and none were found:
  - Home, My Learning, Subjects, the AI subject workspace, the topic page, Curriculum, Materials (and "What Nexora read"), Progress, Settings, Notes, Pathways.

## Limitations
- Only articles written from now on follow the no-LaTeX rule. Older articles are displayed readably by the renderer; press **Rebuild** on any article to have it rewritten in plain text.
- Strings for screens not touched here (onboarding, curriculum editing) still rely on the 20R localisation pass for full Tamil/Telugu coverage.
