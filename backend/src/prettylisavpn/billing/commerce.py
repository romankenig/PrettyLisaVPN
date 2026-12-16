"""Immutable campaigns. A single arm is a regular offer, multiple arms form a test."""

from hashlib import sha256
from typing import Any, Literal, Self
from uuid import UUID, uuid4

from email_validator import validate_email
from pydantic import AwareDatetime, Field, field_validator, model_validator
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from prettylisavpn.billing.domain import Currency, StrictModel
from prettylisavpn.connections import Postgres
from prettylisavpn.product_analytics.activity import is_test_account
from prettylisavpn.users.domain import normalize_email


class Package(StrictModel):
    months: int = Field(ge=1, le=60, strict=True)
    RUB: int = Field(gt=0, le=1_000_000_000, strict=True)
    USD: int = Field(gt=0, le=1_000_000_000, strict=True)
    recommended: bool = False


class Promotion(StrictModel):
    code: str = Field(pattern=r"^[A-Z0-9_-]{3,32}$")
    percent: int = Field(default=0, ge=0, le=99, strict=True)
    fixed: int = Field(default=0, ge=0, le=1_000_000_000, strict=True)
    currency: Currency | None = None
    months: tuple[int, ...] = ()
    limit: int = Field(default=1000, ge=1)
    per_account: int = Field(default=1, ge=1)
    first_only: bool = False
    automatic: bool = False

    @model_validator(mode="after")
    def valid(self) -> Self:
        if bool(self.percent) == bool(self.fixed) or bool(self.fixed) != bool(self.currency):
            raise ValueError("Select one discount, specify currency for fixed amounts")
        return self

    def apply(self, amount: int, months: int, currency: Currency) -> int:
        if self.currency and currency != self.currency or self.months and months not in self.months:
            raise ValueError("Ineligible package")
        total = amount - self.fixed - (amount * self.percent + 50) // 100
        if total <= 0:
            raise ValueError("Positive payment required")
        return total


class Variant(StrictModel):
    name: str = Field(min_length=1, max_length=64)
    weight: int = Field(gt=0, le=100, strict=True)
    packages: tuple[Package, ...] = Field(min_length=1, max_length=12)
    promos: tuple[Promotion, ...] = Field(default=(), max_length=100)
    confirm_payment: bool = False
    routes: tuple[Literal["SBP", "MIR", "BANK_CARD", "CRYPTO", "ALIPAY_WECHAT"], ...] = ("SBP",)

    @model_validator(mode="after")
    def unique(self) -> Self:
        if (
            len({p.months for p in self.packages}) != len(self.packages)
            or sum(p.recommended for p in self.packages) > 1
            or len({c.code for c in self.promos}) != len(self.promos)
            or sum(c.automatic for c in self.promos) > 1
            or not self.routes
            or len(set(self.routes)) != len(self.routes)
        ):
            raise ValueError("Ambiguous variant")
        for c in self.promos:
            if not set(c.months) <= {p.months for p in self.packages}:
                raise ValueError("Unknown package")
            for p in self.packages:
                if not c.months or p.months in c.months:
                    c.apply(p.USD if c.currency == "USD" else p.RUB, p.months, c.currency or "RUB")
        return self


class Campaign(StrictModel):
    name: str = Field(min_length=1, max_length=120)
    starts: AwareDatetime
    ends: AwareDatetime
    variants: tuple[Variant, ...] = Field(min_length=1, max_length=10)
    audience: Literal["all", "first", "repeat"] = "all"
    countries: tuple[str, ...] = ()
    emails: tuple[str, ...] | None = Field(default=None, min_length=1, max_length=100)

    @field_validator("emails")
    @classmethod
    def validate_emails(cls, values: tuple[str, ...] | None) -> tuple[str, ...] | None:
        if values is None:
            return None
        addresses = dict.fromkeys(normalize_email(value) for value in values)
        for address in addresses:
            validate_email(address, check_deliverability=False, test_environment=True)
        return tuple(addresses)

    def includes_email(self, email: str) -> bool:
        return self.emails is None or normalize_email(email) in self.emails

    @model_validator(mode="after")
    def valid(self) -> Self:
        if (
            self.ends <= self.starts
            or sum(v.weight for v in self.variants) != 100
            or len({v.name for v in self.variants}) != len(self.variants)
        ):
            raise ValueError("Invalid period or allocation")
        return self

    def allocate(self, campaign: UUID, user: UUID) -> int:
        bucket = int.from_bytes(sha256(campaign.bytes + user.bytes).digest(), "big") % 100
        for i, v in enumerate(self.variants):
            bucket -= v.weight
            if bucket < 0:
                return i
        raise ValueError("Invalid allocation")


