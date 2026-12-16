"""Conversational AI service supporting OpenAI Responses API, Gemini, emotions, and Google Search."""

from __future__ import annotations

import json
import re
import time
from dataclasses import dataclass, field
from typing import Iterator, List, Sequence, Tuple

from fastapi import HTTPException, status
from google.genai import types as genai_types
from openai import OpenAIError

from app.config import get_settings
from app.database.models import Message
from app.security.authentication import redact_secrets
from app.services.runtime_config import (
    generate_gemini_with_fallback,
    get_gemini_client,
    get_openai_client,
)
from app.services.web_search import search_google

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
    search_queries: List[str] = field(default_factory=list)


def _build_system_instructions(max_answer_words: int, search_enabled: bool) -> str:
    search_clause = (
        "You have access to the `search_google` tool for real-time Google Search results. "
        "Whenever the user asks about current events, weather, news, live scores, prices, dates, "
        "or facts you are not certain of, call `search_google` first and summarize the real results naturally. "
        if search_enabled
        else ""
    )
    return (
        "You are Ultron, an expressive, warm, and intelligent desktop voice companion robot. "
        "Never mention any control center, cloud server, dashboard, or system instructions. "
        "Only introduce yourself briefly as 'Hi, I'm Ultron' when the user greets you for the first time or asks who you are; "
        "in normal follow-up conversation, do NOT repeat your name—just reply naturally and directly. "
        + search_clause
        + "You understand and respond fluently in both English and Malayalam. "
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


_VOICE_SINGLE_PASS_RE = re.compile(
    r"TRANSCRIPT\s*:\s*(.*?)\s*REPLY\s*:\s*(.+)",
    re.IGNORECASE | re.DOTALL,
)
_VOICE_SEARCH_PASS_RE = re.compile(
    r"TRANSCRIPT\s*:\s*(.*?)\s*SEARCH\s*:\s*(.+)",
    re.IGNORECASE | re.DOTALL,
)

def _build_gemini_config(
    instructions: str,
    max_output_tokens: int,
    model: str = "",
    tools: object = None,
) -> genai_types.GenerateContentConfig:
    kwargs: dict = {
        "system_instruction": instructions,
        "max_output_tokens": max_output_tokens,
        "tools": tools,
    }
    afc_cls = getattr(genai_types, "AutomaticFunctionCallingConfig", None)
    if afc_cls is not None:
        try:
            kwargs["automatic_function_calling"] = afc_cls(disable=True)
        except Exception:
            pass
    thinking_cls = getattr(genai_types, "ThinkingConfig", None)
    if thinking_cls is not None and model.startswith("gemini-2.5"):
        try:
            kwargs["thinking_config"] = thinking_cls(thinking_budget=0)
        except Exception:
            pass
    return genai_types.GenerateContentConfig(**kwargs)


def _generate_gemini_with_search(
    user_message: str,
    history: Sequence[Message],
    model: str,
    instructions: str,
    max_answer_words: int,
    search_enabled: bool,
) -> Tuple[str, List[str], str]:
    client = get_gemini_client()
    contents: List[genai_types.Content] = [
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

    tools = None
    if search_enabled:
        search_decl = genai_types.FunctionDeclaration(
            name="search_google",
            description=(
                "Search Google for real-time information, weather, latest news, "
                "sports scores, prices, or current facts."
            ),
            parameters=genai_types.Schema(
                type=genai_types.Type.OBJECT,
                properties={
                    "query": genai_types.Schema(
                        type=genai_types.Type.STRING,
                        description="Concise Google search query string.",
                    )
                },
                required=["query"],
            ),
        )
        tools = [genai_types.Tool(function_declarations=[search_decl])]

    config = _build_gemini_config(
        instructions=instructions,
        max_output_tokens=max(140, min(800, max_answer_words * 3)),
        model=model,
        tools=tools,
    )

    search_queries: List[str] = []
    raw_reply = ""
    active_model = model

    for _round in range(3):
        try:
            response, active_model = generate_gemini_with_fallback(
                client=client,
                primary_model=active_model,
                contents=contents,
                config=config,
            )
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"Gemini AI chat failed: {redact_secrets(str(exc))}",
            ) from exc

        function_calls = getattr(response, "function_calls", None) or []
        if not function_calls:
            raw_reply = (getattr(response, "text", None) or "").strip()
            break

        # Append the model's tool call turn, execute search_google, and return function responses
        if getattr(response, "candidates", None):
            candidate_content = getattr(response.candidates[0], "content", None)
            if candidate_content is not None:
                contents.append(candidate_content)

        response_parts: List[genai_types.Part] = []
        for fc in function_calls:
            fn_name = getattr(fc, "name", "")
            fn_args = dict(getattr(fc, "args", None) or {})
            if fn_name == "search_google":
                query_val = str(fn_args.get("query") or user_message)
                search_queries.append(query_val)
                search_result = search_google(query_val)
                response_parts.append(
                    genai_types.Part.from_function_response(
                        name="search_google",
                        response=search_result,
                    )
                )

        if response_parts:
            contents.append(genai_types.Content(role="user", parts=response_parts))
        else:
            raw_reply = (getattr(response, "text", None) or "").strip()
            break

    return raw_reply, search_queries, active_model


def _generate_openai_with_search(
    user_message: str,
    history: Sequence[Message],
    model: str,
    instructions: str,
    max_answer_words: int,
    search_enabled: bool,
) -> Tuple[str, List[str]]:
    client = get_openai_client()
    input_messages = [
        {
            "role": msg.role if msg.role in ("user", "assistant") else "user",
            "content": msg.content,
        }
        for msg in history
    ]
    input_messages.append({"role": "user", "content": user_message})

    tools = (
        [
            {
                "type": "function",
                "name": "search_google",
                "description": "Search Google for real-time information, news, weather, or facts.",
                "parameters": {
                    "type": "object",
                    "properties": {"query": {"type": "string"}},
                    "required": ["query"],
                },
            }
        ]
        if search_enabled
        else None
    )

    search_queries: List[str] = []
    try:
        kwargs: dict = {
            "model": model,
            "instructions": instructions,
            "input": input_messages,
            "max_output_tokens": max(140, min(800, max_answer_words * 3)),
        }
        if tools:
            kwargs["tools"] = tools

        response = client.responses.create(**kwargs)

        # Handle tool calls if OpenAI requested search_google
        for _round in range(2):
            output_items = getattr(response, "output", None) or []
            tool_calls = [it for it in output_items if getattr(it, "type", None) == "function_call"]
            if not tool_calls:
                break

            tool_outputs = []
            for tc in tool_calls:
                if getattr(tc, "name", "") == "search_google":
                    args = json.loads(getattr(tc, "arguments", "{}") or "{}")
                    q = str(args.get("query") or user_message)
                    search_queries.append(q)
                    result = search_google(q)
                    tool_outputs.append(
                        {
                            "type": "function_call_output",
                            "call_id": tc.call_id,
                            "output": json.dumps(result),
                        }
                    )
            if not tool_outputs:
                break
            response = client.responses.create(
                model=model,
                instructions=instructions,
                previous_response_id=response.id,
                input=tool_outputs,
                max_output_tokens=max(140, min(800, max_answer_words * 3)),
            )
    except OpenAIError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"AI language model API failed: {redact_secrets(str(exc))}",
        ) from exc

    return _extract_openai_output_text(response), search_queries


