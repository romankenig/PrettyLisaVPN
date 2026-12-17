"""Application factory and thin operational HTTP endpoints."""

import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import cast

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from pydantic import BaseModel
from starlette.exceptions import HTTPException
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from prettylisavpn.account_messages.campaign_router import router as campaigns_router
from prettylisavpn.account_messages.campaign_service import CampaignService
from prettylisavpn.account_messages.router import router as messages_router
from prettylisavpn.account_messages.service import AccountMessagesService
from prettylisavpn.auth.events import DatabaseProductEventSink
from prettylisavpn.auth.router import account_router
from prettylisavpn.auth.router import router as auth_router
from prettylisavpn.auth.service import (
    LoginHandler,
    LoginService,
    OtpIssuer,
    OtpVerifier,
    ProductEventSink,
)
from prettylisavpn.auth.session_service import (
    AuthenticatedSessionHandler,
    AuthenticatedSessionService,
)
from prettylisavpn.billing.cardlink import CallbackHandler, CardlinkAPI, CardlinkCallbacks
from prettylisavpn.billing.cardlink_routes import router as cardlink_router
from prettylisavpn.billing.cardlink_store import PostgresCardlinkReceipts
from prettylisavpn.billing.commerce import Commerce
from prettylisavpn.billing.commerce_routes import router as commerce_router
from prettylisavpn.billing.operations import BillingOperationsService
from prettylisavpn.billing.platega import PlategaBillingProvider
from prettylisavpn.billing.platega_api import PlategaAPI
from prettylisavpn.billing.platega_callbacks import PlategaCallbacks
from prettylisavpn.billing.platega_routes import router as platega_router
from prettylisavpn.billing.platega_trace import PlategaTrace
from prettylisavpn.billing.provider import BillingProvider, validate_provider
from prettylisavpn.billing.public_catalog import PublicCatalogService
from prettylisavpn.billing.public_routes import router as payment_public_router
from prettylisavpn.billing.renewals import BillingRenewals
from prettylisavpn.billing.router import router as billing_router
from prettylisavpn.billing.sandbox import SandboxBillingProvider
from prettylisavpn.billing.service import BillingOverviewPort, BillingOverviewService
from prettylisavpn.billing.web_routes import native_router as billing_portal_router
from prettylisavpn.billing.web_routes import router as billing_web_router
from prettylisavpn.billing.web_sessions import BillingWebSessions, RedisWebTokens
from prettylisavpn.billing.worker import BillingWorkerPort
from prettylisavpn.client_vpn.router import common_router as client_sessions_router
from prettylisavpn.client_vpn.router import router as client_vpn_router
from prettylisavpn.client_vpn.service import ClientVpnService
from prettylisavpn.config import Settings
from prettylisavpn.connections import Postgres, Valkey
from prettylisavpn.demo.domain import RegistrationRequiredError
from prettylisavpn.demo.router import router as demo_router
from prettylisavpn.demo.service import DemoService, RedisAdmissionLimit
from prettylisavpn.devices.domain import DeviceAccessLimitedError
from prettylisavpn.devices.management import DeviceManagementHandler, DeviceManagementService
from prettylisavpn.devices.remote import router as remote_router
from prettylisavpn.devices.router import router as devices_router
from prettylisavpn.emailing.domain import EmailProvider, EmailProviderConfigurationError
from prettylisavpn.emailing.timeweb import TimewebEmailProvider, payments_email_provider
from prettylisavpn.fleet.domain import FleetError
from prettylisavpn.fleet.router import router as fleet_router
from prettylisavpn.fleet.service import FleetService
from prettylisavpn.locations import router as locations_router
from prettylisavpn.logging import configure_logging
from prettylisavpn.main_errors import error_response
from prettylisavpn.product_analytics.activity import DatabaseActivitySink
from prettylisavpn.product_analytics.app_versions import (
    AppVersionAnalytics,
    AppVersionContextMiddleware,
)
from prettylisavpn.product_analytics.geo import CountryContext
from prettylisavpn.product_analytics.router import router as analytics_router
from prettylisavpn.product_analytics.service import ProductAnalyticsService
from prettylisavpn.readiness import Dependency, Readiness
from prettylisavpn.support.delivery import (
    SupportMailPort,
    SupportSmtpMailer,
    SupportWorker,
    SupportWorkerPort,
)
from prettylisavpn.support.public_routes import router as support_public_router
from prettylisavpn.support.router import router as support_router
from prettylisavpn.support.service import SupportService
from prettylisavpn.traffic.router import router as traffic_router
from prettylisavpn.traffic.service import DatabaseCatalog, TrafficCatalogService

