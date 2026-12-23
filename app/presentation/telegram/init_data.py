import hashlib
import hmac
import json
import time
from typing import Any, Dict
from urllib.parse import parse_qsl


def validate_telegram_init_data(
  init_data: str,
  bot_token: str,
  max_age_seconds: int = 86400,
) -> Dict[str, Any]:
  if not init_data or not bot_token:
    raise ValueError("Missing initData or bot token")

  parsed_pairs = dict(parse_qsl(init_data, keep_blank_values=True))
  received_hash = parsed_pairs.pop("hash", None)
  if not received_hash:
    raise ValueError("Missing hash in initData")

  auth_date_str = parsed_pairs.get("auth_date")
  if not auth_date_str or not auth_date_str.isdigit():
    raise ValueError("Invalid auth_date in initData")

  if max_age_seconds > 0 and (time.time() - int(auth_date_str)) > max_age_seconds:
    raise ValueError("Telegram initData expired")

  data_check_string = "\n".join(
    f"{key}={value}" for key, value in sorted(parsed_pairs.items())
  )
  secret_key = hmac.new(
    b"WebAppData", bot_token.encode("utf-8"), hashlib.sha256
  ).digest()
  calculated_hash = hmac.new(
    secret_key, data_check_string.encode("utf-8"), hashlib.sha256
  ).hexdigest()

  if not hmac.compare_digest(calculated_hash, received_hash):
    raise ValueError("Invalid Telegram initData signature")

  user_raw = parsed_pairs.get("user")
  if not user_raw:
    raise ValueError("Missing user object in initData")

  user_data = json.loads(user_raw)
  if not isinstance(user_data, dict) or "id" not in user_data:
    raise ValueError("Invalid user payload in initData")

  return user_data


def validate_telegram_login_widget(
  auth_data: Dict[str, Any],
  bot_token: str,
  max_age_seconds: int = 86400,
) -> Dict[str, Any]:
  if not auth_data or not bot_token:
    raise ValueError("Missing auth data or bot token")

  payload = {k: v for k, v in auth_data.items() if v is not None}
  received_hash = str(payload.pop("hash", "")).strip()
  if not received_hash:
    raise ValueError("Missing hash in Telegram auth data")

  auth_date_raw = str(payload.get("auth_date", "")).strip()
  if not auth_date_raw.isdigit():
    raise ValueError("Invalid auth_date in Telegram auth data")

  if max_age_seconds > 0 and (time.time() - int(auth_date_raw)) > max_age_seconds:
    raise ValueError("Telegram auth data expired")

  if "id" not in payload:
    raise ValueError("Missing user id in Telegram auth data")

  data_check_string = "\n".join(
    f"{key}={payload[key]}" for key in sorted(payload.keys())
  )
  secret_key = hashlib.sha256(bot_token.encode("utf-8")).digest()
  calculated_hash = hmac.new(
    secret_key, data_check_string.encode("utf-8"), hashlib.sha256
  ).hexdigest()

  if not hmac.compare_digest(calculated_hash, received_hash):
    raise ValueError("Invalid Telegram login widget signature")

  return payload