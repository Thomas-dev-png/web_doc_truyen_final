// ============================================================
// assets/js/story.js  —  logic trang chi tiết truyện (story.html?id=...)
// - Khung thông tin card tối (#1c1c1c): ảnh bìa 3:4 + tiêu đề +
//   tag viên thuốc (tình trạng/thể loại/bút danh) + chỉ số
//   (lượt xem · số chương) + hàng nút: Đọc ngay/Đọc tiếp,
//   🎧 Nghe tiếp, ♡ Theo dõi, 👍 Đề cử (localStorage)
// - Danh sách chương, bình luận, nút ↑ cuộn lên đầu trang
// ============================================================

import { mountHeader, mountFooter } from './layout.js';
import { getCurrentUser } from './auth.js';
import {
  fetchStoryById, fetchChapterList, fetchMyProfile,
  fetchComments, createComment, deleteComment,
} from './api.js';
import {
  escapeHtml, readUrl, formatViews, timeAgo, progressInfo, toProgressValue,
  isFollowed, toggleFollow, isNominated, toggleNominated, getProgressFor,
} from './utils.js';

const params = new URLSearchParams(location.search);
const storyId = params.get('id');

const els = {
  detail: document.getElementById('story-detail'),
  chapters: document.getElementById('chapter-list'),
  comments: document.getElementById('comments-section'),
};

// Dữ liệu truyện hiện tại (dùng cho các nút hành động)
const storyData = { story: null, chapters: [], firstChapterId: null };

// ------------------------- Render -------------------------

function coverHtml(story) {
  const initial = escapeHtml((story.title || 'T').trim().charAt(0).toUpperCase() || 'T');
  const fallback = `
    <div class="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-stone-100 to-stone-200 text-stone-400 dark:from-white/10 dark:to-white/5">
      <span class="text-6xl font-serif font-bold opacity-70">${initial}</span>
      <span class="text-2xl opacity-50" aria-hidden="true">📖</span>
    </div>`;
  if (!story.cover_url) return fallback;
  // Fallback TRƯỚC, ảnh SAU, cả hai absolute inset-0: ảnh luôn vẽ đè lên
  // placeholder (ảnh lỗi -> onerror ẩn ảnh để lộ fallback).
  return `
    ${fallback}
    <img src="${escapeHtml(story.cover_url)}" alt="${escapeHtml(story.title)}"
         class="absolute inset-0 h-full w-full object-cover"
         onerror="this.classList.add('hidden');" />`;
}

// Tag viên thuốc tình trạng: hoàn thành = xanh lá trầm, đang ra = hổ phách
function progressTag(value) {
  if (!value) return '';
  const key = toProgressValue(value);
  const cls = key === 'completed'
    ? 'bg-emerald-700/15 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400'
    : key === 'ongoing'
      ? 'bg-amber-500/15 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400'
      : 'bg-stone-500/15 text-stone-600 dark:text-stone-300';
  return `<span class="rounded-full px-3 py-1 text-xs font-semibold ${cls}">${escapeHtml(progressInfo(value).label)}</span>`;
}

function renderStory(story, chapters) {
  const statusBadge = story.status === 'pending'
    ? `<span class="rounded-full bg-amber-500/15 px-3 py-1 text-xs font-semibold text-amber-700 dark:text-amber-400">Chưa công bố</span>`
    : '';

  const tags = [
    progressTag(story.progress_status),
    story.genre ? `<span class="rounded-full border border-stone-300 px-3 py-1 text-xs font-medium text-stone-600 dark:border-white/10 dark:text-stone-300">🏷️ ${escapeHtml(story.genre)}</span>` : '',
    story.author_name ? `<span class="rounded-full bg-[#b85c48]/10 px-3 py-1 text-xs font-semibold text-[#b85c48]">✒️ ${escapeHtml(story.author_name)}</span>` : '',
    statusBadge,
  ].filter(Boolean).join('');

  const stats = [
    story.views != null ? `<span class="inline-flex items-center gap-1.5">👁️ ${formatViews(story.views)} lượt xem</span>` : '',
    `<span class="inline-flex items-center gap-1.5">📖 ${chapters.length} chương</span>`,
  ].filter(Boolean).join('<span class="opacity-40 dark:opacity-30">·</span>');

  els.detail.innerHTML = `
    <div class="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#1c1c1c] sm:p-6">
      <div class="flex flex-col gap-5 sm:flex-row sm:gap-7">
        <div class="relative aspect-[3/4] w-full max-w-[13rem] shrink-0 self-start overflow-hidden rounded-2xl border border-stone-200 bg-stone-100 shadow-lg dark:border-white/10 dark:bg-white/5 sm:w-52">
          ${coverHtml(story)}
        </div>
        <div class="min-w-0 flex-1">
          <h1 class="text-2xl font-bold tracking-tight text-stone-900 sm:text-3xl dark:text-white">${escapeHtml(story.title)}</h1>
          <div class="mt-3 flex flex-wrap items-center gap-2">${tags}</div>
          <p class="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium text-stone-500 dark:text-stone-400">${stats}</p>
          <p class="mt-3 whitespace-pre-line leading-relaxed text-stone-600 dark:text-stone-300">${escapeHtml(story.description || 'Chưa có mô tả.')}</p>
          <div id="story-actions" class="mt-5 flex flex-wrap items-center gap-2.5"></div>
        </div>
      </div>
    </div>`;

  renderActions();
}

