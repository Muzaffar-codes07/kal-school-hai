"""AWS logins and addresses that don't work: say what to do, and never print them."""

import pytest
from conftest import SECRET

from ingest.api_client import ApiSetupError, NoticeApi
from ingest.review import main

AWS_URL = "https://abc1.execute-api.ap-south-1.amazonaws.com"


@pytest.mark.parametrize("step", ["find the login", "sign the request"])
def test_a_failed_aws_sign_in_names_the_kind_of_failure_only(terminal, monkeypatch, step):
    pytest.importorskip("botocore")
    from botocore.exceptions import CredentialRetrievalError

    def fail(*_):
        raise CredentialRetrievalError(provider="custom-process", error_msg=f"{SECRET}\nline 2")

    def no_network(*_):
        raise AssertionError("nothing may be sent without a signature")

    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "FAKE-TEST-ID")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "fake-test-secret")
    if step == "find the login":
        monkeypatch.setattr("botocore.session.Session.get_credentials", fail)
    else:
        monkeypatch.setattr("botocore.auth.SigV4Auth.add_auth", fail)
    monkeypatch.setattr("ingest.api_client.build_opener", no_network)
    assert terminal(AWS_URL) == (
        1,
        "",
        "error: AWS sign-in failed (CredentialRetrievalError); nothing was sent. "
        "Check AWS_PROFILE, or run: aws login\n",
    )
    with pytest.raises(ValueError, match="sign-in failed") as caught:
        NoticeApi(AWS_URL).get_notice("S20")
    assert SECRET in str(caught.value.__cause__)


def test_a_login_lost_during_a_retry_does_not_say_nothing_was_sent(terminal, monkeypatch):
    """The first try may have published, so the person has to look before doing anything else."""
    signed = []

    def sign_once(method, url, data, headers, region):
        if signed:
            raise ApiSetupError("AWS sign-in failed (Expired); nothing was sent")
        signed.append(url)
        return headers

    def lost_reply(*_, **__):
        raise ConnectionResetError(SECRET)

    monkeypatch.setattr("ingest.api_client.sign", sign_once)
    monkeypatch.setattr("ingest.api_client.time.sleep", lambda _: None)
    monkeypatch.setattr("socket.create_connection", lost_reply)
    assert terminal(AWS_URL, "publish") == (
        1,
        "",
        "error: the AWS login stopped working during a retry, but an earlier try was sent; "
        "run: aws login, then run status\n",
    )
    assert len(signed) == 1


@pytest.mark.parametrize("name", ["AWS_SESSION_TOKEN", "AWS_ACCESS_KEY_ID"])
@pytest.mark.parametrize("damage", ["\nline 2", "\r", "\u2019"])
def test_a_damaged_aws_login_is_not_shown(terminal, monkeypatch, name, damage):
    """Python quotes a header it can't send, and these headers hold the login."""
    pytest.importorskip("botocore")

    def no_network(*_, **__):
        raise AssertionError("nothing may be sent")

    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "FAKE-TEST-ID")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "fake-test-secret")
    monkeypatch.setenv(name, SECRET + damage)
    monkeypatch.setattr("socket.create_connection", no_network)
    for command in ("submit", "status", "publish"):
        assert terminal(AWS_URL, command) == (
            1,
            "",
            "error: the request could not be built; the AWS login may be damaged, run: aws login\n",
        )


@pytest.mark.parametrize(
    "url", [f"http://[{SECRET}]/", f"https://{SECRET}/", f"http://{SECRET}@127.0.0.1.evil/"]
)
def test_a_wrong_api_address_is_not_shown(terminal, url):
    assert terminal(url) == (
        1,
        "",
        "error: the API URL must be localhost or an https AWS API Gateway address\n",
    )


def test_a_wrong_notice_id_is_explained(tmp_path, monkeypatch, capsys):
    monkeypatch.setenv("KSH_API_URL", "http://127.0.0.1:1")
    assert main(["--data-dir", str(tmp_path), "submit", "S-20"]) == 1
    assert "letters and digits only" in capsys.readouterr().err
