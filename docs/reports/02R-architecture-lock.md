# 02R — Product Intelligence, System Design & Architecture Lock

## What this stage is (plain words)
We decide **how every Nexora feature will work and talk to each other** before writing features,
so later stages plug into one consistent design instead of becoming disconnected modules.
We also build the **provider layer** — the "socket" into which AI models (Groq, Gemini, Sarvam,
local models) are plugged, so models can change without rewriting the app.

## Documents produced (the implementation reference from now on)
| Document | What it fixes |
|---|---|
| `docs/PRODUCT_REQUIREMENTS.md` | modules, rules (no fake data, grounded AI, isolation, 3 preference categories), NFR targets, user journeys |
| `docs/SYSTEM_ARCHITECTURE.md` | components, backend layering rules, data-access strategy (user JWT → RLS), worker, feature dependency graph |
| `docs/DATABASE_DESIGN.md` | every table for 03R–23R, RLS conventions, embedding-space design, lifecycle rules |
| `docs/AI_RAG_ARCHITECTURE.md` | extraction → chunking → hybrid retrieval → grounded generation → citations, injection defences, relevance guard formula |
| `docs/SECURITY_ARCHITECTURE.md` | JWKS ES256 checks, RLS/storage policies, secrets map, file and AI security |
| `docs/API_CONTRACTS.md` | every `/api/v1` endpoint per stage, error envelope, rate limits |
| `docs/UI_UX_SPECIFICATION.md` | shell, component kit, key screens, states, accessibility |
| `docs/API_INTEGRATIONS.md` | providers, env vars, where to get keys, fallbacks, cost controls |
| `docs/DEVELOPMENT_ROADMAP.md` | phases A–F and the dataset/model download schedule |
| `DATABASE_MIGRATION_HISTORY`, `SECURITY_REGISTER`, `TESTING_REPORT` | living registers |

## Code built
```
backend/app/
  core/config.py      all integrations configured; environment validator (blocks bad prod config,
                      rejects a secret key placed in the publishable slot)
  core/logging.py     log redaction (Bearer tokens, JWTs, sb_secret_, gsk_, AIza…, hf_, api keys)
  core/errors.py      one error envelope for app, validation, 404 and unhandled errors
  providers/base.py   contracts: LLM, Embedding, OCR, Translation, Rerank
  providers/llm.py    Groq (OpenAI-compatible, streaming SSE, gpt-oss reasoning_effort) +
                      Ollama (NDJSON streaming) + FallbackLLM (never mixes two models in one answer)
  providers/embeddings.py  Gemini batchEmbedContents (task types, 768-d, L2-normalised) +
                      local multilingual-e5 (query:/passage: prefixes, dimension check)
  providers/registry.py    builds providers from config; status report without secrets
  api/v1/system.py    GET /api/v1/system/providers
```

### How the provider layer works
```
service ──► FallbackLLM ──► Groq (if GROQ_API_KEY) ──fail(retryable)──► Ollama (local)
service ──► EmbeddingProvider (exactly one active "space" = provider:model:dim)
              Gemini (if GEMINI_API_KEY) else local multilingual-e5-small
```
Embeddings deliberately have **no silent fallback**: vectors from two models live in different
mathematical spaces and must never be compared — switching triggers re-embedding (11R).

## Verification (actually executed)
| Check | Result |
|---|---|
| backend `pytest` | **28 passed** (config, redaction, Groq/Ollama/Gemini/e5 request shapes, SSE parsing, fallback rules, registry, endpoints) |
| backend `ruff` | clean |
| frontend `vitest` / `build` | see TESTING_REPORT (unchanged frontend) |

## Database changes
None (design only — tables are created stage by stage).

## Your actions — API keys (create now or when the stage arrives)
| Key | Where | Paste into | First used |
|---|---|---|---|
| Groq | console.groq.com → API Keys | `backend/.env` `GROQ_API_KEY=` | 07R |
| Sarvam | dashboard.sarvam.ai → API Keys | `SARVAM_API_KEY=` | 09R |
| Gemini | aistudio.google.com → Get API key | `GEMINI_API_KEY=` | 11R |
| Supabase secret | Supabase → Project Settings → API Keys → Secret | `SUPABASE_SECRET_KEY=` | 10R |

`backend/.env` is created in 03R with the non-secret values already filled; you only paste keys.

## Known limitations
Groq/Gemini/Sarvam calls are verified with recorded request/response shapes (mock transport);
live calls are verified once each key is present.