logger = logging.getLogger(__name__)


class SafeExceptionMiddleware:
    """Contain unexpected errors before Uvicorn can log sensitive tracebacks."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        started = False

        async def tracked_send(message: Message) -> None:
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
            await send(message)

        try:
            await self.app(scope, receive, tracked_send)
        except Exception:
            logger.error("request_failed")
            if not started:
                await error_response("internal_error", 500)(scope, receive, send)


class HealthResponse(BaseModel):
    status: str = "ok"


class VersionResponse(BaseModel):
    application_name: str
    application_version: str
    environment: str


class ReadyResponse(BaseModel):
    status: str
    dependencies: dict[str, bool]


def create_app(
    settings: Settings | None = None,
    *,
    postgres: Dependency | None = None,
    valkey: Dependency | None = None,
    otp_service: OtpIssuer | None = None,
    email_provider: EmailProvider | None = None,
    product_events: ProductEventSink | None = None,
    login_service: LoginHandler | None = None,
    authenticated_sessions: AuthenticatedSessionHandler | None = None,
    device_management: DeviceManagementHandler | None = None,
    support_mailer: SupportMailPort | None = None,
    support_worker: SupportWorkerPort | None = None,
    billing: BillingOverviewPort | None = None,
    billing_provider: BillingProvider | None = None,
    billing_worker: BillingWorkerPort | None = None,
    cardlink_callbacks: CallbackHandler | None = None,
    fleet: FleetService | None = None,
    client_vpn: ClientVpnService | None = None,
) -> FastAPI:
    validate_provider(billing_provider)
    config = settings if settings is not None else Settings()
    if (
        billing_provider is not None
        and billing_provider.sandbox
        and config.environment not in ("development", "test")
    ):
        raise ValueError("Sandbox billing requires development or test environment")
    configure_logging(config.log_level)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        pg = postgres if postgres is not None else Postgres(config)
        try:
            active_billing_provider = billing_provider
            if active_billing_provider is None and config.billing_provider == "sandbox":
                active_billing_provider = SandboxBillingProvider(cast(Postgres, pg), config)
            if active_billing_provider is None and config.billing_provider == "platega":
                assert config.platega_secret is not None
                active_billing_provider = PlategaBillingProvider(
                    cast(Postgres, pg),
                    PlategaAPI(
                        config.platega_merchant_id,
                        config.platega_secret,
                        website_origin=config.public_website_origin,
                    ),
                    one_time=config.platega_checkout_mode == "one_time",
                    checkout_origin=config.public_website_origin,
                )
            cache = valkey if valkey is not None else Valkey(config)
            try:
                app.state.postgres = pg
                app.state.platega_callbacks = (
                    PlategaCallbacks(
                        cast(Postgres, pg), config.platega_merchant_id, config.platega_secret
                    )
                    if isinstance(active_billing_provider, PlategaBillingProvider)
                    and config.platega_secret is not None
                    else None
                )
                if isinstance(active_billing_provider, PlategaBillingProvider):
                    trace = PlategaTrace(cast(Valkey, cache).client, config.public_website_origin)
                    active_billing_provider.trace = trace
                    if app.state.platega_callbacks is not None:
                        app.state.platega_callbacks.trace = trace
                if cardlink_callbacks is None and config.cardlink_api_token is not None:
                    app.state.cardlink_callbacks = CardlinkCallbacks(
                        config.cardlink_api_token,
                        CardlinkAPI(config.cardlink_api_token),
                        PostgresCardlinkReceipts(cast(Postgres, pg)),
                    )
                app.state.product_analytics = ProductAnalyticsService(cast(Postgres, pg))
                activity_sink = DatabaseActivitySink(cast(Postgres, pg))
                app.state.app_versions = AppVersionAnalytics(cast(Postgres, pg))
                app.state.fleet_settings = config
                app.state.fleet = fleet or FleetService(cast(Postgres, pg), config)
                app.state.valkey = cache
                app.state.demo = (
                    DemoService(cast(Postgres, pg), config, RedisAdmissionLimit(cache.client))
                    if isinstance(cache, Valkey)
                    else None
                )
                app.state.otp_service = (
                    otp_service if otp_service is not None else cast(Valkey, cache).otp
                )
                if email_provider is not None:
                    app.state.email_provider = email_provider
                else:
                    try:
                        app.state.email_provider = TimewebEmailProvider.from_settings(config)
                    except EmailProviderConfigurationError:
                        logger.warning("email_provider_configuration_invalid")
                        app.state.email_provider = None
                app.state.product_events = (
                    product_events
                    if product_events is not None
                    else DatabaseProductEventSink(cast(Postgres, pg))
                )
                app.state.login_service = (
                    login_service
                    if login_service is not None
                    else LoginService(
                        cast(OtpVerifier, app.state.otp_service),
                        cast(Postgres, pg),
                        cast(ProductEventSink, app.state.product_events),
                        config,
                        activity=activity_sink,
                    )
                )
                app.state.authenticated_sessions = (
                    authenticated_sessions
                    if authenticated_sessions is not None
                    else AuthenticatedSessionService(
                        cast(Postgres, pg),
                        cast(ProductEventSink, app.state.product_events),
                        config,
                        activity=activity_sink,
                        app_activity=app.state.app_versions,
                    )
                )
                app.state.message_campaigns = CampaignService(
                    cast(Postgres, pg), shared_control_plane=config.shared_control_plane
                )
                app.state.account_messages = AccountMessagesService(
                    cast(Postgres, pg),
                    cast(AuthenticatedSessionHandler, app.state.authenticated_sessions),
                    app_activity=app.state.app_versions,
                )
                app.state.client_vpn = client_vpn or ClientVpnService(
                    cast(Postgres, pg),
                    cast(AuthenticatedSessionHandler, app.state.authenticated_sessions),
                    config,
                    cast(FleetService, app.state.fleet),
                )
                app.state.traffic_catalog = TrafficCatalogService(
                    DatabaseCatalog(cast(Postgres, pg)),
                    cast(AuthenticatedSessionHandler, app.state.authenticated_sessions),
                )
                # Both live stacks run in production mode against a shared database.
                # Partition promotions by the server-configured checkout origin.
                app.state.commerce = Commerce(cast(Postgres, pg), config.public_website_origin)
                app.state.billing = billing or BillingOverviewService(
                    cast(Postgres, pg),
                    cast(AuthenticatedSessionHandler, app.state.authenticated_sessions),
                    active_billing_provider,
                    commerce=app.state.commerce,
                )
                app.state.billing_catalog = PublicCatalogService(cast(Postgres, pg))
                app.state.billing_operations = BillingOperationsService(
                    cast(Postgres, pg),
                    cast(AuthenticatedSessionHandler, app.state.authenticated_sessions),
                    active_billing_provider,
                    environment=config.public_website_origin,
                )
                app.state.billing_web_sessions = (
                    BillingWebSessions(
                        cast(Postgres, pg),
                        cast(OtpVerifier, app.state.otp_service),
                        RedisWebTokens(cache.client),
                        config.public_website_origin,
                    )
                    if isinstance(cache, Valkey)
                    else None
                )
                app.state.billing_renewals = (
                    BillingRenewals(
                        cast(Postgres, pg),
                        app.state.billing_operations,
                        app.state.billing,
                        payments_email_provider(config),
                        config.public_website_origin,
                    )
                    if isinstance(active_billing_provider, PlategaBillingProvider)
                    and active_billing_provider.one_time
                    else None
                )
                active_billing_worker = billing_worker or app.state.billing_operations.worker
                app.state.support = SupportService(
                    cast(Postgres, pg),
                    cast(AuthenticatedSessionHandler, app.state.authenticated_sessions),
                )
                active_support_worker = support_worker or SupportWorker(
                    cast(Postgres, pg), support_mailer or SupportSmtpMailer.from_settings(config)
                )
                app.state.support_worker = active_support_worker
                app.state.device_management = (
                    device_management
                    if device_management is not None
                    else DeviceManagementService(
                        cast(Postgres, pg),
                        cast(AuthenticatedSessionHandler, app.state.authenticated_sessions),
                        cast(ProductEventSink, app.state.product_events),
                        config,
                    )
                )
                monitor_stop = asyncio.Event()
                app.state.readiness = Readiness(pg, cache, config.dependency_timeout_seconds)
                support_task = (
                    asyncio.create_task(active_support_worker.run(monitor_stop))
                    if isinstance(pg, Postgres)
                    else None
                )
                billing_task = (
                    asyncio.create_task(active_billing_worker.run(monitor_stop))
                    if active_billing_provider is not None and isinstance(pg, Postgres)
                    else None
                )
                platega_task = (
                    asyncio.create_task(active_billing_provider.run(monitor_stop))
                    if isinstance(active_billing_provider, PlategaBillingProvider)
                    else None
                )
                renewal_task = (
                    asyncio.create_task(app.state.billing_renewals.run(monitor_stop))
                    if app.state.billing_renewals is not None
                    else None
                )
                logger.info("application_started")
                try:
                    yield
                finally:
                    monitor_stop.set()
                    if billing_task is not None:
                        await billing_task
                    if platega_task is not None:
                        await platega_task
                    if renewal_task is not None:
                        await renewal_task
                    if support_task is not None:
                        await support_task
            finally:
                await cache.close()
        finally:
            await pg.close()
            logger.info("application_stopped")

    app = FastAPI(
        title=config.application_name, version=config.application_version, lifespan=lifespan
    )
    app.add_middleware(SafeExceptionMiddleware)
    app.add_middleware(AppVersionContextMiddleware)
    app.add_middleware(CountryContext)
    app.state.public_website_origin = config.public_website_origin
    app.state.cardlink_callbacks = cardlink_callbacks
    app.include_router(auth_router)
    app.include_router(demo_router)
    app.include_router(client_vpn_router)
    app.include_router(client_sessions_router)
    app.include_router(account_router)
    app.include_router(devices_router)
    app.include_router(remote_router)
    app.include_router(locations_router)
    app.include_router(messages_router)
    app.include_router(commerce_router)
    app.include_router(campaigns_router)
    app.include_router(support_router)
    app.include_router(support_public_router)
    app.include_router(billing_router)
    app.include_router(billing_web_router)
    app.include_router(billing_portal_router)
    app.include_router(payment_public_router)
    app.include_router(cardlink_router)
    app.include_router(platega_router)
    app.include_router(fleet_router)
    app.include_router(analytics_router)
    app.include_router(traffic_router)

    @app.exception_handler(DeviceAccessLimitedError)
    async def device_access_limited(
        request: Request, exc: DeviceAccessLimitedError
    ) -> JSONResponse:
        response = error_response("device_limit_reached", 403)
        response.headers["Cache-Control"] = "no-store"
        response.headers["Vary"] = "Authorization"
        return response

    @app.exception_handler(RegistrationRequiredError)
    async def registration_required(
        request: Request, exc: RegistrationRequiredError
    ) -> JSONResponse:
        response = error_response("REGISTRATION_REQUIRED", 403)
        response.headers["Cache-Control"] = "no-store"
        return response

    @app.exception_handler(FleetError)
    async def fleet_error(request: Request, exc: FleetError) -> JSONResponse:
        return error_response(exc.code, exc.status)

    @app.exception_handler(HTTPException)
    async def http_error(request: Request, exc: HTTPException) -> JSONResponse:
        codes = {404: "not_found", 405: "method_not_allowed"}
        return error_response(codes.get(exc.status_code, "http_error"), exc.status_code)

    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, exc: RequestValidationError) -> JSONResponse:
        return error_response("validation_error", 422)

    @app.get("/health", response_model=HealthResponse)
    async def health() -> HealthResponse:
        return HealthResponse()

    @app.get("/ready", response_model=ReadyResponse, responses={503: {"description": "Not ready"}})
    async def ready(request: Request) -> ReadyResponse | JSONResponse:
        service: Readiness = request.app.state.readiness
        checks = await service.check()
        if not all(checks.values()):
            return JSONResponse(
                {
                    "status": "not_ready",
                    "dependencies": checks,
                    "error": {"code": "dependencies_unavailable"},
                },
                status_code=503,
            )
        return ReadyResponse(status="ready", dependencies=checks)

    @app.get("/version", response_model=VersionResponse)
    async def version() -> VersionResponse:
        return VersionResponse(
            application_name=config.application_name,
            application_version=config.application_version,
            environment=config.environment,
        )

    return app
