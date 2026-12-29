// ============================================================
// assets/js/story.js  —  logic trang chi tiết truyện (story.html?id=...)
// - Ảnh bìa (fallback absolute dưới ảnh -> ảnh không bao giờ bị che)
// - Thông tin đầy đủ: bút danh, thể loại, tình trạng, lượt xem, số chương
// - Danh sách chương -> link sang read.html?story=...&chapter=...
// - Bình luận: ai cũng xem; đã đăng nhập mới gửi; chủ bình luận/admin xóa
// ============================================================

import { mountHeader, mountFooter } from './layout.js';
import { getCurrentUser } from './auth.js';
import {
  fetchStoryById, fetchChapterList, fetchMyProfile,
  fetchComments, createComment, deleteComment,
} from './api.js';
import { escapeHtml, readUrl, formatViews, timeAgo } from './utils.js';

const params = new URLSearchParams(location.search);
const storyId = params.get('id');

const els = {
  detail: document.getElementById('story-detail'),
  chapters: document.getElementById('chapter-list'),
  comments: document.getElementById('comments-section'),
};

// ------------------------- Render -------------------------

function coverHtml(story) {
  const initial = escapeHtml((story.title || 'T').trim().charAt(0).toUpperCase() || 'T');
  const fallback = `
    <div class="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-amber-50 via-stone-100 to-stone-200 text-stone-400 dark:from-stone-700 dark:via-stone-800 dark:to-stone-900">
      <span class="text-6xl font-serif font-bold opacity-70">${initial}</span>
      <span class="text-2xl opacity-50" aria-hidden="true">📖</span>
    </div>`;
  if (!story.cover_url) return fallback;
  // Fallback TRƯỚC, ảnh SAU, cả hai absolute inset-0: phần tử sau luôn vẽ đè
  // lên -> ảnh bìa không bị placeholder che (lỗi cũ: layout static xếp chồng
  // dọc làm ảnh bị overflow-hidden cắt mất). Ảnh lỗi -> onerror ẩn ảnh.
  return `
    ${fallback}
    <img src="${escapeHtml(story.cover_url)}" alt="${escapeHtml(story.title)}"
         class="absolute inset-0 h-full w-full object-cover"
         onerror="this.classList.add('hidden');" />`;
}

// Huy hiệu tình trạng truyện ("Đang ra" / "Hoàn thành" / giá trị khác)
function progressBadge(value) {
  if (!value) return '';
  const cls = value === 'Hoàn thành'
    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300'
    : value === 'Đang ra'
      ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300'
      : 'bg-stone-200 text-stone-600 dark:bg-stone-700 dark:text-stone-300';
  return `<span class="rounded-full px-3 py-1 text-xs font-medium ${cls}">${escapeHtml(value)}</span>`;
}

function renderStory(story, firstChapterId, chapterCount = 0) {
  const statusBadge = story.status === 'pending'
    ? `<span class="ml-2 inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5 align-middle text-xs font-medium text-amber-700 dark:bg-amber-900/50 dark:text-amber-300">Chưa công bố</span>`
    : '';

  // Hàng thông tin: bút danh · thể loại · tình trạng · lượt xem · số chương
  const infoChips = `
    <div class="mt-4 flex flex-wrap items-center gap-2">
      ${story.author_name
        ? `<span class="inline-flex items-center gap-1.5 rounded-full bg-stone-100 px-3 py-1 text-xs font-medium text-stone-600 dark:bg-stone-800 dark:text-stone-300">✒️ ${escapeHtml(story.author_name)}</span>`
        : ''}
      ${story.genre
        ? `<span class="rounded-full border border-stone-300 px-3 py-1 text-xs font-medium text-stone-600 dark:border-stone-600 dark:text-stone-300">${escapeHtml(story.genre)}</span>`
        : ''}
      ${progressBadge(story.progress_status)}
      ${story.views != null
        ? `<span class="inline-flex items-center gap-1.5 rounded-full bg-stone-100 px-3 py-1 text-xs font-medium text-stone-600 dark:bg-stone-800 dark:text-stone-300">👁 ${formatViews(story.views)} lượt xem</span>`
        : ''}
      <span class="inline-flex items-center gap-1.5 rounded-full bg-stone-100 px-3 py-1 text-xs font-medium text-stone-600 dark:bg-stone-800 dark:text-stone-300">📚 ${chapterCount} chương</span>
    </div>`;

  const readBtn = firstChapterId
    ? `<a href="${readUrl(story.id, firstChapterId)}"
         class="mt-5 inline-flex items-center gap-2 rounded-lg bg-amber-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-amber-700 hover:shadow-md">
         Đọc chương đầu <span aria-hidden="true">→</span>
       </a>`
    : '';

  els.detail.innerHTML = `
    <div class="flex flex-col gap-6 sm:flex-row sm:gap-8">
      <div class="relative aspect-[3/4] w-full max-w-[14rem] shrink-0 overflow-hidden rounded-2xl border border-stone-200 bg-stone-100 shadow-lg dark:border-stone-700 dark:bg-stone-800 sm:w-56">
        ${coverHtml(story)}
      </div>
      <div class="min-w-0">
        <h1 class="text-2xl font-bold tracking-tight text-stone-900 sm:text-3xl dark:text-white">${escapeHtml(story.title)}${statusBadge}</h1>
        ${infoChips}
        <p class="mt-3 whitespace-pre-line leading-relaxed text-stone-600 dark:text-stone-300">${escapeHtml(story.description || 'Chưa có mô tả.')}</p>
        ${readBtn}
      </div>
    </div>`;
}

