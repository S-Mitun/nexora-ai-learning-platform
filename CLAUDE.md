# CLAUDE.md — Nexora engineering contract

Nexora is an AI-powered personalised learning ecosystem. It turns a student's own learning
materials into a searchable, conversational, visual and interactive knowledge environment.
The build follows 24 master stages (01R–24R) — see `MASTER_PROMPT_TRACKER.md`.
`PROJECT_RULES.md` (design identity, isolation rules) remains binding.

## Read before every stage
1. `git status`, `git branch --show-current`, `git log -5 --oneline`, `git remote -v`
2. `PROJECT_STATE.md` and `MASTER_PROMPT_TRACKER.md`
3. The previous stage report in `docs/reports/`

Never assume the tree is clean; preserve user changes.

## Environment
| Item | Value |
|---|---|
| Repo | `D:\AIProjects\nexora-ai-learning-platform` → `S-Mitun/nexora-ai-learning-platform` |
| Dev branch | `feature/nexora-development` (never auto-merge to `main`) |
| Python | `D:/anaconda/envs/nexora-ai/python.exe` (3.12). System python is 3.14 — do not use it |
| Node | v26 / npm 11 |
| Supabase | project **nexora-dev**, ref `gvifojdlxdfquwkbhbuk` (MCP scoped in `.mcp.json`) |
| Auth | Supabase Auth, ES256 asymmetric JWT (JWKS), Google + email providers enabled |
| External data | `D:\NexoraData` (outside git) |
| Windows quirk | set `PYTHONUTF8=1` for Python scripts that read/write text |

## Commands
```bash
# backend
cd backend && D:/anaconda/envs/nexora-ai/python.exe -m pytest -q
cd backend && D:/anaconda/envs/nexora-ai/python.exe -m ruff check .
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
   - `git push origin feature/nexora-development`, then confirm the remote hash.
5. Follow `docs/HUB_SPECIFICATIONS.md` (one responsibility per hub, plain-language rule) and update
   `docs/HUB_TRACKER.md`.
6. Write `docs/reports/NNR-<slug>.md` (plain-language summary, pipeline, files, DB changes,
   tests + results, commit, push status, limitations, user actions) and update
   `PROJECT_STATE.md` + `MASTER_PROMPT_TRACKER.md`.
7. If a stage cannot be verified, report it as incomplete — never commit it as done.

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
