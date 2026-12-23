import hmac
import os
import secrets
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, status
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.auth_service import AuthService
from app.application.timer_service import TimerService
from app.infrastructure.database import get_db
from app.infrastructure.repositories import PostgresSettingsRepository, PostgresUserRepository
from app.presentation.api.dependencies import (
  get_auth_service,
  get_current_user_id,
  get_timer_service,
)
from app.presentation.api.schemas import TokenResponse
from app.presentation.telegram.bot_client import TelegramBotClient
from app.presentation.telegram.bot_handlers import handle_telegram_update
from app.presentation.telegram.init_data import (
  validate_telegram_init_data,
  validate_telegram_login_widget,
)
from app.presentation.telegram.telegram_channel import extract_telegram_chat_id

telegram_router = APIRouter(prefix="/telegram", tags=["Telegram"])


class TelegramAuthRequest(BaseModel):
  init_data: str


class TelegramCsvExportRequest(BaseModel):
  filename: str
  csv_content: str


@telegram_router.post("/auth", response_model=TokenResponse)
async def telegram_auth(
  data: TelegramAuthRequest,
  auth_service: AuthService = Depends(get_auth_service),
):
  bot_token = os.getenv("TELEGRAM_BOT_TOKEN", "")
  if not bot_token:
    raise HTTPException(
      status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
      detail="Telegram bot is not configured",
    )

  try:
    tg_user = validate_telegram_init_data(data.init_data, bot_token)
  except ValueError as exc:
    raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=str(exc))

  username = f"tg_{tg_user['id']}"
  existing_user = await auth_service.user_repo.get_by_username(username)
  if existing_user is None:
    random_password = secrets.token_urlsafe(32)
    user = await auth_service.register_user(username, random_password)
  else:
    user = existing_user

  token = auth_service.create_access_token(user.id, user.username)
  return TokenResponse(access_token=token)


class TelegramWidgetAuthRequest(BaseModel):
  id: int
  first_name: Optional[str] = None
  last_name: Optional[str] = None
  username: Optional[str] = None
  photo_url: Optional[str] = None
  auth_date: int
  hash: str


@telegram_router.get("/widget-config")
async def telegram_widget_config():
  bot_client = TelegramBotClient()
  bot_username = await bot_client.get_bot_username()
  return {
    "enabled": bool(bot_username),
    "bot_username": bot_username or "",
  }


@telegram_router.post("/login-widget", response_model=TokenResponse)
async def telegram_login_widget(
  data: TelegramWidgetAuthRequest,
  auth_service: AuthService = Depends(get_auth_service),
):
  bot_token = os.getenv("TELEGRAM_BOT_TOKEN", "")
  if not bot_token:
    raise HTTPException(
      status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
      detail="Telegram bot is not configured",
    )

  try:
    tg_user = validate_telegram_login_widget(data.model_dump(exclude_none=True), bot_token)
  except ValueError as exc:
    raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=str(exc))

  username = f"tg_{tg_user['id']}"
  existing_user = await auth_service.user_repo.get_by_username(username)
  if existing_user is None:
    random_password = secrets.token_urlsafe(32)
    user = await auth_service.register_user(username, random_password)
  else:
    user = existing_user

  token = auth_service.create_access_token(user.id, user.username)
  return TokenResponse(access_token=token)


@telegram_router.post("/export-csv")
async def export_csv_to_telegram(
  data: TelegramCsvExportRequest,
  user_id: int = Depends(get_current_user_id),
  db: AsyncSession = Depends(get_db),
):
  user_repo = PostgresUserRepository(db)
  user = await user_repo.get_by_id(user_id)
  if user is None:
    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")

  chat_id = extract_telegram_chat_id(user.username)
  if chat_id is None:
    raise HTTPException(
      status_code=status.HTTP_400_BAD_REQUEST,
      detail="Account is not linked to Telegram",
    )

  bot_client = TelegramBotClient()
  if not bot_client.is_configured:
    raise HTTPException(
      status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
      detail="Telegram bot is not configured",
    )

  safe_name = os.path.basename(data.filename) or "report.csv"
  ok = await bot_client.send_csv_document(
    chat_id=chat_id,
    filename=safe_name,
    csv_text=data.csv_content,
    caption="Time Tracker: выгрузка отчёта CSV",
  )
  if not ok:
    raise HTTPException(
      status_code=status.HTTP_502_BAD_GATEWAY,
      detail="Failed to send CSV document to Telegram",
    )

  return {"status": "sent"}


@telegram_router.post("/webhook")
async def telegram_webhook(
  update: Dict[str, Any],
  x_telegram_bot_api_secret_token: Optional[str] = Header(default=None),
  auth_service: AuthService = Depends(get_auth_service),
  timer_service: TimerService = Depends(get_timer_service),
  db: AsyncSession = Depends(get_db),
):
  expected_secret = os.getenv("TELEGRAM_WEBHOOK_SECRET", "").strip()
  if expected_secret:
    if not x_telegram_bot_api_secret_token or not hmac.compare_digest(
      x_telegram_bot_api_secret_token, expected_secret
    ):
      raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Invalid webhook secret token",
      )

  bot_client = TelegramBotClient()
  if not bot_client.is_configured:
    return {"ok": True}

  settings_repo = PostgresSettingsRepository(db)
  await handle_telegram_update(
    update=update,
    bot_client=bot_client,
    auth_service=auth_service,
    timer_service=timer_service,
    settings_repo=settings_repo,
  )
  return {"ok": True}