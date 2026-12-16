"""Operator campaigns reuse the validated client publication contract."""

import hashlib
import hmac
from datetime import datetime
from typing import Self
from uuid import UUID

from pydantic import Field, model_validator

from prettylisavpn.account_messages.domain import Publication, StrictModel
from prettylisavpn.account_messages.version import Version
from prettylisavpn.devices.domain import DevicePlatform

# Only platforms with an implemented v2 popup, independently versioned.
SUPPORTED = {
    DevicePlatform.WINDOWS: "0.31.0",
    DevicePlatform.ANDROID: "0.30.0",
    DevicePlatform.ANDROID_TV: "0.1.0",
    DevicePlatform.IOS: "0.6.0",
    DevicePlatform.MACOS: "0.5.0",
    DevicePlatform.CHROME_EXTENSION: "1.3.0",
}


def campaign_token(admin_token: str) -> str:
    """Domain-separated credential; does not grant fleet administration."""
    return hmac.new(
        admin_token.encode(), b"PrettyLisaVPN/message-campaigns/v1", hashlib.sha256
    ).hexdigest()


class CampaignInput(StrictModel):
    name: str = Field(min_length=1, max_length=120)
    publication: Publication

    @model_validator(mode="after")
    def supported(self) -> Self:
        if not self.name.strip():
            raise ValueError("Name required")
        if self.publication.schema_version != 2 or self.publication.revision != 1:
            raise ValueError("Campaigns publish a new v2 message")
        for platform, bounds in self.publication.platforms.items():
            minimum = SUPPORTED.get(platform)
            if minimum is None or Version.parse(bounds.min_version) < Version.parse(minimum):
                raise ValueError("Unsupported client version")
        return self


class CampaignUpdate(CampaignInput):
    version: int = Field(strict=True, ge=1)


class CampaignAction(StrictModel):
    version: int = Field(strict=True, ge=1)


class CampaignTest(CampaignAction):
    user_id: UUID


def campaign_status(active: bool | None, publication: Publication, now: datetime) -> str:
    if active is None:
        return "DRAFT"
    if not active:
        return "WITHDRAWN"
    if publication.expires_at and publication.expires_at <= now:
        return "EXPIRED"
    if publication.starts_at and publication.starts_at > now:
        return "SCHEDULED"
    return "PUBLISHED"


class CampaignError(Exception):
    def __init__(self, code: str, status: int = 409) -> None:
        self.code, self.status = code, status
