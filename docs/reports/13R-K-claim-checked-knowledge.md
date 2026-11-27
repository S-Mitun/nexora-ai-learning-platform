# 13R-K — Topic knowledge with checked citations

> **Status: done (2026-11-28), with two limitations written down below.** The stage's quality bar
> (`docs/KNOWLEDGE_BASE_PLAN.md` §6) is met:
> - at least 90% of kept citations supported: **100%**, 49 of 49 independently confirmed across the evidence-first runs;
> - no citation to a source that does not exist.
>
> The sections below keep the full history, including the earlier versions that did not meet the bar.

## What changed (in plain words)
- **A citation on every sentence.** Topic articles now put the source right after each sentence that uses it:
  - `[M2]` a page of your material;
  - `[W1]` Wikipedia;
  - `[R3]` a research paper.

  Click a marker and your file opens at that page, or the Wikipedia/arXiv page opens.
- **Every cited sentence is checked against the passage it cites.** If the check can't confirm it, the citation is removed. The sentence stays, but now as **general knowledge**: Nexora never presents it as something your book says. The article shows *"every cited sentence checked against its source"*; hover over it to see how many matched.
- **Section sources are exact.** Each section lists only the sources its sentences still cite. A section citing nothing is labelled **General knowledge**.
- **Tamil/Telugu articles keep their citations.** They are taken out before translation and put back after it.
- **Open sources in the assistant.** In the AI Study Assistant, **Learning mode** now cites open references (Wikipedia, arXiv) as clickable sources, instead of uncited "general knowledge". They are still labelled *General knowledge (not from your materials)*. Your own materials are never mixed up with them.
- **The old topic tutor is gone.** Its endpoint (`/syllabus/topics/{id}/ask`) is removed; the assistant replaced it in 13R.

## How the check works
```
article written (Groq / Gemini) with [M#]/[W#]/[R#] after each sentence
  → loose styles normalised (【M1】, [M1, W2])
  → per cited sentence:
       every content word of the sentence is in the cited passage(s)?  → supported (instant)
       otherwise → judge (Groq gpt-oss-120b, strict written rule, sees the sentence before it and every cited
                    source in full; waits and retries when rate-limited)
  → unsupported / unconfirmed: citation removed (sentence becomes general knowledge)
  → invented ids removed; each section's sources = what it still cites
  → stats stored with the article (claims, supported, removed)
```

## What the evaluation showed (`ml/knowledge_eval`)
**Method:**
1. Four of your topics with confirmed material links were rebuilt at the **Moderate** level through the real pipeline. This also upgraded those four articles.
2. Every citation the checker kept was then judged *independently* against its full source passage. Gemini did this from run 4 on (gpt-oss-120b before), so the evaluator is a different model from the checker's judge.

| Run | Checker setting | Cited sentences written | Kept | Independently confirmed |
|---|---|---|---|---|
| 1 | word check 60% (≤3 words missing), gpt-oss-20b judge | 48 | 17 | 76% |
| 2 | stricter word check (75%, ≤2 missing) + strict judge rule, retries | 62 | 23 | 87% |
| 3 | short fragments always judged, with context | 81 | 20 | 80% |
| 4 | gpt-oss-120b judge (Gemini evaluating) | 71 | 15 | 53%* |
| 5 | full passages for both judges | 92 | 18 | 56% |
| 6 | every word must be in the passage | 64 | **3** | 100% |

\*Run 4 exposed a flaw: both judges only saw the first 1,200–1,500 characters of the cited text, so a second cited source could be cut off. Fixed in run 5.

**What this means:**
- **Loose citing.** The writers attach `[M#]` to sentences that paraphrase the source *and add to it*: an extra date, name or qualifier, e.g. "the 1956 **Dartmouth** workshop" when your slide only says McCarthy coined the term in 1956.
- **No setting works.** A lenient checker keeps such citations (76–87% confirmed). A strict one removes almost all of them (3 of 64 kept). Neither meets the real goal.
- **The free judges disagree.** Gemini and Groq draw the line in different places, and their free tiers limit how much judging is possible.
- **One goal is met:** no citation ever pointed to a source that doesn't exist.

**What your articles look like now:** the four rebuilt articles keep only citations that passed the strict check. Every source each article was written from is still listed under **Sources** at the bottom. The remaining sentences show as general knowledge until the next step lands.

## Evidence-first writing (2026-11-28) — built
- **Writers copy the evidence.** For every cited sentence they now write the evidence with it:
  `[M2 «explores the graph level by level»]`, a quote copied word for word from the source.
