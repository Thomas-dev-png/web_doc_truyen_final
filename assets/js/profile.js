// ============================================================
// assets/js/profile.js  —  logic trang tài khoản (profile.html)
// - Yêu cầu đăng nhập (nếu chưa -> login.html)
// - Hiển thị email (che riêng tư), vai trò, trạng thái tác giả
// - Cập nhật Tên hiển thị (display_name) + Upload ảnh đại diện (avatar)
//   lên bucket 'avatars' (nén vuông 300x300, ≤2MB, JPG/PNG/WebP)
// - Nút "Gửi yêu cầu làm Tác giả" (nếu là độc giả chưa được duyệt)
// ============================================================

import { getCurrentUser } from './auth.js';
import { mountHeader, mountFooter, refreshHeaderAuth } from './layout.js';
import {
  fetchMyProfile, requestAuthorRole, updateProfile, uploadAvatar,
  createAdminMessage, fetchMyAdminMessages, notifyAdminUsers, fetchAuthorChapterTotal,
  fetchTopAuthorRanks,
  buySpiritItem, equipSpiritItem, boostStoryWithStones, fetchBoostableStories,
} from './api.js';
import {
  escapeHtml, avatarHtml, formatUserIdentity, svgIcon, timeAgo, getAuthorRank, getReaderRank, getReadingProgress,
  validateCoverFile, COVER_TYPES, COVER_MAX_BYTES,
  adminBadgeHtml, glowNameClass, identityBadgesHtml, topAuthorBadgeHtml,
  readerLevelOf, levelBadgeHtml, questFlagGet,
  TITLE_ITEMS, FRAME_ITEMS, BOOST_COST, spiritItemOf, equippedTitleBadgeHtml, formatDate,
} from './utils.js';

const els = {
  detail: document.getElementById('profile-detail'),
  messages: document.getElementById('admin-messages-section'),
};

// Hạng Top tác giả của chính chủ hồ sơ (#85) — nạp ở init() trước render đầu.
let myTopAuthorRank = null;

// Hồ sơ đang hiển thị (#90): các luồng mua/trang bị cập nhật tại chỗ rồi vẽ
// lại từng khối, listener bên dưới giữ số dư khớp với Header (#89).
let liveProfile = null;
let liveUser = null;
let boostable = { own: [], popular: [] };
let boostArmedUntil = 0;

window.addEventListener('tvc:stones-changed', (e) => {
  const delta = Number(e.detail?.delta) || 0;
  if (liveProfile && delta) {
    liveProfile.spirit_stones = Math.max(0, (Number(liveProfile.spirit_stones) || 0) + delta);
  }
});

const AVATAR_MAX_DIM = 300; // ảnh đại diện vuông 300x300

const ROLE_LABELS = {
  reader: 'Độc giả',
  author: 'Tác giả',
  admin: 'Quản trị viên',
};

// Nén ảnh đại diện: crop trung tâm vuông 300x300, export JPEG.
// Giới hạn giống cơ chế bìa truyện: JPG/PNG/WebP, ≤2MB.
function compressAvatar(file) {
  const invalid = validateCoverFile(file);
  if (invalid) return Promise.reject(new Error(invalid));

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const size = AVATAR_MAX_DIM;
      // Crop trung tâm vuông: lấy cạnh ngắn hơn làm kích thước, offset giữ giữa
      const minSide = Math.min(img.naturalWidth, img.naturalHeight);
      const sx = Math.max(0, Math.round((img.naturalWidth - minSide) / 2));
      const sy = Math.max(0, Math.round((img.naturalHeight - minSide) / 2));

      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff'; // nền trắng cho ảnh trong suốt
      ctx.fillRect(0, 0, size, size);
      ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);

      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error('Không xử lý được ảnh. Vui lòng thử ảnh khác.'));
            return;
          }
          resolve(blob);
        },
        'image/jpeg',
        0.85,
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Không đọc được ảnh. Vui lòng chọn ảnh khác.'));
    };
    img.src = url;
  });
}

