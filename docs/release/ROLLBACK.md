# Rollback

## The app
Every release is a git commit. Go back by starting the commit before it:
```powershell
git switch --detach <last good commit>
```
```powershell
docker compose --env-file deploy/.env.staging up --build -d
```
Never use `git reset --hard` or a forced push for this.

## The database
Migrations only add tables, columns and functions, so the older app keeps working with the newer database. Normally
the database stays as it is when the app goes back.

If a migration itself is the problem:
1. Stop the `worker` first, so no job writes in between.
2. Write a new migration that repairs it. Do not edit or delete the old file.
3. Removing a table deletes students' work. Only the owner decides that, after a backup.

## Switch single parts off without a release
| Part | Setting in the environment file |
|---|---|
| Background jobs | `RUN_WORKER=false`, and stop the `worker` service |
| All AI answers | `LLM_PROVIDER=none` |
| Too much AI use | a lower `AI_DAILY_TOKENS` |

Two database jobs run at night and can be paused in the SQL editor:
`select cron.unschedule('nexora-retention');` and
`select cron.unschedule('nexora-night-articles');`.
