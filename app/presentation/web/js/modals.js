import { state, dom } from './state.js';
import { apiRequest } from './api.js';
import {
  minutesToTimeInput,
  timeInputToMinutes,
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

function updateSettingsTotalHint() {
  if (!dom.setTotalHint) return;
  const workMins = dom.setWorkTimeInput.value ? timeInputToMinutes(dom.setWorkTimeInput.value) : 0;
  const breakMins = dom.setBreakTimeInput.value ? timeInputToMinutes(dom.setBreakTimeInput.value) : 0;
  dom.setTotalHint.textContent = `Итого за день: ${minutesToTimeInput(workMins + breakMins)}`;
}

export function openSettingsModal() {
  dom.settingsError.textContent = '';
  dom.setWorkTimeInput.value = minutesToTimeInput(state.userSettings.default_work_minutes);
  dom.setBreakTimeInput.value = minutesToTimeInput(state.userSettings.default_break_minutes);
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
  dom.settingsModal.classList.remove('hidden');
}

export function openDayNormModal(dateObj) {
  state.editingNormDateStr = getDateKey(dateObj);
  dom.dayNormError.textContent = '';
  dom.dayNormTitle.textContent = `Норма на ${formatDayHeader(dateObj)}`;
  const norm = getNormForDate(dateObj);
  dom.dayWorkTimeInput.value = minutesToTimeInput(norm.work_minutes);
  dom.dayBreakTimeInput.value = minutesToTimeInput(norm.break_minutes);
  dom.dayNormModal.classList.remove('hidden');
}

export function openAddModal() {
  state.editingSessionId = null;
  dom.modalTitle.textContent = 'Добавить запись';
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
  dom.modalTitle.textContent = 'Редактировать запись';
  dom.editError.textContent = '';
  dom.editTypeInput.value = session.session_type;
  dom.editStartInput.value = toLocalInputString(session.start_time);
  dom.editEndInput.value = session.end_time ? toLocalInputString(session.end_time) : '';
  dom.editEndInput.disabled = !session.end_time;
  dom.editModal.classList.remove('hidden');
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

  document.getElementById('save-settings-btn').addEventListener('click', async () => {
    dom.settingsError.textContent = '';
    const timezoneAuto = dom.setTimezoneAutoInput.checked;
    const timezoneValue = timezoneAuto ? getBrowserTimezone() : dom.setTimezoneInput.value.trim();

    if (!timezoneAuto && !timezoneValue) {
      dom.settingsError.textContent = 'Укажите часовой пояс или включите автоопределение';
      return;
    }

    try {
      const checkboxes = document.querySelectorAll('#set-weekends input[type="checkbox"]:checked');
      const weekendDays = Array.from(checkboxes).map(cb => parseInt(cb.value, 10));
      const payload = {
        default_work_minutes: timeInputToMinutes(dom.setWorkTimeInput.value),
        default_break_minutes: timeInputToMinutes(dom.setBreakTimeInput.value),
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
        work_minutes: timeInputToMinutes(dom.dayWorkTimeInput.value),
        break_minutes: timeInputToMinutes(dom.dayBreakTimeInput.value)
      };
      await apiRequest('/settings/daily-norms', 'PUT', payload);
      dom.dayNormModal.classList.add('hidden');
      await onRefresh();
    } catch (err) {
      dom.dayNormError.textContent = err.message;
    }
  });

  dom.setWorkTimeInput.addEventListener('input', updateSettingsTotalHint);
  dom.setBreakTimeInput.addEventListener('input', updateSettingsTotalHint);

  [dom.editModal, dom.settingsModal, dom.dayNormModal].forEach(modalEl => {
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
    }
  });
}