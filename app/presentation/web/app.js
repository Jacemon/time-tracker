let token = localStorage.getItem('token');
let timerInterval = null;
let syncInterval = null;
let activeStartTime = null;
let activeType = null;
let baseWorkSeconds = 0;
let baseBreakSeconds = 0;
let todayStartTime = null;
let editingSessionId = null;
let editingNormDateStr = null;
let cachedSessions = [];
let isTimerActionInFlight = false;
let weekOffset = 0;

const HISTORY_DAYS_PAGE_SIZE = 7;
let visibleDaysLimit = HISTORY_DAYS_PAGE_SIZE;
let historyObserver = null;

let liveSessionDurationEl = null;
let liveDayHeaderStatsEl = null;
let liveDayWorkBarEl = null;
let liveDayBreakBarEl = null;

let userSettings = {
  default_work_minutes: 480,
  default_break_minutes: 40,
  weekend_days: [5, 6],
  timezone: 'UTC',
  timezone_auto: true
};
let dailyNormsMap = new Map();

const authSection = document.getElementById('auth-section');
const appSection = document.getElementById('app-section');
const authError = document.getElementById('auth-error');
const timerDisplay = document.getElementById('timer-display');
const statusBadge = document.getElementById('status-badge');
const workBtn = document.getElementById('work-btn');
const breakBtn = document.getElementById('break-btn');
const stopBtn = document.getElementById('stop-btn');
const historyContainer = document.getElementById('history-container');
const historySentinel = document.getElementById('history-sentinel');
const loadMoreHistoryBtn = document.getElementById('load-more-history-btn');
const todayWorkDisplay = document.getElementById('today-work');
const todayBreakDisplay = document.getElementById('today-break');
const todayTotalDisplay = document.getElementById('today-total');
const todayRemainingDisplay = document.getElementById('today-remaining');
const estimatedLeaveDisplay = document.getElementById('estimated-leave-time');
const todayProgressText = document.getElementById('today-progress-text');
const todayBarWork = document.getElementById('today-bar-work');
const todayBarBreak = document.getElementById('today-bar-break');

const tabTimerBtn = document.getElementById('tab-timer-btn');
const tabStatsBtn = document.getElementById('tab-stats-btn');
const viewTimer = document.getElementById('view-timer');
const viewStats = document.getElementById('view-stats');
const weeklyChart = document.getElementById('weekly-chart');
const prevWeekBtn = document.getElementById('prev-week-btn');
const nextWeekBtn = document.getElementById('next-week-btn');
const weekRangeLabel = document.getElementById('week-range-label');

const editModal = document.getElementById('edit-modal');
const modalTitle = document.getElementById('modal-title');
const editTypeInput = document.getElementById('edit-type');
const editStartInput = document.getElementById('edit-start');
const editEndInput = document.getElementById('edit-end');
const editError = document.getElementById('edit-error');

const settingsModal = document.getElementById('settings-modal');
const setWorkTimeInput = document.getElementById('set-work-time');
const setBreakTimeInput = document.getElementById('set-break-time');
const setTimezoneInput = document.getElementById('set-timezone');
const setTimezoneAutoInput = document.getElementById('set-timezone-auto');
const settingsError = document.getElementById('settings-error');

const dayNormModal = document.getElementById('day-norm-modal');
const dayNormTitle = document.getElementById('day-norm-title');
const dayWorkTimeInput = document.getElementById('day-work-time');
const dayBreakTimeInput = document.getElementById('day-break-time');
const dayNormError = document.getElementById('day-norm-error');

async function apiRequest(url, method = 'GET', body = null, retries = 1) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  const options = { method, headers, cache: 'no-store' };
  if (body) {
    options.body = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(url, options);
  } catch (err) {
    if (retries > 0) {
      await new Promise(resolve => setTimeout(resolve, 500));
      return apiRequest(url, method, body, retries - 1);
    }
    throw new Error('Нет соединения с сервером. Проверьте интернет.');
  }

  if (res.status === 401) {
    logout();
    return null;
  }
  if (res.status === 204) {
    return null;
  }
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.detail || 'Ошибка запроса');
  }
  return data;
}

function formatDuration(ms) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = String(Math.floor(totalSeconds / 3600)).padStart(2, '0');
  const minutes = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, '0');
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  return `${hours}:${minutes}:${seconds}`;
}

function formatSignedDuration(ms) {
  const sign = ms >= 0 ? '+' : '-';
  return `${sign}${formatDuration(Math.abs(ms))}`;
}

function formatShortHours(ms) {
  const hours = ms / 3600000;
  if (hours === 0) return '0ч';
  if (hours < 1) return `${Math.round(ms / 60000)}м`;
  return `${hours.toFixed(1)}ч`;
}

function minutesToTimeInput(mins) {
  const h = String(Math.floor(mins / 60)).padStart(2, '0');
  const m = String(mins % 60).padStart(2, '0');
  return `${h}:${m}`;
}

function timeInputToMinutes(val) {
  const parts = val.split(':');
  return parseInt(parts.at(0), 10) * 60 + parseInt(parts.at(1), 10);
}

