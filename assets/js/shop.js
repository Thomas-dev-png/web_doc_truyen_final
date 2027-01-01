// ============================================================
// assets/js/shop.js  —  logic trang Tàng Bảo Các (shop.html, #94)
// - Banner số dư Linh Thạch (đồng bộ thời gian thực qua
//   sự kiện tvc:stones-changed, giống pill trên Header #89)
// - 3 khu vực cửa hàng (chuyển từ profile.html #90):
//   Danh hiệu Bình luận / Khung viền Avatar / Thẻ Đề Cử Truyện 24h
//   — mua + trang bị + đề cử qua RPC ở api.js
// - V2 (#100): Rương Báu May Mắn 30 LT/lượt, Màu Tên Hiển Thị,
//   Khung Thẻ Bình Luận và vật phẩm độc quyền chỉ mở từ rương.
// - #102: tỷ lệ Rương 4% hiếm + bảo hiểm 25 lượt, Linh Thạch bay lên Ví
//   kèm nhảy số, pháo hoa & reveal vật phẩm khi trúng hiếm.
// - Chưa đăng nhập: xem trước toàn bộ danh mục, bấm Đổi/Đề cử
//   sẽ dẫn tới login.html
// ============================================================

import { mountHeader, mountFooter } from './layout.js';
import { getCurrentUser } from './auth.js';
import {
  fetchMyProfile,
  buySpiritItem, equipSpiritItem, boostStoryWithStones, fetchBoostableStories, openMysteryChest, dispatchStonesChanged,
} from './api.js';
import {
  escapeHtml, svgIcon, avatarHtml,
  TITLE_ITEMS, FRAME_ITEMS, NAME_COLOR_ITEMS, COMMENT_SKIN_ITEMS, BANNER_ITEMS, bannerLayersHtml, BOOST_COST, spiritItemOf, equippedTitleBadgeHtml, formatDate, skinOverlayHtmlForItem,
} from './utils.js';

const CHEST_COST = 30; // Linh Thạch mỗi lượt mở Rương Báu (#100)
const CHEST_PITY_MAX = 25; // Bảo hiểm vận may: lượt 25 liên tiếp chưa trúng hiếm chắc chắn nổ (#102)

const els = {
  root: document.getElementById('shop-root'),
  message: document.getElementById('shop-message'),
};

// Hồ sơ đang hiển thị: các luồng mua/trang bị/đề cử cập nhật tại chỗ rồi
// vẽ lại cửa hàng; listener giữ số dư khớp với Header (#89).
let liveProfile = null;
let guest = false; // chưa đăng nhập -> xem trước danh mục, nút Đổi dẫn login
let boostable = { own: [], popular: [] };
let boostArmedUntil = 0;

window.addEventListener('tvc:stones-changed', (e) => {
  const delta = Number(e.detail?.delta) || 0;
  if (liveProfile && delta) {
    liveProfile.spirit_stones = Math.max(0, (Number(liveProfile.spirit_stones) || 0) + delta);
    if (!guest) renderShop();
  }
});

function shopMsg(message, isError = false) {
  if (!els.message) return;
  els.message.innerHTML = message
    ? `<div role="status" class="mb-4 flex items-center gap-2 rounded-xl border px-4 py-3 text-sm ${isError
        ? 'border-red-400/50 bg-red-500/10 text-red-600 dark:text-red-300'
        : 'border-emerald-400/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'}">${svgIcon(isError ? 'lock' : 'check', 'h-4 w-4 shrink-0')}<span>${escapeHtml(message)}</span></div>`
    : '';
}

// Nút hành động cho từng vật phẩm: Đổi ngay (chưa có) / Trang bị / Đang dùng.
// Khách chưa đăng nhập: nút dẫn tới login.html thay vì gọi RPC.
function shopItemButton(item, owned, equipped, balance) {
  const base = 'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50';
  if (guest) {
    return `<a href="login.html?next=${encodeURIComponent('shop.html')}" class="${base} border border-[#f59e0b]/50 bg-[#f59e0b]/10 text-amber-600 hover:bg-[#f59e0b]/20 dark:text-amber-300">${svgIcon('gem', 'h-3.5 w-3.5')} Đăng nhập để đổi</a>`;
  }
  if (item.exclusive && !owned) {
    return `<button type="button" disabled title="Vật phẩm độc quyền — mở Rương Báu May Mắn để nhận" class="${base} cursor-not-allowed border border-amber-400/60 bg-gradient-to-r from-amber-500/15 to-[#b85c48]/15 font-bold text-amber-600 dark:text-amber-300">${svgIcon('gift', 'h-3.5 w-3.5')} Độc quyền Rương Báu</button>`;
  }
  if (!owned) {
    return `<button type="button" data-shop-buy="${item.id}" ${balance < item.cost ? 'disabled title="Chưa đủ Linh Thạch"' : ''} class="${base} bg-gradient-to-r from-[#f59e0b] to-[#d97706] text-[#251300] shadow-[0_4px_14px_rgba(245,158,11,0.35)] hover:brightness-105">${svgIcon('gem', 'h-3.5 w-3.5')} Đổi ngay · ${item.cost.toLocaleString('vi-VN')}</button>`;
  }
  if (equipped) {
    return `<button type="button" data-shop-equip="${item.slot}:${item.id}" class="${base} border border-emerald-400/60 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300">${svgIcon('check', 'h-3.5 w-3.5')} Đang dùng — bấm để tháo</button>`;
  }
  return `<button type="button" data-shop-equip="${item.slot}:${item.id}" class="${base} border border-[#b85c48]/50 text-[#b85c48] hover:bg-[#b85c48]/10 dark:text-[#e08a73]">${svgIcon('sparkles', 'h-3.5 w-3.5')} Trang bị</button>`;
}

