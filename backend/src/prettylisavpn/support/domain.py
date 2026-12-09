"""The shared support contract accepts only an explicit diagnostic projection."""

from datetime import datetime
from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

from prettylisavpn.support.android_diagnostics import AndroidDiagnostics

Version = Annotated[
    str, Field(max_length=160, pattern=r"^[0-9]+\.[0-9]+\.[0-9]+(?:[-+][0-9A-Za-z.+-]+)?$")
]


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)


class VpnDiagnostics(StrictModel):
    phase: Literal[
        "RECONCILING",
        "CONNECTING",
        "DISCONNECTING",
        "DISCONNECTED",
        "CONNECTED",
        "TUNNEL_ESTABLISHED",
        "VERIFYING_INTERNET",
        "DEGRADED",
        "FAILED",
        "UNAVAILABLE",
    ]
    backend: Literal["UNKNOWN", "ACTIVE", "NONE", "UNAVAILABLE"]
    tunnel: Literal["UNKNOWN", "UP", "DOWN", "UNAVAILABLE"]
    session_id: UUID | None
    failure_code: (
        Literal[
            "TRANSPORT_TIMEOUT",
            "HANDSHAKE_FAILED",
            "TUNNEL_ESTABLISHED_NO_TRAFFIC",
            "DNS_FAILED",
            "HTTPS_CHECK_FAILED",
            "EGRESS_MISMATCH",
            "ROUTE_LEAK_DETECTED",
            "SERVER_UNREACHABLE",
            "OBFUSCATION_FAILED",
            "UNKNOWN",
            "CONNECTION_FAILED",
            "INTERNET_UNVERIFIED",
            "UNSUPPORTED_CONFIGURATION",
            "RUNTIME_UNAVAILABLE",
        ]
        | None
    )


class DiagnosticContext(StrictModel):
    collected_at: datetime
    frontend_version: Version | None
    backend_version: Version | None
    language: Annotated[str, Field(max_length=40, pattern=r"^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$")]
    timezone: Annotated[str, Field(max_length=80, pattern=r"^[A-Za-z0-9_+/-]+$")]
    plan: Literal["FREE", "PREMIUM", "PLATINUM"] | None
    auth_session_id: UUID | None
    vpn: VpnDiagnostics

    @field_validator("collected_at")
    @classmethod
    def utc_required(cls, value: datetime) -> datetime:
        offset = value.utcoffset()
        if offset is None or offset.total_seconds() != 0:
            raise ValueError("UTC required")
        return value


class Diagnostics(DiagnosticContext):
    schema_version: Literal[1]
    platform: Literal["WINDOWS"]


WindowsMethod = Literal[
    "unknown",
    "wireguard",
    "wireguard_relay",
    "amneziawg",
    "amneziawg_relay",
    "sstp",
    "sstp_relay",
    "softether",
    "softether_relay",
    "shadowsocks2022",
    "shadowsocks2022_relay",
    "vmess",
    "vmess_relay",
    "vless",
    "vless_relay",
    "vless_reality",
    "vless_reality_relay",
    "hysteria",
    "hysteria_relay",
    "hysteria2",
    "hysteria2_relay",
    "hysteria2_salamander",
    "hysteria2_salamander_relay",
]

WindowsCode = (
    Literal[
        "UNKNOWN",
        "CANCELLED",
        "VPN_CONNECTION_LOST",
        "VPN_TUNNEL_DOWN",
        "VPN_DNS_FAILED",
        "VPN_DNS_TIMEOUT",
        "VPN_HTTPS_FAILED",
        "VPN_HTTPS_TIMEOUT",
        "VPN_HTTP_REJECTED",
        "VPN_PROBE_INVALID_RESPONSE",
        "VPN_EGRESS_MISMATCH",
        "VPN_VERIFICATION_FAILED",
        "VPN_NETWORK_ERROR",
        "VPN_SERVER_UNAVAILABLE",
        "VPN_SETUP_TIMEOUT",
        "VPN_SETUP_FAILED",
        "VPN_INVALID_RESPONSE",
        "VPN_INVALID_CONFIGURATION",
        "VPN_ACCESS_ENDED",
        "VPN_SESSION_EXPIRED",
        "VPN_HEARTBEAT_EXPIRED",
        "VPN_CLEANUP_PENDING",
        "CLEANUP_FAILED",
        "ENGINE_UNAVAILABLE",
        "ENGINE_TIMEOUT",
        "ENGINE_INVALID_RESPONSE",
        "ENGINE_START_FAILED",
        "ENGINE_CLEANUP_FAILED",
        "ENGINE_CLEANUP_REQUIRED",
        "ENGINE_OWNER_MISMATCH",
        "WIREGUARD_UNAVAILABLE",
        "VPN_SERVICE_UNAVAILABLE",
        "VPN_CONFLICT",
        "VPN_DNS_CACHE_FAILED",
        "AUTH_INVALID",
        "DEVICE_REVOKED",
        "ACCOUNT_UNAVAILABLE",
        "FREE_QUOTA_EXHAUSTED",
        "FREE_DAILY_LIMIT_REACHED",
        "FREE_QUOTA_RESERVED",
        "DEMO_QUOTA_EXHAUSTED",
        "REGISTRATION_REQUIRED",
    ]
    | None
)


