"""Live Google Search integration via Serper.dev API (backend-only secret)."""

from __future__ import annotations

from typing import Any, Dict, List

import httpx

from app.config import get_settings
from app.security.authentication import redact_secrets
from app.services.http_pool import get_http_client


def search_google(query: str, max_results: int = 5) -> Dict[str, Any]:
    """Query Google Search via Serper.dev and return compact structured results for LLM grounding."""
    settings = get_settings()
    if not settings.search_configured:
        return {"error": "SERPER_API_KEY is not configured.", "results": []}

    cleaned_query = (query or "").strip()
    if not cleaned_query:
        return {"error": "Search query cannot be empty.", "results": []}

    try:
        http_client = get_http_client()
        resp = http_client.post(
            "https://google.serper.dev/search",
            headers={
                "X-API-KEY": settings.serper_api_key.strip(),
                "Content-Type": "application/json",
            },
            json={"q": cleaned_query, "num": max(1, min(8, max_results))},
            timeout=10.0,
        )
        resp.raise_for_status()
        data = resp.json()
    except Exception as exc:
        return {"error": f"Google search request failed: {redact_secrets(str(exc))}", "results": []}

    payload: Dict[str, Any] = {"query": cleaned_query, "results": []}

    answer_box = data.get("answerBox")
    if isinstance(answer_box, dict):
        payload["answer_box"] = {
            k: answer_box.get(k)
            for k in ("title", "answer", "snippet")
            if answer_box.get(k)
        }

    kg = data.get("knowledgeGraph")
    if isinstance(kg, dict):
        payload["knowledge_graph"] = {
            k: kg.get(k)
            for k in ("title", "type", "description")
            if kg.get(k)
        }

    organic: List[Dict[str, str]] = []
    for item in (data.get("organic") or [])[:max_results]:
        if not isinstance(item, dict):
            continue
        organic.append(
            {
                "title": str(item.get("title") or ""),
                "snippet": str(item.get("snippet") or ""),
                "source": str(item.get("displayedLink") or item.get("link") or ""),
            }
        )

    payload["results"] = organic
    return payload
