"""Private review command. See review/README.md.

Local reviewer checks stop mistakes, not attackers: whoever runs this can edit the files.
The security boundary is the API, which must check the signed-in reviewer on every request.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import traceback
from collections.abc import Mapping
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from pydantic import ValidationError

from ingest.api_client import (
    ApiContractError,
    ApiError,
    ApiSetupError,
    ApiUnavailableError,
    NoticeApi,
)
from ingest.api_output import shown_fields
from ingest.contract import (
    ContractError,
    carried_facts,
    replay_dates,
    reviewed_clauses,
    to_contract,
)
from ingest.models import Fact, NoticeDraft, Review, ReviewAction
from ingest.parser import RuleBasedExtractor
from ingest.pdf_extractor import UnreadablePdfError
from ingest.store import DraftProtectedError, Store, ingest_notice
from ingest.validator import (
    DraftInvalidError,
    Issue,
    check_against_source,
    errors,
    parse_draft,
    publish_blockers,
    schema_issues,
    write_json_schema,
)

LIST_FIELDS = frozenset({"grade", "previousDates"})
CORRECTABLE = LIST_FIELDS | {
    "category", "topic", "value", "obligation", "effectiveDate", "effectiveUntil", "eventDate",
    "pickupTime",
}  # fmt: skip
REPORTED_WHEN_EMPTY = frozenset({"grade", "effectiveDate", "eventDate", "pickupTime"})


class ReviewError(Exception):
    """The requested review step is not allowed."""


def require_reviewer(reviewer: str, env: Mapping[str, str] = os.environ) -> str:
    allowed = {name.strip() for name in env.get("KSH_REVIEWERS", "").split(",")} - {""}
    if reviewer not in allowed:
        raise ReviewError(f"'{reviewer}' is not an authorised reviewer (see KSH_REVIEWERS)")
    return reviewer


def parse_assignments(pairs: list[str]) -> dict[str, Any]:
    """Turn ["grade=VI,VII", "eventDate=null"] into field values."""
    changes: dict[str, Any] = {}
    for pair in pairs:
        name, separator, text = pair.partition("=")
        if not separator or name not in CORRECTABLE:
            raise ReviewError(f"cannot set '{pair}'; fields: {', '.join(sorted(CORRECTABLE))}")
        empty = text.strip() in {"", "null"}
        if name in LIST_FIELDS:
            changes[name] = [] if empty else [item.strip() for item in text.split(",")]
        else:
            changes[name] = None if empty else text.strip()
    return changes


def review_fact(
    store: Store,
    notice_id: str,
    fact_id: str,
    reviewer: str,
    action: ReviewAction,
    note: str | None = None,
    changes: dict[str, Any] | None = None,
) -> tuple[NoticeDraft, list[Issue]]:
    """Record one human decision, re-check the draft against the PDF and save a new version."""
    draft = store.load(notice_id)
    fact = next((item for item in draft.facts if item.factId == fact_id), None)
    if fact is None:
        raise ReviewError(f"{notice_id} has no fact {fact_id}")
    if action == "corrected" and not changes:
        raise ReviewError("a correction must change at least one field")
    if action != "confirmed" and not note:
        raise ReviewError("a correction or flag needs --note explaining it")
    if action == "confirmed" and fact.openQuestions and not note:
        questions = " ".join(fact.openQuestions)
        raise ReviewError(f"settle this first, with --note giving your source: {questions}")

    updated = _apply_review(fact, reviewer, action, note, changes or {})
    raw = draft.model_dump(mode="json")
    raw["facts"] = [updated if item["factId"] == fact_id else item for item in raw["facts"]]
    raw["reviewVersion"] += 1
    raw["reviewStatus"] = _notice_status(raw)
    result = parse_draft(raw)
    issues = check_against_source(result, store.document(result))
    blocking = [
        issue
        for issue in errors(issues)
        if issue.path.split(".")[0] == fact_id or issue.code == "fact_missing"
    ]
    if blocking and action != "flagged":
        raise DraftInvalidError(blocking)
    store.save(result)
    return result, issues


def _apply_review(
    fact: Fact, reviewer: str, action: ReviewAction, note: str | None, changes: dict[str, Any]
) -> dict[str, Any]:
    before = fact.model_dump(mode="json")
    after = {**before, **changes}
    if action == "flagged":
        after["openQuestions"] = [*before["openQuestions"], f"Flagged by {reviewer}: {note}"]
    concerned = set(before["notStated"]) | (set(changes) & REPORTED_WHEN_EMPTY)
    after["notStated"] = sorted(name for name in concerned if not after[name])
    after["reviewStatus"] = "needs_review" if action == "flagged" else "reviewed"
    earlier = fact.review.previousValues if fact.review else {}
    replaced = {name: before[name] for name in changes if before[name] != after[name]}
    after["review"] = Review(
        reviewer=reviewer,
        reviewedAt=datetime.now(UTC),
        action=action,
        note=note,
        previousValues={**replaced, **earlier},  # the originally extracted value wins
        factHash=_hash(after),
    ).model_dump(mode="json")
    return after


def _hash(raw_fact: dict[str, Any]) -> str:
    unreviewed = {**raw_fact, "review": None, "reviewStatus": "needs_review"}
    try:
        return Fact.model_validate(unreviewed).content_hash()
    except ValidationError as error:
        raise DraftInvalidError(schema_issues(error, unreviewed)) from error


def _notice_status(raw: dict[str, Any]) -> str:
    facts = [Fact.model_validate(item) for item in raw["facts"]]
    return NoticeDraft.model_construct(**{**raw, "facts": facts}).derive_review_status()


def export(store: Store, notice_id: str) -> tuple[NoticeDraft, dict[str, Any]]:
    """Check the record against its PDF, then express it in the team's notice format."""
    draft = store.load(notice_id)
    document = store.document(draft)
    found = errors(check_against_source(draft, document))
    if found:
        raise DraftInvalidError(found)
    return draft, to_contract(draft, document)


