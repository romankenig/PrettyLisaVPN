"""Publication waits for the matching ready backend, without changing product versions."""

import importlib.util
import io
import json
from pathlib import Path
from unittest.mock import patch
from urllib.error import URLError

import pytest

SPEC = importlib.util.spec_from_file_location(
    "wait_backend", Path(__file__).resolve().parents[2] / "infra/deployment/wait_backend.py"
)
assert SPEC is not None and SPEC.loader is not None
GATE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(GATE)
VERSION = {
    "application_name": "PrettyLisaVPN",
    "application_version": "0.54.0-dev.123+g" + "a" * 40,
    "environment": "development",
}
READY = {"status": "ready", "dependencies": {"postgresql": True, "valkey": True}}


def test_exact_ready_backend():
    assert GATE.matches(VERSION, READY, "0.54.0")
    assert not GATE.matches(VERSION, READY, "0.53.0")
    assert not GATE.matches(VERSION, READY, "0.55.0")


@pytest.mark.parametrize(
    "change",
    [
        {"application_name": "other"},
        {"environment": "sandbox"},
        {"application_version": "0.54.0"},
        {"application_version": "0.54.0-dev.123+gshort"},
        {"application_version": None},
    ],
)
def test_rejects_wrong_identity(change):
    assert not GATE.matches(VERSION | change, READY, "0.54.0")


@pytest.mark.parametrize("ready", [None, [], {}, {"status": "ready"}, READY | {"status": "error"}])
def test_rejects_unready(ready):
    assert not GATE.matches(VERSION, ready, "0.54.0")


def test_waits_through_network_error_and_old_version():
    payloads = [
        URLError("unavailable"),
        io.BytesIO(json.dumps(VERSION | {"application_version": "0.53.0"}).encode()),
        io.BytesIO(json.dumps(READY).encode()),
        io.BytesIO(json.dumps(VERSION).encode()),
        io.BytesIO(json.dumps(READY).encode()),
    ]
    with (
        patch.object(GATE, "urlopen", side_effect=payloads) as request,
        patch.object(GATE.time, "sleep") as sleep,
    ):
        GATE.wait_backend("https://api.example.test", "0.54.0", 60)
    assert request.call_count == 5
    assert sleep.call_count == 2


def test_timeout_fails_closed():
    with (
        patch.object(GATE.time, "monotonic", side_effect=[0, 0, 2, 2]),
        patch.object(GATE.time, "sleep"),
        patch.object(GATE, "urlopen", side_effect=URLError("unavailable")),
        pytest.raises(TimeoutError, match="publication remains blocked"),
    ):
        GATE.wait_backend("https://api.example.test", "0.54.0", 1)


@pytest.mark.parametrize(
    "url", ["http://api.test", "https://a:b@api.test", "https://api.test/path"]
)
def test_invalid_origin(url):
    with pytest.raises(ValueError), patch.object(GATE, "urlopen") as request:
        GATE.wait_backend(url, "0.54.0", 60)
    request.assert_not_called()


@pytest.mark.parametrize(
    "base,platform,client,environment,expected",
    [
        ("1.6.1", "chrome", "1.3.1", "production", "1.6.0"),
        ("1.6.1", "chrome", "1.3.1", "development", None),
        ("1.6.1", "windows", "1.3.1", "production", None),
        ("1.6.1", "", "1.3.1", "production", None),
        ("1.6.1", "chrome", "1.3.0", "production", None),
        ("1.6.1", "chrome", "1.3.2", "production", None),
        ("1.6.2", "chrome", "1.3.1", "production", None),
    ],
)
def test_compatibility_is_scoped_to_approved_release(base, platform, client, environment, expected):
    assert GATE.approved_compatibility_base(base, platform, client, environment) == expected


@pytest.mark.parametrize("version", ["1.6.0", "1.6.1"])
def test_approved_chrome_release_accepts_ready_production_backend(version):
    response = VERSION | {
        "application_version": version + "+g" + "b" * 40,
        "environment": "production",
    }
    with patch.object(
        GATE,
        "urlopen",
        side_effect=[
            io.BytesIO(json.dumps(response).encode()),
            io.BytesIO(json.dumps(READY).encode()),
        ],
    ):
        GATE.wait_backend("https://api.example.test", "1.6.1", 1, "production", "1.6.0")


@pytest.mark.parametrize(
    "response,ready",
    [
        (VERSION | {"application_version": "1.6.0-dev.123+g" + "b" * 40}, READY),
        (
            VERSION | {"application_version": "1.5.9+g" + "b" * 40, "environment": "production"},
            READY,
        ),
        (
            VERSION | {"application_version": "1.6.2+g" + "b" * 40, "environment": "production"},
            READY,
        ),
        (
            VERSION | {"application_version": "1.6.0+g" + "b" * 40, "environment": "production"},
            READY | {"status": "error"},
        ),
        (
            VERSION | {"application_version": "1.6.0+g" + "b" * 40, "environment": "production"},
            {"status": "ready", "dependencies": {"postgresql": True, "valkey": False}},
        ),
    ],
)
def test_compatibility_keeps_identity_version_and_health_checks(response, ready):
    with (
        patch.object(GATE.time, "monotonic", side_effect=[0, 0, 2, 2]),
        patch.object(GATE.time, "sleep"),
        patch.object(
            GATE,
            "urlopen",
            side_effect=[
                io.BytesIO(json.dumps(response).encode()),
                io.BytesIO(json.dumps(ready).encode()),
            ],
        ),
        pytest.raises(TimeoutError),
    ):
        GATE.wait_backend("https://api.example.test", "1.6.1", 1, "production", "1.6.0")
