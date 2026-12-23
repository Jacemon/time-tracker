import os
from fastapi import FastAPI

from app.application.notification_service import NormNotificationService
from app.presentation.telegram.bot_client import TelegramBotClient
from app.presentation.telegram.router import telegram_router
from app.presentation.telegram.telegram_channel import TelegramNotificationChannel


def setup_telegram(app: FastAPI, notification_service: NormNotificationService) -> None:
  app.include_router(telegram_router)
  notification_service.subscribe_channel(TelegramNotificationChannel())


async def start_telegram_webhook() -> None:
  bot_client = TelegramBotClient()
  base_url = os.getenv("PUBLIC_BASE_URL", "").strip().rstrip("/")
  if not bot_client.is_configured or not base_url:
    return

  secret_token = os.getenv("TELEGRAM_WEBHOOK_SECRET", "").strip() or None
  await bot_client.set_webhook(
    webhook_url=f"{base_url}/telegram/webhook",
    secret_token=secret_token,
  )