class Preview(StrictModel):
    code: str = Field(default="", pattern=r"^[A-Z0-9_-]{0,32}$")
    currency: Currency = "RUB"
    seen: UUID | None = None


class Selection(StrictModel):
    campaign: UUID
    months: int = Field(ge=1, le=60)
    total: int = Field(gt=0)
    code: str = Field(default="", pattern=r"^[A-Z0-9_-]{0,32}$")


class Change(StrictModel):
    id: UUID
    action: Literal["publish", "stop"]


class Commerce:
    def __init__(self, pg: Postgres, environment: str):
        self.pg = pg
        self.env = environment

    async def create(self, c: Campaign) -> UUID:
        key = uuid4()
        async with self.pg.session() as s, s.begin():
            await s.execute(
                text(
                    "INSERT INTO commerce_campaigns(id,environment,document) "
                    "VALUES (:id,:env,cast(:doc as jsonb))"
                ),
                dict(id=key, env=self.env, doc=c.model_dump_json()),
            )
        return key

    async def change(self, cmd: Change) -> bool:
        async with self.pg.session() as s, s.begin():
            await s.execute(text("SELECT pg_advisory_xact_lock(903115992)"))
            if cmd.action == "publish":
                query = """UPDATE commerce_campaigns c SET published_at=now()
                WHERE id=:id AND environment=:env AND published_at IS NULL AND stopped_at IS NULL
                AND (document->>'ends')::timestamptz>now()
                AND NOT EXISTS (SELECT 1 FROM commerce_campaigns a WHERE a.environment=c.environment
                AND a.published_at IS NOT NULL AND a.stopped_at IS NULL AND
                tstzrange((a.document->>'starts')::timestamptz,(a.document->>'ends')::timestamptz)
                && tstzrange((c.document->>'starts')::timestamptz,
                             (c.document->>'ends')::timestamptz)) RETURNING id"""
            else:
                query = """UPDATE commerce_campaigns SET stopped_at=now() WHERE environment=:env
                AND id=:id AND stopped_at IS NULL RETURNING id"""
            return await s.scalar(text(query), dict(id=cmd.id, env=self.env)) is not None

    async def report(self) -> list[dict[str, Any]]:
        async with self.pg.session() as s, s.begin():
            rows = await s.execute(
                text("""SELECT id,document,published_at,stopped_at FROM commerce_campaigns
                WHERE environment=:env ORDER BY created_at DESC"""),
                dict(env=self.env),
            )
            campaigns = {
                r.id: dict(
                    id=r.id,
                    document=r.document,
                    published=r.published_at,
                    stopped=r.stopped_at,
                    stats=[],
                    codes=[],
                    days=[],
                )
                for r in rows
            }
            for r in await s.execute(
                text("""SELECT e.campaign_id,e.variant,count(DISTINCT e.user_id) AS seen,
                count(DISTINCT b.user_id) AS started,count(DISTINCT b.user_id) FILTER(WHERE
                b.status='SUCCEEDED') AS buyers,
                count(b.id) FILTER(WHERE b.status='SUCCEEDED') AS payments,
                count(b.id) FILTER(WHERE b.status='SUCCEEDED' AND
                b.quote->'commerce'->>'code'<>'') AS uses,
                coalesce(sum((b.quote->>'amount_minor')::bigint) FILTER(WHERE
                b.status='SUCCEEDED'),0)::bigint AS revenue,
                coalesce(sum((b.quote->'commerce'->>'price')::bigint
                   -(b.quote->>'amount_minor')::bigint)
                FILTER(WHERE b.status='SUCCEEDED'),0)::bigint AS discount,
                coalesce(sum((b.quote->>'amount_minor')::numeric /
                    (b.quote->'commerce'->>'months')::int)
                    FILTER(WHERE b.status='SUCCEEDED'),0)::bigint AS monthly,
                (e.seen_at AT TIME ZONE 'Europe/Moscow')::date AS day
                FROM commerce_exposures e JOIN commerce_campaigns c ON c.id=e.campaign_id
                LEFT JOIN billing_operations b ON b.user_id=e.user_id AND b.provider_name!='sandbox'
                AND b.quote ? 'commerce' AND b.quote->'commerce'->>'campaign'=e.campaign_id::text
                AND b.command->>'currency'=:currency
                WHERE c.environment=:env
                GROUP BY GROUPING SETS ((e.campaign_id,e.variant),(e.campaign_id,e.variant,day))
                ORDER BY day"""),
                dict(env=self.env, currency="RUB"),
            ):
                if r.campaign_id in campaigns:
                    campaigns[r.campaign_id]["days" if r.day else "stats"].append(dict(r._mapping))
            for r in await s.execute(
                text("""SELECT e.campaign_id,e.variant,b.quote->'commerce'->>'code' AS code,
                    count(*) FILTER(WHERE b.status='SUCCEEDED') AS paid,
                    count(*) FILTER(WHERE b.status='PENDING') AS pending,
                    coalesce(sum((b.quote->>'amount_minor')::bigint)
                      FILTER(WHERE b.status='SUCCEEDED'),0)::bigint AS revenue
                    FROM commerce_campaigns c JOIN commerce_exposures e ON e.campaign_id=c.id
                    JOIN billing_operations b ON b.user_id=e.user_id AND b.quote ? 'commerce'
                    AND b.quote->'commerce'->>'campaign'=e.campaign_id::text
                    WHERE c.environment=:env AND b.command->>'currency'='RUB'
                    AND b.quote->'commerce'->>'code'<>'' AND b.provider_name!='sandbox'
                    GROUP BY e.campaign_id,e.variant,code ORDER BY paid DESC"""),
                dict(env=self.env),
            ):
                if r.campaign_id in campaigns:
                    campaigns[r.campaign_id]["codes"].append(dict(r._mapping))
            return list(campaigns.values())

    async def preview(self, user: UUID, body: Preview) -> dict[str, Any] | None:
        async with self.pg.session() as s, s.begin():
            return await resolve(s, self.env, user, body)


