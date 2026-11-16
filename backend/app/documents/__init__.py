"""Registry of documents the AI chat can draft, built from the manifest (shared/documents.json)."""

from .base import DocumentSpec, doc_id_type, make_turn_model
from .generic import GenericSpec
from .manifest import load_manifest
from .mutual_nda import NdaSpec

__all__ = ["MANIFEST", "REGISTRY", "ROUTER_TURN", "DocumentSpec", "get_spec"]

MANIFEST = load_manifest()
_DOC_IDS = doc_id_type([d.id for d in MANIFEST.documents])

REGISTRY: dict[str, DocumentSpec] = {
    d.id: (NdaSpec if d.kind == "nda" else GenericSpec)(d, _DOC_IDS) for d in MANIFEST.documents
}

# Turn model while no document is chosen yet: only choose a document and reply.
ROUTER_TURN = make_turn_model("RouterTurn", _DOC_IDS, None)


def get_spec(document_id: str) -> DocumentSpec | None:
    return REGISTRY.get(document_id)
