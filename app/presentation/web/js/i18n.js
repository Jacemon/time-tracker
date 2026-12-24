const STORAGE_KEY = 'app_lang';

const TRANSLATIONS = {
  ru: {
    subtitle: 'Учёт рабочего времени и перерывов',
    loginLabel: 'Логин',
    loginPlaceholder: 'Введите логин',
    passwordLabel: 'Пароль',
    passwordPlaceholder: 'Введите пароль',
    loginBtn: 'Войти',
    registerBtn: 'Регистрация',
    orDivider: 'или',
    errEnterCredentials: 'Введите логин и пароль',
    errNetwork: 'Нет соединения с сервером. Проверьте интернет.',
    errRequest: 'Ошибка запроса',

    settingsTitle: 'Настройки',
    logoutBtn: 'Выйти',
    tabTimer: 'Таймер',
    tabStats: 'Статистика',

    statusIdle: 'Не активно',
    statusWork: 'Работа',
    statusBreak: 'Перерыв',
    btnWork: 'Работа',
    btnBreak: 'Перерыв',
    btnStop: 'Стоп',

    todayTitle: 'Сегодня',
    leaveLabel: 'Уход',
    leaveLabelWithBalance: 'Уход (с балансом)',
    leaveWeekend: 'Выходной',
    leaveDone: 'Готово',
    statWork: 'Работа',
    statWorkNorm: 'Работа (норма)',
    statBreaks: 'Перерывы',
    statBreaksNorm: 'Перерывы (норма)',
    statTotal: 'Всего',
    statTotalNorm: 'Всего (норма)',
    statRemaining: 'Осталось',
    statRemainingWithBalance: 'Осталось (с балансом)',

    historyTitle: 'История сессий',
    addRecordBtn: 'Запись',
    loadMoreDaysBtn: 'Показать ещё дни',
    dayToday: 'Сегодня',
    dayYesterday: 'Вчера',
    dayOffBadge: 'Выходной',
    dayNormBtnTitle: 'Норма на этот день',
    shortWork: 'Р',
    shortBreak: 'П',
    nowLabel: 'сейчас',
    editBtnTitle: 'Редактировать',
    deleteBtnTitle: 'Удалить',
    confirmDeleteSession: 'Удалить эту запись?',

    prevWeekTitle: 'Предыдущая неделя',
    nextWeekTitle: 'Следующая неделя',
    returnTodayBtn: 'Сегодня',
    statsWeekTitle: 'За выбранную неделю',
    statsWeekSplitTitle: 'За неделю ({month})',
    statsMonthTitle: 'За {month}',
    statsCurrentMonthTitle: 'За текущий месяц',
    statWeekBalance: 'Баланс недели',
    statMonthBalance: 'Баланс месяца',
    activeDaysLabel: 'Дней с активностью:',

    modalEditTitle: 'Редактировать запись',
    modalAddTitle: 'Добавить запись',
    fieldType: 'Тип',
    fieldStart: 'Начало',
    fieldEnd: 'Окончание (пусто, если активно)',
    btnCancel: 'Отмена',
    btnSave: 'Сохранить',

    modalNormSettingsTitle: 'Настройки нормы',
    fieldWorkPerDay: 'Работа в день',
    fieldBreakPerDay: 'Перерывы в день',
    totalPerDayHint: 'Итого за день: {time}',
    fieldWeekends: 'Выходные дни недели',
    fieldTimezone: 'Часовой пояс',
    autoTimezoneLabel: 'Автоопределение по устройству',
    fieldLanguage: 'Язык интерфейса',
    errSpecifyTimezone: 'Укажите часовой пояс или включите автоопределение',

    modalDayNormTitle: 'Норма на день',
    btnSetDayOff: 'Сделать выходным',
    modalDayNormForTitle: 'Норма на {day}',
    fieldWorkNorm: 'Норма работы',
    fieldBreakNorm: 'Норма перерывов',

    exportCsvBtn: 'Экспорт в CSV',
    modalExportTitle: 'Экспорт в CSV',
    presetCurrentMonth: 'Этот месяц',
    presetPrevMonth: 'Прошлый месяц',
    presetAllTime: 'Всё время',
    fieldFromDate: 'С даты',
    fieldToDate: 'По дату',
    fieldReportFormat: 'Формат отчёта',
    modeSummary: 'Сводка по дням',
    modeDetailed: 'Все сессии',
    btnDownloadCsv: 'Скачать CSV',
    errSelectBothDates: 'Укажите обе даты периода',
    errDateOrder: 'Дата начала не может быть позже даты окончания',
    errNoSessionsInRange: 'За выбранный период записей не найдено',

    notifTitle: 'Time Tracker: норма выполнена',
    notifBody: 'Вы отработали {time}. Можно завершать рабочий день.',

    unitHourShort: 'ч',
    unitMinShort: 'м',
    weekdaysShortMon: ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'],
    weekdaysShortSun: ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'],

    csvSummaryHeaders: ['Дата', 'День недели', 'Работа', 'Перерывы', 'Всего', 'Норма дня', 'Баланс', 'Работа (ч)', 'Всего (ч)'],
    csvDetailedHeaders: ['Дата', 'День недели', 'Тип', 'Начало', 'Окончание', 'Длительность', 'Часы'],
    csvTotalLabel: 'ИТОГО',
    csvDaysCount: '{count} дн.',
    csvRecordsCount: '{count} записей',
    csvOngoing: 'В процессе'
  },

  en: {
    subtitle: 'Work & break time tracking',
    loginLabel: 'Username',
    loginPlaceholder: 'Enter username',
    passwordLabel: 'Password',
    passwordPlaceholder: 'Enter password',
    loginBtn: 'Sign in',
    registerBtn: 'Register',
    orDivider: 'or',
    errEnterCredentials: 'Please enter username and password',
    errNetwork: 'Cannot connect to server. Check your internet.',
    errRequest: 'Request error',

    settingsTitle: 'Settings',
    logoutBtn: 'Log out',
    tabTimer: 'Timer',
    tabStats: 'Statistics',

    statusIdle: 'Idle',
    statusWork: 'Work',
    statusBreak: 'Break',
    btnWork: 'Work',
    btnBreak: 'Break',
    btnStop: 'Stop',

    todayTitle: 'Today',
    leaveLabel: 'Leave',
    leaveLabelWithBalance: 'Leave (with balance)',
    leaveWeekend: 'Day off',
    leaveDone: 'Done',
    statWork: 'Work',
    statWorkNorm: 'Work (norm)',
    statBreaks: 'Breaks',
    statBreaksNorm: 'Breaks (norm)',
    statTotal: 'Total',
    statTotalNorm: 'Total (norm)',
    statRemaining: 'Remaining',
    statRemainingWithBalance: 'Remaining (with balance)',

    historyTitle: 'Session history',
    addRecordBtn: 'Add entry',
    loadMoreDaysBtn: 'Show more days',
    dayToday: 'Today',
    dayYesterday: 'Yesterday',
    dayOffBadge: 'Day off',
    dayNormBtnTitle: 'Daily target for this day',
    shortWork: 'W',
    shortBreak: 'B',
    nowLabel: 'now',
    editBtnTitle: 'Edit',
    deleteBtnTitle: 'Delete',
    confirmDeleteSession: 'Delete this entry?',

    prevWeekTitle: 'Previous week',
    nextWeekTitle: 'Next week',
    returnTodayBtn: 'Today',
    statsWeekTitle: 'Selected week',
    statsWeekSplitTitle: 'Week ({month})',
    statsMonthTitle: '{month}',
    statsCurrentMonthTitle: 'Current month',
    statWeekBalance: 'Week balance',
    statMonthBalance: 'Month balance',
    activeDaysLabel: 'Active days:',

    modalEditTitle: 'Edit entry',
    modalAddTitle: 'Add entry',
    fieldType: 'Type',
    fieldStart: 'Start',
    fieldEnd: 'End (empty if active)',
    btnCancel: 'Cancel',
    btnSave: 'Save',

    modalNormSettingsTitle: 'Daily Target Settings',
    fieldWorkPerDay: 'Work per day',
    fieldBreakPerDay: 'Breaks per day',
    totalPerDayHint: 'Daily total: {time}',
    fieldWeekends: 'Weekend days',
    fieldTimezone: 'Timezone',
    autoTimezoneLabel: 'Auto-detect from device',
    fieldLanguage: 'Language',
    errSpecifyTimezone: 'Select a timezone or enable auto-detect',

    modalDayNormTitle: 'Daily target',
    btnSetDayOff: 'Set as Day Off',
    modalDayNormForTitle: 'Target for {day}',
    fieldWorkNorm: 'Work target',
    fieldBreakNorm: 'Break target',

    exportCsvBtn: 'Export CSV',
    modalExportTitle: 'Export CSV',
    presetCurrentMonth: 'This month',
    presetPrevMonth: 'Last month',
    presetAllTime: 'All time',
    fieldFromDate: 'From date',
    fieldToDate: 'To date',
    fieldReportFormat: 'Report format',
    modeSummary: 'Daily summary',
    modeDetailed: 'All sessions',
    btnDownloadCsv: 'Download CSV',
    errSelectBothDates: 'Please select both dates',
    errDateOrder: 'Start date cannot be later than end date',
    errNoSessionsInRange: 'No records found for selected period',

    notifTitle: 'Time Tracker: daily target reached',
    notifBody: 'You have logged {time}. You can wrap up for today.',

    unitHourShort: 'h',
    unitMinShort: 'm',
    weekdaysShortMon: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    weekdaysShortSun: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],

    csvSummaryHeaders: ['Date', 'Weekday', 'Work', 'Breaks', 'Total', 'Daily Target', 'Balance', 'Work (h)', 'Total (h)'],
    csvDetailedHeaders: ['Date', 'Weekday', 'Type', 'Start', 'End', 'Duration', 'Hours'],
    csvTotalLabel: 'TOTAL',
    csvDaysCount: '{count} d.',
    csvRecordsCount: '{count} entries',
    csvOngoing: 'Ongoing'
  }
};

