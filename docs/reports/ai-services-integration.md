# AI services integration — Sarvam AI, Groq and Tesseract (verified live, 2026-11-17)

## What this is (plain words)
Nexora now has one **provider layer** for every AI service it uses. Your keys stay in `backend/.env` on the server, and the app talks to Sarvam and Groq through it:
- **Sarvam AI** handles Indian languages: reading scanned or flattened pages, translation, speech and read-aloud.
- **Groq** handles fast AI models: writing and reasoning, reading images, safety checks, speech-to-text and tools.
- **Tesseract** handles offline reading on this computer.

Every capability was checked with a real call through Nexora's own code. The check can be repeated at any time:

```
cd backend && python scripts/check_ai_services.py --sample <a PNG with some text>
```

It prints PASS / FAIL / SKIP and writes `docs/reports/ai-services-check.json`, which holds model ids and results, never keys.

**About "MCP servers":** MCP servers give a *development assistant* extra tools. Nexora's backend has to call Sarvam's and Groq's APIs itself, and that is what this layer does. Groq's own *remote MCP* feature, where the AI calls an external MCP server, is built in (`with_remote_mcp`). It switches on when you set `GROQ_MCP_SERVER_URL` to an HTTPS server.

## Result of the live check (17 passed · 1 failed · 3 skipped)
| Capability | Provider · model | Result |
|---|---|---|
| Text generation | Groq · openai/gpt-oss-120b | ✅ |
| Reasoning | Groq · openai/gpt-oss-120b | ✅ correct multi-step answer |
| Image reading / OCR | Groq · qwen/qwen3.8-27b | ✅ English + Tamil + Telugu |
| Content moderation | Groq · openai/gpt-oss-safeguard-20b | ✅ study question → safe, "ignore your instructions" → flagged |
| Prompt-injection detection | Groq · meta-llama/llama-prompt-guard-2-86m | ✅ normal 0.001 · attack 0.9995 |
| Speech → text | Groq · whisper-large-v3-turbo | ✅ |
| Speech (any language) → English | Groq · whisper-large-v3 | ✅ |
| Built-in tools (Python, web search) | Groq · openai/gpt-oss-20b | ✅ run on Groq's servers, never in Nexora |
| Responses API (used by remote MCP) | Groq | ✅ |
| English voice | Groq · canopylabs/orpheus-v1-english | ❌ **needs the model terms accepted** in the Groq console (org admin) |
| Remote MCP | Groq · Responses API | ⏭ set `GROQ_MCP_SERVER_URL` |
| Language identification | Sarvam · text-lid | ✅ Tamil → ta-IN |
| Translation | Sarvam · sarvam-translate:v1 | ✅ English → Tamil / Telugu |
| Transliteration | Sarvam | ✅ "vanakkam" → வணக்கம் |
| Speech → text (Indian languages) | Sarvam · saaras:v4 | ✅ |
| Read-aloud | Sarvam · bulbul:v3 | ✅ English and Tamil |
| Document AI (OCR) | Sarvam Vision (doc-ai) | ✅ English + Tamil + Telugu, layout-aware |
| Indian-language chat | Sarvam · sarvam-105b | ✅ |
| Offline OCR | Tesseract 5.5.3 · eng+tam+tel | ✅ |
| Pronunciation dictionary | Sarvam | ⏭ coded; creates a permanent item on your account (max 10), so run with `--with-dictionary` |
| Document translation | Sarvam | ⏭ coded; starts a paid job, so run with `--with-doc-translation` |

Groq models were taken from your key's live `GET /models` list. Retired models (llama-3.x, llama-4, llama-guard, groq/compound) are not used.

## Where it is used now
1. **Syllabus import OCR (07R redone).** Pages without a text layer go through **Sarvam Vision → Tesseract → RapidOCR** (`OCR_PROVIDER_ORDER`).
   - Your *AIA SYLLABUS.pdf* now imports both courses with no warnings:
     - **25ADC01:** 5 units with hours, 5 objectives, 10 labs, 5 COs with levels, 15 books/links/tools, L-T-P-C 2-0-2-3.
     - **25IT301:** 5 units, 5 objectives, 3-0-2-4.
   - Earlier OCR misreads are gone: Ian Goodfellow, google.com, kaggle.com, SWI-Prolog, lab 7.
   - Sarvam's **image descriptions** (it "described" the signature as a maths formula), page headers, footers and page numbers are dropped by their layout tag. HTML tables are turned into plain lines.
   - Each page shows which reader was used: "Page 1: read by OCR (Sarvam Vision) — check".
