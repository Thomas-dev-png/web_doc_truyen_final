// ============================================================
// functions/story.js — Decision #116: route pretty URL /story dùng
// chung handler bơm OG với /story.html (functions/story.html.js).
// Cả /story?id=... lẫn /story.html?id=... đều giữ nguyên
// searchParams và nhận đúng nội dung story.html nguyên vẹn.
// ============================================================

export { onRequestGet } from './story.html.js';
