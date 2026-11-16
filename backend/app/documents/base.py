"""What the chat needs to know about one document type."""

import types
import typing
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from pydantic import BaseModel, ValidationError


@dataclass(frozen=True)
class DocumentSpec:
    id: str
    # Structured Outputs model for one assistant turn; must have ``reply: str`` (declared first,
    # so it streams first) and ``updates`` (a patch of fields, all optional).
    turn_model: type[BaseModel]
    # (current field values, today's ISO date) -> system prompt
    build_system_prompt: Callable[[dict[str, Any], str], str]


def _nested_model(annotation: Any) -> type[BaseModel] | None:
    """Return the BaseModel inside an annotation such as ``PartyPatch | None``."""
    is_union = typing.get_origin(annotation) in (typing.Union, types.UnionType)
    candidates = typing.get_args(annotation) if is_union else (annotation,)
    for c in candidates:
        if isinstance(c, type) and issubclass(c, BaseModel):
            return c
    return None


def sanitize_patch(model: type[BaseModel], raw: Any) -> dict[str, Any]:
    """Keep only the keys of ``raw`` that are individually valid for ``model``.

    One bad value from the LLM (say ``termYears: 500``) shouldn't throw away the rest of the
    turn, so each key is validated on its own and invalid or unknown keys are dropped. Nested
    models are sanitized key by key as well.
    """
    if not isinstance(raw, dict):
        return {}
    clean: dict[str, Any] = {}
    for key, value in raw.items():
        field = model.model_fields.get(key)
        if field is None or value is None:
            continue
        nested = _nested_model(field.annotation)
        if nested is not None:
            sub = sanitize_patch(nested, value)
            if sub:
                clean[key] = sub
            continue
        try:
            validated = model.model_validate({key: value})
        except ValidationError:
            continue
        clean[key] = getattr(validated, key)  # normalized (e.g. whitespace stripped)
    return clean
