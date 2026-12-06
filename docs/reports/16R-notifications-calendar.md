# 16R follow-up 2: short notifications, less help text, GitHub style activity calendar

## What changed, in plain words
Notifications were still too long, and many pages still had a help line under every heading.
Each notification is now one short title, the file name and the time. Help lines that only
repeated the heading were removed in English, Tamil and Telugu.

The Progress calendar now works like the one on a GitHub profile. It shows your own Nexora study
activity (uploads, notes, practice, revision, assistant questions and so on), not the code history
of this repository. You can pick a year, click a day to see what you did that day, and see what
your time went on. It updates by itself while you study.

## Notifications
| Before | After |
|---|---|
| Nexora found 1 topic(s) in “25CYC02 NETWORKING AND COMMUNICATION” · Confirm the ones that are right. | **1 topic to confirm** · 25CYC02 NETWORKING AND COMMUNICATION · 7 hr. ago |
| “Cricket rules” doesn’t look related to your subjects · (reason) It fits your “Hobbies” workspace better. | **Not related to your subjects** · Cricket rules · fits “Hobbies” |
| Something could not be finished · A file could not be read. Open it in Materials and press Read again. | **A task failed** · A file could not be read. Try Read again. |
| Cards are due for revision · 3 cards due today. | **Cards due** · 3 today |

- The title is built in the app from the notification's kind and data, so it shows in the chosen
  language (en/ta/te) and plurals are right ("1 topic", "2 topics").
- Long titles and file names are cut to one line; the full date shows on hover.
- Old notifications already in the database were rewritten to the short form by the migration.

## Help text removed or shortened
Description lines were removed from 24 pages: Assistant, Notes, Practice, Revision, Materials,
Subjects, Syllabus import, Curriculum mapping, Topic article, Where to study, Background work,
My Learning, Progress and Notification settings. About 45 keys were deleted in each language.
Lines that stayed were cut to the point, for example:

| Before | After |
|---|---|
| 3 materials · 1 not linked to topics yet | 3 materials · 1 not linked |
| No clear answer. These are the closest passages. | No clear match. Closest passages: |
| Search inside files is busy. Try again in a minute. | Search is busy. Try again soon. |
| This material is in Trash. Restore it to use it again. | In Trash. Restore it to use it. |
| 1 suggestion(s) waiting for your OK | 1 to confirm |

## Activity calendar (Progress)
1. **Year picker**: "Last 12 months" plus every year that has activity. The last 12 months start on a
   Sunday, 53 weeks back, like GitHub. A past year shows active days and the longest streak, with no
   current streak.
2. **Click a day**: the timeline below shows only that day ("Activity on Sun, Dec 6, 2026") with a
   "Show all" button. Days are counted in India time, the same as the calendar.
3. **Activity overview**: one bar per kind of activity (Assistant, Revision, Practice, Materials…),
   with count and share. Clicking a bar filters the timeline to that kind.
4. **Live**: a green "Live" dot shows while the realtime link to Supabase is open. Any new learning
   event refreshes the calendar, the overview and the timeline.
5. **Timeline by day**: the full timeline has a date line where each day starts.

## Pipeline
`learning_events` (already recorded by every hub) → SQL function `activity_calendar(context, from, to)`
counts events per India day and per group and lists the years → `GET /workspace/calendar?year=`
→ heatmap + overview. `GET /workspace/activity?day=YYYY-MM-DD` turns the India day into a UTC range
and filters the timeline. Supabase Realtime on `learning_events` refreshes all of it.

## Files
- Backend: `app/api/v1/workspace.py` (calendar endpoint, `day` filter), `app/repositories/events.py`,
  `app/worker/handlers.py` and `app/worker/runner.py` (short notification text), tests in
  `tests/test_workspace.py` and `tests/test_jobs.py`.
- Frontend: `features/workspace/activity.tsx` (range heatmap, day pick, overview, day lines),
  `features/workspace/hooks.ts` (`useCalendar`, `day` filter, live status), `ProgressPage.tsx`,
  `features/jobs/NotificationsMenu.tsx`, 24 pages with help text removed, 11 i18n bundles,
  `types/index.ts`, tests.

## Database
Migration `20261207120000_16r_notifications_calendar`, applied to nexora-dev:
- `public.activity_calendar(uuid, date, date)`: security invoker, so RLS still limits it to the
  student's own events; execute only for signed-in users.
- `private.revision_reminders()`: shorter reminder ("Cards due" / "3 today"), same logic.
- Data fix: existing `links_ready`, `off_topic` and `job_failed` notifications rewritten to the short
  form (file name moved into `data.file`). Nothing deleted.

Advisors after the migration: security shows only the known leaked password warning (needs a paid
plan); performance shows only unused index notices. No new findings.

## Tests and results
- Backend: 442 passed, ruff clean. New: one day in India time, calendar for a year and for the last
  53 weeks.
- Frontend: 124 passed, typecheck, lint and build clean. New: pick a day, pick a year, overview bars.
  Tests that checked removed help text now check the short text.
  One practice test clicks through a long form and took just over 5 s when all tests ran together;
  it now has a 15 s limit. Its checks are unchanged.
- In the app (Semester 4 workspace): calendar shows 23 activities and "Live"; clicking Dec 6 listed
  that day's 13 entries; "2026" showed "23 activities in 2026"; the bell shows "1 topic to confirm"
  with the file name.

## Limitations
- The calendar counts Nexora study events only. It does not read git or GitHub.
- Notes saved before 16R keep their old titles with dashes. They are the student's own data.

## Commit
`3479f67`, pushed to `feature/nexora-development`.
