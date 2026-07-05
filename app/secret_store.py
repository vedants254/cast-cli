"""Encrypted per-user secret storage helpers."""

from __future__ import annotations

import base64
import hashlib
import os
from datetime import datetime

from cryptography.fernet import Fernet, InvalidToken
from sqlmodel import select

from app.db import get_db
from app.models_db import SecretRecord


def _fernet() -> Fernet:
    raw = (
        os.environ.get("CAST_SECRETS_KEY")
        or os.environ.get("OAUTH_CLIENT_SECRET")
        or "cast-local-dev-secrets-key"
    )
    key = base64.urlsafe_b64encode(hashlib.sha256(raw.encode("utf-8")).digest())
    return Fernet(key)


def encrypt_secret(value: str) -> str:
    return _fernet().encrypt(value.encode("utf-8")).decode("utf-8")


def decrypt_secret(value_ciphertext: str) -> str:
    try:
        return _fernet().decrypt(value_ciphertext.encode("utf-8")).decode("utf-8")
    except InvalidToken:
        return ""


def mask_secret(value: str) -> str:
    if not value:
        return ""
    if len(value) <= 8:
        return "****"
    return f"{value[:4]}****{value[-4:]}"


async def get_user_secret_values(user_id: str) -> dict[str, str]:
    """Return decrypted secrets for a user. Invalid ciphertext is skipped."""
    async with get_db() as db:
        result = await db.execute(
            select(SecretRecord).where(SecretRecord.user_id == user_id)
        )
        records = result.scalars().all()

    values: dict[str, str] = {}
    for record in records:
        value = decrypt_secret(record.value_ciphertext)
        if value:
            values[record.name] = value
    return values


def touch(record: SecretRecord) -> None:
    record.updated_at = datetime.utcnow()
