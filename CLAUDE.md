# CLAUDE.md — Nexora engineering contract

Nexora is an AI-powered personalised learning ecosystem. It turns a student's own learning
materials into a searchable, conversational, visual and interactive knowledge environment.
The build follows 24 master stages (01R–24R) — see `MASTER_PROMPT_TRACKER.md`.
`PROJECT_RULES.md` (design identity, isolation rules) remains binding.

## Read before every stage
1. `git status`, `git branch --show-current`, `git log -5 --oneline`, `git remote -v`
2. `PROJECT_STATE.md` and `MASTER_PROMPT_TRACKER.md`
3. The previous stage report in `docs/reports/`
4. The approved order and scope: `docs/plans/upgrade-and-17R-26R-plan.md` (U1 to U5, then 17R to 26R,
   10 hubs, 10 new features). For 17R also `docs/plans/17R-virtual-labs-plan.md`. On a new laptop:
   `docs/HANDOVER.md`

Never assume the tree is clean; preserve user changes.

## Environment
| Item | Value |
|---|---|
| Repo | `D:\myproj\nexora\nexora-ai-learning-platform` (since 2026-12-14; before: `D:\AIProjects\...`) → `S-Mitun/nexora-ai-learning-platform` |
| Dev branch | `feature/nexora-17r-onward` for 17R to 24R (never auto-merge to `main`). 01R to 16R are finished on `feature/nexora-development` (`6d75225`); do not commit there any more |
| Python | `backend/.venv/Scripts/python.exe` (3.12, from the repo root; old laptop: `D:/anaconda/envs/nexora-ai/python.exe`). System python is 3.14: do not use it |
| Node | v26 / npm 11 |
| Supabase | project **nexora-dev**, ref `gvifojdlxdfquwkbhbuk` (MCP scoped in `.mcp.json`) |
| Auth | Supabase Auth, ES256 asymmetric JWT (JWKS), Google + email providers enabled |
| External data | `NexoraData` next to the repo folder (outside git; old laptop: `D:\NexoraData`); another place: `NEXORA_DATA_DIR` (U1). Scripts also read `NEXORA_PYTHON` |
| CI | `.github/workflows/ci.yml`: backend ruff + pytest (retrieval smoke, registry, migration lint), frontend typecheck, lint, tests, build |
| Model registry | `ml/registry.json`: one champion per component; update it with every model change |
| Isolation check | `supabase/tests/isolation_check.sql` (run after RLS changes; must show 0 leaks) |
| Windows quirk | set `PYTHONUTF8=1` for Python scripts that read/write text |

## Commands
```bash
# backend
cd backend && .venv/Scripts/python.exe -m pytest -q
cd backend && .venv/Scripts/python.exe -m ruff check .
# frontend
npm --prefix frontend test
npm --prefix frontend run typecheck
npm --prefix frontend run lint
npm --prefix frontend run build
```
Dev servers are started through the preview tool from `.claude/launch.json` — never via Bash.

## Stage completion protocol (mandatory)
1. Implement the stage completely — no placeholder or fabricated data in finished features.
2. Database: write `supabase/migrations/<timestamp>_<stage>.sql`, apply it to nexora-dev via
   Supabase MCP `apply_migration`, then run `get_advisors` (security + performance) and fix findings.
3. Run every relevant check above; never report PASS without running it; never weaken tests to pass.
4. Git checkpoint:
   - `git diff --check`, review the diff, scan for secrets.
   - Stage named paths only (no blind `git add -A` of unknown files).
   - Conventional Commit (`feat(scope): NNR …`, `fix:`, `docs:`, `security:`, `build:` …).
   - `git push origin feature/nexora-17r-onward`, then confirm the remote hash.
5. Follow `docs/HUB_SPECIFICATIONS.md` (one responsibility per hub, plain-language rule) and update
   `docs/HUB_TRACKER.md`.
6. Write `docs/reports/NNR-<slug>.md` (plain-language summary, pipeline, files, DB changes,
   tests + results, commit, push status, limitations, user actions) and update
   `PROJECT_STATE.md` + `MASTER_PROMPT_TRACKER.md`.
7. If a stage cannot be verified, report it as incomplete — never commit it as done.

## Owner's working rules (from earlier sessions, binding)
- **Short, plain text.** Every UI string in en/ta/te is a few plain words. No em or en dashes anywhere
  (UI, backend messages, SQL text, reports, chat replies): use `:`, `·`, or a hyphen for ranges. No AI
  clichés (furthermore, moreover, delve, comprehensive, seamless, robust), no filler intros or
  conclusions, no fabricated facts. AI prompts that write student text append `PLAIN_STYLE`
  (`backend/app/core/style.py`).
- **One loop first** (owner decision 2026-12-14): find the weak topic and why (Gap Map), fix it in a lab that runs the
  student's own mistake, prove it alone. Networking and Communication gets the depth first; every other subject keeps
  working. New features must serve a step of the loop. Never claim: first in the world, works for every subject,
  improves marks, fully accurate.
- **Four levels everywhere.** Easy / Moderate / Difficult / Advanced in every hub where it can be done,
  for every subject, board and education level. Pick the student's
  material pages by their level (09R classifier tags), falling back to the nearest level.
- **Own models** are trained for at least 5 epochs with validation loss; weights stay in `D:\NexoraData`.
- **Reports** are written for a learner: what was built, metrics, tests. Say clearly when a download
  happens or when the owner must do something by hand.
- **Free services only.** The owner will not pay. Leaked password protection needs a paid Supabase plan,
  so that advisor warning stays. Ask before any download, new package or anything billable.
- **Supabase MCP declines destructive SQL** (DELETE, DROP). Test database behaviour inside
  `begin … rollback` with `set local role authenticated` and `request.jwt.claims`; never leave test rows
  in the owner's data. If something must be deleted, give the owner the exact SQL to run.
- **Line endings.** Repo files are LF. Helper scripts read and write bytes (or `newline="\n"`);
  run `git diff --check` before every commit.
- **Backend has no auto reload.** Restart the backend dev server after backend edits.

## Forbidden
- `git push --force`, `git reset --hard`, `git clean -fd`, merging to `main`, bypassing branch protection.
- Committing `.env*` (except `.env.example`), keys, tokens, OAuth secrets, uploaded documents,
  model weights or downloaded datasets.
- Printing secrets in logs, reports or chat.
- `supabase db reset`, dropping user data, rotating credentials, enabling billing — without explicit approval.
- Executing LLM-generated code in the browser or backend.

## Credentials (keep separate)
| Credential | Location |
|---|---|
| Supabase publishable key `sb_publishable_…` | `frontend/.env.local`, `backend/.env` (safe for browser) |
| Supabase secret key `sb_secret_…` | `backend/.env` only — worker/admin tasks only, bypasses RLS |
| User access token (JWT) | Runtime `Authorization: Bearer` — verified via JWKS ES256 |
| Google OAuth client secret | Supabase dashboard provider config only |
| GROQ / GEMINI / SARVAM / HF keys | `backend/.env` only |

User requests to the backend use the publishable key **plus the user's JWT** so RLS applies.
