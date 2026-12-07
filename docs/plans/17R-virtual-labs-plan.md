# 17R Virtual Labs: agreed plan (2026-12-07)

The owner approved this plan before 17R started. It replaces the shorter 17R section in
`docs/MASTER_PLAN_01R-24R.md` where they differ. Work happens on `feature/nexora-17r-onward`.

## Decisions already made by the owner
- **Option A**: 17R builds the shared diagram and simulation engine and uses it inside labs.
  18R Visual Learning later becomes a gallery, saved visuals and a comparison view on the same engine.
- **Install approved**: `smiles-drawer` (molecule drawings) and `matter-js` (2D physics), in `frontend/`.
- Labs are "the main core" of Nexora for the owner: visual diagrams, flowcharts, architecture views,
  interactive labs and small simulations, for every subject, board and level.

## What a topic's lab page has
1. **See it**: diagrams: flowchart, layered architecture, cycle, tree, sequence, state machine,
   labelled parts, comparison.
2. **Step through it**: a frame by frame player.
3. **Try it**: a parameter explorer with a live graph.
4. **Check it**: predict, observe, then record the result in a lab notebook.

## Engines (all our own React components)
- Parameter explorer and plotter.
- Algorithm stepper (traces come from our own code, never from the AI).
- Protocol and sequence animator.
- Logic gates and DC circuits.
- Mechanics (matter-js).
- Probability lab.
- Chemistry: equation balancing, titration, molecule drawings (smiles-drawer).

## Safety and honesty rules
- Our own small, safe maths expression language, implemented in TypeScript and Python, with the same
  tests on both sides. No `eval`, no `Function`, no code from the AI is ever run.
- The AI only writes a declarative JSON **LabSpec**, which is validated against a schema before use.
- Levels (Easy, Moderate, Difficult, Advanced) change depth, not facts.
- Honest coverage: when no simulation fits a topic, say so. No fake simulations.

## Database
New tables `topic_labs`, `lab_experiments`, `lab_events`, owner-only RLS, anon revoked, one migration
per part, then `get_advisors` (security + performance).

## Hub
Catalogue by subject, unit and topic; My experiments; history; results. A Labs tab in each subject
workspace and a Lab button on topic pages.

## Build order (one commit and one report per part)
1. **Foundation**: install the two libraries; LabSpec schema; safe expression language (TS + Python);
   diagram, step player and explorer renderers; lab tables migration; Labs hub shell.
2. **AI lab designer**: LabSpec generation per topic and level, validated, grounded in the student's
   material pages chosen by level.
3. **Discipline engines**: the engines listed above.
4. **Experiments**: predict, observe, record; notebook; history and results.
5. **Full in-app test** on CBSE Class 10, Anna University IT and GATE.
