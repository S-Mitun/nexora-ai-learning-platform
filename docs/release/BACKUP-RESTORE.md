# Backup and restore

| What | Where it lives | Backup |
|---|---|---|
| Accounts, notes, chats, results | Supabase Postgres | `pg_dump` (below). The free plan has no automatic backups you can restore yourself |
| Uploaded files | Supabase Storage, bucket `materials` | download with the Supabase CLI or dashboard |
| Own model weights, datasets | `NexoraData` folder | copy the folder to another disk |
| Code, migrations, reports | GitHub | already there once pushed |
| Keys | `backend/.env`, `frontend/.env.local` | a password manager, never git |

## Make a database backup
Take the connection string from the Supabase dashboard (Connect, Session pooler). Do not put it in a file or a chat.
```powershell
pg_dump "$env:NEXORA_DB_URL" --format=custom --no-owner --schema=public --schema=auth --schema=storage --file="nexora-$(Get-Date -Format yyyyMMdd).dump"
```
The file holds personal data of every student. Encrypt it and keep it off shared drives.

## Restore into a new, empty project
1. Create a new Supabase project. Never restore over a project that is in use.
2. Apply all migrations.
3. `pg_restore --data-only --disable-triggers --no-owner --dbname "<new project>" <file>`
4. Upload the files to Storage with the same paths.
5. Run `supabase/tests/isolation_check.sql` and compare the row counts of `notes`, `materials` and `chat_messages`.

**Not tried yet.** A backup only counts after one successful restore into a spare project.
