// ============================================================
// assets/js/admin.js  —  logic trang quản lý (admin.html)
// Dùng chung cho:
//   - Admin:   Tab "Duyệt tác giả" + Tab "Quản lý truyện/chương"
//   - Tác giả (đã duyệt): chỉ Tab "Quản lý truyện/chương" (của mình)
// Quyền thật do RLS đảm nhiệm; phần này chỉ ẩn/hiện giao diện.
// ============================================================

import { getCurrentUser } from './auth.js';
import { mountHeader, mountFooter, subscribeOnlineUsers } from './layout.js';
import {
  fetchMyProfile,
  fetchMembers, approveAuthor, rejectAuthor, revokeAuthor, getAdminStats,
  fetchStoriesForAdmin, createStory, updateStory, deleteStory,
  fetchChapterList, fetchChapterById, createChapter, updateChapter, deleteChapter,
  fetchStoryCharacters, createStoryCharacter, deleteStoryCharacter, fetchAuthorStats, fetchAuthorAnalytics,
  uploadCharacterAvatar, deleteCharacterAvatarByUrl,
  fetchAllComments, deleteComment,
  uploadCover,
  fetchVisitLogs, fetchVisitStats, deleteOldVisitLogs, deleteAllVisitLogs,
  fetchSiteBanner, upsertSiteBanner,
  fetchAllStoriesForAdmin,
  banUser, unbanUser,
  createNotification, fetchStoryFollowerIds, notifyAdminUsers, broadcastNotification,
  fetchActiveEvent, upsertActiveEvent,
  fetchAllAdminMessages, replyAdminMessage, deleteAdminMessage,
  updateUserAdminTier, fetchTopAuthorRanks, fetchProfilesByIds,
  claimDailyQuest, adminGrantSpiritStones, dispatchStonesChanged,
} from './api.js';
import { escapeHtml, compressImage, formatBytes, validateCoverFile, formatViews, timeAgo, storyUrl, progressInfo, toProgressValue, svgIcon, normalizeUnicode, normalizeChapterText, splitDialogueParagraphs, renderContentHtml, parseChatContent, serializeChatContent, makeChatMessageId, getAuthorRank, adminTierOf, adminBadgeHtml, identityBadgesHtml, glowNameClass, todayVN, formatDate, authorSourceBadgeHtml, CURATED_TAG_GROUPS, CURATED_TAGS, normalizeStoryTags, canonicalStoryTag } from './utils.js';

const els = {
  loading: document.getElementById('admin-loading'),
  forbidden: document.getElementById('admin-forbidden'),
  app: document.getElementById('admin-app'),

  tabAuthors: document.getElementById('tab-authors'),
  tabStories: document.getElementById('tab-stories'),
  tabComments: document.getElementById('tab-comments'),
  tabVisits: document.getElementById('tab-visits'),
  tabAllStories: document.getElementById('tab-all-stories'),
  tabEvents: document.getElementById('tab-events'),
  tabMessages: document.getElementById('tab-messages'),
  messageCount: document.getElementById('message-count'),
  panelAuthors: document.getElementById('panel-authors'),
  panelStories: document.getElementById('panel-stories'),
  panelComments: document.getElementById('panel-comments'),
  panelVisits: document.getElementById('panel-visits'),
  panelAllStories: document.getElementById('panel-all-stories'),
  panelEvents: document.getElementById('panel-events'),
  panelMessages: document.getElementById('panel-messages'),
  adminMessagesList: document.getElementById('admin-messages-list'),
  authorCount: document.getElementById('author-count'),

  // Lịch sử truy cập (chỉ admin)
  visitStats: document.getElementById('visit-stats'),
  visitSearch: document.getElementById('visit-search'),
  visitFilter: document.getElementById('visit-filter'),
  btnCleanVisits: document.getElementById('btn-clean-visits'),
  btnDeleteAllVisits: document.getElementById('btn-delete-all-visits'),
  visitList: document.getElementById('visit-list'),

  // Tất cả truyện (chỉ admin)
  allStoriesList: document.getElementById('all-stories-list'),
  btnRefreshAllStories: document.getElementById('btn-refresh-all-stories'),

  // Thanh thông báo toàn trang (chỉ admin)
  bannerPanel: document.getElementById('banner-panel'),
  bannerContent: document.getElementById('banner-content'),
  bannerColor: document.getElementById('banner-color'),
  bannerToggle: document.getElementById('banner-toggle'),
  bannerToggleDot: document.getElementById('banner-toggle-dot'),
  btnSaveBanner: document.getElementById('btn-save-banner'),
  bannerSendBell: document.getElementById('banner-send-bell'),
  bannerStatus: document.getElementById('banner-status'),

  // KPI + Online (chỉ admin)
  adminStats: document.getElementById('admin-stats'),
  onlinePanel: document.getElementById('online-panel'),
  onlineCount: document.getElementById('online-count'),
  onlineList: document.getElementById('online-list'),

  // Ủy quyền & Thành viên + Bình luận mới nhất (chỉ admin)
  membersList: document.getElementById('members-list'),
  btnAdminDmNew: document.getElementById('btn-admin-dm-new'),
  btnAdminDmNewIcon: document.getElementById('btn-admin-dm-new-icon'),
  adminDmRecipientFixedWrap: document.getElementById('admin-dm-recipient-fixed-wrap'),
  adminDmRecipientFixed: document.getElementById('admin-dm-recipient-fixed'),
  adminDmRecipientPickerWrap: document.getElementById('admin-dm-recipient-picker-wrap'),
  adminDmSearch: document.getElementById('admin-dm-search'),
  adminDmMember: document.getElementById('admin-dm-member'),
  adminDmSubject: document.getElementById('admin-dm-subject'),
  adminDmBody: document.getElementById('admin-dm-body'),
  adminDmError: document.getElementById('admin-dm-error'),
  adminDmClose: document.getElementById('admin-dm-close'),
  adminDmCloseIcon: document.getElementById('admin-dm-close-icon'),
  adminDmIcon: document.getElementById('admin-dm-icon'),
  adminDmCancel: document.getElementById('admin-dm-cancel'),
  adminDmSend: document.getElementById('admin-dm-send'),
  adminDmSendIcon: document.getElementById('admin-dm-send-icon'),
  grantSelfBar: document.getElementById('grant-self-bar'),
  btnGrantSelfTest: document.getElementById('btn-grant-self-test'),
  grantSelfIcon: document.getElementById('grant-self-icon'),
  grantIcon: document.getElementById('grant-icon'),
  grantClose: document.getElementById('grant-close'),
  grantCloseIcon: document.getElementById('grant-close-icon'),
  grantRecipient: document.getElementById('grant-recipient'),
  grantBalanceLine: document.getElementById('grant-balance-line'),
  grantQuick: document.getElementById('grant-quick'),
  grantAmount: document.getElementById('grant-amount'),
  grantReason: document.getElementById('grant-reason'),
  grantError: document.getElementById('grant-error'),
  grantCancel: document.getElementById('grant-cancel'),
  grantSubmit: document.getElementById('grant-submit'),
  grantSubmitIcon: document.getElementById('grant-submit-icon'),
  latestComments: document.getElementById('latest-comments'),

  // Nhận diện vai trò + phạm vi danh sách truyện
  adminTitle: document.getElementById('admin-title'),
  roleBadge: document.getElementById('role-badge'),
  storyHeading: document.getElementById('story-heading'),
  storyScope: document.getElementById('story-scope'),

  // Phòng soạn thảo chương (fullscreen writer)
  chWordCount: document.getElementById('ch-word-count'),
  chReadTime: document.getElementById('ch-read-time'),
  chNormalize: document.getElementById('ch-normalize'),
  chSplitDialogue: document.getElementById('ch-split-dialogue'),
  chGlossaryToggle: document.getElementById('ch-glossary-toggle'),
  chGlossaryBar: document.getElementById('ch-glossary-bar'),
  chGlossaryInput: document.getElementById('ch-glossary-input'),
  chGlossaryAdd: document.getElementById('ch-glossary-add'),
  chGlossaryChips: document.getElementById('ch-glossary-chips'),
  chGoalBar: document.getElementById('ch-goal-bar'),
  chGoalFill: document.getElementById('ch-goal-fill'),
  chGoalLabel: document.getElementById('ch-goal-label'),
  chDraftBanner: document.getElementById('ch-draft-banner'),
  chDraftBannerText: document.getElementById('ch-draft-banner-text'),
  chDraftRestore: document.getElementById('ch-draft-restore'),
  chDraftDelete: document.getElementById('ch-draft-delete'),
  chPreviewToggle: document.getElementById('ch-preview-toggle'),
  chapterPreview: document.getElementById('chapter-preview'),
  chDraftNote: document.getElementById('ch-draft-note'),
  chFormatBar: document.getElementById('ch-format-bar'),
  chUndo: document.getElementById('ch-undo'),
  chRedo: document.getElementById('ch-redo'),
  chFindBar: document.getElementById('ch-find-bar'),
  chFindInput: document.getElementById('ch-find-input'),
  chReplaceInput: document.getElementById('ch-replace-input'),
  chFindCount: document.getElementById('ch-find-count'),
  chReplaceAll: document.getElementById('ch-replace-all'),
  chFindClose: document.getElementById('ch-find-close'),
  chFindToggle: document.getElementById('ch-find-toggle'),
  chSplitToggle: document.getElementById('ch-split-toggle'),
  chFocusToggle: document.getElementById('ch-focus-toggle'),
  chEditorWrap: document.getElementById('ch-editor-wrap'),
  chEditorBody: document.getElementById('chapter-editor-body'),
  chStarterBar: document.getElementById('ch-starter-bar'),

  // Trợ lý bút pháp AI (#114)
  chAiBar: document.getElementById('ch-ai-bar'),
  chAiIcon: document.getElementById('ch-ai-icon'),
  aiContinueBtn: document.getElementById('ai-continue-btn'),
  aiPolishBtn: document.getElementById('ai-polish-btn'),
  aiStatus: document.getElementById('ai-status'),
  aiPanel: document.getElementById('ai-result-panel'),
  aiResultTitle: document.getElementById('ai-result-title'),
  aiResultMeta: document.getElementById('ai-result-meta'),
  aiResultText: document.getElementById('ai-result-text'),
  aiResultError: document.getElementById('ai-result-error'),
  aiApplyBtn: document.getElementById('ai-apply-btn'),
  aiRetryBtn: document.getElementById('ai-retry-btn'),
  aiPanelClose: document.getElementById('ai-panel-close'),
  aiPanelCloseIcon: document.getElementById('ai-panel-close-icon'),

  storyView: document.getElementById('story-view'),
  chapterView: document.getElementById('chapter-view'),
  storyList: document.getElementById('story-list'),
  authorStats: document.getElementById('author-stats'),
  chapterList: document.getElementById('chapter-list'),
  chapterStoryTitle: document.getElementById('chapter-story-title'),
  btnAddStory: document.getElementById('btn-add-story'),
  btnAddChapter: document.getElementById('btn-add-chapter'),
  chapterBack: document.getElementById('chapter-back'),

  storyModal: document.getElementById('story-modal'),
  storyModalTitle: document.getElementById('story-modal-title'),
  storyForm: document.getElementById('story-form'),
  storyId: document.getElementById('story-id'),
  storyTitle: document.getElementById('story-title'),
  storyDescription: document.getElementById('story-description'),
  storyAuthorName: document.getElementById('story-author-name'),
  storyGenre: document.getElementById('story-genre'),
  storyProgress: document.getElementById('story-progress'),
  storySave: document.getElementById('story-save'),
  storyStatus: document.getElementById('story-status'),
  storyFormError: document.getElementById('story-form-error'),
  storyCancel: document.getElementById('story-cancel'),
  storyClose: document.getElementById('story-close'),
  storyType: document.getElementById('story-type'),
  storyTags: document.getElementById('story-tags'),
  storyTagsChips: document.getElementById('story-tags-chips'),
  storyTagGroups: document.getElementById('story-tag-groups'),
  storyTagsCount: document.getElementById('story-tags-count'),

  // Trợ lý AI văn án (#114)
  storyAiBtn: document.getElementById('story-ai-synopsis-btn'),
  storyAiBtnIcon: document.getElementById('story-ai-btn-icon'),
  storyAiBtnLabel: document.getElementById('story-ai-btn-label'),
  storyAiMsg: document.getElementById('story-ai-msg'),
  storyAiPanel: document.getElementById('story-ai-panel'),
  storyAiPanelIcon: document.getElementById('story-ai-panel-icon'),
  storyAiResult: document.getElementById('story-ai-result'),
  storyAiApply: document.getElementById('story-ai-apply'),
  storyAiRetry: document.getElementById('story-ai-retry'),
  storyAiClose: document.getElementById('story-ai-close'),

  // Sự kiện (chỉ admin)
  eventEnabled: document.getElementById('event-enabled'),
  eventName: document.getElementById('event-name'),
  eventDescription: document.getElementById('event-description'),
  eventPrize: document.getElementById('event-prize'),
  eventEndDate: document.getElementById('event-end-date'),
  eventTag: document.getElementById('event-tag'),
  eventSave: document.getElementById('event-save'),
  eventReset: document.getElementById('event-reset'),
  eventStatus: document.getElementById('event-status'),
  eventFormError: document.getElementById('event-form-error'),
  eventFormOk: document.getElementById('event-form-ok'),

  // Ảnh bìa: upload trực tiếp từ máy (bucket 'covers' trên Supabase Storage)
  coverFile: document.getElementById('cover-file'),
  coverPick: document.getElementById('cover-pick'),
  coverClear: document.getElementById('cover-clear'),
  coverPreview: document.getElementById('cover-preview'),
  coverPreviewEmpty: document.getElementById('cover-preview-empty'),
  coverInfo: document.getElementById('cover-file-info'),
  coverError: document.getElementById('cover-error'),

  chapterModal: document.getElementById('chapter-modal'),
  chapterModalTitle: document.getElementById('chapter-modal-title'),
  chapterForm: document.getElementById('chapter-form'),
  chapterId: document.getElementById('chapter-id'),
  chapterStoryId: document.getElementById('chapter-story-id'),
  chapterNumber: document.getElementById('chapter-number'),
  chapterTitle: document.getElementById('chapter-title'),
  chapterContent: document.getElementById('chapter-content'),
  chapterFormError: document.getElementById('chapter-form-error'),
  chapterCancel: document.getElementById('chapter-cancel'),

  // Chat Builder (chỉ hiện khi truyện có story_type = chat)
  chatBuilder: document.getElementById('chat-builder'),
  chatCastList: document.getElementById('chat-cast-list'),
  chatCastFile: document.getElementById('chat-cast-file'),
  chatCastAvatarPick: document.getElementById('chat-cast-avatar-pick'),
  chatCastAvatarPreview: document.getElementById('chat-cast-avatar-preview'),
  chatCastName: document.getElementById('chat-cast-name'),
  chatCastSide: document.getElementById('chat-cast-side'),
  chatCastColor: document.getElementById('chat-cast-color'),
  chatCastAdd: document.getElementById('chat-cast-add'),
  chatSpeakers: document.getElementById('chat-speakers'),
  chatDraftInput: document.getElementById('chat-draft-input'),
  chatAddMsg: document.getElementById('chat-add-msg'),
  chatMessagesList: document.getElementById('chat-messages-list'),
  chatEmpty: document.getElementById('chat-empty'),
  chatPasteToggle: document.getElementById('chat-paste-toggle'),
  chatPastePanel: document.getElementById('chat-paste-panel'),
  chatPasteInput: document.getElementById('chat-paste-input'),
  chatPasteApply: document.getElementById('chat-paste-apply'),

  confirmModal: document.getElementById('confirm-modal'),
  confirmMessage: document.getElementById('confirm-message'),
};

const state = {
  isAdmin: false,
  userId: null,
  scope: 'mine', // 'mine' | 'all' (chỉ admin được chuyển đổi)
  stories: [],
  currentStory: null,
  chapters: [],
  members: [],
  stats: null,
  onlineCount: 0,
  comments: [],
  commentTitles: {},
  visits: [],
  visitStats: null,
  allStories: [],
  banner: null,
  profile: null,
};

// ------------------------- Ảnh bìa (upload trực tiếp) -------------------------

// Trạng thái ảnh bìa trong modal truyện
const cover = {
  blob: null,       // blob ảnh đã nén, upload khi bấm "Lưu"
  objectUrl: null,  // URL xem trước (revoke khi thay đổi)
  existingUrl: '',  // cover_url hiện tại của truyện (khi sửa)
  removed: false,   // người dùng bấm "Xóa ảnh"
};

function resetCoverState(existingUrl = '') {
  if (cover.objectUrl) URL.revokeObjectURL(cover.objectUrl);
  cover.blob = null;
  cover.objectUrl = null;
  cover.existingUrl = existingUrl || '';
  cover.removed = false;
  els.coverFile.value = '';
}

function renderCoverPreview(src, infoText = '') {
  if (src) {
    els.coverPreview.src = src;
    els.coverPreview.classList.remove('hidden');
    els.coverPreviewEmpty.classList.add('hidden');
  } else {
    els.coverPreview.removeAttribute('src');
    els.coverPreview.classList.add('hidden');
    els.coverPreviewEmpty.classList.remove('hidden');
  }
  els.coverInfo.textContent = infoText;
}

function showCoverError(message) {
  els.coverError.textContent = message;
  els.coverError.classList.toggle('hidden', !message);
}

els.coverPick.addEventListener('click', () => els.coverFile.click());

els.coverFile.addEventListener('change', async () => {
  const file = els.coverFile.files?.[0];
  if (!file) return;
  els.coverFile.value = ''; // cho phép chọn lại cùng một file
  showCoverError('');

  const invalid = validateCoverFile(file);
  if (invalid) {
    showCoverError(invalid);
    return;
  }

  // Nén ngay khi chọn để xem trước đúng ảnh sẽ upload (≤800px, JPEG)
  try {
    const blob = await compressImage(file);
    if (cover.objectUrl) URL.revokeObjectURL(cover.objectUrl);
    cover.blob = blob;
    cover.objectUrl = URL.createObjectURL(blob);
    cover.removed = false;
    renderCoverPreview(cover.objectUrl, `${file.name} → ${formatBytes(blob.size)} sau nén`);
  } catch (err) {
    showCoverError(err.message);
  }
});

els.coverClear.addEventListener('click', () => {
  if (cover.objectUrl) URL.revokeObjectURL(cover.objectUrl);
  cover.blob = null;
  cover.objectUrl = null;
  cover.removed = true;
  renderCoverPreview(null, 'Đã xóa ảnh bìa.');
  showCoverError('');
});

// ------------------------- Tiện ích -------------------------

function openModal(id) {
  const m = document.getElementById(id);
  m.classList.remove('hidden');
  m.classList.add('flex');
}

function closeModal(id) {
  const m = document.getElementById(id);
  m.classList.add('hidden');
  m.classList.remove('flex');
}

function showFormError(el, message) {
  el.textContent = message;
  el.classList.remove('hidden');
}

