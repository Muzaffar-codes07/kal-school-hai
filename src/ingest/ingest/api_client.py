"""HTTP client for the reviewer routes in contracts/v1.md. Role A owns that contract.

Publishing sends `reviewedClauses`: the clause IDs a person checked in this exact draft version.
The API compares them with the draft it holds, and records them with the AWS sign-in it sees.
"""

from __future__ import annotations

import json
import re
import time
import uuid
from dataclasses import dataclass
from http.client import HTTPException
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from ingest.contract import SCHOOL_ID

BASE_PATH = f"/v1/schools/{SCHOOL_ID}"
TIMEOUT_SECONDS = 10
PUBLISH_ATTEMPTS = 3
RETRY_WAIT_SECONDS = 0.5
MAX_RESPONSE_BYTES = 5 * 1024 * 1024
LOCAL_HOSTS = frozenset({"localhost", "127.0.0.1", "::1"})
_AWS_HOST = re.compile(r"[a-z0-9]+\.execute-api\.(?P<region>[a-z0-9-]+)\.amazonaws\.com")


# Every error code in contracts/v1.md. Nothing else from an error reply is ever shown.
ERROR_CODES = frozenset(
    "BAD_JSON REVIEWER_REQUIRED NOT_FOUND SCHOOL_NOT_FOUND DRAFT_NOT_FOUND EVIDENCE_NOT_FOUND "
    "STALE_REVISION STALE_DRAFT KEY_REUSED TOO_LARGE INVALID_REQUEST UNSUPPORTED_DAY "
    "INVALID_NOTICE INVALID_COMMAND REVIEW_INCOMPLETE INTERNAL_ERROR STORE_UNAVAILABLE".split()
)
# What the person publishing should do next.
NEXT_STEPS = {
    "REVIEWER_REQUIRED": "this AWS sign-in is not on the API's reviewer list",
    "INVALID_COMMAND": "the API does not accept this request format; nothing was published",
    "INVALID_NOTICE": "the API does not accept this draft; nothing was saved or published",
    "NOT_FOUND": "no such address; check KSH_API_URL",
    "SCHOOL_NOT_FOUND": "the API has no record of the school yet; ask D to set it up",
    "DRAFT_NOT_FOUND": "the API has no draft of this notice; run submit first",
    "REVIEW_INCOMPLETE": "the reviewed clauses are not exactly those of this draft; "
    "nothing was published",
    "STALE_DRAFT": "the API holds a newer draft, or this one is already published; run status, "
    "review what changed and submit again",
    "STALE_REVISION": "another notice was published first; run status, check the new preview, "
    "then publish again",
    "KEY_REUSED": "this draft was already published with a different request; run status",
    "INTERNAL_ERROR": "unexpected API error; run status before trying again",
    "STORE_UNAVAILABLE": "the API could not reach its storage; run the same command again",
}
# For replies without a code from the contract, usually from the gateway in front of the API.
GATEWAY_STEPS = {
    403: "the AWS sign-in was refused; check the AWS login, then ask D",
    404: "no such address; check KSH_API_URL",
}
UNKNOWN_STEP = "unexpected reply; run status before trying again, and ask D if it stays"


class ApiError(Exception):
    """The API answered with an error. `status` is the HTTP status, `code` the contract's name.

    The message shows only these two and the next step, and only codes from the contract. The
    reply itself stays in `detail` and is never shown: a gateway can put account details or a
    whole web page in it, and the terminal may be recorded.
    """

    def __init__(self, status: int, detail: str) -> None:
        try:
            body = json.loads(detail)
        except (ValueError, RecursionError):
            body = None
        code = body.get("error") if isinstance(body, dict) else None
        self.status = status
        self.code = code if isinstance(code, str) and code in ERROR_CODES else None
        self.detail = detail
        if self.code:
            step = NEXT_STEPS.get(self.code, UNKNOWN_STEP)
        else:
            step = GATEWAY_STEPS.get(status, UNKNOWN_STEP)
        shown = self.code or "(no known error code)"
        super().__init__(f"API returned {status} {shown}\nnext: {step}")


class ApiUnavailableError(Exception):
    """No answer, so the outcome is unknown."""


class ApiContractError(Exception):
    """The API answered with something other than the agreed contract."""


class ApiSetupError(ValueError):
    """This request could not be made, usually because of the AWS login, and was not sent.

    Its text is always ours. Python's own ValueErrors can quote a token or an address, so the
    command line never shows those.
    """


class _NoRedirects(HTTPRedirectHandler):
    """Following a redirect would send a signed request to another address.

    The address is not even read: urllib quotes an invalid one in its error.
    """

    def http_error_302(self, *args: Any, **kwargs: Any) -> None:
        return None

    http_error_301 = http_error_303 = http_error_307 = http_error_308 = http_error_302


def publish_key(notice_id: str, draft_version: int, expected_revision: int) -> str:
    """The same request always gets the same key, so a retry cannot publish twice.

    The reviewed clauses are left out on purpose: the API then refuses a changed list under a key
    that was already used (KEY_REUSED), instead of seeing a new request.
    """
    name = f"kal-school-hai:{SCHOOL_ID}/{notice_id}/{draft_version}/{expected_revision}"
    return str(uuid.uuid5(uuid.NAMESPACE_URL, name))


