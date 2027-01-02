// ============================================================
// functions/_seo.js — Decision #109: helper dùng chung cho Cloudflare
// Pages Functions bơm Open Graph động (story.html.js / read.html.js).
// File bắt đầu bằng "_" không bị coi là route của Pages Functions.
//
// An toàn tuyệt đối: mọi lỗi (thiếu id, Supabase lỗi, quá 2.5s) đều
// fallback nguyên bản HTML gốc — không bao giờ trả 500 do phần SEO.
// ============================================================

export const SITE_ORIGIN = 'https://taivancac.pages.dev';
export const DEFAULT_OG_IMAGE = `${SITE_ORIGIN}/assets/img/og-default.jpg`;
export const SEO_TIMEOUT_MS = 2500;
export const SEO_CACHE_CONTROL = 'public, s-maxage=300, stale-while-revalidate=600';

// Đồng bộ với assets/js/config.js (publishable key vốn public, bảo mật
// do RLS). Biến môi trường trên Cloudflare luôn được ưu tiên hơn.
const FALLBACK_SUPABASE_URL = 'https://znpjnrjhrsuxxfdxbofl.supabase.co';
const FALLBACK_SUPABASE_KEY = 'sb_publishable_Gn4Vacii2p23rGqGMt-fPw_ot5PKdDb';

