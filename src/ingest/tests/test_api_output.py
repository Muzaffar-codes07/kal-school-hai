"""What the API commands may show: the terminal is recorded, so never a raw reply or a traceback."""

import copy
import json
import re
import socket
import threading
from contextlib import contextmanager

import pytest
from conftest import ROOT, SECRET

from ingest.api_client import (
    ERROR_CODES,
    NEXT_STEPS,
    ApiContractError,
    ApiError,
    ApiUnavailableError,
    NoticeApi,
)
from ingest.api_output import shown_fields
from ingest.review import main

UNEXPECTED = "unexpected reply; run status before trying again, and ask D if it stays"
SIGN_IN = "the AWS sign-in was refused; check the AWS login, then ask D"


def reply(status, body, reason="Reason", headers=""):
    head = f"HTTP/1.1 {status} {reason}\r\nContent-Length: {len(body)}\r\n{headers}\r\n"
    return (head + body).encode()


BROKEN_BODY = f"HTTP/1.1 %d Bad\r\nTransfer-Encoding: chunked\r\n\r\nzz{SECRET}\r\n"


@contextmanager
def raw_server(*replies):
    """Sends these exact bytes, one reply per connection. The mock API can only send valid JSON."""
    received = []
    with socket.create_server(("127.0.0.1", 0)) as server:

        def serve():
            for data in replies:
                connection, _ = server.accept()
                with connection:
                    request = b""
                    while b"\r\n\r\n" not in request:
                        request += connection.recv(65536)
                    head, _, body = request.partition(b"\r\n\r\n")
                    length = re.search(rb"(?i)content-length: (\d+)", head)
                    while len(body) < int(length[1] if length else 0):
                        body += connection.recv(65536)
                    received.append(head + b"\r\n\r\n" + body)
                    connection.sendall(data)

        thread = threading.Thread(target=serve, daemon=True)
        thread.start()
        yield f"http://127.0.0.1:{server.getsockname()[1]}", received
        thread.join(5)
        assert not thread.is_alive(), "the client sent fewer requests than expected"


def test_the_known_codes_are_exactly_those_of_the_contract():
    contract = (ROOT / "contracts/v1.md").read_text(encoding="utf-8")
    rows = re.findall(r"^\| \d{3} \| ([A-Z_, ]+) \|$", contract, re.MULTILINE)
    listed = [code for row in rows for code in row.split(", ")]
    assert len(listed) == len(set(listed)) and set(listed) == ERROR_CODES
    assert set(NEXT_STEPS) <= ERROR_CODES


@pytest.mark.parametrize(
    ("status", "code", "step"),
    [
        (403, "REVIEWER_REQUIRED", "this AWS sign-in is not on the API's reviewer list"),
        (404, "SCHOOL_NOT_FOUND", "the API has no record of the school yet; ask D to set it up"),
        (404, "DRAFT_NOT_FOUND", "the API has no draft of this notice; run submit first"),
        (404, "NOT_FOUND", "no such address; check KSH_API_URL"),
        (
            409,
            "STALE_REVISION",
            "another notice was published first; run status, check the new preview, "
            "then publish again",
        ),
        (
            422,
            "INVALID_NOTICE",
            "the API does not accept this draft; nothing was saved or published",
        ),
        (413, "TOO_LARGE", UNEXPECTED),
    ],
)
def test_a_known_code_is_shown_with_its_next_step_and_nothing_else(terminal, status, code, step):
    body = json.dumps({"error": code, "currentRevision": 4, "debug": f"{SECRET}\nsecond line"})
    with raw_server(reply(status, body, SECRET)) as (url, _):
        assert terminal(url) == (1, "", f"error: API returned {status} {code}\nnext: {step}\n")


