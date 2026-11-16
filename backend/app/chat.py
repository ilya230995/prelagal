"""POST /api/chat: one AI chat turn, streamed back as newline-delimited JSON (NDJSON).

The server is stateless: the client sends the whole conversation, the current document (or null
before one is chosen) and its field values on every turn. Events, one JSON object per line:

    {"type": "delta", "text": "..."}                    0..n  pieces of the assistant's reply
    {"type": "document", "id": "...", "values": {...}}  0..1  switched document + carried-over values
    {"type": "fields", "updates": {...}}                0..1  validated changes for the current document
    {"type": "question", "text": "..."}                 0..1  follow-up question (none once complete)
    {"type": "done"}                                    last line on success
    {"type": "error", "message": "..."}                 last line on failure (replaces "done")

Document switches: every turn schema starts with ``switch_to``. When the model sets it, the first
call is stopped before any reply streams and the turn is re-run once against the new document's
prompt and schema, after a ``document`` event that replaces the client's document and values.

Follow-up questions: the ``question`` event comes after ``fields`` because whether one is due
depends on this turn's updates (see documents/followup.py).
"""

import json
import logging
from collections.abc import Iterator
from contextlib import closing
from datetime import date
from typing import Any, Literal

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, field_validator

from . import llm
from .documents import MANIFEST, ROUTER_TURN, DocumentSpec, get_spec
from .documents.followup import follow_up
from .documents.prompts import build_messages

log = logging.getLogger(__name__)

router = APIRouter(prefix="/api")

MAX_MESSAGES = 40
MAX_MESSAGE_CHARS = 4000
MAX_VALUES_CHARS = 20_000


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=MAX_MESSAGE_CHARS)


class ChatRequest(BaseModel):
    document: str | None  # a documents.REGISTRY id, or null before a document is chosen
    messages: list[ChatMessage] = Field(min_length=1, max_length=MAX_MESSAGES)
    values: dict[str, Any] = Field(default_factory=dict)  # current field values; prompt context only
    today: date  # the user's local date; the server clock may be in another timezone

    @field_validator("messages")
    @classmethod
    def _last_is_user(cls, v: list[ChatMessage]) -> list[ChatMessage]:
        if v[-1].role != "user":
            raise ValueError("the last message must be from the user")
        return v

    @field_validator("values")
    @classmethod
    def _values_size(cls, v: dict[str, Any]) -> dict[str, Any]:
        if len(json.dumps(v, ensure_ascii=False)) > MAX_VALUES_CHARS:
            raise ValueError("values are too large")
        return v


def _line(event: dict[str, Any]) -> str:
    return json.dumps(event, ensure_ascii=False) + "\n"


def _switch_target(value: object, current: DocumentSpec | None) -> DocumentSpec | None:
    target = get_spec(value) if isinstance(value, str) else None
    return target if target is not None and target is not current else None


def _run_turn(
    spec: DocumentSpec | None, values: dict[str, Any], req: ChatRequest, *, allow_switch: bool, just_switched: bool
) -> Iterator[dict[str, Any] | DocumentSpec]:
    """One LLM call. Yields event dicts, or a DocumentSpec to switch to (and then stops)."""
    history = [m.model_dump() for m in req.messages]
    messages = build_messages(MANIFEST, spec, values, history, req.today.isoformat(), just_switched=just_switched)
    turn_model = spec.turn_model if spec is not None else ROUTER_TURN
    stream = llm.stream_structured(messages, turn_model, gate_field="switch_to" if allow_switch else None)
    try:
        for event in stream:
            if isinstance(event, llm.FirstField):
                if target := _switch_target(event.value, spec):
                    yield target  # stop before the (discarded) reply streams
                    return
            elif isinstance(event, llm.TextDelta):
                yield {"type": "delta", "text": event.text}
            else:
                turn = event.value
                # Fallback: the model streamed its reply before switch_to; switch now anyway.
                if allow_switch and (target := _switch_target(turn.switch_to, spec)):
                    yield target
                    return
                updates = spec.extract_updates(turn) if spec is not None else {}
                if updates:
                    yield {"type": "fields", "updates": updates}
                if question := follow_up(spec, values, updates, turn.question, turn.reply):
                    yield {"type": "question", "text": question}
    finally:
        stream.close()  # stops the upstream LLM stream if we returned early


def _events(spec: DocumentSpec | None, req: ChatRequest) -> Iterator[str]:
    values = req.values
    try:
        allow_switch, just_switched, streamed = True, False, False
        while True:
            switched_to = None
            with closing(_run_turn(spec, values, req, allow_switch=allow_switch, just_switched=just_switched)) as turn:
                for item in turn:
                    if isinstance(item, DocumentSpec):
                        switched_to = item
                        break
                    if item["type"] == "delta":
                        streamed = True
                    yield _line(item)
            if switched_to is None:
                break
            # Carry matching values over, tell the client, and re-run the turn once for the new document.
            shared = spec.export_shared(values) if spec is not None else {}
            values = switched_to.import_shared(shared, req.today)
            yield _line({"type": "document", "id": switched_to.id, "values": values})
            if streamed:
                yield _line({"type": "delta", "text": "\n\n"})
            spec, allow_switch, just_switched = switched_to, False, True
        yield _line({"type": "done"})
    except llm.LlmError as e:
        yield _line({"type": "error", "message": str(e)})
    except Exception:
        # Once streaming has started the status code is sent; report failures in-band.
        log.exception("chat stream failed")
        yield _line({"type": "error", "message": "Something went wrong. Please try again."})


@router.post("/chat")
def chat(req: ChatRequest) -> StreamingResponse:
    spec = None
    if req.document is not None:
        spec = get_spec(req.document)
        if spec is None:
            raise HTTPException(status_code=404, detail="Unknown document")
    return StreamingResponse(
        _events(spec, req),
        media_type="application/x-ndjson",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
