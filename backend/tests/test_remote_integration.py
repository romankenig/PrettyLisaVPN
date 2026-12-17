# ruff: noqa: F811
from types import SimpleNamespace
from uuid import uuid4

from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from redis.asyncio import Redis
from test_auth_sessions_integration import create_device, create_user, delete_user
from test_client_vpn_integration import pytestmark, vpn_state  # noqa:F401
from test_fleet import settings
from test_fleet_integration import fleet_state  # noqa:F401

from prettylisavpn.devices.remote import router


async def test_real_pairing_replay_and_pending_policy(vpn_state):
    pg, vpn, _, _, owner = vpn_state
    app = FastAPI()
    app.include_router(router)
    app.state.postgres = pg
    app.state.authenticated_sessions = vpn.auth
    config = settings()
    app.state.fleet_settings = config
    headers = {"Authorization": "Bearer test"}
    async with Redis.from_url(config.valkey_url.get_secret_value(), decode_responses=True) as cache:
        app.state.valkey = SimpleNamespace(client=cache)
        async with AsyncClient(transport=ASGITransport(app=app), base_url="https://test") as client:
            start = await client.post("/auth/tv/start", json={"installation_id": str(uuid4())})
            assert start.headers["cache-control"] == "no-store"
            codes = start.json()
            ttl = await cache.ttl("tv:pair:" + codes["challenge"])
            assert 0 < ttl <= 120
            grant = {"secret": codes["secret"]}
            approval = {"challenge": codes["challenge"]}
            assert (await client.post("/auth/tv/exchange", json=grant)).json() == {"pending": True}
            assert (
                await client.post("/auth/tv/approve", json=approval, headers=headers)
            ).is_success
            assert (
                await client.post("/auth/tv/approve", json=approval, headers=headers)
            ).status_code == 409
            assert (
                await client.post("/auth/tv/exchange", json={"secret": codes["challenge"]})
            ).status_code == 409
            login = await client.post("/auth/tv/exchange", json=grant)
            assert login.json()["user"]["id"] == str(owner.user_id)
            assert login.json()["device"]["id"] != str(owner.device_id)
            assert (await client.post("/auth/tv/exchange", json=grant)).status_code == 409
            path = f"/devices/{owner.device_id}/preferences"
            local = {"mode": "all", "include": [], "exclude": [], "automatic": True, "methods": []}
            report = {"rules": local, "available": ["wireguard"]}
            sync = "/devices/preferences/sync"
            assert (await client.post(sync, json=report, headers=headers)).json()["revision"] == 1
            assert (await client.get(path, headers=headers)).json()["rules"] == local
            change = {"revision": 1, "rules": local | {"automatic": False}}
            assert (await client.post(path, json=change, headers=headers)).json()["pending"]
            assert (await client.post(path, json=change, headers=headers)).status_code == 409
            assert (
                await client.get(f"/devices/{uuid4()}/preferences", headers=headers)
            ).status_code == 404
            other = await create_user(pg, f"foreign-{uuid4()}@example.com")
            try:
                foreign = await create_device(pg, other.id)
                other_path = f"/devices/{foreign.id}/preferences"
                assert (await client.get(other_path, headers=headers)).status_code == 404
                assert (
                    await client.post(other_path, json=change, headers=headers)
                ).status_code == 404
            finally:
                await delete_user(pg, other.id)
            second = (
                await client.post("/auth/tv/start", json={"installation_id": str(uuid4())})
            ).json()
            await cache.delete("tv:pair:" + second["challenge"])
            assert (
                await client.post(
                    "/auth/tv/approve", json={"challenge": second["challenge"]}, headers=headers
                )
            ).status_code == 409