function getDateKey(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getJsWeekdayAsPython(dateObj) {
  return (dateObj.getDay() + 6) % 7;
}

function getNormForDate(dateObj) {
  const key = getDateKey(dateObj);
  if (dailyNormsMap.has(key)) {
    return dailyNormsMap.get(key);
  }
  const pyDay = getJsWeekdayAsPython(dateObj);
  if (userSettings.weekend_days.includes(pyDay)) {
    return { work_minutes: 0, break_minutes: 0 };
  }
  return {
    work_minutes: userSettings.default_work_minutes,
    break_minutes: userSettings.default_break_minutes
  };
}

function toLocalInputString(isoString) {
  if (!isoString) return '';
  const date = new Date(isoString);
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 19);
}

function parseJwt(token) {
  const parts = token.split('.');
  const base64Url = parts.at(1);
  const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
  return JSON.parse(atob(base64));
}

function requestNotificationPermissionIfNeeded() {
  if (typeof Notification === 'undefined') return;
  if (Notification.permission === 'granted') {
    subscribeToWebPush().catch(() => {});
    return;
  }
  if (Notification.permission === 'default') {
    Notification.requestPermission()
      .then((permission) => {
        if (permission === 'granted') {
          subscribeToWebPush().catch(() => {});
        }
      })
      .catch(() => {});
  }
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  return Uint8Array.from([...rawData].map(char => char.charCodeAt(0)));
}

async function subscribeToWebPush() {
  if (!token) return;
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;

  const keyData = await apiRequest('/push/vapid-public-key');
  if (!keyData || !keyData.public_key) return;

  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();

  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(keyData.public_key)
    });
  }

  const subJson = subscription.toJSON();
  if (!subJson.endpoint || !subJson.keys || !subJson.keys.p256dh || !subJson.keys.auth) return;

  await apiRequest('/push/subscribe', 'POST', {
    endpoint: subJson.endpoint,
    keys: {
      p256dh: subJson.keys.p256dh,
      auth: subJson.keys.auth
    }
  });
}

async function showNormCompletedNotification(totalSec) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  const title = 'Time Tracker: норма выполнена';
  const options = {
    body: `Вы отработали ${formatDuration(totalSec * 1000)}. Можно завершать рабочий день.`,
    icon: '/static/icon.svg',
    badge: '/static/icon.svg',
    tag: 'daily-norm-completed'
  };

  try {
    if ('serviceWorker' in navigator) {
      const registration = await navigator.serviceWorker.getRegistration();
      if (registration && typeof registration.showNotification === 'function') {
        await registration.showNotification(title, options);
        return;
      }
    }
  } catch (err) {
    // fallback на обычный Notification
  }

  try {
    new Notification(title, options);
  } catch (err) {
    // игнорируем, если среда запрещает прямой вызов Notification
  }
}

function handleNormNotificationState(todayDate, totalNormSec, remainingSec, currentTotalSec) {
  const storageKey = `norm_notified_${getDateKey(todayDate)}`;
  if (totalNormSec <= 0 || remainingSec > 0) {
    localStorage.removeItem(storageKey);
    return;
  }
  if (!activeType) {
    return;
  }
  if (localStorage.getItem(storageKey) === '1') {
    return;
  }
  localStorage.setItem(storageKey, '1');
  showNormCompletedNotification(currentTotalSec);
}

function renderSummary(elapsedSeconds = 0) {
  const currentWork = baseWorkSeconds + (activeType === 'WORK' ? elapsedSeconds : 0);
  const currentBreak = baseBreakSeconds + (activeType === 'BREAK' ? elapsedSeconds : 0);
  const currentTotal = currentWork + currentBreak;

  todayWorkDisplay.textContent = formatDuration(currentWork * 1000);
  todayBreakDisplay.textContent = formatDuration(currentBreak * 1000);
  todayTotalDisplay.textContent = formatDuration(currentTotal * 1000);

  const nowDate = new Date();
  const todayNorm = getNormForDate(nowDate);
  const workLimitSec = todayNorm.work_minutes * 60;
  const breakLimitSec = todayNorm.break_minutes * 60;
  const totalNormSec = workLimitSec + breakLimitSec;

  const remainingSec = Math.max(0, totalNormSec - currentTotal);
  todayRemainingDisplay.textContent = formatDuration(remainingSec * 1000);
  todayRemainingDisplay.classList.toggle('balance-pos', totalNormSec > 0 && remainingSec === 0);

  handleNormNotificationState(nowDate, totalNormSec, remainingSec, currentTotal);

  if (totalNormSec === 0) {
    estimatedLeaveDisplay.textContent = 'Выходной';
    estimatedLeaveDisplay.className = 'leave-value done';
  } else if (remainingSec === 0) {
    estimatedLeaveDisplay.textContent = 'Готово';
    estimatedLeaveDisplay.className = 'leave-value done';
  } else {
    const leaveBase = todayStartTime ? todayStartTime.getTime() : Date.now();
    const leaveDate = new Date(leaveBase + totalNormSec * 1000);
    estimatedLeaveDisplay.textContent = leaveDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    estimatedLeaveDisplay.className = 'leave-value';
  }

  const isWorkOver = workLimitSec > 0 && currentWork > workLimitSec;
  const isBreakOver = breakLimitSec > 0 && currentBreak > breakLimitSec;

  todayWorkDisplay.className = `work-text${isWorkOver ? ' overtime-text' : ''}`;
  todayBreakDisplay.className = `break-text${isBreakOver ? ' overtime-text' : ''}`;

  if (activeType === 'WORK' && isWorkOver) {
    timerDisplay.classList.add('overtime');
  } else if (activeType === 'BREAK' && isBreakOver) {
    timerDisplay.classList.add('overtime');
  } else {
    timerDisplay.classList.remove('overtime');
  }

  const baseSec = totalNormSec > 0 ? Math.max(totalNormSec, currentTotal) : Math.max(1, currentTotal);
  const workPct = currentTotal > 0 ? (currentWork / baseSec) * 100 : 0;
  const breakPct = currentTotal > 0 ? (currentBreak / baseSec) * 100 : 0;
  const totalPct = totalNormSec > 0 ? Math.round((currentTotal / totalNormSec) * 100) : (currentTotal > 0 ? 100 : 0);

  todayBarWork.style.width = `${workPct.toFixed(1)}%`;
  todayBarBreak.style.width = `${breakPct.toFixed(1)}%`;
  todayProgressText.textContent = `${totalPct}%`;

  if (liveDayHeaderStatsEl) {
    const balanceMs = (currentTotal - totalNormSec) * 1000;
    const balClass = balanceMs >= 0 ? 'balance-pos' : 'balance-neg';
    liveDayHeaderStatsEl.innerHTML = `
      <span class="work-text">Р: ${formatDuration(currentWork * 1000)}</span>
      <span class="break-text">П: ${formatDuration(currentBreak * 1000)}</span>
      <span class="total-text">Всего: ${formatDuration(currentTotal * 1000)}</span>
      <span class="${balClass}">${formatSignedDuration(balanceMs)}</span>
    `;
  }

  if (liveDayWorkBarEl && liveDayBreakBarEl) {
    liveDayWorkBarEl.style.width = `${workPct.toFixed(1)}%`;
    liveDayBreakBarEl.style.width = `${breakPct.toFixed(1)}%`;
  }
}

