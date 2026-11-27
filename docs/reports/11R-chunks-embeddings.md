# 11R — Passages, embeddings and search by meaning

**In one sentence:** every material you upload is now cut into small passages that know their pages and their syllabus topics. Each passage gets a "meaning vector", so Nexora can find the passage that answers a question even when it uses different words. This is the base the AI tutor (13R), notes (14R) and practice (15R) build on.

## What happens to a file now
```
upload / new version / Read again
   │
   ├─ read_document (09R)  ──►  check_relevance (10R)  ──►  suggest_links (09R-B)
   │                                                            │
   └─ index_material (11R) ◄──────── links changed (suggested, confirmed, rejected, removed) ── re-tag
        1. split into passages  — parents ≈ 1200 tokens (the context an answer reads)
                                  children ≈ 300 tokens (what search matches), following headings/sections,
                                  never cutting a sentence; every passage keeps its pages ("slides 11–14")
        2. link to topics       — each passage inherits the syllabus topics whose linked pages it overlaps;
                                  confirmed links are kept apart from suggestions (search can trust them more)
        3. find meaning         — each child passage gets a vector in the ACTIVE embedding space
                                  (an unchanged passage reuses its earlier vector — no second model call)
```
- **Search:** `GET /search?q=…` embeds the question, then `match_chunks`, a database function that runs as you, so Row Level Security applies, returns the nearest passages. Each result carries its material, pages and topics. Only current versions count, and materials in Trash are excluded.
- **"What Nexora read"** shows *Searchable: N passages*, or *Preparing for search: x of N* while vectors are being made.
- **Processing** shows a new job: *Preparing it for search*.

## Choosing the embedding model (measured, not assumed)
**The task.** Nexora's own splitter cut every text into ~300-token passages. For each question, *all* passages of that
language are ranked, and we check where the passage holding the answer lands. 300 questions per language:

| Language | Data | Passages |
|---|---|---|
| English | SciQ (science questions with their supporting paragraph) | 494 |
| Tamil | IndicQA Tamil Wikipedia paragraphs | 191 |
| Telugu | IndicQA Telugu Wikipedia paragraphs | 238 |

Each model was run exactly as Nexora runs it in production.

| Model | English recall@5 · MRR | Tamil recall@5 · MRR | Telugu recall@5 · MRR |
|---|---|---|---|
| **multilingual-e5-small** (offline, 384 dims) — **active** | 0.977 · 0.936 | 0.903 · 0.749 | 0.883 · 0.752 |
| gemini-embedding-2 (cloud, 768 dims) — most accurate | **0.987 · 0.957** | **0.953 · 0.838** | **0.927 · 0.831** |
| gemini-embedding-001 (cloud, 768 dims) | 0.987 · 0.955 | not measured — daily limit | not measured — daily limit |

Gemini 2's Tamil and Telugu numbers were measured on the second day's free quota; the run continued from its cache.

*recall@5* is how often the right passage is among the first five; *MRR* rewards it being first. Full numbers are in
`ml/embedding_eval/report.json`.

**Decision: the offline `multilingual-e5-small` stays the active space — the most accurate model is `gemini-embedding-2`.**
- **Gemini 2 is better, most of all in Tamil and Telugu.** Its mean recall@5 is 0.956 against 0.921. Tamil MRR is 0.84 against 0.75, so the right passage comes *first* more often.
- **But the free tier caps Gemini at 100 embeddings a minute and about 1,000 per model per day.** Every uploaded passage *and every search* needs one. One 500-page textbook (~1,500 passages) or a few days of normal searching would exhaust it, and search would stop until the next day. Vectors of different models can't be mixed, so there is no fallback mid-day.
- **The offline model has no cap**, works without internet, and keeps your text on this computer while embedding. In 9 of 10 Tamil/Telugu questions the right passage is still in its top five.
- **12R narrows the gap for free.** Keyword search (exact Tamil/Telugu words) fused with this meaning search, plus reranking, targets the cases where e5 ranks the right passage second or third.
- **Switching later is one line.** With a paid key: `update embedding_spaces set is_active = (id = 3);`. The worker's sweep then re-embeds every passage. The measured scores are stored next to each space in the database.

## Review (2026-11-20): what a second pass found and fixed
I reviewed every 11R file again after the stage was committed. These were real problems:

