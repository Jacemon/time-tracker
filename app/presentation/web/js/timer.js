import { state, dom } from './state.js';
import { apiRequest } from './api.js';
import {
  formatDuration,
  formatSignedDuration,
  getDateKey,
  getNormForDate,
  renderTimelineTrack,
  calculateDayBalanceMs
} from './utils.js';
import { handleNormNotificationState } from './notifications.js';
import { renderStats } from './history.js';
import { t } from './i18n.js';

const todayAltMode = {
  work: false,
  break: false,
  total: false,
  remaining: false,
  leave: false
};
let todayToggleBound = false;
let lastElapsedSeconds = 0;

function bindTodayToggleEvents() {
  if (todayToggleBound) return;
  todayToggleBound = true;
  document.querySelectorAll('.today-stat-toggle').forEach(box => {
    box.addEventListener('click', () => {
      const metric = box.dataset.todayMetric;
      if (!metric || !(metric in todayAltMode)) return;
      todayAltMode[metric] = !todayAltMode[metric];
      renderSummary(lastElapsedSeconds);
    });
  });

  const leaveBox = document.getElementById('leave-box');
  if (leaveBox) {
    leaveBox.addEventListener('click', () => {
      todayAltMode.leave = !todayAltMode.leave;
      renderSummary(lastElapsedSeconds);
    });
  }
}

function getMonthPriorBalanceMs(nowDate) {
  const targetYear = nowDate.getFullYear();
  const targetMonth = nowDate.getMonth();
  const todayKey = getDateKey(nowDate);
  const daysMap = new Map();

  state.cachedSessions.forEach(s => {
    const start = new Date(s.start_time);
    if (start.getFullYear() !== targetYear || start.getMonth() !== targetMonth) return;
    const key = getDateKey(start);
    if (key === todayKey) return;

    const end = s.end_time ? new Date(s.end_time) : nowDate;
    const diff = Math.max(0, end - start);
    if (!daysMap.has(key)) {
      daysMap.set(key, {
        date: new Date(start.getFullYear(), start.getMonth(), start.getDate()),
        workMs: 0,
        breakMs: 0
      });
    }
    const dayItem = daysMap.get(key);
    if (s.session_type === 'WORK') {
      dayItem.workMs += diff;
    } else {
      dayItem.breakMs += diff;
    }
  });

  let balanceMs = 0;
  daysMap.forEach(item => {
    const norm = getNormForDate(item.date);
    balanceMs += calculateDayBalanceMs(item.workMs, item.breakMs, norm);
  });
  return balanceMs;
}

