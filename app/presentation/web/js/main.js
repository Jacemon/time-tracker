import { state, dom } from './state.js';
import { apiRequest, parseJwt, loadSettingsData, setUnauthorizedHandler } from './api.js';
import { populateTimezoneOptions } from './utils.js';
import { requestNotificationPermissionIfNeeded, subscribeToWebPush } from './notifications.js';
import { setUIState, loadSummary, runTimerAction } from './timer.js';
import {
  renderStats,
  loadHistory,
  loadMoreHistoryDays,
  setHistoryRefreshHandler
} from './history.js';
import {
  openSettingsModal,
  openAddModal,
  openExportModal,
  bindModalEvents,
  setModalRefreshHandler
} from './modals.js';
import { t, getLang, setLang, applyTranslations } from './i18n.js';

function logout() {
  state.token = null;
  localStorage.removeItem('token');
  clearInterval(state.timerInterval);
  clearInterval(state.syncInterval);
  dom.authSection.classList.remove('hidden');
  dom.appSection.classList.add('hidden');
}

async function handleAuth(endpoint) {
  dom.authError.textContent = '';
  const username = document.getElementById('username').value.trim();
  const password = document.getElementById('password').value.trim();

  if (!username || !password) {
    dom.authError.textContent = t('errEnterCredentials');
    return;
  }

  try {
    const data = await apiRequest(`/auth/${endpoint}`, 'POST', { username, password });
    if (data && data.access_token) {
      state.token = data.access_token;
      localStorage.setItem('token', state.token);
      initApp();
    }
  } catch (err) {
    dom.authError.textContent = err.message;
  }
}

function switchTab(tab) {
  if (tab === 'stats') {
    dom.tabTimerBtn.classList.remove('active');
    dom.tabStatsBtn.classList.add('active');
    dom.viewTimer.classList.add('hidden');
    dom.viewStats.classList.remove('hidden');
    renderStats(state.cachedSessions);
  } else {
    dom.tabStatsBtn.classList.remove('active');
    dom.tabTimerBtn.classList.add('active');
    dom.viewStats.classList.add('hidden');
    dom.viewTimer.classList.remove('hidden');
  }
}

async function refreshAll() {
  if (!state.token) return;
  const gen = ++state.syncGeneration;

  const [, statusData] = await Promise.all([
    loadSettingsData(),
    apiRequest('/timer/status')
  ]);

  if (!state.token || gen !== state.syncGeneration) return;
  setUIState(statusData ? statusData.active_session : null);

  await loadSummary();
  if (!state.token || gen !== state.syncGeneration) return;

  await loadHistory(true);
}

function startPeriodicSync() {
  clearInterval(state.syncInterval);
  state.syncInterval = setInterval(async () => {
    if (!state.token || document.hidden || state.isTimerActionInFlight) return;
    const gen = state.syncGeneration;
    try {
      const statusData = await apiRequest('/timer/status');
      if (!state.token || document.hidden || state.isTimerActionInFlight || gen !== state.syncGeneration) {
        return;
      }
      const serverSession = statusData ? statusData.active_session : null;
      const serverStartMs = serverSession ? new Date(serverSession.start_time).getTime() : null;
      const localStartMs = state.activeStartTime ? state.activeStartTime.getTime() : null;
      const serverType = serverSession ? serverSession.session_type : null;

      if (serverType !== state.activeType || serverStartMs !== localStartMs) {
        setUIState(serverSession);
        await loadSummary();
        if (gen === state.syncGeneration) {
          await loadHistory(false);
        }
      } else if (state.activeType) {
        await loadSummary();
      }
    } catch (err) {
      // временная сетевая ошибка при фоновой сверке
    }
  }, 30000);
}

function toggleLanguage() {
  const nextLang = getLang() === 'ru' ? 'en' : 'ru';
  setLang(nextLang, () => {
    const authLangBtn = document.getElementById('auth-lang-btn');
    if (authLangBtn) authLangBtn.textContent = nextLang.toUpperCase();
    if (state.token) {
      refreshAll().catch(() => {});
    }
  });
}

async function tryTelegramAutoLogin() {
  const tg = window.Telegram && window.Telegram.WebApp;
  if (!tg || !tg.initData) {
    return false;
  }

  tg.ready();
  tg.expand();

  const logoutBtn = document.getElementById('logout-btn');
  if (logoutBtn) {
    logoutBtn.classList.add('hidden');
  }

  try {
    const data = await apiRequest('/telegram/auth', 'POST', { init_data: tg.initData });
    if (data && data.access_token) {
      state.token = data.access_token;
      localStorage.setItem('token', state.token);
      return true;
    }
  } catch (err) {
    dom.authError.textContent = err.message;
  }
  return false;
}

