import asyncio
import json
import os
from datetime import datetime, time, timezone
from typing import Any, Dict, List, Optional
from zoneinfo import ZoneInfo

from pywebpush import WebPushException, webpush

from app.domain.entities import PushSubscription, SessionType
from app.domain.repositories import (
  IPushSubscriptionRepository,
  ISessionRepository,
  ISettingsRepository,
)


class PushService:
  def __init__(
    self,
    subscription_repo: IPushSubscriptionRepository,
    session_repo: Optional[ISessionRepository] = None,
    settings_repo: Optional[ISettingsRepository] = None,
  ):
    self.subscription_repo = subscription_repo
    self.session_repo = session_repo
    self.settings_repo = settings_repo
    self.vapid_public_key = os.getenv("VAPID_PUBLIC_KEY", "")
    self.vapid_private_key = os.getenv("VAPID_PRIVATE_KEY", "")
    self.vapid_subject = os.getenv("VAPID_SUBJECT", "")
    self._sent_norm_keys: set[str] = set()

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
    user_agent: Optional[str] = None,
  ) -> PushSubscription:
    sub = PushSubscription(
      id=None,
      user_id=user_id,
      endpoint=endpoint,
      p256dh=p256dh,
      auth=auth,
      user_agent=user_agent,
    )
    return await self.subscription_repo.upsert(sub)

  async def unsubscribe(self, user_id: int, endpoint: str) -> None:
    await self.subscription_repo.delete_by_endpoint(user_id, endpoint)

  def _send_sync(self, sub: PushSubscription, payload_str: str) -> Optional[int]:
    subscription_info = {
      "endpoint": sub.endpoint,
      "keys": {
        "p256dh": sub.p256dh,
        "auth": sub.auth,
      },
    }
    vapid_claims = {"sub": self.vapid_subject}
    try:
      webpush(
        subscription_info=subscription_info,
        data=payload_str,
        vapid_private_key=self.vapid_private_key,
        vapid_claims=vapid_claims,
        ttl=3600,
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
    extra: Optional[Dict[str, Any]] = None,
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
      "tag": tag,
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

  @staticmethod
  def _format_hms(seconds: int) -> str:
    sec = max(0, int(seconds))
    h = sec // 3600
    m = (sec % 3600) // 60
    s = sec % 60
    return f"{h:02d}:{m:02d}:{s:02d}"

  async def notify_completed_norms(
    self,
    user_ids: Optional[List[int]] = None,
    session_repo: Optional[ISessionRepository] = None,
    settings_repo: Optional[ISettingsRepository] = None,
  ) -> int:
    s_repo = session_repo or self.session_repo
    st_repo = settings_repo or self.settings_repo
    if s_repo is None or st_repo is None:
      return 0

    target_user_ids = user_ids if user_ids is not None else await s_repo.get_active_user_ids()
    if not target_user_ids:
      return 0

    now_utc = datetime.now(timezone.utc)
    sent_count = 0
    today_suffixes: set[str] = set()

    for uid in target_user_ids:
      active_sessions = await s_repo.get_active_sessions(uid)
      if not active_sessions:
        continue

      settings = await st_repo.get_settings(uid)
      try:
        tz = ZoneInfo(settings.timezone or "UTC")
      except Exception:
        tz = ZoneInfo("UTC")

      local_now = now_utc.astimezone(tz)
      local_date_str = local_now.strftime("%Y-%m-%d")
      today_suffixes.add(f":{local_date_str}")

      dedup_key = f"{uid}:{local_date_str}"
      if dedup_key in self._sent_norm_keys:
        continue

      day_start_local = datetime.combine(local_now.date(), time.min, tzinfo=tz)
      day_start_utc = day_start_local.astimezone(timezone.utc)
      day_end_utc = now_utc

      norms = await st_repo.get_daily_norms(uid)
      norm = next((n for n in norms if n.date_str == local_date_str), None)
      if norm is not None:
        work_min, break_min = norm.work_minutes, norm.break_minutes
      else:
        weekend_days = {
          int(x) for x in (settings.weekend_days or "").split(",") if x.strip().isdigit()
        }
        if local_now.weekday() in weekend_days:
          work_min, break_min = 0, 0
        else:
          work_min, break_min = settings.default_work_minutes, settings.default_break_minutes

      total_norm_sec = (work_min + break_min) * 60
      if total_norm_sec <= 0:
        continue

      sessions = await s_repo.get_user_sessions(uid)
      work_sec = 0
      break_sec = 0
      for sess in sessions:
        s_start = max(sess.start_time, day_start_utc)
        s_end = min(sess.end_time or now_utc, day_end_utc)
        if s_end > s_start:
          dur = int((s_end - s_start).total_seconds())
          if sess.session_type == SessionType.WORK:
            work_sec += dur
          else:
            break_sec += dur

      counted_break_sec = min(break_sec, break_min * 60)
      effective_total_sec = work_sec + counted_break_sec

      if effective_total_sec >= total_norm_sec:
        delivered = await self.send_to_user(
          user_id=uid,
          title="Time Tracker: норма выполнена",
          body=f"Вы отработали {self._format_hms(effective_total_sec)}. Можно завершать рабочий день.",
          url="/",
          tag=f"daily-norm-{local_date_str}",
        )
        self._sent_norm_keys.add(dedup_key)
        sent_count += delivered

    if today_suffixes:
      self._sent_norm_keys = {
        k for k in self._sent_norm_keys if any(k.endswith(suf) for suf in today_suffixes)
      }

    return sent_count