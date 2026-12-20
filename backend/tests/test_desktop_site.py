"""The desktop app's website serving: pages, in-app links, API 404s and no path escapes."""

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.middleware import SecurityHeadersMiddleware
from app.main import _serve_site


def _client(tmp_path):
    site = tmp_path / "site"
    (site / "assets").mkdir(parents=True)
    (site / "index.html").write_text("<html>home</html>")
    (site / "assets" / "app.js").write_text("console.log(1)")
    (tmp_path / "secret.env").write_text("KEY=1")
    app = FastAPI()

    @app.get("/api/v1/health")
    async def health():
        return {"status": "ok"}

    _serve_site(app, site.resolve(), "/api/v1")
    app.add_middleware(SecurityHeadersMiddleware, hsts=False, site_outside="/api/v1")
    return TestClient(app)


def test_pages_files_and_in_app_links(tmp_path):
    c = _client(tmp_path)
    assert "home" in c.get("/").text
    assert "home" in c.get("/officer/case/CR-1008").text
    assert c.get("/assets/app.js").text == "console.log(1)"
    assert c.get("/assets/missing.js").status_code == 404


def test_api_paths_never_fall_back_to_the_page(tmp_path):
    c = _client(tmp_path)
    assert c.get("/api/v1/health").json() == {"status": "ok"}
    r = c.get("/api/v1/nope")
    assert r.status_code == 404 and "home" not in r.text


def test_no_escape_from_the_site_folder(tmp_path):
    c = _client(tmp_path)
    for path in ("/../secret.env", "/..%2fsecret.env", "/assets/..%2f..%2fsecret.env"):
        assert "KEY=1" not in c.get(path).text


def test_site_pages_allow_camera_and_location_but_api_does_not(tmp_path):
    c = _client(tmp_path)
    page = c.get("/report").headers
    assert "camera=(self)" in page["permissions-policy"] and "script-src 'self'" in page["content-security-policy"]
    api = c.get("/api/v1/health").headers
    assert api["permissions-policy"].startswith("camera=()") and api["content-security-policy"].startswith("default-src 'none'")
