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
from app.core.logging import configure_logging
from app.db.supabase import close_shared_http_client

logger = logging.getLogger("nexora")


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
        await close_shared_http_client()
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

    # CORS is added last so it is the outermost middleware (also wraps error responses).
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.CORS_ORIGINS,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-Request-ID", "X-Context-ID"],
    )
    return app


app = create_application()
