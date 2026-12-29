// ============================================================
// assets/js/home.js  —  logic trang chủ (index.html)
// - Hiển thị danh sách truyện 'published' (lưới + phân trang)
// - Tìm kiếm theo tên truyện (server-side, debounce)
// - Header/footer dùng chung từ layout.js
// ============================================================

import { mountHeader, mountFooter } from './layout.js';
import { fetchStories } from './api.js';
import { escapeHtml, debounce, storyUrl } from './utils.js';

const PAGE_SIZE = 12;

const state = { search: '', page: 1 };
let requestSeq = 0; // chống response cũ ghi đè response mới khi gõ nhanh

let els = {};

function cacheEls() {
  els = {
    grid: document.getElementById('story-grid'),
    pagination: document.getElementById('pagination'),
    meta: document.getElementById('result-meta'),
    form: document.getElementById('search-form'),
    input: document.getElementById('search-input'),
  };
}

// ------------------------- Render -------------------------

function coverHtml(story) {
  const initial = escapeHtml((story.title || 'T').trim().charAt(0).toUpperCase() || 'T');
  const fallback = `<div class="absolute inset-0 flex items-center justify-center bg-stone-200 text-5xl font-serif text-stone-400">${initial}</div>`;
  if (!story.cover_url) return fallback;
  return `
    <img src="${escapeHtml(story.cover_url)}" alt="${escapeHtml(story.title)}" loading="lazy"
         class="absolute inset-0 h-full w-full object-cover"
         onerror="this.classList.add('hidden');this.nextElementSibling.classList.remove('hidden');" />
    ${fallback}`;
}

function renderCard(story) {
  return `
    <a href="${storyUrl(story.id)}" class="group block">
      <div class="relative aspect-[3/4] overflow-hidden rounded-lg border border-stone-200 bg-stone-100">
        ${coverHtml(story)}
      </div>
      <h3 class="mt-2 line-clamp-2 font-semibold leading-snug group-hover:text-amber-700">${escapeHtml(story.title)}</h3>
      <p class="line-clamp-2 text-sm text-stone-500">${escapeHtml(story.description || '')}</p>
    </a>`;
}

function renderGrid(stories) {
  if (!stories.length) {
    els.grid.innerHTML = `<p class="col-span-full py-16 text-center text-stone-500">Không tìm thấy truyện nào.</p>`;
    return;
  }
  els.grid.innerHTML = stories.map(renderCard).join('');
}

function renderLoading() {
  els.grid.innerHTML = Array.from({ length: PAGE_SIZE }).map(() => `
    <div class="animate-pulse">
      <div class="aspect-[3/4] rounded-lg bg-stone-200"></div>
      <div class="mt-2 h-4 rounded bg-stone-200"></div>
      <div class="mt-1 h-3 w-2/3 rounded bg-stone-200"></div>
    </div>`).join('');
}

function renderMeta(count) {
  const keyword = state.search.trim();
  els.meta.textContent = keyword
    ? `Tìm "${keyword}": ${count} kết quả`
    : `Tổng ${count} truyện`;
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

function renderPagination(page, total) {
  if (total <= 1) { els.pagination.innerHTML = ''; return; }

  const btn = (p, label, opts = {}) => `
    <button type="button" data-page="${p}" ${opts.disabled ? 'disabled' : ''}
      class="min-w-[2.25rem] rounded border px-3 py-1.5 text-sm transition
        ${opts.active ? 'border-amber-600 bg-amber-600 text-white' : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-100'}
        ${opts.disabled ? 'cursor-not-allowed opacity-50' : ''}">
      ${label}
    </button>`;

  const items = pageWindow(page, total).map((p) =>
    p === '...'
      ? `<span class="px-1 text-stone-400">…</span>`
      : btn(p, String(p), { active: p === page })
  ).join('');

  els.pagination.innerHTML =
    btn(page - 1, '← Trước', { disabled: page <= 1 }) + items + btn(page + 1, 'Sau →', { disabled: page >= total });
}

function renderError(message) {
  els.grid.innerHTML = `<p class="col-span-full py-16 text-center text-red-600">Lỗi tải truyện: ${escapeHtml(message)}</p>`;
  els.pagination.innerHTML = '';
  els.meta.textContent = '';
}

// ------------------------- Dữ liệu -------------------------

async function loadStories() {
  const seq = ++requestSeq;
  renderLoading();

  let result;
  try {
    result = await fetchStories({ search: state.search, page: state.page, pageSize: PAGE_SIZE });
  } catch (e) {
    if (seq !== requestSeq) return;
    renderError(e.message);
    return;
  }
  if (seq !== requestSeq) return; // đã có request mới hơn

  const { stories, count, error } = result;
  if (error) {
    renderError(error.message);
    return;
  }

  const total = Math.max(1, Math.ceil(count / PAGE_SIZE));
  if (state.page > total) {
    state.page = total;
    loadStories();
    return;
  }

  renderGrid(stories);
  renderMeta(count);
  renderPagination(state.page, total);
}

// ------------------------- Sự kiện & khởi động -------------------------

function bindEvents() {
  els.form.addEventListener('submit', (e) => {
    e.preventDefault();
    state.search = els.input.value;
    state.page = 1;
    loadStories();
  });

  // Tìm trực tiếp khi gõ (debounce để giảm số request)
  els.input.addEventListener('input', debounce(() => {
    state.search = els.input.value;
    state.page = 1;
    loadStories();
  }, 350));

  els.pagination.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-page]');
    if (!btn || btn.disabled) return;
    state.page = Number(btn.dataset.page);
    loadStories();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
}

async function init() {
  // Đọc từ khóa tìm kiếm ban đầu (nếu đến từ header trang khác): index.html?search=...
  const urlSearch = new URLSearchParams(location.search).get('search') || '';

  // Header (có ô tìm kiếm) + footer dùng chung
  await mountHeader({
    search: true,
    onSearch: (q) => {
      state.search = q;
      state.page = 1;
      loadStories();
    },
  });
  mountFooter();

  cacheEls();
  state.search = urlSearch;
  if (urlSearch) els.input.value = urlSearch;

  bindEvents();
  await loadStories();
}

init();
