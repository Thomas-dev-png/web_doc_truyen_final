// ============================================================
// assets/js/read.js  —  logic trang đọc (read.html?story=...&chapter=...)
// - Nội dung chương (plain text, tách đoạn bằng dòng trống)
// - Chuyển chương Trước / Sau + chọn chương
// - Đổi màu nền (Trắng / Vàng giấy / Tối) và cỡ chữ
//   -> lưu vào localStorage
// ============================================================

import { mountHeader, mountFooter } from './layout.js';
import { getCurrentUser } from './auth.js';
import {
  fetchChapterById, fetchChapterList, fetchStoryById, incrementChapterViews, fetchStoryCharacters,
  fetchMyProfile, deleteComment,
  getChapterLikeStats, toggleChapterLike, getChapterComments, addChapterComment,
  notifyStoryAuthorAboutChapter, fetchTopAuthorRanks,
  claimDailyQuest, giftSpiritStones,
} from './api.js';
import {
  escapeHtml, storyUrl, readUrl, saveProgress, svgIcon, formatViews, richTextToHtml,
  stripRichMarkers, sceneBreakHtml, updateSeoMeta, seoDescriptionText, parseChatContent,
  chatMessagesToText, stripCardEmoji, avatarHtml, formatUserIdentity, timeAgo,
  adminTierOf, identityBadgesHtml, glowNameClass, topAuthorStyle, commentSkinClass, commentSkinOverlayHtml,
  todayVN, questFlagGet, GIFT_PACKAGES, showToast, sharePageLink,
} from './utils.js';
import { playChatPop, playChatChime, startAmbient, stopAmbient, setAmbientVolume } from './audio-fx.js';

const params = new URLSearchParams(location.search);
// Link từ Chuông thông báo (#81) dùng read.html?id={story_id}&chapter=...;
// các link nội bộ khác dùng ?story=... — chấp nhận cả hai.
const storyId = params.get('story') || params.get('id') || params.get('storyId');
const chapterId = params.get('chapter') || params.get('chapterId');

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

// Khối AI Tóm tắt nhanh (#114) trong read.html
const aiSummaryWrap = document.getElementById('ai-summary-wrap');
const aiSummaryBtn = document.getElementById('btn-ai-summary');
const aiSummaryBtnIcon = document.getElementById('ai-summary-btn-icon');
const aiSummaryBtnLabel = document.getElementById('ai-summary-btn-label');
const aiSummaryNote = document.getElementById('ai-summary-note');
const aiSummaryCard = document.getElementById('ai-summary-card');
const aiSummaryList = document.getElementById('ai-summary-list');
const aiSummaryError = document.getElementById('ai-summary-error');
const aiSummaryClose = document.getElementById('ai-summary-close');
// (#136) Phần tử thẻ trích dẫn — khai báo cùng cụm với AI Tóm tắt để initQuoteUI dùng
const quoteBtn = document.getElementById('btn-quote-card');
const quotePanel = document.getElementById('quote-card-panel');
const quoteTextEl = document.getElementById('quote-text');
const quoteCountEl = document.getElementById('quote-count');
const quoteNoteEl = document.getElementById('quote-note');
const quoteCloseBtn = document.getElementById('quote-close');
const quoteAiBtn = document.getElementById('btn-quote-ai');
const quoteAiLabel = document.getElementById('quote-ai-label');
const quoteSpeakerRow = document.getElementById('quote-speaker-row');
const quoteShowNameEl = document.getElementById('quote-show-name');
const quoteSpeakerEl = document.getElementById('quote-speaker');
const quoteCanvasEl = document.getElementById('quote-canvas');
const quoteDownloadBtn = document.getElementById('btn-quote-download');
const quoteCopyBtn = document.getElementById('btn-quote-copy');
const quoteThemeBtns = document.querySelectorAll('.quote-theme-btn');

// Thanh tiến độ cuộn (read.html)
const progressBar = document.getElementById('reading-progress');

// ------------------------- Tùy chọn nền / cỡ chữ -------------------------

function applyTheme() {
  const t = THEMES[state.theme] || THEMES.light;
  document.body.className = `${BODY_BASE} ${t.page}`;
  // Gắn nền đọc hiện tại lên <body> để CSS ở read.html tự thích ứng bảng Aa
  // và các điều khiển đầu trang theo đúng nền Trắng/Vàng giấy/Tối (#87) —
  // tách khỏi chế độ Sáng/Tối của hệ thống vốn gây chữ tối trên nền tối.
  document.body.dataset.paper = THEMES[state.theme] ? state.theme : 'light';
  els.reader.className =
    `mx-auto min-h-[60vh] w-full max-w-2xl px-4 py-8 sm:py-10 ${t.surface}`;
  updateThemeButtons();
}

