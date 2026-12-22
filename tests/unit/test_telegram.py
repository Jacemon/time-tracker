import hashlib
import hmac
import json
import time
from urllib.parse import urlencode
import pytest

from app.application.auth_service import AuthService
from app.domain.entities import User
from app.presentation.telegram.init_data import validate_telegram_init_data
from app.presentation.telegram.router import TelegramAuthRequest, telegram_auth
from app.presentation.telegram.telegram_channel import (
  TelegramNotificationChannel,
  extract_telegram_chat_id,
)
from tests.fakes import FakeUserRepository


def _build_signed_init_data(bot_token: str, user_payload: dict, auth_date: int) -> str:
  params = {
    "auth_date": str(auth_date),
    "query_id": "AAHdF6IQAAAAAN0XohDhrOrc",
    "user": json.dumps(user_payload, separators=(",", ":")),
  }
  data_check_string = "\n".join(f"{k}={v}" for k, v in sorted(params.items()))
  secret_key = hmac.new(b"WebAppData", bot_token.encode("utf-8"), hashlib.sha256).digest()
  sig = hmac.new(secret_key, data_check_string.encode("utf-8"), hashlib.sha256).hexdigest()
  params["hash"] = sig
  return urlencode(params)


def test_validate_telegram_init_data_success():
  token = "123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11"
  now_ts = int(time.time())
  raw = _build_signed_init_data(token, {"id": 987654321, "first_name": "Alex"}, now_ts)

  user_data = validate_telegram_init_data(raw, token)
  assert user_data["id"] == 987654321
  assert user_data["first_name"] == "Alex"


def test_validate_telegram_init_data_rejects_bad_signature_and_expired():
  token = "123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11"
  now_ts = int(time.time())
  raw = _build_signed_init_data(token, {"id": 987654321}, now_ts)

  with pytest.raises(ValueError, match="signature"):
    validate_telegram_init_data(raw, "wrong_bot_token")

  expired_raw = _build_signed_init_data(token, {"id": 987654321}, now_ts - 100000)
  with pytest.raises(ValueError, match="expired"):
    validate_telegram_init_data(expired_raw, token, max_age_seconds=86400)


def test_extract_telegram_chat_id():
  assert extract_telegram_chat_id("tg_123456") == 123456
  assert extract_telegram_chat_id("alice") is None
  assert extract_telegram_chat_id("tg_abc") is None
  assert extract_telegram_chat_id("") is None


@pytest.mark.asyncio
async def test_telegram_notification_channel_sends_only_to_tg_users():
  sent_messages = []

  class FakeBotClient:
    is_configured = True

    async def send_message(self, chat_id: int, text: str) -> bool:
      sent_messages.append((chat_id, text))
      return True

  channel = TelegramNotificationChannel(bot_client=FakeBotClient())

  regular_user = User(id=1, username="alice", hashed_password="h")
  assert await channel.send_norm_completed(regular_user, 28800, 28800, "2026-12-22") == 0
  assert len(sent_messages) == 0

  tg_user = User(id=2, username="tg_555777", hashed_password="h")
  assert await channel.send_norm_completed(tg_user, 30000, 30000, "2026-12-22") == 1
  assert len(sent_messages) == 1
  assert sent_messages[0][0] == 555777
  assert "08:20:00" in sent_messages[0][1]


@pytest.mark.asyncio
async def test_telegram_auth_auto_registers_and_reuses_user(monkeypatch):
  token = "123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11"
  monkeypatch.setenv("TELEGRAM_BOT_TOKEN", token)

  user_repo = FakeUserRepository()
  auth_service = AuthService(user_repo)
  raw_init = _build_signed_init_data(token, {"id": 777888999}, int(time.time()))

  # Первый вход — автоматически создаётся пользователь tg_777888999
  res1 = await telegram_auth(TelegramAuthRequest(init_data=raw_init), auth_service=auth_service)
  assert res1.access_token
  created = await user_repo.get_by_username("tg_777888999")
  assert created is not None

  # Повторный вход — переиспользуется тот же самый пользователь без дубля
  res2 = await telegram_auth(TelegramAuthRequest(init_data=raw_init), auth_service=auth_service)
  assert res2.access_token
  same_user = await user_repo.get_by_username("tg_777888999")
  assert same_user.id == created.id