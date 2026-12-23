import hashlib
import hmac
import json
import time
from urllib.parse import urlencode
from fastapi import HTTPException
import pytest

from app.application.auth_service import AuthService
from app.application.timer_service import TimerService
from app.domain.entities import SessionType, User
from app.presentation.telegram.bot_handlers import handle_telegram_update
from app.presentation.telegram.init_data import (
  validate_telegram_init_data,
  validate_telegram_login_widget,
)
from app.presentation.telegram.router import (
  TelegramAuthRequest,
  TelegramWidgetAuthRequest,
  telegram_auth,
  telegram_login_widget,
  telegram_webhook,
)
from app.presentation.telegram.telegram_channel import (
  TelegramNotificationChannel,
  extract_telegram_chat_id,
)
from tests.fakes import FakeSessionRepository, FakeSettingsRepository, FakeUserRepository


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


class FakeInteractiveBotClient:
  is_configured = True

  def __init__(self):
    self.sent = []
    self.edited = []
    self.callbacks = []

  async def send_message(self, chat_id: int, text: str, reply_markup=None, parse_mode=None) -> bool:
    self.sent.append((chat_id, text, reply_markup))
    return True

  async def edit_or_send_message(
    self, chat_id: int, message_id, text: str, reply_markup=None, parse_mode=None
  ) -> bool:
    self.edited.append((chat_id, message_id, text, reply_markup))
    return True

  async def answer_callback_query(self, callback_query_id: str, text=None) -> bool:
    self.callbacks.append((callback_query_id, text))
    return True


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

  res1 = await telegram_auth(TelegramAuthRequest(init_data=raw_init), auth_service=auth_service)
  assert res1.access_token
  created = await user_repo.get_by_username("tg_777888999")
  assert created is not None

  res2 = await telegram_auth(TelegramAuthRequest(init_data=raw_init), auth_service=auth_service)
  assert res2.access_token
  same_user = await user_repo.get_by_username("tg_777888999")
  assert same_user.id == created.id


@pytest.mark.asyncio
async def test_bot_handlers_start_and_inline_timer_controls(monkeypatch):
  monkeypatch.setattr("app.presentation.telegram.bot_handlers._is_rate_limited", lambda uid: False)

  user_repo = FakeUserRepository()
  session_repo = FakeSessionRepository()
  settings_repo = FakeSettingsRepository()
  auth_service = AuthService(user_repo)
  timer_service = TimerService(session_repo, settings_repo)
  bot_client = FakeInteractiveBotClient()

  # 1. /start в личном чате создаёт пользователя и присылает пульт
  await handle_telegram_update(
    update={
      "update_id": 1001,
      "message": {
        "chat": {"id": 444555, "type": "private"},
        "from": {"id": 444555},
        "text": "/start",
      },
    },
    bot_client=bot_client,
    auth_service=auth_service,
    timer_service=timer_service,
    settings_repo=settings_repo,
  )
  assert len(bot_client.sent) == 1
  assert "Не активно" in bot_client.sent[0][1]

  # 2. Нажатие inline-кнопки "Работа" редактирует карточку
  await handle_telegram_update(
    update={
      "update_id": 1002,
      "callback_query": {
        "id": "cb_1",
        "from": {"id": 444555},
        "data": "timer:work",
        "message": {"message_id": 77, "chat": {"id": 444555, "type": "private"}},
      },
    },
    bot_client=bot_client,
    auth_service=auth_service,
    timer_service=timer_service,
    settings_repo=settings_repo,
  )
  assert bot_client.callbacks[-1] == ("cb_1", "▶️ Работа запущена")
  assert len(bot_client.edited) == 1
  assert bot_client.edited[0][1] == 77
  assert "🟢 Работа" in bot_client.edited[0][2]

  # 3. Повторный update_id=1002 игнорируется (дедупликация)
  await handle_telegram_update(
    update={
      "update_id": 1002,
      "callback_query": {
        "id": "cb_1",
        "from": {"id": 444555},
        "data": "timer:break",
        "message": {"message_id": 77, "chat": {"id": 444555, "type": "private"}},
      },
    },
    bot_client=bot_client,
    auth_service=auth_service,
    timer_service=timer_service,
    settings_repo=settings_repo,
  )
  assert len(bot_client.edited) == 1

  # 4. Нажатие "Стоп" завершает сессию
  user = await user_repo.get_by_username("tg_444555")
  active_list = await session_repo.get_active_sessions(user.id)
  assert len(active_list) == 1 and active_list[0].session_type == SessionType.WORK

  await handle_telegram_update(
    update={
      "update_id": 1003,
      "callback_query": {
        "id": "cb_2",
        "from": {"id": 444555},
        "data": "timer:stop",
        "message": {"message_id": 77, "chat": {"id": 444555, "type": "private"}},
      },
    },
    bot_client=bot_client,
    auth_service=auth_service,
    timer_service=timer_service,
    settings_repo=settings_repo,
  )
  assert await session_repo.get_active_sessions(user.id) == []
  assert "⚪️ Не активно" in bot_client.edited[-1][2]


