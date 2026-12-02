"""Shared helpers for parsing and normalizing LLM JSON responses."""

from typing import Any, List


def strip_json_fences(raw_text: str) -> str:
    """Remove surrounding markdown code fences if present."""
    text = (raw_text or "").strip()
    if text.startswith("```"):
        lines = text.splitlines()
        if lines and lines[0].startswith("```"):
            lines = lines[1:]
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        text = "\n".join(lines).strip()
    return text


def normalize_confidence(value: Any, default: float = 0.5) -> float:
    """Convert model confidence to a clamped [0.0, 1.0] float (handles 0-100 percentages)."""
    try:
        num = float(value)
    except (TypeError, ValueError):
        return default
    if num > 1.0 and num <= 100.0:
        num = num / 100.0
    return max(0.0, min(1.0, num))


def clean_str_list(items: Any) -> List[str]:
    """Normalize a list of items into non-empty stripped strings."""
    if not isinstance(items, list):
        return []
    return [str(item).strip() for item in items if str(item).strip()]
