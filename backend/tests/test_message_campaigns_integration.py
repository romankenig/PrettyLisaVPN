"""Real PostgreSQL campaign transactions, client GET/ACK and draft races."""

import asyncio
import os
from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete, select
from test_device_management_integration import FakeDependency, create_state, headers, settings
from test_message_campaigns import campaign_document

from prettylisavpn.account_messages.campaign_domain import (
    CampaignError,
    CampaignInput,
    CampaignUpdate,
)
from prettylisavpn.account_messages.campaign_service import CampaignService
from prettylisavpn.account_messages.model import (
    MessageCampaignRecord,
    MessageCampaignTestRecord,
    MessageRecord,
)
from prettylisavpn.connections import Postgres
from prettylisavpn.main import create_app
from prettylisavpn.users.model import UserRecord

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(os.getenv("RUN_INTEGRATION_TESTS") != "1", reason="Needs PostgreSQL"),
]


@pytest.fixture
async def state():
    config = settings()
    pg = Postgres(config)
    own = await create_state(pg, config, f"campaign-{uuid4()}@example.com")
    other = await create_state(pg, config, f"campaign-other-{uuid4()}@example.com")
    ids = []
    service = CampaignService(pg)

    async def create(**changes):
        data = CampaignInput.model_validate(campaign_document(user_ids=[own.user.id], **changes))
        ids.append(data.publication.id)
        await service.create(data)
        return data

    app = create_app(config, postgres=pg, valkey=FakeDependency(), product_events=AsyncMock())
    try:
        async with app.router.lifespan_context(app):
            async with AsyncClient(
                transport=ASGITransport(app=app), base_url="http://test"
            ) as client:
                yield service, create, own, other, client
    finally:
        async with pg.session() as session, session.begin():
            test_ids = list(
                await session.scalars(
                    select(MessageCampaignTestRecord.message_id).where(
                        MessageCampaignTestRecord.campaign_id.in_(ids)
                    )
                )
            )
            await session.execute(
                delete(MessageRecord).where(MessageRecord.id.in_([*ids, *test_ids]))
            )
            await session.execute(
                delete(MessageCampaignRecord).where(MessageCampaignRecord.id.in_(ids))
            )
            await session.execute(
                delete(UserRecord).where(UserRecord.id.in_([own.user.id, other.user.id]))
            )
        await pg.close()


async def messages(client, user):
    result = await client.get(
        "/messages",
        headers=headers(user.access_token),
        params={"platform": "WINDOWS", "app_version": "1.0.0", "schema_version": 2},
    )
    assert result.status_code == 200
    return result.json()["messages"]


async def test_test_is_private_idempotent_and_excluded_from_main_statistics(state):
    service, create, own, other, client = state
    data = await create()
    identity = data.publication.id
    assert await messages(client, own) == []
    test_id = await service.test(identity, 1, other.user.id)
    assert test_id != identity
    assert await service.test(identity, 1, other.user.id) == test_id
    assert await messages(client, own) == []
    assert [item["id"] for item in await messages(client, other)] == [str(test_id)]
    assert (await service.get(identity))["delivered"] == 0
    await service.publish(identity, 1)
    await service.publish(identity, 1)
    assert await messages(client, other) == []  # main audience preserved, test withdrawn
    assert [item["id"] for item in await messages(client, own)] == [str(identity)]
    await messages(client, own)
    assert (await service.get(identity))["delivered"] == 1
    result = await client.post(
        f"/messages/{identity}/acknowledgements",
        headers=headers(own.access_token),
        json={"revision": 1},
    )
    assert result.status_code == 200
    assert (await service.get(identity))["acknowledged"] == 1
    await service.withdraw(identity, 1)
    await service.publish(identity, 1)  # late retry must not reactivate
    assert (await service.get(identity))["status"] == "WITHDRAWN"
    assert (await service.get(identity))["delivered"] == 1


async def test_edit_race_has_one_winner_and_retires_test(state):
    service, create, own, _, client = state
    data = await create()
    identity = data.publication.id
    await service.test(identity, 1, own.user.id)
    update = CampaignUpdate(**data.model_dump(), version=1)
    outcomes = await asyncio.gather(
        service.save(identity, update), service.save(identity, update), return_exceptions=True
    )
    assert sum(value is None for value in outcomes) == 1
    assert sum(isinstance(value, CampaignError) for value in outcomes) == 1
    assert (await service.get(identity))["version"] == 2
    assert await messages(client, own) == []
    with pytest.raises(CampaignError):
        await service.publish(identity, 1)
    await service.publish(identity, 2)
    with pytest.raises(CampaignError):
        await service.save(identity, CampaignUpdate(**data.model_dump(), version=2))


async def test_expiry_missing_target_and_create_retry(state):
    service, create, own, _, _ = state
    data = await create(expires_at=datetime.now(UTC) - timedelta(seconds=1))
    assert await service.create(data) == data.publication.id
    with pytest.raises(CampaignError) as expired:
        await service.publish(data.publication.id, 1)
    assert expired.value.code == "CAMPAIGN_EXPIRED"
    with pytest.raises(CampaignError) as missing:
        await service.test(data.publication.id, 1, uuid4())
    assert missing.value.code == "CAMPAIGN_RECIPIENT_UNAVAILABLE"
    await service.test(data.publication.id, 1, own.user.id)
    assert len((await service.get(data.publication.id))["tests"]) == 1


async def test_scheduled_repeat_has_no_ack_metric_and_cannot_deliver_early(state):
    service, create, own, _, client = state
    data = await create(
        starts_at=datetime.now(UTC) + timedelta(days=1),
        dismissal_mode="NEXT_VISIT",
        localizations={
            "ru": {
                "title": "Reminder",
                "fallback_text": "Hello",
                "blocks": [{"type": "paragraph", "text": "Hello"}],
            }
        },
    )
    await service.publish(data.publication.id, 1)
    result = await service.get(data.publication.id)
    assert result["status"] == "SCHEDULED"
    assert result["acknowledged"] is None
    assert await messages(client, own) == []
    listing = await service.list(0)
    assert any(item["id"] == data.publication.id for item in listing["items"])
    assert listing["shared_control_plane"] is False
    shared = CampaignService(service.postgres, shared_control_plane=True)
    assert (await shared.list(0))["shared_control_plane"] is True


async def test_conflicting_creation_and_identity_change_do_not_overwrite_draft(state):
    service, create, _, _, _ = state
    data = await create()
    identity = data.publication.id
    with pytest.raises(CampaignError):
        await service.create(data.model_copy(update={"name": "Different"}))
    changed = data.publication.model_copy(update={"id": uuid4()})
    with pytest.raises(CampaignError) as mismatch:
        await service.save(
            identity, CampaignUpdate(name="Different", publication=changed, version=1)
        )
    assert mismatch.value.code == "CAMPAIGN_ID_MISMATCH"
    assert (await service.get(identity))["name"] == data.name
