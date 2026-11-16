"""POST /api/chat: one AI chat turn, streamed back as newline-delimited JSON (NDJSON).

The server is stateless: the client sends the whole conversation plus the current field values on
every turn. Events, one JSON object per line:

    {"type": "delta", "text": "..."}          0..n  pieces of the assistant's reply
    {"type": "fields", "updates": {...}}       0..1  validated field changes (only non-null keys)
    {"type": "done"}                           last line on success
    {"type": "error", "message": "..."}        last line on failure (replaces "done")
"""

import json
import logging
from collections.abc import Iterator
from datetime import date
from typing import Any, Literal

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, field_validator

from . import llm
from .documents import DocumentSpec, get_spec

log = logging.getLogger(__name__)

router = APIRouter(prefix="/api")

MAX_MESSAGES = 40
MAX_MESSAGE_CHARS = 4000
MAX_VALUES_CHARS = 20_000


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=MAX_MESSAGE_CHARS)


class ChatRequest(BaseModel):
    document: str  # a documents.REGISTRY id, e.g. "mutual-nda"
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


def _events(spec: DocumentSpec, req: ChatRequest) -> Iterator[str]:
    system = spec.build_system_prompt(req.values, req.today.isoformat())
    messages = [{"role": "system", "content": system}] + [m.model_dump() for m in req.messages]
    try:
        for event in llm.stream_structured(messages, spec.turn_model):
            if isinstance(event, llm.TextDelta):
                yield _line({"type": "delta", "text": event.text})
            else:
                updates = event.value.updates.model_dump(exclude_none=True)
                if updates:
                    yield _line({"type": "fields", "updates": updates})
        yield _line({"type": "done"})
    except llm.LlmError as e:
        yield _line({"type": "error", "message": str(e)})
    except Exception:
        # Once streaming has started the status code is sent; report failures in-band.
        log.exception("chat stream failed")
        yield _line({"type": "error", "message": "Something went wrong. Please try again."})


@router.post("/chat")
def chat(req: ChatRequest) -> StreamingResponse:
    spec = get_spec(req.document)
    if spec is None:
        raise HTTPException(status_code=404, detail="Unknown document")
    return StreamingResponse(
        _events(spec, req),
        media_type="application/x-ndjson",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
