"""Settings read from the environment and the repo-root `.env` (never committed)."""

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT_ENV = Path(__file__).resolve().parent.parent / ".env"


class Settings(BaseSettings):
    # env_ignore_empty: a variable left blank (e.g. in the Render dashboard) means "use the default", not a crash.
    model_config = SettingsConfigDict(env_file=ROOT_ENV, extra="ignore", env_ignore_empty=True)

    database_url: str = ""
    cors_origins: str = "http://localhost:3000"
    calibration_mode: bool = False

    webauthn_rp_id: str = "localhost"
    webauthn_rp_name: str = "Probatio"
    webauthn_origin: str = "http://localhost:3000"

    session_ttl_s: int = 15 * 60

    # HMAC key for the verdict tokens (attestation.py); empty = a random key per process (dev only)
    probatio_signing_secret: str = ""

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def has_database(self) -> bool:
        # The placeholder from .env.example counts as "no database yet".
        url = self.database_url.strip()
        return bool(url) and "USER:PASSWORD@HOST" not in url


@lru_cache
def get_settings() -> Settings:
    return Settings()
