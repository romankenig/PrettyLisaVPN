"""Private operator transport. Monitor and customer credentials cannot use it."""

import hmac
from collections.abc import Callable, Coroutine
from typing import Annotated, Any, cast
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.routing import APIRoute
from sqlalchemy.exc import SQLAlchemyError
from starlette.responses import Response

from prettylisavpn.account_messages.campaign_domain import (
    CampaignAction,
    CampaignError,
    CampaignInput,
    CampaignTest,
    CampaignUpdate,
    campaign_token,
)
from prettylisavpn.account_messages.campaign_service import CampaignService
from prettylisavpn.account_messages.service import PublicationConflictError
from prettylisavpn.auth.router import bearer_token
from prettylisavpn.config import Settings
from prettylisavpn.main_errors import error_response


class CampaignRoute(APIRoute):
    def get_route_handler(self) -> Callable[[Request], Coroutine[Any, Any, Response]]:
        handler = super().get_route_handler()

        async def private(request: Request) -> Response:
            try:
                response = await handler(request)
            except CampaignError as exc:
                response = error_response(exc.code, exc.status)
            except RequestValidationError:
                response = error_response("CAMPAIGN_VALIDATION_ERROR", 422)
            except PublicationConflictError:
                response = error_response("CAMPAIGN_CHANGED", 409)
            except SQLAlchemyError:
                response = error_response("CAMPAIGNS_UNAVAILABLE", 503)
            response.headers["Cache-Control"] = "no-store"
            response.headers["Vary"] = "Authorization"
            return response

        return private


def operator(
    request: Request, token: Annotated[str | None, Depends(bearer_token)]
) -> CampaignService:
    settings = cast(Settings, request.app.state.fleet_settings)
    admin = settings.fleet_admin_token
    if (
        not settings.fleet_enabled
        or not admin
        or not token
        or not hmac.compare_digest(token, campaign_token(admin.get_secret_value()))
    ):
        raise CampaignError("CAMPAIGN_AUTHENTICATION_REQUIRED", 401)
    if request.method != "GET" and (
        request.headers.get("X-PrettyLisaVPN-Action") != "campaigns"
        or request.headers.get("Sec-Fetch-Site") not in (None, "same-origin", "none")
        or request.headers.get("Content-Type", "").split(";")[0] != "application/json"
    ):
        raise CampaignError("CAMPAIGN_REQUEST_FORBIDDEN", 403)
    return cast(CampaignService, request.app.state.message_campaigns)


Service = Annotated[CampaignService, Depends(operator)]
router = APIRouter(
    prefix="/admin/message-campaigns", tags=["message-campaigns"], route_class=CampaignRoute
)


@router.get("")
async def campaigns(
    service: Service, offset: Annotated[int, Query(ge=0, le=100000)] = 0
) -> dict[str, Any]:
    return await service.list(offset)


@router.post("", status_code=201)
async def create(data: CampaignInput, service: Service) -> dict[str, UUID]:
    return {"id": await service.create(data)}


@router.get("/{identity}")
async def get(identity: UUID, service: Service) -> dict[str, Any]:
    return await service.get(identity)


@router.put("/{identity}")
async def save(identity: UUID, data: CampaignUpdate, service: Service) -> dict[str, bool]:
    await service.save(identity, data)
    return {"saved": True}


@router.post("/{identity}/publish")
async def publish(identity: UUID, data: CampaignAction, service: Service) -> dict[str, bool]:
    await service.publish(identity, data.version)
    return {"published": True}


@router.post("/{identity}/test")
async def test(identity: UUID, data: CampaignTest, service: Service) -> dict[str, UUID]:
    return {"message_id": await service.test(identity, data.version, data.user_id)}


@router.post("/{identity}/withdraw")
async def withdraw(identity: UUID, data: CampaignAction, service: Service) -> dict[str, bool]:
    await service.withdraw(identity, data.version)
    return {"withdrawn": True}