function updateTimerTick() {
  if (!activeStartTime) {
    timerDisplay.textContent = '00:00:00';
    timerDisplay.classList.remove('overtime');
    renderSummary(0);
    return;
  }
  const diff = Math.max(0, Date.now() - activeStartTime.getTime());
  timerDisplay.textContent = formatDuration(diff);
  if (liveSessionDurationEl) {
    liveSessionDurationEl.textContent = formatDuration(diff);
  }
  renderSummary(Math.floor(diff / 1000));
}

function applyActionButtonsState() {
  workBtn.disabled = false;
  breakBtn.disabled = false;
  stopBtn.disabled = false;
  workBtn.classList.remove('btn-expanded');
  breakBtn.classList.remove('btn-expanded');

  if (isTimerActionInFlight) {
    workBtn.disabled = true;
    breakBtn.disabled = true;
    stopBtn.disabled = true;
    return;
  }

  if (!activeType) {
    stopBtn.disabled = true;
    return;
  }

  if (activeType === 'WORK') {
    workBtn.disabled = true;
    breakBtn.classList.add('btn-expanded');
  } else if (activeType === 'BREAK') {
    breakBtn.disabled = true;
    workBtn.classList.add('btn-expanded');
  }
}

function setUIState(session) {
  clearInterval(timerInterval);

  if (!session) {
    activeStartTime = null;
    activeType = null;
    statusBadge.textContent = 'Не активно';
    statusBadge.className = 'badge idle';
    timerDisplay.textContent = '00:00:00';
    timerDisplay.classList.remove('overtime');
    applyActionButtonsState();
    renderSummary(0);
    return;
  }

  activeStartTime = new Date(session.start_time);
  activeType = session.session_type;
  statusBadge.textContent = session.session_type === 'WORK' ? 'Работа' : 'Перерыв';
  statusBadge.className = `badge ${session.session_type}`;
  applyActionButtonsState();

  updateTimerTick();
  timerInterval = setInterval(updateTimerTick, 1000);
}

function getBrowserTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch (err) {
    return 'UTC';
  }
}

const COMMON_TIMEZONES = [
  'UTC', 'Europe/Kaliningrad', 'Europe/Moscow', 'Europe/Samara',
  'Asia/Yekaterinburg', 'Asia/Omsk', 'Asia/Krasnoyarsk', 'Asia/Irkutsk',
  'Asia/Yakutsk', 'Asia/Vladivostok', 'Asia/Magadan', 'Asia/Kamchatka',
  'Europe/Kyiv', 'Europe/Minsk', 'Asia/Almaty', 'Asia/Tashkent', 'Asia/Baku',
  'Europe/London', 'Europe/Berlin', 'Europe/Paris', 'Asia/Dubai',
  'Asia/Shanghai', 'Asia/Tokyo', 'America/New_York', 'America/Los_Angeles'
];

function ensureTimezoneOption(tzValue) {
  if (!setTimezoneInput || !tzValue) return;
  const exists = Array.from(setTimezoneInput.options).some(opt => opt.value === tzValue);
  if (!exists) {
    const option = document.createElement('option');
    option.value = tzValue;
    option.textContent = tzValue;
    setTimezoneInput.appendChild(option);
  }
  setTimezoneInput.value = tzValue;
}

function populateTimezoneOptions() {
  if (!setTimezoneInput) return;
  let names = COMMON_TIMEZONES;
  try {
    if (typeof Intl.supportedValuesOf === 'function') {
      const supported = Intl.supportedValuesOf('timeZone');
      if (Array.isArray(supported) && supported.length > 0) {
        names = supported;
      }
    }
  } catch (err) {
    names = COMMON_TIMEZONES;
  }
  setTimezoneInput.innerHTML = '';
  names.forEach(name => {
    const option = document.createElement('option');
    option.value = name;
    option.textContent = name;
    setTimezoneInput.appendChild(option);
  });
}

