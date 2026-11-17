# 08R-K — Topic Knowledge Base (core): topic articles, material page text, topic Q&A

## Why (your question, answered)
A **topic link** is an index. It records which pages of which file teach a topic, so the right pages can be found,
cited and counted for coverage. On its own it explains nothing. The core of Nexora is that **every topic has its own
deep knowledge**: what it is, how it works and its parts, explained like a good encyclopedia article on that topic
alone, built from your uploaded materials and open sources. The tutor, notes, practice, revision, labs and mind maps
then build on it.

## What you can do now
Open any topic (Subjects → a subject → Syllabus → click a topic):
1. **Build the article.**
   - A **quick version** appears in about 15–30 seconds. Then a **deep version** replaces it automatically once Gemini has written it.
   - **It contains:** a summary; sections (overview, how it works, key ideas, variants, strengths and limits, formulas or complexity, history); **the topic in parts** (every syllabus subtopic plus other sub-areas, each a mini-article); key terms; worked example; common mistakes; uses; *what your materials say*; check-yourself questions with answers.
   - **Every block shows its sources:** **[M#]** is a page or slide of *your* material (click it to open the file), **[W#]** is a Wikipedia passage (linked, CC BY-SA), and *General knowledge* is anything with no source.
2. **Change the language** to தமிழ், తెలుగు or हिन्दी. Sarvam translates the article, and it is kept for next time.
3. **Ask about this topic.**
   - Answers come from your material pages and the article, with the pages they used.
   - Answers that use none of them are labelled *General knowledge*.
   - Off-topic or unsafe requests are refused politely.
4. **Read aloud**, **Download PDF** and **Download Markdown** all include the article.
5. If you link more material to the topic, the article says it is out of date and offers **Update the article**.

## How it works (pipeline)
```
upload ─► every page/slide read and stored (material_pages) ─► material shows "Ready"
            PDF text layer · OCR for scanned/flattened pages (Sarvam Vision → Tesseract → RapidOCR)
            PPTX slides + tables + speaker notes · DOCX sections · images

Build article (background job, cached per topic + language)
  1 evidence  your pages linked to the topic (confirmed first)
              + other pages of the subject that mention the topic's key terms ("suggested")
              → prompt-injection screening (Groq prompt-guard)
              + Wikipedia: the AI proposes exact titles for the topic and each subtopic, Wikipedia verifies them,
                one request per article, relevant sections only
  2 quick     Groq writes two halves at once (gpt-oss-120b: summary + sections, gpt-oss-20b: parts, terms,
              example, mistakes, questions) — separate per-model token budgets, so ~15–30 s
  3 deep      Gemini writes the full article from every passage (long input/output). Busy models fall back
              (3.8 → 3.7 → 3.6 → 3.5-flash → 3.1-pro → 2.5-pro) and the whole step retries after 1 and 2 minutes
  4 checking  only citations that exist are kept; uncited blocks are labelled general knowledge; syllabus
              subtopics missing from the parts are listed
  5 language  ta / te / hi via Sarvam translation (cached)

Ask: question → safety check (gpt-oss-safeguard) → your topic pages + article sections → Groq answer with sources
```

## Built
| Layer | Items |
|---|---|
| DB `20261117071500_topic_knowledge` | `material_pages` (text per page/slide, method, OCR engine, language); `topic_articles` (content JSON, sources, models, inputs hash, status, per language). RLS owner-only; the page row must belong to the same material and version |
| Backend | `app/knowledge/material_text.py` (PDF/PPTX/DOCX/image/TXT reading); `wikipedia.py`; `articles.py` (evidence, quick and deep writers, validation, translation); `service.py` (orchestration, Q&A); `api/v1/knowledge.py` (`GET/POST /syllabus/topics/{id}/article`, `POST …/ask`, `GET /materials/{id}/pages`); uploads read pages in the background; `StorageClient.download`; Gemini fallback to the models this key really has (404 "not available" → next model) |
| Frontend | `components/ui/Markdown.tsx` (safe renderer — React elements only, never raw HTML); `features/knowledge/TopicArticle.tsx` (article with contents, parts, citations, questions, sources, language, rebuild / update, "being written", "updating"); `AskTopic`; topic page integrates them; Read aloud and the Markdown export include the article |

## Verified (actually run)
| Check | Result |
|---|---|
| Backend pytest / ruff | **153 passed** (+8: slide/table/notes reading, text sections, evidence order, injection screening, Wikipedia parsing and per-article requests, validation, stale fingerprint, background job and endpoint rules) · clean |
| Frontend vitest / typecheck / lint / build | **41 passed** (+3: build and progress, sections/parts/citations/answers, Ask with pages) · pass · pass · OK |
| Live — *Introduction to Artificial Intelligence* | your *Introduction to AI* deck was read (39 slides); the article used **4 of your slides + 4 Wikipedia articles**; 6 sections and 9 parts |
| Live — *Uninformed search* | quick article in **15 s** (5 sections; parts BFS / DFS / Uniform-Cost Search, all subtopics covered; Wikipedia BFS, DFS, Dijkstra) |
| Live — Ask | "simple reflex vs goal-based agent" answered with examples from the article; "write my exam answers" **blocked** |
| Live — Gemini deep version | ✅ *Uninformed search*: quick version first, then **gemini-3.8-flash** replaced it **74 s after Rebuild** — 7 sections + 3 parts, ~17,100 characters, 9 key terms, worked example on a weighted graph, **every block cited** (14 Wikipedia sections, 0 uncited). Earlier attempts failed while Gemini was overloaded (HTTP 503) — fixed below |
| Advisors | no new findings |

## Honest limits (and which stage improves them)
- Finding "suggested" pages uses key-word overlap. Meaning-based matching arrives with embeddings and retrieval (11R–12R), and automatic topic links with 10R.
- Background jobs run inside the web server for now. If the server restarts mid-job, press **Build** again (a job older than 6 minutes can be restarted). The durable worker comes in 10R.
- Open sources are Wikipedia for now. Wikibooks, OpenStax and Wikidata are added with the open-corpus index (11R).
- Tamil/Telugu articles are machine-translated; reviewed terminology comes in 20R.
- Free-tier limits: Groq 8k tokens per minute per model; Gemini busy spells. Large syllabi are best built one topic at a time.

## Follow-up fixes (deep version)
- **Malformed JSON:** Gemini sometimes produced invalid JSON on very long answers. It now uses a **response schema** (constrained decoding, so the JSON is always well-formed), with one retry. Its *thinking* is kept low so the article fits the output limit (raised to 32k tokens), and a cut-off answer (`MAX_TOKENS`) moves on to the next model.
- **Model list checked live on this key:** the 3.8, 3.7, 3.6 and 3.5 flash models and the 3.5 and 3.1 flash-lite models work. The pro models are not usable on the free tier (3.1-pro: quota 429; 2.5-pro: "no longer available to new users"), so they were removed.
- **Stuck "being written":** a deep job interrupted by a server restart is shown as interrupted after 15 minutes, and Rebuild retries it. When the deep version cannot be written, the page says so and keeps the quick version.
- **Network blips:** a short loss of connection to Supabase killed a job once. Database requests that are safe to repeat (reads, updates, deletes, upserts — never plain inserts) are now retried twice.
- **Formulas:** inline LaTeX (`$O(b^{d+1})$`, `\lfloor C^*/\varepsilon \rfloor`, `\frac{a}{b}`) is rendered readably — superscripts, subscripts, Greek letters, symbols — with no extra library.
- Tests: backend **154**, frontend **43** (math rendering and no-HTML-injection tests).

## Four difficulty levels (core) — added 2026-11-17
Every topic article is built separately at **Easy**, **Moderate**, **Difficult** or **Advanced**. The level picker sits on the topic page, and the topic Q&A answers at the selected level.

| Level | Meaning | Writer | Live result (*Uninformed search*) |
|---|---|---|---|
| Easy | Beginner: basic idea, analogies, intuition first, every term explained | Groq (two halves in parallel) | ✅ ~70 s, with an *Intuition* section first ("lost key in a house: open every drawer one by one…") |
| Moderate | The student's course level, exam-ready | Groq | builds on request |
| Difficult | Full technical depth: mechanisms, complexity, variants, edge cases | Gemini, every source | ✅ gemini-3.8-flash, ~17k characters, every block cited |
| Advanced | Expert: formal definitions, proofs and derivations, bounds, research directions | Gemini **deeper (medium) thinking**, two halves in parallel, more sources, **arXiv papers [R#]** (CC0) | ✅ gemini-3.8-flash, ~7 min, ~18.5k characters, 20 cited sources: proofs (BFS completeness, UCS optimality), bounds, variants, research directions |

- **DB:** `20261117103000_article_levels` adds `topic_articles.level`; uniqueness is now (topic, language, level). The earlier Gemini article was re-filed as Difficult.
- **Backend:**
  - `LEVEL_GUIDE` and depth per level;
  - `write_groq(level)` and `write_gemini(level)` (Advanced: two halves at once, medium thinking, 20 Wikipedia passages + 8 papers, 5 min per half);
  - `app/knowledge/arxiv.py`;
  - `level` on GET/POST article and on Ask (tutor style per level);
  - if Gemini cannot help, a compact Groq version at the same level is stored and labelled.
- **Frontend:** `LevelPicker` (Easy / Moderate / Difficult / Advanced, each with a one-line meaning); a build button per level; [R#] paper chips; Ask sends the level.
- **Master plan:** two core rules —
  1. the four levels apply to every hub (tutor, notes, practice, revision, labs, visuals, maps, pathways, progress);
  2. Nexora's own models are trained ≥ 5 epochs/rounds with validation loss: level classifier (09R, backprop MLP), mapping scorer (10R, gradient boosting), IRT (15R, gradient descent), mastery XGBoost vs DKT-LSTM (21R), ranker (22R).

  The hosted LLMs are not retrained; that is stated plainly in the plan.
- **Tests:** backend **156**, frontend **44** (level guides, arXiv parsing, level-separated builds, picker, Advanced build and Ask).

### Making Advanced reliable (live findings, 2026-11-17)
- **First try:** one request for the whole Advanced article with *high* thinking ran past 10 minutes. The cause: a timeout was treated as "model busy", so all six fallback models were tried one after another, each with the full wait.
- **Measured:** on an Advanced-sized prompt, *high* thinking used up the whole output budget, so the answer was cut off. *Medium* finished half an article in ~30 s. Gemini's speed under load varies a lot (one *low* run took 325 s).
- **Fix:**
  - Advanced is written as **two halves at the same time**: summary + sections, and parts + terms + questions.
  - Each half uses **medium** thinking, with 5 minutes per half.
  - After a timeout, only **one** sibling model gets a second try.
  - A timeout skips the 60 s / 120 s "busy" retries and goes straight to the labelled compact version.
- **Result:** deep Gemini article in ~7 min (above). arXiv returned no papers on this run, so its sources are Wikipedia only; the [R#] path is covered by tests and by the earlier compact run, which cited 2 papers.
- **Tests:** backend **159** (+3: two-half Advanced, timeout not repeated across models, timeout goes straight to the compact version).
