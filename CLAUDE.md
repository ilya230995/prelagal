# Prelegal Project

## Overview

This is a SaaS product to allow users to draft legal agreements based on templates in the templates directory.
The user can carry out AI chat in order to establish what document they want and how to fill in the fields.
The available documents are covered in the catalog.json file in the project root, included here:

@catalog.json

The target is all 11 document types via AI chat, with user authentication and document persistence. See "Implemented so far" below for what exists today: AI chat for all 11 document types, with no auth or persistence yet.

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
- **PL-5 – AI chat (Mutual NDA only):** the NDA form is replaced by a freeform AI chat. The AI asks about the document and its fields, and fills the NDA as the user answers. The live preview and the PDF download are unchanged. PL-6 generalized the documents registry, turn schema and frontend modules described here; see the PL-6 entry for the current shape.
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
  - **Streaming structured output:** the turn schema puts `reply` before `updates`. It is now `{switch_to, reply, question, updates}`; see PL-6 and Follow-up questions. `backend/app/streaming_json.py` (`JsonStringFieldStreamer`) decodes the `reply` string from the partial JSON as it arrives:
    - It handles split escapes and surrogate pairs.
    - Lone surrogates become U+FFFD.
    - If the reply can't be streamed, it is sent whole at the end.
    - The full JSON is validated once the stream ends (Markdown code fences are stripped first).
  - **NDA fields:** `backend/app/documents/mutual_nda.py` has `NdaPatch` and `NdaPartyPatch`. The field names match `NdaValues` in `frontend/lib/nda.ts`.
  - **Validation lives only in the backend.** `sanitize_patch` (`documents/base.py`) validates each key on its own and drops anything invalid, unknown or blank:
    - years outside 1–100
    - enum values that aren't allowed
    - dates that aren't real calendar dates
    - text over 2,000 characters

    One bad value therefore doesn't lose the turn, and a model that echoes `""` can't wipe a filled field. The frontend merges the patch as-is (for the NDA, `applyPatch` in `frontend/lib/documents/nda.ts`, merging parties field by field).
  - **Frontend:**
    - `frontend/lib/chat.ts`: pure logic: the protocol types, `parseNdjsonLines` and `buildChatRequest`.
    - `frontend/lib/chatClient.ts`: `streamChat`, which reads the fetch response stream. It always ends with `done` or `error`, including "connection lost". `NEXT_PUBLIC_API_BASE` lets `next dev` reach the backend; the default is same-origin.
    - `frontend/components/ChatPanel.tsx`: the chat UI, with a `role="log"` conversation and a typing indicator.
    - The hook and page components were renamed and generalized in PL-6.
  - **Brand colors:** Tailwind tokens in `frontend/app/globals.css` (`brand-yellow`, `brand-blue`, `brand-purple`, `brand-navy`, `brand-gray`). Send and Download PDF are purple, headings navy, the focus ring blue, and the accent bar and typing dots yellow.
  - **Dependencies:** `litellm` and `pydantic` are added to `backend/pyproject.toml` and `uv.lock`. The Docker image builds with them.
  - **Tests:** LLM calls are mocked by patching `app.llm.completion` with `tests/fakes.py:FakeCompletion`, so no network is used. Current test files and counts are in the PL-6 entry.
  - **Running locally without Docker:**
    1. `cd frontend && npm run build`
    2. `cd backend && uv run --env-file ../.env uvicorn app.main:app --port 8000`

    The Docker scripts pass `.env` via `--env-file`.

