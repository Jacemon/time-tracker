import { state } from './state.js';
import { formatDuration, formatSignedDuration, getDateKey, getNormForDate } from './utils.js';

const WEEKDAY_NAMES_RU = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];

function formatHoursDecimal(ms) {
  return (ms / 3600000).toFixed(2).replace('.', ',');
}

function escapeCsvCell(value) {
  const str = String(value ?? '');
  if (str.includes(';') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildCsvContent(rows) {
  const csvLines = rows.map(row => row.map(escapeCsvCell).join(';'));
  return '\uFEFF' + csvLines.join('\r\n');
}

function triggerCsvDownload(csvText, filename) {
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function filterSessionsByDateRange(fromStr, toStr) {
  const now = new Date();
  const sorted = [...state.cachedSessions].sort(
    (a, b) => new Date(a.start_time).getTime() - new Date(b.start_time).getTime()
  );

  return sorted.filter(s => {
    const startDate = new Date(s.start_time);
    const dateKey = getDateKey(startDate);
    return dateKey >= fromStr && dateKey <= toStr;
  }).map(s => {
    const start = new Date(s.start_time);
    const end = s.end_time ? new Date(s.end_time) : now;
    const durationMs = Math.max(0, end - start);
    return {
      ...s,
      startDate: start,
      endDate: end,
      isOngoing: !s.end_time,
      dateKey: getDateKey(start),
      durationMs
    };
  });
}

function buildDailySummaryRows(items) {
  const header = [
    'Дата',
    'День недели',
    'Работа',
    'Перерывы',
    'Всего',
    'Норма дня',
    'Баланс',
    'Работа (ч)',
    'Всего (ч)'
  ];

  const daysMap = new Map();
  items.forEach(item => {
    if (!daysMap.has(item.dateKey)) {
      daysMap.set(item.dateKey, {
        dateKey: item.dateKey,
        date: item.startDate,
        workMs: 0,
        breakMs: 0
      });
    }
    const day = daysMap.get(item.dateKey);
    if (item.session_type === 'WORK') {
      day.workMs += item.durationMs;
    } else {
      day.breakMs += item.durationMs;
    }
  });

  let totalWorkMs = 0;
  let totalBreakMs = 0;
  let totalNormMs = 0;
  let totalBalanceMs = 0;

  const dataRows = Array.from(daysMap.values()).map(day => {
    const totalMs = day.workMs + day.breakMs;
    const norm = getNormForDate(day.date);
    const normMs = (norm.work_minutes + norm.break_minutes) * 60000;
    const balanceMs = totalMs - normMs;

    totalWorkMs += day.workMs;
    totalBreakMs += day.breakMs;
    totalNormMs += normMs;
    totalBalanceMs += balanceMs;

    return [
      day.dateKey,
      WEEKDAY_NAMES_RU[day.date.getDay()],
      formatDuration(day.workMs),
      formatDuration(day.breakMs),
      formatDuration(totalMs),
      formatDuration(normMs),
      formatSignedDuration(balanceMs),
      formatHoursDecimal(day.workMs),
      formatHoursDecimal(totalMs)
    ];
  });

  const grandTotalMs = totalWorkMs + totalBreakMs;
  const totalRow = [
    'ИТОГО',
    `${dataRows.length} дн.`,
    formatDuration(totalWorkMs),
    formatDuration(totalBreakMs),
    formatDuration(grandTotalMs),
    formatDuration(totalNormMs),
    formatSignedDuration(totalBalanceMs),
    formatHoursDecimal(totalWorkMs),
    formatHoursDecimal(grandTotalMs)
  ];

  return [header, ...dataRows, totalRow];
}

function buildDetailedSessionRows(items) {
  const header = [
    'Дата',
    'День недели',
    'Тип',
    'Начало',
    'Окончание',
    'Длительность',
    'Часы'
  ];

  let totalMs = 0;
  const timeOpts = { hour: '2-digit', minute: '2-digit', second: '2-digit' };

  const dataRows = items.map(item => {
    totalMs += item.durationMs;
    return [
      item.dateKey,
      WEEKDAY_NAMES_RU[item.startDate.getDay()],
      item.session_type === 'WORK' ? 'Работа' : 'Перерыв',
      item.startDate.toLocaleTimeString('ru-RU', timeOpts),
      item.isOngoing ? 'В процессе' : item.endDate.toLocaleTimeString('ru-RU', timeOpts),
      formatDuration(item.durationMs),
      formatHoursDecimal(item.durationMs)
    ];
  });

  const totalRow = [
    'ИТОГО',
    '',
    `${dataRows.length} записей`,
    '',
    '',
    formatDuration(totalMs),
    formatHoursDecimal(totalMs)
  ];

  return [header, ...dataRows, totalRow];
}

export function exportSessionsToCsv({ fromDate, toDate, mode }) {
  const items = filterSessionsByDateRange(fromDate, toDate);
  if (items.length === 0) {
    throw new Error('За выбранный период записей не найдено');
  }

  const rows = mode === 'detailed'
    ? buildDetailedSessionRows(items)
    : buildDailySummaryRows(items);

  const csvContent = buildCsvContent(rows);
  const suffix = mode === 'detailed' ? 'sessions' : 'summary';
  const filename = `time-tracker_${suffix}_${fromDate}_${toDate}.csv`;

  triggerCsvDownload(csvContent, filename);
}