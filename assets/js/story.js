// ============================================================
// assets/js/story.js  —  logic trang chi tiết truyện (story.html?id=...)
// - Hiển thị giới thiệu + ảnh bìa
// - Danh sách chương -> link sang read.html?story=...&chapter=...
// ============================================================

import { mountHeader, mountFooter } from './layout.js';
import { fetchStoryById, fetchChapterList } from './api.js';
import { escapeHtml, readUrl } from './utils.js';

const params = new URLSearchParams(location.search);
const storyId = params.get('id');

const els = {
  detail: document.getElementById('story-detail'),
  chapters: document.getElementById('chapter-list'),
};

// ------------------------- Render -------------------------

function coverHtml(story) {
  const initial = escapeHtml((story.title || 'T').trim().charAt(0).toUpperCase() || 'T');
  const fallback = `
    <div class="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-amber-50 via-stone-100 to-stone-200 text-stone-400 dark:from-stone-700 dark:via-stone-800 dark:to-stone-900">
      <span class="text-6xl font-serif font-bold opacity-70">${initial}</span>
      <span class="text-2xl opacity-50" aria-hidden="true">📖</span>
    </div>`;
  if (!story.cover_url) return fallback;
  // Cùng cơ chế với home.js: fallback trước, ảnh sau -> ảnh luôn đè lên placeholder.
  return `
    ${fallback}
    <img src="${escapeHtml(story.cover_url)}" alt="${escapeHtml(story.title)}"
         class="h-full w-full object-cover"
         onerror="this.classList.add('hidden');" />`;
}

function renderStory(story, firstChapterId) {
  const statusBadge = story.status === 'pending'
    ? `<span class="ml-2 inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5 align-middle text-xs font-medium text-amber-700 dark:bg-amber-900/50 dark:text-amber-300">Chưa công bố</span>`
    : '';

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

  renderStory(story, chapters[0]?.id);

  if (chapterError) {
    els.chapters.innerHTML = `<p class="text-red-600">Lỗi tải danh sách chương: ${escapeHtml(chapterError.message)}</p>`;
    return;
  }
  renderChapters(chapters);
}

init();
