"""MOCK of the reviewer routes, for local tests and practice only. NOT Role A's implementation.

It follows contracts/README.md and the sample replies in contracts/. It has no sign-in and decides
nothing about dates or grades. Every reply carries "X-Demo-Mode: role-b-mock" and "mock": true.
Run it with: uv run --project src/ingest python src/ingest/tests/mock_api.py
"""

from __future__ import annotations

import json
import threading
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

BASE = ["v1", "schools", "sanskriti", "notices"]


class MockApi:
    def __init__(self):
        self.revision = 0
        self.drafts = {}
        self.published = {}
        self.receipts = {}
        self.calls = []
        self.lose_next_reply = False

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
        if not key or set(body) != {"draftVersion", "expectedRevision"}:
            return 422, {"error": "INVALID_COMMAND"}
        if key in self.receipts:
            request, receipt = self.receipts[key]
            return (
                (200, receipt) if request == (notice_id, body) else (409, {"error": "KEY_REUSED"})
            )
        if body["expectedRevision"] != self.revision:
            return 409, {"error": "STALE_REVISION", "currentRevision": self.revision}
        draft = self.drafts[notice_id]
        if body["draftVersion"] != draft["draftVersion"] or draft["status"] != "NEEDS_REVIEW":
            return 409, {"error": "STALE_DRAFT"}
        self.revision += 1
        draft["status"] = "PUBLISHED"
        self.published[notice_id] = draft["notice"]
        receipt = {"schoolId": "sanskriti", "noticeId": notice_id, "revision": self.revision}
        self.receipts[key] = ((notice_id, body), receipt)
        return 200, receipt

    def route(self, method, path, body, key):
        parts = path.strip("/").split("/")
        if parts[:4] != BASE:
            return 404, {"error": "NOT_FOUND"}
        rest = parts[4:]
        if method == "POST" and not rest:
            return self.create(body)
        if not rest or rest[0] not in self.drafts:
            return 404, {"error": "DRAFT_NOT_FOUND"}
        if method == "GET" and len(rest) == 1:
            return 200, {**self.drafts[rest[0]], "currentRevision": self.revision}
        if method == "POST" and rest[1:] == ["publish"]:
            return self.publish(rest[0], body, key)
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
