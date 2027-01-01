// ============================================================
// assets/js/story.js  —  logic trang chi tiết truyện (story.html?id=...)
// - Hero truyện (card tối #1c1c1c): ảnh bìa có đổ bóng chiều sâu +
//   tiêu đề lớn + badge trạng thái/thể loại, lưới Metadata 5 ô
//   (Tác giả · Ngày đăng · Cập nhật · Lượt xem · Số chương — icon SVG),
//   văn án thu gọn 4 dòng (Xem thêm/Thu gọn), hàng nút Đọc ngay/Đọc tiếp,
//   Nghe tiếp (tai nghe SVG), Theo dõi (tim SVG), Đề cử (localStorage)
// - Đánh giá sao 1–5 (bảng story_ratings): điểm trung bình + hover chọn sao,
//   upsert optimistic, khách bấm sao được mời đăng nhập
// - Danh sách chương + nút đảo thứ tự (Cũ nhất/Mới nhất) + ngày đăng từng chương
// - Bình luận, nút ↑ cuộn lên đầu trang
// ============================================================

import { mountHeader, mountFooter } from './layout.js';
import { getCurrentUser } from './auth.js';
import {
  fetchStoryById, fetchChapterList, fetchMyProfile,
  fetchComments, createComment, deleteComment,
  fetchStoryRatings, upsertStoryRating, summarizeRatings,
  fetchProfilesByIds, fetchAuthorChapterTotal,
  createNotification, notifyAdminUsers,
  fetchTopStoryIdsByViews, fetchTopAuthorRanks,
  claimDailyQuest, giftSpiritStones, fetchStoryGifts,
} from './api.js';
import {
  escapeHtml, readUrl, formatViews, timeAgo, progressInfo, toProgressValue, formatDate, svgIcon, getAuthorRank,
  isFollowed, toggleFollow, isNominated, toggleNominated, getProgressFor,
  avatarHtml, formatUserIdentity, updateSeoMeta, seoDescriptionText,
  adminTierOf, identityBadgesHtml, glowNameClass, topAuthorStyle, equippedNameColorClass, commentSkinClass, commentSkinOverlayHtml,
  topStoryBadgeHtml, topStoryRankOf,
  todayVN, GIFT_PACKAGES, showToast, featuredBadgeHtml, sharePageLink,
} from './utils.js';

const params = new URLSearchParams(location.search);
const storyId = params.get('id');

const els = {
  detail: document.getElementById('story-detail'),
  chapters: document.getElementById('chapter-list'),
  comments: document.getElementById('comments-section'),
};

// Dữ liệu truyện hiện tại (dùng cho các nút hành động)
const storyData = { story: null, chapters: [], firstChapterId: null, chapterSort: 'asc' };

// #85: hạng Top của truyện này (theo lượt xem) + hạng Top tác giả (theo tổng
// lượt xem) — nạp trong init()/loadComments()/loadRatings() rồi dùng khi render.
let storyTopRank = null;
let topAuthorRanks = new Map();

// Class cho tên hiển thị ở bình luận/đánh giá (#85): màu tên Tàng Bảo Các
// (#113) đứng trước hết; kế đến OWNER dùng ánh kim shimmer sẵn có trong
// story.html, PHÓ ADMIN dùng .tvc-vice-name (story.html), tác giả Top dùng
// hào quang gradient của utils, còn lại giữ màu gốc.
function storyNameClass(profile, topRank, fallbackCls) {
  // Màu tên Tàng Bảo Các (#113): thắng cả gradient danh tính admin lẫn
  // hào quang Top — chỉ khi tháo màu tên mới rơi về đặc quyền như cũ.
  const nameColorCls = equippedNameColorClass(profile);
  if (nameColorCls) return `${nameColorCls} font-extrabold`;
  const tier = adminTierOf(profile);
  if (tier === 'owner') return 'tvc-admin-name';
  if (tier === 'vice_admin') return 'tvc-vice-name';
  return glowNameClass(profile, topRank) || fallbackCls;
}

// Từ khóa gửi Admin trong bình luận (nhờ hỗ trợ / báo lỗi / hỏi thể lệ)
const ADMIN_KEYWORDS = /@admin|\badmin\b|hỗ trợ|ho\s*tro|báo lỗi|bao loi|nhờ admin|nho admin/i;

// Đảm bảo luôn có author_id hợp lệ của bảng stories trước khi ghi thông báo.
// Nếu cache bị thiếu (vd loadStoryById trả cột cũ) thì truy vấn lại 1 lần.
async function resolveStoryAuthorId() {
  const cached = storyData.story?.author_id;
  if (cached) return cached;
  try {
    const { story, error } = await fetchStoryById(storyId);
    if (!error && story?.author_id) {
      if (storyData.story) storyData.story.author_id = story.author_id;
      return story.author_id;
    }
  } catch (e) {
    console.warn('[story] Không lấy lại được author_id của truyện:', e);
  }
  return null;
}

// Ghi thông báo cho tác giả khi có tương tác từ thành viên khác.
async function notifyStoryAuthor({ type, title, message, actorId }) {
  const authorId = await resolveStoryAuthorId();
  if (!authorId || !actorId || actorId === authorId) return;
  const { error } = await createNotification({
    user_id: authorId,
    story_id: storyData.story?.id || storyId,
    type,
    title,
    message,
  });
  if (error) console.warn(`[story] Ghi thông báo ${type} thất bại:`, error);
}

// Bình luận có từ khóa gửi Admin từ thành viên khác -> thông báo Chuông cho Admin
async function notifyAdminsForComment(content, actorId) {
  if (!ADMIN_KEYWORDS.test(content || '')) return;
  const authorId = await resolveStoryAuthorId();
  // Chỉ thông báo Admin khi người bình luận là thành viên khác (không phải tác giả)
  if (!actorId || actorId === authorId) return;
  const snippet = content.length > 120 ? `${content.slice(0, 120)}…` : content;
  const { error } = await notifyAdminUsers({
    title: 'Bình luận cần hỗ trợ từ Admin',
    message: snippet,
    story_id: storyData.story?.id || storyId,
    excludeUserId: actorId,
  });
  if (error) console.warn('[story] Ghi thông báo tới Admin thất bại:', error);
}

// Tên hiển thị của người đang tương tác — dùng trong câu chữ Chuông thông báo
// để tác giả/độc giả thấy rõ NGƯỜI NÀO vừa bình luận/đánh giá (thay vì ẩn danh).
function getActorName(profile, user) {
  return profile?.display_name || user?.email?.split('@')[0] || 'Một độc giả';
}

// Thông báo Chuông cho chủ bình luận được trả lời (khi bấm nút "Trả lời").
// Bỏ qua nếu tự trả lời chính mình, hoặc người được trả lời chính là tác giả
// truyện (tác giả đã nhận thông báo bình luận ở notifyStoryAuthor -> tránh trùng 2 thông báo).
async function notifyReplyToCommentOwner({ replyToUserId, actorId, actorName }) {
  if (!replyToUserId || !actorId || replyToUserId === actorId) return;
  const authorId = await resolveStoryAuthorId();
  if (replyToUserId === authorId) return;
  const { error } = await createNotification({
    user_id: replyToUserId,
    story_id: storyData.story?.id || storyId,
    type: 'comment',
    title: 'Có người trả lời bình luận của bạn',
    message: `${actorName} đã nhắc đến bạn trong "${storyData.story?.title || 'truyện của bạn'}".`,
  });
  if (error) console.warn('[story] Ghi thông báo trả lời bình luận thất bại:', error);
}

// Trạng thái đánh giá sao (bảng story_ratings) — khai báo ở đầu module,
// TRƯỚC mọi hàm tham chiếu tới (renderRating/loadRatings/handleRateClick).
const ratingState = {
  user: null,
  profile: null,     // profile của người hiện tại (display_name, avatar_url, role)
  ratings: [],      // [{ user_id, rating }]
  average: 0,
  count: 0,
  myRating: 0,      // sao của người dùng hiện tại (0 = chưa đánh giá)
  hover: 0,         // sao đang rê chuột (0 = không rê)
  loading: true,
  available: true,  // false nếu tải/gửi đánh giá lỗi (vẫn hiển thị thông báo nhẹ)
  submitting: false,
  notice: '',
  noticeIsError: false,
};

// ------------------------- Render -------------------------