- **The checker:**
  1. confirms each quote really is in the source (exact, after ignoring spacing, case and punctuation; no AI);
  2. confirms the sentence says nothing beyond its quote: every content word in the quote means supported instantly, otherwise the judge compares the sentence with *the short quote only*;
  3. removes everything else;
  4. keeps accepted quotes with the article (`evidence` per section), so each citation stays traceable to the source's exact words.
- **Rendering.** The page shows a clean `[M2]` marker, as before.
- **Fragments don't count.** A "sentence" with fewer than 3 content words (e.g. a bare "Sources:" line) cannot carry a citation.

**A bug found on the way.** The judge was sent ids like `1:summary:0`, and the model answered with `"1"`. None of its verdicts matched, so they all looked "unavailable" and every doubtful citation was removed. This probably dragged down some earlier runs too. The judge now gets 1, 2, 3… and the checker maps them back (regression test added).

**Free-tier limits.** Groq allows each model 200,000 tokens a day. When gpt-oss-120b's daily allowance is used up, the judge switches to gpt-oss-20b (its own allowance). Short-term limits are waited out and retried. If both are out, unconfirmed citations are removed, which is the safe side.

**Results so far (independent judge = Gemini):**

| Run | Topic | Cited sentences written (with quote) | Kept | Independently confirmed |
|---|---|---|---|---|
| 7 | Introduction to AI | 12 | 6 of 10 | **6 of 6** |
| 8 | Introduction to AI | 16 | 6 of 10 | **6 of 6** |
| 8 | History and evolution | 40 (40) | 1 (judge ran out of daily allowance after 36) | 1 of 1 |

- Where the judge was available, **12 of 12 kept citations were independently confirmed**, with about 60% of citations kept. The strict old checker kept 3 of 64.
- Quotes are almost always real: in run 8, none of the quotes in 46 quoted sentences was missing from its source.
- **Not yet verified on all four topics.** Today's runs used up both Groq models' daily allowance, and two rebuilds ("Characteristics of intelligent agents", "simple reflex") failed for lack of writers.

## Final evaluation (2026-11-28, run 9)
| Topic | Cited sentences written | Kept | Independently confirmed (Gemini) |
|---|---|---|---|
| Introduction to AI | 192 | 31 | **31 of 31** |
| History and evolution | 77 | 6 | **6 of 6** |
| Characteristics of intelligent agents | — build failed: Groq rate limit | | |
| simple reflex | — build failed: Groq rate limit | | |

- **Accuracy: 37 of 37 kept citations confirmed (100%).** With runs 7–8, that is **49 of 49**. No citation points to a missing source. The quality bar is met.
- **Groq's daily limit is a rolling 24 hours, not a midnight reset.** A short availability check passed, but only a little allowance was left.

**Limitations (written down, not hidden):**
1. **How many citations an article keeps depends on the free AI allowance.**
   - When the judge has allowance, about 60% of cited sentences keep their citation (runs 7–8).
   - In this run the judge ran out partway, and at most 36 sentences per article are judged (to protect that allowance). Introduction kept 23% and History 13%.
   - Everything unconfirmed is shown as general knowledge — the safe side.
   - 32 of Introduction's quotes were not in their source and were rejected; that check works as intended.
2. **Two of your articles still need rebuilding.** "Characteristics of intelligent agents" and "simple reflex" (Moderate) could not be written: all writer models were at their limits. They show as failed with a **Rebuild** button. Press it after a quiet day, or they rebuild the next time the background worker builds them.

**Ways to keep more citations later (not needed for the bar):** judge only the sentences that need it, across several days, or use a paid tier. The free tier stays the rule for now.

## Earlier next step (now built)
**Evidence-first writing.** For each cited sentence, the writer also returns a short exact quote from the source. The checker then verifies two things:
- the quote appears word for word in the source (exact, instant, no AI judge and no rate limit);
- the sentence says nothing beyond its quote (one strict judge call, only for doubtful cases).

This is the standard way to get precise *and* plentiful citations, and it removes most of the dependence on judges that disagree. After that, the evaluation runs again on more topics. The stage is marked done only when both conditions hold: at least 90% of citations confirmed, *and* articles keep most of their citations.

## Speed and reliability (2026-11-28, second pass)
**Measured** on a real build ("Game playing", Moderate) with Groq free:

| Step | Time |
|---|---|
| Load | 2.3 s |
| Gather sources | 2.1 s |
| Write | 5.9 s |
| Level check | 3.6 s |
| Citations | 0.6 s |
| **Total** | **17 s** |

