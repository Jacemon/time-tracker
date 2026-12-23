import { state, dom } from './state.js';
import { apiRequest } from './api.js';
import { exportSessionsToCsv } from './export.js';
import { t, getLang, setLang } from './i18n.js';
import {
  minutesToTimeInput,
  getDateKey,
  getNormForDate,
  toLocalInputString,
  formatDayHeader,
  getBrowserTimezone,
  ensureTimezoneOption
} from './utils.js';

let onRefresh = async () => {};

export function setModalRefreshHandler(fn) {
  onRefresh = fn;
}

function setDurationInputs(hoursEl, minutesEl, totalMinutes) {
  const safeTotal = Math.max(0, Math.round(Number(totalMinutes) || 0));
  const h = Math.floor(safeTotal / 60);
  const m = safeTotal % 60;
  hoursEl.value = String(h).padStart(2, '0');
  minutesEl.value = String(m).padStart(2, '0');
}

function readDurationInputs(hoursEl, minutesEl) {
  const rawH = parseInt(hoursEl.value, 10);
  const rawM = parseInt(minutesEl.value, 10);
  const h = Number.isFinite(rawH) ? Math.min(24, Math.max(0, rawH)) : 0;
  const m = Number.isFinite(rawM) ? Math.min(59, Math.max(0, rawM)) : 0;
  return h * 60 + m;
}

function updateSettingsTotalHint() {
  if (!dom.setTotalHint) return;
  const workMins = readDurationInputs(dom.setWorkHoursInput, dom.setWorkMinutesInput);
  const breakMins = readDurationInputs(dom.setBreakHoursInput, dom.setBreakMinutesInput);
  dom.setTotalHint.textContent = t('totalPerDayHint', {
    time: minutesToTimeInput(workMins + breakMins)
  });
}

export function openSettingsModal() {
  dom.settingsError.textContent = '';
  setDurationInputs(dom.setWorkHoursInput, dom.setWorkMinutesInput, state.userSettings.default_work_minutes);
  setDurationInputs(dom.setBreakHoursInput, dom.setBreakMinutesInput, state.userSettings.default_break_minutes);
  updateSettingsTotalHint();

  const checkboxes = document.querySelectorAll('#set-weekends input[type="checkbox"]');
  checkboxes.forEach(cb => {
    cb.checked = state.userSettings.weekend_days.includes(parseInt(cb.value, 10));
  });

  dom.setTimezoneAutoInput.checked = state.userSettings.timezone_auto;
  const targetTz = state.userSettings.timezone_auto
    ? getBrowserTimezone()
    : state.userSettings.timezone;
  ensureTimezoneOption(targetTz);
  dom.setTimezoneInput.disabled = state.userSettings.timezone_auto;

  const langSelect = document.getElementById('set-language');
  if (langSelect) {
    langSelect.value = getLang();
  }

  dom.settingsModal.classList.remove('hidden');
}

export function openDayNormModal(dateObj) {
  state.editingNormDateStr = getDateKey(dateObj);
  dom.dayNormError.textContent = '';
  dom.dayNormTitle.textContent = t('modalDayNormForTitle', { day: formatDayHeader(dateObj) });
  const norm = getNormForDate(dateObj);
  setDurationInputs(dom.dayWorkHoursInput, dom.dayWorkMinutesInput, norm.work_minutes);
  setDurationInputs(dom.dayBreakHoursInput, dom.dayBreakMinutesInput, norm.break_minutes);
  dom.dayNormModal.classList.remove('hidden');
}

export function openAddModal() {
  state.editingSessionId = null;
  dom.modalTitle.textContent = t('modalAddTitle');
  dom.editError.textContent = '';
  dom.editTypeInput.value = 'WORK';

  const now = new Date();
  const hourAgo = new Date(now.getTime() - 3600000);
  dom.editStartInput.value = toLocalInputString(hourAgo.toISOString());
  dom.editEndInput.value = toLocalInputString(now.toISOString());
  dom.editEndInput.disabled = false;
  dom.editModal.classList.remove('hidden');
}