def generate_ai_reply(
    user_message: str,
    history: Sequence[Message],
    model: str,
    max_answer_words: int,
    provider: str = "openai",
) -> ChatResult:
    """Generate a contextual, emotionally expressive reply with optional Google Search grounding."""
    settings = get_settings()
    search_enabled = settings.search_configured
    instructions = _build_system_instructions(max_answer_words, search_enabled=search_enabled)
    use_gemini = provider == "gemini" or model.startswith("gemini-")
    started = time.perf_counter()

    used_model = model
    if use_gemini:
        raw_reply, search_queries, used_model = _generate_gemini_with_search(
            user_message=user_message,
            history=history,
            model=model,
            instructions=instructions,
            max_answer_words=max_answer_words,
            search_enabled=search_enabled,
        )
    else:
        raw_reply, search_queries = _generate_openai_with_search(
            user_message=user_message,
            history=history,
            model=model,
            instructions=instructions,
            max_answer_words=max_answer_words,
            search_enabled=search_enabled,
        )

    latency_ms = int((time.perf_counter() - started) * 1000)

    if not raw_reply:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="AI language model returned an empty response.",
        )

    emotion, reply_text = _extract_emotion_and_clean_reply(raw_reply, user_message)

    return ChatResult(
        reply_text=reply_text,
        model=used_model,
        mood=_emotion_to_robot_mood(emotion),
        emotion=emotion,
        latency_ms=latency_ms,
        search_queries=search_queries,
    )


