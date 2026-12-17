import asyncio
import json
import os
from typing import Any, Dict, List, Optional
from pywebpush import WebPushException, webpush
from app.domain.entities import PushSubscription
from app.domain.repositories import IPushSubscriptionRepository

class PushService:
  def __init__(self, subscription_repo: IPushSubscriptionRepository):
    self.subscription_repo = subscription_repo
    self.vapid_public_key = os.getenv("VAPID_PUBLIC_KEY", "")
    self.vapid_private_key = os.getenv("VAPID_PRIVATE_KEY", "")
    self.vapid_subject = os.getenv("VAPID_SUBJECT", "")

  def get_public_key(self) -> str:
    if not self.vapid_public_key:
      raise RuntimeError("VAPID_PUBLIC_KEY is not configured")
    return self.vapid_public_key

  async def subscribe(
    self,
    user_id: int,
    endpoint: str,
    p256dh: str,
    auth: str,
    user_agent: Optional[str] = None
  ) -> PushSubscription:
    sub = PushSubscription(
      id=None,
      user_id=user_id,
      endpoint=endpoint,
      p256dh=p256dh,
      auth=auth,
      user_agent=user_agent
    )
    return await self.subscription_repo.upsert(sub)

  async def unsubscribe(self, user_id: int, endpoint: str) -> None:
    await self.subscription_repo.delete_by_endpoint(user_id, endpoint)

  def _send_sync(self, sub: PushSubscription, payload_str: str) -> Optional[int]:
    subscription_info = {
      "endpoint": sub.endpoint,
      "keys": {
        "p256dh": sub.p256dh,
        "auth": sub.auth
      }
    }
    vapid_claims = {"sub": self.vapid_subject}
    try:
      webpush(
        subscription_info=subscription_info,
        data=payload_str,
        vapid_private_key=self.vapid_private_key,
        vapid_claims=vapid_claims,
        ttl=3600
      )
      return None
    except WebPushException as exc:
      status_code = exc.response.status_code if exc.response is not None else None
      if status_code in (404, 410):
        return status_code
      raise

  async def send_to_user(
    self,
    user_id: int,
    title: str,
    body: str,
    url: str = "/",
    tag: str = "time-tracker",
    extra: Optional[Dict[str, Any]] = None
  ) -> int:
    if not self.vapid_private_key or not self.vapid_subject:
      raise RuntimeError("VAPID_PRIVATE_KEY or VAPID_SUBJECT is not configured")

    subscriptions: List[PushSubscription] = await self.subscription_repo.get_by_user(user_id)
    if not subscriptions:
      return 0

    payload: Dict[str, Any] = {
      "title": title,
      "body": body,
      "url": url,
      "tag": tag
    }
    if extra:
      payload.update(extra)
    payload_str = json.dumps(payload, ensure_ascii=False)

    delivered = 0
    for sub in subscriptions:
      try:
        stale_status = await asyncio.to_thread(self._send_sync, sub, payload_str)
        if stale_status in (404, 410) and sub.id is not None:
          await self.subscription_repo.delete_by_id(sub.id)
        else:
          delivered += 1
      except WebPushException:
        continue
    return delivered