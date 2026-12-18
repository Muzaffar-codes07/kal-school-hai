"""Checks a draft in three steps: schema, then the PDF itself, then readiness to publish."""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Any, Literal

from pydantic import ValidationError

from ingest.models import Fact, NoticeDraft, SourceRef
from ingest.parser import (
    body_blocks,
    build_fact,
    find_dates,
    find_doubt,
    matching_rules,
    read_end_date,
    split_sentences,
)
from ingest.pdf_extractor import SourceDocument, clean

# Approval is Role A's decision. A draft that claims it is rejected, not quietly cleaned.
APPROVAL_KEYS = frozenset(
    {
        "approved", "approvedat", "approvedby", "approval", "approvalstatus", "autoapprove",
        "isapproved", "ispublished", "publish", "published", "publishedat", "publishedby",
        "publicationstatus",
    }
)  # fmt: skip


@dataclass(frozen=True)
class Issue:
    code: str
    path: str
    message: str
    severity: Literal["error", "warning"] = "error"

    def __str__(self) -> str:
        return f"[{self.severity}] {self.path}: {self.message} ({self.code})"


class DraftInvalidError(Exception):
    def __init__(self, issues: list[Issue]) -> None:
        super().__init__("\n".join(str(issue) for issue in issues))
        self.issues = issues


def errors(issues: list[Issue]) -> list[Issue]:
    return [issue for issue in issues if issue.severity == "error"]


def parse_draft(raw: Any) -> NoticeDraft:
    """Validate untrusted JSON. Raises DraftInvalidError listing every problem found."""
    issues = [
        Issue(
            "approval_flag_rejected",
            _name_facts(path, raw),
            "drafts cannot carry approval or publication flags",
        )
        for path in _approval_flags(raw)
    ]
    try:
        draft = NoticeDraft.model_validate(raw)
    except ValidationError as error:
        flagged = {issue.path for issue in issues}
        issues += [issue for issue in schema_issues(error, raw) if issue.path not in flagged]
        raise DraftInvalidError(issues) from error
    if issues:
        raise DraftInvalidError(issues)
    return draft


def schema_issues(error: ValidationError, raw: Any) -> list[Issue]:
    """Pydantic's errors, with facts named by ID ("S20-F12.topic") instead of by position."""
    issues = []
    for item in error.errors():
        code = "unsupported_field" if item["type"] == "extra_forbidden" else item["type"]
        path = _name_facts(".".join(str(part) for part in item["loc"]), raw)
        message = item["msg"]
        if item["type"] == "literal_error":
            message = f"'{item['input']}' is not allowed. {message}"
        issues.append(Issue(code, path or "draft", message))
    return issues


def _name_facts(path: str, raw: Any) -> str:
    """ "facts.11.topic" in a notice, or "topic" in a single fact, becomes "S20-F12.topic"."""
    if not isinstance(raw, dict):
        return path
    if isinstance(raw.get("factId"), str):
        return f"{raw['factId']}.{path}".rstrip(".")
    parts = path.split(".")
    facts = raw.get("facts")
    if parts[0] != "facts" or len(parts) < 2 or not isinstance(facts, list):
        return path
    fact = facts[int(parts[1])]
    fact_id = fact.get("factId") if isinstance(fact, dict) else None
    return ".".join([fact_id, *parts[2:]]) if isinstance(fact_id, str) else path


def _approval_flags(node: Any, path: str = "") -> list[str]:
    found: list[str] = []
    if isinstance(node, dict):
        for key, value in node.items():
            child = f"{path}.{key}" if path else str(key)
            if str(key).replace("_", "").replace("-", "").lower() in APPROVAL_KEYS:
                found.append(child)
            found += _approval_flags(value, child)
    elif isinstance(node, list):
        for index, value in enumerate(node):
            found += _approval_flags(value, f"{path}.{index}" if path else str(index))
    return found


