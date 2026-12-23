from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.application.notification_service import NormNotificationService
from app.presentation.api.push_router import push_router
from app.presentation.api.routers import auth_router, settings_router, timer_router
from app.presentation.api.webpush_channel import WebPushNotificationChannel

NO_CACHE_HEADERS = {"Cache-Control": "no-cache, no-store, must-revalidate"}

def setup_web(app: FastAPI, notification_service: NormNotificationService) -> None:
  app.include_router(auth_router)
  app.include_router(timer_router)
  app.include_router(settings_router)
  app.include_router(push_router)

  notification_service.subscribe_channel(WebPushNotificationChannel())

  app.mount("/static", StaticFiles(directory="app/presentation/web"), name="static")

  @app.get("/sw.js")
  async def serve_sw():
    return FileResponse(
      "app/presentation/web/sw.js",
      media_type="application/javascript",
      headers=NO_CACHE_HEADERS,
    )

  @app.get("/")
  async def serve_web():
    return FileResponse(
      "app/presentation/web/index.html",
      headers=NO_CACHE_HEADERS,
    )