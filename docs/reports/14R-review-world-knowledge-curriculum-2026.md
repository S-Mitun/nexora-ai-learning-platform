# 14R review (parts A–C) — full test pass, a tutor with world knowledge, and the real 2026-27 curriculum

_Date: 2026-12-06 · Branch `feature/nexora-development` · Follows [14R-review-assistant-speed](14R-review-assistant-speed.md)_

## In plain words
**Part A — every stage 01R–14R was re-tested.**
- The full backend suite (01R–14R) now has **371 tests**, up from 348. All pass.
- The frontend has **105 tests**, up from 100. All pass.
- Typecheck, lint and the production build are clean.

**Part B — the Study Assistant now answers any question, not only questions about your materials.**
- **It knows the world.** New chats start in **Materials + world knowledge**. Every answer can draw on three
  sources:
  - your own pages;
  - **Wikipedia** (free, about 0.7 s per search; it works for every subject and in Tamil and Telugu too);
  - the web (official and educational sites first).
- **Every source is shown.** A Wikipedia source is shown like any other source, with its link and licence
  (CC BY-SA 4.0).
- **It still says which part is not from your materials.** When you have materials, the extra facts go under
  *Beyond your materials*. When you have none, the answer is marked **World knowledge (not from your
  materials)**.
- **Strict mode is still there.** "Only my materials" works as before. If your materials do not cover a question,
  one click on **Answer from world knowledge** switches the mode and asks again.
- **It knows today's date.** Questions like "who won the last …" are answered against the date, not the model's
  training year.
- **It keeps working when the free limit runs out.** A second free model (Groq `qwen/qwen3.8-27b`, with its own
  free allowance) takes over when the first one is used up.
- **Slow searches never hold up the answer.** Wikipedia gets at most 4 s and the web at most 5 s. Whatever is not
  ready by then is skipped.
- Measured live, with no materials uploaded:

  | Question | First words |
  |---|---|
  | T20 World Cup 2024 | 2.9 s |
  | Dijkstra's algorithm | 3.9 s |
  | Careers in physics | 4.9 s, with web pages |

**Part C — subject lists are now the real, official 2026-27 lists, or found live from the official site.**
- **Nothing is made up any more.** The old suggested subjects were not taken from an official document, so they
  are **retired**: they are no longer suggested, but they are kept so that existing workspaces are unaffected.
- **Every suggestion has a source.** Each suggestion now comes from an official document that was read: 45
  sources, 714 subjects. Onboarding shows the source's name, link, year and regulation (e.g. *JNTUH … R25*).
- **Subjects are grouped.** Onboarding shows *Core*, *Languages*, and *Electives and optional subjects*.
  - Only the core subjects are ticked for you.
  - For classes 11–12, your stream ticks the matching subjects: PCM, PCB, Commerce or Arts, each with English
    Core.
- **Exam papers stay with their exam.** A GATE paper or a TNPSC group is only offered under its own exam.
- **"Find the official list online"** handles anything Nexora has no checked list for:
  - You can enter your regulation if you know it (e.g. R23).
  - Nexora searches the web for the official syllabus and reads the document itself. It goes straight to your
    semester, whether the syllabus prints it as "Semester V", "5th Semester" or "III Year I Semester".
  - It shows the subjects it found, each with a tick box, and says whether the page was the **official site** or
    not. You add only what you tick.
  - A subject that is not printed in the document is never shown.
  - Each student can do 12 lookups an hour, and results are remembered for a week.

## How an answer is made now (pipeline)
1. **Rewrite the question.** The question is rewritten to stand alone. Tamil and Telugu questions are also
   translated to English (Sarvam) for the English searches.
