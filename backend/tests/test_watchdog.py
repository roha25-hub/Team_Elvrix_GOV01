from datetime import datetime, timedelta, timezone

from app.agents.watchdog import assess

NOW = datetime(2026, 12, 20, 12, 0, tzinfo=timezone.utc)


def case(created_h_ago: float, total_h: float | None, transfers: int = 0) -> dict:
    created = NOW - timedelta(hours=created_h_ago)
    return {"created_at": created, "due_at": created + timedelta(hours=total_h) if total_h else None,
            "transfers": transfers, "trail": "Electrical -> PHE: not ours; PHE -> Electrical: not ours"}


def kinds(c: dict) -> list[str]:
    return [k for k, _ in assess(c, NOW)]


def test_healthy_case_is_not_flagged():
    assert kinds(case(10, 120)) == []


def test_risk_at_75_percent():
    assert kinds(case(90, 120)) == ["sla_risk"]          # exactly 75 %
    assert kinds(case(89, 120)) == []
    assert "75% of the response time" in assess(case(90, 120), NOW)[0][1]


def test_overdue_replaces_risk():
    assert kinds(case(130, 120)) == ["overdue"]


def test_ping_pong_needs_two_transfers():
    assert kinds(case(1, 120, transfers=1)) == []
    found = assess(case(1, 120, transfers=2), NOW)
    assert [k for k, _ in found] == ["ping_pong"] and "2 times" in found[0][1]


def test_no_deadline_only_ping_pong_checked():
    assert kinds(case(500, None, transfers=3)) == ["ping_pong"]
