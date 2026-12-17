import asyncio
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from app.application.push_service import PushService
from app.infrastructure.database import Base, async_session_maker, engine
from app.infrastructure import models
from app.infrastructure.repositories import (
  PostgresPushSubscriptionRepository,
  PostgresSessionRepository,
  PostgresSettingsRepository,
)
from app.presentation.api.routers import auth_router, settings_router, timer_router
from app.presentation.api.push_router import push_router


async def _push_norm_worker():
  while True:
    try:
      async with async_session_maker() as db:
        session_repo = PostgresSessionRepository(db)
        settings_repo = PostgresSettingsRepository(db)
        subscription_repo = PostgresPushSubscriptionRepository(db)
        service = PushService(
          subscription_repo=subscription_repo,
          session_repo=session_repo,
          settings_repo=settings_repo,
        )
        user_ids = await session_repo.get_active_user_ids()
        await service.notify_completed_norms(
          user_ids=user_ids,
          session_repo=session_repo,
          settings_repo=settings_repo,
        )
    except Exception:
      pass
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

app.include_router(auth_router)
app.include_router(timer_router)
app.include_router(settings_router)
app.include_router(push_router)

app.mount("/static", StaticFiles(directory="app/presentation/web"), name="static")

@app.get("/sw.js")
async def serve_sw():
  return FileResponse("app/presentation/web/sw.js", media_type="application/javascript")

@app.get("/")
async def serve_web():
  return FileResponse("app/presentation/web/index.html")

@app.get("/health")
async def health_check():
  return {"status": "ok", "message": "Backend is running"}