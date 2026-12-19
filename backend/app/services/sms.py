"""Sends the OTP text message.

console - development: prints the OTP in the backend terminal (and the API returns it
          to the UI so you can test without a phone). Refused in production.
twilio  - real SMS. Twilio's free trial credit only sends to numbers you have
          verified in the Twilio console - fine for a jury demo with your own phones.
"""

import logging

import httpx

from app.core.config import get_settings

logger = logging.getLogger("civicresolve.sms")


class SmsError(RuntimeError):
    pass


async def send_otp(phone: str, code: str) -> None:
    settings = get_settings()
    message = f"{code} is your CivicResolve verification code. It expires in {settings.otp_ttl_minutes} minutes. Do not share it."
    if settings.sms_provider == "console":
        logger.warning("DEV OTP for %s: %s", _masked(phone), code)
        return
    await send_text(phone, message)


async def send_text(phone: str, message: str) -> None:
    """Any text message (OTP or case update)."""
    settings = get_settings()
    if settings.sms_provider == "console":
        logger.info("DEV SMS to %s: %s", _masked(phone), message)
        return
    if not (settings.twilio_account_sid and settings.twilio_auth_token and settings.twilio_from_number):
        raise SmsError("Twilio is not configured")
    url = f"https://api.twilio.com/2010-04-01/Accounts/{settings.twilio_account_sid}/Messages.json"
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            response = await client.post(
                url,
                auth=(settings.twilio_account_sid, settings.twilio_auth_token.get_secret_value()),
                data={"To": phone, "From": settings.twilio_from_number, "Body": message},
            )
    except httpx.HTTPError as exc:
        raise SmsError("SMS service unreachable") from exc
    if response.status_code >= 400:
        logger.error("Twilio rejected the SMS (HTTP %s)", response.status_code)
        raise SmsError("SMS could not be sent")


def _masked(phone: str) -> str:
    return phone[:3] + "******" + phone[-4:]
