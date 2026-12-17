"""Bounded guest admission; clients send app-scoped hashes, never raw hardware IDs."""

from typing import Annotated, Literal, cast

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, Field
from starlette.responses import JSONResponse

from prettylisavpn.auth.router import (
    LoginDeviceResponse,
    LoginSubscriptionResponse,
    LoginUserResponse,
    VerifyOtpResponse,
    bearer_token,
)
from prettylisavpn.auth.service import BlockedUserError
from prettylisavpn.auth.session_service import InvalidSessionError
from prettylisavpn.auth.tokens import InvalidAccessTokenError
from prettylisavpn.demo.domain import (
    DemoMigrationConflictError,
    DemoMigrationForbiddenError,
    DemoRateLimitedError,
    DemoUnavailableError,
)
from prettylisavpn.demo.service import DemoService
from prettylisavpn.devices.domain import DevicePlatform
from prettylisavpn.main_errors import error_response

router = APIRouter(prefix="/auth", tags=["auth"])


def private_error(code: str, status: int) -> JSONResponse:
    response = error_response(code, status)
    response.headers["Cache-Control"] = "no-store"
    return response


class DemoLoginBody(BaseModel):
    platform: Literal["ANDROID", "ANDROID_TV", "WINDOWS", "CHROME_EXTENSION"] = "ANDROID"
    device_key: Annotated[
        str, Field(min_length=64, max_length=64, pattern=r"^[0-9a-f]{64}$", repr=False)
    ]


class DemoMigrationBody(BaseModel):
    device_key: Annotated[
        str, Field(min_length=64, max_length=64, pattern=r"^[0-9a-f]{64}$", repr=False)
    ]


class DemoMigrationResponse(BaseModel):
    status: Literal["linked"] = "linked"


@router.post("/demo/migrate-identity", response_model=DemoMigrationResponse)
async def migrate_demo_identity(
    body: DemoMigrationBody,
    request: Request,
    response: Response,
    token: Annotated[str | None, Depends(bearer_token)],
) -> DemoMigrationResponse | JSONResponse:
    response.headers["Cache-Control"] = "no-store"
    if token is None:
        return private_error("authentication_required", 401)
    service = cast(DemoService | None, request.app.state.demo)
    if service is None:
        return private_error("DEMO_UNAVAILABLE", 503)
    try:
        await service.migrate_identity(token, body.device_key)
    except InvalidAccessTokenError:
        return private_error("invalid_access_token", 401)
    except InvalidSessionError:
        return private_error("invalid_session", 401)
    except BlockedUserError:
        return private_error("user_blocked", 403)
    except DemoMigrationForbiddenError:
        return private_error("DEMO_MIGRATION_FORBIDDEN", 403)
    except DemoMigrationConflictError:
        return private_error("DEMO_MIGRATION_CONFLICT", 409)
    except DemoUnavailableError:
        return private_error("DEMO_UNAVAILABLE", 503)
    return DemoMigrationResponse()


@router.post("/demo", response_model=VerifyOtpResponse)
async def demo_login(
    body: DemoLoginBody, request: Request, response: Response
) -> VerifyOtpResponse | JSONResponse:
    response.headers["Cache-Control"] = "no-store"
    service = cast(DemoService | None, request.app.state.demo)
    if service is None:
        return private_error("DEMO_UNAVAILABLE", 503)
    try:
        result = await service.login(
            body.device_key,
            request.client.host if request.client else "unknown",
            DevicePlatform(body.platform),
        )
    except DemoRateLimitedError:
        return private_error("DEMO_RATE_LIMITED", 429)
    except DemoUnavailableError:
        return private_error("DEMO_UNAVAILABLE", 503)
    except BlockedUserError:
        return private_error("user_blocked", 403)
    return VerifyOtpResponse(
        access_token=result.access_token.token,
        access_token_expires_in=result.access_token.expires_in_seconds,
        refresh_token=result.auth_session.refresh_token,
        refresh_token_expires_at=result.auth_session.session.expires_at,
        session_id=result.auth_session.session.id,
        user=LoginUserResponse(id=result.user.id),
        device=LoginDeviceResponse(
            id=result.device.id,
            installation_id=result.device.installation_id,
            status=result.device.status,
            last_login_at=result.device.last_login_at,
        ),
        subscription=LoginSubscriptionResponse(
            plan=result.subscription.plan, status=result.subscription.status
        ),
    )
