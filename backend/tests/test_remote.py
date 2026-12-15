from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError

from prettylisavpn.devices.preferences import Change, Conflict, Report, Rules, reconcile
from prettylisavpn.devices.remote import router

rules = Rules(mode="all", include=[], exclude=[], automatic=False, methods=[])


def test_reports_do_not_overwrite_pending_changes_or_accept_stale_edits():
    local = Report(available=["wireguard"], rules=rules)
    first = reconcile(None, local)
    changed = rules.model_copy(update={"mode": "exclude", "exclude": [uuid4()]})
    edit = Change(revision=first.revision, rules=changed)
    pending = reconcile(first, edit)
    assert pending.pending and reconcile(pending, local) == pending
    with pytest.raises(Conflict):
        reconcile(pending, edit)
    with pytest.raises(Conflict):
        reconcile(first, Change(revision=1, rules=rules.model_copy(update={"methods": ["vmess"]})))
    ack = reconcile(pending, Report(available=["wireguard"], rules=changed))
    assert not ack.pending and ack.revision == pending.revision


@pytest.mark.parametrize(
    "extra",
    [
        {"masks": ["private.invalid"]},
        {"include": ["private.invalid"]},
        {"methods": ["unknown"]},
        {"methods": ["sstp", "sstp"]},
        {"mode": "proxy"},
    ],
)
def test_preferences_never_contain_domains_or_unbounded_methods(extra):
    with pytest.raises(ValidationError):
        Rules.model_validate(rules.model_dump() | extra)


def test_pairing_and_device_endpoints_require_private_credentials():
    app = FastAPI()
    app.include_router(router)
    app.state.valkey = SimpleNamespace(client=AsyncMock())
    path = f"/devices/{uuid4()}/preferences"
    with TestClient(app) as client:
        assert client.get(path).status_code == 401
        assert (
            client.post(path, json={"revision": 0, "rules": rules.model_dump()}).status_code == 401
        )
        assert (
            client.post(
                "/devices/preferences/sync",
                json={"available": ["wireguard"], "rules": rules.model_dump()},
            ).status_code
            == 401
        )
        assert client.post("/auth/tv/approve", json={"challenge": "f" * 64}).status_code == 401
        assert client.post("/auth/tv/start", json={"installation_id": "bad"}).status_code == 422
        assert client.post("/auth/tv/exchange", json={"secret": "bad"}).status_code == 422
