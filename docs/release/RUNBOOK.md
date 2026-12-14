# Release runbook

Nothing here has been used for a real production release yet. 24R prepares it; the owner decides when to go live.

## 1. Before a release
| Check | How | Must be |
|---|---|---|
| Tests on GitHub | Actions, workflow CI on the commit to release | green |
| Tests on your machine | `cd backend; .venv/Scripts/python.exe -m pytest -q` and `npm --prefix frontend test` | all pass |
| Database rules | run `supabase/tests/isolation_check.sql` | 0 leaks |
| Supabase advisors | security and performance | only the known leaked-password warning |
| AI services | `cd backend; .venv/Scripts/python.exe scripts/check_ai_services.py` | every service in use answers |
| Search quality | `pytest tests/test_eval_smoke.py` | pass |
| Secrets | `git grep -nE "sb_secret_[A-Za-z0-9]{10}|gsk_[A-Za-z0-9]{20}"` | only made-up test strings |
| Own models | `NexoraData/models` on the server | folders of `ml/registry.json` present |
| Hubs | the list in `docs/release/ACCEPTANCE.md` | every line checked by a person |

## 2. Database changes
1. Make a backup first (`docs/release/BACKUP-RESTORE.md`).
2. Apply the files in `supabase/migrations/` that the project does not have yet, oldest first. The time stamp in the
   name is the order. With the Supabase tool in Claude Code: `apply_migration`, one file at a time.
3. Run the advisors and the isolation check again.
4. Only then start the new app version. New versions are written so that they also start without the new tables,
   but the new screens need them.

## 3. Start the app on one machine (staging)
```powershell
Copy-Item deploy/env.staging.example deploy/.env.staging
```
Fill in `deploy/.env.staging`, then:
```powershell
docker compose --env-file deploy/.env.staging up --build -d
```
The app is at `http://localhost:8080`. The three parts are `web`, `api` and `worker` (background jobs).

## 4. After starting
- `GET /api/v1/health` answers `healthy`.
- Sign in with a test student, ask one question about a file, open the cited page, make a note, do one practice
  question, review one card. Sign out and in again: everything is still there.
- Watch the log for 15 minutes: no `ERROR` lines.

## 5. If something is wrong
See `docs/release/ROLLBACK.md`.
