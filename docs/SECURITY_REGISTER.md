# Security Register — Nexora

| ID | Area | Finding / control | Status | Stage |
|---|---|---|---|---|
| SEC-01 | Auth | ES256 JWKS verification (sig, iss, aud, exp/iat, role, sub); HS256/none refused; rotation-safe | active (tested) | 03R |
| SEC-02 | Secrets | `.env*` ignored; secret-pattern scan before every commit | active | 01R |
| SEC-03 | Logging | redaction filter for bearer tokens and provider keys | active | 02R |
| SEC-04 | Data | RLS on every table; advisors must report 0 findings after each migration | policy | 03R+ |
| SEC-05 | Storage | private bucket `materials` (50 MB, MIME allow-list); select/insert/delete only where the first folder = `auth.uid()`; uploads go through the backend with the user's JWT; 5-minute signed URLs; foreign-prefix insert refused (42501) | active (tested live) | 08R |
| SEC-06 | AI | prompt-injection scanning + delimited sources + citation validation | planned | 09R/13R |
| SEC-07 | Abuse | per-user rate limits and AI budgets | planned | 13R/23R |
| SEC-08 | Privacy | export + erase endpoints | planned | 23R |
| SEC-09 | Data | `user_profiles` identity columns protected by column-level grants | active | 03R |
| SEC-10 | Data | internal SECURITY DEFINER functions in non-exposed `private` schema, EXECUTE revoked | active | 03R |
| SEC-11 | Data | academic_contexts/subjects/preferences owner RLS; subjects WITH CHECK requires an owned context; cross-user read verified = 0 | active (tested live) | 04R |
| SEC-12 | Auth | Supabase's leaked-password protection is a paid (Pro) feature, so the advisor WARN stays. **Free replacement in the app:** sign-up, password reset and add-password check the password against Have I Been Pwned's Pwned Passwords with k-anonymity (only the first 5 characters of its SHA-1 hash are sent; padded responses); a leaked password is refused. If the service is unreachable the password is not blocked. Server-side enforcement would need the paid setting | mitigated (tested live: "password123" refused, 2.27 M breaches) — advisor WARN accepted | 11R |
| SEC-13 | Data | learning_events append-only (no UPDATE/DELETE grants), insert requires owned context/subject; Realtime limited by RLS + user filter | active (tested) | 06R |
| SEC-14 | Data | syllabus versions immutable to users (insert-only, `is_active` the only updatable column); ownership chain checks on units/topics/outcomes/progress; cross-user read verified = 0 | active (tested) | 07R |
| SEC-15 | Files | syllabus uploads identified by magic bytes, 10 MB cap, PDF page cap, text-only processing (no storage yet) | active (tested) | 07R |
| SEC-17 | Files | materials identified by magic bytes (renamed executables, damaged zips, non-UTF-8 text refused — tested; encrypted PDFs refused in code, test pending); safe storage names; SHA-256 dedupe | active (tested) | 08R |
| SEC-18 | Data | `material_versions.storage_path` must start with the owner's id (CHECK + RLS) — refused live for a foreign path; mappings require a topic from the material's own context; mapping history append-only | active (tested) | 08R |
| SEC-19 | Data | permanent delete only from Trash and only with `confirm=DELETE`; storage objects removed before rows | active (tested) | 08R |
| SEC-16 | AI | AI syllabus structuring only when no structure is found; prompt declares the text as data; output schema-checked; marked for review | active (tested) | 07R |
| SEC-20 | AI | Groq/Sarvam/Tesseract keys and paths are server-only; `/ai/capabilities` and Settings show model ids, never keys; the self-test report contains no secrets (scanned) | active (tested) | AI services |
| SEC-21 | AI | Prompt-injection screening (Groq prompt-guard, threshold 0.9) before syllabus text is sent to an LLM; text that instructs the AI is not sent and the student is told why | active (tested) | AI services |
| SEC-22 | AI | Sarvam OCR `image` blocks (model descriptions of pictures), headers, footers and page numbers are never treated as document text | active (tested) | AI services |
| SEC-23 | AI | `/ai/*` endpoints require sign-in, cap input (8000 chars translate, 2500 speak, 10 MB audio); remote MCP accepts HTTPS only, with secrets in headers, never in URLs; Groq built-in code runs on Groq, never in Nexora | active (tested) | AI services |
| SEC-24 | Secrets | `SUPABASE_SECRET_KEY` (bypasses RLS) is loaded only by the backend settings and reserved for the 10R worker; never exposed to the browser, `/ai/capabilities` or reports | policy (10R enforces) | AI services |
| SEC-25 | Files | Storage uploads use a size-scaled timeout (≥ 60 s, ≤ 30 min) so slow links do not abort valid uploads; failures are logged with the network error type, never the payload | active (tested) | 08R fix |
| SEC-26 | AI | Topic articles: material passages are screened by prompt-guard before reaching an LLM; sources are passed as data; only existing citation ids are kept; uncited text is labelled general knowledge | active (tested) | 08R-K |
| SEC-27 | AI | Topic questions are moderated (gpt-oss-safeguard) before answering; unsafe or off-purpose requests get a polite refusal | active (tested live) | 08R-K |
| SEC-28 | Privacy | Wikipedia requests carry a generic User-Agent and only topic/subtopic titles — never user data | active | 08R-K |
| SEC-29 | Web | Generated Markdown is rendered as React elements only (no HTML injection); external links use rel=noopener noreferrer nofollow | active (tested) | 08R-K |
| SEC-30 | Data | 11R passages and vectors: owner RLS on `material_chunks` / `chunk_embeddings` (insert checks version ownership); search via SECURITY INVOKER `match_chunks` — cross-user search verified = 0 rows; passages from pages with instructions to an AI (09R) are `flagged` and never returned; quarantined materials excluded; shared `open_chunks` read-only for students, written only with the server key | active (tested live) | 11R |
| SEC-31 | Data | 12R retrieval runs only as the signed-in student: `match_chunks_scoped` / `keyword_chunks` are SECURITY INVOKER, granted to `authenticated` only (not `service_role`, which bypasses RLS), and the worker's scoped client refuses database functions (tested). Every search is limited to the active workspace (no other level/curriculum's materials). Keyword terms are passed as a text array to pgroonga `&@|` — data, never query syntax. Verified live in rolled-back transactions: other student 0 rows; other subject 0; other workspace 0; copy in an inactive workspace excluded | active (tested live) | 12R |
| SEC-32 | AI | 13R assistant: questions checked against the study policy (gpt-oss-safeguard; when its free-tier limit of 3/min is reached, the same policy on gpt-oss-20b — tested live: cheating request refused); passages given to the model as delimited data that cannot open or close a block, screened by prompt-guard; invented citations removed and uncited answers credited only to passages that contain them; chats/messages owner-only RLS with ownership checks; focus (subject/topic/files) validated; 150 questions/day per student | active (tested live) | 13R |