function updateThemeButtons() {
  document.querySelectorAll('#theme-buttons button').forEach((btn) => {
    const active = btn.dataset.theme === state.theme;
    // Màu chữ/nền do .tvc-aa-panel trong read.html quyết định theo nền đọc
    // (#87) — nút đang chọn nổi bật chu sa qua .tvc-aa-active.
    btn.className = `rounded-md px-2.5 py-1 text-xs font-medium tvc-aa-btn${
      active ? ' tvc-aa-active' : ''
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
  if (els.content) els.content.style.fontSize = `${state.fontSize}px`;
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
  casting: [],   // (#129) phân vai song song theo chỉ số câu (truyện thường: null)
  segIndex: 0,   // chỉ số câu hiện tại
  rate: snappedRate,
  voice: null,
  generation: 0, // tăng mỗi lần hủy utterance -> bỏ qua sự kiện onend/onerror cũ
};

// (#129) Ưu tiên giọng tiếng Việt tự nhiên nhất theo thứ tự
// HoaiMy (nữ) -> NamMinh (nam) -> Google Tiếng Việt -> giọng vi bất kỳ.
const VI_VOICE_PRIORITY = ['hoaimy', 'namminh', 'google tiếng việt', 'google vietnamese'];

function vietnameseVoices() {
  if (!TTS_SUPPORTED) return [];
  return speechSynthesis.getVoices().filter((v) => {
    const lang = String(v.lang || '').toLowerCase();
    return lang.startsWith('vi') || /viet/i.test(v.name || '');
  });
}

function pickVietnameseVoice() {
  const list = vietnameseVoices();
  for (const key of VI_VOICE_PRIORITY) {
    const found = list.find((v) => String(v.name || '').toLowerCase().includes(key));
    if (found) return found;
  }
  return list[0] || null;
}

// (#129) Phân vai cho truyện chat: giọng nữ cho nhân vật bên trái +
// giọng nam cho nhân vật bên phải (nhận diện theo tên giọng quen thuộc
// HoaiMy/NamMinh và từ khóa giới tính; thiếu thì rơi về giọng Việt mặc
// định và hạ pitch khi phát).
function resolveChatVoices() {
  const list = vietnameseVoices();
  const byName = (re) => list.find((v) => re.test(String(v.name || ''))) || null;
  const female = byName(/hoaimy|nữ|female|\blinh\b/i) || pickVietnameseVoice();
  const male = byName(/namminh|nam minh|male|\bđức\b/i);
  return { vi: pickVietnameseVoice(), female, male };
}

// Gán giọng/pitch/rate theo phân vai cho 1 utterance (#129)
function applyTtsCasting(utterance, casting) {
  if (!casting) return;
  const voices = resolveChatVoices();
  if (casting.kind === 'female') {
    if (voices.female) utterance.voice = voices.female;
  } else if (casting.kind === 'male') {
    if (voices.male) {
      utterance.voice = voices.male;
    } else {
      if (voices.vi) utterance.voice = voices.vi;
      utterance.pitch = 0.88; // thiết bị chỉ có 1 giọng Việt: hạ tông làm giọng nam
    }
  } else { // narrator / system: tông trầm nhẹ, chậm hơn 5%
    utterance.pitch = 0.94;
    utterance.rate = Math.max(0.5, tts.rate * 0.95);
  }
}

function ttsPickVoice() {
  if (!TTS_SUPPORTED) return;
  tts.voice = pickVietnameseVoice();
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

// (#129) Dựng danh sách câu đọc cho truyện chat + phân vai từng câu:
// nhân vật bên trái -> giọng nữ, bên phải -> giọng nam (thiếu giọng nam
// thì bước phát sẽ hạ pitch 0.88), dẫn chuyện/hệ thống -> pitch 0.94 và
// chậm 5%. Lời thoại đọc nguyên văn, bỏ tên nhân vật lặp lại thừa thãi
// để nghe như kịch truyền thanh.
function buildChatTtsSentences() {
  tts.sentences = [];
  tts.casting = [];
  for (const m of chat.messages) {
    const text = String(m.text ?? '').trim();
    if (!text) continue;
    let casting = { kind: 'narrator' };
    if (m.type === 'dialogue') {
      const ch = chat.characters.get(m.character_id);
      casting = { kind: ch?.side === 'right' ? 'male' : 'female' };
    }
    for (const piece of splitSentences(text)) {
      if (!piece.text) continue;
      tts.sentences.push(piece.text);
      tts.casting.push(casting);
    }
  }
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
      stopAmbientSound(); // (#129) hết chương theo hẹn giờ: tắt cả âm nền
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
  applyTtsCasting(utterance, tts.casting?.[index]); // (#129) phân vai nam/nữ/dẫn chuyện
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
  stopAmbientSound(); // (#129) dừng hẳn -> tắt âm nền Đĩa Than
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
document.getElementById('btn-chat-auto')?.addEventListener('click', toggleAutoPlay);
document.getElementById('btn-chat-sfx')?.addEventListener('click', toggleChatSfx);
// (#128) rời trang: dọn sạch interval Tự chạy + timeout 3 chấm
window.addEventListener('pagehide', () => { stopAutoPlay(); clearChatTyping(); });

// ------------------------- Player shell (Mini-Player & Đĩa Than) -------------------------
// Chế độ Đọc & Nghe: mini-player kính mờ cố định đáy màn hình.
// Chế độ Đĩa Than (vinyl): không gian nghe chuyên sâu toàn màn hình với đĩa xoay,
// Live Lyrics 3 dòng, hẹn giờ tắt và drawer chọn chương.

const player = { visible: false };
const sleepTimer = { mode: 'off', endsAt: 0, interval: null, stopAtChapterEnd: false };

// (#129) Âm nền thư giãn trong Đĩa Than: tổng hợp bằng Web Audio (audio-fx),
// mặc định Tắt + âm lượng 15% để không át giọng đọc.
const ambientState = { kind: 'off', volume: 0.15 };

function syncAmbientUI() {
  const sel = document.getElementById('v-ambient');
  if (sel) sel.value = ambientState.kind;
  const vol = document.getElementById('v-ambient-vol');
  if (vol) {
    vol.value = String(Math.round(ambientState.volume * 100));
    vol.disabled = ambientState.kind === 'off';
  }
}

function applyAmbient() {
  if (ambientState.kind === 'off') stopAmbient();
  else startAmbient(ambientState.kind, ambientState.volume);
}

function stopAmbientSound() {
  ambientState.kind = 'off';
  stopAmbient();
  syncAmbientUI();
}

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
  try { localStorage.setItem(MODE_VINYL_KEY, 'vinyl'); } catch (e) { console.warn('[read] Lưu chế độ nghe lỗi:', e); }
  document.getElementById('vinyl-mode')?.classList.remove('hidden');
  document.body.classList.add('overflow-hidden');
  try {
    setPlayerMeta();
    syncPlayerUI();
    updateModeButtons();
  } catch (e) {
    // Lỗi phụ khi khôi phục Đĩa Than: gỡ overlay ngay, không được che trang đọc (#116).
    console.warn('[read] Vào chế độ Đĩa Than lỗi, quay lại đọc thường:', e);
    document.getElementById('vinyl-mode')?.classList.add('hidden');
    document.body.classList.remove('overflow-hidden');
    state.mode = 'read';
  }
}

function exitVinyl() {
  stopAmbientSound(); // (#129) rời chế độ Đĩa Than -> tắt âm nền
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
      active ? 'bg-[#b85c48] text-white shadow-sm' : 'opacity-70 tvc-paper-hover'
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
        stopAmbientSound(); // (#129) hết giờ: tắt cả âm nền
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
  // (#129) Âm nền trong Đĩa Than: chọn loại + thanh trượt âm lượng
  document.getElementById('v-ambient')?.addEventListener('change', (e) => {
    ambientState.kind = e.target.value;
    applyAmbient();
    syncAmbientUI();
  });
  document.getElementById('v-ambient-vol')?.addEventListener('input', (e) => {
    ambientState.volume = Math.min(100, Math.max(0, Number(e.target.value) || 0)) / 100;
    if (ambientState.kind !== 'off') setAmbientVolume(ambientState.volume);
  });
  syncAmbientUI();
}

// Rời trang (chuyển chương/đóng tab) -> dừng hẳn giọng đọc
window.addEventListener('pagehide', () => {
  stopAmbientSound(); // (#129)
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
      <div id="mode-toggle" class="tvc-paper-line flex items-center gap-1 rounded-full border p-1">
        <button type="button" data-mode="read" class="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition"
                title="Đọc truyện với mini-player ở đáy màn hình">${svgIcon('book', 'h-3.5 w-3.5')} Đọc & Nghe</button>
        <button type="button" data-mode="vinyl" class="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition"
                title="Nghe chuyên sâu — đĩa than toàn màn hình">${svgIcon('disc', 'h-3.5 w-3.5')} Đĩa Than</button>
      </div>
      <div class="flex items-center gap-2">
        <select id="chapter-select" class="tvc-paper-line max-w-[8rem] rounded-lg border bg-transparent px-2 py-1.5 text-sm sm:max-w-[12rem]">
          ${options || '<option>—</option>'}
        </select>
        <div class="relative">
          <button id="aa-button" type="button"
                  class="tvc-paper-line tvc-paper-hover rounded-lg border px-2.5 py-1.5 text-sm font-semibold"
                  title="Cài đặt hiển thị">Aa</button>
          <div id="aa-panel" class="tvc-aa-panel hidden absolute right-0 z-40 mt-2 w-60 rounded-xl border p-4 shadow-2xl">
            <p class="tvc-aa-label mb-2 text-[11px] font-semibold uppercase tracking-wide">Nền đọc</p>
            <div id="theme-buttons" class="flex items-center gap-1">
              ${Object.entries(THEMES).map(([key, t]) => `
                <button type="button" data-theme="${key}" class="rounded-md px-2.5 py-1 text-xs font-medium">${t.label}</button>
              `).join('')}
            </div>
            <p class="tvc-aa-label mb-2 mt-4 text-[11px] font-semibold uppercase tracking-wide">Cỡ chữ</p>
            <div class="tvc-aa-fontbox flex items-center gap-1 rounded-lg border p-1">
              <button type="button" id="font-dec" class="tvc-aa-btn rounded-md px-2.5 py-1 text-xs font-medium" title="Giảm cỡ chữ">A−</button>
              <span id="font-size-label" class="px-1 text-xs opacity-70">${state.fontSize}px</span>
              <button type="button" id="font-inc" class="tvc-aa-btn rounded-md px-2.5 py-1 text-xs font-medium" title="Tăng cỡ chữ">A+</button>
            </div>
          </div>
        </div>
      </div>
    </div>
    <p class="tvc-paper-line mt-3 flex items-center gap-1.5 border-t pt-3 text-xs opacity-60">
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
// #128: nút Tự chạy (2000ms/tin, tự tắt khi chạm tay/hết chương/đổi chương)
// + bong bóng 3 chấm "đang nhập..." ~500ms trước lời thoại nhân vật.
// ============================================================

const CHAT_AUTO_INTERVAL_MS = 2000; // (#128) nhịp Tự chạy: tự tiến 1 tin / 2000ms
const CHAT_TYPING_MS = 500;         // (#128) bong bóng 3 chấm hiện ~500ms trước lời thoại

const chat = {
  active: false,
  characters: new Map(), // character_id -> { name, side, color }
  messages: [],
  shown: 0,
  auto: false,       // (#128) Tự chạy đang bật?
  autoTimer: null,   // (#128) interval nhịp tự chạy
  typingIndex: -1,   // (#128) chỉ số tin đang hiện bong bóng 3 chấm (-1: không)
  typingTimer: null, // (#128) timeout chờ bung lời thoại thật sau 3 chấm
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
  return `<span class="relative flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full text-xs font-bold text-white shadow-sm" style="background:${color}">${initial}<img src="${escapeHtml(ch.avatar_url)}" alt="${escapeHtml(name)}" loading="lazy" decoding="async" class="absolute inset-0 h-full w-full object-cover" onerror="this.remove()" /></span>`;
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

// Bong bóng 3 chấm "đang nhập..." (#128): cùng bố cục bong bóng thật của
// nhân vật sắp thoại (avatar + tên + nền màu, đúng bên Trái/Phải theo vai)
// nhưng ruột là 3 chấm nhấp nhô thay vì lời thoại. Chỉ dùng cho tin thoại;
// dẫn chuyện/hệ thống bỏ qua bước này, hiện thẳng tin thật như cũ.
function chatTypingHtml(m) {
  const ch = chat.characters.get(m.character_id);
  const name = ch?.name || 'Nhân vật';
  const avatarHtml = chatAvatarHtml(ch);
  const dotsHtml = '<span class="typing-dot"></span><span class="typing-dot"></span><span class="typing-dot"></span>';
  if (ch?.side === 'right') {
    return `<div class="chat-bubble flex items-start justify-end gap-2 py-1" aria-hidden="true">
      <div class="flex min-w-0 max-w-[80%] flex-col items-end">
        <span class="max-w-full truncate text-[11px] font-semibold text-stone-400">${escapeHtml(name)}</span>
        <div class="mt-1 flex max-w-full items-center gap-1 rounded-2xl rounded-br-md px-3.5 py-3 text-white shadow-sm" style="background:${escapeHtml(ch.color || '#b85c48')}">${dotsHtml}</div>
      </div>
      ${avatarHtml}
    </div>`;
  }
  return `<div class="chat-bubble flex items-start gap-2 py-1" aria-hidden="true">
    ${avatarHtml}
    <div class="flex min-w-0 max-w-[80%] flex-col items-start">
      <span class="max-w-full truncate text-[11px] font-semibold text-stone-400">${escapeHtml(name)}</span>
      <div class="mt-1 flex max-w-full items-center gap-1 rounded-2xl rounded-bl-md bg-stone-100 px-3.5 py-3 text-stone-500 shadow-sm dark:bg-white/10 dark:text-stone-300">${dotsHtml}</div>
    </div>
  </div>`;
}

function renderChatWindow(scroll = true) {
  const progress = document.getElementById('chat-progress');
  if (progress) progress.textContent = chat.messages.length ? `${chat.shown}/${chat.messages.length}` : '';
  const list = document.getElementById('chat-list');
  if (!list) return;
  const typingHtml = chat.typingIndex >= 0 && chat.typingIndex === chat.shown && chat.messages[chat.typingIndex]
    ? chatTypingHtml(chat.messages[chat.typingIndex])
    : '';
  list.innerHTML = chat.messages.slice(0, chat.shown).map(chatBubbleHtml).join('') + typingHtml;
  updateAutoPlayButton();
  updateChatSfxButton(); // (#129) đồng bộ icon Âm hiệu mỗi lần render
  if (scroll) {
    requestAnimationFrame(() => {
      const scroller = document.scrollingElement || document.documentElement;
      scroller.scrollTop = scroller.scrollHeight;
    });
  }
}

// Tiến 1 tin trong truyện chat (#128). fromAuto=true khi nhịp Tự chạy gọi;
// bấm tay (chạm khung đọc, Space, ArrowDown) luôn tắt Tự chạy trước rồi
// mới tiến — chạm vào vùng đọc là chuyển hẳn sang bấm tay. Thoại nhân vật
// luôn qua bước bong bóng 3 chấm ~500ms (bấm tiếp trong lúc 3 chấm hiện
// thì bung luôn lời thoại thật); dẫn chuyện/hệ thống hiện thẳng.
function advanceChat(fromAuto = false) {
  if (!isChatStory() || chat.shown >= chat.messages.length) {
    stopAutoPlay();
    return;
  }
  if (!fromAuto) stopAutoPlay();
  if (chat.typingTimer) {
    clearTimeout(chat.typingTimer);
    chat.typingTimer = null;
    revealNextChatMessage();
    return;
  }
  const next = chat.messages[chat.shown];
  if (next?.type === 'dialogue') {
    chat.typingIndex = chat.shown;
    renderChatWindow(true);
    chat.typingTimer = setTimeout(() => {
      chat.typingTimer = null;
      revealNextChatMessage();
    }, CHAT_TYPING_MS);
    return;
  }
  revealNextChatMessage();
}

// Bung tin tiếp theo thành bong bóng thật, thay thế bong bóng 3 chấm (#128).
function revealNextChatMessage() {
  const revealed = chat.messages[chat.shown];
  chat.typingIndex = -1;
  chat.shown += 1;
  renderChatWindow(true);
  // (#129) Âm hiệu khi bong bóng xuất hiện: pop cho thoại nhân vật,
  // chime trầm ấm cho tin Hệ thống; dẫn chuyện im lặng như bước 3 chấm.
  if (chatSfxEnabled && revealed) {
    if (revealed.type === 'dialogue') playChatPop();
    else if (revealed.type === 'system') playChatChime();
  }
  if (chat.shown >= chat.messages.length) stopAutoPlay();
}

// (#129) Nút Âm hiệu trên thanh công cụ truyện chat: bật/tắt SFX, lưu lựa
// chọn vào localStorage (mặc định bật; chỉ phát sau tương tác người dùng
// nên không vướng chính sách autoplay của trình duyệt).
const CHAT_SFX_KEY = 'tvc_chat_sfx';
let chatSfxEnabled = true;
try { chatSfxEnabled = localStorage.getItem(CHAT_SFX_KEY) !== '0'; } catch { /* giữ mặc định bật */ }

function updateChatSfxButton() {
  const btn = document.getElementById('btn-chat-sfx');
  if (!btn) return;
  btn.setAttribute('aria-pressed', chatSfxEnabled ? 'true' : 'false');
  btn.innerHTML = `${svgIcon(chatSfxEnabled ? 'volume2' : 'volumeX', 'h-3.5 w-3.5')} Âm hiệu`;
}

function toggleChatSfx() {
  chatSfxEnabled = !chatSfxEnabled;
  try { localStorage.setItem(CHAT_SFX_KEY, chatSfxEnabled ? '1' : '0'); } catch { /* bỏ qua */ }
  updateChatSfxButton();
  if (chatSfxEnabled) playChatPop(); // nghe thử ngay khi bật
}

function clearChatTyping() {
  if (chat.typingTimer) {
    clearTimeout(chat.typingTimer);
    chat.typingTimer = null;
  }
  chat.typingIndex = -1;
}

// Tắt Tự chạy + dọn interval (#128). Không đụng bong bóng 3 chấm đang
// hiện dở — tin đó vẫn bung bình thường sau ~500ms (hoặc lần bấm tiếp).
function stopAutoPlay() {
  if (chat.autoTimer) {
    clearInterval(chat.autoTimer);
    chat.autoTimer = null;
  }
  chat.auto = false;
  updateAutoPlayButton();
}

function updateAutoPlayButton() {
  const btn = document.getElementById('btn-chat-auto');
  if (!btn) return;
  btn.disabled = !isChatStory() || chat.shown >= chat.messages.length;
  btn.setAttribute('aria-pressed', chat.auto ? 'true' : 'false');
  btn.innerHTML = chat.auto
    ? `${svgIcon('pause', 'h-3.5 w-3.5')} Tạm dừng`
    : `${svgIcon('play', 'h-3.5 w-3.5')} Tự chạy`;
}

function startAutoPlay() {
  if (!isChatStory() || chat.shown >= chat.messages.length || chat.auto) return;
  chat.auto = true;
  updateAutoPlayButton();
  advanceChat(true);
  if (chat.auto && chat.shown < chat.messages.length) {
    chat.autoTimer = setInterval(() => advanceChat(true), CHAT_AUTO_INTERVAL_MS);
  }
}

function toggleAutoPlay() {
  if (chat.auto) stopAutoPlay();
  else startAutoPlay();
}

function showAllChat() {
  if (!isChatStory()) return;
  stopAutoPlay(); // (#128) Hiện tất cả -> tắt Tự chạy + dọn 3 chấm
  clearChatTyping();
  chat.shown = chat.messages.length;
  renderChatWindow(true);
}

function resetChat() {
  if (!isChatStory()) return;
  stopAutoPlay(); // (#128) Đọc lại -> tắt Tự chạy + dọn 3 chấm
  clearChatTyping();
  chat.shown = Math.min(2, chat.messages.length);
  renderChatWindow(false);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// Tải dàn nhân vật của truyện chat (content JSON đã được parse ở renderChapter).
async function loadChatChapter(label) {
  // (#128) chương mới: dừng Tự chạy + bong bóng 3 chấm của chương trước
  stopAutoPlay();
  clearChatTyping();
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
  resetAiSummaryUI(); // hiện nút Tóm tắt nhanh + đóng thẻ cũ cho chương mới (#114)
  resetQuoteUI(); // đóng thẻ trích dẫn cho chương mới (#136)

  // Chuẩn bị nội dung cho trình nghe audio (tách câu + bọc span highlight)
  tts.sentences = [];
  tts.casting = []; // (#129) phân vai song song, reset mỗi chương
  tts.segIndex = 0;
  tts.state = 'idle';

  // Truyện chat (#72): thử nạp chế độ "Chạm để đọc tiếp"; thành công thì dừng,
  // câu đọc TTS chuyển JSON thành "Tên nhân vật: Lời thoại" (chatMessagesToText).
  if (state.story?.story_type === 'chat') {
    try {
      const handled = await loadChatChapter(label);
      if (handled) {
        buildChatTtsSentences(); // (#129) đọc phân vai nam/nữ/dẫn chuyện, bỏ tên nhân vật
        setPlayerMeta();
        syncPlayerUI();
        return;
      }
    } catch (e) {
      console.warn('[read] Lỗi nạp truyện chat, chuyển sang đọc thường:', e);
      chat.active = false;
    }
  }
  stopAutoPlay(); // (#128) rời truyện chat / nạp lỗi -> không còn nhịp tự chạy cũ
  clearChatTyping();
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
      tts.casting.push(...sentences.map(() => null)); // (#129) truyện thường: không phân vai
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

// ------------------------- Tương tác theo chương (#81) -------------------------
// Cụm pill Thả tim / Bình luận nằm trên thanh điều hướng chương (renderBottom
// đặt ngay dưới nút Nghe truyện với truyện chữ, hoặc ngay dưới khung thoại
// với truyện chat); khung bình luận riêng của chương nằm dưới thanh điều
// hướng. Chuyển chương luôn tải lại trang bằng readUrl() nên trạng thái xã
// hội reset theo chapterId; socialSeq chống kết quả tải muộn ghi đè.

const social = {
  user: null,
  profile: null,
  isAdmin: false,
  banned: false,
  likeCount: 0,
  liked: false,
  likeLoaded: false,
  likeBusy: false,
  comments: [],
  commentsLoaded: false,
  commentsLoading: false,
  commentsError: '',
  commentsOpen: false,
  commentBusy: false,
};

let socialSeq = 0;

// Hạng Top tác giả (#85) cho hào quang tên/khung viền bình luận chương.
let readTopAuthorRanks = new Map();

function getChapterActorName() {
  return social.profile?.display_name || social.user?.email?.split('@')[0] || 'Một độc giả';
}

function resetChapterSocialState() {
  social.user = null;
  social.profile = null;
  social.isAdmin = false;
  social.banned = false;
  social.likeCount = 0;
  social.liked = false;
  social.likeLoaded = false;
  social.likeBusy = false;
  social.comments = [];
  social.commentsLoaded = false;
  social.commentsLoading = false;
  social.commentsError = '';
  social.commentsOpen = false;
  social.commentBusy = false;
}

async function resolveReadStoryAuthorId() {
  const cached = state.story?.author_id;
  if (cached) return cached;
  try {
    const { story, error } = await fetchStoryById(storyId);
    if (error) {
      console.warn('[read] Không lấy lại được author_id cho thông báo chương:', error.message || error);
      return null;
    }
    if (story?.author_id) {
      if (state.story) state.story.author_id = story.author_id;
      return story.author_id;
    }
  } catch (e) {
    console.warn('[read] Lỗi lấy author_id cho thông báo chương:', e);
  }
  return null;
}

// Báo Chuông tác giả truyện khi có thả tim (chỉ chiều like) / bình luận
// chương từ độc giả khác. Helper trong api.js tự bỏ qua trường hợp
// tác giả tự tương tác; lỗi chỉ console.warn qua createNotification.
async function notifyChapterAuthor(kind, content = '') {
  if (!social.user) return;
  const authorId = await resolveReadStoryAuthorId();
  if (!authorId) return;
  const { error } = await notifyStoryAuthorAboutChapter({
    authorId,
    storyId,
    chapterId,
    actorId: social.user.id,
    actorName: getChapterActorName(),
    kind,
    chapterNumber: state.chapter?.chapter_number ?? null,
    chapterTitle: state.chapter?.title || '',
    storyTitle: state.story?.title || '',
    content,
  });
  if (error) console.warn('[read] Ghi thông báo chương tới tác giả thất bại:', error);
}

function renderSocialButtons() {
  const likeBtn = document.getElementById('btn-chapter-like');
  const commentBtn = document.getElementById('btn-chapter-comments');
  const basePill = 'inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm font-semibold shadow-sm transition disabled:cursor-not-allowed disabled:opacity-60';
  if (likeBtn) {
    likeBtn.className = `${basePill} ${social.liked
      ? 'border-[#b85c48] bg-[#b85c48] text-white hover:bg-[#a04f3d]'
      : 'border-stone-300 bg-white text-stone-700 hover:border-[#b85c48] hover:text-[#b85c48] dark:border-white/15 dark:bg-white/5 dark:text-stone-200 dark:hover:border-[#b85c48]/60'}`;
    likeBtn.disabled = social.likeBusy;
    likeBtn.setAttribute('aria-pressed', String(social.liked));
    likeBtn.innerHTML = `${svgIcon('heart', social.liked ? 'h-4 w-4 fill-current' : 'h-4 w-4')}<span>Thích chương · ${formatViews(social.likeCount)}</span>`;
  }
  if (commentBtn) {
    commentBtn.className = `${basePill} ${social.commentsOpen
      ? 'border-[#b85c48]/50 bg-[#b85c48]/10 text-[#b85c48] dark:text-[#d1745f]'
      : 'border-stone-300 bg-white text-stone-700 hover:border-[#b85c48] hover:text-[#b85c48] dark:border-white/15 dark:bg-white/5 dark:text-stone-200 dark:hover:border-[#b85c48]/60'}`;
    commentBtn.setAttribute('aria-expanded', String(social.commentsOpen));
    commentBtn.innerHTML = `${svgIcon('message-circle', 'h-4 w-4')}<span>Bình luận · ${formatViews(social.comments.length)}</span>`;
  }
  const headingCount = document.getElementById('chapter-comment-count');
  if (headingCount) headingCount.textContent = social.commentsLoaded ? `${social.comments.length} bình luận` : '';
}

// ------------------------- Linh Thạch: nhiệm vụ + Tặng (#88) -------------------------

function maybeClaimInteractQuest() {
  if (!social.user) return;
  claimDailyQuest('interact', `interact_${todayVN()}`, 10, 'Tương tác cộng đồng');
}

// Đọc chương: ở lại trang đọc ~15 giây mới tính 1 chương (chống lướt ảo),
// tối đa 3 chương/ngày — slot suy từ cờ localStorage kind 'read'.
function scheduleReadChapterQuest() {
  setTimeout(() => {
    if (!social.user) return;
    const done = Number(questFlagGet('read')) || 0;
    if (done >= 3) return;
    const slot = done + 1;
    claimDailyQuest('read', `read_ch_${todayVN()}_${slot}`, 5, `Đọc chương hôm nay (${slot}/3)`, {
      force: true,
      flagValue: String(slot),
    });
  }, 15000);
}

const giftState = { amount: 30, busy: false };

function setGiftError(message) {
  const el = document.getElementById('gift-error');
  if (!el) return;
  el.textContent = message;
  el.classList.toggle('hidden', !message);
}

function renderGiftPackages() {
  const wrap = document.getElementById('gift-packages');
  if (!wrap) return;
  wrap.innerHTML = GIFT_PACKAGES.map((p) => {
    const active = giftState.amount === p.amount;
    return `<button type="button" data-gift-amount="${p.amount}" aria-pressed="${active}"
      class="rounded-2xl border p-3 text-left transition ${active
        ? 'border-[#f59e0b] bg-[#f59e0b]/10 ring-2 ring-[#f59e0b]/40'
        : 'border-stone-200 hover:border-[#f59e0b]/60 dark:border-white/10'}">
      <span class="flex items-center gap-1.5 font-bold text-stone-900 dark:text-white">${svgIcon('gem', 'h-4 w-4 text-[#f59e0b]')} ${p.amount}</span>
      <span class="mt-0.5 block text-xs text-stone-500 dark:text-stone-400">${escapeHtml(p.label)}</span>
    </button>`;
  }).join('');
}

async function refreshGiftBalance() {
  const balEl = document.getElementById('gift-balance');
  if (!social.user) {
    if (balEl) balEl.textContent = '—';
    return null;
  }
  try {
    const { profile, error } = await fetchMyProfile(social.user.id);
    if (!error && profile) social.profile = profile;
  } catch (e) {
    console.warn('[read] Tải số dư Linh Thạch lỗi:', e);
  }
  const bal = Number(social.profile?.spirit_stones) || 0;
  if (balEl) balEl.textContent = bal.toLocaleString('vi-VN');
  return bal;
}

function openGiftModal() {
  const modal = document.getElementById('gift-modal');
  if (!modal) return;
  if (!social.user) {
    window.location.href = `login.html?next=${encodeURIComponent(readUrl(storyId, chapterId))}`;
    return;
  }
  const titleEl = document.getElementById('gift-story-title');
  if (titleEl) titleEl.textContent = state.story?.title ? `Ủng hộ tác giả truyện "${state.story.title}"` : '';
  setGiftError('');
  renderGiftPackages();
  refreshGiftBalance();
  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

function closeGiftModal() {
  const modal = document.getElementById('gift-modal');
  if (!modal) return;
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

async function submitGift() {
  if (giftState.busy) return;
  const balance = Number(social.profile?.spirit_stones) || 0;
  if (giftState.amount > balance) {
    setGiftError(`Số dư chưa đủ ${giftState.amount} Linh Thạch. Hãy hoàn thành nhiệm vụ hằng ngày để nhận thêm.`);
    return;
  }
  const message = document.getElementById('gift-message')?.value.trim() || '';
  const submitBtn = document.getElementById('gift-submit');
  giftState.busy = true;
  setGiftError('');
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Đang tặng…';
  }
  const { error } = await giftSpiritStones(storyId, giftState.amount, message);
  giftState.busy = false;
  if (submitBtn) {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Tặng ngay';
  }
  if (error) {
    setGiftError(error.message || 'Chưa tặng được Linh Thạch. Vui lòng thử lại.');
    return;
  }
  closeGiftModal();
  showToast(`Đã tặng ${giftState.amount} Linh Thạch cho tác giả!`);
  refreshGiftBalance();
}

// Nối modal tĩnh ở read.html một lần khi tải module (#88)
document.getElementById('gift-close')?.addEventListener('click', closeGiftModal);
document.getElementById('gift-cancel')?.addEventListener('click', closeGiftModal);
document.getElementById('gift-submit')?.addEventListener('click', submitGift);
document.getElementById('gift-packages')?.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-gift-amount]');
  if (!btn) return;
  giftState.amount = Number(btn.dataset.giftAmount) || 30;
  setGiftError('');
  renderGiftPackages();
});
document.getElementById('gift-modal')?.addEventListener('click', (e) => {
  if (e.target === e.currentTarget) closeGiftModal();
});

function renderChapterCommentComposer() {
  const wrap = document.getElementById('chapter-comment-composer');
  if (!wrap) return;

  if (social.banned) {
    wrap.innerHTML = `
      <div class="rounded-2xl border border-red-200 bg-red-50 p-4 dark:border-red-900/60 dark:bg-red-950/40">
        <p class="flex items-center gap-2 text-sm font-medium text-red-700 dark:text-red-400">
          ${svgIcon('lock', 'h-4 w-4 shrink-0')} Tài khoản của bạn đã bị khóa
        </p>
        <p class="mt-1 text-xs text-red-600/80 dark:text-red-400/80">
          Bạn không thể thả tim hay bình luận chương này. Vui lòng liên hệ Quản trị viên để được hỗ trợ.
        </p>
      </div>`;
    return;
  }

  if (!social.user) {
    wrap.innerHTML = `
      <p class="rounded-2xl border border-dashed border-stone-300 p-4 text-center text-sm text-stone-500 dark:border-white/15 dark:text-stone-400">
        <a href="login.html?next=${encodeURIComponent(readUrl(storyId, chapterId))}"
           class="font-semibold text-[#b85c48] hover:underline dark:text-[#d1745f]">Đăng nhập</a>
        để thả tim và tham gia bình luận chương này.
      </p>`;
    return;
  }

  const me = social.profile || {};
  const meIdentity = formatUserIdentity(me, social.user.email || '');
  const meIsAdmin = me.role === 'admin';
  const meTopRank = readTopAuthorRanks.get(social.user?.id) || null;
  const meBadges = identityBadgesHtml(me, meTopRank, { level: true });
  wrap.innerHTML = `
    <form id="chapter-comment-form" class="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#1c1c1c]">
      <a href="profile.html?id=${encodeURIComponent(social.user.id)}" title="Trang cá nhân của bạn" class="flex items-center gap-2">
        ${avatarHtml(me, social.user.email || '', { size: 'h-7 w-7', ringGold: meIsAdmin, topRank: meTopRank })}
        <span class="min-w-0 flex-1 truncate text-sm font-medium ${glowNameClass(me, meTopRank) || 'text-stone-700 dark:text-stone-200'}">${escapeHtml(meIdentity.name)}</span>
      </a>
      ${meBadges ? `<div class="mt-1.5 mb-2 flex flex-wrap items-center gap-1.5">${meBadges}</div>` : ''}
      <textarea id="chapter-comment-input" rows="3" maxlength="1000"
                placeholder="Cảm nhận của bạn về chương này..."
                class="w-full resize-y rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-800 transition placeholder:text-stone-400 focus:border-[#b85c48] focus:outline-none focus:ring-2 focus:ring-[#b85c48]/40 dark:border-white/10 dark:bg-white/5 dark:text-stone-100"></textarea>
      <div class="mt-2 flex items-center gap-3">
        <p id="chapter-comment-error" class="hidden text-sm text-red-600"></p>
        <button id="chapter-comment-submit" type="submit"
                class="ml-auto rounded-full bg-[#b85c48] px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[#a04f3d] disabled:cursor-not-allowed disabled:opacity-60">
          Gửi bình luận
        </button>
      </div>
    </form>`;
}

function renderChapterCommentList() {
  const list = document.getElementById('chapter-comment-list');
  if (!list) return;

  if (!social.commentsLoaded) {
    list.innerHTML = `
      <div class="space-y-3" aria-hidden="true">
        <div class="h-20 animate-pulse rounded-2xl bg-stone-200/70 dark:bg-white/5"></div>
        <div class="h-20 animate-pulse rounded-2xl bg-stone-200/70 dark:bg-white/5"></div>
      </div>`;
    return;
  }

  if (social.commentsError) {
    list.innerHTML = `
      <div class="rounded-2xl border border-dashed border-red-300 p-5 text-center dark:border-red-900/60">
        <p class="text-sm text-red-600 dark:text-red-400">${escapeHtml(social.commentsError)}</p>
        <button type="button" id="chapter-comments-retry"
                class="mt-3 inline-flex items-center gap-1.5 rounded-full border border-stone-300 px-3 py-1.5 text-xs font-semibold text-stone-600 transition hover:border-[#b85c48] hover:text-[#b85c48] dark:border-white/15 dark:text-stone-300">
          ${svgIcon('refresh', 'h-3.5 w-3.5')} Thử lại
        </button>
      </div>`;
    renderSocialButtons();
    return;
  }

  if (!social.comments.length) {
    list.innerHTML = `
      <p class="rounded-2xl border border-dashed border-stone-300 p-6 text-center text-sm text-stone-500 dark:border-white/15 dark:text-stone-400">
        Chưa có bình luận cho chương này. Hãy là người đầu tiên chia sẻ cảm nhận.
      </p>`;
    renderSocialButtons();
    return;
  }

  list.innerHTML = `<ul class="space-y-3">${social.comments.map((c) => {
    const prof = c.profile || null;
    const { name } = formatUserIdentity(prof, c.email || '');
    const isAdmin = prof?.role === 'admin';
    const tier = adminTierOf(prof);
    const topRank = readTopAuthorRanks.get(c.user_id) || null;
    const skinCls = commentSkinClass(prof); // Khung thẻ bình luận (#100) — theo #113 thắng khung đặc quyền khi đang trang bị
    const badges = identityBadgesHtml(prof, topRank, { level: true });
    const canDelete = social.user && (social.isAdmin || c.user_id === social.user.id);
    const cardCls = skinCls
      ? `rounded-2xl p-4 shadow-sm ${skinCls}`
      : tier === 'owner'
        ? 'rounded-2xl border border-amber-400 bg-amber-50 p-4 shadow-[0_0_16px_rgba(245,158,11,0.38),inset_0_0_0_1px_rgba(184,92,72,0.65)] dark:border-amber-400/60 dark:bg-amber-950/30'
        : tier === 'vice_admin'
          ? 'rounded-2xl border border-sky-400/75 bg-sky-50 p-4 shadow-[0_0_12px_rgba(56,189,248,0.25)] dark:border-sky-400/50 dark:bg-sky-950/20'
          : topRank
            ? `rounded-2xl border bg-white p-4 dark:border-white/10 dark:bg-[#1c1c1c] ${topAuthorStyle(topRank).card}`
            : 'rounded-2xl border border-stone-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#1c1c1c]';
    return `
      <li class="${cardCls}">${skinCls ? commentSkinOverlayHtml(prof) : ''}
        <div class="flex items-center gap-3">
          <a href="profile.html?id=${encodeURIComponent(c.user_id || '')}" title="Xem hồ sơ" class="shrink-0 rounded-full transition hover:opacity-85 focus:outline-none focus:ring-2 focus:ring-[#b85c48]/60">${avatarHtml(prof, c.email || '', { size: 'h-8 w-8', ringGold: isAdmin, topRank })}</a>
          <div class="min-w-0 flex-1 overflow-x-hidden">
            <p class="flex min-w-0 items-center gap-1.5 text-sm font-medium">
              <a href="profile.html?id=${encodeURIComponent(c.user_id || '')}" title="Xem hồ sơ" class="min-w-0 truncate transition hover:text-[#b85c48] hover:underline hover:decoration-[#b85c48] hover:underline-offset-2 dark:hover:text-[#d1745f] dark:hover:decoration-[#d1745f] ${glowNameClass(prof, topRank) || 'text-stone-700 dark:text-stone-200'}">${escapeHtml(name)}</a>
            </p>
            ${badges ? `<p class="mt-1 flex flex-wrap items-center gap-1.5">${badges}</p>` : ''}
            <p class="text-xs text-stone-400">${timeAgo(c.created_at)}</p>
          </div>
          ${canDelete
            ? `<button type="button" data-del-chapter-comment="${escapeHtml(c.id)}" aria-label="Xóa bình luận" title="Xóa bình luận"
                       class="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-red-600 transition hover:bg-red-50 dark:hover:bg-red-950">
                 ${svgIcon('trash', 'h-3.5 w-3.5')} Xóa
               </button>`
            : ''}
        </div>
        <p class="mt-2 whitespace-pre-line break-words text-sm leading-relaxed text-stone-700 dark:text-stone-200">${escapeHtml(c.content)}</p>
      </li>`;
  }).join('')}</ul>`;
  renderSocialButtons();
}

async function loadChapterCommentsOnly() {
  if (social.commentsLoading) return false;
  const seq = socialSeq;
  social.commentsLoading = true;
  renderChapterCommentList();
  try {
    const { comments, error } = await getChapterComments(chapterId);
    if (seq !== socialSeq) return false;
    if (error) {
      social.comments = [];
      social.commentsLoaded = true;
      social.commentsError = `Chưa tải được bình luận chương: ${error.message || error}`;
      renderChapterCommentList();
      return false;
    }
    social.comments = comments;
    social.commentsLoaded = true;
    social.commentsError = '';
    // Hạng Top tác giả (#85) cho hào quang tên + khung viền đặc quyền; promise
    // đã cache ở api.js, lỗi chỉ console.warn bên trong hàm.
    try { readTopAuthorRanks = await fetchTopAuthorRanks(); } catch { /* giữ map cũ */ }
    if (seq !== socialSeq) return false;
    // Chỉ vẽ lại khung soạn để cập nhật hào quang tên khi người dùng chưa
    // gõ dở (tránh làm mất chữ đang nhập trong lúc bình luận tải nền xong).
    const draftTa = document.getElementById('chapter-comment-input');
    if (!draftTa || !draftTa.value) renderChapterCommentComposer();
    renderChapterCommentList();
    return true;
  } catch (e) {
    console.warn('[read] Lỗi tải bình luận chương:', e);
    if (seq === socialSeq) {
      social.commentsLoaded = true;
      social.commentsError = 'Chưa tải được bình luận chương này.';
      renderChapterCommentList();
    }
    return false;
  } finally {
    social.commentsLoading = false;
  }
}

async function loadChapterSocial() {
  const seq = ++socialSeq;
  resetChapterSocialState();
  renderSocialButtons();
  renderChapterCommentComposer();
  renderChapterCommentList();

  try {
    social.user = await getCurrentUser();
  } catch (e) {
    console.warn('[read] Không lấy được phiên đăng nhập cho tương tác chương:', e);
    social.user = null;
  }
  if (seq !== socialSeq) return;

  if (social.user) {
    try {
      const { profile, error } = await fetchMyProfile(social.user.id);
      if (error) console.warn('[read] Không tải được hồ sơ cho tương tác chương:', error.message || error);
      else social.profile = profile;
    } catch (e) {
      console.warn('[read] Lỗi tải hồ sơ cho tương tác chương:', e);
    }
  }
  if (seq !== socialSeq) return;

  social.isAdmin = social.profile?.role === 'admin';
  social.banned = social.profile?.is_banned === true;
  renderChapterCommentComposer();
  renderChapterCommentList();
  renderSocialButtons();

  // Bình luận + lượt thích tải nền song song, không chặn hiển thị chương.
  const commentsPromise = loadChapterCommentsOnly();
  try {
    const stats = await getChapterLikeStats(chapterId, social.user?.id || null);
    if (seq !== socialSeq) return;
    if (stats.error) {
      console.warn('[read] Chưa tải được lượt thích chương:', stats.error.message || stats.error);
    } else {
      social.likeCount = stats.count;
      social.liked = stats.liked;
      social.likeLoaded = true;
      renderSocialButtons();
    }
  } catch (e) {
    console.warn('[read] Lỗi tải lượt thích chương:', e);
  }
  await commentsPromise;
}

function setChapterCommentsOpen(open) {
  social.commentsOpen = open;
  const section = document.getElementById('chapter-comments');
  section?.classList.toggle('hidden', !open);
  renderSocialButtons();
  if (open) {
    if (!social.commentsLoaded) loadChapterCommentsOnly();
    try { section?.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch { /* môi trường không hỗ trợ */ }
  }
}

function setChapterCommentError(message) {
  const el = document.getElementById('chapter-comment-error');
  if (!el) return;
  el.textContent = message;
  el.classList.toggle('hidden', !message);
}

async function handleChapterLikeClick() {
  if (social.likeBusy) return;
  if (!social.user) {
    showTtsHint('Đăng nhập để thả tim chương này.');
    return;
  }
  if (social.banned) {
    showTtsHint('Tài khoản bị khóa — không thể thả tim chương này.');
    return;
  }

  const wasLiked = social.liked;
  const previousCount = social.likeCount;

  // Optimistic UI: đổi trạng thái + số đếm ngay lập tức.
  social.liked = !wasLiked;
  social.likeCount = Math.max(0, previousCount + (wasLiked ? -1 : 1));
  social.likeBusy = true;
  renderSocialButtons();

  const { liked, error } = await toggleChapterLike(chapterId, social.user.id, wasLiked);
  if (error) {
    social.liked = wasLiked;
    social.likeCount = previousCount;
    social.likeBusy = false;
    renderSocialButtons();
    showTtsHint('Chưa thả tim được chương này. Vui lòng thử lại.');
    return;
  }

  social.liked = liked;
  social.likeBusy = false;

  // Đối soát lại số đếm từ server (giữ nguyên optimistic nếu lỗi đối soát).
  try {
    const stats = await getChapterLikeStats(chapterId, social.user.id);
    if (!stats.error) {
      social.likeCount = stats.count;
      social.liked = stats.liked;
      social.likeLoaded = true;
    }
  } catch (e) {
    console.warn('[read] Đối soát lượt thích chương lỗi:', e);
  }
  renderSocialButtons();

  // Chỉ báo Chuông tác giả khi bấm Thích (false -> true), không khi Bỏ thích.
  if (social.liked && !wasLiked) {
    await notifyChapterAuthor('like');
    maybeClaimInteractQuest(); // Linh Thạch tương tác trong ngày (#88)
  }
}

els.bottom?.addEventListener('click', async (e) => {
  if (e.target.closest('#btn-chapter-share')) {
    sharePageLink({
      title: document.title,
      url: `https://taivancac.pages.dev/read.html?story=${encodeURIComponent(storyId)}&chapter=${encodeURIComponent(chapterId)}`,
      copiedMessage: 'Đã sao chép liên kết chương — sẵn sàng dán lên Facebook hoặc Zalo!',
    });
    return;
  }
  if (e.target.closest('#btn-chapter-gift')) {
    openGiftModal();
    return;
  }
  if (e.target.closest('#btn-chapter-like')) {
    await handleChapterLikeClick();
    return;
  }

  const toggleBtn = e.target.closest('#btn-chapter-comments');
  if (toggleBtn) {
    setChapterCommentsOpen(!social.commentsOpen);
    return;
  }

  if (e.target.closest('#chapter-comments-retry')) {
    social.commentsLoaded = false;
    social.commentsError = '';
    await loadChapterCommentsOnly();
    return;
  }

  const delBtn = e.target.closest('button[data-del-chapter-comment]');
  if (delBtn) {
    if (!window.confirm('Xóa bình luận này?')) return;
    delBtn.disabled = true;
    const { error } = await deleteComment(delBtn.dataset.delChapterComment);
    if (error) {
      showTtsHint(`Lỗi xóa bình luận: ${error.message || error}`);
      delBtn.disabled = false;
      return;
    }
    social.comments = social.comments.filter((c) => String(c.id) !== String(delBtn.dataset.delChapterComment));
    renderChapterCommentList();
  }
});