async function loadSettingsData() {
  const [settings, norms] = await Promise.all([
    apiRequest('/settings'),
    apiRequest('/settings/daily-norms')
  ]);
  if (settings) {
    userSettings = settings;
    const browserTz = getBrowserTimezone();
    if (userSettings.timezone_auto && browserTz && browserTz !== userSettings.timezone) {
      try {
        const updated = await apiRequest('/settings', 'PUT', {
          default_work_minutes: userSettings.default_work_minutes,
          default_break_minutes: userSettings.default_break_minutes,
          weekend_days: userSettings.weekend_days,
          timezone: browserTz
        });
        if (updated) {
          userSettings = updated;
        }
      } catch (err) {
        // оставляем текущую таймзону, если синхронизация не удалась
      }
    }
  }
  dailyNormsMap.clear();
  if (norms) {
    norms.forEach(n => {
      dailyNormsMap.set(n.date_str, {
        work_minutes: n.work_minutes,
        break_minutes: n.break_minutes
      });
    });
  }
}

async function loadSummary() {
  const summary = await apiRequest('/timer/summary');
  if (!summary) return;
  const currentElapsed = activeStartTime ? Math.max(0, Math.floor((Date.now() - activeStartTime.getTime()) / 1000)) : 0;
  baseWorkSeconds = Math.max(0, summary.work_seconds - (activeType === 'WORK' ? currentElapsed : 0));
  baseBreakSeconds = Math.max(0, summary.break_seconds - (activeType === 'BREAK' ? currentElapsed : 0));
  todayStartTime = summary.day_start_time ? new Date(summary.day_start_time) : null;
  renderSummary(currentElapsed);
}

async function handleAuth(endpoint) {
  authError.textContent = '';
  const username = document.getElementById('username').value.trim();
  const password = document.getElementById('password').value.trim();
  if (!username || !password) {
    authError.textContent = 'Введите логин и пароль';
    return;
  }
  try {
    const data = await apiRequest(`/auth/${endpoint}`, 'POST', { username, password });
    if (data && data.access_token) {
      token = data.access_token;
      localStorage.setItem('token', token);
      initApp();
    }
  } catch (err) {
    authError.textContent = err.message;
  }
}

function logout() {
  token = null;
  localStorage.removeItem('token');
  clearInterval(timerInterval);
  clearInterval(syncInterval);
  authSection.classList.remove('hidden');
  appSection.classList.add('hidden');
}

function openSettingsModal() {
  settingsError.textContent = '';
  setWorkTimeInput.value = minutesToTimeInput(userSettings.default_work_minutes);
  setBreakTimeInput.value = minutesToTimeInput(userSettings.default_break_minutes);
  const checkboxes = document.querySelectorAll('#set-weekends input[type="checkbox"]');
  checkboxes.forEach(cb => {
    cb.checked = userSettings.weekend_days.includes(parseInt(cb.value, 10));
  });
  setTimezoneAutoInput.checked = userSettings.timezone_auto;
  const targetTz = userSettings.timezone_auto ? getBrowserTimezone() : userSettings.timezone;
  ensureTimezoneOption(targetTz);
  setTimezoneInput.disabled = userSettings.timezone_auto;
  settingsModal.classList.remove('hidden');
}

function openDayNormModal(dateObj) {
  editingNormDateStr = getDateKey(dateObj);
  dayNormError.textContent = '';
  dayNormTitle.textContent = `Норма на ${formatDayHeader(dateObj)}`;
  const norm = getNormForDate(dateObj);
  dayWorkTimeInput.value = minutesToTimeInput(norm.work_minutes);
  dayBreakTimeInput.value = minutesToTimeInput(norm.break_minutes);
  dayNormModal.classList.remove('hidden');
}

function openAddModal() {
  editingSessionId = null;
  modalTitle.textContent = 'Добавить запись';
  editError.textContent = '';
  editTypeInput.value = 'WORK';
  const now = new Date();
  const hourAgo = new Date(now.getTime() - 3600000);
  editStartInput.value = toLocalInputString(hourAgo.toISOString());
  editEndInput.value = toLocalInputString(now.toISOString());
  editEndInput.disabled = false;
  editModal.classList.remove('hidden');
}

function openEditModal(session) {
  editingSessionId = session.id;
  modalTitle.textContent = 'Редактировать запись';
  editError.textContent = '';
  editTypeInput.value = session.session_type;
  editStartInput.value = toLocalInputString(session.start_time);
  editEndInput.value = session.end_time ? toLocalInputString(session.end_time) : '';
  editEndInput.disabled = !session.end_time;
  editModal.classList.remove('hidden');
}

async function deleteSession(sessionId) {
  if (!confirm('Удалить эту запись?')) return;
  await apiRequest(`/timer/sessions/${sessionId}`, 'DELETE');
  await refreshAll();
}

function formatDayHeader(dateObj) {
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (dateObj.toDateString() === today.toDateString()) return 'Сегодня';
  if (dateObj.toDateString() === yesterday.toDateString()) return 'Вчера';
  return dateObj.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
}

