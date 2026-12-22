from typing import Optional

from app.domain.entities import User
from app.domain.repositories import INotificationChannel
from app.presentation.telegram.bot_client import TelegramBotClient


def extract_telegram_chat_id(username: str) -> Optional[int]:
  if not username or not username.startswith("tg_"):
    return None
  raw_id = username[3:]
  return int(raw_id) if raw_id.isdigit() else None


def _format_hms(seconds: int) -> str:
  sec = max(0, int(seconds))
  h = sec // 3600
  m = (sec % 3600) // 60
  s = sec % 60
  return f"{h:02d}:{m:02d}:{s:02d}"


class TelegramNotificationChannel(INotificationChannel):
  def __init__(self, bot_client: Optional[TelegramBotClient] = None):
    self.bot_client = bot_client or TelegramBotClient()

  async def send_norm_completed(
    self,
    user: User,
    effective_seconds: int,
    norm_seconds: int,
    date_str: str,
  ) -> int:
    chat_id = extract_telegram_chat_id(user.username)
    if chat_id is None or not self.bot_client.is_configured:
      return 0

    text = (
      f"Time Tracker: норма выполнена.\n"
      f"Вы отработали {_format_hms(effective_seconds)}. Можно завершать рабочий день."
    )
    delivered = await self.bot_client.send_message(chat_id=chat_id, text=text)
    return 1 if delivered else 0