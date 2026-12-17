from datetime import datetime
from typing import List, Optional
from pydantic import BaseModel, ConfigDict
from app.domain.entities import SessionType

class UserAuthRequest(BaseModel):
  username: str
  password: str

class TokenResponse(BaseModel):
  access_token: str
  token_type: str = "bearer"

class SessionResponse(BaseModel):
  model_config = ConfigDict(from_attributes=True)
  id: int
  session_type: SessionType
  start_time: datetime
  end_time: Optional[datetime] = None

class SessionCreateRequest(BaseModel):
  session_type: SessionType
  start_time: datetime
  end_time: datetime

class SessionUpdateRequest(BaseModel):
  session_type: Optional[SessionType] = None
  start_time: Optional[datetime] = None
  end_time: Optional[datetime] = None

class StatusResponse(BaseModel):
  active_session: Optional[SessionResponse] = None

class SummaryResponse(BaseModel):
  work_seconds: int
  break_seconds: int
  total_seconds: int
  day_start_time: Optional[datetime] = None

class SettingsResponse(BaseModel):
  default_work_minutes: int
  default_break_minutes: int
  weekend_days: List[int]
  timezone: str
  timezone_auto: bool

class SettingsUpdateRequest(BaseModel):
  default_work_minutes: int
  default_break_minutes: int
  weekend_days: List[int]
  timezone: Optional[str] = None
  timezone_auto: Optional[bool] = None

class DailyNormResponse(BaseModel):
  date_str: str
  work_minutes: int
  break_minutes: int

class DailyNormRequest(BaseModel):
  date_str: str
  work_minutes: int
  break_minutes: int

class VapidPublicKeyResponse(BaseModel):
  public_key: str

class PushKeysPayload(BaseModel):
  p256dh: str
  auth: str

class PushSubscribeRequest(BaseModel):
  endpoint: str
  keys: PushKeysPayload

class PushUnsubscribeRequest(BaseModel):
  endpoint: str