// Thẻ Ví Linh Thạch & Cảnh Giới (#88): số dư + cảnh giới kèm thanh tiến độ
// lên cấp kế + trạng thái 4 nhiệm vụ ngày (đọc từ cờ localStorage phía
// giao diện; RPC ở DB là lớp chống trùng thật sự).
function walletSectionHtml(profile, role) {
  const stones = Number(profile.spirit_stones) || 0;
  const lv = readerLevelOf(profile.total_exp);
  const readDone = Math.min(3, Number(questFlagGet('read')) || 0);
  const isAuthor = role === 'author' || role === 'admin';

  const statusChip = (done, partialText) => {
    if (done) {
      return `<span class="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300">${svgIcon('check', 'h-3 w-3')} Đã nhận</span>`;
    }
    if (partialText) {
      return `<span class="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#f59e0b]/15 px-2 py-0.5 text-[11px] font-bold text-amber-600 dark:text-amber-300">${svgIcon('clock', 'h-3 w-3')} ${escapeHtml(partialText)}</span>`;
    }
    return `<span class="inline-flex shrink-0 items-center gap-1 rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-bold text-stone-500 dark:bg-white/10 dark:text-stone-400">${svgIcon('clock', 'h-3 w-3')} Chưa đạt</span>`;
  };

  const questRow = (icon, name, rewardText, chip) => `
    <div class="flex items-center gap-3 rounded-xl border border-stone-200 px-3.5 py-3 dark:border-white/10">
      <span class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#f59e0b]/15 text-[#f59e0b]">${svgIcon(icon, 'h-4 w-4')}</span>
      <span class="min-w-0 flex-1">
        <span class="block truncate text-sm font-medium text-stone-800 dark:text-stone-100">${escapeHtml(name)}</span>
        <span class="block text-xs text-stone-400">${escapeHtml(rewardText)}</span>
      </span>
      ${chip}
    </div>`;

  const publishChip = isAuthor
    ? statusChip(questFlagGet('publish') != null)
    : `<span class="inline-flex shrink-0 items-center rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-bold text-stone-500 dark:bg-white/10 dark:text-stone-400">Chỉ Tác giả</span>`;

  return `
    <section id="spirit-wallet" class="mt-4 scroll-mt-24 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm dark:border-white/10 dark:bg-[#1c1c1c]">
      <div class="flex flex-wrap items-center gap-3 border-b border-stone-200 bg-stone-50 px-6 py-4 dark:border-white/10 dark:bg-white/5">
        <h2 class="flex items-center gap-2 text-sm font-semibold text-stone-800 dark:text-stone-100">
          <span class="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#f59e0b]/15 text-[#f59e0b]">${svgIcon('gem', 'h-4 w-4')}</span>
          Ví Linh Thạch & Cảnh Giới
        </h2>
        <p class="ml-auto flex items-baseline gap-1.5">
          <span class="text-2xl font-extrabold text-[#f59e0b]" data-stones-balance="${stones}">${stones.toLocaleString('vi-VN')}</span>
          <span class="text-xs font-medium text-stone-400">Linh Thạch</span>
        </p>
        <a href="#spirit-shop" class="inline-flex items-center gap-1 rounded-full border border-[#f59e0b]/50 bg-[#f59e0b]/10 px-2.5 py-1 text-xs font-bold text-amber-600 transition hover:bg-[#f59e0b]/20 dark:text-amber-300">${svgIcon('sparkles', 'h-3.5 w-3.5')} Mở Tàng Bảo Các</a>
      </div>
      <div class="px-6 py-5">
        <div class="flex flex-wrap items-center gap-2">
          ${levelBadgeHtml(profile)}
          <span class="text-sm text-stone-500 dark:text-stone-400">${lv.exp.toLocaleString('vi-VN')} EXP</span>
          <span class="ml-auto text-xs text-stone-400">${lv.next ? `Còn ${(lv.next.min - lv.exp).toLocaleString('vi-VN')} EXP tới ${escapeHtml(lv.next.label)}` : 'Đã đạt cảnh giới tối đa'}</span>
        </div>
        <div class="mt-2.5 h-2 overflow-hidden rounded-full bg-stone-200 dark:bg-white/10" role="progressbar" aria-valuenow="${lv.progress}" aria-valuemin="0" aria-valuemax="100" title="${escapeHtml(lv.label)} ${lv.progress}%">
          <div class="h-full rounded-full bg-gradient-to-r from-[#f59e0b] to-[#d97706] transition-all" style="width:${lv.progress}%"></div>
        </div>
        <div class="mt-5 grid gap-2.5 sm:grid-cols-2">
          ${questRow('sparkles', 'Điểm danh hằng ngày', 'Mở web mỗi ngày · +10 Linh Thạch', statusChip(questFlagGet('login') != null))}
          ${questRow('book', 'Đọc chương', '+5 Linh Thạch / chương · tối đa 3 chương', statusChip(readDone >= 3, readDone > 0 ? `${readDone}/3 chương` : null))}
          ${questRow('heart', 'Tương tác cộng đồng', 'Thả tim hoặc bình luận lần đầu · +10 Linh Thạch', statusChip(questFlagGet('interact') != null))}
          ${questRow('pen', 'Đăng chương mới', 'Dành cho Tác giả · +30 Linh Thạch', publishChip)}
        </div>
        <p class="mt-3 text-xs text-stone-400">Nhiệm vụ tự động nhận thưởng ngay khi đạt mốc trong ngày — không cần mở bảng nhận thưởng. Tiến độ hiển thị theo thiết bị này; phần thưởng được chốt ở hệ thống.</p>
      </div>
    </section>`;
}

// ============================================================
// TÀNG BẢO CÁC (#90) — Đổi Linh Thạch lấy Danh hiệu / Khung viền /
// Thẻ Đề Cử Truyện 24h. Mua + trang bị + đề cử qua RPC ở api.js;
// số dư đồng bộ khắp trang qua sự kiện tvc:stones-changed (#89).
// ============================================================

function shopItemButton(item, owned, equipped, balance) {
  const base = 'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50';
  if (!owned) {
    return `<button type="button" data-shop-buy="${item.id}" ${balance < item.cost ? 'disabled title="Chưa đủ Linh Thạch"' : ''} class="${base} bg-gradient-to-r from-[#f59e0b] to-[#d97706] text-[#251300] shadow-[0_4px_14px_rgba(245,158,11,0.35)] hover:brightness-105">${svgIcon('gem', 'h-3.5 w-3.5')} Đổi ngay · ${item.cost.toLocaleString('vi-VN')}</button>`;
  }
  if (equipped) {
    return `<button type="button" data-shop-equip="${item.slot}:${item.id}" class="${base} border border-emerald-400/60 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300">${svgIcon('check', 'h-3.5 w-3.5')} Đang dùng — bấm để tháo</button>`;
  }
  return `<button type="button" data-shop-equip="${item.slot}:${item.id}" class="${base} border border-[#b85c48]/50 text-[#b85c48] hover:bg-[#b85c48]/10 dark:text-[#e08a73]">${svgIcon('sparkles', 'h-3.5 w-3.5')} Trang bị</button>`;
}