function toast(message, type = 'info') {
  const el = document.createElement('div');
  el.className = `fixed bottom-4 right-4 z-[60] max-w-xs rounded-lg px-4 py-2 text-sm text-white shadow-lg ${
    type === 'error' ? 'bg-red-600' : 'bg-stone-800'
  }`;
  el.textContent = message;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

// Xác nhận xóa (dùng Promise cho gọn)
function confirmAction(message) {
  return new Promise((resolve) => {
    els.confirmMessage.textContent = message;
    openModal('confirm-modal');

    const ok = document.getElementById('confirm-ok');
    const cancel = document.getElementById('confirm-cancel');
    const done = (result) => {
      ok.onclick = null;
      cancel.onclick = null;
      closeModal('confirm-modal');
      resolve(result);
    };
    ok.onclick = () => done(true);
    cancel.onclick = () => done(false);
  });
}

// ============================================================
// LỊCH SỬ TRUY CẬP (chỉ admin)
// ============================================================

function renderVisitStatsCards() {
  if (!els.visitStats) return;
  const st = state.visitStats || {};
  const dash = '—';
  const viewsToday = Number(st.views_today ?? 0) || 0;
  const sessions = Number(st.sessions ?? 0) || 0;
  const mobile = Number(st.mobile ?? 0) || 0;
  const desktop = Number(st.desktop ?? 0) || 0;
  const total = mobile + desktop;
  const ratio = total
    ? `${Math.round((mobile / total) * 100)}% Mobile · ${Math.round((desktop / total) * 100)}% Desktop`
    : dash;

  els.visitStats.innerHTML = [
    kpiCard('Lượt xem hôm nay', viewsToday,
      '<p class="mt-1 text-[11px] text-stone-400">Tính từ 00:00 hôm nay</p>'),
    kpiCard('Số phiên truy cập', sessions,
      '<p class="mt-1 text-[11px] text-stone-400">Session riêng biệt</p>'),
    kpiCard('Thiết bị Mobile', mobile,
      '<p class="mt-1 text-[11px] text-stone-400">Điện thoại / máy tính bảng</p>'),
    kpiCard('Thiết bị Desktop', desktop,
      `<p class="mt-1 text-[11px] text-stone-400">${escapeHtml(ratio)}</p>`),
  ].join('');
}

function deviceIcon(type) {
  if (type === 'Mobile') return svgIcon('mobile', 'h-4 w-4 text-sky-500');
  return svgIcon('desktop', 'h-4 w-4 text-emerald-500');
}

// Ô danh tính cho 1 dòng nhật ký truy cập (#86): Thành viên hiện tên + email
// + huy hiệu cấp (OWNER/PHÓ ADMIN/Tác giả/Thành viên); Khách vãng lai hiện
// nhãn riêng. Hồ sơ gom theo lô ở loadVisits (state.visitProfiles) — tài
// khoản đã xóa thì rơi về display_name snapshot lúc ghi log.
function visitIdentityHtml(v) {
  if (!v.user_id) {
    return `<span class="inline-flex items-center gap-1 rounded-full border border-stone-300 px-2 py-0.5 text-[11px] font-semibold text-stone-500 dark:border-white/15 dark:text-stone-300">${svgIcon('user', 'h-3 w-3')} Khách vãng lai</span>`;
  }
  const prof = state.visitProfiles?.get(v.user_id) || null;
  const name = prof?.display_name?.trim() || v.display_name || 'Thành viên';
  const email = prof?.email || '';
  const glow = glowNameClass(prof, null);
  let badge;
  if (prof?.role === 'admin') {
    badge = adminBadgeHtml(prof);
  } else if (prof?.role === 'author' && prof?.is_approved) {
    badge = `<span class="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#b85c48]/50 bg-[#b85c48]/10 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-[#b85c48] dark:text-[#e08a73]">${svgIcon('pen', 'h-3 w-3')} Tác giả</span>`;
  } else {
    badge = `<span class="inline-flex shrink-0 items-center gap-1 rounded-full border border-stone-300 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-stone-500 dark:border-white/15 dark:text-stone-300">${svgIcon('user', 'h-3 w-3')} Thành viên</span>`;
  }
  return `<span class="flex flex-wrap items-center gap-1.5"><span class="font-semibold ${glow || 'text-stone-800 dark:text-stone-100'}">${escapeHtml(name)}</span>${badge}</span>${email ? `<span class="block text-xs font-normal text-stone-400">${escapeHtml(email)}</span>` : ''}`;
}

function renderVisits() {
  if (!state.visits.length) {
    els.visitList.innerHTML =
      '<p class="rounded-xl border border-dashed border-stone-300 p-6 text-center text-sm dark:border-white/10">Chưa có nhật ký truy cập nào.</p>';
    return;
  }

  const rows = state.visits.map((v) => {
    const identity = visitIdentityHtml(v);
    const source = v.referrer
      ? `<a href="${escapeHtml(v.referrer)}" target="_blank" rel="noopener noreferrer"
              class="text-[#b85c48] hover:underline dark:text-amber-400">${escapeHtml(v.referrer)}</a>`
      : '<span class="text-stone-400">Trực tiếp</span>';
    return `
      <tr class="border-b border-stone-100 last:border-0 dark:border-white/5">
        <td class="whitespace-nowrap px-3 py-2 text-xs text-stone-500 dark:text-stone-400">${escapeHtml(timeAgo(v.created_at))}</td>
        <td class="px-3 py-2 text-sm text-stone-800 dark:text-stone-100">${identity}</td>
        <td class="px-3 py-2 text-sm">
          <a href="${escapeHtml(v.page_path)}" target="_blank" rel="noopener noreferrer"
             class="font-medium text-[#b85c48] hover:underline dark:text-amber-400">${escapeHtml(v.page_path)}</a>
          <span class="block text-xs text-stone-400">${escapeHtml(v.page_title || '')}</span>
        </td>
        <td class="whitespace-nowrap px-3 py-2 text-xs text-stone-500 dark:text-stone-400">${deviceIcon(v.device_type)}</td>
        <td class="max-w-[16rem] truncate px-3 py-2 text-xs">${source}</td>
      </tr>`;
  }).join('');

  els.visitList.innerHTML = `
    <div class="overflow-x-auto rounded-xl border border-stone-200 bg-white shadow-sm dark:border-white/10 dark:bg-[#1c1c1c]">
      <table class="w-full text-left text-sm">
        <thead>
          <tr class="border-b border-stone-200 text-xs uppercase tracking-wide text-stone-400 dark:border-white/10">
            <th class="px-3 py-2 font-medium">Thời gian</th>
            <th class="px-3 py-2 font-medium">Người dùng / Khách</th>
            <th class="px-3 py-2 font-medium">Trang có link</th>
            <th class="px-3 py-2 font-medium">Thiết bị</th>
            <th class="px-3 py-2 font-medium">Nguồn</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <p class="mt-2 text-xs text-stone-400">Hiển thị ${state.visits.length} bản ghi mới nhất.</p>`;
}

async function loadVisits() {
  if (!state.isAdmin) return;
  renderVisitStatsCards();
  els.visitList.innerHTML = '<p class="text-stone-500 dark:text-stone-400">Đang tải...</p>';

  const [statsRes, logsRes] = await Promise.all([
    fetchVisitStats(),
    fetchVisitLogs({ search: els.visitSearch?.value || '', filter: els.visitFilter?.value || 'all', limit: 100 }),
  ]);
  if (statsRes.error) console.warn('get_visit_stats:', statsRes.error.message);
  if (statsRes.stats) state.visitStats = statsRes.stats;
  renderVisitStatsCards();

  if (logsRes.error) {
    els.visitList.innerHTML = `<p class="text-red-600">Lỗi tải lịch sử truy cập: ${escapeHtml(logsRes.error.message)}</p>`;
    return;
  }
  state.visits = logsRes.logs;

  // Gom hồ sơ của các Thành viên trong danh sách theo lô (#86) để hiện
  // email + huy hiệu cấp; lỗi chỉ console.warn, dòng nhật ký vẫn hiển thị
  // bằng display_name đã lưu lúc ghi log.
  try {
    const memberIds = [...new Set(state.visits.map((v) => v.user_id).filter(Boolean))];
    state.visitProfiles = memberIds.length
      ? (await fetchProfilesByIds(memberIds)).map
      : new Map();
  } catch (e) {
    console.warn('[admin] Chưa tải được hồ sơ người dùng cho nhật ký truy cập:', e);
    state.visitProfiles = state.visitProfiles || new Map();
  }

  renderVisits();
}

// ============================================================
// TẤT CẢ TRUYỆN (chỉ admin) — quản trị toàn bộ hệ thống
// ============================================================

function storyStatusLabel(s) {
  const key = toProgressValue(s.progress_status);
  if (key === 'ongoing') return { label: 'Đang ra', cls: 'bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300' };
  if (key === 'completed') return { label: 'Hoàn thành', cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300' };
  if (key === 'paused') return { label: 'Tạm dừng', cls: 'bg-stone-200 text-stone-600 dark:bg-white/10 dark:text-stone-300' };
  return { label: 'Chưa xác định', cls: 'bg-stone-100 text-stone-500 dark:bg-white/10 dark:text-stone-400' };
}

function renderAllStories() {
  if (!state.allStories.length) {
    els.allStoriesList.innerHTML =
      '<p class="rounded-xl border border-dashed border-stone-300 p-6 text-center text-sm dark:border-white/10">Chưa có truyện nào trên toàn web.</p>';
    return;
  }

  els.allStoriesList.innerHTML = `
    <div class="overflow-x-auto rounded-xl border border-stone-200 bg-white shadow-sm dark:border-white/10 dark:bg-[#1c1c1c]">
      <table class="w-full text-left text-sm">
        <thead>
          <tr class="border-b border-stone-200 text-xs uppercase tracking-wide text-stone-400 dark:border-white/10">
            <th class="px-3 py-2 font-medium">Tên truyện</th>
            <th class="px-3 py-2 font-medium">Bút danh</th>
            <th class="px-3 py-2 font-medium">Thể loại</th>
            <th class="px-3 py-2 font-medium">Chương</th>
            <th class="px-3 py-2 font-medium">Lượt xem</th>
            <th class="px-3 py-2 font-medium">Trạng thái</th>
            <th class="px-3 py-2 font-medium">Hành động</th>
          </tr>
        </thead>
        <tbody>${state.allStories.map((s) => {
          const st = storyStatusLabel(s.progress_status);
          const statusBadge = s.status === 'published'
            ? `<span class="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300">Công bố</span>`
            : `<span class="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700 dark:bg-amber-900/50 dark:text-amber-300">Ẩn</span>`;
          return `
          <tr class="border-b border-stone-100 last:border-0 dark:border-white/5">
            <td class="px-3 py-2 font-medium text-stone-800 dark:text-stone-100">${escapeHtml(s.title)}</td>
            <td class="px-3 py-2 text-stone-600 dark:text-stone-300">${escapeHtml(s.author_name || '—')}</td>
            <td class="px-3 py-2 text-stone-600 dark:text-stone-300">${escapeHtml(s.genre || '—')}</td>
            <td class="whitespace-nowrap px-3 py-2 text-stone-600 dark:text-stone-300">${s.chapter_count ?? 0}</td>
            <td class="whitespace-nowrap px-3 py-2 text-stone-600 dark:text-stone-300">${formatViews(s.views || 0)}</td>
            <td class="whitespace-nowrap px-3 py-2"><span class="rounded-full px-2 py-0.5 text-xs font-medium ${st.cls}">${st.label}</span> ${statusBadge}</td>
            <td class="whitespace-nowrap px-3 py-2">
              <div class="flex flex-wrap gap-2">
                <button type="button" data-edit-story="${escapeHtml(s.id)}"
                        class="rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-medium transition hover:bg-stone-100 dark:border-white/10 dark:text-stone-300 dark:hover:bg-white/5">Chỉnh sửa</button>
                <button type="button" data-cycle-status="${escapeHtml(s.id)}"
                        class="rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-medium transition hover:bg-stone-100 dark:border-white/10 dark:text-stone-300 dark:hover:bg-white/5">Đổi trạng thái</button>
                <button type="button" data-delete-story="${escapeHtml(s.id)}"
                        class="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 transition hover:bg-red-50 dark:border-red-900/60 dark:hover:bg-red-950">Xóa</button>
              </div>
            </td>
          </tr>`;
        }).join('')}</tbody>
      </table>
    </div>
    <p class="mt-2 text-xs text-stone-400">${state.allStories.length} truyện toàn web · Chỉnh sửa mở form truyện, Đổi trạng thái luân chuyển Đang ra → Hoàn thành → Tạm dừng.</p>`;
}

async function loadAllStories() {
  if (!state.isAdmin) return;
  els.allStoriesList.innerHTML = '<p class="text-stone-500 dark:text-stone-400">Đang tải...</p>';
  const { stories, error } = await fetchAllStoriesForAdmin();
  if (error) {
    els.allStoriesList.innerHTML = `<p class="text-red-600">Lỗi tải toàn bộ truyện: ${escapeHtml(error.message)}</p>`;
    return;
  }
  state.allStories = stories;
  renderAllStories();
}

// ============================================================
// THANH THÔNG BÁO TOÀN TRANG (chỉ admin)
// ============================================================

function setBannerToggle(enabled) {
  if (!els.bannerToggle) return;
  els.bannerToggle.setAttribute('aria-checked', String(enabled));
  els.bannerToggle.className = `relative h-6 w-11 shrink-0 rounded-full transition ${
    enabled ? 'bg-[#b85c48]' : 'bg-stone-300 dark:bg-stone-600'
  }`;
  els.bannerToggleDot?.classList.toggle('left-0.5', !enabled);
  els.bannerToggleDot?.classList.toggle('left-[1.375rem]', enabled);
}

async function loadBanner() {
  if (!state.isAdmin) return;
  const { banner, error } = await fetchSiteBanner();
  if (error) {
    if (els.bannerStatus) els.bannerStatus.textContent = 'Lỗi tải cấu hình thông báo.';
    return;
  }
  state.banner = banner || { enabled: false, content: '', color: 'amber' };
  if (els.bannerContent) els.bannerContent.value = state.banner.content || '';
  if (els.bannerColor) els.bannerColor.value = state.banner.color || 'amber';
  setBannerToggle(state.banner.enabled === true);
  if (els.bannerStatus) {
    els.bannerStatus.textContent = state.banner.enabled
      ? 'Thanh thông báo đang BẬT trên mọi trang.'
      : 'Thanh thông báo đang TẮT.';
  }
}

async function saveBanner() {
  if (!state.isAdmin) return;
  const content = els.bannerContent?.value || '';
  const color = els.bannerColor?.value || 'amber';
  const enabled = els.bannerToggle?.getAttribute('aria-checked') === 'true';
  // Checkbox "Gửi kèm vào Chuông thông báo cho toàn bộ thành viên" (mặc định tích chọn)
  const sendBell = els.bannerSendBell ? els.bannerSendBell.checked === true : false;

  if (!content.trim() && enabled) {
    toast('Nội dung thông báo không được để trống khi bật.', 'error');
    return;
  }

  // Vẫn lưu cấu hình banner vào site_settings như cũ
  const { error } = await upsertSiteBanner({ enabled, content, color });
  if (error) {
    toast(`Lỗi lưu thông báo: ${error.message}`, 'error');
    return;
  }
  state.banner = { enabled, content, color };

  // Phát đồng thời vào Chuông (+ popup PWA qua Realtime) cho toàn bộ thành viên
  // CHỈ khi: thanh thông báo đang BẬT + nội dung không rỗng + checkbox đang tích.
  const shouldBroadcast = enabled && content.trim().length > 0 && sendBell;
  let broadcastCount = null;
  let broadcastError = null;
  if (shouldBroadcast) {
    if (els.bannerStatus) els.bannerStatus.textContent = 'Đang gửi thông báo chuông tới toàn bộ thành viên…';
    if (els.btnSaveBanner) els.btnSaveBanner.disabled = true;
    try {
      const res = await broadcastNotification({
        title: 'Thông báo từ Ban Quản Trị',
        message: content.trim(),
      });
      broadcastCount = res.count;
      broadcastError = res.error;
      if (broadcastError) {
        console.warn('[admin] Phát thông báo chuông toàn hệ thống thất bại:', broadcastError);
      }
    } catch (e) {
      broadcastError = e;
      console.warn('[admin] Phát thông báo chuông toàn hệ thống thất bại:', e);
    } finally {
      if (els.btnSaveBanner) els.btnSaveBanner.disabled = false;
    }
  }

  if (els.bannerStatus) {
    els.bannerStatus.textContent = broadcastError
      ? `Đã lưu banner nhưng gửi chuông thất bại: ${broadcastError.message || broadcastError}`
      : shouldBroadcast
        ? `Đã lưu banner và gửi thông báo chuông tới ${broadcastCount ?? 0} thành viên.`
        : enabled
          ? 'Đã lưu — thanh thông báo đang BẬT trên mọi trang.'
          : 'Đã lưu — thanh thông báo đang TẮT.';
  }
  if (broadcastError) {
    toast(`Đã lưu banner nhưng gửi chuông thất bại: ${broadcastError.message || broadcastError}`, 'error');
  } else if (shouldBroadcast) {
    toast(`Đã lưu banner và gửi thông báo chuông tới ${broadcastCount ?? 0} thành viên.`);
  } else {
    toast('Đã lưu cấu hình thông báo toàn trang.');
  }
}

// ============================================================
// QUẢN LÝ SỰ KIỆN (Event Dashboard) — chỉ admin
// - Tab "Quản lý Sự kiện" lưu public.site_settings key 'active_event'
// - Trang chủ hiển thị khối "Sự Kiện Đang Diễn Ra" khi enabled === true
// ============================================================

function setEventMessage(msg, type) {
  const err = els.eventFormError;
  const ok = els.eventFormOk;
  if (err) err.classList.toggle('hidden', !(type === 'error' && msg));
  if (ok) ok.classList.toggle('hidden', !(type === 'ok' && msg));
  if (err && type === 'error' && msg) err.textContent = msg;
  if (ok && type === 'ok' && msg) ok.textContent = msg;
}

async function loadEventForm() {
  if (!els.eventEnabled) return;
  setEventMessage('');
  const { event } = await fetchActiveEvent();
  if (!event) {
    els.eventEnabled.checked = false;
    els.eventName.value = '';
    els.eventDescription.value = '';
    els.eventPrize.value = '';
    els.eventEndDate.value = '';
    els.eventTag.value = '';
    els.eventStatus.textContent = 'Chưa có sự kiện.';
    return;
  }
  els.eventEnabled.checked = event.enabled === true;
  els.eventName.value = event.name || '';
  els.eventDescription.value = event.description || '';
  els.eventPrize.value = event.prize || '';
  els.eventEndDate.value = event.end_date || '';
  els.eventTag.value = event.tag || '';
  els.eventStatus.textContent = event.enabled === true
    ? `Sự kiện đang bật — hiển thị trên Trang chủ.${event.tag ? ` Tag: ${event.tag}.` : ''}`
    : 'Sự kiện đang tắt.';
}

async function saveEvent() {
  if (!els.eventSave) return;
  setEventMessage('');
  const payload = {
    enabled: els.eventEnabled.checked,
    name: els.eventName.value.trim(),
    description: els.eventDescription.value.trim(),
    prize: els.eventPrize.value.trim(),
    end_date: els.eventEndDate.value.trim(),
    tag: els.eventTag.value.trim(),
  };
  els.eventSave.disabled = true;
  const { error } = await upsertActiveEvent(payload);
  els.eventSave.disabled = false;
  if (error) {
    setEventMessage(`Lưu sự kiện thất bại: ${error.message}`, 'error');
    return;
  }
  const status = payload.enabled ? 'Sự kiện đã bật — hiện trên Trang chủ.' : 'Sự kiện đã tắt.';
  setEventMessage(status, 'ok');
  toast(status);
  await loadEventForm();
}

// ------------------------- Tab -------------------------

export function setTab(name) {
  // Tab quyền lực (ủy quyền/bình luận/truy cập/tất cả truyện/sự kiện) chỉ dành cho admin
  if (!state.isAdmin && name !== 'stories') name = 'stories';
  const active = 'border-[#b85c48] text-[#b85c48]';
  const inactive = 'border-transparent text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200';
  els.tabAuthors.className = `border-b-2 px-4 py-2 text-sm font-medium ${name === 'authors' ? active : inactive}`;
  els.tabStories.className = `border-b-2 px-4 py-2 text-sm font-medium ${name === 'stories' ? active : inactive}`;
  els.tabComments.className = `border-b-2 px-4 py-2 text-sm font-medium ${name === 'comments' ? active : inactive}`;
  els.tabVisits.className = `border-b-2 px-4 py-2 text-sm font-medium ${name === 'visits' ? active : inactive}`;
  els.tabAllStories.className = `border-b-2 px-4 py-2 text-sm font-medium ${name === 'all-stories' ? active : inactive}`;
  els.tabEvents.className = `border-b-2 px-4 py-2 text-sm font-medium ${name === 'events' ? active : inactive}`;
  els.tabEvents?.classList.toggle('hidden', !state.isAdmin);
  els.tabMessages.className = `border-b-2 px-4 py-2 text-sm font-medium ${name === 'messages' ? active : inactive}`;
  els.tabMessages?.classList.toggle('hidden', !state.isAdmin);
  els.panelAuthors.classList.toggle('hidden', name !== 'authors');
  els.panelStories.classList.toggle('hidden', name !== 'stories');
  els.panelComments.classList.toggle('hidden', name !== 'comments');
  els.panelVisits.classList.toggle('hidden', name !== 'visits');
  els.panelAllStories.classList.toggle('hidden', name !== 'all-stories');
  els.panelEvents.classList.toggle('hidden', name !== 'events');
  els.panelMessages?.classList.toggle('hidden', name !== 'messages');
  if (name === 'visits') loadVisits();
  if (name === 'all-stories') loadAllStories();
  if (name === 'events') loadEventForm();
  if (name === 'messages') loadAdminMessages();
}

els.tabAuthors.addEventListener('click', () => setTab('authors'));
els.tabStories.addEventListener('click', () => setTab('stories'));
els.tabComments.addEventListener('click', () => setTab('comments'));
els.tabVisits?.addEventListener('click', () => setTab('visits'));
els.tabAllStories?.addEventListener('click', () => setTab('all-stories'));
els.tabEvents?.addEventListener('click', () => setTab('events'));
els.tabMessages?.addEventListener('click', () => setTab('messages'));

els.eventSave?.addEventListener('click', saveEvent);
els.eventReset?.addEventListener('click', loadEventForm);

// ------------------------- KPI thống kê (chỉ admin) -------------------------

// RPC get_admin_stats có thể trả object/tên cột khác nhau -> chọn an toàn
function pickNum(obj, keys) {
  for (const k of keys) {
    const v = obj?.[k];
    if (v != null && v !== '') return Number(v) || 0;
  }
  return null;
}

function kpiCard(label, value, extra = '') {
  return `
    <div class="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#1c1c1c]">
      <p class="text-xs font-medium text-stone-500 dark:text-stone-400">${label}</p>
      <p class="mt-1.5 text-2xl font-bold text-[#b85c48] dark:text-[#d1745f]">${value}</p>
      ${extra}
    </div>`;
}

function renderStatsCards() {
  if (!els.adminStats) return;
  const s = state.stats || {};
  const dash = '—';

  const stories = pickNum(s, ['total_stories', 'stories_count', 'story_count', 'stories']);
  const chapters = pickNum(s, ['total_chapters', 'chapters_count', 'chapter_count', 'chapters']);
  const views = pickNum(s, ['total_views', 'views_count', 'view_count', 'views']);
  const members = pickNum(s, ['total_members', 'members_count', 'users_count', 'total_users', 'members']);
  const authors = pickNum(s, ['total_authors', 'authors_count', 'approved_authors', 'total_approved_authors', 'authors']);

  els.adminStats.innerHTML = [
    kpiCard(
      'Đang Online',
      state.onlineCount,
      '<p class="mt-1 flex items-center gap-1.5 text-[11px] text-emerald-600 dark:text-emerald-400"><span class="live-dot inline-block h-1.5 w-1.5 rounded-full bg-emerald-500"></span>Live · Realtime Presence</p>',
    ),
    kpiCard('Tổng Truyện / Chương', stories == null ? dash : `${stories} / ${chapters ?? dash}`),
    kpiCard('Tổng Lượt Xem', views == null ? dash : formatViews(views)),
    kpiCard('Thành Viên / Tác Giả', members == null ? dash : `${members} / ${authors ?? dash}`),
  ].join('');
}

async function loadStats() {
  if (!state.isAdmin) return;
  const { stats, error } = await getAdminStats();
  if (error) {
    console.warn('get_admin_stats:', error.message);
    state.stats = null;
  } else {
    state.stats = stats;
  }
  renderStatsCards();
}

// ------------------------- Online (Realtime Presence) -------------------------

function renderOnline(list) {
  if (!els.onlineList || els.onlinePanel?.classList.contains('hidden')) return;

  state.onlineCount = list.length;
  els.onlineCount.textContent = `${list.length} phiên`;

  if (!list.length) {
    els.onlineList.innerHTML = '<p class="py-3 text-center text-sm">Chưa ai online.</p>';
    renderStatsCards();
    return;
  }

  els.onlineList.innerHTML = `
    <ul class="divide-y divide-stone-100 overflow-hidden rounded-xl border border-stone-200 dark:divide-white/5 dark:border-white/10">
      ${list.map((p) => `
        <li class="flex items-center gap-3 px-3 py-2.5">
          <span class="live-dot h-2 w-2 shrink-0 rounded-full bg-emerald-500"></span>
          <span class="min-w-0 flex-1 truncate text-sm font-medium text-stone-700 dark:text-stone-200">${escapeHtml(p.email || 'Khách vãng lai')}</span>
          <span class="shrink-0 rounded-full bg-stone-100 px-2 py-0.5 text-xs text-stone-500 dark:bg-white/5 dark:text-stone-400">${escapeHtml(p.title || p.page || '')}</span>
        </li>`).join('')}
    </ul>`;
  renderStatsCards();
}

// ------------------------- Ủy quyền & Thành viên (chỉ admin) -------------------------

function memberStatusLabel(m) {
  if (m.role === 'admin') return 'Quản trị viên';
  if (m.is_banned) return 'Tài khoản bị khóa';
  if (m.role === 'author' && m.is_approved) return 'Tác giả đã duyệt';
  if (m.requested_author) return 'Đã gửi yêu cầu làm tác giả';
  return 'Độc giả';
}

// Nút Khóa / Mở khóa tài khoản (chỉ admin — RLS chặn write)
const btnLock = (action, id, label, cls) =>
  `<button type="button" data-m-action="${action}" data-m-id="${escapeHtml(id)}"
     class="rounded-lg px-3 py-1.5 text-xs font-medium transition ${cls}">${label}</button>`;

const btnSmall = (action, id, label, cls) =>
  `<button type="button" data-m-action="${action}" data-m-id="${escapeHtml(id)}"
     class="rounded-lg px-3 py-1.5 text-xs font-medium transition ${cls}">${label}</button>`;

// Số dư Linh Thạch của một thành viên (#103): null khi DB chưa có cột/giá
// trị rỗng -> thẻ hiện không có chip, modal hiện "chưa rõ số dư".
function memberStonesBalance(m) {
  if (!m || m.spirit_stones === null || m.spirit_stones === undefined || m.spirit_stones === '') return null;
  const n = Number(m.spirit_stones);
  return Number.isFinite(n) ? n : null;
}

function memberStonesChipHtml(m) {
  const bal = memberStonesBalance(m);
  if (bal === null) return '';
  return `<p class="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-300">${svgIcon('gem', 'h-3.5 w-3.5')} ${bal.toLocaleString('vi-VN')} Linh Thạch</p>`;
}

// Khối "Hồ sơ Đăng ký" trên thẻ chờ duyệt (#97): phiếu 30 giây của thành
// viên; tài khoản cũ chưa có phiếu -> nhãn nhẹ, không bao giờ lỗi giao diện.
function authorApplicationHtml(m) {
  const app = (m.author_application && typeof m.author_application === 'object') ? m.author_application : null;
  if (!app) {
    return `<p class="mt-1.5 inline-flex items-center gap-1 rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-medium text-stone-500 dark:bg-white/10 dark:text-stone-400">${svgIcon('clock', 'h-3 w-3')} Yêu cầu cũ (chưa có phiếu thông tin)</p>`;
  }
  const socialLink = app.social_link
    ? `<a href="${escapeHtml(app.social_link)}" target="_blank" rel="noopener noreferrer" class="break-all font-medium text-[#b85c48] hover:underline dark:text-[#d1745f]">${escapeHtml(app.social_link)}</a>`
    : '<span class="text-stone-400">Chưa điền</span>';
  return `
    <div class="mt-2 space-y-1.5 rounded-xl border border-stone-200 bg-stone-50 p-3 text-xs dark:border-white/10 dark:bg-white/5">
      <p class="flex flex-wrap items-center gap-1.5"><span class="font-semibold text-stone-500 dark:text-stone-400">Bút danh:</span> <span class="font-semibold text-stone-800 dark:text-stone-100">${escapeHtml(app.pen_name || '—')}</span> ${authorSourceBadgeHtml(app.source_type)}</p>
      <p><span class="font-semibold text-stone-500 dark:text-stone-400">Thể loại sở trường:</span> ${escapeHtml(app.primary_genre || '—')}</p>
      <p><span class="font-semibold text-stone-500 dark:text-stone-400">Giới thiệu / Ý tưởng truyện đầu tay:</span> <span class="whitespace-pre-line">${escapeHtml(app.pitch || '—')}</span></p>
      <p><span class="font-semibold text-stone-500 dark:text-stone-400">Liên kết tham khảo:</span> ${socialLink}</p>
      <p class="text-stone-400">Cam kết: ${app.committed ? 'Đã xác nhận' : 'Chưa xác nhận'}${app.submitted_at ? ` · Gửi lúc ${escapeHtml(formatDate(app.submitted_at))}` : ''}</p>
    </div>`;
}

function renderMembers() {
  // Công cụ Cấp Linh Thạch (#103): chỉ OWNER/PHÓ ADMIN thấy nút trên từng
  // thẻ thành viên + thanh "Tự nạp +500 (Test)"; tác giả thường không thấy.
  const canGrantStones = Boolean(adminTierOf(state.profile));
  if (els.grantSelfBar) {
    els.grantSelfBar.classList.toggle('hidden', !canGrantStones);
    els.grantSelfBar.classList.toggle('flex', canGrantStones);
  }
  const grantBtn = (m) => (canGrantStones
    ? btnSmall('grant', m.id, `${svgIcon('gem', 'h-3.5 w-3.5 inline-block align-[-2px]')} Cấp Linh Thạch`, 'border border-[#f59e0b]/50 text-amber-600 hover:bg-[#f59e0b]/10 dark:border-[#f59e0b]/40 dark:text-amber-300 dark:hover:bg-[#f59e0b]/15')
    : '');

  const adminCount = state.members.filter((m) => m.role === 'admin').length;

  const pending = state.members.filter((m) => m.requested_author && !m.is_approved && m.role !== 'author');
  const authors = state.members.filter((m) => m.role === 'author' && m.is_approved);
  const readers = state.members.filter((m) => m.role !== 'author' && m.role !== 'admin' && !m.requested_author);

  els.authorCount.textContent = pending.length ? String(pending.length) : '';

  const group = (title, rows) => `
    <h3 class="mt-4 mb-2 text-sm font-semibold text-stone-500 dark:text-stone-400">${title}</h3>
    ${rows
      ? `<ul class="divide-y divide-stone-100 overflow-hidden rounded-xl border border-stone-200 bg-white shadow-sm dark:divide-white/5 dark:border-white/10 dark:bg-[#1c1c1c]">${rows}</ul>`
      : '<p class="rounded-xl border border-dashed border-stone-300 p-4 text-center text-sm dark:border-white/10">Không có ai.</p>'}`;

  const pendingRows = pending.map((m) => `
    <li class="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div class="min-w-0 flex-1">
        <p class="truncate font-medium">${escapeHtml(m.email)}</p>
        <p class="text-xs text-stone-400">${memberStatusLabel(m)}</p>
        ${memberStonesChipHtml(m)}
        ${authorApplicationHtml(m)}
      </div>
      <div class="flex gap-2">
        ${grantBtn(m)}
        ${btnSmall('dm', m.id, `${svgIcon('mail', 'h-3.5 w-3.5 inline-block align-[-2px]')} Nhắn tin`, 'border border-[#f59e0b]/50 text-amber-600 hover:bg-[#f59e0b]/10 dark:border-[#f59e0b]/40 dark:text-amber-300 dark:hover:bg-[#f59e0b]/15')}
        ${btnSmall('approve', m.id, 'Duyệt', 'bg-[#b85c48] text-white hover:bg-[#a04f3d]')}
        ${btnSmall('reject', m.id, 'Từ chối', 'border border-stone-300 text-stone-600 hover:bg-stone-100 dark:border-white/10 dark:text-stone-300 dark:hover:bg-white/5')}
        ${m.is_banned
          ? btnLock('unban', m.id, 'Mở khóa', 'border border-emerald-200 text-emerald-600 hover:bg-emerald-50 dark:border-emerald-900/60 dark:hover:bg-emerald-950')
          : btnLock('ban', m.id, 'Khóa tài khoản', 'border border-red-200 text-red-600 hover:bg-red-50 dark:border-red-900/60 dark:hover:bg-red-950')}
      </div>
      <div id="reject-form-${escapeHtml(m.id)}" class="hidden basis-full rounded-xl border border-red-200 bg-red-50/60 p-3 dark:border-red-400/30 dark:bg-red-950/20">
        <label for="reject-reason-${escapeHtml(m.id)}" class="block text-xs font-semibold text-stone-600 dark:text-stone-300">Lý do từ chối (tùy chọn) — sẽ gửi vào Chuông của thành viên</label>
        <textarea id="reject-reason-${escapeHtml(m.id)}" rows="2" maxlength="500" placeholder="Ví dụ: Giới thiệu quá ngắn, vui lòng bổ sung rõ ý tưởng truyện đầu tay..." class="mt-1.5 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-800 transition focus:border-[#b85c48] focus:outline-none focus:ring-2 focus:ring-[#b85c48]/40 dark:border-white/10 dark:bg-white/5 dark:text-stone-100"></textarea>
        <div class="mt-2 flex flex-wrap gap-2">
          ${btnSmall('reject-confirm', m.id, 'Xác nhận từ chối', 'bg-red-600 text-white hover:bg-red-500')}
          ${btnSmall('reject-cancel', m.id, 'Hủy', 'border border-stone-300 text-stone-600 hover:bg-stone-100 dark:border-white/10 dark:text-stone-300 dark:hover:bg-white/5')}
        </div>
      </div>
    </li>`).join('');

  const authorRows = authors.map((m) => `
    <li class="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div class="min-w-0 flex-1">
        <p class="truncate font-medium">${escapeHtml(m.email)}</p>
        <p class="text-xs text-stone-400">${memberStatusLabel(m)}</p>
        ${memberStonesChipHtml(m)}
      </div>
      <div class="flex gap-2">
        ${grantBtn(m)}
        ${btnSmall('dm', m.id, `${svgIcon('mail', 'h-3.5 w-3.5 inline-block align-[-2px]')} Nhắn tin`, 'border border-[#f59e0b]/50 text-amber-600 hover:bg-[#f59e0b]/10 dark:border-[#f59e0b]/40 dark:text-amber-300 dark:hover:bg-[#f59e0b]/15')}
        ${btnSmall('revoke', m.id, 'Thu hồi quyền', 'border border-red-200 text-red-600 hover:bg-red-50 dark:border-red-900/60 dark:hover:bg-red-950')}
        ${m.is_banned
          ? btnLock('unban', m.id, 'Mở khóa', 'border border-emerald-200 text-emerald-600 hover:bg-emerald-50 dark:border-emerald-900/60 dark:hover:bg-emerald-950')
          : btnLock('ban', m.id, 'Khóa tài khoản', 'border border-red-200 text-red-600 hover:bg-red-50 dark:border-red-900/60 dark:hover:bg-red-950')}
      </div>
    </li>`).join('');

  const readerRows = readers.map((m) => `
    <li class="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div class="min-w-0 flex-1">
        <p class="truncate font-medium">${escapeHtml(m.email)}</p>
        <p class="text-xs text-stone-400">${memberStatusLabel(m)}</p>
        ${memberStonesChipHtml(m)}
      </div>
      <div class="flex gap-2">
        ${grantBtn(m)}
        ${btnSmall('dm', m.id, `${svgIcon('mail', 'h-3.5 w-3.5 inline-block align-[-2px]')} Nhắn tin`, 'border border-[#f59e0b]/50 text-amber-600 hover:bg-[#f59e0b]/10 dark:border-[#f59e0b]/40 dark:text-amber-300 dark:hover:bg-[#f59e0b]/15')}
        ${btnSmall('approve', m.id, 'Cấp quyền Tác giả', 'border border-[#b85c48] text-[#b85c48] hover:bg-[#b85c48]/10')}
        ${m.is_banned
          ? btnLock('unban', m.id, 'Mở khóa', 'border border-emerald-200 text-emerald-600 hover:bg-emerald-50 dark:border-emerald-900/60 dark:hover:bg-emerald-950')
          : btnLock('ban', m.id, 'Khóa tài khoản', 'border border-red-200 text-red-600 hover:bg-red-50 dark:border-red-900/60 dark:hover:bg-red-950')}
      </div>
    </li>`).join('');

  // Nhóm Quản trị viên (#85): huy hiệu OWNER/PHÓ ADMIN theo từng tài khoản;
  // chỉ OWNER mới thấy nút chuyển cấp (trừ chính mình — không tự giáng cấp).
  const myTier = adminTierOf(state.profile);
  const admins = state.members.filter((m) => m.role === 'admin');
  const adminRows = admins.map((m) => {
    const mTier = adminTierOf(m);
    const isMe = m.id === state.userId;
    const tierBtn = (myTier === 'owner' && !isMe)
      ? btnSmall('tier', m.id, mTier === 'owner' ? 'Đặt PHÓ ADMIN' : 'Đặt OWNER',
        'border border-[#f59e0b]/50 text-amber-600 hover:bg-[#f59e0b]/10 dark:border-[#f59e0b]/40 dark:text-amber-300 dark:hover:bg-[#f59e0b]/15')
      : '';
    return `
    <li class="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div class="min-w-0 flex-1">
        <p class="flex flex-wrap items-center gap-1.5 font-medium">${escapeHtml(m.email)} ${adminBadgeHtml(m)}</p>
        <p class="text-xs text-stone-400">${memberStatusLabel(m)}${isMe ? ' · Bạn' : ''}</p>
        ${memberStonesChipHtml(m)}
      </div>
      <div class="flex gap-2">
        ${tierBtn}
        ${grantBtn(m)}
        ${btnSmall('dm', m.id, `${svgIcon('mail', 'h-3.5 w-3.5 inline-block align-[-2px]')} Nhắn tin`, 'border border-[#f59e0b]/50 text-amber-600 hover:bg-[#f59e0b]/10 dark:border-[#f59e0b]/40 dark:text-amber-300 dark:hover:bg-[#f59e0b]/15')}
      </div>
    </li>`;
  }).join('');

  els.membersList.innerHTML =
    (adminCount ? group(`${svgIcon('crown', 'h-3.5 w-3.5 inline-block align-[-2px]')} Quản trị viên (${adminCount})`, adminRows) : '') +
    group(`${svgIcon('clock', 'h-3.5 w-3.5 inline-block align-[-2px]')} Đang chờ duyệt (${pending.length})`, pendingRows) +
    group(`${svgIcon('pen', 'h-3.5 w-3.5 inline-block align-[-2px]')} Đang được ủy quyền Tác giả (${authors.length})`, authorRows) +
    group(`${svgIcon('users', 'h-3.5 w-3.5 inline-block align-[-2px]')} Tất cả Độc giả (${readers.length})`, readerRows);
}

async function loadMembers() {
  if (!state.isAdmin) return;
  const { members, error } = await fetchMembers();
  if (error) {
    els.membersList.innerHTML = `<p class="text-red-600">Lỗi tải thành viên: ${escapeHtml(error.message)}</p>`;
    return;
  }
  state.members = members;
  renderMembers();
}

// ------------------------- Nhắn tin riêng cho thành viên (#78) -------------------------
// Admin gửi tin thẳng vào Chuông (public.notifications, type='system') của
// một thành viên; người nhận có bật thông báo thiết bị sẽ nhận popup đẩy
// (Realtime #66), bấm thông báo sẽ mở sẵn hộp "Nhắn Admin" (layout.js) để
// trả lời 2 chiều ngay.

const ADMIN_DM_DEFAULT_SUBJECT = 'Tin nhắn từ Admin Tài Văn Các';
let adminDmTargetId = null; // null = chế độ chọn thành viên từ danh sách

function fillAdminDmMemberOptions(filterText = '') {
  const sel = els.adminDmMember;
  if (!sel) return;
  const q = String(filterText || '').trim().toLowerCase();
  const rows = (state.members || []).filter((m) => !q
    || (m.display_name || '').toLowerCase().includes(q)
    || (m.email || '').toLowerCase().includes(q));
  sel.innerHTML = `<option value="">— Chọn thành viên —</option>` + rows.map((m) => {
    const label = m.display_name?.trim() || m.email || m.id;
    const extra = m.display_name?.trim() && m.email ? ` (${m.email})` : '';
    return `<option value="${escapeHtml(m.id)}">${escapeHtml(label)}${escapeHtml(extra)}</option>`;
  }).join('');
}

async function openAdminDmModal(member) {
  if (els.adminDmSubject) els.adminDmSubject.value = ADMIN_DM_DEFAULT_SUBJECT;
  if (els.adminDmBody) els.adminDmBody.value = '';
  els.adminDmError?.classList.add('hidden');
  if (member) {
    adminDmTargetId = member.id;
    els.adminDmRecipientFixedWrap?.classList.remove('hidden');
    els.adminDmRecipientPickerWrap?.classList.add('hidden');
    if (els.adminDmRecipientFixed) {
      const dmLabel = member.display_name?.trim()
        ? `${member.display_name.trim()} (${member.email || ''})`
        : (member.email || member.id);
      els.adminDmRecipientFixed.innerHTML = `${escapeHtml(dmLabel)} ${adminBadgeHtml(member)}`;
    }
  } else {
    adminDmTargetId = null;
    els.adminDmRecipientFixedWrap?.classList.add('hidden');
    els.adminDmRecipientPickerWrap?.classList.remove('hidden');
    if (!state.members?.length) await loadMembers();
    fillAdminDmMemberOptions(els.adminDmSearch?.value || '');
  }
  openModal('admin-dm-modal');
  (member ? els.adminDmSubject : els.adminDmSearch)?.focus();
}

async function sendAdminDm() {
  const memberId = adminDmTargetId || els.adminDmMember?.value || '';
  const subject = els.adminDmSubject?.value.trim() || ADMIN_DM_DEFAULT_SUBJECT;
  const message = els.adminDmBody?.value.trim() || '';
  els.adminDmError?.classList.add('hidden');
  if (!memberId) {
    showFormError(els.adminDmError, 'Hãy chọn thành viên nhận tin nhắn.');
    els.adminDmMember?.focus();
    return;
  }
  if (!message) {
    showFormError(els.adminDmError, 'Nội dung lời nhắn không được để trống.');
    els.adminDmBody?.focus();
    return;
  }
  if (els.adminDmSend) els.adminDmSend.disabled = true;
  try {
    const { error } = await createNotification({
      user_id: memberId, story_id: null, type: 'system', title: subject, message,
    });
    if (error) {
      showFormError(els.adminDmError, `Gửi tin thất bại: ${error.message}`);
      return;
    }
    closeModal('admin-dm-modal');
    toast('Đã gửi tin nhắn vào Chuông của thành viên.');
  } finally {
    if (els.adminDmSend) els.adminDmSend.disabled = false;
  }
}

// ------------------------- Cấp phát Linh Thạch (#103) -------------------------
// Modal chuẩn 3 tầng (#71) trong admin.html: chip chọn nhanh +50/+100/+500/
// +1000 hoặc nhập số tùy ý (dương = cấp thêm, âm = thu hồi), lý do tùy chọn
// gửi kèm Chuông. Chỉ OWNER/PHÓ ADMIN thao tác được (gate ở renderMembers
// + click handler + RPC phía DB là lớp chặn cuối).
let grantTargetId = null;

function syncGrantChips() {
  const val = (els.grantAmount?.value || '').trim();
  document.querySelectorAll('[data-grant-chip]').forEach((chip) => {
    const active = chip.dataset.grantChip === val;
    chip.style.borderColor = active ? '#f59e0b' : '';
    chip.style.background = active ? 'rgba(245,158,11,0.15)' : '';
    chip.style.color = active ? '#d97706' : '';
    chip.setAttribute('aria-pressed', String(active));
  });
}

function openGrantStonesModal(member) {
  if (!member) return;
  grantTargetId = member.id;
  const label = member.display_name?.trim()
    ? `${member.display_name.trim()} (${member.email || ''})`
    : (member.email || member.id);
  if (els.grantRecipient) els.grantRecipient.innerHTML = `${escapeHtml(label)} ${adminBadgeHtml(member)}`;
  const bal = memberStonesBalance(member);
  if (els.grantBalanceLine) {
    els.grantBalanceLine.textContent = bal === null
      ? 'Chưa rõ số dư Linh Thạch hiện tại.'
      : `Số dư hiện tại: ${bal.toLocaleString('vi-VN')} Linh Thạch`;
  }
  if (els.grantAmount) els.grantAmount.value = '';
  if (els.grantReason) els.grantReason.value = '';
  els.grantError?.classList.add('hidden');
  syncGrantChips();
  openModal('grant-stones-modal');
  els.grantAmount?.focus();
}

async function submitGrantStones() {
  const member = state.members.find((m) => m.id === grantTargetId);
  if (!member) {
    showFormError(els.grantError, 'Chưa chọn được thành viên nhận Linh Thạch.');
    return;
  }
  const rawAmt = (els.grantAmount?.value || '').trim();
  if (!/^-?\d+$/.test(rawAmt)) {
    showFormError(els.grantError, 'Hãy nhập số Linh Thạch nguyên khác 0 (dương để cấp thêm, âm để thu hồi).');
    els.grantAmount?.focus();
    return;
  }
  const amount = Number(rawAmt);
  if (amount === 0) {
    showFormError(els.grantError, 'Số Linh Thạch phải khác 0.');
    els.grantAmount?.focus();
    return;
  }
  const reason = (els.grantReason?.value || '').trim().slice(0, 200);
  els.grantError?.classList.add('hidden');
  if (els.grantSubmit) els.grantSubmit.disabled = true;
  try {
    const prevBalance = memberStonesBalance(member);
    const { balance, error } = await adminGrantSpiritStones(member.id, amount, reason);
    if (error) {
      console.warn('[admin] cấp Linh Thạch lỗi:', error.message || error);
      showFormError(els.grantError, `Cấp Linh Thạch thất bại: ${error.message || 'Lỗi máy chủ.'}`);
      return;
    }
    const newBalance = balance !== null
      ? balance
      : (prevBalance !== null ? Math.max(prevBalance + amount, 0) : null);
    if (newBalance !== null) member.spirit_stones = newBalance;
    if (member.id === state.userId) {
      if (state.profile && newBalance !== null) state.profile.spirit_stones = newBalance;
      dispatchStonesChanged(newBalance !== null && prevBalance !== null ? newBalance - prevBalance : amount);
    }
    closeModal('grant-stones-modal');
    grantTargetId = null;
    renderMembers();
    toast(`Đã ${amount > 0 ? `cấp +${amount.toLocaleString('vi-VN')}` : `thu hồi ${Math.abs(amount).toLocaleString('vi-VN')}`} Linh Thạch cho ${member.email}${newBalance !== null ? ` — số dư mới: ${newBalance.toLocaleString('vi-VN')}` : ''}.`);
  } finally {
    if (els.grantSubmit) els.grantSubmit.disabled = false;
  }
}

// Tự nạp nhanh +500 cho chính Admin để test hệ thống (#103)
async function grantSelfTest500() {
  if (!adminTierOf(state.profile) || !state.userId) return;
  if (els.btnGrantSelfTest) els.btnGrantSelfTest.disabled = true;
  try {
    const prevRaw = state.profile?.spirit_stones;
    const prevBalance = prevRaw === null || prevRaw === undefined || prevRaw === ''
      ? null
      : (Number.isFinite(Number(prevRaw)) ? Number(prevRaw) : null);
    const { balance, error } = await adminGrantSpiritStones(state.userId, 500, 'Admin test hệ thống');
    if (error) {
      console.warn('[admin] tự nạp Linh Thạch lỗi:', error.message || error);
      toast(`Tự nạp +500 thất bại: ${error.message || 'Lỗi máy chủ.'}`, 'error');
      return;
    }
    if (balance !== null && state.profile) state.profile.spirit_stones = balance;
    const me = state.members.find((m) => m.id === state.userId);
    if (me && balance !== null) me.spirit_stones = balance;
    dispatchStonesChanged(balance !== null && prevBalance !== null ? balance - prevBalance : 500);
    renderMembers();
    toast(`Đã tự nạp +500 Linh Thạch (Test).${balance !== null ? ` Số dư mới: ${balance.toLocaleString('vi-VN')}.` : ''}`);
  } finally {
    if (els.btnGrantSelfTest) els.btnGrantSelfTest.disabled = false;
  }
}

// Icon cho nút/modal Nhắn riêng (#78)
if (els.btnAdminDmNewIcon) els.btnAdminDmNewIcon.innerHTML = svgIcon('mail', 'h-4 w-4');
if (els.adminDmIcon) els.adminDmIcon.innerHTML = svgIcon('mail', 'h-4 w-4');
if (els.adminDmCloseIcon) els.adminDmCloseIcon.innerHTML = svgIcon('close', 'h-4 w-4');
if (els.adminDmSendIcon) els.adminDmSendIcon.innerHTML = svgIcon('mail', 'h-4 w-4');

els.btnAdminDmNew?.addEventListener('click', () => openAdminDmModal(null));
els.adminDmClose?.addEventListener('click', () => closeModal('admin-dm-modal'));
els.adminDmCancel?.addEventListener('click', () => closeModal('admin-dm-modal'));
els.adminDmSend?.addEventListener('click', sendAdminDm);

// Icon + wiring Cấp Linh Thạch (#103)
if (els.grantSelfIcon) els.grantSelfIcon.innerHTML = svgIcon('gem', 'h-4 w-4');
if (els.grantIcon) els.grantIcon.innerHTML = svgIcon('gem', 'h-4 w-4');
if (els.grantCloseIcon) els.grantCloseIcon.innerHTML = svgIcon('close', 'h-4 w-4');
if (els.grantSubmitIcon) els.grantSubmitIcon.innerHTML = svgIcon('gem', 'h-4 w-4');
els.btnGrantSelfTest?.addEventListener('click', grantSelfTest500);
els.grantClose?.addEventListener('click', () => closeModal('grant-stones-modal'));
els.grantCancel?.addEventListener('click', () => closeModal('grant-stones-modal'));
els.grantSubmit?.addEventListener('click', submitGrantStones);
els.grantQuick?.addEventListener('click', (e) => {
  const chip = e.target.closest('[data-grant-chip]');
  if (!chip) return;
  if (els.grantAmount) els.grantAmount.value = chip.dataset.grantChip;
  syncGrantChips();
});
els.grantAmount?.addEventListener('input', syncGrantChips);
els.adminDmSearch?.addEventListener('input', (e) => fillAdminDmMemberOptions(e.target.value));

els.membersList.addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-m-action]');
  if (!btn) return;
  const action = btn.dataset.mAction;
  const member = state.members.find((m) => m.id === btn.dataset.mId);
  if (!member) return;

  // Nhắn tin riêng (#78): mở modal soạn tin vào Chuông của thành viên này
  if (action === 'dm') { openAdminDmModal(member); return; }

  // Cấp / điều chỉnh Linh Thạch (#103): chỉ OWNER/PHÓ ADMIN, mở modal 3 tầng.
  if (action === 'grant') {
    if (!adminTierOf(state.profile)) { toast('Bạn không có quyền cấp phát Linh Thạch.', 'error'); return; }
    openGrantStonesModal(member);
    return;
  }

  // Đổi cấp OWNER/PHÓ ADMIN (#85): chỉ OWNER thao tác được và không tự giáng
  // cấp chính mình (handler phía giao diện đã ẩn nút trong hai trường hợp này).
  if (action === 'tier') {
    if (adminTierOf(state.profile) !== 'owner' || member.id === state.userId) return;
    const nextTier = adminTierOf(member) === 'owner' ? 'vice_admin' : 'owner';
    const ok = await confirmAction(`Đổi cấp quản trị của "${member.email}" thành ${nextTier === 'owner' ? 'OWNER' : 'PHÓ ADMIN'}? Phân cấp chỉ khác hiển thị, quyền quản trị viên giữ nguyên.`);
    if (!ok) return;
    btn.disabled = true;
    const { profile: updated, error } = await updateUserAdminTier(member.id, nextTier);
    btn.disabled = false;
    if (error || !updated) {
      toast(`Chưa đổi được cấp quản trị${error?.message ? `: ${error.message}` : ''}. Nếu DB chưa có cột admin_tier, hãy chạy sql/admin_owner_tier.sql.`, 'error');
      return;
    }
    member.admin_tier = updated.admin_tier || nextTier;
    renderMembers();
    toast(`Đã đặt ${member.email} thành ${nextTier === 'owner' ? 'OWNER' : 'PHÓ ADMIN'}.`);
    return;
  }

  // Từ chối kèm lý do (#97): nút "Từ chối" mở form nhập lý do ngay trong thẻ;
  // xác nhận mới gọi rejectAuthor + gửi lý do vào Chuông của thành viên.
  // Hồ sơ (author_application) được giữ lại để thành viên sửa và gửi lại.
  if (action === 'reject') {
    const form = document.getElementById(`reject-form-${member.id}`);
    form?.classList.toggle('hidden');
    form?.querySelector('textarea')?.focus();
    return;
  }
  if (action === 'reject-cancel') {
    document.getElementById(`reject-form-${member.id}`)?.classList.add('hidden');
    return;
  }
  let rejectReason = '';
  if (action === 'reject-confirm') {
    rejectReason = (document.getElementById(`reject-reason-${member.id}`)?.value || '').trim().slice(0, 500);
  }

  if (action === 'revoke'
      && !(await confirmAction(`Thu hồi quyền tác giả của "${member.email}"? Người dùng sẽ trở lại vai trò Độc giả.`))) {
    return;
  }

  if (action === 'ban'
      && !(await confirmAction(`Khóa tài khoản \"${member.email}\"? Người dùng sẽ không thể bình luận, đánh giá sao và vào phòng sáng tác.`))) {
    return;
  }

  if (action === 'unban'
      && !(await confirmAction(`Mở khóa tài khoản \"${member.email}\"? Người dùng sẽ khôi phục mọi hoạt động.`))) {
    return;
  }

  btn.disabled = true;
  const fn = action === 'approve' ? approveAuthor
    : (action === 'reject' || action === 'reject-confirm') ? rejectAuthor
    : action === 'ban' ? banUser
    : action === 'unban' ? unbanUser
    : revokeAuthor;
  const { error } = await fn(member.id);
  if (error) {
    toast(`Lỗi cập nhật quyền: ${error.message}`, 'error');
    btn.disabled = false;
    return;
  }
  toast('Đã cập nhật quyền thành viên.');
  // Chuông thông báo: chúc mừng người vừa được duyệt quyền tác giả
  if (action === 'approve') {
    createNotification({
      user_id: member.id,
      story_id: null,
      type: 'author_approved',
      title: 'Quyền tác giả đã được duyệt',
      message: 'Chúc mừng! Bạn đã được duyệt quyền tác giả — bắt đầu sáng tác truyện ngay nào.',
    });
  }
  // Chuông thông báo: báo lý do từ chối để thành viên sửa hồ sơ rồi gửi lại (#97)
  if (action === 'reject-confirm') {
    createNotification({
      user_id: member.id,
      story_id: null,
      type: 'system',
      title: 'Hồ sơ Tác giả bị từ chối',
      message: rejectReason
        ? `Lý do từ chối: ${rejectReason} — bạn có thể bổ sung lại hồ sơ ở Trang cá nhân (mục Đăng ký làm Tác giả) và gửi lại.`
        : 'Hồ sơ đăng ký Tác giả của bạn chưa được duyệt lần này. Hãy bổ sung lại ở Trang cá nhân (mục Đăng ký làm Tác giả) và gửi lại nhé.',
    });
  }
  await loadMembers();
});

