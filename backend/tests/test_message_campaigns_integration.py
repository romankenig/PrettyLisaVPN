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
    MessageReceiptRecord,
    MessageRecord,
    MessageRevisionRecord,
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


async def test_timeline_uses_receipt_times_excludes_tests_and_late_ack(state):
    from prettylisavpn.account_messages.campaign_timeline import campaign_timeline

    service, create, own, other, _ = state
    start = datetime.now(UTC) - timedelta(days=2)
    end = start + timedelta(days=1)
    data = await create()
    identity = data.publication.id
    test_id = await service.test(identity, 1, other.user.id)
    await service.publish(identity, 1)
    async with service.postgres.session() as session, session.begin():
        session.add_all(
            [
                MessageReceiptRecord(
                    user_id=own.user.id,
                    message_id=identity,
                    revision=1,
                    delivered_at=start + timedelta(hours=1),
                    acknowledged_at=start + timedelta(hours=3),
                    acted_at=start + timedelta(hours=4),
                ),
                MessageReceiptRecord(
                    user_id=other.user.id,
                    message_id=identity,
                    revision=1,
                    delivered_at=start + timedelta(hours=2),
                    acknowledged_at=end + timedelta(hours=1),
                    acted_at=end + timedelta(hours=1),
                ),
                MessageReceiptRecord(
                    user_id=other.user.id,
                    message_id=test_id,
                    revision=1,
                    delivered_at=start,
                    acknowledged_at=start,
                    acted_at=start,
                ),
            ]
        )
    async with service.postgres.session() as session:
        timeline = await campaign_timeline(
            session, identity, start, end, end + timedelta(days=1), True
        )
        assert timeline["points"][0]["delivered"] == 0
        assert len(timeline["points"]) == 25
        assert timeline["points"][1]["delivered"] == 1
        assert timeline["points"][3]["acted"] == 0
        assert timeline["points"][4]["acted"] == 1
        assert timeline["points"][-1] == {"at": end, "delivered": 2, "acknowledged": 1, "acted": 1}
        assert all(p["acknowledged"] <= p["delivered"] for p in timeline["points"])
        for point in timeline["points"]:
            assert point["delivered"] == int(point["at"] >= start + timedelta(hours=1)) + int(
                point["at"] >= start + timedelta(hours=2)
            )
        repeated = await campaign_timeline(session, identity, start, None, end, False)
        assert all(p["acknowledged"] is None for p in repeated["points"])
        scheduled = await campaign_timeline(session, identity, end, None, start, True)
        assert scheduled["points"] == []
        partial = await campaign_timeline(
            session, identity, start, None, start + timedelta(hours=1, minutes=30), True
        )
        assert [p["delivered"] for p in partial["points"]] == [0, 1, 1]
        assert partial["points"][-1]["at"] == start + timedelta(hours=1, minutes=30)


async def test_campaign_detail_timeline_starts_at_publication_not_draft(state):
    service, create, own, _, client = state
    data = await create()
    identity = data.publication.id
    assert (await service.get(identity))["timeline"] is None
    await service.publish(identity, 1)
    await messages(client, own)
    await messages(client, own)
    view = await service.get(identity)
    assert view["timeline"]["points"][-1]["delivered"] == 1
    async with service.postgres.session() as session:
        revision = await session.get(MessageRevisionRecord, (identity, 1))
        assert view["timeline"]["starts_at"] == revision.published_at
    assert "timeline" not in next(
        item for item in (await service.list(0))["items"] if item["id"] == identity
    )


async def test_existing_detail_http_serializes_timeline_as_utc(state):
    from fastapi import FastAPI

    from prettylisavpn.account_messages.campaign_router import operator, router

    service, create, _, _, _ = state
    data = await create(starts_at=datetime.now(UTC) + timedelta(days=1))
    await service.publish(data.publication.id, 1)
    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[operator] = lambda: service
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        response = await client.get(f"/admin/message-campaigns/{data.publication.id}")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    timeline = response.json()["timeline"]
    assert datetime.fromisoformat(timeline["starts_at"]).utcoffset() == timedelta(0)
    assert timeline["points"] == []
