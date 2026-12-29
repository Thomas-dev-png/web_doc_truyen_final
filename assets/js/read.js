// ============================================================
// assets/js/read.js  —  logic trang đọc (read.html?story=...&chapter=...)
// - Nội dung chương (plain text, tách đoạn bằng dòng trống)
// - Chuyển chương Trước / Sau + chọn chương
// - Đổi màu nền (Trắng / Vàng giấy / Tối) và cỡ chữ
//   -> lưu vào localStorage
// ============================================================

import { mountHeader, mountFooter } from './layout.js';
import { fetchChapterById, fetchChapterList, fetchStoryById, incrementStoryViews } from './api.js';
import { escapeHtml, storyUrl, readUrl, saveProgress } from './utils.js';

const params = new URLSearchParams(location.search);
const storyId = params.get('story');
const chapterId = params.get('chapter');

// --- Tùy chọn đọc (lưu localStorage) ------------------------------------
const THEME_KEY = 'truyen_theme';
const FONT_KEY = 'truyen_font_size';
const FONT_MIN = 14;
const FONT_MAX = 28;
const FONT_DEFAULT = 18;

const THEMES = {
  light: { label: 'Trắng', page: 'bg-stone-50 text-stone-800', surface: 'bg-white text-stone-800' },
  sepia: { label: 'Vàng giấy', page: 'bg-[#f3e7cf] text-[#4a3b2a]', surface: 'bg-[#fbf3e2] text-[#4a3b2a]' },
  dark: { label: 'Tối', page: 'bg-stone-900 text-stone-100', surface: 'bg-stone-950 text-stone-100' },
};

const BODY_BASE = 'min-h-screen flex flex-col';

const state = {
  theme: 'light',
  fontSize: FONT_DEFAULT,
  story: null,
  chapter: null,
  chapters: [],
  index: -1,
};

const els = {
  reader: document.getElementById('reader'),
  top: document.getElementById('reader-top'),
  content: document.getElementById('reader-content'),
  bottom: document.getElementById('reader-bottom'),
};

// Thanh tiến độ cuộn (read.html)
const progressBar = document.getElementById('reading-progress');

// ------------------------- Tùy chọn nền / cỡ chữ -------------------------

function applyTheme() {
  const t = THEMES[state.theme] || THEMES.light;
  document.body.className = `${BODY_BASE} ${t.page}`;
  els.reader.className =
    `mx-auto min-h-[60vh] w-full max-w-2xl px-4 py-8 sm:py-10 ${t.surface}`;
  updateThemeButtons();
}

function updateThemeButtons() {
  document.querySelectorAll('#theme-buttons button').forEach((btn) => {
    const active = btn.dataset.theme === state.theme;
    btn.className = `rounded-md px-2.5 py-1 text-xs font-medium ${
      active ? 'bg-[#b85c48] text-white' : 'hover:bg-black/5'
    }`;
  });
}

function setTheme(key) {
  if (!THEMES[key]) return;
  state.theme = key;
  localStorage.setItem(THEME_KEY, key);
  applyTheme();
}

function applyFont() {
  els.content.style.fontSize = `${state.fontSize}px`;
  const label = document.getElementById('font-size-label');
  if (label) label.textContent = `${state.fontSize}px`;
}

function setFont(size) {
  state.fontSize = Math.min(FONT_MAX, Math.max(FONT_MIN, size));
  localStorage.setItem(FONT_KEY, String(state.fontSize));
  applyFont();
}

// ------------------------- Thanh tiến độ cuộn -------------------------

function updateReadingProgress() {
  if (!progressBar) return;
  const max = document.documentElement.scrollHeight - window.innerHeight;
  const progress = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
  progressBar.style.transform = `scaleX(${progress})`;
}

window.addEventListener('scroll', updateReadingProgress, { passive: true });
window.addEventListener('resize', updateReadingProgress);
window.addEventListener('load', updateReadingProgress);

// ------------------------- Phím tắt chuyển chương -------------------------

function goToSiblingChapter(offset) {
  const target = state.chapters[state.index + offset];
  if (target) window.location.href = readUrl(storyId, target.id);
}

document.addEventListener('keydown', (e) => {
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  const tag = e.target?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
  if (e.key === 'ArrowLeft') { e.preventDefault(); goToSiblingChapter(-1); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); goToSiblingChapter(1); }
});

