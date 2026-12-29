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

  let statusBadge;
  if (role === 'admin') {
    statusBadge = `<span class="rounded bg-stone-800 px-2 py-0.5 text-xs font-medium text-white">Quản trị viên</span>`;
  } else if (role === 'author' && approved) {
    statusBadge = `<span class="rounded bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-700">Tác giả đã duyệt</span>`;
  } else if (requested && !approved) {
    statusBadge = `<span class="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">Đã gửi yêu cầu — đang chờ duyệt</span>`;
  } else {
    statusBadge = `<span class="rounded bg-stone-200 px-2 py-0.5 text-xs font-medium text-stone-600">Độc giả</span>`;
  }

  // Nút yêu cầu chỉ hiện cho độc giả chưa được duyệt
  const requestBtn = (role === 'reader' && !approved)
    ? `<button id="request-btn" ${requested ? 'disabled' : ''}
         class="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-60">
         ${requested ? 'Đã gửi yêu cầu' : 'Gửi yêu cầu làm Tác giả'}
       </button>`
    : '';

  const manageLink = (role === 'admin' || (role === 'author' && approved))
    ? `<a href="admin.html" class="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100">
         Vào trang quản lý →
       </a>`
    : '';

  els.detail.innerHTML = `
    <div class="rounded-xl border border-stone-200 bg-white p-6 shadow-sm">
      <dl class="space-y-4">
        <div>
          <dt class="text-sm text-stone-500">Email</dt>
          <dd class="mt-0.5 font-medium">${escapeHtml(email)}</dd>
        </div>
        <div>
          <dt class="text-sm text-stone-500">Vai trò</dt>
          <dd class="mt-0.5 font-medium">${ROLE_LABELS[role] ?? escapeHtml(role)}</dd>
        </div>
        <div>
          <dt class="text-sm text-stone-500">Trạng thái</dt>
          <dd class="mt-0.5">${statusBadge}</dd>
        </div>
      </dl>

      <div class="mt-6 flex flex-wrap items-center gap-3">
        ${requestBtn}
        ${manageLink}
      </div>
      <p id="request-message" class="mt-3 text-sm text-red-600"></p>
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
    `<p class="py-16 text-center ${isError ? 'text-red-600' : 'text-stone-500'}">${escapeHtml(message)}</p>`;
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
