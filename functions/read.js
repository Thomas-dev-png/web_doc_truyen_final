// ============================================================
// functions/read.js — Decision #116: route pretty URL /read dùng
// chung handler bơm OG với /read.html (functions/read.html.js).
// Nhờ vậy cả /read?story=...&chapter=... lẫn /read.html?... đều giữ
// nguyên searchParams và nhận đúng nội dung read.html nguyên vẹn
// (chỉ bổ sung meta OG động khi tải được metadata, còn lại trả
// HTML gốc) — tuyệt đối không trắng trang ở cả hai dạng URL.
// ============================================================

export { onRequestGet } from './read.html.js';
