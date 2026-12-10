"""Settings validation and secret redaction."""

import logging

import pytest

from app.core.config import Settings
from app.core.logging import RedactingFilter, redact


def make(**overrides) -> Settings:
    return Settings(_env_file=None, **overrides)


def test_derived_supabase_urls() -> None:
    s = make(SUPABASE_URL="https://abc.supabase.co/", SUPABASE_PUBLISHABLE_KEY="sb_publishable_x")
    assert s.jwt_issuer == "https://abc.supabase.co/auth/v1"
    assert s.jwks_url == "https://abc.supabase.co/auth/v1/.well-known/jwks.json"
    assert s.supabase_configured


def test_production_requires_supabase_and_no_debug() -> None:
    problems = make(ENVIRONMENT="production", DEBUG=True, SUPABASE_URL=None,
                    SUPABASE_PUBLISHABLE_KEY=None).validate_for_environment()
    assert any("SUPABASE_URL" in p for p in problems)
    assert any("DEBUG" in p for p in problems)


def test_secret_key_in_publishable_slot_is_rejected() -> None:
    problems = make(SUPABASE_PUBLISHABLE_KEY="sb_secret_abc").validate_for_environment()
    assert problems


def test_development_defaults_are_valid() -> None:
    assert make().validate_for_environment() == []


def test_model_dirs_follow_the_data_dir(tmp_path) -> None:
    s = make(NEXORA_DATA_DIR=str(tmp_path))
    assert s.data_dir == tmp_path
    assert s.LEVEL_MODEL_DIR == (tmp_path / "models" / "level_classifier").as_posix()
    assert s.MAPPING_MODEL_DIR == (tmp_path / "models" / "mapping_scorer").as_posix()
    # an explicit model folder still wins
    assert make(NEXORA_DATA_DIR=str(tmp_path), LEVEL_MODEL_DIR="/m/level").LEVEL_MODEL_DIR == "/m/level"


def test_default_data_dir_prefers_the_folder_next_to_the_repo(tmp_path, monkeypatch) -> None:
    from app.core import config

    repo = tmp_path / "repo"
    (tmp_path / "NexoraData").mkdir()
    monkeypatch.setattr(config, "REPO_DIR", repo)
    assert config.default_data_dir() == tmp_path / "NexoraData"


@pytest.mark.parametrize(
    "secret",
    [
        "Authorization: Bearer abcdefghijklmnop.qrs",
        "key=sb_secret_ABCDEF123456",
        "gsk_ABCDEFGHIJKLMNOP",
        "AIzaSyA1234567890abcdefghijk",
        "eyJhbGciOiJFUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3OCJ9.c2lnbmF0dXJlc2lnbmF0dXJl",
        "api-subscription-key: abcdef123",
    ],
)
def test_redact_removes_secrets(secret: str) -> None:
    out = redact(f"request failed: {secret}")
    for fragment in ("abcdefghijklmnop", "ABCDEF123456", "ABCDEFGHIJKLMNOP",
                     "1234567890abcdefghijk", "c2lnbmF0dXJl", "abcdef123"):
        assert fragment not in out


def test_filter_redacts_formatted_args() -> None:
    record = logging.LogRecord("t", logging.INFO, __file__, 1, "token %s", ("sb_secret_XYZ123",), None)
    RedactingFilter().filter(record)
    assert "XYZ123" not in record.getMessage()
