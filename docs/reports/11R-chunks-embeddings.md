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
| **multilingual-e5-small** (offline, 384 dims) | **0.977 · 0.936** | **0.903 · 0.749** | **0.883 · 0.752** |
| gemini-embedding-2 (cloud, 768 dims) | 0.987 · 0.957 | not measured — daily limit | not measured — daily limit |
| gemini-embedding-001 (cloud, 768 dims) | not measured — daily limit | not measured — daily limit | not measured — daily limit |

*recall@5* is how often the right passage is among the first five; *MRR* rewards it being first. Full numbers are in
`ml/embedding_eval/report.json`.

**Decision: the offline `multilingual-e5-small` is the active space.**
- It is the only model measured on all three languages. In 9 out of 10 Tamil and Telugu questions, the right passage is in the top five.
- `gemini-embedding-2` was a little better on English: 0.987 against 0.977.
- **The deciding fact:** Gemini's free tier allows 100 embeddings per minute **and about 1,000 per model per day**. The evaluation hit that cap and could not finish Tamil and Telugu. One 500-page textbook (~1,500 passages) would also exceed a day's allowance, so Gemini cannot index a student's library on this key.
- The offline model has no quota, works without internet, and keeps your text on this computer while embedding.
- Gemini stays available as its own space (ids 1 and 3). If a paid key is added, the comparison can be finished. The cached batches mean only the missing ones are sent. Switching spaces re-embeds everything automatically through the worker's sweep.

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
| Tests | `backend/tests/test_vectors.py` (13), `test_exact_view.py` and `test_providers.py` (updated); `frontend/src/tests/documents.test.tsx` (+1) |

## Database (applied to nexora-dev)
- `20261119130000_11r_chunks_embeddings` — the `vector` extension (in the `extensions` schema), `embedding_spaces`, `material_chunks`, `chunk_embeddings` (an HNSW cosine index per space), `open_chunks` + `open_chunk_embeddings`, `match_chunks`, `match_open_chunks` and the job kind `index_material`.
- `20261119140000_11r_reembed_sweep` — `materials_missing_vectors()` for the worker (server role only).
- `20261119150000_11r_active_space` — makes `multilingual-e5-small` (space 2) the active space and stores its measured scores next to it.
- Advisors:
  - security: only the known leaked-password setting;
  - performance: "unused index" notes on the new, still-empty tables.

## Checks
- Backend pytest **244 passed**, ruff clean (including `ml/embedding_eval`).
- Frontend vitest **62 passed**; typecheck, lint and build pass.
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