export function renderSummary(elapsedSeconds = 0) {
  lastElapsedSeconds = elapsedSeconds;
  bindTodayToggleEvents();

  const currentWork = state.baseWorkSeconds + (state.activeType === 'WORK' ? elapsedSeconds : 0);
  const currentBreak = state.baseBreakSeconds + (state.activeType === 'BREAK' ? elapsedSeconds : 0);
  const currentTotal = currentWork + currentBreak;

  const nowDate = new Date();
  const todayNorm = getNormForDate(nowDate);
  const workLimitSec = todayNorm.work_minutes * 60;
  const breakLimitSec = todayNorm.break_minutes * 60;
  const totalNormSec = workLimitSec + breakLimitSec;

  const countedBreakSec = Math.min(currentBreak, breakLimitSec);
  const effectiveTotalSec = currentWork + countedBreakSec;
  const excessBreakSec = Math.max(0, currentBreak - breakLimitSec);
  const remainingSec = Math.max(0, totalNormSec - effectiveTotalSec);

  const isWorkOver = workLimitSec > 0 && currentWork > workLimitSec;
  const isBreakOver = breakLimitSec > 0 && currentBreak > breakLimitSec;

  const setTodayBox = ({ metric, labelId, displayEl, actualText, altText, isAlt, labelNormal, labelAlt, className }) => {
    const lblEl = document.getElementById(labelId);
    if (lblEl) {
      lblEl.textContent = t(isAlt ? labelAlt : labelNormal);
    }
    if (displayEl) {
      displayEl.textContent = isAlt ? altText : actualText;
      displayEl.className = className;
      const boxEl = displayEl.closest('.stat-toggleable');
      if (boxEl) {
        boxEl.classList.toggle('is-norm-mode', isAlt);
      }
    }
  };

  setTodayBox({
    metric: 'work',
    labelId: 'today-work-label',
    displayEl: dom.todayWorkDisplay,
    actualText: formatDuration(currentWork * 1000),
    altText: formatDuration(workLimitSec * 1000),
    isAlt: todayAltMode.work,
    labelNormal: 'statWork',
    labelAlt: 'statWorkNorm',
    className: `work-text${!todayAltMode.work && isWorkOver ? ' overtime-text' : ''}`
  });

  setTodayBox({
    metric: 'break',
    labelId: 'today-break-label',
    displayEl: dom.todayBreakDisplay,
    actualText: formatDuration(currentBreak * 1000),
    altText: formatDuration(breakLimitSec * 1000),
    isAlt: todayAltMode.break,
    labelNormal: 'statBreaks',
    labelAlt: 'statBreaksNorm',
    className: `break-text${!todayAltMode.break && isBreakOver ? ' overtime-text' : ''}`
  });

  setTodayBox({
    metric: 'total',
    labelId: 'today-total-label',
    displayEl: dom.todayTotalDisplay,
    actualText: formatDuration(currentTotal * 1000),
    altText: formatDuration(totalNormSec * 1000),
    isAlt: todayAltMode.total,
    labelNormal: 'statTotal',
    labelAlt: 'statTotalNorm',
    className: ''
  });

  const priorMonthBalanceMs = getMonthPriorBalanceMs(nowDate);
  const remainingWithBalanceMs = (remainingSec * 1000) - priorMonthBalanceMs;
  const altRemainingText = remainingWithBalanceMs < 0
    ? `-${formatDuration(Math.abs(remainingWithBalanceMs))}`
    : formatDuration(remainingWithBalanceMs);

  let remainingClass = '';
  if (todayAltMode.remaining) {
    if (remainingWithBalanceMs <= 0) {
      remainingClass = 'balance-pos';
    }
  } else if (totalNormSec > 0 && remainingSec === 0) {
    remainingClass = 'balance-pos';
  }

  setTodayBox({
    metric: 'remaining',
    labelId: 'today-remaining-label',
    displayEl: dom.todayRemainingDisplay,
    actualText: formatDuration(remainingSec * 1000),
    altText: altRemainingText,
    isAlt: todayAltMode.remaining,
    labelNormal: 'statRemaining',
    labelAlt: 'statRemainingWithBalance',
    className: remainingClass
  });

  handleNormNotificationState(nowDate, totalNormSec, remainingSec, effectiveTotalSec);

  const leaveBoxEl = document.getElementById('leave-box');
  const leaveLabelEl = document.getElementById('leave-label');
  if (leaveLabelEl) {
    leaveLabelEl.textContent = t(todayAltMode.leave ? 'leaveLabelWithBalance' : 'leaveLabel');
  }
  if (leaveBoxEl) {
    leaveBoxEl.classList.toggle('is-norm-mode', todayAltMode.leave);
  }

  const todayOvertimeMs = Math.max(0, (effectiveTotalSec - totalNormSec) * 1000);

  if (todayAltMode.leave) {
    if (remainingWithBalanceMs <= 0) {
      const spareMs = Math.abs(remainingWithBalanceMs);
      dom.estimatedLeaveDisplay.textContent = spareMs > 0
        ? `${t('leaveDone')} (+${formatDuration(spareMs)})`
        : t('leaveDone');
      dom.estimatedLeaveDisplay.className = 'leave-value done';
    } else {
      const leaveDate = new Date(Date.now() + remainingWithBalanceMs);
      dom.estimatedLeaveDisplay.textContent = leaveDate.toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit'
      });
      dom.estimatedLeaveDisplay.className = 'leave-value';
    }
  } else if (totalNormSec === 0) {
    dom.estimatedLeaveDisplay.textContent = todayOvertimeMs > 0
      ? `${t('leaveWeekend')} (+${formatDuration(todayOvertimeMs)})`
      : t('leaveWeekend');
    dom.estimatedLeaveDisplay.className = 'leave-value done';
  } else if (remainingSec === 0) {
    dom.estimatedLeaveDisplay.textContent = todayOvertimeMs > 0
      ? `${t('leaveDone')} (+${formatDuration(todayOvertimeMs)})`
      : t('leaveDone');
    dom.estimatedLeaveDisplay.className = 'leave-value done';
  } else {
    const leaveBase = state.todayStartTime ? state.todayStartTime.getTime() : Date.now();
    const leaveDate = new Date(leaveBase + (totalNormSec + excessBreakSec) * 1000);
    dom.estimatedLeaveDisplay.textContent = leaveDate.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit'
    });
    dom.estimatedLeaveDisplay.className = 'leave-value';
  }

  if (state.activeType === 'WORK' && isWorkOver) {
    dom.timerDisplay.classList.add('overtime');
  } else if (state.activeType === 'BREAK' && isBreakOver) {
    dom.timerDisplay.classList.add('overtime');
  } else {
    dom.timerDisplay.classList.remove('overtime');
  }

  const totalPct = totalNormSec > 0
    ? Math.round((effectiveTotalSec / totalNormSec) * 100)
    : (currentTotal > 0 ? 100 : 0);
  dom.todayProgressText.textContent = `${totalPct}%`;

  const nowMs = Date.now();
  const todayKey = getDateKey(nowDate);
  const todaySessions = state.cachedSessions.filter(
    s => getDateKey(new Date(s.start_time)) === todayKey
  );

  renderTimelineTrack(dom.todayProgressTrack, todaySessions, totalNormSec, nowMs);

  if (state.liveDayHeaderStatsEl) {
    const balanceMs = calculateDayBalanceMs(currentWork * 1000, currentBreak * 1000, todayNorm);
    const balClass = balanceMs >= 0 ? 'balance-pos' : 'balance-neg';
    state.liveDayHeaderStatsEl.innerHTML = `
      <span class="work-text">${t('shortWork')}: ${formatDuration(currentWork * 1000)}</span>
      <span class="break-text">${t('shortBreak')}: ${formatDuration(currentBreak * 1000)}</span>
      <span class="total-text">${t('statTotal')}: ${formatDuration(currentTotal * 1000)}</span>
      <span class="${balClass}">${formatSignedDuration(balanceMs)}</span>
    `;
  }

  if (state.liveDayProgressTrackEl) {
    renderTimelineTrack(state.liveDayProgressTrackEl, todaySessions, totalNormSec, nowMs);
  }
}

