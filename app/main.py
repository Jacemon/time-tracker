import asyncio
from contextlib import asynccontextmanager
from fastapi import FastAPI
from sqlalchemy import text

from app.application.notification_service import NormNotificationService
from app.infrastructure.database import Base, async_session_maker, engine
from app.infrastructure import models
from app.infrastructure.repositories import (
  PostgresSessionRepository,
  PostgresSettingsRepository,
  PostgresUserRepository,
)
from app.presentation.telegram.setup import setup_telegram, start_telegram_webhook
from app.presentation.web.setup import setup_web

notification_service = NormNotificationService()


async def _push_norm_worker():
  import logging
  logger = logging.getLogger("uvicorn.error")
  while True:
    try:
      async with async_session_maker() as db:
        user_repo = PostgresUserRepository(db)
        session_repo = PostgresSessionRepository(db)
        settings_repo = PostgresSettingsRepository(db)
        sent = await notification_service.check_and_notify(
          user_repo=user_repo,
          session_repo=session_repo,
          settings_repo=settings_repo,
        )
        if sent:
          logger.info("Norm completion notifications sent: %s", sent)
    except Exception as exc:
      logger.exception("Norm notification worker failed: %s", exc)
    await asyncio.sleep(60)


@asynccontextmanager
async def lifespan(app: FastAPI):
  async with engine.begin() as conn:
    await conn.run_sync(Base.metadata.create_all)
    if engine.dialect.name == "postgresql":
      await conn.execute(text(
        "ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS timezone VARCHAR(50) NOT NULL DEFAULT 'UTC'"
      ))
      await conn.execute(text(
        "ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS timezone_auto BOOLEAN NOT NULL DEFAULT TRUE"
      ))

  await start_telegram_webhook()
  worker_task = asyncio.create_task(_push_norm_worker())
  try:
    yield
  finally:
    worker_task.cancel()
    try:
      await worker_task
    except asyncio.CancelledError:
      pass


app = FastAPI(title="Time Tracker API", lifespan=lifespan)

setup_web(app, notification_service)
setup_telegram(app, notification_service)


@app.get("/health")
async def health_check():
  return {"status": "ok", "message": "Backend is running"}