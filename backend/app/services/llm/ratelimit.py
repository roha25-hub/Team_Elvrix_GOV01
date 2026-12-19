"""Keeps us under each free tier's requests-per-minute limit by waiting locally
instead of getting a 429 from the provider."""

import asyncio
import time
from collections import deque


class SlidingWindowLimiter:
    def __init__(self, max_calls: int, period_s: float = 60.0) -> None:
        self.max_calls = max(1, max_calls)
        self.period_s = period_s
        self._calls: deque[float] = deque()
        self._lock = asyncio.Lock()

    async def acquire(self) -> None:
        async with self._lock:
            while True:
                now = time.monotonic()
                while self._calls and now - self._calls[0] >= self.period_s:
                    self._calls.popleft()
                if len(self._calls) < self.max_calls:
                    self._calls.append(now)
                    return
                await asyncio.sleep(self.period_s - (now - self._calls[0]) + 0.05)
