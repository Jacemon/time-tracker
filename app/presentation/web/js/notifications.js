import { state } from './state.js';
import { apiRequest } from './api.js';
import { formatDuration, getDateKey } from './utils.js';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  return Uint8Array.from([...rawData].map(char => char.charCodeAt(0)));
}

export async function subscribeToWebPush() {
  if (!state.token) return;
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;

  const keyData = await apiRequest('/push/vapid-public-key');
  if (!keyData || !keyData.public_key) return;

  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(keyData.public_key)
    });
  }

  const subJson = subscription.toJSON();
  if (!subJson.endpoint || !subJson.keys || !subJson.keys.p256dh || !subJson.keys.auth) return;

  await apiRequest('/push/subscribe', 'POST', {
    endpoint: subJson.endpoint,
    keys: {
      p256dh: subJson.keys.p256dh,
      auth: subJson.keys.auth
    }
  });
}

export function requestNotificationPermissionIfNeeded() {
  if (typeof Notification === 'undefined') return;
  if (Notification.permission === 'granted') {
    subscribeToWebPush().catch(() => {});
    return;
  }
  if (Notification.permission === 'default') {
    Notification.requestPermission()
      .then((permission) => {
        if (permission === 'granted') {
          subscribeToWebPush().catch(() => {});
        }
      })
      .catch(() => {});
  }
}

export async function showNormCompletedNotification(totalSec) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;

  const title = 'Time Tracker: норма выполнена';
  const options = {
    body: `Вы отработали ${formatDuration(totalSec * 1000)}. Можно завершать рабочий день.`,
    icon: '/static/icon.svg',
    badge: '/static/icon.svg',
    tag: 'daily-norm-completed'
  };

  try {
    if ('serviceWorker' in navigator) {
      const registration = await navigator.serviceWorker.getRegistration();
      if (registration && typeof registration.showNotification === 'function') {
        await registration.showNotification(title, options);
        return;
      }
    }
  } catch (err) {
    // fallback на обычный Notification
  }

  try {
    new Notification(title, options);
  } catch (err) {
    // игнорируем, если среда запрещает прямой вызов Notification
  }
}

export function handleNormNotificationState(todayDate, totalNormSec, remainingSec, currentTotalSec) {
  const storageKey = `norm_notified_${getDateKey(todayDate)}`;
  if (totalNormSec <= 0 || remainingSec > 0) {
    localStorage.removeItem(storageKey);
    return;
  }
  if (!state.activeType) {
    return;
  }
  if (localStorage.getItem(storageKey) === '1') {
    return;
  }
  localStorage.setItem(storageKey, '1');
  showNormCompletedNotification(currentTotalSec);
}