"""Chrome diagnostic allowlist and backwards-compatible multipart support API."""

import asyncio
import json
from datetime import UTC, datetime
from pathlib import Path
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from test_support import client_service, report

from prettylisavpn.auth.session_service import AccessIdentity
from prettylisavpn.support.delivery import SupportSmtpMailer
from prettylisavpn.support.domain import Receipt, Report
from prettylisavpn.support.model import SupportRequestRecord


def chrome_diagnostics():
    path = (
        Path(__file__).resolve().parents[2]
        / "apps/chrome-extension/fixtures/support-chrome-v3.json"
    )
    return json.loads(path.read_text(encoding="utf-8"))


def test_chrome_fixture_is_accepted_by_existing_multipart_endpoint():
    data = chrome_diagnostics()
    data["events"] *= 100
    parsed = Report.model_validate(report(diagnostics=data))
    app = client_service()
    with TestClient(app) as client:
        service = AsyncMock()
        service.auth.authenticate.return_value = AccessIdentity(uuid4(), uuid4(), uuid4())
        service.upload_slots = asyncio.Semaphore(1)
        service.accept.return_value = Receipt(request_id=parsed.request_id, status="ACCEPTED")
        app.state.support = service
        response = client.post(
            "/support/requests",
            headers={"Authorization": "Bearer synthetic"},
            files={"report": (None, parsed.model_dump_json())},
        )
        assert response.status_code == 202
        assert service.accept.call_args.args[1].diagnostics.platform == "CHROME_EXTENSION"


@pytest.mark.parametrize("section", ["root", "vpn", "event"])
@pytest.mark.parametrize(
    "field", ["access_token", "proxy_password", "url", "dns_queries", "message"]
)
def test_chrome_rejects_unapproved_sensitive_fields(section, field):
    data = chrome_diagnostics()
    target = data if section == "root" else data["vpn"] if section == "vpn" else data["events"][0]
    target[field] = "must-not-be-accepted"
    with pytest.raises(ValidationError):
        Report.model_validate(report(diagnostics=data))


def test_chrome_events_are_bounded_fixed_codes_and_utc():
    for mutate in (
        lambda d: d["events"][0].update(code="arbitrary error text"),
        lambda d: d["events"][0].update(phase="invented"),
        lambda d: d["events"][0].update(at="2026-11-30T12:00:00+03:00"),
        lambda d: d.update(events=d["events"] * 101),
        lambda d: d.update(collected_at="2026-11-30T12:00:00"),
        lambda d: d.update(schema_version=1),
    ):
        data = chrome_diagnostics()
        mutate(data)
        with pytest.raises(ValidationError):
            Report.model_validate(report(diagnostics=data))


async def test_chrome_mail_has_editable_reply_and_diagnostic_attachment():
    payload = report(diagnostics=chrome_diagnostics())
    payload["account_email"] = "account@example.com"
    row = SupportRequestRecord(
        user_id=uuid4(), request_id=uuid4(), payload=payload, created_at=datetime.now(UTC)
    )
    transport = AsyncMock()
    await SupportSmtpMailer(transport).send(row, [])
    message = transport.send.call_args.args[0]
    assert message["Reply-To"] == "reply@example.com"
    text = message.get_body(preferencelist=("plain",)).get_content()
    assert "Account email: account@example.com" in text
    assert "Chrome" in text
    attachment = list(message.iter_attachments())[0]
    assert attachment.get_filename() == "diagnostics.json"
    assert json.loads(attachment.get_payload(decode=True)) == payload["diagnostics"]
