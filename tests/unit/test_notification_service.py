from datetime import datetime, timezone
from typing import List, Tuple
import pytest

import app.application.notification_service as notification_service_module
from app.application.notification_service import NormNotificationService
from app.domain.entities import DailyNorm, SessionType, TimeSession, User, UserSettings
from app.domain.repositories import INotificationChannel
from tests.fakes import FakeSessionRepository, FakeSettingsRepository, FakeUserRepository


class FixedNotifDateTime(datetime):
  current_now = datetime(2026, 11, 27, 15, 0, 0, tzinfo=timezone.utc)

  @classmethod
  def now(cls, tz=None):
    base = cls.current_now
    if tz is not None:
      return base.astimezone(tz)
    return base


def _set_now(monkeypatch, dt: datetime) -> None:
  FixedNotifDateTime.current_now = dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
  monkeypatch.setattr(notification_service_module, "datetime", FixedNotifDateTime)


class FakeNotificationChannel(INotificationChannel):
  def __init__(self, name: str):
    self.name = name
    self.sent: List[Tuple[int, int, int, str]] = []

  async def send_norm_completed(
    self,
    user: User,
    effective_seconds: int,
    norm_seconds: int,
    date_str: str,
  ) -> int:
    self.sent.append((user.id, effective_seconds, norm_seconds, date_str))
    return 1


@pytest.mark.asyncio
async def test_norm_notification_service_broadcasts_to_channels_once_per_day(monkeypatch):
  t0 = datetime(2026, 11, 27, 10, 0, 0, tzinfo=timezone.utc)
  user_repo = FakeUserRepository([User(id=1, username="alice", hashed_password="h")])
  session_repo = FakeSessionRepository([
    TimeSession(id=1, user_id=1, session_type=SessionType.WORK, start_time=t0, end_time=None)
  ])
  settings_repo = FakeSettingsRepository(
    settings_by_user={1: UserSettings(user_id=1, timezone="UTC")},
    norms=[DailyNorm(id=1, user_id=1, date_str="2026-11-27", work_minutes=60, break_minutes=0)],
  )

  ch_web = FakeNotificationChannel("webpush")
  ch_tg = FakeNotificationChannel("telegram")
  service = NormNotificationService(channels=[ch_web, ch_tg])

  _set_now(monkeypatch, datetime(2026, 11, 27, 10, 30, 0, tzinfo=timezone.utc))
  assert await service.check_and_notify(user_repo, session_repo, settings_repo) == 0
  assert len(ch_web.sent) == 0
  assert len(ch_tg.sent) == 0

  _set_now(monkeypatch, datetime(2026, 11, 27, 11, 5, 0, tzinfo=timezone.utc))
  assert await service.check_and_notify(user_repo, session_repo, settings_repo) == 2
  assert len(ch_web.sent) == 1
  assert len(ch_tg.sent) == 1
  assert ch_web.sent[0] == (1, 3900, 3600, "2026-11-27")

  _set_now(monkeypatch, datetime(2026, 11, 27, 11, 15, 0, tzinfo=timezone.utc))
  assert await service.check_and_notify(user_repo, session_repo, settings_repo) == 0
  assert len(ch_web.sent) == 1
  assert len(ch_tg.sent) == 1


@pytest.mark.asyncio
async def test_norm_notification_service_caps_excess_break(monkeypatch):
  t0 = datetime(2026, 11, 27, 10, 0, 0, tzinfo=timezone.utc)
  t_break_end = datetime(2026, 11, 27, 10, 25, 0, tzinfo=timezone.utc)

  user_repo = FakeUserRepository([User(id=1, username="tg_12345", hashed_password="h")])
  session_repo = FakeSessionRepository([
    TimeSession(id=1, user_id=1, session_type=SessionType.BREAK, start_time=t0, end_time=t_break_end),
    TimeSession(id=2, user_id=1, session_type=SessionType.WORK, start_time=t_break_end, end_time=None),
  ])
  settings_repo = FakeSettingsRepository(
    settings_by_user={1: UserSettings(user_id=1, timezone="UTC")},
    norms=[DailyNorm(id=1, user_id=1, date_str="2026-11-27", work_minutes=60, break_minutes=20)],
  )

  channel = FakeNotificationChannel("telegram")
  service = NormNotificationService(channels=[channel])

  _set_now(monkeypatch, datetime(2026, 11, 27, 11, 20, 0, tzinfo=timezone.utc))
  assert await service.check_and_notify(user_repo, session_repo, settings_repo) == 0

  _set_now(monkeypatch, datetime(2026, 11, 27, 11, 25, 0, tzinfo=timezone.utc))
  assert await service.check_and_notify(user_repo, session_repo, settings_repo) == 1
  assert channel.sent[0] == (1, 4800, 4800, "2026-11-27")