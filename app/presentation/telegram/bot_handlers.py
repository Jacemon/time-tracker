from collections import deque
from datetime import datetime, time, timedelta, timezone
import secrets
import time as py_time
from typing import Any, Dict, Optional
from zoneinfo import ZoneInfo

from app.application.auth_service import AuthService
from app.application.timer_service import TimerService
from app.domain.entities import SessionType, User
from app.domain.repositories import ISessionRepository, ISettingsRepository
from app.presentation.telegram.bot_client import TelegramBotClient

_PROCESSED_UPDATES: deque[int] = deque(maxlen=256)
_LAST_USER_ACTION_AT: Dict[int, float] = {}


def _format_hms(seconds: int) -> str:
  sec = max(0, int(seconds))
  h = sec // 3600
  m = (sec % 3600) // 60
  s = sec % 60
  return f"{h:02d}:{m:02d}:{s:02d}"


def build_control_keyboard(active_type: Optional[SessionType]) -> Dict[str, Any]:
  action_row = []
  if active_type != SessionType.WORK:
    action_row.append({"text": "▶️ Работа", "callback_data": "timer:work"})
  if active_type != SessionType.BREAK:
    action_row.append({"text": "☕ Перерыв", "callback_data": "timer:break"})
  if active_type is not None:
    action_row.append({"text": "⏹ Стоп", "callback_data": "timer:stop"})

  return {
    "inline_keyboard": [
      action_row,
      [{"text": "🔄 Обновить", "callback_data": "timer:status"}],
    ]
  }


async def render_dashboard_text(
  user_id: int,
  session_repo: ISessionRepository,
  settings_repo: ISettingsRepository,
) -> tuple[str, Optional[SessionType]]:
  now_utc = datetime.now(timezone.utc)
  settings = await settings_repo.get_settings(user_id)
  try:
    tz = ZoneInfo(settings.timezone or "UTC")
  except Exception:
    tz = ZoneInfo("UTC")

  local_now = now_utc.astimezone(tz)
  local_date_str = local_now.strftime("%Y-%m-%d")
  day_start_local = datetime.combine(local_now.date(), time.min, tzinfo=tz)
  day_start_utc = day_start_local.astimezone(timezone.utc)

  norms = await settings_repo.get_daily_norms(user_id)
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
  break_limit_sec = break_min * 60

  sessions = await session_repo.get_user_sessions(user_id)
  work_sec = 0
  break_sec = 0
  day_first_start: Optional[datetime] = None

  for sess in sessions:
    s_start = max(sess.start_time, day_start_utc)
    s_end = min(sess.end_time or now_utc, now_utc)
    if s_end > s_start:
      if day_first_start is None or s_start < day_first_start:
        day_first_start = s_start
      dur = int((s_end - s_start).total_seconds())
      if sess.session_type == SessionType.WORK:
        work_sec += dur
      else:
        break_sec += dur

  active_sessions = await session_repo.get_active_sessions(user_id)
  active_session = active_sessions[0] if active_sessions else None
  active_type = active_session.session_type if active_session else None

  if active_session is None:
    status_line = "⚪️ Не активно"
  elif active_session.session_type == SessionType.WORK:
    started_local = active_session.start_time.astimezone(tz).strftime("%H:%M")
    status_line = f"🟢 Работа (с {started_local})"
  else:
    started_local = active_session.start_time.astimezone(tz).strftime("%H:%M")
    status_line = f"🟡 Перерыв (с {started_local})"

  counted_break_sec = min(break_sec, break_limit_sec)
  effective_total_sec = work_sec + counted_break_sec
  excess_break_sec = max(0, break_sec - break_limit_sec)
  remaining_sec = max(0, total_norm_sec - effective_total_sec)

  if total_norm_sec == 0:
    leave_str = "выходной"
  elif remaining_sec == 0:
    leave_str = "норма выполнена ✅"
  else:
    base_dt = day_first_start or now_utc
    leave_local = (base_dt + timedelta(seconds=total_norm_sec + excess_break_sec)).astimezone(tz)
    leave_str = f"~{leave_local.strftime('%H:%M')}"

  lines = [
    "⏱ Time Tracker",
    f"Статус: {status_line}",
    "",
    f"• Работа: {_format_hms(work_sec)}",
    f"• Перерывы: {_format_hms(break_sec)}",
    f"• Осталось до нормы: {_format_hms(remaining_sec)}",
    f"• Уход: {leave_str}",
  ]
  return "\n".join(lines), active_type


