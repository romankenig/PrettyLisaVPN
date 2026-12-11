"""Target actions are authenticated, unique and independent of dismissal ACKs."""

import asyncio
import os
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select
from test_account_messages_integration import WINDOWS, listing, state  # noqa: F401
from test_device_management_integration import headers

from prettylisavpn.account_messages.model import MessageReceiptRecord, MessageRevisionRecord

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(os.getenv("RUN_INTEGRATION_TESTS") != "1", reason="Needs PostgreSQL"),
]


async def test_close_is_not_target_action_and_account_retries_are_unique(state):  # noqa: F811
    postgres, own, _, android_token, publish, _, client, other_device = state
    message = await publish()
    url = f"/messages/{message.id}/actions"
    body = {"revision": 1, "kind": "PRIMARY"}
    assert (await client.post(url, json=body)).status_code == 401
    assert (await client.post(url, headers=headers(own.access_token), json=body)).status_code == 404
    await listing(client, own.access_token)
    assert (
        await client.post(
            f"/messages/{message.id}/acknowledgements",
            headers=headers(own.access_token),
            json={"revision": 1},
        )
    ).status_code == 200
    async with postgres.session() as session:
        receipt = await session.scalar(
            select(MessageReceiptRecord).where(MessageReceiptRecord.message_id == message.id)
        )
        assert receipt.acknowledged_at is not None and receipt.acted_at is None
    responses = await asyncio.gather(
        client.post(url, headers=headers(own.access_token), json=body),
        other_device.post(url, headers=headers(android_token), json=body),
    )
    assert all(r.status_code == 200 and r.json()["acted"] is True for r in responses)
    async with postgres.session() as session:
        receipts = list(
            await session.scalars(
                select(MessageReceiptRecord).where(MessageReceiptRecord.message_id == message.id)
            )
        )
        assert len(receipts) == 1 and receipts[0].acted_at is not None
        first = receipts[0].acted_at
        revision = await session.get(MessageRevisionRecord, (message.id, 1))
        revision.expires_at = datetime.now(UTC) - timedelta(seconds=1)
        await session.commit()
    assert (await client.post(url, headers=headers(own.access_token), json=body)).status_code == 200
    async with postgres.session() as session:
        receipt = await session.scalar(
            select(MessageReceiptRecord).where(MessageReceiptRecord.message_id == message.id)
        )
        assert receipt.acted_at == first


async def test_repeat_link_action_does_not_dismiss_and_rejects_other_targets(state):  # noqa: F811
    postgres, own, other, _, publish, _, client, _ = state
    message = await publish(
        schema_version=2,
        dismissal_mode="NEXT_VISIT",
        localizations={
            "ru": {
                "title": "News",
                "fallback_text": "News",
                "blocks": [{"type": "paragraph", "text": "News"}],
                "links": [{"label": "Details", "url": "https://example.com"}],
            }
        },
    )
    await listing(
        client, own.access_token, {**WINDOWS, "schema_version": "2", "app_version": "1.1.1"}
    )
    url = f"/messages/{message.id}/actions"
    for body in [
        {"revision": 1, "kind": "CLOSE"},
        {"revision": 1, "kind": "LINK", "url": "https://example.com"},
    ]:
        response = await client.post(url, headers=headers(own.access_token), json=body)
        assert response.status_code == 422 and response.headers["cache-control"] == "no-store"
    assert (
        await client.post(
            url, headers=headers(own.access_token), json={"revision": 1, "kind": "PRIMARY"}
        )
    ).status_code == 409
    assert (
        await client.post(
            url, headers=headers(other.access_token), json={"revision": 1, "kind": "LINK"}
        )
    ).status_code == 404
    assert (
        await client.post(
            url, headers=headers(own.access_token), json={"revision": 1, "kind": "LINK"}
        )
    ).status_code == 200
    async with postgres.session() as session:
        receipt = await session.scalar(
            select(MessageReceiptRecord).where(MessageReceiptRecord.message_id == message.id)
        )
        assert receipt.acted_at is not None and receipt.acknowledged_at is None
    response = await listing(
        client, own.access_token, {**WINDOWS, "schema_version": "2", "app_version": "1.1.1"}
    )
    assert any(item["id"] == str(message.id) for item in response)
