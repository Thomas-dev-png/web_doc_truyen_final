// ============================================================
// assets/js/home.js  —  logic trang chủ (index.html)
// - Tầng 1: Hero banner tinh gọn (2 nút Khám phá truyện / Bắt đầu sáng tác)
// - Tầng 2: Tủ sách gọn 1 tầng — 2 tab (Đang đọc dở | Đang theo dõi),
//     chỉ hiện khi user có tiến độ đọc / theo dõi (localStorage)
// - Tầng 3: Kho Truyện Chính — card ngang 2 cột (desktop):
//     trái: ảnh bìa 3:4; phải: tên, tác giả, thể loại, trạng thái,
//     số chương, lượt xem, điểm sao, mô tả — 1 nút hành động chính
//     (Đọc ngay / Xem chi tiết) + nút icon Tai nghe nhỏ bên cạnh
// - Bộ lọc & sắp xếp: Thể loại (chips) + Trạng thái + Sắp xếp trên 1 hàng
//   (flex-wrap) + đếm kết quả + Xóa bộ lọc
// - Tầng 4: Bảng Xếp Hạng Tài Văn Các (#85: 4 tab + Bục Vinh Danh Top 1-3 + List 04-09)
// - Tầng 5: Góc Tác Giả (3 đặc quyền) ở cuối trang
// - Tìm kiếm dùng thanh chung của Header (popover desktop / drawer mobile)
// ============================================================

import { mountHeader, mountFooter } from './layout.js';
import { getCurrentUser } from './auth.js';
import { fetchStories, fetchFirstChapters, fetchLatestChaptersBatch, fetchMyProfile, fetchStoryRatingsSummary, fetchActiveEvent, fetchTopStoriesByLikes, fetchTopAuthorRanks, fetchTopStoryIdsByViews, fetchFeaturedStories } from './api.js';
import {
  escapeHtml, storyUrl, readUrl, formatViews, formatDate, GENRES,
  getFollows, removeFollow, getReadingProgress, progressInfo, svgIcon, timeAgo,
  topStoryBadgeHtml, topStoryRankOf, topAuthorStyle, topAuthorBadgeHtml, coverCornerBadgesHtml,
  featuredBadgeHtml, CURATED_TAG_GROUPS, CURATED_TAGS, FEATURED_TAGS, canonicalStoryTag, normalizeStoryTags,
} from './utils.js';

const PAGE_SIZE = 12;
const SHELF_LIMIT = 4; // mỗi tab tủ sách hiển thị tối đa số thẻ để giữ gọn dọc

const state = { search: '', genre: '', progress: '', format: 'all', sort: 'updated', page: 1, tags: [], ratings: {}, leaderboard: null, shelfTab: 'reading' };

// Chuẩn hóa tag về tên chuẩn rồi chữ thường (#131): so khớp không phân
// biệt hoa/thường lẫn đồng nghĩa (đam mỹ == Yaoi == yaoi), phủ cả tag cũ.
function normTag(t) { return canonicalStoryTag(t).toLowerCase(); }

// (#133) Token màu pill thống nhất toàn thanh lọc: thường = nền trung
// tính + viền mảnh; active = MỘT màu nhấn duy nhất (#b85c48) cho mọi nhóm.
const FILTER_BTN_BASE = 'inline-flex min-h-11 shrink-0 items-center justify-center rounded-full border px-3.5 text-xs font-medium transition';
const FILTER_BTN_ON = 'border-transparent bg-[#b85c48] text-white shadow-sm';
const FILTER_BTN_OFF = 'border-stone-300 bg-white text-stone-600 hover:border-[#b85c48] hover:text-[#b85c48] dark:border-white/15 dark:bg-white/5 dark:text-stone-300 dark:hover:text-[#d1745f]';

