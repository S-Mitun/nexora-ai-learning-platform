# U4: Nexora's own models

Date: 2026-12-14 · Branch `feature/nexora-17r-onward` · Plan: `docs/plans/upgrade-and-17R-26R-plan.md`

## In simple words
Nexora has small models of its own. This stage tried to make them better, with one rule: tune on one part of the data,
score once on a part the model never saw, and use the new one only if it wins.

| Model | Result | In the app? |
|---|---|---|
| Text level (easy to advanced) | better: 0.815 to **0.872** | yes |
| Question checker (wrong answer keys) | better: 75.1 % to **98.6 %** stopped | yes |
| Fine-tuned search model | better in English only | no |
| Topic matching | not retrained: needs about 10 labelled course files | old one stays |
| How hard a question is (IRT) | not refitted: 14 real answers are too few | old one stays |
| Level model for Tamil and Telugu | not done: no labelled texts | no |

## 1. Text level
It reads a page and says easy, moderate, difficult or advanced.

- **Data:** 2331 labelled passages: 1622 to train, 358 to choose, 351 to test. Split by topic. No test passage is also
  in the other two parts.
- **Training:** 10 tries with different settings on the graphics card, 5 or 6 epochs each, validation loss tracked.
  The best settings were trained 3 times.
- **Chosen on the validation part:** the average of those 3 networks and the old model.

| Frozen test, 351 passages | Old (v2+v1) | New (v3) |
|---|---|---|
| Macro F1 | 0.815 | **0.872** (95 % range 0.834 to 0.906) |
| Right | 84.0 % | 89.2 % |
| Easy | 0.915 | 0.926 |
| Moderate | 0.656 | 0.754 |
| Difficult | 0.710 | 0.811 |
| Advanced | 0.979 | 0.996 |

On the same passages the gain is 0.057, 95 % range 0.022 to 0.091. 24 passages are right only with the new model, 6 only
with the old one. The app's own loader gives the same table as the training run.

**The check that matters more.** The labels above come from where a text was published (Simple Wikipedia, Wikipedia
introductions, technical sections, arXiv abstracts), not from people. A model can score well by knowing the style of the
source. So both models also read OneStopEnglish: 567 news texts that teachers wrote at three levels, never used for
training. The number says how well the order of the levels is found (1 is perfect, 0 is chance).

| Teacher-written levels, 567 texts | Old | New |
|---|---|---|
| Rank agreement (Spearman) | 0.629 | **0.652** (gain 0.007 to 0.040) |

Better here too, but only a little. Expect this smaller step on real files, not the bigger one in the table above.

**What it costs:** 0.2 seconds per passage instead of 0.03, and about 1.9 GB of memory once it is loaded. It loads when a
file is read or an article is written, not for the Gap Map, labs or practice. To switch it off, set
`LEVEL_MODEL_V3_DIR` in `backend/.env` to an empty folder: the old model is used again.

Files read before today keep the level they were given.

## 2. Question checker
A question is dropped when its own source does not support the marked answer. 100 settings were tried on one part of
SciQ and the best was scored once on 843 other questions.

| Frozen test | Before | Now |
|---|---|---|
| Wrong answer key stopped | 75.1 % | **98.6 %** |
| Good questions kept | 99.2 % | 99.1 % |

Over all four kinds of broken question: 99.5 % stopped, 99.2 % of good ones kept (1,697 questions,
`ml/practice_quality/report.json`). These are science questions in English, not questions from your own files.

## 3. Fine-tuned search model
The one test run that was left was made. Compared with the search the app uses now, on the same questions:

| Test MRR | Now | Fine-tuned | Gain, with 95 % range |
|---|---|---|---|
| English | 0.941 | 0.958 | +0.018 (0.006 to 0.030) |
| Tamil | 0.760 | 0.760 | -0.001 (-0.026 to 0.025) |
| Telugu | 0.851 | 0.854 | +0.003 (-0.010 to 0.016) |

**Not used.** It was made for Tamil and Telugu and does not help there. Switching would mean new vectors for every stored
passage, and measuring the two-language search and the answer check again. Search tuning stops here.

## Files
`ml/level_classifier/train_v3.py`, `ml/level_classifier/report_v3.json`, `backend/app/ml/level.py`,
`ml/practice_quality/tune.py`, `ml/practice_quality/tune_report.json`, `backend/app/practice/questions.py`,
`ml/retrieval_tune/report.json`, `ml/registry.json`. Weights are in `NexoraData/models`, outside git. No database change.

## Limits
- The level labels come from the kind of source, not from people, and not from your lecture files.
- 351 passages is a small test: the real number is somewhere in the range above.
- The level model was trained on English. Tamil and Telugu pages were not measured.

## What you need to do
Upload about 10 real course files and confirm the topic of each page. 6 are for tuning, 4 stay untouched for the test.
Topic matching is the weakest model today: alone, it found 14 % of the right pages of one real deck.
