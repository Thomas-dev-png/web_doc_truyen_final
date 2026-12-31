// ============================================================
// assets/js/read.js  —  logic trang đọc (read.html?story=...&chapter=...)
// - Nội dung chương (plain text, tách đoạn bằng dòng trống)
// - Chuyển chương Trước / Sau + chọn chương
// - Đổi màu nền (Trắng / Vàng giấy / Tối) và cỡ chữ
//   -> lưu vào localStorage
// ============================================================

import { mountHeader, mountFooter } from './layout.js';
import { fetchChapterById, fetchChapterList, fetchStoryById, incrementChapterViews, fetchStoryCharacters } from './api.js';
import { escapeHtml, storyUrl, readUrl, saveProgress, svgIcon, formatViews, richTextToHtml, stripRichMarkers, sceneBreakHtml, updateSeoMeta, seoDescriptionText, parseChatContent, chatMessagesToText } from './utils.js';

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

// 'read' = Đọc & Nghe (mini-player đáy màn hình) | 'vinyl' = Đĩa Than toàn màn hình
const MODE_VINYL_KEY = 'tvc_read_mode';

const state = {
  mode: 'read',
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
  // Truyện chat (#72): Space / ArrowDown -> hiện bong bóng tiếp theo (tránh khi đang ở nút/link)
  else if ((e.key === ' ' || e.code === 'Space' || e.key === 'ArrowDown') && isChatStory() && tag !== 'BUTTON' && tag !== 'A') {
    e.preventDefault();
    advanceChat();
  }
});

// ------------------------- Nghe Audio (Text-to-Speech tiếng Việt) -------------------------
// window.speechSynthesis: chọn giọng vi-VN nếu có, đọc TỪNG CÂU — bấm trực tiếp
// vào câu bất kỳ trên trang để nghe từ đó; câu đang đọc được highlight + tự cuộn
// giữ giữa màn hình. Nút −5/+5 câu, nút Dừng, chỉ số "Câu x / y" + thanh tiến trình
// bấm để nhảy. Mọi thao tác (tua/đổi tốc độ/chọn câu) hủy utterance hiện tại dứt
// điểm qua generation counter — không bao giờ chồng giọng. Hết chương tự chuyển
// chương kế tiếp (kèm ?autoplay=1). Tốc độ lưu localStorage (tvc_tts_rate).

const TTS_SUPPORTED = 'speechSynthesis' in window;
const TTS_RATE_KEY = 'tvc_tts_rate';
const TTS_RATES = [0.75, 1, 1.25, 1.5, 2];
const TTS_SENTENCE_MAX = 280; // câu dài hơn sẽ tách nhỏ tại dấu phẩy cho TTS ổn định

// Tốc độ lưu từ bản cũ (1/1.2/1.5) có thể không nằm trong bộ mới -> snap gần nhất
const storedRate = Number(localStorage.getItem(TTS_RATE_KEY)) || 1;
const snappedRate = TTS_RATES.reduce((a, b) =>
  (Math.abs(b - storedRate) < Math.abs(a - storedRate) ? b : a), 1);

