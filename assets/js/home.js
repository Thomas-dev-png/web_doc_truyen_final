// ============================================================
// assets/js/home.js  —  logic trang chủ (index.html)
// - Hiển thị danh sách truyện 'published' (lưới + phân trang)
// - Tìm kiếm theo tên truyện (server-side, debounce)
// - Header/footer dùng chung từ layout.js
// ============================================================

import { mountHeader, mountFooter } from './layout.js';
import { fetchStories } from './api.js';
import { escapeHtml, debounce, storyUrl, formatViews, GENRES } from './utils.js';

const PAGE_SIZE = 12;

const state = { search: '', genre: '', page: 1 };
let requestSeq = 0; // chống response cũ ghi đè response mới khi gõ nhanh

let els = {};

function cacheEls() {
  els = {
    grid: document.getElementById('story-grid'),
    pagination: document.getElementById('pagination'),
    meta: document.getElementById('result-meta'),
    form: document.getElementById('search-form'),
    input: document.getElementById('search-input'),
    genreFilter: document.getElementById('genre-filter'),
  };
}

// ------------------------- Render -------------------------

function coverHtml(story) {
  const initial = escapeHtml((story.title || 'T').trim().charAt(0).toUpperCase() || 'T');
  const fallback = `
    <div class="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-gradient-to-br from-amber-50 via-stone-100 to-stone-200 text-stone-400 dark:from-stone-700 dark:via-stone-800 dark:to-stone-900">
      <span class="text-4xl font-serif font-bold opacity-70">${initial}</span>
      <span class="text-lg opacity-50" aria-hidden="true">📖</span>
    </div>`;
  if (!story.cover_url) return fallback;
  // Fallback đứng TRƯỚC, ảnh đứng SAU trong DOM: phần tử sau luôn vẽ đè lên,
  // nên ảnh đè lên placeholder; nếu ảnh lỗi, onerror ẩn ảnh -> lộ placeholder.
  return `
    ${fallback}
    <img src="${escapeHtml(story.cover_url)}" alt="${escapeHtml(story.title)}" loading="lazy"
         class="absolute inset-0 h-full w-full object-cover transition duration-300 group-hover:scale-105"
         onerror="this.classList.add('hidden');" />`;
}

function renderCard(story) {
  // Huy hiệu số chương (fetchStories đếm qua embed chapters(count);
  // nếu DB chưa có quan hệ thì chapterCount = null -> ẩn huy hiệu)
  const count = story.chapterCount;
  const badge = Number.isInteger(count) && count > 0
    ? `<span class="absolute bottom-2 right-2 z-10 rounded-full bg-black/55 px-2.5 py-0.5 text-[11px] font-medium text-white backdrop-blur-sm">${count} chương</span>`
    : '';

  // Huy hiệu tình trạng truyện (Đang ra / Hoàn thành) góc trên trái
  const progressBadge = story.progress_status
    ? `<span class="absolute left-2 top-2 z-10 rounded-full px-2 py-0.5 text-[10px] font-semibold text-white shadow-sm ${
        story.progress_status === 'Hoàn thành' ? 'bg-emerald-600/90' : 'bg-amber-600/90'}">${escapeHtml(story.progress_status)}</span>`
    : '';

  return `
    <a href="${storyUrl(story.id)}" class="group block">
      <div class="relative aspect-[3/4] overflow-hidden rounded-xl border border-stone-200 bg-stone-100 shadow-sm transition duration-200
                  group-hover:-translate-y-1 group-hover:shadow-lg dark:border-stone-700 dark:bg-stone-800">
        ${coverHtml(story)}
        ${badge}
        ${progressBadge}
      </div>
      <h3 class="mt-2.5 line-clamp-2 font-semibold leading-snug text-stone-800 transition group-hover:text-amber-700 dark:text-stone-100 dark:group-hover:text-amber-400">${escapeHtml(story.title)}</h3>
      <p class="mt-0.5 line-clamp-2 text-sm text-stone-500 dark:text-stone-400">${escapeHtml(story.description || '')}</p>
      ${story.views != null ? `<p class="mt-1 text-xs text-stone-400 dark:text-stone-500">👁 ${formatViews(story.views)} lượt xem</p>` : ''}
    </a>`;
}

function renderGrid(stories) {
  if (!stories.length) {
    els.grid.innerHTML = `
      <div class="col-span-full flex flex-col items-center gap-2 py-20 text-center">
        <span class="text-4xl opacity-40" aria-hidden="true">📚</span>
        <p class="font-medium text-stone-500 dark:text-stone-400">Không tìm thấy truyện nào.</p>
        <p class="text-sm text-stone-400 dark:text-stone-500">Thử từ khóa khác hoặc quay lại sau nhé.</p>
      </div>`;
    return;
  }
  els.grid.innerHTML = stories.map(renderCard).join('');
}

function renderLoading() {
  els.grid.innerHTML = Array.from({ length: PAGE_SIZE }).map(() => `
    <div class="animate-pulse">
      <div class="aspect-[3/4] rounded-xl bg-stone-200 dark:bg-stone-800"></div>
      <div class="mt-2.5 h-4 rounded bg-stone-200 dark:bg-stone-800"></div>
      <div class="mt-1.5 h-3 w-2/3 rounded bg-stone-200 dark:bg-stone-800"></div>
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
      class="min-w-[2.25rem] rounded-lg border px-3 py-1.5 text-sm transition
        ${opts.active
          ? 'border-amber-600 bg-amber-600 text-white shadow-sm dark:border-amber-500 dark:bg-amber-500'
          : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-100 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200 dark:hover:bg-stone-700'}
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

  // Chuẩn bị số chương cho huy hiệu trên card (embed chapters(count))
  const enriched = stories.map((s) => ({ ...s, chapterCount: s.chapters?.[0]?.count ?? null }));
  renderGrid(enriched);
  renderMeta(count);
  renderPagination(state.page, total);
}

// ------------------------- Bộ lọc thể loại -------------------------

function renderGenreChips() {
  if (!els.genreFilter) return;
  const chip = (genre) => `
    <button type="button" data-genre="${escapeHtml(genre)}" class="rounded-full border px-3.5 py-1.5 text-xs font-medium transition
      ${state.genre === genre
        ? 'border-amber-600 bg-amber-600 text-white shadow-sm dark:border-amber-500 dark:bg-amber-500'
        : 'border-stone-300 text-stone-600 hover:bg-stone-100 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800'}">
      ${escapeHtml(genre || 'Tất cả')}
    </button>`;
  els.genreFilter.innerHTML = chip('') + GENRES.map((g) => chip(g)).join('');
}

function setGenre(genre) {
  state.genre = genre;
  state.page = 1;
  // Đồng bộ URL để chia sẻ / F5 giữ đúng bộ lọc
  const q = new URLSearchParams(location.search);
  if (genre) q.set('genre', genre); else q.delete('genre');
  const qs = q.toString();
  history.replaceState(null, '', 'index.html' + (qs ? `?${qs}` : ''));
  renderGenreChips();
  loadStories();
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

  els.genreFilter?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-genre]');
    if (!btn || btn.dataset.genre === state.genre) return;
    setGenre(btn.dataset.genre);
  });
}

async function init() {
  // Đọc từ khóa tìm kiếm + thể loại ban đầu từ URL: index.html?search=...&genre=...
  const urlParams = new URLSearchParams(location.search);
  const urlSearch = urlParams.get('search') || '';
  const urlGenre = urlParams.get('genre') || '';
  if (GENRES.includes(urlGenre)) state.genre = urlGenre;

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
  renderGenreChips();

  bindEvents();
  await loadStories();
}

init();
