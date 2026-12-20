"""Email sender for sign-in codes (free with a Gmail account + app password).

Gmail: Google Account -> Security -> 2-Step Verification on -> App passwords -> create one,
then set SMTP_USER=<the gmail address> and SMTP_PASSWORD=<the 16-character app password>.
Uses only the Python standard library; runs in a thread so the server never blocks.
"""

import asyncio
import logging

import httpx
import re
import smtplib
import ssl
from email.message import EmailMessage
from email.utils import formataddr, make_msgid

from app.core.config import get_settings

logger = logging.getLogger(__name__)
EMAIL_RE = re.compile(r"^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$")


class MailError(RuntimeError):
    pass


def normalize_email(value: str) -> str:
    email = (value or "").strip().lower()
    if len(email) > 120 or not EMAIL_RE.match(email):
        raise ValueError("Enter a valid email address.")
    return email


def mask_email(email: str) -> str:
    name, _, domain = email.partition("@")
    return (name[:2] + "•" * max(1, min(len(name) - 2, 6))) + "@" + domain


def _send_sync(to: str, subject: str, text: str, html: str) -> None:
    s = get_settings()
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = formataddr(("CivicResolve", s.mail_from or s.smtp_user or ""))
    msg["To"] = to
    msg["Message-ID"] = make_msgid(domain="civicresolve.local")
    msg.set_content(text)
    msg.add_alternative(html, subtype="html")
    context = ssl.create_default_context()
    # Gmail shows app passwords as "abcd efgh ijkl mnop"; the spaces are not part of it.
    password = s.smtp_password.get_secret_value().replace(" ", "") if s.smtp_password else ""
    if s.smtp_port == 465:
        with smtplib.SMTP_SSL(s.smtp_host, s.smtp_port, context=context, timeout=20) as server:
            server.login(s.smtp_user, password)
            server.send_message(msg)
    else:
        with smtplib.SMTP(s.smtp_host, s.smtp_port, timeout=20) as server:
            server.starttls(context=context)
            server.login(s.smtp_user, password)
            server.send_message(msg)


async def _send_relay(to: str, subject: str, text: str, html: str) -> None:
    """POST to the Google Apps Script web app, which sends the mail from the Gmail account."""
    s = get_settings()
    payload = {"secret": s.mail_relay_secret.get_secret_value(), "to": to, "subject": subject, "text": text, "html": html}
    async with httpx.AsyncClient(timeout=30, follow_redirects=True) as client:
        response = await client.post(s.mail_relay_url, json=payload)
    try:
        ok = response.status_code == 200 and response.json().get("ok") is True
    except ValueError:
        ok = False
    if not ok:
        raise MailError(f"Mail relay refused the message (HTTP {response.status_code})")


async def send_code(to: str, code: str, minutes: int) -> None:
    text = (f"Your CivicResolve sign-in code is {code}.\n\nIt expires in {minutes} minutes. "
            "Never share this code with anyone, including CivicResolve staff.\n\n"
            "If you didn't ask for this code, you can ignore this email.")
    html = (f"<div style='font-family:Arial,sans-serif;max-width:420px'>"
            f"<p>Your CivicResolve sign-in code is</p>"
            f"<p style='font-size:30px;font-weight:bold;letter-spacing:6px;margin:8px 0'>{code}</p>"
            f"<p>It expires in {minutes} minutes. Never share this code with anyone, including CivicResolve staff.</p>"
            f"<p style='color:#666;font-size:13px'>If you didn't ask for this code, you can ignore this email.</p></div>")
    subject = f"{code} is your CivicResolve code"
    s = get_settings()
    try:
        if s.mail_relay_url and s.mail_relay_secret:
            await _send_relay(to, subject, text, html)
        else:
            await asyncio.to_thread(_send_sync, to, subject, text, html)
    except (smtplib.SMTPException, OSError, httpx.HTTPError, MailError) as exc:
        logger.warning("Sign-in email could not be sent: %s", type(exc).__name__)
        raise MailError("We couldn't send the code by email. Try again in a minute.") from exc
