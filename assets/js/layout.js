// ============================================================
// assets/js/layout.js
// Header 1 hàng + footer dùng chung cho mọi trang.
// - Trái: logo Tài Văn Các + menu lọc nhanh (Trang chủ, Tủ sách, thể loại)
// - Phải: ô tìm kiếm viên thuốc, nút Sáng/Tối, Đăng nhập / Đăng ký / Quản lý
// - Design tokens: nền tối #121212, card #1c1c1c, nhấn #b85c48
//
// Cách dùng:
//   await mountHeader({ search: true, onSearch: (q) => {...} });
//   mountFooter();
// ============================================================

import { getCurrentUser, onAuthStateChange, signOut } from './auth.js';
import { fetchMyProfile } from './api.js';
import { escapeHtml } from './utils.js';
import { toggleSiteTheme } from './theme.js';
import { supabase } from './config.js';

// Logo 'Tài Văn Các': mái 'các' + bảng hiệu trên nền triện màu nhấn
const LOGO_SVG = `<svg class="h-8 w-8 drop-shadow-sm" viewBox="0 0 40 40" aria-hidden="true">
  <defs><linearGradient id="tvc-logo-header" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#d1745f"/><stop offset="1" stop-color="#b85c48"/>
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

const ICON_SUN = `<svg class="h-4 w-4 dark:hidden" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>`;
const ICON_MOON = `<svg class="hidden h-4 w-4 dark:block" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;
const ICON_SEARCH = `<svg class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>`;
const ICON_LOGOUT = `<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/></svg>`;

// Menu lọc nhanh (khớp danh sách thể loại trong utils.js GENRES)
const HEADER_GENRES = ['Tiên hiệp', 'Đô thị', 'Ngôn tình', 'Huyền huyễn', 'Tự sáng tác'];

// ============================================================
// ONLINE — Supabase Realtime Presence (channel 'online-users')
// Mọi người mở web đều track: email (hoặc 'Khách vãng lai') + trang
// đang xem. admin.js dùng subscribeOnlineUsers() để hiển thị số
// online Live và danh sách từng phiên. Presence không cần bảng DB.
// ============================================================
const PRESENCE_CHANNEL = 'online-users';
const PRESENCE_SID_KEY = 'tvc_presence_sid';

const onlineCallbacks = new Set();
let onlineState = {}; // presence key -> tracked state

function onlineList() {
  return Object.entries(onlineState)
    .map(([key, arr]) => ({ key, ...(Array.isArray(arr) ? arr[0] : arr) }))
    .sort((a, b) => String(a.email || '').localeCompare(String(b.email || ''), 'vi'));
}

function notifyOnline() {
  const list = onlineList();
  for (const cb of onlineCallbacks) {
    try { cb(list); } catch { /* callback lỗi không phá presence */ }
  }
}

// Đăng ký nhận danh sách người đang online (trả về hàm hủy đăng ký)
export function subscribeOnlineUsers(callback) {
  onlineCallbacks.add(callback);
  callback(onlineList());
  return () => onlineCallbacks.delete(callback);
}

// Track trạng thái hiện tại vào kênh presence (gọi từ mountHeader)
async function trackPresence() {
  if (!supabase?.channel) return; // client cũ/không realtime -> bỏ qua

  // Khóa phiên ổn định trong 1 tab (mỗi tab = 1 phiên online)
  let sid = sessionStorage.getItem(PRESENCE_SID_KEY);
  if (!sid) {
    sid = crypto.randomUUID?.() || `s-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    try { sessionStorage.setItem(PRESENCE_SID_KEY, sid); } catch { /* private mode */ }
  }

  let user = null;
  try { user = await getCurrentUser(); } catch { /* chưa đăng nhập */ }

  const pageFile = (location.pathname.split('/').pop() || '').replace(/\.html$/, '') || 'index';
  const state = {
    email: user?.email || 'Khách vãng lai',
    page: pageFile,
    title: (document.title || '').split('—')[0].trim(),
    at: Date.now(),
  };

  const channel = supabase.channel(PRESENCE_CHANNEL, {
    config: { presence: { key: sid } },
  });

  channel
    .on('presence', { event: 'sync' }, () => {
      onlineState = channel.presenceState();
      notifyOnline();
    })
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') channel.track(state);
    });

  // Rời trang (chuyển trang/đóng tab) -> untrack để danh sách cập nhật ngay
  window.addEventListener('pagehide', () => {
    try { channel.untrack(); } catch { /* bỏ qua */ }
  });
}

function navItemsHtml(activeGenre) {
  const item = (href, label, active) =>
    `<a href="${href}" class="whitespace-nowrap rounded-full px-3 py-1.5 text-sm transition ${active
      ? 'bg-[#b85c48]/10 font-semibold text-[#b85c48]'
      : 'text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-white/5'}">${label}</a>`;

  const onIndex = location.pathname.endsWith('index.html') || location.pathname === '/' || location.pathname.endsWith('/');
  const items = [item('index.html', 'Trang chủ', onIndex && !activeGenre)];
  items.push(item('index.html#tu-sach', 'Tủ sách', false));
  for (const g of HEADER_GENRES) {
    items.push(item(`index.html?genre=${encodeURIComponent(g)}`, g, onIndex && activeGenre === g));
  }
  return items.join('');
}

