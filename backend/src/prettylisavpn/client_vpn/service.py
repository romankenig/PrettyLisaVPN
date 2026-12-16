"""Authenticated, account-serialized reservations. SSH belongs exclusively to the worker."""

from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from prettylisavpn.auth.session_service import AccessIdentity, AuthenticatedSessionHandler
from prettylisavpn.auth_sessions.model import AuthSessionRecord
from prettylisavpn.client_vpn.domain import (
    HEARTBEAT_SECONDS,
    NODE_TTL_SECONDS,
    ConnectRequest,
    allocate_address,
    deadline,
)
from prettylisavpn.client_vpn.methods import base_method, lease_credential, profile
from prettylisavpn.client_vpn.model import ClientLeaseRecord
from prettylisavpn.client_vpn.quota import ClientQuotaRepository
from prettylisavpn.config import Settings
from prettylisavpn.connections import Postgres
from prettylisavpn.devices.domain import DevicePlatform, DeviceStatus
from prettylisavpn.devices.model import DeviceRecord
from prettylisavpn.fleet.domain import FleetError, proxy_address_supported
from prettylisavpn.fleet.method_check_model import MethodCheckRecord
from prettylisavpn.fleet.model import FleetMethodRecord, FleetNodeRecord
from prettylisavpn.fleet.service import FleetService
from prettylisavpn.fleet.shared_policy import (
    MANAGED_END,
    MANAGED_START,
    OWNER_CAPACITY_LIMIT,
    RELAY_END,
    RELAY_START,
    allocate_shared_address,
    lease_id,
    snapshot_fresh,
)
from prettylisavpn.product_analytics.geo import request_country
from prettylisavpn.subscriptions.domain import SubscriptionPlan
from prettylisavpn.subscriptions.repository import SubscriptionRepository
from prettylisavpn.users.domain import UserStatus
from prettylisavpn.users.model import UserRecord


async def principals_valid(
    session: AsyncSession, identity: AccessIdentity, now: datetime, method: str = "wireguard"
) -> bool:
    return await valid_device(session, identity, now, method) is not None


async def valid_device(
    session: AsyncSession, identity: AccessIdentity, now: datetime, method: str = "wireguard"
) -> DeviceRecord | None:
    principals = (
        await session.execute(
            select(UserRecord, DeviceRecord, AuthSessionRecord)
            .join(DeviceRecord, DeviceRecord.user_id == UserRecord.id)
            .join(AuthSessionRecord, AuthSessionRecord.device_id == DeviceRecord.id)
            .where(
                UserRecord.id == identity.user_id,
                DeviceRecord.id == identity.device_id,
                AuthSessionRecord.id == identity.session_id,
            )
        )
    ).one_or_none()
    if principals is None:
        return None
    user, device, auth = principals
    valid = bool(
        user
        and user.status == UserStatus.ACTIVE
        and device
        and device.user_id == identity.user_id
        and device.status == DeviceStatus.ACTIVE
        and (
            (device.platform == DevicePlatform.CHROME_EXTENSION and method == "https_proxy")
            or (
                method != "https_proxy"
                and device.platform
                in (
                    DevicePlatform.ANDROID,
                    DevicePlatform.ANDROID_TV,
                    DevicePlatform.WINDOWS,
                    DevicePlatform.IOS,
                    DevicePlatform.MACOS,
                    DevicePlatform.CHROME_EXTENSION,
                )
            )
        )
        and auth
        and auth.user_id == identity.user_id
        and auth.device_id == identity.device_id
        and auth.revoked_at is None
        and auth.expires_at > now
    )
    return device if valid else None


