import { state, dom } from './state.js';
import { t, getLocale } from './i18n.js';

export const COMMON_TIMEZONES = [
  'UTC', 'Europe/Kaliningrad', 'Europe/Moscow', 'Europe/Samara',
  'Asia/Yekaterinburg', 'Asia/Omsk', 'Asia/Krasnoyarsk', 'Asia/Irkutsk',
  'Asia/Yakutsk', 'Asia/Vladivostok', 'Asia/Magadan', 'Asia/Kamchatka',
  'Europe/Kyiv', 'Europe/Minsk', 'Asia/Almaty', 'Asia/Tashkent',
  'Asia/Baku', 'Europe/London', 'Europe/Berlin', 'Europe/Paris',
  'Asia/Dubai', 'Asia/Shanghai', 'Asia/Tokyo', 'America/New_York',
  'America/Los_Angeles'
];

export function formatDuration(ms) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = String(Math.floor(totalSeconds / 3600)).padStart(2, '0');
  const minutes = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, '0');
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  return `${hours}:${minutes}:${seconds}`;
}

export function formatSignedDuration(ms) {
  const sign = ms >= 0 ? '+' : '-';
  return `${sign}${formatDuration(Math.abs(ms))}`;
}

export function formatShortHours(ms) {
  const hours = ms / 3600000;
  if (hours === 0) return `0${t('unitHourShort')}`;
  if (hours < 1) return `${Math.round(ms / 60000)}${t('unitMinShort')}`;
  return `${hours.toFixed(1)}${t('unitHourShort')}`;
}

export function minutesToTimeInput(mins) {
  const h = String(Math.floor(mins / 60)).padStart(2, '0');
  const m = String(mins % 60).padStart(2, '0');
  return `${h}:${m}`;
}

export function timeInputToMinutes(val) {
  const parts = val.split(':');
  return parseInt(parts.at(0), 10) * 60 + parseInt(parts.at(1), 10);
}

export function getDateKey(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getJsWeekdayAsPython(dateObj) {
  return (dateObj.getDay() + 6) % 7;
}

export function getNormForDate(dateObj) {
  const key = getDateKey(dateObj);
  if (state.dailyNormsMap.has(key)) {
    return state.dailyNormsMap.get(key);
  }
  const pyDay = getJsWeekdayAsPython(dateObj);
  if (state.userSettings.weekend_days.includes(pyDay)) {
    return { work_minutes: 0, break_minutes: 0 };
  }
  return {
    work_minutes: state.userSettings.default_work_minutes,
    break_minutes: state.userSettings.default_break_minutes
  };
}

export function toLocalInputString(isoString) {
  if (!isoString) return '';
  const date = new Date(isoString);
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 19);
}

export function formatDayHeader(dateObj) {
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (dateObj.toDateString() === today.toDateString()) return t('dayToday');
  if (dateObj.toDateString() === yesterday.toDateString()) return t('dayYesterday');
  return dateObj.toLocaleDateString(getLocale(), {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });
}

export function formatWeekRange(mondayDate, sundayInclusiveDate) {
  const opts = { day: 'numeric', month: 'short' };
  const startStr = mondayDate.toLocaleDateString(getLocale(), opts).replace('.', '');
  const endStr = sundayInclusiveDate.toLocaleDateString(getLocale(), opts).replace('.', '');
  return `${startStr} — ${endStr}`;
}

export function getBrowserTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch (err) {
    return 'UTC';
  }
}

function formatTimezoneLabel(tzName) {
  if (tzName === 'UTC') return 'UTC (UTC+00:00)';
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tzName,
      timeZoneName: 'shortOffset'
    }).formatToParts(new Date());
    const offsetPart = parts.find(p => p.type === 'timeZoneName')?.value || '';
    const normalized = offsetPart.replace('GMT', 'UTC');
    return normalized ? `${tzName} (${normalized})` : tzName;
  } catch (err) {
    return tzName;
  }
}

export function ensureTimezoneOption(tzValue) {
  if (!dom.setTimezoneInput || !tzValue) return;
  const exists = Array.from(dom.setTimezoneInput.options).some(opt => opt.value === tzValue);
  if (!exists) {
    const option = document.createElement('option');
    option.value = tzValue;
    option.textContent = formatTimezoneLabel(tzValue);
    dom.setTimezoneInput.appendChild(option);
  }
  dom.setTimezoneInput.value = tzValue;
}

export function populateTimezoneOptions() {
  if (!dom.setTimezoneInput) return;
  dom.setTimezoneInput.innerHTML = '';
  COMMON_TIMEZONES.forEach(name => {
    const option = document.createElement('option');
    option.value = name;
    option.textContent = formatTimezoneLabel(name);
    dom.setTimezoneInput.appendChild(option);
  });
}

export function renderTimelineTrack(trackEl, sessions, normSec, nowMs = Date.now()) {
  if (!trackEl) return;

  const sorted = [...sessions].sort(
    (a, b) => new Date(a.start_time).getTime() - new Date(b.start_time).getTime()
  );

  let totalSec = 0;
  const items = sorted.map(s => {
    const startMs = new Date(s.start_time).getTime();
    const endMs = s.end_time ? new Date(s.end_time).getTime() : nowMs;
    const sec = Math.max(0, (endMs - startMs) / 1000);
    totalSec += sec;
    return { type: s.session_type, sec };
  });

  const baseSec = normSec > 0 ? Math.max(normSec, totalSec) : Math.max(1, totalSec);

  trackEl.innerHTML = '';
  if (totalSec <= 0) return;

  const fragment = document.createDocumentFragment();
  items.forEach(item => {
    if (item.sec <= 0) return;
    const pct = (item.sec / baseSec) * 100;
    const bar = document.createElement('div');
    bar.className = item.type === 'WORK' ? 'progress-work' : 'progress-break';
    bar.style.width = `${pct.toFixed(2)}%`;
    bar.style.flexShrink = '0';
    fragment.appendChild(bar);
  });

  trackEl.appendChild(fragment);
}

export function calculateDayBalanceMs(workMs, breakMs, norm) {
  const workNormMs = norm.work_minutes * 60000;
  const breakNormMs = norm.break_minutes * 60000;
  const totalNormMs = workNormMs + breakNormMs;
  const countedBreakMs = Math.min(breakMs, breakNormMs);
  return (workMs + countedBreakMs) - totalNormMs;
}