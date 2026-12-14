# API Contracts — Nexora `/api/v1`

All endpoints except `/health*` and `/system/providers` require `Authorization: Bearer <user JWT>`.
Context-scoped endpoints operate on the caller's **active academic context** unless a
`context_id` is supplied (and owned). Errors use the envelope
`{"error": {"code": "STRING_CODE", "message": "human text", "details": …}}`.

| Stage | Method & path | Purpose |
|---|---|---|
| 02R | `GET /health` · `GET /health/ready` | liveness / readiness (DB, JWKS, providers) |
| 02R | `GET /system/providers` | active AI providers and fallbacks (no secrets) |
| 03R | `GET /users/me` · `PATCH /users/me` | verified identity + profile, language settings |
| 04R | `GET /academics/catalog?level=&curriculum=&programme=` | levels, curricula, programmes, departments, subjects |
| 04R | `GET/POST /academics/contexts` · `POST /academics/contexts/{id}/activate` · `POST …/archive` | multi-context management |
| 04R | `POST /academics/onboarding` | create first context + subjects + preferences atomically |
| 04R | `GET/PUT /users/me/preferences` | learning preferences (≥1 enabled) |
| 06R | `GET /workspace/home` · `GET /workspace/activity` | real aggregates and timeline |
| 07R | `GET/POST /subjects` · `GET/PATCH /subjects/{id}` (`?version_id=`) · `POST /subjects/{id}/archive|restore` | subjects hub & workspace |
| 07R | `POST /subjects/{id}/syllabus` · `POST /syllabus/versions/{id}/activate` · `PUT /syllabus/topics/{id}/progress` | versioned syllabus, progress |
| 07R | `POST /curriculum/parse` (file or text → courses + subject suggestions, nothing saved) · `GET /curriculum/overview` | syllabus import & curriculum hub |
| 08R | `POST /materials` (multipart `file`, `subject_id?`, `title?`; validated by bytes; 409 `DUPLICATE_FILE`) · `POST /materials/{id}/versions` (409 `KIND_MISMATCH`) | upload & versions |
| 08R | `GET /materials?view=all\|unmapped\|trash\|no_subject&subject_id=&q=` · `GET /materials/overview` · `GET/PATCH /materials/{id}` | library |
| 08R | `GET /materials/{id}/file?page=` (5-min signed URL, logs `material.opened`) · `DELETE /materials/{id}` (Trash) · `POST …/restore` · `DELETE …/permanent?confirm=DELETE` | open / trash |
| 08R | `POST /materials/{id}/mappings` · `PATCH/DELETE /materials/mappings/{id}` · `GET /materials/review` | topic mapping & review (errors `VERSION_INACTIVE`, `WRONG_CONTEXT`, `OUT_OF_RANGE`, `ALREADY_MAPPED`) |
| 08R | `GET /subjects/{id}/coverage` · `GET /subjects/{id}/syllabus/compare?base=&target=` | coverage analysis, version compare |
| — | ~~folders~~ | replaced by subject → unit → topic organisation (hub amendment) |
| AI | `GET /ai/capabilities` · `POST /ai/translate` {text, target, source?} · `POST /ai/speak` {text, language} → WAV · `POST /ai/transcribe` (multipart audio) | language & speech services (Sarvam / Groq), status without secrets |
| 08R+ | `GET /syllabus/topics/{id}/knowledge` | topic knowledge view (explained links, sequence) |
| 08R-K | `GET /syllabus/topics/{id}/article?language=` · `POST /syllabus/topics/{id}/article` {language, refresh} (202, background) · `POST /syllabus/topics/{id}/ask` {question, language} · `GET /materials/{id}/pages` | topic articles, topic Q&A, material page text |
| 10R | `GET /materials/{id}/processing` · `POST …/reprocess` | job status / retry |
| 10R | `GET /notifications` · `POST /notifications/{id}/resolve` (`remove`/`move`/`keep`) | relevance guard actions |
| 12R | `POST /search` | hybrid retrieval with filters, returns cited passages |
| 13R | `GET/POST /chat/sessions` · `PATCH/DELETE /chat/sessions/{id}` · `GET …/messages` | conversations |
| 13R | `POST /chat/sessions/{id}/ask` (SSE: `meta`, `sources`, `token`, `done`, `error`) | streamed grounded answer |
| 13R | `POST /chat/messages/{id}/save-note` | save answer to notes |
| 14R | `POST /notes/generate` · CRUD `/notes` · `GET /notes/{id}/versions` · `GET /notes/{id}/export?format=md` | notes studio |
| 15R | `POST /practice/assessments` (generate) · `GET /practice/assessments/{id}` · `POST …/attempts` · `POST /practice/attempts/{id}/submit` · `GET /practice/history` | assessment engine |
| 16R | `POST /revision/cards/generate` · CRUD `/revision/cards` · `GET /revision/due` · `POST /revision/cards/{id}/review` | FSRS revision |
| U5 | `GET /ai/usage` (today's limits, shared budget, reset time) · `GET/PUT /syllabus/night-articles` · `GET/PATCH /revision/personal` · `POST /revision/personal/fit` (422 `NOT_ENOUGH_REVIEWS`) | limits, night articles, own FSRS settings |
| 17R | `GET /labs` · `GET /labs/{key}` · CRUD `/labs/sessions` | lab registry + sessions |
| 18R | `GET /visuals` · CRUD `/visuals/sessions` | visual studio |
| 19R | `POST /maps/generate` · CRUD `/maps` · `POST /maps/{id}/expand` · `POST /compare` | mind maps & comparisons |
| 20R | `POST /i18n/translate` | translate generated content |
| 21R | `GET /analytics/overview` · `GET /analytics/subjects/{id}` · `GET /analytics/topics` | progress |
| 22R | `GET /recommendations` · `POST /recommendations/{id}/dismiss` · `POST …/complete` | recommendations |
| 23R | `GET /users/me/security` · `GET/PUT /users/me/data-settings` (422 `READ_WARNING_FIRST`) · `GET /users/me/export` (ZIP; 503 `EXPORT_NOT_READY`) · `DELETE /users/me` {confirm_email} (422 `CONFIRMATION_REQUIRED`, 403 `SIGN_IN_AGAIN`, 502 `ERASE_FAILED`) · `GET /workspace/current-subject` | security, privacy, hub independence |

Pagination: `?limit=` (≤100) and `?cursor=` (opaque). Timestamps are ISO-8601 UTC.
Rate limits (U5, per student, shared in Postgres): 20 a minute for each AI activity, 30 for `/ai/*`, 10 for finding links,
60 for uploads, 12 an hour for the syllabus lookup. Refused calls answer `429` with `Retry-After` and
`details.retry_after`. Codes: `TOO_FAST`, `LOOKUP_LIMIT`, `DAILY_LIMIT`, `AI_BUDGET_USED`.
