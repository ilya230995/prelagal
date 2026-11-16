# Prelegal Project

## Overview

This is a SaaS product to allow users to draft legal agreements based on templates in the templates directory.
The user can carry out AI chat in order to establish what document they want and how to fill in the fields.
The available documents are covered in the catalog.json file in the project root, included here:

@catalog.json

The target is all 11 document types via AI chat, with user authentication and document persistence. See "Implemented so far" below for what exists today: AI chat for the Mutual NDA only, with no auth or persistence yet.

## Development process

When instructed to build a feature:
1. Use your Atlassian tools to read the feature instructions from Jira
2. Develop the feature - do not skip any step from the feature-dev 7 step process
3. Thoroughly test the feature with unit tests and integration tests and fix any issues
4. Submit a PR using your github tools

## AI design

When writing code to make calls to LLMs, use your Cerebras skill to use LiteLLM via OpenRouter to the `openai/gpt-oss-120b` model with Cerebras as the inference provider (pinned, no fallback). PL-5 replaced the original `google/gemma-4-31b-it:free`: Cerebras doesn't serve any Gemma 4 model on OpenRouter, and the `:free` variant is only served by a rate-limited Google AI Studio pool. You should use Structured Outputs so that you can interpret the results and populate fields in the legal document.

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

- **PL-3 – Mutual NDA creator:** Next.js app in `frontend/` (live preview, PDF download via jsPDF) using `templates/Mutual-NDA.md`. The document model and rendering are in `frontend/lib/nda.ts` (`NdaValues` and `buildDocument`), tested with vitest (`npm test`). The original form was replaced by the AI chat in PL-5.
- **PL-4 – V1 foundation (no new product features):**
  - Frontend is a static Next.js export (`output: "export"` in `frontend/next.config.ts`, built to `frontend/out`). `cacheComponents` and `partialPrefetching` are removed because they are incompatible with export mode.
  - `backend/` is a uv + FastAPI project (`backend/app/main.py`). It exposes `GET /api/health` and serves `frontend/out` at `/`. Dependencies are locked in `backend/uv.lock`.
  - SQLite DB (`backend/app/db.py`) is deleted and recreated on every startup (`DATABASE_PATH`, default `/tmp/prelegal.db`). Only the `users` table exists (id, email, password_hash, created_at).
  - Multi-stage `Dockerfile` (node build, then python + uv, started with `uv run --no-sync`). Run `docker build`/`run` via the scripts; they need `.env` in the project root.
  - `scripts/start.sh` / `stop.sh` hold the logic; `start-mac.sh`, `start-linux.sh`, `stop-mac.sh`, `stop-linux.sh` wrap them; `start-windows.ps1` / `stop-windows.ps1` are separate (the Windows scripts are untested).
  - Backend tests: `cd backend && uv run pytest`.
  - App runs at http://localhost:8000.
