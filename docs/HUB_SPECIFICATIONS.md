# Nexora Hub Specifications — 15 hubs, one responsibility each

Source: the user's plan (Nexora_Development_Plan, "complete individual hub design").
Rule: **no hub duplicates another.** Each hub lists what it owns, what it must *not* contain, and the stage
that delivers it.

| # | Hub | Question it answers | Owns | Must NOT contain | Stage |
|---|---|---|---|---|---|
| 1 | **Home** | What should I do today? | welcome (context, semester, language) · continue learning · today's activities · quick actions · recent activity (short) · reminders · one recommended next step · small activity snapshot | subject catalogue, syllabus hierarchy, file library, detailed analytics, repeated subject cards | 06R |
| 2 | **My Learning** | Where is my complete learning environment? | academic profile (institution, programme, department, year/semester, curriculum & regulation) · academic structure & my subjects · curriculum overview (coverage) · learning-pathway entry · materials overview per subject · saved knowledge · academic history (other/archived contexts) | Home's quick-action dashboard, full Materials library, activity timeline | 06R (+07R/08R/14R/16R/22R content) |
| 3 | **Subjects** | How do I manage and study each subject? | per-subject workspace: overview (code, details) · syllabus · materials · AI assistant · notes · practice · labs · visuals · mind maps · subject progress — all *scoped views* of the shared records | its own copies of materials/notes/chats | 07R (+ later modules plug in) |
| 4 | **Curriculum & Syllabus** | What exactly is my syllabus? | curriculum profile (board/university, programme, regulation) · syllabus import · unit→topic structure · course outcomes · versions · topic mapping & verification · coverage analysis | — (it controls syllabus data used by Subjects, Materials, AI retrieval, Progress) | 07R (mapping 08R–10R) |
| 5 | **Materials** | Where are all my learning resources? | all materials · by subject / unit / topic · **Unmapped / needs review** · processing status · search · preview · versions · mapping review (one file ↔ many topics, page/slide ranges, confidence) | silent low-confidence assignment | 08R–11R |
| 6 | **AI Study Assistant** | Ask my own materials | conversations · document/subject/topic context · source panel · explanation level · save/notes/practice actions · language | a general chatbot disconnected from sources | 13R |
| 7 | **Notes** | What knowledge have I created? | AI + personal notes · subject/unit/topic collections · rich editor · source references · versions · export · semantic search | original resources (that is Materials) | 14R |
| 8 | **Practice** | How well can I apply it? | topic/unit/subject tests · question bank · MCQ/descriptive/numerical/application · results · mistake analysis | spaced repetition (that is Revision) | 15R |
| 9 | **Revision** | What must I remember? | today's revision · flashcard collections (AI/mine) · difficult concepts · FSRS schedule · review history · retention analytics | assessments | 16R |
| 10 | **Virtual Labs** | Learn by experimenting | lab catalogue by discipline · my experiments · lab history · results & observations | reusing one simulation across subjects | 17R |
| 11 | **Visual Learning** | Understand visually | concept/algorithm/maths/data-science/deep-learning visualisers · diagrams · charts · **comparison view (old vs new — moved here from 19R)** · saved visualisations | parameter experiments (that is Labs) | 18R |
| 12 | **Mind Maps** | How are concepts connected? | AI + personal maps · subject/unit/topic maps · knowledge graph · source connections · edit · export | — | 19R |
| 13 | **Learning Pathways** | What next, in what order? | curriculum pathway (official order) · topic dependencies · difficulty routes · personalised & custom pathways · completed/pending topics · explained suggestions | — | 07R (curriculum order) → 22R (personalised) |
| 14 | **Progress** | How much have I actually learned? | overall activity · **learning-activity calendar & timeline** · subject progress · syllabus coverage · topic mastery · assessment/revision/lab analytics · knowledge gaps · trends | Home's snapshot duplicated in full | 06R (activity) → 21R (mastery & analytics) |
| 15 | **Settings** | Control the experience | personal & academic profile · learning/language preferences (built) · AI preferences 13R · notifications 16R · appearance 20R · security sessions, connected accounts, data management 23R | — | 03R–05R (+13R/16R/20R/23R) |

## Sidebar
```
OVERVIEW        Home · My Learning
ACADEMIC        Subjects · Curriculum & Syllabus · Materials · Learning Pathways
AI LEARNING     AI Study Assistant · Notes · Practice · Revision
INTERACTIVE     Virtual Labs · Visual Learning · Mind Maps
ANALYTICS       Progress
ACCOUNT         Settings
```

## Cross-hub rules
No duplicate functionality · one shared academic context (user, context, subject, syllabus version) ·
real backend data only · cross-hub navigation · source traceability · persistence · responsive ·
a unique empty state per hub · each hub loads only its own data · syllabus-aware AI everywhere.

## Syllabus Intelligence (cross-cutting, high priority)
Canonical hierarchy: institution/board → programme & **curriculum version (regulation)** → year/semester →
subject & course code → unit → topic/subtopic → learning outcomes → mapped materials.
Material↔topic mapping is **many-to-many** with page/slide range, method (manual/automatic/corrected),
calibrated confidence, verification status (suggested/verified/rejected/needs review) and curriculum
version. Uncertain or wrong-curriculum matches stay **unmapped / needs review**, never silently assigned.
Retrieval (12R–13R) filters by programme → curriculum version → subject → unit → topic → mapped pages by
default, with explicit widening to the whole subject or personal library.

Stage enhancements: 04R/07R regulation & curriculum version · 07R canonical hierarchy · 08R three-level
Materials Hub · 09R syllabus & topic extraction · 10R mapping jobs · 11R embeddings tagged with verified
topics · 12R topic-scoped retrieval · 13R topic-aware assistant · 21R progress against syllabus topics ·
23R mapping/isolation tests · 24R end-to-end syllabus→material→RAG validation.

## Plain-language rule (every stage)
Advanced features must stay understandable: each hub opens with its purpose and a collapsible
"How this works"; advanced options live under "More options" with safe defaults; confidence and scores
are shown in words (High / Medium / Low) with the number in a tooltip; technical names (FSRS, embeddings)
get everyday names; every AI output says whether it came from *your materials* or *general knowledge*;
each hub has its own empty state naming the next action. Status per hub: `docs/HUB_TRACKER.md`.