function detectInitialLang() {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved === 'ru' || saved === 'en') return saved;
  const navLang = (navigator.language || '').toLowerCase();
  return navLang.startsWith('ru') ? 'ru' : 'en';
}

let currentLang = detectInitialLang();

export function getLang() {
  return currentLang;
}

export function getLocale() {
  return currentLang === 'ru' ? 'ru-RU' : 'en-GB';
}

export function t(key, params = {}) {
  const dict = TRANSLATIONS[currentLang] || TRANSLATIONS.ru;
  let val = dict[key] !== undefined ? dict[key] : (TRANSLATIONS.ru[key] ?? key);
  if (typeof val === 'string') {
    Object.entries(params).forEach(([k, v]) => {
      val = val.replaceAll(`{${k}}`, String(v));
    });
  }
  return val;
}

export function applyTranslations() {
  document.documentElement.lang = currentLang;

  document.querySelectorAll('[data-i18n]').forEach(el => {
    const key = el.dataset.i18n;
    el.textContent = t(key);
  });

  document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
    const key = el.dataset.i18nPlaceholder;
    el.placeholder = t(key);
  });

  document.querySelectorAll('[data-i18n-title]').forEach(el => {
    const key = el.dataset.i18nTitle;
    el.title = t(key);
  });

  const weekdays = t('weekdaysShortMon');
  document.querySelectorAll('#set-weekends .day-pill span').forEach((span, idx) => {
    if (weekdays[idx]) {
      span.textContent = weekdays[idx];
    }
  });

  const langToggleBtn = document.getElementById('lang-toggle-btn');
  if (langToggleBtn) {
    langToggleBtn.textContent = currentLang.toUpperCase();
  }

  const setLangSelect = document.getElementById('set-language');
  if (setLangSelect) {
    setLangSelect.value = currentLang;
  }
}

export function setLang(lang, onLanguageChanged = null) {
  if (lang !== 'ru' && lang !== 'en') return;
  currentLang = lang;
  localStorage.setItem(STORAGE_KEY, lang);
  applyTranslations();
  if (typeof onLanguageChanged === 'function') {
    onLanguageChanged();
  }
}