els.bottom?.addEventListener('submit', async (e) => {
  const form = e.target.closest('#chapter-comment-form');
  if (!form) return;
  e.preventDefault();

  if (!social.user) {
    showTtsHint('Đăng nhập để bình luận chương này.');
    renderChapterCommentComposer();
    return;
  }
  if (social.banned) {
    setChapterCommentError('Tài khoản của bạn đã bị khóa — không thể bình luận.');
    return;
  }
  if (social.commentBusy) return;

  const input = document.getElementById('chapter-comment-input');
  const content = input?.value.trim() ?? '';
  if (!content) {
    setChapterCommentError('Bình luận không được để trống.');
    input?.focus();
    return;
  }
  setChapterCommentError('');

  const submitBtn = document.getElementById('chapter-comment-submit');
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Đang gửi…';
  }
  social.commentBusy = true;

  const { comment, error } = await addChapterComment({
    storyId,
    chapterId,
    userId: social.user.id,
    email: social.user.email || '',
    content,
  });
  social.commentBusy = false;
  if (submitBtn) {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Gửi bình luận';
  }
  if (error) {
    setChapterCommentError(`Lỗi gửi bình luận: ${error.message || error}`);
    return;
  }
  maybeClaimInteractQuest(); // Linh Thạch tương tác trong ngày (#88)

  if (input) input.value = '';
  if (comment) {
    social.comments.unshift({
      ...comment,
      story_id: storyId,
      chapter_id: chapterId,
      profile: comment.profile || social.profile || null,
    });
    social.commentsLoaded = true;
    social.commentsError = '';
    renderChapterCommentList();
  }

  // Báo Chuông tác giả truyện (bỏ qua khi tác giả tự bình luận chương mình).
  await notifyChapterAuthor('comment', content);

  if (!comment) await loadChapterCommentsOnly();
});

