import json
from pathlib import Path

import pytest

from app.documents.manifest import load_manifest
from app.documents.placeholders import PLACEHOLDER, base_name, field_key, field_names, fold_plural, sync

REPO = Path(__file__).resolve().parents[2]
MANIFEST = load_manifest()
GENERIC = [d for d in MANIFEST.documents if d.kind == "generic"]


def test_every_catalog_template_is_covered_once():
    catalog = {c["filename"] for c in json.loads((REPO / "catalog.json").read_text())}
    templates = {d.template for d in MANIFEST.documents}
    # Both Mutual NDA catalog entries (cover page + standard terms) are one document.
    assert templates | {"templates/Mutual-NDA-coverpage.md"} == catalog
    assert len({d.id for d in MANIFEST.documents}) == len(MANIFEST.documents) == 11
    assert [d.id for d in MANIFEST.documents if d.kind == "nda"] == ["mutual-nda"]


@pytest.mark.parametrize("doc", GENERIC, ids=lambda d: d.id)
def test_fields_match_template_placeholders(doc):
    names = field_names((REPO / doc.template).read_text())
    assert sorted(f.name for f in doc.fields) == sorted(names)
    for f in doc.fields:
        assert f.key == field_key(f.name)
        assert f.hint.strip(), f"{doc.id}.{f.key} needs a hint"
        assert f.hint.startswith("Optional") == f.optional, f"{doc.id}.{f.key}: hint and optional flag disagree"
    assert len(doc.parties) == 2 and set(doc.parties) <= {f.key for f in doc.fields}
    assert [f.key for f in doc.fields][:2] == list(doc.parties)  # parties are asked first


@pytest.mark.parametrize("doc", GENERIC, ids=lambda d: d.id)
def test_every_placeholder_maps_to_a_field(doc):
    md = (REPO / doc.template).read_text()
    names = {f.name for f in doc.fields}
    for m in PLACEHOLDER.finditer(md):
        assert fold_plural(base_name(m.group(1)), names) in names, m.group(0)


def test_sync_is_a_no_op_on_the_committed_manifest(tmp_path):
    path = tmp_path / "documents.json"
    original = (REPO / "shared" / "documents.json").read_text()
    path.write_text(original)
    assert sync(path, REPO) == []
    assert path.read_text() == original


def test_sync_adds_and_removes_fields(tmp_path):
    (tmp_path / "templates").mkdir()
    (tmp_path / "templates" / "X.md").write_text('<span class="orderform_link">Customer’s</span> <span class="keyterms_link">New Thing</span>')
    path = tmp_path / "documents.json"
    doc = {"id": "x", "kind": "generic", "name": "X", "description": "", "useWhen": "", "template": "templates/X.md",
           "parties": [], "fields": [{"key": "customer", "name": "Customer", "hint": "kept", "optional": False},
                                     {"key": "gone", "name": "Gone", "hint": "h", "optional": False}]}
    path.write_text(json.dumps({"documents": [doc]}))
    log = sync(path, tmp_path)
    fields = json.loads(path.read_text())["documents"][0]["fields"]
    assert fields == [{"key": "customer", "name": "Customer", "hint": "kept", "optional": False},
                      {"key": "new_thing", "name": "New Thing", "hint": "", "optional": False}]
    assert len(log) == 2


@pytest.mark.parametrize(
    "md, expected",
    [
        ('<span class="coverpage_link">Provider\'s</span> <span class="coverpage_link">Provider’s</span>', ["Provider"]),
        ('<span class="orderform_link">Subscription Periods</span> <span class="orderform_link">Subscription Period</span>',
         ["Subscription Period"]),
        ('<span class="keyterms_link">Limitations</span>', ["Limitations"]),  # plural-only stays
        ('<span class="coverpage_link" id="5.5.a">Customer</span> <span class="sow_link">Fees</span>', ["Customer", "Fees"]),
        ('<span class="header_3" id="1.1">Not a field</span> <span id="2"></span>', []),
    ],
)
def test_field_names(md, expected):
    assert field_names(md) == expected


def test_field_key():
    assert field_key("Non-Renewal Notice Date") == "non_renewal_notice_date"
    assert field_key("Special Category Data Restrictions or Safeguards") == "special_category_data_restrictions_or_safeguards"