// ------------------------- Bình luận mới nhất (chỉ admin) -------------------------

function renderLatestComments() {
  if (!state.comments.length) {
    els.latestComments.innerHTML =
      '<p class="rounded-xl border border-dashed border-stone-300 p-6 text-center text-sm dark:border-white/10">Chưa có bình luận nào trên toàn web.</p>';
    return;
  }

  els.latestComments.innerHTML = `
    <ul class="space-y-3">${state.comments.map((c) => `
      <li class="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#1c1c1c]">
        <div class="flex flex-wrap items-center gap-2">
          <span class="truncate text-xs font-semibold text-[#b85c48]">${svgIcon('book', 'h-3.5 w-3.5 inline-block align-[-2px]')} ${escapeHtml(state.commentTitles[c.story_id] || 'Truyện đã xóa')}</span>
          <span class="truncate text-xs text-stone-400">· ${escapeHtml(c.email || 'Thành viên')}</span>
          <span class="ml-auto shrink-0 text-xs text-stone-400">${timeAgo(c.created_at)}</span>
          <button type="button" data-del-latest="${escapeHtml(c.id)}"
                  class="rounded-lg px-2 py-1 text-xs font-medium text-red-600 transition hover:bg-red-50 dark:hover:bg-red-950">Xóa</button>
        </div>
        <p class="mt-2 whitespace-pre-line text-sm leading-relaxed text-stone-700 dark:text-stone-200">${escapeHtml(c.content)}</p>
      </li>`).join('')}</ul>`;
}

async function loadLatestComments() {
  if (!state.isAdmin) return;
  const { comments, titles, error } = await fetchAllComments(20);
  if (error) {
    els.latestComments.innerHTML = `<p class="text-red-600">Lỗi tải bình luận: ${escapeHtml(error.message)}</p>`;
    return;
  }
  state.comments = comments;
  state.commentTitles = titles;
  renderLatestComments();
}

els.latestComments.addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-del-latest]');
  if (!btn) return;
  if (!window.confirm('Xóa bình luận này?')) return;
  const { error } = await deleteComment(btn.dataset.delLatest);
  if (error) {
    toast(`Lỗi xóa bình luận: ${error.message}`, 'error');
    return;
  }
  toast('Đã xóa bình luận.');
  await loadLatestComments();
});

// ------------------------- Bảng Thống Kê Góc Tác Giả (#74) -------------------------
// "Thành tích Sáng tác của bạn": Danh hiệu hiện tại + thanh tiến độ thăng
// cấp, tổng chương / tổng chữ / tổng lượt đọc, chương nổi bật nhất (tính
// từ thành tích thật qua fetchAuthorStats trong api.js).

async function loadAuthorStats() {
  const el = els.authorStats;
  if (!el || !state.userId) return;
  try {
    const { stats, error } = await fetchAuthorStats(state.userId);
    if (error) throw error;
    renderAuthorStats(stats);
    loadAuthorAnalytics(); // Thành tích nâng cao (#110) — tự xử lý lỗi bên trong
  } catch (e) {
    console.warn('[admin] Không tải được Bảng Thống Kê Góc Tác Giả:', e);
    el.innerHTML = `<p class="rounded-2xl border border-dashed border-stone-300 p-4 text-center text-xs text-stone-400 dark:border-white/15">Chưa tải được thống kê sáng tác — kiểm tra đã chạy <strong>sql/chapter_views_and_ranks.sql</strong> chưa.</p>`;
  }
}

function renderAuthorStats(stats) {
  const el = els.authorStats;
  if (!el) return;
  const rank = getAuthorRank(stats.chapterCount);
  const pct = Math.round(rank.progress * 100);
  const top = stats.topChapter
    ? `Chương ${stats.topChapter.chapter_number}${stats.topChapter.title?.trim() ? ` · ${escapeHtml(stats.topChapter.title.trim())}` : ''} — ${formatViews(stats.topChapter.views)} lượt đọc`
    : 'Chưa có chương nào';
  el.innerHTML = `
    <div class="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#1c1c1c] sm:p-5">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 class="flex items-center gap-1.5 text-sm font-semibold text-stone-900 dark:text-white">${svgIcon('crown', 'h-4 w-4 text-[#f59e0b]')} Thành tích Sáng tác của bạn</h3>
        <span class="inline-flex items-center gap-1.5 rounded-full border border-amber-400/50 bg-amber-500/15 px-2.5 py-1 text-xs font-bold text-amber-600 dark:text-amber-300" title="Danh hiệu dựa trên tổng số chương đã đăng">${svgIcon('crown', 'h-3.5 w-3.5')} ${escapeHtml(rank.name)}</span>
      </div>
      <div class="mt-3">
        <div class="h-2 overflow-hidden rounded-full bg-stone-200 dark:bg-white/10">
          <div class="h-full rounded-full bg-gradient-to-r from-[#f59e0b] to-[#d97706] transition-all" style="width:${pct}%"></div>
        </div>
        <p class="mt-1.5 text-xs text-stone-500 dark:text-stone-400">${rank.nextName
          ? `Đã viết <strong class="text-stone-700 dark:text-stone-200">${stats.chapterCount}</strong> chương · còn <strong class="text-amber-600 dark:text-amber-300">${rank.remaining}</strong> chương để thăng “<strong>${escapeHtml(rank.nextName)}</strong>”`
          : `Đã viết <strong class="text-stone-700 dark:text-stone-200">${stats.chapterCount}</strong> chương · đã đạt danh hiệu cao nhất`}</p>
      </div>
      <div class="mt-4 grid grid-cols-3 gap-2.5 text-center">
        <div class="rounded-xl bg-stone-50 px-2 py-3 dark:bg-white/5">
          <p class="flex items-center justify-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-stone-400">${svgIcon('layers', 'h-3.5 w-3.5')} Tổng chương</p>
          <p class="mt-1 text-base font-bold text-stone-900 dark:text-white sm:text-lg">${stats.chapterCount}</p>
        </div>
        <div class="rounded-xl bg-stone-50 px-2 py-3 dark:bg-white/5">
          <p class="flex items-center justify-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-stone-400">${svgIcon('pen', 'h-3.5 w-3.5')} Tổng chữ</p>
          <p class="mt-1 text-base font-bold text-stone-900 dark:text-white sm:text-lg">${Number(stats.wordCount).toLocaleString('vi-VN')}</p>
        </div>
        <div class="rounded-xl bg-stone-50 px-2 py-3 dark:bg-white/5">
          <p class="flex items-center justify-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-stone-400">${svgIcon('eye', 'h-3.5 w-3.5')} Lượt đọc</p>
          <p class="mt-1 text-base font-bold text-stone-900 dark:text-white sm:text-lg">${formatViews(stats.totalViews)}</p>
        </div>
      </div>
      <p class="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-stone-500 dark:text-stone-400">${svgIcon('star', 'h-3.5 w-3.5 text-[#f59e0b]')}<span><strong class="text-stone-700 dark:text-stone-200">Chương nổi bật nhất:</strong> ${top}</p>
      <div id="author-analytics" class="mt-4"></div>
    </div>`;
}

// ------------------------- Thành tích nâng cao (#110) -------------------------
// fetchAuthorAnalytics (RPC get_author_analytics, fallback tự tính trong
// api.js): 2 thẻ KPI Linh Thạch/Lượt thích + bảng từng bộ truyện + Dòng
// Chảy Tri Ân 5 lượt tặng gần nhất. Lỗi êm: ẩn khối, thẻ cũ giữ nguyên.

