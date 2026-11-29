"""Explicit operational backup scope; this never activates or imports production."""

from pathlib import Path

DATABASES = {"rehearsal": "ha_rehearsal_app", "production": "ha_production_app"}


def database(phase: str) -> str:
    if phase not in DATABASES:
        raise ValueError("invalid_backup_phase")
    return DATABASES[phase]


def validate(root: Path, phase: str) -> str:
    name = database(phase)
    production = (root / "PRODUCTION_DATA").is_file()
    rehearsal = (root / "REHEARSAL_ONLY").is_file()
    if production == rehearsal or production != (phase == "production"):
        raise RuntimeError("backup_scope_marker_mismatch")
    return name
