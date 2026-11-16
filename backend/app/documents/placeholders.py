"""Extract the fill-in fields (Common Paper "Variables") from a template, and keep the manifest in sync.

Templates mark each Variable with a span such as ``<span class="orderform_link">Customer’s</span>``.
The field name is the span text without a possessive; a plural form ("Subscription Periods") is
folded into its singular when both appear in the same template. Always choosing the singular keeps
names (and so keys) identical across templates, which is what carry-over between documents uses.

    cd backend && uv run python -m app.documents.placeholders --sync

adds stub entries (empty hint) for new fields to ``shared/documents.json`` and drops removed ones,
preserving hand-written hints, field order and flags. ``tests/test_manifest.py`` fails if the
manifest and the templates disagree, or if a hint is missing.
"""

import argparse
import json
import re
from pathlib import Path

PLACEHOLDER = re.compile(r'<span class="(?:coverpage|orderform|keyterms|sow|businessterms)_link"[^>]*>(.*?)</span>')
_POSSESSIVE = re.compile(r"['’]s?$")


def base_name(raw: str) -> str:
    """'Customer’s' -> 'Customer'; plural folding needs the whole template (see field_names)."""
    return _POSSESSIVE.sub("", raw.strip()).strip()


def fold_plural(name: str, names: set[str]) -> str:
    """'Subscription Periods' -> 'Subscription Period' when the singular is also one of ``names``."""
    return name[:-1] if name.endswith("s") and name[:-1] in names else name


def field_names(markdown: str) -> list[str]:
    """Distinct field names in order of first appearance."""
    names = [base_name(m.group(1)) for m in PLACEHOLDER.finditer(markdown)]
    present = set(names)
    out: list[str] = []
    for n in names:
        n = fold_plural(n, present)
        if n not in out:
            out.append(n)
    return out


def field_key(name: str) -> str:
    """Stable identifier used on the wire and in values: 'Non-Renewal Notice Date' -> 'non_renewal_notice_date'."""
    return re.sub(r"\W+", "_", name.lower()).strip("_")


# --- manifest sync -----------------------------------------------------------------------------

REPO = Path(__file__).resolve().parents[3]


def sync(manifest_path: Path, repo: Path = REPO) -> list[str]:
    """Bring each generic document's fields in line with its template. Returns a change log."""
    manifest = json.loads(manifest_path.read_text())
    log: list[str] = []
    for doc in manifest["documents"]:
        if doc["kind"] != "generic":
            continue
        names = field_names((repo / doc["template"]).read_text())
        existing = {f["name"]: f for f in doc["fields"]}
        kept = [f for f in doc["fields"] if f["name"] in names]
        for removed in existing.keys() - set(names):
            log.append(f"{doc['id']}: removed {removed!r}")
        for name in names:
            if name not in existing:
                kept.append({"key": field_key(name), "name": name, "hint": "", "optional": False})
                log.append(f"{doc['id']}: added {name!r} (needs a hint)")
        doc["fields"] = kept
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
    return log


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--sync", action="store_true", help="update shared/documents.json from the templates")
    args = parser.parse_args()
    if args.sync:
        print("\n".join(sync(REPO / "shared" / "documents.json")) or "manifest already in sync")
    else:
        parser.print_help()
