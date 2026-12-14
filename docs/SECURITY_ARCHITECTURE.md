# Security Architecture — Nexora

## 1. Identity
- Supabase Auth issues ES256-signed access tokens (verified 2026-11-16: JWKS kid `f0bad1e2…`).
- FastAPI verifies every token against `{SUPABASE_URL}/auth/v1/.well-known/jwks.json`:
  algorithm allow-list `ES256` (RS256 tolerated for key rotation), `iss = {SUPABASE_URL}/auth/v1`,
  `aud = authenticated`, `exp`/`iat` with 30 s leeway, `sub` must be a UUID, `role = authenticated`.
- JWKS cached (10 min) and refreshed on unknown `kid` (rotation-safe).
- The user id comes **only** from the verified `sub` claim — never from request bodies.
- Google-then-password: `supabase.auth.updateUser({ password })` on the existing session keeps
  the same UUID; `signUp` is never used for an existing Google identity.

## 2. Authorization
| Layer | Mechanism |
|---|---|
| Database | RLS on every table; owner policies `(select auth.uid()) = user_id`; catalog read-only |
| Context | `context_id` must belong to the caller (FK + policy `exists(select … academic_contexts where user_id = auth.uid())`) |
| Storage | private bucket; object name must start with `auth.uid()::text || '/'` |
| Backend | user JWT forwarded to PostgREST ⇒ RLS applies; secret key used only by the worker and by "delete my account" |
| Functions | `SECURITY INVOKER` for user-facing RPCs; `SECURITY DEFINER` only for triggers and job claiming, with `search_path = ''` and EXECUTE revoked from `anon`/`authenticated` where not needed |

## 3. Secrets
| Secret | Where | Never |
|---|---|---|
| `SUPABASE_SECRET_KEY` | `backend/.env` (worker) | frontend, logs, git |
| `GROQ_API_KEY`, `GEMINI_API_KEY`, `SARVAM_API_KEY`, `HF_TOKEN` | `backend/.env` | frontend, logs, git |
| Google OAuth client secret | Supabase dashboard | repo, env files |
| Publishable key | frontend + backend | — (public by design) |

A logging filter redacts `Bearer …`, `sb_secret_…`, `sk-…/gsk_…`, `AIza…` patterns, signed links, passwords, one-time
codes and e-mail addresses, also in uvicorn's own lines.

**Changing a key** (after a leak, or once a year). The owner does this by hand; nothing in Nexora can do it.
1. Make the new key first: Supabase dashboard, Project Settings, API Keys, new secret key (or the Groq, Gemini, Sarvam
   or Hugging Face console).
2. Put it in `backend/.env` in place of the old one and restart the backend (and the separate worker, if one runs).
3. Check: `python scripts/check_ai_services.py` for the AI keys; for the Supabase key the log must not say
   "background jobs are off", and a job in Subjects, Files, Processing must finish.
4. Only then delete the old key in the dashboard. A leaked key is deleted at once, before step 2; jobs wait meanwhile.
5. Token signing keys (JWKS) rotate in Supabase without a change here: an unknown key id makes the backend fetch them
   again.

## 4. File security
Magic-byte MIME verification, extension allow-list, size limit, filename sanitisation, SHA-256
dedupe, no execution of uploaded content, OCR/parsers run in the worker with timeouts, private
storage with signed URLs (short TTL) for previews.

## 5. AI security
Prompt-injection defences (see AI_RAG_ARCHITECTURE §5), per-user AI rate limits and daily
budgets, provider usage accounting, citation validation, no model-driven code execution,
cross-user retrieval prevented by RLS + context filters (tested).

Text that Nexora did not write goes through `backend/app/core/untrusted.py` before it reaches a model (23R):
`instruction_score` (phrases in English, Tamil, Telugu, no AI service needed), `window` (what the safety model reads),
`fence` (a data block the text cannot leave), `mask_ids` and `clean`. A new prompt with outside text must use `fence`.

## 6. Transport & HTTP
Built in `backend/app/core/http_guard.py` (23R): CORS allow-list, security headers (CSP for API responses, `X-Content-Type-Options`,
`Referrer-Policy`, `X-Frame-Options`), request body limits, request IDs, API docs disabled in production.

## 7. Privacy
No user documents, tokens or keys in git or logs; data export (`GET /api/v1/users/me/export`)
and erase (`DELETE /api/v1/users/me` with the typed e-mail address and a sign-in of the last hour); provider data-sharing documented
in `API_INTEGRATIONS.md`.

The live register of findings is `SECURITY_REGISTER.md`.