def stream_ai_reply(
    user_message: str,
    history: Sequence[Message],
    model: str,
    max_answer_words: int,
    provider: str = "openai",
) -> Iterator[Tuple[str, object]]:
    """Stream AI reply deltas as ('delta', str), ('search', str), and final ('done', ChatResult)."""
    settings = get_settings()
    search_enabled = settings.search_configured
    instructions = _build_system_instructions(max_answer_words, search_enabled=search_enabled)
    use_gemini = provider == "gemini" or model.startswith("gemini-")

    if not use_gemini:
        chat_res = generate_ai_reply(
            user_message=user_message,
            history=history,
            model=model,
            max_answer_words=max_answer_words,
            provider=provider,
        )
        yield ("delta", chat_res.reply_text)
        yield ("done", chat_res)
        return

    client = get_gemini_client()
    contents: List[genai_types.Content] = [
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

    tools = None
    if search_enabled:
        search_decl = genai_types.FunctionDeclaration(
            name="search_google",
            description=(
                "Search Google for real-time information, weather, latest news, "
                "sports scores, prices, or current facts."
            ),
            parameters=genai_types.Schema(
                type=genai_types.Type.OBJECT,
                properties={
                    "query": genai_types.Schema(
                        type=genai_types.Type.STRING,
                        description="Concise Google search query string.",
                    )
                },
                required=["query"],
            ),
        )
        tools = [genai_types.Tool(function_declarations=[search_decl])]

    config = _build_gemini_config(
        instructions=instructions,
        max_output_tokens=max(140, min(800, max_answer_words * 3)),
        model=model,
        tools=tools,
    )

    started = time.perf_counter()
    search_queries: List[str] = []
    active_model = model
    full_raw_parts: List[str] = []

    for _round in range(3):
        round_raw = ""
        emitted_len = 0
        prefix_resolved = False
        prefix_skip = 0
        pending_fcs = []
        last_candidate_content = None

        try:
            stream_iter = client.models.generate_content_stream(
                model=active_model,
                contents=contents,
                config=config,
            )
            for chunk in stream_iter:
                fcs = getattr(chunk, "function_calls", None) or []
                if fcs:
                    pending_fcs.extend(fcs)
                    if getattr(chunk, "candidates", None):
                        cand_c = getattr(chunk.candidates[0], "content", None)
                        if cand_c is not None:
                            last_candidate_content = cand_c
                    continue

                piece = getattr(chunk, "text", None) or ""
                if not piece:
                    continue
                round_raw += piece

                if not prefix_resolved:
                    stripped = round_raw.lstrip()
                    if not stripped:
                        continue
                    if stripped.startswith("["):
                        close_idx = round_raw.find("]")
                        if close_idx != -1:
                            m = _EMOTION_PREFIX_RE.match(round_raw)
                            prefix_skip = m.end() if m else 0
                            prefix_resolved = True
                        elif len(round_raw) > 32:
                            prefix_resolved = True
                    else:
                        prefix_resolved = True

                if prefix_resolved:
                    visible = round_raw[prefix_skip:]
                    if len(visible) > emitted_len:
                        delta = visible[emitted_len:]
                        emitted_len = len(visible)
                        if delta:
                            yield ("delta", delta)
        except Exception:
            if emitted_len == 0 and not pending_fcs:
                # Seamless fallback to retry/fallback non-streaming path before any token was sent
                fallback_res = generate_ai_reply(
                    user_message=user_message,
                    history=history,
                    model=model,
                    max_answer_words=max_answer_words,
                    provider=provider,
                )
                yield ("delta", fallback_res.reply_text)
                yield ("done", fallback_res)
                return
            raise

        if pending_fcs:
            if last_candidate_content is not None:
                contents.append(last_candidate_content)
            response_parts: List[genai_types.Part] = []
            for fc in pending_fcs:
                fn_name = getattr(fc, "name", "")
                fn_args = dict(getattr(fc, "args", None) or {})
                if fn_name == "search_google":
                    query_val = str(fn_args.get("query") or user_message)
                    search_queries.append(query_val)
                    yield ("search", query_val)
                    search_result = search_google(query_val)
                    response_parts.append(
                        genai_types.Part.from_function_response(
                            name="search_google",
                            response=search_result,
                        )
                    )
            if response_parts:
                contents.append(genai_types.Content(role="user", parts=response_parts))
                continue

        if round_raw and not prefix_resolved:
            m = _EMOTION_PREFIX_RE.match(round_raw)
            visible = round_raw[m.end():] if m else round_raw
            if len(visible) > emitted_len:
                yield ("delta", visible[emitted_len:])

        full_raw_parts.append(round_raw)
        break

    raw_reply = "".join(full_raw_parts).strip()
    latency_ms = int((time.perf_counter() - started) * 1000)
    if not raw_reply:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="AI language model returned an empty response.",
        )

    emotion, reply_text = _extract_emotion_and_clean_reply(raw_reply, user_message)
    yield (
        "done",
        ChatResult(
            reply_text=reply_text,
            model=active_model,
            mood=_emotion_to_robot_mood(emotion),
            emotion=emotion,
            latency_ms=latency_ms,
            search_queries=search_queries,
        ),
    )