// (#133) Bỏ emoji khỏi tiêu đề/mô tả ở tầng hiển thị trên card (không sửa
// dữ liệu gốc) để thẻ gọn, nhất quán — gồm cả biến thể VS16 + nối ZWJ.
function stripCardEmoji(text) {
  return String(text ?? '')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// (#133) Tag hiển thị trên card: tối đa 3, ưu tiên tag khớp bộ lọc hiện
// tại (theo tên chuẩn), còn lại theo thứ tự đã lưu; extra = số tag dư.
function pickCardTags(storyTags, activeTags = []) {
  const all = normalizeStoryTags(storyTags);
  const active = new Set((activeTags || []).map((t) => canonicalStoryTag(t).toLowerCase()));
  const matched = all.filter((t) => active.has(t.toLowerCase()));
  const rest = all.filter((t) => !active.has(t.toLowerCase()));
  const ordered = [...matched, ...rest];
  return {
    shown: ordered.slice(0, 3),
    extra: Math.max(0, ordered.length - 3),
    matchedKeys: new Set(matched.map((t) => t.toLowerCase())),
  };
}
let leaderboardTab = 'views';
let topStoryIds = []; // Top 1-3 theo lượt xem (#85) — huy hiệu TOP trên bìa thẻ
let topAuthorRanks = new Map(); // author_id -> hạng Top tác giả (#85)
let requestSeq = 0; // chống response cũ ghi đè response mới khi gõ nhanh

let els = {};

function cacheEls() {
  els = {
    grid: document.getElementById('story-grid'),
    pagination: document.getElementById('pagination'),
    headerPagination: document.getElementById('header-pagination'),
    newStrip: document.getElementById('new-strip'),
    featuredStrip: document.getElementById('featured-strip'),
    meta: document.getElementById('result-meta'),
    genreSelect: document.getElementById('genre-select'),
    statusFilter: document.getElementById('status-filter'),
    formatFilter: document.getElementById('format-filter'),
    sortSelect: document.getElementById('sort-select'),
    clearFilters: document.getElementById('clear-filters'),
    leaderboardTabs: document.getElementById('leaderboard-tabs'),
    leaderboardList: document.getElementById('leaderboard-list'),
    shelf: document.getElementById('shelf'),
    shelfSection: document.getElementById('tu-sach'),
    shelfTabs: document.getElementById('shelf-tabs'),
    heroSignup: document.getElementById('hero-signup'),
    ribbon: document.getElementById('tet-ribbon'),
    ribbonClose: document.getElementById('tet-ribbon-close'),
  };
}

// ------------------------- Render card ngang -------------------------

// Nhãn thời gian tương đối dễ đọc cho truyện/chương mới (#80):
// "Vừa xong" · "20 phút trước" · "3 giờ trước" · "2 ngày trước" ...
function freshTimeLabel(ts) {
  const label = timeAgo(ts);
  return label ? label.charAt(0).toUpperCase() + label.slice(1) : '';
}

// Độ mới của truyện (#80, rút gọn nhãn bìa ở #121): truyện tạo < 24h ->
// 'new' (nhãn MỚI nền #b85c48); cập nhật chương < 24h -> 'chapter' (nhãn
// MỚI nền emerald-600). Chưa đủ dữ kiện -> ''. Nhãn bìa chỉ hiện ở góc
// trên-trái khi truyện KHÔNG có huy hiệu TOP (xem coverCornerBadgesHtml).
function freshKindFor(story) {
  const H24 = 24 * 60 * 60 * 1000;
  const now = Date.now();
  const created = story?.created_at ? new Date(story.created_at).getTime() : NaN;
  if (!Number.isNaN(created) && now - created < H24) return 'new';
  const lcAt = story?.latestChapter?.created_at ? new Date(story.latestChapter.created_at).getTime() : NaN;
  if (!Number.isNaN(lcAt) && now - lcAt < H24) return 'chapter';
  return '';
}

function coverHtml(story, showBadge = true) {
  const initial = escapeHtml((story.title || 'T').trim().charAt(0).toUpperCase() || 'T');
  const fallback = `
    <div class="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-gradient-to-br from-stone-100 to-stone-200 text-stone-400 dark:from-white/10 dark:to-white/5">
      <span class="text-3xl font-serif font-bold opacity-70">${initial}</span>
      ${svgIcon('book', 'h-6 w-6 opacity-50')}
    </div>`;
  const img = story.cover_url
    ? `<img src="${escapeHtml(story.cover_url)}" alt="${escapeHtml(story.title)}" loading="lazy" decoding="async"
           class="absolute inset-0 block h-full w-full object-cover transition duration-300 group-hover:scale-105"
           onerror="this.classList.add('hidden');" />`
    : '';
  // Nhãn góc bìa (#121): tối đa 2 micro-badge ở 2 góc trái đối diện —
  // trên-trái TOP (hoặc MỚI khi không có TOP), dưới-trái CHAT. Huy hiệu
  // ĐỀ CỬ (#90) chuyển xuống cột thông tin bên phải (renderCard meta) để
  // bìa thông thoáng, không che artwork trên mobile.
  const badgeHtml = showBadge
    ? coverCornerBadgesHtml({
        rank: topStoryRankOf(topStoryIds, story.id),
        freshKind: freshKindFor(story),
        isChat: story.story_type === 'chat',
      })
    : '';
  return `${fallback}${img}${badgeHtml}`;
}

// (#133) Trạng thái tiến độ xuống dòng metadata dạng chữ + chấm màu,
// thay pill tô màu riêng để card bớt nhiễu.
function progressMeta(story) {
  if (!story.progress_status) return '';
  const info = progressInfo(story.progress_status);
  return `<span class="inline-flex items-center gap-1.5"><span class="h-1.5 w-1.5 shrink-0 rounded-full ${info.cls}"></span>${escapeHtml(info.label)}</span>`;
}

function cardActions(story, firstChapter) {
  const hasChapter = !!firstChapter;
  const primaryHref = hasChapter ? readUrl(story.id, firstChapter.id) : storyUrl(story.id);
  const audioHref = hasChapter ? readUrl(story.id, firstChapter.id) + '&autoplay=1' : storyUrl(story.id);
  return `
    <a href="${primaryHref}"
       class="inline-flex items-center gap-1.5 rounded-lg bg-[#b85c48] px-3.5 py-1.5 text-xs font-semibold text-white shadow-[0_4px_14px_rgba(184,92,72,0.45)] ring-1 ring-white/15 transition hover:bg-[#a04f3d]">${story.story_type === 'chat' && hasChapter ? svgIcon('message', 'h-3 w-3') : svgIcon('play', 'h-3 w-3 translate-x-[1px]')} ${hasChapter ? (story.story_type === 'chat' ? 'Đọc Chat ngay' : 'Đọc ngay') : 'Xem chi tiết'}</a>
    <a href="${audioHref}" title="Nghe Audio" aria-label="Nghe Audio"
       class="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-stone-300 text-stone-600 transition hover:bg-stone-100 hover:text-[#b85c48] dark:border-white/10 dark:text-stone-300 dark:hover:bg-white/5 dark:hover:text-[#f59e0b]">${svgIcon('headphones', 'h-3.5 w-3.5')}</a>`;
}

function renderCard(story, firstChapter) {
  const lc = story.latestChapter;
  const lcFresh = lc?.created_at && (Date.now() - new Date(lc.created_at).getTime() < 24 * 60 * 60 * 1000);
  const latestLine = lcFresh
    ? `<p class="mt-1.5 flex items-center gap-1.5 truncate text-xs font-medium text-emerald-600 dark:text-emerald-400">${svgIcon('sparkles', 'h-3.5 w-3.5 shrink-0')} Chương ${lc.chapter_number}${lc.title?.trim() ? ` · ${escapeHtml(lc.title.trim())}` : ''}<span class="shrink-0 font-normal text-stone-400 dark:text-stone-500">· ${freshTimeLabel(lc.created_at)}</span></p>`
    : '';
  const cardTags = pickCardTags(story.tags, state.tags); // (#133) tối đa 3 tag, ưu tiên khớp bộ lọc
  const meta1 = [
    story.author_id
      ? `<span data-profile-id="${escapeHtml(story.author_id)}" title="Xem hồ sơ tác giả" class="inline-flex cursor-pointer items-center gap-1 transition hover:text-[#b85c48] dark:hover:text-[#d1745f]">${svgIcon('pen', 'h-3.5 w-3.5')} ${escapeHtml(story.author_name || 'Đang cập nhật')}</span>`
      : `<span class="inline-flex items-center gap-1">${svgIcon('pen', 'h-3.5 w-3.5')} ${escapeHtml(story.author_name || 'Đang cập nhật')}</span>`,
    story.genre ? `<span class="inline-flex items-center gap-1">${svgIcon('tag', 'h-3.5 w-3.5')} ${escapeHtml(story.genre)}</span>` : '',
    progressMeta(story),
    featuredBadgeHtml(story),
    story.story_type === 'chat' ? `<span class="inline-flex items-center gap-1">${svgIcon('message', 'h-3.5 w-3.5')} Truyện Chat</span>` : '',
  ].filter(Boolean).join('<span class="opacity-40">·</span>');

  const meta2 = [
    Number.isInteger(story.chapterCount) ? `<span class="inline-flex items-center gap-1">${svgIcon('layers', 'h-3.5 w-3.5')} ${story.chapterCount} chương</span>` : '',
    story.ratingCount > 0
      ? `<span class=\"inline-flex items-center gap-1\" title=\"Điểm đánh giá ${story.ratingCount} lượt\"><span class=\"text-[#f59e0b]\">${svgIcon('star', 'h-3.5 w-3.5')}</span> ${Number(story.avgRating).toFixed(1)} <span class=\"text-stone-400\">(${story.ratingCount})</span></span>`
      : '',
    story.views != null ? `<span class="inline-flex items-center gap-1">${svgIcon('eye', 'h-3.5 w-3.5')} ${formatViews(story.views)}</span>` : '',
    formatDate(story.created_at) ? `<span class="inline-flex items-center gap-1">${svgIcon('calendar', 'h-3.5 w-3.5')} ${formatDate(story.created_at)}</span>` : '',
  ].filter(Boolean).join('<span class="opacity-40">·</span>');

  return `
    <article class="group flex gap-3 rounded-2xl border border-stone-200 bg-white p-3 shadow-sm transition duration-200 hover:shadow-md dark:border-white/10 dark:bg-[#1c1c1c] sm:gap-4 sm:p-4">
      <a href="${storyUrl(story.id)}" class="relative w-24 shrink-0 sm:w-28" aria-label="${escapeHtml(stripCardEmoji(story.title))}">
        <div class="relative aspect-[2/3] overflow-hidden rounded-lg border border-stone-200 bg-stone-100 dark:border-white/10 dark:bg-white/5">
          ${coverHtml(story)}
        </div>
      </a>
      <div class="flex min-w-0 flex-1 flex-col">
        <a href="${storyUrl(story.id)}">
          <h3 class="line-clamp-2 font-bold leading-snug text-stone-900 transition group-hover:text-[#b85c48] dark:text-white dark:group-hover:text-[#d1745f]">${escapeHtml(stripCardEmoji(story.title))}</h3>
        </a>
        <div class="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-stone-500 dark:text-stone-400">${meta1}</div>
        <div class="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-stone-400 dark:text-stone-500">${meta2}</div>
        <p class="mt-1.5 line-clamp-2 text-sm leading-relaxed text-stone-500 dark:text-stone-400">${escapeHtml(stripCardEmoji(story.description || ''))}</p>
        ${latestLine}
        ${cardTags.shown.length ? `
          <div class="mt-1.5 flex flex-wrap gap-1.5">
            ${cardTags.shown.map((t) => `<a href="index.html?tag=${encodeURIComponent(t)}" class="inline-flex min-h-8 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${cardTags.matchedKeys.has(t.toLowerCase()) ? 'border-[#b85c48]/50 text-[#b85c48] hover:bg-[#b85c48]/10 dark:text-[#d1745f]' : 'border-stone-300 text-stone-500 hover:border-[#b85c48]/50 hover:text-[#b85c48] dark:border-white/15 dark:text-stone-400 dark:hover:text-[#d1745f]'}" title="Lọc truyện theo tag: ${escapeHtml(t)}">${svgIcon('tag', 'h-2.5 w-2.5')} ${escapeHtml(t)}</a>`).join('')}
            ${cardTags.extra ? `<span class="inline-flex min-h-8 items-center rounded-full border border-stone-200 px-2.5 py-1 text-[11px] font-medium text-stone-400 dark:border-white/10 dark:text-stone-500" title="Còn ${cardTags.extra} tag nữa">+${cardTags.extra}</span>` : ''}
          </div>` : ''}
        <div class="mt-auto flex flex-wrap gap-2 pt-2.5">${cardActions(story, firstChapter)}</div>
      </div>
    </article>`;
}

function renderGrid(stories, firstChapters) {
  if (!stories.length) {
    els.grid.innerHTML = `
      <div class="col-span-full flex flex-col items-center gap-2 py-20 text-center">
        ${svgIcon('layers', 'h-10 w-10 opacity-40')}
        <p class="font-medium text-stone-500 dark:text-stone-400">Không tìm thấy truyện nào.</p>
        <p class="text-sm text-stone-400 dark:text-stone-500">Thử từ khóa hoặc thể loại khác nhé.</p>
      </div>`;
    return;
  }
  els.grid.innerHTML = stories.map((s) => renderCard(s, firstChapters[s.id])).join('');
}

function renderLoading() {
  els.grid.innerHTML = Array.from({ length: PAGE_SIZE }).map(() => `
    <div class="flex animate-pulse gap-3 rounded-2xl border border-stone-200 bg-white p-3 dark:border-white/10 dark:bg-[#1c1c1c] sm:gap-4 sm:p-4">
      <div class="aspect-[3/4] w-28 shrink-0 rounded-xl bg-stone-200 dark:bg-[#262626] sm:w-36"></div>
      <div class="flex-1 space-y-2 py-1">
        <div class="h-4 w-3/4 rounded bg-stone-200 dark:bg-[#262626]"></div>
        <div class="h-3 w-1/2 rounded bg-stone-200 dark:bg-[#262626]"></div>
        <div class="h-3 w-full rounded bg-stone-200 dark:bg-[#262626]"></div>
        <div class="h-3 w-2/3 rounded bg-stone-200 dark:bg-[#262626]"></div>
      </div>
    </div>`).join('');
}

function renderMeta(count, shown) {
  const keyword = state.search.trim();
  const n = shown ?? count;
  els.meta.textContent = keyword
    ? `Tìm "${keyword}": ${n} kết quả`
    : state.tags.length ? `Tag ${state.tags.join(', ')}: ${n} kết quả` : `Hiển thị ${n} tác phẩm`;
}

// Nút "Xóa bộ lọc" chỉ hiện khi có ít nhất 1 điều kiện lọc/sắp xếp đang bật
function renderClearButton() {
  const active = !!(state.search.trim() || state.genre || state.progress || state.format !== 'all' || state.tags.length || state.sort !== 'updated');
  els.clearFilters?.classList.toggle('hidden', !active);
}

// ------------------------- Tủ sách (1 tầng, 2 tab: Đang đọc dở / Đang theo dõi) -------------------------

function shelfCard({ href, title, coverUrl, authorName, genre, sub, primaryLabel, unfollowId }) {
  const initial = escapeHtml((title || 'T').trim().charAt(0).toUpperCase() || 'T');
  const cover = coverUrl
    ? `<img src="${escapeHtml(coverUrl)}" alt="${escapeHtml(title)}" loading="lazy" decoding="async" class="absolute inset-0 h-full w-full object-cover" onerror="this.classList.add('hidden');" />`
    : '';
  return `
    <article class="flex items-center gap-3 rounded-xl border border-stone-200 bg-white p-2.5 shadow-sm dark:border-white/10 dark:bg-[#1c1c1c]">
      <a href="${href}" class="relative h-20 w-[3.75rem] shrink-0 overflow-hidden rounded-lg border border-stone-200 bg-stone-100 dark:border-white/10 dark:bg-white/5">
        ${cover}
        <span class="absolute inset-0 flex items-center justify-center text-xl font-serif font-bold text-stone-400 ${cover ? 'hidden' : ''}">${initial}</span>
      </a>
      <div class="min-w-0 flex-1">
        <a href="${href}" class="block truncate text-sm font-semibold text-stone-800 hover:text-[#b85c48] dark:text-stone-100">${escapeHtml(title)}</a>
        <p class="truncate text-xs text-stone-400">${escapeHtml([authorName, genre].filter(Boolean).join(' · ') || 'Tác phẩm')}</p>
        ${sub ? `<p class="mt-0.5 truncate text-xs text-[#b85c48]">${escapeHtml(sub)}</p>` : ''}
      </div>
      <a href="${href}" class="shrink-0 rounded-lg bg-[#b85c48] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#a04f3d]">${primaryLabel}</a>
      ${unfollowId
        ? `<button type="button" data-unfollow="${escapeHtml(unfollowId)}" title="Bỏ theo dõi"
             class="shrink-0 rounded-lg px-2 py-1 text-xs text-stone-400 transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950">${svgIcon('x', 'h-3.5 w-3.5')}</button>`
        : ''}
    </article>`;
}

// Các nhóm trong tủ sách: Đang đọc dở (localStorage tiến độ) / Đang theo dõi (localStorage theo dõi)
function shelfGroups() {
  const reading = Object.entries(getReadingProgress())
    .sort((a, b) => (b[1].at || 0) - (a[1].at || 0))
    .slice(0, SHELF_LIMIT)
    .map(([id, p]) => ({
      href: p.chapterId ? readUrl(id, p.chapterId) : storyUrl(id),
      title: p.storyTitle || 'Truyện',
      coverUrl: p.cover_url,
      authorName: p.author_name,
      genre: p.genre,
      sub: p.chapterNumber ? `Đang đọc: Chương ${p.chapterNumber}` : '',
      primaryLabel: 'Đọc tiếp',
      unfollowId: null,
    }));
  const following = [...getFollows()]
    .sort((a, b) => (b.at || 0) - (a.at || 0))
    .slice(0, SHELF_LIMIT)
    .map((f) => ({
      href: storyUrl(f.id),
      title: f.title || 'Truyện',
      coverUrl: f.cover_url,
      authorName: f.author_name,
      genre: f.genre,
      sub: '',
      primaryLabel: 'Xem truyện',
      unfollowId: f.id,
    }));
  return { reading, following };
}

function renderShelfTabs() {
  if (!els.shelfTabs) return;
  els.shelfTabs.querySelectorAll('button[data-shelf]').forEach((btn) => {
    const on = btn.dataset.shelf === state.shelfTab;
    btn.setAttribute('aria-selected', String(on));
    btn.classList.toggle('bg-[#b85c48]/10', on);
    btn.classList.toggle('text-[#b85c48]', on);
    btn.classList.toggle('text-stone-600', !on);
    btn.classList.toggle('dark:text-stone-300', !on);
    btn.classList.toggle('hover:bg-stone-100', !on);
    btn.classList.toggle('dark:hover:bg-white/5', !on);
  });
}

function renderShelf() {
  if (!els.shelf) return;

  const { reading, following } = shelfGroups();

  // Không có dữ liệu gì trong tủ sách -> ẩn cả khối để trang gọn
  if (!reading.length && !following.length) {
    els.shelf.innerHTML = '';
    els.shelfSection?.classList.add('hidden');
    return;
  }
  els.shelfSection?.classList.remove('hidden');

  // Tab đang chọn trống nhưng nhóm kia có dữ liệu -> tự chuyển sang nhóm có dữ liệu
  if (!(state.shelfTab === 'reading' ? reading : following).length) {
    state.shelfTab = reading.length ? 'reading' : 'following';
  }
  renderShelfTabs();

  const list = state.shelfTab === 'reading' ? reading : following;
  els.shelf.setAttribute('aria-busy', 'false');
  els.shelf.innerHTML = list.map((item) => shelfCard(item)).join('');
}

function setShelfTab(tab) {
  if (!['reading', 'following'].includes(tab)) return;
  state.shelfTab = tab;
  renderShelf();
}

// ------------------------- Lọc thể loại & phân trang -------------------------

// (#133) Thể loại chuyển từ hàng chip sang select cao 44px đồng bộ với
// các điều khiển khác — hàng lọc chính gọn hẳn một tầng.
function renderGenreSelect() {
  const sel = document.getElementById('genre-select');
  if (!sel) return;
  if (!sel.options.length) {
    sel.innerHTML = `<option value="">Tất cả thể loại</option>`
      + GENRES.map((g) => `<option value="${escapeHtml(g)}">${escapeHtml(g)}</option>`).join('');
  }
  sel.value = state.genre || '';
}

function pageWindow(page, total, span = 2) {
  const pages = [1];
  const start = Math.max(2, page - span);
  const end = Math.min(total - 1, page + span);
  if (start > 2) pages.push('...');
  for (let p = start; p <= end; p++) pages.push(p);
  if (end < total - 1) pages.push('...');
  if (total > 1) pages.push(total);
  return pages;
}

function paginationBtn(p, label, opts = {}) {
  return `
    <button type="button" data-page="${p}" ${opts.disabled ? 'disabled' : ''}
      class="min-w-[2.25rem] rounded-lg border px-3 py-1.5 text-sm transition
        ${opts.active
          ? 'border-[#b85c48] bg-[#b85c48] text-white shadow-sm'
          : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-100 dark:border-white/10 dark:bg-[#1c1c1c] dark:text-stone-200 dark:hover:bg-white/5'}
        ${opts.disabled ? 'cursor-not-allowed opacity-50' : ''}">
      ${label}
    </button>`;
}

// Phân trang dưới cùng
function renderPagination(page, total) {
  if (!els.pagination) return;
  if (total <= 1) { els.pagination.innerHTML = ''; return; }

  const items = pageWindow(page, total).map((p) =>
    p === '...'
      ? `<span class="px-1 text-stone-400">…</span>`
      : paginationBtn(p, String(p), { active: p === page })
  ).join('');

  els.pagination.innerHTML =
    paginationBtn(page - 1, '← Trước', { disabled: page <= 1 }) + items + paginationBtn(page + 1, 'Sau →', { disabled: page >= total });
}

// Cụm ‹ Trang X / Y › ở góc phải tiêu đề
function renderHeaderPagination(page, total) {
  if (!els.headerPagination) return;
  if (total <= 1) { els.headerPagination.innerHTML = ''; return; }
  const navBtn = (target, label, disabled) => `
    <button type="button" data-hp="${target}" ${disabled ? 'disabled' : ''}
      class="rounded-full border border-stone-300 px-2.5 py-1 text-sm transition hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/10 dark:text-stone-200 dark:hover:bg-white/5">${label}</button>`;
  els.headerPagination.innerHTML =
    navBtn('prev', '‹', page <= 1) +
    `<span class="px-1 text-sm text-stone-500 dark:text-stone-400">Trang ${page} / ${total}</span>` +
    navBtn('next', '›', page >= total);
}

function renderError(message) {
  els.grid.innerHTML = `
    <div class="col-span-full flex flex-col items-center gap-3 py-16 text-center">
      ${svgIcon('alert', 'h-10 w-10 text-red-500 opacity-70')}
      <p class="font-medium text-red-600 dark:text-red-400">Không tải được danh sách truyện.</p>
      <p class="max-w-md text-sm text-stone-500 dark:text-stone-400">${escapeHtml(message || 'Lỗi không xác định.')}</p>
      <button type="button" id="grid-retry"
              class="mt-1 rounded-full bg-[#b85c48] px-5 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[#a04f3d]">
        Thử lại
      </button>
    </div>`;
  els.pagination.innerHTML = '';
  if (els.headerPagination) els.headerPagination.innerHTML = '';
  els.meta.textContent = '';
  els.grid.querySelector('#grid-retry')?.addEventListener('click', () => loadStories());
}

// ------------------------- Dữ liệu -------------------------

// Gắn điểm đánh giá (avgRating / ratingCount) vào từng truyện từ summary
function mergeRatings(stories) {
  return stories.map((s) => {
    const r = state.ratings[s.id];
    return { ...s, avgRating: r?.avgRating ?? 0, ratingCount: r?.ratingCount ?? 0 };
  });
}

// (#131) Đọc danh sách tag lọc từ URL (?tag=A,B): chuẩn hóa từng tag về
// tên chuẩn, loại trùng — không giới hạn 6 như tag của truyện.
function parseTagListParam(value) {
  const seen = new Set();
  const out = [];
  for (const part of String(value ?? '').split(',')) {
    const canonical = canonicalStoryTag(part);
    if (!canonical) continue;
    const key = canonical.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(canonical);
  }
  return out;
}

// Hiển thị chip các tag đang lọc (mỗi chip 1 nút x bỏ riêng) (#131)
export function renderTagFilter() {
  const wrap = document.getElementById('tag-filter');
  if (!wrap) return;
  if (!state.tags.length) { wrap.innerHTML = ''; return; }
  wrap.innerHTML = state.tags.map((t) => `
    <span class="inline-flex items-center gap-1.5 rounded-full border border-[#f59e0b]/40 bg-[#f59e0b]/10 px-3 py-1.5 text-xs font-medium text-amber-600 dark:text-amber-400">
      ${svgIcon('tag', 'h-3 w-3')} Tag: ${escapeHtml(t)}
      <button type="button" data-clear-tag="${escapeHtml(t)}" aria-label="Bỏ lọc tag ${escapeHtml(t)}"
              class="ml-0.5 inline-flex items-center justify-center rounded-full text-amber-600 transition hover:bg-[#f59e0b]/20 dark:text-amber-400">${svgIcon('x', 'h-3 w-3')}</button>
    </span>`).join('');
}

// Đọc tag từ URL (?tag=...) khi vào trang
export function loadTagFromUrl() {
  const params = new URLSearchParams(window.location.search);
  state.tags = parseTagListParam(params.get('tag') || '');
}

// (#133) Hàng Tag gọn: tối đa 8 tag nổi bật + nút mở Bảng Tag 3 nhóm.
// Chọn nhiều tag = lọc truyện chứa đồng thời mọi tag đã chọn (AND).
const FEATURED_VISIBLE = 8;
let tagPanelOpen = false;
let tagPanelQuery = '';

function renderTagQuickFilter() {
  const wrap = document.getElementById('tag-quick-filter');
  if (!wrap) return;
  const selected = new Set(state.tags.map((t) => t.toLowerCase()));
  wrap.innerHTML = FEATURED_TAGS.slice(0, FEATURED_VISIBLE).map((t) => {
    const on = selected.has(t.toLowerCase());
    return `<button type="button" data-quick-tag="${escapeHtml(t)}" aria-pressed="${on}" class="${FILTER_BTN_BASE} ${on ? FILTER_BTN_ON : FILTER_BTN_OFF}">${escapeHtml(t)}</button>`;
  }).join('');
  // Huy hiệu đếm trên nút mở Bảng Tag + dòng đếm trong panel
  const countBadge = document.getElementById('tag-panel-count');
  if (countBadge) {
    countBadge.textContent = String(state.tags.length);
    countBadge.classList.toggle('hidden', state.tags.length === 0);
  }
  const activeCount = document.getElementById('tag-panel-active-count');
  if (activeCount) {
    activeCount.textContent = state.tags.length ? `Đang lọc ${state.tags.length} tag` : 'Chưa lọc tag nào';
  }
}

// (#133) Bảng Tag 3 nhóm: đủ 23 tag chuẩn theo CURATED_TAG_GROUPS, lọc
// theo ô tìm nhanh (tagPanelQuery); nhóm trống bị ẩn, rỗng hoàn toàn
// hiện dòng thông báo. Panel mở vẫn chọn/bỏ được nhiều tag liên tiếp.
function renderTagPanel() {
  const groupsWrap = document.getElementById('tag-panel-groups');
  if (!groupsWrap) return;
  const selected = new Set(state.tags.map((t) => t.toLowerCase()));
  const q = tagPanelQuery.trim().toLowerCase();
  const chip = (t) => {
    const on = selected.has(t.toLowerCase());
    return `<button type="button" data-panel-tag="${escapeHtml(t)}" aria-pressed="${on}" class="${FILTER_BTN_BASE} ${on ? FILTER_BTN_ON : FILTER_BTN_OFF}">${escapeHtml(t)}</button>`;
  };
  groupsWrap.innerHTML = CURATED_TAG_GROUPS.map((g) => {
    const tags = q ? g.tags.filter((t) => t.toLowerCase().includes(q)) : g.tags;
    if (!tags.length) return '';
    return `<div>
      <p class="text-[11px] font-semibold uppercase tracking-wide text-stone-400">${escapeHtml(g.name)}</p>
      <div class="mt-1.5 flex flex-wrap gap-1.5">${tags.map(chip).join('')}</div>
    </div>`;
  }).join('') || '<p class="text-xs text-stone-400 dark:text-stone-500">Không có tag nào khớp tìm kiếm.</p>';
}

function setTagPanelOpen(open) {
  tagPanelOpen = open;
  document.getElementById('tag-panel')?.classList.toggle('hidden', !open);
  document.getElementById('tag-panel-toggle')?.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (open) {
    renderTagPanel();
    document.getElementById('tag-panel-search')?.focus({ preventScroll: true });
  }
}

function toggleQuickTag(tag) {
  const canonical = canonicalStoryTag(tag);
  if (!canonical) return;
  const idx = state.tags.findIndex((t) => t.toLowerCase() === canonical.toLowerCase());
  if (idx >= 0) state.tags.splice(idx, 1);
  else state.tags.push(canonical);
  state.page = 1;
  syncUrl();
  renderTagQuickFilter();
  renderTagFilter();
  renderTagPanel(); // (#133) panel (nếu đang mở) đồng bộ chip vừa bấm
  loadStories();
}

// ============================================================
// KHÓ SỰ KIỆN ĐANG DIỄN RA (Event Dashboard)
// - Chỉ hiển thị khi event enabled === true
// - Viền vàng #f59e0b; nếu có tag tham gia -> liệt kê truyện gắn tag
// - Click nút "Xem tất cả" -> lọc trang chủ theo tag sự kiện
// ============================================================

let activeEventCache = null;

export function renderEventSection(event) {
  const section = document.getElementById('event-section');
  if (!section) return;
  if (!event || event.enabled !== true) {
    section.innerHTML = '';
    return;
  }
  const tag = (event.tag || '').trim();
  const want = normTag(tag);
  const stories = (Array.isArray(event.stories) && event.stories.length)
    ? event.stories.filter((st) => !tag || (Array.isArray(st.tags) && st.tags.some((t) => normTag(t) === want)))
    : [];
  const cards = stories.length
    ? stories.map((st) => renderCard(st)).join('')
    : `<p class="py-6 text-center text-sm text-stone-500 dark:text-stone-400">Chưa có truyện nào tham gia sự kiện này.</p>`;
  section.innerHTML = `
    <div class="rounded-2xl border-2 border-[#f59e0b]/50 bg-gradient-to-br from-[#f59e0b]/5 via-[#f59e0b]/2 to-transparent p-5 shadow-sm dark:from-[#f59e0b]/10 dark:via-[#f59e0b]/5">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0">
          <div class="flex items-center gap-2">
            <span class="inline-flex items-center gap-1 rounded-full bg-[#f59e0b] px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-[#121212]">${svgIcon('flag', 'h-3 w-3')} Đang diễn ra</span>
            <h2 class="text-lg font-bold text-stone-900 dark:text-white">${escapeHtml(event.name || 'Sự kiện đặc biệt')}</h2>
          </div>
          ${event.description ? `<p class="mt-1.5 max-w-2xl whitespace-pre-line text-sm sm:text-base leading-relaxed text-zinc-200">${escapeHtml(event.description)}</p>` : ''}
          <div class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs sm:text-sm leading-relaxed text-zinc-300">
            ${event.end_date ? `<span class="inline-flex items-center gap-1">${svgIcon('calendar', 'h-3.5 w-3.5')} Kết thúc: ${escapeHtml(event.end_date)}</span>` : ''}
            ${event.prize ? `<span class="inline-flex items-center gap-1 text-amber-200/90">${svgIcon('trophy', 'h-3.5 w-3.5')} Phần thưởng: ${escapeHtml(event.prize)}</span>` : ''}
          </div>
        </div>
        ${tag ? `<a href="index.html?tag=${encodeURIComponent(tag)}" class="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#f59e0b]/50 bg-[#f59e0b]/10 px-3 py-1.5 text-xs font-semibold text-amber-600 transition hover:bg-[#f59e0b]/20 dark:text-amber-400">${svgIcon('layers', 'h-3.5 w-3.5')} Xem tất cả truyện</a>` : ''}
      </div>
      ${tag ? `
        <div class="mt-4 grid gap-3 sm:grid-cols-2">
          ${cards}
        </div>` : ''}
    </div>`;
}

// ------------------------- Mới Lên Sóng (#80) -------------------------
// Dải ngay dưới Hero: tối đa 6 truyện vừa tạo / vừa cập nhật chương mới
// nhất, sắp xếp theo thời điểm hoạt động gần nhất giảm dần.

function storyActivityTime(s) {
  const a = new Date(s?.created_at || 0).getTime() || 0;
  const b = new Date(s?.latestChapter?.created_at || 0).getTime() || 0;
  return Math.max(a, b);
}

function renderNewStrip(items) {
  const el = els.newStrip;
  const section = document.getElementById('new-strip-section');
  if (!el) return;
  if (!items?.length) {
    section?.classList.add('hidden');
    el.innerHTML = '';
    return;
  }
  section?.classList.remove('hidden');
  el.innerHTML = `
    <div class="rounded-2xl border border-[#b85c48]/25 bg-gradient-to-br from-[#b85c48]/5 to-transparent p-4 shadow-sm dark:border-[#b85c48]/20 dark:from-[#b85c48]/10 sm:p-5">
      <div class="flex flex-wrap items-center gap-2">
        <span class="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#b85c48] text-white shadow-sm">${svgIcon('sparkles', 'h-4 w-4')}</span>
        <h2 class="text-base font-bold text-stone-900 dark:text-white sm:text-lg">Mới Lên Sóng</h2>
        <span class="text-xs text-stone-400">truyện & chương vừa ra mắt</span>
      </div>
      <div class="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        ${items.map((s) => {
          const lc = s.latestChapter;
          const initial = escapeHtml((s.title || 'T').trim().charAt(0).toUpperCase() || 'T');
          const miniCover = `
            <span class="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-stone-100 to-stone-200 font-serif text-lg font-bold text-stone-400 dark:from-white/10 dark:to-white/5">${initial}</span>
            ${s.cover_url ? `<img src="${escapeHtml(s.cover_url)}" alt="" loading="lazy" decoding="async" class="absolute inset-0 h-full w-full object-cover" onerror="this.classList.add('hidden')" />` : ''}`;
          const latestText = lc
            ? `Chương ${lc.chapter_number}${lc.title?.trim() ? ` · ${escapeHtml(lc.title.trim())}` : ''}`
            : 'Mới đăng truyện';
          return `
          <a href="${storyUrl(s.id)}" class="group flex items-center gap-3 rounded-xl border border-stone-200 bg-white p-2.5 shadow-sm transition hover:shadow-md dark:border-white/10 dark:bg-[#1c1c1c]">
            <span class="relative h-16 w-12 shrink-0 overflow-hidden rounded-lg border border-stone-200 bg-stone-100 dark:border-white/10 dark:bg-white/5">${miniCover}</span>
            <span class="min-w-0 flex-1">
              <span class="block truncate text-sm font-bold text-stone-900 transition group-hover:text-[#b85c48] dark:text-white dark:group-hover:text-[#d1745f]">${escapeHtml(s.title)}</span>
              <span ${s.author_id ? `data-profile-id="${escapeHtml(s.author_id)}" title="Xem hồ sơ tác giả"` : ''} class="block truncate text-xs text-stone-400 ${s.author_id ? 'cursor-pointer transition hover:text-[#b85c48] dark:hover:text-[#d1745f]' : ''}">${svgIcon('pen', 'h-3 w-3 inline-block align-[-1px]')} ${escapeHtml(s.author_name || 'Đang cập nhật')}</span>
              <span class="mt-0.5 flex items-center gap-1 truncate text-xs font-medium text-emerald-600 dark:text-emerald-400">${svgIcon('sparkles', 'h-3 w-3 shrink-0')} ${latestText}</span>
              <span class="flex items-center gap-1 text-[11px] text-stone-400 dark:text-stone-500">${svgIcon('clock', 'h-3 w-3')} ${freshTimeLabel(storyActivityTime(s) || s.created_at)}</span>
            </span>
          </a>`;
        }).join('')}
      </div>
    </div>`;
}

async function loadNewStrip() {
  try {
    const { stories, error } = await fetchStories({ sort: 'updated', page: 1, pageSize: 6 });
    if (error || !stories?.length) { renderNewStrip([]); return; }
    const { map } = await fetchLatestChaptersBatch(stories.map((s) => s.id));
    const items = stories
      .map((s) => ({ ...s, latestChapter: map[s.id] || null }))
      .sort((a, b) => storyActivityTime(b) - storyActivityTime(a))
      .slice(0, 6);
    renderNewStrip(items);
  } catch (e) {
    console.warn('[home] Tải dải Mới Lên Sóng lỗi:', e);
    renderNewStrip([]);
  }
}
// Dải Truyện Đề Cử 24h (#90): truyện có featured_until còn hạn, do độc giả
// đẩy lên bằng Linh Thạch ở Tàng Bảo Các; tự ẩn khi không có truyện nào.
function featuredRemainingLabel(untilIso) {
  const ms = new Date(untilIso).getTime() - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const hours = ms / 3600000;
  if (hours >= 48) return `Còn ~${Math.floor(hours / 24)} ngày`;
  return `Còn ~${Math.max(1, Math.ceil(hours))} giờ`;
}

function renderFeaturedStrip(items) {
  const el = els.featuredStrip;
  const section = document.getElementById('featured-section');
  if (!el) return;
  if (!items?.length) {
    section?.classList.add('hidden');
    el.innerHTML = '';
    return;
  }
  section?.classList.remove('hidden');
  el.innerHTML = `
    <div class="rounded-2xl border border-[#f59e0b]/40 bg-gradient-to-br from-[#f59e0b]/10 to-transparent p-4 shadow-sm dark:border-[#f59e0b]/25 dark:from-[#f59e0b]/10 sm:p-5">
      <div class="flex flex-wrap items-center gap-2">
        <span class="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#f59e0b] text-[#251300] shadow-sm">${svgIcon('sparkles', 'h-4 w-4')}</span>
        <h2 class="text-base font-bold text-stone-900 dark:text-white sm:text-lg">Truyện Đề Cử</h2>
        <span class="text-xs text-stone-400">được độc giả đẩy lên nổi bật bằng Linh Thạch trong 24 giờ</span>
      </div>
      <div class="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        ${items.map((s) => {
          const initial = escapeHtml((s.title || 'T').trim().charAt(0).toUpperCase() || 'T');
          const miniCover = `
            <span class="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-stone-100 to-stone-200 font-serif text-lg font-bold text-stone-400 dark:from-white/10 dark:to-white/5">${initial}</span>
            ${s.cover_url ? `<img src="${escapeHtml(s.cover_url)}" alt="" loading="lazy" decoding="async" class="absolute inset-0 h-full w-full object-cover" onerror="this.classList.add('hidden')" />` : ''}`;
          return `
          <a href="${storyUrl(s.id)}" class="group flex items-center gap-3 rounded-xl border border-stone-200 bg-white p-2.5 shadow-sm transition hover:shadow-md dark:border-white/10 dark:bg-[#1c1c1c]">
            <span class="relative h-16 w-12 shrink-0 overflow-hidden rounded-lg border border-stone-200 bg-stone-100 dark:border-white/10 dark:bg-white/5">${miniCover}</span>
            <span class="min-w-0 flex-1">
              <span class="block truncate text-sm font-bold text-stone-900 transition group-hover:text-[#b85c48] dark:text-white dark:group-hover:text-[#d1745f]">${escapeHtml(s.title)}</span>
              <span ${s.author_id ? `data-profile-id="${escapeHtml(s.author_id)}" title="Xem hồ sơ tác giả"` : ''} class="block truncate text-xs text-stone-400 ${s.author_id ? 'cursor-pointer transition hover:text-[#b85c48] dark:hover:text-[#d1745f]' : ''}">${svgIcon('pen', 'h-3 w-3 inline-block align-[-1px]')} ${escapeHtml(s.author_name || 'Đang cập nhật')}</span>
              <span class="mt-1 flex flex-wrap items-center gap-1.5">
                ${featuredBadgeHtml(s)}
                <span class="inline-flex items-center gap-1 text-[11px] font-medium text-amber-600 dark:text-amber-300">${svgIcon('clock', 'h-3 w-3')} ${escapeHtml(featuredRemainingLabel(s.featured_until))}</span>
              </span>
            </span>
          </a>`;
        }).join('')}
      </div>
    </div>`;
}

async function loadFeaturedStrip() {
  try {
    const { stories, error } = await fetchFeaturedStories(6);
    if (error || !stories?.length) { renderFeaturedStrip([]); return; }
    renderFeaturedStrip(stories);
  } catch (e) {
    console.warn('[home] Tải dải Truyện Đề Cử lỗi:', e);
    renderFeaturedStrip([]);
  }
}


export async function loadActiveEventSection() {
  const section = document.getElementById('event-section');
  if (!section) return;
  const { event, error } = await fetchActiveEvent();
  if (error) { section.innerHTML = ''; return; }
  if (!event || event.enabled !== true) { section.innerHTML = ''; activeEventCache = null; return; }
  // Nếu sự kiện có tag -> lấy truyện gắn tag đó để hiển thị.
  // So sánh không phân biệt hoa/thường: chuẩn hóa tag sự kiện lẫn story.tags.
  if (event.tag && event.tag.trim()) {
    const want = normTag(event.tag);
    const { stories: tagged } = await fetchStories({ tag: event.tag.trim(), page: 1, pageSize: 4, all: false });
    let stories = (tagged || []).filter((st) => Array.isArray(st.tags) && st.tags.some((t) => normTag(t) === want));
    // Fallback: server lọc over() có thể không khớp nếu khác hoa/thường -> fetch toàn bộ rồi lọc client-side
    if (!stories.length) {
      const { stories: allStories } = await fetchStories({ page: 1, pageSize: 60, all: true });
      stories = (allStories || []).filter((st) => Array.isArray(st.tags) && st.tags.some((t) => normTag(t) === want));
    }
    activeEventCache = { ...event, stories };
  } else {
    activeEventCache = event;
  }
  renderEventSection(activeEventCache);
}

async function loadStories() {
  const seq = ++requestSeq;
  renderLoading();

  // Sort "Đánh giá sao cao nhất": không có join trên server — lấy toàn bộ
  // kết quả phù hợp (tối đa 60) rồi sắp xếp client-side, phân trang trong bộ nhớ.
  const wantAll = state.sort === 'rating';

  let result;
  try {
    result = await fetchStories({
      search: state.search,
      genre: state.genre,
      progress: state.progress,
      story_type: state.format && state.format !== 'all' ? state.format : '',
      sort: state.sort,
      tags: state.tags, // (#131) tiền lọc server bằng ov, lọc AND ở client bên dưới
      page: state.page,
      pageSize: PAGE_SIZE,
      all: wantAll,
    });
  } catch (e) {
    if (seq !== requestSeq) return;
    renderError(e.message);
    return;
  }
  if (seq !== requestSeq) return; // đã có request mới hơn

  let { stories, count, error } = result;
  if (error) {
    renderError(error.message);
    return;
  }

  // Lọc nhiều tag (#131): truyện phải chứa ĐỒNG THỜI mọi tag đã chọn;
  // so khớp qua tên chuẩn nên phủ cả dữ liệu tag cũ (đam mỹ == Yaoi).
  if (state.tags.length) {
    const wants = state.tags.map((t) => normTag(t));
    stories = (stories || []).filter((st) => Array.isArray(st.tags)
      && wants.every((w) => st.tags.some((t) => normTag(t) === w)));
  }

  // Lọc định dạng (#73), phủ thêm server-side: truyện thiếu story_type coi như 'novel'
  if (state.format && state.format !== 'all') {
    stories = (stories || []).filter((st) => (st.story_type === 'chat' ? 'chat' : 'novel') === state.format);
  }

  let sorted = mergeRatings(stories);
  let total;
  if (wantAll) {
    // Sắp xếp client-side: điểm sao giảm dần, ưu tiên lượt đánh giá nhiều hơn nếu bằng điểm
    sorted = sorted
      .slice()
      .sort((a, b) => (b.avgRating - a.avgRating) || (b.ratingCount - a.ratingCount));
    total = Math.max(1, sorted.length);
    if (state.page > total) {
      state.page = total;
      loadStories();
      return;
    }
    sorted = sorted.slice((state.page - 1) * PAGE_SIZE, state.page * PAGE_SIZE);
  } else {
    total = Math.max(1, Math.ceil(count / PAGE_SIZE));
    if (state.page > total) {
      state.page = total;
      loadStories();
      return;
    }
  }

  // Chuẩn bị số chương (huy hiệu) + chương đầu (nút Đọc ngay / Nghe Audio)
  const enriched = sorted.map((s) => ({ ...s, chapterCount: s.chapters?.[0]?.count ?? null }));

  // Chương mới nhất từng truyện (#80): phục vụ huy hiệu CHƯƠNG MỚI + dòng
  // chương mới trên thẻ. Lỗi/thiếu dữ kiện -> thẻ vẫn hiện bình thường.
  try {
    const { map: latestMap } = await fetchLatestChaptersBatch(enriched.map((s) => s.id));
    enriched.forEach((s) => { s.latestChapter = latestMap[s.id] || null; });
  } catch { /* bỏ qua: huy hiệu MỚI theo created_at truyện vẫn hoạt động */ }
  if (seq !== requestSeq) return;

  // Top 1-3 theo lượt xem (#85): promise đã cache ở api.js theo phiên trang.
  try { topStoryIds = await fetchTopStoryIdsByViews(); } catch { /* giữ trống: không gắn huy hiệu TOP */ }
  if (seq !== requestSeq) return;

  let firstChapters = {};
  try {
    const { map } = await fetchFirstChapters(enriched.map((s) => s.id));
    firstChapters = map;
  } catch { /* nút Đọc ngay sẽ dẫn về trang chi tiết */ }
  if (seq !== requestSeq) return;

  // Cô lập phần render: lỗi ở thành phần giao diện phụ (card, phân trang...)
  // không làm mất danh sách truyện — luôn có fallback render tối thiểu.
  try {
    renderGrid(enriched, firstChapters);
    renderMeta(count, sorted.length);
    renderTagFilter();
    renderTagQuickFilter(); // (#131) chip Tag nổi bật khớp trạng thái lọc hiện tại
    renderPagination(state.page, total);
    renderHeaderPagination(state.page, total);
    renderClearButton();
  } catch (uiErr) {
    console.warn('[home] render danh sách lỗi, dùng fallback:', uiErr);
    try {
      renderGridFallback(enriched);
      els.meta.textContent = state.search.trim()
        ? `Tìm \"${state.search.trim()}\": ${count} kết quả`
        : `Tổng ${count} truyện`;
    } catch {
      els.grid.innerHTML = `<p class="col-span-full py-16 text-center text-stone-500">Danh sách đã tải (${count} truyện) nhưng không hiển thị được.</p>`;
    }
  } finally {
    els.grid.setAttribute('aria-busy', 'false');
  }
}

// ------------------------- Bảng Xếp Hạng Tài Văn Các -------------------------
// 4 tab (#85): Top Lượt xem / Top Đánh giá cao (avgRating desc, ưu tiên
// ratingCount khi bằng điểm) / Truyện mới nhất / Top Yêu thích (tổng tim
// chương từ chapter_likes — fetchTopStoriesByLikes ở api.js).
// Tầng 1 — Bục Vinh Danh Top 1-3: desktop thứ tự [2-1-3] với Hạng 1 ở giữa
// cao và nổi bật hơn; mobile xếp dọc đúng 1 -> 2 -> 3 (qua order-*).
// Tầng 2 — Danh sách hạng 04-09: 2 cột trên desktop (04-06 trái, 07-09
// phải), 1 cột trên mobile.

// Huy hiệu TOP của bục vinh danh (#85): desktop nằm thành KHOI RIENG trong
// luồng flex phía trên ảnh bìa (#96 — không absolute đè lên bìa); mobile ẩn
// ở đây vì TOP đã có badge đầu cột thông tin bên phải (#95).
function podiumBadgeHtml(rank) {
  return `<span class="hidden md:inline-flex">${topStoryBadgeHtml(rank)}</span>`;
}

function podiumStatsHtml(tab, story) {
  const chapters = Number.isInteger(story.chapterCount)
    ? `<span class="inline-flex items-center gap-1">${svgIcon('layers', 'h-3.5 w-3.5')} ${story.chapterCount} chương</span>` : '';
  if (tab === 'likes') {
    return `<span class="inline-flex items-center gap-1 text-[#b85c48] dark:text-[#d1745f]">${svgIcon('heart', 'h-3.5 w-3.5')} ${Number(story.likeCount || 0).toLocaleString('vi-VN')} lượt thích</span>
      <span class="inline-flex items-center gap-1">${svgIcon('eye', 'h-3.5 w-3.5')} ${formatViews(story.views ?? 0)}</span>${chapters}`;
  }
  const rating = story.ratingCount > 0
    ? `<span class="inline-flex items-center gap-1"><span class="text-[#f59e0b]">${svgIcon('star', 'h-3.5 w-3.5')}</span> ${Number(story.avgRating).toFixed(1)}</span>` : '';
  return `<span class="inline-flex items-center gap-1">${svgIcon('eye', 'h-3.5 w-3.5')} ${formatViews(story.views ?? 0)}</span>${rating}${chapters}`;
}

function podiumCardHtml(story, rank, tab) {
  const isFirst = rank === 1;
  const aRank = topAuthorRanks.get(story.author_id) || null;
  const aStyle = topAuthorStyle(aRank);
  const frame = topAuthorStyle(rank)?.frame || '';
  const orderCls = rank === 2 ? 'order-2 md:order-1' : rank === 1 ? 'order-1 md:order-2' : 'order-3';
  // Mobile (#94): thẻ ngang gọn (bìa trái + cột thông tin phải) chống phình
  // chiều cao & lệch phải; desktop (md:) trở lại thẻ dọc căn giữa như cũ.
  // #98: coverWrap KHÓA CỨNG kích thước theo hạng + `relative` để neo ảnh bìa
  // (absolute inset-0 trong coverHtml) — thiếu relative/size là ảnh tràn kín thẻ.
  return `
    <a href="${storyUrl(story.id)}" class="group relative flex w-full flex-row items-center gap-3.5 rounded-3xl border bg-white p-3.5 text-left shadow-sm transition hover:shadow-lg dark:bg-[#1c1c1c] md:flex-col md:items-center md:gap-0 md:p-5 md:pt-6 md:text-center ${orderCls} ${isFirst ? 'border-amber-400/70 shadow-[0_0_22px_rgba(245,158,11,0.20)] dark:border-amber-400/50 md:p-6 md:pt-7' : 'border-stone-200 dark:border-white/10'}">
      <span class="flex shrink-0 flex-col items-center gap-2.5">
        ${podiumBadgeHtml(rank)}
        <span class="relative mx-auto block ${isFirst ? 'h-24 w-16 md:h-36 md:w-24' : 'h-24 w-16 md:h-28 md:w-20'} shrink-0 overflow-hidden rounded-lg bg-stone-100 shadow-md dark:bg-white/5 ${frame}">${coverHtml(story, false)}</span>
      </span>
      <span class="min-w-0 flex-1 md:w-full">
        <span class="mb-1 inline-flex md:hidden">${topStoryBadgeHtml(rank)}</span>
        <span class="block w-full line-clamp-2 text-sm font-bold leading-snug text-stone-900 transition group-hover:text-[#b85c48] dark:text-white dark:group-hover:text-[#d1745f] md:mt-3 ${isFirst ? 'md:text-base' : ''}">${escapeHtml(story.title || 'Truyện')}</span>
        <span class="mt-1.5 flex max-w-full flex-wrap items-center gap-1.5 text-xs md:justify-center">
          <span ${story.author_id ? `data-profile-id="${escapeHtml(story.author_id)}" title="Xem hồ sơ tác giả"` : ''} class="min-w-0 truncate ${story.author_id ? 'cursor-pointer transition hover:text-[#b85c48] dark:hover:text-[#d1745f] ' : ''}${aStyle ? `${aStyle.name} font-bold` : 'text-stone-500 dark:text-stone-400'}">${escapeHtml(story.author_name || 'Đang cập nhật')}</span>
        </span>
        ${story.genre ? `<span class="mt-2 inline-block max-w-full truncate rounded-full border border-[#f59e0b]/40 bg-[#f59e0b]/10 px-2 py-0.5 align-middle text-[10px] font-medium text-amber-600 dark:text-amber-400 md:inline-flex">${escapeHtml(story.genre)}</span>` : ''}
        <span class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold text-stone-500 dark:text-stone-400 md:mt-3 md:justify-center">${podiumStatsHtml(tab, story)}</span>
      </span>
    </a>`;
}

function leaderboardRestItemHtml(story, rank, metricHtml) {
  return `
    <a href="${storyUrl(story.id)}" class="group flex items-center gap-3 rounded-2xl border border-stone-200 bg-white p-3 shadow-sm transition hover:border-[#b85c48]/40 hover:shadow-md dark:border-white/10 dark:bg-[#1c1c1c]">
      <span class="w-9 shrink-0 text-center font-serif text-xl font-bold text-stone-400 dark:text-stone-500">${String(rank).padStart(2, '0')}</span>
      <span class="relative h-14 w-10 shrink-0 overflow-hidden rounded-lg border border-stone-200 bg-stone-100 dark:border-white/10 dark:bg-white/5">${coverHtml(story, false)}</span>
      <span class="min-w-0 flex-1">
        <span class="block truncate font-semibold text-stone-900 transition group-hover:text-[#b85c48] dark:text-white dark:group-hover:text-[#d1745f]">${escapeHtml(story.title || 'Truyện')}</span>
        <span ${story.author_id ? `data-profile-id="${escapeHtml(story.author_id)}" title="Xem hồ sơ tác giả"` : ''} class="mt-0.5 block truncate text-xs text-stone-500 dark:text-stone-400 ${story.author_id ? 'cursor-pointer transition hover:text-[#b85c48] dark:hover:text-[#d1745f]' : ''}">${escapeHtml(story.author_name || 'Đang cập nhật')}${story.genre ? ` · ${escapeHtml(story.genre)}` : ''}</span>
      </span>
      <span class="shrink-0 text-xs font-semibold text-stone-500 dark:text-stone-400">${metricHtml}</span>
    </a>`;
}


function leaderboardMetricHtml(list, story) {
  if (list === 'likes') {
    return `<span class="inline-flex items-center gap-1 text-[#b85c48] dark:text-[#d1745f]">${svgIcon('heart', 'h-3.5 w-3.5')} ${Number(story.likeCount || 0).toLocaleString('vi-VN')}</span>`;
  }
  if (list === 'views') return `<span class="inline-flex items-center gap-1">${svgIcon('eye', 'h-3.5 w-3.5')} ${formatViews(story.views ?? 0)}</span>`;
  if (list === 'rating') {
    return story.ratingCount > 0
      ? `<span class="inline-flex items-center gap-1"><span class="text-[#f59e0b]">${svgIcon('star', 'h-3.5 w-3.5')}</span> ${Number(story.avgRating).toFixed(1)} <span class="font-normal text-stone-400">(${story.ratingCount})</span></span>`
      : 'Chưa đánh giá';
  }
  return Number.isInteger(story.chapterCount) ? `${story.chapterCount} chương` : '—';
}


async function loadLeaderboard() {
  if (!els.leaderboardList) return;
  try {
    const [viewsRes, newestRes, poolRes, likesRes, ranksRes] = await Promise.allSettled([
      fetchStories({ sort: 'views', pageSize: 9 }),
      fetchStories({ sort: 'updated', pageSize: 9 }),
      fetchStories({ sort: 'views', pageSize: 30 }), // pool để xếp Top Đánh giá cao client-side
      fetchTopStoriesByLikes(9), // tab Top Yêu thích (#85): tổng tim chương
      fetchTopAuthorRanks(), // hào quang tên tác giả Top trên bục (#85)
    ]);
    const toList = (r) => (r.status === 'fulfilled' && !r.value?.error)
      ? mergeRatings(r.value.stories).map((st) => ({
        ...st,
        chapterCount: Number.isInteger(st.chapterCount) ? st.chapterCount : (st.chapters?.[0]?.count ?? null),
      })) : [];
    const viewsList = toList(viewsRes);
    const newestList = toList(newestRes);
    const pool = toList(poolRes);
    const ratingList = pool
      .slice()
      .sort((a, b) => (b.avgRating - a.avgRating) || (b.ratingCount - a.ratingCount))
      .slice(0, 9);
    const likesList = likesRes.status === 'fulfilled' && !likesRes.value?.error
      ? mergeRatings(likesRes.value.stories || []) : [];
    if (ranksRes.status === 'fulfilled' && ranksRes.value) topAuthorRanks = ranksRes.value;
    state.leaderboard = { views: viewsList, rating: ratingList, newest: newestList, likes: likesList };
    renderLeaderboard(leaderboardTab);
  } catch (e) {
    console.warn('[home] leaderboard lỗi:', e);
    renderLeaderboardEmpty();
  }
}


function renderLeaderboard(tab) {
  leaderboardTab = tab;
  els.leaderboardTabs?.querySelectorAll('button[data-lb]').forEach((btn) => {
    const on = btn.dataset.lb === tab;
    btn.setAttribute('aria-selected', String(on));
    btn.classList.toggle('bg-[#b85c48]/10', on);
    btn.classList.toggle('text-[#b85c48]', on);
    btn.classList.toggle('text-stone-600', !on);
    btn.classList.toggle('dark:text-stone-300', !on);
    btn.classList.toggle('hover:bg-stone-100', !on);
    btn.classList.toggle('dark:hover:bg-white/5', !on);
  });
  const list = state.leaderboard?.[tab] || [];
  if (!list.length) { renderLeaderboardEmpty(); return; }
  els.leaderboardList.setAttribute('aria-busy', 'false');
  // Tầng 1 — Bục Vinh Danh (#85): đủ 3 hạng thì DOM là [2, 1, 3], CSS order
  // đặt Hạng 1 ở giữa trên desktop và xếp dọc 1 -> 2 -> 3 trên mobile.
  const top3 = list.slice(0, 3);
  const rest = list.slice(3, 9);
  const podiumOrder = top3.length === 3 ? [top3[1], top3[0], top3[2]] : top3;
  const podiumHtml = podiumOrder.length
    ? `<div class="col-span-full grid gap-4 pt-3 md:grid-cols-3 md:items-end">${podiumOrder.map((story) => podiumCardHtml(story, top3.indexOf(story) + 1, tab)).join('')}</div>`
    : '';
  // Tầng 2 — Hạng 04-09 (#85): desktop 04-06 cột trái, 07-09 cột phải;
  // mobile 1 cột vẫn đúng thứ tự 04 -> 09 nhờ hai khối xếp chồng.
  const chunk = (items, offset) => `<div class="space-y-3">${items.map((story, i) => leaderboardRestItemHtml(story, offset + i + 1, leaderboardMetricHtml(tab, story))).join('')}</div>`;
  const restHtml = rest.length
    ? `<div class="col-span-full grid gap-3 md:grid-cols-2 md:gap-x-5">${chunk(rest.slice(0, 3), 3)}${rest.length > 3 ? chunk(rest.slice(3), 6) : ''}</div>`
    : '';
  els.leaderboardList.innerHTML = podiumHtml + restHtml;
}


function renderLeaderboardEmpty() {
  els.leaderboardList?.setAttribute('aria-busy', 'false');
  els.leaderboardList.innerHTML = `
    <div class="col-span-full flex flex-col items-center gap-2 py-10 text-center">
      ${svgIcon('layers', 'h-10 w-10 opacity-40')}
      <p class="font-medium text-stone-500 dark:text-stone-400">Chưa có tác phẩm để xếp hạng.</p>
      <p class="text-sm text-stone-400 dark:text-stone-500">Hãy là người đầu tiên đăng truyện lên Tài Văn Các.</p>
    </div>`;
}


// ------------------------- Bộ lọc nâng cao (trạng thái + sắp xếp) -------------------------

function renderStatusFilter() {
  if (!els.statusFilter) return;
  els.statusFilter.querySelectorAll('button[data-status]').forEach((btn) => {
    const on = (btn.dataset.status || '') === state.progress;
    btn.className = `${FILTER_BTN_BASE} ${on ? FILTER_BTN_ON : FILTER_BTN_OFF}`; // (#133) một màu active duy nhất
  });
}

// Bộ lọc định dạng (#73): Tất cả định dạng / Truyện chữ / Truyện Chat —
// (#133) nút bật dùng cùng màu nhấn #b85c48 như mọi nhóm khác.
function renderFormatFilter() {
  if (!els.formatFilter) return;
  els.formatFilter.querySelectorAll('button[data-format]').forEach((btn) => {
    const on = (btn.dataset.format || 'all') === (state.format || 'all');
    btn.className = `${FILTER_BTN_BASE} ${on ? FILTER_BTN_ON : FILTER_BTN_OFF}`;
  });
}

function setFormat(format) {
  state.format = ['novel', 'chat'].includes(format) ? format : 'all';
  state.page = 1;
  syncUrl();
  renderFormatFilter();
  loadStories();
}


// Đồng bộ URL (search/genre/status/sort) để chia sẻ / F5 giữ đúng bộ lọc
function syncUrl() {
  const q = new URLSearchParams(location.search);
  if (state.search) q.set('search', state.search); else q.delete('search');
  if (state.genre) q.set('genre', state.genre); else q.delete('genre');
  if (state.tags.length) q.set('tag', state.tags.join(',')); else q.delete('tag'); // (#131) ?tag=A,B
  if (state.progress) q.set('status', state.progress); else q.delete('status');
  if (state.format && state.format !== 'all') q.set('format', state.format); else q.delete('format');
  if (state.sort && state.sort !== 'updated') q.set('sort', state.sort); else q.delete('sort');
  const qs = q.toString();
  history.replaceState(null, '', 'index.html' + (qs ? `?${qs}` : ''));
}


function setStatus(status) {
  state.progress = status;
  state.page = 1;
  syncUrl();
  renderStatusFilter();
  loadStories();
}


function setSort(sort) {
  state.sort = sort;
  state.page = 1;
  syncUrl();
  loadStories();
}


function clearFilters() {
  state.search = '';
  state.tags = []; // (#131)
  state.genre = '';
  state.progress = '';
  state.format = 'all';
  state.sort = 'updated';
  state.page = 1;
  syncUrl();
  renderGenreSelect();
  renderStatusFilter();
  renderFormatFilter();
  renderTagQuickFilter(); // (#131)
  tagPanelQuery = '';
  const panelSearch = document.getElementById('tag-panel-search');
  if (panelSearch) panelSearch.value = '';
  renderTagPanel();
  if (els.sortSelect) els.sortSelect.value = 'updated';
  loadStories();
}


function setLeaderboardTab(tab) {
  if (!['views', 'rating', 'newest'].includes(tab)) return;
  if (state.leaderboard) renderLeaderboard(tab);
  else { leaderboardTab = tab; loadLeaderboard(); }
}


// ------------------------- Tết Đinh Mùi 2027 — Băng rôn chúc mừng -------------------------

// Dải băng rôn chúc mừng: đóng -> ẩn, lưu trạng thái vào sessionStorage (chỉ hiện session)
function initTetRibbon() {
  if (els.ribbonClose?.dataset.bound) return;
  if (!els.ribbon || !els.ribbonClose) return;
  els.ribbonClose.dataset.bound = '1';
  try {
    if (sessionStorage.getItem('tvc_ribbon_closed') === '1') {
      els.ribbon.classList.add('hidden');
    }
  } catch { /* sessionStorage bị chặn -> vẫn hiện băng rôn */ }
  els.ribbonClose.addEventListener('click', () => {
    els.ribbon.classList.add('hidden');
    try { sessionStorage.setItem('tvc_ribbon_closed', '1'); } catch { /* bỏ qua */ }
  });
}

// ------------------------- Sự kiện & khởi động -------------------------

function setGenre(genre) {
  state.genre = genre;
  state.page = 1;
  // Đồng bộ URL để chia sẻ / F5 giữ đúng bộ lọc
  const q = new URLSearchParams(location.search);
  if (genre) q.set('genre', genre); else q.delete('genre');
  const qs = q.toString();
  history.replaceState(null, '', 'index.html' + (qs ? `?${qs}` : ''));
  renderGenreSelect();
  loadStories();
}

function bindEvents() {
  // "Bắt đầu sáng tác": chưa đăng nhập -> login.html?tab=register&next=profile.html;
  // đã đăng nhập -> admin.html (có quyền quản lý: admin / tác giả đã duyệt)
  // hoặc profile.html (tác giả đang chờ duyệt).
  els.heroSignup?.addEventListener('click', async (e) => {
    e.preventDefault();
    const user = await getCurrentUser().catch(() => null);
    if (!user) {
      window.location.href = 'login.html?tab=register&next=profile.html';
      return;
    }
    // Đã đăng nhập: vào Trung tâm Quản lý/Phòng Sáng Tác (có quyền quản lý)
    // hoặc trang cá nhân tác giả
    try {
      const { profile } = await fetchMyProfile(user.id);
      const canManage = profile?.role === 'admin'
        || (profile?.role === 'author' && profile?.is_approved === true);
      window.location.href = canManage ? 'admin.html' : 'profile.html';
    } catch {
      window.location.href = 'profile.html';
    }
  });

  // Tủ sách: chuyển tab giữa Đang đọc dở / Đang theo dõi
  els.shelfTabs?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-shelf]');
    if (!btn) return;
    setShelfTab(btn.dataset.shelf);
  });

  els.pagination?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-page]');
    if (!btn || btn.disabled) return;
    state.page = Number(btn.dataset.page);
    loadStories();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  els.headerPagination?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-hp]');
    if (!btn || btn.disabled) return;
    state.page += btn.dataset.hp === 'next' ? 1 : -1;
    loadStories();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  // (#133) Thể loại là select: đổi lựa chọn -> lọc ngay như chip cũ
  document.getElementById('genre-select')?.addEventListener('change', (e) => {
    setGenre(e.target.value);
  });

  // Bộ lọc nâng cao: Trạng thái + Sắp xếp + Xóa bộ lọc
  els.statusFilter?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-status]');
    if (!btn) return;
    setStatus(btn.dataset.status || '');
  });

  // Bộ lọc định dạng (#73): Tất cả định dạng / Truyện chữ / Truyện Chat
  els.formatFilter?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-format]');
    if (!btn) return;
    setFormat(btn.dataset.format || 'all');
  });

  els.sortSelect?.addEventListener('change', (e) => {
    setSort(e.target.value);
  });

  // Bỏ 1 tag khỏi bộ lọc (nút x trên từng chip tag đang lọc) (#131)
  document.getElementById('tag-filter')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-clear-tag]');
    if (!btn) return;
    const removing = normTag(btn.dataset.clearTag);
    state.tags = state.tags.filter((t) => normTag(t) !== removing);
    state.page = 1;
    syncUrl();
    renderTagFilter();
    renderTagQuickFilter();
    loadStories();
  });

  // Hàng Tag gọn: bấm chip nổi bật chọn/bỏ tag (#133)
  document.getElementById('tag-quick-filter')?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-quick-tag]');
    if (chip) toggleQuickTag(chip.dataset.quickTag);
  });

  // (#133) Bảng Tag 3 nhóm: mở/đóng, chọn/bỏ tag, xóa lọc, tìm nhanh
  document.getElementById('tag-panel-toggle')?.addEventListener('click', () => {
    setTagPanelOpen(!tagPanelOpen);
  });
  document.getElementById('tag-panel')?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-panel-tag]');
    if (chip) { toggleQuickTag(chip.dataset.panelTag); return; }
    if (e.target.closest('#tag-panel-clear')) {
      if (!state.tags.length) return;
      state.tags = [];
      state.page = 1;
      syncUrl();
      renderTagFilter();
      renderTagQuickFilter();
      renderTagPanel();
      loadStories();
    }
  });
  document.getElementById('tag-panel-search')?.addEventListener('input', (e) => {
    tagPanelQuery = e.target.value;
    renderTagPanel();
  });

  els.clearFilters?.addEventListener('click', clearFilters);

  // Bảng Xếp Hạng: chuyển tab
  els.leaderboardTabs?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-lb]');
    if (!btn) return;
    setLeaderboardTab(btn.dataset.lb);
  });

  // Tủ sách: bỏ theo dõi
  els.shelf?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-unfollow]');
    if (!btn) return;
    removeFollow(btn.dataset.unfollow);
    renderShelf();
  });
}

