# The seven waiting database changes: applied

Date: 2026-12-14, 22:17 · Project nexora-dev (`gvifojdlxdfquwkbhbuk`) · Stages U5, 17R, 19R, 22R, 23R, 26R and the loop

## In simple words
The new features can now save. Lab answers, "how sure are you?", help used, reported questions, mind maps, learning paths,
exam plans, the answer coach, limits and privacy settings all have their place in the database.

## How it was done
The Supabase connector was not linked, so the owner signed in to the Supabase dashboard and pasted one script; Claude
compared it with the file (same fingerprint) and pressed Run. The script held the seven files of `supabase/migrations/`
word for word, the isolation check, and the entries for Supabase's own list of changes. All of it was one transaction:
if a line had failed, or the check had found one leak, nothing would have been saved.

## Results
| Check | Result |
|---|---|
| New tables, all with row rules on | 21 of 21 |
| Isolation check: another student and a visitor, 66 tables each | **0 leaks** in 132 runs |
| Rules that call the sign-in function the slow way | 0 of 73 |
| Security advisor, run again after the change | 0 errors, 1 warning (leaked password protection: needs a paid plan, known) |
| Performance advisor | 0 errors, 0 warnings, 87 notes, all "index not used yet" |
| Data from before | unchanged: 14 answers, 13 questions, 2 files, 10 subjects |
| The app | starts with its worker, reads all 21 tables, refuses requests without sign-in |

Two daily jobs now run in the database: `nexora-night-articles` (01:00 India) and `nexora-retention` (02:45 India). Both do
nothing until a student switches the setting on.

## Limits
- Saving was not tried yet by a signed-in student. That comes with the demo walkthrough.