async def _get_or_create_tg_user(tg_user_id: int, auth_service: AuthService) -> User:
  username = f"tg_{tg_user_id}"
  existing = await auth_service.user_repo.get_by_username(username)
  if existing is not None:
    return existing
  return await auth_service.register_user(username, secrets.token_urlsafe(32))


def _is_rate_limited(tg_user_id: int, min_interval_sec: float = 0.7) -> bool:
  now = py_time.monotonic()
  last = _LAST_USER_ACTION_AT.get(tg_user_id, 0.0)
  if (now - last) < min_interval_sec:
    return True
  _LAST_USER_ACTION_AT[tg_user_id] = now
  return False


async def handle_telegram_update(
  update: Dict[str, Any],
  bot_client: TelegramBotClient,
  auth_service: AuthService,
  timer_service: TimerService,
  settings_repo: ISettingsRepository,
) -> None:
  update_id = update.get("update_id")
  if isinstance(update_id, int):
    if update_id in _PROCESSED_UPDATES:
      return
    _PROCESSED_UPDATES.append(update_id)

  callback_query = update.get("callback_query")
  if isinstance(callback_query, dict):
    cb_id = str(callback_query.get("id", ""))
    from_user = callback_query.get("from") or {}
    message = callback_query.get("message") or {}
    chat = message.get("chat") or {}

    if chat.get("type") != "private" or not isinstance(from_user.get("id"), int):
      await bot_client.answer_callback_query(cb_id)
      return

    tg_user_id = from_user["id"]
    if _is_rate_limited(tg_user_id):
      await bot_client.answer_callback_query(cb_id, "Подождите секунду...")
      return

    data = str(callback_query.get("data", ""))
    if not data.startswith("timer:"):
      await bot_client.answer_callback_query(cb_id)
      return

    action = data.split(":", 1)[1]
    user = await _get_or_create_tg_user(tg_user_id, auth_service)
    toast = "Обновлено"

    try:
      if action == "work":
        await timer_service.start_session(user.id, SessionType.WORK)
        toast = "▶️ Работа запущена"
      elif action == "break":
        await timer_service.start_session(user.id, SessionType.BREAK)
        toast = "☕ Перерыв запущен"
      elif action == "stop":
        await timer_service.stop_timer(user.id)
        toast = "⏹ Таймер остановлен"
    except ValueError as exc:
      toast = str(exc)

    await bot_client.answer_callback_query(cb_id, toast)
    text, active_type = await render_dashboard_text(
      user.id, timer_service.session_repo, settings_repo
    )
    await bot_client.edit_or_send_message(
      chat_id=chat["id"],
      message_id=message.get("message_id"),
      text=text,
      reply_markup=build_control_keyboard(active_type),
    )
    return

  message = update.get("message")
  if not isinstance(message, dict):
    return

  chat = message.get("chat") or {}
  from_user = message.get("from") or {}
  if chat.get("type") != "private" or not isinstance(from_user.get("id"), int):
    return

  raw_text = str(message.get("text") or "").strip()
  if not raw_text.startswith("/"):
    return

  command = raw_text.split()[0].split("@")[0].lower()
  if command not in {"/start", "/status", "/work", "/break", "/stop"}:
    return

  tg_user_id = from_user["id"]
  if _is_rate_limited(tg_user_id):
    return

  user = await _get_or_create_tg_user(tg_user_id, auth_service)
  try:
    if command == "/work":
      await timer_service.start_session(user.id, SessionType.WORK)
    elif command == "/break":
      await timer_service.start_session(user.id, SessionType.BREAK)
    elif command == "/stop":
      await timer_service.stop_timer(user.id)
  except ValueError:
    pass

  text, active_type = await render_dashboard_text(
    user.id, timer_service.session_repo, settings_repo
  )
  await bot_client.send_message(
    chat_id=chat["id"],
    text=text,
    reply_markup=build_control_keyboard(active_type),
  )