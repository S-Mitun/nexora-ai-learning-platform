# Topic Knowledge Base & Inference Engine — design (2026-11-17)

> **Status:** the core was **built as stage 08R-K** (topic articles, material page text, topic Q&A), on your request. This document stays the target design: 09R–20R upgrade the same articles (better extraction, automatic links, embeddings and RAG, notes/practice/revision from articles, concept graph, reviewed translations). Where this plan says "13R-K", read "08R-K + upgrades".

**Goal (your requirement):** every syllabus topic, in every subject and at every level, gets **strong, understandable content of its own**:
- built from **your uploaded materials** first, at the exact pages;
- completed with **default content from open-source datasets**;
- correctly mapped by unit and topic;
- viewable and downloadable (PDF / Markdown);
- available in English, Tamil and Telugu.

This is built **after** the stages it depends on. Materials must first be read (09R), mapped (10R), embedded (11R) and searchable (12R), and the AI answer engine must exist (13R). It therefore ships as its own stage, **13R-K**, right after 13R. Until then the topic page already shows the deterministic layer built in 08R: subtopics, linked materials, outcomes and labs with reasons, books, sequence, and export.

## 0. Four levels (core)
Every article exists as **Easy** (beginner), **Moderate** (course level), **Difficult** (technical depth, Gemini) and **Advanced** (expert/research — Gemini deeper thinking, two halves in parallel + arXiv papers). The tutor answers at the chosen level. Later hubs (notes, quizzes, revision, labs, visuals, maps, pathways) follow the same four levels — see the core rules in `MASTER_PLAN_01R-24R.md`.

## 1. What a topic gets (the "topic dossier")
| Section | Source (always labelled) |
|---|---|
| Overview in plain words (2–3 sentences) | your materials → open sources |
| Key concepts and definitions | your materials (cited pages) → open sources |
| Detailed explanation, step by step | your materials → open sources; level-adapted (school / UG / PG) |
| Worked example / algorithm trace | materials, or generated and marked *AI-worked example* |
| Formulas, complexity, tables | materials (cited) |
| Diagram (sanitised Mermaid, rendered, never executed) | generated from the explanation, marked as such |
| Common mistakes and misconceptions | open sources + AI, marked |
| Real-world applications | open sources |
| Where it is in your materials (book · page, slides) | mapping (10R), verified first |
| Related outcomes, labs, prerequisites, next topics | syllabus (08R) + concept graph (19R) |
| Check yourself: 3–5 questions | generated (15R engine), with answers and source |
| Further reading | your textbooks / references, then open sources (licence shown) |

Every claim carries a citation: **[M]** your material (title · page), **[O]** an open dataset (name · licence · link), or **[AI]** general knowledge, which the student sees as *not from your materials*. Nothing uncited is presented as fact from your books.

## 2. Open-source default content (licences checked; attribution shown on the page)
| Dataset | Licence | Use |
|---|---|---|
| Wikipedia (en, ta, te — Hugging Face `wikimedia/wikipedia`) | CC BY-SA 4.0 | default explanations, incl. native Tamil/Telugu |
| Wikibooks (computing, maths, science) | CC BY-SA | textbook-style explanations and examples |
| OpenStax textbooks (physics, chemistry, biology, maths, statistics, Python) | CC BY 4.0 (per book) | school / UG explanations, worked examples |
| Wikidata | CC0 | concept identity, prerequisite and part-of relations (19R graph) |
| ConceptNet 5 | CC BY-SA 4.0 | related-concept relations |
| arXiv metadata (abstracts) | CC0 | advanced / PG further reading |
| SciQ (already on disk) | CC BY-NC 3.0 | practice questions (non-commercial use only) |
| MIT OpenCourseWare | CC BY-NC-SA | reading links only (non-commercial), not copied into answers |

Not bundled: NCERT, university and publisher books (copyright). They are used only when **you** upload them, and stay private to you.

The open corpus lives in a **shared, read-only knowledge space** (public read, written only by the 10R worker with the secret key), separate from each user's private materials. It is limited to the topics present in users' syllabi, so only the relevant articles are stored, never whole dumps.

## 3. Inference engine — how topics get mapped and filled
1. **Read (09R).**
   - PDF text layer; OCR chain *Sarvam Vision → Tesseract → RapidOCR*.
   - Gemini whole-PDF reading for outlines and figures.
   - Groq vision for diagrams.
   - Sarvam language ID.
   - Prompt-guard screening of extracted text, with the injection flag stored.
