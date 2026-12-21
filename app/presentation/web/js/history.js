import { state, dom, HISTORY_DAYS_PAGE_SIZE } from './state.js';
import { apiRequest } from './api.js';
import {
  formatDuration,
  formatSignedDuration,
  formatShortHours,
  getDateKey,
  getJsWeekdayAsPython,
  getNormForDate,
  formatDayHeader,
  formatWeekRange
} from './utils.js';
import { openDayNormModal, openEditModal } from './modals.js';

let onRefresh = async () => {};

export function setHistoryRefreshHandler(fn) {
  onRefresh = fn;
}

async function deleteSession(sessionId) {
  if (!confirm('Удалить эту запись?')) return;
  await apiRequest(`/timer/sessions/${sessionId}`, 'DELETE');
  await onRefresh();
}

export function renderStats(sessions) {
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const pyWeekday = getJsWeekdayAsPython(todayStart);

  const currentMondayStart = new Date(todayStart);
  currentMondayStart.setDate(todayStart.getDate() - pyWeekday);

  if (state.weekOffset > 0) {
    state.weekOffset = 0;
  }

  const mondayStart = new Date(currentMondayStart);
  mondayStart.setDate(currentMondayStart.getDate() + state.weekOffset * 7);

  const sundayEnd = new Date(mondayStart);
  sundayEnd.setDate(mondayStart.getDate() + 7);

  const sundayInclusive = new Date(mondayStart);
  sundayInclusive.setDate(mondayStart.getDate() + 6);

  if (dom.weekRangeLabel) {
    dom.weekRangeLabel.textContent = formatWeekRange(mondayStart, sundayInclusive, state.weekOffset);
  }
  if (dom.nextWeekBtn) {
    dom.nextWeekBtn.disabled = state.weekOffset >= 0;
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

  dom.weeklyChart.innerHTML = '';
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
    dom.weeklyChart.appendChild(col);
  });
}

function buildDayGroups(sessions) {
  const groups = new Map();
  sessions.forEach(s => {
    const startDate = new Date(s.start_time);
    const key = getDateKey(startDate);
    if (!groups.has(key)) {
      groups.set(key, { key, date: startDate, items: [], workMs: 0, breakMs: 0 });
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
    state.liveDayHeaderStatsEl = statsDiv;
    state.liveDayWorkBarEl = progressTrack.querySelector('.progress-work');
    state.liveDayBreakBarEl = progressTrack.querySelector('.progress-break');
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
      state.liveSessionDurationEl = durEl;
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
  if (state.historyObserver) {
    state.historyObserver.disconnect();
    state.historyObserver = null;
  }
  if (!dom.historySentinel || dom.historySentinel.classList.contains('hidden')) return;
  if (typeof IntersectionObserver === 'undefined') return;

  state.historyObserver = new IntersectionObserver(
    entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        loadMoreHistoryDays();
      }
    },
    { rootMargin: '160px 0px' }
  );
  state.historyObserver.observe(dom.historySentinel);
}

function renderHistorySlice(allGroups) {
  dom.historyContainer.innerHTML = '';
  state.liveSessionDurationEl = null;
  state.liveDayHeaderStatsEl = null;
  state.liveDayWorkBarEl = null;
  state.liveDayBreakBarEl = null;

  const todayKey = getDateKey(new Date());
  const slice = allGroups.slice(0, state.visibleDaysLimit);
  slice.forEach(group => {
    dom.historyContainer.appendChild(createDayCardElement(group, todayKey));
  });

  const hasMore = state.visibleDaysLimit < allGroups.length;
  if (dom.historySentinel) {
    dom.historySentinel.classList.toggle('hidden', !hasMore);
  }
  setupHistoryObserver();
}

export function loadMoreHistoryDays() {
  const allGroups = buildDayGroups(state.cachedSessions);
  if (state.visibleDaysLimit >= allGroups.length) return;
  state.visibleDaysLimit = Math.min(allGroups.length, state.visibleDaysLimit + HISTORY_DAYS_PAGE_SIZE);
  renderHistorySlice(allGroups);
}

export async function loadHistory(resetPagination = true) {
  const sessions = await apiRequest('/timer/history');
  if (!sessions) return;
  state.cachedSessions = sessions;
  renderStats(state.cachedSessions);
  if (resetPagination) {
    state.visibleDaysLimit = HISTORY_DAYS_PAGE_SIZE;
  }
  renderHistorySlice(buildDayGroups(state.cachedSessions));
}