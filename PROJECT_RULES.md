# NEXORA — PERMANENT PROJECT ENGINEERING RULES
**Document Version:** 1.0.0  
**Effective Date:** 2026-11-05  
**Scope:** Universal — Governs All Subsequent Master Prompts and Contributors

---

## 1. Project Identity and Vision
- **Application Name:** NEXORA
- **Tagline:** AI-Powered Personalized Learning and Knowledge Workspace.
- **Mission:** Nexora is a comprehensive educational platform that converts a student's own educational materials (textbooks, notes, presentations, problem sets) into an interactive, searchable, and understandable knowledge workspace.
- **What Nexora IS NOT:**
  - NOT a generic AI chatbot.
  - NOT a shallow PDF summarizer.
  - NOT a static NCERT notes generator.
  - NOT a collection of fictional learning records or mock dashboards.
  - NOT a frontend-only demonstration without functional backend integration.

## 2. Permanent Technology Baseline
- **Monorepo Layout:** Single Git repository hosting decoupled `frontend/` and `backend/`.
- **Frontend Stack:** React 18+, Vite, TypeScript (strict mode), Tailwind CSS, Lucide icons, KaTeX (for mathematical notation).
- **Backend Stack:** Python 3.12, FastAPI, Pydantic v2 Settings, Uvicorn (ASGI server).
- **Database & Vectors:** Supabase PostgreSQL with `pgvector` extension (HNSW indexing).
- **Object Storage:** Private Supabase Storage buckets with Row Level Security (RLS) policies.
- **Identity & Auth:** Supabase Auth with Google OAuth 2.0 Web Client and Email/Password credentials under a unified UUID identity.
- **Tooling & OS:** Windows 11 host, Conda (`nexora-ai` environment), Node.js v26.8.1, npm 11.19.0.

## 3. Repository Structure
```text
nexora-ai-learning-platform/
├── frontend/             # React + Vite + TypeScript application
├── backend/              # FastAPI Python backend application
├── docs/                 # Architectural, design, project, and setup documentation
├── scripts/              # Automation and development helper scripts (PowerShell)
├── .gitignore            # Multi-layer secret and artifact protection
├── .editorconfig         # Code formatting consistency
├── README.md             # Project overview, setup, and status
└── PROJECT_RULES.md      # Permanent engineering governance (this file)
```

