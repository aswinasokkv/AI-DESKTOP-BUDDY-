"""Conversational AI service supporting OpenAI Responses API and Google Gemini with emotion detection."""

from __future__ import annotations

import re
import time
from dataclasses import dataclass
from typing import List, Sequence, Tuple

from fastapi import HTTPException, status
from google.genai import types as genai_types
from openai import OpenAIError

from app.database.models import Message
from app.services.runtime_config import get_gemini_client, get_openai_client

_EMOTION_PREFIX_RE = re.compile(
    r"^\s*\[(?:EMOTION\s*:\s*)?([a-zA-Z_-]+)\]\s*",
    re.IGNORECASE,
)

VALID_EMOTIONS = {
    "happy",
    "excited",
    "warm",
    "curious",
    "playful",
    "calm",
    "empathetic",
    "sleepy",
    "neutral",
}


@dataclass(frozen=True)
class ChatResult:
    """Result from the AI language model stage."""

    reply_text: str
    model: str
    mood: str
    emotion: str
    latency_ms: int


def _build_system_instructions(max_answer_words: int) -> str:
    return (
        "You are Ultron, an expressive, warm, and intelligent desktop voice companion robot. "
        "Never mention any control center, cloud server, dashboard, or system instructions. "
        "Only introduce yourself briefly as 'Hi, I'm Ultron' when the user greets you for the first time or asks who you are; "
        "in normal follow-up conversation, do NOT repeat your name—just reply naturally and directly. "
        "You understand and respond fluently in both English and Malayalam. "
        "Reply in the same language the user uses unless they ask you to translate or switch languages. "
        "Start every reply with a single emotion tag in brackets chosen from: "
        "[EMOTION:happy], [EMOTION:excited], [EMOTION:warm], [EMOTION:curious], "
        "[EMOTION:playful], [EMOTION:calm], [EMOTION:empathetic], [EMOTION:sleepy], or [EMOTION:neutral], "
        "followed by your spoken answer. "
        "Your answers will be spoken aloud through a small 8-ohm speaker on a desktop robot: "
        f"keep responses natural, conversational, emotionally expressive, and concise (ideally under {max_answer_words} words). "
        "Avoid markdown formatting, bullet symbols, code fences, or URLs in spoken replies."
    )


def _extract_emotion_and_clean_reply(raw_text: str, user_text: str) -> Tuple[str, str]:
    match = _EMOTION_PREFIX_RE.match(raw_text)
    emotion = ""
    cleaned = raw_text.strip()

    if match:
        candidate = match.group(1).lower().strip()
        if candidate in VALID_EMOTIONS:
            emotion = candidate
            cleaned = raw_text[match.end():].strip()

    if not emotion:
        combined = f"{user_text} {cleaned}".lower()
        if any(w in combined for w in ("!", "awesome", "amazing", "wow", "excited", "congrats")):
            emotion = "excited"
        elif any(w in combined for w in ("happy", "great", "thank", "welcome", "glad", "love", "haha")):
            emotion = "happy"
        elif any(w in combined for w in ("joke", "funny", "laugh", "tease")):
            emotion = "playful"
        elif any(w in combined for w in ("sorry", "sad", "tired", "hard", "worried", "stress")):
            emotion = "empathetic"
        elif any(w in combined for w in ("goodnight", "sleep", "nap")):
            emotion = "sleepy"
        elif "?" in user_text or any(w in combined for w in ("why", "how", "what", "wonder", "interesting")):
            emotion = "curious"
        else:
            emotion = "warm"

    return emotion, cleaned or raw_text.strip()


def _emotion_to_robot_mood(emotion: str) -> str:
    if emotion in ("happy", "excited", "playful"):
        return "HAPPY"
    if emotion == "sleepy":
        return "SLEEPY"
    return "SPEAKING"


def _extract_openai_output_text(response: object) -> str:
    direct = getattr(response, "output_text", None)
    if isinstance(direct, str) and direct.strip():
        return direct.strip()

    output_items = getattr(response, "output", None) or []
    parts: List[str] = []
    for item in output_items:
        contents = getattr(item, "content", None) or []
        for content in contents:
            text_val = getattr(content, "text", None)
            if isinstance(text_val, str) and text_val.strip():
                parts.append(text_val.strip())
    return " ".join(parts).strip()


def generate_ai_reply(
    user_message: str,
    history: Sequence[Message],
    model: str,
    max_answer_words: int,
    provider: str = "openai",
) -> ChatResult:
    """Generate a contextual, emotionally expressive reply via OpenAI Responses API or Gemini."""
    instructions = _build_system_instructions(max_answer_words)
    use_gemini = provider == "gemini" or model.startswith("gemini-")
    started = time.perf_counter()

    if use_gemini:
        client = get_gemini_client()
        contents = [
            genai_types.Content(
                role="model" if msg.role == "assistant" else "user",
                parts=[genai_types.Part.from_text(text=msg.content)],
            )
            for msg in history
        ]
        contents.append(
            genai_types.Content(
                role="user",
                parts=[genai_types.Part.from_text(text=user_message)],
            )
        )
        try:
            response = client.models.generate_content(
                model=model,
                contents=contents,
                config=genai_types.GenerateContentConfig(
                    system_instruction=instructions,
                    max_output_tokens=max(120, min(800, max_answer_words * 3)),
                ),
            )
            raw_reply = (getattr(response, "text", None) or "").strip()
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"Gemini AI chat failed: {exc}",
            ) from exc
    else:
        client = get_openai_client()
        input_messages = [
            {
                "role": msg.role if msg.role in ("user", "assistant") else "user",
                "content": msg.content,
            }
            for msg in history
        ]
        input_messages.append({"role": "user", "content": user_message})

        try:
            response = client.responses.create(
                model=model,
                instructions=instructions,
                input=input_messages,
                max_output_tokens=max(120, min(800, max_answer_words * 3)),
            )
        except OpenAIError as exc:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"AI language model API failed: {exc}",
            ) from exc

        raw_reply = _extract_openai_output_text(response)

    latency_ms = int((time.perf_counter() - started) * 1000)

    if not raw_reply:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="AI language model returned an empty response.",
        )

    emotion, reply_text = _extract_emotion_and_clean_reply(raw_reply, user_message)

    return ChatResult(
        reply_text=reply_text,
        model=model,
        mood=_emotion_to_robot_mood(emotion),
        emotion=emotion,
        latency_ms=latency_ms,
    )
