"""All settings come from environment variables (or backend/.env). Secrets are SecretStr
so they never show up in logs or error messages."""

from functools import lru_cache
from typing import Literal

from pydantic import SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

Role = Literal["citizen", "officer", "approver", "admin"]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    # App
    app_env: Literal["development", "production"] = "development"
    host: str = "127.0.0.1"
    port: int = 8000
    api_prefix: str = "/api/v1"
    cors_origins: str = "http://localhost:5173"
    forwarded_allow_ips: str = "127.0.0.1"
    max_body_bytes: int = 6 * 1024 * 1024
    rate_limit_default: str = "120/minute"
    # Desktop app only: folder of the built website for this server to serve as well.
    frontend_dir: str | None = None

    # Database
    database_url: SecretStr | None = None
    db_pool_max: int = 5

    # Auth (phone OTP + server-side sessions)
    app_secret: SecretStr | None = None          # 32+ random chars; signs sessions, hashes OTPs and Aadhaar
    session_hours: int = 12
    otp_ttl_minutes: int = 5
    otp_max_attempts: int = 5
    sms_provider: Literal["console", "twilio"] = "console"
    twilio_account_sid: str | None = None
    twilio_auth_token: SecretStr | None = None
    twilio_from_number: str | None = None
    dev_fake_role: Role | None = None
    # Email OTP (free with Gmail: SMTP_USER = the Gmail address, SMTP_PASSWORD = a Gmail app password)
    smtp_host: str = "smtp.gmail.com"
    smtp_port: int = 587
    smtp_user: str | None = None
    smtp_password: SecretStr | None = None
    mail_from: str | None = None
    # Hosts that block email ports (e.g. Render's free plan) send through a Google Apps Script
    # relay on the same Gmail account instead: HTTPS only. See scripts/gmail_relay.gs.
    mail_relay_url: str | None = None
    mail_relay_secret: SecretStr | None = None
    notify_by_sms: bool = False                  # also text citizens when their case changes (costs SMS credit)

    # LLM: Gemini free tier only. Each model in the chain has its own free quota.
    gemini_api_key: SecretStr | None = None
    gemini_models: str = "gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-3.8-flash"
    gemini_rpm: int = 8
    llm_daily_call_limit: int = 400
    llm_timeout_s: float = 40.0
    llm_cache_ttl_days: int = 30

    # Geocoding (OpenStreetMap Nominatim, free; max 1 request/second)
    geocoder_enabled: bool = True
    nominatim_url: str = "https://nominatim.openstreetmap.org"

    # Olostep
    olostep_api_key: SecretStr | None = None
    olostep_base_url: str = "https://api.olostep.com"
    olostep_allowed_domains: str = "gov.in,nic.in"
    olostep_cache_ttl_hours: int = 168
    directory_auto_import: bool = True           # import a new city's departments the first time it is reported
    directory_auto_import_daily_limit: int = 10  # protects the Olostep credit balance

    # Deadlines: how often late cases are checked and escalated
    sla_check_minutes: int = 10
    watchdog_minutes: int = 60                   # automatic Watchdog cycle

    @property
    def is_dev(self) -> bool:
        return self.app_env == "development"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def gemini_model_list(self) -> list[str]:
        return [m.strip() for m in self.gemini_models.split(",") if m.strip()]

    @property
    def olostep_domain_list(self) -> list[str]:
        return [d.strip().lower().lstrip(".") for d in self.olostep_allowed_domains.split(",") if d.strip()]

    @property
    def email_otp_enabled(self) -> bool:
        return bool((self.smtp_user and self.smtp_password) or (self.mail_relay_url and self.mail_relay_secret))

    @property
    def show_dev_otp(self) -> bool:
        """Only in development with the console sender is the OTP returned to the UI."""
        return self.is_dev and self.sms_provider == "console"

    @model_validator(mode="before")
    @classmethod
    def _blank_is_none(cls, values: dict) -> dict:
        # Empty lines in .env (e.g. "GEMINI_API_KEY=") mean "not set".
        return {k: (None if isinstance(v, str) and v.strip() == "" else v) for k, v in values.items()}

    @model_validator(mode="after")
    def _guards(self) -> "Settings":
        if self.app_secret is not None and len(self.app_secret.get_secret_value()) < 32:
            raise ValueError("APP_SECRET must be at least 32 characters")
        if self.app_env == "production":
            if self.dev_fake_role:
                raise ValueError("DEV_FAKE_ROLE must not be set when APP_ENV=production")
            if "*" in self.cors_origin_list:
                raise ValueError("CORS_ORIGINS must list exact origins in production")
            if self.app_secret is None:
                raise ValueError("APP_SECRET is required in production")
            if self.sms_provider == "console" and not self.email_otp_enabled:
                raise ValueError("Production needs a way to deliver sign-in codes: set SMTP_USER/SMTP_PASSWORD "
                                 "(email codes) or SMS_PROVIDER=twilio")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