export async function mountHeader(opts = {}) {
  const header = document.getElementById('site-header');
  if (!header) return;

  const { search = false } = opts;

  const curGenre = new URLSearchParams(location.search).get('genre') || '';
  const nav = navItemsHtml(curGenre);

  header.className =
    'sticky top-0 z-40 border-b border-stone-200/80 bg-white/90 backdrop-blur-md dark:border-white/10 dark:bg-[#121212]/90';
  header.innerHTML = `
    <div class="mx-auto max-w-6xl px-4">
      <div class="flex h-14 items-center gap-2 sm:gap-3">
        <a href="index.html" class="flex shrink-0 items-center gap-2">
          ${LOGO_SVG}
          <span class="text-lg font-bold tracking-tight text-[#b85c48]">Tài Văn Các</span>
        </a>

        <nav class="hidden lg:flex items-center gap-0.5">${nav}</nav>

        <div class="flex-1"></div>

        ${
          search
            ? `
        <form id="search-form" class="hidden shrink-0 sm:block" role="search">
          <div class="relative">
            ${ICON_SEARCH}
            <input id="search-input" type="search" placeholder="Tìm truyện..."
                   class="w-44 rounded-full border border-stone-300 bg-stone-100/70 py-1.5 pl-9 pr-3 text-sm text-stone-800 transition
                          placeholder:text-stone-400 focus:w-56 focus:border-[#b85c48] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#b85c48]/40
                          dark:border-white/10 dark:bg-[#1c1c1c] dark:text-stone-100 dark:focus:bg-[#1c1c1c]" />
          </div>
        </form>`
            : ''
        }

        <button type="button" id="theme-toggle" aria-label="Chuyển chế độ sáng/tối" title="Chuyển chế độ sáng/tối"
                class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-stone-200 text-stone-600 transition
                       hover:bg-stone-100 hover:text-[#b85c48] dark:border-white/10 dark:text-stone-300 dark:hover:bg-white/5">
          ${ICON_SUN}${ICON_MOON}
        </button>

        <div id="auth-area" class="flex shrink-0 items-center gap-2 text-sm">Đang tải...</div>
      </div>

      <nav class="flex items-center gap-0.5 overflow-x-auto pb-2 lg:hidden">${nav}</nav>
    </div>`;

  // Nút Sáng/Tối — lưu lựa chọn vào localStorage (theme.js)
  document.getElementById('theme-toggle')?.addEventListener('click', () => toggleSiteTheme());

  // Presence online: mọi trang đều track (email/khách + trang đang xem)
  trackPresence();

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
      <a href="login.html" class="rounded-full px-2.5 py-1.5 font-medium text-stone-600 transition hover:text-[#b85c48] dark:text-stone-300">Đăng nhập</a>
      <a href="login.html?mode=signup" class="rounded-full bg-[#b85c48] px-4 py-1.5 font-semibold text-white shadow-sm transition hover:bg-[#a04f3d]">Đăng ký</a>`;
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
    ${role === 'admin'
      ? `<a href="admin.html" class="inline-flex items-center gap-1 rounded-full border border-amber-400/70 bg-[#b85c48] px-4 py-1.5 font-semibold text-white shadow-sm transition hover:bg-[#a04f3d]">👑 ADMIN</a>`
      : canManage
        ? `<a href="admin.html" class="inline-flex items-center gap-1 rounded-full bg-[#b85c48] px-4 py-1.5 font-semibold text-white shadow-sm transition hover:bg-[#a04f3d]">✍️ Sáng tác</a>`
        : ''}
    <a href="profile.html" aria-label="Tài khoản" title="Tài khoản (${email})"
       class="flex h-8 w-8 items-center justify-center rounded-full bg-[#b85c48]/10 text-sm font-bold text-[#b85c48] ring-1 ring-[#b85c48]/30 transition hover:bg-[#b85c48]/20">${initial}</a>
    <button type="button" id="logout-btn" title="Đăng xuất" aria-label="Đăng xuất"
      class="flex h-9 w-9 items-center justify-center rounded-full border border-stone-200 text-stone-500 transition
             hover:border-red-200 hover:bg-red-50 hover:text-red-600
             dark:border-white/10 dark:text-stone-400 dark:hover:border-red-900 dark:hover:bg-red-950 dark:hover:text-red-400">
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
    'mt-auto border-t border-stone-200 bg-white/60 py-5 text-center text-xs text-stone-400 dark:border-white/10 dark:bg-transparent dark:text-stone-500';
  footer.textContent = '© 2026 Tài Văn Các · Không gian đọc truyện chữ';
}
