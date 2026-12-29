// ============================================================
// assets/js/layout.js
// Header + footer dùng chung cho mọi trang (render bằng JS).
// Tránh lặp markup/auth ở từng trang.
//
// Cách dùng:
//   await mountHeader({ search: true, onSearch: (q) => {...} });
//   mountFooter();
// ============================================================

import { getCurrentUser, onAuthStateChange, signOut } from './auth.js';
import { fetchMyProfile } from './api.js';
import { escapeHtml } from './utils.js';

export async function mountHeader(opts = {}) {
  const header = document.getElementById('site-header');
  if (!header) return;

  const { search = false } = opts;

  header.className = 'sticky top-0 z-10 bg-white/90 backdrop-blur border-b border-stone-200';
  header.innerHTML = `
    <div class="max-w-6xl mx-auto px-4 py-3 flex flex-col gap-3 sm:flex-row sm:items-center">
      <a href="index.html" class="text-xl font-bold text-amber-700 shrink-0">📖 Truyện Chữ</a>

      ${
        search
          ? `
        <form id="search-form" class="flex-1 max-w-xl" role="search">
          <div class="flex">
            <input id="search-input" type="search" placeholder="Tìm theo tên truyện..."
                   class="w-full rounded-l-lg border border-stone-300 px-3 py-2 text-sm
                          focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500" />
            <button type="submit"
                   class="rounded-r-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700">Tìm</button>
          </div>
        </form>`
          : `<div class="flex-1"></div>`
      }

      <div id="auth-area" class="flex items-center gap-3 text-sm shrink-0">Đang tải...</div>
    </div>`;

  // Ô tìm kiếm: nếu trang truyền onSearch thì dùng callback; mặc định nhảy về index.html?search=
  const form = document.getElementById('search-form');
  if (form) {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const q = document.getElementById('search-input').value.trim();
      if (typeof opts.onSearch === 'function') opts.onSearch(q);
      else window.location.href = 'index.html' + (q ? `?search=${encodeURIComponent(q)}` : '');
    });
  }

  await renderAuthInto(document.getElementById('auth-area'));
  onAuthStateChange(() => renderAuthInto(document.getElementById('auth-area')));
}

async function renderAuthInto(container) {
  if (!container) return;

  const user = await getCurrentUser();
  if (!user) {
    container.innerHTML = `
      <a href="login.html" class="font-medium text-stone-600 hover:text-amber-700">Đăng nhập</a>
      <a href="login.html?mode=signup" class="rounded-lg bg-amber-600 px-3 py-1.5 font-medium text-white hover:bg-amber-700">Đăng ký</a>`;
    return;
  }

  let profile = null;
  try {
    ({ profile } = await fetchMyProfile(user.id));
  } catch { /* không ảnh hưởng trang chính */ }

  const role = profile?.role ?? 'reader';
  const canManage = role === 'admin' || (role === 'author' && profile?.is_approved === true);
  const email = escapeHtml(user.email || '');

  container.innerHTML = `
    <span class="hidden max-w-[12rem] truncate text-stone-500 sm:inline" title="${email}">${email}</span>
    ${canManage ? `<a href="admin.html" class="font-medium text-stone-600 hover:text-amber-700">Quản lý</a>` : ''}
    <a href="profile.html" class="font-medium text-stone-600 hover:text-amber-700">Cá nhân</a>
    <button type="button" id="logout-btn"
      class="rounded-lg border border-stone-300 px-3 py-1.5 font-medium text-stone-600 hover:bg-stone-100">Đăng xuất</button>
  `;

  container.querySelector('#logout-btn')?.addEventListener('click', async () => {
    await signOut();
    window.location.reload();
  });
}

export function mountFooter() {
  const footer = document.getElementById('site-footer');
  if (!footer) return;
  footer.className = 'border-t border-stone-200 py-4 text-center text-xs text-stone-400';
  footer.textContent = '© 2026 Truyện Chữ · Web đọc truyện chữ';
}