function renderBottom() {
  const prev = state.chapters[state.index - 1];
  const next = state.chapters[state.index + 1];
  const isChatType = state.story?.story_type === 'chat';

  const navLink = (c, text) => c
    ? `<a href="${readUrl(storyId, c.id)}" class="text-sm font-medium text-[#b85c48] hover:underline">${text}</a>`
    : `<span class="text-sm opacity-40">${text}</span>`;

  const listenButton = `
    <button id="btn-listen" type="button"
            class="flex w-full items-center justify-center gap-2 rounded-full bg-[#b85c48] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#a04f3d]">
      ${svgIcon('headphones', 'h-4 w-4')} Nghe truyện
    </button>`;
  // Truyện chữ: cụm tương tác nằm ngay dưới nút Nghe truyện. Truyện chat:
  // cụm tương tác nằm ngay dưới khung thoại cuối chương (nút Nghe truyện
  // thu gọn đặt sau cụm pill, vẫn ngay trên thanh điều hướng).
  const textListenBlock = isChatType ? '' : `
    ${listenButton}
    <p class="mt-2 text-center text-xs opacity-50">Bấm vào bất kỳ câu nào trong bài để nghe ngay từ câu đó · phím ← → chuyển chương nhanh</p>`;
  const chatListenBlock = isChatType ? `
    <button id="btn-listen" type="button"
            class="mt-3 flex w-full items-center justify-center gap-2 rounded-full border border-stone-300 bg-white px-4 py-2.5 text-sm font-semibold text-stone-700 shadow-sm transition hover:border-[#b85c48] hover:text-[#b85c48] dark:border-white/15 dark:bg-white/5 dark:text-stone-200">
      ${svgIcon('headphones', 'h-4 w-4')} Nghe truyện
    </button>` : '';

  els.bottom.innerHTML = `
    ${textListenBlock}
    <div class="mt-5 flex flex-wrap items-center justify-center gap-2" aria-label="Tương tác với chương này">
      <button type="button" id="btn-chapter-like" aria-pressed="false"
              class="inline-flex items-center gap-1.5 rounded-full border border-stone-300 bg-white px-3.5 py-2 text-sm font-semibold text-stone-700 shadow-sm transition hover:border-[#b85c48] hover:text-[#b85c48] dark:border-white/15 dark:bg-white/5 dark:text-stone-200 dark:hover:border-[#b85c48]/60">
        ${svgIcon('heart', 'h-4 w-4')}<span>Thích chương · 0</span>
      </button>
      <button type="button" id="btn-chapter-comments" aria-expanded="false" aria-controls="chapter-comments"
              class="inline-flex items-center gap-1.5 rounded-full border border-stone-300 bg-white px-3.5 py-2 text-sm font-semibold text-stone-700 shadow-sm transition hover:border-[#b85c48] hover:text-[#b85c48] dark:border-white/15 dark:bg-white/5 dark:text-stone-200 dark:hover:border-[#b85c48]/60">
        ${svgIcon('message-circle', 'h-4 w-4')}<span>Bình luận · 0</span>
      </button>
      <button type="button" id="btn-chapter-share" aria-label="Chia sẻ chương này"
              class="inline-flex items-center gap-1.5 rounded-full border border-stone-300 bg-white px-3.5 py-2 text-sm font-semibold text-stone-700 shadow-sm transition hover:border-[#b85c48] hover:text-[#b85c48] dark:border-white/15 dark:bg-white/5 dark:text-stone-200 dark:hover:border-[#b85c48]/60">
        ${svgIcon('share', 'h-4 w-4')}<span>Chia sẻ</span>
      </button>
      <button type="button" id="btn-chapter-gift"
              class="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#f59e0b] to-[#d97706] px-3.5 py-2 text-sm font-semibold text-[#251300] shadow-sm transition hover:brightness-105">
        ${svgIcon('gem', 'h-4 w-4')}<span>Tặng Linh Thạch</span>
      </button>
    </div>
    ${chatListenBlock}
    <div class="mt-5 flex items-center justify-between gap-3 border-t border-stone-200 pt-5 dark:border-white/10">
      <div>${navLink(prev, '← Chương trước')}</div>
      <a href="${storyUrl(storyId)}" class="text-sm opacity-70 hover:opacity-100">Danh sách chương</a>
      <div>${navLink(next, 'Chương sau →')}</div>
    </div>
    <section id="chapter-comments" class="mt-6 hidden scroll-mt-24 border-t border-stone-200 pt-5 dark:border-white/10" aria-label="Bình luận chương">
      <div class="flex items-center gap-2">
        <span class="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#b85c48] text-white shadow-sm">${svgIcon('message-circle', 'h-4 w-4')}</span>
        <h2 class="text-base font-bold text-stone-900 dark:text-white">Bình luận chương</h2>
        <span id="chapter-comment-count" class="text-xs text-stone-400"></span>
      </div>
      <div id="chapter-comment-composer" class="mt-4"></div>
      <div id="chapter-comment-list" class="mt-4"></div>
    </section>
  `;
}

