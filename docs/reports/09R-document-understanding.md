# 09R — Document understanding & NLP (and Nexora's first trained model)

## What this stage is (plain words)
Up to 08R, Nexora kept the *plain text* of each page of your materials. Now it **understands the document**:

- it tells headings from paragraphs, bullet lists, tables, pictures and speaker notes;
- it keeps them in reading order, with where each one sits on the page;
- it builds the document's **outline** (its chapters and sections);
- it drops repeated headers, footers and page numbers;
- for every page it records:
  - the **language**;
  - the **key phrases**;
  - how difficult the page **reads** (Easy / Moderate / Difficult / Advanced);
  - for scanned pages, how clearly they were read;
- it checks every page for **hidden instructions to an AI** (prompt injection). Flagged pages are left out of AI answers.

In the Materials hub, every material now has two tabs:
- **Original:** the file itself.
- **What Nexora read:** the overview, the outline, and each page or slide as Nexora understood it. Older uploads have a **Read it now** button.

This stage also trains **Nexora's own model**: the **level classifier**. It is a small neural network, trained with backpropagation for at least 5 epochs with a validation loss, as the core rule asks. It:
- reads any text and says which of the four levels it is written at;
- tags your material pages by level;
- checks every topic article. An Easy or Moderate article that reads two or more levels away from the one you asked for is written again.

## Pipeline
```
upload / new version / "Read again"
  └─ background task (worker thread for CPU work)
     1. LAYOUT  (app/documents/layout.py)
        PDF   pypdfium2: every text line with its box and font size
              · body size = most common size; clearly larger short lines → headings, ranked into levels by size
              · "2.3 Title" lines → headings; "•", "-", "1)" lines → list items; wrapped lines merge into paragraphs
              · text in the top/bottom 8% of the page, repeated on many pages and not larger than body text
                → running header/footer/page number → left out
              · pages without a text layer → OCR chain (Sarvam Vision → Tesseract eng+tam+tel → RapidOCR)
              · bookmarks (if ≥ 3) or detected headings → outline
        PPTX  title placeholder → heading; text boxes → bullets/paragraphs; tables; pictures' alt text;
              speaker notes; reading order top→bottom, left→right; slide titles → outline
        DOCX  Word heading styles, list paragraphs, tables, in order; ~2500-character sections that start at a heading
        TXT / image  '#' headings, bullets, numbered lines, title lines; wrapped bullets re-joined
     2. NLP     (app/documents/nlp.py)
        language from the writing system (Tamil, Telugu, Devanagari, Latin) + code-mixed flag
        key phrases: TF-IDF over the document's own pages (1–3 words, stop words out, contained phrases dropped)
        OCR quality in words: clear (≥ 85%) · partly (60–85%) · poorly (< 60%) — the % is in a tooltip
        level of each page and of the whole document  ← Nexora's level classifier (below)
     3. SAFETY  Groq prompt-guard (llama-prompt-guard-2-86m) on every page (phrase check as the floor) → flagged ≥ 0.9
     4. CHECK   Sarvam text-lid confirms the document's main language
     5. STORE   material_pages (+ OCR confidence, key phrases, level, mixed-script)
                document_elements (kind, text, heading level, box, heading path)
                document_analyses (outline, key phrases, languages, level, OCR, screening, notes)
                → material status Ready (or "Could not read" + reason; "Read again" retries)
```

## Level classifier (Nexora's own trained model)
**What it learns:** to look at a passage (~150 words) and say Easy, Moderate, Difficult or Advanced.

**Data**: 1,744 passages in total (2 MB), stored in `D:\NexoraData\datasets\level_corpus` and not committed. Each passage is a 60–220-word paragraph. The data card is in the report.

| Level | Source | Passages |
|---|---|---|
| Easy | Simple English Wikipedia (CC BY-SA) | 404 |
| Moderate | English Wikipedia lead sections | 298 |
| Difficult | English Wikipedia technical sections (algorithm, analysis, proof, …) | 485 |
| Advanced | arXiv abstracts (CC0) | 557 |

- Wikipedia rate-limited the download (429, "retry after ~40 s"). The builder waits as asked and caches every topic, so a rerun resumes.
- 206 of 267 Wikipedia topics and 191 of 267 arXiv topics were fetched. The corpus was built from those.

**Split:** by topic, 70 / 15 / 15 (1,206 / 270 / 268 passages). The test topics never appear in training, so the model must judge *level*, not recognise the subject.

**Features:** 24 readability and style measures, plus a 128-dimension text vector:
- sentence length, syllables per word, Flesch, FK grade;
- maths symbols, "we propose / prove", "you / your", nominalisations, …;
- the vector is TF-IDF of words and word pairs reduced by SVD;
- everything is standardised. The same code (`app/ml/level.py`) is used for training and serving.

