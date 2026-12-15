"""Operator-only dashboard routes."""

from typing import Any, cast
from uuid import UUID

from fastapi import APIRouter, Depends, Request

from prettylisavpn.account_messages.campaign_domain import CampaignError
from prettylisavpn.account_messages.campaign_router import CampaignRoute, operator
from prettylisavpn.billing.commerce import Campaign, Change, Commerce

router = APIRouter(
    prefix="/admin/message-campaigns/commerce",
    dependencies=[Depends(operator)],
    route_class=CampaignRoute,
)


@router.get("")
async def report(request: Request) -> list[dict[str, Any]]:
    return await cast(Commerce, request.app.state.commerce).report()


@router.post("", status_code=201)
async def create(request: Request, body: Campaign) -> UUID:
    return await cast(Commerce, request.app.state.commerce).create(body)


@router.post("/change")
async def change(request: Request, body: Change) -> bool:
    if not await cast(Commerce, request.app.state.commerce).change(body):
        raise CampaignError("COMMERCE_CONFLICT")
    return True