async function loadAuthorAnalytics() {
  const el = document.getElementById('author-analytics');
  if (!el || !state.userId) return;
  try {
    const { analytics } = await fetchAuthorAnalytics(state.userId);
    renderAuthorAnalytics(el, analytics);
  } catch (e) {
    console.warn('[admin] Không tải được Thành tích nâng cao (#110):', e);
    el.innerHTML = '';
  }
}

function renderAuthorAnalytics(el, a) {
  if (!el || !a) return;
  const stories = a.stories ?? [];
  const storyRows = stories.length ? stories.map((s) => `
      <a href="${storyUrl(s.story_id)}" class="flex items-center gap-3 rounded-xl border border-stone-200 px-3 py-2.5 transition hover:border-[#b85c48]/40 hover:bg-stone-50 dark:border-white/10 dark:hover:bg-white/5">
        <span class="relative h-12 w-9 shrink-0 overflow-hidden rounded-md border border-stone-200 bg-stone-100 dark:border-white/10 dark:bg-white/5">
          <span class="absolute inset-0 flex items-center justify-center font-serif text-sm font-bold text-stone-400">${escapeHtml((s.title || 'T').trim().charAt(0).toUpperCase() || 'T')}</span>
          ${s.cover_url ? `<img src="${escapeHtml(s.cover_url)}" alt="" loading="lazy" decoding="async" class="absolute inset-0 h-full w-full object-cover" onerror="this.remove()" />` : ''}
        </span>
        <span class="min-w-0 flex-1">
          <span class="block truncate text-sm font-semibold text-stone-800 dark:text-stone-100">${escapeHtml(s.title)}</span>
          <span class="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-stone-500 dark:text-stone-400">
            <span>${formatViews(s.chapters_count)} chương</span>
            <span class="inline-flex items-center gap-1">${svgIcon('eye', 'h-3 w-3')} ${formatViews(s.views)} lượt đọc</span>
            <span class="inline-flex items-center gap-1">${svgIcon('heart', 'h-3 w-3 text-[#b85c48]')} ${formatViews(s.chapter_likes)} lượt thích</span>
          </span>
        </span>
        <span class="shrink-0 text-right">
          <span class="flex items-center justify-end gap-1 text-sm font-bold text-amber-600 dark:text-amber-300">${svgIcon('gem', 'h-3.5 w-3.5 text-[#f59e0b]')} +${formatViews(s.stones_received)}</span>
          <span class="block text-[11px] text-stone-500 dark:text-stone-400">${formatViews(s.gifts_count)} lượt tặng</span>
        </span>
      </a>`).join('')
    : `<p class="rounded-xl border border-dashed border-stone-300 p-3 text-center text-xs text-stone-400 dark:border-white/15">Chưa có truyện nào — hãy xuất bản bộ truyện đầu tiên để bắt đầu nhận Linh Thạch từ độc giả.</p>`;

  const gifts = a.recent_gifts ?? [];
  const giftRows = gifts.length ? gifts.map((g) => `
    <li class="flex items-start gap-2.5">
      <span class="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#f59e0b]/15 text-[#f59e0b]">${svgIcon('gem', 'h-3.5 w-3.5')}</span>
      <p class="min-w-0 flex-1 text-sm leading-snug text-stone-600 dark:text-stone-300">
        <strong class="text-stone-800 dark:text-stone-100">${escapeHtml(g.sender_name)}</strong> tặng
        <strong class="text-amber-600 dark:text-amber-300">+${formatViews(g.amount)} Linh Thạch</strong>
        <span class="text-stone-400">· ${escapeHtml(g.story_title || 'truyện của bạn')}</span>
        ${g.message ? `<span class="block truncate italic">“${escapeHtml(g.message)}”</span>` : ''}
      </p>
      <span class="shrink-0 text-xs text-stone-500 dark:text-stone-400">${g.created_at ? escapeHtml(timeAgo(g.created_at)) : ''}</span>
    </li>`).join('')
    : `<li class="rounded-xl border border-dashed border-stone-300 p-3 text-center text-xs text-stone-400 dark:border-white/15">Chưa có lượt tặng nào — khi độc giả tặng Linh Thạch cho truyện của bạn, lời tri ân sẽ xuất hiện tại đây.</li>`;

  el.innerHTML = `
    <div class="grid grid-cols-2 gap-2.5">
      <div class="rounded-xl border border-[#f59e0b]/40 bg-[#f59e0b]/10 px-3 py-3">
        <p class="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-amber-600 dark:text-amber-300">${svgIcon('gem', 'h-3.5 w-3.5')} Linh Thạch Được Tặng</p>
        <p class="mt-1 text-lg font-bold text-stone-900 dark:text-white">${formatViews(a.total_stones)}</p>
        <p class="text-[11px] text-stone-500 dark:text-stone-400">Từ ${formatViews(a.total_gifts)} lượt ủng hộ</p>
      </div>
      <div class="rounded-xl border border-[#b85c48]/40 bg-[#b85c48]/10 px-3 py-3">
        <p class="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-[#b85c48] dark:text-[#e08a73]">${svgIcon('heart', 'h-3.5 w-3.5')} Tổng Lượt Thích Chương</p>
        <p class="mt-1 text-lg font-bold text-stone-900 dark:text-white">${formatViews(a.total_chapter_likes)}</p>
        <p class="text-[11px] text-stone-500 dark:text-stone-400">Trên toàn bộ các chương</p>
      </div>
    </div>

    <h4 class="mt-4 flex items-center gap-1.5 text-sm font-semibold text-stone-800 dark:text-stone-100">${svgIcon('book', 'h-4 w-4 text-[#b85c48]')} Thành tích từng bộ truyện</h4>
    <div class="mt-2 space-y-2">${storyRows}</div>

    <h4 class="mt-4 flex items-center gap-1.5 text-sm font-semibold text-stone-800 dark:text-stone-100">${svgIcon('gift', 'h-4 w-4 text-[#f59e0b]')} Dòng Chảy Tri Ân
      <span class="rounded-full bg-[#f59e0b]/10 px-2 py-0.5 text-[11px] font-bold text-amber-600 dark:text-amber-300">5 lượt tặng gần nhất</span>
    </h4>
    <ul class="mt-2.5 space-y-2.5">${giftRows}</ul>`;
}

// ------------------------- Truyện -------------------------

async function loadStories() {
  // Author: CHỈ tải truyện của mình (server-side + lọc chặt client-side);
  // Admin: chuyển đổi "Truyện của tôi" / "Tất cả truyện trên web".
  const { stories, error } = await fetchStoriesForAdmin(
    state.scope === 'mine' && state.userId ? { authorId: state.userId } : {},
  );
  if (error) {
    els.storyList.innerHTML = `<p class="text-red-600">Lỗi: ${escapeHtml(error.message)}</p>`;
    return;
  }
  state.stories = state.isAdmin
    ? stories
    : stories.filter((s) => s.author_id === state.userId);
  renderStories();
  loadAuthorStats(); // Bảng Thành tích Góc Tác Giả (#74) — tự xử lý lỗi bên trong
}

// Chuyển đổi phạm vi danh sách truyện (chỉ admin)
function renderScopeToggle() {
  if (!els.storyScope) return;
  if (!state.isAdmin) {
    els.storyScope.classList.add('hidden');
    els.storyScope.innerHTML = '';
    return;
  }
  els.storyScope.classList.remove('hidden');
  const btn = (key, label) => `
    <button type="button" data-scope="${key}" class="rounded-full px-3.5 py-1.5 text-xs font-medium transition
      ${state.scope === key
        ? 'bg-[#b85c48] text-white shadow-sm'
        : 'border border-stone-300 text-stone-600 hover:bg-stone-100 dark:border-white/10 dark:text-stone-300 dark:hover:bg-white/5'}">
      ${label}
    </button>`;
  els.storyScope.innerHTML = btn('mine', 'Truyện của tôi') + btn('all', 'Tất cả truyện trên web');
}

els.storyScope?.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-scope]');
  if (!btn || btn.dataset.scope === state.scope) return;
  state.scope = btn.dataset.scope;
  renderScopeToggle();
  loadStories();
});

function renderStories() {
  els.storyHeading.textContent = state.isAdmin
    ? (state.scope === 'mine' ? 'Truyện của tôi' : 'Tất cả truyện trên web')
    : 'Tác phẩm của tôi';
  if (!state.stories.length) {
    els.storyList.innerHTML = '<p class="text-stone-500 dark:text-stone-400">Chưa có truyện nào. Bấm "Thêm truyện" để tạo.</p>';
    return;
  }
  els.storyList.innerHTML = `
    <ul class="divide-y divide-stone-100 overflow-hidden rounded-xl border border-stone-200 bg-white shadow-sm dark:divide-stone-800 dark:border-stone-700 dark:bg-stone-900">
      ${state.stories.map((s) => {
        const badge = s.status === 'published'
          ? '<span class="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300">Công bố</span>'
          : '<span class="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700 dark:bg-amber-900/50 dark:text-amber-300">Ẩn</span>';
        // Admin giám sát toàn hệ thống: hiện bút danh + email người đăng
        const ownerEmail = state.isAdmin
          ? (state.members.find((m) => m.id === s.author_id)?.email || '')
          : '';
        return `
        <li class="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div class="min-w-0 flex-1">
            <p class="font-medium">${escapeHtml(s.title)} ${badge}</p>
            <p class="mt-0.5 text-xs text-stone-400 dark:text-stone-500">
              ${s.author_name ? `${svgIcon('pen', 'h-3.5 w-3.5 inline-block align-[-2px]')} ${escapeHtml(s.author_name)}` : ''}${ownerEmail ? `${s.author_name ? ' · ' : ''}${svgIcon('mail', 'h-3.5 w-3.5 inline-block align-[-2px]')} ${escapeHtml(ownerEmail)}` : ''}
              ${(s.genre || s.progress_status) ? ` · ${escapeHtml([s.genre, progressInfo(s.progress_status).label].filter(Boolean).join(' · '))}` : ''}
            </p>
          </div>
          <div class="flex gap-2">
            ${state.isAdmin
              ? `<button type="button" data-toggle-story="${s.id}"
                      class="rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-medium transition hover:bg-stone-100 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800">${s.status === 'published' ? 'Ẩn' : 'Hiện'}</button>`
              : ''}
            <button type="button" data-chapters="${s.id}"
                    class="rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-medium transition hover:bg-stone-100 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800">Chương</button>
            <button type="button" data-edit-story="${s.id}"
                    class="rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-medium transition hover:bg-stone-100 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800">Sửa</button>
            <button type="button" data-delete-story="${s.id}"
                    class="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 transition hover:bg-red-50 dark:border-red-900/60 dark:hover:bg-red-950">Xóa</button>
          </div>
        </li>`;
      }).join('')}
    </ul>`;
}

// Giữ giá trị cũ nếu select không có option tương ứng (dữ liệu cũ nhập tay)
function ensureSelectOption(select, value) {
  if (!value) return;
  if (![...select.options].some((o) => o.value === value)) select.add(new Option(value, value));
  select.value = value;
}

// ============================================================
// TAGS (custom tags) — input chip trên form Thêm/Sửa truyện
// - Dấu phẩy / Enter thêm tag; bấm chip để bỏ
// - Tối đa 6 tag, trim + chống trùng (normalizeTags trong api.js)
// ============================================================

export let storyTagsState = [];

function renderStoryTagsChips() {
  const wrap = els.storyTagsChips;
  if (els.storyTagsCount) els.storyTagsCount.textContent = `Đã chọn ${storyTagsState.length}/6 tag`;
  if (!wrap) return;
  if (!storyTagsState.length) { wrap.innerHTML = ''; return; }
  wrap.innerHTML = storyTagsState.map((t, i) => `
    <span class="inline-flex items-center gap-1 rounded-full border border-[#f59e0b]/40 bg-[#f59e0b]/10 px-2.5 py-0.5 text-xs font-medium text-amber-600 dark:text-amber-400">
      ${escapeHtml(t)}
      <button type="button" data-remove-tag="${i}" aria-label="Bỏ tag ${escapeHtml(t)}"
              class="inline-flex items-center justify-center rounded-full text-amber-600/70 transition hover:bg-[#f59e0b]/20 dark:text-amber-400/70">${svgIcon('x', 'h-3 w-3')}</button>
    </span>`).join('');
}

export function addStoryTag(raw) {
  const t = canonicalStoryTag(raw); // (#131) ánh xạ đồng nghĩa/viết thường về tên chuẩn
  if (!t) return;
  if (storyTagsState.length >= 6) { toast('Tối đa 6 tag / truyện.'); return; }
  if (storyTagsState.some((x) => canonicalStoryTag(x).toLowerCase() === t.toLowerCase())) return;
  storyTagsState.push(t);
  renderStoryTagsChips();
}

// (#131) Bộ chọn Tag Chuẩn theo 3 nhóm (CURATED_TAG_GROUPS trong utils):
// chip sáng = đã chọn; bấm chọn/bỏ chọn đồng bộ storyTagsState + chips +
// bộ đếm. Datalist gợi ý tag chuẩn cho ô nhập tùy chỉnh cũng nạp tại đây.
function renderStoryTagPicker() {
  const wrap = els.storyTagGroups;
  if (!wrap) return;
  const selected = new Set(storyTagsState.map((t) => canonicalStoryTag(t).toLowerCase()));
  const btnCls = (active) => `inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
    active
      ? 'border-[#b85c48] bg-[#b85c48] text-white shadow-sm'
      : 'border-stone-300 text-stone-600 hover:border-[#b85c48] hover:text-[#b85c48] dark:border-white/15 dark:text-stone-300'}`;
  wrap.innerHTML = CURATED_TAG_GROUPS.map((g) => `
    <div>
      <p class="text-[11px] font-semibold uppercase tracking-wide text-stone-400">${escapeHtml(g.name)}</p>
      <div class="mt-1 flex flex-wrap gap-1.5">
        ${g.tags.map((t) => `<button type="button" data-curated-tag="${escapeHtml(t)}" aria-pressed="${selected.has(t.toLowerCase())}" class="${btnCls(selected.has(t.toLowerCase()))}">${escapeHtml(t)}</button>`).join('')}
      </div>
    </div>`).join('');
  const dl = document.getElementById('story-tag-suggestions');
  if (dl && !dl.children.length) {
    dl.innerHTML = CURATED_TAGS.map((t) => `<option value="${escapeHtml(t)}"></option>`).join('');
  }
}

function toggleCuratedStoryTag(tag) {
  const canonical = canonicalStoryTag(tag);
  const idx = storyTagsState.findIndex((t) => canonicalStoryTag(t).toLowerCase() === canonical.toLowerCase());
  if (idx >= 0) storyTagsState.splice(idx, 1);
  else addStoryTag(canonical);
  renderStoryTagsChips();
  renderStoryTagPicker();
}

// 2) prefill tags khi mở modal sửa truyện
export function openStoryModal(story) {
  els.storyModalTitle.textContent = story ? 'Sửa truyện' : 'Thêm truyện';
  els.storyId.value = story?.id || '';
  els.storyTitle.value = story?.title || '';
  els.storyDescription.value = story?.description || '';
  els.storyAuthorName.value = story?.author_name || '';
  ensureSelectOption(els.storyGenre, story?.genre || '');
  ensureSelectOption(els.storyProgress, toProgressValue(story?.progress_status || '')); // map legacy tiếng Việt -> enum DB
  els.storyStatus.value = story?.status || 'published';
  if (els.storyType) els.storyType.value = story?.story_type === 'chat' ? 'chat' : 'novel';
  els.storyFormError.classList.add('hidden');

  // Tags: nạp danh sách hiện có (chuẩn hóa ngay: đồng nghĩa -> tên chuẩn, tối đa 6)
  storyTagsState = normalizeStoryTags(story?.tags || []);
  if (els.storyTags) els.storyTags.value = '';
  renderStoryTagsChips();
  renderStoryTagPicker();

  // Ảnh bìa: hiển thị ảnh hiện tại (nếu có); chưa chọn file mới
  resetCoverState(story?.cover_url || '');
  renderCoverPreview(
    story?.cover_url || '',
    story?.cover_url ? 'Ảnh bìa hiện tại — chọn ảnh mới để thay thế.' : '',
  );
  showCoverError('');
  resetAiSynopsisPanel();

  openModal('story-modal');
}

els.btnAddStory.addEventListener('click', () => openStoryModal(null));

function setStorySaving(saving) {
  if (!els.storySave) return;
  els.storySave.disabled = saving;
  els.storySave.textContent = saving ? 'Đang lưu…' : 'Lưu';
}

els.storyForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = els.storyId.value;
  // Tự động gom tag đang gõ dở trong input (không cần Enter/dấu phẩy) trước khi lưu
  if (els.storyTags && els.storyTags.value.trim()) addStoryTag(els.storyTags.value);
  if (els.storyTags) els.storyTags.value = '';
  const fields = {
    title: els.storyTitle.value,
    description: els.storyDescription.value,
    author_name: els.storyAuthorName.value,
    genre: els.storyGenre.value,
    progress_status: els.storyProgress.value,
    status: els.storyStatus.value,
    story_type: els.storyType?.value === 'chat' ? 'chat' : 'novel',
    tags: normalizeStoryTags(storyTagsState),
  };
  if (!fields.title.trim()) {
    showFormError(els.storyFormError, 'Vui lòng nhập tiêu đề.');
    return;
  }

  // Ảnh bìa: có file mới -> upload trước rồi lưu URL; bấm "Xóa ảnh" -> bỏ trống;
  // không đổi -> giữ ảnh hiện tại.
  setStorySaving(true);
  if (cover.blob) {
    const { url, error } = await uploadCover(cover.blob);
    if (error) {
      setStorySaving(false);
      showFormError(els.storyFormError, `Tải ảnh bìa lên thất bại: ${error.message}`);
      return;
    }
    fields.cover_url = url;
  } else if (cover.removed) {
    fields.cover_url = '';
  } else {
    fields.cover_url = cover.existingUrl;
  }

  const { story: savedStory, error, warning } = id ? await updateStory(id, fields) : await createStory(fields);
  setStorySaving(false);
  if (error) {
    const hint = /stories_progress_status_check/i.test(error.message)
      ? ' — giá trị "Tình trạng" không nằm trong danh sách cho phép của database (stories_progress_status_check).'
      : /stories_status_check/i.test(error.message)
        ? ' — giá trị "Trạng thái" không nằm trong danh sách cho phép của database (stories_status_check).'
        : '';
    showFormError(els.storyFormError, `${error.message}${hint}`);
    return;
  }
  if (warning) toast(warning);
  closeModal('story-modal');
  toast(id ? 'Đã cập nhật truyện.' : 'Đã thêm truyện.');
  // Truyện mới đăng: báo Chuông Admin khi tác giả thường tạo truyện (#80;
  // Admin tự tạo thì bỏ qua, excludeUserId tránh tự thông báo chính mình)
  if (!id && !state.isAdmin) {
    const newTitle = savedStory?.title || fields.title;
    await notifyAdminUsers({
      title: 'Tác phẩm mới trên Tài Văn Các',
      message: `Tác giả ${fields.author_name || 'mới'} vừa đăng truyện "${newTitle}".`,
      story_id: savedStory?.id || null,
      excludeUserId: state.userId,
    });
  }
  await loadStories();
});

els.storyCancel.addEventListener('click', () => closeModal('story-modal'));
els.storyClose?.addEventListener('click', () => closeModal('story-modal'));

// Tags: Enter / dấu phẩy thêm chip; backspace trên trống xoá chip cuối
els.storyTags?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ',') {
    e.preventDefault();
    addStoryTag(els.storyTags.value);
    els.storyTags.value = '';
  } else if (e.key === 'Backspace' && !els.storyTags.value && storyTagsState.length) {
    storyTagsState.pop();
    renderStoryTagsChips();
    renderStoryTagPicker();
  }
});
els.storyTags?.addEventListener('change', () => {
  if (els.storyTags.value) {
    els.storyTags.value.split(/[,\n]/).forEach(addStoryTag);
    els.storyTags.value = '';
  }
});
els.storyTagsChips?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-remove-tag]');
  if (!btn) return;
  storyTagsState.splice(Number(btn.dataset.removeTag), 1);
  renderStoryTagsChips();
  renderStoryTagPicker();
});
els.storyTagGroups?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-curated-tag]');
  if (btn) toggleCuratedStoryTag(btn.dataset.curatedTag);
});
renderStoryTagPicker();

els.storyList.addEventListener('click', async (e) => {
  const chaptersBtn = e.target.closest('button[data-chapters]');
  const editBtn = e.target.closest('button[data-edit-story]');
  const deleteBtn = e.target.closest('button[data-delete-story]');

  if (chaptersBtn) {
    const story = state.stories.find((s) => s.id === chaptersBtn.dataset.chapters);
    if (story) await openChapters(story);
    return;
  }
  const toggleBtn = e.target.closest('button[data-toggle-story]');
  if (toggleBtn) {
    const story = state.stories.find((s) => s.id === toggleBtn.dataset.toggleStory);
    if (!story) return;
    toggleBtn.disabled = true;
    const nextStatus = story.status === 'published' ? 'pending' : 'published';
    const { error } = await updateStory(story.id, { status: nextStatus });
    if (error) {
      toast(`Lỗi cập nhật trạng thái: ${error.message}`, 'error');
      toggleBtn.disabled = false;
      return;
    }
    toast(nextStatus === 'published' ? 'Đã công bố truyện.' : 'Đã ẩn truyện.');
    await loadStories();
    return;
  }
  if (editBtn) {
    const story = state.stories.find((s) => s.id === editBtn.dataset.editStory);
    if (story) openStoryModal(story);
    return;
  }
  if (deleteBtn) {
    const story = state.stories.find((s) => s.id === deleteBtn.dataset.deleteStory);
    if (!story) return;
    const ok = await confirmAction(`Xóa truyện "${story.title}"? Thao tác không hoàn tác được.`);
    if (!ok) return;
    const { error } = await deleteStory(story.id);
    if (error) { toast(`Lỗi xóa: ${error.message}`, 'error'); return; }
    toast('Đã xóa truyện.');
    await loadStories();
  }
});

// ------------------------- Chương -------------------------

async function openChapters(story) {
  // Kiểm tra khóa tài khoản: tài khoản bị khóa tuyệt đối không vào phòng sáng tác
  if (state.profile?.is_banned) {
    toast('Tài khoản của bạn đã bị khóa — không thể vào phòng sáng tác. Vui lòng liên hệ Quản trị viên.', 'error');
    return;
  }
  state.currentStory = story;
  els.chapterStoryTitle.textContent = story.title;
  els.storyView.classList.add('hidden');
  els.chapterView.classList.remove('hidden');
  await loadChapters();
}

async function loadChapters() {
  const { chapters, error } = await fetchChapterList(state.currentStory.id);
  if (error) {
    els.chapterList.innerHTML = `<p class="text-red-600">Lỗi: ${escapeHtml(error.message)}</p>`;
    return;
  }
  state.chapters = chapters;
  renderChapters();
}

function renderChapters() {
  if (!state.chapters.length) {
    els.chapterList.innerHTML = '<p class="text-stone-500 dark:text-stone-400">Chưa có chương nào.</p>';
    return;
  }
  els.chapterList.innerHTML = `
    <ul class="divide-y divide-stone-100 overflow-hidden rounded-xl border border-stone-200 bg-white shadow-sm dark:divide-stone-800 dark:border-stone-700 dark:bg-stone-900">
      ${state.chapters.map((c) => {
        const label = c.title?.trim() || `Chương ${c.chapter_number}`;
        return `
        <li class="flex items-center justify-between gap-3 px-4 py-3">
          <p class="min-w-0 truncate text-sm">
            <span class="mr-2 font-medium text-stone-400">${c.chapter_number}.</span>${escapeHtml(label)}
          </p>
          <span class="ml-auto flex shrink-0 items-center gap-3 text-xs text-stone-400 dark:text-stone-500">
            ${c.views != null ? `<span class="inline-flex items-center gap-1" title="Lượt đọc chương này">${svgIcon('eye', 'h-3.5 w-3.5')} ${formatViews(Number(c.views) || 0)}</span>` : ''}
            ${c.created_at ? `<span class="hidden sm:inline">${escapeHtml(timeAgo(c.created_at))}</span>` : ''}
          </span>
          <div class="flex gap-2">
            <button type="button" data-edit-chapter="${c.id}"
                    class="rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-medium transition hover:bg-stone-100 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800">Sửa</button>
            <button type="button" data-delete-chapter="${c.id}"
                    class="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 transition hover:bg-red-50 dark:border-red-900/60 dark:hover:bg-red-950">Xóa</button>
          </div>
        </li>`;
      }).join('')}
    </ul>`;
}

// ------------------------- Phòng soạn thảo chương -------------------------
// Fullscreen distraction-free writer: đếm từ + thời gian đọc thực, chuẩn hóa
// NFC/văn bản, toolbar định dạng (Ctrl+B/I/U) + Tìm & Thay thế, chế độ
// Soạn thảo / Chia đôi / Xem trước, Toàn màn hình, tự lưu nháp localStorage.

const CHAPTER_DRAFT_LEGACY_KEY = 'tvc_chapter_draft';
const CHAPTER_GOAL_KEY = 'tvc_chapter_word_goal';
const CHAPTER_GOAL_OPTIONS = [1000, 1500, 2000, 3000];
const WORDS_PER_MINUTE = 220; // tốc độ đọc tiếng Việt ước tính
let draftTimer = null;
let editorMode = 'edit'; // 'edit' | 'preview' | 'split'
let chapterEditorBaseline = null; // snapshot {storyId, chapterId, number, title, content} lúc mở modal
let pendingChapterDraft = null; // nháp chờ người dùng chọn Khôi phục / Xóa ở banner (#82)
let suppressDraftSave = false; // chặn autosave khi nạp dữ liệu gốc / khôi phục nháp / init Chat Builder
let storyGlossary = []; // sổ tay từ khóa của truyện đang soạn (#82)

function loadChapterWordGoal() {
  try {
    const value = Number(localStorage.getItem(CHAPTER_GOAL_KEY));
    return CHAPTER_GOAL_OPTIONS.includes(value) ? value : 2000;
  } catch (e) {
    console.warn('[admin] Không đọc được mục tiêu số từ đã lưu:', e);
    return 2000;
  }
}
let chapterWordGoal = loadChapterWordGoal();

function setDraftNote(message) {
  if (!els.chDraftNote) return;
  els.chDraftNote.textContent = message;
  els.chDraftNote.classList.toggle('hidden', !message);
}

function formatDraftTime(ts) {
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
}

function setDraftSavedNote(savedAt) {
  if (!els.chDraftNote) return;
  const time = formatDraftTime(savedAt || Date.now()) || 'vừa xong';
  els.chDraftNote.innerHTML = `${svgIcon('check', 'h-3.5 w-3.5 inline-block align-[-2px]')} Đã lưu nháp lúc ${time}`;
  els.chDraftNote.classList.remove('hidden');
}

// Khóa nháp theo từng truyện + từng chương (#82): tvc_draft_{storyId}_{chapterId || 'new'}
function chapterDraftKey(storyId, chapterId) {
  if (!storyId) return null;
  return `tvc_draft_${storyId}_${chapterId || 'new'}`;
}

function normalizeDraftRecord(data, storyId, chapterId) {
  if (!data || typeof data !== 'object') return null;
  return {
    storyId,
    chapterId: chapterId || null,
    number: String(data.chapter_number ?? data.number ?? ''),
    title: normalizeUnicode(data.title || ''),
    content: normalizeUnicode(data.content ?? ''),
    savedAt: Number(data.savedAt ?? data.at) || 0,
  };
}

