"""What `submit`, `status` and `publish` may show from a successful reply.

The terminal may be recorded, so nothing is passed through. A field is shown only if it is listed
here, and only with a value contracts/v1.md allows: fixed words, dates, small numbers and our own
public links. No field takes free text, so an unexpected reply has nowhere to hide any.
"""

from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from ingest.api_client import ApiContractError

NoticeId = Literal["S14", "S18", "S20"]
SchoolId = Literal["sanskriti"]
SourceUrl = Literal[
    "https://sanskritischool.edu.in/News2025/Dec/DECEMBER%2014%2C2025.pdf",
    "https://sanskritischool.edu.in/News2026/Jan/January18.pdf",
    "https://sanskritischool.edu.in/News2026/Jan/JAN%2020_School%20_Offline%20Class%20Advisory.pdf",
]
Topic = Literal["lessons", "exam", "transport", "request", "onlineAttendance"]
Value = Literal[
    "HYBRID", "IN_PERSON", "MOVED", "DATE_PENDING", "REGULAR", "PREFER_CAMPUS",
    "CAMERA_EACH_LESSON",
]  # fmt: skip
ClauseId = Annotated[
    str,
    Field(pattern=r"^S(14|18|20)-(lessons|junior|senior|exam|transport|request|onlineAttendance)$"),
]
Anchor = Annotated[
    str,
    Field(
        pattern=r"^(Opening paragraph|Unit test paragraph|Paragraph above Important Instructions"
        r"|Final instructions for online students|(Point|Paragraph) [0-9]{1,2})$"
    ),
]
Day = Annotated[str, Field(pattern=r"^20[0-9]{2}-[01][0-9]-[0-3][0-9]$")]
Grade = Annotated[int, Field(ge=1, le=12)]
# Far above any real version or revision, and too small for an account number.
Count = Annotated[int, Field(ge=0, le=999_999)]


class _Shown(BaseModel):
    model_config = ConfigDict(extra="ignore", strict=True)


class _Clause(_Shown):
    id: ClauseId
    schoolId: SchoolId
    issuer: SchoolId
    series: Literal["winter"]
    issued: Day
    first: Day = Field(alias="from")
    through: Day
    topic: Topic
    value: Value
    grades: list[Grade]
    page: Annotated[int, Field(ge=1, le=99)]
    anchor: Anchor
    examKind: Literal["UNIT"] = "UNIT"
    originalDates: list[Day] = []
    newDate: Day = ""


class _Notice(_Shown):
    document: NoticeId
    schoolId: SchoolId
    sourceUrl: SourceUrl
    issued: Day
    clauses: list[_Clause]


class _Conflict(_Shown):
    day: Day
    grade: Grade
    topic: Topic
    originalDate: Day | None
    evidence: list[ClauseId]


class _Preview(_Shown):
    grades: list[Grade]
    topics: list[Topic]
    conflicts: list[_Conflict]


class _Reply(_Shown):
    noticeId: NoticeId
    mock: Literal[True] = True


class _Saved(_Reply):
    draftVersion: Count


class _Published(_Reply):
    schoolId: SchoolId
    revision: Count


class _Status(_Reply):
    notice: _Notice
    draftVersion: Count
    status: Literal["NEEDS_REVIEW", "PUBLISHED"]
    currentRevision: Count
    preview: _Preview | None = None


_REPLIES: dict[str, type[_Reply]] = {"submit": _Saved, "publish": _Published, "status": _Status}


def shown_fields(
    command: str, notice_id: str, reply: dict[str, Any]
) -> tuple[dict[str, Any], bool]:
    """The part of a reply that may be printed, and whether anything was left out of it.

    Raises ApiContractError if an agreed field is missing or has a value we don't know. The error
    names the field, never the value.
    """
    hint = "" if command == "status" else "; run status to see what was saved"
    try:
        parsed = _REPLIES[command].model_validate(reply)
    except ValidationError as error:
        # `loc` holds only the names above and list positions: unknown names are ignored.
        field = ".".join(str(part) for part in error.errors(include_input=False)[0]["loc"])
        raise ApiContractError(
            f"the reply to {command} has no valid {field}; it is not shown{hint}"
        ) from error
    if parsed.noticeId != notice_id:
        raise ApiContractError(
            f"the reply to {command} is about another notice; it is not shown{hint}"
        )
    clean = parsed.model_dump(by_alias=True, exclude_unset=True)
    return _in_order(reply, clean), clean != reply


def _in_order(reply: Any, clean: Any) -> Any:
    """The checked values, in the order the API sent them."""
    if isinstance(clean, dict):
        return {name: _in_order(reply[name], clean[name]) for name in reply if name in clean}
    if isinstance(clean, list):
        return [_in_order(old, new) for old, new in zip(reply, clean, strict=True)]
    return clean
