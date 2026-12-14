# 23R: Security, privacy and reliability

Date: 2026-12-14 · Branch `wip/limits` · Spec: 23R in `docs/MASTER_PLAN_01R-24R.md`

## In simple words
Settings has two new pages. **Security** shows where you are signed in, lets you change your password, connect or
disconnect Google, and sign out other devices. **Your data** gives you everything Nexora knows about you in one ZIP
file, lets you decide what is deleted by itself, and lets you delete your account. Nothing is deleted by itself until
you switch it on.

Behind the screens, a file that tries to give orders to the AI ("ignore your instructions...") is now recognised in
English, Tamil and Telugu. Even if such text reaches the AI, it stays locked in its box, and what the AI writes is
checked before you see it.

## What was built
| Part | What it does | Where |
|---|---|---|
| Security page | Password (add or change), connected accounts, open sessions, sign out other devices or everywhere | `features/settings/SecurityPage.tsx`, `PasswordForm.tsx` |
| Lock-out safeguard | Google can be disconnected only when another sign-in really works. Unknown means it stays | `canDisconnect` in `SecurityPage.tsx` |
| Your data page | Export, rules for deleting by itself, delete account | `features/settings/DataPage.tsx` |
| Export | One ZIP: a JSON file for every table that holds your rows. The database itself names the tables, so later stages are included. If one table cannot be read, the export fails instead of being incomplete | `backend/app/privacy/export.py` |
| Delete account | Needs your e-mail address typed out and a sign-in of the last hour. Stored files go first, then the account and every row with it | `backend/app/privacy/erase.py` |
| Trash after 30 days | A job in the queue. Off until you read the warning and say yes. Old files get 30 more days from that moment. Each file in Trash shows its date | `backend/app/privacy/retention.py`, `TrashNotice.tsx` |
| Unused chats | Deleted after 6, 12 or 24 months, only if you choose it | same |
| Malicious document suite | Real Word, PowerPoint and PDF files with hidden orders, checked at three lines of defence: found, locked in, output checked | `backend/tests/test_malicious_documents.py` |
| Safe prompt blocks | One helper for all text Nexora did not write | `backend/app/core/untrusted.py` |
| HTTP guard | Safe headers, size limits, errors that still reach the browser | `backend/app/core/http_guard.py` |
| Clean logs | Passwords, codes, e-mail addresses, signed links; also uvicorn's own lines | `backend/app/core/logging.py` |
| Hub independence | A test opens every hub and checks what it asks the server for | `frontend/src/tests/hubs-load.test.tsx` |

## Problems found and fixed
1. "Sign out" signed the student out on **every** device. It now ends only this one.
2. The local check for orders to the AI knew English only, and the safety model knows little Tamil or Telugu.
3. The safety model read only the first 2000 characters of a page. An attack further down was never looked at.
4. In five prompts (syllabus import, syllabus lookup, marking of exam answers, articles, citation judge) the text of a
   file could end its own block, look like another source, or write its own claim.
5. A web address from a file or a web search was put into a link as it was, so `javascript:` would have run on a click.
6. A Mermaid picture could load something from another site.
7. An unexpected server error had no CORS header, so the browser said "cannot reach the server".
8. Uvicorn's log lines did not pass the filter that removes secrets.
9. The worker's storage client did not check the owner when it removed files.
10. Notes, Practice and Revision loaded the whole Home overview only to know the current subject. They now ask one
    small question.
11. A dead connection to an AI service was waited for up to 60 seconds and more. Connecting now has its own limit of
    8 seconds, so the next service can answer.

## What Supabase Auth cannot do (said on the page)
- It has no way to sign out one single device. "Other devices" and "everywhere" exist.
- Another device can stay open for up to one hour, until its access token ends.
- The browser library cannot list sessions. Nexora reads the student's own sessions through a small database function.

## Timeouts and retries (reviewed)
| Call | Waits at most | Tries again |
|---|---|---|
| Database (PostgREST) | 15 s, connect 5 s | reads, updates, deletes and upserts: 2 more times (0.5 s, 2 s). Never plain inserts |
| Storage upload and download | 60 s to 30 min, by file size | by the student, or the job |
| Signing keys (JWKS) | 5 s | kept 10 minutes; old keys stay when the fetch fails |
| Groq, Gemini, Sarvam, Ollama | 30 to 240 s for the answer, **connect 8 s (new)** | next model or service in the chain; a used-up model is skipped |
| Wikipedia, arXiv | 5 to 20 s, 8 s | the answer goes on without them |
| Office to PDF, OCR programs | 240 s, 120 s | the job: 30 s, 2 min, 10 min |
| Rate limit and budget questions | 3 s | falls back to the count inside the server |
| Account deletion | 15 s | by the student; safe to repeat |

A test reads the code and fails when an HTTP client is made without a timeout.

## Package advisories (TD-09): nothing was installed
`npm audit` on 2026-12-14: 17 (3 critical, 3 high, 11 moderate). Only 3 packages run in the student's browser.

| Package | Now | Fixed in | Does it hit our code today? |
|---|---|---|---|
| react-router, react-router-dom | 6.30.6 | 7.18.3 or later (7.18.7 is current) | Open redirect by backslash or tab: two places used a stored path, both are closed now (`innerPath`). Slow matching of very long addresses (high): only the student's own tab. Server rendering problem: we have none |
| i18next | 25.10.10 | 26.3.4 | Only when outside data is merged into the texts. Ours are fixed files |
| vite, vitest, tinypool, esbuild, cross-spawn, ws, minimatch, typescript-eslint and their parts (14) | | see `npm audit` | Build, lint and test tools. They matter on the developer's computer: do not run the Vitest UI, do not open the dev server to the network |