@pytest.mark.parametrize(
    "body",
    [
        "",
        f"<html>\n{SECRET}\n</html>",
        json.dumps({"message": f"User: {SECRET} is not authorized"}),
        json.dumps({"error": SECRET}),
        json.dumps({"error": "LEAK"}),
        json.dumps({"error": "SOME_NEW_CODE"}),
        json.dumps({"error": f"NOT_FOUND\n{SECRET}"}),
        json.dumps({"error": [SECRET]}),
        json.dumps([SECRET]),
        "[" * 2000,
    ],
)
@pytest.mark.parametrize(
    ("status", "step"),
    [
        (403, SIGN_IN),
        (404, "no such address; check KSH_API_URL"),
        (429, UNEXPECTED),
        (502, UNEXPECTED),
    ],
)
def test_a_reply_without_a_known_code_is_kept_but_not_shown(terminal, status, step, body):
    data = reply(status, body, SECRET)
    expected = f"API returned {status} (no known error code)\nnext: {step}"
    with raw_server(data, data) as (url, _):
        assert terminal(url) == (1, "", f"error: {expected}\n")
        with pytest.raises(ApiError) as caught:
            NoticeApi(url).get_notice("S20")
    assert str(caught.value) == expected
    assert (caught.value.code, caught.value.detail) == (None, body or SECRET)


def test_a_broken_error_body_keeps_the_status_and_shows_nothing_else(terminal):
    data = (BROKEN_BODY % 502).encode()
    with raw_server(data, data) as (url, _):
        assert terminal(url) == (
            1,
            "",
            f"error: API returned 502 (no known error code)\nnext: {UNEXPECTED}\n",
        )
        with pytest.raises(ApiError) as caught:
            NoticeApi(url).get_notice("S20")
    assert (caught.value.status, caught.value.detail[:30]) == (
        502,
        "unreadable body: IncompleteRea",
    )


def test_a_503_with_a_broken_body_is_retried_like_any_503():
    receipt = {"schoolId": "sanskriti", "noticeId": "S20", "revision": 2}
    replies = ((BROKEN_BODY % 503).encode(), reply(200, json.dumps(receipt)))
    with raw_server(*replies) as (url, received):
        assert NoticeApi(url).request_publication("S20", 1, 1, ["S20-exam"]) == receipt
    assert received[0] == received[1], "a retry must repeat the original request"


@pytest.mark.parametrize(
    ("data", "kind"),
    [
        (f"{SECRET} is not HTTP\r\n\r\n".encode(), "BadStatusLine"),
        (f"HTTP/1.1 abc {SECRET}\r\n\r\n".encode(), "BadStatusLine"),
        (b"", "RemoteDisconnected"),
    ],
)
def test_no_answer_shows_the_kind_of_failure_only(terminal, data, kind):
    with raw_server(data, data) as (url, _):
        assert terminal(url) == (1, "", f"error: GET /notices/S20: no answer ({kind})\n")
        with pytest.raises(ApiUnavailableError) as caught:
            NoticeApi(url).get_notice("S20")
    assert type(caught.value.__cause__).__name__ == kind
    assert (SECRET in str(caught.value.__cause__)) == (SECRET.encode() in data)


def test_a_refused_connection_is_named(terminal):
    with socket.create_server(("127.0.0.1", 0)) as unused:
        port = unused.getsockname()[1]
    assert terminal(f"http://127.0.0.1:{port}") == (
        1,
        "",
        "error: GET /notices/S20: no answer (ConnectionRefusedError)\n",
    )


@pytest.mark.parametrize(
    ("body", "problem"),
    [
        (f"<html>\n{SECRET}</html>", "the response is not JSON"),
        ("[" * 100_000, "the response is not JSON"),
        (json.dumps([SECRET]), "the response is not a JSON object"),
    ],
)
def test_a_success_reply_that_is_not_an_object_is_not_shown(terminal, body, problem):
    data = reply(200, body)
    with raw_server(data, data) as (url, _):
        assert terminal(url) == (1, "", f"error: GET /notices/S20: {problem}\n")
        with pytest.raises(ApiContractError):
            NoticeApi(url).get_notice("S20")


# --- successful replies: only known fields with known values are printed ---


def sample(path):
    return json.loads((ROOT / "contracts" / path).read_text(encoding="utf-8"))


