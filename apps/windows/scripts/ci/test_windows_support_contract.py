"""Validate the same lost-connection fixture emitted by the Windows serializer."""

import json
from pathlib import Path

import pytest
from pydantic import ValidationError

from prettylisavpn.support.domain import Diagnostics, WindowsDiagnostics


def test_windows_event_journal_contract():
    path = (
        Path(__file__).resolve().parents[4]
        / "apps/windows/src/test/fixtures/support-windows-v4.json"
    )
    parsed = WindowsDiagnostics.model_validate_json(path.read_text(encoding="utf-8"))
    assert parsed.logs.last_failure.code == "VPN_DNS_TIMEOUT"
    assert len(parsed.logs.events) == 2


def test_windows_lost_connection_diagnostic_contract():
    path = (
        Path(__file__).resolve().parents[4]
        / "apps/windows/src/test/fixtures/support-windows-v1.json"
    )
    payload = json.loads(path.read_text(encoding="utf-8"))
    parsed = Diagnostics.model_validate(payload)
    assert parsed.vpn.failure_code == "CONNECTION_FAILED"
    # Reproduce 0.36.0's rejection without submitting a real support request.
    payload["vpn"]["failure_code"] = "VPN_CONNECTION_LOST"
    with pytest.raises(ValidationError):
        Diagnostics.model_validate(payload)