function renderMessage(message, isError = false) {
  if (els.top) els.top.innerHTML = '';
  if (els.bottom) els.bottom.innerHTML = '';
  if (!els.content) return;
  if (!isError) {
    els.content.innerHTML = `<p class="py-16 text-center opacity-60">${escapeHtml(message)}</p>`;
    return;
  }
  // Panel lỗi thân thiện (#116): không bao giờ để màn hình trắng/kẹt
  // "Đang tải..." — luôn có đường thoát (tải lại / về trang truyện).
  const backHref = storyId ? storyUrl(storyId) : 'index.html';
  const backLabel = storyId ? 'Quay về trang truyện' : 'Về trang chủ';
  els.content.innerHTML = `
    <div class="py-14 text-center">
      <span class="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#b85c48]/10 text-[#b85c48]">${svgIcon('alert', 'h-6 w-6')}</span>
      <p class="mt-4 text-base font-bold text-stone-800 dark:text-stone-100">Chưa tải được chương này</p>
      <p class="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-stone-500 dark:text-stone-400">${escapeHtml(message)}</p>
      <div class="mt-5 flex flex-wrap items-center justify-center gap-2">
        <button type="button" id="reader-retry-load" class="inline-flex items-center gap-1.5 rounded-full bg-[#b85c48] px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[#a04f3d]">${svgIcon('refresh', 'h-4 w-4')} Thử tải lại</button>
        <a href="${backHref}" class="inline-flex items-center gap-1.5 rounded-full border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 transition hover:bg-stone-100 dark:border-white/15 dark:text-stone-200 dark:hover:bg-white/5">${svgIcon('book', 'h-4 w-4')} ${backLabel}</a>
      </div>
    </div>`;
  document.getElementById('reader-retry-load')?.addEventListener('click', () => window.location.reload());
}

