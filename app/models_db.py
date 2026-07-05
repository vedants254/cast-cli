"""SQLModel table definitions for cast persistence."""

from datetime import datetime

from sqlmodel import Field, SQLModel


class SessionRecord(SQLModel, table=True):  # type: ignore[call-arg]
    __tablename__ = "sessions"  # type: ignore[assignment]

    id: str = Field(primary_key=True)
    user_id: str
    created_at: datetime = Field(default_factory=datetime.utcnow)
    model: str = Field(default="")
    title: str = Field(default="")
    is_active: bool = Field(default=True)


class MessageRecord(SQLModel, table=True):  # type: ignore[call-arg]
    __tablename__ = "messages"  # type: ignore[assignment]

    id: str = Field(primary_key=True)
    session_id: str = Field(index=True)
    role: str
    content: str
    created_at: datetime = Field(default_factory=datetime.utcnow)


class ToolCallRecord(SQLModel, table=True):  # type: ignore[call-arg]
    __tablename__ = "tool_calls"  # type: ignore[assignment]

    id: str = Field(primary_key=True)
    session_id: str = Field(index=True)
    tool_call_id: str
    tool_name: str
    args: str = Field(default="{}")   # JSON string
    output: str = Field(default="{}")  # JSON string
    success: bool = Field(default=True)
    duration_ms: int = Field(default=0)


class SecretRecord(SQLModel, table=True):  # type: ignore[call-arg]
    __tablename__ = "secrets"  # type: ignore[assignment]

    id: str = Field(primary_key=True)
    user_id: str = Field(index=True)
    name: str = Field(index=True)
    value_ciphertext: str
    created_at: datetime = Field(default_factory=datetime.utcnow)
    updated_at: datetime = Field(default_factory=datetime.utcnow)


class SkillRecord(SQLModel, table=True):  # type: ignore[call-arg]
    __tablename__ = "skills"  # type: ignore[assignment]

    id: str = Field(primary_key=True)
    user_id: str = Field(index=True)
    name: str = Field(index=True)
    description: str = Field(default="")
    body: str = Field(default="")
    enabled: bool = Field(default=True)
    created_at: datetime = Field(default_factory=datetime.utcnow)
    updated_at: datetime = Field(default_factory=datetime.utcnow)