| Finding | Risk | Fix |
|---|---|---|
| Passages from pages the 09R safety check flagged ("instructions to an AI") were searchable | 13R answers from search results, so injected instructions could reach the AI | Passages store `flagged`; `match_chunks` never returns them |
| Quarantined (off-topic) materials were searchable | 10R promises they stay out until you decide | `match_chunks` skips `relevance_status = 'quarantined'` |
| "Find topics in this file", "Find pages in my materials" and moving a material to another subject changed links without re-tagging passages | search by topic would use stale topics | One shared `request_retag()`, called by every link-changing path (tested) |
| A new version uploaded while an older one was being indexed, or files read on demand, could end up with **no passages**; the sweep only looked for missing vectors | silently unsearchable files | New `materials_needing_work()`: the sweep queues *indexing* for readable files without passages and *embedding* for passages without vectors; direct reads queue indexing too |
| The first search after a restart waited while the offline model loaded | a slow first search | The worker loads the model in the background at start |
| HNSW index use was assumed | slow search as libraries grow | Confirmed with `EXPLAIN`: `Index Scan using chunk_embeddings_s2_hnsw` |

## Review 2 (2026-11-27): ten more problems, all fixed
A second full code review of 11R (commits d51fb71..1e6ebe4) found these. Each fix has a test that fails without it.

| # | Problem (in plain words) | What could go wrong | Fix |
|---|---|---|---|
| 1 | You change a topic link while the file is being indexed | the change was ignored (the second request looked like a duplicate of the running job), so search used old topics | Index and re-tag now share **one job per file**. Before finishing, the job checks: *did a new version arrive or did the links change while I ran?* If so it runs again |
| 2 | A link set to "whole file" still had an old page range | only those pages' passages got the topic | "Whole file" counts as every page, and switching to it clears the range |
| 3 | Supabase returns at most **1000 rows** per request | a long textbook (more than 1000 pages or paragraphs) was only partly indexed, tagged or counted | New `select_all()` reads page by page. It is also used by older reads with the same hidden limit (page lists, link exports, article lists). Checked live: 241 of 241 rows paging by 5 |
| 4 | Scanned files with no text, or a passage that can never be embedded | the half-hourly sweep re-queued them **for ever** | The sweep needs real page text, and it skips a file whose index job failed in the last day |
| 5 | Text without spaces (OCR runs, formulas, Chinese/Thai) was measured as "1 word" | passages never split and were **cut off at 11,000 characters** | Better size estimate (never less than 1 token per 4 characters; CJK/Thai about 1 per character), plus a character cap when grouping. Nothing is cut any more (tested: 60,000 characters in, 60,000 out) |
| 6 | An index job and a re-tag job on the same file ran at the same time | they deleted and inserted the same passages, so one of them crashed | Fixed by the single job per file; vector saves also ignore duplicates |
| 7 | Vectors were reused by the passage text alone, but section titles are embedded too | a passage moved to another section kept the old section's vector | The fingerprint now covers exactly what is embedded |
| 8 | Queueing the search index failed after a file was read | the **read** was reported as failed | Queueing has its own error handling; the sweep catches up |
| 9 | A search of only spaces | passed the length check and searched for nothing | Spaces are trimmed first; under two characters gives a clear message |
| 10 | The worker's warm-up and a first search could load the offline model at the same moment | the model (about 470 MB of memory) was loaded twice | A lock: loaded once |

## Free replacement for "leaked password protection"
Supabase's leaked-password check is a paid (Pro) feature, so its advisor warning remains. Nexora now does the same check itself, for free:
- **When:** at sign-up, password reset and "add a password", before the password goes to Supabase.
- **How:** the browser hashes the password (SHA-1) and sends **only the first 5 characters** of the hash to Have I Been Pwned's free Pwned Passwords service (k-anonymity, padded replies). The match is done on your device; the password never leaves it.
- **Result:** a leaked password is refused with a plain message. If the service can't be reached, the password is not blocked.
- **Tested live:** "password123" was refused (seen in 2,266,677 breaches) and a random password was allowed. The browser's request log showed only `/range/CBFDA`-style prefixes.

## Rate limits, model changes, open knowledge
- **Rate limits.** Gemini's free tier embeds 100 texts per minute per model. When the limit is hit, the indexing job keeps what it saved and waits exactly as long as Google says (its `retryDelay`). It then continues with only the missing vectors.
  - With the active offline model there is no limit at all: your 39-slide deck was embedded in a few seconds.
  - On Gemini, a 39-slide deck takes under a minute and a 500-page book about 15 minutes, within the daily cap.
- **Changing the model.** Each model and dimension is an *embedding space*, and vectors of different spaces are never compared. If the active space changes, the worker's half-hourly sweep finds passages without a vector in the new space and queues their re-embedding. Search keeps working with whatever is ready.
- **Open knowledge.** Wikipedia passages (CC BY-SA) and arXiv abstracts that topic articles fetch are saved once, with their licence and link, in a shared read-only table. They are embedded in the same space, ready for the AI tutor in 13R. Nothing about you is stored with them.

## Security
- Passages and vectors are protected by Row Level Security like every other table.
  - A student can only read and write their own.
  - Insertion checks that the version belongs to them.
  - The worker writes through the per-student client from 10R, where the new tables are on its list.