function removeChapterDraft(storyId, chapterId) {
  try {
    const key = chapterDraftKey(storyId, chapterId);
    if (key) localStorage.removeItem(key);
    // Dọn luôn bản nháp cũ theo khóa global (#38) nếu thuộc đúng truyện/chương này.
    const legacy = JSON.parse(localStorage.getItem(CHAPTER_DRAFT_LEGACY_KEY) || 'null');
    if (legacy && legacy.storyId === storyId && String(legacy.chapterId || '') === String(chapterId || '')) {
      localStorage.removeItem(CHAPTER_DRAFT_LEGACY_KEY);
    }
  } catch (e) {
    console.warn('[admin] Xóa nháp chương lỗi:', e);
  }
}

function loadChapterDraftFor(storyId, chapterId) {
  const key = chapterDraftKey(storyId, chapterId);
  if (!key) return null;
  try {
    const raw = localStorage.getItem(key);
    if (raw) return normalizeDraftRecord(JSON.parse(raw), storyId, chapterId);
  } catch (e) {
    console.warn('[admin] Đọc nháp chương lỗi:', e);
    return null;
  }
  // Fallback khóa global cũ để nháp của các phiên trước (#38) không bị mất.
  try {
    const legacy = JSON.parse(localStorage.getItem(CHAPTER_DRAFT_LEGACY_KEY) || 'null');
    if (legacy && legacy.storyId === storyId && String(legacy.chapterId || '') === String(chapterId || '')) {
      return normalizeDraftRecord(legacy, storyId, chapterId);
    }
  } catch (e) {
    console.warn('[admin] Đọc nháp chương cũ lỗi:', e);
  }
  return null;
}

function snapshotChapterFields() {
  return {
    storyId: els.chapterStoryId.value || state.currentStory?.id || null,
    chapterId: els.chapterId.value || null,
    number: String(els.chapterNumber.value || ''),
    title: els.chapterTitle.value || '',
    content: els.chapterContent.value || '',
  };
}

function isChapterEditorDirty() {
  if (!chapterEditorBaseline) return false;
  const current = snapshotChapterFields();
  return current.number !== chapterEditorBaseline.number
    || current.title !== chapterEditorBaseline.title
    || current.content !== chapterEditorBaseline.content;
}

function isPendingChapterDraft(draft, original, chapter) {
  if (!draft) return false;
  const changed = String(draft.number || '') !== String(original.number)
    || normalizeUnicode(draft.title || '') !== original.title
    || normalizeUnicode(draft.content || '') !== original.content;
  if (!changed) return false;
  const serverTime = Date.parse(chapter?.updated_at || chapter?.created_at || '') || 0;
  return !draft.savedAt || draft.savedAt >= serverTime;
}

function saveChapterDraft() {
  if (suppressDraftSave || !state.currentStory) return;
  const storyId = els.chapterStoryId.value || state.currentStory.id;
  const chapterId = els.chapterId.value || null;
  const key = chapterDraftKey(storyId, chapterId);
  if (!key) return;

  // Đã gõ về đúng nội dung gốc (hoàn tác hết thay đổi): dọn nháp cũ, không báo đã lưu.
  if (!isChapterEditorDirty()) {
    removeChapterDraft(storyId, chapterId);
    setDraftNote('');
    return;
  }

  const payload = {
    chapter_number: els.chapterNumber.value,
    title: normalizeUnicode(els.chapterTitle.value),
    content: normalizeUnicode(els.chapterContent.value),
    savedAt: Date.now(),
    storyId,
    chapterId,
  };
  try {
    localStorage.setItem(key, JSON.stringify(payload));
    setDraftSavedNote(payload.savedAt);
  } catch (e) {
    console.warn('[admin] Lưu nháp chương lỗi:', e);
  }
}

function scheduleDraftSave() {
  if (suppressDraftSave) return;
  // Người dùng đã bắt đầu sửa trên bản gốc: bản nháp chờ ở banner không còn
  // là lựa chọn phù hợp nữa (autosave sắp ghi đè) — thu banner xuống.
  if (pendingChapterDraft && isChapterEditorDirty()) hideChapterDraftBanner();
  clearTimeout(draftTimer);
  draftTimer = setTimeout(saveChapterDraft, 2000);
}

function flushChapterDraftSave() {
  clearTimeout(draftTimer);
  if (suppressDraftSave) return;
  if (isChapterEditorDirty()) saveChapterDraft();
}

function clearChapterDraft() {
  clearTimeout(draftTimer);
  const storyId = els.chapterStoryId.value || state.currentStory?.id;
  removeChapterDraft(storyId, els.chapterId.value || null);
  pendingChapterDraft = null;
  hideChapterDraftBanner();
  setDraftNote('');
}

function showChapterDraftBanner(draft) {
  if (!els.chDraftBanner || !els.chDraftBannerText) return;
  const time = formatDraftTime(draft.savedAt) || 'trước đó';
  els.chDraftBannerText.textContent = `Phát hiện bản nháp tự động lúc ${time} — khôi phục để viết tiếp hoặc xóa để giữ bản đã lưu trên hệ thống.`;
  els.chDraftBanner.classList.remove('hidden');
}

function hideChapterDraftBanner() {
  els.chDraftBanner?.classList.add('hidden');
}

function applyChapterDraft(draft) {
  if (!draft) return;
  suppressDraftSave = true;
  try {
    els.chapterNumber.value = draft.number || els.chapterNumber.value;
    els.chapterTitle.value = normalizeUnicode(draft.title || '');
    if (chatState.active) {
      els.chapterContent.value = normalizeUnicode(draft.content ?? '');
      chatState.messages = parseChatContent(els.chapterContent.value);
      chatState.speaker = chatState.characters[0]?.id || 'narrator';
      renderChatSpeakers();
      renderChatMessages();
      updateEditorStats();
      if (editorMode !== 'edit') renderChapterPreview();
    } else {
      // #84: khôi phục nháp đi qua applyEditorChange để còn Hoàn tác về bản gốc.
      const restoredContent = normalizeUnicode(draft.content ?? '');
      applyEditorChange(restoredContent, restoredContent.length, restoredContent.length);
    }
  } catch (e) {
    console.warn('[admin] Khôi phục nháp chương lỗi:', e);
    toast('Không khôi phục được bản nháp này.', 'error');
    return;
  } finally {
    suppressDraftSave = false;
  }
  pendingChapterDraft = null;
  hideChapterDraftBanner();
  setDraftSavedNote(draft.savedAt || Date.now());
  if (chatState.active) els.chatDraftInput?.focus();
  else els.chapterContent.focus();
  toast('Đã khôi phục bản nháp tự động.');
}

function deletePendingChapterDraft() {
  const storyId = els.chapterStoryId.value || state.currentStory?.id;
  removeChapterDraft(storyId, els.chapterId.value || null);
  pendingChapterDraft = null;
  hideChapterDraftBanner();
  setDraftNote('');
  toast('Đã xóa bản nháp tự lưu.');
}

// Chèn văn bản (đã chuẩn NFC) tại con trỏ hiện tại rồi trả focus — dùng cho
// dán chữ (#82) và chèn chip sổ tay từ khóa. Bắn sự kiện input để các luồng
// đếm từ / xem trước / lưu nháp dùng chung.
function insertTextAtCursor(el, text) {
  if (!el) return;
  // #84: dán chữ / chèn từ khóa vào khung soạn chương ghi mốc Hoàn tác tức
  // thì TRƯỚC khi sửa chữ (các ô khác như tiêu đề không dùng chung lịch sử này).
  const trackChapter = el === els.chapterContent && !chatState.active && !editorRestoring;
  if (trackChapter) beginEditorChange();
  const insert = String(text ?? '').normalize('NFC');
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? start;
  const newCursor = start + insert.length;
  try {
    if (typeof el.setRangeText === 'function') {
      el.setRangeText(insert, start, end, 'end');
    } else {
      el.value = el.value.slice(0, start) + insert + el.value.slice(end);
    }
  } catch (e) {
    console.warn('[admin] Chèn chữ tại con trỏ lỗi, thử cách thủ công:', e);
    el.value = el.value.slice(0, start) + insert + el.value.slice(end);
  }
  try {
    el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: insert }));
  } catch {
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
  try {
    el.focus();
    el.setSelectionRange(newCursor, newCursor);
  } catch { /* ô nhập không hỗ trợ đặt lại con trỏ */ }
  if (trackChapter) {
    editorCommittedSnapshot = editorSnapshot();
    updateEditorHistoryButtons();
  }
}

// ------------------------- Sổ tay Nhân vật & Thuật ngữ (#82) -------------------------
function storyGlossaryKey(storyId) {
  if (!storyId) return null;
  return `tvc_story_glossary_${storyId}`;
}

function loadStoryGlossary(storyId) {
  const key = storyGlossaryKey(storyId);
  if (!key) return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.map((term) => normalizeUnicode(term).trim().replace(/\s+/g, ' ')).filter(Boolean);
  } catch (e) {
    console.warn('[admin] Đọc sổ tay từ khóa lỗi:', e);
    return [];
  }
}

function saveStoryGlossary() {
  const storyId = state.currentStory?.id || els.chapterStoryId.value;
  const key = storyGlossaryKey(storyId);
  if (!key) return;
  try {
    localStorage.setItem(key, JSON.stringify(storyGlossary));
  } catch (e) {
    console.warn('[admin] Lưu sổ tay từ khóa lỗi:', e);
  }
}

function renderGlossaryChips() {
  const wrap = els.chGlossaryChips;
  if (!wrap) return;
  if (!storyGlossary.length) {
    wrap.innerHTML = '<span class="text-xs text-stone-400">Chưa có từ khóa nào cho truyện này.</span>';
    return;
  }
  wrap.innerHTML = storyGlossary.map((term, i) => `
    <span class="inline-flex items-center overflow-hidden rounded-full border border-[#b85c48]/35 bg-[#b85c48]/[0.07] dark:border-[#b85c48]/40 dark:bg-[#b85c48]/10">
      <button type="button" data-glossary-insert="${i}" title="Chèn “${escapeHtml(term)}” tại con trỏ"
              class="max-w-[14rem] truncate px-2.5 py-1 text-xs font-semibold text-[#b85c48] transition hover:bg-[#b85c48]/15 dark:text-[#d1745f]">${escapeHtml(term)}</button>
      <button type="button" data-glossary-remove="${i}" aria-label="Xóa từ khóa ${escapeHtml(term)}" title="Xóa từ khóa"
              class="inline-flex h-6 w-6 shrink-0 items-center justify-center text-stone-400 transition hover:text-red-600">${svgIcon('x', 'h-3 w-3')}</button>
    </span>`).join('');
}

function addGlossaryTerm(rawValue) {
  const term = normalizeUnicode(rawValue ?? els.chGlossaryInput?.value ?? '').trim().replace(/\s+/g, ' ');
  if (!term) {
    toast('Nhập tên nhân vật hoặc thuật ngữ trước khi thêm.', 'error');
    els.chGlossaryInput?.focus();
    return false;
  }
  if (storyGlossary.some((item) => item.toLowerCase() === term.toLowerCase())) {
    toast('Từ khóa này đã có trong sổ tay.', 'error');
    els.chGlossaryInput?.select();
    return false;
  }
  if (storyGlossary.length >= 100) {
    toast('Sổ tay đã đủ 100 từ khóa — xóa bớt từ cũ trước khi thêm.', 'error');
    return false;
  }
  storyGlossary.push(term);
  saveStoryGlossary();
  renderGlossaryChips();
  if (els.chGlossaryInput) {
    els.chGlossaryInput.value = '';
    els.chGlossaryInput.focus();
  }
  return true;
}

function insertGlossaryTerm(term) {
  if (chatState.active) {
    toast('Sổ tay từ khóa chỉ chèn vào khung soạn chương chữ.', 'error');
    return;
  }
  if (editorMode !== 'edit') setEditorMode('edit');
  insertTextAtCursor(els.chapterContent, term);
}

function setGlossaryOpen(open) {
  if (!els.chGlossaryBar) return;
  els.chGlossaryBar.classList.toggle('hidden', !open);
  els.chGlossaryBar.classList.toggle('flex', open);
  els.chGlossaryToggle?.setAttribute('aria-expanded', String(open));
  if (open) els.chGlossaryInput?.focus();
}

// ------------------------- Mục tiêu số từ của chương (#82) -------------------------
function renderChapterGoalButtons() {
  document.querySelectorAll('#ch-goal-bar [data-chapter-goal]').forEach((btn) => {
    const active = Number(btn.dataset.chapterGoal) === chapterWordGoal;
    btn.setAttribute('aria-pressed', String(active));
    btn.className = `rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
      active
        ? 'border-[#b85c48] bg-[#b85c48] text-white shadow-sm'
        : 'border-stone-300 hover:border-[#b85c48] hover:text-[#b85c48] dark:border-white/10 dark:text-stone-300'}`;
  });
}

function updateChapterGoal(words) {
  if (!els.chGoalFill || !els.chGoalLabel) return;
  const count = Number(words) || 0;
  const pct = chapterWordGoal > 0 ? Math.min(100, Math.round((count / chapterWordGoal) * 100)) : 0;
  const reached = count >= chapterWordGoal;
  els.chGoalFill.style.width = `${pct}%`;
  els.chGoalFill.className = `h-full transition-all duration-300 ${reached ? 'bg-[#f59e0b]' : 'bg-[#b85c48]'}`;
  els.chGoalLabel.textContent = `${count.toLocaleString('vi-VN')} / ${chapterWordGoal.toLocaleString('vi-VN')} từ`;
}

// ------------------------- Hoàn tác / Làm lại (#84) -------------------------
// Các thao tác gán thẳng textarea.value (chuẩn hóa, tách thoại, tìm & thay
// thế, chèn từ khóa, định dạng B/I/U, trích dẫn, ngắt cảnh, khởi đầu nhanh,
// khôi phục nháp, dán NFD) làm trình duyệt xóa lịch sử Undo mặc định — nên
// Phòng Sáng Tác tự giữ undoStack/redoStack (tối đa 50 bước), mỗi mốc gồm
// { value, selectionStart, selectionEnd }. Gõ phím được gom bằng debounce
// 400ms (xuống dòng ghi mốc ngay); mọi nút công cụ và dán chữ đi qua
// applyEditorChange()/beginEditorChange() để ghi mốc tức thì trước khi đổi.
// Chỉ áp dụng cho khung soạn chương chữ; Chat Builder dùng luồng riêng (#72)
// nên ở chế độ đó nút bị ẩn (cùng thanh định dạng) và việc ghi lịch sử tắt.
const EDITOR_HISTORY_LIMIT = 50;
const EDITOR_TYPING_DEBOUNCE_MS = 400;
let editorUndoStack = [];
let editorRedoStack = [];
let editorHistoryTimer = null;
let editorCommittedSnapshot = null; // mốc gần nhất đã được ghi vào lịch sử
let editorRestoring = false; // đang khôi phục từ stack — chặn ghi lịch sử

function editorSnapshot() {
  const el = els.chapterContent;
  if (!el) return { value: '', selectionStart: 0, selectionEnd: 0 };
  const len = el.value.length;
  return {
    value: el.value,
    selectionStart: Math.min(Math.max(el.selectionStart ?? len, 0), len),
    selectionEnd: Math.min(Math.max(el.selectionEnd ?? len, 0), len),
  };
}

function pushEditorUndo(snapshot) {
  if (!snapshot) return;
  const top = editorUndoStack[editorUndoStack.length - 1];
  if (top && top.value === snapshot.value) return;
  editorUndoStack.push({ ...snapshot });
  if (editorUndoStack.length > EDITOR_HISTORY_LIMIT) {
    editorUndoStack.splice(0, editorUndoStack.length - EDITOR_HISTORY_LIMIT);
  }
}

function pushEditorRedo(snapshot) {
  if (!snapshot) return;
  const top = editorRedoStack[editorRedoStack.length - 1];
  if (top && top.value === snapshot.value) return;
  editorRedoStack.push({ ...snapshot });
  if (editorRedoStack.length > EDITOR_HISTORY_LIMIT) {
    editorRedoStack.splice(0, editorRedoStack.length - EDITOR_HISTORY_LIMIT);
  }
}

function updateEditorHistoryButtons() {
  const canUndo = !chatState.active && editorUndoStack.length > 0;
  const canRedo = !chatState.active && editorRedoStack.length > 0;
  [[els.chUndo, canUndo], [els.chRedo, canRedo]].forEach(([btn, enabled]) => {
    if (!btn) return;
    btn.disabled = !enabled;
    btn.setAttribute('aria-disabled', String(!enabled));
    btn.classList.toggle('opacity-40', !enabled);
    btn.classList.toggle('pointer-events-none', !enabled);
  });
}

// Ghi mốc gõ phím đang chờ thành 1 bước Undo: được gọi khi debounce cháy,
// khi xuống dòng (Enter), hoặc ngay trước thay đổi tức thì của nút công cụ.
// Nếu có gõ phím mới sau Hoàn tác thì nhánh Làm lại tự hủy (đúng ngữ nghĩa).
function flushEditorTypingHistory() {
  clearTimeout(editorHistoryTimer);
  editorHistoryTimer = null;
  if (chatState.active || editorRestoring || !els.chapterContent) return;
  const current = editorSnapshot();
  if (editorCommittedSnapshot && current.value !== editorCommittedSnapshot.value) {
    pushEditorUndo(editorCommittedSnapshot);
    editorRedoStack = [];
  }
  editorCommittedSnapshot = current;
  updateEditorHistoryButtons();
}

function scheduleEditorHistoryRecord() {
  if (chatState.active || editorRestoring) return;
  clearTimeout(editorHistoryTimer);
  editorHistoryTimer = setTimeout(flushEditorTypingHistory, EDITOR_TYPING_DEBOUNCE_MS);
}

// Đẩy trạng thái hiện tại vào undoStack ngay trước một thay đổi tức thì.
function beginEditorChange() {
  flushEditorTypingHistory();
  if (chatState.active || editorRestoring) return;
  pushEditorUndo(editorSnapshot());
  editorRedoStack = [];
  updateEditorHistoryButtons();
}

function clampEditorSelection(pos, len) {
  const n = Number(pos);
  if (!Number.isFinite(n)) return len;
  return Math.min(Math.max(Math.round(n), 0), len);
}

// Áp dụng thay đổi tức thì cho khung soạn: ghi mốc Undo, gán giá trị mới,
// đặt lại con trỏ, rồi cập nhật đếm từ/phút đọc + xem trước + lưu nháp.
function applyEditorChange(newValue, newSelStart, newSelEnd) {
  const el = els.chapterContent;
  if (!el) return;
  const value = String(newValue ?? '').normalize('NFC');
  if (value === el.value) {
    // Không đổi nội dung (vd chuẩn hóa khi chữ đã chuẩn): chỉ đặt lại con trỏ.
    try {
      el.focus();
      el.setSelectionRange(
        clampEditorSelection(newSelStart ?? el.selectionStart ?? el.value.length, el.value.length),
        clampEditorSelection(newSelEnd ?? el.selectionEnd ?? el.value.length, el.value.length),
      );
    } catch { /* khung soạn không hỗ trợ đặt lại con trỏ */ }
    return;
  }
  const tracked = !chatState.active && !editorRestoring;
  if (tracked) beginEditorChange();
  el.value = value;
  try {
    el.focus();
    el.setSelectionRange(
      clampEditorSelection(newSelStart ?? value.length, value.length),
      clampEditorSelection(newSelEnd ?? newSelStart ?? value.length, value.length),
    );
  } catch { /* khung soạn không hỗ trợ đặt lại con trỏ */ }
  if (tracked) editorCommittedSnapshot = editorSnapshot();
  updateEditorStats();
  if (editorMode !== 'edit') renderChapterPreview();
  scheduleDraftSave();
  if (tracked) updateEditorHistoryButtons();
}

function restoreEditorSnapshot(snapshot) {
  const el = els.chapterContent;
  if (!el || !snapshot) return;
  editorRestoring = true;
  try {
    el.value = snapshot.value;
    try {
      el.focus();
      el.setSelectionRange(
        clampEditorSelection(snapshot.selectionStart, el.value.length),
        clampEditorSelection(snapshot.selectionEnd, el.value.length),
      );
    } catch { /* khung soạn không hỗ trợ đặt lại con trỏ */ }
  } catch (e) {
    console.warn('[admin] Khôi phục lịch sử soạn chương lỗi:', e);
  } finally {
    editorRestoring = false;
  }
  editorCommittedSnapshot = editorSnapshot();
  updateEditorStats();
  if (editorMode !== 'edit') renderChapterPreview();
  scheduleDraftSave();
  updateEditorHistoryButtons();
}

function undoEditorChange() {
  if (chatState.active || editorRestoring) return;
  flushEditorTypingHistory(); // ghi cả bước gõ đang chờ để Làm lại quay về được
  const previous = editorUndoStack.pop();
  if (!previous) {
    updateEditorHistoryButtons();
    return;
  }
  pushEditorRedo(editorSnapshot());
  restoreEditorSnapshot(previous);
}

function redoEditorChange() {
  if (chatState.active || editorRestoring) return;
  flushEditorTypingHistory(); // gõ phím mới sau Hoàn tác sẽ tự hủy Làm lại ở đây
  const next = editorRedoStack.pop();
  if (!next) {
    updateEditorHistoryButtons();
    return;
  }
  pushEditorUndo(editorSnapshot());
  restoreEditorSnapshot(next);
}

// Làm sạch lịch sử mỗi lần mở modal chương mới: trạng thái vừa nạp (đã chuẩn
// NFC) là mốc gốc, không Hoàn tác qua được điểm này.
function resetEditorHistory() {
  clearTimeout(editorHistoryTimer);
  editorHistoryTimer = null;
  editorUndoStack = [];
  editorRedoStack = [];
  editorRestoring = false;
  editorCommittedSnapshot = els.chapterContent ? editorSnapshot() : null;
  updateEditorHistoryButtons();
}

// Số từ + thời gian đọc ước tính cập nhật theo thời gian thực
function updateEditorStats() {
  const words = els.chapterContent.value.trim().split(/\s+/).filter(Boolean).length;
  els.chWordCount.textContent = `${words.toLocaleString('vi-VN')} từ`;
  updateChapterGoal(words);
  // #83: 0 từ -> "0 phút đọc"; còn lại luôn ~N phút với N = max(1, ceil(words/220))
  // (tuyệt đối không dính dấu "-" hay placeholder "—" vào số phút).
  els.chReadTime.textContent = !words
    ? '0 phút đọc'
    : `~${Math.max(1, Math.ceil(words / WORDS_PER_MINUTE))} phút đọc`;
}

// Chuẩn hóa toàn bộ chương (utils.normalizeChapterText): NFC ghép dấu,
// ngoặc kép cong, … thay ..., xóa khoảng trắng thừa, đoạn cách 1 dòng trống.
function normalizeParagraphs(text) {
  return normalizeChapterText(text);
}

// Chuẩn hóa NFC tại chỗ cho ô nhập, giữ nguyên vị trí con trỏ (kể cả khi
// ký tự ghép dấu làm thay đổi độ dài chuỗi trước con trỏ).
function normalizeFieldValue(el) {
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? start;
  const normalized = el.value.normalize('NFC');
  if (normalized === el.value) return;
  const newStart = el.value.slice(0, start).normalize('NFC').length;
  const delta = newStart - start;
  el.value = normalized;
  try { el.setSelectionRange(newStart, Math.max(newStart, end + delta)); } catch { /* input không hỗ trợ chọn vùng */ }
}

// Xem trước đúng định dạng trang đọc: **đậm** *nghiêng* __gạch chân__,
// trích dẫn >, dải phân cảnh --- (renderContentHtml dùng chung với read.js).
// Dán chữ vào tiêu đề/khung soạn: ép NFC ngay tại thời điểm dán và chèn tại
// con trỏ (thay vì dán thô rồi mới sửa ở input sau) — hết vỡ dấu tổ hợp NFD (#82).
function bindNfcPaste(el) {
  if (!el || el.dataset.nfcPasteBound === '1') return;
  el.dataset.nfcPasteBound = '1';
  el.addEventListener('paste', (e) => {
    const text = e.clipboardData?.getData('text/plain');
    if (!text) return;
    e.preventDefault();
    insertTextAtCursor(el, text);
    normalizeFieldValue(el);
    // #84: mốc Hoàn tác bám theo giá trị sau chuẩn hóa NFC tại chỗ của khung soạn.
    if (el === els.chapterContent && !chatState.active && !editorRestoring) {
      editorCommittedSnapshot = editorSnapshot();
    }
  });
}
bindNfcPaste(els.chapterTitle);
bindNfcPaste(els.chapterContent);

function renderChapterPreview() {
  const title = normalizeUnicode(els.chapterTitle.value).trim() || `Chương ${els.chapterNumber.value}`;
  els.chapterPreview.innerHTML = `
    <h2 class="text-2xl font-bold text-stone-900 dark:text-white">${escapeHtml(title)}</h2>
    <div class="mt-4 text-stone-700 dark:text-stone-200">
      ${renderContentHtml(els.chapterContent.value)}
    </div>`;
}

function setEditorMode(mode) {
  editorMode = mode;
  const split = mode === 'split';
  // #83: đánh dấu mode lên vùng thân + wrap để CSS mobile cho phép cuộn tổng
  // duy nhất ở Chia đôi/Xem trước nhỏ màn hình (còn lại thân overflow-hidden,
  // chỉ khung viết tự cuộn).
  if (els.chEditorWrap) els.chEditorWrap.dataset.editorMode = mode;
  if (els.chEditorBody) els.chEditorBody.dataset.editorMode = mode;
  els.chapterContent.classList.toggle('hidden', mode === 'preview');
  els.chapterPreview.classList.toggle('hidden', mode === 'edit');
  // Chia đôi: trái viết — phải xem trước (CSS .ch-split ở admin.html, chỉ lg)
  els.chEditorWrap.classList.toggle('ch-split', split);
  els.chPreviewToggle.innerHTML = mode === 'preview'
    ? `${svgIcon('pen', 'h-3.5 w-3.5')} Soạn thảo`
    : `${svgIcon('eye', 'h-3.5 w-3.5')} Xem trước`;
  els.chSplitToggle.style.borderColor = split ? '#b85c48' : '';
  els.chSplitToggle.style.color = split ? '#b85c48' : '';
  els.chSplitToggle.style.backgroundColor = split ? 'rgba(184,92,72,.10)' : '';
  if (mode !== 'edit') renderChapterPreview();
}

// ============================================================
// TRUYỆN CHAT — Chat Builder trong modal chương (Decision #72)
// Chỉ bật khi state.currentStory.story_type === 'chat': ẩn khung soạn văn
// bản thường, hiện builder (quản lý nhân vật + nhập thoại nhanh + sửa trực
// tiếp từng bong bóng). Danh sách thoại luôn được mirror vào textarea ẩn
// dạng chuỗi JSON để luồng lưu chương dùng chung.
// ============================================================

const chatState = {
  active: false,
  characters: [],   // [{ id, name, side, color }]
  messages: [],     // [{ id, type, character_id, text }]
  speaker: 'narrator', // character_id | 'narrator' | 'system'
  pendingAvatarBlob: null,   // ảnh đại diện đang chờ gắn cho nhân vật mới (#77)
  pendingAvatarUrl: null,    // object URL xem trước của pendingAvatarBlob
  avatarTargetId: null,      // character_id đang chọn ảnh | '__new__' | null
};

function chatCharacterById(id) {
  return chatState.characters.find((c) => c.id === id) || null;
}

function serializeChatState() {
  return serializeChatContent(chatState.messages);
}

function syncChatTextarea() {
  if (!chatState.active || !els.chapterContent) return;
  els.chapterContent.value = serializeChatState();
  scheduleDraftSave();
}

