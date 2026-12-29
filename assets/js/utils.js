// ============================================================
// assets/js/utils.js
// Tiện ích dùng chung cho mọi trang.
// ============================================================

// Chống XSS: luôn escape dữ liệu do user nhập trước khi gắn vào HTML.
export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

// Trì hoãn gọi hàm (dùng cho ô tìm kiếm gõ từng phím).
export function debounce(fn, delay = 300) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

// URL các trang (tái sử dụng ở nhiều nơi).
export function storyUrl(id) {
  return `story.html?id=${encodeURIComponent(id)}`;
}

export function readUrl(storyId, chapterId) {
  return `read.html?story=${encodeURIComponent(storyId)}&chapter=${encodeURIComponent(chapterId)}`;
}
