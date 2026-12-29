// ============================================================
// assets/js/theme.js — Chế độ Sáng/Tối đồng bộ toàn trang
// - Lần đầu mở trang: theo cấu hình hệ thống (prefers-color-scheme)
// - Sau đó: lưu lựa chọn vào localStorage ('truyen_site_theme')
// - Mỗi trang nhúng một đoạn <script> nhỏ trong <head> để bật class
//   'dark' trên <html> TRƯỚC khi trang vẽ (tránh nhấp nháy).
// - Tailwind phải cấu hình `darkMode: 'class'` trong từng trang.
// ============================================================

const THEME_KEY = 'truyen_site_theme';

// Trả về 'light' | 'dark' hiện tại (ưu tiên: đã lưu > hệ thống > sáng)
export function siteTheme() {
  const saved = localStorage.getItem(THEME_KEY);
  if (saved === 'light' || saved === 'dark') return saved;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

// Bật/tắt class 'dark' trên <html>
export function applySiteTheme(theme) {
  document.documentElement.classList.toggle('dark', theme === 'dark');
}

// Chuyển Sáng <-> Tối, lưu lựa chọn, trả về theme mới
export function toggleSiteTheme() {
  const next = siteTheme() === 'dark' ? 'light' : 'dark';
  localStorage.setItem(THEME_KEY, next);
  applySiteTheme(next);
  return next;
}
