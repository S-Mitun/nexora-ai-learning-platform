# API Integrations — Nexora

| Provider | Used for | Env vars | Free tier / notes | Fallback |
|---|---|---|---|---|
| **Supabase** (nexora-dev) | Auth, Postgres, Storage, Realtime | `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` (worker) | free project | — |
| **Groq** | chat, notes, questions, summaries, syllabus parsing | `GROQ_API_KEY`, `GROQ_MODEL`, `GROQ_FAST_MODEL` | free tier with rate limits; model ids validated via `GET /openai/v1/models` | Ollama (`OLLAMA_MODEL`) |
| **Google Gemini** | multilingual embeddings | `GEMINI_API_KEY`, `GEMINI_EMBEDDING_MODEL`, `EMBEDDING_DIM` | free tier; model id validated via models list | `intfloat/multilingual-e5-small` (local) |
| **Sarvam AI** | Tamil/Telugu OCR (document intelligence), translation, transliteration, optional speech | `SARVAM_API_KEY` | free credits on sign-up | Tesseract (eng+tam+tel), no translation |
| **Hugging Face Hub** | datasets & local models | `HF_TOKEN` (only for gated) | public datasets need no token | — |
| **Kaggle** | optional datasets | `KAGGLE_USERNAME`, `KAGGLE_KEY` | only if a needed dataset is Kaggle-only | — |
| **Ollama** (local) | offline LLM fallback | `OLLAMA_BASE_URL`, `OLLAMA_MODEL` | local install | extractive answers |

## Where to get keys (the user creates them; Claude never types secrets)
| Key | Console | Stage needed |
|---|---|---|
| Supabase secret key | Supabase dashboard → Project Settings → API Keys → Secret keys | 10R (worker) |
| Groq | console.groq.com → API Keys | 07R (syllabus parsing), 13R |
| Gemini | aistudio.google.com → Get API key | 11R |
| Sarvam | dashboard.sarvam.ai → API keys | 09R |

Paste each into `backend/.env` (git-ignored). Until a key exists, the fallback provider is used
and `/api/v1/system/providers` shows which provider is active.

## Data-sharing notes
Text sent to Groq/Gemini/Sarvam leaves the machine. Users are told which provider processes their
content (Settings → Privacy). OCR is only sent to Sarvam for scanned pages / images or Indic
scripts where local extraction is insufficient.

## Cost controls
Per-user daily AI budget, embedding cache by content hash, batch embedding, `provider_usage`
accounting, model choice per task (fast model for routing/condensing, large model for answers).