function renderChapters(chapters) {
  if (!chapters.length) {
    els.chapters.innerHTML =
      `<p class="rounded-xl border border-dashed border-stone-300 py-8 text-center text-stone-500 dark:border-stone-700 dark:text-stone-400">Chưa có chương nào.</p>`;
    return;
  }
  els.chapters.innerHTML = `
    <ol class="divide-y divide-stone-100 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm dark:divide-stone-800 dark:border-stone-700 dark:bg-stone-900">
      ${chapters.map((c) => {
        const label = c.title?.trim() || `Chương ${c.chapter_number}`;
        return `
          <li>
            <a href="${readUrl(storyId, c.id)}" class="group flex items-center justify-between gap-3 px-4 py-3.5 transition hover:bg-amber-50/70 sm:px-5 dark:hover:bg-stone-800/70">
              <span class="flex min-w-0 items-center gap-3 text-sm">
                <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-stone-100 text-xs font-semibold text-stone-500 transition group-hover:bg-amber-100 group-hover:text-amber-700 dark:bg-stone-800 dark:text-stone-400 dark:group-hover:bg-amber-900/50 dark:group-hover:text-amber-300">${c.chapter_number}</span>
                <span class="truncate font-medium text-stone-700 group-hover:text-amber-800 dark:text-stone-200 dark:group-hover:text-amber-300">${escapeHtml(label)}</span>
              </span>
              <span class="shrink-0 text-stone-300 transition group-hover:translate-x-0.5 group-hover:text-amber-600 dark:text-stone-600 dark:group-hover:text-amber-400" aria-hidden="true">→</span>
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
      <form id="comment-form" class="mb-5 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm dark:border-stone-700 dark:bg-stone-900">
        <textarea id="comment-input" rows="3" maxlength="1000"
                  placeholder="Chia sẻ cảm nhận về truyện..."
                  class="w-full resize-y rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-800 transition
                         placeholder:text-stone-400 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/40
                         dark:border-stone-600 dark:bg-stone-800 dark:text-stone-100"></textarea>
        <div class="mt-2 flex items-center gap-3">
          <p id="comment-error" class="hidden text-sm text-red-600"></p>
          <button id="comment-submit" type="submit"
                  class="ml-auto rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-60">
            Gửi bình luận
          </button>
        </div>
      </form>`
    : `
      <p class="mb-5 rounded-2xl border border-dashed border-stone-300 p-4 text-center text-sm text-stone-500 dark:border-stone-700 dark:text-stone-400">
        <a href="login.html?next=${encodeURIComponent(`story.html?id=${storyId || ''}`)}"
           class="font-medium text-amber-700 hover:underline dark:text-amber-400">Đăng nhập</a>
        để tham gia bình luận.
      </p>`;

  const list = commentState.comments.length
    ? `<ul class="space-y-3">${commentState.comments.map((c) => {
        const canDelete = commentState.user
          && (commentState.isAdmin || c.user_id === commentState.user.id);
        const initial = escapeHtml((c.email || '?').charAt(0).toUpperCase());
        return `
          <li class="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm dark:border-stone-700 dark:bg-stone-900">
            <div class="flex items-center gap-3">
              <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-100 text-xs font-bold text-amber-800 dark:bg-amber-900/50 dark:text-amber-300">${initial}</span>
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
    : `<p class="rounded-2xl border border-dashed border-stone-300 p-6 text-center text-sm text-stone-500 dark:border-stone-700 dark:text-stone-400">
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

// ------------------------- Khởi động -------------------------

async function init() {
  await mountHeader({ search: true }); // tìm kiếm ở đây nhảy về index.html?search=...
  mountFooter();

  if (!storyId) {
    renderMessage('Thiếu mã truyện trong đường dẫn.', true);
    return;
  }

  const { story, error } = await fetchStoryById(storyId);
  if (error) { renderMessage(`Lỗi tải truyện: ${error.message}`, true); return; }
  if (!story) { renderMessage('Không tìm thấy truyện.', true); return; }

  const { chapters, error: chapterError } = await fetchChapterList(storyId);

  renderStory(story, chapters[0]?.id, chapters.length);

  if (chapterError) {
    els.chapters.innerHTML = `<p class="text-red-600">Lỗi tải danh sách chương: ${escapeHtml(chapterError.message)}</p>`;
  } else {
    renderChapters(chapters);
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