function setChatBuilderMode(isChat) {
  els.chatBuilder?.classList.toggle('hidden', !isChat);
  if (isChat) {
    [els.chapterContent, els.chapterPreview, els.chStarterBar, els.chFormatBar, els.chFindBar,
     els.chNormalize, els.chSplitDialogue, els.chGlossaryToggle, els.chGlossaryBar, els.chGoalBar,
     els.chFindToggle, els.chSplitToggle, els.chFocusToggle, els.chPreviewToggle, els.chAiBar]
      .forEach((el) => el?.classList.add('hidden'));
    els.aiPanel?.classList.add('hidden'); // panel AI chỉ thuộc soạn thường (#114)
    els.chEditorWrap?.classList.remove('ch-split');
  } else {
    // Khôi phục đúng trạng thái soạn thường (setEditorMode lo phần edit/preview/split);
    // thanh sổ tay từ khóa giữ trạng thái đóng mặc định mỗi lần mở modal (openChapterModal lo).
    [els.chStarterBar, els.chFormatBar, els.chFindBar,
     els.chNormalize, els.chSplitDialogue, els.chGlossaryToggle, els.chGoalBar,
     els.chFindToggle, els.chFocusToggle, els.chAiBar]
      .forEach((el) => el?.classList.remove('hidden'));
    setEditorMode(editorMode);
  }
  // #84: nút Hoàn tác/Làm lại nằm trong thanh định dạng (ẩn ở chế độ Chat) —
  // đồng bộ lại trạng thái mờ/khóa theo stack sau mỗi lần chuyển chế độ.
  updateEditorHistoryButtons();
}

// Vòng tròn avatar nhân vật (#77): có ảnh -> ảnh đè lên nền màu (ảnh lỗi tự
// ẩn lộ chữ cái đầu tên), chưa có ảnh -> chữ cái đầu trên nền màu nhân vật.
function chatAvatarHtml(c, sizeCls = 'h-9 w-9') {
  const ch = c || {};
  const initial = escapeHtml((ch.name || '?').trim().charAt(0).toUpperCase() || '?');
  const color = escapeHtml(ch.color || '#b85c48');
  if (ch.avatar_url) {
    return `<span class="relative flex ${sizeCls} shrink-0 items-center justify-center overflow-hidden rounded-full text-xs font-bold text-white ring-1 ring-black/10" style="background:${color}">${initial}<img src="${escapeHtml(ch.avatar_url)}" alt="" loading="lazy" decoding="async" class="absolute inset-0 h-full w-full object-cover" onerror="this.remove()" /></span>`;
  }
  return `<span class="flex ${sizeCls} shrink-0 items-center justify-center rounded-full text-xs font-bold text-white ring-1 ring-black/10" style="background:${color}">${initial}</span>`;
}

function renderChatCast() {
  if (!els.chatCastList) return;
  els.chatCastList.innerHTML = chatState.characters.length
    ? chatState.characters.map((c) => `
      <div class="flex items-center gap-2 rounded-lg border border-stone-200 px-2.5 py-1.5 dark:border-white/10">
        <button type="button" data-chat-avatar-for="${escapeHtml(c.id)}" title="Đổi ảnh đại diện" aria-label="Chọn ảnh đại diện cho ${escapeHtml(c.name)}" class="shrink-0 rounded-full transition hover:opacity-80 focus:outline-none focus:ring-2 focus:ring-[#b85c48]/50">${chatAvatarHtml(c)}</button>
        <span class="min-w-0 flex-1 truncate text-sm text-stone-700 dark:text-stone-200">${escapeHtml(c.name)}</span>
        <span class="shrink-0 rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-semibold text-stone-500 dark:bg-white/10 dark:text-stone-300">${c.side === 'right' ? 'Bên phải' : 'Bên trái'}</span>
        <button type="button" data-chat-del-char="${escapeHtml(c.id)}" aria-label="Xóa nhân vật ${escapeHtml(c.name)}" title="Xóa nhân vật"
                class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-red-600 transition hover:bg-red-50 dark:hover:bg-red-950">
          ${svgIcon('trash', 'h-3.5 w-3.5')}
        </button>
      </div>`).join('')
    : '<p class="text-xs text-stone-400">Chưa có nhân vật nào — thêm nhân vật đầu tiên bên dưới.</p>';
}

function renderChatSpeakers() {
  if (!els.chatSpeakers) return;
  const btnCls = (selected) => `inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
    selected
      ? 'border-[#b85c48] bg-[#b85c48] text-white shadow-sm'
      : 'border-stone-300 text-stone-600 hover:border-[#b85c48] hover:text-[#b85c48] dark:border-white/15 dark:text-stone-300'}`;
  const charBtns = chatState.characters.map((c) => `
    <button type="button" data-chat-speaker="${escapeHtml(c.id)}" class="${btnCls(chatState.speaker === c.id)}">
      <span class="h-2.5 w-2.5 shrink-0 rounded-full" style="background:${escapeHtml(c.color || '#b85c48')}"></span>
      ${escapeHtml(c.name)}
    </button>`).join('');
  els.chatSpeakers.innerHTML = `
    ${charBtns}
    <button type="button" data-chat-speaker="narrator" class="${btnCls(chatState.speaker === 'narrator')} italic">Dẫn chuyện</button>
    <button type="button" data-chat-speaker="system" class="${btnCls(chatState.speaker === 'system')}">Hệ thống</button>`;
}

function chatMessageMeta(m) {
  if (m.type === 'narrator') return { label: 'Dẫn chuyện', side: 'center', color: null };
  if (m.type === 'system') return { label: 'Hệ thống', side: 'center', color: null };
  const ch = chatCharacterById(m.character_id);
  return { label: ch?.name || 'Nhân vật', side: ch?.side === 'right' ? 'right' : 'left', color: ch?.color || null };
}

function renderChatMessages(focusIndex = null) {
  if (!els.chatMessagesList) return;
  els.chatEmpty?.classList.toggle('hidden', chatState.messages.length > 0);
  els.chatMessagesList.innerHTML = chatState.messages.map((m, i) => {
    const meta = chatMessageMeta(m);
    const align = meta.side === 'right' ? 'justify-end' : meta.side === 'center' ? 'justify-center' : 'justify-start';
    const ctrlBtn = (act, title, icon) => `
      <button type="button" data-chat-act="${act}" data-chat-index="${i}" title="${title}" aria-label="${title}"
              class="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-stone-300 text-stone-500 transition hover:border-[#b85c48] hover:text-[#b85c48] disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/15 dark:text-stone-300"
              ${act === 'up' && i === 0 ? 'disabled' : ''}${act === 'down' && i === chatState.messages.length - 1 ? 'disabled' : ''}>
        ${svgIcon(icon, 'h-4 w-4')}
      </button>`;
    const avatarHtml = m.type === 'dialogue' ? chatAvatarHtml(chatCharacterById(m.character_id)) : '';
    return `
      <div class="flex ${align}" data-chat-row="${i}">
        <div class="flex w-full max-w-[92%] items-start gap-2 sm:max-w-[82%] ${meta.side === 'right' ? 'flex-row-reverse' : ''}">
          ${avatarHtml}
          <div class="min-w-0 flex-1">
          <p class="flex items-center gap-1.5 text-[11px] font-semibold text-stone-400 ${meta.side === 'right' ? 'justify-end' : meta.side === 'center' ? 'justify-center' : ''}">
            ${meta.color ? `<span class="h-2.5 w-2.5 shrink-0 rounded-full" style="background:${escapeHtml(meta.color)}"></span>` : ''}
            ${escapeHtml(meta.label)}
          </p>
          <textarea data-chat-text="${i}" rows="2" maxlength="2000" aria-label="Lời thoại ${i + 1}" placeholder="Nhập lời thoại..."
                    class="mt-1 w-full resize-y rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-stone-800 placeholder:text-stone-400 focus:border-[#b85c48] focus:outline-none focus:ring-2 focus:ring-[#b85c48]/40 dark:border-white/10 dark:bg-white/5 dark:text-stone-100">${escapeHtml(m.text)}</textarea>
          <div class="mt-1 flex gap-1 ${meta.side === 'right' ? 'justify-end' : meta.side === 'center' ? 'justify-center' : ''}">
            ${ctrlBtn('up', 'Lên', 'arrowUp')}
            ${ctrlBtn('down', 'Xuống', 'arrowDown')}
            ${ctrlBtn('insert', 'Chèn thêm bên dưới', 'plus')}
            ${ctrlBtn('del', 'Xóa', 'trash')}
          </div>
          </div>
        </div>
      </div>`;
  }).join('');
  syncChatTextarea();
  if (focusIndex !== null && focusIndex >= 0 && focusIndex < chatState.messages.length) {
    const ta = els.chatMessagesList.querySelector(`[data-chat-text="${focusIndex}"]`);
    if (ta) {
      ta.focus();
      try { const end = ta.value.length; ta.setSelectionRange(end, end); } catch { /* bỏ qua */ }
    }
  }
}

async function initChatBuilder(chapter) {
  const isChat = state.currentStory?.story_type === 'chat';
  setChatPastePanelOpen(false); // (#128) mỗi chương: đóng khung dán kịch bản cũ
  if (els.chatPasteInput) els.chatPasteInput.value = '';
  chatState.active = isChat;
  resetPendingNewAvatar();
  setChatBuilderMode(isChat);
  if (!isChat) {
    chatState.characters = [];
    chatState.messages = [];
    return;
  }
  const { characters, error } = await fetchStoryCharacters(state.currentStory.id);
  if (error) {
    console.warn('[admin] Không tải được dàn nhân vật truyện chat:', error);
    toast('Không tải được dàn nhân vật — kiểm tra đã chạy sql/chat_stories.sql chưa.', 'error');
  }
  // Tên nhân vật + thoại từ DB cũng ép NFC ngay khi nạp (#83) — chương cũ lưu
  // NFD sẽ hiển thị dấu chuẩn trong Chat Builder; parseChatContent cũng tự NFC từng thoại.
  chatState.characters = (characters ?? []).map((c) => ({ ...c, name: normalizeUnicode(c?.name || '') }));
  chatState.messages = parseChatContent(normalizeUnicode(els.chapterContent.value || chapter?.content || ''));
  chatState.speaker = chatState.characters[0]?.id || 'narrator';
  renderChatCast();
  renderChatSpeakers();
  renderChatMessages();
}

async function addChatCharacter() {
  const name = els.chatCastName?.value.trim() || '';
  if (!name) {
    toast('Nhập tên nhân vật trước khi thêm.', 'error');
    els.chatCastName?.focus();
    return;
  }
  if (els.chatCastAdd) els.chatCastAdd.disabled = true;
  try {
    const { character, error } = await createStoryCharacter({
      story_id: state.currentStory.id,
      name,
      side: els.chatCastSide?.value || 'left',
      color: els.chatCastColor?.value || '#b85c48',
      sort_order: chatState.characters.length,
    });
    if (error) {
      toast(`Lỗi thêm nhân vật: ${error.message}`, 'error');
      return;
    }
    const created = character || {
      id: makeChatMessageId(), name,
      side: els.chatCastSide?.value || 'left',
      color: els.chatCastColor?.value || '#b85c48',
    };
    chatState.characters.push(created);
    // Avatar đã chọn ở form: tải lên Storage + gắn vào nhân vật vừa tạo (#77)
    if (chatState.pendingAvatarBlob) {
      try {
        const { url: avatarUrl, error: upErr } = await uploadCharacterAvatar(chatState.pendingAvatarBlob, state.currentStory.id, created.id);
        if (!upErr && avatarUrl) {
          const { character: upd, error: updErr } = await updateStoryCharacter(created.id, { avatar_url: avatarUrl });
          if (!updErr) created.avatar_url = upd?.avatar_url || avatarUrl;
          else {
            console.warn('[admin] Gắn avatar nhân vật lỗi, dọn file vừa tải:', updErr);
            deleteCharacterAvatarByUrl(avatarUrl);
          }
        } else if (upErr) {
          console.warn('[admin] Tải avatar nhân vật lỗi:', upErr);
        }
      } finally {
        resetPendingNewAvatar();
      }
    }
    chatState.speaker = created.id;
    if (els.chatCastName) els.chatCastName.value = '';
    renderChatCast();
    renderChatSpeakers();
    els.chatCastName?.focus();
  } finally {
    if (els.chatCastAdd) els.chatCastAdd.disabled = false;
  }
}

async function deleteChatCharacter(id) {
  const target = chatCharacterById(id);
  if (!target) return;
  const ok = await confirmAction(`Xóa nhân vật "${target.name}"? Các thoại của nhân vật này vẫn giữ nguyên nội dung.`);
  if (!ok) return;
  const { error } = await deleteStoryCharacter(id);
  if (error) {
    toast(`Lỗi xóa nhân vật: ${error.message}`, 'error');
    return;
  }
  if (target.avatar_url) deleteCharacterAvatarByUrl(target.avatar_url); // dọn rác Storage (#77)
  chatState.characters = chatState.characters.filter((c) => c.id !== id);
  if (chatState.speaker === id) chatState.speaker = chatState.characters[0]?.id || 'narrator';
  renderChatCast();
  renderChatSpeakers();
  renderChatMessages();
}

// Nén ảnh đại diện nhân vật: crop vuông giữa tâm -> 160x160 (WebP 0.8,
// trình duyệt không xuất WebP được thì fallback JPEG). Promise<Blob>.
function compressCharacterAvatar(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const SIZE = 160;
        const canvas = document.createElement('canvas');
        canvas.width = SIZE;
        canvas.height = SIZE;
        const ctx = canvas.getContext('2d');
        const side = Math.min(img.naturalWidth, img.naturalHeight);
        const sx = Math.round((img.naturalWidth - side) / 2);
        const sy = Math.round((img.naturalHeight - side) / 2);
        ctx.drawImage(img, sx, sy, side, side, 0, 0, SIZE, SIZE);
        URL.revokeObjectURL(url);
        canvas.toBlob((blob) => {
          if (blob) { resolve(blob); return; }
          canvas.toBlob((jpg) => {
            if (jpg) resolve(jpg);
            else reject(new Error('Không nén được ảnh đã chọn.'));
          }, 'image/jpeg', 0.85);
        }, 'image/webp', 0.8);
      } catch (e) {
        URL.revokeObjectURL(url);
        reject(e);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Không đọc được ảnh đã chọn.'));
    };
    img.src = url;
  });
}

function updateNewAvatarPreview() {
  const el = els.chatCastAvatarPreview;
  if (!el) return;
  el.innerHTML = chatState.pendingAvatarUrl
    ? `<img src="${chatState.pendingAvatarUrl}" alt="" decoding="async" class="h-full w-full object-cover" />`
    : svgIcon('image', 'h-4 w-4');
}

function resetPendingNewAvatar() {
  if (chatState.pendingAvatarUrl) URL.revokeObjectURL(chatState.pendingAvatarUrl);
  chatState.pendingAvatarBlob = null;
  chatState.pendingAvatarUrl = null;
  updateNewAvatarPreview();
}

function pickCharacterAvatar(targetId) {
  chatState.avatarTargetId = targetId; // character_id | '__new__'
  els.chatCastFile?.click();
}

// Xử lý file ảnh vừa chọn (#77): nhân vật mới -> giữ Blob chờ gắn lúc thêm;
// nhân vật đã tạo -> tải lên ngay, gắn vào DB rồi xóa file cũ trên Storage.
async function handleCharacterAvatarFile(file) {
  if (!file) return;
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
    toast('Ảnh đại diện chỉ chấp nhận JPG, PNG hoặc WebP.', 'error');
    return;
  }
  if (file.size > 2 * 1024 * 1024) {
    toast('Ảnh đại diện tối đa 2MB. Vui lòng chọn ảnh nhỏ hơn.', 'error');
    return;
  }
  let blob;
  try {
    blob = await compressCharacterAvatar(file);
  } catch (e) {
    toast(`Không xử lý được ảnh: ${e.message}`, 'error');
    return;
  }

  const targetId = chatState.avatarTargetId;
  chatState.avatarTargetId = null;
  if (targetId === '__new__') {
    if (chatState.pendingAvatarUrl) URL.revokeObjectURL(chatState.pendingAvatarUrl);
    chatState.pendingAvatarBlob = blob;
    chatState.pendingAvatarUrl = URL.createObjectURL(blob);
    updateNewAvatarPreview();
    return;
  }

  const ch = chatCharacterById(targetId);
  if (!ch) return;
  const { url, error } = await uploadCharacterAvatar(blob, state.currentStory.id, ch.id);
  if (error || !url) {
    toast(`Lỗi tải ảnh lên: ${error?.message || 'không rõ'}`, 'error');
    return;
  }
  const { character: upd, error: updErr } = await updateStoryCharacter(ch.id, { avatar_url: url });
  if (updErr) {
    console.warn('[admin] Cập nhật avatar nhân vật lỗi, dọn file vừa tải:', updErr);
    deleteCharacterAvatarByUrl(url);
    toast(`Lỗi lưu ảnh đại diện: ${updErr.message}`, 'error');
    return;
  }
  const oldUrl = ch.avatar_url;
  ch.avatar_url = upd?.avatar_url || url;
  if (oldUrl && oldUrl !== ch.avatar_url) deleteCharacterAvatarByUrl(oldUrl); // dọn rác Storage
  renderChatCast();
  renderChatMessages();
  toast('Đã cập nhật ảnh đại diện nhân vật.');
}

function addChatMessage() {
  const text = normalizeUnicode(els.chatDraftInput?.value || '').trim();
  if (!text) {
    els.chatDraftInput?.focus();
    return;
  }
  const speaker = chatState.speaker;
  const msg = (speaker === 'narrator' || speaker === 'system')
    ? { id: makeChatMessageId(), type: speaker, character_id: null, text }
    : { id: makeChatMessageId(), type: 'dialogue', character_id: speaker, text };
  chatState.messages.push(msg);
  if (els.chatDraftInput) els.chatDraftInput.value = '';
  renderChatMessages(chatState.messages.length - 1);
  els.chatMessagesList?.querySelector(`[data-chat-row="${chatState.messages.length - 1}"]`)
    ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  els.chatDraftInput?.focus();
}

// Bảng màu Cast sẵn có (#128) — đồng bộ đúng 8 ô màu trong admin.html để
// nhân vật tự tạo khi dán kịch bản dùng đúng palette của Chat Builder.
const CHAT_PASTE_COLORS = ['#b85c48', '#f59e0b', '#3b82f6', '#10b981', '#8b5cf6', '#ec4899', '#14b8a6', '#f43f5e'];

function setChatPastePanelOpen(open) {
  els.chatPastePanel?.classList.toggle('hidden', !open);
  els.chatPasteToggle?.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (open) els.chatPasteInput?.focus();
}

// Dán kịch bản nhanh (#128): mỗi dòng không rỗng -> 1 bong bóng nối vào
// cuối Danh sách thoại:
//  - "[Hệ thống] Nội dung" / "Hệ thống: Nội dung" -> tin system
//  - "Tên nhân vật: Lời thoại" (tên hợp lệ ở đầu dòng) -> thoại của nhân
//    vật khớp tên trong Cast, không phân biệt hoa/thường; chưa có thì tự
//    tạo nhân vật mới vào Cast (màu theo bảng màu sẵn có, Trái/Phải xen
//    kẽ theo thứ tự cast hiện tại) rồi mới tạo thoại
//  - còn lại -> dẫn chuyện (narrator)
async function convertPastedChatScript() {
  const raw = normalizeUnicode(els.chatPasteInput?.value || '');
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) {
    toast('Dán kịch bản vào ô trên rồi bấm Chuyển thành thoại.', 'error');
    els.chatPasteInput?.focus();
    return;
  }
  const applyBtn = els.chatPasteApply;
  if (applyBtn) applyBtn.disabled = true;
  const newMessages = [];
  let createdCount = 0;
  try {
    for (const line of lines) {
      const systemMatch = line.match(/^\[\s*hệ thống\s*\]\s*(.+)$/i) || line.match(/^hệ thống\s*:\s*(.+)$/i);
      if (systemMatch) {
        newMessages.push({ id: makeChatMessageId(), type: 'system', character_id: null, text: systemMatch[1].trim().slice(0, 2000) });
        continue;
      }
      const dialogueMatch = line.match(/^([^:]{1,60}?)\s*:\s*(.+)$/);
      const speakerName = dialogueMatch?.[1]?.trim() || '';
      const dialogueText = dialogueMatch?.[2]?.trim() || '';
      // "Tên hợp lệ": có chữ cái, không lẫn dấu câu kết câu, có lời thoại theo sau
      const isValidSpeaker = speakerName.length > 0
        && /\p{L}/u.test(speakerName)
        && !/[.!?;,]/.test(speakerName)
        && !speakerName.startsWith('[');
      if (dialogueMatch && isValidSpeaker && dialogueText) {
        let character = chatState.characters.find((c) => c.name.toLowerCase() === speakerName.toLowerCase()) || null;
        if (!character) {
          const side = chatState.characters.length % 2 === 0 ? 'left' : 'right';
          const color = CHAT_PASTE_COLORS[chatState.characters.length % CHAT_PASTE_COLORS.length];
          let created = null;
          try {
            const { character: saved, error } = await createStoryCharacter({
              story_id: state.currentStory.id, name: speakerName, side, color,
              sort_order: chatState.characters.length,
            });
            if (error) console.warn('[admin] Tự tạo nhân vật khi dán kịch bản lỗi, giữ bản cục bộ:', error);
            created = saved || null;
          } catch (e) {
            console.warn('[admin] Tự tạo nhân vật khi dán kịch bản lỗi, giữ bản cục bộ:', e);
          }
          character = created || { id: makeChatMessageId(), name: speakerName, side, color };
          chatState.characters.push(character);
          createdCount += 1;
        }
        newMessages.push({ id: makeChatMessageId(), type: 'dialogue', character_id: character.id, text: dialogueText.slice(0, 2000) });
        continue;
      }
      newMessages.push({ id: makeChatMessageId(), type: 'narrator', character_id: null, text: line.slice(0, 2000) });
    }
  } finally {
    if (applyBtn) applyBtn.disabled = false;
  }
  if (!newMessages.length) return;
  chatState.messages.push(...newMessages);
  if (els.chatPasteInput) els.chatPasteInput.value = '';
  setChatPastePanelOpen(false);
  renderChatCast();
  renderChatSpeakers();
  renderChatMessages();
  els.chatMessagesList?.querySelector(`[data-chat-row="${chatState.messages.length - 1}"]`)
    ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  toast(createdCount
    ? `Đã thêm ${newMessages.length} thoại và tạo ${createdCount} nhân vật mới.`
    : `Đã thêm ${newMessages.length} thoại vào danh sách.`);
}

els.chatPasteToggle?.addEventListener('click', () => {
  setChatPastePanelOpen(!!els.chatPastePanel?.classList.contains('hidden'));
});
els.chatPasteApply?.addEventListener('click', convertPastedChatScript);
els.chatPasteInput?.addEventListener('input', () => normalizeFieldValue(els.chatPasteInput));
if (els.chatPasteInput) bindNfcPaste(els.chatPasteInput);

els.chatCastAdd?.addEventListener('click', addChatCharacter);
els.chatCastAvatarPick?.addEventListener('click', () => pickCharacterAvatar('__new__'));
els.chatCastFile?.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  handleCharacterAvatarFile(file);
});
updateNewAvatarPreview();
els.chatCastName?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); addChatCharacter(); }
});
document.getElementById('chat-cast-palette')?.addEventListener('click', (e) => {
  const swatch = e.target.closest('[data-chat-color]');
  if (swatch && els.chatCastColor) els.chatCastColor.value = swatch.dataset.chatColor;
});
els.chatCastList?.addEventListener('click', (e) => {
  const av = e.target.closest('[data-chat-avatar-for]');
  if (av) { pickCharacterAvatar(av.dataset.chatAvatarFor); return; }
  const del = e.target.closest('[data-chat-del-char]');
  if (del) deleteChatCharacter(del.dataset.chatDelChar);
});
els.chatSpeakers?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-chat-speaker]');
  if (!btn) return;
  chatState.speaker = btn.dataset.chatSpeaker;
  renderChatSpeakers();
  els.chatDraftInput?.focus();
});
els.chatDraftInput?.addEventListener('input', () => normalizeFieldValue(els.chatDraftInput));
bindNfcPaste(els.chatDraftInput);
els.chatDraftInput?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); addChatMessage(); }
});
els.chatAddMsg?.addEventListener('click', addChatMessage);
els.chatMessagesList?.addEventListener('input', (e) => {
  const ta = e.target.closest('[data-chat-text]');
  if (!ta) return;
  if (!e.isComposing) normalizeFieldValue(ta);
  const idx = Number(ta.dataset.chatText);
  if (chatState.messages[idx]) {
    chatState.messages[idx].text = ta.value;
    syncChatTextarea();
  }
});
els.chatMessagesList?.addEventListener('compositionend', (e) => {
  const ta = e.target.closest('[data-chat-text]');
  if (!ta) return;
  normalizeFieldValue(ta);
  const idx = Number(ta.dataset.chatText);
  if (chatState.messages[idx]) {
    chatState.messages[idx].text = ta.value;
    syncChatTextarea();
  }
});
els.chatMessagesList?.addEventListener('paste', (e) => {
  const ta = e.target.closest('[data-chat-text]');
  if (!ta) return;
  const text = e.clipboardData?.getData('text/plain');
  if (!text) return;
  e.preventDefault();
  insertTextAtCursor(ta, text);
  normalizeFieldValue(ta);
});
els.chatMessagesList?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-chat-act]');
  if (!btn || btn.disabled) return;
  const idx = Number(btn.dataset.chatIndex);
  const msgs = chatState.messages;
  if (!msgs[idx]) return;
  const act = btn.dataset.chatAct;
  if (act === 'up' && idx > 0) {
    [msgs[idx - 1], msgs[idx]] = [msgs[idx], msgs[idx - 1]];
    renderChatMessages(idx - 1);
  } else if (act === 'down' && idx < msgs.length - 1) {
    [msgs[idx + 1], msgs[idx]] = [msgs[idx], msgs[idx + 1]];
    renderChatMessages(idx + 1);
  } else if (act === 'insert') {
    msgs.splice(idx + 1, 0, { ...msgs[idx], id: makeChatMessageId(), text: '' });
    renderChatMessages(idx + 1);
  } else if (act === 'del') {
    msgs.splice(idx, 1);
    renderChatMessages(Math.min(idx, msgs.length - 1));
  }
});

async function openChapterModal(chapterId) {
  let chapter = null;
  if (chapterId) {
    const { chapter: found, error } = await fetchChapterById(chapterId);
    if (error || !found) {
      toast('Không tìm thấy chương.', 'error');
      return;
    }
    chapter = found;
  }

  const nextNumber = state.chapters.length
    ? Math.max(...state.chapters.map((c) => c.chapter_number)) + 1
    : 1;

  els.chapterModalTitle.textContent = chapter ? 'Sửa chương' : 'Soạn chương mới';
  els.chapterId.value = chapter?.id || '';
  els.chapterStoryId.value = state.currentStory.id;

  // Nạp bản gốc lên hệ thống (đã chuẩn NFC); nháp tự lưu mới hơn + khác bản
  // gốc thì KHÔNG tự ghi đè — hiện banner để người dùng chọn Khôi phục/Xóa (#82).
  suppressDraftSave = true;
  try {
    const original = {
      number: chapter?.chapter_number ?? nextNumber,
      title: normalizeUnicode(chapter?.title || ''),
      content: normalizeUnicode(chapter?.content || ''),
    };
    els.chapterNumber.value = original.number;
    els.chapterTitle.value = original.title;
    els.chapterContent.value = original.content;
    els.chapterFormError.classList.add('hidden');

    storyGlossary = loadStoryGlossary(state.currentStory.id);
    renderGlossaryChips();
    setGlossaryOpen(false);
    setDraftNote('');
    hideChapterDraftBanner();
    resetAiChapterPanel();

    const draft = loadChapterDraftFor(state.currentStory.id, chapter?.id || null);
    pendingChapterDraft = null;
    if (isPendingChapterDraft(draft, original, chapter)) {
      pendingChapterDraft = draft;
      showChapterDraftBanner(draft);
    } else if (draft) {
      // Nháp trùng nội dung gốc hoặc cũ hơn bản trên hệ thống: dọn silently.
      removeChapterDraft(state.currentStory.id, chapter?.id || null);
    }

    setEditorMode('edit');
    // Truyện chat: ẩn khung soạn thường, hiện Chat Builder + tải dàn nhân vật
    await initChatBuilder(chapter);
    // Baseline = trạng thái editor ngay sau khi nạp xong (với truyện chat là
    // JSON đã serialize lại) để dirty-check không báo nhầm khi chưa gõ chữ nào.
    chapterEditorBaseline = snapshotChapterFields();
    // #84: lịch sử Hoàn tác/Làm lại bắt đầu lại từ bản vừa nạp (đã chuẩn NFC).
    resetEditorHistory();
    updateEditorStats();
    openModal('chapter-modal');
    if (chatState.active) els.chatDraftInput?.focus();
    else els.chapterContent.focus();
  } finally {
    suppressDraftSave = false;
  }
}