// Escape cho nội dung thuộc tính HTML (trong dấu ngoặc kép).
export function escAttr(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Escape cho văn bản thuần (thẻ <title>).
export function escText(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// Rút gọn văn bản mô tả xuống <= max ký tự: gỡ thẻ HTML + marker markdown,
// gộp khoảng trắng, cắt bằng dấu …; dùng cho og:description + JSON-LD.
export function cleanText(value, max = 160) {
  const text = String(value ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[*_`#>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

// Trích đoạn mở đầu từ nội dung chương: chương chat lưu JSON mảng
// [{ type, text }] -> nối các text; chương văn xuôi -> làm sạch trực tiếp.
export function chapterExcerpt(content, max = 160) {
  const raw = String(content ?? '');
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const joined = parsed.map((m) => (m && typeof m.text === 'string' ? m.text : '')).join(' ');
      const cleaned = cleanText(joined, max);
      if (cleaned) return cleaned;
    }
  } catch { /* không phải JSON -> coi là văn xuôi bên dưới */ }
  return cleanText(raw, max);
}

// Chuẩn hoá URL ảnh bìa thành tuyệt đối (bot mạng xã hội bắt buộc).
export function absoluteImage(image) {
  const value = String(image ?? '').trim();
  if (!value) return '';
  if (/^https?:\/\//i.test(value) || value.startsWith('data:')) return value;
  return value.startsWith('/') ? `${SITE_ORIGIN}${value}` : `${SITE_ORIGIN}/${value}`;
}

// Gọi Supabase REST (PostgREST) với timeout cứng 2.5s qua AbortController.
// Trả dữ liệu JSON hoặc null khi lỗi/timeout — không bao giờ throw.
export async function fetchSupabaseRest(env, path) {
  const base = String(env?.SUPABASE_URL || FALLBACK_SUPABASE_URL).replace(/\/+$/, '');
  const key = env?.SUPABASE_ANON_KEY || env?.SUPABASE_PUBLISHABLE_KEY || FALLBACK_SUPABASE_KEY;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEO_TIMEOUT_MS);
  try {
    const res = await fetch(`${base}/rest/v1/${path}`, {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      console.warn('[seo] Supabase REST lỗi HTTP', res.status, String(path).split('?')[0]);
      return null;
    }
    return await res.json();
  } catch (e) {
    console.warn('[seo] Không lấy được dữ liệu Supabase (timeout/lỗi mạng):', e?.name || e);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function jsonLdScript(data) {
  // \u003c tránh đóng thẻ </script> sớm khi dữ liệu chứa "<".
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
}

// Bơm/thay các thẻ SEO vào HTML gốc: thẻ đã có trong head thì thay nội
// dung, thẻ chưa có thì chèn trước </head> (kèm khối JSON-LD nếu có).
export function injectSeo(html, { title, description, image, url, type = 'article', jsonLd = null } = {}) {
  let out = String(html);
  const missing = [];
  // Hàm thay thế (không phải chuỗi) để tiêu đề/mô tả chứa $& $' $$ từ dữ
  // liệu truyện không bị String.replace diễn giải thành mẫu đặc biệt
  // làm hỏng cấu trúc HTML (#116).
  const swap = (pattern, replacement) => {
    if (pattern.test(out)) out = out.replace(pattern, () => replacement);
    else missing.push(replacement);
  };

  if (title) {
    swap(/<title[^>]*>[\s\S]*?<\/title>/i, `<title>${escText(title)}</title>`);
    swap(/<meta\s+property="og:title"[^>]*>/i, `<meta property="og:title" content="${escAttr(title)}" />`);
    swap(/<meta\s+name="twitter:title"[^>]*>/i, `<meta name="twitter:title" content="${escAttr(title)}" />`);
  }
  if (description) {
    swap(/<meta\s+name="description"[^>]*>/i, `<meta name="description" content="${escAttr(description)}" />`);
    swap(/<meta\s+property="og:description"[^>]*>/i, `<meta property="og:description" content="${escAttr(description)}" />`);
    swap(/<meta\s+name="twitter:description"[^>]*>/i, `<meta name="twitter:description" content="${escAttr(description)}" />`);
  }
  if (image) {
    swap(/<meta\s+property="og:image"[^>]*>/i, `<meta property="og:image" content="${escAttr(image)}" />`);
    swap(/<meta\s+name="twitter:image"[^>]*>/i, `<meta name="twitter:image" content="${escAttr(image)}" />`);
  }
  if (type) {
    swap(/<meta\s+property="og:type"[^>]*>/i, `<meta property="og:type" content="${escAttr(type)}" />`);
  }
  if (url) {
    swap(/<meta\s+property="og:url"[^>]*>/i, `<meta property="og:url" content="${escAttr(url)}" />`);
    swap(/<link\s+rel="canonical"[^>]*>/i, `<link rel="canonical" href="${escAttr(url)}" />`);
  }
  if (jsonLd) missing.push(jsonLdScript(jsonLd));

  if (missing.length) {
    const block = `${missing.join('\n  ')}\n`;
    // Cũng phải dùng hàm thay thế: khối chèn chứa $& / $' từ dữ liệu truyện
    // sẽ lại phá HTML nếu dùng chuỗi thay thế (#116).
    out = /<\/head>/i.test(out) ? out.replace(/<\/head>/i, () => `${block}</head>`) : `${block}${out}`;
  }
  return out;
}

// ============================================================
// Lấy HTML gốc cho Pages Functions SEO (#116): ưu tiên
// context.next() — đi qua pipeline phục vụ asset của Pages nên cả
// /read lẫn /read.html đều về đúng file; lỗi/thiếu thì thử
// env.ASSETS.fetch(request), rồi thử lại với đuôi .html (pretty URL).
// Trả null khi mọi đường đều thất bại — caller tự trả trang lỗi HTML.
// ============================================================
export async function fetchOriginalHtml(context) {
  const { request, env } = context || {};
  try {
    if (typeof context?.next === 'function') {
      const res = await context.next();
      if (res && res.status === 200) return res;
    }
  } catch (e) {
    console.warn('[seo] context.next() lỗi, thử ASSETS.fetch:', e?.name || e);
  }
  try {
    if (env?.ASSETS?.fetch) {
      const res = await env.ASSETS.fetch(request);
      if (res && res.status === 200) return res;
      try {
        const url = new URL(request.url);
        if (!url.pathname.toLowerCase().endsWith('.html')) {
          const retryUrl = new URL(request.url);
          retryUrl.pathname = `${url.pathname.replace(/\/+$/, '')}.html`;
          const retry = await env.ASSETS.fetch(new Request(retryUrl.toString(), request));
          if (retry && retry.status === 200) return retry;
        }
      } catch { /* thử lại .html lỗi thì giữ nguyên response đầu */ }
      return res || null;
    }
  } catch (e) {
    console.warn('[seo] ASSETS.fetch lỗi:', e?.name || e);
  }
  return null;
}

// Trang lỗi HTML tối giản khi asset gốc thật sự không tồn tại (#116) —
// không bao giờ trả body rỗng hay text trơ khiến người dùng tưởng trắng trang.
export function htmlNotFoundResponse() {
  const html = '<!doctype html><html lang="vi"><head><meta charset="utf-8" />'
    + '<meta name="viewport" content="width=device-width, initial-scale=1" />'
    + '<title>Không tìm thấy trang | Tài Văn Các</title></head>'
    + '<body style="font-family:system-ui,sans-serif;padding:3rem 1rem;text-align:center;color:#444">'
    + '<p style="font-size:1.1rem;font-weight:600">Không tìm thấy trang này.</p>'
    + '<p><a href="/" style="color:#b85c48">Quay về trang chủ</a></p>'
    + '</body></html>';
  return new Response(html, {
    status: 404,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });
}