function framePreviewHtml(item, profile) {
  // Xem trước trực tiếp trên avatar thật qua avatarHtml (#100): vòng CSS
  // xoay + lớp phủ họa tiết SVG hiển thị đúng như ngoài bình luận.
  return avatarHtml({
    avatar_url: profile?.avatar_url || '',
    display_name: profile?.display_name || 'Bạn',
    role: 'reader',
    equipped_frame: item.id,
  }, '', { size: 'h-12 w-12' });
}

function sectionShell(icon, title, desc, inner) {
  return `
  <section class="mt-4 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm dark:border-white/10 dark:bg-[#1c1c1c]">
    <div class="border-b border-stone-200 bg-stone-50 px-6 py-4 dark:border-white/10 dark:bg-white/5">
      <h2 class="flex items-center gap-2 text-sm font-semibold text-stone-800 dark:text-stone-100">
        <span class="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#b85c48] text-white shadow-sm">${svgIcon(icon, 'h-4 w-4')}</span>
        ${escapeHtml(title)}
      </h2>
      <p class="mt-1 text-xs text-stone-400">${escapeHtml(desc)}</p>
    </div>
    <div class="px-6 py-5">${inner}</div>
  </section>`;
}

function bannerHtml(profile) {
  const balance = guest ? null : (Number(profile?.spirit_stones) || 0);
  return `
  <section class="overflow-hidden rounded-3xl border border-[#f59e0b]/40 bg-gradient-to-br from-[#f59e0b]/15 via-white to-white shadow-sm dark:from-[#f59e0b]/15 dark:via-[#1c1c1c] dark:to-[#1c1c1c]">
    <div class="flex flex-col gap-4 p-4 sm:p-6 md:flex-row md:items-center md:justify-between">
      <div class="min-w-0 flex-1">
        <div class="flex items-center gap-3">
          <span class="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#f59e0b] to-[#d97706] text-[#251300] shadow-[0_0_24px_rgba(245,158,11,0.45)]">${svgIcon('gem', 'h-6 w-6')}</span>
          <h1 class="text-2xl font-extrabold tracking-tight text-stone-900 dark:text-white">Tàng Bảo Các</h1>
        </div>
        <p class="mt-2 w-full text-sm leading-relaxed text-stone-500 dark:text-stone-400">Dùng Linh Thạch tích lũy từ việc đọc truyện và tương tác để đổi danh hiệu, khung viền avatar và đưa truyện lên dải Đề Cử Trang chủ.</p>
      </div>
      <div class="grid w-full grid-cols-2 items-center gap-2.5 sm:flex md:w-auto">
        <p class="flex items-baseline justify-center gap-1.5 rounded-2xl border border-[#f59e0b]/50 bg-[#f59e0b]/10 px-4 py-2">
          <span class="text-[#f59e0b]">${svgIcon('gem', 'h-4 w-4 translate-y-0.5')}</span>
          <span class="text-xl font-extrabold text-amber-700 dark:text-[#f59e0b]" ${balance != null ? `data-stones-balance="${balance}"` : ''}>${balance != null ? balance.toLocaleString('vi-VN') : '—'}</span>
          <span class="text-xs font-medium text-stone-400">Linh Thạch</span>
        </p>
        ${guest
          ? `<a href="login.html?next=${encodeURIComponent('shop.html')}" class="inline-flex h-full items-center justify-center gap-1.5 rounded-full bg-[#b85c48] px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[#a04f3d]">${svgIcon('lock', 'h-4 w-4')} Đăng nhập để đổi đồ</a>`
          : `<a href="profile.html#spirit-wallet" class="inline-flex h-full items-center justify-center gap-1.5 rounded-full border border-[#f59e0b]/50 px-4 py-2 text-sm font-semibold text-amber-600 transition hover:bg-[#f59e0b]/15 dark:text-amber-300">${svgIcon('sparkles', 'h-4 w-4')} Ví & Nhiệm vụ ngày</a>`}
      </div>
    </div>
  </section>`;
}