CONFLICT = {
    "day": "2026-01-21", "grade": 8, "topic": "exam", "originalDate": "2026-01-19",
    "evidence": ["S18-exam", "S20-exam"],
}  # fmt: skip
REPLIES = {
    "submit": sample("responses/draft-s20.json"),
    "publish": sample("responses/publish-s20.json"),
    "status": {
        "noticeId": "S20",
        "notice": sample("notices/S20.json"),
        "draftVersion": 1,
        "status": "NEEDS_REVIEW",
        "currentRevision": 1,
        "preview": {
            "grades": [1, 8],
            "topics": ["exam", "lessons"],
            "conflicts": [CONFLICT, {**CONFLICT, "originalDate": None}],
        },
    },
}
LEFT_OUT = "warning: the reply also had fields we don't know; not shown\n"


def printed(reply):
    return json.dumps(reply, indent=2, ensure_ascii=False) + "\n"


def places(value, path=()):
    """The path of every field and list item in a reply, at any depth."""
    items = value.items() if isinstance(value, dict) else enumerate(value)
    for key, item in items:
        yield (*path, key)
        if isinstance(item, dict | list):
            yield from places(item, (*path, key))


def at(value, path):
    for key in path:
        value = value[key]
    return value


def changed(reply, path, value):
    result = copy.deepcopy(reply)
    target = result
    for key in path[:-1]:
        target = target[key]
    target[path[-1]] = value
    return result


@pytest.fixture
def answer(terminal, monkeypatch):
    """The same commands, with a reply handed over directly instead of through a server."""

    def run(command, reply):
        monkeypatch.setattr(NoticeApi, "_call", lambda *_: copy.deepcopy(reply))
        return terminal("http://127.0.0.1:1", command)

    return run


@pytest.mark.parametrize("command", REPLIES)
def test_an_agreed_reply_is_printed_exactly_as_it_came(terminal, command):
    with raw_server(reply(200, json.dumps(REPLIES[command]))) as (url, _):
        assert terminal(url, command) == (0, printed(REPLIES[command]), "")


@pytest.mark.parametrize("notice_id", ["S14", "S18", "S20"])
def test_every_notice_the_api_accepts_can_be_shown(notice_id):
    body = {
        **REPLIES["status"],
        "noticeId": notice_id,
        "notice": sample(f"notices/{notice_id}.json"),
    }
    assert shown_fields("status", notice_id, body) == (body, False)


@pytest.mark.parametrize("command", REPLIES)
def test_unknown_fields_are_left_out_at_every_level(answer, command):
    good = REPLIES[command]
    objects = [()] + [p for p in places(good) if isinstance(at(good, p), dict)]
    for path in objects:
        for extra in (SECRET, f"{SECRET}\nline 2", {"a": {SECRET: [SECRET]}}, [SECRET], 7):
            for name in ("debug", "message", "reviewer", "error", SECRET):
                result = answer(command, changed(good, (*path, name), extra))
                assert result == (0, printed(good), LEFT_OUT), (path, name)


@pytest.mark.parametrize("command", REPLIES)
def test_no_known_field_can_carry_anything_else(answer, command):
    good = REPLIES[command]
    account = 123456789012
    tried = 0
    for path in places(good):
        old = at(good, path)
        planted = [SECRET, f"{old}\n{SECRET}", f"{old} {SECRET}", f"{SECRET}{old}", account]
        for value in [*planted, [SECRET], {SECRET: SECRET}, {"a": [[SECRET]]}, 1.5, True, "\ud800"]:
            if isinstance(old, dict) and isinstance(value, dict):
                continue  # an object with unknown fields only, covered by the missing fields below
            code, out, err = answer(command, changed(good, path, value))
            assert (code, out) == (1, ""), (path, value)
            assert re.fullmatch(r"error: [A-Za-z0-9 /{}().,;]+\n", err), (path, value)
            assert SECRET not in err and str(account) not in err
            tried += 1
    assert tried >= 11 * len(good)


