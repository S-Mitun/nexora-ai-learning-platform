# 19R: mind maps and knowledge graph (inside the Pathways hub)

_Stage 19R · 2026-12-14 · branch `wip/pathways`_

## What it is, in plain words
A mind map shows how the ideas of a topic, a unit or a whole subject connect. Since the U2 merge it lives in
**Pathways**, in the tabs **Mind maps** and **What comes first**. The old address `/maps` opens the first one.

- **AI maps.** Choose a subject, unit or topic and a level. The map starts with your syllabus. Then Nexora adds key
  phrases from your files and links that the AI read in your pages.
- **Nothing without proof.** Every idea and link found by the AI keeps the passage it came from and the exact words. The
  server checks that those words really are in the passage, that they name both ideas, and that they say what the link
  claims. A link that fails is thrown out, and the map says how many were.
- **My maps.** Start your own map, or change an AI map: your changes are saved as your copy and the AI map stays.
- **What comes first.** Links such as "learn Stacks before Recursion", each with its reason and one of three words:
  very likely, likely, a guess. You say right, not needed or other way round, or add a link of your own.

## The four levels
| Level | What the map shows |
|---|---|
| Easy | only the main ideas |
| Moderate | the course map with subtopics, contrasts and related ideas |
| Difficult | everything, with what must be learned first |
| Advanced | the same, with the research papers already found for that topic (arXiv) |

The pages are chosen by the level you ask for. When there are none at that level the nearest one is used and the map says
so. When your files say nothing about the topic, open sources are used and named; with nothing at all you get the
syllabus map only, and the map says that too.

## How a map is made
1. The syllabus tree gives subject, unit, topic and subtopic, joined by "part of".
2. The search finds passages for the topic or unit (pages near the level first). Passages that look like orders to an AI
   are dropped.
3. `nlp.keyphrases` finds key phrases in those passages. Each keeps the sentence that contains it.
4. The AI lists links between ideas with a quote for each. Checks in `backend/app/maps/extract.py`:
   - the quote is in the passage word for word;
   - both ideas are named in the quote;
   - the quote says the link ("such as", "unlike", "requires"). If it only mentions both ideas, the link becomes
     "linked with", the weakest kind.
5. Ideas that no link ties to the syllabus are joined to the topic whose pages mention them.
6. Links that would form a circle of "learn first" are left out, the weakest first.

## What comes first: where the links come from
| Reason | Word shown |
|---|---|
| A page says so and the syllabus order agrees | Very likely |
| A page says so, but the syllabus has them the other way round | Likely |
| The later topic uses the words of the earlier one | Likely |
| It comes just before in the same unit | A guess |
| You said so | Your answer always wins |

**No trained model.** The plan asks for a prerequisite model trained on 400 pairs labelled by the owner. Those labels do
not exist, so nothing was trained and no score of a model is shown. Every answer on the screen is now stored as a label,
and the screen shows how many of the 400 there are. **Labels today: 0.**

## The editor
- Drawing (React Flow 13) or list. The list does everything from the keyboard: open, fold, choose, add, rename, link,
  delete. In the drawing, arrow keys move the chosen idea.
- Add, rename, delete, link, drag, undo, automatic layout (dagre), fold a branch, "Find more ideas" from your files.
- An AI idea whose words you change becomes yours and loses its proof, because the proof was for the old words.
- **Versions.** Each save is a new version and the newest 50 are kept. A save based on an older version is refused, and
  you can keep both. A database trigger writes the versions, so the app cannot change an earlier one.
- **Export:** picture (PNG), text (Markdown, with quotes and pages) and data (JSON). The picture is drawn in the browser as
  SVG and turned into PNG with a canvas. No package was added for it.
- **Panel of one idea:** the words of the topic article, your notes, the pages (they open the file at the page), practice
  and revision links, your own note, and every link with its quote.

## Files
- Backend: `app/maps/{graph,extract,service,repo}.py`, `app/api/v1/maps.py`, `tests/test_maps.py`
- Frontend: `features/maps/*`, `i18n/maps.ts` (en, ta, te), tests `maps.test.tsx`, `mapCanvas.test.tsx`
- A link "Make a mind map" on the topic page

## Database
Migration `20261214150000_19r_concept_maps.sql`, new tables only: `concept_maps`, `concept_map_versions`,
`topic_prerequisites`, `prerequisite_labels`. Owner-only RLS with ownership checks on every reference. The reference from a
copy to the map it was copied from is checked by a trigger, because a policy on `concept_maps` cannot look into its own
table. Versions can only be read by the student.

## Tests and checks
| Check | Result |
|---|---|
| `pytest tests/test_maps.py` | 29 passed |
| `pytest tests/test_migration_lint.py` | 3 passed |
| `vitest maps.test.tsx` | 12 passed |
| `vitest mapCanvas.test.tsx` | 3 passed |
| `ruff check .`, frontend typecheck, `eslint src` | passed |

## Limits and what was not checked
- **The migration has not been run on a database.** The builder has no database access. The SQL, the triggers and RLS were
  read and linted, not executed.
- **No live AI call was made.** The checks on AI answers are tested with prepared answers, good and bad. How many links
  real files give is not known yet.
- The map was not looked at in a real browser; the PNG step needs one. The SVG behind it is tested.
- The words that show a link ("such as", "requires") are English. A Tamil or Telugu quote keeps the kind the AI gave it,
  always with the word "a guess".
- A new version of a syllabus makes new topics, so links and labels made on the old version do not move to the new one.
- Wikidata and ConceptNet relations (named in the master plan) are not used: everything comes from the student's files,
  the syllabus and the open passages already used elsewhere.
- The concept panel has no lab link, because Labs is built by another stage at the same time.
- The item ids G1 to G13 of the plan come from PDFs that are not on this laptop, so they were not checked one by one.