// ============================================================
// AI TÓM TẮT NHANH (#114) — gọi Pages Function /api/ai-assistant
// mode 'summarize'. Kết quả cache theo chapterId trong
// sessionStorage: mở lại cùng chương trong phiên đọc thì hiện ngay
// mà không tốn lượt gọi API. Mọi lỗi đều êm (console.warn + thông
// báo inline), không chặn luồng đọc.
// ============================================================

const AI_SUMMARY_FRIENDLY_ERROR = 'Trợ lý AI đang tạm nghỉ hoặc chưa cấu hình khóa API, vui lòng thử lại sau.';
const AI_SUMMARY_TIMEOUT_MS = 20000;
const AI_SUMMARY_CACHE_PREFIX = 'tvc_ai_summary_';
let aiSummaryBusy = false;

function initAiSummaryUI() {
  if (aiSummaryBtnIcon) aiSummaryBtnIcon.innerHTML = svgIcon('sparkles', 'h-3.5 w-3.5');
  const cardIcon = document.getElementById('ai-summary-card-icon');
  if (cardIcon) cardIcon.innerHTML = svgIcon('sparkles', 'h-4 w-4');
  const closeIcon = document.getElementById('ai-summary-close-icon');
  if (closeIcon) closeIcon.innerHTML = svgIcon('close', 'h-4 w-4');
  aiSummaryBtn?.addEventListener('click', onAiSummaryClick);
  aiSummaryClose?.addEventListener('click', () => aiSummaryCard?.classList.add('hidden'));
}

function resetAiSummaryUI() {
  aiSummaryBusy = false;
  aiSummaryWrap?.classList.remove('hidden');
  aiSummaryCard?.classList.add('hidden');
  if (aiSummaryList) aiSummaryList.innerHTML = '';
  if (aiSummaryError) { aiSummaryError.classList.add('hidden'); aiSummaryError.textContent = ''; }
  if (aiSummaryNote) { aiSummaryNote.classList.add('hidden'); aiSummaryNote.textContent = ''; }
  if (aiSummaryBtn) aiSummaryBtn.disabled = false;
  if (aiSummaryBtnLabel) aiSummaryBtnLabel.textContent = 'Tóm tắt nhanh bằng AI';
  if (aiSummaryBtnIcon) aiSummaryBtnIcon.innerHTML = svgIcon('sparkles', 'h-3.5 w-3.5');
}

function aiSummaryCacheGet() {
  try { return sessionStorage.getItem(`${AI_SUMMARY_CACHE_PREFIX}${chapterId}`) || ''; }
  catch (e) { console.warn('[read] Đọc cache tóm tắt AI lỗi:', e); return ''; }
}

function aiSummaryCacheSet(text) {
  try { sessionStorage.setItem(`${AI_SUMMARY_CACHE_PREFIX}${chapterId}`, text); }
  catch (e) { console.warn('[read] Lưu cache tóm tắt AI lỗi:', e); }
}

function aiChapterPlainText() {
  if (isChatStory()) return chatMessagesToText(chat.messages, chat.characters);
  const fromTts = (tts.sentences || []).join('\n');
  if (fromTts.trim()) return fromTts;
  return String(state.chapter?.content || '')
    .replace(/\*\*|__/g, '')
    .replace(/^\s*>\s?/gm, '');
}

function renderAiSummaryText(text) {
  if (!aiSummaryList) return;
  let items = String(text || '')
    .split('\n')
    .map((line) => line.replace(/^\s*[-•*]\s*/, '').trim())
    .filter(Boolean);
  if (items.length === 1 && items[0].length > 220) {
    items = items[0].split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean).slice(0, 4);
  }
  if (!items.length) items = ['Chưa lấy được tóm tắt cho chương này.'];
  aiSummaryList.innerHTML = items.slice(0, 6).map((item) => `<li>${escapeHtml(item)}</li>`).join('');
}

function showAiSummaryError(msg) {
  if (!aiSummaryError) return;
  aiSummaryError.textContent = msg || '';
  aiSummaryError.classList.toggle('hidden', !msg);
}

async function callAiSummarize(text) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_SUMMARY_TIMEOUT_MS);
  try {
    const res = await fetch('/api/ai-assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'summarize', text }),
      signal: controller.signal,
    });
    let data = null;
    try { data = await res.json(); } catch { /* môi trường chưa bật Pages Functions */ }
    if (!res.ok || !data?.ok || !String(data.text || '').trim()) {
      throw new Error(String(data?.error || AI_SUMMARY_FRIENDLY_ERROR));
    }
    return String(data.text).trim();
  } finally {
    clearTimeout(timer);
  }
}

async function onAiSummaryClick() {
  if (aiSummaryBusy) return;
  // Đang mở thẻ tóm tắt -> bấm nút lần nữa để thu gọn.
  if (aiSummaryCard && !aiSummaryCard.classList.contains('hidden')) {
    aiSummaryCard.classList.add('hidden');
    return;
  }
  const cached = aiSummaryCacheGet();
  if (cached) {
    renderAiSummaryText(cached);
    showAiSummaryError('');
    aiSummaryCard?.classList.remove('hidden');
    if (aiSummaryNote) {
      aiSummaryNote.textContent = 'Đã lưu trong phiên đọc này — mở lại không tốn lượt AI.';
      aiSummaryNote.classList.remove('hidden');
    }
    return;
  }
  const text = aiChapterPlainText();
  if (text.trim().length < 80) {
    if (aiSummaryList) aiSummaryList.innerHTML = '';
    showAiSummaryError('Chương này còn quá ngắn để tóm tắt.');
    aiSummaryCard?.classList.remove('hidden');
    return;
  }

  aiSummaryBusy = true;
  if (aiSummaryBtn) aiSummaryBtn.disabled = true;
  if (aiSummaryBtnLabel) aiSummaryBtnLabel.textContent = 'Đang tóm tắt…';
  if (aiSummaryBtnIcon) aiSummaryBtnIcon.innerHTML = svgIcon('refresh', 'h-3.5 w-3.5 animate-spin');
  showAiSummaryError('');
  try {
    const summary = await callAiSummarize(text.slice(0, 18000)); // muc tran phia server (#117)
    aiSummaryCacheSet(summary);
    renderAiSummaryText(summary);
    aiSummaryCard?.classList.remove('hidden');
  } catch (e) {
    console.warn('[read] AI tóm tắt nhanh lỗi:', e);
    if (aiSummaryList) aiSummaryList.innerHTML = '';
    showAiSummaryError(e?.name === 'AbortError' ? AI_SUMMARY_FRIENDLY_ERROR : String(e?.message || AI_SUMMARY_FRIENDLY_ERROR));
    aiSummaryCard?.classList.remove('hidden');
  } finally {
    aiSummaryBusy = false;
    if (aiSummaryBtn) aiSummaryBtn.disabled = false;
    if (aiSummaryBtnLabel) aiSummaryBtnLabel.textContent = 'Tóm tắt nhanh bằng AI';
    if (aiSummaryBtnIcon) aiSummaryBtnIcon.innerHTML = svgIcon('sparkles', 'h-3.5 w-3.5');
  }
}

// ------------------------- Thẻ trích dẫn (#136) -------------------------
// Tạo Quote Card ngay trong trang đọc: chọn thủ công (bôi đen đoạn văn /
// bấm bong bóng thoại khi thẻ đang mở) hoặc nhờ AI gợi ý câu đắt
// (mode pick_quote của ai-assistant; API lỗi -> fallback chọn câu nổi bật
// phía client). Thẻ render bằng Canvas thuần, 3 giao diện Dark/Sáng/Ấm.

const QUOTE_CARD_W = 1080;
const QUOTE_CARD_H = 1350;
const QUOTE_MAX_LEN = 220;
const QUOTE_THEMES = {
  dark: { bg1: '#26201a', bg2: '#171310', fg: '#f5efe6', sub: '#b8a894', accent: '#d1745f', frame: 'rgba(209,116,95,0.40)' },
  light: { bg1: '#fffdf8', bg2: '#f3ecdd', fg: '#292524', sub: '#78716c', accent: '#b85c48', frame: 'rgba(184,92,72,0.28)' },
  warm: { bg1: '#f8ecd2', bg2: '#ecd9a8', fg: '#4a2c14', sub: '#8a6a3b', accent: '#b45309', frame: 'rgba(146,64,14,0.45)' },
};
let quoteBusy = false;
let quoteTheme = 'dark';
let quotePanelOpen = false;
let quoteStashSelection = '';