@dataclass(frozen=True)
class NoticeApi:
    """Signs requests with the reviewer's own AWS login. On localhost nothing is signed."""

    base_url: str

    def __post_init__(self) -> None:
        try:
            parts = urlsplit(self.base_url)
            local = parts.scheme == "http" and parts.hostname in LOCAL_HOSTS
            allowed = local or (parts.scheme == "https" and self._region() is not None)
        except ValueError:  # not readable as an address
            allowed = False
        if not allowed:
            raise ApiSetupError("the API URL must be localhost or an https AWS API Gateway address")

    def _region(self) -> str | None:
        match = _AWS_HOST.fullmatch(urlsplit(self.base_url).hostname or "")
        return match["region"] if match else None

    def submit_draft(self, notice: dict[str, Any]) -> dict[str, Any]:
        """POST /notices. The reply holds the draftVersion that the server assigned."""
        return self._call("POST", "/notices", notice)

    def get_notice(self, notice_id: str) -> dict[str, Any]:
        """GET /notices/{id}"""
        body = self._call("GET", f"/notices/{quote(notice_id, safe='')}")
        for name, kind in (("notice", dict), ("draftVersion", int), ("currentRevision", int)):
            if not isinstance(body.get(name), kind) or isinstance(body.get(name), bool):
                raise ApiContractError(f"GET /notices/{{id}} must return {name} ({kind.__name__})")
        return body

    def request_publication(
        self,
        notice_id: str,
        draft_version: int,
        expected_revision: int,
        reviewed_clauses: list[str],
    ) -> dict[str, Any]:
        """POST /notices/{id}/publish. A lost reply or a 503 is retried with the same key and body.

        The body has no reviewer field: the server takes the identity from the sign-in.
        """
        path = f"/notices/{quote(notice_id, safe='')}/publish"
        body = {
            "draftVersion": draft_version,
            "expectedRevision": expected_revision,
            "reviewedClauses": list(reviewed_clauses),
        }
        headers = {"Idempotency-Key": publish_key(notice_id, draft_version, expected_revision)}
        for attempt in range(1, PUBLISH_ATTEMPTS + 1):
            try:
                return self._call("POST", path, body, headers)
            except ApiSetupError as error:
                if attempt == 1:
                    raise
                # The login can expire between tries, and an earlier try may have published.
                raise ApiUnavailableError(
                    "the AWS login stopped working during a retry, but an earlier try was sent; "
                    "run: aws login, then run status"
                ) from error
            except (ApiUnavailableError, ApiError) as error:
                refused = isinstance(error, ApiError) and error.status != 503
                if refused or attempt == PUBLISH_ATTEMPTS:
                    raise
                time.sleep(RETRY_WAIT_SECONDS * attempt)
        raise AssertionError("unreachable")

    def _call(
        self,
        method: str,
        path: str,
        body: dict[str, Any] | None = None,
        extra_headers: dict[str, str] | None = None,
    ) -> dict[str, Any]:
        url = self.base_url.rstrip("/") + BASE_PATH + path
        data = None if body is None else json.dumps(body).encode()
        headers = {"Accept": "application/json", **(extra_headers or {})}
        if data is not None:
            headers["Content-Type"] = "application/json"
        region = self._region()
        if region:
            headers = sign(method, url, data, headers, region)
        request = Request(url, method=method, data=data, headers=headers)  # noqa: S310
        try:
            with build_opener(_NoRedirects).open(request, timeout=TIMEOUT_SECONDS) as response:
                payload = response.read(MAX_RESPONSE_BYTES)
        except HTTPError as error:
            raise ApiError(error.code, _error_detail(error)) from error
        except (OSError, HTTPException) as error:
            # Only the kind of failure: its text can quote what the server sent.
            kind = type(_cause(error)).__name__
            raise ApiUnavailableError(f"{method} {path}: no answer ({kind})") from error
        except ValueError as error:
            # http.client refuses a header with a line break, and quotes it: it can be a token.
            raise ApiSetupError(
                "the request could not be built; the AWS login may be damaged, run: aws login"
            ) from error
        try:
            decoded = json.loads(payload)
        except (ValueError, RecursionError) as error:
            raise ApiContractError(f"{method} {path}: the response is not JSON") from error
        if not isinstance(decoded, dict):
            raise ApiContractError(f"{method} {path}: the response is not a JSON object")
        return decoded


def _error_detail(error: HTTPError) -> str:
    """The body of an error reply. The status is known, so a broken body must not hide it."""
    try:
        detail = error.read(2000).decode("utf-8", "replace").strip()
    except (OSError, HTTPException) as broken:
        return f"unreadable body: {broken!r}"
    return detail or str(error.reason)


def _cause(error: Exception) -> Exception:
    """urllib wraps most connection errors in URLError, which says nothing by itself."""
    wrapped = error.reason if isinstance(error, URLError) else None
    return wrapped if isinstance(wrapped, Exception) else error


def sign(
    method: str, url: str, data: bytes | None, headers: dict[str, str], region: str
) -> dict[str, str]:
    """AWS Signature Version 4, with whatever AWS login the reviewer already has."""
    try:
        from botocore.auth import SigV4Auth
        from botocore.awsrequest import AWSRequest
        from botocore.session import Session
    except ImportError as error:
        raise ApiSetupError(
            "AWS sign-in needs: uv sync --project src/ingest --extra aws"
        ) from error
    request = AWSRequest(method=method, url=url, data=data, headers=headers)
    try:
        credentials = Session().get_credentials()
        if credentials is not None:
            SigV4Auth(credentials, "execute-api", region).add_auth(request)
    except Exception as error:  # botocore raises many unrelated types; some quote account details
        kind = type(error).__name__
        raise ApiSetupError(
            f"AWS sign-in failed ({kind}); nothing was sent. Check AWS_PROFILE, or run: aws login"
        ) from error
    if credentials is None:
        raise ApiSetupError("no AWS login found; run: aws login")
    return dict(request.headers.items())