**Training (backpropagation):**
- PyTorch MLP, ReLU and dropout, class-weighted **cross-entropy loss**, **Adam** (a gradient-descent optimiser), batches of 64;
- **at least 5 epochs**, early stopping when **validation loss** stops improving (patience 8), keeping the best epoch.

Four sizes were tried, and validation loss picked the winner:

| Hidden layers | Dropout | Weight decay | Epochs run | Best epoch | Val loss | Val macro-F1 |
|---|---|---|---|---|---|---|
| 128 → 64 | 0.2 | 1e-4 | 15 | 7 | 0.577 | 0.754 |
| 64 → 32 | 0.3 | 1e-3 | 23 | 15 | 0.562 | 0.753 |
| **256** | **0.4** | **1e-3** | **20** | **12** | **0.544** | **0.787** |
| 64 | 0.5 | 3e-3 | 33 | 25 | 0.557 | 0.757 |

Loss of the chosen network:

| Epoch | 1 | 5 | 10 | **12** | 15 | 20 |
|---|---|---|---|---|---|---|
| Training loss | 1.28 | 0.50 | 0.26 | **0.21** | 0.15 | 0.10 |
| Validation loss | 1.09 | 0.63 | 0.55 | **0.544** | 0.57 | 0.57 |

Training loss keeps falling; validation loss is lowest at epoch 12 and rises after it (overfitting begins). Early stopping keeps epoch 12.

**What ships:** validation also compared the network alone with the network averaged with a logistic regression on the same features. The average had the lower validation log-loss (0.496 vs 0.506), so it ships. Test results were not looked at for this choice.

**Results on the held-out topics** (268 passages):

| Model | Accuracy | Macro-F1 |
|---|---|---|
| Always guess the commonest level | 0.31 | 0.12 |
| Readability formula (Flesch–Kincaid grade, thresholds fitted on training data) | 0.47 | 0.42 |
| Network alone | 0.74 | 0.73 |
| Logistic regression alone | 0.77 | 0.76 |
| **Shipped: network + logistic regression** | **0.76** | **0.751** ✅ target ≥ 0.75 |

Per level (precision / recall):
- Easy 0.81 / 0.81
- Moderate 0.59 / 0.80
- Difficult 0.72 / 0.55
- Advanced 0.89 / 0.90

**The weak spot is Difficult vs Moderate:** both come from English Wikipedia and read alike. The tutor-, quiz- and article-level data from later stages (13R–15R) will give better Moderate/Difficult examples.

**Outside check, OneStopEnglish** (567 news texts at 3 reading levels, never used in training): the predicted level rises with the real reading level.
- Elementary 0.37, Intermediate 0.65, Advanced 1.26, on a 0–3 scale.
- Spearman ρ = 0.58 (p ≈ 10⁻⁵³).

**Live examples:**
- a recipe-style explanation → Easy (1.00);
- a formal shortest-path invariant proof → Difficult (0.99);
- a research abstract → Advanced (1.00);
- the Wikipedia lead of *Breadth-first search* → Difficult (0.69), which should be Moderate (the known weak spot).