// Làm sạch câu trích dẫn để hiển thị: bỏ emoji (stripCardEmoji ở utils),
// bỏ ngoặc kép bao ngoài, gộp khoảng trắng và khóa ~220 ký tự tại biên
// câu/từ gần nhất. Không sửa dữ liệu gốc trong DB.
function cleanQuoteText(raw, max = QUOTE_MAX_LEN) {
  let t = stripCardEmoji(String(raw ?? ''))
    .replace(/^[“"‘']+/, '')
    .replace(/[”"’']+$/, '')
    .trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const lastStop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '), cut.lastIndexOf('… '));
  if (lastStop >= 60) return cut.slice(0, lastStop + 1).trim();
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace >= 60 ? cut.slice(0, lastSpace) : cut).trim();
}

function setQuoteNote(msg) {
  if (!quoteNoteEl) return;
  quoteNoteEl.textContent = msg || '';
  quoteNoteEl.classList.toggle('hidden', !msg);
}

function updateQuoteCount() {
  if (quoteCountEl) quoteCountEl.textContent = `${quoteTextEl?.value.length || 0}/${QUOTE_MAX_LEN}`;
}

function setQuoteText(text) {
  if (!quoteTextEl) return;
  quoteTextEl.value = cleanQuoteText(text);
  updateQuoteCount();
  renderQuoteCanvas();
}

function setQuoteSpeaker(name, show) {
  if (quoteSpeakerEl && name) quoteSpeakerEl.value = stripCardEmoji(name).slice(0, 60);
  if (quoteShowNameEl && show) quoteShowNameEl.checked = true;
}

// Đoạn văn độc giả đang bôi đen trong khung đọc (nếu có)
function selectionInReader() {
  try {
    const sel = window.getSelection?.();
    if (!sel || sel.isCollapsed) return '';
    const node = sel.anchorNode;
    const el = node?.nodeType === 1 ? node : node?.parentElement;
    if (!el || !els.content.contains(el)) return '';
    return cleanQuoteText(sel.toString());
  } catch { return ''; }
}

// Lấy lời thoại + tên nhân vật từ một bong bóng chat (khi thẻ đang mở,
// click bong bóng được chặn riêng trong initQuoteUI để không phá cơ chế
// "chạm để đọc tiếp" của truyện chat).
function extractBubbleQuote(bubble) {
  const nameEl = bubble.querySelector('.font-semibold');
  const speaker = stripCardEmoji(nameEl?.textContent || '');
  const box = bubble.querySelector('[class*="rounded-2xl"]');
  let text = (box?.textContent || bubble.textContent || '').trim();
  if (speaker && text.startsWith(speaker)) text = text.slice(speaker.length).trim();
  return { text: cleanQuoteText(text), speaker };
}

function updateQuoteThemeButtons() {
  quoteThemeBtns?.forEach((btn) => {
    const on = btn.dataset.qtheme === quoteTheme;
    btn.className = `quote-theme-btn inline-flex min-h-11 items-center rounded-full border px-3 text-xs font-semibold transition ${on
      ? 'border-transparent bg-[#b85c48] text-white shadow-sm'
      : 'border-stone-300 text-stone-600 hover:border-[#b85c48] hover:text-[#b85c48] dark:border-white/15 dark:text-stone-300'}`;
  });
}

function openQuotePanel() {
  quotePanelOpen = true;
  quotePanel?.classList.remove('hidden');
  const sel = quoteStashSelection || selectionInReader();
  quoteStashSelection = '';
  if (sel) setQuoteText(sel);
  if (isChatStory()) {
    quoteSpeakerRow?.classList.remove('hidden');
    quoteSpeakerRow?.classList.add('flex');
  }
  updateQuoteCount();
  renderQuoteCanvas();
}

function closeQuotePanel() {
  quotePanelOpen = false;
  quotePanel?.classList.add('hidden');
}

// Dựng thẻ trích dẫn trên Canvas (1080x1350, không thư viện ngoài)
function renderQuoteCanvas() {
  const canvas = quoteCanvasEl;
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const th = QUOTE_THEMES[quoteTheme] || QUOTE_THEMES.dark;
  const W = QUOTE_CARD_W, H = QUOTE_CARD_H;

  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, th.bg1);
  grad.addColorStop(1, th.bg2);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Khung viền đôi cổ điển
  ctx.strokeStyle = th.frame;
  ctx.lineWidth = 3;
  ctx.strokeRect(36, 36, W - 72, H - 72);
  ctx.lineWidth = 1;
  ctx.strokeRect(52, 52, W - 104, H - 104);

  const quote = cleanQuoteText(quoteTextEl?.value || '') || 'Hãy nhập hoặc chọn một câu trích dẫn…';
  const speakerOn = !!quoteShowNameEl?.checked;
  const speaker = stripCardEmoji(quoteSpeakerEl?.value || '');
  const showSpeaker = speakerOn && !!speaker;

  // Dấu mở trích dẫn khổ lớn
  ctx.fillStyle = th.accent;
  ctx.textAlign = 'left';
  ctx.font = '150px Georgia, "Times New Roman", serif';
  ctx.fillText('“', 96, 250);

  const x = 110;
  const maxW = W - 220;
  const startY = 330;
  const bottomReserve = 340 + (showSpeaker ? 84 : 0);
  const availH = H - bottomReserve - startY;
  let fontSize = 50;
  let lines = [];
  for (const size of [50, 46, 42, 38, 34, 30]) {
    fontSize = size;
    ctx.font = `${size}px Georgia, "Times New Roman", serif`;
    lines = wrapCanvasLines(ctx, quote, maxW);
    if (lines.length * size * 1.45 <= availH) break;
  }
  ctx.fillStyle = th.fg;
  const lineH = fontSize * 1.45;
  let y = startY;
  for (const line of lines) {
    ctx.fillText(line, x, y);
    y += lineH;
  }

  if (showSpeaker) {
    ctx.font = '600 36px Georgia, "Times New Roman", serif';
    ctx.fillStyle = th.accent;
    ctx.fillText(`— ${speaker}`, x, y + 8);
  }

  // Khối meta dưới đáy: đường kẻ + tên truyện + chương/bút danh + thương hiệu
  ctx.strokeStyle = th.frame;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x, H - 318);
  ctx.lineTo(W - x, H - 318);
  ctx.stroke();

  const fitLine = (text) => {
    let t = String(text || '');
    while (t.length > 8 && ctx.measureText(t).width > maxW) t = t.slice(0, -2).trimEnd();
    return t.length && ctx.measureText(t).width > maxW ? '…' : t;
  };

  const storyTitle = stripCardEmoji(state.story?.title || 'Tài Văn Các');
  ctx.font = '700 42px Georgia, "Times New Roman", serif';
  ctx.fillStyle = th.fg;
  ctx.fillText(fitLine(storyTitle), x, H - 244);

  const chapNo = state.chapter?.chapter_number;
  const author = stripCardEmoji(state.story?.author_name || '');
  const metaParts = [];
  if (chapNo) metaParts.push(`Chương ${chapNo}`);
  if (author) metaParts.push(author);
  ctx.font = '32px Georgia, "Times New Roman", serif';
  ctx.fillStyle = th.sub;
  ctx.fillText(fitLine(metaParts.join(' · ')), x, H - 186);

  ctx.textAlign = 'center';
  ctx.font = '700 30px Georgia, "Times New Roman", serif';
  ctx.fillStyle = th.accent;
  ctx.fillText('TÀI VĂN CÁC', W / 2, H - 96);
  ctx.textAlign = 'left';
}

// Ngắt dòng theo chiều rộng đo được trên canvas (thuần text, kiểm thử được)
function wrapCanvasLines(ctx, text, maxWidth) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  const piecesOf = (w) => {
    if (ctx.measureText(w).width <= maxWidth) return [w];
    const parts = [];
    let chunk = '';
    for (const ch of w) {
      const test = chunk + ch;
      if (ctx.measureText(test).width > maxWidth && chunk) { parts.push(chunk); chunk = ch; }
      else chunk = test;
    }
    if (chunk) parts.push(chunk);
    return parts;
  };
  for (const w of words) {
    for (const piece of piecesOf(w)) {
      const test = cur ? `${cur} ${piece}` : piece;
      if (!cur || ctx.measureText(test).width <= maxWidth) cur = test;
      else { lines.push(cur); cur = piece; }
    }
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [''];
}

// Fallback phía client khi AI bận/chưa cấu hình: chấm điểm heuristic từng
// câu (thoại có ngoặc kép, dấu cảm/than, từ cảm xúc, độ dài đẹp) và chọn
// câu ấn tượng nhất; truyện chat bỏ tiền tố "Tên nhân vật:".
function pickFallbackQuote(text, isChat) {
  const candidates = [];
  for (const rawLine of String(text || '').split(/\n+/)) {
    let line = rawLine.trim();
    if (!line) continue;
    if (isChat) {
      const m = line.match(/^[^:]{1,40}:\s+(.+)$/);
      if (m) line = m[1].trim();
    }
    const sentences = line.split(/(?<=[.!?…])\s+/).map((s) => s.trim()).filter(Boolean);
    for (const s of (sentences.length ? sentences : [line])) candidates.push(s);
  }
  let best = '';
  let bestScore = -Infinity;
  for (const raw of candidates) {
    const cand = cleanQuoteText(raw);
    if (cand.length < 25 || cand.length > QUOTE_MAX_LEN) continue;
    let score = 0;
    if (/["“”«»]/.test(cand)) score += 30;
    if (/[!?]$/.test(cand)) score += 20;
    if (/(yêu|thương|nhớ|hận|hứa|đợi|chờ|mãi mãi|không bao giờ|sống|chết|khóc|đau|buồn)/i.test(cand)) score += 15;
    if (cand.length >= 60 && cand.length <= 150) score += 20;
    else if (cand.length >= 40) score += 8;
    if (/^\d/.test(cand)) score -= 10;
    if (score > bestScore) { bestScore = score; best = cand; }
  }
  if (best) return best;
  for (const rawLine of String(text || '').split(/\n+/)) {
    const line = cleanQuoteText(rawLine);
    if (line.length >= 15) return line;
  }
  return '';
}

// Gọi Trợ lý AI chọn câu đắt (mode pick_quote, #136) — cùng hợp đồng
// { mode, text } -> { ok, text } và timeout như Tóm tắt nhanh (#114).
async function callAiPickQuote(text) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_SUMMARY_TIMEOUT_MS);
  try {
    const res = await fetch('/api/ai-assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'pick_quote', text }),
      signal: controller.signal,
    });
    let data = null;
    try { data = await res.json(); } catch { /* môi trường chưa bật Pages Functions */ }
    if (!res.ok || !data?.ok || !String(data.text || '').trim()) {
      throw new Error(String(data?.error || AI_SUMMARY_FRIENDLY_ERROR));
    }
    return cleanQuoteText(data.text);
  } finally {
    clearTimeout(timer);
  }
}

async function onQuoteAiClick() {
  if (quoteBusy) return;
  const text = aiChapterPlainText();
  if (text.trim().length < 40) {
    setQuoteNote('Chương này còn quá ngắn để gợi ý câu trích dẫn.');
    return;
  }
  quoteBusy = true;
  if (quoteAiBtn) quoteAiBtn.disabled = true;
  if (quoteAiLabel) quoteAiLabel.textContent = 'Đang chọn câu đắt…';
  setQuoteNote('');
  try {
    const picked = await callAiPickQuote(text.slice(0, 12000)); // muc tran phia server (pick_quote: 12000)
    if (!picked) throw new Error('AI không trả câu trích dẫn nào.');
    setQuoteText(picked);
    setQuoteNote('AI đã chọn một câu nổi bật — bạn sửa lại tùy ý trước khi tải thẻ.');
  } catch (e) {
    console.warn('[read] AI gợi ý trích dẫn lỗi, dùng câu nổi bật phía client:', e);
    const fb = pickFallbackQuote(text, isChatStory());
    if (fb) {
      setQuoteText(fb);
      setQuoteNote('AI đang bận — đã tự chọn câu nổi bật trong chương này.');
    } else {
      setQuoteNote('Chưa chọn được câu trích dẫn — hãy bôi đen một đoạn rồi mở lại thẻ này.');
    }
  } finally {
    quoteBusy = false;
    if (quoteAiBtn) quoteAiBtn.disabled = false;
    if (quoteAiLabel) quoteAiLabel.textContent = 'Gợi ý câu đắt bằng AI';
  }
}

