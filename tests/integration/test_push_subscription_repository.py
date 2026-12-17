import pytest
from sqlalchemy.ext.asyncio import AsyncSession
from app.domain.entities import PushSubscription
from app.infrastructure.repositories import PostgresPushSubscriptionRepository


@pytest.mark.asyncio
async def test_push_subscription_upsert_and_delete(db_session: AsyncSession):
  repo = PostgresPushSubscriptionRepository(db_session)

  created = await repo.upsert(PushSubscription(
    id=None,
    user_id=1,
    endpoint="https://push.example.com/sub-1",
    p256dh="key_p256dh_1",
    auth="key_auth_1",
    user_agent="Browser A"
  ))
  assert created.id is not None

  # Upsert по тому же endpoint обновляет запись, не создавая дубль
  updated = await repo.upsert(PushSubscription(
    id=None,
    user_id=1,
    endpoint="https://push.example.com/sub-1",
    p256dh="key_p256dh_2",
    auth="key_auth_2",
    user_agent="Browser B"
  ))
  assert updated.id == created.id
  assert updated.p256dh == "key_p256dh_2"
  assert updated.auth == "key_auth_2"
  assert updated.user_agent == "Browser B"

  subs = await repo.get_by_user(1)
  assert len(subs) == 1

  await repo.delete_by_endpoint(1, "https://push.example.com/sub-1")
  assert await repo.get_by_user(1) == []