function shopSectionsHtml(profile) {
  const owned = new Set(guest ? [] : (profile?.unlocked_items || []));
  const balance = guest ? 0 : (Number(profile?.spirit_stones) || 0);

  const titleCards = TITLE_ITEMS.map((item) => `
    <div class="rounded-2xl border border-stone-200 p-3.5 dark:border-white/10">
      <div class="flex flex-wrap items-center gap-1.5">${equippedTitleBadgeHtml({ equipped_title: item.id })}${owned.has(item.id) ? '' : item.exclusive ? '<span class="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-[#f59e0b]/15 to-[#b85c48]/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-600 dark:text-amber-300">Độc quyền Rương Báu</span>' : '<span class="text-xs text-stone-400">chưa sở hữu</span>'}</div>
      <p class="mt-2 text-sm font-semibold text-stone-800 dark:text-stone-100">${escapeHtml(item.name)}</p>
      <p class="mt-0.5 flex items-center gap-1 text-xs text-stone-400">${item.exclusive ? `<span class="inline-flex items-center gap-1 font-semibold text-amber-600 dark:text-amber-300">${svgIcon('gift', 'h-3 w-3')} Chỉ mở từ Rương Báu May Mắn</span>` : `${svgIcon('gem', 'h-3 w-3 text-[#f59e0b]')} ${item.cost.toLocaleString('vi-VN')} Linh Thạch`}</p>
      <div class="mt-2.5">${shopItemButton(item, owned.has(item.id), profile?.equipped_title === item.id, balance)}</div>
    </div>`).join('');

  const frameCards = FRAME_ITEMS.map((item) => `
    <div class="flex items-center gap-3 rounded-2xl border border-stone-200 p-3.5 dark:border-white/10">
      ${framePreviewHtml(item, profile)}
      <div class="min-w-0 flex-1">
        <p class="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-stone-800 dark:text-stone-100"><span class="truncate">${escapeHtml(item.name)}</span>${item.exclusive && !owned.has(item.id) ? '<span class="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-[#f59e0b]/15 to-[#b85c48]/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-600 dark:text-amber-300">Độc quyền Rương Báu</span>' : ''}</p>
        <p class="mt-0.5 flex items-center gap-1 text-xs text-stone-400">${item.exclusive ? `<span class="inline-flex items-center gap-1 font-semibold text-amber-600 dark:text-amber-300">${svgIcon('gift', 'h-3 w-3')} Chỉ mở từ Rương Báu May Mắn</span>` : `${svgIcon('gem', 'h-3 w-3 text-[#f59e0b]')} ${item.cost.toLocaleString('vi-VN')} Linh Thạch`}</p>
        <div class="mt-2">${shopItemButton(item, owned.has(item.id), profile?.equipped_frame === item.id, balance)}</div>
      </div>
    </div>`).join('');

  const nameColorCards = NAME_COLOR_ITEMS.map((item) => `
    <div class="rounded-2xl border border-stone-200 p-3.5 dark:border-white/10">
      <p class="text-base font-bold ${item.nameCls}">Tên hiển thị của bạn</p>
      <p class="mt-0.5 flex items-center gap-1 text-xs text-stone-400">${svgIcon('gem', 'h-3 w-3 text-[#f59e0b]')} ${item.cost.toLocaleString('vi-VN')} Linh Thạch</p>
      <div class="mt-2.5">${shopItemButton(item, owned.has(item.id), profile?.equipped_name_color === item.id, balance)}</div>
    </div>`).join('');

  const skinCards = COMMENT_SKIN_ITEMS.map((item) => `
    <div class="${item.skinCls} rounded-2xl border p-3.5">${skinOverlayHtmlForItem(item)}
      <p class="text-sm font-semibold">Bình luận của bạn</p>
      <p class="mt-0.5 text-xs opacity-80">${escapeHtml(item.description || 'Khung hộp bình luận sẽ khoác lên mọi bình luận & đánh giá sao của bạn.')}</p>
      <p class="mt-1.5 flex items-center gap-1 text-xs opacity-80">${svgIcon('gem', 'h-3 w-3')} ${item.cost.toLocaleString('vi-VN')} Linh Thạch</p>
      <div class="mt-2.5">${shopItemButton(item, owned.has(item.id), profile?.equipped_comment_skin === item.id, balance)}</div>
    </div>`).join('');

  const bannerCards = BANNER_ITEMS.map((item) => `
    <div class="rounded-2xl border border-stone-200 p-3.5 dark:border-white/10">
      <div class="relative h-24 overflow-hidden rounded-xl border border-stone-200 dark:border-white/10">${bannerLayersHtml(item)}
        <div class="tvc-banner-content flex h-full items-center gap-3 px-4">
          ${avatarHtml(profile, '', { size: 'h-11 w-11' })}
          <div class="min-w-0">
            <p class="truncate text-sm font-bold text-stone-800 dark:text-white">${escapeHtml(profile?.display_name || 'Tên của bạn')}</p>
            <p class="truncate text-xs text-stone-500 dark:text-stone-300">Thẻ đầu trang hồ sơ</p>
          </div>
        </div>
      </div>
      <p class="mt-2.5 flex flex-wrap items-center gap-1.5 text-sm font-semibold text-stone-800 dark:text-stone-100"><span class="truncate">${escapeHtml(item.name)}</span>${profile?.equipped_banner === item.id ? '<span class="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-600 dark:text-emerald-300">' + svgIcon('check', 'h-3 w-3') + 'Đang dùng</span>' : ''}</p>
      <p class="mt-0.5 flex items-center gap-1 text-xs text-stone-400">${svgIcon('gem', 'h-3 w-3 text-[#f59e0b]')} ${item.cost.toLocaleString('vi-VN')} Linh Thạch</p>
      <div class="mt-2.5">${shopItemButton(item, owned.has(item.id), profile?.equipped_banner === item.id, balance)}</div>
    </div>`).join('');

  const boostInner = guest
    ? `<div class="flex flex-wrap items-center gap-2">
        <p class="text-sm text-stone-500 dark:text-stone-400">Đăng nhập để chọn truyện và Đề Cử 24 giờ bằng Linh Thạch.</p>
        <a href="login.html?next=${encodeURIComponent('shop.html')}" class="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#f59e0b] to-[#d97706] px-4 py-2.5 text-sm font-bold text-[#251300] shadow-[0_6px_20px_rgba(245,158,11,0.35)] transition hover:brightness-105">${svgIcon('megaphone', 'h-4 w-4')} Đề cử 24h · ${BOOST_COST} Linh Thạch</a>
      </div>`
    : `<div class="flex flex-wrap items-center gap-2">
        <select id="boost-story-select" aria-label="Chọn truyện để Đề Cử 24h" class="min-w-[12rem] flex-1 rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-800 focus:border-[#f59e0b] focus:outline-none focus:ring-2 focus:ring-[#f59e0b]/40 dark:border-white/10 dark:bg-white/5 dark:text-stone-100">
          <option value="">Đang tải danh sách truyện…</option>
        </select>
        <button type="button" id="btn-boost-story" ${balance < BOOST_COST ? 'disabled title="Chưa đủ 200 Linh Thạch"' : ''} class="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#f59e0b] to-[#d97706] px-4 py-2.5 text-sm font-bold text-[#251300] shadow-[0_6px_20px_rgba(245,158,11,0.35)] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50">${svgIcon('sparkles', 'h-4 w-4')} Đề cử 24h · ${BOOST_COST} Linh Thạch</button>
      </div>
      <p id="boost-selected-note" class="mt-2 text-xs text-stone-400"></p>`;

  return `
    ${sectionShell('crown', 'Danh hiệu Bình luận', 'Hiển thị cạnh tên của bạn ở bình luận và đánh giá sao.', `<div class="grid gap-2.5 sm:grid-cols-2">${titleCards}</div>`)}
    ${sectionShell('gem', 'Khung viền Avatar', 'Xem trước trên avatar của bạn. Viền OWNER, PHÓ ADMIN và Top Tác giả luôn được ưu tiên hơn khung đã mua.', `<div class="grid gap-2.5 sm:grid-cols-2">${frameCards}</div>`)}
    ${sectionShell('sparkles', 'Màu Tên Hiển Thị', 'Đổi màu tên của bạn ở bình luận, đánh giá sao và thẻ hồ sơ — áp dụng tự động khắp trang.', `<div class="grid gap-2.5 sm:grid-cols-2">${nameColorCards}</div>`)}
    ${sectionShell('layers', 'Khung Thẻ Bình Luận', 'Khoác lớp nền và viền nghệ thuật lên mọi hộp bình luận của bạn trên Trang truyện & Trang đọc.', `<div class="grid gap-2.5 sm:grid-cols-2">${skinCards}</div>`)}
    <div id="shop-banners" class="scroll-mt-24">${sectionShell('image', 'Ảnh Bìa Hồ Sơ', 'Biến thẻ đầu trang cá nhân và hồ sơ công khai thành bức tranh nghệ thuật — xem trước sống động ngay bên dưới.', `<div class="grid gap-2.5 sm:grid-cols-2">${bannerCards}</div>`)}</div>
    ${sectionShell('megaphone', 'Thẻ Đề Cử Truyện 24h', 'Đẩy một truyện đã duyệt lên dải Truyện Đề Cử trên Trang chủ trong 24 giờ (cộng dồn thời gian nếu đang được đề cử).', boostInner)}`;
}

