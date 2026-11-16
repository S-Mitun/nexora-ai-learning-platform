# Development Roadmap — 01R to 24R

| Phase | Stages | Outcome |
|---|---|---|
| A — Recovery & core infrastructure | 01R–04R | audited baseline, locked architecture, real Supabase identity, multi-context academic model |
| B — Experience & resources | 05R–08R | design system + shell, real Home, curriculum hierarchy, secure material library |
| C — Document intelligence, NLP & RAG | 09R–12R | multimodal extraction, durable ingestion + relevance guard, versioned vectors, evaluated hybrid RAG |
| D — Conversational AI & study content | 13R–16R | cited multi-document assistant, notes studio, assessment engine, FSRS revision |
| E — Interactive, visual & multilingual | 17R–20R | lab framework, visual studio, mind maps & comparisons, EN/TA/TE everywhere |
| F — Intelligence, security & release | 21R–24R | analytics & mastery, recommendations, hardening, end-to-end validation & release engineering |

Each stage follows the protocol in `CLAUDE.md` and is tracked in `MASTER_PROMPT_TRACKER.md`.
Detailed per-stage deliverables: the approved plan, summarised in each `docs/reports/NNR-*.md`.

## Datasets & models schedule
| Stage | Asset | Source | Purpose |
|---|---|---|---|
| 09R | Docling layout models, spaCy `en_core_web_sm` | Hugging Face / pip | extraction, NLP |
| 11R | `intfloat/multilingual-e5-small` | Hugging Face | local embedding fallback |
| 11R–12R | SciQ (on disk), IndicQA (ta, te), SQuAD v2 dev | Hugging Face | retrieval + abstention evaluation |
| 12R | `BAAI/bge-reranker-v2-m3` (optional) | Hugging Face | reranking |
| 18R | MNIST subset | Hugging Face | CNN visualiser model |
| 20R | FLORES-200 devtest (ta, te) | Hugging Face | translation quality |
| 21R | ASSISTments 2009-10 (on disk) | Hugging Face mirror | knowledge-tracing model |