export function openEditModal(session) {
  state.editingSessionId = session.id;
  dom.modalTitle.textContent = t('modalEditTitle');
  dom.editError.textContent = '';
  dom.editTypeInput.value = session.session_type;
  dom.editStartInput.value = toLocalInputString(session.start_time);
  dom.editEndInput.value = session.end_time ? toLocalInputString(session.end_time) : '';
  dom.editEndInput.disabled = !session.end_time;
  dom.editModal.classList.remove('hidden');
}

function applyExportPreset(preset) {
  const now = new Date();
  if (preset === 'current-month') {
    const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
    const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    dom.exportFromDateInput.value = getDateKey(firstDay);
    dom.exportToDateInput.value = getDateKey(lastDay);
    return;
  }
  if (preset === 'prev-month') {
    const firstDay = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const lastDay = new Date(now.getFullYear(), now.getMonth(), 0);
    dom.exportFromDateInput.value = getDateKey(firstDay);
    dom.exportToDateInput.value = getDateKey(lastDay);
    return;
  }
  if (preset === 'all-time') {
    if (state.cachedSessions.length === 0) {
      const todayKey = getDateKey(now);
      dom.exportFromDateInput.value = todayKey;
      dom.exportToDateInput.value = todayKey;
      return;
    }
    let minMs = Infinity;
    state.cachedSessions.forEach(s => {
      const ms = new Date(s.start_time).getTime();
      if (ms < minMs) minMs = ms;
    });
    dom.exportFromDateInput.value = getDateKey(new Date(minMs));
    dom.exportToDateInput.value = getDateKey(now);
  }
}

export function openExportModal() {
  dom.exportError.textContent = '';
  if (state.selectedSplitMonthKey) {
    const [yStr, mStr] = state.selectedSplitMonthKey.split('-');
    const year = parseInt(yStr, 10);
    const monthIndex = parseInt(mStr, 10) - 1;
    dom.exportFromDateInput.value = getDateKey(new Date(year, monthIndex, 1));
    dom.exportToDateInput.value = getDateKey(new Date(year, monthIndex + 1, 0));
  } else {
    applyExportPreset('current-month');
  }
  dom.exportModal.classList.remove('hidden');
}

