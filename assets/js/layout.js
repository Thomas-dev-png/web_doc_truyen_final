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
import { escapeHtml, svgIcon, avatarHtml, formatUserIdentity } from './utils.js';
import { toggleSiteTheme } from './theme.js';
import { supabase } from './config.js';

// Logo 'Tài Văn Các': mái 'các' + bảng hiệu trên nền triện màu nhấn
const LOGO_SVG = `<svg class="h-9 w-9 shrink-0" viewBox="0 0 48 48" role="img" aria-label="Tài Văn Các" style="filter: drop-shadow(0 3px 8px rgba(184,92,72,.45))">
  <defs>
    <linearGradient id="tvc-logo-grad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#b85c48"/>
      <stop offset=".55" stop-color="#d1745f"/>
      <stop offset="1" stop-color="#f59e0b"/>
    </linearGradient>
  </defs>
  <g fill="url(#tvc-logo-grad)">
    <path d="M36.5 3.5 37.7 7.3 41.5 8.5 37.7 9.7 36.5 13.5 35.3 9.7 31.5 8.5 35.3 7.3Z"/>
    <path d="M10.5 7 11.3 9.7 14 10.5 11.3 11.3 10.5 14 9.7 11.3 7 10.5 9.7 9.7Z" opacity=".75"/>
    <circle cx="16" cy="4.5" r="1.3" opacity=".85"/>
  </g>
  <g fill="none" stroke="url(#tvc-logo-grad)" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round">
    <path d="M9 17.5C15 8.5 33 8.5 39 17.5"/>
    <path d="M9 17.5 5.8 13.8M39 17.5l3.2-3.7"/>
    <path d="M12.5 20.5h23"/>
  </g>
  <path d="M24 25c-3.9-3.3-9-3.8-13.7-2.6v14.7c4.7-1.2 9.8-.7 13.7 2.6 3.9-3.3 9-3.8 13.7-2.6V22.4C33 21.2 27.9 21.7 24 25Z" fill="rgba(184,92,72,.12)" stroke="url(#tvc-logo-grad)" stroke-width="2.4" stroke-linejoin="round"/>
  <path d="M24 25v14.7" stroke="url(#tvc-logo-grad)" stroke-width="2.4" stroke-linecap="round"/>
</svg>`;

const ICON_SUN = svgIcon('sun', 'h-4 w-4 dark:hidden');
const ICON_MOON = svgIcon('moon', 'hidden h-4 w-4 dark:block');
const ICON_SEARCH = svgIcon('search', 'pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400');
const ICON_LOGOUT = svgIcon('logout', 'h-4 w-4');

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
    'sticky top-0 z-40 border-b border-stone-200/80 bg-white/90 shadow-[0_1px_12px_rgba(0,0,0,0.06)] backdrop-blur-md dark:border-white/10 dark:bg-[#121212]/90 dark:shadow-[0_4px_24px_rgba(0,0,0,0.35)]';
  header.innerHTML = `
    <div class="mx-auto max-w-6xl px-4">
      <div class="flex h-14 items-center gap-2 sm:gap-3">
        <a href="index.html" class="flex shrink-0 items-center gap-2">
          ${LOGO_SVG}
          <span class="bg-gradient-to-r from-[#b85c48] via-[#d1745f] to-[#f59e0b] bg-clip-text text-xl font-bold tracking-wide text-transparent" style="font-family:'Playfair Display','Noto Serif',Georgia,serif">Tài Văn Các</span>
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
                class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-stone-200 text-stone-600 shadow-sm transition hover:shadow-md hover:shadow-[#b85c48]/15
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
      <a href="login.html?mode=signup" class="rounded-full bg-[#b85c48] px-4 py-1.5 font-semibold text-white shadow-[0_4px_16px_rgba(184,92,72,0.45)] ring-1 ring-white/20 transition hover:bg-[#a04f3d] hover:shadow-[0_6px_22px_rgba(184,92,72,0.55)]">Đăng ký</a>`;
    return;
  }

  let profile = null;
  try {
    ({ profile } = await fetchMyProfile(user.id));
  } catch { /* không ảnh hưởng trang chính */ }

  const role = profile?.role ?? 'reader';
  const canManage = role === 'admin' || (role === 'author' && profile?.is_approved === true);
  const { name } = formatUserIdentity(profile, user.email || '');
  const emailMasked = formatUserIdentity(profile, user.email || '').email;
  const isAdmin = role === 'admin';

  container.innerHTML = `
    ${isAdmin
      ? `<a href="admin.html" class="inline-flex items-center gap-1 rounded-full border border-amber-300/80 bg-[#b85c48] px-4 py-1.5 font-semibold text-white shadow-[0_3px_14px_rgba(245,158,11,0.4)] ring-1 ring-amber-200/40 transition hover:bg-[#a04f3d]">${svgIcon('crown', 'h-3.5 w-3.5')} ADMIN</a>`
      : canManage
        ? `<a href="admin.html" class="inline-flex items-center gap-1 rounded-full bg-[#b85c48] px-4 py-1.5 font-semibold text-white shadow-[0_4px_16px_rgba(184,92,72,0.45)] ring-1 ring-white/20 transition hover:bg-[#a04f3d]">${svgIcon('pen', 'h-3.5 w-3.5')} Sáng tác</a>`
        : ''}
    <a href="profile.html" aria-label="Tài khoản" title="Tài khoản (${emailMasked || name})"
       class="flex items-center gap-1.5 rounded-full py-1 pl-0.5 pr-2 transition hover:bg-white/5 dark:hover:bg-white/5">
      ${avatarHtml(profile, user.email || '', { size: 'h-8 w-8', ringGold: isAdmin })}
      <span class="max-w-[7rem] truncate text-sm font-medium text-stone-700 dark:text-stone-200">${escapeHtml(name)}</span>
    </a>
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

// Tải lại vùng đăng nhập (avatar/tên) trên header — profile.js dùng sau khi
// người dùng đổi avatar/tên để header sync ngay không cần reload trang.
export function refreshHeaderAuth() {
  renderAuthInto(document.getElementById('auth-area'));
}

export function mountFooter() {
  const footer = document.getElementById('site-footer');
  if (!footer) return;
  footer.className =
    'mt-auto border-t border-stone-200 bg-white/60 py-5 text-center text-xs text-stone-400 dark:border-white/10 dark:bg-transparent dark:text-stone-500';
  footer.textContent = '© 2026 Tài Văn Các · Không gian đọc truyện chữ';
}