2. **Map (10R)**, per material, to the syllabus topics:
   1. **Candidates:** outline headings and keyphrases ↔ topic titles (lexical) plus Gemini embeddings (semantic).
   2. **Verify:** Groq `gpt-oss-120b`, strict JSON schema: "does pages X–Y teach topic T? quote the evidence".
   3. **Calibrate** on the committed evaluation set. Decision: likely / needs review / unmapped. Wrong syllabus version → warn only.
   4. Suggestions arrive in the review queue. Students confirm; nothing is silently assigned.
3. **Index (11R).**
   - Parent/child chunks inherit topic ids and page ranges.
   - Embedding space chosen by evaluation: gemini-embedding-001 vs gemini-embedding-2 vs multilingual-e5, on en/ta/te.
   - The open corpus is embedded in the same space.
4. **Retrieve (12R).**
   - Hybrid pgroonga + pgvector search, then RRF, then rerank, then an evidence gate.
   - Scope order: verified pages of this topic → topic suggestions → subject materials → open corpus.
   - Contamination tests: wrong subject, wrong curriculum.
5. **Generate the dossier (13R-K).**
   - Groq `gpt-oss-120b` with structured output per section. Gemini `gemini-3.x-flash` handles long-context merges in background jobs.
   - Every sentence is bound to retrieved evidence.
   - **Faithfulness check:** Groq reasoning tests each claim against its cited passage; failed claims are removed or marked.
   - **Safety:** `gpt-oss-safeguard-20b` moderation.
   - **Languages:** Sarvam translation into ta/te with a glossary lock for technical terms; Bulbul read-aloud.
   - **Caching:** per (topic, syllabus version, material-set hash, language, level). Regenerated when a material version or mapping changes.
6. **Learn from use (15R–22R).** Practice results, revision and topic status feed mastery, which drives which dossier sections are emphasised and the "Why this?" recommendations.

## 4. Data model (added in 11R–13R-K)
- `knowledge_sources` — material version or open-dataset document, licence, url, language.
- `knowledge_chunks` (11R) — text, page/slide range, topic ids, embedding space, language.
- `topic_evidence` — topic ↔ chunk, score, method (mapped / retrieved / open), verified flag.
- `topic_dossiers` — topic, syllabus version, language, level, sections JSON with citations, models used, status (draft / reviewed), `inputs_hash`, generated_at.
- `concept_nodes`, `concept_edges` (19R) — prerequisite / part-of / related, each with evidence ids.

All rows are owner-scoped by RLS, except the shared open-corpus tables, which are public-read and service-write.

## 5. Which AI service does what (verified live 2026-11-17)
| Job | Primary | Fallback |
|---|---|---|
| OCR of scans / flattened pages | Sarvam Vision (doc-ai) | Tesseract eng+tam+tel → RapidOCR |
| Whole-PDF outline, figures | Gemini (native PDF) | Groq vision `qwen/qwen3.8-27b` |
| Language detection | Sarvam text-lid | — |
| Embeddings | Gemini `gemini-embedding-001` (768d) | multilingual-e5-small (local) |
| Mapping verification, dossier writing, answers | Groq `openai/gpt-oss-120b` | Gemini flash → Ollama (local) |
| Long-context merges (background) | Gemini flash family with model fallback | Groq |
| Safety: injection / moderation | Groq prompt-guard-2-86m / gpt-oss-safeguard-20b | deterministic rules |
| Translation, transliteration | Sarvam | — |
| Read-aloud / voice input | Sarvam Bulbul / Saaras | Groq Whisper (STT) |
| Research mode (labelled general knowledge) | Groq built-in browser_search | — |
| Background jobs, open-corpus writes | Supabase **secret key** (worker only, never the browser) | — |

## 6. Quality bar (acceptance for 13R-K)
- Every topic of an imported syllabus has a dossier, or an honest "not enough sources yet" note with what to upload.
- At least 90% of dossier claims pass the faithfulness check on the evaluation set. 0 uncited "from your materials" claims.
- Tamil/Telugu dossiers are reviewed with the glossary and spot-checked: chrF on FLORES-200 for translation quality.
- Students can download any dossier as PDF/Markdown, and every source is linked.
