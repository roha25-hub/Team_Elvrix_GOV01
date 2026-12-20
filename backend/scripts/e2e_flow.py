"""End-to-end check of the whole case lifecycle through the real HTTP API.
Needs the backend running in development (SMS_PROVIDER=console) and demo staff
(scripts/create_staff.py --demo). Uses about 3 Gemini requests (cached on re-runs).

    python scripts/e2e_flow.py

citizen registers -> reports -> agent triages/dedupes/routes -> officer accepts ->
officer submits repair evidence -> agent verifies photo -> approver approves ->
citizen disputes -> case reopened
"""

import base64
import io
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import httpx  # noqa: E402
from PIL import Image, ImageDraw  # noqa: E402

from app.services.identity import verhoeff_check_digit  # noqa: E402

API = "http://127.0.0.1:8000/api/v1"


def photo(label: str, water: bool) -> str:
    img = Image.new("RGB", (900, 600), (150, 150, 140))
    draw = ImageDraw.Draw(img)
    draw.rectangle([0, 380, 900, 600], fill=(90, 90, 85))                     # road
    draw.rectangle([600, 120, 860, 380], fill=(180, 120, 80))                 # school gate wall
    draw.rectangle([680, 220, 780, 380], fill=(60, 60, 60))                   # gate
    if water:
        draw.ellipse([120, 400, 700, 560], fill=(70, 110, 150))               # standing water
    draw.text((20, 20), label, fill=(255, 255, 255))
    buffer = io.BytesIO()
    img.save(buffer, format="JPEG", quality=85)
    return "data:image/jpeg;base64," + base64.b64encode(buffer.getvalue()).decode()


def checked_photo(client: httpx.Client, data_url: str) -> dict:
    """Report photos must pass the authenticity gate first (POST /reports/photo-check).
    Note: this script draws a cartoon-like photo, which the agent may now refuse as artwork."""
    raw = base64.b64decode(data_url.split(",", 1)[1])
    result = check(client.post("/reports/photo-check", content=raw, headers={"Content-Type": "image/jpeg"}))
    return {"photo": result["photo"], "snapToken": result["token"]}


def check(response: httpx.Response, expected: int = 200) -> dict:
    if response.status_code != expected:
        raise SystemExit(f"FAILED {response.request.method} {response.request.url.path}: "
                         f"HTTP {response.status_code} {response.text[:300]}")
    return response.json()


def sign_in(phone: str) -> httpx.Client:
    client = httpx.Client(base_url=API, timeout=120)
    challenge = check(client.post("/auth/otp/request", json={"purpose": "login", "phone": phone}))
    user = check(client.post("/auth/otp/verify", json={"challengeId": challenge["challengeId"], "code": challenge["devCode"]}))["user"]
    print(f"  signed in: {user['name']} ({user['role']}{', ' + user['department'] if user['department'] else ''})")
    return client


def show_steps(case: dict, last: int = 4) -> None:
    for event in (case.get("execution") or {}).get("events", [])[-last:]:
        print(f"     [{event['state']:9}] {event['step']:14} {event['summary'][:110]}")


