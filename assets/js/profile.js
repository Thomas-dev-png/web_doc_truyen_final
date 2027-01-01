// ============================================================
// assets/js/profile.js  —  logic trang tài khoản (profile.html)
// - Yêu cầu đăng nhập (nếu chưa -> login.html)
// - Hiển thị email (che riêng tư), vai trò, trạng thái tác giả
// - Cập nhật Tên hiển thị (display_name) + Upload ảnh đại diện (avatar)
//   lên bucket 'avatars' (nén vuông 300x300, ≤2MB, JPG/PNG/WebP)
// - Nút "Gửi yêu cầu làm Tác giả" (nếu là độc giả chưa được duyệt)
// - Ví Linh Thạch & Nhiệm vụ hằng ngày (#88) — cửa hàng Tàng Bảo Các đã
//   tách thành trang riêng shop.html + shop.js (#94)
// - Hồ sơ công khai của người khác qua ?id=<userId> (#96): không cần
//   đăng nhập, ẩn mọi khu vực riêng tư; ?id= chính mình -> về trang thường
// ============================================================

import { getCurrentUser } from './auth.js';
import { mountHeader, mountFooter, refreshHeaderAuth } from './layout.js';
import {
  fetchMyProfile, requestAuthorRole, updateProfile, uploadAvatar,
  createAdminMessage, fetchMyAdminMessages, notifyAdminUsers, fetchAuthorChapterTotal,
  fetchTopAuthorRanks, fetchPublicProfile, fetchStoriesByAuthorId,
} from './api.js';
import {
  escapeHtml, avatarHtml, formatUserIdentity, svgIcon, timeAgo, getAuthorRank, getReaderRank, getReadingProgress,
  validateCoverFile, COVER_TYPES, COVER_MAX_BYTES,
  adminBadgeHtml, glowNameClass, identityBadgesHtml, topAuthorBadgeHtml,
  readerLevelOf, levelBadgeHtml, questFlagGet, formatDate, storyUrl,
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
        <a href="shop.html" class="inline-flex items-center gap-1 rounded-full border border-[#f59e0b]/50 bg-[#f59e0b]/10 px-2.5 py-1 text-xs font-bold text-amber-600 transition hover:bg-[#f59e0b]/20 dark:text-amber-300">${svgIcon('sparkles', 'h-3.5 w-3.5')} Mở Tàng Bảo Các</a>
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

function render(profile, user) {
  const role = profile.role ?? 'reader';
  const approved = profile.is_approved === true;
  const requested = profile.requested_author === true;
  const { name, email } = formatUserIdentity(profile, user.email || '');
  const headerBadges = identityBadgesHtml(profile, myTopAuthorRank, { level: true });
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
      <div class="flex items-start gap-4 border-b border-stone-200 bg-stone-50 px-6 py-5 dark:border-white/10 dark:bg-white/5">
        ${avatarHtml(profile, user.email || '', { size: 'h-14 w-14', ringGold: isAdmin, topRank: myTopAuthorRank })}
        <div class="min-w-0 flex-1 overflow-x-hidden">
          <p class="break-words font-semibold ${glowNameClass(profile, myTopAuthorRank) || 'text-stone-800 dark:text-stone-100'}">${escapeHtml(name)}</p>
          ${headerBadges ? `<p class="mt-1.5 flex flex-wrap items-center gap-1.5">${headerBadges}</p>` : ''}
          <p class="mt-1 truncate text-xs text-stone-500 dark:text-stone-400">Tài khoản thành viên</p>
        </div>
        ${isAdmin ? `<span class="ml-auto hidden shrink-0 sm:inline-flex">${adminBadgeHtml(profile)}</span>` : ''}
      </div>
    </div>

    ${walletSectionHtml(profile, role)}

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

// ============================================================
// HỒ SƠ CÔNG KHAI (#96) — profile.html?id=<userId> của người khác.
// Chỉ hiển thị thông tin công khai + truyện đã xuất bản; ẩn hoàn toàn
// Ví, form sửa hồ sơ, đổi mật khẩu, hộp thư và Tàng Bảo Các.
// ============================================================

function renderPublicProfile(profile, stories) {
  const { name } = formatUserIdentity(profile, '');
  const isAdmin = profile.role === 'admin';
  const badges = identityBadgesHtml(profile, myTopAuthorRank, { level: true });
  const roleLabel = isAdmin ? 'Quản trị viên'
    : (profile.role === 'author' && profile.is_approved !== false ? 'Tác giả' : 'Độc giả');
  const joined = profile.created_at ? formatDate(profile.created_at) : '';

  const storyCards = stories.length
    ? `<div class="grid gap-3 sm:grid-cols-2">${stories.map((s) => `
      <a href="${storyUrl(s.id)}" class="group flex items-center gap-3 rounded-2xl border border-stone-200 bg-white p-3 shadow-sm transition hover:border-[#b85c48]/40 hover:shadow-md dark:border-white/10 dark:bg-[#1c1c1c]">
        <span class="relative h-16 w-12 shrink-0 overflow-hidden rounded-lg border border-stone-200 bg-stone-100 dark:border-white/10 dark:bg-white/5">
          <span class="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-stone-100 to-stone-200 font-serif text-lg font-bold text-stone-400 dark:from-white/10 dark:to-white/5">${escapeHtml((s.title || 'T').trim().charAt(0).toUpperCase() || 'T')}</span>
          ${s.cover_url ? `<img src="${escapeHtml(s.cover_url)}" alt="" loading="lazy" class="absolute inset-0 h-full w-full object-cover" onerror="this.remove()" />` : ''}
        </span>
        <span class="min-w-0 flex-1">
          <span class="block truncate text-sm font-bold text-stone-900 transition group-hover:text-[#b85c48] dark:text-white dark:group-hover:text-[#d1745f]">${escapeHtml(s.title || 'Truyện')}</span>
          <span class="mt-0.5 block truncate text-xs text-stone-400">${s.genre ? `${escapeHtml(s.genre)} · ` : ''}${svgIcon('eye', 'h-3 w-3 inline-block align-[-1px]')} ${(Number(s.views) || 0).toLocaleString('vi-VN')} lượt xem</span>
        </span>
      </a>`).join('')}</div>`
    : '<p class="text-sm text-stone-400">Người dùng này chưa có truyện đã xuất bản nào.</p>';

  els.detail.innerHTML = `
    <div class="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm dark:border-white/10 dark:bg-[#1c1c1c]">
      <div class="flex items-start gap-4 border-b border-stone-200 bg-stone-50 px-6 py-5 dark:border-white/10 dark:bg-white/5">
        ${avatarHtml(profile, '', { size: 'h-20 w-20', ringGold: isAdmin, topRank: myTopAuthorRank })}
        <div class="min-w-0 flex-1 overflow-x-hidden">
          <p class="break-words text-xl font-bold ${glowNameClass(profile, myTopAuthorRank) || 'text-stone-800 dark:text-stone-100'}">${escapeHtml(name)}</p>
          ${badges ? `<p class="mt-1.5 flex flex-wrap items-center gap-1.5">${badges}</p>` : ''}
          <p class="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-stone-400">
            <span class="inline-flex items-center gap-1">${svgIcon('pen', 'h-3.5 w-3.5')} ${escapeHtml(roleLabel)}</span>
            ${joined ? `<span class="inline-flex items-center gap-1">${svgIcon('calendar', 'h-3.5 w-3.5')} Ngày tham gia ${escapeHtml(joined)}</span>` : ''}
          </p>
        </div>
      </div>
      <div class="px-6 py-5">
        <h2 class="flex items-center gap-2 text-sm font-semibold text-stone-800 dark:text-stone-100">
          <span class="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#b85c48] text-white shadow-sm">${svgIcon('book', 'h-4 w-4')}</span>
          Truyện đã xuất bản
          <span class="rounded-full bg-[#b85c48]/10 px-2 py-0.5 text-[11px] font-bold text-[#b85c48] dark:text-[#d1745f]">${stories.length}</span>
        </h2>
        <div class="mt-4">${storyCards}</div>
      </div>
    </div>`;
  els.detail.removeAttribute('aria-busy');
}

async function initPublicProfile(targetId) {
  // Ẩn mọi khu vực riêng tư trên trang + đổi tiêu đề (#96).
  const h1 = document.querySelector('main h1');
  if (h1) h1.textContent = 'Hồ sơ công khai';
  for (const sel of ['#profile-ranks', '#admin-messages', 'section[aria-label="Thông báo trên thiết bị"]']) {
    document.querySelector(sel)?.classList.add('hidden');
  }

  let profile = null;
  try {
    ({ profile } = await fetchPublicProfile(targetId));
  } catch (e) {
    console.warn('[profile] Không tải được hồ sơ công khai:', e);
  }
  if (!profile) {
    renderMessage('Không tìm thấy người dùng này.', true);
    return;
  }

  try { myTopAuthorRank = (await fetchTopAuthorRanks()).get(targetId) || null; }
  catch { /* không gắn hạng Top */ }

  let stories = [];
  try {
    ({ stories } = await fetchStoriesByAuthorId(targetId));
  } catch (e) {
    console.warn('[profile] Không tải được truyện của tác giả:', e);
  }
  renderPublicProfile(profile, stories);
}

async function init() {
  await mountHeader({ search: false });
  mountFooter();

  const user = await getCurrentUser();

  // Hồ sơ công khai của người khác (#96): ?id=<uuid> khác mình -> xem
  // không cần đăng nhập (kể cả khách vãng lai); trùng mình/không có id
  // (hoặc id không hợp lệ) -> luồng trang cá nhân đầy đủ như cũ.
  const targetId = new URLSearchParams(location.search).get('id') || '';
  const looksUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetId);
  if (looksUuid && targetId !== user?.id) {
    await initPublicProfile(targetId);
    return;
  }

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
  renderAdminMailbox(profile, user);
  fillProfileRanks(profile, user); // Danh hiệu Cấp bậc (#74) — tự xử lý lỗi bên trong
}

init();
