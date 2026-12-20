"""CivicResolve desktop app: the code inside CivicResolve.exe.

Double-click the .exe and it starts the backend on this computer, serves the
website from it and opens it in the browser. Close the window to stop.

Keys are NOT built into the .exe: it reads the .env file placed next to it.
Build the .exe with:  python scripts/build_exe.py   (from the backend/ folder)
"""

import asyncio
import os
import socket
import sys
import threading
import time
import urllib.request
import webbrowser
from pathlib import Path

FROZEN = getattr(sys, "frozen", False)
# Folder the user sees (where the .exe and .env sit).
APP_FOLDER = Path(sys.executable).parent if FROZEN else Path(__file__).resolve().parent
# Built website: packed inside the .exe, or the repo's dist/ when run from source.
SITE_FOLDER = (
    Path(getattr(sys, "_MEIPASS", "")) / "site" if FROZEN
    else Path(__file__).resolve().parent.parent / "dist"
)

BANNER = r"""
   ____ _       _      ____                 _
  / ___(_)_   _(_) ___|  _ \ ___  ___  ___ | |_   _____
 | |   | \ \ / / |/ __| |_) / _ \/ __|/ _ \| \ \ / / _ \
 | |___| |\ V /| | (__|  _ <  __/\__ \ (_) | |\ V /  __/
  \____|_| \_/ |_|\___|_| \_\___||___/\___/|_| \_/ \___|

  Agentic grievance resolution  -  Team Elvrix
"""


def _stop(message: str) -> None:
    print("\n  " + message + "\n")
    input("  Press Enter to close...")
    sys.exit(1)


def _free_port(preferred: int = 8765) -> int:
    for port in (preferred, *range(preferred + 1, preferred + 20)):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            if s.connect_ex(("127.0.0.1", port)) != 0:
                return port
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _open_browser_when_ready(url: str) -> None:
    for _ in range(120):  # up to 60 s for the database to connect
        try:
            with urllib.request.urlopen(url + "/api/v1/health", timeout=2) as r:
                if r.status == 200:
                    break
        except Exception:
            time.sleep(0.5)
    print(f"  Ready!  Opening  {url}\n")
    print("  Keep this window open while you use CivicResolve.")
    print("  Close it to stop the app.\n")
    if not os.environ.get("CIVICRESOLVE_NO_BROWSER"):
        webbrowser.open(url)


def main() -> None:
    os.system("")  # turn on colours in the Windows console
    print(BANNER)

    env_file = APP_FOLDER / ".env"
    if not env_file.is_file():
        _stop(f"Missing settings file:\n  {env_file}\n\n  Put the .env file next to CivicResolve.exe and try again.")
    if not (SITE_FOLDER / "index.html").is_file():
        _stop("The website files are missing from this build. Rebuild the .exe.")

    from dotenv import load_dotenv

    load_dotenv(env_file, override=True)
    port = _free_port()
    url = f"http://127.0.0.1:{port}"
    # Local-only settings: this copy listens on this computer only.
    os.environ.update(
        APP_ENV="development",
        HOST="127.0.0.1",
        PORT=str(port),
        CORS_ORIGINS=f"{url},http://localhost:{port}",
        FORWARDED_ALLOW_IPS="127.0.0.1",
        FRONTEND_DIR=str(SITE_FOLDER),
        DEV_FAKE_ROLE="",
    )
    os.chdir(APP_FOLDER)

    print("  Starting the backend and AI agents (this takes a few seconds)...\n")
    if sys.platform == "win32":
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

    import uvicorn

    from app.main import app

    threading.Thread(target=_open_browser_when_ready, args=(url,), daemon=True).start()
    config = uvicorn.Config(
        app, host="127.0.0.1", port=port, server_header=False,
        log_level="warning", access_log=False,
    )
    try:
        asyncio.run(uvicorn.Server(config).serve())
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    try:
        main()
    except SystemExit:
        raise
    except BaseException as exc:  # show the error instead of the window vanishing
        _stop(f"CivicResolve could not start: {exc}")
