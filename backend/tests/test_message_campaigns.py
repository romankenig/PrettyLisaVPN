"""Campaign contract, scoped authorization and every operator endpoint."""

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from pydantic import SecretStr, ValidationError
from test_account_messages import document

from prettylisavpn.account_messages.campaign_domain import (
    CampaignError,
    CampaignInput,
    campaign_status,
    campaign_token,
)
from prettylisavpn.account_messages.campaign_router import router
from prettylisavpn.config import Settings

ADMIN = "campaign-administrator-credential-32-characters"
MONITOR = "campaign-monitor-credential-at-least-32-characters"


def campaign_document(**changes):
    return {
        "name": "Campaign",
        "publication": document(
            **{
                "schema_version": 2,
                "dismissal_mode": "ONCE",
                "platforms": {"WINDOWS": {"min_version": "0.31.0"}},
                **changes,
            },
        ),
    }


def operator_headers():
    return {
        "Authorization": f"Bearer {campaign_token(ADMIN)}",
        "X-PrettyLisaVPN-Action": "campaigns",
    }


@pytest.mark.parametrize(
    "changes",
    [
        {"platforms": {"LINUX": {"min_version": "1.0.0"}}},
        {"platforms": {"WINDOWS": {"min_version": "0.30.0"}}},
        {"revision": 2},
        {"schema_version": 1},
    ],
)
def test_campaign_rejects_unsupported_publications(changes):
    data = campaign_document()
    data["publication"].update(changes)
    with pytest.raises(ValidationError):
        CampaignInput.model_validate(data)


def test_campaign_status_distinguishes_draft_withdrawal_schedule_and_expiry():
    now = datetime.now(UTC)
    pub = CampaignInput.model_validate(campaign_document()).publication
    assert campaign_status(None, pub, now) == "DRAFT"
    assert campaign_status(False, pub, now) == "WITHDRAWN"
    assert campaign_status(True, pub, now) == "PUBLISHED"
    assert (
        campaign_status(True, pub.model_copy(update={"starts_at": now + timedelta(hours=1)}), now)
        == "SCHEDULED"
    )
    assert campaign_status(True, pub.model_copy(update={"expires_at": now}), now) == "EXPIRED"


@pytest.fixture
async def api():
    app = FastAPI()
    from prettylisavpn.billing.commerce_routes import router as commerce_router

    app.include_router(commerce_router)
    app.include_router(router)
    service = AsyncMock()
    service.list.return_value = {"items": [], "has_more": False}
    service.get.return_value = {"name": "Campaign"}
    service.create.return_value = uuid4()
    service.test.return_value = uuid4()
    app.state.fleet_settings = Settings(
        _env_file=None,
        fleet_enabled=True,
        fleet_admin_token=SecretStr(ADMIN),
        fleet_monitor_token=SecretStr(MONITOR),
    )
    app.state.message_campaigns = service
    app.state.commerce = service
    service.report.return_value = []
    service.change.return_value = True
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        yield SimpleNamespace(client=client, service=service)


@pytest.mark.parametrize("token", [None, ADMIN, MONITOR, "customer-token"])
async def test_rejects_unscoped_credentials(api, token):
    response = await api.client.get(
        "/admin/message-campaigns", headers={"Authorization": f"Bearer {token}"} if token else {}
    )
    assert response.status_code == 401
    assert response.headers["cache-control"] == "no-store"
    api.service.list.assert_not_called()


@pytest.mark.parametrize(
    "headers",
    [
        {"Authorization": f"Bearer {campaign_token(ADMIN)}"},
        {**operator_headers(), "Sec-Fetch-Site": "cross-site"},
        {**operator_headers(), "Sec-Fetch-Site": "same-site"},
    ],
)
async def test_writes_require_csrf_header_and_reject_cross_site(api, headers):
    response = await api.client.post(
        "/admin/message-campaigns", headers=headers, json=campaign_document()
    )
    assert response.status_code == 403
    api.service.create.assert_not_called()


async def test_every_endpoint_delegates_and_private_errors_hide_input(api):
    root = "/admin/message-campaigns"
    data = campaign_document()
    identity = data["publication"]["id"]
    h = operator_headers()
    assert (await api.client.get(root, headers=h)).status_code == 200
    assert (await api.client.post(root, headers=h, json=data)).status_code == 201
    assert (await api.client.get(f"{root}/{identity}", headers=h)).status_code == 200
    assert (
        await api.client.put(f"{root}/{identity}", headers=h, json={**data, "version": 1})
    ).status_code == 200
    for action in ("publish", "withdraw", "test"):
        body = {"version": 1, **({"user_id": str(uuid4())} if action == "test" else {})}
        assert (
            await api.client.post(f"{root}/{identity}/{action}", headers=h, json=body)
        ).status_code == 200
    for method in ("list", "create", "get", "save", "publish", "withdraw", "test"):
        getattr(api.service, method).assert_awaited_once()
    invalid = await api.client.post(root, headers=h, json={"secret": "do-not-echo"})
    assert invalid.status_code == 422 and "do-not-echo" not in invalid.text
    api.service.publish.side_effect = CampaignError("CAMPAIGN_CHANGED")
    conflict = await api.client.post(f"{root}/{identity}/publish", headers=h, json={"version": 1})
    assert conflict.status_code == 409
    assert conflict.json()["error"]["code"] == "CAMPAIGN_CHANGED"


async def test_commerce_operator_routes(api):
    root = "/admin/message-campaigns/commerce"
    h = operator_headers()
    assert (await api.client.get(root)).status_code == 401
    assert (await api.client.get(root, headers=h)).json() == []
    document = {
        "name": "Test",
        "starts": "2026-01-01T00:00:00Z",
        "ends": "2027-01-01T00:00:00Z",
        "variants": [
            {"name": "A", "weight": 100, "packages": [{"months": 1, "RUB": 39900, "USD": 500}]}
        ],
    }
    assert (await api.client.post(root, headers=h, json=document)).status_code == 201
    assert (
        await api.client.post(
            root + "/change", headers=h, json={"id": str(uuid4()), "action": "stop"}
        )
    ).status_code == 200