def main() -> None:
    print("1. Citizen registers with name, phone OTP and Aadhaar")
    phone = f"7{random.randint(100000000, 999999999)}"
    base = f"{random.randint(2, 9)}{random.randint(10**9, 10**10 - 1)}"
    aadhaar = base + verhoeff_check_digit(base)
    citizen = httpx.Client(base_url=API, timeout=180)
    challenge = check(citizen.post("/auth/otp/request", json={
        "purpose": "register", "phone": phone, "name": "Test Citizen", "aadhaar": aadhaar, "consent": True}))
    print(f"  OTP sent to {challenge['phone']} (dev code {challenge['devCode']})")
    me = check(citizen.post("/auth/otp/verify", json={"challengeId": challenge["challengeId"], "code": challenge["devCode"]}))["user"]
    print(f"  registered: {me['name']}, {me['phone']}, Aadhaar {me['aadhaar']}, role {me['role']}")
    wrong = citizen.post("/auth/otp/verify", json={"challengeId": challenge["challengeId"], "code": challenge["devCode"]})
    print(f"  re-using the same OTP is refused: HTTP {wrong.status_code}")

    print("\n2. Citizen reports waterlogging (agent: intake -> classify -> duplicate -> routing -> ownership)")
    case = check(citizen.post("/reports", json={
        "title": "Water logging at the south gate of the school",
        "location": "Dharampeth, Nagpur",
        "category": "water",
        "description": "Rain water is standing at the south gate of the government school in Dharampeth. "
                       "Children have to walk through it. Call me on 9876543210.",
        **checked_photo(citizen, photo("complaint", water=True)),
    }), 201)
    ref = case["id"]
    print(f"  case {ref} ({'linked to an existing case' if case['linked'] else 'new case'}) -> {case['department']}, status {case['status']}")
    print(f"  outstanding: {case['outstanding']}")
    print(f"  phone number removed from description: {'9876543210' not in (case.get('description') or '')}")

    print("\n3. Drainage officer signs in, accepts ownership")
    officer = sign_in("9000000001")
    queue = check(officer.get("/grievances", params={"workspace": "officer"}))
    item = next((g for g in queue if g["id"] == ref), None)
    if item is None:
        raise SystemExit(f"  {ref} is not in the Drainage queue (routed to {case['department']}); stopping here.")
    show_steps(item)
    if not item["confirmed"]:
        item = check(officer.post(f"/cases/{ref}/actions", json={"id": ref, "revision": len(item.get("history", [])), "type": "accept", "note": ""}))
        print(f"  accepted -> status {item['status']}")
    lighting = sign_in("9000000002")
    denied = lighting.post(f"/cases/{ref}/actions", json={"id": ref, "revision": len(item.get("history", [])), "type": "claim", "note": ""})
    print(f"  Street Lighting officer trying to act on a Drainage case: HTTP {denied.status_code}")

    if item["status"] == "Awaiting approval":  # left over from an earlier run: send it back first
        approver = sign_in("9000000003")
        item = check(approver.post(f"/cases/{ref}/actions", json={
            "id": ref, "revision": len(item["history"]), "type": "reject", "note": "Re-check needed before closure."}))
        print(f"  earlier proposal rejected by approver -> status {item['status']}")

    print("\n4. Officer submits repair evidence (agent: evidence check with Gemini vision)")
    item = check(officer.post(f"/cases/{ref}/actions", json={
        "id": ref, "revision": len(item.get("history", [])), "type": "propose", "verified": True,
        "note": "Drain cleared and standing water pumped out at the south gate.",
        "photo": photo("after repair", water=False)}))
    print(f"  status {item['status']}; agent: {item['agent']['state']} - {item['agent'].get('recommendation', '')[:120]}")
    show_steps(item, 2)

    print("\n5. Approving official approves closure")
    approver = sign_in("9000000003")
    forbidden = officer.post(f"/cases/{ref}/actions", json={"id": ref, "revision": len(item["history"]), "type": "approve", "verified": True})
    print(f"  officer (not approver) trying to approve: HTTP {forbidden.status_code}")
    stale = approver.post(f"/cases/{ref}/actions", json={"id": ref, "revision": 0, "type": "approve", "verified": True})
    print(f"  approval with an out-of-date view: HTTP {stale.status_code}")
    item = check(approver.post(f"/cases/{ref}/actions", json={"id": ref, "revision": len(item["history"]), "type": "approve", "verified": True, "note": ""}))
    print(f"  status {item['status']}, approved by {item['approvedBy']}")

    print("\n6. Citizen disputes the closure")
    disputed = check(citizen.post(f"/cases/{ref}/dispute", json={"reason": "Water is back at the south gate after last night's rain."}))
    print(f"  status {disputed['status']}; outstanding: {disputed['outstanding']}")
    print("\n  citizen timeline:")
    for event in disputed.get("history", [])[-8:]:
        print(f"     {event['date']} {event['actor']:10} {event['message'][:100]}")

    check(citizen.post("/auth/logout"))
    after = citizen.get("/grievances", params={"workspace": "citizen"})
    print(f"\n7. After logout the session is dead: HTTP {after.status_code}")
    print("\nEND-TO-END FLOW PASSED")


if __name__ == "__main__":
    main()
