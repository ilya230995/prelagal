"""Field value types shared by all documents."""

from typing import Annotated

from pydantic import StringConstraints

MAX_TEXT = 2000

# Blank strings are rejected (and so dropped by sanitize_patch): a model that echoes "" for a field
# it didn't change must not wipe a value the user already gave.
Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_TEXT)]
