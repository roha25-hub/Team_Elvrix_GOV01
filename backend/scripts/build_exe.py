"""Build CivicResolve.exe, the Windows desktop app (see desktop.py).

Run from the backend/ folder:
    .venv/Scripts/python scripts/build_exe.py [--out FOLDER]

It builds the website, packs it with the backend into one .exe and copies
backend/.env next to it. The .env holds the keys: never commit or share it
publicly. The .exe itself contains no keys.
"""

import argparse
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

BACKEND = Path(__file__).resolve().parent.parent
REPO = BACKEND.parent

# Packages that load parts of themselves by name, which PyInstaller can't see.
COLLECT_SUBMODULES = [
    "app", "uvicorn", "langgraph", "langchain_core", "google.genai",
    "psycopg", "psycopg_pool", "slowapi", "limits",
]
COLLECT_ALL = ["psycopg_binary", "tzdata", "certifi"]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default=str(REPO.parent / "CivicResolve_App"),
                        help="folder for CivicResolve.exe and its .env")
    parser.add_argument("--skip-site", action="store_true", help="reuse the existing dist/ build")
    args = parser.parse_args()
    out = Path(args.out).resolve()

    if not args.skip_site:
        print("Building the website...")
        subprocess.run("npx vite build", cwd=REPO, shell=True, check=True)
    site = REPO / "dist"
    if not (site / "index.html").is_file():
        sys.exit("dist/index.html is missing: build the website first.")

    import PyInstaller.__main__

    work = Path(tempfile.mkdtemp(prefix="civicresolve-build-"))
    opts = [
        str(BACKEND / "desktop.py"),
        "--name", "CivicResolve", "--onefile", "--console", "--noconfirm", "--clean",
        "--icon", str(BACKEND / "scripts" / "civicresolve.ico"),
        "--paths", str(BACKEND),
        "--add-data", f"{site}{';' if sys.platform == 'win32' else ':'}site",
        "--distpath", str(out), "--workpath", str(work / "build"), "--specpath", str(work),
        "--exclude-module", "pytest", "--exclude-module", "tkinter",
    ]
    for name in COLLECT_SUBMODULES:
        opts += ["--collect-submodules", name]
    for name in COLLECT_ALL:
        opts += ["--collect-all", name]

    print("Packing the .exe (a few minutes)...")
    PyInstaller.__main__.run(opts)
    shutil.rmtree(work, ignore_errors=True)

    env = BACKEND / ".env"
    if env.is_file():
        shutil.copy2(env, out / ".env")
    else:
        print("WARNING: backend/.env not found; put a .env next to the .exe before running it.")
    print(f"\nDone: {out / 'CivicResolve.exe'}")


if __name__ == "__main__":
    main()
