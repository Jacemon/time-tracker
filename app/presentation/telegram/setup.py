from fastapi import FastAPI

from app.application.notification_service import NormNotificationService
from app.presentation.telegram.router import telegram_router
from app.presentation.telegram.telegram_channel import TelegramNotificationChannel

def setup_telegram(app: FastAPI, notification_service: NormNotificationService) -> None:
  app.include_router(telegram_router)
  notification_service.subscribe_channel(TelegramNotificationChannel())