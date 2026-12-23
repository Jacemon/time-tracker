import asyncio
import json
import os
import urllib.error
import urllib.request
import uuid
from typing import Any, Dict, Optional


_CACHED_BOT_USERNAMES: Dict[str, str] = {}

class TelegramBotClient:
  def __init__(self, bot_token: Optional[str] = None):
    self.bot_token = bot_token if bot_token is not None else os.getenv("TELEGRAM_BOT_TOKEN", "")

  @property
  def is_configured(self) -> bool:
    return bool(self.bot_token.strip())

  async def get_bot_username(self) -> Optional[str]:
    token = self.bot_token.strip()
    if not token:
      return None
    if token in _CACHED_BOT_USERNAMES:
      return _CACHED_BOT_USERNAMES[token]

    res = await asyncio.to_thread(self._post_json_sync, "getMe", {})
    if res.get("ok") and isinstance(res.get("result"), dict):
      username = str(res["result"].get("username") or "").strip()
      if username:
        _CACHED_BOT_USERNAMES[token] = username
        return username
    return None

  def _post_json_sync(self, method: str, payload: dict) -> dict:
    url = f"https://api.telegram.org/bot{self.bot_token}/{method}"
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
      url,
      data=data,
      headers={"Content-Type": "application/json"},
      method="POST",
    )
    try:
      with urllib.request.urlopen(req, timeout=15) as resp:
        return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
      raw = exc.read().decode("utf-8", errors="replace")
      try:
        return json.loads(raw)
      except Exception:
        return {"ok": False, "description": raw, "error_code": exc.code}

  def _post_document_sync(
    self,
    chat_id: int,
    filename: str,
    content_bytes: bytes,
    caption: Optional[str] = None,
  ) -> dict:
    boundary = f"----WebKitFormBoundary{uuid.uuid4().hex}"
    lines = [
      f"--{boundary}".encode(),
      b'Content-Disposition: form-data; name="chat_id"\r\n',
      str(chat_id).encode(),
    ]

    if caption:
      lines.extend([
        f"--{boundary}".encode(),
        b'Content-Disposition: form-data; name="caption"\r\n',
        caption.encode("utf-8"),
      ])

    lines.extend([
      f"--{boundary}".encode(),
      f'Content-Disposition: form-data; name="document"; filename="{filename}"'.encode("utf-8"),
      b"Content-Type: text/csv; charset=utf-8\r\n",
      content_bytes,
      f"--{boundary}--\r\n".encode(),
    ])

    body = b"\r\n".join(lines)
    url = f"https://api.telegram.org/bot{self.bot_token}/sendDocument"
    req = urllib.request.Request(
      url,
      data=body,
      headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
      method="POST",
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
      return json.loads(resp.read().decode("utf-8"))

  async def send_message(
    self,
    chat_id: int,
    text: str,
    reply_markup: Optional[Dict[str, Any]] = None,
    parse_mode: Optional[str] = None,
  ) -> bool:
    if not self.is_configured:
      return False
    payload: Dict[str, Any] = {"chat_id": chat_id, "text": text}
    if reply_markup is not None:
      payload["reply_markup"] = reply_markup
    if parse_mode:
      payload["parse_mode"] = parse_mode

    res = await asyncio.to_thread(self._post_json_sync, "sendMessage", payload)
    return bool(res.get("ok"))

  async def edit_or_send_message(
    self,
    chat_id: int,
    message_id: Optional[int],
    text: str,
    reply_markup: Optional[Dict[str, Any]] = None,
    parse_mode: Optional[str] = None,
  ) -> bool:
    if not self.is_configured:
      return False

    if message_id is not None:
      payload: Dict[str, Any] = {
        "chat_id": chat_id,
        "message_id": message_id,
        "text": text,
      }
      if reply_markup is not None:
        payload["reply_markup"] = reply_markup
      if parse_mode:
        payload["parse_mode"] = parse_mode

      res = await asyncio.to_thread(self._post_json_sync, "editMessageText", payload)
      if res.get("ok"):
        return True
      desc = str(res.get("description", "")).lower()
      if "message is not modified" in desc:
        return True

    return await self.send_message(
      chat_id=chat_id,
      text=text,
      reply_markup=reply_markup,
      parse_mode=parse_mode,
    )

  async def answer_callback_query(
    self,
    callback_query_id: str,
    text: Optional[str] = None,
  ) -> bool:
    if not self.is_configured or not callback_query_id:
      return False
    payload: Dict[str, Any] = {"callback_query_id": callback_query_id}
    if text:
      payload["text"] = text
    res = await asyncio.to_thread(self._post_json_sync, "answerCallbackQuery", payload)
    return bool(res.get("ok"))

  async def set_webhook(self, webhook_url: str, secret_token: Optional[str] = None) -> bool:
    if not self.is_configured or not webhook_url:
      return False
    payload: Dict[str, Any] = {
      "url": webhook_url,
      "allowed_updates": ["message", "callback_query"],
    }
    if secret_token:
      payload["secret_token"] = secret_token
    res = await asyncio.to_thread(self._post_json_sync, "setWebhook", payload)
    return bool(res.get("ok"))

  async def send_csv_document(
    self,
    chat_id: int,
    filename: str,
    csv_text: str,
    caption: Optional[str] = None,
  ) -> bool:
    if not self.is_configured:
      return False
    res = await asyncio.to_thread(
      self._post_document_sync,
      chat_id,
      filename,
      csv_text.encode("utf-8"),
      caption,
    )
    return bool(res.get("ok"))