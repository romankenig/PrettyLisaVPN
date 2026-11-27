"""Check populated legacy upgrade/downgrade in a separate disposable database."""

import asyncio
import os
import sys
from uuid import uuid4

import pytest
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import create_async_engine

from prettylisavpn.config import Settings

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(os.getenv("RUN_INTEGRATION_TESTS") != "1", reason="Needs CI PostgreSQL"),
]


async def test_legacy_checkout_upgrade_retains_payment_and_clears_unproven_url():
    source = make_url(Settings().postgres_url.get_secret_value())
    database = "checkout_migration_" + uuid4().hex
    admin = create_async_engine(source, isolation_level="AUTOCOMMIT", hide_parameters=True)
    async with admin.connect() as connection:
        await connection.execute(text('CREATE DATABASE "' + database + '"'))
    target = source.set(database=database)
    engine = create_async_engine(target, hide_parameters=True)
    environment = {**os.environ, "POSTGRES_URL": target.render_as_string(hide_password=False)}

    async def alembic(*args):
        process = await asyncio.create_subprocess_exec(
            sys.executable,
            "-m",
            "alembic",
            *args,
            env=environment,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        _, errors = await process.communicate()
        assert process.returncode == 0, (
            "Alembic subprocess failed: " + errors.decode().splitlines()[-1]
        )

    try:
        await alembic("upgrade", "0056_device_replacements")
        user_id, operation_id, provider_id = uuid4(), uuid4(), uuid4()
        async with engine.begin() as connection:
            await connection.execute(
                text(
                    "INSERT INTO users(id,email,status) VALUES (:id,'legacy@example.com','ACTIVE')"
                ),
                {"id": user_id},
            )
            await connection.execute(
                text(
                    "INSERT INTO billing_operations(id,user_id,request_id,"
                    "fingerprint,command,quote,"
                    "provider_name,status,redirect_url,next_attempt_at,attempts,created_at) "
                    "VALUES (:id,:user,:request,'fingerprint','{}','{}','platega_one_time','PENDING','https://legacy.example/guessed',now(),1,now())"
                ),
                {"id": operation_id, "user": user_id, "request": uuid4()},
            )
            await connection.execute(
                text(
                    "INSERT INTO billing_platega_payments(operation_id,provider_id,"
                    "create_started_at,"
                    "redirect_url,state,review_required) "
                    "VALUES (:id,:provider,now(),'https://legacy.example/guessed','PENDING',false)"
                ),
                {"id": operation_id, "provider": provider_id},
            )
        await alembic("upgrade", "head")
        async with engine.connect() as connection:
            row = (
                await connection.execute(
                    text(
                        "SELECT p.provider_id,p.create_redirect_url,p.redirect_url AS legacy_url,"
                        "o.redirect_url,o.status "
                        "FROM billing_platega_payments p JOIN billing_operations o "
                        "ON o.id=p.operation_id"
                    )
                )
            ).one()
            assert row.provider_id == provider_id and row.status == "PENDING"
            assert row.create_redirect_url is None and row.redirect_url is None
            assert row.legacy_url == "https://legacy.example/guessed"
        await alembic("check")
    finally:
        await engine.dispose()
        async with admin.connect() as connection:
            await connection.execute(text('DROP DATABASE "' + database + '" WITH (FORCE)'))
        await admin.dispose()
