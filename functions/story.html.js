// ============================================================
// functions/story.html.js — Decision #109 + #116 + #118: Cloudflare Pages
// Function bơm Open Graph ĐỘNG cho Trang Truyện (/story.html?id=...
// và /story qua functions/story.js).
//
// Bot Facebook/Zalo/Telegram/Discord/Twitter không chạy JS nên không
// đọc được meta phía client — hàm này lấy HTML gốc, truy vấn
// Supabase REST (timeout 2.5s) rồi thay title/OG/Twitter/JSON-LD Book.
// Có id là bơm ngay (kèm Cache-Control s-maxage) cho cả bot lẫn người.
//
// #116 (chống trắng trang tuyệt đối): HTML gốc luôn qua
// fetchOriginalHtml() (context.next() -> ASSETS.fetch -> thử lại đuôi
// .html cho pretty URL); chỉ bơm SEO khi asset 200 + text/html + body
// không rỗng, ngược lại trả nguyên response gốc; mọi lỗi/timeout
// fallback HTML gốc ngay — không bao giờ body rỗng/500/404 giả tạo.
//
// #118: bảng stories không có cột updated_at (schema gốc chỉ có
// created_at) — select cũ chứa updated_at khiến REST trả 400 và OG
// không bao giờ được bơm. Nay chọn created_at, JSON-LD dateModified
// lấy theo created_at (gần nhất với dữ liệu thật hiện có).
// ============================================================

import {
  SITE_ORIGIN, DEFAULT_OG_IMAGE, SEO_CACHE_CONTROL,
  cleanText, absoluteImage, fetchSupabaseRest, injectSeo,
  fetchOriginalHtml, htmlNotFoundResponse,
} from './_seo.js';

async function fetchStoryRow(env, id) {
  const rows = await fetchSupabaseRest(
    env,
    `stories?select=id,title,description,cover_url,author_name,genre,created_at&id=eq.${encodeURIComponent(id)}&limit=1`,
  );
  return Array.isArray(rows) && rows[0] ? rows[0] : null;
}

export async function onRequestGet(context) {
  const { request, env } = context;

  const original = await fetchOriginalHtml(context);
  if (!original) return htmlNotFoundResponse();

  try {
    const contentType = String(original.headers.get('content-type') || '').toLowerCase();
    if (original.status !== 200 || !contentType.includes('text/html')) return original;

    const url = new URL(request.url);
    const id = url.searchParams.get('id') || url.searchParams.get('storyId') || url.searchParams.get('story') || '';
    if (!id) return original;

    const story = await fetchStoryRow(env, id);
    if (!story?.title) return original;

    const html = await original.clone().text();
    if (!html || !/<html[\s>]/i.test(html)) return original;

    const pageUrl = `${SITE_ORIGIN}/story.html?id=${encodeURIComponent(id)}`;
    const title = `${story.title} — Tài Văn Các`;
    const description = cleanText(story.description, 160)
      || `Đọc "${story.title}" trên Tài Văn Các — truyện chữ trực tuyến miễn phí.`;
    const image = absoluteImage(story.cover_url) || DEFAULT_OG_IMAGE;
    const jsonLd = {
      '@context': 'https://schema.org',
      '@type': 'Book',
      name: story.title,
      author: story.author_name ? { '@type': 'Person', name: story.author_name } : undefined,
      description,
      image,
      url: pageUrl,
      inLanguage: 'vi',
      ...(story.genre ? { genre: story.genre } : {}),
      ...(story.created_at ? { dateModified: story.created_at } : {}),
    };

    const out = injectSeo(html, { title, description, image, url: pageUrl, type: 'article', jsonLd });
    if (!out || !/<html[\s>]/i.test(out)) return original;

    const headers = new Headers(original.headers);
    headers.set('content-type', 'text/html; charset=utf-8');
    headers.set('cache-control', SEO_CACHE_CONTROL);
    return new Response(out, { status: original.status, headers });
  } catch (e) {
    console.warn('[seo/story] Bơm OG lỗi, trả HTML gốc:', e);
    return original;
  }
}