@pytest.mark.asyncio
async def test_bot_handlers_ignore_group_chats(monkeypatch):
  monkeypatch.setattr("app.presentation.telegram.bot_handlers._is_rate_limited", lambda uid: False)

  user_repo = FakeUserRepository()
  session_repo = FakeSessionRepository()
  settings_repo = FakeSettingsRepository()
  bot_client = FakeInteractiveBotClient()

  await handle_telegram_update(
    update={
      "update_id": 2001,
      "message": {
        "chat": {"id": -100999, "type": "supergroup"},
        "from": {"id": 444555},
        "text": "/work",
      },
    },
    bot_client=bot_client,
    auth_service=AuthService(user_repo),
    timer_service=TimerService(session_repo, settings_repo),
    settings_repo=settings_repo,
  )
  assert len(bot_client.sent) == 0
  assert await user_repo.get_by_username("tg_444555") is None


@pytest.mark.asyncio
async def test_webhook_rejects_invalid_secret(monkeypatch):
  monkeypatch.setenv("TELEGRAM_WEBHOOK_SECRET", "super_secret_123")

  with pytest.raises(HTTPException) as exc_info:
    await telegram_webhook(
      update={"update_id": 1},
      x_telegram_bot_api_secret_token="wrong_secret",
      auth_service=AuthService(FakeUserRepository()),
      timer_service=TimerService(FakeSessionRepository(), FakeSettingsRepository()),
      db=None,
    )
  assert exc_info.value.status_code == 403

@pytest.mark.asyncio
async def test_telegram_login_widget_validates_hash_and_issues_token(monkeypatch):
  token = "123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11"
  monkeypatch.setenv("TELEGRAM_BOT_TOKEN", token)

  now_ts = int(time.time())
  raw_fields = {
    "id": 987654321,
    "first_name": "Alex",
    "username": "alex_dev",
    "auth_date": now_ts,
  }
  check_str = "\n".join(f"{k}={raw_fields[k]}" for k in sorted(raw_fields.keys()))
  secret_key = hmac.new(
    hashlib.sha256(token.encode("utf-8")).digest(),
    check_str.encode("utf-8"),
    hashlib.sha256,
  ).hexdigest()

  verified = validate_telegram_login_widget(dict(raw_fields, hash=secret_key), token)
  assert verified["id"] == 987654321

  user_repo = FakeUserRepository()
  auth_service = AuthService(user_repo)
  res = await telegram_login_widget(
    TelegramWidgetAuthRequest(**raw_fields, hash=secret_key),
    auth_service=auth_service,
  )
  assert res.access_token
  assert await user_repo.get_by_username("tg_987654321") is not None

  with pytest.raises(HTTPException) as exc_info:
    await telegram_login_widget(
      TelegramWidgetAuthRequest(**raw_fields, hash="0" * 64),
      auth_service=auth_service,
    )
  assert exc_info.value.status_code == 401