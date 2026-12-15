import gzip
from datetime import UTC, datetime, timedelta
from uuid import uuid4

from prettylisavpn.product_analytics import geo
from prettylisavpn.product_analytics.build_geo import build
from prettylisavpn.product_analytics.countries import country_history
from prettylisavpn.product_analytics.domain import Activity, Attempt, Registration


def test_local_ranges_and_private_sources(tmp_path, monkeypatch):
    source = tmp_path / "db.gz"
    source.write_bytes(gzip.compress(b"8.8.8.0,8.8.8.255,US\n2606:4700::,2606:4700::ffff,AU\n"))
    target = tmp_path / "db"
    build(source, target)
    monkeypatch.setattr(geo, "database", target.read_bytes)
    assert geo.lookup("8.8.8.0") == geo.lookup("::ffff:8.8.8.255") == "US"
    assert geo.lookup("2606:4700::1") == "AU"
    for ip in ["8.8.9.0", "10.0.0.2", "::1", "invalid"]:
        assert geo.lookup(ip) == "ZZ"


def test_registration_and_verified_day_are_independent():
    now = datetime(2026, 12, 15, 21, 1, tzinfo=UTC)
    start = now - timedelta(minutes=2)
    user = uuid4()
    regs = [Registration(user, start, "DE"), Registration(uuid4(), start)]
    activity = [Activity(user, start, "FREE"), Activity(user, now, "PREMIUM")]
    rows = [
        Attempt(start, at, None, "wireguard", plan="PREMIUM", source_country=code)
        for at, code in [
            (now, "FR"),
            (None, "GB"),
            (now, "FR"),
            (now, "ZZ"),
            (now + timedelta(seconds=1), "DE"),
        ]
    ]
    result = country_history(now, activity, regs, rows, None)["points"]
    assert result[-2]["registrations"] == {"DE": 1, "LEGACY": 1}
    assert result[-1]["connections"] == {"FR": 2, "ZZ": 1}
    free = country_history(now, activity, regs, rows, "FREE")["points"]
    assert free[-2]["registrations"] == {"DE": 1}
    assert free[-1]["connections"] == {}
    assert all(
        not p["connections"] and not p["registrations"]
        for p in country_history(now, activity, regs, rows, ())["points"]
    )
