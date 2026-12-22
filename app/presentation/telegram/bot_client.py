import asyncio
import json
import os
import urllib.request
import uuid
from typing import Optional


class TelegramBotClient:
  def __init__(self, bot_token: Optional[str] = None):
    self.bot_token = bot_token if bot_token is not None else os.getenv("TELEGRAM_BOT_TOKEN", "")

  @property
  def is_configured(self) -> bool:
    return bool(self.bot_token.strip())

  def _post_json_sync(self, method: str, payload: dict) -> dict:
    url = f"https://api.telegram.org/bot{self.bot_token}/{method}"
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
      url,
      data=data,
      headers={"Content-Type": "application/json"},
      method="POST",
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
      return json.loads(resp.read().decode("utf-8"))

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

  async def send_message(self, chat_id: int, text: str) -> bool:
    if not self.is_configured:
      return False
    res = await asyncio.to_thread(
      self._post_json_sync,
      "sendMessage",
      {"chat_id": chat_id, "text": text},
    )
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