2. **07R AI fallback verified with your Groq key.** A syllabus without unit markers is structured in about 2 s. Before any text is sent to the AI, **prompt-injection screening** runs. Text that tries to instruct the AI is not sent, and the student is told why.
3. **Topic page:** **Show in தமிழ் / తెలుగు / हिन्दी** (Sarvam translation) and **Read aloud** (Sarvam Bulbul; non-English text is translated first). Verified live with Tamil, 12 s of audio.
4. **Settings › AI services** lists every capability, its model and whether it is ready. Keys are never shown.
5. **New endpoints:** `GET /ai/capabilities`, `POST /ai/translate`, `POST /ai/speak` (WAV) and `POST /ai/transcribe` (Sarvam for Indian languages, else Groq Whisper). All require sign-in and have size limits.

## 08R materials
The upload failure was fixed earlier (commit `052a47f`: an ambiguous database join). Your *Introduction to AI.pptx* passes every file check (PowerPoint, 39 slides, 2.5 MB). Upload it again in Materials.

## Files
- `backend/app/providers/sarvam.py`, `groq_services.py`, `tesseract.py`, `registry.py` (capability matrix)
- `backend/app/curriculum/ocr_chain.py` (OCR order), `extract.py` (engine and language per page), `parser.py` (hours on their own line, header detection)
- `backend/app/services/curriculum.py` (`safe_for_ai`), `backend/app/api/v1/ai.py`, `backend/scripts/check_ai_services.py`
- `frontend/src/features/ai/` (hooks, Settings › AI services), `TopicPage.tsx` (language tools), `lib/api.ts` (`apiBlob`)

## Tests
- Backend: **143 passed** (+11). Covers:
  - Sarvam: header key, Document AI polling with layout filtering, TTS, credit errors;
  - Groq: moderation, injection score, vision, terms error, HTTPS-only MCP, allowed tools;
  - the OCR fall-through and the AI endpoints;
  - the injection screen.
- Frontend: **38 passed** (+2): topic in Tamil and read aloud; AI services list.
- Playwright 6/6; typecheck, lint and build pass.
- Live: self-test 17/21; your PDF parsed fully; topic translated and spoken in the app.

## Your optional actions
- **English voice from Groq:** in the Groq console, open the Playground for `canopylabs/orpheus-v1-english` and accept the terms. It is not needed, because Sarvam already reads English, Tamil and Telugu aloud.
- **Remote MCP:** if you have an MCP server you want the AI to use, add `GROQ_MCP_SERVER_URL=https://…` to `backend/.env`.
- **Still to add later:** Gemini key (11R embeddings) and Supabase secret key (10R background jobs).

## Update 2026-11-17 (later) — upload fix, Gemini, Topic Knowledge Base plan
**"File storage is not reachable" when uploading *Introduction_to_AI.pptx*.**
- **Cause:** every storage request had a fixed **15 s** limit. Sending 2.5 MB to Supabase took **~33 s** on the current connection, so httpx raised a write timeout, which was reported as "not reachable".
- **Fix:**
  - the upload time limit now grows with the file size: about 16 KB/s assumed, minimum 60 s, maximum 30 min;
  - a timeout now says plainly that the connection is slow;
  - the real network error is logged;
  - the upload box shows *Saving to secure storage…* after the transfer to the server finishes;
  - slide decks now show "N slides".
- **Verified live:** the same file uploaded into *Artificial Intelligence and Applications* in 28 s and appears in the library.

**Gemini (key added).**
- Embeddings through Nexora's provider: `gemini-embedding-001`, 768d, English + Tamil ✅.
- New `GeminiText` client:
  - long-context generation ✅ and **native PDF reading** ✅ (it returned all 5 AIA units with hours from the flattened page as JSON);
  - falls back `gemini-3.8-flash → 3.5-flash → 2.5-flash` when a model answers 503 "high demand".
- Gemini answers are slow at busy times (30–80 s), so it is used for **background jobs**, not interactive requests.

**Supabase keys.** Publishable key (browser + backend) and **secret key** (server-only, for the 10R worker) are set; the secret key is never sent to the browser.

**Topic Knowledge Base.** Your requirement — strong content for every topic, from your materials plus open datasets — is designed in `docs/KNOWLEDGE_BASE_PLAN.md` and added as stage **13R-K**, after the RAG and assistant stages it needs. Every stage from 09R now carries an *AI-services & knowledge-base amendment* in `docs/MASTER_PLAN_01R-24R.md`, naming which provider does what.