async def view(
    session: AsyncSession,
    row: ClientLeaseRecord,
    settings: Settings | None = None,
    *,
    resolved: tuple[FleetNodeRecord, FleetMethodRecord, FleetNodeRecord | None] | None = None,
) -> dict[str, Any]:
    managed = base_method(row.method) != "wireguard"
    relay_record = aliased(FleetNodeRecord)
    node, method, relay = (
        resolved
        or (
            await session.execute(
                select(FleetNodeRecord, FleetMethodRecord, relay_record)
                .join(FleetMethodRecord, FleetMethodRecord.node_id == FleetNodeRecord.id)
                .outerjoin(relay_record, relay_record.id == row.relay_node_id)
                .where(
                    FleetNodeRecord.id == row.node_id,
                    FleetMethodRecord.method == ("managed" if managed else "wireguard"),
                )
            )
        ).one()
    )
    result: dict[str, Any] = {
        "id": str(row.id),
        "status": row.status,
        "code": row.code,
        "country": node.country_code,
        "method": row.method,
        "intermediate": {"name": relay.name, "country": relay.country_code} if relay else None,
        "expires_at": row.expires_at,
        "heartbeat_seconds": HEARTBEAT_SECONDS,
        "heartbeat_required": False,
        "removed_at": row.removed_at,
    }
    if row.method == "https_proxy":
        result["heartbeat_required"] = True
    if row.status == "READY" and row.method == "https_proxy":
        result["configuration"] = {
            "proxy": {
                "scheme": "https",
                "host": method.configuration["proxy_host"],
                "port": row.engine_port,
                "username": str(row.id),
                "password": lease_credential(
                    settings.managed_vpn_secret if settings else None, row.id, row.node_id
                ).get_secret_value(),
            },
            "expected_egress_ips": node.expected_egress_ips,
            "scope": "browser",
            "dns": "remote",
            "ipv6": "blocked",
        }
    elif row.status == "READY" and managed:
        assert row.engine_port is not None
        result["configuration"] = {
            "engine_profile": profile(
                method=row.method,
                lease_id=row.id,
                node_id=row.node_id,
                key=settings.managed_vpn_secret if settings else None,
                host=relay.host if relay else node.host,
                port=row.relay_port if relay and row.relay_port else row.engine_port,
                country=node.country_code,
                public_key=method.public_key,
                configuration=method.configuration,
            ),
            "expected_egress_ips": node.expected_egress_ips,
        }
    elif row.status == "READY":
        result["configuration"] = {
            "address": row.address,
            "server_public_key": method.public_key,
            "endpoint": f"{relay.host}:{row.relay_port}"
            if relay
            else f"{node.host}:{method.configuration['listen_port']}",
            "dns": ["1.1.1.1", "9.9.9.9"],
            "allowed_ips": ["0.0.0.0/0", "::/0"],
            "mtu": method.configuration["mtu"],
            "persistent_keepalive": 25,
            "expected_egress_ips": node.expected_egress_ips,
        }
    return result


