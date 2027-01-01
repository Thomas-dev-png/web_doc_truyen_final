// ============================================================
// assets/js/theme.js — Chế độ Sáng/Tối đồng bộ toàn trang
// - Lần đầu mở trang (chưa lưu lựa chọn): mặc định DARK-FIRST — luôn bật
//   Dark Mode, bất kể cấu hình hệ thống sáng/tối của trình duyệt (#87)
// - Sau đó: lưu lựa chọn vào localStorage ('truyen_site_theme')
// - Mỗi trang nhúng một đoạn <script> nhỏ trong <head> để bật class
//   'dark' trên <html> TRƯỚC khi trang vẽ (tránh nhấp nháy).
// - Tailwind phải cấu hình `darkMode: 'class'` trong từng trang.
// ============================================================

const THEME_KEY = 'truyen_site_theme';

// Trả về 'light' | 'dark' hiện tại (ưu tiên: đã lưu > mặc định Dark-first).
// Người dùng mới chưa từng chọn theme LUÔN được Dark Mode (#87) — không còn
// rơi về Light theo prefers-color-scheme của hệ điều hành nữa.
export function siteTheme() {
  const saved = localStorage.getItem(THEME_KEY);
  if (saved === 'light' || saved === 'dark') return saved;
  return 'dark';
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
