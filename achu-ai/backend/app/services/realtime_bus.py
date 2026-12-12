"""Lightweight thread-safe pub/sub bus for real-time SSE dashboard updates."""

from __future__ import annotations

import asyncio
import json
import threading
from typing import Any, Dict, Set


class RealtimeEventBus:
    """Broadcasts JSON events from sync/async handlers to active SSE listeners."""

    def __init__(self) -> None:
        self._subscribers: Set[tuple[asyncio.AbstractEventLoop, asyncio.Queue[str]]] = set()
        self._lock = threading.Lock()

    def subscribe(self, loop: asyncio.AbstractEventLoop) -> asyncio.Queue[str]:
        queue: asyncio.Queue[str] = asyncio.Queue(maxsize=32)
        with self._lock:
            self._subscribers.add((loop, queue))
        return queue

    def unsubscribe(self, loop: asyncio.AbstractEventLoop, queue: asyncio.Queue[str]) -> None:
        with self._lock:
            self._subscribers.discard((loop, queue))

    def publish(self, event_type: str, data: Dict[str, Any]) -> None:
        payload = json.dumps({"type": event_type, "data": data})
        with self._lock:
            targets = list(self._subscribers)

        for loop, queue in targets:
            if loop.is_closed():
                continue

            def _enqueue(q: asyncio.Queue[str] = queue, msg: str = payload) -> None:
                if q.full():
                    try:
                        q.get_nowait()
                    except asyncio.QueueEmpty:
                        pass
                try:
                    q.put_nowait(msg)
                except asyncio.QueueFull:
                    pass

            loop.call_soon_threadsafe(_enqueue)


realtime_bus = RealtimeEventBus()