// ============================================================
// HIỆU ỨNG MỞ RƯƠNG BÁU (#102)
// - Trúng Linh Thạch: hạt ngọc SVG bung quanh rương rồi bay cong lên
//   pill số dư (Header/Banner), chạm đâu nhảy số cộng dồn tới đó, rồi
//   bắn tvc:stones-changed để đồng bộ cache Header/Ví.
// - Trúng vật phẩm hiếm: pháo hoa đa sắc + modal reveal (avatar thật
//   trong Khung Tinh Tú với hào quang xoay / huy hiệu Thiên Mệnh lướt
//   ánh kim) kèm nút Trang bị ngay.
// - prefers-reduced-motion: bỏ qua hạt/pháo hoa, báo kết quả trực tiếp.
// ============================================================
// === CHEST FX BEGIN (#102) ===

const prefersReducedMotion = () => {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; }
  catch { return false; }
};
const fmtStones = (n) => (Number(n) || 0).toLocaleString('vi-VN');

function stonesPillTargets() {
  const all = [...document.querySelectorAll('[data-stones-balance]')];
  const visible = all.filter((el) => el.getClientRects().length > 0);
  return visible.length ? visible : all;
}

function setPillBalances(value) {
  const txt = fmtStones(value);
  stonesPillTargets().forEach((el) => { el.textContent = txt; });
}

function bumpPillBalances() {
  stonesPillTargets().forEach((el) => {
    el.classList.remove('tvc-stones-bump');
    void el.offsetWidth; // restart animation
    el.classList.add('tvc-stones-bump');
  });
}

function flyStonesToWallet({ fromRect, baseBalance, newBalance }) {
  const COUNT = 9;
  const pills = stonesPillTargets();
  const tRect = pills[0]?.getBoundingClientRect();
  const sx = fromRect ? fromRect.left + fromRect.width / 2 : window.innerWidth / 2;
  const sy = fromRect ? fromRect.top + fromRect.height / 2 : window.innerHeight / 2;
  const hasTarget = Boolean(tRect && tRect.width > 0);
  const tx = hasTarget ? tRect.left + tRect.width / 2 : sx;
  const ty = hasTarget ? tRect.top + tRect.height / 2 : Math.max(40, sy - 160);
  const total = newBalance - baseBalance;
  return new Promise((resolve) => {
    let landed = 0;
    let settled = false;
    const spans = [];
    const finishAll = () => {
      if (settled) return;
      settled = true;
      setPillBalances(newBalance);
      resolve();
    };
    for (let i = 0; i < COUNT; i++) {
      const el = document.createElement('span');
      el.className = 'pointer-events-none fixed left-0 top-0 z-[70]';
      el.setAttribute('aria-hidden', 'true');
      const gemCls = ['text-[#f59e0b]', 'text-amber-300', 'text-[#e08a73]'][i % 3];
      el.innerHTML = svgIcon('gem', `h-4 w-4 ${gemCls} drop-shadow-[0_0_6px_rgba(245,158,11,0.7)]`);
      el.style.transform = `translate(${sx}px, ${sy}px)`;
      document.body.appendChild(el);
      spans.push(el);
      const onLanded = () => {
        el.remove();
        landed += 1;
        const shown = landed >= COUNT ? newBalance : Math.round(baseBalance + (total * landed) / COUNT);
        setPillBalances(shown);
        if (landed >= COUNT) finishAll();
      };
      try {
        const ang = Math.random() * Math.PI * 2;
        const dist = 34 + Math.random() * 42;
        const bx = sx + Math.cos(ang) * dist;
        const by = sy + Math.sin(ang) * dist * 0.7;
        const mx = (bx + tx) / 2;
        const my = (by + ty) / 2 - (70 + Math.random() * 60);
        const anim = el.animate([
          { transform: `translate(${sx}px, ${sy}px) scale(1)`, opacity: 1, offset: 0 },
          { transform: `translate(${bx}px, ${by}px) scale(1.15)`, opacity: 1, offset: 0.22 },
          { transform: `translate(${mx}px, ${my}px) scale(0.9)`, opacity: 1, offset: 0.58 },
          { transform: `translate(${tx}px, ${ty}px) scale(0.35)`, opacity: 0.85, offset: 1 },
        ], { duration: 820, delay: i * 65, easing: 'cubic-bezier(.35,.6,.3,1)', fill: 'backwards' });
        anim.onfinish = onLanded;
        anim.oncancel = onLanded;
      } catch (e) {
        console.warn('[shop] khong bay duoc hat Linh Thach:', e);
        onLanded();
      }
    }
    // Dọn an toàn mọi trường hợp (tab ẩn, animation bị hủy...).
    setTimeout(() => { spans.forEach((el) => el.remove()); finishAll(); }, 2600);
  });
}

