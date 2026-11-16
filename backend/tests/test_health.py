"""Tests for application health and core endpoints."""

from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app

# Explicitly use 127.0.0.1 to avoid Windows NetBIOS / LLMNR DNS resolution delays with 'testserver'
client = TestClient(app, base_url="http://127.0.0.1")


def test_root_endpoint() -> None:
    """Verify root endpoint returns service metadata."""
    response = client.get("/")
    assert response.status_code == 200
    data = response.json()
    assert data["name"] == settings.PROJECT_NAME
    assert data["version"] == settings.VERSION
    assert data["health"] == "/api/v1/health"


def test_health_endpoint() -> None:
    """Verify health endpoint returns valid operational status."""
    response = client.get(f"{settings.API_V1_PREFIX}/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "healthy"
    assert data["service"] == settings.PROJECT_NAME
    assert data["version"] == settings.VERSION
    assert data["environment"] == settings.ENVIRONMENT
    assert "timestamp" in data


def test_unknown_route_returns_404() -> None:
    """Verify that requesting an unregistered route returns 404."""
    response = client.get("/api/v1/nonexistent-endpoint")
    assert response.status_code == 404


def test_system_providers_endpoint() -> None:
    response = client.get(f"{settings.API_V1_PREFIX}/system/providers")
    assert response.status_code == 200
    data = response.json()
    assert {"llm", "embeddings", "indic", "supabase"} <= data.keys()


def test_not_found_uses_error_envelope() -> None:
    response = client.get("/api/v1/nope")
    assert response.json()["error"]["code"] == "NOT_FOUND"