function coverHtml(story) {
  const initial = escapeHtml((story.title || 'T').trim().charAt(0).toUpperCase() || 'T');
  const fallback = `
    <div class="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-stone-100 to-stone-200 text-stone-400 dark:from-white/10 dark:to-white/5">
      <span class="text-6xl font-serif font-bold opacity-70">${initial}</span>
      ${svgIcon('book', 'h-10 w-10 opacity-50')}
    </div>`;
  // Huy hiệu góc trên-trái ảnh bìa (#73 + #85): TOP 1-3 theo lượt xem đứng
  // đầu cột huy hiệu, TRUYỆN CHAT xếp ngay bên dưới — hiện cả với fallback.
  const chatBadge = story.story_type === 'chat'
    ? `<span class="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-[#f59e0b] to-[#d97706] px-2.5 py-1 text-xs font-extrabold uppercase tracking-wide text-[#251300] shadow-md">${svgIcon('message', 'h-3.5 w-3.5')} Truyện Chat</span>`
    : '';
  const topBadge = topStoryBadgeHtml(storyTopRank);
  const featuredBadge = featuredBadgeHtml(story); // ĐỀ CỬ 24h bằng Linh Thạch (#90)
  const badgesHtml = (topBadge || featuredBadge || chatBadge)
    ? `<div class="absolute left-2 top-2 z-10 flex flex-col items-start gap-1">${topBadge}${featuredBadge}${chatBadge}</div>` : '';
  if (!story.cover_url) return `${fallback}${badgesHtml}`;
  // Fallback TRƯỚC, ảnh SAU, cả hai absolute inset-0: ảnh luôn vẽ đè lên
  // placeholder (ảnh lỗi -> onerror ẩn ảnh để lộ fallback).
  return `
    ${fallback}
    <img src="${escapeHtml(story.cover_url)}" alt="${escapeHtml(story.title)}" fetchpriority="high" decoding="async"
         class="absolute inset-0 h-full w-full object-cover"
         onerror="this.classList.add('hidden');" />${badgesHtml}`;
}

// Tag viên thuốc tình trạng kèm chấm trạng thái: hoàn thành = xanh lá trầm,
// đang ra = hổ phách, tạm dừng = xám
function progressTag(value) {
  if (!value) return '';
  const key = toProgressValue(value);
  const cls = key === 'completed'
    ? 'bg-emerald-700/15 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400'
    : key === 'ongoing'
      ? 'bg-amber-500/15 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400'
      : 'bg-stone-500/15 text-stone-600 dark:text-stone-300';
  const dot = key === 'completed' ? 'bg-emerald-500'
    : key === 'ongoing' ? 'bg-amber-500 animate-pulse' : 'bg-stone-400';
  return `<span class="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${cls}"><span class="h-1.5 w-1.5 rounded-full ${dot}"></span>${escapeHtml(progressInfo(value).label)}</span>`;
}

// Danh hiệu Tác giả (#74): đếm tổng chương của tác giả -> huy hiệu cạnh tên
async function fillAuthorRankBadge(authorId) {
  const el = document.getElementById('story-author-rank');
  if (!el || !authorId) return;
  try {
    const { total, error } = await fetchAuthorChapterTotal(authorId);
    if (error) throw error;
    const rank = getAuthorRank(total);
    el.innerHTML = `${svgIcon('crown', 'h-3 w-3')} ${escapeHtml(rank.name)}`;
    el.title = `Danh hiệu tác giả — ${total} chương đã đăng${rank.nextName ? ` · còn ${rank.remaining} chương để thăng “${rank.nextName}”` : ' · danh hiệu cao nhất'}`;
    el.classList.remove('hidden');
    el.classList.add('inline-flex');
  } catch (e) {
    console.warn('[story] Không tải được danh hiệu tác giả:', e);
  }
}

function renderStory(story, chapters) {
  const statusBadge = story.status === 'pending'
    ? `<span class="rounded-full bg-amber-500/15 px-3 py-1 text-xs font-semibold text-amber-700 dark:text-amber-400">Chưa công bố</span>`
    : '';

  // Tags: thể loại gốc + tag tự tạo (chip với border vàng khi là tag sự kiện)
  const userTags = Array.isArray(story.tags) ? story.tags : [];
  const tags = [
    progressTag(story.progress_status),
    story.story_type === 'chat' ? `<span class="inline-flex items-center gap-1.5 rounded-full bg-[#b85c48]/10 px-3 py-1 text-xs font-semibold text-[#b85c48] dark:bg-[#b85c48]/15 dark:text-[#e08a73]">${svgIcon('message', 'h-3 w-3')} Chat</span>` : '',
    story.genre ? `<span class="inline-flex items-center gap-1.5 rounded-full border border-stone-300 px-3 py-1 text-xs font-medium text-stone-600 dark:border-white/10 dark:text-stone-300">${svgIcon('tag', 'h-3 w-3')} ${escapeHtml(story.genre)}</span>` : '',
    ...userTags.map((t) => `<a href="index.html?tag=${encodeURIComponent(t)}" class="inline-flex items-center gap-1 rounded-full border border-[#f59e0b]/40 px-2.5 py-1 text-xs font-medium text-amber-600 transition hover:bg-[#f59e0b]/10 dark:text-amber-400" title="Lọc truyện theo tag: ${escapeHtml(t)}">${svgIcon('tag', 'h-3 w-3')} ${escapeHtml(t)}</a>`),
    statusBadge,
  ].filter(Boolean).join('');

  // ---- Metadata: ngày đăng (created_at) + cập nhật (chương mới nhất / updated_at)
  const publishedDate = formatDate(story.created_at) || '—';
  const latestChapterAt = chapters.reduce((max, c) => {
    const t = new Date(c.created_at).getTime();
    return Number.isNaN(t) ? max : Math.max(max, t);
  }, 0);
  const updatedRaw = latestChapterAt ? new Date(latestChapterAt).toISOString() : (story.updated_at || '');
  const updatedDate = formatDate(updatedRaw) || '—';
  const updatedRel = updatedRaw ? timeAgo(updatedRaw) : '';
  const authorName = story.author_name?.trim() || 'Ẩn danh';

  const metaItem = (icon, label, value, valueCls = '') => `
    <div class="min-w-0 rounded-xl border border-stone-200 bg-stone-50/70 px-3 py-2.5 dark:border-white/10 dark:bg-white/5" title="${escapeHtml(value)}">
      <p class="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-stone-400 dark:text-stone-500">
        <span class="inline-flex shrink-0" aria-hidden="true">${icon}</span>${label}
      </p>
      <p class="mt-1 truncate text-sm font-semibold text-stone-800 dark:text-stone-100 ${valueCls}">${escapeHtml(value)}</p>
    </div>`;

  els.detail.innerHTML = `
    <div class="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#1c1c1c] sm:p-6">
      <div class="flex flex-col gap-5 sm:flex-row sm:gap-7">
        <div class="relative w-full max-w-[13rem] shrink-0 self-start sm:w-52">
          <div aria-hidden="true" class="absolute -inset-3 rounded-[2rem] bg-[#b85c48]/20 blur-2xl"></div>
          <div class="relative aspect-[3/4] w-full overflow-hidden rounded-2xl border border-stone-200 bg-stone-100 shadow-[0_25px_50px_-12px_rgba(0,0,0,0.45)] ring-1 ring-black/10 dark:border-white/10 dark:bg-white/5 dark:shadow-[0_25px_50px_-12px_rgba(0,0,0,0.75)]">
            ${coverHtml(story)}
          </div>
        </div>
        <div class="min-w-0 flex-1">
          ${tags ? `<div class="flex flex-wrap items-center gap-2">${tags}</div>` : ''}
          <h1 class="mt-3 text-3xl font-bold leading-tight tracking-tight text-stone-900 sm:text-4xl dark:text-white">${escapeHtml(story.title)}</h1>
          <div class="mt-4">
            <p id="story-desc" class="line-clamp-4 whitespace-pre-line leading-relaxed text-stone-600 dark:text-stone-300">${escapeHtml(story.description || 'Chưa có mô tả.')}</p>
            <button type="button" id="story-desc-toggle"
                    class="mt-1.5 hidden text-xs font-semibold text-[#b85c48] transition hover:text-[#a04f3d] hover:underline">Xem thêm</button>
          </div>
          <div id="story-actions" class="mt-5 flex flex-wrap items-center gap-2.5"></div>
          <div id="story-gifts-honor" class="mt-3"></div>
        </div>
      </div>

      <div class="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <div class="min-w-0 rounded-xl border border-stone-200 bg-stone-50/70 px-3 py-2.5 dark:border-white/10 dark:bg-white/5">
          <p class="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-stone-400 dark:text-stone-500">
            <span class="inline-flex shrink-0" aria-hidden="true">${svgIcon('pen', 'h-3.5 w-3.5')}</span>Tác giả
          </p>
          <p class="mt-1 flex flex-wrap items-center gap-1.5 text-sm font-semibold text-[#b85c48] dark:text-[#d1745f]">
            ${story.author_id
              ? `<a href="profile.html?id=${encodeURIComponent(story.author_id)}" title="Xem hồ sơ tác giả" class="min-w-0 truncate transition hover:text-[#a04f3d] hover:underline hover:decoration-[#b85c48] hover:underline-offset-2 dark:hover:text-[#e08a73] dark:hover:decoration-[#d1745f]">${escapeHtml(authorName)}</a>`
              : `<span class="truncate">${escapeHtml(authorName)}</span>`}
            <span id="story-author-rank" title="Danh hiệu tác giả" class="hidden items-center gap-1 rounded-full border border-amber-400/50 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-600 dark:text-amber-300"></span>
          </p>
        </div>
        ${metaItem(svgIcon('calendar', 'h-3.5 w-3.5'), 'Ngày đăng', publishedDate)}
        ${metaItem(svgIcon('refresh', 'h-3.5 w-3.5'), 'Cập nhật', updatedDate)}
        ${metaItem(svgIcon('eye', 'h-3.5 w-3.5'), 'Lượt xem', story.views != null ? formatViews(story.views) : '0')}
        ${metaItem(svgIcon('layers', 'h-3.5 w-3.5'), 'Tổng số chương', String(chapters.length))}
      </div>
      ${updatedRel && updatedDate !== '—' ? `<p class="mt-2 text-right text-xs text-stone-400">Cập nhật ${escapeHtml(updatedRel)}</p>` : ''}

      <div id="story-rating" class="mt-5 rounded-2xl border border-stone-200 bg-stone-50/70 p-4 dark:border-white/10 dark:bg-white/5 sm:p-5">
        <div class="animate-pulse space-y-2.5" aria-hidden="true"><div class="h-3 w-32 rounded bg-stone-200 dark:bg-[#262626]"></div><div class="h-6 w-56 rounded bg-stone-200 dark:bg-[#262626]"></div></div>
      </div>
    </div>`;

  renderActions();
  setupDescToggle();
  renderRating();
}

