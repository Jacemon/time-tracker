from fastapi import APIRouter, Depends, Header, HTTPException, Response, status
from app.application.push_service import PushService
from app.presentation.api.dependencies import get_current_user_id, get_push_service
from app.presentation.api.schemas import (
  PushSubscribeRequest,
  PushUnsubscribeRequest,
  VapidPublicKeyResponse,
)

push_router = APIRouter(prefix="/push", tags=["Push"])

@push_router.get("/vapid-public-key", response_model=VapidPublicKeyResponse)
async def get_vapid_public_key(push_service: PushService = Depends(get_push_service)):
  try:
    return VapidPublicKeyResponse(public_key=push_service.get_public_key())
  except RuntimeError as exc:
    raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc))

@push_router.post("/subscribe", status_code=status.HTTP_201_CREATED)
async def subscribe_push(
  data: PushSubscribeRequest,
  user_id: int = Depends(get_current_user_id),
  push_service: PushService = Depends(get_push_service),
  user_agent: str | None = Header(default=None, alias="User-Agent")
):
  await push_service.subscribe(
    user_id=user_id,
    endpoint=data.endpoint,
    p256dh=data.keys.p256dh,
    auth=data.keys.auth,
    user_agent=user_agent
  )
  return {"status": "subscribed"}

@push_router.post("/unsubscribe", status_code=status.HTTP_204_NO_CONTENT)
async def unsubscribe_push(
  data: PushUnsubscribeRequest,
  user_id: int = Depends(get_current_user_id),
  push_service: PushService = Depends(get_push_service)
):
  await push_service.unsubscribe(user_id=user_id, endpoint=data.endpoint)
  return Response(status_code=status.HTTP_204_NO_CONTENT)