**Files:**
- Weights: `D:\NexoraData\models\level_classifier\` (outside git).
- Training script and full report: `ml/level_classifier/{build_corpus.py, train.py, report.json}`.
- Reproduce:

```bash
D:/anaconda/envs/nexora-ai/python.exe -I ml/level_classifier/build_corpus.py --from-cache
D:/anaconda/envs/nexora-ai/python.exe -I ml/level_classifier/train.py
```

The seed is 42.

## Files
| Area | Files |
|---|---|
| Layout / NLP / analysis | `backend/app/documents/{layout,nlp,analyse,service}.py` |
| Level model (features + NumPy serving) | `backend/app/ml/level.py` |
| Training | `ml/level_classifier/build_corpus.py`, `ml/level_classifier/train.py`, `ml/level_classifier/report.json` |
| API | `backend/app/api/v1/documents.py` — `GET /materials/{id}/document`, `GET …/document/pages/{n}`, `POST …/document/read` |
| Article level check | `backend/app/knowledge/service.py` (`_check_level`, `article_text`) |
| Old page reader | `backend/app/knowledge/material_text.py` is now a thin wrapper over the layout reader (one way of reading files) |
| UI | `frontend/src/features/documents/{DocumentView.tsx,hooks.ts}`, `MaterialPanel.tsx` (Original / What Nexora read tabs), `i18n/documents.ts` |
| Tests | `backend/tests/test_documents.py` (15), `test_topic_knowledge.py` (+2), `frontend/src/tests/documents.test.tsx` (2), `topic.test.tsx` (level check) |

## Database (migration `20261117150000_09r_document_understanding`, applied to nexora-dev)
- `material_pages` gains: `ocr_confidence`, `keyphrases text[]`, `level`, `level_confidence`, `mixed_script`.
- `document_elements`:
  - one row per heading, paragraph, list item, table, figure or notes block;
  - `bbox real[4]` (fractions of the page, origin top-left), `section_path text[]`;
  - unique (version, page, seq).
- `document_analyses`:
  - one row per material version: `status` reading / ready / failed, `summary jsonb`, `error`;
  - a reading left for more than 15 minutes is reported as interrupted, and "Read again" retries.
- RLS: owner-only, and the version must belong to the user. Grants: elements select/insert/delete; analyses select/insert/update/delete.
- Advisors:
  - Security: no new findings. Leaked-password protection is the known dashboard setting.
  - Performance: "unused index" INFO on the new, still-empty tables.

## Live check on your material
**Introduction to AI** (PPTX, 39 slides) was read in under a minute:
- 36 headings, 157 bullets, 29 paragraphs and 14 pictures with alt text;
- an outline of 36 entries from the slide titles;
- English, confirmed by Sarvam;
- Groq prompt-guard screened every slide and found nothing.

Two scanned syllabus PDFs were read offline with Tesseract (nothing uploaded):
- about 90% OCR confidence, which shows as "read clearly";
- key phrases such as *dynamic programming*, *travelling salesman*, *brute force* and *knowledge representation*.

Fixes found while testing live:
- PowerPoint soft line breaks are now spaces.
- Words in separate text runs are no longer glued together.
- Filler words were removed from the key phrases.
- Wrapped OCR bullets are re-joined.
- A large chapter title repeated on every page is kept, not treated as a running header.

**With the trained model** (after you signed in again):
- **Your slides:**
  - 15 of 39 slides got a level: 5 Easy, 3 Moderate, 4 Difficult, 3 Advanced. The other 24 are under 40 words, too short to judge, and are left unrated.
  - No level clearly leads for the whole deck (Easy 32%, Advanced 30%), so the overview says **"a mix of levels"** instead of a misleading single word. Slide bullets are short fragments, unlike the prose paragraphs the model learned from.
- **New Moderate article** for *Uninformed search*:
  - The level check reads it as Difficult (78%).
  - That's one step off, so it is not rewritten (the rule is two or more), and the article shows the verdict. This matches the model's known Moderate/Difficult confusion.

## Tests and checks
| Check | Result |
|---|---|
| Backend pytest | **176 passed**: +15 document tests (layout per format, bookmarks, OCR path, OCR text rules, NLP, readability features, NumPy forward pass and ensemble, analysis summary and screening, storage replace-on-reread, endpoints, stale reading) and +2 article level-check tests |
| Backend ruff | clean (ML scripts also clean with the backend config) |
| Frontend vitest | **49 passed** (+2 "What Nexora read": overview in words, outline jump, headings, lists, tables, notes, OCR label, flagged page, Read it now and polling; topic article shows the level check) |
| Typecheck / lint / build | pass |
| Playwright (Edge, desktop + mobile) | 6 / 6 |
| Supabase advisors | no new security findings; performance INFO only (unused indexes on new tables) |
| Live | PPTX read in the app; 2 scanned PDFs read offline; trained model loaded by the server |

## Changes from the original plan (and why)
- **No Docling, spaCy or lingua** (~1 GB of downloads):
  - pypdfium2 (already installed for OCR) gives line boxes and font sizes, which is enough for headings, lists, paragraphs, page furniture and boxes;
  - python-pptx and python-docx give exact structure;
  - writing-system detection is exact for en/ta/te/hi, and Sarvam text-lid confirms it.
- **Not built yet:**
  - **Named-entity recognition:** nothing uses it before 19R (mind maps), where Groq/Gemini extract entities with citations.
  - **PDF tables:** a PDF table comes out as paragraphs. Tables are exact for PPTX and DOCX.
- **Gemini whole-PDF outline and Groq-vision figure descriptions** (listed in the AI-services amendment) are left to 10R. Running them on every upload in the background job would spend quota before the student needs them, and 10R adds the durable job queue they belong in.

## Limitations (honest)
- Reading order follows the PDF's content order. Two-column papers can interleave columns.
- Headings are found from font size. A document that uses only bold body-size headings gets paragraphs instead (unless the headings are numbered like "2.3 Title").
- The level model judges *English* text; Tamil and Telugu pages get no level yet (20R).
- The prompt-guard model reads the first ~2000 characters of a page. The phrase check covers the rest.

## Commit / push
Commit `feat(nlp): 09R document understanding, NLP and trained level classifier` on `feature/nexora-development`, pushed to origin; the remote hash was confirmed after the push. Model weights and datasets are outside git.

## What you can do now
1. Materials → open **Introduction to AI** → **What Nexora read**: see the outline, the key phrases and each slide as text.
2. Upload a scanned PDF and watch it read; the OCR quality is shown in words.
3. Topic articles now carry a **level check**; the classifier's verdict is stored with every article.