function spawnFireworks() {
  const wrap = document.createElement('div');
  wrap.className = 'pointer-events-none fixed inset-0 z-[70] overflow-hidden';
  wrap.setAttribute('aria-hidden', 'true');
  document.body.appendChild(wrap);
  const colors = ['#f59e0b', '#b85c48', '#10b981', '#a78bfa', '#38bdf8', '#fde68a'];
  const bursts = [
    { x: window.innerWidth / 2, y: window.innerHeight * 0.42, n: 16 },
    { x: window.innerWidth * 0.28, y: window.innerHeight * 0.28, n: 12 },
    { x: window.innerWidth * 0.72, y: window.innerHeight * 0.28, n: 12 },
  ];
  bursts.forEach((b, bi) => {
    for (let i = 0; i < b.n; i++) {
      const ang = (i / b.n) * Math.PI * 2 + Math.random() * 0.3;
      const dist = 70 + Math.random() * 95;
      const dx = Math.cos(ang) * dist;
      const dy = Math.sin(ang) * dist + 30; // hơi chùng xuống như pháo hoa thật
      const color = colors[(i + bi * 2) % colors.length];
      const p = document.createElement('span');
      const sz = (3 + Math.random() * 4).toFixed(1);
      p.style.cssText = `position:absolute;left:${b.x}px;top:${b.y}px;width:${sz}px;height:${sz}px;border-radius:9999px;background:${color};box-shadow:0 0 8px ${color}`;
      wrap.appendChild(p);
      try {
        p.animate([
          { transform: 'translate(-50%,-50%) scale(1)', opacity: 1 },
          { transform: `translate(calc(-50% + ${dx.toFixed(1)}px), calc(-50% + ${dy.toFixed(1)}px)) scale(.35)`, opacity: 0 },
        ], { duration: 950 + Math.random() * 450, delay: bi * 160, easing: 'cubic-bezier(.17,.67,.35,1)', fill: 'forwards' });
      } catch (e) {
        console.warn('[shop] khong ban duoc phao hoa:', e);
      }
    }
  });
  setTimeout(() => wrap.remove(), 2200); // tự dọn sạch DOM sau 2.2s (#102)
}

function chestEquipField(slot) {
  return slot === 'title' ? 'equipped_title'
    : slot === 'frame' ? 'equipped_frame'
    : slot === 'name_color' ? 'equipped_name_color'
    : slot === 'banner' ? 'equipped_banner'
    : 'equipped_comment_skin';
}