// Văn án dài quá 4 dòng -> hiện nút Xem thêm/Thu gọn (đo overflow sau khi vẽ)
function setupDescToggle() {
  const desc = document.getElementById('story-desc');
  const btn = document.getElementById('story-desc-toggle');
  if (!desc || !btn) return;
  requestAnimationFrame(() => {
    const overflow = desc.scrollHeight > desc.clientHeight + 4;
    btn.classList.toggle('hidden', !overflow);
  });
  btn.addEventListener('click', () => {
    const clamped = desc.classList.toggle('line-clamp-4');
    btn.textContent = clamped ? 'Xem thêm' : 'Thu gọn';
  });
}

// Hàng nút: Đọc ngay/Đọc tiếp Chương X + Nghe tiếp + Theo dõi + Đề cử (icon SVG)
function renderActions() {
  const container = document.getElementById('story-actions');
  if (!container || !storyData.story) return;

  const { story, chapters, firstChapterId } = storyData;

  // Chương đọc dở (nếu còn tồn tại trong danh sách)
  const saved = getProgressFor(story.id);
  const savedValid = saved && chapters.some((c) => c.id === saved.chapterId);
  const targetChapterId = savedValid ? saved.chapterId : firstChapterId;

  const primary = targetChapterId
    ? `<a href="${readUrl(story.id, targetChapterId)}"
         class="inline-flex items-center gap-2 rounded-full bg-[#b85c48] px-5 py-2.5 text-sm font-semibold text-white shadow-[0_6px_20px_rgba(184,92,72,0.45)] ring-1 ring-white/20 transition hover:bg-[#a04f3d] hover:shadow-[0_8px_26px_rgba(184,92,72,0.55)]">
         ${svgIcon('play', 'h-3.5 w-3.5 translate-x-[1px]')} ${savedValid ? `Đọc tiếp Chương ${saved.chapterNumber}` : 'Đọc ngay'}
       </a>
       <a href="${readUrl(story.id, targetChapterId)}&autoplay=1"
         class="inline-flex items-center gap-2 rounded-full border border-stone-300 px-5 py-2.5 text-sm font-medium text-stone-700 transition hover:bg-stone-100 dark:border-white/10 dark:text-stone-200 dark:hover:bg-white/5">
         ${svgIcon('headphones', 'h-4 w-4')} ${savedValid ? 'Nghe tiếp' : 'Nghe Audio'}
       </a>`
    : '';

  const followed = isFollowed(story.id);
  const nominated = isNominated(story.id);

  const followBtn = `
    <button type="button" data-action="follow"
      class="inline-flex items-center gap-2 rounded-full border px-5 py-2.5 text-sm font-medium transition ${followed
        ? 'border-[#b85c48] bg-[#b85c48]/10 text-[#b85c48]'
        : 'border-stone-300 text-stone-600 hover:bg-stone-100 dark:border-white/10 dark:text-stone-300 dark:hover:bg-white/5'}">
      ${followed ? `${svgIcon('heart', 'h-4 w-4 fill-current')} Đã theo dõi` : `${svgIcon('heart', 'h-4 w-4')} Theo dõi`}
    </button>`;

  const nominateBtn = `
    <button type="button" data-action="nominate"
      class="inline-flex items-center gap-2 rounded-full border px-5 py-2.5 text-sm font-medium transition ${nominated
        ? 'border-emerald-600 bg-emerald-600/10 text-emerald-700 dark:text-emerald-400'
        : 'border-stone-300 text-stone-600 hover:bg-stone-100 dark:border-white/10 dark:text-stone-300 dark:hover:bg-white/5'}">
      ${nominated ? `${svgIcon('check', 'h-4 w-4')} Đã đề cử` : `${svgIcon('thumbsUp', 'h-4 w-4')} Đề cử`}
    </button>`;

  const shareBtn = `
    <button type="button" data-action="share" aria-label="Chia sẻ truyện này"
      class="inline-flex items-center gap-2 rounded-full border border-stone-300 px-5 py-2.5 text-sm font-medium text-stone-600 transition hover:bg-stone-100 dark:border-white/10 dark:text-stone-300 dark:hover:bg-white/5">
      ${svgIcon('share', 'h-4 w-4')} Chia sẻ
    </button>`;

  const giftBtn = `
    <button type="button" data-action="gift"
      class="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#f59e0b] to-[#d97706] px-5 py-2.5 text-sm font-semibold text-[#251300] shadow-[0_6px_20px_rgba(245,158,11,0.35)] ring-1 ring-amber-200/60 transition hover:brightness-105">
      ${svgIcon('gem', 'h-4 w-4')} Tặng Linh Thạch
    </button>`;

  container.innerHTML = primary + followBtn + nominateBtn + shareBtn + giftBtn;
}

// Theo dõi / Đề cử / sao đánh giá (nút render động -> dùng delegation)
els.detail?.addEventListener('click', (e) => {
  const starBtn = e.target.closest('button[data-rate-star]');
  if (starBtn) {
    handleRateClick(Number(starBtn.dataset.rateStar));
    return;
  }
  const btn = e.target.closest('button[data-action]');
  if (!btn || !storyData.story) return;
  if (btn.dataset.action === 'follow') toggleFollow(storyData.story);
  else if (btn.dataset.action === 'nominate') toggleNominated(storyData.story.id);
  else if (btn.dataset.action === 'gift') { openStoryGiftModal(); return; }
  else if (btn.dataset.action === 'share') {
    sharePageLink({
      title: `${storyData.story.title} — Tài Văn Các`,
      text: seoDescriptionText(storyData.story.description, ''),
      url: `https://taivancac.pages.dev/story.html?id=${encodeURIComponent(storyData.story.id)}`,
      copiedMessage: 'Đã sao chép liên kết truyện — sẵn sàng dán lên Facebook hoặc Zalo!',
    });
    return;
  }
  renderActions();
});

