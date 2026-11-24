"""User-selected language and pre-VPN country route checkout, never VPN exit IP."""

from pydantic import Field

from prettylisavpn.billing.domain import StrictModel


class CheckoutContext(StrictModel):
    language: str = Field(
        default="und", pattern=r"^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$", max_length=35
    )
    initial_country: str | None = Field(default=None, pattern=r"^[A-Z]{2}$")

    @property
    def platega_available(self) -> bool:
        return self.language.split("-")[0] == "ru" or self.initial_country == "RU"