export function bindModalEvents() {
  document.getElementById('cancel-edit-btn').addEventListener('click', () => {
    dom.editModal.classList.add('hidden');
  });

  document.getElementById('save-edit-btn').addEventListener('click', async () => {
    dom.editError.textContent = '';
    try {
      const payload = {
        session_type: dom.editTypeInput.value,
        start_time: new Date(dom.editStartInput.value).toISOString()
      };
      if (!dom.editEndInput.disabled && dom.editEndInput.value) {
        payload.end_time = new Date(dom.editEndInput.value).toISOString();
      }
      if (state.editingSessionId === null) {
        await apiRequest('/timer/sessions', 'POST', payload);
      } else {
        await apiRequest(`/timer/sessions/${state.editingSessionId}`, 'PATCH', payload);
      }
      dom.editModal.classList.add('hidden');
      await onRefresh();
    } catch (err) {
      dom.editError.textContent = err.message;
    }
  });

  document.getElementById('cancel-settings-btn').addEventListener('click', () => {
    dom.settingsModal.classList.add('hidden');
  });

  dom.setTimezoneAutoInput.addEventListener('change', () => {
    dom.setTimezoneInput.disabled = dom.setTimezoneAutoInput.checked;
    if (dom.setTimezoneAutoInput.checked) {
      const browserTz = getBrowserTimezone();
      ensureTimezoneOption(browserTz);
    }
  });

  const langSelect = document.getElementById('set-language');
  if (langSelect) {
    langSelect.addEventListener('change', () => {
      setLang(langSelect.value, () => {
        updateSettingsTotalHint();
        onRefresh();
      });
    });
  }

  document.getElementById('save-settings-btn').addEventListener('click', async () => {
    dom.settingsError.textContent = '';
    const timezoneAuto = dom.setTimezoneAutoInput.checked;
    const timezoneValue = timezoneAuto ? getBrowserTimezone() : dom.setTimezoneInput.value.trim();

    if (!timezoneAuto && !timezoneValue) {
      dom.settingsError.textContent = t('errSpecifyTimezone');
      return;
    }

    try {
      const checkboxes = document.querySelectorAll('#set-weekends input[type="checkbox"]:checked');
      const weekendDays = Array.from(checkboxes).map(cb => parseInt(cb.value, 10));
      const payload = {
        default_work_minutes: readDurationInputs(dom.setWorkHoursInput, dom.setWorkMinutesInput),
        default_break_minutes: readDurationInputs(dom.setBreakHoursInput, dom.setBreakMinutesInput),
        weekend_days: weekendDays,
        timezone: timezoneValue,
        timezone_auto: timezoneAuto
      };
      await apiRequest('/settings', 'PUT', payload);
      dom.settingsModal.classList.add('hidden');
      await onRefresh();
    } catch (err) {
      dom.settingsError.textContent = err.message;
    }
  });

  document.getElementById('cancel-day-norm-btn').addEventListener('click', () => {
    dom.dayNormModal.classList.add('hidden');
  });

  document.getElementById('save-day-norm-btn').addEventListener('click', async () => {
    dom.dayNormError.textContent = '';
    try {
      const payload = {
        date_str: state.editingNormDateStr,
        work_minutes: readDurationInputs(dom.dayWorkHoursInput, dom.dayWorkMinutesInput),
        break_minutes: readDurationInputs(dom.dayBreakHoursInput, dom.dayBreakMinutesInput)
      };
      await apiRequest('/settings/daily-norms', 'PUT', payload);
      dom.dayNormModal.classList.add('hidden');
      await onRefresh();
    } catch (err) {
      dom.dayNormError.textContent = err.message;
    }
  });

  const setDayOffBtn = document.getElementById('set-day-off-btn');
  if (setDayOffBtn) {
    setDayOffBtn.addEventListener('click', async () => {
      dom.dayNormError.textContent = '';
      try {
        await apiRequest('/settings/daily-norms', 'PUT', {
          date_str: state.editingNormDateStr,
          work_minutes: 0,
          break_minutes: 0
        });
        dom.dayNormModal.classList.add('hidden');
        if (onRefresh) await onRefresh();
      } catch (err) {
        dom.dayNormError.textContent = err.message;
      }
    });
  }

  [
    dom.setWorkHoursInput,
    dom.setWorkMinutesInput,
    dom.setBreakHoursInput,
    dom.setBreakMinutesInput
  ].forEach(el => el.addEventListener('input', updateSettingsTotalHint));

  document.getElementById('cancel-export-btn').addEventListener('click', () => {
    dom.exportModal.classList.add('hidden');
  });

  document.querySelectorAll('#export-modal [data-preset]').forEach(btn => {
    btn.addEventListener('click', () => {
      dom.exportError.textContent = '';
      applyExportPreset(btn.dataset.preset);
    });
  });

  document.getElementById('download-csv-btn').addEventListener('click', async () => {
    dom.exportError.textContent = '';
    const fromDate = dom.exportFromDateInput.value;
    const toDate = dom.exportToDateInput.value;
    if (!fromDate || !toDate) {
      dom.exportError.textContent = t('errSelectBothDates');
      return;
    }
    if (fromDate > toDate) {
      dom.exportError.textContent = t('errDateOrder');
      return;
    }
    const modeInput = document.querySelector('input[name="export-mode"]:checked');
    const mode = modeInput ? modeInput.value : 'summary';

    try {
      await exportSessionsToCsv({ fromDate, toDate, mode });
      dom.exportModal.classList.add('hidden');
    } catch (err) {
      dom.exportError.textContent = err.message;
    }
  });

  [dom.editModal, dom.settingsModal, dom.dayNormModal, dom.exportModal].forEach(modalEl => {
    modalEl.addEventListener('click', (e) => {
      if (e.target === modalEl) {
        modalEl.classList.add('hidden');
      }
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      dom.editModal.classList.add('hidden');
      dom.settingsModal.classList.add('hidden');
      dom.dayNormModal.classList.add('hidden');
      dom.exportModal.classList.add('hidden');
    }
  });
}