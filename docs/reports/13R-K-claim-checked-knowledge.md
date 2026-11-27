# 13R-K — Topic knowledge with checked citations (IN PROGRESS)

> **Status: in progress, not done.** The quality bar for this stage is "at least 90% of an article's citations are
> really supported by their source, while articles stay well cited". It is **not met yet**; see "What the
> evaluation showed". Everything below is built, tested and pushed. The remaining step is named at the end.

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

## The next step (to finish 13R-K)
**Evidence-first writing.** For each cited sentence, the writer also returns a short exact quote from the source. The checker then verifies two things:
- the quote appears word for word in the source (exact, instant, no AI judge and no rate limit);
- the sentence says nothing beyond its quote (one strict judge call, only for doubtful cases).

This is the standard way to get precise *and* plentiful citations, and it removes most of the dependence on judges that disagree. After that, the evaluation runs again on more topics. The stage is marked done only when both conditions hold: at least 90% of citations confirmed, *and* articles keep most of their citations.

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
