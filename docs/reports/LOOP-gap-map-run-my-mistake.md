# The loop: Gap Map, Run My Mistake, Alone Score

Date: 2026-12-14 · Branch `feature/nexora-17r-onward` · Reason: the team report "Nexora: what to change to stand out"

## In simple words
Nexora now has one main path: **find** the weak topic and why, **fix** it in a lab that runs your own mistake, and
**prove** it alone. Everything else is still there, one click away under "More".

## What was built
| Part | What it does | Where |
|---|---|---|
| Gap Map | Every syllabus topic of a subject with one reason it is weak, the numbers behind it and one next step | `backend/app/gaps/`, `frontend/src/features/gaps/` |
| Alone Score | Right answers alone and with help, side by side. Alone means no help inside Nexora | same |
| Fixed means fixed later | Green only after a different question, in another test, is solved alone at least 2 days after the mistake. One lucky pick among four options is not enough | `backend/app/gaps/rules.py` |
| Run My Mistake | 63 computers, choose a size, watch your own choice run until a computer fails, read the name of the mistake, fix it with a slider, prove it with a new question | `frontend/src/features/labs/labs/SubnetLab.tsx` |
| Mistake Library | Three tested rules: forgot the reserved addresses, block too small, networks overlap. If none fits, the lab says it cannot name the mistake | `frontend/src/features/labs/mistakes/` |
| Practice | "How sure are you?", "Show the page" (counts as help), "Run my mistake" after a wrong answer, "Report this question" | `frontend/src/features/practice/Loop.tsx` |
| Home and menu | One next topic with its reason. Menu: Home, Gap Map, Labs, Practice, Assistant, More | `frontend/src/app/shell/` |

No AI is used in the Gap Map or the lab.

## The reasons, strongest first
Sure but wrong, or a mistake the lab named · right with help but wrong alone · low mastery with at least 3 answers ·
right after a mistake but too early (check again from a date) · cards due · files but no answers · fewer than 3 answers ·
no file covers the topic. Then: on the way, fixed, solid. The syllabus document itself does not count as a file.

## One source for every number
Mastery words, Progress, Pathways and the Gap Map now read the same answers (`backend/app/mastery/evidence.py`).
Three things were wrong before and are fixed:
- A model's estimate would have been shown as "25 % right in 4 answers". Now the counted share is shown.
- The answers of one test are marked at the same moment, so their order was random and a word could change between two
  visits. Now they count in the order they were given.
- Answers given with help could raise mastery. Now they only count for the Alone Score.

## How exact is the subnetting lab?
| Check | Result |
|---|---|
| Cases written by Python's own `ipaddress`, not by our code | 4,418 |
| Browser engine matches | all |
| Server engine matches | all |
| Answers marked by the browser and again by the server (one run, not a saved test) | 20,523, no difference |
| Examples of the report | 63 computers need /25 · /26 fails at computer 63 with 192.168.10.63 · 50, 25, 10 give .0/26, .64/27, .96/28 |

The server works out every saved answer again and ignores what the browser claims.

## Checked on real data
The Gap Map was run on the real Networking and Communication subject (read only) and compared with the stored answers
by hand: 32 topics, Subnetting 12 of 13 right ("Solid"), 3 cards due on IPv4 and IPv6 addressing, 30 topics without
notes because only the syllabus is uploaded.

## Database
`supabase/migrations/20261215090000_loop.sql` adds four optional columns and one index. It was applied on 2026-12-14
with the six changes before it (U5, 17R, 19R, 22R, 23R, 26R): see `DB-2026-12-14-seven-changes.md`. On a database without
them the app still runs, but "how sure", help, reports and lab answers are not kept.

## Limits
- Not yet clicked through by a signed-in student.
- Only Subnetting can run a mistake. Other topics offer practice and say nothing else.
- A student could write rows into their own account directly and fool their own map. Nobody else's data is reachable.
- Help from outside Nexora cannot be seen.
- Tamil and Telugu texts were not read by a native speaker.
- Nothing here proves that students learn more. That needs the classmate test.
