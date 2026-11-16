# Security Register — Nexora

| ID | Area | Finding / control | Status | Stage |
|---|---|---|---|---|
| SEC-01 | Auth | ES256 JWKS verification (sig, iss, aud, exp/iat, role, sub); HS256/none refused; rotation-safe | active (tested) | 03R |
| SEC-02 | Secrets | `.env*` ignored; secret-pattern scan before every commit | active | 01R |
| SEC-03 | Logging | redaction filter for bearer tokens and provider keys | active | 02R |
| SEC-04 | Data | RLS on every table; advisors must report 0 findings after each migration | policy | 03R+ |
| SEC-05 | Storage | private bucket, `{uid}/` prefix policies, short-lived signed URLs | planned | 08R |
| SEC-06 | AI | prompt-injection scanning + delimited sources + citation validation | planned | 09R/13R |
| SEC-07 | Abuse | per-user rate limits and AI budgets | planned | 13R/23R |
| SEC-08 | Privacy | export + erase endpoints | planned | 23R |
| SEC-09 | Data | `user_profiles` identity columns protected by column-level grants | active | 03R |
| SEC-10 | Data | internal SECURITY DEFINER functions in non-exposed `private` schema, EXECUTE revoked | active | 03R |
| SEC-11 | Data | academic_contexts/subjects/preferences owner RLS; subjects WITH CHECK requires an owned context; cross-user read verified = 0 | active (tested live) | 04R |
| SEC-12 | Auth | Supabase advisor: leaked-password protection disabled (dashboard setting) | open — owner action | 23R |
| SEC-13 | Data | learning_events append-only (no UPDATE/DELETE grants), insert requires owned context/subject; Realtime limited by RLS + user filter | active (tested) | 06R |
| SEC-14 | Data | syllabus versions immutable to users (insert-only, `is_active` the only updatable column); ownership chain checks on units/topics/outcomes/progress; cross-user read verified = 0 | active (tested) | 07R |
| SEC-15 | Files | syllabus uploads identified by magic bytes, 10 MB cap, PDF page cap, text-only processing (no storage yet) | active (tested) | 07R |
| SEC-16 | AI | AI syllabus structuring only when no structure is found; prompt declares the text as data; output schema-checked; marked for review | active (tested) | 07R |
