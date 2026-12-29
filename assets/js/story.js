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
  const fallback = `<div class="flex h-full w-full items-center justify-center bg-stone-200 text-7xl font-serif text-stone-400">${initial}</div>`;
  if (!story.cover_url) return fallback;
  return `
    <img src="${escapeHtml(story.cover_url)}" alt="${escapeHtml(story.title)}"
         class="h-full w-full object-cover"
         onerror="this.classList.add('hidden');this.nextElementSibling.classList.remove('hidden');" />
    ${fallback}`;
}

function renderStory(story, firstChapterId) {
  const statusBadge = story.status === 'pending'
    ? `<span class="ml-2 align-middle rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">Chưa công bố</span>`
    : '';

  const readBtn = firstChapterId
    ? `<a href="${readUrl(story.id, firstChapterId)}"
         class="mt-5 inline-flex items-center rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700">
         Đọc chương đầu →
       </a>`
    : '';

  els.detail.innerHTML = `
    <div class="flex flex-col gap-6 sm:flex-row">
      <div class="relative aspect-[3/4] w-full shrink-0 overflow-hidden rounded-xl border border-stone-200 bg-stone-100 sm:w-56">
        ${coverHtml(story)}
      </div>
      <div class="min-w-0">
        <h1 class="text-2xl font-bold sm:text-3xl">${escapeHtml(story.title)}${statusBadge}</h1>
        <p class="mt-3 whitespace-pre-line text-stone-600">${escapeHtml(story.description || 'Chưa có mô tả.')}</p>
        ${readBtn}
      </div>
    </div>`;
}

function renderChapters(chapters) {
  if (!chapters.length) {
    els.chapters.innerHTML = '<p class="text-stone-500">Chưa có chương nào.</p>';
    return;
  }
  els.chapters.innerHTML = `
    <ol class="divide-y divide-stone-200 overflow-hidden rounded-xl border border-stone-200 bg-white">
      ${chapters.map((c) => {
        const label = c.title?.trim() || `Chương ${c.chapter_number}`;
        return `
          <li>
            <a href="${readUrl(storyId, c.id)}" class="flex items-center justify-between px-4 py-3 hover:bg-stone-50">
              <span class="text-sm">
                <span class="mr-2 font-medium text-stone-400">${c.chapter_number}.</span>${escapeHtml(label)}
              </span>
              <span class="text-stone-400">→</span>
            </a>
          </li>`;
      }).join('')}
    </ol>`;
}

function renderMessage(message, isError = false) {
  els.detail.innerHTML =
    `<p class="py-16 text-center ${isError ? 'text-red-600' : 'text-stone-500'}">${escapeHtml(message)}</p>`;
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
