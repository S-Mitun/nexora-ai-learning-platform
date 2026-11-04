# NEXORA — AI-Powered Personalized Learning and Knowledge Workspace

[![Milestone](https://img.shields.io/badge/Milestone-02%20Foundation-2F6DB5)](PROJECT_RULES.md)
[![Python](https://img.shields.io/badge/Python-3.12.16-blue)](https://www.python.org/)
[![Node.js](https://img.shields.io/badge/Node.js-26.8.1-green)](https://nodejs.org/)
[![React](https://img.shields.io/badge/Frontend-React%2018%20%7C%20Vite%20%7C%20TypeScript-61DAFB)](frontend/)
[![FastAPI](https://img.shields.io/badge/Backend-FastAPI-009688)](backend/)

---

## 1. Product Overview

**NEXORA** is a next-generation educational platform designed to convert a student's own learning materials into an interactive, grounded, and personalized knowledge workspace. Rather than interacting with a generic AI chatbot or static textbook notes, students upload their syllabus, lecture notes, textbook chapters, and problem sets to establish an active, contextual academic workspace.

### Core Capabilities (Target Architecture)
- **Document-Grounded Knowledge Engine:** Ingestion of PDFs, Word documents, PowerPoint presentations, and scanned notes with structure-aware chunking and OCR.
- **Academic Context Isolation:** Workspaces isolated by the composite tuple: `(User UUID, Academic Level, Educational Board, Subject)`.
- **Personalized AI Tutor:** Interactive discussions strictly grounded in the student's materials with mandatory page and chapter source citations.
- **Contextual Study Notes:** Automated synthesis of structured markdown notes featuring high-fidelity KaTeX mathematical rendering.
- **Interactive Practice & Assessments:** Concept checks, short-answer questions, and problem derivations derived directly from the student's materials.
- **Interactive Science & Math Labs:** Modular simulations embedded directly into academic learning modules.
- **Permanent Light-Blue Visual Identity:** Accessible, professional design system built on `#F3F8FF` and `#FFFFFF` surfaces.

---

## 2. Technology Stack

| Layer | Technologies |
|---|---|
| **Frontend** | React 18+, Vite, TypeScript, Tailwind CSS, Lucide React, KaTeX |
| **Backend** | Python 3.12, FastAPI, Pydantic v2 Settings, Uvicorn, Pytest, HTTPX, Ruff |
| **Database & Vector** | Supabase PostgreSQL + `pgvector` (HNSW indexing) *(Configured in MP03)* |
| **Storage** | Private Supabase Storage (`nexora-documents` bucket) *(Configured in MP04)* |
| **Identity & Auth** | Supabase Auth (Google OAuth 2.0 + Email/Password unified identity) *(Configured in MP03)* |
| **Environment** | Windows 11, Conda (`nexora-ai` environment), Node.js v26.8.1, npm 11.19.0 |

---

## 3. Repository Architecture

Nexora is structured as a decoupled full-stack monorepo:

```text
nexora-ai-learning-platform/
├── frontend/             # React + Vite + TypeScript application
│   ├── src/
│   │   ├── app/          # App root, routing, entry point
│   │   ├── components/   # Reusable UI & layout elements
│   │   ├── services/     # Centralized API client & Supabase connector
│   │   ├── styles/       # CSS tokens (permanent light-blue theme)
│   │   └── types/        # TypeScript interfaces matching backend schemas
│   ├── vite.config.ts    # Vite configuration with /api development proxy
│   └── package.json      # Frontend dependencies & scripts
│
├── backend/              # FastAPI Python backend application
│   ├── app/
│   │   ├── api/v1/       # Versioned API routes (health, auth, etc.)
│   │   ├── core/         # Pydantic Settings & application configuration
│   │   └── main.py       # FastAPI application entry point
│   ├── tests/            # Pytest test suites (unit & integration)
│   └── pyproject.toml    # Backend dependencies & tools configuration
│
├── docs/                 # Architectural, design, and setup documentation
├── scripts/windows/      # Automated PowerShell helper scripts
├── .gitignore            # Secret & artifact protection
├── .editorconfig         # Code formatting standard
└── PROJECT_RULES.md      # Permanent engineering rules & governance
```

---

## 4. Local Development Setup (Windows / PowerShell)

### Prerequisites
1. **Node.js:** v26.8.1 or later (`node --version`).
2. **Anaconda / Miniconda:** Python 3.12 environment named `nexora-ai`.
3. **Git:** Initialized repository.

### Quick Start with Helper Scripts

Run the environment validation script to confirm all dependencies:
```powershell
.\scripts\windows\check-environment.ps1
```

Start the FastAPI backend:
```powershell
.\scripts\windows\run-backend.ps1
```
*Backend API available at: `http://localhost:8000` (Docs at `/docs`, Health at `/api/v1/health`)*

Start the Vite frontend development server:
```powershell
.\scripts\windows\run-frontend.ps1
```
*Frontend interface available at: `http://localhost:5173`*

---

## 5. Development and Testing Commands

### Backend Verification
From `backend/`:
```powershell
# Run linting with Ruff
python -m ruff check .

# Run test suite with pytest
python -m pytest -v
```

### Frontend Verification
From `frontend/`:
```powershell
# Run ESLint
npm run lint

# Run TypeScript typecheck
npm run typecheck

# Run unit tests with Vitest
npm run test

# Build production bundle
npm run build
```

---

## 6. Current Implementation Status

- [x] **Milestone 01:** Complete Requirement Audit, Environment Validation & Architectural Blueprint (Strict Read-Only).
- [x] **Milestone 02:** Clean Project Foundation, Full-Stack Infrastructure & Application Shell (Current).
- [ ] **Milestone 03:** Identity, Supabase Database Persistence & Security (Next).
- [ ] **Milestone 04:** Educational Document Ingestion, OCR & Vector Indexing Engine.
- [ ] **Milestone 05:** Document-Grounded RAG & AI Tutor Engine.
- [ ] **Milestone 06:** Learning Experience Modules (Notes, Practice, Labs).
- [ ] **Milestone 07:** Full Application Integration & Responsive Light-Blue UX.
- [ ] **Milestone 08:** Security Hardening, Production Optimization & Launch.

Refer to [`PROJECT_RULES.md`](PROJECT_RULES.md) for permanent engineering rules and governance.

