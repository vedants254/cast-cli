"""Small OpenAI-compatible message and tool-call types."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any


@dataclass
class FunctionCall:
    name: str = ""
    arguments: str = ""

    def model_dump(self) -> dict[str, Any]:
        return {"name": self.name, "arguments": self.arguments}


@dataclass
class ToolCall:
    id: str
    type: str = "function"
    function: FunctionCall | dict[str, Any] | None = None

    def __post_init__(self) -> None:
        if self.function is None:
            self.function = FunctionCall()
        elif isinstance(self.function, dict):
            self.function = FunctionCall(
                name=str(self.function.get("name") or ""),
                arguments=str(self.function.get("arguments") or ""),
            )

    def model_dump(self) -> dict[str, Any]:
        function = self.function
        if isinstance(function, FunctionCall):
            function_payload = function.model_dump()
        elif isinstance(function, dict):
            function_payload = function
        else:
            function_payload = {"name": "", "arguments": ""}
        return {"id": self.id, "type": self.type, "function": function_payload}


@dataclass
class Message:
    role: str
    content: str | None = None
    tool_calls: list[ToolCall | dict[str, Any]] | None = None
    tool_call_id: str | None = None
    name: str | None = None

    def __post_init__(self) -> None:
        if self.tool_calls:
            self.tool_calls = [
                tc if isinstance(tc, ToolCall) else ToolCall(**tc)
                for tc in self.tool_calls
            ]

    def model_dump(self) -> dict[str, Any]:
        payload: dict[str, Any] = {"role": self.role}
        if self.content is not None:
            payload["content"] = self.content
        if self.tool_calls:
            payload["tool_calls"] = [
                tc.model_dump() if isinstance(tc, ToolCall) else tc
                for tc in self.tool_calls
            ]
        if self.tool_call_id is not None:
            payload["tool_call_id"] = self.tool_call_id
        if self.name is not None:
            payload["name"] = self.name
        return payload


def messages_to_openai(messages: list[Message | dict[str, Any]]) -> list[dict[str, Any]]:
    """Convert local message objects to OpenAI-compatible dictionaries."""
    converted: list[dict[str, Any]] = []
    for message in messages:
        if isinstance(message, Message):
            converted.append(message.model_dump())
        else:
            converted.append(message)
    return converted