// Tên tác giả nằm trong thẻ truyện bọc <a> lớn nên không lồng <a> con được:
// dùng span[data-profile-id] + handler ủy quyền một lần, chặn lan truyền
// để click vào tên mở hồ sơ công khai thay vì trang truyện (#96).
function wireProfileLinks() {
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-profile-id]');
    if (!el || !el.dataset.profileId) return;
    e.preventDefault();
    e.stopPropagation();
    window.location.href = `profile.html?id=${encodeURIComponent(el.dataset.profileId)}`;
  });
}

async function init() {
  wireProfileLinks();
  // Đọc từ khóa tìm kiếm + thể loại ban đầu từ URL: index.html?search=...&genre=...
  const urlParams = new URLSearchParams(location.search);
  const urlSearch = urlParams.get('search') || urlParams.get('q') || '';
  const urlGenre = urlParams.get('genre') || '';
  if (GENRES.includes(urlGenre)) state.genre = urlGenre;
  const urlStatus = urlParams.get('status') || '';
  if (['ongoing', 'completed', 'paused'].includes(urlStatus)) state.progress = urlStatus;
  const urlFormat = urlParams.get('format') || '';
  if (['novel', 'chat'].includes(urlFormat)) state.format = urlFormat;
  const urlSort = urlParams.get('sort') || '';
  if (['updated', 'views', 'rating', 'chapters'].includes(urlSort)) state.sort = urlSort;
  loadTagFromUrl();
  renderTagQuickFilter(); // (#131) hiện hàng Tag nổi bật ngay khi vào trang
  if (urlParams.get('tagpanel') === '1') setTagPanelOpen(true); // (#134) Popover header mở sẵn Bảng Tag

  // Header (có ô tìm kiếm) + footer dùng chung
  await mountHeader({
    search: true,
    onSearch: (q) => {
      state.search = q;
      state.page = 1;
      loadStories();
      // Cuộn xuống danh sách kết quả khi tìm từ Mobile Menu Drawer
      setTimeout(() => {
        const grid = document.getElementById('story-grid');
        const anchor = document.getElementById('danh-sach-truyen');
        (grid || anchor)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 120);
    },
  });
  mountFooter();

  cacheEls();
  state.search = urlSearch;
  if (els.sortSelect) els.sortSelect.value = state.sort;
  renderGenreSelect();
  renderStatusFilter();
  renderFormatFilter();
  renderShelf();

  // Tết Đinh Mùi 2027: băng rôn chúc mừng
  initTetRibbon();

  bindEvents();

  // Khó Sự kiện đang diễn ra (chỉ hiển thị khi admin bật)
  loadActiveEventSection();
  loadNewStrip(); // Dải Mới Lên Sóng (#80) — tự ẩn khi không có truyện
  loadFeaturedStrip(); // Dải Truyện Đề Cử 24h (#90) — tự ẩn khi không có truyện đang đề cử

  // Bảng Xếp Hạng + điểm đánh giá: chạy song song với lượt tải danh sách.
  // Khi điểm đánh giá về sau, merge vào grid (badge sao) và refresh leaderboard.
  loadLeaderboard();
  const [ratingsRes] = await Promise.allSettled([fetchStoryRatingsSummary(), loadStories()]);
  if (ratingsRes?.status === 'fulfilled' && ratingsRes.value?.map) {
    state.ratings = ratingsRes.value.map;
    loadStories();
    loadLeaderboard();
  }
}

init();
