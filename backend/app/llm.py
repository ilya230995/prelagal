"""Document-agnostic LLM access: LiteLLM via OpenRouter, preferring Cerebras for inference.

``stream_structured`` makes one streamed Structured Outputs call. While the JSON streams, it yields
the decoded text of one string field (the user-facing reply) as ``TextDelta`` events; once the
stream ends it validates the whole object and yields ``Parsed``.
"""

import logging
import os
import re
from collections.abc import Iterator
from dataclasses import dataclass
from typing import Generic, TypeVar

from litellm import completion
from pydantic import BaseModel, ValidationError

from .streaming_json import JsonStringFieldStreamer

log = logging.getLogger(__name__)

# LiteLLM needs the "openrouter/" prefix to route the model through OpenRouter. gpt-oss-120b is the
# model Cerebras serves on OpenRouter (it doesn't serve Gemma). Requests are pinned to Cerebras
# (no fallback to other providers) and only routed to an endpoint that supports every parameter we
# send, so the JSON schema in response_format is enforced.
MODEL = "openrouter/openai/gpt-oss-120b"
EXTRA_BODY = {"provider": {"order": ["cerebras"], "allow_fallbacks": False, "require_parameters": True}}
TIMEOUT_SECONDS = 60

T = TypeVar("T", bound=BaseModel)


class LlmError(Exception):
    """A failure safe to report to the user; details are logged, never exposed."""


@dataclass
class TextDelta:
    text: str


@dataclass
class Parsed(Generic[T]):
    value: T


_FENCE = re.compile(r"^\s*```(?:json)?\s*|\s*```\s*$")


def _strip_fences(text: str) -> str:
    return _FENCE.sub("", text)


def stream_structured(
    messages: list[dict[str, str]], response_model: type[T], stream_field: str = "reply"
) -> Iterator[TextDelta | Parsed[T]]:
    if not os.environ.get("OPENROUTER_API_KEY"):
        log.error("OPENROUTER_API_KEY is not set")
        raise LlmError("The assistant is not configured.")

    streamer = JsonStringFieldStreamer(stream_field)
    buffer: list[str] = []
    try:
        response = completion(
            model=MODEL,
            messages=messages,
            response_format=response_model,
            reasoning_effort="low",
            extra_body=EXTRA_BODY,
            stream=True,
            timeout=TIMEOUT_SECONDS,
        )
        for chunk in response:
            if not chunk.choices:
                continue
            content = chunk.choices[0].delta.content  # reasoning tokens arrive elsewhere; ignore them
            if not content:
                continue
            buffer.append(content)
            text = streamer.feed(content)
            if text:
                yield TextDelta(text)
    except Exception as e:
        log.exception("LLM call failed")
        raise LlmError("The assistant is unavailable right now. Please try again.") from e

    raw = "".join(buffer)
    try:
        value = response_model.model_validate_json(_strip_fences(raw))
    except ValidationError as e:
        log.warning("LLM returned invalid structured output (%d chars): %s", len(raw), e)
        raise LlmError("The assistant returned an unexpected response. Please try again.") from e

    if not streamer.found:
        # The model didn't put the field where we could stream it; deliver it in one piece.
        text = getattr(value, stream_field, "")
        if text:
            yield TextDelta(text)
    yield Parsed(value)
