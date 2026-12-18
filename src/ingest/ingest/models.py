"""The private review record. `notice.schema.json` is generated from these models.

This is NOT the team API format. `contract.py` turns a record into that (see contracts/).

There is deliberately no "approved" or "published" value anywhere in this record:
approval is a decision recorded by Role A's API, never a field a draft can carry.
"""

from __future__ import annotations

import hashlib
import json
import re
from datetime import date, datetime
from typing import Annotated, Any, Literal, Self

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, model_validator

GRADE_ORDER = (
    "NURSERY", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII",
)  # fmt: skip
Grade = Literal["NURSERY", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"]
Category = Literal[
    "lessons",
    "unit_test",
    "transport",
    "junior_request",
    "health_safety",
    "uniform_essentials",
    "activities",
    "communication",
]
Obligation = Literal["mandatory", "optional", "informational"]
# draft: extracted, nobody has looked. needs_review: ambiguous or flagged. reviewed: human checked.
ReviewStatus = Literal["draft", "needs_review", "reviewed"]
ReviewAction = Literal["confirmed", "corrected", "flagged"]
NullableField = Literal["grade", "effectiveDate", "eventDate", "pickupTime"]


def _require_iso_date(value: Any) -> Any:
    """Pydantic would also accept timestamps such as 1768867200; the contract must not."""
    if isinstance(value, str) and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        raise ValueError("date must be an ISO string, YYYY-MM-DD")
    if not isinstance(value, (str, date)) or isinstance(value, datetime):
        raise ValueError("date must be an ISO string, YYYY-MM-DD")
    return value


IsoDate = Annotated[date, BeforeValidator(_require_iso_date)]
NonEmpty = Annotated[str, Field(min_length=1, pattern=r"\S")]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", validate_assignment=False)


class SourceRef(Strict):
    """Where a statement is printed. `evidence` is verbatim except for collapsed whitespace."""

    page: int = Field(ge=1)
    anchor: str = Field(pattern=r"^p\d+-b\d{2,}$", description="p<page>-b<block number>")
    evidence: NonEmpty


class Reference(SourceRef):
    """An external circular that the notice cites."""

    authority: NonEmpty
    number: NonEmpty
    date: IsoDate | None


class Source(Strict):
    file: str = Field(pattern=r"^[^/\\]+\.pdf$", description="File name inside circulars/")
    url: str = Field(pattern=r"^https://\S+$", description="Public original")
    sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    pageCount: int = Field(ge=1)
    extractor: NonEmpty


class Review(Strict):
    """Audit record of a human decision on one fact. It is not a publication approval."""

    reviewer: NonEmpty
    reviewedAt: datetime
    action: ReviewAction
    note: str | None = None
    previousValues: dict[str, Any] = Field(
        default_factory=dict, description="Values replaced by a human correction, by field name"
    )
    factHash: str = Field(description="Detects edits made after the review")


class Fact(SourceRef):
    factId: str = Field(pattern=r"^[A-Za-z0-9]+-F\d{2,}$")
    category: Category
    topic: NonEmpty
    value: NonEmpty = Field(description="Normalised code; `evidence` holds the actual wording")
    obligation: Obligation
    grade: list[Grade] = Field(
        description="Empty means the notice names no specific grade. It does NOT mean all grades."
    )
    gradeText: str | None = Field(description="Grade wording exactly as printed")
    audience: str | None = Field(description="Narrower audience as printed, if any")
    effectiveDate: IsoDate | None = Field(description="When the change starts to apply")
    effectiveUntil: str | None = Field(description="End of validity as printed, if any")
    eventDate: IsoDate | None = Field(description="When a test takes place")
    previousDates: list[IsoDate] = Field(description="Dates the test was moved from")
    pickupTime: str | None = Field(description="Only for transport, only if printed")
    notStated: list[NullableField] = Field(
        description="Fields that matter for this fact but that the notice does not give"
    )
    openQuestions: list[str] = Field(description="Ambiguities that a human must settle")
    reviewStatus: ReviewStatus
    review: Review | None = None

    @model_validator(mode="after")
    def _check_consistency(self) -> Self:
        if self.pickupTime is not None and self.category != "transport":
            raise ValueError("pickupTime is only allowed on transport facts")
        if (self.eventDate or self.previousDates) and self.category != "unit_test":
            raise ValueError("eventDate and previousDates are only allowed on unit_test facts")
        if self.category == "junior_request" and self.obligation != "optional":
            raise ValueError("a request to junior students must stay optional")
        for name in self.notStated:
            if getattr(self, name):
                raise ValueError(f"{name} has a value but is listed in notStated")
        if self.openQuestions and self.reviewStatus == "draft":
            raise ValueError("a fact with openQuestions must be needs_review or reviewed")
        human_checked = self.review is not None and self.review.action != "flagged"
        if (self.reviewStatus == "reviewed") != human_checked:
            raise ValueError("reviewStatus 'reviewed' requires a confirming human review record")
        return self

    def content_hash(self) -> str:
        content = self.model_dump(mode="json", exclude={"review", "reviewStatus"})
        return hashlib.sha256(json.dumps(content, sort_keys=True).encode()).hexdigest()


class NoticeDraft(Strict):
    schemaVersion: Literal["1.0"] = "1.0"
    noticeId: str = Field(
        pattern=r"^[A-Za-z0-9]+$", description="Project ID (S18, S20); not printed on the notice"
    )
    printedNoticeId: str | None = Field(description="The school's own number, if printed")
    reviewVersion: int = Field(
        ge=1, description="Counts local review decisions. The API assigns its own draftVersion."
    )
    reviewStatus: ReviewStatus
    issuer: str | None
    issuerSource: SourceRef | None
    issueDate: IsoDate | None
    issueDateSource: SourceRef | None
    references: list[Reference]
    source: Source
    openQuestions: list[str]
    facts: list[Fact]
    unclassifiedText: list[SourceRef] = Field(
        description="Sentences no rule understood. Listed so that nothing is dropped silently."
    )

    @model_validator(mode="after")
    def _check_consistency(self) -> Self:
        ids = [fact.factId for fact in self.facts]
        if len(ids) != len(set(ids)):
            raise ValueError("factId values must be unique")
        if any(not fact_id.startswith(f"{self.noticeId}-") for fact_id in ids):
            raise ValueError("every factId must start with the noticeId")
        expected = self.derive_review_status()
        if self.reviewStatus != expected:
            raise ValueError(f"notice reviewStatus must be '{expected}' given its contents")
        return self

    def derive_review_status(self) -> ReviewStatus:
        if not self.facts or self.openQuestions or self.unclassifiedText:
            return "needs_review"
        statuses = {fact.reviewStatus for fact in self.facts}
        if "needs_review" in statuses:
            return "needs_review"
        return "reviewed" if statuses == {"reviewed"} else "draft"