function formatWeekRange(mondayDate, sundayInclusiveDate, offset) {
  const opts = { day: 'numeric', month: 'short' };
  const startStr = mondayDate.toLocaleDateString('ru-RU', opts).replace('.', '');
  const endStr = sundayInclusiveDate.toLocaleDateString('ru-RU', opts).replace('.', '');
  const prefix = offset === 0 ? 'Текущая неделя: ' : '';
  return `${prefix}${startStr} — ${endStr}`;
}

function renderStats(sessions) {
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const pyWeekday = getJsWeekdayAsPython(todayStart);

  const currentMondayStart = new Date(todayStart);
  currentMondayStart.setDate(todayStart.getDate() - pyWeekday);

  if (weekOffset > 0) {
    weekOffset = 0;
  }

  const mondayStart = new Date(currentMondayStart);
  mondayStart.setDate(currentMondayStart.getDate() + weekOffset * 7);

  const sundayEnd = new Date(mondayStart);
  sundayEnd.setDate(mondayStart.getDate() + 7);

  const sundayInclusive = new Date(mondayStart);
  sundayInclusive.setDate(mondayStart.getDate() + 6);

  if (weekRangeLabel) {
    weekRangeLabel.textContent = formatWeekRange(mondayStart, sundayInclusive, weekOffset);
  }
  if (nextWeekBtn) {
    nextWeekBtn.disabled = weekOffset >= 0;
  }

  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const nextMonthStart = new Date(now.getFullYear(), now.getMonth() + 1, 1);

  const daysMap = new Map();
  const dayNames = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

  for (let i = 0; i < 7; i++) {
    const d = new Date(mondayStart);
    d.setDate(mondayStart.getDate() + i);
    const inCurrentMonth = d >= monthStart && d < nextMonthStart;
    daysMap.set(getDateKey(d), {
      date: d,
      label: dayNames.at(i),
      inCurrentMonth,
      workMs: 0,
      breakMs: 0
    });
  }

  let weekWorkMs = 0;
  let weekBreakMs = 0;
  let monthWorkMs = 0;
  let monthBreakMs = 0;
  const monthActiveDaysMap = new Map();

  sessions.forEach(s => {
    const start = new Date(s.start_time);
    const end = s.end_time ? new Date(s.end_time) : now;
    const diff = Math.max(0, end - start);
    const key = getDateKey(start);

    if (daysMap.has(key)) {
      const dayItem = daysMap.get(key);
      if (s.session_type === 'WORK') {
        dayItem.workMs += diff;
      } else {
        dayItem.breakMs += diff;
      }
    }

    if (start >= mondayStart && start < sundayEnd && start >= monthStart && start < nextMonthStart) {
      if (s.session_type === 'WORK') {
        weekWorkMs += diff;
      } else {
        weekBreakMs += diff;
      }
    }

    if (start >= monthStart && start < nextMonthStart) {
      if (!monthActiveDaysMap.has(key)) {
        monthActiveDaysMap.set(key, {
          date: new Date(start.getFullYear(), start.getMonth(), start.getDate()),
          totalMs: 0
        });
      }
      monthActiveDaysMap.get(key).totalMs += diff;
      if (s.session_type === 'WORK') {
        monthWorkMs += diff;
      } else {
        monthBreakMs += diff;
      }
    }
  });

  let weekBalanceMs = 0;
  let weekWorkNormMs = 0;
  let weekBreakNormMs = 0;
  daysMap.forEach(item => {
    if (!item.inCurrentMonth) return;
    const actualMs = item.workMs + item.breakMs;
    if (actualMs > 0) {
      const norm = getNormForDate(item.date);
      const normMs = (norm.work_minutes + norm.break_minutes) * 60000;
      weekBalanceMs += (actualMs - normMs);
      weekWorkNormMs += norm.work_minutes * 60000;
      weekBreakNormMs += norm.break_minutes * 60000;
    }
  });

  let monthBalanceMs = 0;
  let monthWorkNormMs = 0;
  let monthBreakNormMs = 0;
  monthActiveDaysMap.forEach(item => {
    const norm = getNormForDate(item.date);
    const normMs = (norm.work_minutes + norm.break_minutes) * 60000;
    monthBalanceMs += (item.totalMs - normMs);
    monthWorkNormMs += norm.work_minutes * 60000;
    monthBreakNormMs += norm.break_minutes * 60000;
  });

  const statWeekWorkEl = document.getElementById('stat-week-work');
  const statWeekBreakEl = document.getElementById('stat-week-break');
  statWeekWorkEl.textContent = formatDuration(weekWorkMs);
  statWeekBreakEl.textContent = formatDuration(weekBreakMs);
  statWeekWorkEl.className = `work-text${weekWorkNormMs > 0 && weekWorkMs > weekWorkNormMs ? ' overtime-text' : ''}`;
  statWeekBreakEl.className = `break-text${weekBreakNormMs > 0 && weekBreakMs > weekBreakNormMs ? ' overtime-text' : ''}`;

  const weekBalEl = document.getElementById('stat-week-balance');
  weekBalEl.textContent = formatSignedDuration(weekBalanceMs);
  weekBalEl.className = `summary-value ${weekBalanceMs >= 0 ? 'balance-pos' : 'balance-neg'}`;

  const statMonthWorkEl = document.getElementById('stat-month-work');
  const statMonthBreakEl = document.getElementById('stat-month-break');
  statMonthWorkEl.textContent = formatDuration(monthWorkMs);
  statMonthBreakEl.textContent = formatDuration(monthBreakMs);
  statMonthWorkEl.className = `work-text${monthWorkNormMs > 0 && monthWorkMs > monthWorkNormMs ? ' overtime-text' : ''}`;
  statMonthBreakEl.className = `break-text${monthBreakNormMs > 0 && monthBreakMs > monthBreakNormMs ? ' overtime-text' : ''}`;

  document.getElementById('stat-month-total').textContent = formatDuration(monthWorkMs + monthBreakMs);

  const monthBalEl = document.getElementById('stat-month-balance');
  monthBalEl.textContent = formatSignedDuration(monthBalanceMs);
  monthBalEl.className = monthBalanceMs >= 0 ? 'balance-pos' : 'balance-neg';

  document.getElementById('stat-month-days').textContent = String(monthActiveDaysMap.size);

  let maxTotalMs = 3600000;
  daysMap.forEach(item => {
    const total = item.workMs + item.breakMs;
    if (total > maxTotalMs) {
      maxTotalMs = total;
    }
  });

  weeklyChart.innerHTML = '';
  daysMap.forEach(item => {
    const totalMs = item.workMs + item.breakMs;
    const workPct = Math.round((item.workMs / maxTotalMs) * 100);
    const breakPct = Math.round((item.breakMs / maxTotalMs) * 100);

    const col = document.createElement('div');
    col.className = 'chart-col';
    col.innerHTML = `
      <span class="chart-val">${formatShortHours(totalMs)}</span>
      <div class="bars-track">
        <div class="bar-work" style="height: ${workPct}%"></div>
        <div class="bar-break" style="height: ${breakPct}%"></div>
      </div>
      <span class="chart-day">${item.label}</span>
    `;
    weeklyChart.appendChild(col);
  });
}

