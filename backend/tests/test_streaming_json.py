import json

import pytest

from app.streaming_json import JsonScalarFieldReader, JsonStringFieldStreamer

REPLY = 'Hi "there"\nback\\slash é 😀 done'
DOC = json.dumps({"reply": REPLY, "updates": {"purpose": "x"}})


def stream(doc: str, size: int, field: str = "reply") -> tuple[str, JsonStringFieldStreamer]:
    s = JsonStringFieldStreamer(field)
    out = "".join(s.feed(doc[i : i + size]) for i in range(0, len(doc), size))
    return out, s


@pytest.mark.parametrize("size", [1, 2, 3, 7, 1000])
def test_decodes_reply_across_any_chunking(size):
    out, s = stream(DOC, size)
    assert out == REPLY
    assert s.done and s.found


@pytest.mark.parametrize("size", [1, 5])
def test_ascii_escaped_unicode_and_surrogate_pairs(size):
    doc = json.dumps({"reply": REPLY, "updates": {}}, ensure_ascii=True)  # é -> é, 😀 -> 😀
    assert "\\ud83d\\ude00" in doc
    assert stream(doc, size)[0] == REPLY


@pytest.mark.parametrize("doc", ['{"reply": "a\\ud83dxyz"}', '{"reply": "a\\udc00xyz"}', '{"reply": "a\\ud83d"}'])
def test_lone_surrogates_become_replacement_char(doc):
    out, s = stream(doc, 1)
    assert out == "a�" + ("xyz" if "xyz" in doc else "")
    out.encode("utf-8")  # must be encodable for the HTTP response
    assert s.done


def test_raw_control_characters_are_tolerated():
    assert stream('{"reply": "line1\nline2"}', 3)[0] == "line1\nline2"


def test_skips_code_fence_and_whitespace():
    assert stream(f"```json\n{DOC}\n```", 4)[0] == REPLY
    assert stream('{ "reply" :\n "spaced" }', 2)[0] == "spaced"


def test_reply_after_other_keys():
    doc = json.dumps({"updates": {"purpose": 'say "reply": "no"', "n": 3}, "reply": "late"})
    assert stream(doc, 3)[0] == "late"


def test_string_value_equal_to_field_name_is_not_a_key():
    out, s = stream(json.dumps({"other": "reply", "x": 1}), 2)
    assert out == "" and not s.found


def test_missing_field_streams_nothing():
    out, s = stream(json.dumps({"updates": {}}), 3)
    assert out == "" and not s.found and not s.done


def test_unterminated_value_streams_partial_text():
    out, s = stream('{"reply": "partial te', 4)
    assert out == "partial te"
    assert s.found and not s.done


def test_malformed_escape_stops_streaming():
    assert stream('{"reply": "ok \\x bad"}', 1)[0] == "ok "


def test_ignores_input_after_value_closes():
    s = JsonStringFieldStreamer("reply")
    assert s.feed('{"reply": "a"') == "a"
    assert s.feed(', "reply": "b"}') == ""


@pytest.mark.parametrize(
    "doc, expected",
    [
        ('{"switch_to": null, "reply": "x"}', None),
        ('{"switch_to": "pilot-agreement", "reply": "x"}', "pilot-agreement"),
        ('{ "switch_to" :\n "a\\"b", "reply": "x"}', 'a"b'),
    ],
)
@pytest.mark.parametrize("size", [1, 4, 1000])
def test_scalar_reader_reports_value_once_complete(doc, expected, size):
    r = JsonScalarFieldReader("switch_to")
    fired = [r.feed(doc[i : i + size]) for i in range(0, len(doc), size)]
    assert fired.count(True) == 1
    assert r.done and r.value == expected


def test_scalar_reader_waits_for_the_whole_value():
    r = JsonScalarFieldReader("switch_to")
    assert not r.feed('{"switch_to": "pilot-agr')
    assert not r.done
    assert r.feed('eement", ')
    assert r.value == "pilot-agreement"


def test_scalar_reader_absent_field():
    r = JsonScalarFieldReader("switch_to")
    assert not r.feed('{"reply": "hi", "updates": {}}')
    assert not r.done