- **PL-6 – All document types:** the chat drafts all 11 documents: the Mutual NDA (both NDA catalog entries are one document) and the 10 other templates in `catalog.json`. The AI chooses the document from the conversation and can switch mid-chat. For a request we can't generate, it says so and suggests the closest supported document. It guides the user field by field.
  - **Manifest, the single source of truth:** `shared/documents.json` lists every document (`id`, `kind` `nda`|`generic`, `name`, `description`, `useWhen`, `template`) and, for generic documents, the two `parties` and the `fields` (`key`, `name`, `hint`, `optional`).
    - Field names are extracted from each template's placeholder spans (`<span class="(coverpage|orderform|keyterms|sow|businessterms)_link">`). Possessives are stripped, and a plural is folded into its singular when both appear. The code is `backend/app/documents/placeholders.py`.
    - Hints, field order, `useWhen`, parties and `optional` flags are hand-written. A hint starting with "Optional" must match `optional: true`.
    - After editing a template, run `cd backend && uv run python -m app.documents.placeholders --sync`. It adds stub fields (empty hints) and removes stale ones, and keeps hand-written data. `tests/test_manifest.py` fails if the manifest and the templates disagree or a hint is missing.
    - The backend loads it via `app/documents/manifest.py` (`SHARED_DIR`, which the Dockerfile sets to `/app/shared`). The frontend reads it at build time in `frontend/lib/template.ts`. The Dockerfile copies `shared/` into both stages.
  - **Backend documents (`backend/app/documents/`):**
    - `base.py`: the `DocumentSpec` ABC (`turn_model`, `document_prompt`, `extract_updates`, `export_shared`, `import_shared`), `make_turn_model`, `sanitize_patch`.
    - `mutual_nda.py`: `NdaSpec`, the PL-5 typed NDA fields.
    - `generic.py`: `GenericSpec`, one per generic document, with a flat patch model of `Text` fields built with `create_model`. Its prompt lists the fields with hints, the values so far, what is still empty and which required fields remain. Optional fields the user doesn't want are recorded as "Not applicable", matching the templates' rule that an undefined Variable means "none".
    - `prompts.py`: the shared system prompt. It holds the catalogue with use-when lines, the unsupported-document rule with worked examples, and the switching rules, with the current document's section in the middle.
    - `__init__.py`: `MANIFEST`, `REGISTRY`, `ROUTER_TURN` (used before a document is chosen) and `get_spec`.
  - **Turn schema and switching:** every turn model is `{switch_to, reply, question, updates}` (the router turn has no `updates`), and `switch_to` is an enum of document ids or null. The `question` field is described under Follow-up questions.
    - `switch_to` is declared first, so `llm.stream_structured(..., gate_field="switch_to")` yields `FirstField` as soon as it is known. `streaming_json.JsonScalarFieldReader` reads it.
    - On a switch, `chat.py` closes the first stream before any reply text is sent. It emits a `document` event and re-runs the turn once against the new document's prompt and schema. The re-run cannot switch again.
    - If a model writes `reply` before `switch_to`, the switch still happens after parsing, and both replies are kept.
  - **Carry-over:** `export_shared` and `import_shared` move values between documents.
    - Same-named generic fields carry over.
    - The two parties map by position through `@party1`/`@party2`, never by name, because `company` is a different party in the BAA and the Partnership Agreement.
    - The NDA maps `party*.company`, `governingLaw` and `jurisdiction` to `chosen_courts`.
    - The server also sets the effective date from the request's `today`: "November 16, 2026" for generic documents, ISO for the NDA.
  - **Protocol changes:**
    - `ChatRequest.document` is `str | null`: null means not chosen yet, and an unknown id returns 404.
    - New event `{"type": "document", "id", "values"}`, sent before the new document's reply. It replaces the client's document and values.
  - **Frontend:**
    - `lib/blocks.ts`: the shared `Block` and `Segment` types and text helpers. Clauses have a `depth`.
    - `lib/documents/`:
      - `types.ts`: `DocumentDef` and the `DocumentModule` interface (`initialValues`, `applyUpdates`, `buildBlocks`, `pdfFilename`).
      - `registry.ts`: `buildRegistry`.
      - `nda.ts`: the NDA adapter over `lib/nda.ts`, plus `applyPatch`.
      - `generic/`:
        - `template.ts`: parses the indented list.
        - `inline.ts`: unwraps spans and links and handles bold.
        - `blocks.ts`: numbers as `N.` headings, `N.M` clauses and `(a)`/`(i)` sub-items, matching the templates' cross-references.
        - `coverPage.ts`: an auto-generated Cover Page with one labeled key term per field and a two-party signature block. The standard terms keep their defined terms ("Customer"), and values appear only on the cover page.
        - `module.ts`: ties these together.
    - `lib/chatState.ts`: `applyEvent`, a pure reducer for the `document` and `fields` events.
    - `hooks/useDocumentChat.ts`: the renamed hook, with no document until the AI picks one.
    - `components/DocumentCreator.tsx`: the header shows the current document. Before a document is chosen, the preview shows an empty state listing what can be drafted, and the PDF button is disabled with a hint.
    - `components/DocumentPreview.tsx`: renamed from `NdaPreview`. The preview and the PDF (`lib/pdf.ts`) indent nested clauses by `depth`.
    - `app/page.tsx` passes the manifest and all templates (read at build time) to the client. The static page is about 320 KB because the templates are embedded.
  - **Tests:**
    - Backend, 114 tests: `test_manifest.py`, `test_documents.py`, `test_chat_api.py` (routing, unsupported requests, switching, carry-over, fallback, no chained switch), `test_llm.py` (gate and stream closing), `test_streaming_json.py` and `test_app.py`.
    - Frontend, 96 tests: `lib/documents/generic/generic.test.ts` runs every real template and checks for leftover markup, numbering against the templates' ids and the cover-page fields. Also `lib/documents/nda.test.ts`, `lib/chatState.test.ts`, `lib/chat.test.ts`, `lib/chatClient.test.ts` and `lib/nda.test.ts`.
    - Live checks against the real model covered routing plus filling fields in one turn, the unsupported-request offer, NDA→CSA carry-over, and a clarifying question for an ambiguous request. Each took about 1–2s per turn, and about 5s with a switch.