@pytest.mark.parametrize("command", REPLIES)
@pytest.mark.parametrize(
    "body",
    [
        {},
        {"message": SECRET},
        {"error": "INTERNAL_ERROR", "debug": SECRET},
        {"noticeId": "S20"},
        {"draftVersion": 1, "revision": 2, "currentRevision": 1, "notice": {SECRET: SECRET}},
        {"noticeId": "S20", "schoolId": "sanskriti", "draftVersion": "1", "revision": True},
    ],
)
def test_a_200_without_the_agreed_fields_is_not_a_success(terminal, command, body):
    with raw_server(reply(200, json.dumps(body))) as (url, received):
        code, out, err = terminal(url, command)
    assert (code, out) == (1, "") and SECRET not in err
    assert re.fullmatch(
        r"error: (the reply to (submit|publish) has no valid \w+; it is not shown; "
        r"run status to see what was saved|the reply to status has no valid \w+; it is not shown|"
        r"GET /notices/\{id\} must return \w+ \(\w+\))\n",
        err,
    )
    assert len(received) == 1, "an answered request is not sent again"


@pytest.mark.parametrize("command", ["submit", "publish"])
def test_a_reply_about_another_notice_is_not_a_success(answer, command):
    assert answer(command, {**REPLIES[command], "noticeId": "S18"}) == (
        1,
        "",
        f"error: the reply to {command} is about another notice; it is not shown; "
        "run status to see what was saved\n",
    )


@pytest.mark.parametrize("command", REPLIES)
@pytest.mark.parametrize("body", [json.dumps(SECRET), "null", "7", json.dumps([{"a": SECRET}]), ""])
def test_a_success_reply_of_another_type_is_not_shown(terminal, command, body):
    with raw_server(reply(200, body)) as (url, _):
        code, out, err = terminal(url, command)
    assert (code, out) == (1, "")
    assert re.fullmatch(
        r"error: (GET|POST) /notices[/a-zS20]*: the response is not (JSON|a JSON object)\n", err
    )


@pytest.mark.parametrize("place", [f"http://[{SECRET}]/", f"http://127.0.0.1:1/{SECRET}", "//["])
@pytest.mark.parametrize("status", [301, 302, 303, 307, 308])
def test_a_redirect_is_neither_followed_nor_shown(terminal, status, place):
    with raw_server(reply(status, "", SECRET, f"Location: {place}\r\n")) as (url, received):
        assert terminal(url) == (
            1,
            "",
            f"error: API returned {status} (no known error code)\nnext: {UNEXPECTED}\n",
        )
    assert len(received) == 1


def test_stopping_during_a_retry_does_not_print_the_failed_reply(terminal, monkeypatch):
    def stop(_):
        raise KeyboardInterrupt

    monkeypatch.setattr("ingest.api_client.time.sleep", stop)
    with raw_server(f"{SECRET} is not HTTP\r\n\r\n".encode()) as (url, _):
        assert terminal(url, "publish") == (
            130,
            "",
            "stopped; run status to see what was saved\n",
        )


# --- everything else that can go wrong ---


@pytest.mark.parametrize("kind", [RuntimeError, ValueError, KeyError])
def test_an_unexpected_error_shows_its_type_and_place_only(terminal, monkeypatch, kind):
    def fail(*_):
        raise kind(f"{SECRET}\nsecond line") from KeyError(SECRET)

    monkeypatch.setattr(NoticeApi, "get_notice", fail)
    code, out, err = terminal("http://127.0.0.1:1")
    assert (code, out) == (1, "")
    assert re.fullmatch(
        rf"error: unexpected {kind.__name__} at test_api_output\.py:\d+; "
        r"run status before trying again\n",
        err,
    )


def test_an_unexpected_error_outside_the_api_commands_still_has_its_traceback(
    tmp_path, monkeypatch
):
    def fail(*_):
        raise RuntimeError("a bug")

    monkeypatch.setattr("ingest.review._print_list", fail)
    with pytest.raises(RuntimeError, match="a bug"):
        main(["--data-dir", str(tmp_path), "list"])
