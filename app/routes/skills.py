"""Authenticated CRUD routes for user-provided markdown skills."""

from __future__ import annotations

import uuid
from datetime import datetime

from app.db import get_db
from app.dependencies import get_current_user
from app.models_db import SkillRecord
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlmodel import select

router = APIRouter(prefix="/api/skills", tags=["skills"])


class SkillIn(BaseModel):
    name: str
    description: str = ""
    body: str
    enabled: bool = True


class SkillUpdate(BaseModel):
    name: str | None = None
    description: str | None = None
    body: str | None = None
    enabled: bool | None = None


def _clean_name(name: str) -> str:
    clean = name.strip()
    if not clean:
        raise HTTPException(status_code=400, detail="Skill name is required.")
    if len(clean) > 80:
        raise HTTPException(status_code=400, detail="Skill name is too long.")
    return clean


def _public_skill(record: SkillRecord, include_body: bool = True) -> dict:
    data = {
        "id": record.id,
        "name": record.name,
        "description": record.description,
        "enabled": record.enabled,
        "updated_at": record.updated_at.isoformat(),
    }
    if include_body:
        data["body"] = record.body
    return data


@router.get("")
async def list_skills(user: dict = Depends(get_current_user)) -> list[dict]:
    async with get_db() as db:
        result = await db.execute(
            select(SkillRecord)
            .where(SkillRecord.user_id == user["user_id"])
            .order_by(SkillRecord.name)
        )
        return [_public_skill(record) for record in result.scalars().all()]


@router.post("")
async def create_skill(body: SkillIn, user: dict = Depends(get_current_user)) -> dict:
    name = _clean_name(body.name)
    if not body.body.strip():
        raise HTTPException(status_code=400, detail="Skill markdown is required.")
    async with get_db() as db:
        existing = await db.execute(
            select(SkillRecord).where(
                SkillRecord.user_id == user["user_id"],
                SkillRecord.name == name,
            )
        )
        if existing.scalars().first():
            raise HTTPException(status_code=400, detail="Skill already exists.")
        record = SkillRecord(
            id=str(uuid.uuid4()),
            user_id=user["user_id"],
            name=name,
            description=body.description.strip(),
            body=body.body,
            enabled=body.enabled,
            updated_at=datetime.utcnow(),
        )
        db.add(record)
        await db.commit()
        await db.refresh(record)
        return _public_skill(record)


@router.put("/{skill_id}")
async def update_skill(
    skill_id: str,
    body: SkillUpdate,
    user: dict = Depends(get_current_user),
) -> dict:
    async with get_db() as db:
        record = await db.get(SkillRecord, skill_id)
        if not record or record.user_id != user["user_id"]:
            raise HTTPException(status_code=404, detail="Skill not found")
        if body.name is not None:
            record.name = _clean_name(body.name)
        if body.description is not None:
            record.description = body.description.strip()
        if body.body is not None:
            if not body.body.strip():
                raise HTTPException(status_code=400, detail="Skill markdown is required.")
            record.body = body.body
        if body.enabled is not None:
            record.enabled = body.enabled
        record.updated_at = datetime.utcnow()
        db.add(record)
        await db.commit()
        await db.refresh(record)
        return _public_skill(record)


@router.delete("/{skill_id}")
async def delete_skill(skill_id: str, user: dict = Depends(get_current_user)) -> dict:
    async with get_db() as db:
        record = await db.get(SkillRecord, skill_id)
        if not record or record.user_id != user["user_id"]:
            raise HTTPException(status_code=404, detail="Skill not found")
        await db.delete(record)
        await db.commit()
    return {"status": "deleted", "id": skill_id}
