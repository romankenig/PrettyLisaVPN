"""Launch eligibility preserves SemVer, registered identities and plan selection."""

import pytest
from test_message_campaigns import campaign_document

from prettylisavpn.account_messages.campaign_audience import eligible
from prettylisavpn.account_messages.campaign_domain import CampaignInput
from prettylisavpn.devices.domain import DevicePlatform
from prettylisavpn.subscriptions.domain import SubscriptionPlan


@pytest.mark.parametrize(
    "email,platform,version,plan,expected",
    [
        ("user@example.com", "WINDOWS", "1.2.0", "PREMIUM", True),
        ("user@example.com", "WINDOWS", "1.10.0", "PREMIUM", False),
        ("user@example.com", "WINDOWS", "1.2.0-rc.1", "PREMIUM", False),
        ("user@example.com", "WINDOWS", "unknown", "PREMIUM", False),
        ("user@example.com", "ANDROID", "1.2.0", "PREMIUM", False),
        ("user@example.com", "WINDOWS", "1.2.0", "FREE", False),
        ("user@example.com", "WINDOWS", "1.2.0", "DEMO", False),
        ("device@demo.prettylisavpn.com", "WINDOWS", "1.2.0", "PREMIUM", False),
    ],
)
def test_eligibility(email, platform, version, plan, expected):
    publication = CampaignInput.model_validate(
        campaign_document(
            plans=["PREMIUM"],
            platforms={"WINDOWS": {"min_version": "1.2.0", "max_version_exclusive": "1.10.0"}},
        )
    ).publication
    assert (
        eligible(publication, email, DevicePlatform(platform), version, SubscriptionPlan(plan))
        is expected
    )
