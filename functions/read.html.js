// ============================================================
// functions/read.html.js — Decision #109 + #116: Cloudflare Pages
// Function bơm Open Graph ĐỘNG cho Trang Đọc Chương
// (/read.html?story=...&chapter=... và /read qua functions/read.js).
//
// og:title dạng "Chương X: Tên Chương - Tên Truyện | Tài Văn Các",
// og:description là trích đoạn mở đầu sạch (~160 ký tự) và og:image là
// chính ảnh bìa của bộ truyện.
//
// #116 (chống trắng trang tuyệt đối): HTML gốc luôn được lấy qua
// fetchOriginalHtml() (context.next() -> ASSETS.fetch -> thử lại đuôi
// .html cho pretty URL); chỉ bơm SEO khi asset trả 200 + text/html +
// body không rỗng, ngược lại trả nguyên response gốc. Chapter và
// story được tải song song nên tổng thời gian chờ Supabase <= ~2.5s;
// mọi lỗi/timeout đều fallback nguyên bản HTML gốc ngay lập tức —
// không bao giờ trả body rỗng, 500 hay 404 giả tạo cho trang đọc.
// ============================================================

import {
  SITE_ORIGIN, DEFAULT_OG_IMAGE, SEO_CACHE_CONTROL,
  cleanText, chapterExcerpt, absoluteImage, fetchSupabaseRest, injectSeo,
  fetchOriginalHtml, htmlNotFoundResponse,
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

  const original = await fetchOriginalHtml(context);
  if (!original) return htmlNotFoundResponse();

  try {
    const contentType = String(original.headers.get('content-type') || '').toLowerCase();
    if (original.status !== 200 || !contentType.includes('text/html')) return original;

    const url = new URL(request.url);
    const storyParam = url.searchParams.get('story') || url.searchParams.get('id') || url.searchParams.get('storyId') || '';
    const chapterId = url.searchParams.get('chapter') || url.searchParams.get('chapterId') || '';
    if (!chapterId) return original;

    // Tải chapter + story (theo tham số) song song: tổng thời gian chờ
    // Supabase giữ ở mức ~2.5s như thiết kế #109. Story thật theo
    // chapter.story_id chỉ tải thêm khi tham số story lệch/không có.
    const storySelect = 'id,title,description,cover_url,author_name';
    const [chapter, storyByParam] = await Promise.all([
      fetchRow(env, 'chapters', 'id,story_id,chapter_number,title,content', chapterId),
      storyParam ? fetchRow(env, 'stories', storySelect, storyParam) : Promise.resolve(null),
    ]);
    if (!chapter) return original;

    const storyId = chapter.story_id || storyParam || '';
    let story = storyByParam && storyByParam.title ? storyByParam : null;
    if (!story && storyId && storyId !== storyParam) {
      story = await fetchRow(env, 'stories', storySelect, storyId);
    }
    if (!story?.title) return original;

    const html = await original.clone().text();
    if (!html || !/<html[\s>]/i.test(html)) return original;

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
    if (!out || !/<html[\s>]/i.test(out)) return original;

    const headers = new Headers(original.headers);
    headers.set('content-type', 'text/html; charset=utf-8');
    headers.set('cache-control', SEO_CACHE_CONTROL);
    return new Response(out, { status: original.status, headers });
  } catch (e) {
    console.warn('[seo/read] Bơm OG lỗi, trả HTML gốc:', e);
    return original;
  }
}