const tts = {
  state: 'idle', // idle | playing | paused
  sentences: [], // các câu của chương, theo thứ tự render trên trang
  segIndex: 0,   // chỉ số câu hiện tại
  rate: snappedRate,
  voice: null,
  generation: 0, // tăng mỗi lần hủy utterance -> bỏ qua sự kiện onend/onerror cũ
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

// Hủy giọng đọc hiện tại dứt điểm (mọi nút tua/chọn câu/đổi tốc độ đều gọi)
function ttsInvalidate() {
  tts.generation += 1;
  speechSynthesis.cancel();
}

// Highlight câu đang đọc + cuộn mượt giữ giữa màn hình
function ttsHighlight(index) {
  document.querySelectorAll('.tts-sentence.tts-active')
    .forEach((el) => el.classList.remove('tts-active'));
  const el = document.querySelector(`.tts-sentence[data-sentence-index="${index}"]`);
  if (el) {
    el.classList.add('tts-active');
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

function ttsClearHighlight() {
  document.querySelectorAll('.tts-sentence.tts-active')
    .forEach((el) => el.classList.remove('tts-active'));
}

// Tách 1 đoạn văn thành các câu hoàn chỉnh (giữ dấu xuống dòng dạng cờ brAfter);
// câu không có dấu câu nhưng quá dài được tách nhỏ tại dấu phẩy/khoảng trắng.
function softSplit(text) {
  if (text.length <= TTS_SENTENCE_MAX) return [text];
  const chunks = [];
  let rest = text;
  while (rest.length > TTS_SENTENCE_MAX) {
    let cut = rest.lastIndexOf(', ', TTS_SENTENCE_MAX);
    if (cut < 80) cut = rest.lastIndexOf(' ', TTS_SENTENCE_MAX);
    if (cut < 80) cut = TTS_SENTENCE_MAX;
    chunks.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1).trim();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

function splitSentences(par) {
  const NL = '\u0001'; // marker tạm thay ký tự xuống dòng trong đoạn
  const marked = String(par).replace(/\r/g, '').replace(/\n+/g, ` ${NL} `);
  const out = [];
  for (const piece of marked.split(/(?<=[.!?…]["”"»']?)\s+/)) {
    const startsNL = piece.startsWith(NL);
    if (startsNL && out.length) out[out.length - 1].brAfter = true; // \n giữa 2 câu
    const text = piece.split(NL).join(' ').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    softSplit(text).forEach((t) => out.push({ text: t, brAfter: false }));
  }
  return out;
}

// Toast gợi ý nổi phía trên mini-player (thay hint trong toolbar cũ)
let ttsToastTimer = null;
function showTtsHint(message) {
  const el = document.getElementById('tts-toast');
  if (!el) return;
  el.textContent = message;
  el.classList.remove('hidden');
  clearTimeout(ttsToastTimer);
  ttsToastTimer = setTimeout(() => el.classList.add('hidden'), 2800);
}

// Đọc từ câu i; hết chương (đang phát) -> tự chuyển chương kế tiếp.
// generation guard: mọi utterance cũ bị hủy đều bỏ qua sự kiện onend/onerror
// -> không bao giờ dẫn tới chồng giọng hoặc nhảy 2 câu cùng lúc.
function speakFrom(index) {
  if (!TTS_SUPPORTED) return;
  ttsInvalidate();
  const gen = tts.generation;
  const wasSpeaking = speechSynthesis.speaking || speechSynthesis.pending;

  if (index >= tts.sentences.length) {
    tts.state = 'idle';
    ttsClearHighlight();
    // Hẹn giờ "Hết chương hiện tại": dừng tại đây thay vì chuyển chương
    if (sleepTimer.stopAtChapterEnd) {
      clearSleepTimer();
      showTtsHint('Hẹn giờ tắt: đã dừng theo hẹn giờ.');
      syncPlayerUI();
      return;
    }
    syncPlayerUI();
    const next = state.chapters[state.index + 1];
    if (next) window.location.href = readUrl(storyId, next.id) + '&autoplay=1';
    return;
  }
  if (index < 0) index = 0;

  tts.segIndex = index;
  ttsHighlight(index);
  const utterance = new SpeechSynthesisUtterance(tts.sentences[index]);
  utterance.lang = 'vi-VN';
  utterance.rate = tts.rate;
  if (tts.voice) utterance.voice = tts.voice;
  utterance.onend = () => {
    if (gen === tts.generation && tts.state === 'playing') speakFrom(index + 1);
  };
  utterance.onerror = () => {
    if (gen === tts.generation && tts.state === 'playing') speakFrom(index + 1);
  };
  // Chrome: speak() gọi ngay sau cancel() khi đang có giọng đọc có thể bị nuốt
  // -> đợi một nhịp nhỏ rồi mới phát (chống kẹt bộ đọc tiếng Việt).
  if (wasSpeaking) {
    setTimeout(() => { if (gen === tts.generation) speechSynthesis.speak(utterance); }, 80);
  } else {
    speechSynthesis.speak(utterance);
  }
  syncPlayerUI();
}

function ttsPlay() {
  if (!TTS_SUPPORTED) {
    showTtsHint('Trình duyệt không hỗ trợ đọc giọng nói.');
    return;
  }
  if (!tts.sentences.length) {
    showTtsHint('Chương này chưa có nội dung để đọc.');
    return;
  }
  if (tts.state === 'playing') { ttsPause(); return; }

  showPlayer();
  const resumeDesktop = tts.state === 'paused' && speechSynthesis.paused;
  tts.state = 'playing';
  if (resumeDesktop) {
    speechSynthesis.resume(); // desktop: tiếp tục đúng chỗ đang dừng
  } else {
    // mobile/cancel: đọc lại từ câu hiện tại
    speakFrom(Math.min(tts.segIndex || 0, tts.sentences.length - 1));
  }

  // Mở bằng ?autoplay=1 (từ nút Nghe): nếu trình duyệt chặn speech không có
  // thao tác người dùng -> hiện gợi ý bấm nút để bắt đầu.
  if (params.get('autoplay') === '1') {
    setTimeout(() => {
      if (!speechSynthesis.speaking && !speechSynthesis.pending) {
        tts.state = 'idle';
        syncPlayerUI();
        showTtsHint('Bấm nút Nghe để bắt đầu đọc.');
      }
    }, 700);
  }
  syncPlayerUI();
}

function ttsPause() {
  if (!TTS_SUPPORTED) return;
  tts.state = 'paused';
  ttsInvalidate(); // hủy utterance đang đọc + bỏ qua sự kiện cũ
  speechSynthesis.pause();
  // Một số trình duyệt (mobile) không pause được -> cancel, nhớ câu hiện tại
  setTimeout(() => {
    if (speechSynthesis.speaking && !speechSynthesis.paused) speechSynthesis.cancel();
  }, 120);
  syncPlayerUI();
}

// Dừng hẳn: hủy giọng đọc, xóa highlight, về câu đầu
function ttsStop() {
  if (!TTS_SUPPORTED) return;
  tts.state = 'idle';
  tts.segIndex = 0;
  ttsInvalidate();
  ttsClearHighlight();
  syncPlayerUI();
}

// Tua lùi/tiến n câu (−5 / +5); đang phát hoặc tạm dừng đều phát lại từ vị trí mới
function ttsSkip(delta) {
  if (!TTS_SUPPORTED || !tts.sentences.length) return;
  const target = Math.max(0, Math.min(tts.sentences.length - 1, tts.segIndex + delta));
  tts.state = 'playing';
  speakFrom(target);
  syncPlayerUI();
}

// Nhảy tới câu bất kỳ (bấm vào câu trên trang hoặc kéo thanh tiến trình)
function ttsJumpTo(index) {
  if (!TTS_SUPPORTED || !tts.sentences.length) return;
  if (!Number.isInteger(index)) return;
  showPlayer();
  tts.state = 'playing';
  speakFrom(Math.max(0, Math.min(tts.sentences.length - 1, index)));
  syncPlayerUI();
}

function setTtsRate(rate) {
  tts.rate = Math.min(2, Math.max(0.75, Number(rate) || 1));
  localStorage.setItem(TTS_RATE_KEY, String(tts.rate));
  if (tts.state !== 'idle') {
    tts.state = 'playing';
    speakFrom(tts.segIndex); // đọc lại câu hiện tại với tốc độ mới
  }
  syncPlayerUI();
}

// Bấm trực tiếp vào câu bất kỳ trên trang để nghe ngay từ câu đó
els.content.addEventListener('click', (e) => {
  const span = e.target.closest('.tts-sentence');
  if (!span) return;
  const idx = Number(span.dataset.sentenceIndex);
  if (Number.isInteger(idx)) ttsJumpTo(idx);
});

// Truyện chat (#72): chạm/click khung đọc -> hiện bong bóng tiếp theo;
// nút thanh công cụ: hiện toàn bộ chương / đọc lại từ đầu
els.content.addEventListener('click', () => {
  if (isChatStory()) advanceChat();
});
document.getElementById('btn-chat-all')?.addEventListener('click', showAllChat);
document.getElementById('btn-chat-reset')?.addEventListener('click', resetChat);

// ------------------------- Player shell (Mini-Player & Đĩa Than) -------------------------
// Chế độ Đọc & Nghe: mini-player kính mờ cố định đáy màn hình.
// Chế độ Đĩa Than (vinyl): không gian nghe chuyên sâu toàn màn hình với đĩa xoay,
// Live Lyrics 3 dòng, hẹn giờ tắt và drawer chọn chương.

const player = { visible: false };
const sleepTimer = { mode: 'off', endsAt: 0, interval: null, stopAtChapterEnd: false };

function setCoverDisplay(imgEl, fallbackEl, url) {
  if (imgEl) {
    if (url) imgEl.src = url;
    imgEl.style.display = url ? 'block' : 'none';
  }
  if (fallbackEl) fallbackEl.style.display = url ? 'none' : 'flex';
}

// Đổ thông tin chương/truyện + ảnh bìa vào cả 2 giao diện player
function setPlayerMeta() {
  const chapterTitle = state.chapter
    ? (state.chapter.title?.trim() || `Chương ${state.chapter.chapter_number}`)
    : '—';
  const storyTitle = state.story?.title || '';
  const cover = state.story?.cover_url || '';
  [['mp-chapter', chapterTitle], ['v-chapter', chapterTitle],
   ['mp-story', storyTitle], ['v-story', storyTitle]].forEach(([id, text]) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  });
  setCoverDisplay(document.getElementById('mp-cover'), document.getElementById('mp-cover-fallback'), cover);
  setCoverDisplay(document.getElementById('v-cover'), document.getElementById('v-cover-fallback'), cover);
}

// Live Lyrics: câu trước (mờ) · câu đang đọc (nổi bật) · câu kế (mờ)
function updateLyrics(index) {
  const total = tts.sentences.length;
  const prev = document.getElementById('lyric-prev');
  const cur = document.getElementById('lyric-current');
  const next = document.getElementById('lyric-next');
  if (!cur) return;
  prev.textContent = index > 0 ? tts.sentences[index - 1] : '···';
  cur.textContent = total ? (tts.sentences[Math.min(index, total - 1)] ?? '—') : '—';
  next.textContent = index < total - 1 ? tts.sentences[index + 1] : '···';
}

// Đồng bộ toàn bộ điều khiển/phần hiển thị của cả Mini-Player lẫn Đĩa Than
function syncPlayerUI() {
  const total = tts.sentences.length;
  const playing = tts.state === 'playing';
  ['mp-play', 'v-play'].forEach((id) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    btn.querySelector('[data-icon-play]')?.classList.toggle('hidden', playing);
    btn.querySelector('[data-icon-pause]')?.classList.toggle('hidden', !playing);
    btn.setAttribute('aria-label', playing ? 'Tạm dừng' : 'Phát');
  });

  const idx = Math.min(tts.segIndex, Math.max(0, total - 1));
  const progressText = total ? `Câu ${idx + 1} / ${total}` : '—';
  [['mp-progress', 'mp-progress-label'], ['v-progress', 'v-progress-label']].forEach(([rid, lid]) => {
    const range = document.getElementById(rid);
    if (range) {
      range.max = String(Math.max(0, total - 1));
      range.value = String(idx);
    }
    const label = document.getElementById(lid);
    if (label) label.textContent = progressText;
  });

  const rateText = `${tts.rate}x`;
  const mpRate = document.getElementById('mp-rate');
  if (mpRate) mpRate.textContent = rateText;
  const vRate = document.getElementById('v-rate');
  if (vRate) vRate.textContent = `Tốc độ ${rateText}`;

  // Đĩa than: xoay + hào quang khi đang phát, đứng yên khi tạm dừng
  const disc = document.getElementById('v-disc');
  if (disc) disc.classList.toggle('vinyl-spinning', playing);
  const glow = document.getElementById('v-glow');
  if (glow) glow.classList.toggle('tvc-glowing', playing);

  updateLyrics(tts.segIndex);
}

// Hiện mini-player (khi bấm Nghe truyện / bấm vào câu bất kỳ)
function showPlayer() {
  if (!player.visible) {
    player.visible = true;
    document.getElementById('mini-player')?.classList.remove('hidden');
    els.reader.classList.add('pb-32'); // chừa chỗ để không che dòng chữ đáy trang
  }
  setPlayerMeta();
  syncPlayerUI();
}

// Nút đóng (X): dừng & đóng thanh nghe
function closePlayer() {
  ttsStop();
  player.visible = false;
  document.getElementById('mini-player')?.classList.add('hidden');
  els.reader.classList.remove('pb-32');
}

// Chuyển chế độ: Đọc & Nghe <-> Đĩa Than
function enterVinyl() {
  state.mode = 'vinyl';
  localStorage.setItem(MODE_VINYL_KEY, 'vinyl');
  document.getElementById('vinyl-mode')?.classList.remove('hidden');
  document.body.classList.add('overflow-hidden');
  setPlayerMeta();
  syncPlayerUI();
  updateModeButtons();
}

function exitVinyl() {
  state.mode = 'read';
  localStorage.setItem(MODE_VINYL_KEY, 'read');
  document.getElementById('vinyl-mode')?.classList.add('hidden');
  document.body.classList.remove('overflow-hidden');
  closeToc();
  updateModeButtons();
}

function updateModeButtons() {
  document.querySelectorAll('#mode-toggle button').forEach((btn) => {
    const active = (btn.dataset.mode === 'vinyl') === (state.mode === 'vinyl');
    btn.className = `inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition ${
      active ? 'bg-[#b85c48] text-white shadow-sm' : 'opacity-70 hover:bg-black/5 dark:hover:bg-white/5'
    }`;
  });
}

// Nút tốc độ: xoay vòng 0.75x -> 1x -> 1.25x -> 1.5x -> 2x -> 0.75x
function cycleRate() {
  const i = TTS_RATES.indexOf(tts.rate);
  setTtsRate(TTS_RATES[(i + 1) % TTS_RATES.length]);
}

// Chương trước/sau trong Đĩa Than (tiếp tục nghe nếu đang phát)
function gotoAdjacentChapter(delta) {
  const target = state.chapters[state.index + delta];
  if (!target) {
    showTtsHint(delta < 0 ? 'Đây là chương đầu tiên.' : 'Đây là chương cuối cùng.');
    return;
  }
  window.location.href = readUrl(storyId, target.id) + (tts.state === 'playing' ? '&autoplay=1' : '');
}

// ------------------------- Hẹn giờ tắt nghe -------------------------
function updateSleepUI() {
  const btn = document.getElementById('v-sleep');
  if (!btn) return;
  const clockIcon = svgIcon('clock', 'h-3.5 w-3.5');
  if (sleepTimer.mode === 'off') {
    btn.innerHTML = `${clockIcon}<span>Hẹn giờ tắt</span>`;
  } else if (sleepTimer.mode === 'chapter') {
    btn.innerHTML = `${clockIcon}<span>Hết chương</span>`;
  } else {
    const remain = Math.max(0, sleepTimer.endsAt - Date.now());
    const m = Math.floor(remain / 60000);
    const s = Math.floor((remain % 60000) / 1000);
    btn.innerHTML = `${clockIcon}<span>${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}</span>`;
  }
  document.querySelectorAll('#v-sleep-menu button[data-sleep]').forEach((b) => {
    const active = b.dataset.sleep === sleepTimer.mode;
    b.classList.toggle('text-[#d1745f]', active);
    b.classList.toggle('font-semibold', active);
  });
}

function clearSleepTimer() {
  if (sleepTimer.interval) clearInterval(sleepTimer.interval);
  sleepTimer.interval = null;
  sleepTimer.stopAtChapterEnd = false;
  sleepTimer.mode = 'off';
  updateSleepUI();
}

function setSleepTimer(mode) {
  if (sleepTimer.interval) clearInterval(sleepTimer.interval);
  sleepTimer.interval = null;
  sleepTimer.stopAtChapterEnd = false;
  sleepTimer.mode = mode;
  if (mode === 'off') {
    updateSleepUI();
    return;
  }
  if (mode === 'chapter') {
    sleepTimer.stopAtChapterEnd = true; // dừng khi phát hết câu cuối chương
  } else {
    sleepTimer.endsAt = Date.now() + Number(mode) * 60000;
    sleepTimer.interval = setInterval(() => {
      if (Date.now() >= sleepTimer.endsAt) {
        clearSleepTimer();
        ttsPause();
        showTtsHint('Hẹn giờ tắt: đã tạm dừng nghe.');
        return;
      }
      updateSleepUI();
    }, 1000);
  }
  updateSleepUI();
}

// ------------------------- Drawer chọn chương (Đĩa Than) -------------------------
function buildToc() {
  const list = document.getElementById('v-toc-list');
  if (!list) return;
  const playing = tts.state === 'playing';
  list.innerHTML = state.chapters.map((c) => {
    const label = c.title?.trim() || `Chương ${c.chapter_number}`;
    const active = c.id === state.chapter?.id;
    return `<a href="${readUrl(storyId, c.id)}${playing ? '&autoplay=1' : ''}"
       class="flex gap-2 rounded-lg px-3 py-2 text-sm ${active ? 'bg-[#b85c48]/20 font-semibold text-[#d1745f]' : 'opacity-70 transition hover:bg-white/5'}">
      <span class="w-8 shrink-0 text-right opacity-60">${c.chapter_number}</span>
      <span class="min-w-0 flex-1 truncate">${escapeHtml(label)}</span>
    </a>`;
  }).join('');
}

function openToc() {
  buildToc();
  document.getElementById('v-toc-backdrop')?.classList.remove('hidden');
  const drawer = document.getElementById('v-toc-drawer');
  if (!drawer) return;
  drawer.classList.remove('hidden');
  requestAnimationFrame(() => drawer.classList.remove('translate-x-full'));
}

function closeToc() {
  const drawer = document.getElementById('v-toc-drawer');
  if (!drawer || drawer.classList.contains('hidden')) return;
  drawer.classList.add('translate-x-full');
  setTimeout(() => {
    drawer.classList.add('hidden');
    document.getElementById('v-toc-backdrop')?.classList.add('hidden');
  }, 280);
}

// Gắn một lần sau khi render (init) — mọi nút player ở cả 2 chế độ
function bindPlayerControls() {
  const on = (id, fn) => document.getElementById(id)?.addEventListener('click', fn);
  // Mini-Player
  on('mp-back5', () => ttsSkip(-5));
  on('mp-play', ttsPlay);
  on('mp-fwd5', () => ttsSkip(5));
  on('mp-rate', cycleRate);
  on('mp-expand', enterVinyl);
  // Chạm vào tên chương/truyện trên Mini-Player -> Chế độ Đĩa Than toàn màn hình
  on('mp-meta', enterVinyl);
  on('mp-close', closePlayer);
  on('btn-listen', ttsPlay);
  // Đĩa Than
  on('v-close', exitVinyl);
  on('v-back5', () => ttsSkip(-5));
  on('v-play', ttsPlay);
  on('v-fwd5', () => ttsSkip(5));
  on('v-prev-ch', () => gotoAdjacentChapter(-1));
  on('v-next-ch', () => gotoAdjacentChapter(1));
  on('v-rate', cycleRate);
  on('v-toc', openToc);
  on('v-toc-close', closeToc);
  on('v-toc-backdrop', closeToc);
  // Thanh tiến trình (thả tay mới nhảy -> không spam cancel khi kéo)
  ['mp-progress', 'v-progress'].forEach((id) => {
    const range = document.getElementById(id);
    if (range) range.addEventListener('change', () => ttsJumpTo(Number(range.value)));
  });
  // Menu hẹn giờ + bấm ra ngoài để đóng
  document.getElementById('v-sleep')?.addEventListener('click', (e) => {
    e.stopPropagation();
    document.getElementById('v-sleep-menu')?.classList.toggle('hidden');
  });
  document.querySelectorAll('#v-sleep-menu button[data-sleep]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setSleepTimer(btn.dataset.sleep);
      document.getElementById('v-sleep-menu')?.classList.add('hidden');
    });
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#v-sleep') && !e.target.closest('#v-sleep-menu')) {
      document.getElementById('v-sleep-menu')?.classList.add('hidden');
    }
  });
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
      <a href="${storyUrl(storyId)}" title="${escapeHtml(state.story?.title || 'Truyện')}"
         class="max-w-[9rem] truncate text-sm font-medium opacity-70 hover:opacity-100 sm:max-w-[14rem]">
        ← ${escapeHtml(state.story?.title || 'Truyện')}
      </a>
      <div id="mode-toggle" class="flex items-center gap-1 rounded-full border border-stone-300 p-1 dark:border-white/10">
        <button type="button" data-mode="read" class="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition"
                title="Đọc truyện với mini-player ở đáy màn hình">${svgIcon('book', 'h-3.5 w-3.5')} Đọc & Nghe</button>
        <button type="button" data-mode="vinyl" class="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition"
                title="Nghe chuyên sâu — đĩa than toàn màn hình">${svgIcon('disc', 'h-3.5 w-3.5')} Đĩa Than</button>
      </div>
      <div class="flex items-center gap-2">
        <select id="chapter-select" class="max-w-[8rem] rounded-lg border border-stone-300 bg-transparent dark:border-white/10 px-2 py-1.5 text-sm sm:max-w-[12rem]">
          ${options || '<option>—</option>'}
        </select>
        <div class="relative">
          <button id="aa-button" type="button"
                  class="rounded-lg border border-stone-300 px-2.5 py-1.5 text-sm font-semibold transition hover:bg-black/5 dark:border-white/10 dark:hover:bg-white/5"
                  title="Cài đặt hiển thị">Aa</button>
          <div id="aa-panel" class="hidden absolute right-0 z-40 mt-2 w-60 rounded-xl border border-stone-200 bg-white p-4 shadow-2xl dark:border-white/10 dark:bg-[#1c1c1c]">
            <p class="mb-2 text-[11px] font-semibold uppercase tracking-wide opacity-60">Nền đọc</p>
            <div id="theme-buttons" class="flex items-center gap-1">
              ${Object.entries(THEMES).map(([key, t]) => `
                <button type="button" data-theme="${key}" class="rounded-md px-2.5 py-1 text-xs font-medium">${t.label}</button>
              `).join('')}
            </div>
            <p class="mb-2 mt-4 text-[11px] font-semibold uppercase tracking-wide opacity-60">Cỡ chữ</p>
            <div class="flex items-center gap-1 rounded-lg border border-stone-300 p-1 dark:border-white/10">
              <button type="button" id="font-dec" class="rounded-md px-2.5 py-1 text-xs font-medium transition hover:bg-black/5" title="Giảm cỡ chữ">A−</button>
              <span id="font-size-label" class="px-1 text-xs opacity-70">${state.fontSize}px</span>
              <button type="button" id="font-inc" class="rounded-md px-2.5 py-1 text-xs font-medium transition hover:bg-black/5" title="Tăng cỡ chữ">A+</button>
            </div>
          </div>
        </div>
      </div>
    </div>
    <p class="mt-3 flex items-center gap-1.5 border-t border-stone-200/70 pt-3 text-xs text-stone-400 dark:border-white/10 dark:text-stone-500">
      ${svgIcon('eye', 'h-3.5 w-3.5')} ${formatViews(Number(state.chapter?.views) || 0)} lượt đọc chương này
    </p>
  `;

  document.getElementById('chapter-select')?.addEventListener('change', (e) => {
    const target = state.chapters.find((c) => c.id === e.target.value);
    if (target) window.location.href = readUrl(storyId, target.id) + (tts.state === 'playing' ? '&autoplay=1' : '');
  });
  document.getElementById('mode-toggle')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-mode]');
    if (!btn) return;
    if (btn.dataset.mode === 'vinyl') enterVinyl();
    else exitVinyl();
  });
  document.getElementById('aa-button')?.addEventListener('click', (e) => {
    e.stopPropagation();
    document.getElementById('aa-panel')?.classList.toggle('hidden');
  });
  // Bấm ra ngoài -> đóng popover Aa
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#aa-button') && !e.target.closest('#aa-panel')) {
      document.getElementById('aa-panel')?.classList.add('hidden');
    }
  });
  document.getElementById('theme-buttons')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-theme]');
    if (btn) setTheme(btn.dataset.theme);
  });
  document.getElementById('font-dec')?.addEventListener('click', () => setFont(state.fontSize - 2));
  document.getElementById('font-inc')?.addEventListener('click', () => setFont(state.fontSize + 2));

  updateThemeButtons();
  updateModeButtons();
}

// ============================================================
// TRUYỆN CHAT — chế độ đọc "Chạm để đọc tiếp" kiểu NovelToon (Decision #72)
// Bong bóng xuất hiện dần: chạm/click khung đọc hoặc Space/ArrowDown -> +1 tin.
// ============================================================

const chat = {
  active: false,
  characters: new Map(), // character_id -> { name, side, color }
  messages: [],
  shown: 0,
};

function isChatStory() {
  return chat.active && chat.messages.length > 0;
}

// Vòng tròn avatar nhân vật (#77): có avatar_url -> ảnh 8x8 đè trên nền màu
// nhân vật (ảnh lỗi tự ẩn lộ chữ cái đầu tên), chưa có ảnh -> chữ cái đầu
// tên nhân vật trên nền màu đã chọn.
function chatAvatarHtml(ch) {
  const name = ch?.name || '?';
  const initial = escapeHtml(name.trim().charAt(0).toUpperCase() || '?');
  const color = escapeHtml(ch?.color || '#b85c48');
  if (!ch?.avatar_url) {
    return `<span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white shadow-sm" style="background:${color}">${initial}</span>`;
  }
  return `<span class="relative flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full text-xs font-bold text-white shadow-sm" style="background:${color}">${initial}<img src="${escapeHtml(ch.avatar_url)}" alt="${escapeHtml(name)}" loading="lazy" class="absolute inset-0 h-full w-full object-cover" onerror="this.remove()" /></span>`;
}