// ------------------------- Đánh giá sao 1–5 (story_ratings) -------------------------

function applyRatingsSummary() {
  const { average, count } = summarizeRatings(ratingState.ratings);
  ratingState.average = average;
  ratingState.count = count;
}

// Sao trung bình hiển thị theo tỉ lệ % (vd 4.9 -> vàng 98%)
function averageStarsHtml(average) {
  const pct = Math.max(0, Math.min(100, (Number(average) || 0) * 20));
  const row = [1, 2, 3, 4, 5].map(() => svgIcon('star', 'h-5 w-5 shrink-0')).join('');
  return `
    <span class="relative inline-flex" role="img" aria-label="Điểm trung bình ${pct.toFixed(0)}%">
      <span class="flex gap-0.5 text-stone-300 dark:text-stone-600">${row}</span>
      <span class="absolute inset-y-0 left-0 overflow-hidden" style="width:${pct}%"><span class="flex gap-0.5 text-[#f59e0b]">${row}</span></span>
    </span>`;
}

function paintStars() {
  const limit = ratingState.hover || ratingState.myRating;
  document.querySelectorAll('[data-rate-star]').forEach((btn) => {
    const v = Number(btn.dataset.rateStar);
    btn.style.color = v <= limit ? '#f59e0b' : '';
    btn.style.opacity = ratingState.submitting ? '0.6' : '';
  });
}

function renderRating() {
  const container = document.getElementById('story-rating');
  if (!container) return;
  if (ratingState.loading) {
    container.innerHTML = `
      <div class="animate-pulse space-y-2.5" aria-label="Đang tải đánh giá">
        <div class="h-3 w-32 rounded bg-stone-200 dark:bg-[#262626]"></div>
        <div class="h-6 w-56 rounded bg-stone-200 dark:bg-[#262626]"></div>
        <div class="h-3 w-44 rounded bg-stone-200 dark:bg-[#262626]"></div>
      </div>`;
    return;
  }

  const avgText = ratingState.count ? ratingState.average.toFixed(1) : '0.0';
  const starsDisabled = ratingState.loading || ratingState.submitting || !ratingState.available || isRatingBanned();

  const hintHtml = ratingState.loading
    ? `<p class="mt-2 text-xs text-stone-400">Đang tải đánh giá…</p>`
    : ratingState.notice
      ? `<p class="mt-2 text-xs ${ratingState.noticeIsError ? 'text-red-500' : 'text-emerald-600 dark:text-emerald-400'}">${escapeHtml(ratingState.notice)}</p>`
      : !ratingState.user
        ? `<p class="mt-2 text-xs text-stone-400"><a href="login.html?next=${encodeURIComponent(`story.html?id=${storyId || ''}`)}" class="font-semibold text-[#b85c48] hover:underline">Đăng nhập</a> để đánh giá truyện này.</p>`
        : isRatingBanned()
          ? `<p class="mt-2 text-xs text-red-500">${svgIcon('lock', 'h-3.5 w-3.5 inline-block align-[-2px]')} Tài khoản của bạn đã bị khóa — không thể đánh giá sao.</p>`
          : `<p class="mt-2 text-xs text-stone-400">${ratingState.myRating ? `Bạn đã đánh giá ${ratingState.myRating} sao — bấm sao khác để cập nhật.` : 'Di chuột để chọn sao, bấm để gửi đánh giá.'}</p>`;

  container.innerHTML = `
    <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p class="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-stone-400 dark:text-stone-500">${svgIcon('star', 'h-3.5 w-3.5 text-[#f59e0b]')} Đánh giá độc giả</p>
        <div class="mt-1.5 flex flex-wrap items-center gap-2">
          ${averageStarsHtml(ratingState.average)}
          <span class="text-lg font-bold text-stone-900 dark:text-white">${ratingState.available ? avgText : '—'}</span>
          <span class="text-sm text-stone-400">(${ratingState.count} đánh giá)</span>
        </div>
        ${!ratingState.loading && ratingState.count === 0 && ratingState.available
          ? '<p class="mt-1 text-xs text-stone-400">Chưa có đánh giá nào — hãy là người đầu tiên!</p>' : ''}
      </div>
      <div>
        <p class="text-sm font-medium text-stone-700 dark:text-stone-200">Đánh giá của bạn</p>
        ${ratingState.user
          ? (() => {
              const rp = ratingState.profile || {};
              const ident = formatUserIdentity(rp, ratingState.user.email || '');
              const isAdmin = rp.role === 'admin';
              const rTopRank = topAuthorRanks.get(ratingState.user.id) || null;
              const rBadges = identityBadgesHtml(rp, rTopRank, { level: true });
              // #93: Avatar + Tên một hàng, dải huy hiệu xuống dòng riêng
              // (flex-wrap) — không tràn ngang/ép dọc tên trên mobile.
              return `<a href="profile.html?id=${encodeURIComponent(ratingState.user.id)}" title="Xem trang cá nhân của bạn" class="mt-1.5 flex min-w-0 items-center gap-2">
                  ${avatarHtml(rp, ratingState.user.email || '', { size: 'h-6 w-6', ringGold: isAdmin, topRank: rTopRank })}
                  <span class="min-w-0 truncate text-sm font-medium ${storyNameClass(rp, rTopRank, 'text-stone-500 dark:text-stone-400')}">${escapeHtml(ident.name)}</span>
                </a>
                ${rBadges ? `<div class="mt-1 flex flex-wrap items-center gap-1.5">${rBadges}</div>` : ''}`;
            })()
          : ''}
        <div id="rating-stars" class="mt-2 flex items-center gap-1" role="radiogroup" aria-label="Chọn số sao đánh giá">
          ${[1, 2, 3, 4, 5].map((i) => `
            <button type="button" data-rate-star="${i}" ${starsDisabled ? 'disabled' : ''}
                    class="p-0.5 text-stone-300 transition hover:text-[#f59e0b] disabled:cursor-not-allowed dark:text-stone-600"
                    title="${i} sao" aria-label="${i} sao">${svgIcon('star', 'pointer-events-none h-6 w-6')}</button>`).join('')}
        </div>
        ${hintHtml}
      </div>
    </div>`;

  paintStars();
}

// Hover sao: tô preview tới sao đang rê; rời cụm sao -> về điểm của mình
els.detail?.addEventListener('mouseover', (e) => {
  const btn = e.target.closest('button[data-rate-star]');
  if (btn && !btn.disabled) {
    ratingState.hover = Number(btn.dataset.rateStar) || 0;
    paintStars();
  }
});
els.detail?.addEventListener('mouseout', (e) => {
  if (!e.target.closest('button[data-rate-star]')) return;
  if (!e.relatedTarget?.closest?.('#rating-stars')) {
    ratingState.hover = 0;
    paintStars();
  }
});

// Kiểm tra khóa tài khoản cho khu đánh giá sao
function isRatingBanned() {
  return ratingState.profile?.is_banned === true;
}

async function loadRatings() {
  ratingState.loading = true;
  renderRating();
  // Hạng Top tác giả (#85) cho danh tính cạnh khung sao — cache ở api.js.
  try { topAuthorRanks = await fetchTopAuthorRanks(); } catch { /* giữ map rỗng */ }
  try {
    if (!ratingState.user) {
      try { ratingState.user = await getCurrentUser(); } catch { /* khách */ }
    }
    const { ratings, average, count, error } = await fetchStoryRatings(storyId);
    if (error) throw error;
    ratingState.ratings = ratings;
    ratingState.average = average;
    ratingState.count = count;
    ratingState.myRating = ratingState.user
      ? (ratings.find((r) => r.user_id === ratingState.user.id)?.rating || 0)
      : 0;
  } catch (e) {
    // Bảng story_ratings chưa có / lỗi mạng: về trạng thái mặc định sạch
    // ("Chưa có đánh giá" + khung sao vẫn hiện) thay vì treo hay đỏ trang.
    console.warn('[story] Chưa tải được đánh giá sao, hiển thị mặc định:', e);
    ratingState.ratings = [];
    ratingState.average = 0;
    ratingState.count = 0;
    ratingState.myRating = 0;
    ratingState.available = true;
    ratingState.notice = '';
    ratingState.noticeIsError = false;
  } finally {
    ratingState.loading = false;
    renderRating();
  }
}

