"""Transport for TV pairing and remote preferences."""

from typing import Annotated, cast
from uuid import UUID

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from redis.exceptions import RedisError
from sqlalchemy.exc import SQLAlchemyError
from starlette.responses import JSONResponse

from prettylisavpn.auth.router import bearer_token, login_response
from prettylisavpn.auth.service import BlockedUserError
from prettylisavpn.auth.session_service import (
    AccessIdentity,
    AuthenticatedSessionHandler,
    AuthServiceUnavailableError,
    InvalidSessionError,
    RevokedDeviceError,
)
from prettylisavpn.auth.tokens import InvalidAccessTokenError
from prettylisavpn.devices.pairing import Pairing, RateLimit, issue_tv
from prettylisavpn.devices.preferences import Change, Conflict, Report, UnknownTarget, preferences
from prettylisavpn.main_errors import error_response

router = APIRouter(tags=["devices"])
Token = Annotated[str | None, Depends(bearer_token)]
Code = Annotated[str, Field(pattern="^[0-9a-f]{64}$", repr=False)]


class Start(BaseModel):
    installation_id: UUID


class Approval(BaseModel):
    challenge: Code


class Exchange(BaseModel):
    secret: Code


def private(data: object) -> JSONResponse:
    return JSONResponse(data, headers={"Cache-Control": "no-store"})


async def authenticate(request: Request, token: str | None) -> AccessIdentity:
    if not token:
        raise InvalidSessionError
    service = cast(AuthenticatedSessionHandler, request.app.state.authenticated_sessions)
    return await service.authenticate(token)


def failure(exc: Exception) -> JSONResponse:
    if isinstance(exc, Conflict):
        return error_response("remote_conflict", 409)
    if isinstance(exc, UnknownTarget):
        return error_response("device_not_found", 404)
    if isinstance(exc, (InvalidAccessTokenError, InvalidSessionError)):
        return error_response("invalid_access_token", 401)
    if isinstance(exc, (BlockedUserError, RevokedDeviceError)):
        return error_response("access_denied", 403)
    if isinstance(exc, RateLimit):
        return error_response("rate_limited", 429)
    return error_response("remote_unavailable", 503)


errors = (
    Conflict,
    UnknownTarget,
    InvalidSessionError,
    InvalidAccessTokenError,
    BlockedUserError,
    RevokedDeviceError,
    RateLimit,
    RedisError,
    SQLAlchemyError,
    AuthServiceUnavailableError,
)


@router.post("/auth/tv/start")
async def start(request: Request, body: Start) -> JSONResponse:
    try:
        ip = request.client.host if request.client else "unknown"
        return private(
            await Pairing(request.app.state.valkey.client).start(ip, body.installation_id)
        )
    except errors as exc:
        return failure(exc)


@router.post("/auth/tv/approve")
async def approve(request: Request, body: Approval, token: Token) -> JSONResponse:
    try:
        owner = await authenticate(request, token)
        await Pairing(request.app.state.valkey.client).approve(body.challenge, owner)
        return private({"approved": True})
    except errors as exc:
        return failure(exc)


@router.post("/auth/tv/exchange")
async def exchange(request: Request, body: Exchange) -> JSONResponse:
    state = request.app.state
    try:
        grant = await Pairing(state.valkey.client).consume(body.secret)
        if not grant:
            return private({"pending": True})
        result = await issue_tv(state.postgres, state.fleet_settings, *grant)
        return private(login_response(result).model_dump(mode="json"))
    except errors as exc:
        return failure(exc)


async def handle(
    request: Request, token: str | None, target: UUID | None, body: Change | Report | None
) -> JSONResponse:
    try:
        identity = await authenticate(request, token)
        async with request.app.state.postgres.session() as session, session.begin():
            result = await preferences(session, identity, target or identity.device_id, body)
        return private(result.model_dump(mode="json") if result else {"revision": 0})
    except errors as exc:
        return failure(exc)


@router.post("/devices/preferences/sync")
async def sync(request: Request, token: Token, body: Report) -> JSONResponse:
    return await handle(request, token, None, body)


@router.get("/devices/{target}/preferences")
async def read(request: Request, token: Token, target: UUID) -> JSONResponse:
    return await handle(request, token, target, None)


@router.post("/devices/{target}/preferences")
async def save(request: Request, token: Token, target: UUID, body: Change) -> JSONResponse:
    return await handle(request, token, target, body)
