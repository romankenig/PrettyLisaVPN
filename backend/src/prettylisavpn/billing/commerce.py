"""Immutable campaigns. A single arm is a regular offer, multiple arms form a test."""

from datetime import UTC, datetime
from hashlib import sha256
from math import isclose
from typing import Any, Literal, Self
from uuid import UUID, uuid4

from email_validator import validate_email
from pydantic import AwareDatetime, Field, field_validator, model_validator
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from prettylisavpn.billing.domain import (
    DEFAULT_GROUP_ID,
    Catalog,
    Currency,
    PackagePrice,
    StrictModel,
)
from prettylisavpn.connections import Postgres
from prettylisavpn.product_analytics.activity import is_test_account
from prettylisavpn.users.domain import normalize_email


class Package(StrictModel):
    # The legacy count field remains months for backwards compatibility.
    months: int = Field(ge=1, strict=True)
    unit: Literal["day", "week", "month", "year"] = "month"
    label: str = Field(default="", max_length=80)
    recurring: bool = False
    RUB: int | None = Field(default=None, gt=0, le=10**12, strict=True)
    USD: int | None = Field(default=None, gt=0, le=10**12, strict=True)
    original_RUB: int | None = Field(default=None, gt=0, le=10**12, strict=True)
    original_USD: int | None = Field(default=None, gt=0, le=10**12, strict=True)
    recommended: bool = False

    @model_validator(mode="after")
    def valid(self) -> Self:
        for original, price in ((self.original_RUB, self.RUB), (self.original_USD, self.USD)):
            if original is not None and (price is None or original <= price):
                raise ValueError("Comparison price must exceed the package price")
        if (
            not (self.RUB or self.USD)
            or self.months * {"year": 366, "month": 31, "week": 7, "day": 1}[self.unit] > 2_900_000
        ):
            raise ValueError("Missing price or duration outside calendar")
        if self.recurring and self.unit not in ("month", "year"):
            raise ValueError("Recurring terms require calendar months")
        return self

    def display_price(self, currency: Currency, total: int) -> PackagePrice:
        # Rounded for display only. Never feed this value back into settlement.
        step = 100 if currency == "RUB" else 10
        divisor = step * self.term
        monthly = ((total + divisor // 2) // divisor) * step if divisor else None
        original = getattr(self, "original_" + currency) or getattr(self, currency)
        return PackagePrice(
            amount_minor=total,
            original_amount_minor=original if original and original > total else None,
            monthly_minor=monthly or None,
        )

    @property
    def term(self) -> int:
        return self.months * {"year": 12, "month": 1, "week": 0, "day": 0}[self.unit]

    @property
    def days(self) -> int:
        return self.months * {"year": 0, "month": 0, "week": 7, "day": 1}[self.unit]


class Promotion(StrictModel):
    code: str = Field(pattern=r"^[A-Z0-9_-]{3,32}$")
    percent: int = Field(default=0, ge=0, le=100, strict=True)
    fixed: int = Field(default=0, ge=0, le=1_000_000_000, strict=True)
    currency: Currency | None = None
    months: tuple[int, ...] = ()
    limit: int | None = Field(default=None, ge=1)
    priority: int = Field(default=0, ge=-2147483648, le=2147483647)
    per_account: int | None = Field(default=1, ge=1)
    first_payments: int | None = Field(default=None, ge=1)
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
        if total < 0:
            raise ValueError("Discount exceeds price")
        return total


class Variant(StrictModel):
    name: str = Field(min_length=1, max_length=64)
    weight: float = Field(gt=0, le=100, strict=True)
    stack: bool = False
    packages: tuple[Package, ...] = ()
    promos: tuple[Promotion, ...] = ()
    confirm_payment: bool = False
    routes: tuple[Literal["SBP", "MIR", "BANK_CARD", "CRYPTO", "ALIPAY_WECHAT"], ...] = ("SBP",)

    @model_validator(mode="after")
    def unique(self) -> Self:
        if (
            len({(p.term, p.days, p.recurring, p.label) for p in self.packages})
            != len(self.packages)
            or sum(p.recommended for p in self.packages) > 1
            or len({c.code for c in self.promos}) != len(self.promos)
            or not self.routes
            or len(set(self.routes)) != len(self.routes)
        ):
            raise ValueError("Ambiguous variant")
        for c in self.promos:
            if c.first_payments and any(
                p.recurring and (not c.months or p.term in c.months) for p in self.packages
            ):
                raise ValueError("Limited payment discounts require one-time checkout")
            if not set(c.months) <= (
                {p.term for p in self.packages if p.term} if self.packages else {1}
            ):
                raise ValueError("Unknown package")
            for p in self.packages:
                if not c.months or p.term in c.months:
                    amount = p.USD if c.currency == "USD" else p.RUB
                    if amount:
                        c.apply(amount, p.term, c.currency or "RUB")
        return self


class Campaign(StrictModel):
    name: str = Field(min_length=1, max_length=120)
    starts: AwareDatetime
    ends: AwareDatetime | None = None
    kind: Literal["experiment", "tariff", "promo"] = "experiment"
    priority: int = Field(default=0, ge=-2147483648, le=2147483647)
    replaces: UUID | None = None
    preview_live: bool = False
    testers: dict[str, int] = Field(default_factory=dict)
    assignments: dict[str, int] = Field(default_factory=dict)
    exclude: tuple[str, ...] = ()
    platforms: tuple[str, ...] = ()
    languages: tuple[str, ...] = ()
    plans: tuple[str, ...] = ()
    sources: tuple[str, ...] = ()
    registered_from: AwareDatetime | None = None
    registered_until: AwareDatetime | None = None
    expired_days: int | None = Field(default=None, ge=0)
    traffic: float = Field(default=100, gt=0, le=100)
    variants: tuple[Variant, ...] = Field(min_length=1)
    audience: Literal["all", "first", "repeat"] = "all"
    countries: tuple[str, ...] = ()
    emails: tuple[str, ...] | None = Field(default=None, min_length=1)

    @field_validator("emails")
    @classmethod
    def validate_emails(cls, values: tuple[str, ...] | None) -> tuple[str, ...] | None:
        if values is None:
            return None
        addresses = dict.fromkeys(normalize_email(value) for value in values)
        for address in addresses:
            validate_email(address, check_deliverability=False, test_environment=True)
        return tuple(addresses)

    @field_validator("exclude")
    @classmethod
    def normalize_exclude(cls, values: tuple[str, ...]) -> tuple[str, ...]:
        return cls.validate_emails(values) or ()

    @field_validator("testers", "assignments")
    @classmethod
    def normalize_mapping(cls, values: dict[str, int]) -> dict[str, int]:
        keys = cls.validate_emails(tuple(values)) or ()
        return dict(zip(keys, values.values(), strict=True))

    def includes_email(self, email: str) -> bool:
        return normalize_email(email) not in self.exclude and (
            self.emails is None or normalize_email(email) in self.emails
        )

    @model_validator(mode="after")
    def valid(self) -> Self:
        if (
            self.ends is not None
            and self.ends <= self.starts
            or self.registered_from
            and self.registered_until
            and self.registered_from >= self.registered_until
            or any(
                not 0 <= index < len(self.variants)
                for index in (*self.testers.values(), *self.assignments.values())
            )
            or self.kind != "promo"
            and any(not v.packages for v in self.variants)
            or self.kind != "experiment"
            and len(self.variants) != 1
            or self.kind == "promo"
            and not self.variants[0].promos
            or not isclose(sum(v.weight for v in self.variants), 100, abs_tol=1e-8)
            or len({v.name for v in self.variants}) != len(self.variants)
        ):
            raise ValueError("Invalid period or allocation")
        return self

    def allocate(self, campaign: UUID, user: UUID) -> int:
        bucket = int.from_bytes(sha256(campaign.bytes + user.bytes).digest(), "big") % 100
        if any(not float(v.weight).is_integer() for v in self.variants):
            bucket_float = (
                int.from_bytes(sha256(campaign.bytes + user.bytes).digest()[:8], "big")
                * 100
                / 2**64
            )
        else:
            bucket_float = float(bucket)
        for i, v in enumerate(self.variants):
            bucket_float -= v.weight
            if bucket_float < 0:
                return i
        return len(self.variants) - 1


class Preview(StrictModel):
    code: str = Field(default="", pattern=r"^[A-Z0-9_-]{0,32}$")
    currency: Currency = "RUB"
    seen: UUID | None = None
    language: str = Field(default="und", max_length=35)
    source: str = Field(default="", pattern=r"^[a-zA-Z0-9_-]{0,64}$")


class Selection(StrictModel):
    campaign: UUID
    months: int = Field(ge=1)
    package: int | None = Field(default=None, ge=0)
    source: str = Field(default="", pattern=r"^[a-zA-Z0-9_-]{0,64}$")
    recurring_months: int | None = Field(default=None, gt=0, strict=True)
    total: int = Field(ge=0)
    code: str = Field(default="", pattern=r"^[A-Z0-9_-]{0,32}$")


class Change(StrictModel):
    id: UUID
    action: Literal["publish", "stop", "preview", "end_preview"]


class Commerce:
    def __init__(self, pg: Postgres, environment: str):
        self.pg = pg
        self.env = environment

    async def create(self, c: Campaign) -> UUID:
        key = uuid4()
        c = c.model_copy(update={"preview_live": False})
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
            args = dict(id=cmd.id, env=self.env)
            row = (
                await s.execute(
                    text("""SELECT document,published_at FROM commerce_campaigns
                WHERE id=:id AND environment=:env AND stopped_at IS NULL FOR UPDATE"""),
                    args,
                )
            ).first()
            if not row:
                return False
            campaign = Campaign.model_validate(row.document)
            if cmd.action == "stop":
                query = "UPDATE commerce_campaigns SET stopped_at=now() WHERE id=:id"
            elif row.published_at:
                return False
            elif cmd.action == "publish":
                if campaign.ends and campaign.ends <= datetime.now(UTC):
                    return False
                if campaign.replaces:
                    replaced = await s.scalar(
                        text("""UPDATE commerce_campaigns SET stopped_at=now()
                        WHERE id=:old AND environment=:env AND stopped_at IS NULL
                AND published_at IS NOT NULL RETURNING id"""),
                        dict(old=campaign.replaces, env=self.env),
                    )
                    if not replaced:
                        return False
                query = """UPDATE commerce_campaigns SET published_at=now(),
                document=document-'preview_live' WHERE id=:id"""
            else:
                if not campaign.testers:
                    return False
                query = """UPDATE commerce_campaigns SET
                document=jsonb_set(document,'{preview_live}',
                to_jsonb(cast(:live as boolean))) WHERE id=:id"""
                await s.execute(text(query), {**args, "live": cmd.action == "preview"})
                return True
            await s.execute(text(query), args)
            return True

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
                count(DISTINCT b.user_id) FILTER(WHERE
                    b.provider_name!='commerce_grant') AS started,
                count(DISTINCT b.user_id) FILTER(WHERE b.status='SUCCEEDED'
                    AND b.provider_name!='commerce_grant') AS buyers,
                count(b.id) FILTER(WHERE b.status='SUCCEEDED'
                    AND b.provider_name='commerce_grant') AS grants,
                count(b.id) FILTER(WHERE b.status='SUCCEEDED'
                    AND b.provider_name!='commerce_grant') AS payments,
                count(b.id) FILTER(WHERE b.status='SUCCEEDED' AND
                (b.quote->'commerce'->>'code'<>''
                OR jsonb_array_length(b.quote->'commerce'->'codes')>0)) AS uses,
                coalesce(sum((b.quote->>'amount_minor')::bigint) FILTER(WHERE
                b.status='SUCCEEDED'),0)::bigint AS revenue,
                coalesce(sum((b.quote->'commerce'->>'price')::bigint
                   -(b.quote->>'amount_minor')::bigint)
                FILTER(WHERE b.status='SUCCEEDED'),0)::bigint AS discount,
                coalesce(sum((b.quote->>'amount_minor')::numeric /
                    coalesce((b.quote->'commerce'->>'monthly_divisor')::numeric,
                (b.quote->'commerce'->>'months')::int))
                    FILTER(WHERE b.status='SUCCEEDED'),0)::bigint AS monthly,
                (e.seen_at AT TIME ZONE 'Europe/Moscow')::date AS day
                FROM commerce_exposures e JOIN commerce_campaigns c ON c.id=e.campaign_id
                LEFT JOIN billing_operations b ON b.user_id=e.user_id AND b.provider_name!='sandbox'

                AND coalesce(b.quote->'commerce'->>'preview','false')!='true'
                AND b.quote ? 'commerce'
                AND b.quote->'commerce'->>'campaign'=e.campaign_id::text
                AND b.command->>'currency'=:currency
                WHERE c.environment=:env
                GROUP BY GROUPING SETS ((e.campaign_id,e.variant),(e.campaign_id,e.variant,day))
                ORDER BY day"""),
                dict(env=self.env, currency="RUB"),
            ):
                if r.campaign_id in campaigns:
                    campaigns[r.campaign_id]["days" if r.day else "stats"].append(dict(r._mapping))
            for r in await s.execute(
                text("""SELECT e.campaign_id,e.variant,item.code AS code,
                    count(*) FILTER(WHERE b.status='SUCCEEDED') AS paid,
                    count(*) FILTER(WHERE b.status='PENDING') AS pending,
                    coalesce(sum((b.quote->>'amount_minor')::bigint)
                      FILTER(WHERE b.status='SUCCEEDED'),0)::bigint AS revenue
                    FROM commerce_campaigns c JOIN commerce_exposures e ON e.campaign_id=c.id
                    JOIN billing_operations b ON b.user_id=e.user_id
                AND coalesce(b.quote->'commerce'->>'preview','false')!='true'
                AND b.quote ? 'commerce'

                AND b.quote->'commerce'->>'campaign'=e.campaign_id::text
                    CROSS JOIN LATERAL jsonb_array_elements_text(
                    coalesce(b.quote->'commerce'->'codes',
                    jsonb_build_array(b.quote->'commerce'->>'code'))) item(code)
                    WHERE c.environment=:env AND b.command->>'currency'='RUB'
                    AND item.code<>'' AND b.provider_name!='sandbox'
                    GROUP BY e.campaign_id,e.variant,code ORDER BY paid DESC"""),
                dict(env=self.env),
            ):
                if r.campaign_id in campaigns:
                    campaigns[r.campaign_id]["codes"].append(dict(r._mapping))
            return list(campaigns.values())

    async def contract_interval(self, user: UUID) -> int:
        async with self.pg.session() as s:
            term = await s.scalar(
                text("""SELECT b.quote->'commerce'->>'term'
                FROM billing_accounts a JOIN billing_operations b ON b.id=a.contract_id
                WHERE a.user_id=:user AND b.user_id=a.user_id AND b.status='SUCCEEDED'
                AND b.quote->'commerce'->>'recurring'='true'"""),
                dict(user=user),
            )
            return int(term or 1)

    async def preview(self, user: UUID, body: Preview) -> dict[str, Any] | None:
        async with self.pg.session() as s, s.begin():
            return await resolve(s, self.env, user, body)


async def resolve(
    s: AsyncSession, env: str, user: UUID, body: Preview, *, reserve: bool = False
) -> dict[str, Any] | None:

    query = """SELECT id,document,published_at FROM commerce_campaigns
                WHERE environment=:env AND stopped_at IS NULL
       AND ((published_at IS NULL AND document->>'preview_live'='true') OR
       (published_at IS NOT NULL AND (document->>'starts')::timestamptz<=now()
       AND ((document->>'ends') IS NULL OR now()<(document->>'ends')::timestamptz)))
       ORDER BY (published_at IS NULL) DESC,coalesce((document->>'priority')::int,0) DESC,
       published_at DESC,created_at DESC,id"""
    rows = (await s.execute(text(query), dict(env=env))).all()
    if not rows:
        return None
    profile = (
        await s.execute(
            text("""SELECT u.email,u.registration_country,u.created_at,
        coalesce((SELECT array_agg(platform::text) FROM devices
                WHERE user_id=u.id AND status='ACTIVE'), '{}') AS platforms,
        x.current_period_end,CASE WHEN x.current_period_end<=now() THEN 'FREE'
                ELSE coalesce(x.plan::text,'FREE') END AS plan,
        (SELECT count(*) FROM billing_operations
                WHERE user_id=u.id AND status='SUCCEEDED'
        AND command->>'action' IN ('SUBSCRIBE','RENEW')
                AND provider_name NOT IN ('sandbox','commerce_grant')) AS paid
        FROM users u LEFT JOIN subscriptions x ON x.user_id=u.id WHERE u.id=:user"""),
            dict(user=user),
        )
    ).one()
    email = normalize_email(profile.email)
    candidates: list[tuple[UUID, Campaign, Variant, int, bool]] = []
    for row in rows:
        c = Campaign.model_validate(row.document)
        preview = row.published_at is None
        if preview:
            if email not in c.testers:
                continue
            idx = c.testers[email]
        else:
            if not eligible(c, row.id, user, profile, body):
                continue
            idx = c.assignments.get(email, c.allocate(row.id, user))
        candidates.append((row.id, c, c.variants[idx], idx, preview))
        if preview:
            break
    if not candidates:
        return None
    manual = any(not p.automatic for _, _, a, _, _ in candidates for p in a.promos)
    if body.code:
        candidates = [
            item
            for item in candidates
            if any(p.code == body.code and not p.automatic for p in item[2].promos)
        ]
    else:
        # A standalone manual code must not hide a concurrent tariff.
        candidates.sort(
            key=lambda item: (
                item[1].kind == "promo" and not any(p.automatic for p in item[2].promos)
            )
        )
    if not candidates:
        return None
    key, campaign, arm, idx, preview = candidates[0]
    args = dict(user=user, key=key, idx=idx)
    if reserve or body.seen == key:
        # Serialize cap checks with settlement reservations and stop/publish.
        current = (
            await s.execute(
                text("""SELECT document,published_at FROM commerce_campaigns
            WHERE id=:key AND stopped_at IS NULL FOR UPDATE"""),
                args,
            )
        ).first()
        if (
            not current
            or (current.published_at is None) != preview
            or (preview and not current.document.get("preview_live"))
        ):
            return None
    if body.seen == key and not reserve and not preview and not is_test_account(email):
        await s.execute(
            text("""INSERT INTO commerce_exposures(campaign_id,user_id,variant)
            VALUES (:key,:user,:idx) ON CONFLICT DO NOTHING"""),
            args,
        )
    packages = arm.packages
    if campaign.kind == "promo":
        raw = await s.scalar(text("SELECT document FROM billing_catalog WHERE id=1"))
        group = await s.scalar(
            text("SELECT group_id FROM client_group_memberships WHERE user_id=:user"),
            dict(user=user),
        )
        offers = (
            Catalog.model_validate(raw).offers_for(group or DEFAULT_GROUP_ID, datetime.now(UTC))
            if raw
            else []
        )
        if not offers:
            return None
        packages = (
            Package(
                months=1,
                RUB=offers[0].prices.RUB.amount_minor,
                USD=offers[0].prices.USD.amount_minor,
            ),
        )
    usage: dict[str, tuple[int, int]] = {}
    if arm.promos:
        result = await s.execute(
            text("""SELECT item.code,count(*) AS n,count(*) FILTER(WHERE user_id=:user) AS mine
            FROM billing_operations b CROSS JOIN LATERAL jsonb_array_elements_text(
            coalesce(b.quote->'commerce'->'codes',
                jsonb_build_array(b.quote->'commerce'->>'code'))) item(code)
            WHERE b.quote ? 'commerce'
                AND b.quote->'commerce'->>'campaign'=cast(:key as text)

                AND coalesce(b.quote->'commerce'->>'preview','false')=:flag
            AND status IN ('PENDING','SUCCEEDED') GROUP BY item.code"""),
            dict(key=str(key), user=user, flag="true" if preview else "false"),
        )
        usage = {r.code: (r.n, r.mine) for r in result}
    promos = []
    for p in arm.promos:
        n, mine = usage.get(p.code, (0, 0))
        if (
            p.limit is not None
            and n >= p.limit
            or p.per_account is not None
            and mine >= p.per_account
            or p.first_payments is not None
            and profile.paid >= p.first_payments
            or p.first_only
            and profile.paid
        ):
            continue
        if p.automatic or p.code == body.code:
            promos.append(p)
    options = []
    for index, package in enumerate(packages):
        price = getattr(package, body.currency)
        if price is None:
            continue
        total, codes = discount(price, package, body, promos, arm.stack)
        if total == 0 and package.recurring:
            continue
        display: dict[str, Any] = {}
        if not reserve and total > 0:
            projection = package.display_price(body.currency, total)
            display["monthly_minor"] = projection.monthly_minor
            display["original_amount_minor"] = projection.original_amount_minor
            # A second display currency cannot authorize a different payment route.
            if body.currency == "RUB" and package.USD and not arm.promos and not package.recurring:
                display["usd_preview"] = package.display_price("USD", package.USD).model_dump()
        options.append(
            dict(
                **display,
                package=index,
                months=package.months,
                unit=package.unit,
                label=package.label,
                term=package.term,
                days=package.days,
                monthly_divisor=package.term or package.days / 30,
                recurring=package.recurring,
                price=price,
                total=total,
                recommended=package.recommended,
                code=body.code if body.code in codes else "",
                codes=codes,
            )
        )
    if not options or body.code and not any(body.code in o["codes"] for o in options):
        return None
    return dict(
        campaign=str(key),
        variant=idx,
        packages=options,
        routes=arm.routes,
        confirm_payment=arm.confirm_payment,
        manual=manual,
        preview=preview,
    )


def eligible(c: Campaign, key: UUID, user: UUID, profile: Any, body: Preview) -> bool:
    if not c.includes_email(profile.email):
        return False
    if c.countries and profile.registration_country not in c.countries:
        return False
    if c.audience == "first" and profile.paid or c.audience == "repeat" and not profile.paid:
        return False
    if c.plans and profile.plan not in c.plans:
        return False
    if c.languages and body.language.lower().split("-")[0] not in c.languages:
        return False
    if c.platforms and not set(profile.platforms).intersection(c.platforms):
        return False
    if c.sources and body.source not in c.sources:
        return False
    if (
        c.registered_from
        and profile.created_at < c.registered_from
        or c.registered_until
        and profile.created_at >= c.registered_until
    ):
        return False
    if c.expired_days is not None and (
        not profile.current_period_end
        or (datetime.now(UTC) - profile.current_period_end).days < c.expired_days
    ):
        return False
    sample = int.from_bytes(sha256(b"traffic" + key.bytes + user.bytes).digest()[:8], "big") / 2**64
    return sample < c.traffic / 100


def discount(
    price: int, package: Package, body: Preview, promos: list[Promotion], stack: bool
) -> tuple[int, list[str]]:
    total = price
    codes: list[str] = []
    for p in sorted(promos, key=lambda p: (p.automatic, -p.priority)):
        if total == 0 or codes and not stack:
            break
        try:
            new = p.apply(total, package.term, body.currency)
        except ValueError:
            continue
        if new < total:
            total = new
            codes.append(p.code)
    return total, codes
