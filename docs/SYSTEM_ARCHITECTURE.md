# System Architecture — Nexora

## 1. Component view
```
Browser (React 18 + Vite + TS, Tailwind, TanStack Query, react-router, i18next)
  │  supabase-js: Auth (PKCE), Storage signed uploads, Realtime status
  │  REST + SSE with  Authorization: Bearer <user JWT>
  ▼
FastAPI  /api/v1  ────────────────────────────────────────────────────────────────
  middleware: CORS (outermost) · request-id · security headers · body limit · rate limit
  deps:       current_user (JWKS ES256)  ·  active_context  ·  supabase client(user JWT)
  routers:    users · academics · subjects · materials · jobs · search · chat · notes ·
              practice · revision · labs · visuals · maps · analytics · recommendations · system
  services:   domain logic, one module per bounded context (no HTTP or SQL inside routers)
  repositories: PostgREST/RPC access through the user's JWT (RLS enforced)
  providers:  LLM · Embeddings · OCR · Translation · Rerank  (swappable, with fallbacks)
  nlp / rag:  extraction, normalisation, language detection, chunking, retrieval, citation mapping
  │                                   ▲
  ▼                                   │ claims jobs (SECURITY DEFINER RPC, secret key)
Supabase nexora-dev                Worker process  (python -m app.worker)
  Postgres + RLS · pgvector · pgroonga · ltree · pg_cron
  Auth · Storage (private bucket "materials") · Realtime
```

## 2. Backend layering rules
| Layer | Path | May import |
|---|---|---|
| API | `app/api/v1/*` | services, schemas, deps |
| Services | `app/services/*` | repositories, providers, nlp, rag |
| Repositories | `app/repositories/*` | `app/db` clients only |
| Providers | `app/providers/*` | core config/http only |
| NLP / RAG | `app/nlp/*`, `app/rag/*` | providers |
| Worker | `app/worker/*` | services |

Routers stay thin: validate input → call one service → map to a response schema.

## 3. Data access strategy
- **User requests**: PostgREST with `apikey = publishable key` and `Authorization = user JWT`.
  RLS is the security boundary; backend filters are a second line of defence.
- **Complex reads** (vector/keyword retrieval, analytics) are SQL functions marked
  `SECURITY INVOKER`, so RLS still applies.
- **Worker**: uses the secret key only for job claiming and pipeline writes on behalf of the
  job's owner; every write sets `user_id` from the job row, never from client input.
- **Storage**: private bucket; object paths start with `{user_id}/`; storage RLS checks the prefix.

## 4. Academic-context scoping
`academic_contexts` belongs to a user; workspace tables carry `context_id`. The `active_context`
dependency resolves the active context for every request; queries filter by it. Changing level or
curriculum creates or activates another context — history is never deleted.

## 5. Asynchronous processing
`processing_jobs` + `job_stages` rows are the queue (durable, inspectable). A worker claims jobs
with `FOR UPDATE SKIP LOCKED` and a lease; stages are idempotent:
`validate → extract → normalize → detect_language → classify/relevance → chunk → embed → index`.
Failures retry the failed stage with exponential backoff; stale leases are recovered. Status is
pushed to the UI through Supabase Realtime on `materials`/`processing_jobs`.

## 6. Provider abstraction
```
LLMProvider        Groq (gpt-oss-120b / gpt-oss-20b)    → Ollama (local)          → none
EmbeddingProvider  Gemini embedding (768-d)              → multilingual-e5-small (384-d, local)
OCRProvider        Sarvam document intelligence          → Tesseract (eng+tam+tel)
TranslationProvider Sarvam Translate                     → none (respond in source language)
RerankProvider     bge-reranker-v2-m3 (local, flag)      → identity
```
Selection is configuration-driven; `/api/v1/system/providers` reports what is active.
Embedding vectors are tagged with an **embedding space** (provider, model, dimension, version)
so a model change triggers controlled re-embedding instead of mixing incompatible vectors.

## 7. Frontend architecture
```
src/
  app/          router, providers (Auth, Query, I18n, Context), layout shell
  components/ui design-system primitives
  features/<module>/  pages, components, hooks, api calls for that module
  lib/          supabase client, api client, sse, utils
  i18n/         en / ta / te resources
```
Server state in TanStack Query; auth session from supabase-js; the API client injects the JWT.

## 8. Cross-cutting concerns
| Concern | Approach |
|---|---|
| Logging | JSON-ish structured logs with request id; secret/token redaction filter |
| Errors | `{"error": {"code", "message", "details?"}}` envelope everywhere |
| Rate limiting | per-user sliding window; tighter budget on AI endpoints |
| Observability | `/health`, `/health/ready` (DB, JWKS, providers), provider usage table |
| Failure recovery | job retries, stale lease recovery, idempotent stages, SSE persistence on `done` |
| Performance | HNSW + pgroonga indexes, embedding batch + cache, lazy-loaded routes |

## 9. Feature dependency graph
```
Auth(03) → Contexts(04) → Subjects(07) → Materials(08) → Understanding(09) → Ingestion(10)
        → Vectors(11) → RAG(12) → Assistant(13) / Notes(14) / Practice(15) / Maps(19)
Notes+Practice → Revision(16) ;  Events(06) → Analytics(21) → Recommendations(22)
Design system(05) → every UI module ; Labs(17) → Visuals(18) ; i18n(20) spans all
```