2. **Search everything at once:**
   - your materials (hybrid retrieval, as in 12R);
   - the open sources from 13R-K;
   - **Wikipedia**: up to 2 searches in turn, 4 articles each, best passage per article, kept only if it really
     covers the question; remembered for a day; it backs off when Wikipedia says "too many requests";
   - **web** (Groq's free `browser_search`, cited, cached).
3. **Write the answer from the results.**
   - Wikipedia gets at most 4 s and the web at most 5 s; whatever is not ready is skipped.
   - The sources are shown first and the answer streams after them.
   - Your materials are listed first.
   - The writer is told whether you have materials, and how to cite.

## Curriculum coverage (official lists in the database)
| Board / university / exam | What is covered | Source |
|---|---|---|
| JNTUH B.Tech **R25** | CSE, IT, AI & DS, ECE, EEE, Mech, Civil — all 8 semesters | jntuh.ac.in course structures (2026-27) |
| Anna University B.E. CSE **R2025** (revised 2026) | Semesters 1–7 (codes for 1–4) | Anna University regulations PDF |
| GATE **2027** | All 30 papers, each with its sections (e.g. CS: 11) | gate2027 site (IIT Madras) |
| NEET (UG) | Physics, Chemistry, Biology | NMC notice for session 2026-27 |
| TNPSC | Group 4 and Group 2/2A | tnpsc.gov.in syllabus |
| CBSE | Class 9, Class 10, Classes 11–12 (47 subjects) | cbseacademic.nic.in 2026-27 |
| CISCE **ICSE** (Classes 9–10, exam 2028) | 6 core, 29 languages, 25 electives | CISCE regulations for 2028 |
| BSE Andhra Pradesh | Class 10 (SSC March 2027) | BSE AP model papers |

These have **no checked list yet**, so the live lookup is used:
- ISC (Classes 11–12);
- Tamil Nadu and Telangana state boards;
- AP Intermediate;
- JEE and UPSC;
- other Anna University branches;
- JNTUK and other universities;
- non-engineering degrees;
- diploma boards;
- CBSE / NCERT classes 1–8.

Two notes:
- **JNTUH misprint.** One JNTUH PDF prints "Computer oriented Statistical Methods Mathematical". The stray last
  word is a misprint, so it is stored as *Computer oriented Statistical Methods*.
- **Split options.** Choices printed together with a slash are stored as separate electives.

## Files
| Area | Files |
|---|---|
| Wikipedia knowledge | `backend/app/rag/wiki.py` (new) |
| Assistant | `backend/app/assistant/service.py`, `prompts.py`, `backend/app/rag/web.py` |
| Backup model | `backend/app/core/config.py`, `backend/app/providers/llm.py`, `registry.py`, `backend/.env.example` |
| Official lists | `backend/app/repositories/academics.py`, `backend/app/services/academics.py`, `backend/app/api/v1/academics.py` |
| Live lookup | `backend/app/services/syllabus_lookup.py` (new) |
| Catalog data | `supabase/catalog/curriculum_2026.json` (every list, with sources), `supabase/catalog/build_migration.py` (generator) |
| Frontend | `OnboardingPage.tsx`, `academics/hooks.ts`, `AssistantPage.tsx`, `i18n/assistant.ts`, `types/index.ts` |
| Tests | `test_assistant.py`, `test_providers.py`, `test_academics.py`, `test_syllabus_lookup.py` (new), `assistant.test.tsx`, `onboarding.test.tsx` (new) |

## Database
All three migrations were applied to nexora-dev:

| Migration | What it does |
|---|---|
| `20261206100000_14rx_curriculum_2026` | Adds the `catalog_sources` table (title, link, year, regulation, date checked). Gives `catalog_subjects` its board, kind (core / language / elective), source and `retired_at`. Gives `departments.curriculum_id`, so GATE papers and TNPSC groups belong to their exam. Inserts the official lists and retires the unsourced suggestions; none is deleted. |
| `20261206110000_14rx_curriculum_icse_2028` | Adds the ICSE 2028 list (60 subjects). |
| `20261206111000_14rx_assistant_world_default` | New students start in *Materials + world knowledge*. |

Checked after applying:
- 714 sourced subjects, 179 retired, 45 sources.
- JNTUH CSE semester 3 shows its 6 R25 subjects; ICSE shows 60.
- Advisors report only the known leaked-password warning (paid plan only, SEC-12) and unused-index INFO notes.

## Tests and checks
| Check | Result |
|---|---|
| `pytest -q` (01R–14R) | **371 passed** |
| `ruff check .` | clean |
| `npm test` | **105 passed** (19 files) |
| `npm run typecheck` / `lint` / `build` | clean |
| Live assistant | world answers with Wikipedia and web sources, 2.9–4.9 s to first words |
| Live lookup | JNTUK R23: the official jntuk.edu.in PDF was found and read. Semester 3 correctly said *not found*, because that document covers years 3–4 only. The semester-heading fix that followed was checked offline on the JNTUH and Anna PDFs. |

## Limitations
- **Free limits.** Wikipedia is free and needs no key. The web search and the answer models use Groq's free
  allowance, which runs out:
  - gpt-oss-20b: 200K tokens a day;
  - gpt-oss-120b: 8K tokens a minute;
  - the backup model: its own 8K tokens a minute.

  When everything is used up, answers say the assistant is busy, and they come back within a minute (or the
  next day for the daily limit).
- **The live lookup depends on the official site.** It needs the site to be online and its PDF to be readable
  text. It cannot read scanned PDFs, and it returns *not found* rather than guess.
- **Only the lists in the table above are checked by hand.** Other boards rely on the lookup plus your own ticks.
- **The new screens were not checked while signed in.** Onboarding and the world-knowledge button are covered
  by tests and the API was checked live, but the screens themselves were not clicked through signed in (no
  test account).

## What you need to do
- **Sign in and try it once.** Ask the assistant something outside your materials (e.g. "Who discovered
  penicillin?"). Then open *Add workspace* and pick JNTUH → B.Tech → CSE → Semester 3: you should see the R25
  list with its source.
- **Optional:** delete the two duplicate test chats mentioned in the previous report.
- Nothing to pay for or turn on.
