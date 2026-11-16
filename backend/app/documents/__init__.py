"""Registry of documents the AI chat can draft."""

from . import mutual_nda
from .base import DocumentSpec

__all__ = ["REGISTRY", "DocumentSpec", "get_spec"]

REGISTRY: dict[str, DocumentSpec] = {spec.id: spec for spec in (mutual_nda.SPEC,)}


def get_spec(document_id: str) -> DocumentSpec | None:
    return REGISTRY.get(document_id)