// ============================================================
// TRỢ LÝ BÚT PHÁP AI (#114) — gọi Pages Function /api/ai-assistant
// (Gemini proxy phía server, khóa API không nằm ở client). Mọi lỗi
// đều êm: console.warn + thông báo inline gọn, không chặn luồng
// soạn thảo / lưu truyện. Chèn kết quả qua insertTextAtCursor nên
// tự động ké theo Hoàn tác (#84) + lưu nháp + đếm từ như gõ tay.
// ============================================================

const AI_FRIENDLY_ERROR = 'Trợ lý AI đang tạm nghỉ hoặc chưa cấu hình khóa API, vui lòng thử lại sau.';
const AI_CALL_TIMEOUT_MS = 20000;
const aiSynopsisState = { busy: false, applied: false, prevDescription: '' };
const aiChapterState = { busy: false, mode: null, text: '', rangeStart: 0, rangeEnd: 0, polishSource: 'last', lastMode: null };

function aiErrorMessage(e) {
  if (e?.name === 'AbortError') return AI_FRIENDLY_ERROR;
  return String(e?.message || AI_FRIENDLY_ERROR);
}

async function callAiAssistant(payload) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_CALL_TIMEOUT_MS);
  try {
    const res = await fetch('/api/ai-assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    let data = null;
    try { data = await res.json(); } catch { /* môi trường chưa bật Pages Functions */ }
    if (!res.ok || !data?.ok || !String(data.text || '').trim()) {
      throw new Error(String(data?.error || AI_FRIENDLY_ERROR));
    }
    return String(data.text).trim();
  } finally {
    clearTimeout(timer);
  }
}

function setAiButtonBusy(btn, busy, busyLabel) {
  if (!btn) return;
  if (busy) {
    btn.dataset.aiOrigHtml = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `${svgIcon('refresh', 'h-3.5 w-3.5 animate-spin')} ${escapeHtml(busyLabel || 'Đang xử lý…')}`;
  } else {
    btn.disabled = false;
    if (btn.dataset.aiOrigHtml) btn.innerHTML = btn.dataset.aiOrigHtml;
  }
}

// ---------- AI Gợi ý văn án (modal truyện) ----------

function resetAiSynopsisPanel() {
  aiSynopsisState.applied = false;
  aiSynopsisState.prevDescription = '';
  els.storyAiPanel?.classList.add('hidden');
  if (els.storyAiApply) els.storyAiApply.textContent = 'Áp dụng vào ô giới thiệu';
  if (els.storyAiResult) els.storyAiResult.textContent = '';
  showStoryAiMsg('');
}

function showStoryAiMsg(msg) {
  if (!els.storyAiMsg) return;
  els.storyAiMsg.textContent = msg || '';
  els.storyAiMsg.classList.toggle('hidden', !msg);
}

async function requestAiSynopsis() {
  if (aiSynopsisState.busy) return;
  const title = (els.storyTitle?.value || '').trim();
  const genre = els.storyGenre?.value || '';
  const idea = (els.storyDescription?.value || '').trim();
  if (!title && !idea) {
    showStoryAiMsg('Hãy nhập tên truyện hoặc ý tưởng sơ bộ, rồi nhờ AI viết văn án.');
    els.storyTitle?.focus();
    return;
  }
  showStoryAiMsg('');
  aiSynopsisState.busy = true;
  setAiButtonBusy(els.storyAiBtn, true, 'Đang nghĩ…');
  if (els.storyAiRetry) els.storyAiRetry.disabled = true;
  try {
    const text = await callAiAssistant({ mode: 'synopsis', title, genre, idea });
    if (els.storyAiResult) els.storyAiResult.textContent = text;
    aiSynopsisState.applied = false;
    if (els.storyAiApply) els.storyAiApply.textContent = 'Áp dụng vào ô giới thiệu';
    els.storyAiPanel?.classList.remove('hidden');
  } catch (e) {
    console.warn('[admin] AI gợi ý văn án lỗi:', e);
    showStoryAiMsg(aiErrorMessage(e));
  } finally {
    aiSynopsisState.busy = false;
    setAiButtonBusy(els.storyAiBtn, false);
    if (els.storyAiRetry) els.storyAiRetry.disabled = false;
  }
}

els.storyAiBtn?.addEventListener('click', requestAiSynopsis);
els.storyAiRetry?.addEventListener('click', requestAiSynopsis);
els.storyAiApply?.addEventListener('click', () => {
  if (!els.storyDescription) return;
  if (!aiSynopsisState.applied) {
    aiSynopsisState.prevDescription = els.storyDescription.value;
    els.storyDescription.value = els.storyAiResult?.textContent || '';
    aiSynopsisState.applied = true;
    if (els.storyAiApply) els.storyAiApply.textContent = 'Hoàn tác';
  } else {
    els.storyDescription.value = aiSynopsisState.prevDescription;
    aiSynopsisState.applied = false;
    if (els.storyAiApply) els.storyAiApply.textContent = 'Áp dụng vào ô giới thiệu';
  }
  els.storyDescription.focus();
});
els.storyAiClose?.addEventListener('click', () => els.storyAiPanel?.classList.add('hidden'));

// ---------- Trợ lý bút pháp trong editor chương ----------

function aiStatusShow(msg, isError = false) {
  if (!els.aiStatus) return;
  els.aiStatus.textContent = msg || '';
  els.aiStatus.classList.remove('hidden');
  els.aiStatus.className = 'min-w-0 text-xs ' + (isError ? 'text-red-600' : 'text-stone-500 dark:text-stone-400');
}

function aiStatusHide() {
  if (!els.aiStatus) return;
  els.aiStatus.classList.add('hidden');
  els.aiStatus.textContent = '';
}

function showAiChapterError(msg) {
  if (!els.aiResultError) return;
  els.aiResultError.textContent = msg || '';
  els.aiResultError.classList.toggle('hidden', !msg);
}

function resetAiChapterPanel() {
  aiChapterState.busy = false;
  aiChapterState.mode = null;
  aiChapterState.text = '';
  aiChapterState.lastMode = null;
  els.aiPanel?.classList.add('hidden');
  if (els.aiResultText) els.aiResultText.textContent = '';
  if (els.aiResultError) { els.aiResultError.classList.add('hidden'); els.aiResultError.textContent = ''; }
  if (els.aiApplyBtn) els.aiApplyBtn.disabled = true;
  aiStatusHide();
}

// Khoảng của đoạn cuối cùng (tách bằng dòng trống) trong toàn văn.
function aiLastParagraphRange(text) {
  const endTrimmed = String(text || '').replace(/\s+$/, '');
  if (!endTrimmed.trim()) return null;
  let start = 0;
  const re = /\n[ \t]*\n/g;
  let m;
  while ((m = re.exec(endTrimmed))) start = m.index + m[0].length;
  return { start, end: endTrimmed.length };
}

function renderAiChapterResult() {
  const isContinue = aiChapterState.mode === 'continue';
  if (els.aiResultTitle) {
    els.aiResultTitle.innerHTML = `${svgIcon('sparkles', 'h-4 w-4 shrink-0 text-[#f59e0b]')} ${isContinue ? 'AI gợi ý viết tiếp' : 'Đoạn văn đã chuốt lại'}`;
  }
  if (els.aiResultMeta) {
    els.aiResultMeta.textContent = isContinue
      ? 'Gợi ý nối tiếp đoạn đang viết dở — đọc thử rồi chèn vào cuối chương, hoặc tạo gợi ý khác.'
      : aiChapterState.polishSource === 'selection'
        ? 'Bản chuốt của đoạn đang bôi đen — đối chiếu trong khung viết rồi thay thế (Hoàn tác ở thanh công cụ nếu không ưng).'
        : 'Bản chuốt của đoạn cuối chương — đối chiếu trong khung viết rồi thay thế (Hoàn tác ở thanh công cụ nếu không ưng).';
    els.aiResultMeta.classList.remove('hidden');
  }
  if (els.aiResultText) els.aiResultText.textContent = aiChapterState.text || '';
  if (els.aiApplyBtn) {
    els.aiApplyBtn.textContent = isContinue ? 'Chèn vào cuối chương' : 'Thay thế đoạn này';
    els.aiApplyBtn.disabled = !aiChapterState.text;
  }
  els.aiPanel?.classList.remove('hidden');
  try { els.aiPanel?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch { /* bỏ qua */ }
}

async function runAiChapter(mode) {
  const ta = els.chapterContent;
  if (!ta || aiChapterState.busy || chatState.active) return;
  const value = ta.value;
  let payload = null;
  let rangeStart = 0;
  let rangeEnd = 0;
  let polishSource = 'last';

  if (mode === 'continue') {
    const tail = value.slice(-2500);
    if (tail.trim().length < 50) {
      aiStatusShow('Hãy viết thêm một đoạn (khoảng 50+ ký tự) rồi nhờ AI viết tiếp giúp.', true);
      return;
    }
    payload = { mode, text: tail };
  } else {
    const selStart = ta.selectionStart ?? value.length;
    const selEnd = ta.selectionEnd ?? selStart;
    if (selEnd > selStart && value.slice(selStart, selEnd).trim()) {
      rangeStart = selStart;
      rangeEnd = selEnd;
      polishSource = 'selection';
    } else {
      const range = aiLastParagraphRange(value);
      if (!range) {
        aiStatusShow('Chưa có nội dung để chuốt lại văn phong.', true);
        return;
      }
      rangeStart = range.start;
      rangeEnd = range.end;
    }
    // Tran 8.000 ky tu thong nhat voi server (#117): vuot muc thi chi
    // chuot phan dau va rangeEnd cung hep theo de khi Thay the khong
    // nuot phan van ban chua gui AI.
    if (rangeEnd - rangeStart > 8000) rangeEnd = rangeStart + 8000;
    payload = { mode, text: value.slice(rangeStart, rangeEnd) };
  }

  aiStatusHide();
  showAiChapterError('');
  aiChapterState.busy = true;
  aiChapterState.lastMode = mode;
  const activeBtn = mode === 'continue' ? els.aiContinueBtn : els.aiPolishBtn;
  setAiButtonBusy(activeBtn, true, 'Đang xử lý…');
  if (els.aiContinueBtn) els.aiContinueBtn.disabled = true;
  if (els.aiPolishBtn) els.aiPolishBtn.disabled = true;
  if (els.aiApplyBtn) els.aiApplyBtn.disabled = true;
  if (els.aiRetryBtn) els.aiRetryBtn.disabled = true;
  try {
    const text = await callAiAssistant(payload);
    aiChapterState.mode = mode;
    aiChapterState.text = text;
    aiChapterState.rangeStart = rangeStart;
    aiChapterState.rangeEnd = rangeEnd;
    aiChapterState.polishSource = polishSource;
    aiStatusShow(mode === 'continue' ? 'AI đã gợi ý đoạn tiếp theo — xem ở hộp bên dưới.' : 'AI đã chuốt xong — đối chiếu ở hộp bên dưới.');
    renderAiChapterResult();
  } catch (e) {
    console.warn('[admin] AI bút pháp lỗi:', e);
    aiChapterState.mode = mode;
    aiChapterState.text = '';
    aiChapterState.rangeStart = rangeStart;
    aiChapterState.rangeEnd = rangeEnd;
    aiChapterState.polishSource = polishSource;
    renderAiChapterResult();
    showAiChapterError(aiErrorMessage(e));
  } finally {
    aiChapterState.busy = false;
    setAiButtonBusy(activeBtn, false);
    if (els.aiContinueBtn) els.aiContinueBtn.disabled = false;
    if (els.aiPolishBtn) els.aiPolishBtn.disabled = false;
    if (els.aiRetryBtn) els.aiRetryBtn.disabled = false;
    if (els.aiApplyBtn) els.aiApplyBtn.disabled = !aiChapterState.text;
  }
}

els.aiContinueBtn?.addEventListener('click', () => runAiChapter('continue'));
els.aiPolishBtn?.addEventListener('click', () => runAiChapter('polish'));
els.aiRetryBtn?.addEventListener('click', () => {
  if (aiChapterState.lastMode) runAiChapter(aiChapterState.lastMode);
});
els.aiPanelClose?.addEventListener('click', () => els.aiPanel?.classList.add('hidden'));
els.aiApplyBtn?.addEventListener('click', () => {
  const ta = els.chapterContent;
  if (!ta || !aiChapterState.text || chatState.active) return;
  if (aiChapterState.mode === 'continue') {
    const cur = ta.value;
    const sep = /\n\s*\n$/.test(cur) ? '' : (/\n$/.test(cur) ? '\n' : '\n\n');
    ta.focus();
    ta.setSelectionRange(cur.length, cur.length);
    insertTextAtCursor(ta, sep + aiChapterState.text);
  } else {
    const start = Math.min(aiChapterState.rangeStart, ta.value.length);
    const end = Math.min(Math.max(aiChapterState.rangeEnd, start), ta.value.length);
    ta.focus();
    ta.setSelectionRange(start, end);
    insertTextAtCursor(ta, aiChapterState.text);
  }
  els.aiPanel?.classList.add('hidden');
  aiChapterState.text = '';
  aiChapterState.mode = null;
});

// Ctrl+B / Ctrl+I / Ctrl+U: bọc ** / * / __ quanh vùng chọn; Tab = thụt lề
// Ctrl+Z / Cmd+Z (không Shift): Hoàn tác; Ctrl+Y, Ctrl+Shift+Z / Cmd+Shift+Z:
// Làm lại — chặn hành vi mặc định của trình duyệt trong khung viết (#84).
els.chapterContent.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey) {
    const key = e.key.toLowerCase();
    if (key === 'z' && !e.shiftKey) { e.preventDefault(); undoEditorChange(); return; }
    if (key === 'y' || (key === 'z' && e.shiftKey)) { e.preventDefault(); redoEditorChange(); return; }
  }
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey) {
    const key = e.key.toLowerCase();
    if (key === 'b') { e.preventDefault(); wrapSelection('**'); return; }
    if (key === 'i') { e.preventDefault(); wrapSelection('*'); return; }
    if (key === 'u') { e.preventDefault(); wrapSelection('__'); return; }
  }
  if (e.key !== 'Tab') return;
  e.preventDefault();
  const el = e.target;
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? start;
  const nextValue = `${el.value.slice(0, start)}    ${el.value.slice(end)}`;
  applyEditorChange(nextValue, start + 4, start + 4);
});

els.chapterContent.addEventListener('input', (e) => {
  if (!e.isComposing) normalizeFieldValue(els.chapterContent);
  updateEditorStats();
  if (editorMode === 'split') renderChapterPreview();
  scheduleDraftSave();
  // #84: gõ phím gom thành 1 bước Hoàn tác sau 400ms yên tĩnh; Enter ghi mốc ngay.
  if (e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak') flushEditorTypingHistory();
  else scheduleEditorHistoryRecord();
});
els.chapterContent.addEventListener('compositionend', () => {
  normalizeFieldValue(els.chapterContent);
  updateEditorStats();
  if (editorMode === 'split') renderChapterPreview();
  scheduleDraftSave();
  scheduleEditorHistoryRecord();
});
els.chapterTitle.addEventListener('input', () => {
  normalizeFieldValue(els.chapterTitle);
  if (editorMode !== 'edit') renderChapterPreview();
  scheduleDraftSave();
});
els.storyTitle?.addEventListener('input', () => normalizeFieldValue(els.storyTitle));
els.chapterNumber.addEventListener('input', scheduleDraftSave);

els.chNormalize.addEventListener('click', () => {
  const el = els.chapterContent;
  applyEditorChange(
    normalizeParagraphs(el.value),
    el.selectionStart ?? el.value.length,
    el.selectionEnd ?? el.value.length,
  );
  toast('Đã chuẩn hóa văn bản: NFC + dấu câu + đoạn văn.');
});

els.chSplitDialogue?.addEventListener('click', () => {
  if (chatState.active) {
    toast('Tách đoạn thoại chỉ dùng cho khung soạn chương chữ.', 'error');
    return;
  }
  const before = els.chapterContent.value;
  const after = splitDialogueParagraphs(before);
  if (after === before) {
    toast('Không phát hiện câu thoại dính liền cần tách.');
    return;
  }
  const el = els.chapterContent;
  applyEditorChange(after, el.selectionStart ?? after.length, el.selectionEnd ?? after.length);
  toast('Đã tách các câu thoại thành từng đoạn riêng.');
});

els.chPreviewToggle.addEventListener('click', () => {
  setEditorMode(editorMode === 'preview' ? 'edit' : 'preview');
});

els.chSplitToggle.addEventListener('click', () => {
  setEditorMode(editorMode === 'split' ? 'edit' : 'split');
});

// Khung mở đầu mẫu — "Khởi đầu nhanh theo thể loại": khi khung soạn thảo
// đang trống, bấm một thể loại sẽ chèn đoạn mở đầu gợi ý giàu hình ảnh,
// giúp tác giả mới vượt qua cảm giác bỡ ngỡ và dễ dàng viết tiếp.
const STARTER_OPENERS = {
  'Tiên hiệp': `Khởi nguyên linh khí thức tỉnh trong đêm rằm, núi non bát ngãt bừng sáng rực rỡ. Một chàng trai niên thiếu từ thôn nhỏ ven núi bước vào vòng xoáy của thế giới tu tiên — kiên tâm tu luyện, vượt qua kỳ ngộ, bước lên từng bậc của tháp pháp lực. Khi pháp kiếm ra khỏi vỏ, ánh kiếm quang lóe lên có thể định đoạt sinh tử chỉ trong một chớp mắt.

---

Hãy viết tiếp cuộc hành trình của nhân vật chính: từ bước chân đầu tiên bước vào môn phái, những ngày đầu học nghệ gian khổ, cho đến ngày hắn đứng vững giữa cơn phong ba của giới tu tiên.`,
  'Đô thị': `Đêm mưa ở thành phố không bao giờ thực sự yên tĩnh — ánh đèn neon nhạt nhòa trên mặt đường đen bóng, tiếng còi xe len lỏi trong gió lạnh. Giữa dòng người hối hả, một người trẻ bình thường bước đi với cuộc sống chất phác, tưởng như chẳng có gì đặc biệt — cho đến khi một sự kiện bất ngờ ập đến, làm lộ diện một thế giới ẩn mình ngay trong lòng phố thị.

---

Hãy viết tiếp câu chuyện của nhân vật: sự kiện ấy thay đổi điều gì, và người trẻ đó sẽ chọn đối mặt, né tránh, hay nắm lấy cơ hội mình vừa nhìn thấy?`,
  'Ngôn tình': `Gặp gỡ nhau giữa náo nhiệt của đám đông, chỉ một ánh nhìn vuột qua cũng đủ khiến lòng người xao động khó giải. Người này bước vào cuộc đời nhau không phải bằng lời lẽ hoa mỹ, mà bằng những khoảnh khắc nhỏ bé xảy ra đúng lúc — một lời nói đùa, một ly nước được đưa đến đúng lúc mệt mỏi, một cử chỉ vô tình lại khiến tim đập chệch nhịp.

---

Hãy viết tiếp câu chuyện của hai người: sự định mệnh ấy sẽ dẫn đến một bước ngoặt nào, và ai sẽ là người thừa nhận tình cảm trước?`,
  'Huyền huyễn': `Thanh tĩnh của đêm cổ kính bị phá vỡ bởi một tiếng chuông từ những cơ đồi xa xăm vang lên, như lời kêu gọi từ thuở hồng hoang. Giữa phù duyên hải vương, những bí tích ngàn đời được giấu kín trong lớp sương mù của thời gian, chờ một con người xuất hiện để vén màn bí ẩn ấy. Cổ vật mang theo nghi thức, quê hương chìm trong lời truyền thuyết, và số phận buộc phải bước lên con đường không thể quay lại.

---

Hãy viết tiếp hành trình của nhân vật chính: bí ẩn đầu tiên sẽ được hé mở ra sao, và giá trị thật của cổ vật ấy là gì?`,
};

function applyStarterOpener(genre) {
  const ta = els.chapterContent;
  if (!ta) return;
  if (ta.value.trim()) {
    toast('Chỉ chèn khung mở đầu khi khung soạn thảo đang trống.', 'error');
    return;
  }
  const template = STARTER_OPENERS[genre];
  if (!template) return;
  applyEditorChange(template, template.length, template.length);
  toast(`Đã chèn khung mở đầu — ${genre}. Viết tiếp theo ý của bạn!`);
}

els.chStarterBar?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-starter]');
  if (!btn) return;
  applyStarterOpener(btn.dataset.starter);
});

// ------------------------- Toolbar định dạng + Tìm & Thay thế + Toàn màn hình -------------------------

// Bọc marker quanh vùng chọn (chưa chọn gì -> chèn mẫu rồi bôi đen phần chữ)
function wrapSelection(before, after = before, placeholder = 'văn bản') {
  const el = els.chapterContent;
  el.focus();
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? start;
  const selected = el.value.slice(start, end) || placeholder;
  const nextValue = el.value.slice(0, start) + before + selected + after + el.value.slice(end);
  applyEditorChange(nextValue, start + before.length, start + before.length + selected.length);
}

// Thêm tiền tố đầu dòng cho các dòng đang chọn (khối trích dẫn >)
function wrapLinesWith(prefix) {
  const el = els.chapterContent;
  el.focus();
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? start;
  const selected = el.value.slice(start, end);
  const insert = selected
    ? selected.split('\n').map((l) => (l ? prefix + l : l)).join('\n')
    : prefix;
  const nextValue = el.value.slice(0, start) + insert + el.value.slice(end);
  applyEditorChange(nextValue, start + insert.length, start + insert.length);
}

// Chèn dải phân cảnh (dòng riêng ---)
function insertSceneBreak() {
  const el = els.chapterContent;
  el.focus();
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? start;
  const insert = '\n\n---\n\n';
  const nextValue = el.value.slice(0, start) + insert + el.value.slice(end);
  applyEditorChange(nextValue, start + insert.length, start + insert.length);
}

function countOccurrences(haystack, needle) {
  if (!needle) return 0;
  let count = 0;
  let idx = 0;
  while ((idx = haystack.indexOf(needle, idx)) !== -1) {
    count += 1;
    idx += needle.length;
  }
  return count;
}

function updateFindCount() {
  const q = normalizeUnicode(els.chFindInput.value);
  const n = q ? countOccurrences(els.chapterContent.value, q) : 0;
  els.chFindCount.textContent = q ? `${n} kết quả` : '';
}

// Thay thế hàng loạt (chuỗi thường, không regex) — sửa tên nhân vật/thuật ngữ nhanh
function replaceAllInChapter() {
  const find = normalizeUnicode(els.chFindInput.value);
  const replacement = normalizeUnicode(els.chReplaceInput.value);
  if (!find) {
    toast('Nhập từ khóa cần tìm trước.', 'error');
    els.chFindInput.focus();
    return;
  }
  const total = countOccurrences(els.chapterContent.value, find);
  if (!total) {
    toast(`Không tìm thấy "${find}" trong chương.`, 'error');
    updateFindCount();
    return;
  }
  const editorEl = els.chapterContent;
  const replacedValue = editorEl.value.split(find).join(replacement);
  applyEditorChange(
    replacedValue,
    editorEl.selectionStart ?? replacedValue.length,
    editorEl.selectionEnd ?? replacedValue.length,
  );
  els.chFindInput?.focus(); // giữ con trỏ ở ô tìm để thay thế tiếp nếu cần
  updateFindCount();
  toast(`Đã thay ${total} chỗ "${find}".`);
}

function updateFocusToggle() {
  if (!els.chFocusToggle) return;
  const full = !!document.fullscreenElement;
  els.chFocusToggle.innerHTML = full
    ? `${svgIcon('minimize', 'h-3.5 w-3.5')} Thoát toàn màn hình`
    : `${svgIcon('maximize', 'h-3.5 w-3.5')} Toàn màn hình`;
}

async function toggleFocusMode() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await els.chapterModal.requestFullscreen?.();
  } catch { toast('Trình duyệt không hỗ trợ chế độ toàn màn hình.', 'error'); }
}

