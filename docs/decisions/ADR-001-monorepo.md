# ADR-001: Monorepo Architecture for Nexora Full-Stack Platform
**Status:** Accepted  
**Date:** 2026-11-05  
**Deciders:** Principal Software Architect, Senior Full-Stack Engineer  
**Consulted:** Master Prompt 01 & 02 Architectural Requirements

---

## 1. Context and Problem Statement
Nexora consists of a modern client user interface (React, Vite, TypeScript) and a specialized data and AI backend (FastAPI, Python 3.12, Supabase, pgvector). We must determine whether to organize the project into separate repositories (`nexora-web` and `nexora-api`) or maintain a single unified monorepo.

---

## 2. Decision
We adopt a **two-tier decoupled Monorepo** structure within `nexora-ai-learning-platform`:
```text
nexora-ai-learning-platform/
├── frontend/     # React + Vite + TypeScript SPA
├── backend/      # FastAPI Python 3.12 application
├── docs/         # Unified architectural and engineering documentation
└── scripts/      # Shared developer tooling and automation
```

---

## 3. Rationale and Justification

1. **Atomic Milestones and Cross-Stack Governance:**
   Every Master Prompt milestone represents a full-stack progression (e.g. database schema change paired with backend API update and frontend UI component). A monorepo ensures that atomic changes, type contracts, and documentation progress in lockstep without multi-repo synchronization overhead.

2. **Unified Pydantic & TypeScript Contract Synchronization:**
   Backend schemas in Pydantic directly inform frontend TypeScript interfaces. Managing them in a single repository simplifies code generation, validation, and contract review.

3. **Simplified Local Developer Experience:**
   A single clone gives developers access to the complete system. Automated PowerShell scripts can launch, test, and validate both tiers simultaneously.

4. **Independent Deployment Flexibility:**
   The `frontend/` and `backend/` directories maintain independent package managers (`npm` and `pip`/Conda), lockfiles, test runners, and build pipelines. They can be deployed independently (e.g. Vercel for frontend, containerized service for backend) while retaining a single repository source of truth.

---

## 4. Consequences
- **Positive:** Single Git history, unified issues and milestones, atomic changes across tiers, simplified CI/CD orchestration.
- **Negative:** Requires disciplined `.gitignore` management to prevent Python caches from contaminating frontend builds and vice versa. Addressed via root `.gitignore`.

