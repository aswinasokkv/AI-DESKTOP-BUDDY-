"""FastAPI application entry point for ACHU AI (ULTRON AI) cloud backend."""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import get_settings
from app.database.database import init_db
from app.routes import chat, conversations, health, robot, settings as settings_routes

settings = get_settings()

logging.basicConfig(
    level=getattr(logging, settings.log_level.upper(), logging.INFO),
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)
logger = logging.getLogger("achu_ai")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Initialize persistent database tables on startup."""
    init_db()
    logger.info("ACHU AI Control Center backend initialized (env=%s)", settings.environment)
    yield


app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    description="Cloud voice pipeline and control center backend for ULTRON AI / ACHU AI ESP32-C3 robot.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["*"],
    expose_headers=[
        "Content-Length",
        "X-Session-Id",
        "X-Device-Id",
        "X-Robot-State",
        "X-Robot-Mood",
        "X-Robot-Emotion",
        "X-Processing-Ms",
        "X-Audio-Format",
        "X-Sample-Rate",
        "X-Channels",
        "X-Bit-Depth",
        "X-Transcript",
        "X-Answer",
        "X-TTS-Model",
        "X-TTS-Voice",
        "X-TTS-Emotion",
    ],
)


@app.exception_handler(Exception)
async def unhandled_exception_handler(_request: Request, exc: Exception) -> JSONResponse:
    """Catch unexpected errors without leaking secrets or stack internals."""
    logger.exception("Unhandled server exception: %s", type(exc).__name__)
    return JSONResponse(
        status_code=500,
        content={"detail": "An internal server error occurred while processing the request."},
    )


@app.get("/")
def root() -> dict:
    """Basic root endpoint redirecting callers to /api/health."""
    return {
        "service": settings.app_name,
        "status": "online",
        "health": "/api/health",
    }


app.include_router(health.router)
app.include_router(robot.router)
app.include_router(chat.router)
app.include_router(conversations.router)
app.include_router(settings_routes.router)
