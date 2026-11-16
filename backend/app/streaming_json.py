"""Incrementally extract one string field from a JSON object as it streams in.

The LLM streams a JSON object such as ``{"reply": "Hi...", "updates": {...}}``. To show the reply
while it is still being generated, we find ``"reply": "`` in the buffered text and decode the
string value that follows, holding back any escape sequence that hasn't fully arrived yet.

The first occurrence of the key wins. That's sufficient for our schema: the field is declared
first and no other field shares its name, and an escaped ``\\"reply\\"`` inside another string
can't match because the quotes around the key must be unescaped.
"""

import json
import re

_SURROGATE = re.compile("[\ud800-\udfff]")


def _complete_prefix(raw: str) -> str:
    """Cut a trailing escape sequence that is still incomplete (``\\``, ``\\u12``), or a trailing
    high surrogate whose low half may arrive in the next chunk."""
    i = 0
    while i < len(raw):
        if raw[i] != "\\":
            i += 1
            continue
        if i + 1 == len(raw):
            return raw[:i]
        if raw[i + 1] != "u":
            i += 2
            continue
        hex_digits = raw[i + 2 : i + 6]
        if len(hex_digits) < 4:
            return raw[:i]
        if hex_digits[:2].lower() in ("d8", "d9", "da", "db") and len(raw) < i + 12:
            return raw[:i]  # wait until the possible "\uDCxx" low half has fully arrived
        i += 6
    return raw


def _decode(raw: str) -> str | None:
    try:
        text = json.loads(f'"{raw}"', strict=False)  # strict=False: tolerate raw newlines/tabs
    except ValueError:
        return None
    # A lone surrogate can't be encoded as UTF-8 on the way out; replace it.
    return _SURROGATE.sub("�", text)


_MISSING = object()


class JsonScalarFieldReader:
    """Read one string-or-null field (e.g. ``"switch_to": null``) as soon as its value is complete."""

    def __init__(self, field: str):
        self._pattern = re.compile(rf'"{re.escape(field)}"\s*:\s*(null|"(?:[^"\\]|\\.)*")')
        self._buf = ""
        self.value: object = _MISSING

    @property
    def done(self) -> bool:
        return self.value is not _MISSING

    def feed(self, chunk: str) -> bool:
        """Returns True once, when the value becomes available (see ``value``)."""
        if self.done:
            return False
        self._buf += chunk
        m = self._pattern.search(self._buf)
        if not m:
            return False
        try:
            self.value = json.loads(m.group(1))
        except ValueError:
            self.value = None
        return True


class JsonStringFieldStreamer:
    """Feed raw JSON chunks; get back newly decoded text of the target field's string value."""

    def __init__(self, field: str):
        self._key = re.compile(rf'"{re.escape(field)}"\s*:\s*"')
        self._buf = ""
        self._start: int | None = None  # index where the value's text begins
        self._end: int | None = None  # index of the value's closing quote
        self._scan = 0  # how far we've looked for the closing quote
        self._escaped = False
        self._emitted = 0  # decoded characters already returned

    @property
    def found(self) -> bool:
        return self._start is not None

    @property
    def done(self) -> bool:
        return self._end is not None

    def feed(self, chunk: str) -> str:
        if self.done:
            return ""
        self._buf += chunk
        if self._start is None:
            m = self._key.search(self._buf)
            if not m:
                return ""
            self._start = self._scan = m.end()

        for i in range(self._scan, len(self._buf)):
            c = self._buf[i]
            if self._escaped:
                self._escaped = False
            elif c == "\\":
                self._escaped = True
            elif c == '"':
                self._end = i
                break
        self._scan = len(self._buf) if self._end is None else self._end

        raw = self._buf[self._start : self._end]
        text = _decode(raw if self.done else _complete_prefix(raw))
        if text is None:  # malformed escape: stop streaming, final validation will decide
            return ""
        new, self._emitted = text[self._emitted :], len(text)
        return new
