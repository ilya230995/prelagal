"""The document manifest (``shared/documents.json``): one source of truth for which documents exist
and which fields each generic document has. The frontend reads the same file at build time."""

import json
import os
from functools import cache
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

SHARED_DIR = Path(os.environ.get("SHARED_DIR", Path(__file__).resolve().parents[3] / "shared"))


class _Model(BaseModel):
    model_config = ConfigDict(frozen=True, populate_by_name=True)


class FieldDef(_Model):
    key: str  # wire/value identifier, e.g. "general_cap_amount"
    name: str  # the template's defined term, e.g. "General Cap Amount"
    hint: str
    optional: bool = False


class DocumentDef(_Model):
    id: str
    kind: Literal["nda", "generic"]
    name: str
    description: str
    use_when: str = Field(alias="useWhen")
    template: str
    parties: tuple[str, ...] = ()  # field keys of the two signing parties (generic only)
    fields: tuple[FieldDef, ...] = ()


class Manifest(_Model):
    documents: tuple[DocumentDef, ...]


@cache
def load_manifest(path: Path | None = None) -> Manifest:
    return Manifest.model_validate(json.loads((path or SHARED_DIR / "documents.json").read_text()))