def check_against_source(draft: NoticeDraft, document: SourceDocument) -> list[Issue]:
    """Compare every sourced statement with the PDF.

    Each quoted sentence is read again with the parser's rules, and every field of the fact must
    agree with that reading. What the sentence leaves open, a named reviewer may add; that stays
    visible as a warning. What the sentence does say, nobody can change.
    """
    if draft.source.sha256 != document.sha256:
        message = "the PDF is not the file this draft was extracted from"
        return [Issue("source_changed", "source.sha256", message)]

    issues: list[Issue] = []
    if draft.issueDate is None or draft.issueDateSource is None:
        issues.append(Issue("missing_issue_date", "issueDate", "issue date or its source missing"))
    else:
        issues += _check_ref(draft.issueDateSource, "issueDateSource", document)
        if draft.issueDate not in _dates(draft.issueDateSource.evidence):
            issues.append(Issue("date_not_in_evidence", "issueDate", "not printed in evidence"))
    if draft.issuer is None or draft.issuerSource is None:
        issues.append(Issue("missing_issuer", "issuer", "issuer or its source missing"))
    else:
        issues += _check_ref(draft.issuerSource, "issuerSource", document)
        if draft.issuer.casefold() not in draft.issuerSource.evidence.casefold():
            issues.append(Issue("issuer_not_in_evidence", "issuer", "not printed in evidence"))
    if draft.printedNoticeId and draft.printedNoticeId not in _full_text(document):
        issues.append(Issue("printed_id_not_found", "printedNoticeId", "not printed in the PDF"))

    for index, reference in enumerate(draft.references):
        path = f"references.{index}"
        issues += _check_ref(reference, path, document)
        if reference.number not in reference.evidence:
            issues.append(Issue("reference_not_in_evidence", path, "number not in evidence"))
        if reference.date and reference.date not in _dates(reference.evidence):
            issues.append(Issue("date_not_in_evidence", f"{path}.date", "not in evidence"))
    for index, text in enumerate(draft.unclassifiedText):
        issues += _check_ref(text, f"unclassifiedText.{index}", document)
    for fact in draft.facts:
        issues += _check_ref(fact, fact.factId, document)
        issues += _check_fact(fact, document, draft.issueDate)
        if draft.issueDate and fact.effectiveDate and fact.effectiveDate < draft.issueDate:
            path = f"{fact.factId}.effectiveDate"
            issues.append(Issue("effective_before_issue", path, "before issue date", "warning"))
    issues += _check_complete(draft, document)
    return issues


def _check_complete(draft: NoticeDraft, document: SourceDocument) -> list[Issue]:
    """Every sentence the rules can read must have its fact, so that none can go missing."""
    present = {(fact.anchor, fact.evidence, fact.topic, fact.value) for fact in draft.facts}
    issues = []
    for block in body_blocks(document):
        for sentence in split_sentences(block.text):
            for rule in matching_rules(sentence):
                if (block.anchor, sentence, rule.topic, rule.value) not in present:
                    message = f"no fact says {rule.topic} = {rule.value}, printed as: {sentence}"
                    issues.append(Issue("fact_missing", f"facts ({block.anchor})", message))
    return issues


def _full_text(document: SourceDocument) -> str:
    return " ".join(block.text for block in document.blocks)


def _dates(text: str) -> set[Any]:
    return {mention.value for mention in find_dates(text)[0]}


def _check_ref(ref: SourceRef, path: str, document: SourceDocument) -> list[Issue]:
    block = document.block(ref.anchor)
    if block is None or block.page != ref.page:
        return [Issue("anchor_not_found", path, f"no block {ref.anchor} on page {ref.page}")]
    if clean(ref.evidence) not in block.text:
        return [Issue("evidence_not_in_source", path, f"evidence not printed at {ref.anchor}")]
    return []


# Field -> issue code. These fields must agree with a fresh reading of the quoted sentence.
_READ_FIELDS = {
    "effectiveDate": "date_not_in_evidence",
    "eventDate": "date_not_in_evidence",
    "previousDates": "date_not_in_evidence",
    "grade": "grade_not_in_evidence",
    "gradeText": "gradeText_not_in_evidence",
    "audience": "audience_not_in_evidence",
    "effectiveUntil": "effectiveUntil_not_in_evidence",
    "obligation": "obligation_mismatch",
}


