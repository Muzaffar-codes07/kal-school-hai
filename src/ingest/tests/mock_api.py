"""MOCK of the reviewer routes, for local tests and practice only. NOT Role A's implementation.

It follows the publish contract in contracts/v1.md: the same checks, in the same order, with the
same error codes. It has no real sign-in (`signed_in` only plays one) and decides nothing about
dates or grades. Every reply carries "X-Demo-Mode: role-b-mock" and "mock": true.
Run it with: uv run --project src/ingest python src/ingest/tests/mock_api.py
"""

from __future__ import annotations

import json
import re
import threading
from contextlib import contextmanager
from datetime import UTC, datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

BASE = ["v1", "schools", "sanskriti", "notices"]
COMMAND = {"draftVersion", "expectedRevision", "reviewedClauses"}
CLAUSE_ID = re.compile(r"[A-Za-z0-9_-]{1,64}")


def _valid_command(body, key):
    """The shape only. Whether the list fits the draft is checked later."""
    if not key or not isinstance(body, dict) or set(body) != COMMAND:
        return False
    version, revision, clauses = (
        body["draftVersion"], body["expectedRevision"], body["reviewedClauses"],
    )  # fmt: skip
    return (
        type(version) is int and version > 0
        and type(revision) is int and revision >= 0
        and isinstance(clauses, list) and len(clauses) <= 50
        and all(isinstance(item, str) and CLAUSE_ID.fullmatch(item) for item in clauses)
    )  # fmt: skip


class MockApi:
    def __init__(self):
        self.revision = 0
        self.drafts = {}
        self.published = {}
        self.reviews = {}  # revision -> what the API records about the review
        self.receipts = {}
        self.calls = []
        self.publish_requests = []  # (key, body) exactly as they arrived
        self.signed_in = True
        self.lose_next_reply = False
        self.fail_next = []  # (status, code) replies to give before doing any work

    def create(self, notice):
        if "approv" in json.dumps(notice).lower():
            return 422, {"error": "INVALID_NOTICE"}
        notice_id = notice["document"]
        version = self.drafts.get(notice_id, {"draftVersion": 0})["draftVersion"] + 1
        self.drafts[notice_id] = {
            "noticeId": notice_id,
            "draftVersion": version,
            "status": "NEEDS_REVIEW",
            "notice": notice,
        }
        return 201, {"noticeId": notice_id, "draftVersion": version}

    def publish(self, notice_id, body, key):
        self.publish_requests.append((key, body))
        if not _valid_command(body, key):
            return 422, {"error": "INVALID_COMMAND"}
        version, expected = body["draftVersion"], body["expectedRevision"]
        clauses = sorted(body["reviewedClauses"])  # the order never matters, duplicates do
        request = (notice_id, version, expected, clauses)
        if key in self.receipts:
            saved, receipt = self.receipts[key]
            return (200, receipt) if saved == request else (409, {"error": "KEY_REUSED"})
        if notice_id not in self.drafts:
            return 404, {"error": "DRAFT_NOT_FOUND"}
        draft = self.drafts[notice_id]
        stale_revision = 409, {"error": "STALE_REVISION", "currentRevision": self.revision}
        if expected > self.revision:
            return stale_revision
        if version > draft["draftVersion"]:
            return 409, {"error": "STALE_DRAFT"}
        if expected != self.revision:
            return stale_revision
        if version != draft["draftVersion"] or draft["status"] != "NEEDS_REVIEW":
            return 409, {"error": "STALE_DRAFT"}
        if clauses != sorted(clause["id"] for clause in draft["notice"]["clauses"]):
            return 422, {"error": "REVIEW_INCOMPLETE"}
        self.revision += 1
        draft["status"] = "PUBLISHED"
        self.published[notice_id] = draft["notice"]
        self.reviews[self.revision] = {
            "draftVersion": version, "clauses": clauses, "at": datetime.now(UTC).isoformat(),
        }  # fmt: skip
        receipt = {"schoolId": "sanskriti", "noticeId": notice_id, "revision": self.revision}
        self.receipts[key] = (request, receipt)
        return 200, receipt

    def route(self, method, path, body, key):
        parts = path.strip("/").split("/")
        if parts[:4] != BASE:
            return 404, {"error": "NOT_FOUND"}
        rest = parts[4:]
        if not self.signed_in:
            return 403, {"error": "REVIEWER_REQUIRED"}
        if self.fail_next:
            status, code = self.fail_next.pop(0)
            return status, {"error": code}
        if method == "POST" and not rest:
            return self.create(body)
        if method == "POST" and rest[1:] == ["publish"]:
            return self.publish(rest[0], body, key)
        if method == "GET" and len(rest) == 1:
            if rest[0] not in self.drafts:
                return 404, {"error": "DRAFT_NOT_FOUND"}
            return 200, {**self.drafts[rest[0]], "currentRevision": self.revision}
        return 404, {"error": "NOT_FOUND"}


def _handler(api):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def _handle(self):
            length = int(self.headers.get("Content-Length") or 0)
            body = json.loads(self.rfile.read(length)) if length else None
            api.calls.append((self.command, self.path))
            key = self.headers.get("Idempotency-Key")
            status, reply = api.route(self.command, self.path, body, key)
            if api.lose_next_reply:
                api.lose_next_reply = False
                self.close_connection = True
                return
            payload = json.dumps({**reply, "mock": True}).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("X-Demo-Mode", "role-b-mock")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

        do_GET = do_POST = _handle

    return Handler


@contextmanager
def running_mock(port=0):
    api = MockApi()
    server = ThreadingHTTPServer(("127.0.0.1", port), _handler(api))
    thread = threading.Thread(target=server.serve_forever, args=(0.02,), daemon=True)
    thread.start()
    try:
        yield api, f"http://127.0.0.1:{server.server_address[1]}"
    finally:
        server.shutdown()
        server.server_close()


if __name__ == "__main__":
    with running_mock(8099) as (_, url):
        print(f"MOCK reviewer API on {url} - Ctrl+C to stop. Nothing here is really published.")
        try:
            threading.Event().wait()
        except KeyboardInterrupt:
            pass