// Hàng nút: Đọc ngay/Đọc tiếp Chương X + 🎧 Nghe tiếp + Theo dõi + Đề cử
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
         class="inline-flex items-center gap-2 rounded-full bg-[#b85c48] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#a04f3d] hover:shadow-md">
         ${savedValid ? `▶ Đọc tiếp Chương ${saved.chapterNumber}` : '▶ Đọc ngay'}
       </a>
       <a href="${readUrl(story.id, targetChapterId)}&autoplay=1"
         class="inline-flex items-center gap-2 rounded-full border border-stone-300 px-5 py-2.5 text-sm font-medium text-stone-700 transition hover:bg-stone-100 dark:border-white/10 dark:text-stone-200 dark:hover:bg-white/5">
         🎧 ${savedValid ? 'Nghe tiếp' : 'Nghe Audio'}
       </a>`
    : '';

  const followed = isFollowed(story.id);
  const nominated = isNominated(story.id);

  const followBtn = `
    <button type="button" data-action="follow"
      class="inline-flex items-center gap-2 rounded-full border px-5 py-2.5 text-sm font-medium transition ${followed
        ? 'border-[#b85c48] bg-[#b85c48]/10 text-[#b85c48]'
        : 'border-stone-300 text-stone-600 hover:bg-stone-100 dark:border-white/10 dark:text-stone-300 dark:hover:bg-white/5'}">
      ${followed ? '♥ Đã theo dõi' : '♡ Theo dõi'}
    </button>`;

  const nominateBtn = `
    <button type="button" data-action="nominate"
      class="inline-flex items-center gap-2 rounded-full border px-5 py-2.5 text-sm font-medium transition ${nominated
        ? 'border-emerald-600 bg-emerald-600/10 text-emerald-700 dark:text-emerald-400'
        : 'border-stone-300 text-stone-600 hover:bg-stone-100 dark:border-white/10 dark:text-stone-300 dark:hover:bg-white/5'}">
      ${nominated ? '✅ Đã đề cử' : '👍 Đề cử'}
    </button>`;

  container.innerHTML = primary + followBtn + nominateBtn;
}

// Theo dõi / Đề cử (nút render động -> dùng delegation)
els.detail?.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-action]');
  if (!btn || !storyData.story) return;
  if (btn.dataset.action === 'follow') toggleFollow(storyData.story);
  else if (btn.dataset.action === 'nominate') toggleNominated(storyData.story.id);
  renderActions();
});

function renderChapters(chapters) {
  if (!chapters.length) {
    els.chapters.innerHTML =
      `<p class="rounded-xl border border-dashed border-white/20 py-8 text-center text-stone-500 dark:text-stone-400">Chưa có chương nào.</p>`;
    return;
  }
  els.chapters.innerHTML = `
    <ol class="divide-y divide-stone-100 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm dark:divide-white/5 dark:border-white/10 dark:bg-[#1c1c1c]">
      ${chapters.map((c) => {
        const label = c.title?.trim() || `Chương ${c.chapter_number}`;
        return `
          <li>
            <a href="${readUrl(storyId, c.id)}" class="group flex items-center justify-between gap-3 px-4 py-3.5 transition hover:bg-[#b85c48]/5 sm:px-5">
              <span class="flex min-w-0 items-center gap-3 text-sm">
                <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-stone-100 text-xs font-semibold text-stone-500 transition group-hover:bg-[#b85c48]/15 group-hover:text-[#b85c48] dark:bg-white/5 dark:text-stone-400">${c.chapter_number}</span>
                <span class="truncate font-medium text-stone-700 group-hover:text-[#b85c48] dark:text-stone-200">${escapeHtml(label)}</span>
              </span>
              <span class="shrink-0 text-stone-300 transition group-hover:translate-x-0.5 group-hover:text-[#b85c48] dark:text-stone-600" aria-hidden="true">→</span>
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

const commentState = { user: null, isAdmin: false, comments: [] };

function renderComments() {
  if (!els.comments) return;

  // Khung soạn (đã đăng nhập) / mời đăng nhập (khách)
  const composer = commentState.user
    ? `
      <form id="comment-form" class="mb-5 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#1c1c1c]">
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
        const initial = escapeHtml((c.email || '?').charAt(0).toUpperCase());
        return `
          <li class="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#1c1c1c]">
            <div class="flex items-center gap-3">
              <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#b85c48]/10 text-xs font-bold text-[#b85c48]">${initial}</span>
              <div class="min-w-0 flex-1">
                <p class="truncate text-sm font-medium text-stone-700 dark:text-stone-200">${escapeHtml(c.email || 'Thành viên')}</p>
                <p class="text-xs text-stone-400">${timeAgo(c.created_at)}</p>
              </div>
              ${canDelete
                ? `<button type="button" data-del-comment="${escapeHtml(c.id)}"
                     class="shrink-0 rounded-lg px-2 py-1 text-xs font-medium text-red-600 transition hover:bg-red-50 dark:hover:bg-red-950">Xóa</button>`
                : ''}
            </div>
            <p class="mt-2 whitespace-pre-line text-sm leading-relaxed text-stone-700 dark:text-stone-200">${escapeHtml(c.content)}</p>
          </li>`;
      }).join('')}</ul>`
    : `<p class="rounded-2xl border border-dashed border-white/20 p-6 text-center text-sm text-stone-500 dark:text-stone-400">
         Chưa có bình luận nào. Hãy là người đầu tiên!
       </p>`;

  els.comments.innerHTML = composer + list;
}

async function loadComments() {
  if (!els.comments) return;
  const { comments, error } = await fetchComments(storyId);
  if (error) {
    els.comments.innerHTML =
      `<p class="text-red-600">Lỗi tải bình luận: ${escapeHtml(error.message)}</p>`;
    return;
  }
  commentState.comments = comments;
  renderComments();
}

function setCommentError(message) {
  const el = document.getElementById('comment-error');
  if (el) {
    el.textContent = message;
    el.classList.toggle('hidden', !message);
  }
}

// Gửi bình luận (form render động -> dùng delegation)
els.comments?.addEventListener('submit', async (e) => {
  const form = e.target.closest('#comment-form');
  if (!form || !commentState.user) return;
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
  await loadComments();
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
  btn.innerHTML = '↑';
  btn.setAttribute('aria-label', 'Cuộn lên đầu trang');
  btn.className =
    'fixed bottom-5 right-5 z-50 hidden h-10 w-10 items-center justify-center rounded-full bg-[#b85c48] text-lg font-bold text-white shadow-lg transition hover:bg-[#a04f3d]';
  btn.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
  document.body.appendChild(btn);

  const toggle = () => {
    btn.classList.toggle('hidden', window.scrollY < 400);
    btn.classList.toggle('flex', window.scrollY >= 400);
  };
  window.addEventListener('scroll', toggle, { passive: true });
  toggle();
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

  const { story, error } = await fetchStoryById(storyId);
  if (error) { renderMessage(`Lỗi tải truyện: ${error.message}`, true); return; }
  if (!story) { renderMessage('Không tìm thấy truyện.', true); return; }

  const { chapters, error: chapterError } = await fetchChapterList(storyId);
  storyData.story = story;
  storyData.chapters = chapterError ? [] : chapters;
  storyData.firstChapterId = storyData.chapters[0]?.id || null;

  renderStory(story, storyData.chapters);

  if (chapterError) {
    els.chapters.innerHTML = `<p class="text-red-600">Lỗi tải danh sách chương: ${escapeHtml(chapterError.message)}</p>`;
  } else {
    renderChapters(storyData.chapters);
  }

  // Đăng nhập + quyền admin (quyết định nút xóa bình luận)
  commentState.user = await getCurrentUser();
  if (commentState.user) {
    try {
      const { profile } = await fetchMyProfile(commentState.user.id);
      commentState.isAdmin = profile?.role === 'admin';
    } catch { /* quyền mặc định: không phải admin */ }
  }

  renderComments();
  await loadComments();
}

init();
