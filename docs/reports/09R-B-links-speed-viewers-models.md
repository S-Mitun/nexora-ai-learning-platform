# 09R-B — Precise topic links, quick detailed articles, exact viewers, deeper trained models

Requested after 09R:
- articles at every level must load quickly and still be detailed;
- "Where to study it" must be ideal, with strong, precise links that have a real reason, and Nexora must ask before linking;
- every material needs a View button and its exact file format;
- Nexora's models must be trained deeper, for better accuracy.

This stage does all four. It also brings forward 10R's **mapping scorer**, the second trained model.

## 1. Quick, detailed articles at every level
| What changed | Why it is faster or better |
|---|---|
| **Three Groq writers in parallel**, one per model: (1) summary + sections; (2) the topic's parts; (3) terms, worked example, misconceptions, questions. Each falls back to the other models if its own is busy. | Three parts in the time of one, with more room for detail. Moderate sections target 250–400 words. |
| **Progressive Difficult/Advanced**: a complete quick version is stored first, then Gemini writes the full one (two halves in parallel, now also for Difficult) and replaces it. "A more detailed version is being written…" shows meanwhile. | Something complete to read in about 30 s instead of waiting minutes. |
| **Open sources cached per topic for 14 days** (`topic_sources`). | Other levels and rebuilds skip Wikipedia and arXiv, and stay clear of Wikipedia's rate limit (429, Retry-After ~40 s). |
| **Stored 09R prompt-guard scores reused**; any missing ones screened concurrently. All three source families gathered in parallel. | Removes up to 12 sequential screening calls. |
| **The level you view builds by itself.** The "Gemini was busy" note now shows only for Difficult/Advanced. | No Build click; no wrong note on Easy/Moderate. |

Measured live on *Introduction to Artificial Intelligence*:

| Level | Time |
|---|---|
| Moderate | **31 s** (18k characters: 5 sections, 5 parts, 8 terms, a worked example, 5 questions) |
| Easy | about 30 s |
| Difficult | quick version about 30 s; full Gemini version replaced it at **82 s** |
| Before | about 60–70 s for Easy/Moderate; minutes before anything appeared for Difficult/Advanced |

## 2. Precise topic links ("Where to study it")
```
material read (09R pages)                        syllabus topics (in unit order) + subject
        │                                                   │
        ├── 1. Nexora's MAPPING SCORER (trained, XGBoost) ──┤  every (page, topic): meaning of the page and of its
        │      section, rank/margin among ALL your topics, keyword coverage, phrase, BM25 → calibrated probability
        ├── 2. SECTION READING — three language models (gpt-oss-120b, gpt-oss-20b, Qwen) read every page's first
        │      lines against the syllabus, at temperature 0; a page joins a topic only when ≥ 2 of 3 agree
        └── 3. STRICT CHECK — every "covers part" claim and every scorer-only candidate is read again with the full
               page text: teaches / covers part / only mentions / unrelated + a one-sentence reason. Mentions are dropped.
        ▼
  suggestions (status "Suggested — confirm?") with: exact pages/slides · strength · reason · quoted evidence
        ▼
  the student confirms or rejects → rejected topics are never suggested again for that file;
  confirmed links are never moved: Nexora only adds its reason and evidence.
  Each decision is kept in the link history — real labels for retraining the scorer.
```
- **Why links matter** (said on the page): the topic article, the AI tutor, notes and practice read the linked pages first, so their answers come from *your* materials.
- **Each link card** shows:
  - the strength in words: *Teaches it*, *Covers part of it* or *Only mentions it*;
  - its status;
  - the exact slides;
  - **Why linked**;
  - quotes, each with *slide N* (opens the original at that slide) and *read the text*;
  - confidence in words, with the % in a tooltip;
  - Confirm / Not this;
  - for a whole-file link, **"Use slides X–Y instead of the whole file"**.
- **Honest flags:** a confirmed link for which Nexora finds no teaching page is kept but marked: *"Nexora read every page and found none that teaches this topic — please check this link."*
- **Asking first:** each material has *How should Nexora link this file?* (*Suggest topics for me to confirm*, the default, or *I will link it myself*). A file is linked after reading only in suggest mode. **Find topics in this file** (material panel) and **Find pages in my materials** (topic page) run it on demand.

