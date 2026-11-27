"""Payment diagnostics are optional, isolated and redacted before persistence."""

import asyncio
import json
import os
from datetime import UTC, datetime
from unittest.mock import AsyncMock
from uuid import uuid4

import httpx
import pytest
from pydantic import SecretStr

from prettylisavpn.billing.platega_api import PlategaAPI, PlategaUnavailable
from prettylisavpn.billing.platega_trace import PlategaTrace, body_view, capture, redact
from prettylisavpn.config import Settings
from prettylisavpn.connections import Valkey


def setup_trace(ttl=300):
    cache = AsyncMock()
    account, operation, trace_id = uuid4(), uuid4(), uuid4()
    cache.get.return_value = json.dumps(
        {
            "account_id": str(account),
            "trace_id": str(trace_id),
            "expires_at": datetime.now(UTC).timestamp() + ttl,
        }
    )
    return cache, PlategaTrace(cache, "https://prettylisavpn.com"), account, operation, trace_id


def test_redaction_masks_credentials_metadata_tokens_and_unknown_fields():
    raw = {
        "merchantId": str(uuid4()),
        "X-Secret": "merchant-secret",
        "metadata": {"user_email": "customer@example.org", "userId": str(uuid4())},
        "redirect": "https://checkout.example/secret-path?token=secret-token",
        "paymentDetails": {"amount": 399, "currency": "RUB"},
        "status": "PENDING",
        "message": "secret provider text",
        "card": "4242424242424242",
    }
    result = redact(raw)
    serialized = json.dumps(result)
    for secret in (
        "merchant-secret",
        "customer@example.org",
        "secret-path",
        "secret-token",
        "secret provider text",
        "4242424242424242",
        raw["merchantId"],
    ):
        assert secret not in serialized
    assert result["paymentDetails"] == {"amount": 399, "currency": "RUB"}
    assert result["redirect"]["host"] == "checkout.example"
    assert body_view(b"not JSON") == "[non-JSON body omitted]"
    assert body_view(b"x" * 64001) == "[body omitted: size limit]"
    assert body_view(b'[{"email":"someone@example.org"}]') == "[list omitted]"


@pytest.mark.parametrize("ttl", [-1, 1801])
async def test_expired_or_unbounded_control_never_captures(ttl):
    cache, trace, account, operation, _ = setup_trace(ttl)
    async with trace.operation(account, operation):
        await capture(phase="test")
    cache.eval.assert_not_awaited()


async def test_account_scope_and_concurrent_context_are_isolated():
    cache, trace, account, operation, _ = setup_trace()

    async def run(owner):
        async with trace.operation(owner, operation):
            await asyncio.sleep(0)
            await capture(phase="test")

    await asyncio.gather(run(account), run(uuid4()))
    await capture(phase="outside")
    assert cache.eval.await_count == 1
    assert json.loads(cache.eval.call_args.args[-1])["operation_id"] == str(operation)


async def test_cache_failures_do_not_change_provider_result():
    cache, trace, account, operation, _ = setup_trace()
    cache.eval.side_effect = ConnectionError("private detail")
    async with trace.operation(account, operation):
        await capture(phase="test")
    cache.get.side_effect = ConnectionError("private detail")
    async with trace.operation(account, operation):
        await capture(phase="test")
    assert cache.eval.await_count == 1


@pytest.mark.parametrize("status", [200, 400, 503])
async def test_http_exchange_records_actual_status_and_redacted_bodies(status):
    cache, trace, account, operation, _ = setup_trace()

    def respond(request):
        return httpx.Response(
            status, json={"status": "PENDING", "redirect": "https://checkout.example/?secret=abc"}
        )

    api = PlategaAPI(
        uuid4(), SecretStr("never-log-this-secret"), transport=httpx.MockTransport(respond)
    )
    async with trace.operation(account, operation):
        if status == 200:
            await api._call(
                "POST",
                "/transaction/process",
                body={"metadata": {"user_email": "private@example.org"}},
            )
        else:
            with pytest.raises(PlategaUnavailable):
                await api._call("POST", "/transaction/process")
    records = [json.loads(call.args[-1]) for call in cache.eval.call_args_list]
    assert len(records) == 2
    assert records[0]["phase"] == "request" and records[1]["http_status"] == status
    assert records[0]["request_id"] == records[1]["request_id"]
    assert "never-log-this-secret" not in json.dumps(records)
    assert "private@example.org" not in json.dumps(records)
    assert "secret=abc" not in json.dumps(records)


async def test_transport_error_is_recorded_without_exception_content():
    cache, trace, account, operation, _ = setup_trace()

    def respond(request):
        raise httpx.ReadTimeout("sensitive-url", request=request)

    api = PlategaAPI(
        uuid4(), SecretStr("never-log-this-secret"), transport=httpx.MockTransport(respond)
    )
    async with trace.operation(account, operation):
        with pytest.raises(PlategaUnavailable):
            await api._call("GET", "/transaction/" + str(uuid4()))
    records = [json.loads(call.args[-1]) for call in cache.eval.call_args_list]
    assert records[1]["phase"] == "transport_error"
    assert "sensitive-url" not in json.dumps(records)


@pytest.mark.integration
@pytest.mark.skipif(os.getenv("RUN_INTEGRATION_TESTS") != "1", reason="Requires Valkey")
async def test_real_valkey_retention_cap_and_environment_isolation():
    cache = Valkey(Settings())
    trace = PlategaTrace(cache.client, "https://prettylisavpn.com")
    test_trace = PlategaTrace(cache.client, "https://test.prettylisavpn.com")
    identity, operation = uuid4(), uuid4()
    prefix = trace.prefix + ":" + str(identity)
    try:
        assert trace.control_key != test_trace.control_key
        await cache.client.set(prefix + ":count", 1999, ex=60)
        await trace.append(identity, operation, {"phase": "last"})
        await trace.append(identity, operation, {"phase": "overflow"})
        assert await cache.client.llen(prefix + ":events") == 1
        assert int(await cache.client.get(prefix + ":count")) == 2001
        assert 0 < await cache.client.ttl(prefix + ":events") <= 3600
        assert 0 < await cache.client.ttl(prefix + ":count") <= 3600
    finally:
        await cache.client.delete(prefix + ":events", prefix + ":count")
        await cache.close()
