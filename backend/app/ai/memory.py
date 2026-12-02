"""Bounded conversation memory helper for multi-turn agentic sessions."""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass
class AgentSession:
    """Tracks bounded user/assistant turns for multi-turn agent conversations."""

    max_turns: int = 10
    messages: list[dict[str, str]] = field(default_factory=list)

    def add_turn(self, user_message: str, assistant_message: str) -> None:
        self.messages.append({"role": "user", "content": user_message})
        self.messages.append({"role": "assistant", "content": assistant_message})
        max_items = self.max_turns * 2
        if len(self.messages) > max_items:
            self.messages = self.messages[-max_items:]

    def clear(self) -> None:
        self.messages.clear()