function chatBubbleHtml(m) {
  const textHtml = escapeHtml(m.text).replace(/\n/g, '<br>');
  if (m.type === 'system') {
    return `<div class="chat-bubble flex justify-center py-1">
      <span class="rounded-full bg-stone-200 px-3 py-1 text-center text-[11px] font-medium text-stone-500 dark:bg-white/10 dark:text-stone-400">${textHtml}</span>
    </div>`;
  }
  if (m.type === 'narrator') {
    return `<div class="chat-bubble flex justify-center py-1">
      <p class="max-w-[92%] px-2 text-center text-sm italic leading-relaxed text-stone-500 dark:text-stone-400">${textHtml}</p>
    </div>`;
  }
  const ch = chat.characters.get(m.character_id);
  const name = ch?.name || 'Nhân vật';
  const avatarHtml = chatAvatarHtml(ch);
  if (ch?.side === 'right') {
    return `<div class="chat-bubble flex items-start justify-end gap-2 py-1">
      <div class="flex min-w-0 max-w-[80%] flex-col items-end">
        <span class="max-w-full truncate text-[11px] font-semibold text-stone-400">${escapeHtml(name)}</span>
        <div class="mt-1 max-w-full rounded-2xl rounded-br-md px-3.5 py-2.5 text-sm leading-relaxed text-white shadow-sm"
             style="background:${escapeHtml(ch.color || '#b85c48')}">${textHtml}</div>
      </div>
      ${avatarHtml}
    </div>`;
  }
  return `<div class="chat-bubble flex items-start gap-2 py-1">
    ${avatarHtml}
    <div class="flex min-w-0 max-w-[80%] flex-col items-start">
      <span class="max-w-full truncate text-[11px] font-semibold text-stone-400">${escapeHtml(name)}</span>
      <div class="mt-1 max-w-full rounded-2xl rounded-bl-md bg-stone-100 px-3.5 py-2.5 text-sm leading-relaxed text-stone-800 shadow-sm dark:bg-white/10 dark:text-stone-100">${textHtml}</div>
    </div>
  </div>`;
}