- **Follow-up questions:** until a document is complete, every assistant turn ends with one follow-up question for the user's next step.
  - **Schema:** every turn has a required `question` field after `reply`. `reply` acknowledges and explains; `question` asks the next thing.
  - **Server rule:** `backend/app/documents/followup.py` (`follow_up`) has the final say, using the values after this turn's updates (`DocumentSpec.apply_updates`, which merges NDA parties field by field like the client does).
    - If the document is incomplete and the model wrote no question, it falls back to `DocumentSpec.next_question`:
      - generic documents: the first empty manifest field, worded from its hint;
      - the NDA: both parties' company and signer, then governing law, then jurisdiction;
      - before a document is chosen: "Which document would you like to draft?".
    - Once the document is complete, there is no fallback. The model's own question is kept only if it wrote one: it is told to leave it empty unless the user must decide something new, such as accepting an offered document. It must never ask "anything to change?".
    - A question that the reply already ends with is not repeated. Questions are capped at 500 characters.
  - **Completeness:** a generic document is complete when every field is filled. Optional fields count once answered, and declining one records "Not applicable". Each document prompt carries a `Status: COMPLETE` / `Status: in progress` line (`DocumentSpec.status_line`).
  - **Protocol:** a new event `{"type": "question", "text"}` is sent after `fields` and before `done`. It isn't streamed, because whether it is due depends on this turn's updates. There is no `question` event on a switch's first call or after an error.
  - **Frontend:**
    - `ChatMsg.question`, `applyReplyEvent` and `toWireContent` are in `lib/chat.ts`. The history is sent to the LLM as `reply` + blank line + `question`; an over-long reply is trimmed so the question survives.
    - The greeting's "Which one do you need?" is its question.
    - `ChatPanel` renders the question as a highlighted line at the end of the bubble: navy semibold text on a yellow tint with a yellow left border, and sr-only "Next question:".
  - **Tests:**
    - Backend, 134 tests, including `tests/test_followup.py` and question cases in `test_chat_api.py` and `test_documents.py`.
    - Frontend, 101 tests, including `lib/chat.test.ts` for question events, the wire format and the greeting.

### Not yet implemented
- Sign-up / sign-in endpoints and UI (only the `users` table exists).
- Document persistence. Chat and field state are in memory and lost on refresh.
- The `/api/chat` endpoint has no auth or rate limiting yet.
