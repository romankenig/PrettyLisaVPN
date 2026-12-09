"""Owned closed client leases survive sanitization; foreign IDs never leave the API."""

import os
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from sqlalchemy import delete
from test_fleet_integration import fleet_state  # noqa: F401
from test_support import report
from test_support_integration import submit, support_state  # noqa: F401
from test_windows_support import connection_sample, windows_diagnostics

from prettylisavpn.client_vpn.model import ClientLeaseRecord
from prettylisavpn.support.model import SupportRequestRecord

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(os.getenv("RUN_INTEGRATION_TESTS") != "1", reason="Needs PostgreSQL"),
]


async def test_windows_journal_ownership_idempotency_and_closed_session(support_state, fleet_state):  # noqa: F811
    postgres, own, other, _, client = support_state
    _, _, nodes = fleet_state
    now = datetime.now(UTC)
    identifiers = [uuid4(), uuid4()]
    try:
        async with postgres.session() as session, session.begin():
            for index, account in enumerate((own, other)):
                session.add(
                    ClientLeaseRecord(
                        id=identifiers[index],
                        request_id=uuid4(),
                        user_id=account.user.id,
                        device_id=account.devices[0].id,
                        auth_session_id=account.sessions[0].session.id,
                        node_id=nodes[0],
                        country="DE",
                        method="wireguard",
                        public_key="A" * 43 + "=",
                        address=f"10.88.1.{index + 2}/32",
                        status="CLOSED",
                        is_free=False,
                        plan_snapshot="PREMIUM",
                        created_at=now,
                        expires_at=now + timedelta(days=1),
                        heartbeat_at=now,
                        activated_at=now,
                        removed_at=now,
                        disconnected_at=now,
                        next_attempt_at=now,
                    )
                )
        data = report(diagnostics=windows_diagnostics())
        diagnostic = data["diagnostics"]
        diagnostic["connection_statistics"] = [connection_sample()]
        diagnostic["vpn"]["session_id"] = str(identifiers[0])
        diagnostic["logs"]["events"][0]["session_id"] = str(identifiers[0])
        diagnostic["logs"]["events"][1]["session_id"] = str(identifiers[1])
        diagnostic["logs"]["last_failure"]["session_id"] = str(identifiers[1])
        first = await submit(client, own.access_token, data, screenshots=False)
        assert first.status_code == 202
        assert (
            await submit(client, own.access_token, data, screenshots=False)
        ).json() == first.json()
        async with postgres.session() as session:
            row = await session.get(SupportRequestRecord, (own.user.id, UUID(data["request_id"])))
            saved = row.payload["diagnostics"]
            assert saved["connection_statistics"] == [connection_sample()]
            assert saved["vpn"]["session_id"] == str(identifiers[0])
            assert saved["logs"]["events"][0]["session_id"] == str(identifiers[0])
            assert saved["logs"]["events"][1]["session_id"] is None
            assert saved["logs"]["last_failure"]["session_id"] is None
        diagnostic["logs"]["events"][0]["duration_ms"] += 1
        assert (await submit(client, own.access_token, data, screenshots=False)).status_code == 409
    finally:
        async with postgres.session() as session, session.begin():
            await session.execute(
                delete(ClientLeaseRecord).where(ClientLeaseRecord.id.in_(identifiers))
            )