### Live result on your *Introduction to AI* deck (39 slides, 44 syllabus topics, about 45 s)

| Topic | Nexora's link |
|---|---|
| Introduction to Artificial Intelligence (your own whole-file link) | evidence on slides 2–21, reason added, "Use slides 2–21" offered |
| History and evolution | slides 22–24, teaches (suggested) |
| AI applications in real-world scenarios | slides 25–35, teaches (suggested) |
| Characteristics of intelligent agents | slide 4 "An Intelligent Entity" (suggested) |
| simple reflex (your existing link, slides 1–39) | ⚠️ flagged: no slide teaches simple-reflex agents |

## 3. Exact-format viewer
- Every material row has **View** and **What Nexora read**.
- The **Original** tab shows the file as it is:
  - PDF at the page;
  - images;
  - **PowerPoint slides** (pptx-preview), opened at the requested slide, sized from the deck's real 4:3 or 16:9 shape, with ‹ Slide 9 of 39 ›;
  - **Word pages** (docx-preview).
- "Show this page in the original" works from "What Nexora read" for PDF and PPTX.
- The viewers are pinned and load only when such a file is opened: pptx-preview with echarts is a separate 436 kB gzip chunk, and the main bundle is unchanged.
- Links inside rendered files are made safe.
- Recently opened files stay in memory, so reopening is instant.
- npm overrides pin patched **echarts 6.1.0** and **uuid 11.1.1** for the moderate advisories pulled in by pptx-preview. The remaining react-router advisory predates this stage and is noted for 23R.

## 4. Trained models (core rule: at least 5 epochs/rounds, validation loss, reports committed)
### Level classifier v2 — fine-tuned transformer (`ml/level_classifier/train_transformer.py`, `report_v2.json`)
- **Corpus:** the rate-limited topics were completed, giving all 267 topics and **2,331 passages** (Easy 546, Moderate 397, Difficult 605, Advanced 783), split by topic 1,622 / 358 / 351.
- **Model:** **MiniLM-L6 (6 transformer layers, ~22M weights) fine-tuned end to end** by backpropagation, plus the 24 readability measures → 128 → 4.
  - AdamW with warm-up/decay; class-weighted cross-entropy;
  - 5 epochs; best validation loss at epoch 3 (train 0.41 / val 0.414), after which validation loss rose, so early stopping kept epoch 3.
- **What ships:** validation chose **v2 averaged with v1** (val log-loss 0.363 vs 0.370 for v2 alone).

| Level model, same held-out topics | Accuracy | Macro-F1 | OneStopEnglish ρ |
|---|---|---|---|
| Readability formula (FK grade) | 0.47 | 0.42 | — |
| v1 (MLP + logistic regression), first corpus | 0.761 | 0.751 | 0.58 |
| v1, full corpus | 0.809 | 0.778 | 0.58 |
| **v2 + v1 (shipped)** | **0.841** | **0.815** | **0.63** |

- **Per level:** Easy 0.92 · Moderate 0.66 · Difficult 0.71 · Advanced 0.98.
- **Serving:** about 35 ms per text (8.6 s one-time load), falling back to v1 if v2 is missing.

### Mapping scorer — gradient boosting (`ml/mapping_scorer/train.py`, `report.json`, `eval_real.py`, `eval_real.json`)
- **Simulated materials** built from the corpus:
  - each topic's pages kept together;
  - book pages and 5–40-word slide fragments;
  - section-title slides;
  - syllabi of 12–44 related topics;
  - 74k / 16k / 36k (page, topic) pairs, split by topic.
- **Training:** XGBoost, **797 rounds**: training log-loss 0.656 → 0.061, validation 0.658 → 0.073. Validation loss was still falling at the 800-round cap. Isotonic calibration followed.

