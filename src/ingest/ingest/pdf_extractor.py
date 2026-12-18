"""PDF to anchored text blocks. Knows nothing about what the text means."""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass
from pathlib import Path

from pypdf import PdfReader

MIN_LETTERS_PER_PAGE = 40
MAX_PDF_BYTES = 20 * 1024 * 1024
_LIST_MARKER = re.compile(r"^(\d{1,2}\.|[○•●▪*-])\s+")
_ZERO_WIDTH = re.compile("[\u200b\u200c\u200d\ufeff]")


class UnreadablePdfError(Exception):
    """The PDF has no trustworthy text, so a human has to read it."""


@dataclass(frozen=True)
class TextBlock:
    """A paragraph or list item. `marker` is its printed list marker, such as "3."."""

    page: int
    anchor: str
    marker: str | None
    lines: tuple[str, ...]

    @property
    def text(self) -> str:
        return " ".join(self.lines)


@dataclass(frozen=True)
class SourceDocument:
    file: str
    url: str
    sha256: str
    page_count: int
    blocks: tuple[TextBlock, ...]

    def block(self, anchor: str) -> TextBlock | None:
        return next((block for block in self.blocks if block.anchor == anchor), None)


def clean(text: str) -> str:
    """Collapse layout whitespace and drop zero-width characters; change nothing else."""
    return " ".join(_ZERO_WIDTH.sub("", text).split())


def split_blocks(page_number: int, page_text: str) -> list[TextBlock]:
    """Blank lines end a block and a list marker starts one. Anchors follow reading order."""
    groups: list[tuple[str | None, list[str]]] = []
    start_new = True
    for raw_line in page_text.splitlines():
        line = clean(raw_line)
        if not line:
            start_new = True
            continue
        marker = _LIST_MARKER.match(line)
        if marker:
            groups.append((marker.group(1), [line[marker.end() :]]))
        elif start_new:
            groups.append((None, [line]))
        else:
            groups[-1][1].append(line)
        start_new = False
    return [
        TextBlock(page_number, f"p{page_number}-b{index:02d}", marker_text, tuple(lines))
        for index, (marker_text, lines) in enumerate(groups, start=1)
    ]


def extract_document(path: Path, url: str) -> SourceDocument:
    """Read a PDF. One unreadable page rejects the file: a partial notice would mislead."""
    try:
        if path.stat().st_size > MAX_PDF_BYTES:
            raise UnreadablePdfError(f"{path.name}: larger than {MAX_PDF_BYTES} bytes")
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
    except OSError as error:
        raise UnreadablePdfError(f"{path.name}: cannot be opened ({error.strerror})") from error

    try:
        reader = PdfReader(path)
        pages = [page.extract_text(extraction_mode="layout") for page in reader.pages]
    except Exception as error:  # pypdf raises many unrelated types on malformed input
        raise UnreadablePdfError(f"{path.name}: {type(error).__name__}: {error}") from error

    if not pages:
        raise UnreadablePdfError(f"{path.name}: has no pages")
    blocks: list[TextBlock] = []
    for number, text in enumerate(pages, start=1):
        if sum(character.isalpha() for character in text) < MIN_LETTERS_PER_PAGE:
            raise UnreadablePdfError(f"{path.name}: page {number} has no usable text (scanned?)")
        blocks.extend(split_blocks(number, text))
    return SourceDocument(path.name, url, digest, len(pages), tuple(blocks))
