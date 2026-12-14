"""Nexora backend application entrypoint."""

from __future__ import annotations

import asyncio
import contextlib
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1 import api_v1_router
from app.core.config import Settings, get_settings
from app.core.errors import install_exception_handlers
from app.core.http_guard import HttpGuardMiddleware
from app.core.logging import configure_logging
from app.core.timing import TimingMiddleware
from app.db.supabase import close_shared_http_client
from app.providers.http import close_all as close_provider_clients
from app.providers.usage import UsageMiddleware

logger = logging.getLogger("nexora")


async def _warm_up() -> None:
    """Load the search model and open the AI connections at start-up, so the first question after a restart is as
    fast as every other one (the local embedding model alone takes ~20 s to load on first use)."""
    from app.providers.registry import get_embeddings, get_groq_services, get_llm

    try:
        embeddings = get_embeddings()
        if embeddings is not None:
            await embeddings.embed_query("warm up")
        groq = get_groq_services()
        if getattr(groq, "configured", False):  # one tiny call opens the kept-alive connection
            await groq.injection_score("warm up")
        logger.info("warm-up done: search model loaded, AI connection open (llm=%s)", bool(get_llm()))
    except Exception as exc:  # noqa: BLE001 - warm-up is an optimisation; the first request loads lazily instead
        logger.info("warm-up skipped: %s", exc)


def create_application(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    configure_logging(settings.LOG_LEVEL)
    problems = settings.validate_for_environment()
    if problems:
        raise RuntimeError("Invalid configuration: " + "; ".join(problems))

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        logger.info(
            "Starting %s v%s (%s)", settings.PROJECT_NAME, settings.VERSION, settings.ENVIRONMENT
        )
        worker, task = None, None
        warm = asyncio.create_task(_warm_up()) if settings.ENVIRONMENT != "test" else None
        if settings.RUN_WORKER:  # 10R: durable background jobs, inside this process unless run separately
            from app.worker.runner import from_settings

            worker = from_settings()
            if worker is not None:
                task = asyncio.create_task(worker.run_forever())
            else:
                logger.warning("background jobs are off: SUPABASE_SECRET_KEY is not set")
        yield
        if worker is not None and task is not None:
            worker.stop()
            with contextlib.suppress(Exception):
                await asyncio.wait_for(task, timeout=5)
        if warm is not None and not warm.done():
            warm.cancel()
        await close_shared_http_client()
        await close_provider_clients()
        logger.info("Shutting down %s", settings.PROJECT_NAME)

    docs = not settings.is_production
    app = FastAPI(
        title=settings.PROJECT_NAME,
        version=settings.VERSION,
        description=settings.DESCRIPTION,
        docs_url="/docs" if docs else None,
        redoc_url="/redoc" if docs else None,
        openapi_url="/openapi.json" if docs else None,
        lifespan=lifespan,
    )
    install_exception_handlers(app)
    app.include_router(api_v1_router, prefix=settings.API_V1_PREFIX)

    @app.get("/", tags=["Root"])
    async def root_info() -> dict[str, str]:
        return {
            "name": settings.PROJECT_NAME,
            "version": settings.VERSION,
            "docs": "/docs",
            "health": f"{settings.API_V1_PREFIX}/health",
        }

    app.add_middleware(UsageMiddleware)  # what the AI services were used for, saved after the answer is sent (U5)
    app.add_middleware(TimingMiddleware)  # every API request's time and database round trips (14R review)
    app.add_middleware(HttpGuardMiddleware, https=settings.ENVIRONMENT in ("staging", "production"),
                       max_upload_mb=settings.MAX_UPLOAD_MB)  # headers, request sizes, errors (23R)
    # CORS is added last so it is the outermost middleware (also wraps error responses).
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.CORS_ORIGINS,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-Request-ID", "X-Context-ID"],
        expose_headers=["Server-Timing", "Retry-After"],
    )
    return app


app = create_application()