**What react-router 7 changes for us.** We use only `BrowserRouter`, `MemoryRouter`, `Routes`, `Route`, `Link`,
`NavLink`, `Navigate`, `Outlet` and the hooks. None of the removed functions (`json`, `defer`) is used. React 18 and
Node 20 are enough (we have 18.3.1 and 26.15).
- Smallest step: `react-router-dom@7.18.7`. It still exists as a thin package, so all 53 imports keep working.
- `App.tsx`: `ROUTER_FUTURE` (`v7_startTransition`, `v7_relativeSplatPath`) is already the behaviour of version 7.
  Remove the constant, the `future` value on `BrowserRouter`, and the same in the test files that import it.
- Later, for version 8: import from `react-router` instead of `react-router-dom` (53 lines, no other change) and change
  the name in `vite.config.ts` (`manualChunks`).
- Check afterwards: old addresses (`/materials?open=...`, `/curriculum#import`), the login return page, and a citation
  link.

**What i18next 26 changes for us.** `initImmediate`, `interpolation.format`, `simplifyPluralSuffix` and
`showSupportNotice` are gone; `i18n/index.ts` uses none of them. Smallest step: `i18next@26.3.4` with the installed
`react-i18next@15.7.4` (it accepts i18next 23.4 and later). Version 27 needs `react-i18next` 17.1.13 or later for its
types. Check the plural texts in Tamil and Telugu after it.

## Database
`supabase/migrations/20261214170000_23r_security.sql`, after `20261214133000_u5_limits.sql`. **Not applied**: the
builder has no database access. New table `data_settings`; functions `my_sign_in`, `user_tables`,
`private.queue_retention`; pg_cron job `nexora-retention` (02:45 India). New kinds `apply_retention` (jobs) and
`data_deleted` (notes) are added to the existing lists without replacing them.

## Tests (run on 2026-12-14, one file at a time)
Backend: `ruff check .`: All checks passed!

| File | Result line |
|---|---|
| `tests/test_limits.py` (U5) | 49 passed in 4.46s |
| `tests/test_reuse_personal.py` (U5) | 17 passed in 3.24s |
| `tests/test_malicious_documents.py` | 52 passed in 4.96s |
| `tests/test_http_guard.py` | 33 passed in 4.09s |
| `tests/test_privacy.py` | 20 passed in 4.27s |
| `tests/test_workspace.py` | 9 passed in 2.45s |
| `tests/test_migration_lint.py` | 3 passed in 0.10s |
| `tests/test_assistant.py` | 51 passed in 4.47s |

Frontend: `npm run typecheck` and `npm run lint` without a message.

| File | Result line |
|---|---|
| `limits.test.tsx` (U5) | 8 passed (8) |
| `security.test.tsx` | 51 passed (51) |
| `hubs-load.test.tsx` | 13 passed (13) |
| `diagram.test.tsx` | 4 passed (4) |
| `auth.test.tsx` | 7 passed (7) |
| `i18n.test.ts` | 7 passed (7) |
| `assistant.test.tsx` | 18 passed (18) |
| `jobs.test.tsx`, `materials.test.tsx`, `notes.test.tsx`, `practice.test.tsx` | 4, 9, 7 and 6 passed |

Other backend test files that cover changed code were run earlier in the day and passed: documents, notes, practice,
revision, syllabus lookup, search, topic knowledge, claims, linking, AI providers and syllabus parsing (265 passed in one
run with the assistant, before the HTTP guard, privacy and connect-timeout changes), jobs and materials (after the
privacy change), providers (after the connect-timeout change). The full suites were not run here: that is done after
merging, because of the memory of this laptop. The production build was not run either.

Changed tests of earlier stages: `auth.test.tsx` (the password form moved to Security), `diagram.test.tsx` (more
hostile content), `practice.test.tsx` and `test_workspace.py` (new small question for the current subject),
`test_syllabus_lookup.py` (the in-memory limit is gone), `authkit.py` (`lte` and folder listing in the fakes),
`conftest.py` (empty limits before each test). No check was removed except the password button, which is now tested in
`security.test.tsx`.

## Not verified, and why
- The two migrations: no database here. After applying: `get_advisors` (0 new findings expected) and
  `supabase/tests/isolation_check.sql` (it reads the table list itself, so the new tables are included).
- `my_sign_in` reads `auth.users` and `auth.sessions`. If the database does not allow it, the page says that the list is
  not available.
- Deleting an account, removing stored files, linking and unlinking Google, signing out other devices: tested with
  fakes only, never against the real project.
- The sign-in time in the token (`amr`) must be there. Without it, deleting the account always asks for a new sign-in.
- No AI service was called. The malicious files were tested against Nexora's own checks and a stand-in for the safety
  model.
- The item ids S2 and S6 to S17 come from a PDF that is not on this laptop. The stage was built from the written specs.

## Left out on purpose
- Labs and Pathways are not in the hub test: they are built in other branches and should bring their own line.
- Security headers for the website itself (the page that loads the app) belong to the hosting choice in 24R.
- Gitleaks, bandit and semgrep: the plan says "Ask first".
- The English texts on the account page (name, languages) were there before and are still English only.

## For the owner
1. Supabase dashboard, Authentication, Sign In / Providers: switch on **manual linking**, otherwise "Connect Google"
   answers with an error.
2. `SUPABASE_SECRET_KEY` must be set for "Delete my account" and for the jobs.
3. TD-07 and TD-08 (two small SQL clean-ups) still wait for you; the SQL is in the 04R and 06R reports.
4. How to change a key: `docs/SECURITY_ARCHITECTURE.md`, section 3.