async function handleRateClick(value) {
  if (!Number.isInteger(value) || value < 1 || value > 5) return;
  if (ratingState.loading || ratingState.submitting) return;
  if (!ratingState.available) {
    ratingState.notice = 'Chưa tải được đánh giá sao cho truyện này.';
    ratingState.noticeIsError = true;
    renderRating();
    return;
  }
  if (!ratingState.user) {
    ratingState.notice = 'Đăng nhập để đánh giá truyện này.';
    ratingState.noticeIsError = false;
    renderRating();
    return;
  }
  // Tài khoản bị khóa: chặn đánh giá sao với thông báo rõ
  if (ratingState.profile?.is_banned === true) {
    ratingState.notice = 'Tài khoản của bạn đã bị khóa — không thể đánh giá sao. Vui lòng liên hệ Quản trị viên.';
    ratingState.noticeIsError = true;
    renderRating();
    return;
  }

  // Cập nhật lạc quan (optimistic): điểm trung bình đổi ngay, lỗi thì hoàn tác
  const userId = ratingState.user.id;
  const prev = {
    ratings: ratingState.ratings.map((r) => ({ ...r })),
    myRating: ratingState.myRating,
  };
  ratingState.ratings = [
    ...ratingState.ratings.filter((r) => r.user_id !== userId),
    { user_id: userId, rating: value },
  ];
  ratingState.myRating = value;
  applyRatingsSummary();
  ratingState.submitting = true;
  ratingState.notice = '';
  renderRating();

  let error = null;
  try {
    ({ error } = await upsertStoryRating({ story_id: storyId, user_id: userId, rating: value }));
  } catch (e) { error = e; }
  ratingState.submitting = false;
  if (error) {
    ratingState.ratings = prev.ratings;
    ratingState.myRating = prev.myRating;
    applyRatingsSummary();
    ratingState.notice = `Lỗi gửi đánh giá: ${error.message}`;
    ratingState.noticeIsError = true;
  } else {
    ratingState.notice = `Đã lưu đánh giá ${value} sao. Cảm ơn bạn!`;
    ratingState.noticeIsError = false;

    // Chuông thông báo: tác giả được thông báo điểm sao mới kèm tên người đánh giá
    // (tránh tự thông báo khi tác giả tự đánh giá truyện của mình)
    const actorName = getActorName(ratingState.profile, ratingState.user);
    await notifyStoryAuthor({
      type: 'rating',
      title: 'Truyện của bạn được đánh giá',
      message: `${actorName} vừa đánh giá ${value} sao cho "${storyData.story?.title || 'truyện của bạn'}".`,
      actorId: userId,
    });
  }
  renderRating();
}

// Ngoại hình nút đảo thứ tự chương (Cũ nhất / Mới nhất)
function updateChapterSortButtons() {
  document.querySelectorAll('[data-chapter-sort]').forEach((btn) => {
    const active = btn.dataset.chapterSort === storyData.chapterSort;
    btn.className = `rounded-full px-3 py-1.5 text-xs font-medium transition ${
      active ? 'bg-[#b85c48] text-white shadow-sm' : 'opacity-70 hover:bg-black/5 dark:hover:bg-white/5'
    }`;
  });
}

// Đảo thứ tự hiển thị danh sách chương
document.getElementById('chapter-sort')?.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-chapter-sort]');
  if (!btn) return;
  storyData.chapterSort = btn.dataset.chapterSort === 'desc' ? 'desc' : 'asc';
  updateChapterSortButtons();
  renderChapters(storyData.chapters);
});

