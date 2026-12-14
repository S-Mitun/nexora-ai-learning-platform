# U3: Search retune (upgrade pass, step 3 of 5)

Date: 2026-12-14 · Branch `feature/nexora-17r-onward` · Plan: `docs/plans/upgrade-and-17R-26R-plan.md`

## In simple words
Nexora searches your files before it answers. U3 made that search better in three ways:
1. **Each language has its own settings** for how much meaning and how much exact words count.
2. **A Tamil or Telugu question now also finds English pages.** It is searched as you typed it and in English at the
   same time. Before, English was only tried when nothing at all was found.
3. **A small model of our own decides whether your files can answer the question.** Before, one fixed number was used
   for every language, and Tamil students were told "not in your files" for 6 of 10 questions their files did answer.

Two other ideas were tried and measured. One was too slow (the reranker). The other is described below (our own
fine-tuned search model).

This stage was rebuilt on a new laptop. The first version was never pushed from the old one.

## How it was tested
| Language | Data | Train | Dev (tuning) | Test (frozen) |
|---|---|---|---|---|
| English | SciQ, its own three files (CC BY-NC 3.0) | 4000 questions | 600 | 600 |
| Tamil | IndicQA (CC0), whole articles in one part only | 522 | 384 | 371 |
| Telugu | IndicQA (CC0) | 549 | 434 | 415 |

No passage is in two parts (checked). Everything was chosen on dev. Each candidate was scored once on test, and
"today" (12R) was scored on the same test questions. MRR is 1 when the right passage is always first, 0.5 when it is
second. The tuning code ranks exactly like the app: checked on 60 questions per language.

## 1. Settings per language
Optuna, 200 tries per language on dev. A setting only counts if it works on all five groups of questions.

| Language | Test MRR before | After | Gain, with 95 % range |
|---|---|---|---|
| English | 0.939 | 0.941 | +0.002 (-0.009 to +0.013) |
| Tamil | 0.743 | 0.760 | +0.017 (-0.005 to +0.040) |
| Telugu | 0.844 | 0.851 | +0.008 (-0.006 to +0.022) |

Better in all three, so they ship. **The gains are small and not proven**: every range includes zero.

## 2. Tamil and Telugu questions over English files
100 test questions per language, in a library with English and Tamil (or Telugu) pages together. The English wording
is what the translation service really returned, mistakes included.

| Right page in the first 3 | Tamil | Telugu |
|---|---|---|
| Question as asked only | 40 % | 28 % |
| 12R: English only when nothing was found | 83 % | 87 % |
| **U3: both at once** | **90 %** | **91 %** |

The plan's target was 85 %. MRR gain over 12R: Tamil +0.063 (0.010 to 0.118), Telugu +0.045 (-0.007 to 0.101).

**What it costs.** The first version made Telugu questions over Telugu files worse (MRR -0.077 on 23 questions). So a
rule was added: when the question as asked already has strong evidence, its own order is kept. That rule was chosen on
dev and scored as a second candidate: the Telugu cost is now -0.005, Tamil -0.013 (56 questions). Both are inside the
noise, but these two sets are small.

## 3. Can your files answer it?
Nexora's own model: a logistic regression per language on 9 numbers the search already has (closeness of the best
passage, how far it stands out, how many question words it holds). It was trained on the train part.

| Test | English | Tamil | Telugu |
|---|---|---|---|
| Right decisions, 12R | 77.9 % | 66.6 % | 85.3 % |
| **Right decisions, U3** | **86.0 %** | **75.1 %** | **86.5 %** |
| Answerable questions kept, 12R | 95.8 % | 38.8 % | 80.5 % |
| Answerable questions kept, U3 | 88.5 % | 65.2 % | 78.8 % |
| Missing answers caught, 12R | 60.0 % | 94.3 % | 90.1 % |
| Missing answers caught, U3 | 83.5 % | 84.9 % | 94.2 % |
| Look-alike pages caught, 12R | not tested | 85.8 % | 53.9 % |
| Look-alike pages caught, U3 | not tested | 65.1 % | 60.8 % |

"Right decisions" is the average of kept and caught. A look-alike page is about the question but does not hold the
answer. The model was also checked on dev with only 2 to 60 pages to search (a topic with few linked pages): it was
better than 12R at every size.

**Honest reading.** The plan asked for Tamil above 75.7 % and Telugu look-alikes above 69 %. Those two numbers were
measured in 12R on the same questions that had set the threshold. On new questions 12R itself reaches only 66.6 % and
53.9 %. U3 beats it clearly there, but it does **not** reach the plan's numbers (75.1 % and 60.8 %). In Tamil, more
look-alike pages now pass than before; the check of every cited sentence (13R) still comes after.

## 4. Reranker: tried, not used
`bge-reranker-v2-m3` reads the question and each passage together. On this laptop's processor it needs **5 to 9
seconds** for 10 passages, with other jobs running. An answer should start in about 3 seconds. English dev MRR would
have gone from 0.952 to 0.971. It was ruled out on speed, so Tamil and Telugu and the test part were not scored.

## 5. Our own fine-tuned search model
`multilingual-e5-small` was trained for 8 epochs on the graphics card (1500 English, 522 Tamil, 549 Telugu pairs, each with a
wrong but similar passage; validation loss per epoch is in `ml/retrieval_tune/finetune_report.json`).

| Whole search, dev MRR | Before | After (epoch 7) |
|---|---|---|
| English | 0.952 | 0.952 |
| Tamil | 0.780 | 0.780 |
| Telugu | 0.838 | 0.853 |

Tamil did not improve, which was the goal. The one frozen test run was made on the evening of 2026-12-14. Against the
search the app uses now: English 0.941 to 0.958 (range of the gain 0.006 to 0.030), Tamil 0.760 to 0.760, Telugu 0.851
to 0.854 (both ranges include zero). **The app keeps the original model**: the gain is in English only, and switching
would mean new vectors for every stored passage. Search tuning stops here.

## What changed in the app
| File | Change |
|---|---|
| `backend/app/rag/retrieve.py` | weights per language, both wordings fused, the answer model decides the evidence |
| `backend/app/rag/tuning.json` | the settings per language |
| `backend/app/rag/answerable.py`, `answerable.json` | the model: a few numbers, no new package |
| `backend/app/assistant/service.py` | waits up to 2.5 s for the English wording, then searches once with both |
| `ml/retrieval_tune/*` | data split, tuning, two-language test, answer model, reranker, fine-tuning, `report.json` |

Also new: a **Topics** tab on every subject page (find a topic by name, unit or status, open it, change its status).

## Database
None.

## Downloads on this laptop
SciQ train and validation files (Hugging Face, the dataset Nexora already used). PyTorch for the graphics card, in its
own folder `.venv-gpu`: the app still uses the normal version.

## Limits
- The test questions come from SciQ and Wikipedia articles, not from your own lecture files.
- The two-language questions were translated by a machine. Please read a sample (below).
- The translation adds up to 2.5 seconds before a Tamil or Telugu answer starts.
- Not yet checked in the running app with a signed-in student.

## What you need to do
Read about 20 of the Tamil and Telugu questions in
`NexoraData/datasets/u3_retrieval/cross_language.json` and say if any is wrong.
