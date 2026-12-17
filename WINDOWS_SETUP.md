# Local Windows Deployment Guide — StudyAI (Free-Only)

This guide explains how to run StudyAI locally on Windows 10/11 with **zero paid subscriptions or hosting**.

## 1. Prerequisites (Free & Open-Source)
1. **Node.js 20+** (LTS): Download from https://nodejs.org/
2. **Python 3.11+** (optional, for the Flask + PyMuPDF + python-docx backend & Pytest suite): Download from https://www.python.org/downloads/ (check **"Add Python to PATH"** during installation).
3. *(Optional, 100% Offline AI)* **Ollama for Windows**: Download from https://ollama.com/download and pull a local open-source model:
   ```powershell
   ollama pull llama3.2
   ollama serve
   ```

## 2. Configure Environment Variables (Backend Only)
1. Copy `.env.example` to `.env`:
   ```powershell
   Copy-Item .env.example .env
   ```
2. Open `.env` in Notepad or VS Code and add whichever free key you want to use (leave others blank):
   - **Groq Free Tier** (no credit card required): create a free key at https://console.groq.com/keys and set `GROQ_API_KEY=...`
   - **Google Gemini Free Tier** (optional alternative): set `GEMINI_API_KEY=...`
   - **Local Ollama** (zero keys): set `AI_PRIMARY_PROVIDER=ollama`, `OLLAMA_BASE_URL=http://127.0.0.1:11434`, `OLLAMA_MODEL=llama3.2`

> **Zero Unexpected Billing Guarantee**: StudyAI never stores API keys in browser code, never calls paid OpenAI endpoints, and never auto-upgrades if a free-tier rate limit is reached.

## 3. Run the Full-Stack App (Node + Vite)
```powershell
npm install
npm run dev
```
Open `http://localhost:3000` in your browser.
- To run completely offline without Firebase, select **Local JSON Offline** on the Sign In screen—your account, extracted documents, flashcard reviews, quiz attempts, and RAG chat history are saved locally in `data/studyai-local.json`, and local vector embeddings are stored per user in `data/vectors/<uid>.json`.
- Even without a Groq or Gemini API key, **Ask Your Document** answers questions using local hybrid BM25 + vector extractive passage retrieval with exact page citations. Add `GROQ_API_KEY`, `GEMINI_API_KEY`, or local Ollama for full generative summaries, auto-flashcards, and quizzes.

## 4. Run the Python Flask + PyMuPDF + python-docx Backend (Optional Companion)
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python app.py
```
The Flask API runs on `http://127.0.0.1:5000` with PyMuPDF (`fitz`) and `python-docx`.

## 5. Run Automated Tests
- **Frontend, Backend & Security Rules Tests (Vitest)**:
  ```powershell
  npm test
  npx eslint firestore.rules
  ```
- **Python Extraction & Flask API Tests (Pytest)**:
  ```powershell
  cd backend
  pytest -v
  ```
