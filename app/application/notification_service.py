from datetime import datetime, time, timezone
from typing import List, Optional, Sequence
from zoneinfo import ZoneInfo

from app.domain.entities import SessionType
from app.domain.repositories import (
  INotificationChannel,
  ISessionRepository,
  ISettingsRepository,
  IUserRepository,
)


class NormNotificationService:
  def __init__(self, channels: Optional[Sequence[INotificationChannel]] = None):
    self.channels: List[INotificationChannel] = list(channels or [])
    self._sent_norm_keys: set[str] = set()

  def subscribe_channel(self, channel: INotificationChannel) -> None:
    self.channels.append(channel)

  async def check_and_notify(
    self,
    user_repo: IUserRepository,
    session_repo: ISessionRepository,
    settings_repo: ISettingsRepository,
    user_ids: Optional[List[int]] = None,
  ) -> int:
    if not self.channels:
      return 0

    target_user_ids = user_ids if user_ids is not None else await session_repo.get_active_user_ids()
    if not target_user_ids:
      return 0

    now_utc = datetime.now(timezone.utc)
    sent_count = 0
    today_suffixes: set[str] = set()

    for uid in target_user_ids:
      active_sessions = await session_repo.get_active_sessions(uid)
      if not active_sessions:
        continue

      user = await user_repo.get_by_id(uid)
      if user is None:
        continue

      settings = await settings_repo.get_settings(uid)
      try:
        tz = ZoneInfo(settings.timezone or "UTC")
      except Exception:
        tz = ZoneInfo("UTC")

      local_now = now_utc.astimezone(tz)
      local_date_str = local_now.strftime("%Y-%m-%d")
      today_suffixes.add(f":{local_date_str}")

      dedup_key = f"{uid}:{local_date_str}"

      day_start_local = datetime.combine(local_now.date(), time.min, tzinfo=tz)
      day_start_utc = day_start_local.astimezone(timezone.utc)

      norms = await settings_repo.get_daily_norms(uid)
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
        self._sent_norm_keys.discard(dedup_key)
        continue

      sessions = await session_repo.get_user_sessions(uid)
      work_sec = 0
      break_sec = 0
      for sess in sessions:
        s_start = max(sess.start_time, day_start_utc)
        s_end = min(sess.end_time or now_utc, now_utc)
        if s_end > s_start:
          dur = int((s_end - s_start).total_seconds())
          if sess.session_type == SessionType.WORK:
            work_sec += dur
          else:
            break_sec += dur

      counted_break_sec = min(break_sec, break_min * 60)
      effective_total_sec = work_sec + counted_break_sec

      if effective_total_sec < total_norm_sec:
        self._sent_norm_keys.discard(dedup_key)
        continue

      if dedup_key in self._sent_norm_keys:
        continue

      delivered_for_user = 0
      for channel in self.channels:
        try:
          delivered_for_user += await channel.send_norm_completed(
            user=user,
            effective_seconds=effective_total_sec,
            norm_seconds=total_norm_sec,
            date_str=local_date_str,
          )
        except Exception:
          continue

      self._sent_norm_keys.add(dedup_key)
      sent_count += delivered_for_user

    if today_suffixes:
      self._sent_norm_keys = {
        k for k in self._sent_norm_keys if any(k.endswith(suf) for suf in today_suffixes)
      }

    return sent_count