"""FastAPI application for cast."""

import logging
import os
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from app.routes.agent import router as agent_router
from app.routes.auth import router as auth_router
from app.routes.secrets import router as secrets_router
from app.routes.skills import router as skills_router
from app.db import init_db
from app.telemetry import setup_otel

# Load .env from project root (parent directory)
load_dotenv(Path(__file__).parent.parent / ".env")

# Structured logging — JSON to stdout + file, LOG_LEVEL env var
import structlog

_log_level = getattr(logging, os.environ.get("LOG_LEVEL", "INFO").upper(), logging.INFO)

_logs_dir = Path(__file__).parent.parent / "logs"
_logs_dir.mkdir(exist_ok=True)
_log_file = _logs_dir / f"cast_{datetime.now().strftime('%Y-%m-%d_%H-%M-%S')}.log"

structlog.configure(
    processors=[
        structlog.contextvars.merge_contextvars,
        structlog.stdlib.add_log_level,
        structlog.stdlib.add_logger_name,
        structlog.processors.TimeStamper(fmt="iso"),
        structlog.processors.StackInfoRenderer(),
        structlog.processors.format_exc_info,
        structlog.processors.JSONRenderer(),
    ],
    wrapper_class=structlog.stdlib.BoundLogger,
    context_class=dict,
    logger_factory=structlog.stdlib.LoggerFactory(),
    cache_logger_on_first_use=True,
)

logging.basicConfig(
    level=_log_level,
    format="%(message)s",
    handlers=[
        logging.StreamHandler(),
        logging.FileHandler(str(_log_file)),
    ],
)
logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("uvicorn.access").setLevel(logging.WARNING)
logger = structlog.get_logger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application lifespan handler."""
    setup_otel()
    await init_db()
    logger.info("Starting cast backend...")
    yield
    logger.info("Shutting down cast backend...")


app = FastAPI(
    title="cast",
    description="ML Engineering Assistant API",
    version="1.0.0",
    lifespan=lifespan,
)

# CORS middleware for development
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5176",  # Vite dev server
        "http://localhost:5173",
        "http://localhost:3000",
        "http://127.0.0.1:5176",
        "http://127.0.0.1:5173",
        "http://127.0.0.1:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include routers
app.include_router(agent_router)
app.include_router(auth_router)
app.include_router(secrets_router)
app.include_router(skills_router)


@app.get("/api")
async def api_root():
    """API root endpoint."""
    return {
        "name": "cast API",
        "version": "1.0.0",
        "docs": "/docs",
    }


# Serve static files (frontend build) in production.
static_path = Path(__file__).parent / "static"
if static_path.exists():
    app.mount("/", StaticFiles(directory=str(static_path), html=True), name="static")
    logger.info("Serving static files from %s", static_path)
else:
    logger.info("No static directory found, running in API-only mode")


if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("PORT", 7860))
    uvicorn.run(app, host="0.0.0.0", port=port)