function renderChatWindow(scroll = true) {
  const progress = document.getElementById('chat-progress');
  if (progress) progress.textContent = chat.messages.length ? `${chat.shown}/${chat.messages.length}` : '';
  const list = document.getElementById('chat-list');
  if (!list) return;
  list.innerHTML = chat.messages.slice(0, chat.shown).map(chatBubbleHtml).join('');
  if (scroll) {
    requestAnimationFrame(() => {
      const scroller = document.scrollingElement || document.documentElement;
      scroller.scrollTop = scroller.scrollHeight;
    });
  }
}

function advanceChat() {
  if (!isChatStory() || chat.shown >= chat.messages.length) return;
  chat.shown += 1;
  renderChatWindow(true);
}

function showAllChat() {
  if (!isChatStory()) return;
  chat.shown = chat.messages.length;
  renderChatWindow(true);
}

function resetChat() {
  if (!isChatStory()) return;
  chat.shown = Math.min(2, chat.messages.length);
  renderChatWindow(false);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// Tải dàn nhân vật của truyện chat (content JSON đã được parse ở renderChapter).
async function loadChatChapter(label) {
  const { characters, error } = await fetchStoryCharacters(state.story.id);
  if (error) console.warn('[read] Không tải được dàn nhân vật truyện chat:', error);
  chat.characters = new Map((characters ?? []).map((c) => [c.id, c]));
  const messages = parseChatContent(state.chapter.content);
  chat.messages = messages;
  chat.active = messages.length > 0 && state.story.story_type === 'chat';
  if (!chat.active) return false;

  chat.shown = Math.min(2, messages.length);
  document.getElementById('chat-toolbar')?.classList.remove('hidden');
  document.getElementById('chat-toolbar')?.classList.add('flex');
  els.content.innerHTML = `
    <h1 class="text-2xl font-bold leading-snug">${escapeHtml(label)}</h1>
    <p class="mt-2 text-center text-xs text-stone-400">Chạm vào khung này để hiện tin tiếp theo</p>
    <div id="chat-list" class="mx-auto mt-4 max-w-xl space-y-2.5"></div>`;
  renderChatWindow(false);
  return true;
}

async function renderChapter() {
  const chapter = state.chapter;
  const label = chapter.title?.trim() || `Chương ${chapter.chapter_number}`;

  // Chuẩn bị nội dung cho trình nghe audio (tách câu + bọc span highlight)
  tts.sentences = [];
  tts.segIndex = 0;
  tts.state = 'idle';

  // Truyện chat (#72): thử nạp chế độ "Chạm để đọc tiếp"; thành công thì dừng,
  // câu đọc TTS chuyển JSON thành "Tên nhân vật: Lời thoại" (chatMessagesToText).
  if (state.story?.story_type === 'chat') {
    try {
      const handled = await loadChatChapter(label);
      if (handled) {
        const text = chatMessagesToText(chat.messages, chat.characters);
        tts.sentences = text ? text.split('\n').filter(Boolean) : [];
        setPlayerMeta();
        syncPlayerUI();
        return;
      }
    } catch (e) {
      console.warn('[read] Lỗi nạp truyện chat, chuyển sang đọc thường:', e);
      chat.active = false;
    }
  }
  document.getElementById('chat-toolbar')?.classList.add('hidden');
  document.getElementById('chat-toolbar')?.classList.remove('flex');

  // Plain text: đoạn cách nhau bằng 1 dòng trống -> <p>; mỗi câu bọc trong
  // <span class="tts-sentence" data-sentence-index> để bấm/highlight theo giọng đọc;
  // xuống dòng đơn giữa 2 câu -> <br> (giữ nguyên cấu trúc đoạn văn).
  // Định dạng giàu đồng bộ Phòng Sáng Tác: **đậm** *nghiêng* __gạch chân__ theo từng
  // câu (escape trước, thay marker sau — chống XSS), dòng riêng --- -> dải phân cảnh,
  // đầu dòng > -> khối trích dẫn. TTS phát bản đã bỏ marker (stripRichMarkers).
  const paragraphs = String(chapter.content || '')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      if (p === '---') return sceneBreakHtml();
      const isQuote = p.startsWith('>');
      const body = isQuote
        ? p.split('\n').map((l) => l.replace(/^\s*>\s?/, '')).join('\n')
        : p;
      const sentences = splitSentences(body);
      const spans = sentences.map(({ text, brAfter }, k) => {
        const idx = tts.sentences.length + k;
        return `<span class="tts-sentence" data-sentence-index="${idx}">${richTextToHtml(text)}</span>`
          + (brAfter && k < sentences.length - 1 ? '<br>' : '');
      }).join(' ');
      tts.sentences.push(...sentences.map((s) => stripRichMarkers(s.text)));
      return isQuote
        ? `<blockquote class="mb-5 border-l-[3px] border-[#b85c48] bg-[#b85c48]/5 px-4 py-3">${spans}</blockquote>`
        : `<p class="mb-5 leading-relaxed">${spans}</p>`;
    })
    .join('');

  els.content.innerHTML = `
    <h1 class="text-2xl font-bold leading-snug">${escapeHtml(label)}</h1>
    <div class="mt-5 text-justify">
      ${paragraphs || '<p class="opacity-60">Chương này chưa có nội dung.</p>'}
    </div>
  `;
  setPlayerMeta();
  syncPlayerUI();
}

