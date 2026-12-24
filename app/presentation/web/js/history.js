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
  formatWeekRange,
  renderTimelineTrack,
  calculateDayBalanceMs
} from './utils.js';
import { openDayNormModal, openEditModal } from './modals.js';
import { t, getLocale } from './i18n.js';

let onRefresh = async () => {};
const statsNormMode = {
  week: { work: false, break: false, total: false },
  month: { work: false, break: false, total: false }
};
let statsToggleBound = false;

function bindStatsToggleEvents() {
  if (statsToggleBound) return;
  statsToggleBound = true;
  document.querySelectorAll('.stat-toggleable').forEach(box => {
    box.addEventListener('click', () => {
      const scope = box.dataset.statScope;
      const metric = box.dataset.statMetric;
      if (!scope || !metric || !statsNormMode[scope]) return;
      statsNormMode[scope][metric] = !statsNormMode[scope][metric];
      renderStats(state.cachedSessions);
    });
  });
}

export function setHistoryRefreshHandler(fn) {
  onRefresh = fn;
}

async function deleteSession(sessionId) {
  if (!confirm(t('confirmDeleteSession'))) return;
  await apiRequest(`/timer/sessions/${sessionId}`, 'DELETE');
  await onRefresh();
}

function getMonthKey(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function formatMonthTitle(year, monthIndex) {
  const d = new Date(year, monthIndex, 1);
  const name = d.toLocaleDateString(getLocale(), { month: 'long' });
  const capitalized = name.charAt(0).toUpperCase() + name.slice(1);
  return `${capitalized} ${year}`;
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

  const sundayInclusive = new Date(mondayStart);
  sundayInclusive.setDate(mondayStart.getDate() + 6);

  let minWeekOffset = 0;
  if (sessions.length > 0) {
    let earliestMs = Infinity;
    sessions.forEach(s => {
      const startMs = new Date(s.start_time).getTime();
      if (startMs < earliestMs) {
        earliestMs = startMs;
      }
    });
    const earliestDate = new Date(earliestMs);
    const earliestDayStart = new Date(
      earliestDate.getFullYear(),
      earliestDate.getMonth(),
      earliestDate.getDate()
    );
    const earliestMonday = new Date(earliestDayStart);
    earliestMonday.setDate(earliestDayStart.getDate() - getJsWeekdayAsPython(earliestDayStart));

    const diffWeeks = Math.round((earliestMonday - currentMondayStart) / (7 * 24 * 60 * 60 * 1000));
    minWeekOffset = Math.min(0, diffWeeks);
  }

  if (state.weekOffset < minWeekOffset) {
    state.weekOffset = minWeekOffset;
    mondayStart.setTime(currentMondayStart.getTime());
    mondayStart.setDate(currentMondayStart.getDate() + state.weekOffset * 7);
    sundayInclusive.setTime(mondayStart.getTime());
    sundayInclusive.setDate(mondayStart.getDate() + 6);
  }

  const isCurrentWeek = state.weekOffset === 0;
  if (dom.weekRangeLabel) {
    dom.weekRangeLabel.textContent = formatWeekRange(mondayStart, sundayInclusive);
    dom.weekRangeLabel.classList.toggle('is-current', isCurrentWeek);
  }
  if (dom.currentWeekBtn) {
    dom.currentWeekBtn.classList.toggle('hidden', isCurrentWeek);
  }
  if (dom.prevWeekBtn) {
    dom.prevWeekBtn.disabled = state.weekOffset <= minWeekOffset;
  }
  if (dom.nextWeekBtn) {
    dom.nextWeekBtn.disabled = isCurrentWeek;
  }
  const daysMap = new Map();
  const weekMonthsMap = new Map();
  const dayNames = t('weekdaysShortMon');

  for (let i = 0; i < 7; i++) {
    const d = new Date(mondayStart);
    d.setDate(mondayStart.getDate() + i);
    const mKey = getMonthKey(d);
    const label = dayNames.at(i);

    daysMap.set(getDateKey(d), {
      date: d,
      label,
      monthKey: mKey,
      workMs: 0,
      breakMs: 0
    });

    if (!weekMonthsMap.has(mKey)) {
      weekMonthsMap.set(mKey, {
        key: mKey,
        year: d.getFullYear(),
        month: d.getMonth(),
        dayLabels: []
      });
    }
    weekMonthsMap.get(mKey).dayLabels.push(label);
  }

  const monthSegments = Array.from(weekMonthsMap.values());
  const todayMonthKey = getMonthKey(todayStart);

  if (!state.selectedSplitMonthKey || !weekMonthsMap.has(state.selectedSplitMonthKey)) {
    state.selectedSplitMonthKey = weekMonthsMap.has(todayMonthKey)
      ? todayMonthKey
      : monthSegments.at(-1).key;
  }

  const activeSegment = weekMonthsMap.get(state.selectedSplitMonthKey);
  const isSplitWeek = monthSegments.length > 1;

  if (dom.weekMonthSplit) {
    if (isSplitWeek) {
      dom.weekMonthSplit.classList.remove('hidden');
      dom.weekMonthSplit.innerHTML = '';

      monthSegments.forEach(seg => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `split-month-btn${seg.key === activeSegment.key ? ' active' : ''}`;
        const monthShort = new Date(seg.year, seg.month, 1)
          .toLocaleDateString(getLocale(), { month: 'short' })
          .replace('.', '');
        const capitalizedShort = monthShort.charAt(0).toUpperCase() + monthShort.slice(1);
        const rangeHint = seg.dayLabels.length > 1
          ? `${seg.dayLabels.at(0)}–${seg.dayLabels.at(-1)}`
          : seg.dayLabels.at(0);
        btn.textContent = `${capitalizedShort} (${rangeHint})`;
        btn.addEventListener('click', () => {
          state.selectedSplitMonthKey = seg.key;
          renderStats(state.cachedSessions);
        });
        dom.weekMonthSplit.appendChild(btn);
      });
    } else {
      dom.weekMonthSplit.classList.add('hidden');
      dom.weekMonthSplit.innerHTML = '';
    }
  }

  if (dom.weekStatsTitle) {
    dom.weekStatsTitle.textContent = isSplitWeek
      ? t('statsWeekSplitTitle', { month: formatMonthTitle(activeSegment.year, activeSegment.month) })
      : t('statsWeekTitle');
  }

  if (dom.monthStatsTitle) {
    dom.monthStatsTitle.textContent = t('statsMonthTitle', {
      month: formatMonthTitle(activeSegment.year, activeSegment.month)
    });
  }

  const targetMonthStart = new Date(activeSegment.year, activeSegment.month, 1);
  const nextTargetMonthStart = new Date(activeSegment.year, activeSegment.month + 1, 1);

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

      if (dayItem.monthKey === activeSegment.key) {
        if (s.session_type === 'WORK') {
          weekWorkMs += diff;
        } else {
          weekBreakMs += diff;
        }
      }
    }

    if (start >= targetMonthStart && start < nextTargetMonthStart) {
      if (!monthActiveDaysMap.has(key)) {
        monthActiveDaysMap.set(key, {
          date: new Date(start.getFullYear(), start.getMonth(), start.getDate()),
          workMs: 0,
          breakMs: 0
        });
      }
      const mDay = monthActiveDaysMap.get(key);
      if (s.session_type === 'WORK') {
        mDay.workMs += diff;
        monthWorkMs += diff;
      } else {
        mDay.breakMs += diff;
        monthBreakMs += diff;
      }
    }
  });

  let weekBalanceMs = 0;
  let weekWorkNormMs = 0;
  let weekBreakNormMs = 0;
  daysMap.forEach(item => {
    if (item.monthKey !== activeSegment.key) return;
    const actualMs = item.workMs + item.breakMs;
    if (actualMs > 0) {
      const norm = getNormForDate(item.date);
      weekBalanceMs += calculateDayBalanceMs(item.workMs, item.breakMs, norm);
      weekWorkNormMs += norm.work_minutes * 60000;
      weekBreakNormMs += norm.break_minutes * 60000;
    }
  });

  let monthBalanceMs = 0;
  let monthWorkNormMs = 0;
  let monthBreakNormMs = 0;
  monthActiveDaysMap.forEach(item => {
    const norm = getNormForDate(item.date);
    monthBalanceMs += calculateDayBalanceMs(item.workMs, item.breakMs, norm);
    monthWorkNormMs += norm.work_minutes * 60000;
    monthBreakNormMs += norm.break_minutes * 60000;
  });

  bindStatsToggleEvents();

  const weekTotalMs = weekWorkMs + weekBreakMs;
  const weekTotalNormMs = weekWorkNormMs + weekBreakNormMs;
  const monthTotalMs = monthWorkMs + monthBreakMs;
  const monthTotalNormMs = monthWorkNormMs + monthBreakNormMs;

  const renderMetricBox = ({
    scope,
    metric,
    valueElId,
    labelElId,
    actualMs,
    normMs,
    baseColorClass,
    actualLabelKey,
    normLabelKey
  }) => {
    const isNorm = Boolean(statsNormMode[scope][metric]);
    const valEl = document.getElementById(valueElId);
    const lblEl = document.getElementById(labelElId);
    if (lblEl) {
      lblEl.textContent = t(isNorm ? normLabelKey : actualLabelKey);
    }
    if (valEl) {
      valEl.textContent = formatDuration(isNorm ? normMs : actualMs);
      const isOver = !isNorm && normMs > 0 && actualMs > normMs;
      valEl.className = `${baseColorClass}${isOver ? ' overtime-text' : ''}`.trim();
      const boxEl = valEl.closest('.stat-toggleable');
      if (boxEl) {
        boxEl.classList.toggle('is-norm-mode', isNorm);
      }
    }
  };

  renderMetricBox({
    scope: 'week',
    metric: 'work',
    valueElId: 'stat-week-work',
    labelElId: 'stat-week-work-label',
    actualMs: weekWorkMs,
    normMs: weekWorkNormMs,
    baseColorClass: 'work-text',
    actualLabelKey: 'statWork',
    normLabelKey: 'statWorkNorm'
  });
  renderMetricBox({
    scope: 'week',
    metric: 'break',
    valueElId: 'stat-week-break',
    labelElId: 'stat-week-break-label',
    actualMs: weekBreakMs,
    normMs: weekBreakNormMs,
    baseColorClass: 'break-text',
    actualLabelKey: 'statBreaks',
    normLabelKey: 'statBreaksNorm'
  });
  renderMetricBox({
    scope: 'week',
    metric: 'total',
    valueElId: 'stat-week-total',
    labelElId: 'stat-week-total-label',
    actualMs: weekTotalMs,
    normMs: weekTotalNormMs,
    baseColorClass: '',
    actualLabelKey: 'statTotal',
    normLabelKey: 'statTotalNorm'
  });

  const weekBalEl = document.getElementById('stat-week-balance');
  weekBalEl.textContent = formatSignedDuration(weekBalanceMs);
  weekBalEl.className = `summary-value ${weekBalanceMs >= 0 ? 'balance-pos' : 'balance-neg'}`;

  renderMetricBox({
    scope: 'month',
    metric: 'work',
    valueElId: 'stat-month-work',
    labelElId: 'stat-month-work-label',
    actualMs: monthWorkMs,
    normMs: monthWorkNormMs,
    baseColorClass: 'work-text',
    actualLabelKey: 'statWork',
    normLabelKey: 'statWorkNorm'
  });
  renderMetricBox({
    scope: 'month',
    metric: 'break',
    valueElId: 'stat-month-break',
    labelElId: 'stat-month-break-label',
    actualMs: monthBreakMs,
    normMs: monthBreakNormMs,
    baseColorClass: 'break-text',
    actualLabelKey: 'statBreaks',
    normLabelKey: 'statBreaksNorm'
  });
  renderMetricBox({
    scope: 'month',
    metric: 'total',
    valueElId: 'stat-month-total',
    labelElId: 'stat-month-total-label',
    actualMs: monthTotalMs,
    normMs: monthTotalNormMs,
    baseColorClass: '',
    actualLabelKey: 'statTotal',
    normLabelKey: 'statTotalNorm'
  });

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
  let prevMonthKey = null;
  daysMap.forEach(item => {
    const totalMs = item.workMs + item.breakMs;
    const workPct = Math.round((item.workMs / maxTotalMs) * 100);
    const breakPct = Math.round((item.breakMs / maxTotalMs) * 100);

    const isOtherMonth = item.monthKey !== activeSegment.key;
    const isBoundary = prevMonthKey !== null && prevMonthKey !== item.monthKey;
    prevMonthKey = item.monthKey;

    const col = document.createElement('div');
    col.className = `chart-col${isOtherMonth ? ' other-month' : ''}${isBoundary ? ' month-boundary' : ''}`;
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
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let earliestDayStart = new Date(todayStart);

  sessions.forEach(s => {
    const startDate = new Date(s.start_time);
    const dayStart = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
    if (dayStart < earliestDayStart) {
      earliestDayStart = dayStart;
    }
    const key = getDateKey(dayStart);
    if (!groups.has(key)) {
      groups.set(key, { key, date: dayStart, items: [], workMs: 0, breakMs: 0 });
    }
    const group = groups.get(key);
    group.items.push(s);
    const endDate = s.end_time ? new Date(s.end_time) : now;
    const diff = Math.max(0, endDate - startDate);
    if (s.session_type === 'WORK') {
      group.workMs += diff;
    } else {
      group.breakMs += diff;
    }
  });

  const result = [];
  const cursor = new Date(todayStart);
  while (cursor >= earliestDayStart) {
    const key = getDateKey(cursor);
    if (groups.has(key)) {
      result.push(groups.get(key));
    } else {
      result.push({
        key,
        date: new Date(cursor),
        items: [],
        workMs: 0,
        breakMs: 0
      });
    }
    cursor.setDate(cursor.getDate() - 1);
  }
  return result;
}

function createDayCardElement(group, todayKey) {
  const card = document.createElement('div');
  card.className = 'card day-card';

  const header = document.createElement('div');
  header.className = 'day-header';

  const totalMs = group.workMs + group.breakMs;
  const norm = getNormForDate(group.date);
  const normMs = (norm.work_minutes + norm.break_minutes) * 60000;
  const isDayOff = normMs === 0;
  const isEmptyDay = group.items.length === 0;

  if (isDayOff) {
    card.classList.add('is-day-off');
  }
  if (isEmptyDay) {
    card.classList.add('is-empty-day');
  }

  const titleRow = document.createElement('div');
  titleRow.className = 'day-title-row';

  const titleLeft = document.createElement('div');
  titleLeft.className = 'day-title-left';

  const titleSpan = document.createElement('span');
  titleSpan.className = 'day-title';
  titleSpan.textContent = formatDayHeader(group.date);
  titleLeft.appendChild(titleSpan);

  if (isDayOff) {
    const offBadge = document.createElement('span');
    offBadge.className = 'day-off-badge';
    offBadge.textContent = t('dayOffBadge');
    titleLeft.appendChild(offBadge);
  }

  const normBtn = document.createElement('button');
  normBtn.className = 'day-norm-btn';
  normBtn.title = t('dayNormBtnTitle');
  normBtn.innerHTML = '<img src="/static/icons/settings.svg" class="icon" alt="">';
  normBtn.addEventListener('click', () => openDayNormModal(group.date));

  titleRow.appendChild(titleLeft);
  titleRow.appendChild(normBtn);

  const balanceMs = calculateDayBalanceMs(group.workMs, group.breakMs, norm);
  const balClass = balanceMs >= 0 ? 'balance-pos' : 'balance-neg';

  const statsDiv = document.createElement('div');
  statsDiv.className = 'day-stats';
  if (isDayOff && isEmptyDay) {
    statsDiv.innerHTML = `<span class="day-off-hint">${t('dayOffBadge')} · +00:00:00</span>`;
  } else {
    statsDiv.innerHTML = `
      <span class="work-text">${t('shortWork')}: ${formatDuration(group.workMs)}</span>
      <span class="break-text">${t('shortBreak')}: ${formatDuration(group.breakMs)}</span>
      <span class="total-text">${t('statTotal')}: ${formatDuration(totalMs)}</span>
      <span class="${balClass}">${formatSignedDuration(balanceMs)}</span>
    `;
  }

  const progressTrack = document.createElement('div');
  progressTrack.className = 'progress-track compact';
  renderTimelineTrack(progressTrack, group.items, normMs / 1000);

  if (group.key === todayKey) {
    state.liveDayHeaderStatsEl = statsDiv;
    state.liveDayProgressTrackEl = progressTrack;
  }

  header.appendChild(titleRow);
  header.appendChild(statsDiv);
  if (!isEmptyDay || !isDayOff) {
    header.appendChild(progressTrack);
  }
  card.appendChild(header);

  if (isEmptyDay) {
    return card;
  }

  const list = document.createElement('ul');
  list.className = 'history-list';

  group.items.forEach(s => {
    const li = document.createElement('li');
    li.className = 'history-item';

    const start = new Date(s.start_time);
    const end = s.end_time ? new Date(s.end_time) : new Date();
    const duration = formatDuration(end - start);

    const typeIcon = s.session_type === 'WORK' ? '/static/icons/work.svg' : '/static/icons/break.svg';
    const typeText = s.session_type === 'WORK' ? t('statusWork') : t('statusBreak');
    const startStr = start.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const endStr = s.end_time ? end.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : t('nowLabel');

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
    editBtn.title = t('editBtnTitle');
    editBtn.addEventListener('click', () => openEditModal(s));
    right.appendChild(editBtn);

    const delBtn = document.createElement('button');
    delBtn.className = 'icon-btn del';
    delBtn.innerHTML = '<img src="/static/icons/trash.svg" class="icon" alt="">';
    delBtn.title = t('deleteBtnTitle');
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
  state.liveDayProgressTrackEl = null;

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

  const activeFromHistory = sessions.find(s => !s.end_time) || null;
  if (!activeFromHistory && state.activeStartTime) {
    const { setUIState } = await import('./timer.js');
    setUIState(null);
  }

  renderStats(state.cachedSessions);
  if (resetPagination) {
    state.visibleDaysLimit = HISTORY_DAYS_PAGE_SIZE;
  }
  renderHistorySlice(buildDayGroups(state.cachedSessions));
}