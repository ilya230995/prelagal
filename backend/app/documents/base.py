"""The interface every document type implements, plus helpers shared by all of them."""

import types
import typing
from abc import ABC, abstractmethod
from datetime import date
from typing import Any, Literal

from pydantic import BaseModel, Field, ValidationError, create_model, field_validator

from .manifest import DocumentDef

# Keys in the shared-values map that carry the two signing parties' names between documents whose
# party fields are named differently (e.g. Mutual NDA "party1.company" -> CSA "provider").
PARTY_KEYS = ("@party1", "@party2")


class DocumentSpec(ABC):
    """What the chat needs to know about one document type."""

    # Structured Outputs model for one turn: ``switch_to`` first (so the server can see a document
    # switch before any reply streams), then ``reply``, ``question``, ``updates``. Set by subclasses.
    turn_model: type[BaseModel]

    def __init__(self, doc: DocumentDef):
        self.doc = doc
        self.id = doc.id
        self.name = doc.name

    @abstractmethod
    def document_prompt(self, values: dict[str, Any]) -> str:
        """System-prompt section describing this document's fields and the values collected so far."""

    def extract_updates(self, turn: BaseModel) -> dict[str, Any]:
        """Validated field changes from a parsed turn (only keys that are set)."""
        return turn.updates.model_dump(exclude_none=True)

    def apply_updates(self, values: dict[str, Any], updates: dict[str, Any]) -> dict[str, Any]:
        """The values after this turn's ``extract_updates`` are applied (as the client does)."""
        return {**values, **updates}

    @abstractmethod
    def next_question(self, values: dict[str, Any]) -> str | None:
        """A question asking for the next missing required detail, or None when the document is complete."""

    def status_line(self, values: dict[str, Any]) -> str:
        """Tells the model whether the document is already complete (then "question" is ignored)."""
        if self.next_question(values) is None:
            return (
                'Status: COMPLETE. Set "question" to "" unless the user must decide something new '
                "(e.g. whether to use a different document you're offering); never ask whether they "
                "want to change anything."
            )
        return 'Status: in progress. End this turn with a follow-up question in "question".'

    @abstractmethod
    def export_shared(self, values: dict[str, Any]) -> dict[str, str]:
        """Values to offer another document on a switch: field keys plus PARTY_KEYS."""

    @abstractmethod
    def import_shared(self, shared: dict[str, str], today: date) -> dict[str, Any]:
        """Starting values for this document: defaults (e.g. the effective date is ``today``, the
        user's local date) overlaid with another document's ``export_shared``."""


def doc_id_type(ids: list[str]) -> Any:
    """``Literal["csa", "dpa", ...]`` built at runtime from the manifest."""
    return Literal[tuple(ids)]


QUESTION_DESCRIPTION = (
    "One short follow-up question about what is still missing. "
    "Empty string only when the document is complete or switch_to is set."
)


def make_turn_model(name: str, doc_ids: Any, patch_model: type[BaseModel] | None) -> type[BaseModel]:
    """A turn model with fields in streaming order: switch_to, reply, question, then (optionally) updates.

    Invalid individual updates are dropped (see ``sanitize_patch``) instead of failing the turn.
    """
    fields: dict[str, Any] = {
        "switch_to": (doc_ids | None, ...),
        "reply": (str, ...),
        "question": (str, Field(..., description=QUESTION_DESCRIPTION)),
    }
    validators = {}
    if patch_model is not None:
        fields["updates"] = (patch_model, ...)

        def _clean(cls, v: Any) -> dict[str, Any]:
            return sanitize_patch(patch_model, v)

        validators["_drop_invalid_updates"] = field_validator("updates", mode="before")(_clean)
    return create_model(name, __validators__=validators, **fields)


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


def nonblank_str(x: Any) -> str | None:
    return x.strip() if isinstance(x, str) and x.strip() else None
