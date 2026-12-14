"""Hermetic test configuration: never read backend/.env, never call real services."""

import os

os.environ["NEXORA_ENV_FILE"] = ""
os.environ["ENVIRONMENT"] = "test"
os.environ["SUPABASE_URL"] = "https://test-project.supabase.co"
os.environ["SUPABASE_PUBLISHABLE_KEY"] = "sb_publishable_test"
os.environ["RUN_WORKER"] = "false"  # tests never start the background worker
os.environ["OFFICE_CONVERTER"] = "off"  # tests never drive PowerPoint/Word

import pytest  # noqa: E402 — after the environment above

from app.core import rate_limit  # noqa: E402
from app.providers import limits  # noqa: E402


@pytest.fixture(autouse=True)
def _fresh_model_limits():
    """A model remembered as used up in one test must not be skipped in the next."""
    limits.reset()
    yield
    limits.reset()


@pytest.fixture(autouse=True)
def _fresh_rate_limits():
    """The in-process limit (used when the database does not answer) starts empty in every test."""
    rate_limit.reset()
    yield
    rate_limit.reset()