class ClientVpnService:
    def __init__(
        self,
        postgres: Postgres,
        auth: AuthenticatedSessionHandler,
        settings: Settings,
        fleet: FleetService,
    ) -> None:
        self.postgres, self.auth, self.settings, self.fleet = postgres, auth, settings, fleet

    async def identity(self, token: str) -> AccessIdentity:
        if not self.settings.fleet_enabled:
            raise FleetError("VPN_UNAVAILABLE", 503)
        return await self.auth.authenticate(token)

    async def connect(
        self, token: str, data: ConnectRequest, request_id: UUID, *, allow_proxy_ip: bool = False
    ) -> dict[str, Any]:
        if not self.settings.client_vpn_enabled:
            raise FleetError("VPN_UNAVAILABLE", 503)
        identity = await self.identity(token)
        if identity.is_demo and (data.country != "AUTO" or data.traffic_mode != "all"):
            raise FleetError("REGISTRATION_REQUIRED", 403)
        managed = base_method(data.method) != "wireguard"
        if managed and not self.settings.managed_vpn_enabled:
            raise FleetError("VPN_METHOD_UNAVAILABLE", 503)
        snapshot = await self.fleet.monitoring(days=1)
        candidates = sorted(
            (item for item in snapshot["nodes"] if item["available"]),
            key=lambda item: (-item["quality"], item["id"]),
        )
        now = datetime.now(UTC)
        async with self.postgres.session() as session, session.begin():
            await session.scalar(
                select(UserRecord).where(UserRecord.id == identity.user_id).with_for_update()
            )
            # Read principals after taking the account lock. Combining that read
            # with the lock could retain a pre-revocation READ COMMITTED snapshot.
            device = await valid_device(session, identity, now, data.method)
            if device is None:
                raise FleetError("ACCOUNT_UNAVAILABLE", 403)
            existing = list(
                await session.scalars(
                    select(ClientLeaseRecord).where(
                        or_(
                            and_(
                                ClientLeaseRecord.user_id == identity.user_id,
                                ClientLeaseRecord.request_id == request_id,
                            ),
                            and_(
                                ClientLeaseRecord.removed_at.is_(None),
                                or_(
                                    ClientLeaseRecord.device_id == identity.device_id,
                                    ClientLeaseRecord.public_key == data.public_key,
                                ),
                            ),
                        )
                    )
                )
            )
            previous = next(
                (
                    row
                    for row in existing
                    if row.user_id == identity.user_id and row.request_id == request_id
                ),
                None,
            )
            if previous:
                if (
                    previous.device_id != identity.device_id
                    or previous.public_key != data.public_key
                    or previous.country != data.country
                    or previous.method != data.method
                    or (
                        previous.traffic_mode is not None
                        and previous.traffic_mode != data.traffic_mode
                    )
                    or (
                        data.traffic_mode == "include"
                        and data.service_ids is not None
                        and set(previous.service_ids or [])
                        != {str(value) for value in data.service_ids}
                    )
                    or (
                        data.traffic_mode == "include"
                        and data.custom_rules is not None
                        and set(previous.custom_rules or []) != set(data.custom_rules)
                    )
                ):
                    raise FleetError("VPN_IDEMPOTENCY_CONFLICT", 409)
                return await view(session, previous, self.settings)
            if any(
                row.device_id == identity.device_id and row.removed_at is None for row in existing
            ):
                raise FleetError("VPN_CLEANUP_PENDING", 409)
            if any(
                row.public_key == data.public_key and row.removed_at is None for row in existing
            ):
                raise FleetError("VPN_KEY_IN_USE", 409)
            subscription = await SubscriptionRepository(session).get_by_user_id(identity.user_id)
            if subscription is None:
                raise FleetError("ACCOUNT_UNAVAILABLE", 403)
            if subscription.plan is SubscriptionPlan.DEMO and (
                data.country != "AUTO" or data.traffic_mode != "all"
            ):
                raise FleetError("REGISTRATION_REQUIRED", 403)
            quota = (
                await ClientQuotaRepository(session).display(identity.user_id, now)
                if subscription.effective_plan(now)
                in (SubscriptionPlan.FREE, SubscriptionPlan.DEMO)
                else None
            )
            is_free, expires = deadline(subscription, now, quota.usable_seconds if quota else 0)
            if quota and quota.available_seconds <= 0:
                raise FleetError("FREE_QUOTA_RESERVED", 409)
            if (
                data.country == "AUTO"
                and device is not None
                and device.platform == DevicePlatform.CHROME_EXTENSION
            ):
                # A node can be healthy globally but unreachable on this device's
                # network. Prefer another eligible exit after an unverified attempt
                # has actually been removed. Never alter quota or entitlement filters.
                tried = set(
                    await session.scalars(
                        select(ClientLeaseRecord.node_id)
                        .where(
                            ClientLeaseRecord.device_id == identity.device_id,
                            ClientLeaseRecord.user_id == identity.user_id,
                            ClientLeaseRecord.method == data.method,
                            ClientLeaseRecord.country == "AUTO",
                            ClientLeaseRecord.verified_at.is_(None),
                            ClientLeaseRecord.removed_at.is_not(None),
                            ClientLeaseRecord.created_at > now - timedelta(minutes=5),
                        )
                        .order_by(ClientLeaseRecord.created_at.desc())
                        .limit(16)
                    )
                )
                candidates.sort(key=lambda item: UUID(item["id"]) in tried)
            # Acquire the small candidate roster in UUID order. Exit/relay capacity
            # reservations and administrative group changes share these locks.
            locked = (
                await session.scalars(
                    select(FleetNodeRecord)
                    .where(FleetNodeRecord.id.in_([UUID(item["id"]) for item in candidates]))
                    .order_by(FleetNodeRecord.id)
                    .with_for_update()
                )
            ).all()
            nodes = {node.id: node for node in locked}
            relay: FleetNodeRecord | None = None
            relay_port: int | None = None
            if data.method.endswith("_relay"):
                for candidate in candidates:
                    intermediate = nodes[UUID(candidate["id"])]
                    if not intermediate.enabled or intermediate.group != "INTERMEDIATE":
                        continue
                    relay_method = await session.get(
                        FleetMethodRecord, (intermediate.id, "wireguard")
                    )
                    if not relay_method or relay_method.state != "READY":
                        continue
                    if self.settings.fleet_shared_nodes and (
                        intermediate.capacity > OWNER_CAPACITY_LIMIT
                        or not snapshot_fresh(relay_method.configuration, now)
                    ):
                        continue
                    ports = set(
                        (
                            await session.scalars(
                                select(ClientLeaseRecord.relay_port).where(
                                    ClientLeaseRecord.relay_node_id == intermediate.id,
                                    ClientLeaseRecord.removed_at.is_(None),
                                )
                            )
                        ).all()
                    )
                    if len(ports) < intermediate.capacity:
                        ports.update(
                            await session.scalars(
                                select(MethodCheckRecord.relay_port).where(
                                    MethodCheckRecord.relay_node_id == intermediate.id,
                                    MethodCheckRecord.reserved_until > now,
                                )
                            )
                        )
                        port_range = (
                            range(RELAY_START, RELAY_END)
                            if self.settings.fleet_shared_nodes
                            else range(20000, 30000)
                        )
                        relay_port = next((port for port in port_range if port not in ports), None)
                        if relay_port is not None:
                            relay = intermediate
                            break
                if relay is None:
                    raise FleetError("VPN_NO_AVAILABLE_RELAY", 503)
            for candidate in candidates:
                node = nodes.get(UUID(candidate["id"]))
                if (
                    not node
                    or not node.enabled
                    or node.group == "INTERMEDIATE"
                    or (is_free and not node.is_available_for_free)
                    or (data.country != "AUTO" and node.country_code != data.country)
                ):
                    continue
                method = await session.get(
                    FleetMethodRecord, (node.id, "managed" if managed else "wireguard")
                )
                if not method or method.state != "READY" or not method.public_key:
                    continue
                if self.settings.fleet_shared_nodes and (
                    node.capacity > OWNER_CAPACITY_LIMIT
                    or not snapshot_fresh(method.configuration, now)
                ):
                    continue
                if data.method == "https_proxy" and not proxy_address_supported(
                    method.configuration.get("proxy_host"), allow_ip=allow_proxy_ip
                ):
                    continue
                leases = list(
                    (
                        await session.scalars(
                            select(ClientLeaseRecord).where(
                                ClientLeaseRecord.node_id == node.id,
                                ClientLeaseRecord.removed_at.is_(None),
                            )
                        )
                    ).all()
                )
                if len(leases) >= node.capacity:
                    continue
                address: str | None = None
                engine_port: int | None = None
                if managed:
                    used_ports = {item.engine_port for item in leases}
                    port_range = (
                        range(MANAGED_START, MANAGED_END)
                        if self.settings.fleet_shared_nodes
                        else range(40000, 49900)
                    )
                    engine_port = next(
                        (port for port in port_range if port not in used_ports), None
                    )
                    if engine_port is None:
                        continue
                else:
                    try:
                        allocator = (
                            allocate_shared_address
                            if self.settings.fleet_shared_nodes
                            else allocate_address
                        )
                        address = allocator(
                            method.configuration,
                            {item.address for item in leases if item.address is not None},
                        )
                    except FleetError:
                        continue
                row = ClientLeaseRecord(
                    id=lease_id(self.settings.fleet_shared_nodes),
                    source_country=request_country.get(),
                    request_id=request_id,
                    user_id=identity.user_id,
                    device_id=identity.device_id,
                    auth_session_id=identity.session_id,
                    node_id=node.id,
                    method=data.method,
                    traffic_mode=data.traffic_mode
                    if "traffic_mode" in data.model_fields_set
                    else None,
                    service_ids=list(dict.fromkeys(str(value) for value in data.service_ids))
                    if data.service_ids is not None and data.traffic_mode == "include"
                    else None,
                    custom_rules=data.custom_rules if data.traffic_mode == "include" else None,
                    relay_node_id=relay.id if relay else None,
                    relay_port=relay_port,
                    country=data.country,
                    public_key=data.public_key,
                    address=address,
                    engine_port=engine_port,
                    is_free=is_free,
                    plan_snapshot=subscription.effective_plan(now).value,
                    created_at=now,
                    expires_at=expires,
                    quota_reserved_until=min(
                        expires,
                        now + timedelta(seconds=min(NODE_TTL_SECONDS, quota.available_seconds)),
                    )
                    if quota
                    else None,
                    heartbeat_at=now,
                    next_attempt_at=now,
                )
                session.add(row)
                await session.flush()
                return await view(session, row, self.settings, resolved=(node, method, relay))
            raise FleetError("VPN_NO_AVAILABLE_NODE", 503)

    async def get(
        self,
        token: str,
        identifier: UUID | None = None,
        action: str = "get",
        observed_ip: str | None = None,
    ) -> dict[str, Any] | None:
        identity = await self.identity(token)
        now = datetime.now(UTC)
        async with self.postgres.session() as session, session.begin():
            query = select(ClientLeaseRecord).where(
                ClientLeaseRecord.user_id == identity.user_id,
                ClientLeaseRecord.device_id == identity.device_id,
            )
            query = (
                query.where(ClientLeaseRecord.id == identifier)
                if identifier
                else query.where(ClientLeaseRecord.removed_at.is_(None))
            )
            node = None
            if action == "probe":
                # Lock only the lease; reading the exit alongside it avoids another
                # database round trip in the client's bounded reachability check.
                found = (
                    await session.execute(
                        query.add_columns(FleetNodeRecord)
                        .outerjoin(FleetNodeRecord, FleetNodeRecord.id == ClientLeaseRecord.node_id)
                        .with_for_update(of=ClientLeaseRecord)
                    )
                ).one_or_none()
                row, node = found if found is not None else (None, None)
            else:
                row = await session.scalar(query.with_for_update())
            if row is None:
                if identifier:
                    raise FleetError("VPN_SESSION_NOT_FOUND", 404)
                return None
            if action == "heartbeat" and row.status in ("PROVISIONING", "READY"):
                row.heartbeat_at = now
            if action == "revoke" and row.removed_at is None:
                row.disconnected_at = row.disconnected_at or now
                row.status, row.next_attempt_at = "REVOKING", now
            if action == "probe":
                verified = bool(
                    row.status == "READY"
                    and row.expires_at > now
                    and node
                    and observed_ip in node.expected_egress_ips
                )
                if verified and row.verified_at is None:
                    row.verified_at = now
                return {
                    "verified": verified,
                    "ip": observed_ip,
                }
            return await view(session, row, self.settings)
