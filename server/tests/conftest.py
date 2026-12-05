import pytest
from fastapi.testclient import TestClient

from config import Settings
from main import create_app
from store import MemoryStore


def make_settings(**overrides) -> Settings:
    # _env_file=None: tests never read the real .env
    return Settings(_env_file=None, database_url="", **overrides)  # type: ignore[call-arg]


@pytest.fixture
def store():
    return MemoryStore()


@pytest.fixture
def client(store):
    with TestClient(create_app(make_settings(), store)) as c:
        yield c


@pytest.fixture
def calib_client(store):
    with TestClient(create_app(make_settings(calibration_mode=True), store)) as c:
        yield c