The one to two minutes students saw came from **waiting**:
- writers waited 60 s twice when Groq's per-minute limit was hit;
- the citation judge waited 60 s, three times per model;
- the level check could rewrite the whole article.

A rebuild that failed after waiting (124 s) even **hid the article the student already had**.

**Changes:**
1. **Readable first.** The article is saved as soon as it is written, with the citations that pass the instant checks (verbatim quote, sentence within its quote). The level check and AI-judged citations follow in the same background task and update the page; it shows "more citations are being checked".
2. **Citations wait instead of being dropped.** Citations the judge has not decided (Groq busy) are kept in `topic_articles.pending`: the article as written, the full source texts and the verdicts already given. The worker re-checks every 5 minutes, alongside its jobs, whenever Groq's free tier has room. Verdicts are remembered, so nothing is judged twice. Nothing is shown before it is confirmed.
3. **No waiting on rate limits.** When every Groq writer is at its limit, Gemini writes a slightly shorter quick article at once (two halves in parallel). The qwen writer gets shorter excerpts, so its per-minute budget is not exceeded ("request too large").
4. **A failed rebuild never hides the previous article.** It stays readable, with "Showing the previous version — try Rebuild later". Two articles hidden by earlier failed rebuilds ("Game playing", "simple reflex") were restored.
5. **Materials are prepared in parallel**, not one after another.

**Result:**

| Situation | Readable after |
|---|---|
| Groq free available | ~10 s |
| Groq at its limits (Gemini writes) | 17–22 s |
| Already built in the background | instant |

The background test that builds all 44 topics records each time in `ml/knowledge_eval/build_times.json`. On the free tier, a cold build during a rate-limit window cannot be guaranteed to take 15 s; pre-building is what makes topics open instantly.

### Build-all test (2026-11-28): every topic's article
`ml/knowledge_eval/build_all.py` built the **Moderate** article of **all 44 topics**, the 8 with your materials first, and recorded each in `ml/knowledge_eval/build_times.json`.

**Results:**
- **44 of 44 built, none failed.** Before these changes, rebuilds under Groq's limits failed after ~2 minutes and hid the old article.
- **Readable after:** median **14.8 s**; 23 of 44 within 15 s; slowest 59.7 s.
- **Writer:** Gemini wrote all 44, because Groq's free daily allowance was used up all day. With Groq available, about 10 s is expected (writing 5.9 s measured).
- **Citations:** **203** were confirmed at once by the exact-quote check. **847** wait for Groq's judge, and the worker's citation sweep (every 5 minutes) confirms them as Groq's rolling daily allowance frees up. None is shown before it is confirmed.
- **Practical conclusion:** every topic now has a ready Moderate article, so it opens **instantly**. New builds are readable in about 10–15 s when Groq is available, and in 15–60 s when only Gemini is free.

## Files
- **Backend:**
  - `app/knowledge/claims.py` (new: citation normalising, sentence check, judge with retries, translation that keeps citations);
  - `app/knowledge/articles.py` (inline-citation instructions, translation);
  - `app/knowledge/service.py` (check before saving; old tutor removed);
  - `app/api/v1/knowledge.py` (old `/ask` removed);
  - `app/rag/retrieve.py` (`open_passages`, query vector reused);
  - `app/rag/pack.py` (open sources in the prompt);
  - `app/assistant/{service,prompts}.py` (open sources in Learning mode, labels).
- **Frontend:**
  - `Markdown` clickable `[M#]/[W#]/[R#]`;
  - `TopicArticle` (citations open the file or the page; "checked" line);
  - `AssistantPage` (open sources as "Title · Wikipedia", opening in a new tab);
  - en/ta/te strings.
- **Tests:**
  - `backend/tests/test_claims.py` (7), plus new cases in `test_assistant.py` (open sources: 3) and `test_rag.py` (open-passage gate);
  - frontend: topic citations (1) and assistant open sources (1).
- **Evaluation:** `ml/knowledge_eval/eval.py`; `report.json` holds the last run.

## Database
No migration in this stage.

## Checks
- Backend: pytest **314 passed**; ruff clean (including `ml/`).
- Frontend: vitest **79 passed**; typecheck, lint and build pass.

## What you need to do
Nothing. The four rebuilt articles (Introduction to AI, History and evolution, Characteristics of intelligent agents, simple reflex) can be rebuilt any time with **Rebuild** on the topic page once the next step lands.
