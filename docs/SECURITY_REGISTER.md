# Security Register — Nexora

| ID | Area | Finding / control | Status | Stage |
|---|---|---|---|---|
| SEC-01 | Auth | JWT signing is ES256 asymmetric (JWKS) — verify signature, iss, aud, exp, sub | planned | 03R |
| SEC-02 | Secrets | `.env*` ignored; secret-pattern scan before every commit | active | 01R |
| SEC-03 | Logging | redaction filter for bearer tokens and provider keys | active | 02R |
| SEC-04 | Data | RLS on every table; advisors must report 0 findings after each migration | policy | 03R+ |
| SEC-05 | Storage | private bucket, `{uid}/` prefix policies, short-lived signed URLs | planned | 08R |
| SEC-06 | AI | prompt-injection scanning + delimited sources + citation validation | planned | 09R/13R |
| SEC-07 | Abuse | per-user rate limits and AI budgets | planned | 13R/23R |
| SEC-08 | Privacy | export + erase endpoints | planned | 23R |