function shopSectionHtml(profile) {
  const owned = new Set(profile.unlocked_items || []);
  const balance = Number(profile.spirit_stones) || 0;

  const titleCards = TITLE_ITEMS.map((item) => `
    <div class="rounded-2xl border border-stone-200 p-3.5 dark:border-white/10">
      <div class="flex flex-wrap items-center gap-1.5">${equippedTitleBadgeHtml({ equipped_title: item.id })}${owned.has(item.id) ? '' : '<span class="text-xs text-stone-400">chưa sở hữu</span>'}</div>
      <p class="mt-2 text-sm font-semibold text-stone-800 dark:text-stone-100">${escapeHtml(item.name)}</p>
      <p class="mt-0.5 flex items-center gap-1 text-xs text-stone-400">${svgIcon('gem', 'h-3 w-3 text-[#f59e0b]')} ${item.cost.toLocaleString('vi-VN')} Linh Thạch</p>
      <div class="mt-2.5">${shopItemButton(item, owned.has(item.id), profile.equipped_title === item.id, balance)}</div>
    </div>`).join('');

  const framePreview = (item) => profile.avatar_url
    ? `<span class="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-stone-100 dark:bg-white/5 ${item.ring}"><img src="${escapeHtml(profile.avatar_url)}" alt="" class="h-full w-full object-cover" onerror="this.remove()" /></span>`
    : `<span class="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#b85c48] to-[#f59e0b] font-semibold text-white ${item.ring}">${escapeHtml((profile.display_name || 'B').trim().charAt(0).toUpperCase() || 'B')}</span>`;

  const frameCards = FRAME_ITEMS.map((item) => `
    <div class="flex items-center gap-3 rounded-2xl border border-stone-200 p-3.5 dark:border-white/10">
      ${framePreview(item)}
      <div class="min-w-0 flex-1">
        <p class="truncate text-sm font-semibold text-stone-800 dark:text-stone-100">${escapeHtml(item.name)}</p>
        <p class="mt-0.5 flex items-center gap-1 text-xs text-stone-400">${svgIcon('gem', 'h-3 w-3 text-[#f59e0b]')} ${item.cost.toLocaleString('vi-VN')} Linh Thạch</p>
        <div class="mt-2">${shopItemButton(item, owned.has(item.id), profile.equipped_frame === item.id, balance)}</div>
      </div>
    </div>`).join('');

  return `
  <section id="spirit-shop" class="mt-4 scroll-mt-24 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm dark:border-white/10 dark:bg-[#1c1c1c]">
    <div class="flex flex-wrap items-center gap-3 border-b border-stone-200 bg-stone-50 px-6 py-4 dark:border-white/10 dark:bg-white/5">
      <h2 class="flex items-center gap-2 text-sm font-semibold text-stone-800 dark:text-stone-100">
        <span class="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#b85c48] text-white shadow-sm">${svgIcon('gem', 'h-4 w-4')}</span>
        Tàng Bảo Các <span class="font-normal text-stone-400">— Đổi Linh Thạch lấy danh hiệu & khung viền</span>
      </h2>
      <p class="ml-auto flex items-baseline gap-1.5">
        <span class="text-xl font-extrabold text-[#f59e0b]" data-stones-balance="${balance}">${balance.toLocaleString('vi-VN')}</span>
        <span class="text-xs font-medium text-stone-400">Linh Thạch</span>
      </p>
    </div>
    <div class="space-y-6 px-6 py-5">
      <div>
        <h3 class="text-sm font-bold text-stone-800 dark:text-stone-100">Danh hiệu Bình luận</h3>
        <p class="mt-0.5 text-xs text-stone-400">Hiển thị cạnh tên của bạn ở bình luận và đánh giá sao.</p>
        <div class="mt-3 grid gap-2.5 sm:grid-cols-2">${titleCards}</div>
      </div>
      <div>
        <h3 class="text-sm font-bold text-stone-800 dark:text-stone-100">Khung viền Avatar</h3>
        <p class="mt-0.5 text-xs text-stone-400">Xem trước trên avatar của bạn. Viền OWNER, PHÓ ADMIN và Top Tác giả luôn được ưu tiên hơn khung đã mua.</p>
        <div class="mt-3 grid gap-2.5 sm:grid-cols-2">${frameCards}</div>
      </div>
      <div>
        <h3 class="text-sm font-bold text-stone-800 dark:text-stone-100">Thẻ Đề Cử Truyện 24h</h3>
        <p class="mt-0.5 text-xs text-stone-400">Đẩy một truyện đã duyệt lên dải Truyện Đề Cử trên Trang chủ trong 24 giờ (cộng dồn thời gian nếu đang được đề cử).</p>
        <div class="mt-3 flex flex-wrap items-center gap-2">
          <select id="boost-story-select" aria-label="Chọn truyện để Đề Cử 24h" class="min-w-[12rem] flex-1 rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-800 focus:border-[#f59e0b] focus:outline-none focus:ring-2 focus:ring-[#f59e0b]/40 dark:border-white/10 dark:bg-white/5 dark:text-stone-100">
            <option value="">Đang tải danh sách truyện…</option>
          </select>
          <button type="button" id="btn-boost-story" ${balance < BOOST_COST ? 'disabled title="Chưa đủ 200 Linh Thạch"' : ''} class="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#f59e0b] to-[#d97706] px-4 py-2.5 text-sm font-bold text-[#251300] shadow-[0_6px_20px_rgba(245,158,11,0.35)] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50">${svgIcon('sparkles', 'h-4 w-4')} Đề cử 24h · ${BOOST_COST} Linh Thạch</button>
        </div>
        <p id="boost-selected-note" class="mt-2 text-xs text-stone-400"></p>
      </div>
    </div>
  </section>`;
}

function rerenderShop() {
  const old = document.getElementById('spirit-shop');
  if (old && liveProfile) old.outerHTML = shopSectionHtml(liveProfile);
  fillBoostSelect();
}

function boostStoryById(id) {
  return [...boostable.own, ...boostable.popular].find((s) => s.id === id) || null;
}

