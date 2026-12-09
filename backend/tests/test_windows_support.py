"""Windows v4 journal shares one wire fixture with the client; v1 stays compatible."""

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


def windows_diagnostics():
    path = (
        Path(__file__).resolve().parents[2]
        / "apps/windows/src/test/fixtures/support-windows-v4.json"
    )
    return json.loads(path.read_text(encoding="utf-8"))


def test_windows_v4_fixture_accepted_by_existing_multipart_endpoint():
    data = windows_diagnostics()
    data["logs"]["events"] *= 50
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
        assert len(service.accept.call_args.args[1].diagnostics.logs.events) == 100


@pytest.mark.parametrize("section", ["root", "logs", "event", "last_failure"])
@pytest.mark.parametrize("field", ["token", "private_key", "url", "dns_query", "message"])
def test_windows_journal_rejects_sensitive_fields(section, field):
    data = windows_diagnostics()
    target = {
        "root": data,
        "logs": data["logs"],
        "event": data["logs"]["events"][0],
        "last_failure": data["logs"]["last_failure"],
    }[section]
    target[field] = "private content"
    with pytest.raises(ValidationError):
        Report.model_validate(report(diagnostics=data))


def test_windows_journal_has_strict_bounds_and_fixed_values():
    for mutate in (
        lambda d: d["logs"].update(events=d["logs"]["events"] * 51),
        lambda d: d["logs"].update(dropped_events=-1),
        lambda d: d["logs"]["events"][0].update(code="raw exception"),
        lambda d: d["logs"]["events"][0].update(method="private hostname"),
        lambda d: d["logs"]["events"][0].update(stage="PRIVATE"),
        lambda d: d["logs"]["events"][0].update(at="2026-12-07T12:00:00+03:00"),
        lambda d: d["logs"]["events"][0].update(duration_ms=-1),
        lambda d: d["logs"]["events"][0].update(http_status_class=503),
        lambda d: d["logs"]["events"][0].update(timeout_ms=120001),
        lambda d: d["logs"]["last_failure"].update(outcome="SUCCESS"),
        lambda d: d.update(schema_version=1),
    ):
        data = windows_diagnostics()
        mutate(data)
        with pytest.raises(ValidationError):
            Report.model_validate(report(diagnostics=data))


async def test_windows_journal_is_a_json_attachment_without_dumping_it_in_mail_body():
    payload = report(diagnostics=windows_diagnostics())
    payload["account_email"] = "account@example.com"
    row = SupportRequestRecord(
        user_id=uuid4(), request_id=uuid4(), payload=payload, created_at=datetime.now(UTC)
    )
    transport = AsyncMock()
    await SupportSmtpMailer(transport).send(row, [])
    message = transport.send.call_args.args[0]
    text = message.get_body(preferencelist=("plain",)).get_content()
    assert "Windows" in text and "Account email: account@example.com" in text
    assert "VPN_DNS_TIMEOUT" not in text
    attachment = list(message.iter_attachments())[0]
    assert attachment.get_filename() == "diagnostics.json"
    assert json.loads(attachment.get_payload(decode=True)) == payload["diagnostics"]


def connection_sample():
    return {
        "environment": "production",
        "day": "2026-12-09",
        "version": "1.0.2",
        "policy": "per-method-25s-v1",
        "method": "wireguard",
        "outcome": "SUCCESS",
        "duration_ms": 9214,
        "timeout_ms": 25000,
        "dropped_stages": 0,
        "stages": [
            {
                "stage": "HTTPS",
                "outcome": "SUCCESS",
                "duration_ms": 2993,
                "timeout_ms": 4000,
                "code": None,
            }
        ]
        * 16,
    }


def test_full_statistics_attachment_is_accepted_by_multipart_endpoint():
    data = windows_diagnostics()
    data["logs"]["events"] *= 50
    data["connection_statistics"] = [connection_sample()] * 200
    parsed = Report.model_validate(report(diagnostics=data))
    assert len(parsed.model_dump_json()) > 262144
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
        assert len(service.accept.call_args.args[1].diagnostics.connection_statistics) == 200


@pytest.mark.parametrize("field", ["url", "token", "account_id", "session_id", "ip", "dns_query"])
def test_statistics_reject_identifiers_and_free_text(field):
    data = windows_diagnostics()
    sample = connection_sample()
    sample[field] = "sensitive"
    data["connection_statistics"] = [sample]
    with pytest.raises(ValidationError):
        Report.model_validate(report(diagnostics=data))


def test_statistics_limits_remain_bounded():
    data = windows_diagnostics()
    data["connection_statistics"] = [connection_sample()] * 201
    with pytest.raises(ValidationError):
        Report.model_validate(report(diagnostics=data))
    data["connection_statistics"] = [connection_sample()]
    data["connection_statistics"][0]["stages"] *= 2
    with pytest.raises(ValidationError):
        Report.model_validate(report(diagnostics=data))