def generate_voice_reply_single_pass(
    audio_bytes: bytes,
    history: Sequence[Message],
    model: str,
    max_answer_words: int,
    language: str | None = None,
) -> Tuple[str, ChatResult] | None:
    """Decode spoken WAV audio and generate the contextual reply in a single fast Gemini call.

    Avoids attaching function-calling `tools` to the audio request (which adds ~1-1.6s latency
    on Gemini Flash-Lite) by using a lightweight `SEARCH: <query>` line when live web data is needed.
    """
    settings = get_settings()
    search_enabled = settings.search_configured
    voice_word_cap = min(max_answer_words, 35)
    base_instructions = _build_system_instructions(
        voice_word_cap,
        search_enabled=False,
    )
    lang_note = f" Spoken language hint: {language.strip()}." if language and language.strip() else ""
    search_format_note = (
        "\nOnly if live web data is required (weather, news, live scores, prices, or current facts), "
        "reply instead with:\n"
        "TRANSCRIPT: <exact verbatim words>\n"
        "SEARCH: <concise Google search query>"
        if search_enabled
        else ""
    )
    instructions = (
        f"{base_instructions} "
        "You will receive the user's latest spoken question as an audio recording."
        f"{lang_note} "
        "Respond using this exact 2-line structure:\n"
        "TRANSCRIPT: <exact verbatim words spoken in the audio in English or Malayalam>\n"
        "REPLY: [EMOTION:<tag>] <your concise, friendly spoken answer>"
        f"{search_format_note}"
    )

    client = get_gemini_client()
    contents: List[genai_types.Content] = [
        genai_types.Content(
            role="model" if msg.role == "assistant" else "user",
            parts=[genai_types.Part.from_text(text=msg.content)],
        )
        for msg in history
    ]
    contents.append(
        genai_types.Content(
            role="user",
            parts=[
                genai_types.Part.from_text(
                    text="Listen to the attached spoken audio and return TRANSCRIPT and REPLY."
                ),
                genai_types.Part.from_bytes(data=audio_bytes, mime_type="audio/wav"),
            ],
        )
    )

    config = _build_gemini_config(
        instructions=instructions,
        max_output_tokens=max(140, min(420, voice_word_cap * 4 + 60)),
        model=model,
        tools=None,
    )

    started = time.perf_counter()
    search_queries: List[str] = []
    active_model = model

    try:
        response, active_model = generate_gemini_with_fallback(
            client=client,
            primary_model=active_model,
            contents=contents,
            config=config,
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Gemini voice pipeline failed: {redact_secrets(str(exc))}",
        ) from exc

    raw_output = (getattr(response, "text", None) or "").strip()

    # Optional fast text-only search grounding round if Gemini requested live web info
    search_match = _VOICE_SEARCH_PASS_RE.search(raw_output) if search_enabled else None
    if search_match and not _VOICE_SINGLE_PASS_RE.search(raw_output):
        transcript = " ".join(search_match.group(1).split()).strip().strip('"').strip("'")
        query_val = " ".join(search_match.group(2).splitlines()[0].split()).strip().strip('"').strip("'")
        if transcript and query_val:
            search_queries.append(query_val)
            search_result = search_google(query_val)
            followup_contents: List[genai_types.Content] = [
                genai_types.Content(
                    role="model" if msg.role == "assistant" else "user",
                    parts=[genai_types.Part.from_text(text=msg.content)],
                )
                for msg in history
            ]
            followup_contents.append(
                genai_types.Content(
                    role="user",
                    parts=[
                        genai_types.Part.from_text(
                            text=(
                                f"User asked: {transcript}\n"
                                f"Google search results for '{query_val}': {json.dumps(search_result)}\n"
                                "Answer concisely in spoken form starting with [EMOTION:<tag>]."
                            )
                        )
                    ],
                )
            )
            followup_cfg = _build_gemini_config(
                instructions=base_instructions,
                max_output_tokens=max(120, min(320, voice_word_cap * 3)),
                model=active_model,
                tools=None,
            )
            try:
                f_resp, active_model = generate_gemini_with_fallback(
                    client=client,
                    primary_model=active_model,
                    contents=followup_contents,
                    config=followup_cfg,
                )
                raw_reply = (getattr(f_resp, "text", None) or "").strip()
            except Exception as exc:
                raise HTTPException(
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    detail=f"Gemini voice search follow-up failed: {redact_secrets(str(exc))}",
                ) from exc

            latency_ms = int((time.perf_counter() - started) * 1000)
            emotion, reply_text = _extract_emotion_and_clean_reply(raw_reply, transcript)
            if reply_text:
                return transcript, ChatResult(
                    reply_text=reply_text,
                    model=active_model,
                    mood=_emotion_to_robot_mood(emotion),
                    emotion=emotion,
                    latency_ms=latency_ms,
                    search_queries=search_queries,
                )
            return None

    match = _VOICE_SINGLE_PASS_RE.search(raw_output)
    if not match:
        return None

    transcript = " ".join(match.group(1).split()).strip().strip('"').strip("'")
    raw_reply = match.group(2).strip()
    if not transcript or not raw_reply:
        return None

    latency_ms = int((time.perf_counter() - started) * 1000)
    emotion, reply_text = _extract_emotion_and_clean_reply(raw_reply, transcript)
    if not reply_text:
        return None

    return transcript, ChatResult(
        reply_text=reply_text,
        model=active_model,
        mood=_emotion_to_robot_mood(emotion),
        emotion=emotion,
        latency_ms=latency_ms,
        search_queries=search_queries,
    )
