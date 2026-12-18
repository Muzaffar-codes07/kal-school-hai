"""Checks a draft in three steps: schema, then the PDF itself, then readiness to publish."""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

from pydantic import ValidationError

from ingest.models import Fact, NoticeDraft, SourceRef
from ingest.parser import classify_obligation, find_dates, find_grades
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
        Issue("approval_flag_rejected", path, "drafts cannot carry approval or publication flags")
        for path in _approval_flags(raw)
    ]
    try:
        draft = NoticeDraft.model_validate(raw)
    except ValidationError as error:
        flagged = {issue.path for issue in issues}
        for item in error.errors():
            path = ".".join(str(part) for part in item["loc"]) or "draft"
            if path not in flagged:
                code = "unsupported_field" if item["type"] == "extra_forbidden" else item["type"]
                issues.append(Issue(code, path, item["msg"]))
        raise DraftInvalidError(issues) from error
    if issues:
        raise DraftInvalidError(issues)
    return draft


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

    Evidence must always be printed at its anchor. A value that the evidence does not show is an
    error unless a named reviewer entered it as a correction; then it is a visible warning.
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
        issues += _check_fact(fact)
        if draft.issueDate and fact.effectiveDate and fact.effectiveDate < draft.issueDate:
            path = f"{fact.factId}.effectiveDate"
            issues.append(Issue("effective_before_issue", path, "before issue date", "warning"))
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


def _check_fact(fact: Fact) -> list[Issue]:
    mismatches: list[tuple[str, str, str]] = []
    printed = _dates(fact.evidence)
    for name in ("effectiveDate", "eventDate"):
        value = getattr(fact, name)
        if value and value not in printed:
            mismatches.append((name, "date_not_in_evidence", f"{value} is not in the evidence"))
    if set(fact.previousDates) - printed:
        mismatches.append(("previousDates", "date_not_in_evidence", "not all in the evidence"))
    if fact.grade != find_grades(fact.evidence)[0]:
        mismatches.append(("grade", "grade_not_in_evidence", "differs from the evidence"))
    for name in ("gradeText", "audience", "effectiveUntil", "pickupTime"):
        value = getattr(fact, name)
        if value and value not in fact.evidence:
            mismatches.append((name, f"{name}_not_in_evidence", f"'{value}' is not printed"))
    expected, _ = classify_obligation(fact.evidence)
    if fact.obligation != expected:
        mismatches.append(("obligation", "obligation_mismatch", f"wording reads as {expected}"))

    corrected = set(fact.review.previousValues) if fact.review else set()
    issues = [
        Issue(code, f"{fact.factId}.{name}", message, "warning" if name in corrected else "error")
        for name, code, message in mismatches
    ]
    # Not overridable: these are the two misreadings that would mislead a family most.
    if fact.obligation == "mandatory" and expected == "optional":
        message = "a printed request cannot become mandatory"
        issues.append(Issue("request_made_mandatory", f"{fact.factId}.obligation", message))
    if fact.pickupTime and fact.pickupTime not in fact.evidence:
        message = "a pickup time must be printed in the notice"
        issues.append(Issue("pickup_time_invented", f"{fact.factId}.pickupTime", message))
    if fact.review and fact.review.factHash != fact.content_hash():
        issues.append(Issue("edited_after_review", fact.factId, "changed since it was reviewed"))
    return issues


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
    schema = NoticeDraft.model_json_schema()
    return {"$schema": "https://json-schema.org/draft/2020-12/schema", **schema}


def write_json_schema(path: Path) -> None:
    path.write_text(json.dumps(json_schema(), indent=2) + "\n", encoding="utf-8")