// ------------------------- Nghe Audio (Text-to-Speech tiếng Việt) -------------------------
// window.speechSynthesis: chọn giọng vi-VN nếu có, đọc từng đoạn để đổi
// tốc độ/tạm dừng chính xác, hết chương tự chuyển chương kế tiếp (kèm
// ?autoplay=1 để tiếp tục nghe). Tốc độ lưu localStorage (tvc_tts_rate).

const TTS_SUPPORTED = 'speechSynthesis' in window;
const TTS_RATE_KEY = 'tvc_tts_rate';

const tts = {
  state: 'idle', // idle | playing | paused
  segments: [],
  segIndex: 0,
  rate: Math.min(1.5, Math.max(1, Number(localStorage.getItem(TTS_RATE_KEY)) || 1)),
  voice: null,
};

function ttsPickVoice() {
  if (!TTS_SUPPORTED) return;
  const voices = speechSynthesis.getVoices();
  tts.voice = voices.find((v) => v.lang?.toLowerCase().startsWith('vi')) || null;
}
if (TTS_SUPPORTED) {
  ttsPickVoice();
  speechSynthesis.onvoiceschanged = ttsPickVoice;
}

// Tách nội dung chương thành các đoạn ngắn (~200 ký tự) theo câu
function splitSegments(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const parts = clean.split(/(?<=[.!?…:;])\s+/);
  const segments = [];
  let current = '';
  for (const part of parts) {
    if ((current + ' ' + part).trim().length > 200) {
      if (current) segments.push(current.trim());
      current = part;
    } else {
      current = (current + ' ' + part).trim();
    }
  }
  if (current) segments.push(current);
  return segments.length ? segments : [clean];
}

function showTtsHint(message) {
  const hint = document.getElementById('tts-hint');
  if (hint) {
    hint.textContent = message;
    hint.classList.remove('hidden');
  }
}

function ttsUpdateUI() {
  const btn = document.getElementById('tts-play');
  if (!btn) return;
  btn.textContent =
    tts.state === 'playing' ? '⏸ Tạm dừng'
      : tts.state === 'paused' ? '▶ Tiếp tục'
        : '🎧 Nghe';
}

// Đọc từ đoạn i; hết chương (đang phát) -> tự chuyển chương kế tiếp
function speakFrom(index) {
  if (!TTS_SUPPORTED) return;
  speechSynthesis.cancel();

  if (index >= tts.segments.length) {
    tts.state = 'idle';
    ttsUpdateUI();
    const next = state.chapters[state.index + 1];
    if (next) window.location.href = readUrl(storyId, next.id) + '&autoplay=1';
    return;
  }

  tts.segIndex = index;
  const utterance = new SpeechSynthesisUtterance(tts.segments[index]);
  utterance.lang = 'vi-VN';
  utterance.rate = tts.rate;
  if (tts.voice) utterance.voice = tts.voice;
  utterance.onend = () => { if (tts.state === 'playing') speakFrom(index + 1); };
  utterance.onerror = () => { if (tts.state === 'playing') speakFrom(index + 1); };
  speechSynthesis.speak(utterance);
}

function ttsPlay() {
  if (!TTS_SUPPORTED) {
    showTtsHint('Trình duyệt không hỗ trợ đọc giọng nói.');
    return;
  }
  if (tts.state === 'playing') { ttsPause(); return; }

  if (tts.state === 'paused' && speechSynthesis.paused) {
    speechSynthesis.resume(); // desktop: tiếp tục đúng chỗ đang dừng
  } else {
    speakFrom(tts.segIndex || 0); // mobile/cancel: đọc lại từ đoạn hiện tại
  }
  tts.state = 'playing';

  // Mở bằng ?autoplay=1 (từ nút 🎧): nếu trình duyệt chặn speech không có
  // thao tác người dùng -> hiện gợi ý bấm nút để bắt đầu.
  if (params.get('autoplay') === '1') {
    setTimeout(() => {
      if (!speechSynthesis.speaking && !speechSynthesis.pending) {
        tts.state = 'idle';
        ttsUpdateUI();
        showTtsHint('Bấm 🎧 Nghe để bắt đầu đọc.');
      }
    }, 700);
  }
  ttsUpdateUI();
}

