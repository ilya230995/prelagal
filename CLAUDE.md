# Prelegal Project

## Overview

This is a SaaS product to allow users to draft legal agreements based on templates in the templates directory.
The user can carry out AI chat in order to establish what document they want and how to fill in the fields.
The available documents are covered in the catalog.json file in the project root, included here:

@catalog.json

The current implementation supports all 11 document types via AI chat with full user authentication and document persistence.

## Development process

When instructed to build a feature:
1. Use your Atlassian tools to read the feature instructions from Jira
2. Develop the feature - do not skip any step from the feature-dev 7 step process
3. Thoroughly test the feature with unit tests and integration tests and fix any issues
4. Submit a PR using your github tools

## AI design

When writing code to make calls to LLMs, use your Cerebras skill to use LiteLLM via OpenRouter to the `google/gemma-4-31b-it:free` model with Cerebras as the inference provider. You should use Structured Outputs so that you can interpret the results and populate fields in the legal document.

There is an OPENROUTER_API_KEY in the .env file in the project root.

## Technical design

The entire project should be packaged into a Docker container.  
The backend should be in backend/ and be a uv project, using FastAPI.  
The frontend should be in frontend/  
The database should use SQLLite and be created from scratch each time the Docker container is brought up, allowing for a users table with sign up and sign in.  
Consider statically building the frontend and serving it via FastAPI, if that will work.  
There should be scripts in scripts/ for:  
```bash
# Mac
scripts/start-mac.sh    # Start
scripts/stop-mac.sh     # Stop

# Linux
scripts/start-linux.sh
scripts/stop-linux.sh

# Windows
scripts/start-windows.ps1
scripts/stop-windows.ps1
```
Backend available at http://localhost:8000

## Color Scheme
- Accent Yellow: `#ecad0a`
- Blue Primary: `#209dd7`
- Purple Secondary: `#753991` (submit buttons)
- Dark Navy: `#032147` (headings)
- Gray Text: `#888888`

## Implemented so far

- **PL-3 – Mutual NDA creator:** Next.js app in `frontend/` (form, live preview, PDF download via jsPDF) using `templates/Mutual-NDA.md`. Logic in `frontend/lib/nda.ts`, tested with vitest (`npm test`).
- **PL-4 – V1 foundation (no new product features):**
  - Frontend is a static Next.js export (`output: "export"` in `frontend/next.config.ts`, built to `frontend/out`). `cacheComponents` and `partialPrefetching` are removed because they are incompatible with export mode.
  - `backend/` is a uv + FastAPI project (`backend/app/main.py`). It exposes `GET /api/health` and serves `frontend/out` at `/`. Dependencies are locked in `backend/uv.lock`.
  - SQLite DB (`backend/app/db.py`) is deleted and recreated on every startup (`DATABASE_PATH`, default `/tmp/prelegal.db`). Only the `users` table exists (id, email, password_hash, created_at).
  - Multi-stage `Dockerfile` (node build, then python + uv, started with `uv run --no-sync`). Run `docker build`/`run` via the scripts; they need `.env` in the project root.
  - `scripts/start.sh` / `stop.sh` hold the logic; `start-mac.sh`, `start-linux.sh`, `stop-mac.sh`, `stop-linux.sh` wrap them; `start-windows.ps1` / `stop-windows.ps1` are separate (the Windows scripts are untested).
  - Backend tests: `cd backend && uv run pytest`.
  - App runs at http://localhost:8000.

### Not yet implemented
- Sign-up / sign-in endpoints and UI (only the `users` table exists).
- AI chat, the other 10 document types, and document persistence (the current UI only supports the Mutual NDA).