- The open-knowledge tables are read-only for students; only the server key writes them.
- The two search functions run as the caller (SECURITY INVOKER) with a fixed `search_path`.
- The sweep function is executable only by the server role.

## Files
| Area | Files |
|---|---|
| Passages | `backend/app/documents/chunking.py` (new) |
| Index, search, open knowledge | `backend/app/vectors/{spaces,index,search,open_corpus}.py` (new) |
| Jobs | `backend/app/worker/{queue,handlers,runner}.py` (`index_material`, re-tag after link changes, re-embed sweep) |
| API | `backend/app/api/v1/search.py` (new), `documents.py` (search status), `materials.py` (re-tag on link changes) |
| Provider | `backend/app/providers/embeddings.py` (honours Google's `retryDelay`) |
| Articles | `backend/app/knowledge/service.py` (open passages saved in the background) |
| Evaluation | `ml/embedding_eval/eval.py` + `report.json` |
| UI | `frontend/src/features/documents/DocumentView.tsx`, `i18n/{documents,jobs}.ts` (en/ta/te) |
| Leaked passwords | `frontend/src/lib/pwned.ts` (new), `features/auth/AuthProvider.tsx` |
| Tests | `backend/tests/test_vectors.py` (15), `test_exact_view.py` and `test_providers.py` (updated); `frontend/src/tests/pwned.test.ts` (3); `frontend/src/tests/documents.test.tsx` (+1) |

## Database (applied to nexora-dev)
- `20261119130000_11r_chunks_embeddings` — the `vector` extension (in the `extensions` schema), `embedding_spaces`, `material_chunks`, `chunk_embeddings` (an HNSW cosine index per space), `open_chunks` + `open_chunk_embeddings`, `match_chunks`, `match_open_chunks` and the job kind `index_material`.
- `20261119140000_11r_reembed_sweep` — `materials_missing_vectors()` for the worker (server role only; replaced by `materials_needing_work()`, the old one is left unused because dropping is not allowed here).
- `20261120090000_11r_review_fixes` — `material_chunks.flagged`; `match_chunks` skips flagged passages and quarantined materials; `materials_needing_work()`.
- `20261120100000_11r_gemini2_scores` — Gemini 2's measured scores stored with its (inactive) space.
- `20261119150000_11r_active_space` — makes `multilingual-e5-small` (space 2) the active space and stores its measured scores next to it.
- Advisors:
  - security: only the known leaked-password setting;
  - performance: "unused index" notes on the new, still-empty tables.

## Checks
- Backend pytest **246 passed**, ruff clean (including `ml/embedding_eval`). After review 2: **257 passed**.
- Frontend vitest **65 passed**; typecheck, lint and build pass.
- **Live, your *Introduction to AI* deck:**
  - indexed into 4 parent + 13 child passages (slides 1–39), every one tagged with its topics;
  - all 13 embedded offline in a few seconds.
- **Search as you, through Row Level Security** (a rolled-back transaction acting as your account):
  - *"what is the turing test"* → slides 11–12, "Acting Humanly — also called Turing Test Approach" (0.88), then slides 13–15, "Qualities required to pass Turing Test" (0.85);
  - *"four categories of definitions of AI"* → slides 9–10, "General Definitions of AI" (0.90).
- **Isolation:** the same search as another user returned **0 rows**.
- **Open knowledge:** 48 Wikipedia passages (12 articles, CC BY-SA 4.0) and 16 arXiv abstracts (CC0) were stored and embedded. A second run adds nothing.
- **Fixed during the live checks:**
  - **Duplicate open passages:** the same passage under several topics made a batch upsert fail. Duplicates are now removed first (regression test added).
  - **Too-small passages:** slide titles split passages on almost every slide. A section change now splits only when the passage is half full, so slide decks get ~1–3 slides per passage.
  - **Rate limits:** Gemini's rate-limit reply now tells the job exactly how long to wait.

## Downloads (approved)
- `intfloat/multilingual-e5-small` (MIT licence, 470 MB): safetensors weights and tokenizer only, in the Hugging Face cache.
- IndicQA Tamil and Telugu (ai4bharat, CC0, 5.7 MB) in `D:/NexoraData/datasets/indicqa`.
- Both are outside git, and so is the evaluation's vector cache (`D:/NexoraData/datasets/embedding_eval_cache`).

## Limitations
- **Search box:** a search box in the Materials hub (keyword + meaning, fused and reranked) comes in **12R**. This stage provides the meaning half and the `/search` API.
- **Gemini comparison:** it is incomplete on the free tier; see the decision above.
- **Tamil and Telugu results:** both were measured on Wikipedia text (IndicQA). The first Tamil or Telugu material you upload is the real test, and 12R's evaluation adds it.
- **Picture text:** search uses text Nexora could read, including the text inside pictures (10R-B). Diagrams without words are not searchable.