function ttsPause() {
  if (!TTS_SUPPORTED) return;
  tts.state = 'paused';
  speechSynthesis.pause();
  // Một số trình duyệt (mobile) không pause được -> cancel, nhớ đoạn hiện tại
  setTimeout(() => {
    if (speechSynthesis.speaking && !speechSynthesis.paused) speechSynthesis.cancel();
  }, 120);
  ttsUpdateUI();
}

function setTtsRate(rate) {
  tts.rate = Math.min(1.5, Math.max(1, Number(rate) || 1));
  localStorage.setItem(TTS_RATE_KEY, String(tts.rate));
  if (tts.state !== 'idle') {
    tts.state = 'playing';
    speakFrom(tts.segIndex); // đọc lại đoạn hiện tại với tốc độ mới
  }
}

// Rời trang (chuyển chương/đóng tab) -> dừng hẳn giọng đọc
window.addEventListener('pagehide', () => {
  if (TTS_SUPPORTED) speechSynthesis.cancel();
});

// ------------------------- Render -------------------------

function renderTop() {
  const options = state.chapters.map((c) => {
    const label = c.title?.trim() || `Chương ${c.chapter_number}`;
    return `<option value="${c.id}" ${state.chapter && c.id === state.chapter.id ? 'selected' : ''}>
      ${c.chapter_number}. ${escapeHtml(label)}
    </option>`;
  }).join('');

  els.top.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-3">
      <a href="${storyUrl(storyId)}" class="text-sm font-medium opacity-70 hover:opacity-100">
        ← ${escapeHtml(state.story?.title || 'Truyện')}
      </a>
      <select id="chapter-select" class="max-w-[14rem] rounded-lg border border-stone-300 bg-transparent dark:border-white/10 px-2 py-1.5 text-sm">
        ${options || '<option>—</option>'}
      </select>
    </div>

    <div class="mt-4 flex flex-wrap items-center gap-2">
      <div id="theme-buttons" class="flex items-center gap-1 rounded-lg border border-stone-300 p-1 dark:border-white/10">
        ${Object.entries(THEMES).map(([key, t]) => `
          <button type="button" data-theme="${key}" class="rounded-md px-2.5 py-1 text-xs font-medium">${t.label}</button>
        `).join('')}
      </div>
      <div class="flex items-center gap-1 rounded-lg border border-stone-300 p-1 dark:border-white/10">
        <button type="button" id="font-dec" class="rounded-md px-2.5 py-1 text-xs font-medium transition hover:bg-black/5" title="Giảm cỡ chữ">A−</button>
        <span id="font-size-label" class="px-1 text-xs opacity-70">${state.fontSize}px</span>
        <button type="button" id="font-inc" class="rounded-md px-2.5 py-1 text-xs font-medium transition hover:bg-black/5" title="Tăng cỡ chữ">A+</button>
      </div>
      <div id="tts-controls" class="flex items-center gap-1 rounded-lg border border-stone-300 p-1 dark:border-white/10">
        <button type="button" id="tts-play" class="rounded-md px-2.5 py-1 text-xs font-medium transition hover:bg-black/5" title="Đọc truyện thành giọng nói">🎧 Nghe</button>
        <select id="tts-rate" class="rounded-md bg-transparent px-1 py-0.5 text-xs" title="Tốc độ đọc" aria-label="Tốc độ đọc">
          <option value="1">1x</option>
          <option value="1.2">1.2x</option>
          <option value="1.5">1.5x</option>
        </select>
        <span id="tts-hint" class="hidden px-1 text-xs opacity-60"></span>
      </div>
    </div>
  `;

  document.getElementById('chapter-select')?.addEventListener('change', (e) => {
    const target = state.chapters.find((c) => c.id === e.target.value);
    if (target) window.location.href = readUrl(storyId, target.id);
  });
  document.getElementById('theme-buttons')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-theme]');
    if (btn) setTheme(btn.dataset.theme);
  });
  document.getElementById('font-dec')?.addEventListener('click', () => setFont(state.fontSize - 2));
  document.getElementById('font-inc')?.addEventListener('click', () => setFont(state.fontSize + 2));

  // Nút nghe + chọn tốc độ
  document.getElementById('tts-play')?.addEventListener('click', ttsPlay);
  const rateSelect = document.getElementById('tts-rate');
  if (rateSelect) {
    rateSelect.value = String(tts.rate);
    rateSelect.addEventListener('change', () => setTtsRate(rateSelect.value));
  }
  ttsUpdateUI();

  updateThemeButtons();
}

function renderChapter() {
  const chapter = state.chapter;
  const label = chapter.title?.trim() || `Chương ${chapter.chapter_number}`;

  // Chuẩn bị nội dung cho trình nghe audio
  tts.segments = splitSegments(chapter.content);
  tts.segIndex = 0;
  tts.state = 'idle';

  // Plain text: đoạn cách nhau bằng 1 dòng trống; xuống dòng đơn -> <br>
  const paragraphs = String(chapter.content || '')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p class="mb-5 leading-relaxed">${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('');

  els.content.innerHTML = `
    <h1 class="text-2xl font-bold leading-snug">${escapeHtml(label)}</h1>
    <div class="mt-5 text-justify">
      ${paragraphs || '<p class="opacity-60">Chương này chưa có nội dung.</p>'}
    </div>
  `;
}

function renderBottom() {
  const prev = state.chapters[state.index - 1];
  const next = state.chapters[state.index + 1];

  const navLink = (c, text) => c
    ? `<a href="${readUrl(storyId, c.id)}" class="text-sm font-medium text-[#b85c48] hover:underline">${text}</a>`
    : `<span class="text-sm opacity-40">${text}</span>`;

  els.bottom.innerHTML = `
    <div class="flex items-center justify-between gap-3 border-t border-stone-200 pt-5">
      <div>${navLink(prev, '← Chương trước')}</div>
      <a href="${storyUrl(storyId)}" class="text-sm opacity-70 hover:opacity-100">Danh sách chương</a>
      <div>${navLink(next, 'Chương sau →')}</div>
    </div>
    <p class="mt-3 text-center text-xs opacity-50">Mẹo: bấm phím ← → để chuyển chương nhanh</p>
  `;
}

function renderMessage(message, isError = false) {
  els.top.innerHTML = '';
  els.bottom.innerHTML = '';
  els.content.innerHTML =
    `<p class="py-16 text-center ${isError ? 'text-red-600' : 'opacity-60'}">${escapeHtml(message)}</p>`;
}

// ------------------------- Khởi động -------------------------

async function init() {
  await mountHeader({ search: false }); // trang đọc không cần ô tìm kiếm
  mountFooter();

  // Khôi phục tùy chọn đọc
  state.theme = localStorage.getItem(THEME_KEY) || 'light';
  state.fontSize = Number(localStorage.getItem(FONT_KEY)) || FONT_DEFAULT;
  applyTheme();
  applyFont();

  if (!storyId || !chapterId) {
    renderMessage('Thiếu thông tin truyện hoặc chương.', true);
    return;
  }

  const [{ chapter, error }, { chapters, error: listError }, { story, error: storyError }] =
    await Promise.all([
      fetchChapterById(chapterId),
      fetchChapterList(storyId),
      fetchStoryById(storyId),
    ]);

  if (error) { renderMessage(`Lỗi tải chương: ${error.message}`, true); return; }
  if (!chapter || chapter.story_id !== storyId) {
    renderMessage('Không tìm thấy chương này.', true);
    return;
  }

  state.chapter = chapter;
  state.chapters = listError ? [] : chapters;
  state.story = storyError ? null : story;
  state.index = state.chapters.findIndex((c) => c.id === chapter.id);

  // Đếm lượt xem truyện: tối đa 1 lần mỗi truyện trong mỗi phiên đọc
  // (sessionStorage chặn spam F5); gọi RPC fire & forget, không chặn trang.
  const viewKey = `tvc_viewed_${storyId}`;
  if (state.story && !sessionStorage.getItem(viewKey)) {
    sessionStorage.setItem(viewKey, '1');
    incrementStoryViews(storyId);
  }

  // Lưu tiến độ đọc dở (Tủ sách: "Đọc tiếp Chương X")
  if (state.story) saveProgress(state.story, chapter);

  // Tự phát audio khi mở từ nút 🎧 Nghe Audio / Nghe tiếp (?autoplay=1)
  if (params.get('autoplay') === '1') setTimeout(() => ttsPlay(), 300);

  renderTop();
  renderChapter();
  renderBottom();
  updateReadingProgress();
}

init();
