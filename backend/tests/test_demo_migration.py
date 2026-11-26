"""The migration transport authenticates, bounds inputs and never exposes identities."""

from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from prettylisavpn.auth.session_service import InvalidSessionError
from prettylisavpn.auth.tokens import InvalidAccessTokenError
from prettylisavpn.demo.domain import (
    DemoMigrationConflictError,
    DemoMigrationForbiddenError,
    DemoUnavailableError,
)
from prettylisavpn.demo.router import router


@pytest.mark.parametrize(
    "failure,status,code",
    [
        (None, 200, None),
        (InvalidAccessTokenError, 401, "invalid_access_token"),
        (InvalidSessionError, 401, "invalid_session"),
        (DemoMigrationForbiddenError, 403, "DEMO_MIGRATION_FORBIDDEN"),
        (DemoMigrationConflictError, 409, "DEMO_MIGRATION_CONFLICT"),
        (DemoUnavailableError, 503, "DEMO_UNAVAILABLE"),
    ],
)
def test_migration_endpoint(failure, status, code):
    app = FastAPI()
    app.include_router(router)
    service = SimpleNamespace(migrate_identity=AsyncMock(side_effect=failure))
    app.state.demo = service
    with TestClient(app) as client:
        path = "/auth/demo/migrate-identity"
        payload = {"device_key": "a" * 64}
        assert client.post(path, json=payload).status_code == 401
        service.migrate_identity.assert_not_awaited()
        headers = {"Authorization": "Bearer private-test-token"}
        assert client.post(path, headers=headers, json={"device_key": "bad"}).status_code == 422
        service.migrate_identity.assert_not_awaited()
        response = client.post(path, headers=headers, json=payload)
        assert response.status_code == status
        assert response.headers["cache-control"] == "no-store"
        assert response.json() == (
            {"status": "linked"} if code is None else {"error": {"code": code}}
        )
        service.migrate_identity.assert_awaited_once_with("private-test-token", "a" * 64)
