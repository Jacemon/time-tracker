import { state } from './state.js';
import { getBrowserTimezone } from './utils.js';
import { t } from './i18n.js';

let onUnauthorized = () => {};

export function setUnauthorizedHandler(fn) {
  onUnauthorized = fn;
}

export async function apiRequest(url, method = 'GET', body = null, retries = 1) {
  const headers = { 'Content-Type': 'application/json' };
  if (state.token) {
    headers['Authorization'] = `Bearer ${state.token}`;
  }
  const options = {
    method,
    headers,
    cache: 'no-store',
    keepalive: method !== 'GET'
  };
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
    throw new Error(t('errNetwork'));
  }

  if (res.status === 401) {
    onUnauthorized();
    return null;
  }
  if (res.status === 204) {
    return null;
  }

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.detail || t('errRequest'));
  }
  return data;
}

export function parseJwt(token) {
  const parts = token.split('.');
  const base64Url = parts.at(1);
  const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
  return JSON.parse(atob(base64));
}

export async function loadSettingsData() {
  const [settings, norms] = await Promise.all([
    apiRequest('/settings'),
    apiRequest('/settings/daily-norms')
  ]);

  if (settings) {
    state.userSettings = settings;
    const browserTz = getBrowserTimezone();
    if (state.userSettings.timezone_auto && browserTz && browserTz !== state.userSettings.timezone) {
      try {
        const updated = await apiRequest('/settings', 'PUT', {
          default_work_minutes: state.userSettings.default_work_minutes,
          default_break_minutes: state.userSettings.default_break_minutes,
          weekend_days: state.userSettings.weekend_days,
          timezone: browserTz
        });
        if (updated) {
          state.userSettings = updated;
        }
      } catch (err) {
        // оставляем текущую таймзону, если синхронизация не удалась
      }
    }
  }

  state.dailyNormsMap.clear();
  if (norms) {
    norms.forEach(n => {
      state.dailyNormsMap.set(n.date_str, {
        work_minutes: n.work_minutes,
        break_minutes: n.break_minutes
      });
    });
  }
}