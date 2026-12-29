// ============================================================
// assets/js/layout.js
// Header + footer dùng chung cho mọi trang (render bằng JS).
// - Header sticky mờ kính, ô tìm kiếm có icon, nút chuyển Sáng/Tối.
// - Chế độ Sáng/Tối do theme.js xử lý; mỗi trang tự áp class 'dark'
//   trước khi vẽ qua đoạn <script> trong <head>.
//
// Cách dùng:
//   await mountHeader({ search: true, onSearch: (q) => {...} });
//   mountFooter();
// ============================================================

import { getCurrentUser, onAuthStateChange, signOut } from './auth.js';
import { fetchMyProfile } from './api.js';
import { escapeHtml } from './utils.js';
import { toggleSiteTheme } from './theme.js';

const ICON_SUN = `<svg class="h-4 w-4 dark:hidden" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>`;
const ICON_MOON = `<svg class="hidden h-4 w-4 dark:block" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;
const ICON_SEARCH = `<svg class="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>`;
const ICON_LOGOUT = `<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/></svg>`;

// Logo 'Tài Văn Các': mái 'các' + bảng hiệu trên nền triện amber
const LOGO_SVG = `<svg class="h-9 w-9 drop-shadow-sm" viewBox="0 0 40 40" aria-hidden="true">
  <defs><linearGradient id="tvc-logo-header" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#f59e0b"/><stop offset="1" stop-color="#b45309"/>
  </linearGradient></defs>
  <rect width="40" height="40" rx="10" fill="url(#tvc-logo-header)"/>
  <g fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M7 17.5 C11 8.5 29 8.5 33 17.5"/>
    <path d="M7 17.5 L4.3 15.9 M33 17.5 L35.7 15.9"/>
    <path d="M12 18 L12 28 M28 18 L28 28"/>
    <path d="M8 28 L32 28"/>
    <rect x="16.5" y="20.5" width="7" height="5.5" rx="1.2"/>
  </g>
</svg>`;

export async function mountHeader(opts = {}) {
  const header = document.getElementById('site-header');
  if (!header) return;

  const { search = false } = opts;

  header.className =
    'sticky top-0 z-40 border-b border-stone-200/80 bg-white/85 shadow-sm backdrop-blur-md dark:border-stone-800 dark:bg-stone-900/85';
  header.innerHTML = `
    <div class="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:gap-4">
      <a href="index.html" class="flex shrink-0 items-center gap-2.5">
        ${LOGO_SVG}
        <span class="flex flex-col leading-none">
          <span class="text-lg font-bold tracking-tight text-amber-700 dark:text-amber-400">Tài Văn Các</span>
          <span class="mt-0.5 hidden text-[10px] uppercase tracking-[0.18em] text-stone-400 sm:block">Thư các truyện chữ</span>
        </span>
      </a>

      ${
        search
          ? `
        <form id="search-form" class="flex-1 sm:max-w-xl" role="search">
          <div class="relative">
            ${ICON_SEARCH}
            <input id="search-input" type="search" placeholder="Tìm theo tên truyện..."
                   class="w-full rounded-full border border-stone-300 bg-stone-100/70 py-2 pl-10 pr-16 text-sm text-stone-800 transition
                          placeholder:text-stone-400 focus:border-amber-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/40
                          dark:border-stone-700 dark:bg-stone-800/80 dark:text-stone-100 dark:focus:bg-stone-800" />
            <button type="submit"
                    class="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-full bg-amber-600 px-3 py-1 text-xs font-medium text-white transition hover:bg-amber-700">Tìm</button>
          </div>
        </form>`
          : `<div class="hidden flex-1 sm:block"></div>`
      }

      <div class="flex shrink-0 items-center gap-2 sm:gap-3">
        <button type="button" id="theme-toggle" aria-label="Chuyển chế độ sáng/tối" title="Chuyển chế độ sáng/tối"
                class="flex h-9 w-9 items-center justify-center rounded-full border border-stone-200 text-stone-600 transition
                       hover:bg-stone-100 hover:text-amber-700 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800 dark:hover:text-amber-400">
          ${ICON_SUN}${ICON_MOON}
        </button>
        <div id="auth-area" class="flex items-center gap-2 text-sm sm:gap-3">Đang tải...</div>
      </div>
    </div>`;

  // Nút Sáng/Tối — lưu lựa chọn vào localStorage (theme.js)
  document.getElementById('theme-toggle')?.addEventListener('click', () => toggleSiteTheme());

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
      <a href="login.html" class="rounded-lg px-2 py-1 font-medium text-stone-600 transition hover:text-amber-700 dark:text-stone-300 dark:hover:text-amber-400">Đăng nhập</a>
      <a href="login.html?mode=signup" class="rounded-lg bg-amber-600 px-3 py-1.5 font-medium text-white shadow-sm transition hover:bg-amber-700">Đăng ký</a>`;
    return;
  }

  let profile = null;
  try {
    ({ profile } = await fetchMyProfile(user.id));
  } catch { /* không ảnh hưởng trang chính */ }

  const role = profile?.role ?? 'reader';
  const canManage = role === 'admin' || (role === 'author' && profile?.is_approved === true);
  const email = escapeHtml(user.email || '');
  const initial = escapeHtml((user.email || '?').charAt(0).toUpperCase());

  container.innerHTML = `
    <span class="hidden max-w-[10rem] truncate text-stone-500 sm:inline dark:text-stone-400" title="${email}">${email}</span>
    ${canManage ? `<a href="admin.html" class="rounded-lg px-2 py-1 font-medium text-stone-600 transition hover:text-amber-700 dark:text-stone-300 dark:hover:text-amber-400">Quản lý</a>` : ''}
    <a href="profile.html" aria-label="Tài khoản" title="Tài khoản (${email})"
       class="flex h-8 w-8 items-center justify-center rounded-full bg-amber-100 text-sm font-bold text-amber-800 ring-1 ring-amber-200 transition hover:bg-amber-200 dark:bg-amber-900/50 dark:text-amber-300 dark:ring-amber-800 dark:hover:bg-amber-900">${initial}</a>
    <button type="button" id="logout-btn" title="Đăng xuất" aria-label="Đăng xuất"
      class="flex h-9 w-9 items-center justify-center rounded-full border border-stone-200 text-stone-500 transition
             hover:border-red-200 hover:bg-red-50 hover:text-red-600
             dark:border-stone-700 dark:text-stone-400 dark:hover:border-red-900 dark:hover:bg-red-950 dark:hover:text-red-400">
      ${ICON_LOGOUT}
    </button>`;

  container.querySelector('#logout-btn')?.addEventListener('click', async () => {
    await signOut();
    window.location.reload();
  });
}

export function mountFooter() {
  const footer = document.getElementById('site-footer');
  if (!footer) return;
  footer.className =
    'mt-auto border-t border-stone-200 bg-white/60 py-5 text-center text-xs text-stone-400 dark:border-stone-800 dark:bg-stone-900/60 dark:text-stone-500';
  footer.textContent = '© 2026 Tài Văn Các · Không gian đọc truyện chữ';
}
