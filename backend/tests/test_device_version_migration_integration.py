"""Add history without fabricating changes from overwritten daily snapshots."""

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
    pytest.mark.skipif(os.getenv("RUN_INTEGRATION_TESTS") != "1", reason="Needs PostgreSQL"),
]


async def test_upgrade_retains_daily_snapshot_and_downgrade_refuses_recorded_history():
    source = make_url(Settings().postgres_url.get_secret_value())
    database = "version_history_" + uuid4().hex
    admin = create_async_engine(source, isolation_level="AUTOCOMMIT", hide_parameters=True)
    target = source.set(database=database)
    engine = create_async_engine(target, hide_parameters=True)
    environment = {**os.environ, "POSTGRES_URL": target.render_as_string(hide_password=False)}

    async def migrate(*args, success=True):
        process = await asyncio.create_subprocess_exec(
            sys.executable,
            "-m",
            "alembic",
            *args,
            env=environment,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        await asyncio.wait_for(process.communicate(), timeout=90)
        assert (process.returncode == 0) == success

    try:
        async with admin.connect() as connection:
            await connection.execute(text(f'CREATE DATABASE "{database}"'))
        await migrate("upgrade", "0059_renewal_stages")
        user_id, device_id = uuid4(), uuid4()
        async with engine.begin() as connection:
            await connection.execute(
                text(
                    "INSERT INTO users(id,email,status) VALUES (:id,'history@example.com','ACTIVE')"
                ),
                {"id": user_id},
            )
            await connection.execute(
                text(
                    "INSERT INTO devices(id,user_id,installation_id,platform,device_name,status) "
                    "VALUES (:id,:user,:installation,'ANDROID','history-test','ACTIVE')"
                ),
                {"id": device_id, "user": user_id, "installation": uuid4()},
            )
            await connection.execute(
                text(
                    "INSERT INTO product_app_activity_days(device_id,day,user_id,platform,"
                    "observed_at,app_version,version_observed_at,plan) "
                    "VALUES (:id,current_date,:user,'ANDROID',now(),'1.0.3',now(),'FREE')"
                ),
                {"id": device_id, "user": user_id},
            )
        await migrate("upgrade", "head")
        await migrate("check")
        async with engine.connect() as connection:
            assert (
                await connection.scalar(text("SELECT count(*) FROM device_app_version_history"))
                == 0
            )
            assert (
                await connection.scalar(text("SELECT app_version FROM product_app_activity_days"))
                == "1.0.3"
            )
        await migrate("downgrade", "0059_renewal_stages")
        await migrate("upgrade", "head")
        async with engine.begin() as connection:
            await connection.execute(
                text(
                    "INSERT INTO device_app_version_history(device_id,user_id,platform,app_version,"
                    "valid_from_dt,last_observed_dt) "
                    "VALUES (:id,:user,'ANDROID','1.0.4',now(),now())"
                ),
                {"id": device_id, "user": user_id},
            )
        await migrate("downgrade", "0059_renewal_stages", success=False)
        async with engine.connect() as connection:
            assert (
                await connection.scalar(text("SELECT count(*) FROM device_app_version_history"))
                == 1
            )
    finally:
        await engine.dispose()
        async with admin.connect() as connection:
            await connection.execute(text(f'DROP DATABASE IF EXISTS "{database}" WITH (FORCE)'))
        await admin.dispose()