function buildDayGroups(sessions) {
  const groups = new Map();
  sessions.forEach(s => {
    const startDate = new Date(s.start_time);
    const key = getDateKey(startDate);
    if (!groups.has(key)) {
      groups.set(key, { key: key, date: startDate, items: [], workMs: 0, breakMs: 0 });
    }
    const group = groups.get(key);
    group.items.push(s);
    const endDate = s.end_time ? new Date(s.end_time) : new Date();
    const diff = Math.max(0, endDate - startDate);
    if (s.session_type === 'WORK') {
      group.workMs += diff;
    } else {
      group.breakMs += diff;
    }
  });
  return Array.from(groups.values());
}

function createDayCardElement(group, todayKey) {
  const card = document.createElement('div');
  card.className = 'card day-card';

  const header = document.createElement('div');
  header.className = 'day-header';

  const titleRow = document.createElement('div');
  titleRow.className = 'day-title-row';
  const titleSpan = document.createElement('span');
  titleSpan.className = 'day-title';
  titleSpan.textContent = formatDayHeader(group.date);

  const normBtn = document.createElement('button');
  normBtn.className = 'day-norm-btn';
  normBtn.title = 'Норма на этот день';
  normBtn.innerHTML = '<img src="/static/icons/settings.svg" alt="">';
  normBtn.addEventListener('click', () => openDayNormModal(group.date));

  titleRow.appendChild(titleSpan);
  titleRow.appendChild(normBtn);

  const totalMs = group.workMs + group.breakMs;
  const norm = getNormForDate(group.date);
  const normMs = (norm.work_minutes + norm.break_minutes) * 60000;
  const balanceMs = totalMs - normMs;
  const balClass = balanceMs >= 0 ? 'balance-pos' : 'balance-neg';

  const statsDiv = document.createElement('div');
  statsDiv.className = 'day-stats';
  statsDiv.innerHTML = `
    <span class="work-text">Р: ${formatDuration(group.workMs)}</span>
    <span class="break-text">П: ${formatDuration(group.breakMs)}</span>
    <span class="total-text">Всего: ${formatDuration(totalMs)}</span>
    <span class="${balClass}">${formatSignedDuration(balanceMs)}</span>
  `;

  const baseMs = normMs > 0 ? Math.max(normMs, totalMs) : Math.max(1, totalMs);
  const dayWorkPct = totalMs > 0 ? (group.workMs / baseMs) * 100 : 0;
  const dayBreakPct = totalMs > 0 ? (group.breakMs / baseMs) * 100 : 0;

  const progressTrack = document.createElement('div');
  progressTrack.className = 'progress-track compact';
  progressTrack.innerHTML = `
    <div class="progress-work" style="width: ${dayWorkPct.toFixed(1)}%"></div>
    <div class="progress-break" style="width: ${dayBreakPct.toFixed(1)}%"></div>
  `;

  if (group.key === todayKey) {
    liveDayHeaderStatsEl = statsDiv;
    liveDayWorkBarEl = progressTrack.querySelector('.progress-work');
    liveDayBreakBarEl = progressTrack.querySelector('.progress-break');
  }

  header.appendChild(titleRow);
  header.appendChild(statsDiv);
  header.appendChild(progressTrack);
  card.appendChild(header);

  const list = document.createElement('ul');
  list.className = 'history-list';

  group.items.forEach(s => {
    const li = document.createElement('li');
    li.className = 'history-item';

    const start = new Date(s.start_time);
    const end = s.end_time ? new Date(s.end_time) : new Date();
    const duration = formatDuration(end - start);
    const typeIcon = s.session_type === 'WORK' ? '/static/icons/work.svg' : '/static/icons/break.svg';
    const typeText = s.session_type === 'WORK' ? 'Работа' : 'Перерыв';
    const startStr = start.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const endStr = s.end_time ? end.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'сейчас';

    const info = document.createElement('div');
    info.className = 'item-info';
    info.innerHTML = `<span class="type-row"><img src="${typeIcon}" class="icon" alt="">${typeText}</span><span class="item-time">${startStr} — ${endStr}</span>`;

    const right = document.createElement('div');
    right.className = 'item-right';

    const durEl = document.createElement('strong');
    durEl.textContent = duration;
    if (!s.end_time) {
      liveSessionDurationEl = durEl;
    }
    right.appendChild(durEl);

    const editBtn = document.createElement('button');
    editBtn.className = 'icon-btn';
    editBtn.innerHTML = '<img src="/static/icons/edit.svg" class="icon" alt="">';
    editBtn.title = 'Редактировать';
    editBtn.addEventListener('click', () => openEditModal(s));
    right.appendChild(editBtn);

    const delBtn = document.createElement('button');
    delBtn.className = 'icon-btn del';
    delBtn.innerHTML = '<img src="/static/icons/trash.svg" class="icon" alt="">';
    delBtn.title = 'Удалить';
    delBtn.addEventListener('click', () => deleteSession(s.id));
    right.appendChild(delBtn);

    li.appendChild(info);
    li.appendChild(right);
    list.appendChild(li);
  });

  card.appendChild(list);
  return card;
}

