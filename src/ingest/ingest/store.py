"""Draft files on disk. Every path that could destroy human work refuses instead.

The repository will be public, so <noticeId>.json quotes only the facts that go to the API. The
other quotes are replaced by their SHA-256 and kept in local/, which git ignores. Loading puts
them back from there or from the PDF, so the rest of the code always sees the full record.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import tempfile
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from ingest.contract import TOPICS
from ingest.models import NoticeDraft
from ingest.parser import NoticeExtractor, split_sentences
from ingest.pdf_extractor import SourceDocument, UnreadablePdfError, extract_document
from ingest.validator import DraftInvalidError, Issue, check_against_source, errors, parse_draft

# A draft may be saved without these, but it cannot be submitted or published.
LEFT_TO_REVIEWER = frozenset({"missing_issue_date", "missing_issuer"})


class DraftProtectedError(Exception):
    """Writing would replace work that is already in the draft file."""


@dataclass(frozen=True)
class Store:
    """`data_dir` holds <noticeId>.json, circulars/, local/ and import_failures.json."""

    data_dir: Path

    @property
    def failures_path(self) -> Path:
        return self.data_dir / "import_failures.json"

    def draft_path(self, notice_id: str) -> Path:
        if not re.fullmatch(r"[A-Za-z0-9]+", notice_id):
            message = f"{notice_id!r} must be letters and digits only"
            raise DraftInvalidError([Issue("invalid_notice_id", "noticeId", message)])
        return self.data_dir / f"{notice_id}.json"

    def notice_ids(self) -> list[str]:
        return sorted(p.stem for p in self.data_dir.glob("*.json") if p != self.failures_path)

    def load(self, notice_id: str) -> NoticeDraft:
        path = self.draft_path(notice_id)
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as error:
            raise DraftInvalidError([Issue("invalid_json", path.name, str(error))]) from error
        self._restore_quotes(notice_id, raw)
        draft = parse_draft(raw)
        if draft.noticeId != notice_id:
            message = f"file contains notice {draft.noticeId}"
            raise DraftInvalidError([Issue("wrong_notice", path.name, message)])
        return draft

    def save(self, draft: NoticeDraft) -> None:
        raw = draft.model_dump(mode="json")
        withheld = [fact for fact in raw["facts"] if fact["topic"] not in TOPICS]
        quotes = {fact["factId"]: fact["evidence"] for fact in withheld}
        for fact in withheld:
            fact["evidenceSha256"] = _sha256(fact["evidence"])
            fact["evidence"] = None
        self.quotes_path(draft.noticeId).parent.mkdir(exist_ok=True)
        _write_json(self.quotes_path(draft.noticeId), quotes)
        _write_json(self.draft_path(draft.noticeId), raw)

    def quotes_path(self, notice_id: str) -> Path:
        return self.data_dir / "local" / f"{notice_id}.quotes.json"

    def _restore_quotes(self, notice_id: str, raw: Any) -> None:
        """Put back quotes stored as a hash. Only the exact sentence is accepted."""
        facts = raw.get("facts") if isinstance(raw, dict) else None
        withheld = [
            fact
            for fact in (facts if isinstance(facts, list) else [])
            if isinstance(fact, dict) and fact.get("evidence") is None and "evidenceSha256" in fact
        ]
        if not withheld:
            return
        candidates = self._local_quotes(notice_id)
        if {fact["evidenceSha256"] for fact in withheld} - candidates.keys():
            candidates |= self._pdf_sentences(raw)
        missing = []
        for fact in withheld:
            quote = candidates.get(fact["evidenceSha256"])
            if quote is None:
                missing.append(str(fact.get("factId")))
            else:
                fact["evidence"] = quote
                del fact["evidenceSha256"]
        if missing:
            message = f"no local quote for {', '.join(missing)}; download the PDF, see review/"
            raise DraftInvalidError([Issue("quote_not_local", f"{notice_id}.json", message)])

    def _local_quotes(self, notice_id: str) -> dict[str, str]:
        path = self.quotes_path(notice_id)
        if not path.exists():
            return {}
        quotes: dict[str, str] = json.loads(path.read_text(encoding="utf-8"))
        return {_sha256(quote): quote for quote in quotes.values()}

    def _pdf_sentences(self, raw: dict[str, Any]) -> dict[str, str]:
        try:
            path = self.data_dir / "circulars" / Path(raw["source"]["file"]).name
            document = extract_document(path, raw["source"]["url"])
        except (KeyError, TypeError, UnreadablePdfError):
            return {}  # reported by the caller as a missing quote
        sentences = (s for block in document.blocks for s in split_sentences(block.text))
        return {_sha256(sentence): sentence for sentence in sentences}

    def document(self, draft: NoticeDraft) -> SourceDocument:
        return extract_document(self.data_dir / "circulars" / draft.source.file, draft.source.url)

    def failures(self) -> dict[str, dict[str, str]]:
        if not self.failures_path.exists():
            return {}
        loaded: dict[str, dict[str, str]] = json.loads(
            self.failures_path.read_text(encoding="utf-8")
        )
        return loaded

    def record_failure(self, notice_id: str, file: str, reason: str) -> None:
        entry = {"file": file, "reason": reason, "at": datetime.now(UTC).isoformat()}
        _write_json(self.failures_path, {**self.failures(), notice_id: entry})

    def clear_failure(self, notice_id: str) -> None:
        remaining = self.failures()
        if remaining.pop(notice_id, None) is not None:
            _write_json(self.failures_path, remaining)


def _sha256(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


def _write_json(path: Path, content: Any) -> None:
    """Write a temporary file, then rename it, so a crash cannot leave half a draft behind."""
    handle, temporary = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.")
    try:
        with os.fdopen(handle, "w", encoding="utf-8") as file:
            json.dump(content, file, indent=2, ensure_ascii=False)
            file.write("\n")
        os.chmod(temporary, 0o644)
        os.replace(temporary, path)
    except BaseException:
        Path(temporary).unlink(missing_ok=True)
        raise


def ingest_notice(
    store: Store,
    extractor: NoticeExtractor,
    notice_id: str,
    file: str,
    url: str,
    replace: bool = False,
) -> NoticeDraft:
    """PDF to saved draft. On any failure the existing draft stays as it was."""
    path = store.draft_path(notice_id)
    if Path(file).name != file:
        raise ValueError("give the file name only; PDFs are read from the circulars folder")
    try:
        document = extract_document(store.data_dir / "circulars" / file, url)
        draft = extractor.extract(document, notice_id)
        # Re-validate: a future AI extractor is untrusted input like any other client.
        draft = parse_draft(draft.model_dump(mode="json"))
        _require_unreviewed(draft)
        found = errors(check_against_source(draft, document))
        found = [issue for issue in found if issue.code not in LEFT_TO_REVIEWER]
        if found:
            raise DraftInvalidError(found)
    except Exception as error:  # whatever went wrong, a human must see it; always re-raised
        store.record_failure(notice_id, file, str(error))
        raise

    if path.exists():
        existing = _load_or_protect(store, notice_id)
        if existing == draft:
            store.clear_failure(notice_id)
            return existing
        if existing.reviewVersion > 1 or any(fact.review for fact in existing.facts):
            raise DraftProtectedError(f"{path.name} contains human review work; not replaced")
        if not replace:
            raise DraftProtectedError(f"{path.name} differs from the new extraction; use --replace")
    store.save(draft)
    store.clear_failure(notice_id)
    return draft


def _require_unreviewed(draft: NoticeDraft) -> None:
    if draft.reviewVersion != 1 or any(fact.review for fact in draft.facts):
        message = "an extractor cannot produce reviewed facts"
        raise DraftInvalidError([Issue("self_review_rejected", "facts", message)])


def _load_or_protect(store: Store, notice_id: str) -> NoticeDraft:
    try:
        return store.load(notice_id)
    except DraftInvalidError as error:
        message = f"{notice_id}.json has invalid edits; fix or move it first:\n{error}"
        raise DraftProtectedError(message) from error
