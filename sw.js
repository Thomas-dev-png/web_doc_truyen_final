// ============================================================
// sw.js — Service Worker của Tài Văn Các (PWA)
// - Kích hoạt ngay khi có bản mới (skipWaiting + clients.claim)
// - Xử lý notificationclick: bấm vào thông báo hệ thống sẽ focus cửa sổ
//   đang mở (điều hướng tới đúng trang truyện/quản trị) hoặc mở cửa sổ mới.
// Thông báo được hiển thị phía client qua registration.showNotification()
// (kênh Supabase Realtime ở assets/js/layout.js); sự kiện push ở đây chỉ là
// lưới an toàn nếu sau này có máy chủ gửi Web Push thật.
// ============================================================

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

// URL đích từ thông báo: luôn thuộc origin hiện tại, tránh javascript:/link ngoài
function resolveTargetUrl(rawUrl) {
  try {
    const url = new URL(rawUrl || '', self.location.origin);
    if (url.origin !== self.location.origin) return new URL('/index.html', self.location.origin).href;
    return url.href;
  } catch {
    return new URL('/index.html', self.location.origin).href;
  }
}

async function openOrFocusTarget(rawUrl) {
  const target = resolveTargetUrl(rawUrl);
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });

  // Đã có cửa sổ đúng trang đích -> chỉ focus
  for (const client of windows) {
    if (client.url === target && 'focus' in client) return client.focus();
  }
  // Có cửa sổ khác -> điều hướng tới đích rồi focus
  for (const client of windows) {
    if ('navigate' in client && 'focus' in client) {
      await client.navigate(target);
      return client.focus();
    }
  }
  // Chưa có cửa sổ nào -> mở mới
  if (self.clients.openWindow) return self.clients.openWindow(target);
  return null;
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data?.url || '/index.html';
  event.waitUntil(openOrFocusTarget(url));
});

// Lưới an toàn cho Web Push (hiện đăng ký hiển thị trực tiếp từ trang qua
// registration.showNotification nên luồng chính không phụ thuộc sự kiện này)
self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { payload = {}; }
  const title = payload.title || 'Tài Văn Các';
  event.waitUntil(self.registration.showNotification(title, {
    body: payload.message || payload.body || '',
    tag: payload.id || undefined,
    icon: '/assets/pwa/icon-192.png',
    badge: '/assets/pwa/icon-192.png',
    data: { url: payload.url || '/index.html' },
  }));
});