def _check_fact(fact: Fact, document: SourceDocument, issue_date: date | None) -> list[Issue]:
    block = document.block(fact.anchor)
    if block is None or fact.evidence not in split_sentences(block.text):
        # Part of a sentence can reverse its meaning, for example by leaving out a "not".
        message = "evidence must be one whole sentence from the notice"
        return [Issue("evidence_not_a_sentence", f"{fact.factId}.evidence", message)]

    rules = matching_rules(fact.evidence)
    rule = next((r for r in rules if (r.topic, r.value) == (fact.topic, fact.value)), None)
    if rule is None:
        return [_unsupported_reading(fact, [f"{r.topic} = {r.value}" for r in rules])]

    issues: list[Issue] = []
    doubt = find_doubt(rule, fact.evidence)
    if doubt and fact.reviewStatus != "needs_review":
        issues.append(Issue("value_uncertain", f"{fact.factId}.value", doubt))

    expected = build_fact(fact.factId, rule, fact.evidence, block, issue_date)
    corrected = set(fact.review.previousValues) if fact.review else set()
    for name, code in _READ_FIELDS.items():
        actual, read = getattr(fact, name), getattr(expected, name)
        if actual == read:
            continue
        if name == "obligation":
            allowed = name in corrected and (actual, read) != ("mandatory", "optional")
        else:
            allowed = name in corrected and not read
        message = f"{_show(actual)} is recorded, but the sentence says {_show(read)}"
        severity: Literal["error", "warning"] = "warning" if allowed else "error"
        issues.append(Issue(code, f"{fact.factId}.{name}", message, severity))
    if fact.obligation == "mandatory" and expected.obligation == "optional":
        message = "a printed request cannot become mandatory"
        issues.append(Issue("request_made_mandatory", f"{fact.factId}.obligation", message))
    issues += _check_dates(fact)
    if fact.pickupTime and fact.pickupTime not in fact.evidence:
        message = "a pickup time must be printed in the notice"
        issues.append(Issue("pickup_time_invented", f"{fact.factId}.pickupTime", message))
    for question in expected.openQuestions:
        if question not in fact.openQuestions:
            path = f"{fact.factId}.openQuestions"
            issues.append(Issue("question_removed", path, f"must keep: {question}"))
    if fact.review and fact.review.factHash != fact.content_hash():
        issues.append(Issue("edited_after_review", fact.factId, "changed since it was reviewed"))
    return issues


def _check_dates(fact: Fact) -> list[Issue]:
    """The dates of one fact must agree with each other. Unknown dates are not compared."""
    start, event = fact.effectiveDate, fact.eventDate
    issues: list[Issue] = []

    def report(code: str, name: str, message: str) -> None:
        issues.append(Issue(code, f"{fact.factId}.{name}", message))

    try:
        end = read_end_date(fact.effectiveUntil)
    except ValueError as error:
        end = None
        # A printed end that is unclear may wait for a person. The export refuses it until then.
        if fact.reviewStatus != "needs_review":
            report("end_date_unclear", "effectiveUntil", f"{error}; use YYYY-MM-DD")
    if start and end and start > end:
        report("date_range_invalid", "effectiveDate", f"starts on {start}, after its end on {end}")
    if event and start and event < start:
        message = f"the test on {event} is before the fact starts to apply on {start}"
        report("event_outside_validity", "eventDate", message)
    if event and end and event > end:
        message = f"the test on {event} is after the fact stops applying on {end}"
        report("event_outside_validity", "eventDate", message)
    if event and event in fact.previousDates:
        report("event_not_moved", "eventDate", f"{event} is also listed as a date it moved from")
    return issues


def _unsupported_reading(fact: Fact, readings: list[str]) -> Issue:
    same_topic = any(reading.startswith(f"{fact.topic} =") for reading in readings)
    name = "value" if same_topic or not readings else "topic"
    says = f"it reads as {' or '.join(readings)}" if readings else "no rule can read it"
    message = f"'{getattr(fact, name)}' is not supported by the sentence; {says}"
    return Issue(f"{name}_not_supported", f"{fact.factId}.{name}", message)


def _show(value: Any) -> str:
    if isinstance(value, list):
        return ", ".join(str(item) for item in value) or "nothing"
    return "nothing" if value is None else f"'{value}'"


def publish_blockers(draft: NoticeDraft, fact_ids: set[str]) -> list[Issue]:
    """What a human still has to do before the facts in `fact_ids` can be published."""
    issues = [
        Issue("not_reviewed", fact.factId, f"reviewStatus is {fact.reviewStatus}")
        for fact in draft.facts
        if fact.factId in fact_ids and fact.reviewStatus != "reviewed"
    ]
    if not fact_ids:
        issues.append(Issue("no_facts", "facts", "there is nothing to publish"))
    for question in draft.openQuestions:
        issues.append(Issue("open_question", "openQuestions", question))
    for text in draft.unclassifiedText:
        issues.append(Issue("unclassified_text", text.anchor, f"not understood: {text.evidence}"))
    return issues


def json_schema() -> dict[str, Any]:
    """Describes the files, where store.py replaces some quotes by their hash."""
    schema = NoticeDraft.model_json_schema()
    properties = schema["$defs"]["Fact"]["properties"]
    properties["evidence"] = {"anyOf": [properties["evidence"], {"type": "null"}]}
    properties["evidenceSha256"] = {
        "description": "Present when the quote itself is not published",
        "pattern": "^[0-9a-f]{64}$",
        "type": "string",
    }
    return {"$schema": "https://json-schema.org/draft/2020-12/schema", **schema}


def write_json_schema(path: Path) -> None:
    path.write_text(json.dumps(json_schema(), indent=2) + "\n", encoding="utf-8")