def submit(store: Store, api: NoticeApi, notice_id: str) -> dict[str, Any]:
    return api.submit_draft(export(store, notice_id)[1])


def publish(store: Store, api: NoticeApi, notice_id: str) -> dict[str, Any]:
    """Ask the API to publish exactly the clauses that were reviewed here.

    The API's draft must equal the reviewed record, so the list applies to that draft version. If
    a newer draft arrives in between, the API refuses the old version.
    """
    draft, notice = export(store, notice_id)
    blockers = publish_blockers(draft, {fact.factId for fact in carried_facts(draft)})
    if blockers:
        raise DraftInvalidError(blockers)
    current = api.get_notice(notice_id)
    if current["notice"] != notice:
        raise ReviewError("the API holds a different draft; run submit, then publish again")
    if current.get("status") == "PUBLISHED":
        raise ReviewError(f"{notice_id} is already published with this content; nothing was sent")
    return api.request_publication(
        notice_id, current["draftVersion"], current["currentRevision"], reviewed_clauses(draft)
    )


# --- command line ----------------------------------------------------------------------

API_COMMANDS = {"submit", "status", "publish"}


def render(draft: NoticeDraft) -> str:
    lines = [
        f"{draft.noticeId}  {draft.issuer}  issued {draft.issueDate}  "
        f"version {draft.reviewVersion}  [{draft.reviewStatus}]",
        f"source: {draft.source.url}",
    ]
    lines += [f"  ? {question}" for question in draft.openQuestions]
    lines += [f"  ? not understood ({t.anchor}): {t.evidence}" for t in draft.unclassifiedText]
    for fact in draft.facts:
        lines.append(f"\n{fact.factId}  {fact.category}/{fact.topic} = {fact.value}")
        lines.append(f"  {fact.obligation}  [{fact.reviewStatus}]")
        for label, value in (
            ("grades", ", ".join(fact.grade)),
            ("printed as", fact.gradeText),
            ("audience", fact.audience),
            ("effective", fact.effectiveDate),
            ("until", fact.effectiveUntil),
            ("test date", fact.eventDate),
            ("moved from", ", ".join(str(day) for day in fact.previousDates)),
            ("pickup time", fact.pickupTime),
            ("NOT STATED", ", ".join(fact.notStated)),
        ):
            if value:
                lines.append(f"  {label}: {value}")
        lines.append(f'  source: page {fact.page}, {fact.anchor}: "{fact.evidence}"')
        lines += [f"  ? {question}" for question in fact.openQuestions]
        if fact.review:
            note = f": {fact.review.note}" if fact.review.note else ""
            lines.append(f"  {fact.review.action} by {fact.review.reviewer}{note}")
    return "\n".join(lines)


def _print_list(store: Store) -> None:
    for notice_id in store.notice_ids():
        try:
            draft = store.load(notice_id)
        except DraftInvalidError as error:
            print(f"{notice_id}  INVALID\n{error}")
            continue
        done = sum(fact.reviewStatus == "reviewed" for fact in draft.facts)
        print(
            f"{notice_id}  issued {draft.issueDate}  version {draft.reviewVersion}  "
            f"[{draft.reviewStatus}]  {done}/{len(draft.facts)} facts reviewed"
        )
    for notice_id, failure in store.failures().items():
        print(f"{notice_id}  IMPORT FAILED, read by hand: {failure['file']}: {failure['reason']}")


def _print_response(args: argparse.Namespace, response: dict[str, Any]) -> None:
    shown, left_out = shown_fields(args.command, args.notice_id, response)
    if shown.get("mock"):
        print("*** MOCK API RESPONSE: nothing was really submitted or published ***")
    print(json.dumps(shown, indent=2, ensure_ascii=False))
    if left_out:
        print("warning: the reply also had fields we don't know; not shown", file=sys.stderr)