| Simulated test (unseen topics) | Precision | Recall | F1 |
|---|---|---|---|
| Meaning similarity alone | 0.86 | 0.25 | 0.39 |
| Keyword coverage alone | 0.55 | 0.66 | 0.60 |
| BM25 alone | 0.49 | 0.59 | 0.54 |
| **Mapping scorer, pages** | **0.91** | **0.81** | **0.86** |
| Mapping scorer, topics (recall-oriented first stage) | 0.86 | 1.00 | 0.92 |

**Real evaluation set:** your deck, labelled slide by slide. It's kept outside git and used only for evaluation; you can confirm the labels.

| Your deck: 44 gold slide links, 7 gold topics | Page precision | Page recall | Topic precision | Topic recall |
|---|---|---|---|---|
| Scorer alone | 0.60 | 0.14 | 1.00 | 0.14 |
| **Full pipeline** (two runs, voting) | **0.93 / 1.00** | **0.84 / 0.73** | **1.00 / 1.00** | 0.71 / 0.43 |

What this means honestly:
- A scorer trained on Wikipedia-style text does not, alone, understand lecture slides. With section reading, voting and the strict check, **no wrong topic was suggested**, and the three main sections were found with the right slides every run.
- Smaller partial links (robotics, logic) appear when the readers agree.
- Your Confirm / Not this decisions are stored as real labels for retraining the scorer on real decks (10R).

## Files
| Area | Files |
|---|---|
| Linking | `backend/app/linking/suggest.py`, `backend/app/ml/mapping.py`, `backend/app/api/v1/materials.py` (`POST /materials/{id}/links/suggest`, `link_mode`), `backend/app/api/v1/knowledge.py` (`POST /syllabus/topics/{id}/find-pages`), `backend/app/documents/service.py` (links after reading) |
| Articles | `backend/app/knowledge/{articles,service}.py`, `backend/app/repositories/knowledge.py`, `backend/app/providers/groq_services.py` |
| Level model v2 | `backend/app/ml/level.py` (`LevelHead`, `TransformerLevelModel`), `backend/app/core/config.py` |
| Training and evaluation | `ml/level_classifier/{build_corpus,train,train_transformer}.py` + reports; `ml/mapping_scorer/{train,eval_real}.py` + reports |
| UI | `frontend/src/features/linking/{LinkCard,WhereToStudy,MaterialLinks}.tsx`, `features/materials/{OriginalView,MaterialPanel,MaterialsPage}.tsx`, `features/knowledge/TopicArticle.tsx`, `i18n/documents.ts` |
| Tests | `backend/tests/test_linking.py` (6), `test_topic_knowledge.py` (+4), `frontend/src/tests/viewer.test.tsx` (2), `topic.test.tsx` and `documents.test.tsx` updated |

## Database (applied to nexora-dev)
- `20261117190000_topic_sources_cache`: `topic_sources` (per-topic open-source passages, RLS owner-only).
- `20261117210000_precise_topic_links`: `material_topic_mappings.reason`, `.evidence` (≤ 40 pages with score and quote), `.strength`; `materials.link_mode` (`suggest` / `manual`).
- Advisors: no new security findings; performance INFO only.

## Checks
- Backend pytest **186 passed**; ruff clean (also the ML scripts).
- Frontend vitest **51 passed**; typecheck, lint and build pass.
- Playwright: 6/6.
- All live checks above were run in the app.

## Limitations
- Section reading and the check need Groq. Without it, only very strong scorer results (≥ 0.8) are suggested.
- Partial links depend on the readers agreeing, so some correct partial links are missed rather than guessed. You can add them with *I will link it myself*.
- The real evaluation set is one deck. More labelled real materials, from your confirmations, will be the next training data.
- The level model is still weakest on Moderate vs Difficult (F1 0.66 / 0.71).

## What you can do now
1. Open **Introduction to Artificial Intelligence** → *Where to study it*: confirm or reject the suggestions, press **Use slides 2–21**, and check the flagged *simple reflex* link.
2. Materials → **View** on your deck: the real slides open in Nexora. **What Nexora read** shows its text.
3. Switch article levels: the level you pick builds by itself; Difficult/Advanced show a quick version first.
