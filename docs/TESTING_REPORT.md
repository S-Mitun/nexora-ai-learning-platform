# Testing Report — Nexora

Cumulative record of verification actually executed at each stage.

| Stage | Backend pytest | Ruff | Frontend vitest | Typecheck | Lint | Build | E2E / browser | Notes |
|---|---|---|---|---|---|---|---|---|
| 01R | 3 passed | clean | 5 passed | — | — | OK | — | MP02 baseline |
| 02R | 28 passed | clean | 5 passed | — | — | OK | — | provider layer, config, redaction |
| 03R | 41 passed | clean | 9 passed | pass | pass | OK | live readiness ok; **real Google sign-in E2E ✅** (/users/me 200, PATCH 200) | JWKS ES256, /users/me |
| 04R | 53 passed | clean | 11 passed | pass | pass | — | live onboarding to subject step; RPCs + cross-user RLS verified in rolled-back txn | contexts, catalog, preferences |
| 05R | 53 passed | clean | 16 passed | pass | pass | OK | Playwright 6/6 (Edge desktop+mobile, axe 0 serious); live shell + Tamil persistence | design system, shell |
| 06R | 59 passed | clean | 20 passed | pass | pass | OK | live Home with real data; Realtime insert→UI <3 s; summary RPC isolation (rolled back) | learning events, Home, My Learning |
| 06R rev | 59 passed | clean | 22 passed | pass | pass | OK | live: Home/My Learning/Progress distinct | hub spec |
| 07R | 90 passed | clean | 26 passed | pass | pass | OK | Playwright 6/6; live parse preview matched DBMS; RPCs + isolation (rolled back) | syllabus intelligence |
| 08R | 108 passed | clean | 31 passed | pass | pass | OK | Playwright 6/6; live Materials/Curriculum/Subject/My Learning (read-only); storage + version-path RLS refusals (rolled back) | materials hub |
| AI services | 143 passed | clean | 38 passed | pass | pass | OK | Playwright 6/6; live self-test 17 pass / 1 fail (Orpheus terms) / 3 skip; AIA PDF parsed fully via Sarvam OCR; topic translated + read aloud in app | Sarvam, Groq, Tesseract |
| 08R-K | 153 passed | clean | 41 passed | pass | pass | OK | live: deck read (39 slides); article with 4 slides + 4 Wikipedia sources; quick article 15 s; Ask grounded + unsafe request blocked; Gemini 503 during test (quick kept) | topic knowledge |
