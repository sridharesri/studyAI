# StudyAI — Free-Only Study Workspace

StudyAI is a full-stack study platform designed around a strict **zero-unexpected-billing** policy. Every core workflow runs on free-tier services or 100% locally on your own machine.

## Post-Submission Document Learning Workflow
When you upload a **PDF, DOCX, or TXT** document:
1. **Local Extraction & Deduplication**: Pages and section headings are extracted locally (`pdfjs-dist` / `mammoth` or PyMuPDF + `python-docx`), cleaned, split into overlapping chunks, and hashed (SHA-256) to prevent duplicate uploads.
2. **Vector & Hybrid RAG Indexing**: Chunk embeddings are generated locally (256-dim n-gram vector index or Gemini/Ollama embeddings) and stored per authenticated user in `data/vectors/<uid>.json`.
3. **Automatic Flashcards & Practice Questions**: When a free AI provider (`GROQ_API_KEY`, `GEMINI_API_KEY`, or local Ollama) is configured, StudyAI generates 10–20 difficulty-tagged flashcards (`Easy`/`Medium`/`Hard` + page/section citation) and blind practice questions. If no external key is set yet, StudyAI honestly reports the provider status with a 1-click **Retry AI steps** button.
4. **Interactive 5-Tab Document Workspace**:
   - **Ask Your Document**: Persistent multi-turn RAG Q&A citing exact page numbers, sections, and retrieved excerpts. Uses free AI synthesis when configured or honest **Local Extractive** verbatim passage matching when offline—never fabricating unsupported facts (`"The uploaded document does not provide enough information to answer this question."`).
   - **Flashcards**: Flip animation, shuffle, difficulty/status filtering, search, inline edit/delete, correct/incorrect/unreviewed counters, and SM-2 spaced repetition.
   - **Practice Questions**: Configurable MCQ, True/False, Short Answer, and Descriptive quizzes with **server-side blind grading** (`POST /api/quizzes/:quizId/submit`), weak-topic detection, and page revision links.
   - **Document Sources**: Searchable page/section passages, AI summaries, browser `SpeechSynthesis` TTS, and `jsPDF` export.
   - **Learning Progress**: Per-document flashcard mastery, quiz attempt history, and weak topics.

## Feature Availability & Transparency

| Category | Features | Notes |
| --- | --- | --- |
| **Fully Functional Locally (No API Key Needed)** | PDF/DOCX/TXT extraction, section/page chunking, local vector embeddings, hybrid BM25 + Cosine RAG passage retrieval, SM-2 spaced repetition, manual flashcards, adaptive study scheduling, Chart.js analytics, reminders, `SpeechSynthesis` TTS, `jsPDF` export, JSON backup/restore, Local JSON Auth & Storage | Works completely offline on your machine. |
| **Requires Free API Key (or Local Ollama)** | AI Summaries, AI Flashcard Generation, AI Quiz Generation, Generative RAG Synthesis | Uses `GROQ_API_KEY` or `GEMINI_API_KEY` stored strictly in backend `.env`, or local open-source Ollama (`127.0.0.1:11434`). |
| **Subject to Free-Tier Limits** | Groq (30 RPM), Gemini Free (15 RPM), Firebase Firestore (50k reads / 40k writes per day on free tier) | StudyAI never auto-upgrades or silently switches to paid models. |
| **Optional Cloud Deployment** | Firebase Authentication & Firestore cross-device sync | Skip anytime by selecting **Local JSON Offline** mode on Sign In / Sign Up. |

## Security Safeguards
- **Authenticated APIs & Isolation**: `/api/documents/*`, `/api/ai/*`, and `/api/quizzes/*` verify Bearer session tokens or Firebase RS256 ID tokens (`server/authMiddleware.ts`). All workspaces, vectors, and server quiz answer keys are isolated by `ownerId`.
- **Blind Assessment Keys**: Quiz correct answers and explanations remain server-side until `POST /api/quizzes/:quizId/submit`.
- **Prompt Injection Defense**: Extracted document text is sanitized (`server/security.ts`) and wrapped in `<document_passage>` untrusted-data delimiters before LLM calls.
- **Hardened Firestore Rules**: `firestore.rules` enforces verified ownership, schema bounds, immutable logs, and `npx eslint firestore.rules` auditing.

## Quick Commands
- `npm install` — install Node dependencies
- `npm run dev` — start full-stack server on `http://localhost:3000`
- `npm test` — run Vitest unit, API integration, and Firestore security rules tests
- `npm run lint` — TypeScript type check (`tsc --noEmit`)
- `npm run build` — build production frontend bundle
- `npx eslint firestore.rules` — audit Firestore security rules

See `WINDOWS_SETUP.md` for step-by-step local Windows deployment instructions (Node.js, Python Flask + PyMuPDF, and Ollama).
