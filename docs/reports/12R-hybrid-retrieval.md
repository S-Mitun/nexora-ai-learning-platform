# 12R — Hybrid retrieval: finding the right page, and knowing when there is none

## What it is (in plain words)
When you search your materials, or when the 13R assistant answers from them, Nexora now looks for the answer in
two ways at once:

1. **By meaning.** This finds paraphrases and other languages. "Who invented the term AI?" finds "John McCarthy coined the term".
2. **By words.** This finds exact names, codes and formulas, which meaning tends to blur. This search works for English, Tamil, Telugu and any other script.

The two lists are combined so that a passage found by both rises to the top. Repeats are dropped, so the same slide
from two copies of a file is shown once. Every result keeps its **page or slide numbers**.

Nexora also decides whether it has **real evidence**. If nothing in your materials clearly answers the question, it
says so instead of pretending. 13R will only answer "from your materials" when there is evidence.

**Where you see it:** in **Materials → All materials**, the search box now also shows **"Found inside your materials"**.
Each result shows the file, the slide or page, and the passage with your words highlighted. Clicking a result opens the file at that page.
Choosing a subject searches only that subject.

## Pipeline
```
question ─► keywords (question words like "what/என்ன/ఏమిటి" removed; Tamil/Telugu endings also tried)
        └─► meaning vector (offline multilingual-e5-small)
             │
             ▼  scope ladder (the active workspace only — never another level's or curriculum's materials)
   topic given:  confirmed pages of the topic → all pages linked to it → its subject → whole library
   subject given: subject → library            files given: only those files
             │   each step: match_chunks_scoped (meaning) ‖ keyword_chunks (pgroonga words), 30 each
             ▼
   fusion (Reciprocal Rank Fusion) → no repeats (MMR) → evidence gate
             │                        stop widening as soon as a step has evidence ("auto" scope)
             ▼
   results with pages + scope searched + evidence strong / some / none
             ▼ (13R)
   source packing: each hit widened to its ~1200-token parent passage, siblings merged, budget kept,
   numbered S1, S2 … as delimited data blocks
```

## How well it works (measured, `ml/retrieval_eval/report.json`)
**Public benchmarks** use the same data as 11R:
- English: SciQ, 300 questions.
- Tamil and Telugu: IndicQA, 300 questions each.

| | recall@1 | recall@5 | MRR | nDCG@10 |
|---|---|---|---|---|
| English — meaning only | 0.903 | 0.977 | 0.936 | 0.948 |
| English — **hybrid** | **0.933** | **0.983** | **0.956** | **0.963** |
| Tamil — meaning only | 0.633 | 0.903 | 0.749 | 0.791 |
| Tamil — **hybrid** | **0.683** | **0.923** | **0.789** | **0.829** |
| Telugu — meaning only | 0.640 | 0.883 | 0.752 | 0.793 |
| Telugu — **hybrid** | **0.780** | **0.933** | **0.845** | **0.870** |

Hybrid beats meaning-only search in all three languages. Telugu gains the most: the top result is right 78% of the
time instead of 64%.

**What the evaluation changed.** The first version ranked keyword hits by how often the words occur, as pgroonga does by
default. That made English *worse* (recall@1 0.903 → 0.780), because long passages that repeat one common word won.
Keyword hits are now ranked by **how many different question words they contain** (longer words count more).
The database function does exactly this, so production matches what was measured.