function renderBottom() {
  const prev = state.chapters[state.index - 1];
  const next = state.chapters[state.index + 1];

  const navLink = (c, text) => c
    ? `<a href="${readUrl(storyId, c.id)}" class="text-sm font-medium text-[#b85c48] hover:underline">${text}</a>`
    : `<span class="text-sm opacity-40">${text}</span>`;

  els.bottom.innerHTML = `
    <button id="btn-listen" type="button"
            class="flex w-full items-center justify-center gap-2 rounded-full bg-[#b85c48] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#a04f3d]">
      ${svgIcon('headphones', 'h-4 w-4')} Nghe truyện
    </button>
    <p class="mt-2 text-center text-xs opacity-50">Bấm vào bất kỳ câu nào trong bài để nghe ngay từ câu đó · phím ← → chuyển chương nhanh</p>
    <div class="mt-5 flex items-center justify-between gap-3 border-t border-stone-200 pt-5">
      <div>${navLink(prev, '← Chương trước')}</div>
      <a href="${storyUrl(storyId)}" class="text-sm opacity-70 hover:opacity-100">Danh sách chương</a>
      <div>${navLink(next, 'Chương sau →')}</div>
    </div>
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

  // SEO động: title/meta/OG theo truyện + chương vừa tải (ảnh bìa thật)
  {
    const chapterLabel = chapter.title?.trim() || `Chương ${chapter.chapter_number}`;
    const storyTitle = state.story?.title || 'Tài Văn Các';
    updateSeoMeta({
      title: `${storyTitle}: ${chapterLabel} — Tài Văn Các`,
      description: seoDescriptionText(
        state.story?.description,
        `Đọc ${chapterLabel} truyện "${storyTitle}" trên Tài Văn Các.`,
      ),
      image: state.story?.cover_url || '',
      url: `https://taivancac.pages.dev/read.html?story=${encodeURIComponent(storyId)}&chapter=${encodeURIComponent(chapterId)}`,
      type: 'book',
    });
  }

  // Đếm lượt xem truyện + lượt đọc chương này (#74): tối đa 1 lần mỗi
  // chương trong mỗi phiên đọc (sessionStorage chặn spam F5); RPC fire &
  // forget. Cộng lạc quan +1 vào số hiển thị trên thanh đầu chương.
  const viewKey = `tvc_viewed_ch_${chapterId}`;
  if (state.story && !sessionStorage.getItem(viewKey)) {
    sessionStorage.setItem(viewKey, '1');
    state.chapter.views = (Number(state.chapter.views) || 0) + 1;
    incrementChapterViews(storyId, chapterId);
  }

  // Lưu tiến độ đọc dở (Tủ sách: "Đọc tiếp Chương X")
  if (state.story) saveProgress(state.story, chapter);

  // Tự phát audio khi mở từ nút Nghe truyện / Nghe tiếp (?autoplay=1)
  if (params.get('autoplay') === '1') setTimeout(() => ttsPlay(), 300);

  renderTop();
  renderChapter();
  renderBottom();
  updateReadingProgress();
  bindPlayerControls();

  // Khôi phục chế độ nghe (vinyl) nếu lần trước đang mở
  if (localStorage.getItem(MODE_VINYL_KEY) === 'vinyl') enterVinyl();
}

init();