function renderChapters(chapters) {
  const countLabel = document.getElementById('chapter-count-label');
  if (countLabel) countLabel.textContent = chapters.length ? `(${chapters.length} chương)` : '';

  if (!chapters.length) {
    els.chapters.innerHTML =
      `<p class="rounded-xl border border-dashed border-white/20 py-8 text-center text-stone-500 dark:text-stone-400">Chưa có chương nào.</p>`;
    return;
  }

  const sorted = [...chapters].sort((a, b) =>
    storyData.chapterSort === 'desc'
      ? (b.chapter_number || 0) - (a.chapter_number || 0)
      : (a.chapter_number || 0) - (b.chapter_number || 0));

  els.chapters.innerHTML = `
    <ol class="divide-y divide-stone-100 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm dark:divide-white/5 dark:border-white/10 dark:bg-[#1c1c1c]">
      ${sorted.map((c) => {
        const label = c.title?.trim() || `Chương ${c.chapter_number}`;
        const date = formatDate(c.created_at);
        return `
          <li>
            <a href="${readUrl(storyId, c.id)}" class="group flex items-center justify-between gap-3 px-4 py-3.5 transition hover:bg-[#b85c48]/5 sm:px-5">
              <span class="flex min-w-0 items-center gap-3 text-sm">
                <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-stone-100 text-xs font-semibold text-stone-500 transition group-hover:bg-[#b85c48]/15 group-hover:text-[#b85c48] dark:bg-white/5 dark:text-stone-400">${c.chapter_number}</span>
                <span class="truncate font-medium text-stone-700 group-hover:text-[#b85c48] dark:text-stone-200">${escapeHtml(label)}</span>
              </span>
              <span class="flex shrink-0 items-center gap-2.5">
                ${c.views != null ? `<span class="inline-flex items-center gap-1 text-xs text-stone-400 dark:text-stone-500" title="Lượt đọc chương này">${svgIcon('eye', 'h-3 w-3')} ${formatViews(Number(c.views) || 0)}</span>` : ''}
                ${date ? `<span class="text-xs text-stone-400 dark:text-stone-500">${date}</span>` : ''}
                <span class="text-stone-300 transition group-hover:translate-x-0.5 group-hover:text-[#b85c48] dark:text-stone-600" aria-hidden="true">→</span>
              </span>
            </a>
          </li>`;
      }).join('')}
    </ol>`;
}

function renderMessage(message, isError = false) {
  els.detail.innerHTML =
    `<p class="py-16 text-center ${isError ? 'text-red-600' : 'text-stone-500 dark:text-stone-400'}">${escapeHtml(message)}</p>`;
  els.chapters.innerHTML = '';
}

// ------------------------- Bình luận -------------------------

const commentState = {
  user: null,
  profile: null,        // profile của người hiện tại (đang bình luận)
  isAdmin: false,
  comments: [],
  profiles: new Map(),  // id -> profile (danh tính bình luận viên)
};

// Đích trả lời khi bấm nút "Trả lời" trên một bình luận: lưu user_id chủ bình luận
// để sau khi gửi thành công thì báo Chuông cho đúng người đó (notifyReplyToCommentOwner).
let replyToUserId = null;
let replyToName = '';

function renderComments() {
  if (!els.comments) return;

  // Tài khoản bị khóa: không cho bình luận, thay khung soạn bằng thông báo rõ
  const banned = commentState.profile?.is_banned === true;
  if (banned) {
    els.comments.innerHTML = `
      <div class="mb-5 rounded-2xl border border-red-200 bg-red-50 p-4 dark:border-red-900/60 dark:bg-red-950/40">
        <p class="flex items-center gap-2 text-sm font-medium text-red-700 dark:text-red-400">
          ${svgIcon('lock', 'h-4 w-4 shrink-0')}
          Tài khoản của bạn đã bị khóa
        </p>
        <p class="mt-1 text-xs text-red-600/80 dark:text-red-400/80">
          Bạn không thể bình luận hay đánh giá sao trên trang này. Vui lòng liên hệ Quản trị viên để được hỗ trợ.
        </p>
      </div>`;
    return;
  }

  // Khung soạn (đã đăng nhập) / mời đăng nhập (khách)
  const me = commentState.profile || {};
  const meIdentity = formatUserIdentity(me, commentState.user?.email || '');
  const meIsAdmin = me.role === 'admin';
  const meTopRank = commentState.user ? (topAuthorRanks.get(commentState.user.id) || null) : null;
  const meBadges = identityBadgesHtml(me, meTopRank, { level: true });
  const composer = commentState.user
    ? `
      <form id="comment-form" class="mb-5 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#1c1c1c]">
        <a href="profile.html?id=${encodeURIComponent(commentState.user.id)}" title="Trang cá nhân của bạn" class="flex items-center gap-2">
          ${avatarHtml(me, commentState.user?.email || '', { size: 'h-7 w-7', ringGold: meIsAdmin, topRank: meTopRank })}
          <span class="min-w-0 flex-1 truncate text-sm font-medium ${storyNameClass(me, meTopRank, 'text-stone-700 dark:text-stone-200')}">${escapeHtml(meIdentity.name)}</span>
        </a>
        ${meBadges ? `<div class="mt-1.5 mb-2 flex flex-wrap items-center gap-1.5">${meBadges}</div>` : ''}
        <textarea id="comment-input" rows="3" maxlength="1000"
                  placeholder="Chia sẻ cảm nhận về truyện..."
                  class="w-full resize-y rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-800 transition
                         placeholder:text-stone-400 focus:border-[#b85c48] focus:outline-none focus:ring-2 focus:ring-[#b85c48]/40
                         dark:border-white/10 dark:bg-white/5 dark:text-stone-100"></textarea>
        <div class="mt-2 flex items-center gap-3">
          <p id="comment-error" class="hidden text-sm text-red-600"></p>
          <button id="comment-submit" type="submit"
                  class="ml-auto rounded-full bg-[#b85c48] px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[#a04f3d] disabled:cursor-not-allowed disabled:opacity-60">
            Gửi bình luận
          </button>
        </div>
      </form>`
    : `
      <p class="mb-5 rounded-2xl border border-dashed border-white/20 p-4 text-center text-sm text-stone-500 dark:text-stone-400">
        <a href="login.html?next=${encodeURIComponent(`story.html?id=${storyId || ''}`)}"
           class="font-medium text-[#b85c48] hover:underline">Đăng nhập</a>
        để tham gia bình luận.
      </p>`;

  const list = commentState.comments.length
    ? `<ul class="space-y-3">${commentState.comments.map((c) => {
        const canDelete = commentState.user
          && (commentState.isAdmin || c.user_id === commentState.user.id);
        const prof = commentState.profiles.get(c.user_id);
        const { name } = formatUserIdentity(prof, c.email || '');
        const isAdmin = prof?.role === 'admin';
        const tier = adminTierOf(prof);
        const topRank = topAuthorRanks.get(c.user_id) || null;
        const skinCls = commentSkinClass(prof); // Khung thẻ bình luận (#100) — theo #113 thắng khung đặc quyền khi đang trang bị
        const cardCls = skinCls
          ? `rounded-2xl p-4 shadow-sm ${skinCls}`
          : tier === 'owner'
            ? 'tvc-admin-card rounded-2xl p-4 shadow-sm'
            : tier === 'vice_admin'
              ? 'tvc-vice-card rounded-2xl p-4 shadow-sm'
              : topRank
                ? `rounded-2xl border bg-white p-4 dark:border-white/10 dark:bg-[#1c1c1c] ${topAuthorStyle(topRank).card}`
                : 'rounded-2xl border border-stone-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#1c1c1c]';
        // #81: bình luận theo chương -> badge "Chương N" cạnh tên người
        // bình luận, bấm vào mở thẳng chương đó. fetchComments() đã join
        // chapters(id, chapter_number, title) vào c.chapter/c.chapters.
        const chapterInfo = c.chapter || c.chapters;
        const chapterId = c.chapter_id || chapterInfo?.id;
        const badges = identityBadgesHtml(prof, topRank, { level: true });
        const chapterBadge = chapterId
          ? `<a href="${readUrl(storyId, chapterId)}" title="Mở chương này" class="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#b85c48]/30 bg-[#b85c48]/10 px-2 py-0.5 text-[10px] font-bold text-[#b85c48] transition hover:bg-[#b85c48]/20 dark:border-[#b85c48]/40 dark:text-[#d1745f]">${svgIcon('message-circle', 'h-3 w-3')} Chương${chapterInfo?.chapter_number != null ? ` ${chapterInfo.chapter_number}` : ''}</a>`
          : '';
        return `
          <li class="${cardCls}">${skinCls ? commentSkinOverlayHtml(prof) : ''}
            <div class="flex items-center gap-3">
              <a href="profile.html?id=${encodeURIComponent(c.user_id || '')}" title="Xem hồ sơ" class="shrink-0 rounded-full transition hover:opacity-85 focus:outline-none focus:ring-2 focus:ring-[#b85c48]/60">${avatarHtml(prof, c.email || '', { size: 'h-8 w-8', ringGold: isAdmin, topRank })}</a>
              <div class="min-w-0 flex-1 overflow-x-hidden">
                <p class="flex min-w-0 items-center gap-1.5 text-sm font-medium">
                  <a href="profile.html?id=${encodeURIComponent(c.user_id || '')}" title="Xem hồ sơ" class="min-w-0 truncate transition hover:text-[#b85c48] hover:underline hover:decoration-[#b85c48] hover:underline-offset-2 dark:hover:text-[#d1745f] dark:hover:decoration-[#d1745f] ${storyNameClass(prof, topRank, 'text-stone-700 dark:text-stone-200')}">${escapeHtml(name)}</a>
                  ${chapterBadge}
                </p>
                ${badges ? `<p class="mt-1 flex flex-wrap items-center gap-1.5">${badges}</p>` : ''}
                <p class="text-xs text-stone-400">${timeAgo(c.created_at)}</p>
              </div>
              <span class="flex shrink-0 items-center gap-1">
                <button type="button" data-reply-comment="${escapeHtml(c.id)}" data-reply-user-id="${escapeHtml(c.user_id || '')}"
                        aria-label="Trả lời ${escapeHtml(name)}" title="Trả lời ${escapeHtml(name)}"
                        class="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#b85c48] transition hover:bg-[#b85c48]/10 dark:text-[#d1745f] dark:hover:bg-[#b85c48]/15">
                  ${svgIcon('reply', 'h-3.5 w-3.5')} Trả lời
                </button>
                ${canDelete
                  ? `<button type="button" data-del-comment="${escapeHtml(c.id)}"
                       class="shrink-0 rounded-lg px-2 py-1 text-xs font-medium text-red-600 transition hover:bg-red-50 dark:hover:bg-red-950">Xóa</button>`
                  : ''}
              </span>
            </div>
            <p class="mt-2 whitespace-pre-line break-words text-sm leading-relaxed text-stone-700 dark:text-stone-200">${escapeHtml(c.content)}</p>
          </li>`;
      }).join('')}</ul>`
    : `<p class="rounded-2xl border border-dashed border-white/20 p-6 text-center text-sm text-stone-500 dark:text-stone-400">
         Chưa có bình luận nào. Hãy là người đầu tiên!
       </p>`;

  els.comments.innerHTML = composer + list;
}

async function loadComments() {
  if (!els.comments) return;
  try {
    const { comments, error } = await fetchComments(storyId);
    if (error) throw error;
    commentState.comments = comments;

    // Lấy danh tính (display_name, avatar_url, role) của các bình luận viên
    // để hiển thị avatar + tên chuẩn, che email. Không có profile thì dùng
    // email đã che — bình luận vẫn hiển thị bình thường.
    const commenterIds = [...new Set(comments.map((c) => c.user_id).filter(Boolean))];
    if (commenterIds.length) {
      const { map } = await fetchProfilesByIds(commenterIds);
      commentState.profiles = map;
    }
    // Hạng Top tác giả (#85) cho hào quang tên + khung viền — promise cache
    // ở api.js nên cả khu đánh giá dùng chung, lỗi chỉ console.warn bên trong.
    topAuthorRanks = await fetchTopAuthorRanks();
  } catch (e) {
    console.error('[story] Lỗi tải bình luận:', e);
    els.comments.innerHTML =
      `<p class="rounded-2xl border border-dashed border-white/20 p-6 text-center text-sm text-red-600">Chưa tải được bình luận: ${escapeHtml(e?.message || e)}</p>`;
    return;
  }
  renderComments();
}

function setCommentError(message) {
  const el = document.getElementById('comment-error');
  if (el) {
    el.textContent = message;
    el.classList.toggle('hidden', !message);
  }
}

// ------------------------- Linh Thạch: tương tác + Tặng (#88) -------------------------

function maybeClaimInteractQuest() {
  if (!commentState.user && !ratingState.user) return;
  claimDailyQuest('interact', `interact_${todayVN()}`, 10, 'Tương tác cộng đồng');
}

// Dòng vinh danh dưới hàng nút hành động: tổng Linh Thạch truyện đã nhận +
// người tặng gần nhất (tên cột sender/amount suy phòng thủ nhiều biến thể).
async function loadStoryGiftsHonor() {
  const wrap = document.getElementById('story-gifts-honor');
  if (!wrap || !storyData.story) return;
  try {
    const { gifts } = await fetchStoryGifts(storyData.story.id, 50);
    if (!gifts.length) {
      wrap.innerHTML = '';
      return;
    }
    const amountOf = (g) => Number(g.amount ?? g.stones ?? g.value) || 0;
    const senderOf = (g) => g.sender_id || g.gifter_id || g.user_id || null;
    const total = gifts.reduce((sum, g) => sum + amountOf(g), 0);
    const senderIds = [...new Set(gifts.map(senderOf).filter(Boolean))];
    let profiles = new Map();
    if (senderIds.length) {
      const { map } = await fetchProfilesByIds(senderIds);
      profiles = map;
    }
    const recent = gifts.slice(0, 3)
      .map((g) => `${profiles.get(senderOf(g))?.display_name?.trim() || 'Một độc giả'} (${amountOf(g).toLocaleString('vi-VN')})`)
      .join(', ');
    wrap.innerHTML = `<p class="flex flex-wrap items-center gap-1.5 text-sm text-stone-500 dark:text-stone-400">${svgIcon('gem', 'h-4 w-4 shrink-0 text-[#f59e0b]')} Truyện đã nhận <strong class="text-[#f59e0b]">${total.toLocaleString('vi-VN')} Linh Thạch</strong> từ ${senderIds.length} độc giả${recent ? ` <span class="text-stone-400">· Gần nhất: ${escapeHtml(recent)}</span>` : ''}</p>`;
  } catch (e) {
    console.warn('[story] Tải vinh danh Linh Thạch lỗi:', e);
  }
}

const storyGiftState = { amount: 30, busy: false, balance: null };

function setStoryGiftError(message) {
  const el = document.getElementById('gift-error');
  if (!el) return;
  el.textContent = message;
  el.classList.toggle('hidden', !message);
}

function renderStoryGiftPackages() {
  const wrap = document.getElementById('gift-packages');
  if (!wrap) return;
  wrap.innerHTML = GIFT_PACKAGES.map((p) => {
    const active = storyGiftState.amount === p.amount;
    return `<button type="button" data-gift-amount="${p.amount}" aria-pressed="${active}"
      class="rounded-2xl border p-3 text-left transition ${active
        ? 'border-[#f59e0b] bg-[#f59e0b]/10 ring-2 ring-[#f59e0b]/40'
        : 'border-stone-200 hover:border-[#f59e0b]/60 dark:border-white/10'}">
      <span class="flex items-center gap-1.5 font-bold text-stone-900 dark:text-white">${svgIcon('gem', 'h-4 w-4 text-[#f59e0b]')} ${p.amount}</span>
      <span class="mt-0.5 block text-xs text-stone-500 dark:text-stone-400">${escapeHtml(p.label)}</span>
    </button>`;
  }).join('');
}

async function refreshStoryGiftBalance() {
  const balEl = document.getElementById('gift-balance');
  const user = commentState.user || ratingState.user;
  if (!user) {
    if (balEl) balEl.textContent = '—';
    return null;
  }
  try {
    const { profile, error } = await fetchMyProfile(user.id);
    if (!error && profile) storyGiftState.balance = Number(profile.spirit_stones) || 0;
  } catch (e) {
    console.warn('[story] Tải số dư Linh Thạch lỗi:', e);
  }
  if (balEl) balEl.textContent = (storyGiftState.balance ?? 0).toLocaleString('vi-VN');
  return storyGiftState.balance;
}

function openStoryGiftModal() {
  const modal = document.getElementById('gift-modal');
  if (!modal || !storyData.story) return;
  const user = commentState.user || ratingState.user;
  if (!user) {
    window.location.href = `login.html?next=${encodeURIComponent(location.href)}`;
    return;
  }
  const titleEl = document.getElementById('gift-story-title');
  if (titleEl) titleEl.textContent = `Ủng hộ tác giả truyện "${storyData.story.title || 'truyện này'}"`;
  setStoryGiftError('');
  renderStoryGiftPackages();
  refreshStoryGiftBalance();
  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

function closeStoryGiftModal() {
  const modal = document.getElementById('gift-modal');
  if (!modal) return;
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

async function submitStoryGift() {
  if (storyGiftState.busy || !storyData.story) return;
  const balance = storyGiftState.balance ?? 0;
  if (storyGiftState.amount > balance) {
    setStoryGiftError(`Số dư chưa đủ ${storyGiftState.amount} Linh Thạch. Hãy hoàn thành nhiệm vụ hằng ngày để nhận thêm.`);
    return;
  }
  const message = document.getElementById('gift-message')?.value.trim() || '';
  const submitBtn = document.getElementById('gift-submit');
  storyGiftState.busy = true;
  setStoryGiftError('');
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Đang tặng…';
  }
  const { error } = await giftSpiritStones(storyData.story.id, storyGiftState.amount, message);
  storyGiftState.busy = false;
  if (submitBtn) {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Tặng ngay';
  }
  if (error) {
    setStoryGiftError(error.message || 'Chưa tặng được Linh Thạch. Vui lòng thử lại.');
    return;
  }
  closeStoryGiftModal();
  showToast(`Đã tặng ${storyGiftState.amount} Linh Thạch cho tác giả!`);
  refreshStoryGiftBalance();
  loadStoryGiftsHonor();
}

// Nối modal tĩnh ở story.html một lần (#88)
document.getElementById('gift-close')?.addEventListener('click', closeStoryGiftModal);
document.getElementById('gift-cancel')?.addEventListener('click', closeStoryGiftModal);
document.getElementById('gift-submit')?.addEventListener('click', submitStoryGift);
document.getElementById('gift-packages')?.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-gift-amount]');
  if (!btn) return;
  storyGiftState.amount = Number(btn.dataset.giftAmount) || 30;
  setStoryGiftError('');
  renderStoryGiftPackages();
});
document.getElementById('gift-modal')?.addEventListener('click', (e) => {
  if (e.target === e.currentTarget) closeStoryGiftModal();
});

// Gửi bình luận (form render động -> dùng delegation)
els.comments?.addEventListener('submit', async (e) => {
  const form = e.target.closest('#comment-form');
  if (!form || !commentState.user) return;
  // Tài khoản bị khóa: chặn bình luận với thông báo rõ (nút submit không hiện
  // vì khung soạn đã được thay bằng thông báo chặn ở renderComments)
  if (commentState.profile?.is_banned === true) {
    setCommentError('Tài khoản của bạn đã bị khóa — không thể bình luận.');
    return;
  }
  e.preventDefault();

  const input = document.getElementById('comment-input');
  const content = input?.value.trim() ?? '';
  if (!content) {
    setCommentError('Bình luận không được để trống.');
    return;
  }
  setCommentError('');

  const submitBtn = document.getElementById('comment-submit');
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Đang gửi…';
  }

  const { error } = await createComment({
    story_id: storyId,
    user_id: commentState.user.id,
    email: commentState.user.email || '',
    content,
  });

  if (submitBtn) {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Gửi bình luận';
  }
  if (error) {
    setCommentError(`Lỗi gửi bình luận: ${error.message}`);
    return;
  }
  if (input) input.value = '';
  maybeClaimInteractQuest(); // Linh Thạch tương tác trong ngày (#88)

  // Chuông thông báo: thông báo tác giả khi có bình luận mới kèm tên người bình luận
  // (tránh tự thông báo khi tác giả tự bình luận truyện của mình)
  const actorName = getActorName(commentState.profile, commentState.user);
  const shortContent = content.length > 80 ? `${content.slice(0, 80)}…` : content;
  await notifyStoryAuthor({
    type: 'comment',
    title: 'Có bình luận mới',
    message: `${actorName} vừa bình luận trong "${storyData.story?.title || 'truyện của bạn'}": "${shortContent}"`,
    actorId: commentState.user.id,
  });
  // Nếu là bình luận trả lời một thành viên khác (nút "Trả lời"):
  // báo thêm vào Chuông của chủ bình luận đó — trừ khi đó là chính mình hoặc
  // tác giả truyện (đã có thông báo ở trên, tránh trùng 2 thông báo).
  if (replyToUserId) {
    await notifyReplyToCommentOwner({
      replyToUserId,
      actorId: commentState.user.id,
      actorName,
    });
  }
  replyToUserId = null;
  replyToName = '';
  // Bình luận nhờ Admin (từ thành viên khác) -> gửi thông báo tới mọi Admin
  await notifyAdminsForComment(content, commentState.user.id);
  await loadComments();
});

// Trả lời bình luận: cuộn lên ô soạn, điền sẵn "@Tên " + đặt con trỏ cuối dòng,
// lưu replyToUserId để khi gửi xong báo Chuông cho chủ bình luận đó.
els.comments?.addEventListener('click', (e) => {
  const replyBtn = e.target.closest('button[data-reply-comment]');
  if (!replyBtn) return;
  if (!commentState.user) {
    window.location.href = `login.html?next=${encodeURIComponent(`story.html?id=${storyId || ''}`)}`;
    return;
  }
  const target = commentState.comments.find((c) => String(c.id) === String(replyBtn.dataset.replyComment));
  const targetProfile = target ? commentState.profiles.get(target.user_id) : null;
  const targetName = formatUserIdentity(targetProfile, target?.email || '').name;

  const input = document.getElementById('comment-input');
  if (!input) return;
  let value = input.value || '';
  if (replyToName && value.startsWith(`@${replyToName} `)) value = value.slice(replyToName.length + 2);
  const prefix = `@${targetName} `;
  input.value = value.trim() ? `${value.trimEnd()} ${prefix}` : prefix;
  replyToUserId = target?.user_id || replyBtn.dataset.replyUserId || null;
  replyToName = targetName;
  try { input.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch { /* môi trường không hỗ trợ */ }
  input.focus();
  try {
    const end = input.value.length;
    input.setSelectionRange(end, end);
  } catch { /* textarea một số trình duyệt chặn đặt caret */ }
});

// Xóa bình luận (chủ bình luận hoặc admin — RLS chặn quyền thật)
els.comments?.addEventListener('click', async (e) => {
  const delBtn = e.target.closest('button[data-del-comment]');
  if (!delBtn) return;
  if (!window.confirm('Xóa bình luận này?')) return;

  const { error } = await deleteComment(delBtn.dataset.delComment);
  if (error) {
    window.alert(`Lỗi xóa bình luận: ${error.message}`);
    return;
  }
  await loadComments();
});

// ------------------------- Nút ↑ cuộn lên đầu trang -------------------------

function mountScrollTop() {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.innerHTML = svgIcon('arrowUp', 'h-4 w-4');
  btn.setAttribute('aria-label', 'Cuộn lên đầu trang');
  btn.className =
    // Nhường góc dưới phải cho nút nổi "Nhắn với Admin" (layout.js)
    'fixed bottom-20 right-5 z-50 hidden h-10 w-10 items-center justify-center rounded-full bg-[#b85c48] text-lg font-bold text-white shadow-lg transition hover:bg-[#a04f3d] sm:bottom-5 sm:right-[5.5rem]';
  btn.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
  document.body.appendChild(btn);

  const toggle = () => {
    btn.classList.toggle('hidden', window.scrollY < 400);
    btn.classList.toggle('flex', window.scrollY >= 400);
  };
  window.addEventListener('scroll', toggle, { passive: true });
  toggle();
}

// ------------------------- Tải độc lập từng khu (song song, không kẹt lẫn nhau) -------------------------
// Mỗi khu (Chương / Bình luận / Đánh giá) là một hàm async riêng có
// try/catch/finally và được kích hoạt đồng thời bằng Promise.allSettled:
// lỗi hoặc treo của một khu (vd bảng story_ratings chưa tồn tại) không
// bao giờ chặn các khu còn lại hay làm chết toàn trang.

async function loadCurrentUser() {
  try {
    commentState.user = await getCurrentUser();
    ratingState.user = commentState.user;
    if (commentState.user) {
      try {
        const { profile } = await fetchMyProfile(commentState.user.id);
        commentState.isAdmin = profile?.role === 'admin';
        commentState.profile = profile;
        ratingState.profile = profile;
      } catch { /* quyền mặc định: không phải admin */ }
    }
  } catch (e) {
    console.warn('[story] Không lấy được phiên đăng nhập:', e);
    commentState.user = null;
    ratingState.user = null;
    commentState.profile = null;
    ratingState.profile = null;
  }
}

async function loadChaptersSection() {
  try {
    const { chapters, error } = await fetchChapterList(storyId);
    if (error) throw error;
    storyData.chapters = chapters;
    storyData.firstChapterId = chapters[0]?.id || null;
    renderStory(storyData.story, chapters); // cập nhật metadata + nút Đọc ngay/Nghe
    loadStoryGiftsHonor(); // Dòng vinh danh Linh Thạch đã nhận (#88)
    fillAuthorRankBadge(storyData.story.author_id);
    renderChapters(chapters);
  } catch (e) {
    console.error('[story] Lỗi tải danh sách chương:', e);
    els.chapters.innerHTML =
      `<p class="rounded-xl border border-dashed border-white/20 py-8 text-center text-sm text-red-600">Lỗi tải danh sách chương: ${escapeHtml(e?.message || e)}</p>`;
  }
}

async function loadCommentsSection(userPromise) {
  try {
    await userPromise;
    renderComments(); // khung soạn theo trạng thái đăng nhập
    await loadComments();
  } catch (e) {
    console.error('[story] Lỗi khu bình luận:', e);
    els.comments.innerHTML =
      `<p class="rounded-2xl border border-dashed border-white/20 p-6 text-center text-sm text-red-600">Chưa tải được bình luận${e?.message ? `: ${escapeHtml(e.message)}` : ''}.</p>`;
  }
}

async function loadRatingsSection(userPromise) {
  try {
    await userPromise;
    await loadRatings();
  } catch (e) {
    console.warn('[story] Đánh giá sao tạm thời chưa tải được, hiển thị mặc định:', e);
    ratingState.loading = false;
    ratingState.available = true;
    renderRating();
  }
}

// ------------------------- Khởi động -------------------------

async function init() {
  await mountHeader({ search: true }); // tìm kiếm ở đây nhảy về index.html?search=...
  mountFooter();
  mountScrollTop();

  if (!storyId) {
    renderMessage('Thiếu mã truyện trong đường dẫn.', true);
    return;
  }

  let story = null;
  try {
    const res = await fetchStoryById(storyId);
    if (res.error) throw res.error;
    story = res.story;
  } catch (e) {
    console.error('[story] Lỗi tải truyện:', e);
    renderMessage(`Lỗi tải truyện: ${e?.message || e}`, true);
    return;
  }
  if (!story) { renderMessage('Không tìm thấy truyện.', true); return; }

  storyData.story = story;
  // Hạng Top 1-3 của truyện theo lượt xem (#85) cho huy hiệu trên ảnh bìa.
  try { storyTopRank = topStoryRankOf(await fetchTopStoryIdsByViews(), story.id); }
  catch { /* không gắn huy hiệu TOP */ }
  // SEO động: title/meta/OG theo đúng truyện vừa tải (ảnh bìa thật)
  updateSeoMeta({
    title: `${story.title} — Tài Văn Các`,
    description: seoDescriptionText(story.description, `Đọc "${story.title}" trên Tài Văn Các — truyện chữ trực tuyến miễn phí.`),
    image: story.cover_url || '',
    url: `https://taivancac.pages.dev/story.html?id=${encodeURIComponent(story.id || storyId)}`,
    type: 'article',
  });
  storyData.chapters = [];
  storyData.firstChapterId = null;
  updateChapterSortButtons();
  renderStory(story, []); // khung truyện + skeleton hiện ngay
  fillAuthorRankBadge(story.author_id);

  // Đánh giá / Chương / Bình luận chạy SONG SONG ngay sau khi có storyId
  const userPromise = loadCurrentUser();
  const results = await Promise.allSettled([
    loadChaptersSection(),
    loadCommentsSection(userPromise),
    loadRatingsSection(userPromise),
  ]);
  results.forEach((r, i) => {
    if (r.status === 'rejected') console.error(`[story] Section phụ ${i} lỗi ngoài dự kiến:`, r.reason);
  });
}

init().catch((e) => {
  console.error('[story] Lỗi khởi tạo trang chi tiết:', e);
  els.comments.innerHTML = '';
  renderMessage(`Không tải được truyện: ${e?.message || e}`, true);
});