export function updateTimerTick() {
  if (!state.activeStartTime) {
    if (state.timerInterval) {
      clearInterval(state.timerInterval);
      state.timerInterval = null;
    }
    dom.timerDisplay.textContent = '00:00:00';
    dom.timerDisplay.classList.remove('overtime');
    renderSummary(0);
    return;
  }
  if (document.hidden) {
    return;
  }
  const diff = Math.max(0, Date.now() - state.activeStartTime.getTime());
  dom.timerDisplay.textContent = formatDuration(diff);
  if (state.liveSessionDurationEl) {
    state.liveSessionDurationEl.textContent = formatDuration(diff);
  }
  renderSummary(Math.floor(diff / 1000));

  if (!dom.viewStats.classList.contains('hidden')) {
    renderStats(state.cachedSessions);
  }
}

export function applyActionButtonsState() {
  dom.workBtn.disabled = false;
  dom.breakBtn.disabled = false;
  dom.stopBtn.disabled = false;
  dom.workBtn.classList.remove('btn-expanded');
  dom.breakBtn.classList.remove('btn-expanded');

  if (state.isTimerActionInFlight) {
    dom.workBtn.disabled = true;
    dom.breakBtn.disabled = true;
    dom.stopBtn.disabled = true;
    return;
  }

  if (!state.activeType) {
    dom.stopBtn.disabled = true;
    return;
  }

  if (state.activeType === 'WORK') {
    dom.workBtn.disabled = true;
    dom.breakBtn.classList.add('btn-expanded');
  } else if (state.activeType === 'BREAK') {
    dom.breakBtn.disabled = true;
    dom.workBtn.classList.add('btn-expanded');
  }
}

export function setUIState(session) {
  if (state.timerInterval) {
    clearInterval(state.timerInterval);
    state.timerInterval = null;
  }
  if (!session) {
    state.activeStartTime = null;
    state.activeType = null;
    dom.statusBadge.textContent = t('statusIdle');
    dom.statusBadge.className = 'badge idle';
    dom.timerDisplay.textContent = '00:00:00';
    dom.timerDisplay.className = 'timer-clock';
    applyActionButtonsState();
    renderSummary(0);
    return;
  }

  state.activeStartTime = new Date(session.start_time);
  state.activeType = session.session_type;
  dom.statusBadge.textContent = session.session_type === 'WORK' ? t('statusWork') : t('statusBreak');
  dom.statusBadge.className = `badge ${session.session_type}`;
  applyActionButtonsState();
  updateTimerTick();
  state.timerInterval = setInterval(updateTimerTick, 1000);
}

export async function loadSummary() {
  const summary = await apiRequest('/timer/summary');
  if (!summary) return;
  const currentElapsed = state.activeStartTime
    ? Math.max(0, Math.floor((Date.now() - state.activeStartTime.getTime()) / 1000))
    : 0;
  state.baseWorkSeconds = Math.max(0, summary.work_seconds - (state.activeType === 'WORK' ? currentElapsed : 0));
  state.baseBreakSeconds = Math.max(0, summary.break_seconds - (state.activeType === 'BREAK' ? currentElapsed : 0));
  state.todayStartTime = summary.day_start_time ? new Date(summary.day_start_time) : null;
  renderSummary(currentElapsed);
}

export async function runTimerAction(requestFn, refreshAllFn) {
  if (state.isTimerActionInFlight) return;
  state.isTimerActionInFlight = true;
  applyActionButtonsState();
  try {
    await requestFn();
    await refreshAllFn();
  } catch (err) {
    await refreshAllFn();
    alert(err.message);
  } finally {
    state.isTimerActionInFlight = false;
    applyActionButtonsState();
  }
}