# NEXORA — Project Overview
**Document ID:** DOC-PROJ-001  
**Status:** Approved  
**Milestone:** 02

---

## 1. Vision & Purpose
Nexora is an AI-powered personalized learning and knowledge workspace. Traditional educational software either provides static content (such as pre-written textbook notes) or connects students to generic AI chatbots that lack grounding in the student's actual curriculum, leading to hallucinations and disconnected explanations.

Nexora solves this by placing the student's uploaded materials at the center of the application:
1. **Student Materials Grounding:** Every note, explanation, practice question, and AI interaction is derived directly from the student's uploaded textbooks, lecture slides, syllabus, and handwritten notes.
2. **Context-Aware Workspaces:** Academic activities operate within a defined academic context: Level, Board, and Subject.
3. **No Fake Functionality:** Nexora features real data persistence, real document processing, and real API integrations.

---

## 2. Core Pillars

### Pillar 1: Uploaded Knowledge as First-Class Citizen
The application does not treat textbooks as flat text files. It parses document structure (chapters, sections, tables, equations, and slide numbers) and indexes them into high-dimensional vector spaces for precise semantic retrieval.

### Pillar 2: Academic Context Isolation
A student preparing for Grade 12 CBSE Physics has entirely different terminology and syllabi requirements than an Undergraduate Computer Science student. Nexora partitions workspaces by the composite key:
$$\text{Workspace} = \langle\text{User UUID}, \text{Academic Level}, \text{Board / University}, \text{Subject}\rangle$$
Switching contexts dynamically reconfigures the workspace without destroying historical records.

### Pillar 3: Grounded AI Tutor & Citation Protocol
The Nexora AI Tutor answers questions using retrieved excerpts from the student's materials. Every factual assertion includes interactive citations pointing to the exact document and page number. If a question cannot be answered from the uploaded materials, the AI explicitly states that the materials lack sufficient context.

### Pillar 4: Permanent Light-Blue Visual Identity
Nexora features an accessible, tranquil visual design (#F3F8FF background with white content surfaces and mild blue accents), providing optimal readability for sustained study sessions.

