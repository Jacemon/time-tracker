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

export function renderSummary(elapsedSeconds = 0) {
  const currentWork = state.baseWorkSeconds + (state.activeType === 'WORK' ? elapsedSeconds : 0);
  const currentBreak = state.baseBreakSeconds + (state.activeType === 'BREAK' ? elapsedSeconds : 0);
  const currentTotal = currentWork + currentBreak;

  dom.todayWorkDisplay.textContent = formatDuration(currentWork * 1000);
  dom.todayBreakDisplay.textContent = formatDuration(currentBreak * 1000);
  dom.todayTotalDisplay.textContent = formatDuration(currentTotal * 1000);

  const nowDate = new Date();
  const todayNorm = getNormForDate(nowDate);
  const workLimitSec = todayNorm.work_minutes * 60;
  const breakLimitSec = todayNorm.break_minutes * 60;
  const totalNormSec = workLimitSec + breakLimitSec;

  const countedBreakSec = Math.min(currentBreak, breakLimitSec);
  const effectiveTotalSec = currentWork + countedBreakSec;
  const excessBreakSec = Math.max(0, currentBreak - breakLimitSec);
  const remainingSec = Math.max(0, totalNormSec - effectiveTotalSec);

  dom.todayRemainingDisplay.textContent = formatDuration(remainingSec * 1000);
  dom.todayRemainingDisplay.classList.toggle('balance-pos', totalNormSec > 0 && remainingSec === 0);

  handleNormNotificationState(nowDate, totalNormSec, remainingSec, effectiveTotalSec);

  if (totalNormSec === 0) {
    dom.estimatedLeaveDisplay.textContent = t('leaveWeekend');
    dom.estimatedLeaveDisplay.className = 'leave-value done';
  } else if (remainingSec === 0) {
    dom.estimatedLeaveDisplay.textContent = t('leaveDone');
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

  const isWorkOver = workLimitSec > 0 && currentWork > workLimitSec;
  const isBreakOver = breakLimitSec > 0 && currentBreak > breakLimitSec;
  dom.todayWorkDisplay.className = `work-text${isWorkOver ? ' overtime-text' : ''}`;
  dom.todayBreakDisplay.className = `break-text${isBreakOver ? ' overtime-text' : ''}`;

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