## 4. Permanent Visual Identity and Design System
- **Mandatory Visual Theme:** The entire Nexora application must adhere to the permanent **Light-Blue Visual Identity** (#F3F8FF baseline).
- **Strict Distinction:** The dark appearance of the developer's Antigravity IDE must NEVER influence the Nexora client theme.
- **Approved Permanent Colour Tokens:**
  - App Background: `#F3F8FF`
  - Main Surface (Cards, Panels): `#FFFFFF`
  - Secondary Background (Sidebar, Nav): `#EAF3FF`
  - Soft Highlighted Surface: `#DCEBFA`
  - Subtle Surface (Inputs, Inner): `#F7FAFF`
  - Border & Separator: `#D7E5F5`
  - Primary Action Blue: `#2F6DB5`
  - Primary Action Hover: `#245A9B`
  - Keyboard Focus Ring: `#1D75D1`
  - Main Heading Text: `#17324D` (Contrast 12.8:1 on #FFFFFF, AAA)
  - Secondary Body Text: `#526B84` (Contrast 5.2:1 on #FFFFFF, AA)
- **Accessibility:** All UI components must meet WCAG 2.2 AA contrast standards. No full-screen dark themes as default.

## 5. User Data Isolation Requirements
- **Tenant Isolation:** All user data is partitioned by the authenticated student's unique identifier (`auth.uid()`).
- **Academic Context Isolation:** Workspaces are strictly partitioned by the composite key:
  $$\text{Context} = \langle\text{User UUID}, \text{Academic Level}, \text{Educational Board}, \text{Subject}\rangle$$
- **Active vs. Historical State:** Changing the active academic context updates the active view; it NEVER deletes or mutates historical uploads, notes, chats, or assessments from other contexts.
- **Row Level Security (RLS):** Every user-owned table in PostgreSQL must have RLS enabled with explicit `auth.uid() = user_id` policies.
- **Object Storage Isolation:** Private document files must be stored in user-isolated paths (`nexora-documents/{user_id}/{context_id}/{doc_id}/{filename}`) and accessed only via short-lived signed URLs.

## 6. Authentication Architecture
- **Unified Identity:** A single user UUID represents the student across all authentication providers.
- **Google OAuth:** First-class login and onboarding provider.
- **Email/Password Addition:** Existing Google-authenticated users can add an email/password credential using `supabase.auth.updateUser({ password })` WITHOUT creating a second account or modifying their UUID.
- **JWT Verification:** FastAPI backend must cryptographically verify Supabase JWT tokens on every protected endpoint and reject forged or expired tokens.

## 7. RAG-First Product Principle
- **Document Grounding:** Nexora's intelligence derives directly from the student's uploaded materials.
- **Mandatory Citations:** Every AI answer must cite explicit source tags `[Doc: <title>, P. <page>]`.
- **Insufficient Evidence Protocol:** When uploaded materials do not contain sufficient evidence to answer a question, the assistant must explicitly communicate this limitation rather than fabricating an answer or presenting general model knowledge as extracted from the student's materials.
- **Decoupled AI Providers:** LLM generation and embedding generation must be encapsulated behind abstract interfaces to avoid vendor lock-in.

## 8. No Fake Functionality Policy
- **Absolute Rule:** NEVER populate dashboards or views with fabricated numbers, fictional subjects, simulated documents, or dummy AI chat messages to create an illusion of completeness.
- **Empty States:** When a student has no uploaded documents, display a clear, helpful empty state prompting them to upload their first syllabus or textbook.
- **Test Fixtures:** Automated test data must reside strictly in test suites and must never contaminate development or production databases.

## 9. Code Organization Conventions
- **Frontend Architecture:** Feature-sliced modular layout (`features/`, `components/ui/`, `services/`, `styles/`, `types/`).
- **Backend Architecture:** Layered clean architecture (`api/v1/`, `core/`, `models/`, `schemas/`, `services/`, `repositories/`).
- **Path Handling:** In Python backend code, ALWAYS use `pathlib.Path` instead of string concatenation to guarantee cross-platform compatibility across Windows and POSIX systems.
- **TypeScript Strictness:** Strict mode enabled. No `any` escape hatches without written architectural justification.

## 10. Error-Handling Standards
- **Standardized API Error Format:** All backend exceptions must return structured JSON:
  ```json
  {
    "error": {
      "code": "RESOURCE_NOT_FOUND",
      "message": "Human-readable explanation",
      "details": []
    }
  }
  ```
- **Information Leakage:** Never leak stack traces, internal paths, raw SQL queries, or secret keys in client-facing error responses.

## 11. Environment and Secrets Management
- **Zero Secrets in Git:** Real credentials, API keys, and JWT secrets must NEVER be committed to Git.
- **Template Requirement:** Every project tier must maintain a `.env.example` file with clear dummy placeholders.
- **Configuration Management:** Backend settings must be validated using Pydantic Settings (`pydantic-settings`). Frontend variables must strictly use the `VITE_` prefix and never contain private secrets.

## 12. Testing and Validation Requirements
- **Evidence-Based Acceptance:** A test passes only when backed by observable terminal output, exit code 0, and explicit assertion validation.
- **Multi-Layer Testing:** Maintain unit tests (pytest, Vitest), integration tests (FastAPI TestClient), and type checks (`tsc`, `mypy`/`pyright`).
- **Mock Separation:** Mocked tests may validate local component logic, but they NEVER prove real full-stack integration.

## 13. Git Safety Rules
- **No Automatic Commits:** Automated agents must NEVER execute `git commit` or `git push` without explicit user instruction.
- **No History Rewrites:** Operations like `git reset --hard`, `git rebase`, or force pushes are strictly prohibited.
- **Clean Checkpoints:** After each milestone, present a clean file-change inventory (`git status`) for manual staging and review by the developer.

## 14. Master Prompt Execution Discipline
- **Strict Phasing:** Execute one Master Prompt at a time. Never prematurely begin work on subsequent milestones.
- **Requirement Registration:** Build and track a complete requirement register with unique IDs for every verifiable task.
- **Stop Condition:** Stop immediately when a prompt's scope is complete and await explicit user authorization for the next milestone.

## 15. Honest PASS/FAIL Reporting
- **Approved Statuses:** `PASS`, `FAIL`, `BLOCKED`, `NOT RUN`, `NOT VERIFIED`, `PARTIAL`, `NOT APPLICABLE`.
- **Integrity Rule:** If a command fails, report the raw error truthfully. Never disguise a failed test or an unexecuted step with optimistic summary language.
- **Completion Percentage:** Calculate completion percentages strictly from verified items in the requirement register.