- **PL-5 – AI chat (Mutual NDA only):** the NDA form is replaced by a freeform AI chat. The AI asks about the document and its fields, and fills the NDA as the user answers. The live preview and the PDF download are unchanged.
  - **User experience:**
    - The left column is the chat: a static greeting, then user and assistant bubbles. Replies stream in. Enter sends and Shift+Enter adds a new line.
    - A Download PDF button sits under the chat. The right column is the live preview.
    - If a turn fails before any reply arrives, the user's message is put back in the input box for a retry.
    - State is in memory only, so a refresh starts over.
  - **API:** `POST /api/chat` is in `backend/app/chat.py`, as an `APIRouter` included in `main.py` before the static mount.
    - It is stateless. The client sends `{document, messages, values, today}` each turn, where `today` is the user's local date.
    - It returns `application/x-ndjson`, one JSON event per line:
      - `delta` (`{text}`): pieces of the reply.
      - `fields` (`{updates}`): validated field changes, only the keys that are set.
      - `done`, or `error` (`{message}`).
    - Request validation returns 422: at most 40 messages, each 4,000 characters or fewer; the last message must be from the user; `values` is capped at 20,000 characters. An unknown document returns 404.
    - Failures after streaming starts are sent as an `error` event, with a generic message. Details are only logged.
  - **LLM:** `backend/app/llm.py` (`stream_structured`) makes one streamed Structured Outputs call: `response_format=<pydantic model>`, `stream=True`, `reasoning_effort="low"`, 60s timeout.
    - The model string is `openrouter/openai/gpt-oss-120b`. LiteLLM needs the `openrouter/` prefix, and the bare model name fails.
    - The provider settings `{"order": ["cerebras"], "allow_fallbacks": false, "require_parameters": true}` pin requests to Cerebras and enforce the JSON schema. If Cerebras is down, the user gets a friendly error, not a fallback provider.
    - A turn takes about 1s in a live test. `.claude/skills/cerebras/SKILL.md` has the same settings.
    - Errors surface as `LlmError` with safe messages. A missing `OPENROUTER_API_KEY` is reported, not crashed on.
  - **Streaming structured output:** the turn schema is `{reply, updates}`, with `reply` declared first. `backend/app/streaming_json.py` (`JsonStringFieldStreamer`) decodes the `reply` string from the partial JSON as it arrives:
    - It handles split escapes and surrogate pairs.
    - Lone surrogates become U+FFFD.
    - If the reply can't be streamed, it is sent whole at the end.
    - The full JSON is validated once the stream ends (Markdown code fences are stripped first).
  - **Documents registry:** `backend/app/documents/` (`REGISTRY`, `get_spec`) holds one `DocumentSpec` per document: id, turn model and system-prompt builder.
    - `mutual_nda.py` has `NdaPatch`, `NdaPartyPatch`, `NdaTurn` and the prompt (field guide, current values, today's date, ask 1–2 things at a time, never invent facts).
    - The field names match `NdaValues` in `frontend/lib/nda.ts`.
    - To add a document type, add a module there and register it.
  - **Validation lives only in the backend.** `sanitize_patch` (`documents/base.py`) validates each key on its own and drops anything invalid, unknown or blank:
    - years outside 1–100
    - enum values that aren't allowed
    - dates that aren't real calendar dates
    - text over 2,000 characters

    One bad value therefore doesn't lose the turn, and a model that echoes `""` can't wipe a filled field. The frontend merges the patch as-is with `applyPatch` (parties are merged field by field).
  - **Frontend:**
    - `frontend/lib/chat.ts`: pure logic. It holds the protocol types, `parseNdjsonLines`, `buildChatRequest`, `applyPatch`, `GREETING` and `DOCUMENT_ID`.
    - `frontend/lib/chatClient.ts`: `streamChat`, which reads the fetch response stream. It always ends with `done` or `error`, including "connection lost". `NEXT_PUBLIC_API_BASE` lets `next dev` reach the backend; the default is same-origin.
    - `frontend/hooks/useNdaChat.ts`: messages, values, `isStreaming`, error and `send`. It aborts on unmount and defaults the effective date to today.
    - `frontend/components/ChatPanel.tsx`: the chat UI, with a `role="log"` conversation and a typing indicator.
    - `frontend/components/NdaCreator.tsx`: layout only.
  - **Brand colors:** Tailwind tokens in `frontend/app/globals.css` (`brand-yellow`, `brand-blue`, `brand-purple`, `brand-navy`, `brand-gray`). Send and Download PDF are purple, headings navy, the focus ring blue, and the accent bar and typing dots yellow.
  - **Dependencies:** `litellm` and `pydantic` are added to `backend/pyproject.toml` and `uv.lock`. The Docker image builds with them.
  - **Tests:**
    - Backend, 54 tests, `cd backend && uv run pytest`:
      - `test_streaming_json.py`
      - `test_llm.py`
      - `test_mutual_nda_doc.py`
      - `test_chat_api.py`

      LLM calls are mocked by patching `app.llm.completion` with `tests/fakes.py:FakeCompletion`, so no network is used.
    - Frontend, 34 tests, `cd frontend && npm test`:
      - `lib/chat.test.ts`
      - `lib/chatClient.test.ts`
      - `lib/nda.test.ts`
  - **Running locally without Docker:**
    1. `cd frontend && npm run build`
    2. `cd backend && uv run --env-file ../.env uvicorn app.main:app --port 8000`

    The Docker scripts pass `.env` via `--env-file`.

### Not yet implemented
- Sign-up / sign-in endpoints and UI (only the `users` table exists).
- The other 10 document types. Each needs a `backend/app/documents/` module, plus frontend support: generalizing `buildDocument`, `template.ts` and the hard-coded `DOCUMENT_ID` and `GREETING`, and choosing the document type in chat.
- Document persistence. Chat and field state are in memory and lost on refresh.
- The `/api/chat` endpoint has no auth or rate limiting yet.