function setupHistoryObserver() {
  if (historyObserver) {
    historyObserver.disconnect();
    historyObserver = null;
  }
  if (!historySentinel || historySentinel.classList.contains('hidden')) return;
  if (typeof IntersectionObserver === 'undefined') return;

  historyObserver = new IntersectionObserver(
    entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        loadMoreHistoryDays();
      }
    },
    { rootMargin: '160px 0px' }
  );
  historyObserver.observe(historySentinel);
}

function renderHistorySlice(allGroups) {
  historyContainer.innerHTML = '';
  liveSessionDurationEl = null;
  liveDayHeaderStatsEl = null;
  liveDayWorkBarEl = null;
  liveDayBreakBarEl = null;

  const todayKey = getDateKey(new Date());
  const slice = allGroups.slice(0, visibleDaysLimit);
  slice.forEach(group => {
    historyContainer.appendChild(createDayCardElement(group, todayKey));
  });

  const hasMore = visibleDaysLimit < allGroups.length;
  if (historySentinel) {
    historySentinel.classList.toggle('hidden', !hasMore);
  }
  setupHistoryObserver();
}

function loadMoreHistoryDays() {
  const allGroups = buildDayGroups(cachedSessions);
  if (visibleDaysLimit >= allGroups.length) return;
  visibleDaysLimit = Math.min(allGroups.length, visibleDaysLimit + HISTORY_DAYS_PAGE_SIZE);
  renderHistorySlice(allGroups);
}

async function loadHistory(resetPagination = true) {
  const sessions = await apiRequest('/timer/history');
  if (!sessions) return;
  cachedSessions = sessions;
  renderStats(cachedSessions);
  if (resetPagination) {
    visibleDaysLimit = HISTORY_DAYS_PAGE_SIZE;
  }
  renderHistorySlice(buildDayGroups(cachedSessions));
}

function switchTab(tab) {
  if (tab === 'stats') {
    tabTimerBtn.classList.remove('active');
    tabStatsBtn.classList.add('active');
    viewTimer.classList.add('hidden');
    viewStats.classList.remove('hidden');
    renderStats(cachedSessions);
  } else {
    tabStatsBtn.classList.remove('active');
    tabTimerBtn.classList.add('active');
    viewStats.classList.add('hidden');
    viewTimer.classList.remove('hidden');
  }
}

async function refreshAll() {
  if (!token) return;
  await loadSettingsData();
  const statusData = await apiRequest('/timer/status');
  if (!token) return;
  setUIState(statusData ? statusData.active_session : null);
  await loadSummary();
  await loadHistory(true);
}

function startPeriodicSync() {
  clearInterval(syncInterval);
  syncInterval = setInterval(async () => {
    if (!token || document.hidden || isTimerActionInFlight) return;
    try {
      const statusData = await apiRequest('/timer/status');
      if (!token) return;
      const serverSession = statusData ? statusData.active_session : null;
      const serverStartMs = serverSession ? new Date(serverSession.start_time).getTime() : null;
      const localStartMs = activeStartTime ? activeStartTime.getTime() : null;
      const serverType = serverSession ? serverSession.session_type : null;

      if (serverType !== activeType || serverStartMs !== localStartMs) {
        setUIState(serverSession);
        await loadSummary();
        await loadHistory(false);
      } else if (activeType) {
        await loadSummary();
      }
    } catch (err) {
      // временная сетевая ошибка при фоновой сверке
    }
  }, 30000);
}

async function initApp() {
  if (!token) {
    authSection.classList.remove('hidden');
    appSection.classList.add('hidden');
    return;
  }
  authSection.classList.add('hidden');
  appSection.classList.remove('hidden');
  try {
    const payload = parseJwt(token);
    const userDisplay = document.getElementById('user-display');
    userDisplay.className = 'user-badge';
    userDisplay.innerHTML = `<img src="/static/icons/user.svg" class="icon" alt=""><span>${payload.username}</span>`;
    await refreshAll();
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      subscribeToWebPush().catch(() => {});
    }
    startPeriodicSync();
  } catch (err) {
    logout();
  }
}