class WindowsEvent(StrictModel):
    at: datetime
    elapsed_ms: int = Field(ge=0, le=604_800_000)
    duration_ms: int = Field(ge=0, le=604_800_000)
    attempt_id: UUID
    session_id: UUID | None
    method: WindowsMethod
    stage: Literal[
        "CONNECTION",
        "PREPARE",
        "ADMISSION",
        "PROVISIONING",
        "RUNTIME_START",
        "RUNTIME_STATUS",
        "VERIFY",
        "DNS",
        "HTTPS",
        "EGRESS",
        "HEARTBEAT",
        "CLEANUP_LOCAL",
        "CLEANUP_REMOTE",
    ]
    outcome: Literal["STARTED", "SUCCESS", "FAILURE", "CANCELLED"]
    code: WindowsCode
    timeout_ms: int | None = Field(ge=0, le=120_000)
    http_status_class: int | None = Field(ge=1, le=5)
    consecutive_failures: int = Field(ge=0, le=100)

    @field_validator("at")
    @classmethod
    def utc_required(cls, value: datetime) -> datetime:
        offset = value.utcoffset()
        if offset is None or offset.total_seconds() != 0:
            raise ValueError("UTC required")
        return value


class WindowsLog(StrictModel):
    events: list[WindowsEvent] = Field(max_length=100)
    last_failure: WindowsEvent | None
    dropped_events: int = Field(ge=0, le=2_147_483_647)

    @model_validator(mode="after")
    def failure_snapshot(self) -> Self:
        if self.last_failure is not None and self.last_failure.outcome != "FAILURE":
            raise ValueError("Failure snapshot requires FAILURE")
        return self


class ConnectionStage(StrictModel):
    stage: Literal[
        "PREPARE", "ADMISSION", "PROVISIONING", "RUNTIME_START", "VERIFY", "DNS", "HTTPS", "EGRESS"
    ]
    outcome: Literal["SUCCESS", "FAILURE", "CANCELLED", "TIMEOUT"]
    duration_ms: int = Field(ge=0, le=604_800_000)
    timeout_ms: int | None = Field(ge=0, le=120_000)
    code: WindowsCode


class ConnectionSample(StrictModel):
    environment: Literal["testing", "production", "unknown"]
    day: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    version: str = Field(pattern=r"^\d{1,4}\.\d{1,4}\.\d{1,4}$")
    policy: Literal["per-method-25s-v1"]
    method: WindowsMethod
    outcome: Literal["SUCCESS", "FAILURE", "CANCELLED", "TIMEOUT", "INTERRUPTED", "PENDING"]
    duration_ms: int = Field(ge=0, le=604_800_000)
    timeout_ms: Literal[25000]
    stages: list[ConnectionStage] = Field(max_length=16)
    dropped_stages: int = Field(ge=0, le=2_147_483_647)


class WindowsDiagnostics(DiagnosticContext):
    schema_version: Literal[4]
    platform: Literal["WINDOWS"]
    logs: WindowsLog
    connection_statistics: list[ConnectionSample] | None = Field(default=None, max_length=200)


WindowsSupport = Annotated[Diagnostics | WindowsDiagnostics, Field(discriminator="schema_version")]


class ChromeEvent(StrictModel):
    at: datetime
    phase: Literal[
        "DISCONNECTED", "CONNECTING", "VERIFYING", "CONNECTED", "DISCONNECTING", "FAILED"
    ]
    code: (
        Literal[
            "NETWORK_ERROR",
            "EGRESS_MISMATCH",
            "PROXY_CONTROL_LOST",
            "PRIVACY_CONTROL_LOST",
            "VPN_SESSION_EXPIRED",
            "CONNECTION_TIMEOUT",
            "VPN_CLEANUP_PENDING",
            "SERVICE_UNAVAILABLE",
            "INVALID_RESPONSE",
            "SIGN_IN_REQUIRED",
            "REQUEST_FAILED",
        ]
        | None
    )

    @field_validator("at")
    @classmethod
    def utc_required(cls, value: datetime) -> datetime:
        offset = value.utcoffset()
        if offset is None or offset.total_seconds() != 0:
            raise ValueError("UTC required")
        return value


class ChromeDiagnostics(DiagnosticContext):
    schema_version: Literal[3]
    platform: Literal["CHROME_EXTENSION"]
    events: list[ChromeEvent] = Field(max_length=100)


class Report(StrictModel):
    request_id: UUID
    subject: str = Field(min_length=1, max_length=120)
    description: str = Field(min_length=1, max_length=4000)
    reply_email: EmailStr = Field(max_length=254)
    diagnostics: (
        Annotated[
            WindowsSupport | AndroidDiagnostics | ChromeDiagnostics, Field(discriminator="platform")
        ]
        | None
    )

    @model_validator(mode="after")
    def valid_text(self) -> Self:
        if not self.subject.strip() or not self.description.strip():
            raise ValueError("Empty text")
        if any(ord(c) < 32 or ord(c) == 127 for c in self.subject):
            raise ValueError("Invalid subject")
        if any(ord(c) < 32 and c not in "\n\r\t" for c in self.description):
            raise ValueError("Invalid description")
        if any(c in str(self.reply_email) for c in "\r\n"):
            raise ValueError("Invalid reply address")
        return self


Status = Literal["ACCEPTED", "RETRYING", "SENT", "FAILED", "EXPIRED"]


class Receipt(StrictModel):
    request_id: UUID
    status: Status


class SupportError(Exception):
    def __init__(self, code: str, status: int) -> None:
        self.code = code
        self.status = status
        super().__init__(code)
