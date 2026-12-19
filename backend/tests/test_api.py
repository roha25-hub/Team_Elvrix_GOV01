"""HTTP-level security behaviour (no database needed)."""

from fastapi.testclient import TestClient

from app.main import app


def client() -> TestClient:
    return TestClient(app)


def test_health_has_security_headers():
    with client() as c:
        response = c.get("/api/v1/health")
    assert response.status_code == 200
    assert response.headers["X-Content-Type-Options"] == "nosniff"
    assert response.headers["X-Frame-Options"] == "DENY"
    assert "default-src 'none'" in response.headers["Content-Security-Policy"]
    assert response.headers["Cache-Control"] == "no-store"


def test_both_workspaces_require_login():
    with client() as c:
        for workspace in ("citizen", "officer"):
            assert c.get("/api/v1/grievances", params={"workspace": workspace}).status_code == 401


def test_tampered_session_cookie_is_treated_as_signed_out():
    with client() as c:
        c.cookies.set("cr_session", "not-a-real-token", path="/api")
        response = c.get("/api/v1/grievances", params={"workspace": "officer"})
    assert response.status_code == 401


def test_writes_require_login():
    with client() as c:
        report = c.post("/api/v1/reports", json={"title": "Pothole", "location": "Nagpur", "description": "Big pothole", "category": "road"})
        action = c.post("/api/v1/cases/CR-1001/actions", json={"id": "CR-1001", "revision": 0, "type": "claim"})
    assert report.status_code == 401
    assert action.status_code == 401


def test_cross_site_post_is_blocked():
    with client() as c:
        response = c.post("/api/v1/auth/logout", headers={"Origin": "https://evil.example"})
    assert response.status_code == 403


def test_unknown_workspace_is_invalid_input():
    with client() as c:
        response = c.get("/api/v1/grievances", params={"workspace": "admin"})
    assert response.status_code == 422
    assert "input" not in response.json()["detail"][0]  # submitted values are not echoed


def test_without_database_ready_reports_unavailable():
    with client() as c:
        assert c.get("/api/v1/health/ready").status_code == 503


def test_oversized_body_is_rejected():
    with client() as c:
        response = c.post("/api/v1/health", content=b"x" * (7 * 1024 * 1024))
    assert response.status_code == 413


def test_bad_case_reference_is_rejected():
    with client() as c:
        response = c.post("/api/v1/cases/../../etc/actions", json={})
    assert response.status_code in (404, 422)


def test_me_when_signed_out_is_not_an_error():
    with client() as c:
        response = c.get("/api/v1/auth/me")
    assert response.status_code == 200
    assert response.json() == {"user": None}


def test_admin_notifications_and_account_need_login():
    with client() as c:
        assert c.get("/api/v1/admin/overview").status_code == 401
        assert c.get("/api/v1/notifications").status_code == 401
        assert c.get("/api/v1/account/export").status_code == 401
        assert c.post("/api/v1/admin/cities", json={"city": "Pune", "state": "Maharashtra"},
                      headers={"Origin": "http://localhost:5173"}).status_code == 401
