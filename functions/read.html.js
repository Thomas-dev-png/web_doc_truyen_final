// ============================================================
// functions/read.html.js — Decision #109: Cloudflare Pages Function
// bơm Open Graph ĐỘNG cho Trang Đọc Chương
// (/read.html?story=...&chapter=... và /read).
//
// og:title dạng "Chương X: Tên Chương - Tên Truyện | Tài Văn Các",
// og:description là trích đoạn mở đầu sạch (~160 ký tự) và og:image là
// chính ảnh bìa của bộ truyện. Mọi lỗi/timeout 2.5s đều fallback
// nguyên bản HTML gốc — tuyệt đối không gây 500.
// ============================================================

import {
  SITE_ORIGIN, DEFAULT_OG_IMAGE, SEO_CACHE_CONTROL,
  cleanText, chapterExcerpt, absoluteImage, fetchSupabaseRest, injectSeo,
} from './_seo.js';

async function fetchRow(env, table, select, id) {
  const rows = await fetchSupabaseRest(
    env,
    `${table}?select=${select}&id=eq.${encodeURIComponent(id)}&limit=1`,
  );
  return Array.isArray(rows) && rows[0] ? rows[0] : null;
}

export async function onRequestGet(context) {
  const { request, env } = context;

  let original;
  try {
    original = await env.ASSETS.fetch(request);
  } catch (e) {
    console.warn('[seo/read] ASSETS.fetch lỗi:', e);
    return new Response('Not Found', { status: 404 });
  }

  try {
    const url = new URL(request.url);
    const storyParam = url.searchParams.get('story') || url.searchParams.get('id') || url.searchParams.get('storyId') || '';
    const chapterId = url.searchParams.get('chapter') || url.searchParams.get('chapterId') || '';
    if (!chapterId) return original;

    const chapter = await fetchRow(env, 'chapters', 'id,story_id,chapter_number,title,content', chapterId);
    if (!chapter) return original;

    const storyId = chapter.story_id || storyParam || '';
    const story = storyId
      ? await fetchRow(env, 'stories', 'id,title,description,cover_url,author_name', storyId)
      : null;
    if (!story?.title) return original;

    const html = await original.clone().text();
    const chapterName = String(chapter.title ?? '').trim();
    const chapterLabel = chapterName || `Chương ${chapter.chapter_number}`;
    const title = chapterName
      ? `Chương ${chapter.chapter_number}: ${chapterName} - ${story.title} | Tài Văn Các`
      : `${chapterLabel} - ${story.title} | Tài Văn Các`;
    const description = cleanText(story.description, 160)
      || chapterExcerpt(chapter.content, 160)
      || `Đọc ${chapterLabel} truyện "${story.title}" trên Tài Văn Các.`;
    const image = absoluteImage(story.cover_url) || DEFAULT_OG_IMAGE;
    const pageUrl = `${SITE_ORIGIN}/read.html?story=${encodeURIComponent(storyId)}&chapter=${encodeURIComponent(chapterId)}`;
    const jsonLd = {
      '@context': 'https://schema.org',
      '@type': 'Chapter',
      name: title,
      inLanguage: 'vi',
      description,
      image,
      url: pageUrl,
      isPartOf: {
        '@type': 'Book',
        name: story.title,
        ...(story.author_name ? { author: { '@type': 'Person', name: story.author_name } } : {}),
        url: `${SITE_ORIGIN}/story.html?id=${encodeURIComponent(storyId)}`,
      },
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
    console.warn('[seo/read] Bơm OG lỗi, trả HTML gốc:', e);
    return original;
  }
}
