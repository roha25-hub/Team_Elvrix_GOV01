"""A dropped database connection during a READ is retried once; writes are never repeated."""

import asyncio

import psycopg
import pytest

from app.core.middleware import RetryReadsOnDroppedConnection


def make_app(fail_times: int, start_before_failing: bool = False):
    calls = {"n": 0}

    async def app(scope, receive, send):
        calls["n"] += 1
        if calls["n"] <= fail_times:
            if start_before_failing:
                await send({"type": "http.response.start", "status": 200, "headers": []})
            raise psycopg.OperationalError("server closed the connection unexpectedly")
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b"ok"})

    return app, calls


def run(app, method: str):
    sent = []

    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(message):
        sent.append(message)

    scope = {"type": "http", "method": method, "path": "/api/v1/grievances"}
    asyncio.run(RetryReadsOnDroppedConnection(app)(scope, receive, send))
    return sent


def test_read_is_retried_once_and_succeeds():
    app, calls = make_app(fail_times=1)
    sent = run(app, "GET")
    assert calls["n"] == 2
    assert sent[-1]["body"] == b"ok"


def test_write_is_never_repeated():
    app, calls = make_app(fail_times=1)
    with pytest.raises(psycopg.OperationalError):
        run(app, "POST")
    assert calls["n"] == 1


def test_no_retry_after_the_response_has_started():
    app, calls = make_app(fail_times=1, start_before_failing=True)
    with pytest.raises(psycopg.OperationalError):
        run(app, "GET")
    assert calls["n"] == 1


def test_only_one_retry():
    app, calls = make_app(fail_times=2)
    with pytest.raises(psycopg.OperationalError):
        run(app, "GET")
    assert calls["n"] == 2
