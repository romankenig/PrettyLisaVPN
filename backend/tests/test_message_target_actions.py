import pytest
from pydantic import ValidationError

from prettylisavpn.account_messages.domain import TargetAction


@pytest.mark.parametrize("kind", ["LINK", "PRIMARY"])
def test_target_action_accepts_only_explicit_button_roles(kind):
    assert TargetAction(revision=1, kind=kind).kind == kind


@pytest.mark.parametrize(
    "body",
    [
        {"revision": 1, "kind": "CLOSE"},
        {"revision": 1, "kind": "DISMISS"},
        {"revision": 1},
        {"revision": True, "kind": "LINK"},
        {"revision": 0, "kind": "LINK"},
        {"revision": 1, "kind": "LINK", "url": "https://example.com"},
    ],
)
def test_target_action_rejects_dismissal_invalid_revision_and_destination(body):
    with pytest.raises(ValidationError):
        TargetAction.model_validate(body)
