"""Async SQLite access for cast. Noop until init_db() is awaited in lifespan."""

import logging
import os
from contextlib import asynccontextmanager
from typing import AsyncGenerator

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlmodel import SQLModel

logger = logging.getLogger(__name__)

_DB_PATH = os.environ.get("CAST_DB_PATH", "./cast.db")
_engine = create_async_engine(
    f"sqlite+aiosqlite:///{_DB_PATH}",
    echo=False,
    connect_args={"check_same_thread": False},
)
_async_session_factory: async_sessionmaker[AsyncSession] = async_sessionmaker(
    _engine, expire_on_commit=False
)


async def init_db() -> None:
    """Create all tables. Must be awaited once in the app lifespan before use."""
    # Import models so SQLModel metadata is populated before create_all.
    import app.models_db  # noqa: F401

    async with _engine.begin() as conn:
        await conn.run_sync(SQLModel.metadata.create_all)
    logger.info("SQLite tables ready at %s", _DB_PATH)


@asynccontextmanager
async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """Async context manager yielding a DB session with auto-commit on exit."""
    async with _async_session_factory() as session:
        yield session
