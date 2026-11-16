# NEXORA — System Architecture Overview
**Document ID:** DOC-ARCH-001  
**Status:** Superseded by [`docs/SYSTEM_ARCHITECTURE.md`](../SYSTEM_ARCHITECTURE.md) (02R)
**Milestone:** 02

---

## 1. High-Level Architecture

Nexora follows a decoupled full-stack architecture with a React single-page application (SPA), an asynchronous FastAPI backend, and Supabase cloud infrastructure for unified identity, relational data, vector search, and encrypted object storage.

```text
[ React 18+ Single Page App ]
       |
       | HTTP / SSE (Bearer JWT)
       v
[ Vite Dev Proxy (/api) / Production Reverse Proxy ]
       |
       v
[ FastAPI Asynchronous Backend ]
  ├── CORS & Security Middleware
  ├── JWT Cryptographic Verification
  ├── API Routers (/api/v1/health, /api/v1/auth, etc.)
  ├── Document Ingestion & Chunking Service
  └── Grounded RAG & LLM Orchestration
       |
       +---> [ Supabase PostgreSQL + pgvector ] (ACID Data, Chunks, Embeddings)
       +---> [ Supabase Storage ] (Private Encrypted Document Buckets)
       +---> [ Supabase Auth ] (Google OAuth + Email/Password)
       +---> [ Cloud AI Providers ] (Gemini / OpenAI API)
```

---

## 2. Component Implementation Status

| Component | Architecture Role | Current Status (MP02) | Target Milestone |
|---|---|---|:---:|
| **Application Shell & Navigation** | User interface & theme foundation | **Implemented (Base Shell)** | MP02 / MP07 |
| **Vite Dev Proxy** | Local development API proxy (`/api` -> `:8000`) | **Implemented** | MP02 |
| **Centralized API Client** | Type-safe HTTP client with health inspection | **Implemented** | MP02 |
| **Permanent Light-Blue Tokens** | Centralized CSS custom properties | **Implemented** | MP02 |
| **FastAPI Core & Health API** | Backend application server & process health | **Implemented** | MP02 |
| **Pydantic Settings** | Validated environment configuration | **Implemented** | MP02 |
| **Windows Helper Scripts** | Local environment automation | **Implemented** | MP02 |
| **Supabase Auth & Profiles** | Google OAuth & Email/Password | *Planned* | MP03 |
| **PostgreSQL Schema & RLS** | 21 relational tables & row policies | *Planned* | MP03 |
| **Document Ingestion Engine** | PDF/DOCX parsing, OCR, and chunking | *Planned* | MP04 |
| **Vector Storage (pgvector)** | HNSW embedding index & cosine search | *Planned* | MP04 |
| **Grounded RAG Pipeline** | Citation-backed context assembly | *Planned* | MP05 |
| **AI Tutor Chat Service** | Streaming SSE grounded dialogue | *Planned* | MP05 |
| **Notes & Practice Engines** | KaTeX study notes and quiz runner | *Planned* | MP06 |
| **Interactive Science Labs** | Simulation host & parameter sandbox | *Planned* | MP06 |

---

## 3. Communication & Integration Boundaries

1. **Client to Backend Communication:**
   - In development, the Vite server proxies `/api/*` requests to `http://localhost:8000/api/*`, eliminating CORS complexities in browser environments.
   - The frontend API client automatically passes `Authorization: Bearer <JWT>` on authenticated requests.
2. **Backend to Database Communication:**
   - FastAPI communicates with Supabase PostgreSQL via connection pooling and async drivers.
   - Database queries in application flows run with authenticated user contexts respecting Row Level Security (`auth.uid() = user_id`).
3. **Document Ingestion Sandbox:**
   - Temporary file parsing occurs in the physically separated directory `D:\NexoraData\ingestion_sandbox/`, shielding the Git repository from large binaries.