function showChestRewardModal(reward) {
  return new Promise((resolve) => {
    const item = spiritItemOf(reward?.reward_item);
    const isFrame = item?.slot === 'frame';
    const isTitle = item?.slot === 'title';
    const overlay = document.createElement('div');
    overlay.className = 'fixed inset-0 z-[80] flex items-center justify-center p-4';
    overlay.innerHTML = `
      <div class="absolute inset-0 bg-black/70 backdrop-blur-sm" data-reward-close></div>
      <div class="tvc-reveal-pop relative w-full max-w-sm rounded-3xl border border-[#f59e0b]/50 bg-white p-6 text-center shadow-2xl dark:bg-[#1c1c1c]" role="dialog" aria-modal="true">
        <p class="flex items-center justify-center gap-1.5 text-xs font-bold uppercase tracking-widest text-amber-600 dark:text-amber-300">${svgIcon('sparkles', 'h-4 w-4')} Vật phẩm hiếm độc quyền</p>
        ${isFrame ? `
        <div class="relative mx-auto mt-5 h-40 w-40">
          <div class="tvc-reveal-rays absolute -inset-10 rounded-full"></div>
          <div class="absolute inset-0 flex items-center justify-center">${avatarHtml({ ...(liveProfile || {}), equipped_frame: item.id }, liveProfile?.email || '', { size: 'h-28 w-28' })}</div>
        </div>` : isTitle ? `
        <div class="mt-6 flex justify-center">
          <span class="tvc-shimmer inline-flex items-center gap-2 rounded-full border px-5 py-2 text-base font-extrabold uppercase tracking-wide ${item.chip}">${svgIcon('sparkles', 'h-5 w-5')} ${escapeHtml(item.name)}</span>
        </div>` : `
        <div class="mx-auto mt-5 flex h-20 w-20 items-center justify-center rounded-3xl bg-gradient-to-br from-[#f59e0b] to-[#b85c48] text-white shadow-[0_0_28px_rgba(245,158,11,0.5)]">${svgIcon('gift', 'h-10 w-10')}</div>`}
        <p class="mt-5 text-lg font-extrabold text-stone-900 dark:text-white">${escapeHtml(item?.name || reward?.reward_label || 'Vật phẩm hiếm')}</p>
        <p class="mt-1 text-sm text-stone-500 dark:text-stone-400">Chúc mừng! Vật phẩm độc quyền chỉ mở từ Rương Báu May Mắn đã thuộc về bạn.</p>
        <div class="mt-6 flex gap-2">
          <button type="button" data-reward-equip class="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#f59e0b] to-[#d97706] px-4 py-2.5 text-sm font-bold text-[#251300] shadow-[0_6px_20px_rgba(245,158,11,0.4)] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50">${svgIcon('sparkles', 'h-4 w-4')} Trang bị ngay</button>
          <button type="button" data-reward-close class="inline-flex items-center justify-center rounded-full border border-stone-300 px-4 py-2.5 text-sm font-semibold text-stone-600 transition hover:bg-stone-100 dark:border-white/15 dark:text-stone-300 dark:hover:bg-white/5">Để sau</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    const onKey = (e) => { if (e.key === 'Escape') close('later'); };
    const close = (result) => {
      document.removeEventListener('keydown', onKey);
      overlay.remove();
      resolve(result);
    };
    overlay.querySelectorAll('[data-reward-close]').forEach((el) => {
      el.addEventListener('click', () => close('later'));
    });
    document.addEventListener('keydown', onKey);
    const equipBtn = overlay.querySelector('[data-reward-equip]');
    equipBtn?.addEventListener('click', async () => {
      if (!item || !liveProfile || guest) { close('later'); return; }
      equipBtn.disabled = true;
      equipBtn.textContent = 'Đang trang bị…';
      const { error } = await equipSpiritItem(item.slot, item.id);
      if (error) {
        console.warn('[shop] trang bị vật phẩm rương lỗi:', error.message || error);
        shopMsg(`Chưa trang bị được: ${error.message || 'Lỗi máy chủ.'}`, true);
        equipBtn.disabled = false;
        equipBtn.innerHTML = `${svgIcon('sparkles', 'h-4 w-4')} Trang bị ngay`;
        return;
      }
      liveProfile[chestEquipField(item.slot)] = item.id;
      close('equipped');
      renderShop();
      shopMsg('Đã trang bị vật phẩm mới.');
    });
  });
}

// === CHEST FX END (#102) ===

// ============================================================
// RƯƠNG BÁU MAY MẮN (#100) — 30 Linh Thạch/lượt ngay dưới Banner.
// Bấm mở: rung rương 0.8s -> RPC open_mystery_chest -> chúc mừng
// phần thưởng (số dư tự đồng bộ qua tvc:stones-changed).
// ============================================================

function chestSectionHtml(balance, pityCount = 0, showPity = false) {
  const odds = [
    { label: 'Túi Khích Lệ', value: '+15 LT' },
    { label: 'Túi Trung Phẩm', value: '+30 LT' },
    { label: 'Túi Đại Cát', value: '+60 LT' },
    { label: 'Vật phẩm Hiếm Độc quyền', value: '4%' },
  ];
  const pity = Math.min(CHEST_PITY_MAX, Math.max(0, Number(pityCount) || 0));
  const pityPct = Math.round((pity / CHEST_PITY_MAX) * 100);
  const pityHtml = showPity ? `
        <div class="mt-3">
          <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[11px] font-semibold text-stone-500 dark:text-stone-400">
            <span class="inline-flex items-center gap-1">${svgIcon('sparkles', 'h-3 w-3 text-[#f59e0b]')} Tích lũy vận may: ${pity}/${CHEST_PITY_MAX} lượt</span>
            <span class="${pity >= CHEST_PITY_MAX - 1 ? 'font-bold text-amber-600 dark:text-amber-300' : ''}">${pity >= CHEST_PITY_MAX - 1 ? 'Lượt mở tiếp theo chắc chắn trúng hiếm!' : 'Bảo hiểm vật phẩm hiếm'}</span>
          </div>
          <div class="mt-1 h-2 overflow-hidden rounded-full bg-stone-200 dark:bg-white/10">
            <div class="h-full rounded-full bg-gradient-to-r from-[#f59e0b] to-[#b85c48] transition-all duration-500" style="width:${pityPct}%"></div>
          </div>
        </div>` : '';
  const btnCls = 'inline-flex items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#f59e0b] to-[#d97706] px-5 py-2.5 text-sm font-bold text-[#251300] shadow-[0_6px_20px_rgba(245,158,11,0.4)] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50';
  return `
  <section class="mt-4 overflow-hidden rounded-3xl border border-[#f59e0b]/50 bg-gradient-to-br from-[#f59e0b]/15 via-white to-white shadow-sm dark:from-[#f59e0b]/15 dark:via-[#1c1c1c] dark:to-[#1c1c1c]">
    <div class="flex flex-col items-center gap-4 p-5 sm:p-6 md:flex-row">
      <div id="mystery-chest-box" class="relative shrink-0">
        <span class="inline-flex h-20 w-20 items-center justify-center rounded-3xl bg-gradient-to-br from-[#f59e0b] to-[#b85c48] text-white shadow-[0_0_28px_rgba(245,158,11,0.5)]">${svgIcon('gift', 'h-10 w-10')}</span>
        <span class="absolute -right-2 -top-2 text-[#f59e0b]">${svgIcon('sparkles', 'h-5 w-5')}</span>
        <span class="absolute -bottom-1.5 -left-2 text-[#b85c48]">${svgIcon('sparkles', 'h-4 w-4')}</span>
      </div>
      <div class="min-w-0 flex-1 text-center md:text-left">
        <h2 class="flex flex-wrap items-center justify-center gap-2 text-lg font-extrabold text-stone-900 dark:text-white md:justify-start">
          Rương Báu May Mắn
          <span class="rounded-full bg-[#f59e0b]/15 px-2 py-0.5 text-[11px] font-bold text-amber-600 dark:text-amber-300">${CHEST_COST} Linh Thạch / lượt</span>
        </h2>
        <p class="mx-auto mt-1 max-w-xl text-sm text-stone-500 dark:text-stone-400 md:mx-0">Mở rương nhận túi Linh Thạch hoặc vật phẩm hiếm chỉ có trong rương: Khung Tinh Tú Ngân Hà và Danh hiệu Thiên Mệnh Chi Tử. Tỷ lệ minh bạch:</p>
        <div class="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          ${odds.map((o) => `<div class="rounded-xl border border-[#f59e0b]/40 bg-[#f59e0b]/10 px-2.5 py-2 text-center">
            <p class="text-[11px] font-semibold text-stone-500 dark:text-stone-400">${escapeHtml(o.label)}</p>
            <p class="text-sm font-extrabold text-amber-600 dark:text-amber-300">${escapeHtml(o.value)}</p>
          </div>`).join('')}
        </div>
        <p class="mt-2 text-[11px] leading-relaxed text-stone-400">Vật phẩm Hiếm Độc quyền: <span class="font-bold text-amber-600 dark:text-amber-300">4% (Bảo hiểm ${CHEST_PITY_MAX} lượt)</span> — chắc chắn nổ ở lượt mở thứ ${CHEST_PITY_MAX} liên tiếp chưa trúng.</p>
        ${pityHtml}
      </div>
      <div class="w-full shrink-0 md:w-auto">
        ${guest
          ? `<a href="login.html?next=${encodeURIComponent('shop.html')}" class="${btnCls} w-full md:w-auto">${svgIcon('gift', 'h-4 w-4')} Đăng nhập để mở rương</a>`
          : `<button type="button" id="btn-open-chest" ${balance < CHEST_COST ? 'disabled title="Chưa đủ 30 Linh Thạch"' : ''} class="${btnCls} w-full md:w-auto">${svgIcon('gift', 'h-4 w-4')} Mở Rương Báu · ${CHEST_COST} Linh Thạch</button>
             <p class="mt-1.5 text-center text-[11px] text-stone-400">Quay thưởng ngay — vật phẩm độc quyền không bán trực tiếp</p>`}
      </div>
    </div>
  </section>`;
}

async function handleOpenChest() {
  if (guest || !liveProfile) return;
  const oldBalance = Number(liveProfile.spirit_stones) || 0;
  if (oldBalance < CHEST_COST) {
    shopMsg(`Chưa đủ ${CHEST_COST} Linh Thạch để mở Rương Báu.`, true);
    return;
  }
  const box = document.getElementById('mystery-chest-box');
  const btn = document.getElementById('btn-open-chest');
  const fromRect = box?.getBoundingClientRect() || btn?.getBoundingClientRect() || null;
  if (btn) btn.disabled = true;
  box?.classList.add('tvc-chest-shaking');
  await new Promise((r) => setTimeout(r, 800)); // rung rương 0.8s (#100)
  // Hoãn bắn tvc:stones-changed: shop.js tự bắn sau hiệu ứng bay (#102)
  const { ok, reward, error } = await openMysteryChest(CHEST_COST, { dispatch: false });
  box?.classList.remove('tvc-chest-shaking');
  if (!ok || error) {
    shopMsg(`Chưa mở được Rương Báu: ${error?.message || 'Lỗi máy chủ.'}`, true);
    renderShop();
    return;
  }
  if (reward && Array.isArray(reward.unlocked_items)) liveProfile.unlocked_items = reward.unlocked_items;
  if (reward && typeof reward.balance === 'number') liveProfile.spirit_stones = reward.balance;
  if (reward && typeof reward.pity_count === 'number') liveProfile.chest_pity_count = reward.pity_count;
  const rewardStones = Number(reward?.reward_stones) || 0;
  const net = rewardStones - CHEST_COST;
  const labelMsg = reward?.reward_label
    ? `Chúc mừng! Bạn mở được: ${reward.reward_label}`
    : 'Đã mở Rương Báu May Mắn!';
  renderShop();

  if (reward?.reward_type === 'item' && reward?.reward_item) {
    // Trúng vật phẩm hiếm: pháo hoa + modal reveal kèm Trang bị ngay (#102)
    if (!prefersReducedMotion()) spawnFireworks();
    await showChestRewardModal(reward);
    dispatchStonesChanged(net);
    shopMsg(labelMsg);
    renderShop();
    return;
  }

  // Trúng Linh Thạch: hạt ngọc bay lên Ví + nhảy số cộng dồn (#102)
  const baseBalance = Math.max(0, oldBalance - CHEST_COST);
  const newBalance = typeof reward?.balance === 'number'
    ? reward.balance
    : Math.max(0, baseBalance + rewardStones);
  shopMsg(labelMsg);
  if (prefersReducedMotion()) {
    dispatchStonesChanged(net);
    return;
  }
  setPillBalances(baseBalance);
  await flyStonesToWallet({ fromRect, baseBalance, newBalance });
  dispatchStonesChanged(net);
  bumpPillBalances();
}

function renderShop() {
  if (!els.root) return;
  const ownedSet = new Set(guest ? [] : (liveProfile?.unlocked_items || []));
  const ownsAllExclusive = ownedSet.has('frame_tinh_tu') && ownedSet.has('title_thien_menh');
  els.root.innerHTML = bannerHtml(liveProfile)
    + chestSectionHtml(
      guest ? 0 : (Number(liveProfile?.spirit_stones) || 0),
      Number(liveProfile?.chest_pity_count) || 0,
      !guest && !ownsAllExclusive,
    )
    + shopSectionsHtml(liveProfile);
  els.root.removeAttribute('aria-busy');
  if (!guest) fillBoostSelect();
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
    console.warn('[shop] Tải danh sách truyện Đề Cử lỗi:', e);
  }
  fillBoostSelect();
}

async function handleBoostStory() {
  if (!liveProfile || guest) return;
  const sel = document.getElementById('boost-story-select');
  const btn = document.getElementById('btn-boost-story');
  const storyId = sel?.value;
  if (!storyId) {
    shopMsg('Hãy chọn một truyện để đề cử.', true);
    return;
  }
  if ((Number(liveProfile.spirit_stones) || 0) < BOOST_COST) {
    shopMsg(`Chưa đủ ${BOOST_COST} Linh Thạch để Đề Cử 24h.`, true);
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
    shopMsg(`Chưa đề cử được: ${error.message || 'Lỗi máy chủ.'}`, true);
    renderShop();
    return;
  }
  const entry = boostStoryById(storyId);
  if (entry) entry.featured_until = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
  shopMsg('Đã Đề Cử truyện trong 24 giờ! Truyện sẽ nổi bật ở dải Truyện Đề Cử trên Trang chủ.');
  renderShop();
}

function wireShopEvents() {
  if (!els.root || els.root.dataset.shopWired) return;
  els.root.dataset.shopWired = '1';
  els.root.addEventListener('click', async (e) => {
    const buyBtn = e.target.closest('[data-shop-buy]');
    if (buyBtn && liveProfile && !guest) {
      const item = spiritItemOf(buyBtn.dataset.shopBuy);
      if (!item) return;
      buyBtn.disabled = true;
      const prevHtml = buyBtn.innerHTML;
      buyBtn.innerHTML = 'Đang đổi…';
      const { error } = await buySpiritItem(item.id, item.cost);
      if (error) {
        shopMsg(`Chưa đổi được ${item.name}: ${error.message || 'Lỗi máy chủ.'}`, true);
        buyBtn.disabled = false;
        buyBtn.innerHTML = prevHtml;
        return;
      }
      liveProfile.unlocked_items = [...new Set([...(liveProfile.unlocked_items || []), item.id])];
      shopMsg(`Đã sở hữu ${item.name}! Bấm "Trang bị" để dùng ngay.`);
      renderShop();
      return;
    }

    const equipBtn = e.target.closest('[data-shop-equip]');
    if (equipBtn && liveProfile && !guest) {
      const [slot, itemId] = equipBtn.dataset.shopEquip.split(':');
      const field = slot === 'title' ? 'equipped_title'
        : slot === 'frame' ? 'equipped_frame'
        : slot === 'name_color' ? 'equipped_name_color'
        : slot === 'banner' ? 'equipped_banner'
        : 'equipped_comment_skin';
      const next = liveProfile[field] === itemId ? null : itemId;
      equipBtn.disabled = true;
      const { error } = await equipSpiritItem(slot, next);
      if (error) {
        shopMsg(`Chưa trang bị được: ${error.message || 'Lỗi máy chủ.'}`, true);
        equipBtn.disabled = false;
        return;
      }
      liveProfile[field] = next;
      shopMsg(next ? 'Đã trang bị vật phẩm mới.' : 'Đã tháo vật phẩm đang dùng.');
      renderShop();
      return;
    }

    if (e.target.closest('#btn-open-chest')) await handleOpenChest();
    if (e.target.closest('#btn-boost-story')) await handleBoostStory();
  });
  els.root.addEventListener('change', (e) => {
    if (e.target.id === 'boost-story-select') updateBoostNote();
  });
}

async function init() {
  await mountHeader({ search: false });
  mountFooter();
  wireShopEvents();

  const user = await getCurrentUser();
  if (!user) {
    // Khách: xem trước toàn bộ danh mục, nút Đổi/Đề cử dẫn tới đăng nhập (#94).
    guest = true;
    liveProfile = null;
    renderShop();
    return;
  }

  let profile = null;
  try {
    ({ profile } = await fetchMyProfile(user.id));
  } catch (e) {
    console.warn('[shop] Không tải được hồ sơ:', e);
  }

  if (!profile) {
    els.root.innerHTML = `
      <div class="rounded-2xl border border-stone-200 bg-white p-6 text-center text-sm text-red-600 shadow-sm dark:border-white/10 dark:bg-[#1c1c1c] dark:text-red-300">
        Không tải được Tàng Bảo Các. Vui lòng tải lại trang hoặc quay lại sau.
      </div>`;
    els.root.removeAttribute('aria-busy');
    return;
  }

  liveProfile = profile;
  renderShop();
  loadBoostOptions(user.id); // Danh sách truyện chọn Đề Cử 24h (#90)
}

init();