async function initApp() {
  if (!state.token) {
    dom.authSection.classList.remove('hidden');
    dom.appSection.classList.add('hidden');
    return;
  }

  dom.authSection.classList.add('hidden');
  dom.appSection.classList.remove('hidden');

  try {
    const payload = parseJwt(state.token);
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

setUnauthorizedHandler(logout);
setHistoryRefreshHandler(refreshAll);
setModalRefreshHandler(refreshAll);
bindModalEvents();

let lastWakeUpAt = 0;

function handleAppWakeUp() {
  if (!state.token || state.isTimerActionInFlight) return;
  const now = Date.now();
  if (now - lastWakeUpAt < 1000) return;
  lastWakeUpAt = now;

  clearInterval(state.timerInterval);
  refreshAll().catch(() => {});
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    clearInterval(state.timerInterval);
    return;
  }
  handleAppWakeUp();
});

window.addEventListener('focus', handleAppWakeUp);
window.addEventListener('pageshow', handleAppWakeUp);

if (dom.loadMoreHistoryBtn) {
  dom.loadMoreHistoryBtn.addEventListener('click', loadMoreHistoryDays);
}

dom.tabTimerBtn.addEventListener('click', () => switchTab('timer'));
dom.tabStatsBtn.addEventListener('click', () => switchTab('stats'));

if (dom.prevWeekBtn) {
  dom.prevWeekBtn.addEventListener('click', () => {
    state.weekOffset -= 1;
    state.selectedSplitMonthKey = null;
    renderStats(state.cachedSessions);
  });
}

if (dom.nextWeekBtn) {
  dom.nextWeekBtn.addEventListener('click', () => {
    if (state.weekOffset < 0) {
      state.weekOffset += 1;
      state.selectedSplitMonthKey = null;
      renderStats(state.cachedSessions);
    }
  });
}

if (dom.currentWeekBtn) {
  dom.currentWeekBtn.addEventListener('click', () => {
    state.weekOffset = 0;
    state.selectedSplitMonthKey = null;
    renderStats(state.cachedSessions);
  });
}

document.getElementById('login-btn').addEventListener('click', () => handleAuth('login'));
document.getElementById('register-btn').addEventListener('click', () => handleAuth('register'));
document.getElementById('logout-btn').addEventListener('click', logout);
document.getElementById('add-record-btn').addEventListener('click', openAddModal);
document.getElementById('settings-btn').addEventListener('click', openSettingsModal);
document.getElementById('open-export-btn').addEventListener('click', openExportModal);
document.getElementById('lang-toggle-btn').addEventListener('click', toggleLanguage);
document.getElementById('auth-lang-btn').addEventListener('click', toggleLanguage);

dom.workBtn.addEventListener('click', () => {
  requestNotificationPermissionIfNeeded();
  runTimerAction(() => apiRequest('/timer/work', 'POST'), refreshAll);
});

dom.breakBtn.addEventListener('click', () => {
  requestNotificationPermissionIfNeeded();
  runTimerAction(() => apiRequest('/timer/break', 'POST'), refreshAll);
});

dom.stopBtn.addEventListener('click', () => {
  runTimerAction(() => apiRequest('/timer/stop', 'POST'), refreshAll);
});

applyTranslations();
const authLangBtn = document.getElementById('auth-lang-btn');
if (authLangBtn) authLangBtn.textContent = getLang().toUpperCase();

async function setupTelegramWebLoginWidget() {
  const tg = window.Telegram && window.Telegram.WebApp;
  if (tg && tg.initData) {
    return;
  }

  const block = document.getElementById('tg-login-block');
  const container = document.getElementById('tg-widget-container');
  if (!block || !container) return;

  window.onTelegramAuth = async (tgUser) => {
    dom.authError.textContent = '';
    try {
      const data = await apiRequest('/telegram/login-widget', 'POST', tgUser);
      if (data && data.access_token) {
        state.token = data.access_token;
        localStorage.setItem('token', state.token);
        initApp();
      }
    } catch (err) {
      dom.authError.textContent = err.message;
    }
  };

  try {
    const cfg = await apiRequest('/telegram/widget-config');
    if (!cfg || !cfg.enabled || !cfg.bot_username) return;

    block.classList.remove('hidden');
    container.innerHTML = '';

    const script = document.createElement('script');
    script.src = 'ПРОТОКОЛ://telegram.org/js/telegram-widget.js?22';
    script.async = true;
    script.setAttribute('data-telegram-login', cfg.bot_username);
    script.setAttribute('data-size', 'large');
    script.setAttribute('data-radius', '8');
    script.setAttribute('data-onauth', 'onTelegramAuth(user)');
    script.setAttribute('data-request-access', 'write');
    container.appendChild(script);
  } catch (err) {
    // Если бот не настроен — блок остаётся скрытым
  }
}

populateTimezoneOptions();
if (window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.initData) {
  tryTelegramAutoLogin().finally(() => {
    initApp();
  });
} else {
  setupTelegramWebLoginWidget();
  initApp();
}