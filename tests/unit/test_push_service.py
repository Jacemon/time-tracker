from datetime import datetime, timezone
from types import SimpleNamespace
import pytest
from pywebpush import WebPushException
import app.application.push_service as push_service_module
from app.application.push_service import PushService
from app.domain.entities import DailyNorm, PushSubscription, SessionType, TimeSession, UserSettings
from tests.fakes import FakePushSubscriptionRepository, FakeSessionRepository, FakeSettingsRepository


class FixedPushDateTime(datetime):
  current_now = datetime(2026, 11, 27, 15, 0, 0, tzinfo=timezone.utc)

  @classmethod
  def now(cls, tz=None):
    base = cls.current_now
    if tz is not None:
      return base.astimezone(tz)
    return base


def _set_now(monkeypatch, dt: datetime) -> None:
  FixedPushDateTime.current_now = dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
  monkeypatch.setattr(push_service_module, "datetime", FixedPushDateTime)


def _set_vapid(monkeypatch) -> None:
  monkeypatch.setenv("VAPID_PUBLIC_KEY", "test_public_key")
  monkeypatch.setenv("VAPID_PRIVATE_KEY", "test_private_key")
  monkeypatch.setenv("VAPID_SUBJECT", "mailto:test@example.com")


@pytest.mark.asyncio
async def test_subscribe_unsubscribe_and_vapid_key(monkeypatch):
  _set_vapid(monkeypatch)
  repo = FakePushSubscriptionRepository()
  service = PushService(repo)

  assert service.get_public_key() == "test_public_key"

  sub = await service.subscribe(
    user_id=1,
    endpoint="https://push.example.com/1",
    p256dh="p256dh_1",
    auth="auth_1",
    user_agent="pytest"
  )
  assert sub.id is not None
  assert len(await repo.get_by_user(1)) == 1

  await service.unsubscribe(1, "https://push.example.com/1")
  assert len(await repo.get_by_user(1)) == 0


def test_get_public_key_raises_when_missing(monkeypatch):
  monkeypatch.delenv("VAPID_PUBLIC_KEY", raising=False)
  service = PushService(FakePushSubscriptionRepository())
  with pytest.raises(RuntimeError):
    service.get_public_key()


@pytest.mark.asyncio
async def test_send_to_user_deletes_stale_410_and_keeps_valid(monkeypatch):
  _set_vapid(monkeypatch)
  repo = FakePushSubscriptionRepository([
    PushSubscription(id=1, user_id=1, endpoint="https://push.example.com/gone", p256dh="k1", auth="a1"),
    PushSubscription(id=2, user_id=1, endpoint="https://push.example.com/ok", p256dh="k2", auth="a2"),
  ])
  sent_endpoints = []

  def fake_webpush(subscription_info, data, vapid_private_key, vapid_claims, ttl=3600):
    ep = subscription_info["endpoint"]
    if ep.endswith("/gone"):
      raise WebPushException("Gone", response=SimpleNamespace(status_code=410))
    sent_endpoints.append(ep)

  monkeypatch.setattr(push_service_module, "webpush", fake_webpush)
  service = PushService(repo)

  delivered = await service.send_to_user(1, "Title", "Body")
  assert delivered == 1
  assert sent_endpoints == ["https://push.example.com/ok"]
  remaining = await repo.get_by_user(1)
  assert [s.id for s in remaining] == [2]


@pytest.mark.asyncio
async def test_notify_completed_norms_sends_once_per_day(monkeypatch):
  _set_vapid(monkeypatch)
  t0 = datetime(2026, 11, 27, 10, 0, 0, tzinfo=timezone.utc)
  t1 = datetime(2026, 11, 27, 11, 10, 0, tzinfo=timezone.utc)
  t2 = datetime(2026, 11, 27, 11, 20, 0, tzinfo=timezone.utc)

  sub_repo = FakePushSubscriptionRepository([
    PushSubscription(id=1, user_id=1, endpoint="https://push.example.com/u1", p256dh="k", auth="a")
  ])
  session_repo = FakeSessionRepository([
    TimeSession(id=1, user_id=1, session_type=SessionType.WORK, start_time=t0, end_time=None)
  ])
  settings_repo = FakeSettingsRepository(
    settings_by_user={1: UserSettings(user_id=1, timezone="UTC")},
    norms=[DailyNorm(id=1, user_id=1, date_str="2026-11-27", work_minutes=60, break_minutes=0)]
  )

  calls = []

  def fake_webpush(subscription_info, data, vapid_private_key, vapid_claims, ttl=3600):
    calls.append(data)

  monkeypatch.setattr(push_service_module, "webpush", fake_webpush)
  service = PushService(sub_repo, session_repo, settings_repo)

  # 10 минут из 60 — уведомления быть не должно
  _set_now(monkeypatch, t0.replace(minute=10))
  assert await service.notify_completed_norms() == 0
  assert len(calls) == 0

  # 70 минут (>= 60) — отправляется 1 уведомление
  _set_now(monkeypatch, t1)
  assert await service.notify_completed_norms() == 1
  assert len(calls) == 1

  # Повторная проверка в тот же день — дубля быть не должно
  _set_now(monkeypatch, t2)
  assert await service.notify_completed_norms() == 0
  assert len(calls) == 1

@pytest.mark.asyncio
async def test_notify_completed_norms_ignores_excess_break_time(monkeypatch):
  _set_vapid(monkeypatch)
  t_start = datetime(2026, 11, 27, 10, 0, 0, tzinfo=timezone.utc)
  t_break_end = datetime(2026, 11, 27, 10, 25, 0, tzinfo=timezone.utc)

  sub_repo = FakePushSubscriptionRepository([
    PushSubscription(id=1, user_id=1, endpoint="https://example.com", p256dh="k", auth="a")
  ])
  # Перерыв 25 мин при норме 20 мин + активная работа с 10:25
  session_repo = FakeSessionRepository([
    TimeSession(id=1, user_id=1, session_type=SessionType.BREAK, start_time=t_start, end_time=t_break_end),
    TimeSession(id=2, user_id=1, session_type=SessionType.WORK, start_time=t_break_end, end_time=None),
  ])
  settings_repo = FakeSettingsRepository(
    settings_by_user={1: UserSettings(user_id=1, timezone="UTC")},
    norms=[DailyNorm(id=1, user_id=1, date_str="2026-11-27", work_minutes=60, break_minutes=20)]
  )

  calls = []
  monkeypatch.setattr(push_service_module, "webpush", lambda *args, **kwargs: calls.append(args))
  service = PushService(sub_repo, session_repo, settings_repo)

  # В 11:20 суммарно прошло 80 минут (25 перерыв + 55 работа), но лишние 5 мин перерыва не засчитываются
  _set_now(monkeypatch, datetime(2026, 11, 27, 11, 20, 0, tzinfo=timezone.utc))
  assert await service.notify_completed_norms() == 0
  assert len(calls) == 0

  # В 11:25 работа достигла 60 минут (эффективно 60 + 20 = 80 мин) — уведомление уходит
  _set_now(monkeypatch, datetime(2026, 11, 27, 11, 25, 0, tzinfo=timezone.utc))
  assert await service.notify_completed_norms() == 1
  assert len(calls) == 1