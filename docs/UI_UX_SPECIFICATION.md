# UI / UX Specification — Nexora

## Identity
Light-blue educational workspace (`PROJECT_RULES.md` §4): background `#F3F8FF`, surfaces
`#FFFFFF`, sidebar `#EAF3FF`, primary `#2F6DB5`, headings `#17324D`, body `#526B84`.
Typography: Inter / Noto Sans Tamil / Noto Sans Telugu (script-aware fallback). WCAG 2.2 AA.
It must feel like an AI research workspace combined with a modern LMS — not a chatbot with cards.

## Shell
```
┌ Sidebar (collapsible) ─┬ Top bar: context switcher · search (Ctrl+K) · language · notifications · avatar ┐
│ Home                    │                                                                                │
│ My Learning             │                         Page content                                           │
│ Subjects                │   (page header: title, breadcrumbs, primary action)                            │
│ Materials               │                                                                                │
│ AI Study Assistant      │                                                                                │
│ Notes · Practice        │                                                                                │
│ Revision · Virtual Labs │                                                                                │
│ Visual Learning         │                                                                                │
│ Mind Maps · Progress    │                                                                                │
│ Settings                │                                                                                │
└─────────────────────────┴────────────────────────────────────────────────────────────────────────────────┘
```
Mobile: sidebar becomes a drawer; bottom safe-area; tables become cards.

## Component kit (05R)
Button (primary/secondary/ghost/danger, sizes, loading), IconButton, Card, Badge, Tabs, Dialog,
Drawer, DropdownMenu, Tooltip, Toast, Input/Textarea/Select/Checkbox/Switch/RadioCards,
Skeleton, EmptyState, ErrorState, ProgressBar, Stepper, CommandPalette, DataList, PageHeader.

## Key screens
| Screen | Layout essentials |
|---|---|
| Onboarding | stepper wizard; catalog-driven selects; custom entry when not listed |
| Home | greeting + active context; continue-learning row; due revision; recent materials/chats/notes; recommendations; real stats (hidden when no data) |
| Materials | toolbar (upload, folder, filter, search) · grid/list · status chips (processing %, ready, quarantined) · preview drawer · version history |
| AI Study Assistant | 3 panes: left (materials + chat history) · centre (conversation, mode/language/level controls) · right (sources, page preview with highlighted passage) |
| Notes | list by subject/topic · editor (Markdown + KaTeX) · source chips · version history |
| Practice | generate dialog (scope, types, difficulty, count) · player · result review with explanations and citations |
| Revision | due queue · flip card · 4-button rating (Again/Hard/Good/Easy) |
| Labs / Visuals | registry gallery by category · simulation canvas + controls + results + steps + observations |
| Mind Maps | canvas (pan/zoom), node inspector with sources, toolbar (expand, add, export) |
| Progress | subject cards, topic mastery heatmap, assessment trend, revision completion |

## States
Every data view has loading (skeleton), empty (explains how to create the first item),
error (retry + message) and partial (e.g. "processing 3 of 5 materials") states.
No placeholder numbers.

## Accessibility
Keyboard navigation for all controls, visible focus ring `#1D75D1`, ARIA labels, skip link,
reduced-motion support, sufficient contrast, language attribute switches with UI language.