async function runTimerAction(requestFn) {
  if (isTimerActionInFlight) return;
  isTimerActionInFlight = true;
  applyActionButtonsState();
  try {
    await requestFn();
    await refreshAll();
  } catch (err) {
    await refreshAll();
    alert(err.message);
  } finally {
    isTimerActionInFlight = false;
    applyActionButtonsState();
  }
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && token && !isTimerActionInFlight) {
    refreshAll().catch(() => {});
  }
});

window.addEventListener('focus', () => {
  if (token && !isTimerActionInFlight) {
    refreshAll().catch(() => {});
  }
});

if (loadMoreHistoryBtn) {
  loadMoreHistoryBtn.addEventListener('click', loadMoreHistoryDays);
}

tabTimerBtn.addEventListener('click', () => switchTab('timer'));
tabStatsBtn.addEventListener('click', () => switchTab('stats'));

if (prevWeekBtn) {
  prevWeekBtn.addEventListener('click', () => {
    weekOffset -= 1;
    renderStats(cachedSessions);
  });
}

if (nextWeekBtn) {
  nextWeekBtn.addEventListener('click', () => {
    if (weekOffset < 0) {
      weekOffset += 1;
      renderStats(cachedSessions);
    }
  });
}

document.getElementById('login-btn').addEventListener('click', () => handleAuth('login'));
document.getElementById('register-btn').addEventListener('click', () => handleAuth('register'));
document.getElementById('logout-btn').addEventListener('click', logout);
document.getElementById('add-record-btn').addEventListener('click', openAddModal);
document.getElementById('settings-btn').addEventListener('click', openSettingsModal);

workBtn.addEventListener('click', () => {
  requestNotificationPermissionIfNeeded();
  runTimerAction(() => apiRequest('/timer/work', 'POST'));
});
breakBtn.addEventListener('click', () => {
  requestNotificationPermissionIfNeeded();
  runTimerAction(() => apiRequest('/timer/break', 'POST'));
});
stopBtn.addEventListener('click', () => runTimerAction(() => apiRequest('/timer/stop', 'POST')));

document.getElementById('cancel-edit-btn').addEventListener('click', () => {
  editModal.classList.add('hidden');
});

document.getElementById('save-edit-btn').addEventListener('click', async () => {
  editError.textContent = '';
  try {
    const payload = {
      session_type: editTypeInput.value,
      start_time: new Date(editStartInput.value).toISOString()
    };
    if (!editEndInput.disabled && editEndInput.value) {
      payload.end_time = new Date(editEndInput.value).toISOString();
    }
    if (editingSessionId === null) {
      await apiRequest('/timer/sessions', 'POST', payload);
    } else {
      await apiRequest(`/timer/sessions/${editingSessionId}`, 'PATCH', payload);
    }
    editModal.classList.add('hidden');
    await refreshAll();
  } catch (err) {
    editError.textContent = err.message;
  }
});

document.getElementById('cancel-settings-btn').addEventListener('click', () => {
  settingsModal.classList.add('hidden');
});

setTimezoneAutoInput.addEventListener('change', () => {
  setTimezoneInput.disabled = setTimezoneAutoInput.checked;
  if (setTimezoneAutoInput.checked) {
    const browserTz = getBrowserTimezone();
    ensureTimezoneOption(browserTz);
  }
});

document.getElementById('save-settings-btn').addEventListener('click', async () => {
  settingsError.textContent = '';
  const timezoneAuto = setTimezoneAutoInput.checked;
  const timezoneValue = timezoneAuto ? getBrowserTimezone() : setTimezoneInput.value.trim();
  if (!timezoneAuto && !timezoneValue) {
    settingsError.textContent = 'Укажите часовой пояс или включите автоопределение';
    return;
  }
  try {
    const checkboxes = document.querySelectorAll('#set-weekends input[type="checkbox"]:checked');
    const weekendDays = Array.from(checkboxes).map(cb => parseInt(cb.value, 10));
    const payload = {
      default_work_minutes: timeInputToMinutes(setWorkTimeInput.value),
      default_break_minutes: timeInputToMinutes(setBreakTimeInput.value),
      weekend_days: weekendDays,
      timezone: timezoneValue,
      timezone_auto: timezoneAuto
    };
    await apiRequest('/settings', 'PUT', payload);
    settingsModal.classList.add('hidden');
    await refreshAll();
  } catch (err) {
    settingsError.textContent = err.message;
  }
});

document.getElementById('cancel-day-norm-btn').addEventListener('click', () => {
  dayNormModal.classList.add('hidden');
});

document.getElementById('save-day-norm-btn').addEventListener('click', async () => {
  dayNormError.textContent = '';
  try {
    const payload = {
      date_str: editingNormDateStr,
      work_minutes: timeInputToMinutes(dayWorkTimeInput.value),
      break_minutes: timeInputToMinutes(dayBreakTimeInput.value)
    };
    await apiRequest('/settings/daily-norms', 'PUT', payload);
    dayNormModal.classList.add('hidden');
    await refreshAll();
  } catch (err) {
    dayNormError.textContent = err.message;
  }
});

populateTimezoneOptions();
initApp();