function downloadQuotePng() {
  if (!quoteCanvasEl) return;
  renderQuoteCanvas();
  quoteCanvasEl.toBlob((blob) => {
    if (!blob) { showToast('Chưa tạo được ảnh thẻ, thử lại sau.'); return; }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `trich-dan-${storyId}-chuong-${state.chapter?.chapter_number || 'x'}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    showToast('Đã tải thẻ trích dẫn PNG');
  }, 'image/png');
}

async function copyQuoteText() {
  const quote = cleanQuoteText(quoteTextEl?.value || '');
  if (!quote) { showToast('Chưa có nội dung trích dẫn để sao chép'); return; }
  const lines = [`“${quote}”`];
  const speaker = stripCardEmoji(quoteSpeakerEl?.value || '');
  if (isChatStory() && quoteShowNameEl?.checked && speaker) lines.push(`— ${speaker}`);
  const title = stripCardEmoji(state.story?.title || '');
  const chapNo = state.chapter?.chapter_number;
  if (title) lines.push(`— ${title}${chapNo ? ` · Chương ${chapNo}` : ''}`);
  lines.push('Tài Văn Các');
  const full = lines.join('\n');
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(full);
    } else {
      const ta = document.createElement('textarea');
      ta.value = full;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    showToast('Đã sao chép trích dẫn');
  } catch {
    showToast('Không sao chép được — hãy bôi đen đoạn trích rồi chép tay.');
  }
}

function initQuoteUI() {
  const setIcon = (id, name, cls) => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = svgIcon(name, cls);
  };
  setIcon('quote-btn-icon', 'quote', 'h-4 w-4');
  setIcon('quote-card-icon', 'image', 'h-4 w-4');
  setIcon('quote-close-icon', 'close', 'h-4 w-4');
  setIcon('quote-ai-icon', 'sparkles', 'h-4 w-4');
  setIcon('quote-download-icon', 'arrowDown', 'h-4 w-4');
  setIcon('quote-copy-icon', 'share', 'h-4 w-4');

  // Giữ lại đoạn bôi đen trước khi click nút làm mất vùng chọn
  quoteBtn?.addEventListener('mousedown', () => { quoteStashSelection = selectionInReader(); });
  quoteBtn?.addEventListener('click', () => { quotePanelOpen ? closeQuotePanel() : openQuotePanel(); });
  quoteCloseBtn?.addEventListener('click', closeQuotePanel);
  quoteAiBtn?.addEventListener('click', onQuoteAiClick);
  quoteDownloadBtn?.addEventListener('click', downloadQuotePng);
  quoteCopyBtn?.addEventListener('click', copyQuoteText);
  quoteTextEl?.addEventListener('input', () => { updateQuoteCount(); renderQuoteCanvas(); });
  quoteSpeakerEl?.addEventListener('input', () => renderQuoteCanvas());
  quoteShowNameEl?.addEventListener('change', () => renderQuoteCanvas());
  quoteThemeBtns?.forEach((btn) => btn.addEventListener('click', () => {
    quoteTheme = btn.dataset.qtheme || 'dark';
    updateQuoteThemeButtons();
    renderQuoteCanvas();
  }));

  // Chọn nhanh từ bong bóng thoại khi thẻ đang mở (#136): chặn capture để
  // không kích hoạt "chạm để đọc tiếp" của truyện chat trong lúc lấy câu.
  els.content?.addEventListener('click', (e) => {
    if (!quotePanelOpen) return;
    const bubble = e.target.closest('.chat-bubble');
    if (!bubble || bubble.getAttribute('aria-hidden') === 'true') return;
    e.stopPropagation();
    e.preventDefault();
    const { text, speaker } = extractBubbleQuote(bubble);
    if (text) {
      setQuoteText(text);
      if (speaker) setQuoteSpeaker(speaker, true);
      showToast('Đã lấy câu thoại vào thẻ trích dẫn');
    }
  }, true);

  updateQuoteThemeButtons();
}

function resetQuoteUI() {
  quoteBusy = false;
  quotePanelOpen = false;
  quoteStashSelection = '';
  quotePanel?.classList.add('hidden');
  if (quoteTextEl) quoteTextEl.value = '';
  if (quoteSpeakerEl) quoteSpeakerEl.value = '';
  if (quoteShowNameEl) quoteShowNameEl.checked = false;
  quoteSpeakerRow?.classList.add('hidden');
  quoteSpeakerRow?.classList.remove('flex');
  if (quoteAiBtn) quoteAiBtn.disabled = false;
  if (quoteAiLabel) quoteAiLabel.textContent = 'Gợi ý câu đắt bằng AI';
  setQuoteNote('');
  updateQuoteCount();
  quoteTheme = 'dark';
  updateQuoteThemeButtons();
  renderQuoteCanvas(); // vẽ nền trống sẵn (panel đang ẩn) cho lần mở đầu
}

// ------------------------- Khởi động -------------------------

// Chạy một bước khởi tạo mà không để lỗi của nó sập cả trang (#116):
// lỗi đồng bộ và bất đồng bộ đều chỉ console.warn rồi đi tiếp.
function safeStep(label, fn) {
  try {
    const result = fn();
    if (result && typeof result.catch === 'function') {
      result.catch((e) => console.warn(`[read] ${label} lỗi:`, e));
    }
    return result;
  } catch (e) {
    console.warn(`[read] ${label} lỗi:`, e);
    return undefined;
  }
}

// Timeout tổng cho cụm tải chương ở init (#116): api.js đã có timeout
// 8s từng truy vấn, lớp này chặn nốt trường hợp treo bất thường để
// giao diện kịp hiện panel lỗi thay vì kẹt "Đang tải..." vô tận.
function withLoadTimeout(promise, ms = 12000, label = 'Tải chương') {
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} quá lâu — mạng có thể đang chập chờn.`)), ms);
  });
  return Promise.race([Promise.resolve(promise), timeout]).finally(() => clearTimeout(timer));
}

async function init() {
  // Header/footer là thành phần phụ: bắn chạy nền, KHÔNG await — header
  // chậm/treo không bao giờ được chặn việc tải và hiển thị nội dung
  // chương (#116: nguyên nhân kẹt "Đang tải..." trên bản live).
  safeStep('Gắn header', () => mountHeader({ search: false }));
  safeStep('Gắn footer', mountFooter);

  // Khôi phục tùy chọn đọc (lỗi storage chỉ rơi về mặc định, không sập trang)
  try {
    const savedReaderTheme = localStorage.getItem(THEME_KEY);
    state.theme = THEMES[savedReaderTheme]
      ? savedReaderTheme
      : (document.documentElement.classList.contains('dark') ? 'dark' : 'light');
    state.fontSize = Number(localStorage.getItem(FONT_KEY)) || FONT_DEFAULT;
  } catch (e) {
    console.warn('[read] Khôi phục tùy chọn đọc lỗi, dùng mặc định:', e);
    state.theme = document.documentElement.classList.contains('dark') ? 'dark' : 'light';
    state.fontSize = FONT_DEFAULT;
  }
  safeStep('Áp dụng nền đọc', applyTheme);
  safeStep('Áp dụng cỡ chữ', applyFont);
  safeStep('Khởi tạo khối AI tóm tắt', initAiSummaryUI);
  safeStep('Khởi tạo thẻ trích dẫn', initQuoteUI); // (#136)

  if (!storyId || !chapterId) {
    renderMessage('Thiếu thông tin truyện hoặc chương. Hãy mở chương từ trang truyện để đọc tiếp.', true);
    return;
  }

  let loaded;
  try {
    loaded = await withLoadTimeout(Promise.all([
      fetchChapterById(chapterId),
      fetchChapterList(storyId),
      fetchStoryById(storyId),
    ]));
  } catch (e) {
    console.warn('[read] Tải chương quá lâu hoặc lỗi:', e);
    renderMessage('Tải chương mất quá nhiều thời gian — mạng có thể đang chập chờn. Vui lòng thử lại sau giây lát.', true);
    return;
  }
  const [{ chapter, error }, { chapters, error: listError }, { story, error: storyError }] = loaded;

  if (error) { renderMessage(`Lỗi tải chương: ${error.message || 'không xác định'}`, true); return; }
  if (!chapter || chapter.story_id !== storyId) {
    renderMessage('Không tìm thấy chương này trong truyện đã chọn.', true);
    return;
  }

  state.chapter = chapter;
  state.chapters = listError ? [] : chapters;
  state.story = storyError ? null : story;
  state.index = state.chapters.findIndex((c) => c.id === chapter.id);

  // SEO động: title/meta/OG theo truyện + chương vừa tải (ảnh bìa thật)
  safeStep('Cập nhật SEO động', () => {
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
      type: 'article',
    });
  });

  // Đếm lượt xem truyện + lượt đọc chương này (#74): tối đa 1 lần mỗi
  // chương trong mỗi phiên đọc (sessionStorage chặn spam F5); RPC fire &
  // forget. Cộng lạc quan +1 vào số hiển thị trên thanh đầu chương.
  safeStep('Đếm lượt xem chương', () => {
    const viewKey = `tvc_viewed_ch_${chapterId}`;
    if (state.story && !sessionStorage.getItem(viewKey)) {
      sessionStorage.setItem(viewKey, '1');
      state.chapter.views = (Number(state.chapter.views) || 0) + 1;
      incrementChapterViews(storyId, chapterId);
    }
  });

  // Lưu tiến độ đọc dở (Tủ sách: "Đọc tiếp Chương X")
  safeStep('Lưu tiến độ đọc', () => { if (state.story) saveProgress(state.story, chapter); });

  // Tự phát audio khi mở từ nút Nghe truyện / Nghe tiếp (?autoplay=1)
  if (params.get('autoplay') === '1') setTimeout(() => safeStep('Tự phát audio', () => ttsPlay()), 300);

  try {
    renderTop();
  } catch (e) {
    console.warn('[read] Render thanh đầu chương lỗi:', e);
    if (els.top) els.top.innerHTML = '';
  }
  try {
    await renderChapter();
  } catch (e) {
    console.warn('[read] Render nội dung chương lỗi:', e);
    renderMessage('Không hiển thị được nội dung chương này. Vui lòng thử tải lại.', true);
    return;
  }
  try {
    renderBottom();
  } catch (e) {
    console.warn('[read] Render điều hướng chương lỗi:', e);
  }
  // Tương tác theo chương (#81): tải nền phiên đăng nhập + hồ sơ, lượt
  // thích và bình luận của đúng chương này (không chặn hiển thị chương).
  safeStep('Tải tương tác chương', () => loadChapterSocial());
  safeStep('Nhiệm vụ đọc chương', scheduleReadChapterQuest);
  safeStep('Cập nhật tiến độ đọc', updateReadingProgress);
  safeStep('Gắn điều khiển trình nghe', bindPlayerControls);

  // Khôi phục chế độ nghe (vinyl) nếu lần trước đang mở
  safeStep('Khôi phục chế độ Đĩa Than', () => {
    try {
      if (localStorage.getItem(MODE_VINYL_KEY) === 'vinyl') enterVinyl();
    } catch (e) {
      console.warn('[read] Đọc chế độ nghe đã lưu lỗi:', e);
    }
  });
}

init().catch((e) => {
  console.warn('[read] Khởi tạo trang đọc lỗi:', e);
  safeStep('Hiện thông báo lỗi khởi tạo', () =>
    renderMessage('Không khởi tạo được trang đọc. Vui lòng thử tải lại sau giây lát.', true));
});
