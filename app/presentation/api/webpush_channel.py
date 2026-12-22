from app.application.push_service import PushService
from app.domain.entities import User
from app.domain.repositories import INotificationChannel
from app.infrastructure.database import async_session_maker
from app.infrastructure.repositories import PostgresPushSubscriptionRepository


def _format_hms(seconds: int) -> str:
  sec = max(0, int(seconds))
  h = sec // 3600
  m = (sec % 3600) // 60
  s = sec % 60
  return f"{h:02d}:{m:02d}:{s:02d}"


class WebPushNotificationChannel(INotificationChannel):
  async def send_norm_completed(
    self,
    user: User,
    effective_seconds: int,
    norm_seconds: int,
    date_str: str,
  ) -> int:
    if user.id is None:
      return 0
    async with async_session_maker() as db:
      sub_repo = PostgresPushSubscriptionRepository(db)
      push_service = PushService(subscription_repo=sub_repo)
      return await push_service.send_to_user(
        user_id=user.id,
        title="Time Tracker: норма выполнена",
        body=f"Вы отработали {_format_hms(effective_seconds)}. Можно завершать рабочий день.",
        url="/",
        tag=f"daily-norm-{date_str}",
      )