**Your deck** (*Introduction to AI*, 13 passages):
- 26 hand-checked questions (`ml/retrieval_eval/deck_questions.json`), 4 of them in Tamil and Telugu.
- **Citation page accuracy:** the right slide is in the top 3 for **96%** of questions, and is the first result for 81% (meaning-only: 85%).
- English and Telugu reach 100% in the top 3. The Tamil "two main goals of AI" question misses: an English deck and a Tamil question are the hardest case, and translation comes in 20R.
- **All 5 questions the deck cannot answer** (photosynthesis, Newton's law, quicksort, Krebs cycle, the capital of India in Tamil) were correctly reported as **"no evidence"**.

**Evidence gate.** It is calibrated, not guessed:
- **Test:** every benchmark question is searched twice — once with its answer in the library, and once with the answer's whole source paragraph removed.
- **Gate score:** the best meaning score, plus 0.15 × the share of question words found in the returned passages.
- **Thresholds:** at or above **0.93** there is evidence; at or above **0.975** the evidence is strong.
- **Results:**
  - 87% of "answer not in the library" cases are caught.
  - 72% of answerable ones keep their evidence.
  - Balanced accuracy is 0.80, up from 0.73 with the meaning score alone.
- IndicQA's own *unanswerable* questions ask about a paragraph that *is* in the library: 91% (Tamil) and 69% (Telugu) were still flagged. Catching the rest is the job of 13R's answer check, which reads the passage itself.

## Isolation (tested live on nexora-dev, in transactions that are rolled back)
| Check | Result |
|---|---|
| Another student searches (meaning and words) | 0 rows |
| You search with another subject's filter | 0 rows |
| You search with another workspace's id | 0 rows |
| "Confirmed pages only" for a topic you never linked | 0 rows |
| A copy of your deck placed in an inactive workspace (other level/curriculum) | visible without the filter (4), **0 with the active-workspace filter** that every search uses; your deck still 4 |
| The worker's server key (bypasses Row Level Security) calling retrieval | refused (test) — the functions are not even granted to it |

## Files
- `backend/app/rag/terms.py`: keywords for any script (question words removed, Tamil/Telugu endings, never query syntax).
- `backend/app/rag/retrieve.py`: fusion, no-repeats, scope ladder, evidence gate.
- `backend/app/rag/pack.py`: source packing for 13R.
- `backend/app/api/v1/search.py`: `GET /search?q=&subject_id=&topic_id=&material_id=&scope=auto|topic|subject|library`. It returns passages with pages, how each was found, the scope searched, whether it widened, and the evidence level. The old meaning-only `app/vectors/search.py` was removed.
- Frontend:
  - `frontend/src/features/materials/InsideSearch.tsx`;
  - `useInsideSearch` in `hooks.ts`;
  - the Materials page;
  - en/ta/te strings in `i18n/materials.ts`.
- `ml/retrieval_eval/eval.py`, `deck_questions.json`, `report.json`.
- Tests: `backend/tests/test_rag.py` (15), `frontend/src/tests/search.test.tsx` (4).

## Database (applied to nexora-dev)
| Migration | What |
|---|---|
| `20261127100000_12r_hybrid_retrieval` | `pgroonga` extension (free), full-text index on passage text, `(context_id, subject_id)` index, `match_chunks_scoped` + `keyword_chunks` (SECURITY INVOKER, students only) |
| `20261127110000_12r_keyword_coverage` | keyword ranking by distinct question words (the measured improvement) |

Advisors: security shows only the known leaked-password warning, which is replaced by the free in-app check (SEC-12). Performance shows only "unused index" notes, which are normal on a small development database. New security entry: SEC-31.

## Checks
- Backend: pytest **270 passed**; ruff clean (including `ml/retrieval_eval`).
- Frontend: vitest **69 passed** (4 new); typecheck, lint and build pass.
- Live: keyword search through RLS on your deck. "turing test" → slides 11–12, then 13–15. "rational agent" → slides 19–21.

## Not done in 12R, and why
- **The reranker** (bge-reranker-v2-m3) is a 1.1 GB download, so it needs your approval. It was not tried, and nothing in the code depends on it. Tell me if you want it measured; it is kept only if the evaluation shows a gain.
- **SQuAD v2** was not downloaded. IndicQA already contains SQuAD-v2-style unanswerable questions, so the abstention test uses those (no extra download).
- **Cross-language search** (a Tamil question against an English textbook) works only partly through the multilingual model (Tamil deck question: top 3 in 1 of 2). Translation comes in 20R.
- **The open corpus** (Wikipedia/arXiv, labelled as general knowledge) joins retrieval in 13R, where answers are labelled *from your materials* or *general knowledge*.

## Review (2026-11-27): what a second pass over 12R found and fixed
| Problem (in plain words) | What could go wrong | Fix |
|---|---|---|
| A parent passage too big for the budget, with two of its children found | the second child was merged into the first child's source, so **its text was dropped while its id was listed** — 13R would cite text it never saw | Only a source holding the whole parent absorbs sibling hits; otherwise each child is its own source |
| A passage containing `<source id="S9" …>` | could pose as an extra source inside the 13R prompt (only closing tags were neutralised) | Opening and closing tags (any spacing/case) are neutralised; quotes and brackets are removed from titles |
| One big passage after the first source | stopped packing, so smaller relevant passages behind it were lost | Skips it and keeps filling the budget |
| `scope=topic` with an unknown topic, `scope=subject` without a subject | silently searched the whole library | Returns nothing with the note `scope_unavailable` |
| Files chosen by id from an older workspace | returned nothing, with no reason given | Files the student picks are searched as chosen (Row Level Security still keeps them to the owner); workspace filtering applies to everything else |
| "Search titles and inside your files…" on the Trash / Not-linked tabs | promised a search those tabs don't do | Those tabs say "Search by title…" (en/ta/te); unused string removed |
| Topic lookup ran before the other lookups | slower search with a topic | Runs in parallel with them |

Five regression tests added (`backend/tests/test_rag.py`: 20 tests). Backend **275 passed**, frontend 69 passed;
typecheck, lint and build pass. The evaluation numbers are unchanged: none of these paths are part of what it
measures.

Commits: `c4c9857` (only the removal of the old meaning-only search: a failed `git add` left the rest out) and
`bc2db82` (the stage), both pushed; this review is a separate `fix(rag)` commit.

## Review of 11R (done first in this session)
Ten problems found by a second review were fixed and pushed as `86bdd6d` (see the 11R report, "Review 2"):
- lost re-tags while a job ran;
- the 1000-row limit on large textbooks;
- endless re-indexing;
- text without spaces being cut off;
- colliding jobs;
- the vector reuse key;
- a read wrongly marked failed;
- blank searches;
- the model loading twice;
- whole-file links.

## What you need to do
- Nothing is required.
- **Optional:** sign in in the app's browser pane so the search box can be checked live with your account. The API, database and screen are tested, but the signed-in click-through needs your sign-in.
- **Optional:** approve the 1.1 GB reranker download if you want it evaluated.
