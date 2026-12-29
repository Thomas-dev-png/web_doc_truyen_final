// ============================================================
// assets/js/profile.js  —  logic trang tài khoản (profile.html)
// - Yêu cầu đăng nhập (nếu chưa -> login.html)
// - Hiển thị email, vai trò, trạng thái tác giả
// - Nút "Gửi yêu cầu làm Tác giả" (nếu là độc giả chưa được duyệt)
// ============================================================

import { getCurrentUser } from './auth.js';
import { mountHeader, mountFooter } from './layout.js';
import { fetchMyProfile, requestAuthorRole } from './api.js';
import { escapeHtml } from './utils.js';

const els = {
  detail: document.getElementById('profile-detail'),
};

const ROLE_LABELS = {
  reader: 'Độc giả',
  author: 'Tác giả',
  admin: 'Quản trị viên',
};

function render(profile, user) {
  const role = profile.role ?? 'reader';
  const approved = profile.is_approved === true;
  const requested = profile.requested_author === true;
  const email = user.email || '—';
  const initial = escapeHtml((user.email || '?').charAt(0).toUpperCase());

  let statusBadge;
  if (role === 'admin') {
    statusBadge = `<span class="rounded-full bg-stone-800 px-2.5 py-0.5 text-xs font-medium text-white dark:bg-stone-700 dark:text-stone-100">Quản trị viên</span>`;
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
         class="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-60">
         ${requested ? 'Đã gửi yêu cầu' : 'Gửi yêu cầu làm Tác giả'}
       </button>`
    : '';

  const manageLink = (role === 'admin' || (role === 'author' && approved))
    ? `<a href="admin.html" class="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 transition hover:bg-stone-100 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800">
         Vào trang quản lý →
       </a>`
    : '';

  els.detail.innerHTML = `
    <div class="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm dark:border-stone-700 dark:bg-stone-900">
      <div class="flex items-center gap-4 border-b border-stone-200 bg-stone-50 px-6 py-5 dark:border-stone-700 dark:bg-stone-800/50">
        <div class="flex h-12 w-12 items-center justify-center rounded-full bg-amber-600 text-lg font-bold text-white shadow-sm">${initial}</div>
        <div class="min-w-0">
          <p class="truncate font-semibold text-stone-800 dark:text-stone-100">${escapeHtml(email)}</p>
          <p class="text-xs text-stone-500 dark:text-stone-400">Tài khoản thành viên</p>
        </div>
      </div>

      <div class="px-6 py-5">
        <dl class="space-y-4">
          <div>
            <dt class="text-sm text-stone-500 dark:text-stone-400">Email</dt>
            <dd class="mt-0.5 font-medium text-stone-800 dark:text-stone-100">${escapeHtml(email)}</dd>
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

        <div class="mt-6 flex flex-wrap items-center gap-3">
          ${requestBtn}
          ${manageLink}
        </div>
        <p id="request-message" class="mt-3 text-sm text-red-600"></p>
      </div>
    </div>
  `;

  document.getElementById('request-btn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    const { error } = await requestAuthorRole(user.id);
    if (error) {
      const msg = document.getElementById('request-message');
      if (msg) msg.textContent = `Lỗi: ${error.message}`;
      btn.disabled = false;
      return;
    }
    const { profile: fresh } = await fetchMyProfile(user.id);
    if (!fresh) {
      const msg = document.getElementById('request-message');
      if (msg) msg.textContent = 'Không tải lại được hồ sơ. Vui lòng tải lại trang.';
      btn.disabled = false;
      return;
    }
    render(fresh, user);
  });
}

function renderMessage(message, isError = false) {
  els.detail.innerHTML =
    `<p class="py-16 text-center ${isError ? 'text-red-600' : 'text-stone-500 dark:text-stone-400'}">${escapeHtml(message)}</p>`;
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

  render(profile, user);
}

init();
