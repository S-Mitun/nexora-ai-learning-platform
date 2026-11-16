# 03R — Unified Supabase Identity, Authentication & Account Security

## What this stage is (plain words)
One identity shared by the browser, the FastAPI server and the database. A student signs in with
Google or e-mail; Supabase issues a **signed access token (JWT)**; the server checks that signature
with Supabase's public keys before trusting *who* the user is; the database (RLS) then only shows
that user's own rows.

## Pipeline
```
Browser ──signInWithOAuth(google, PKCE)──► Supabase Auth ──► Google ──► Supabase /auth/v1/callback
   ▲                                                                         │
   └──── /auth/callback?code=… ◄──────────────────────────────────────────────┘
   exchangeCodeForSession(code)  →  session { access_token (ES256 JWT), refresh_token }
   │
   └─ GET /api/v1/users/me   Authorization: Bearer <JWT>
         FastAPI: header alg ∈ {ES256} → kid → JWKS (cached, refetch on rotation)
                  verify signature + iss + aud=authenticated + exp/iat + role + sub(UUID)
         → PostgREST with the SAME JWT → RLS "(select auth.uid()) = id" → profile row
```

## Built
**Database (applied to nexora-dev as `20261116114308_03r_identity`)**
- `private` schema (not exposed by the API) for internal functions.
- `user_profiles` (languages en/ta/te, onboarding flag, active context) with RLS read/update-own,
  column-level grants so users cannot change their id or e-mail.
- `private.handle_new_user()` trigger: every new auth user (Google or e-mail) gets a profile;
  `private.sync_user_email()` keeps the e-mail in sync.
- Advisors after migration: **security 0, performance 0**.

**Backend**
- `core/security.py` — JWKS cache + `TokenVerifier` (ES256/RS256 allow-list; HS256/`none` refused).
- `db/supabase.py` — RLS-bound PostgREST client; Postgres errors mapped to clean API errors.
- `api/deps.py` — `CurrentUser`, `UserDB` dependencies.
- `GET/PATCH /api/v1/users/me`, `GET /api/v1/health/ready` (Supabase Auth + JWKS).

**Frontend**
- supabase-js PKCE client (publishable key only), `AuthProvider`, protected routes.
- Login (Google, e-mail sign-in, sign-up with confirmation e-mail, forgot password),
  `/auth/callback` (single code exchange), `/auth/reset` (recovery → new password).
- Account page: server-verified identity, name, UI language, AI language,
  **"Add password" for Google users via `updateUser` on the same identity (same UUID)**,
  with re-authentication code support.

## Verification (actually executed)
| Check | Result |
|---|---|
| backend pytest | **41 passed** (valid token, expired, wrong aud/iss/role/sub, missing exp, forged signature with same kid, HS256 refused, key rotation refetch, /users/me forwards the user JWT, PATCH validation) |
| ruff | clean |
| frontend vitest | **9 passed** (redirect to login, Google PKCE redirect URL, sign-up validation + confirmation, code exchanged once, account shows server-verified identity with Bearer token) |
| typecheck / lint / build | pass / pass / OK |
| Live `GET /api/v1/health/ready` against nexora-dev | `{"supabase_auth":"ok","jwks":"ok"}` |
| Live Google client check | Supabase → `accounts.google.com` accepted client + `…supabase.co/auth/v1/callback` (no `redirect_uri_mismatch`) |
| Live end-to-end Google sign-in | **pending — needs you to sign in** (Google sign-in page is open in the browser pane) |

## Your actions
1. In the browser pane, complete the Google sign-in (your password/2FA are entered by you).
2. If Nexora lands on the Account page showing your verified identity → 03R is fully verified.
   If you instead land on a Supabase/other page, the Supabase redirect allow-list needs
   `http://localhost:5173/**` and `http://127.0.0.1:5173/**`
   (Dashboard → Authentication → URL Configuration). I can set this in the dashboard once you are
   signed in to supabase.com in the browser pane.

## Known limitations
- E-mail sign-up uses Supabase's built-in mailer (low hourly limit on the free plan).