// Dựng thanh công cụ bằng icon SVG (svgIcon) + gắn mọi sự kiện một lần khi tải trang
function bindEditorToolbar() {
  const btnCls = 'flex h-8 w-8 items-center justify-center rounded-lg border border-stone-300 text-stone-600 transition hover:bg-stone-100 hover:text-[#b85c48] dark:border-white/10 dark:text-stone-300 dark:hover:bg-white/5';
  const fmt = (id, icon, label, title) =>
    `<button type="button" id="${id}" title="${title}" aria-label="${label}" class="${btnCls}">${svgIcon(icon, 'h-4 w-4')}</button>`;

  if (els.chFormatBar) {
    // Nút Hoàn tác/Làm lại (#84) là nút tĩnh trong admin.html ngay đầu thanh
    // định dạng (cạnh cụm B/I/U); JS chỉ nạp icon vector + gắn sự kiện tại đây
    // rồi nối các nút định dạng vào sau chúng thay vì ghi đè cả thanh.
    const undoIcon = document.getElementById('ch-undo-icon');
    if (undoIcon) undoIcon.innerHTML = svgIcon('undo', 'h-4 w-4');
    const redoIcon = document.getElementById('ch-redo-icon');
    if (redoIcon) redoIcon.innerHTML = svgIcon('redo', 'h-4 w-4');
    els.chUndo?.addEventListener('click', () => undoEditorChange());
    els.chRedo?.addEventListener('click', () => redoEditorChange());
    els.chFormatBar.insertAdjacentHTML('beforeend', [
      fmt('ch-fmt-bold', 'bold', 'In đậm', 'In đậm (Ctrl+B)'),
      fmt('ch-fmt-italic', 'italic', 'In nghiêng', 'In nghiêng (Ctrl+I)'),
      fmt('ch-fmt-underline', 'underline', 'Gạch chân', 'Gạch chân (Ctrl+U)'),
      '<span class="mx-1 h-5 w-px bg-stone-300 dark:bg-white/10" aria-hidden="true"></span>',
      fmt('ch-fmt-quote', 'quote', 'Khối trích dẫn', 'Khối trích dẫn / suy nghĩ — mỗi dòng bắt đầu bằng >'),
      fmt('ch-fmt-scene', 'separator', 'Chèn dải phân cảnh', 'Chèn dải phân cảnh (dòng riêng ---)'),
    ].join(''));
    document.getElementById('ch-fmt-bold')?.addEventListener('click', () => wrapSelection('**'));
    document.getElementById('ch-fmt-italic')?.addEventListener('click', () => wrapSelection('*'));
    document.getElementById('ch-fmt-underline')?.addEventListener('click', () => wrapSelection('__'));
    document.getElementById('ch-fmt-quote')?.addEventListener('click', () => wrapLinesWith('> '));
    document.getElementById('ch-fmt-scene')?.addEventListener('click', insertSceneBreak);
    updateEditorHistoryButtons();
  }

  if (els.chNormalize) els.chNormalize.innerHTML = `${svgIcon('refresh', 'h-3.5 w-3.5')} Chuẩn hóa văn bản`;
  if (els.chSplitDialogue) els.chSplitDialogue.innerHTML = `${svgIcon('scissors', 'h-3.5 w-3.5')} Tách đoạn thoại`;
  if (els.chGlossaryToggle) els.chGlossaryToggle.innerHTML = `${svgIcon('tag', 'h-3.5 w-3.5')} Sổ tay từ khóa`;
  if (els.chGlossaryAdd) els.chGlossaryAdd.innerHTML = `${svgIcon('plus', 'h-3.5 w-3.5')} Thêm`;
  if (els.chFindToggle) els.chFindToggle.innerHTML = `${svgIcon('repeat', 'h-3.5 w-3.5')} Tìm & Thay thế`;
  if (els.chSplitToggle) els.chSplitToggle.innerHTML = `${svgIcon('columns', 'h-3.5 w-3.5')} Chia đôi`;
  const goalIcon = document.getElementById('ch-goal-icon');
  if (goalIcon) goalIcon.innerHTML = svgIcon('flag', 'h-3.5 w-3.5');
  const bannerIcon = document.getElementById('ch-draft-banner-icon');
  if (bannerIcon) bannerIcon.innerHTML = svgIcon('history', 'h-4 w-4');
  const restoreIcon = document.getElementById('ch-draft-restore-icon');
  if (restoreIcon) restoreIcon.innerHTML = svgIcon('refresh', 'h-3.5 w-3.5');
  const deleteIcon = document.getElementById('ch-draft-delete-icon');
  if (deleteIcon) deleteIcon.innerHTML = svgIcon('trash', 'h-3.5 w-3.5');
  renderChapterGoalButtons();
  updateFocusToggle();

  els.chFindToggle?.addEventListener('click', () => {
    const opening = els.chFindBar.classList.contains('hidden');
    els.chFindBar.classList.toggle('hidden', !opening);
    els.chFindBar.classList.toggle('flex', opening);
    if (opening) { els.chFindInput.focus(); els.chFindInput.select(); updateFindCount(); }
  });
  els.chFindClose?.addEventListener('click', () => {
    els.chFindBar.classList.add('hidden');
    els.chFindBar.classList.remove('flex');
  });
  els.chFindInput?.addEventListener('input', () => { normalizeFieldValue(els.chFindInput); updateFindCount(); });
  els.chReplaceInput?.addEventListener('input', () => normalizeFieldValue(els.chReplaceInput));
  els.chReplaceAll?.addEventListener('click', replaceAllInChapter);
  els.chFocusToggle?.addEventListener('click', toggleFocusMode);
  document.addEventListener('fullscreenchange', updateFocusToggle);

  // Sổ tay từ khóa (#82): Enter / nút Thêm để lưu term theo truyện; chip để
  // chèn tại con trỏ, chip x để xóa khỏi sổ tay.
  els.chGlossaryToggle?.addEventListener('click', () => {
    setGlossaryOpen(!!els.chGlossaryBar?.classList.contains('hidden'));
  });
  els.chGlossaryAdd?.addEventListener('click', () => addGlossaryTerm());
  els.chGlossaryInput?.addEventListener('input', () => normalizeFieldValue(els.chGlossaryInput));
  els.chGlossaryInput?.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    addGlossaryTerm();
  });
  els.chGlossaryBar?.addEventListener('click', (e) => {
    const removeBtn = e.target.closest('[data-glossary-remove]');
    if (removeBtn) {
      const index = Number(removeBtn.dataset.glossaryRemove);
      const [removed] = storyGlossary.splice(index, 1);
      if (removed) {
        saveStoryGlossary();
        renderGlossaryChips();
        toast(`Đã xóa “${removed}” khỏi sổ tay.`);
      }
      return;
    }
    const insertBtn = e.target.closest('[data-glossary-insert]');
    if (insertBtn) {
      const term = storyGlossary[Number(insertBtn.dataset.glossaryInsert)];
      if (term) insertGlossaryTerm(term);
    }
  });

  // Mục tiêu số từ (#82): chọn mốc -> lưu lựa chọn, thanh tiến độ cập nhật ngay.
  els.chGoalBar?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-chapter-goal]');
    if (!btn) return;
    const goal = Number(btn.dataset.chapterGoal);
    if (!CHAPTER_GOAL_OPTIONS.includes(goal)) return;
    chapterWordGoal = goal;
    try {
      localStorage.setItem(CHAPTER_GOAL_KEY, String(goal));
    } catch (err) {
      console.warn('[admin] Lưu mục tiêu số từ lỗi:', err);
    }
    renderChapterGoalButtons();
    updateEditorStats();
  });

  // Banner nháp tự động (#82)
  els.chDraftRestore?.addEventListener('click', () => {
    if (pendingChapterDraft) applyChapterDraft(pendingChapterDraft);
  });
  els.chDraftDelete?.addEventListener('click', deletePendingChapterDraft);

  setEditorMode('edit');
}

bindEditorToolbar();

// ------------------------- Chương (CRUD) -------------------------

// Gửi thông báo "Chương mới" cho mọi người đang Theo dõi truyện (bảng follows),
// loại trừ chính tác giả. Chỉ gọi khi TẠO chương mới (không phải sửa chương cũ).
async function notifyFollowersNewChapter(story, chapter, chapterNumber) {
  if (!story?.id) return;
  try {
    // Lấy danh sách user_id đang theo dõi truyện từ bảng public.follows
    const { userIds, error } = await fetchStoryFollowerIds(story.id);
    if (error) {
      console.warn('[admin] Không gửi được thông báo chương mới (lỗi tải follows):', error);
      return;
    }
    const authorId = story.author_id || state.userId;
    const followers = userIds.filter((uid) => uid && uid !== authorId);
    if (!followers.length) return;

    const title = 'Chương mới: ' + story.title;
    const message = 'Vừa cập nhật ' + (chapter?.title?.trim() || `Chương ${chapterNumber}`);
    const results = await Promise.allSettled(followers.map((uid) => createNotification({
      user_id: uid,
      story_id: story.id,
      type: 'comment',
      title,
      message,
    })));
    results.forEach((r, i) => {
      const notifError = r.status === 'fulfilled' ? r.value?.error : r.reason;
      if (notifError) console.warn('[admin] Ghi thông báo chương mới thất bại:', followers[i], notifError);
    });
  } catch (e) {
    console.warn('[admin] Lỗi gửi thông báo chương mới:', e);
  }
}

els.btnAddChapter.addEventListener('click', () => openChapterModal(null));

els.chapterBack.addEventListener('click', () => {
  els.chapterView.classList.add('hidden');
  els.storyView.classList.remove('hidden');
  state.currentStory = null;
  state.chapters = [];
});

let chapterSaveBusy = false;
els.chapterForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (chapterSaveBusy) return;
  chapterSaveBusy = true;
  try {
  const id = els.chapterId.value;
  const fields = {
    chapter_number: els.chapterNumber.value,
    title: normalizeUnicode(els.chapterTitle.value),
    content: chatState.active && state.currentStory?.story_type === 'chat'
      ? serializeChatContent(chatState.messages) // truyện chat: lưu chuỗi JSON hội thoại
      : normalizeUnicode(els.chapterContent.value),
  };
  if (!fields.content.trim()) {
    showFormError(els.chapterFormError, 'Nội dung chương không được để trống.');
    return;
  }

  const { chapter, error } = id
    ? await updateChapter(id, fields)
    : await createChapter({ ...fields, story_id: els.chapterStoryId.value });

  if (error) {
    showFormError(els.chapterFormError, error.message);
    return;
  }
  // Chỉ gửi thông báo khi tạo chương MỚI (không tính lúc sửa chương cũ)
  if (!id) {
    await notifyFollowersNewChapter(state.currentStory, chapter, fields.chapter_number);
    // Báo Chuông Admin khi tác giả thường đăng chương mới (#80): Admin bấm
    // vào thông báo theo story_id sẽ mở trang truyện (nội dung nêu rõ
    // số/tên chương mới)
    if (!state.isAdmin) {
      await notifyAdminUsers({
        title: 'Chương mới vừa lên sóng',
        message: `Tác giả ${state.currentStory?.author_name || 'mới'} vừa đăng Chương ${fields.chapter_number}${fields.title?.trim() ? ` · ${fields.title.trim()}` : ''} truyện "${state.currentStory?.title || ''}".`,
        story_id: state.currentStory?.id || null,
        excludeUserId: state.userId,
      });
    }
    // Linh Thạch đăng chương mới trong ngày (#88) — âm thầm qua RPC + toast nhẹ.
    claimDailyQuest('publish', `publish_${todayVN()}`, 30, 'Đăng chương mới');
  }
  clearChapterDraft();
  closeModal('chapter-modal');
  toast(id ? 'Đã cập nhật chương.' : 'Đã thêm chương.');
  await loadChapters();
  } finally {
    chapterSaveBusy = false;
  }
});

// Xác nhận bằng modal dùng chung nhưng đổi nhãn nút OK sang "Đóng" tạm thời
// (confirmAction mặc định để nút đỏ "Xóa" cho các thao tác xóa khác).
async function confirmChapterClose(message) {
  const okBtn = document.getElementById('confirm-ok');
  const oldText = okBtn?.textContent || 'Xóa';
  const oldClass = okBtn?.className || '';
  if (okBtn) {
    okBtn.textContent = 'Đóng';
    okBtn.className = 'rounded-lg bg-[#b85c48] px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-[#a04f3d]';
  }
  try {
    return await confirmAction(message);
  } finally {
    if (okBtn) {
      okBtn.textContent = oldText;
      okBtn.className = oldClass;
    }
  }
}

// Đóng Phòng Sáng Tác: còn thay đổi chưa lưu lên hệ thống thì lưu nháp cục bộ
// ngay rồi hỏi xác nhận trước khi đóng (#82).
async function requestCloseChapterEditor() {
  if (!els.chapterModal || els.chapterModal.classList.contains('hidden')) return;
  flushChapterDraftSave();
  if (!isChapterEditorDirty()) {
    pendingChapterDraft = null;
    closeModal('chapter-modal');
    return;
  }
  const ok = await confirmChapterClose(
    'Bạn có thay đổi chưa lưu lên hệ thống. Bản nháp đã được lưu trên thiết bị này và sẽ hiện lại khi mở chương. Đóng mà không lưu lên hệ thống?',
  );
  if (ok) closeModal('chapter-modal');
}

// Phím tắt trong Phòng Sáng Tác (#82):
// - Ctrl+S (Win/Linux) / Cmd+S (macOS): chặn Save Page mặc định, lưu chương trực tiếp.
// - Escape: đóng modal (hỏi xác nhận nếu còn thay đổi chưa lưu); đang mở sổ
//   tay từ khóa thì đóng sổ tay trước; đang toàn màn hình thì để trình duyệt
//   tự thoát fullscreen.
document.addEventListener('keydown', async (e) => {
  if (!els.chapterModal || els.chapterModal.classList.contains('hidden')) return;
  const confirmOpen = els.confirmModal && !els.confirmModal.classList.contains('hidden');
  if (confirmOpen) return;

  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') {
    e.preventDefault();
    if (chapterSaveBusy) return;
    els.chapterForm.requestSubmit();
    return;
  }

  if (e.key !== 'Escape') return;
  if (els.chGlossaryBar && !els.chGlossaryBar.classList.contains('hidden') && els.chGlossaryBar.contains(document.activeElement)) {
    setGlossaryOpen(false);
    return;
  }
  if (document.fullscreenElement) return;
  e.preventDefault();
  await requestCloseChapterEditor();
});

els.chapterCancel.addEventListener('click', () => { requestCloseChapterEditor(); });

els.chapterList.addEventListener('click', async (e) => {
  const editBtn = e.target.closest('button[data-edit-chapter]');
  const deleteBtn = e.target.closest('button[data-delete-chapter]');

  if (editBtn) {
    await openChapterModal(editBtn.dataset.editChapter);
    return;
  }
  if (deleteBtn) {
    const chapter = state.chapters.find((c) => c.id === deleteBtn.dataset.deleteChapter);
    if (!chapter) return;
    const ok = await confirmAction(`Xóa chương ${chapter.chapter_number}? Thao tác không hoàn tác được.`);
    if (!ok) return;
    const { error } = await deleteChapter(chapter.id);
    if (error) { toast(`Lỗi xóa: ${error.message}`, 'error'); return; }
    toast('Đã xóa chương.');
    await loadChapters();
  }
});

// ------------------------- Hộp thư Tác giả / Nhắn Admin -------------------------

// Tên người gửi trong Hộp thư Tác giả kèm hào quang Top tác giả / huy hiệu
// quản trị (#85) — hồ sơ + hạng Top được loadAdminMessages nạp vào state trước.
function adminMessageSenderHtml(m) {
  const prof = state.adminMessageProfiles?.get(m.sender_id) || null;
  const topRank = state.topAuthorRanks?.get(m.sender_id) || null;
  const display = prof?.display_name?.trim() || m.sender_name || 'Thành viên';
  const glow = glowNameClass(prof, topRank);
  return `<span class="inline-flex items-center gap-1 text-xs font-semibold">${svgIcon('user', 'h-3.5 w-3.5')}<span class="${glow || 'text-[#b85c48] dark:text-[#d1745f]'}">${escapeHtml(display)}</span>${identityBadgesHtml(prof, topRank)}</span>`;
}

function renderAdminMessages(messages) {
  state.adminMessages = messages;
  const openCount = messages.filter((m) => m.status === 'open').length;
  if (els.messageCount) {
    els.messageCount.textContent = openCount > 99 ? '99+' : String(openCount);
    els.messageCount.classList.toggle('hidden', openCount === 0);
  }
  if (!els.adminMessagesList) return;
  if (!messages.length) {
    els.adminMessagesList.innerHTML =
      '<p class="rounded-xl border border-dashed border-stone-300 p-6 text-center text-sm dark:border-white/10">Chưa có tin nhắn nào từ tác giả / độc giả.</p>';
    return;
  }

  els.adminMessagesList.innerHTML = `<ul class="space-y-3">${messages.map((m) => `
    <li class="rounded-2xl border border-stone-200 bg-stone-50/60 p-4 dark:border-white/10 dark:bg-white/5">
      <div class="flex flex-wrap items-center gap-2">
        ${adminMessageSenderHtml(m)}
        <span class="rounded-full px-2 py-0.5 text-[10px] font-semibold ${m.status === 'replied'
          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
          : 'bg-amber-500/15 text-amber-700 dark:text-amber-400'}">${m.status === 'replied' ? 'Đã trả lời' : 'Chưa trả lời'}</span>
        <span class="ml-auto text-xs text-stone-400">${escapeHtml(timeAgo(m.created_at))}</span>
      </div>
      <p class="mt-2 text-sm font-semibold text-stone-900 dark:text-white">${escapeHtml(m.subject)}</p>
      <p class="mt-1 whitespace-pre-line text-sm leading-relaxed text-stone-600 dark:text-stone-300">${escapeHtml(m.content)}</p>
      <div class="mt-3 flex flex-wrap items-start gap-2">
        <textarea id="reply-${escapeHtml(m.id)}" rows="2" maxlength="2000"
                  placeholder="Nhập nội dung phản hồi..."
                  class="min-w-[14rem] flex-1 resize-y rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-800 placeholder:text-stone-400 focus:border-[#b85c48] focus:outline-none focus:ring-2 focus:ring-[#b85c48]/40 dark:border-white/10 dark:bg-white/5 dark:text-stone-100">${escapeHtml(m.admin_reply || '')}</textarea>
        <button type="button" data-reply-msg="${escapeHtml(m.id)}"
                class="inline-flex items-center gap-1.5 rounded-lg bg-[#b85c48] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#a04f3d]">
          ${svgIcon('mail', 'h-3.5 w-3.5')} Gửi phản hồi
        </button>
        <button type="button" data-del-msg="${escapeHtml(m.id)}"
                class="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-2 text-xs font-medium text-red-600 transition hover:bg-red-50 dark:border-red-900/60 dark:hover:bg-red-950"
                title="Xóa tin nhắn">${svgIcon('trash', 'h-3.5 w-3.5')}</button>
      </div>
    </li>`).join('')}</ul>`;
}

async function loadAdminMessages() {
  if (!state.isAdmin) return;
  try {
    const { messages, error } = await fetchAllAdminMessages();
    if (error) throw error;
    // Danh tính + hạng Top của người gửi (#85) cho hào quang tên trong hộp thư.
    try {
      const senderIds = [...new Set((messages ?? []).map((m) => m.sender_id).filter(Boolean))];
      if (senderIds.length) {
        const { map } = await fetchProfilesByIds(senderIds);
        state.adminMessageProfiles = map;
      }
      state.topAuthorRanks = await fetchTopAuthorRanks();
    } catch (e) {
      console.warn('[admin] Chưa tải được danh tính người gửi cho hộp thư:', e);
    }
    renderAdminMessages(messages ?? []);
  } catch (e) {
    console.warn('[admin] Không tải được hộp thư tác giả:', e);
    if (els.adminMessagesList) {
      els.adminMessagesList.innerHTML = `<p class="text-red-600">Lỗi tải tin nhắn: ${escapeHtml(e?.message || e)}</p>`;
    }
  }
}

els.adminMessagesList?.addEventListener('click', async (e) => {
  if (!state.isAdmin) return;
  const replyBtn = e.target.closest('button[data-reply-msg]');
  if (replyBtn) {
    const id = replyBtn.dataset.replyMsg;
    const input = document.getElementById(`reply-${id}`);
    const reply = (input?.value || '').trim();
    if (!reply) { toast('Vui lòng nhập nội dung phản hồi.', 'error'); return; }
    const msg = (state.adminMessages || []).find((m) => m.id === id);
    replyBtn.disabled = true;
    try {
      const { error } = await replyAdminMessage(id, reply);
      if (error) throw error;
      // Chuông thông báo: người gửi nhận phản hồi ngay trên Header
      if (msg?.sender_id) {
        const { error: notifError } = await createNotification({
          user_id: msg.sender_id,
          story_id: null,
          type: 'comment',
          title: 'Admin đã trả lời tin nhắn của bạn',
          message: msg.subject,
        });
        if (notifError) console.warn('[admin] Ghi thông báo phản hồi thất bại:', notifError);
      }
      toast('Đã gửi phản hồi cho người gửi.');
      await loadAdminMessages();
    } catch (err) {
      toast(`Lỗi gửi phản hồi: ${err?.message || err}`, 'error');
      replyBtn.disabled = false;
    }
    return;
  }
  const delBtn = e.target.closest('button[data-del-msg]');
  if (delBtn) {
    if (!(await confirmAction('Xóa tin nhắn này? Hành động không hoàn tác được.'))) return;
    const { error } = await deleteAdminMessage(delBtn.dataset.delMsg);
    if (error) { toast(`Lỗi xóa tin nhắn: ${error.message}`, 'error'); return; }
    toast('Đã xóa tin nhắn.');
    await loadAdminMessages();
  }
});

// ------------------------- Khởi động -------------------------

// ----- Bind: Lịch sử truy cập + Thông báo toàn trang -----
els.visitSearch?.addEventListener('input', () => {
  clearTimeout(window.__visitSearchTimer);
  window.__visitSearchTimer = setTimeout(loadVisits, 350);
});
els.visitFilter?.addEventListener('change', loadVisits);
els.btnCleanVisits?.addEventListener('click', async () => {
  if (!(await confirmAction('Dọn dẹp toàn bộ log truy cập cũ hơn 7 ngày? Hành động này không thể hoàn tác.'))) return;
  els.btnCleanVisits.disabled = true;
  const { error } = await deleteOldVisitLogs(7);
  els.btnCleanVisits.disabled = false;
  if (error) {
    toast(`Lỗi dọn dẹp log: ${error.message}`, 'error');
    return;
  }
  toast('Đã dọn dẹp log cũ (> 7 ngày).');
  await loadVisits();
});

// Xóa TẤT CẢ log truy cập — xác nhận rõ + làm mới KPI + danh sách
els.btnDeleteAllVisits?.addEventListener('click', async () => {
  if (!(await confirmAction('Xóa TOÀN BỘ log truy cập? Hành động này không thể hoàn tác và sẽ làm trống bảng thống kê.'))) return;
  els.btnDeleteAllVisits.disabled = true;
  const { error } = await deleteAllVisitLogs();
  els.btnDeleteAllVisits.disabled = false;
  if (error) {
    toast(`Lỗi xóa log: ${error.message}`, 'error');
    return;
  }
  toast('Đã xóa toàn bộ log truy cập.');
  await loadVisits(); // làm mới cả KPI (fetchVisitStats) và danh sách
});

els.btnRefreshAllStories?.addEventListener('click', loadAllStories);

// ----- Handler: Tất cả truyện (chỉ admin) -----
els.allStoriesList?.addEventListener('click', async (e) => {
  const cycleBtn = e.target.closest('button[data-cycle-status]');
  const editBtn = e.target.closest('button[data-edit-story]');
  const deleteBtn = e.target.closest('button[data-delete-story]');

  if (cycleBtn) {
    const story = state.allStories.find((s) => s.id === cycleBtn.dataset.cycleStatus);
    if (!story) return;
    const key = toProgressValue(story.progress_status);
    const next = key === 'ongoing' ? 'completed' : key === 'completed' ? 'paused' : 'ongoing';
    const label = storyStatusLabel({ progress_status: next }).label;
    cycleBtn.disabled = true;
    const { error } = await updateStory(story.id, { progress_status: next });
    if (error) {
      toast(`Lỗi đổi trạng thái: ${error.message}`, 'error');
      cycleBtn.disabled = false;
      return;
    }
    toast(`Trạng thái truyện đã đổi thành \"${label}\".`);
    await loadAllStories();
    return;
  }

  if (editBtn) {
    const story = state.allStories.find((s) => s.id === editBtn.dataset.editStory);
    if (story) openStoryModal(story);
    return;
  }

  if (deleteBtn) {
    const story = state.allStories.find((s) => s.id === deleteBtn.dataset.deleteStory);
    if (!story) return;
    const ok = await confirmAction(`Xóa truyện \"${story.title}\"? Thao tác không hoàn tác được.`);
    if (!ok) return;
    const { error } = await deleteStory(story.id);
    if (error) { toast(`Lỗi xóa: ${error.message}`, 'error'); return; }
    toast('Đã xóa truyện.');
    await loadAllStories();
  }
});
els.bannerToggle?.addEventListener('click', () => {
  const enabled = els.bannerToggle.getAttribute('aria-checked') !== 'true';
  setBannerToggle(enabled);
});
els.btnSaveBanner?.addEventListener('click', saveBanner);

async function init() {
  await mountHeader({ search: false });
  mountFooter();

  const user = await getCurrentUser();
  if (!user) {
    window.location.href = 'login.html?next=admin.html';
    return;
  }

  let profile = null;
  try {
    ({ profile } = await fetchMyProfile(user.id));
  } catch { /* xử lý bằng quyền mặc định */ }

  state.profile = profile;
  const role = profile?.role ?? 'reader';
  const approved = profile?.is_approved === true;
  state.isAdmin = role === 'admin';
  state.userId = user.id;
  state.scope = state.isAdmin ? 'all' : 'mine';
  const canManage = state.isAdmin || (role === 'author' && approved);

  // Nhận diện vai trò: tiêu đề trang + badge SVG theo cấp OWNER/PHÓ ADMIN (#85) / bút Tác giả
  els.adminTitle.textContent = state.isAdmin ? 'Trung tâm Quản trị' : 'Phòng Sáng Tác';
  const myTierBadge = adminTierOf(profile);
  els.roleBadge.innerHTML = state.isAdmin
    ? (myTierBadge === 'owner'
      ? `${svgIcon('crown', 'h-3.5 w-3.5')} OWNER`
      : `${svgIcon('shield', 'h-3.5 w-3.5')} PHÓ ADMIN`)
    : `${svgIcon('pen', 'h-3.5 w-3.5')} Tác giả`;
  els.roleBadge.classList.remove('hidden');
  els.roleBadge.classList.add('inline-flex', 'items-center', 'gap-1.5');
  document.title = `${state.isAdmin ? 'Trung tâm Quản trị' : 'Phòng Sáng Tác'} — Tài Văn Các`;

  if (!canManage) {
    els.loading.classList.add('hidden');
    els.forbidden.classList.remove('hidden');
    return;
  }

  if (!state.isAdmin) {
    // Tác giả thường: loại bỏ hoàn toàn khỏi DOM mọi thứ thuộc Admin —
    // KPI hệ thống, danh sách online, các tab quyền lực (Ủy quyền/Bình luận/
    // Lịch sử truy cập/Tất cả truyện) và thanh tab. Chỉ còn giao diện
    // "Tác phẩm của tôi" hiển thị trực tiếp — tuyệt đối không thấy tab Admin.
    [els.tabAuthors, els.tabComments, els.tabVisits, els.tabAllStories, els.tabEvents, els.tabMessages,
     els.panelAuthors, els.panelComments, els.panelVisits, els.panelAllStories, els.panelMessages,
     els.adminStats, els.onlinePanel, els.bannerPanel,
     document.getElementById('admin-tabs')]
      .forEach((el) => el?.remove());
  } else {
    els.adminStats.classList.remove('hidden');
    els.onlinePanel.classList.remove('hidden');
    els.bannerPanel?.classList.remove('hidden');
    loadStats();
    subscribeOnlineUsers(renderOnline);
    loadBanner();
    loadAdminMessages(); // cập nhật số tin chưa trả lời trên tab Hộp thư Tác giả
  }

  // Lối tắt "Nhắn Admin" trong Phòng Sáng Tác (icon vector svgIcon)
  const supportIcon = document.getElementById('support-mail-icon');
  if (supportIcon) supportIcon.innerHTML = svgIcon('mail', 'h-4 w-4');

  // Icon đóng X trên header modal truyện (svgIcon vector)
  const storyCloseIcon = document.getElementById('story-close-icon');
  if (storyCloseIcon) storyCloseIcon.innerHTML = svgIcon('close', 'h-5 w-5');
  // Icon Trợ lý AI (#114)
  if (els.storyAiBtnIcon) els.storyAiBtnIcon.innerHTML = svgIcon('sparkles', 'h-3.5 w-3.5');
  if (els.storyAiPanelIcon) els.storyAiPanelIcon.innerHTML = svgIcon('sparkles', 'h-3.5 w-3.5');
  if (els.chAiIcon) els.chAiIcon.innerHTML = svgIcon('sparkles', 'h-4 w-4');
  if (els.aiPanelCloseIcon) els.aiPanelCloseIcon.innerHTML = svgIcon('close', 'h-4 w-4');

  els.loading.classList.add('hidden');
  els.app.classList.remove('hidden');
  renderScopeToggle();

  // Deep-link từ nút nổi "Nhắn Admin" (layout.js): admin.html?tab=messages
  // mở thẳng tab "Hộp thư Tác giả" cho Admin; người thường luôn về "stories".
  const requestedTab = new URLSearchParams(window.location.search).get('tab');
  setTab(state.isAdmin && requestedTab === 'messages' ? 'messages' : state.isAdmin ? 'authors' : 'stories');
  if (state.isAdmin) {
    await loadMembers();   // cần trước loadStories để hiện email người đăng
    await loadLatestComments();
  }
  await loadStories();
}

init();
