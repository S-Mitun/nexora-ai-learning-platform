# 01R — Repository Intelligence & Project Recovery

## What this stage is (plain words)
Before building anything, we establish the *true* starting point: what code exists, what the
live Supabase project contains, what GitHub holds, and what is broken or missing. Every later
stage builds on this baseline instead of on assumptions.

## What was done
1. **Branch** `feature/nexora-development` created from MP02 `7e4ca36` (identical to `origin/main`).
   The rejected MP03–MP13 attempt stays on local branch `claude/nexora-continuation`, unpushed.
2. **Code audit** of the MP02 tree → inventory and technical-debt register in `PROJECT_STATE.md`.
3. **Live Supabase audit** (read-only via MCP + public endpoints):
   empty `public` schema, no migrations, no users, no buckets, zero advisor findings;
   ES256 JWKS active; Google + email providers enabled; modern publishable key exists.
4. **GitHub audit**: CLI authenticated, correct remote, `origin/main` = MP02.
5. **Governance files**: `CLAUDE.md` (stage protocol, git & secret policy, credentials map),
   `PROJECT_STATE.md`, `MASTER_PROMPT_TRACKER.md` (24 stages + dependencies).
6. **`.gitignore` hardening**: local data store, ML datasets/artifacts, Supabase CLI temp,
   model weights.

## How the audit pipeline worked
```
git (branches, remote, log) ─┐
code tree + configs ─────────┼─► inventory ─► debt register ─► PROJECT_STATE.md
Supabase MCP (tables, migrations, extensions, advisors, buckets) ─┤
public JWKS + /auth/v1/settings ──────────────────────────────────┘
```

## Verification (actually executed)
| Check | Result |
|---|---|
| backend `pytest` | 3 passed |
| backend `ruff check` | clean |
| frontend `vitest` | 5 passed |
| frontend `vite build` | OK |

## Database changes
None (read-only audit).

## Key findings that shape the next stages
- JWT signing is already **ES256** → 03R needs no key rotation.
- Google provider already enabled → 03R only verifies redirect URLs and runs a real sign-in.
- `vector`, `pgroonga` (multilingual FTS for Tamil/Telugu), `pg_cron`, `pgmq` are available.
- SciQ and ASSISTments datasets are already on disk (no re-download needed).

## Your actions
None.

## Commit
`docs(audit): 01R repository intelligence and recovery baseline` — pushed to
`origin/feature/nexora-development` (hash recorded in the tracker after push).
