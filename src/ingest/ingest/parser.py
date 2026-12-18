"""Anchored text to draft facts.

`NoticeExtractor` is the seam for Saturday's Bedrock work: anything that turns a
SourceDocument into a NoticeDraft fits, and its output faces the same validator and reviewer.
`RuleBasedExtractor` is today's deterministic implementation. It needs no credentials.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Protocol, cast

from ingest.models import (
    GRADE_ORDER,
    Category,
    Fact,
    Grade,
    NoticeDraft,
    NullableField,
    Obligation,
    Reference,
    Source,
    SourceRef,
    Topic,
)
from ingest.pdf_extractor import SourceDocument, TextBlock


class NoticeExtractor(Protocol):
    name: str

    def extract(self, document: SourceDocument, notice_id: str) -> NoticeDraft: ...


# --- dates -----------------------------------------------------------------------------

_MONTHS = (
    "January|February|March|April|May|June|July|August|September|October|November|December"
).split("|")
_WEEKDAYS = "Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday".split("|")
_MONTH = "|".join(_MONTHS)
_DATE = re.compile(
    rf"(?:\b(?P<weekday>{'|'.join(_WEEKDAYS)})\s*,?\s+)?"
    rf"(?:\b(?P<month>{_MONTH})\s+(?P<day>\d{{1,2}})(?:st|nd|rd|th)?\b"
    rf"|\b(?P<day2>\d{{1,2}})(?:st|nd|rd|th)?\s+(?P<month2>{_MONTH})\b)"
    r"(?:\s*,?\s*(?P<year>\d{4})\b)?"
)
_ISO_DATE = re.compile(r"\b\d{4}-\d{2}-\d{2}\b")
_NUMERIC_DATE = re.compile(r"\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b")


@dataclass(frozen=True)
class DateMention:
    value: date
    start: int


def find_dates(text: str) -> tuple[list[DateMention], list[str]]:
    """Return the dates in `text`, plus a question for every one that is not certain.

    A date without a year takes it from the next full date in the same text ("January 19 and
    Wednesday, January 21, 2026"), but only if a printed weekday confirms the result.
    """
    mentions: list[DateMention] = []
    questions = [
        f"Numeric date '{match.group()}' is ambiguous (day/month order); not interpreted."
        for match in _NUMERIC_DATE.finditer(text)
    ]
    matches = list(_DATE.finditer(text))
    for index, match in enumerate(matches):
        printed = match.group().strip()
        later_years = [later["year"] for later in matches[index:] if later["year"]]
        if not later_years:
            questions.append(f"Date '{printed}' has no year.")
            continue
        month = _MONTHS.index(match["month"] or match["month2"]) + 1
        try:
            value = date(int(later_years[0]), month, int(match["day"] or match["day2"]))
        except ValueError:
            questions.append(f"Date '{printed}' does not exist.")
            continue
        weekday = match["weekday"]
        if weekday and _WEEKDAYS[value.weekday()] != weekday:
            questions.append(f"'{printed}': {value} is a {_WEEKDAYS[value.weekday()]}.")
            continue
        if not match["year"] and not weekday:
            questions.append(f"Date '{printed}' has no year and no weekday to confirm it.")
            continue
        mentions.append(DateMention(value, match.start()))
    return mentions, questions


def read_end_date(until: str | None) -> date | None:
    """The date in `effectiveUntil`. None means no end is known, as in "until further notice".

    Raises ValueError if the text names a date that cannot be read with certainty.
    """
    if until is None:
        return None
    found = [date.fromisoformat(text) for text in _ISO_DATE.findall(until)]
    found += [mention.value for mention in find_dates(until)[0]]
    if len(found) == 1:
        return found[0]
    if found or re.search(rf"\d|\b(?:{_MONTH})\b", until):
        raise ValueError(f"cannot read one certain end date in '{until}'")
    return None


# --- grades ----------------------------------------------------------------------------

_GRADE = r"(?:Nursery|XII|XI|IX|X|VIII|VII|VI|IV|V|III|II|I)\b"
_GRADE_RANGE = rf"{_GRADE}(?:\s+to\s+{_GRADE})?"
_GRADE_LIST = re.compile(
    rf"\b[Cc]lass(?:es)?\s+(?:for\s+|from\s+)?"
    rf"(?P<list>{_GRADE_RANGE}(?:\s*(?:,|and|&)\s*{_GRADE_RANGE})*)"
)
_GRADE_LABEL = re.compile(
    r"\b(?P<label>(?:(?:junior|middle|senior|primary)(?:\s+and\s+)?)+\s+classes)\b", re.IGNORECASE
)


def find_grades(text: str) -> tuple[list[Grade], str | None, list[str]]:
    """Return (grades, wording as printed, questions). Labels such as "junior" stay unresolved."""
    match = _GRADE_LIST.search(text)
    if match:
        found: set[str] = set()
        for item in re.findall(_GRADE_RANGE, match["list"]):
            ends = [GRADE_ORDER.index(name.upper()) for name in re.findall(_GRADE, item)]
            found.update(GRADE_ORDER[ends[0] : ends[-1] + 1])
        return cast(list[Grade], [g for g in GRADE_ORDER if g in found]), match["list"], []
    label = _GRADE_LABEL.search(text)
    if label:
        printed = label["label"]
        return [], printed, [f"The notice does not say which grades '{printed}' covers."]
    return [], None, []


# --- obligation ------------------------------------------------------------------------

_REQUEST = re.compile(r"\b(?:request(?:ed)?|advised|encouraged|discouraged)\b", re.IGNORECASE)
_REQUIREMENT = re.compile(r"\b(?:must|mandatory|compulsory|required to)\b", re.IGNORECASE)
_IMPERATIVE = re.compile(r"^(?:Wear|Bring|Carry|Submit|Attend|Report)\b")


def classify_obligation(text: str) -> tuple[Obligation, list[str]]:
    request, requirement = _REQUEST.search(text), _REQUIREMENT.search(text)
    if request and requirement:
        return "optional", ["The wording mixes a request and a requirement."]
    if request:
        return "optional", []
    if requirement or _IMPERATIVE.match(text):
        return "mandatory", []
    return "informational", []


# --- sentence rules --------------------------------------------------------------------


@dataclass(frozen=True)
class Rule:
    pattern: re.Pattern[str]
    category: Category
    topic: Topic
    value: str
    # Fields a reader would need here; reported in notStated when the notice omits them.
    expects: tuple[NullableField, ...] = ()
    question: str | None = None
    negative: bool = False  # the rule itself is about a negative statement


def _rule(
    pattern: str,
    category: Category,
    topic: Topic,
    value: str,
    expects: tuple[NullableField, ...] = (),
    question: str | None = None,
    negative: bool = False,
) -> Rule:
    compiled = re.compile(pattern, re.IGNORECASE)
    return Rule(compiled, category, topic, value, expects, question, negative)


RULES: tuple[Rule, ...] = (
    _rule(r"\bclasses\b.*\bin hybrid mode\b", "lessons", "class_mode", "HYBRID",
          ("grade", "effectiveDate")),
    _rule(r"\bclasses\b.*\bin offline mode\b", "lessons", "class_mode", "OFFLINE",
          ("grade", "effectiveDate")),
    _rule(r"\bcameras switched on\b", "lessons", "online_participation", "KEEP_CAMERA_ON"),
    _rule(r"\bjoin each class\b", "lessons", "online_participation", "JOIN_CLASSES_PER_TIMETABLE"),
    _rule(r"\bUnit Tests?\b.*\bscheduled on\b.*\bwill now be held on\b", "unit_test",
          "unit_test_date", "RESCHEDULED", ("grade", "eventDate")),
    _rule(r"\bUnit Tests? will be conducted immediately after classes resume\b", "unit_test",
          "unit_test_date", "AFTER_OFFLINE_CLASSES_RESUME", ("grade", "eventDate")),
    _rule(r"\bmay not be a one-week gap\b", "unit_test", "unit_test_notice_period",
          "ONE_WEEK_GAP_NOT_ASSURED", negative=True),
    _rule(r"\badvised to prepare well\b", "unit_test", "unit_test_preparation", "PREPARE_WELL"),
    _rule(r"\bUnit Tests will be available in the CT_GC\b", "unit_test", "unit_test_information",
          "AVAILABLE_IN_CT_GC_SHORTLY",
          question="'CT_GC' is not explained, nor is what exactly will be available there."),
    _rule(r"\bBuses will ply at regular timings\b", "transport", "bus_schedule", "REGULAR_TIMINGS",
          ("grade", "pickupTime", "effectiveDate")),
    _rule(r"\bjunior classes\b.*\brequested to send\b", "junior_request", "send_to_school",
          "REQUESTED_TO_SEND_WARDS", ("grade", "effectiveDate")),
    _rule(r"\bwear N95 masks\b", "health_safety", "mask", "WEAR_N95_MASK"),
    _rule(r"\bwear\b.*\bRFID\b", "health_safety", "rfid", "WEAR_RFID"),
    _rule(r"\bair purifiers will be operational\b", "health_safety", "air_purifiers",
          "OPERATIONAL_IN_ALL_CLASSROOMS"),
    _rule(r"\bwell-equipped to provide a safe environment\b", "health_safety",
          "school_readiness", "SCHOOL_STATES_IT_IS_EQUIPPED"),
    _rule(r"\bwinter uniform\b", "uniform_essentials", "uniform", "WEAR_WINTER_UNIFORM"),
    _rule(r"\bpacked tiffin\b", "uniform_essentials", "tiffin", "BRING_PACKED_TIFFIN"),
    _rule(r"\bcanteen are discouraged\b", "uniform_essentials", "canteen",
          "CANTEEN_VISITS_DISCOURAGED"),
    _rule(r"\bactivities\b.*\bwill be rescheduled\b", "activities", "planned_activities",
          "SOME_TO_BE_RESCHEDULED"),
    _rule(r"\binformed of the revised schedule\b", "activities", "planned_activities",
          "REVISED_SCHEDULE_TO_FOLLOW"),
    _rule(r"\bcheck the school website and Google Classroom\b", "communication", "updates",
          "CHECK_WEBSITE_AND_GOOGLE_CLASSROOM"),
)  # fmt: skip

# Courtesy lines and headings. Anything else that no rule matches is reported, not dropped.
_BOILERPLATE = re.compile(
    r"^(?:We seek your cooperation\b|Your cooperation and adherence\b|Important Instructions\b"
    r"|Health and Safety:$|Uniform and Essentials:$)"
)
_SENTENCE_END = re.compile(r"(?<=[.!?])\s+(?=[A-Z])")
_STARTS = re.compile(r"\bfrom\s+(?P<tomorrow>tomorrow\b\s*,?\s*)?(?=[A-Z])")
_UNTIL = re.compile(rf"\b(?:un)?till?\s+(?:further notice\b|{_DATE.pattern})", re.IGNORECASE)
_NEGATION = re.compile(r"\b(?:not|no longer|cancelled|except|unless)\b", re.IGNORECASE)
_AUDIENCE = re.compile(r"^Students attending classes (?:online|in physical mode)\b")
_CITATION = re.compile(
    r"\bDOE(?:['’]s)?\s+circular\s+(?:No\.?|number)\s*(?P<number>[A-Z][\w.()/-]*?\d{4}/\d+)"
    r"(?P<dated>\s*dated\s+)?",
    re.IGNORECASE,
)


# Topics where one sentence can only have one value.
_SINGLE_VALUE_TOPICS = frozenset({"class_mode", "unit_test_date"})


def split_sentences(text: str) -> list[str]:
    return _SENTENCE_END.split(text)


def matching_rules(sentence: str) -> list[Rule]:
    return [rule for rule in RULES if rule.pattern.search(sentence)]


def find_doubt(rule: Rule, sentence: str) -> str | None:
    """Why this rule's reading of the sentence cannot be relied on, if there is a reason."""
    if _NEGATION.search(sentence) and not rule.negative:
        return f"Negative or conditional wording: '{rule.value}' may be wrong."
    values = {other.value for other in matching_rules(sentence) if other.topic == rule.topic}
    if rule.topic in _SINGLE_VALUE_TOPICS and len(values) > 1:
        return f"The sentence mentions {' and '.join(sorted(values))}; it must be split by hand."
    return None


class RuleBasedExtractor:
    name = "rule-based-v1"

    def extract(self, document: SourceDocument, notice_id: str) -> NoticeDraft:
        body = body_blocks(document)
        questions: list[str] = []
        issuer, issuer_source = _find_issuer(document)
        if issuer is None:
            questions.append("Issuer not found in the letterhead.")
        issue_date, date_source, date_questions = _find_issue_date(document)
        questions += date_questions

        facts: list[Fact] = []
        unclassified: list[SourceRef] = []
        for block in body:
            for sentence in split_sentences(block.text):
                rules = matching_rules(sentence)
                for rule in rules:
                    fact_id = f"{notice_id}-F{len(facts) + 1:02d}"
                    facts.append(build_fact(fact_id, rule, sentence, block, issue_date))
                if not rules and not _BOILERPLATE.search(sentence):
                    unclassified.append(_ref(block, sentence))

        draft = NoticeDraft.model_construct(
            schemaVersion="1.0",
            noticeId=notice_id,
            printedNoticeId=None,
            reviewVersion=1,
            reviewStatus="needs_review",
            issuer=issuer,
            issuerSource=issuer_source,
            issueDate=issue_date,
            issueDateSource=date_source,
            references=[ref for block in body for ref in _find_references(block)],
            source=Source(
                file=document.file,
                url=document.url,
                sha256=document.sha256,
                pageCount=document.page_count,
                extractor=self.name,
            ),
            openQuestions=questions,
            facts=facts,
            unclassifiedText=unclassified,
        )
        draft.reviewStatus = draft.derive_review_status()
        return NoticeDraft.model_validate(draft.model_dump())


def _ref(block: TextBlock, evidence: str) -> SourceRef:
    return SourceRef(page=block.page, anchor=block.anchor, evidence=evidence)


def _is_salutation(block: TextBlock) -> bool:
    return block.text.startswith("Dear ")


def body_blocks(document: SourceDocument) -> list[TextBlock]:
    """Blocks between the salutation and the sign-off; everything if neither is present."""
    blocks = list(document.blocks)
    start = next((i + 1 for i, b in enumerate(blocks) if _is_salutation(b)), 0)
    end = next((i for i, b in enumerate(blocks) if re.match(r"^Regards\b", b.text)), len(blocks))
    return blocks[start:end]


def _find_issuer(document: SourceDocument) -> tuple[str | None, SourceRef | None]:
    """Use the letterhead, spelled as in the signature when both name the same school."""
    letterhead = document.blocks[0]
    printed = letterhead.lines[0]
    if not re.search(r"\bschool\b", printed, re.IGNORECASE):
        return None, None
    signature = document.blocks[-1].lines[-1]
    name = signature if signature.casefold() == printed.casefold() else printed
    return name, _ref(letterhead, printed)


def _find_issue_date(
    document: SourceDocument,
) -> tuple[date | None, SourceRef | None, list[str]]:
    block = next((b for b in document.blocks if _is_salutation(b)), None)
    if block is None:
        return None, None, ["Issue date not found: the notice has no salutation line."]
    dates, questions = find_dates(block.text)
    if len(dates) != 1:
        return None, None, [*questions, f"Expected one issue date, found {len(dates)}."]
    return dates[0].value, _ref(block, block.text), questions


def _find_references(block: TextBlock) -> list[Reference]:
    references = []
    for sentence in split_sentences(block.text):
        for match in _CITATION.finditer(sentence):
            cited = None
            if match["dated"]:
                dates, _ = find_dates(sentence)
                cited = next((d.value for d in dates if d.start == match.end()), None)
            references.append(
                Reference(
                    **_ref(block, sentence).model_dump(),
                    authority="DOE",
                    number=match["number"],
                    date=cited,
                )
            )
    return references


def _find_effective_date(sentence: str, issue_date: date | None) -> tuple[date | None, list[str]]:
    """Only a date directly after "from" counts; other dates in the sentence mean other things."""
    dates, questions = find_dates(sentence)
    for match in _STARTS.finditer(sentence):
        start = next((d.value for d in dates if d.start == match.end()), None)
        if start is None:
            continue
        if match["tomorrow"] and issue_date and start != issue_date + timedelta(days=1):
            questions.append(f"'tomorrow' does not match {start} for a notice of {issue_date}.")
        return start, questions
    return None, questions


def build_fact(
    fact_id: str, rule: Rule, sentence: str, block: TextBlock, issue_date: date | None
) -> Fact:
    grades, grade_text, questions = find_grades(sentence)
    obligation, obligation_questions = classify_obligation(sentence)
    questions += obligation_questions
    if rule.question:
        questions.append(rule.question)
    doubt = find_doubt(rule, sentence)
    if doubt:
        questions.append(doubt)

    effective: date | None = None
    event: date | None = None
    previous: list[date] = []
    if rule.value == "RESCHEDULED":
        dates, date_questions = find_dates(sentence)
        questions += date_questions
        pivot = re.search(r"\bwill now be held on\b", sentence, re.IGNORECASE)
        split_at = pivot.end() if pivot else 0
        after = [d.value for d in dates if d.start >= split_at]
        previous = [d.value for d in dates if d.start < split_at]
        if len(after) == 1:
            event = after[0]
        else:
            questions.append(f"Expected one new test date, found {len(after)}.")
    else:
        effective, date_questions = _find_effective_date(sentence, issue_date)
        questions += date_questions

    until = _UNTIL.search(sentence)
    audience = _AUDIENCE.match(sentence)
    present = {
        "grade": bool(grades),
        "effectiveDate": effective is not None,
        "eventDate": event is not None,
        "pickupTime": False,  # no rule reads a time; a human adds one if a notice prints it
    }
    return Fact(
        factId=fact_id,
        category=rule.category,
        topic=rule.topic,
        value=rule.value,
        obligation=obligation,
        grade=grades,
        gradeText=grade_text,
        audience=audience.group() if audience else None,
        effectiveDate=effective,
        effectiveUntil=until.group() if until else None,
        eventDate=event,
        previousDates=previous,
        pickupTime=None,
        notStated=[name for name in rule.expects if not present[name]],
        openQuestions=questions,
        page=block.page,
        anchor=block.anchor,
        evidence=sentence,
        reviewStatus="needs_review" if questions else "draft",
    )
