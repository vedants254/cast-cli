"""Authenticated CRUD routes for per-user environment secrets."""

from __future__ import annotations

import re
import uuid
from datetime import datetime

from app.db import get_db
from app.dependencies import get_current_user
from app.models_db import SecretRecord
from app.secret_store import decrypt_secret, encrypt_secret, mask_secret, touch
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlmodel import select

router = APIRouter(prefix="/api/secrets", tags=["secrets"])

_ENV_NAME_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")


class SecretIn(BaseModel):
    name: str
    value: str


class SecretUpdate(BaseModel):
    name: str | None = None
    value: str | None = None


def _validate_name(name: str) -> str:
    clean = name.strip()
    if not _ENV_NAME_RE.match(clean):
        raise HTTPException(status_code=400, detail="Secret name must be a valid env var.")
    return clean


def _public_secret(record: SecretRecord) -> dict:
    value = decrypt_secret(record.value_ciphertext)
    return {
        "id": record.id,
        "name": record.name,
        "masked_value": mask_secret(value),
        "updated_at": record.updated_at.isoformat(),
    }


@router.get("")
async def list_secrets(user: dict = Depends(get_current_user)) -> list[dict]:
    async with get_db() as db:
        result = await db.execute(
            select(SecretRecord)
            .where(SecretRecord.user_id == user["user_id"])
            .order_by(SecretRecord.name)
        )
        return [_public_secret(record) for record in result.scalars().all()]


@router.post("")
async def create_secret(body: SecretIn, user: dict = Depends(get_current_user)) -> dict:
    name = _validate_name(body.name)
    if not body.value:
        raise HTTPException(status_code=400, detail="Secret value is required.")

    async with get_db() as db:
        existing = await db.execute(
            select(SecretRecord).where(
                SecretRecord.user_id == user["user_id"],
                SecretRecord.name == name,
            )
        )
        if existing.scalars().first():
            raise HTTPException(status_code=400, detail="Secret already exists.")
        record = SecretRecord(
            id=str(uuid.uuid4()),
            user_id=user["user_id"],
            name=name,
            value_ciphertext=encrypt_secret(body.value),
            updated_at=datetime.utcnow(),
        )
        db.add(record)
        await db.commit()
        await db.refresh(record)
        return _public_secret(record)


@router.put("/{secret_id}")
async def update_secret(
    secret_id: str,
    body: SecretUpdate,
    user: dict = Depends(get_current_user),
) -> dict:
    async with get_db() as db:
        record = await db.get(SecretRecord, secret_id)
        if not record or record.user_id != user["user_id"]:
            raise HTTPException(status_code=404, detail="Secret not found")
        if body.name is not None:
            record.name = _validate_name(body.name)
        if body.value is not None:
            if not body.value:
                raise HTTPException(status_code=400, detail="Secret value cannot be empty.")
            record.value_ciphertext = encrypt_secret(body.value)
        touch(record)
        db.add(record)
        await db.commit()
        await db.refresh(record)
        return _public_secret(record)


@router.delete("/{secret_id}")
async def delete_secret(secret_id: str, user: dict = Depends(get_current_user)) -> dict:
    async with get_db() as db:
        record = await db.get(SecretRecord, secret_id)
        if not record or record.user_id != user["user_id"]:
            raise HTTPException(status_code=404, detail="Secret not found")
        await db.delete(record)
        await db.commit()
    return {"status": "deleted", "id": secret_id}