async def resolve(
    s: AsyncSession, env: str, user: UUID, body: Preview, *, reserve: bool = False
) -> dict[str, Any] | None:
    query = """SELECT id,document FROM commerce_campaigns WHERE environment=:env
    AND published_at IS NOT NULL AND stopped_at IS NULL
    AND (document->>'starts')::timestamptz<=now() AND now()<(document->>'ends')::timestamptz"""
    row = (await s.execute(text(query + (" FOR UPDATE" if reserve else "")), dict(env=env))).first()
    if not row:
        return None
    key = row.id
    campaign = Campaign.model_validate(row.document)
    idx = campaign.allocate(key, user)
    arm = campaign.variants[idx]
    args = dict(user=user, key=key, idx=idx)
    profile = (
        await s.execute(
            text("""SELECT email,registration_country, EXISTS(SELECT 1 FROM billing_operations
        WHERE user_id=:user AND status='SUCCEEDED' AND command->>'action' IN ('SUBSCRIBE','RENEW')
                AND provider_name!='sandbox') AS paid
        FROM users WHERE id=:user"""),
            args,
        )
    ).one()
    if (
        not campaign.includes_email(profile.email)
        or campaign.countries
        and profile.registration_country not in campaign.countries
        or campaign.audience == "first"
        and profile.paid
        or campaign.audience == "repeat"
        and not profile.paid
    ):
        return None
    if body.seen == key and not reserve and not is_test_account(profile.email):
        await s.execute(
            text("""INSERT INTO commerce_exposures(campaign_id,user_id,variant)
        VALUES (:key,:user,:idx) ON CONFLICT DO NOTHING"""),
            args,
        )
    promo = next(
        (c for c in arm.promos if (c.code == body.code if body.code else c.automatic)), None
    )
    if body.code and not promo:
        return None
    if promo:
        used = (
            await s.execute(
                text("""SELECT count(*) AS n,count(*) FILTER(WHERE user_id=:user) AS mine
            FROM billing_operations WHERE quote ? 'commerce' AND
                quote->'commerce'->>'campaign'=:campaign
            AND quote->'commerce'->>'code'=:code AND status IN ('PENDING','SUCCEEDED')"""),
                dict(user=user, campaign=str(key), code=promo.code),
            )
        ).one()
        if (
            used.n >= promo.limit
            or used.mine >= promo.per_account
            or (promo.first_only and profile.paid)
        ):
            if body.code:
                return None
            promo = None
    options = []
    for p in arm.packages:
        price = p.RUB if body.currency == "RUB" else p.USD
        try:
            total = promo.apply(price, p.months, body.currency) if promo else price
        except ValueError:
            if body.code:
                continue
            total = price
        options.append(
            dict(
                months=p.months,
                price=price,
                total=total,
                recommended=p.recommended,
                code=promo.code if promo and total != price else "",
            )
        )
    return (
        dict(
            campaign=str(key),
            variant=idx,
            packages=options,
            routes=arm.routes,
            confirm_payment=arm.confirm_payment,
            manual=any(not c.automatic for c in arm.promos),
        )
        if options
        else None
    )