def _api_from_env() -> NoticeApi:
    url = os.environ.get("KSH_API_URL", "")
    if not url:
        raise ReviewError("set KSH_API_URL to the address of the API")
    return NoticeApi(url)


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="notice-review", description=__doc__)
    parser.add_argument("--data-dir", type=Path, default=Path("examples"))
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("list", help="show notices and failed imports")
    ingest = commands.add_parser(
        "ingest", help="extract a PDF from the circulars folder into a draft"
    )
    ingest.add_argument("notice_id")
    ingest.add_argument("file")
    ingest.add_argument("--url", required=True, help="where the school published it")
    ingest.add_argument("--replace", action="store_true", help="replace an unreviewed draft")
    for name, text in (
        ("show", "show every fact with its source"),
        ("validate", "check the draft against its PDF"),
        ("export", "print the notice in the team's API format"),
        ("submit", "send the draft to the API"),
        ("status", "show what the API holds"),
    ):
        commands.add_parser(name, help=text).add_argument("notice_id")
    for name, text in (
        ("confirm", "mark a fact as checked"),
        ("correct", "fix a fact"),
        ("flag", "send a fact back to manual review"),
    ):
        command = commands.add_parser(name, help=text)
        command.add_argument("notice_id")
        command.add_argument("fact_id")
        command.add_argument("--reviewer", required=True)
        command.add_argument("--note", help="required for correct, flag and open questions")
        if name == "correct":
            command.add_argument("--set", action="append", required=True, metavar="FIELD=VALUE")
    request = commands.add_parser("publish", help="ask the API to publish a reviewed draft")
    request.add_argument("notice_id")
    request.add_argument("--reviewer", required=True)
    schema = commands.add_parser("schema", help="regenerate the JSON schema")
    schema.add_argument("path", type=Path)
    return parser


def _run(args: argparse.Namespace) -> int:
    store = Store(args.data_dir)
    if args.command == "list":
        _print_list(store)
    elif args.command == "ingest":
        draft = ingest_notice(
            store, RuleBasedExtractor(), args.notice_id, args.file, args.url, args.replace
        )
        print(render(draft))
    elif args.command == "show":
        print(render(store.load(args.notice_id)))
    elif args.command == "validate":
        draft = store.load(args.notice_id)
        issues = check_against_source(draft, store.document(draft))
        print("\n".join(map(str, issues)) or f"{args.notice_id}: every fact matches its PDF")
        return 1 if errors(issues) else 0
    elif args.command in {"confirm", "correct", "flag"}:
        actions: dict[str, ReviewAction] = {
            "confirm": "confirmed", "correct": "corrected", "flag": "flagged",
        }  # fmt: skip
        changes = parse_assignments(args.set) if args.command == "correct" else None
        draft, issues = review_fact(
            store, args.notice_id, args.fact_id, require_reviewer(args.reviewer),
            actions[args.command], args.note, changes,
        )  # fmt: skip
        print(f"{args.fact_id} {actions[args.command]}; {draft.noticeId} is now version "
              f"{draft.reviewVersion} [{draft.reviewStatus}]")  # fmt: skip
        print("\n".join(str(issue) for issue in issues if issue.path.startswith(args.fact_id)))
    elif args.command == "export":
        draft, notice = export(store, args.notice_id)
        print(json.dumps(notice, indent=2, ensure_ascii=False))
        carried = carried_facts(draft)
        left_out = [fact.factId for fact in draft.facts if fact not in carried]
        print(f"no contract topic for: {', '.join(left_out) or 'none'}", file=sys.stderr)
        team_dates = ", ".join(replay_dates(draft)) or "none"
        print(f"replay window dates, not from the notice: {team_dates}", file=sys.stderr)
    elif args.command == "submit":
        _print_response(args, submit(store, _api_from_env(), args.notice_id))
    elif args.command == "status":
        _print_response(args, _api_from_env().get_notice(args.notice_id))
    elif args.command == "publish":
        require_reviewer(args.reviewer)
        _print_response(args, publish(store, _api_from_env(), args.notice_id))
    elif args.command == "schema":
        write_json_schema(args.path)
        print(f"wrote {args.path}")
    return 0


def main(argv: list[str] | None = None) -> int:
    args = _build_parser().parse_args(argv)
    try:
        return _run(args)
    except (
        ReviewError, DraftInvalidError, DraftProtectedError, UnreadablePdfError, ContractError,
        ApiError, ApiUnavailableError, ApiContractError, ApiSetupError, OSError,
    ) as error:  # fmt: skip
        print(f"error: {error}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        if args.command not in API_COMMANDS:
            raise
        # Its traceback would also print the failed reply that a retry was waiting for.
        print("stopped; run status to see what was saved", file=sys.stderr)
        return 130
    except Exception as error:
        if args.command not in API_COMMANDS:
            if isinstance(error, ValueError):
                print(f"error: {error}", file=sys.stderr)
                return 1
            raise
        # Its text can quote a reply or a token, so show only what it is and where.
        place = traceback.extract_tb(error.__traceback__)[-1]
        print(
            f"error: unexpected {type(error).__name__} "
            f"at {Path(place.filename).name}:{place.lineno}; run status before trying again",
            file=sys.stderr,
        )
        return 1


if __name__ == "__main__":
    sys.exit(main())