function updateBoostNote() {
  const sel = document.getElementById('boost-story-select');
  const note = document.getElementById('boost-selected-note');
  if (!sel || !note) return;
  const story = boostStoryById(sel.value);
  if (!story) {
    note.textContent = '';
    return;
  }
  note.innerHTML = story.featured_until && new Date(story.featured_until).getTime() > Date.now()
    ? `Đang được Đề Cử tới ${escapeHtml(formatDate(story.featured_until))} — đề cử tiếp sẽ cộng dồn thời gian.`
    : 'Truyện chưa được Đề Cử — bấm nút để nổi bật trong 24 giờ.';
}

function fillBoostSelect() {
  const sel = document.getElementById('boost-story-select');
  if (!sel) return;
  const opt = (s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.title || 'Truyện không tên')}</option>`;
  const parts = [];
  if (boostable.own.length) parts.push(`<optgroup label="Truyện của tôi">${boostable.own.map(opt).join('')}</optgroup>`);
  if (boostable.popular.length) parts.push(`<optgroup label="Truyện nổi bật">${boostable.popular.map(opt).join('')}</optgroup>`);
  sel.innerHTML = parts.length ? parts.join('') : '<option value="">Chưa có truyện đã duyệt nào</option>';
  updateBoostNote();
}

async function loadBoostOptions(userId) {
  try {
    boostable = await fetchBoostableStories(userId);
  } catch (e) {
    console.warn('[profile] Tải danh sách truyện Đề Cử lỗi:', e);
  }
  fillBoostSelect();
}

async function handleBoostStory() {
  if (!liveProfile) return;
  const sel = document.getElementById('boost-story-select');
  const btn = document.getElementById('btn-boost-story');
  const storyId = sel?.value;
  if (!storyId) {
    setMsg('request-message', 'Hãy chọn một truyện để đề cử.', true);
    return;
  }
  if ((Number(liveProfile.spirit_stones) || 0) < BOOST_COST) {
    setMsg('request-message', `Chưa đủ ${BOOST_COST} Linh Thạch để Đề Cử 24h.`, true);
    return;
  }
  // Xác nhận 2 nhịp trong 4 giây tránh bấm nhầm trừ một lúc 200 Linh Thạch.
  if (Date.now() > boostArmedUntil) {
    boostArmedUntil = Date.now() + 4000;
    if (btn) {
      btn.dataset.armed = '1';
      btn.innerHTML = `${svgIcon('sparkles', 'h-4 w-4')} Bấm lại để xác nhận −${BOOST_COST} Linh Thạch`;
    }
    setTimeout(() => {
      boostArmedUntil = 0;
      if (btn?.dataset.armed) {
        delete btn.dataset.armed;
        btn.innerHTML = `${svgIcon('sparkles', 'h-4 w-4')} Đề cử 24h · ${BOOST_COST} Linh Thạch`;
      }
    }, 4100);
    return;
  }
  boostArmedUntil = 0;
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = 'Đang đề cử…';
  }
  const { error } = await boostStoryWithStones(storyId, BOOST_COST);
  if (error) {
    setMsg('request-message', `Chưa đề cử được: ${error.message || 'Lỗi máy chủ.'}`, true);
    rerenderShop();
    return;
  }
  const entry = boostStoryById(storyId);
  if (entry) entry.featured_until = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
  setMsg('request-message', 'Đã Đề Cử truyện trong 24 giờ! Truyện sẽ nổi bật ở dải Truyện Đề Cử trên Trang chủ.');
  rerenderShop();
}

function wireShopEvents() {
  if (!els.detail || els.detail.dataset.shopWired) return;
  els.detail.dataset.shopWired = '1';
  els.detail.addEventListener('click', async (e) => {
    const buyBtn = e.target.closest('[data-shop-buy]');
    if (buyBtn && liveProfile) {
      const item = spiritItemOf(buyBtn.dataset.shopBuy);
      if (!item) return;
      buyBtn.disabled = true;
      const prevHtml = buyBtn.innerHTML;
      buyBtn.innerHTML = 'Đang đổi…';
      const { error } = await buySpiritItem(item.id, item.cost);
      if (error) {
        setMsg('request-message', `Chưa đổi được ${item.name}: ${error.message || 'Lỗi máy chủ.'}`, true);
        buyBtn.disabled = false;
        buyBtn.innerHTML = prevHtml;
        return;
      }
      liveProfile.unlocked_items = [...new Set([...(liveProfile.unlocked_items || []), item.id])];
      setMsg('request-message', `Đã sở hữu ${item.name}! Bấm "Trang bị" để dùng ngay.`);
      rerenderShop();
      return;
    }

    const equipBtn = e.target.closest('[data-shop-equip]');
    if (equipBtn && liveProfile) {
      const [slot, itemId] = equipBtn.dataset.shopEquip.split(':');
      const field = slot === 'title' ? 'equipped_title' : 'equipped_frame';
      const next = liveProfile[field] === itemId ? null : itemId;
      equipBtn.disabled = true;
      const { error } = await equipSpiritItem(slot, next);
      if (error) {
        setMsg('request-message', `Chưa trang bị được: ${error.message || 'Lỗi máy chủ.'}`, true);
        equipBtn.disabled = false;
        return;
      }
      liveProfile[field] = next;
      if (liveUser) {
        render(liveProfile, liveUser);
        fillBoostSelect();
      }
      return;
    }

    if (e.target.closest('#btn-boost-story')) await handleBoostStory();
  });
  els.detail.addEventListener('change', (e) => {
    if (e.target.id === 'boost-story-select') updateBoostNote();
  });
}

function render(profile, user) {
  const role = profile.role ?? 'reader';
  const approved = profile.is_approved === true;
  const requested = profile.requested_author === true;
  const { name, email } = formatUserIdentity(profile, user.email || '');
  const isAdmin = role === 'admin';
  liveProfile = profile;
  liveUser = user;

  let statusBadge;
  if (role === 'admin') {
    statusBadge = `<span class="inline-flex flex-wrap items-center gap-1.5">${adminBadgeHtml(profile)}<span class="text-xs font-medium text-stone-500 dark:text-stone-400">Quản trị viên</span></span>`;
  } else if (role === 'author' && approved) {
    statusBadge = `<span class="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300">Tác giả đã duyệt</span>`;
  } else if (requested && !approved) {
    statusBadge = `<span class="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-700 dark:bg-amber-900/50 dark:text-amber-300">Đã gửi yêu cầu — đang chờ duyệt</span>`;
  } else {
    statusBadge = `<span class="rounded-full bg-stone-200 px-2.5 py-0.5 text-xs font-medium text-stone-600 dark:bg-stone-700 dark:text-stone-300">Độc giả</span>`;
  }

  // Nút yêu cầu chỉ hiện cho độc giả chưa được duyệt
  const requestBtn = (role === 'reader' && !approved)
    ? `<button id="request-btn" ${requested ? 'disabled' : ''}
         class="rounded-lg bg-[#b85c48] px-4 py-2 text-sm font-medium text-white hover:bg-[#a04f3d] disabled:cursor-not-allowed disabled:opacity-60">
         ${requested ? 'Đã gửi yêu cầu' : 'Gửi yêu cầu làm Tác giả'}
       </button>`
    : '';

  const manageLink = (isAdmin || (role === 'author' && approved))
    ? `<a href="admin.html" class="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 transition hover:bg-stone-100 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800">
         Vào trang quản lý →
       </a>`
    : '';

  els.detail.innerHTML = `
    <div class="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm dark:border-white/10 dark:bg-[#1c1c1c]">
      <div class="flex items-center gap-4 border-b border-stone-200 bg-stone-50 px-6 py-5 dark:border-white/10 dark:bg-white/5">
        ${avatarHtml(profile, user.email || '', { size: 'h-14 w-14', ringGold: isAdmin, topRank: myTopAuthorRank })}
        <div class="min-w-0">
          <p class="flex min-w-0 items-center gap-1.5 truncate font-semibold">
            <span class="min-w-0 truncate ${glowNameClass(profile, myTopAuthorRank) || 'text-stone-800 dark:text-stone-100'}">${escapeHtml(name)}</span>
            ${identityBadgesHtml(profile, myTopAuthorRank, { level: true })}
          </p>
          <p class="truncate text-xs text-stone-500 dark:text-stone-400">Tài khoản thành viên</p>
        </div>
        ${isAdmin ? `<span class="ml-auto hidden shrink-0 sm:inline-flex">${adminBadgeHtml(profile)}</span>` : ''}
      </div>
    </div>

    ${walletSectionHtml(profile, role)}

    ${shopSectionHtml(profile)}

    <div class="mt-4 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm dark:border-white/10 dark:bg-[#1c1c1c]">
      <div class="px-6 py-5">
        <dl class="space-y-4">
          <div>
            <dt class="text-sm text-stone-500 dark:text-stone-400">Email</dt>
            <dd class="mt-0.5 font-medium text-stone-800 dark:text-stone-100">${escapeHtml(email || '—')}</dd>
          </div>
          <div>
            <dt class="text-sm text-stone-500 dark:text-stone-400">Vai trò</dt>
            <dd class="mt-0.5 font-medium text-stone-800 dark:text-stone-100">${ROLE_LABELS[role] ?? escapeHtml(role)}</dd>
          </div>
          <div>
            <dt class="text-sm text-stone-500 dark:text-stone-400">Trạng thái</dt>
            <dd class="mt-0.5">${statusBadge}</dd>
          </div>
        </dl>

        <!-- ===== Cập nhật Tên hiển thị + Ảnh đại diện ===== -->
        <div class="mt-6 rounded-xl border border-stone-200 p-4 dark:border-white/10">
          <h2 class="flex items-center gap-1.5 text-sm font-semibold text-stone-700 dark:text-stone-200">${svgIcon('user', 'h-4 w-4 text-[#b85c48]')} Hồ sơ cá nhân</h2>

          <label class="mt-4 block text-sm font-medium text-stone-600 dark:text-stone-300">Tên hiển thị</label>
          <div class="mt-1.5 flex gap-2">
            <input id="display-name-input" type="text" maxlength="60" value="${escapeHtml(profile.display_name || '')}"
                   placeholder="Tên bạn muốn hiển thị"
                   class="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-800 transition focus:border-[#b85c48] focus:outline-none focus:ring-2 focus:ring-[#b85c48]/40 dark:border-white/10 dark:bg-white/5 dark:text-stone-100" />
            <button id="display-name-save" type="button"
                    class="shrink-0 rounded-lg bg-[#b85c48] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#a04f3d]">Lưu tên</button>
          </div>
          <p id="display-name-msg" class="mt-1.5 hidden text-sm"></p>

          <div class="mt-5 flex items-center gap-4">
            <label for="avatar-input" class="cursor-pointer" aria-label="Chọn ảnh đại diện">
              ${avatarHtml(profile, user.email || '', { size: 'h-16 w-16', ringGold: isAdmin, topRank: myTopAuthorRank })}
            </label>
            <div class="min-w-0 flex-1">
              <label class="block text-sm font-medium text-stone-600 dark:text-stone-300">Ảnh đại diện</label>
              <p class="mt-0.5 text-xs text-stone-400">JPG / PNG / WebP, tối đa 2MB. Tự động crop vuông 300×300.</p>
              <input id="avatar-input" type="file" accept="image/jpeg,image/png,image/webp" class="mt-1.5 hidden" />
              <div class="mt-2 flex items-center gap-2">
                <button id="avatar-pick" type="button"
                        class="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 px-3 py-1.5 text-sm font-medium text-stone-700 transition hover:bg-stone-100 dark:border-white/10 dark:text-stone-300 dark:hover:bg-white/5">
                  ${svgIcon('upload', 'h-4 w-4')} Chọn ảnh
                </button>
                <button id="avatar-remove" type="button"
                        class="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 px-3 py-1.5 text-sm font-medium text-red-600 transition hover:bg-red-50 dark:border-white/10 dark:hover:bg-red-950">
                  ${svgIcon('x', 'h-4 w-4')} Xóa ảnh
                </button>
              </div>
              <p id="avatar-msg" class="mt-1.5 hidden text-sm"></p>
            </div>
          </div>
        </div>

        <div class="mt-6 flex flex-wrap items-center gap-3">
          ${requestBtn}
          ${manageLink}
        </div>
        <p id="request-message" class="mt-3 text-sm text-red-600"></p>
      </div>
    </div>
  `;

  bindProfileEvents(profile, user);
  wireShopEvents();
}

function setMsg(elId, message, isError = false) {
  const el = document.getElementById(elId);
  if (!el) return;
  el.textContent = message;
  el.classList.remove('hidden');
  el.classList.toggle('text-red-600', isError);
  el.classList.toggle('text-emerald-600', !isError);
  el.classList.toggle('dark:text-emerald-400', !isError);
}

async function bindProfileEvents(profile, user) {
  // --- Lưu tên hiển thị ---
  document.getElementById('display-name-save')?.addEventListener('click', async () => {
    const input = document.getElementById('display-name-input');
    const newName = (input?.value || '').trim();
    if (!newName) { setMsg('display-name-msg', 'Tên không được để trống.', true); return; }
    const { error } = await updateProfile(user.id, { display_name: newName });
    if (error) { setMsg('display-name-msg', `Lỗi lưu tên: ${error.message}`, true); return; }
    const { profile: fresh } = await fetchMyProfile(user.id);
    if (fresh) {
      render(fresh, user);
      refreshHeaderAuth();
      setMsg('display-name-msg', 'Đã cập nhật tên hiển thị.', false);
    }
  });

  // --- Upload avatar ---
  const fileInput = document.getElementById('avatar-input');
  const pickBtn = document.getElementById('avatar-pick');
  pickBtn?.addEventListener('click', () => fileInput?.click());

  fileInput?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setMsg('avatar-msg', 'Đang xử lý ảnh...', false);
    try {
      const blob = await compressAvatar(file);
      const { url, error } = await uploadAvatar(blob, user.id);
      if (error || !url) throw new Error(error?.message || 'Upload avatar thất bại.');
      const { error: upErr } = await updateProfile(user.id, { avatar_url: url });
      if (upErr) throw upErr;
      const { profile: fresh } = await fetchMyProfile(user.id);
      if (fresh) {
        render(fresh, user);
        refreshHeaderAuth();
        setMsg('avatar-msg', 'Đã cập nhật ảnh đại diện.', false);
      }
    } catch (err) {
      setMsg('avatar-msg', `Lỗi: ${err?.message || err}`, true);
    } finally {
      if (fileInput) fileInput.value = '';
    }
  });

  // --- Xóa avatar ---
  document.getElementById('avatar-remove')?.addEventListener('click', async () => {
    const { error } = await updateProfile(user.id, { avatar_url: '' });
    if (error) { setMsg('avatar-msg', `Lỗi xóa ảnh: ${error.message}`, true); return; }
    const { profile: fresh } = await fetchMyProfile(user.id);
    if (fresh) {
      render(fresh, user);
      refreshHeaderAuth();
      setMsg('avatar-msg', 'Đã xóa ảnh đại diện.', false);
    }
  });

  // --- Gửi yêu cầu làm tác giả ---
  document.getElementById('request-btn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    const { error } = await requestAuthorRole(user.id);
    if (error) {
      setMsg('request-message', `Lỗi: ${error.message}`, true);
      btn.disabled = false;
      return;
    }
    const { profile: fresh } = await fetchMyProfile(user.id);
    if (!fresh) {
      setMsg('request-message', 'Không tải lại được hồ sơ. Vui lòng tải lại trang.', true);
      btn.disabled = false;
      return;
    }
    render(fresh, user);
  });
}

// ------------------------- Hộp thư Hỗ trợ / Nhắn Admin -------------------------

function renderAdminMessagesList(messages) {
  const list = document.getElementById('admin-msg-list');
  if (!list) return;
  if (!messages.length) {
    list.innerHTML = '<p class="rounded-xl border border-dashed border-stone-300 p-4 text-center text-xs text-stone-500 dark:border-white/10 dark:text-stone-400">Bạn chưa gửi tin nhắn nào cho Admin.</p>';
    return;
  }
  list.innerHTML = `<p class="mb-2 text-xs font-semibold uppercase tracking-wide text-stone-400">Lịch sử tin nhắn (${messages.length})</p>
    <ul class="space-y-2.5">${messages.map((m) => `
      <li class="rounded-xl border border-stone-200 bg-stone-50/60 p-3 dark:border-white/10 dark:bg-white/5">
        <div class="flex flex-wrap items-center gap-2">
          <p class="min-w-0 flex-1 truncate text-sm font-semibold text-stone-800 dark:text-stone-100">${escapeHtml(m.subject)}</p>
          <span class="rounded-full px-2 py-0.5 text-[10px] font-semibold ${m.status === 'replied'
            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
            : 'bg-amber-500/15 text-amber-700 dark:text-amber-400'}">${m.status === 'replied' ? 'Đã trả lời' : 'Đang chờ'}</span>
          <span class="text-[11px] text-stone-400">${escapeHtml(timeAgo(m.created_at))}</span>
        </div>
        <p class="mt-2 whitespace-pre-line text-sm leading-relaxed text-stone-600 dark:text-stone-300">${escapeHtml(m.content)}</p>
        ${m.admin_reply ? `
          <div class="mt-2.5 rounded-lg border border-[#b85c48]/30 bg-[#b85c48]/5 p-2.5">
            <p class="flex items-center gap-1 text-xs font-semibold text-[#b85c48] dark:text-[#d1745f]">${svgIcon('crown', 'h-3 w-3')} Phản hồi từ Admin</p>
            <p class="mt-1 whitespace-pre-line text-sm leading-relaxed text-stone-700 dark:text-stone-200">${escapeHtml(m.admin_reply)}</p>
          </div>` : ''}
      </li>`).join('')}</ul>`;
}

async function loadMyAdminMessages(userId) {
  try {
    const { messages, error } = await fetchMyAdminMessages(userId);
    if (error) throw error;
    renderAdminMessagesList(messages ?? []);
  } catch (e) {
    console.warn('[profile] Không tải được hộp thư hỗ trợ:', e);
    const list = document.getElementById('admin-msg-list');
    if (list) list.innerHTML = '<p class="text-xs text-red-600">Chưa tải được lịch sử tin nhắn. Vui lòng thử lại sau.</p>';
  }
}

function renderAdminMailbox(profile, user) {
  if (!els.messages) return;
  const senderName = profile.display_name?.trim()
    || formatUserIdentity(profile, user.email || '').name
    || '';

  els.messages.innerHTML = `
    <div class="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#1c1c1c] sm:p-6">
      <h2 class="flex items-center gap-2 text-lg font-semibold text-stone-900 dark:text-white">
        <span class="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#b85c48]/15 text-[#b85c48] dark:text-[#d1745f]">${svgIcon('mail', 'h-4 w-4')}</span>
        Hộp thư Hỗ trợ / Nhắn Admin
      </h2>
      <p class="mt-1 text-xs text-stone-500 dark:text-stone-400">
        Cần hỗ trợ kỹ thuật, hỏi thể lệ sự kiện hoặc báo lỗi? Gửi tin cho Admin — câu trả lời sẽ hiện ngay bên dưới và trên Chuông thông báo.
      </p>

      <form id="admin-message-form" class="mt-4 space-y-3">
        <div>
          <label for="admin-msg-subject" class="mb-1 block text-sm font-medium text-stone-600 dark:text-stone-300">Tiêu đề</label>
          <input id="admin-msg-subject" type="text" maxlength="120" required
                 placeholder="VD: Cần hỗ trợ đăng chương mới"
                 class="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-800 placeholder:text-stone-400 focus:border-[#b85c48] focus:outline-none focus:ring-2 focus:ring-[#b85c48]/40 dark:border-white/10 dark:bg-white/5 dark:text-stone-100" />
        </div>
        <div>
          <label for="admin-msg-content" class="mb-1 block text-sm font-medium text-stone-600 dark:text-stone-300">Nội dung</label>
          <textarea id="admin-msg-content" rows="3" maxlength="2000" required
                    placeholder="Mô tả chi tiết để Admin hỗ trợ nhanh hơn..."
                    class="w-full resize-y rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-800 placeholder:text-stone-400 focus:border-[#b85c48] focus:outline-none focus:ring-2 focus:ring-[#b85c48]/40 dark:border-white/10 dark:bg-white/5 dark:text-stone-100"></textarea>
        </div>
        <div class="flex flex-wrap items-center gap-3">
          <button id="admin-msg-submit" type="submit"
                  class="inline-flex items-center gap-1.5 rounded-lg bg-[#b85c48] px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[#a04f3d] disabled:cursor-not-allowed disabled:opacity-60">
            ${svgIcon('mail', 'h-4 w-4')} Gửi tin nhắn
          </button>
          <p id="admin-msg-status" class="hidden text-xs"></p>
        </div>
      </form>

      <div id="admin-msg-list" class="mt-5 border-t border-stone-200 pt-4 dark:border-white/10">
        <p class="text-xs text-stone-400">Đang tải lịch sử...</p>
      </div>
    </div>`;

  document.getElementById('admin-message-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const subjectInput = document.getElementById('admin-msg-subject');
    const contentInput = document.getElementById('admin-msg-content');
    const submitBtn = document.getElementById('admin-msg-submit');
    const subject = (subjectInput?.value || '').trim();
    const content = (contentInput?.value || '').trim();
    if (!subject || !content) {
      setMsg('admin-msg-status', 'Vui lòng nhập đủ Tiêu đề và Nội dung.', true);
      return;
    }
    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Đang gửi…'; }
    try {
      const { message, error } = await createAdminMessage({
        sender_id: user.id,
        sender_name: senderName,
        subject,
        content,
      });
      if (error) throw error;
      if (!message) throw new Error('Không lưu được tin nhắn.');

      // Chuông thông báo: báo cho mọi tài khoản Admin (role = 'admin')
      await notifyAdminUsers({
        title: `Tin nhắn mới từ tác giả: ${senderName || 'Thành viên'}`,
        message: subject,
        story_id: null,
        excludeUserId: user.id,
      });

      if (subjectInput) subjectInput.value = '';
      if (contentInput) contentInput.value = '';
      setMsg('admin-msg-status', 'Đã gửi tin nhắn cho Admin.', false);
      await loadMyAdminMessages(user.id);
    } catch (err) {
      console.warn('[profile] Gửi tin nhắn cho Admin thất bại:', err);
      setMsg('admin-msg-status', `Lỗi gửi tin nhắn: ${err?.message || err}`, true);
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = `${svgIcon('mail', 'h-4 w-4')} Gửi tin nhắn`;
      }
    }
  });

  loadMyAdminMessages(user.id);
}

function renderMessage(message, isError = false) {
  els.detail.innerHTML =
    `<p class="py-16 text-center ${isError ? 'text-red-600' : 'text-stone-500 dark:text-stone-400'}">${escapeHtml(message)}</p>`;
}

// Danh hiệu Cấp bậc (#74): Độc giả tính theo tổng số chương đã lưu đọc
// trong Tủ sách (theo chương xa nhất của từng truyện có tiến độ); Tác giả
// (chỉ tài khoản author/admin) theo tổng số chương đã đăng. Tự động từ
// thành tích thật — không lưu điểm.
async function fillProfileRanks(profile, user) {
  const el = document.getElementById('profile-ranks');
  if (!el) return;
  const prog = getReadingProgress();
  const savedChapters = Object.values(prog).reduce(
    (sum, e) => sum + Math.max(1, Number(e?.chapterNumber) || 1), 0);
  const reader = getReaderRank(savedChapters);
  const role = profile?.role || 'reader';
  const isAuthor = role === 'author' || role === 'admin';

  const chip = (icon, name, title) => `<span title="${escapeHtml(title)}" class="inline-flex items-center gap-1.5 rounded-full border border-amber-400/50 bg-amber-500/15 px-2.5 py-1 text-xs font-bold text-amber-600 dark:text-amber-300">${svgIcon(icon, 'h-3.5 w-3.5')} ${escapeHtml(name)}</span>`;
  const row = (label, detailHtml, chipHtml) => `
    <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <span class="w-16 shrink-0 text-sm text-stone-500 dark:text-stone-400">${label}</span>
      ${chipHtml}
      <span class="text-xs text-stone-400 dark:text-stone-500">${detailHtml}</span>
    </div>`;

  el.innerHTML = `
    <div class="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#1c1c1c] sm:p-5">
      <h2 class="flex items-center gap-1.5 text-sm font-semibold text-stone-900 dark:text-white">${svgIcon('crown', 'h-4 w-4 text-[#f59e0b]')} Danh hiệu của bạn</h2>
      <div class="mt-3 space-y-2.5">
        ${row('Độc giả', `Đã lưu đọc ${savedChapters} chương trong Tủ sách${reader.nextName ? ` · còn ${reader.remaining} chương để thăng “${escapeHtml(reader.nextName)}”` : ' · danh hiệu cao nhất'}`,
          chip('book', reader.name, 'Danh hiệu Độc giả'))}
        ${isAuthor ? row('Tác giả', '<span id="profile-author-rank-detail">Đang tính theo tổng số chương đã đăng…</span>',
          `<span id="profile-author-rank-chip">${chip('pen', 'Đang tính…', 'Danh hiệu Tác giả')}</span>`) : ''}
        ${myTopAuthorRank ? row('Bục Vinh Danh', 'Tổng lượt xem các tác phẩm thuộc nhóm cao nhất hệ thống', topAuthorBadgeHtml(myTopAuthorRank)) : ''}
      </div>
    </div>`;

  if (!isAuthor) return;
  try {
    const { total, error } = await fetchAuthorChapterTotal(user.id);
    if (error) throw error;
    const rank = getAuthorRank(total);
    const chipEl = document.getElementById('profile-author-rank-chip');
    if (chipEl) chipEl.innerHTML = chip('pen', rank.name, 'Danh hiệu Tác giả');
    const detEl = document.getElementById('profile-author-rank-detail');
    if (detEl) detEl.textContent = `Đã đăng ${total} chương${rank.nextName ? ` · còn ${rank.remaining} chương để thăng “${rank.nextName}”` : ' · danh hiệu cao nhất'}`;
  } catch (e) {
    console.warn('[profile] Không tải được danh hiệu tác giả:', e);
    const detEl = document.getElementById('profile-author-rank-detail');
    if (detEl) detEl.textContent = 'Chưa tải được tổng số chương đã đăng.';
  }
}

async function init() {
  await mountHeader({ search: false });
  mountFooter();

  const user = await getCurrentUser();
  if (!user) {
    window.location.href = 'login.html';
    return;
  }

  let profile = null;
  try {
    ({ profile } = await fetchMyProfile(user.id));
  } catch { /* hiển thị thông báo bên dưới */ }

  if (!profile) {
    renderMessage('Không tìm thấy hồ sơ. Vui lòng liên hệ quản trị viên.', true);
    return;
  }

  // Hạng Top tác giả của chính mình (#85) — cache ở api.js, lỗi êm bên trong.
  try { myTopAuthorRank = (await fetchTopAuthorRanks()).get(user.id) || null; }
  catch { /* không gắn hạng Top */ }

  render(profile, user);
  // Mở từ Header (#92): khối #spirit-shop chỉ có sau khi tải hồ sơ xong nên
  // trình duyệt không tự nhảy neo — cuộn tay tới đúng vị trí (khối đã có
  // sẵn scroll-mt-24 để tiêu đề không bị Header sticky che khuất).
  if (location.hash === '#spirit-shop') {
    try {
      document.getElementById('spirit-shop')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) {
      console.warn('[profile] Không cuộn được tới Tàng Bảo Các:', e);
    }
  }
  loadBoostOptions(user.id); // Danh sách truyện chọn Đề Cử 24h (#90)
  renderAdminMailbox(profile, user);
  fillProfileRanks(profile, user); // Danh hiệu Cấp bậc (#74) — tự xử lý lỗi bên trong
}

init();
