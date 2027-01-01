// ============================================================
// functions/story.html.js — Decision #109: Cloudflare Pages Function
// bơm Open Graph ĐỘNG cho Trang Truyện (/story.html?id=... và /story).
//
// Bot Facebook/Zalo/Telegram/Discord/Twitter không chạy JS nên không
// đọc được meta phía client — hàm này lấy HTML gốc từ ASSETS, truy vấn
// Supabase REST (timeout 2.5s) rồi thay title/OG/Twitter/JSON-LD Book.
// Có id là bơm ngay (kèm Cache-Control s-maxage) cho cả bot lẫn người;
// mọi lỗi đều fallback nguyên bản HTML gốc, tuyệt đối không gây 500.
// ============================================================

import {
  SITE_ORIGIN, DEFAULT_OG_IMAGE, SEO_CACHE_CONTROL,
  cleanText, absoluteImage, fetchSupabaseRest, injectSeo,
} from './_seo.js';

async function fetchStoryRow(env, id) {
  const rows = await fetchSupabaseRest(
    env,
    `stories?select=id,title,description,cover_url,author_name,genre,updated_at&id=eq.${encodeURIComponent(id)}&limit=1`,
  );
  return Array.isArray(rows) && rows[0] ? rows[0] : null;
}

export async function onRequestGet(context) {
  const { request, env } = context;

  let original;
  try {
    original = await env.ASSETS.fetch(request);
  } catch (e) {
    console.warn('[seo/story] ASSETS.fetch lỗi:', e);
    return new Response('Not Found', { status: 404 });
  }

  try {
    const url = new URL(request.url);
    const id = url.searchParams.get('id') || url.searchParams.get('storyId') || url.searchParams.get('story') || '';
    if (!id) return original;

    const story = await fetchStoryRow(env, id);
    if (!story?.title) return original;

    const html = await original.clone().text();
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
      ...(story.updated_at ? { dateModified: story.updated_at } : {}),
    };

    const out = injectSeo(html, { title, description, image, url: pageUrl, type: 'article', jsonLd });
    return new Response(out, {
      status: 200,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': SEO_CACHE_CONTROL,
      },
    });
  } catch (e) {
    console.warn('[seo/story] Bơm OG lỗi, trả HTML gốc:', e);
    return original;
  }
}
