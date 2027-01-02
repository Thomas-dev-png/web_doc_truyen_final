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

import { getCurrentUser, onAuthStateChange, signOut, ensureProfileForUser } from './auth.js';
import {
  fetchMyProfile, recordVisitLog, fetchSiteBanner,
  fetchNotifications, markNotificationRead, markAllNotificationsRead, deleteNotification, deleteAllNotifications,
  createAdminMessage, notifyAdminUsers, fetchAllAdminMessages,
  claimDailyQuest,
} from './api.js';
import { escapeHtml, svgIcon, avatarHtml, formatUserIdentity, timeAgo, adminTierOf, adminBadgeHtml, glowNameClass, todayVN } from './utils.js';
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
const ICON_SEARCH_BUTTON = svgIcon('search', 'h-4 w-4');
const ICON_CHEVRON_DOWN = svgIcon('chevronDown', 'h-3.5 w-3.5');
const ICON_LOGOUT = svgIcon('logout', 'h-4 w-4');
const ICON_MENU = svgIcon('menu', 'h-5 w-5');
const ICON_BELL = svgIcon('bell', 'h-4 w-4');
const ICON_CLOSE = svgIcon('x', 'h-5 w-5');

// (#134) Đủ 7 thể loại chuẩn (khớp GENRES trong utils.js) cho Popover
// "Khám phá" + Mobile Menu; trước đây thiếu Kiếm hiệp & Khác.
const HEADER_GENRES = ['Tiên hiệp', 'Đô thị', 'Ngôn tình', 'Huyền huyễn', 'Kiếm hiệp', 'Tự sáng tác', 'Khác'];
// (#134) 6 tag chuẩn lối tắt trong Popover "Khám phá"
const HEADER_DISCOVER_TAGS = ['Yuri', 'Yaoi', 'Yandere', 'Hệ thống', 'Trọng sinh', 'Xuyên không'];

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

// Danh tính hiện tại trên header (dùng cả cho vùng desktop và drawer mobile)
let authCache = { user: null, profile: null, isAdmin: false, canManage: false, name: '', emailMasked: '' };
// Đã từng phân giải xong danh tính (kể cả trường hợp khách thật) chưa (#86).
// renderAuthInto đặt cờ này ở cả nhánh khách/đăng nhập để trackPageVisit
// biết khi nào được tin authCache.user === null là khách thật, thay vì phải
// chờ lại sự kiện auth mỗi lượt tải trang.
let authCacheResolved = false;
let mobileMenuOpen = false;
let menuBodyOverflowBefore = ''; // overflow của <html> trước khi khóa cuộn nền (#94)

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
    `<a href="${href}" class="flex min-h-11 items-center whitespace-nowrap rounded-xl px-3 text-sm transition ${active
      ? 'bg-[#b85c48]/10 font-semibold text-[#b85c48]'
      : 'text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-white/5'}">${label}</a>`;
  const label = (text) =>
    `<p class="px-3 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wide text-stone-400 dark:text-stone-500">${text}</p>`;

  const onIndex = location.pathname.endsWith('index.html') || location.pathname === '/' || location.pathname.endsWith('/');
  const curGenre = activeGenre ?? (new URLSearchParams(location.search).get('genre') || '');
  const items = [item('index.html', 'Trang chủ', onIndex && !curGenre)];
  items.push(item('index.html#tu-sach', 'Tủ sách', false));
  // (#134) Thể loại đủ 8 mục (Tất cả + 7 thể loại chuẩn), cuộn tới Kho Truyện
  items.push(label('Thể loại'));
  items.push(item('index.html#danh-sach-truyen', 'Tất cả thể loại', false));
  for (const g of HEADER_GENRES) {
    items.push(item(`index.html?genre=${encodeURIComponent(g)}#danh-sach-truyen`, g, onIndex && curGenre === g));
  }
  // (#134) Nhóm Khám phá: định dạng + Đề cử 24h + mở Bảng Tag 23 tag
  items.push(label('Khám phá'));
  items.push(item('index.html?format=novel#danh-sach-truyen', 'Truyện chữ', false));
  items.push(item('index.html?format=chat#danh-sach-truyen', 'Truyện Chat', false));
  items.push(item('index.html#leaderboard', 'Đề cử 24h', false));
  items.push(item('index.html?tagpanel=1#danh-sach-truyen', 'Xem tất cả 23 tag', false));
  // Tàng Bảo Các (#92, trang riêng #94): trỏ thẳng shop.html
  const onSpiritShop = location.pathname.endsWith('shop.html');
  items.push(item('shop.html', `<span class="inline-flex items-center gap-1.5">${svgIcon('gem', 'h-3.5 w-3.5 text-[#f59e0b]')}Tàng Bảo Các</span>`, onSpiritShop));
  return items.join('');
}
// Menu Desktop (>=768px): Trang chủ, Tủ sách, Popover "Khám phá" (#134:
// mega-menu 2 cột — đủ 8 thể loại + định dạng/Đề cử 24h/tag nổi bật, thay
// dropdown Thể loại 4 mục cũ bị cắt cụt và trùng với bộ lọc Kho Truyện),
// Tàng Bảo Các (#92). "Tự sáng tác" nằm trong cột Thể loại của popover.
function desktopNavHtml(activeGenre) {
  const pill = (href, label, active) =>
    `<a href="${href}" class="whitespace-nowrap rounded-full px-3 py-1.5 text-sm transition ${active
      ? 'bg-[#b85c48]/10 font-semibold text-[#b85c48]'
      : 'text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-white/5'}">${label}</a>`;

  const onIndex = location.pathname.endsWith('index.html') || location.pathname === '/' || location.pathname.endsWith('/');
  const onSpiritShop = location.pathname.endsWith('shop.html');
  const discoverActive = onIndex && HEADER_GENRES.includes(activeGenre);

  const menuLink = (href, label, active, icon = '') =>
    `<a href="${href}" role="menuitem" class="flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm transition ${active
      ? 'bg-[#b85c48]/10 font-semibold text-[#b85c48]'
      : 'text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-white/5'}">${icon}<span class="min-w-0 flex-1 truncate">${label}</span></a>`;
  const headCls = 'flex items-center gap-1.5 px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-stone-400 dark:text-stone-500';

  const genreLinks = [
    menuLink('index.html#danh-sach-truyen', 'Tất cả thể loại', onIndex && !activeGenre, svgIcon('layers', 'h-4 w-4 shrink-0')),
    ...HEADER_GENRES.map((g) =>
      menuLink(`index.html?genre=${encodeURIComponent(g)}#danh-sach-truyen`, g, onIndex && activeGenre === g)),
  ].join('');

  const discoverLinks = [
    menuLink('index.html?format=novel#danh-sach-truyen', 'Truyện chữ', false, svgIcon('book', 'h-4 w-4 shrink-0')),
    menuLink('index.html?format=chat#danh-sach-truyen', 'Truyện Chat', false, svgIcon('message', 'h-4 w-4 shrink-0')),
    menuLink('index.html#leaderboard', 'Đề cử 24h', false, svgIcon('clock', 'h-4 w-4 shrink-0')),
  ].join('');

  const tagChips = HEADER_DISCOVER_TAGS.map((t) =>
    `<a href="index.html?tag=${encodeURIComponent(t)}#danh-sach-truyen" role="menuitem" class="inline-flex min-h-11 items-center rounded-full border border-stone-300 px-3 text-xs font-medium text-stone-600 transition hover:border-[#b85c48] hover:text-[#b85c48] dark:border-white/15 dark:text-stone-300">${escapeHtml(t)}</a>`
  ).join('');

  return `
    ${pill('index.html', 'Trang chủ', onIndex && !activeGenre)}
    ${pill('index.html#tu-sach', 'Tủ sách', false)}
    <div class="relative">
      <button type="button" id="discover-dropdown-toggle" aria-label="Khám phá thể loại, định dạng và tag nổi bật" aria-expanded="false" aria-controls="discover-dropdown"
              class="inline-flex min-h-11 items-center gap-1 whitespace-nowrap rounded-full px-3 py-1.5 text-sm transition ${discoverActive
                ? 'bg-[#b85c48]/10 font-semibold text-[#b85c48]'
                : 'text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-white/5'}">
        Khám phá
        <span id="discover-chevron" class="inline-flex h-3.5 w-3.5 transition-transform">${ICON_CHEVRON_DOWN}</span>
      </button>
      <div id="discover-dropdown" role="menu" aria-label="Khám phá"
           class="absolute left-1/2 top-full z-50 mt-2 hidden max-h-[min(85vh,34rem)] w-[min(36rem,calc(100vw-2rem))] -translate-x-1/2 overflow-y-auto rounded-2xl border border-stone-200 bg-white p-4 shadow-2xl dark:border-white/10 dark:bg-[#161616]">
        <div class="grid gap-5 sm:grid-cols-2">
          <div>
            <p class="${headCls}">${svgIcon('layers', 'h-3.5 w-3.5')} Thể loại</p>
            <nav class="flex flex-col gap-0.5">${genreLinks}</nav>
          </div>
          <div>
            <p class="${headCls}">${svgIcon('sparkles', 'h-3.5 w-3.5')} Định dạng &amp; Nổi bật</p>
            <nav class="flex flex-col gap-0.5">${discoverLinks}</nav>
            <p class="${headCls} mt-3">${svgIcon('tag', 'h-3.5 w-3.5')} Tag nổi bật</p>
            <div class="flex flex-wrap gap-1.5 px-1">${tagChips}</div>
          </div>
        </div>
        <div class="mt-4 border-t border-stone-100 pt-3 dark:border-white/10">
          <a href="index.html?tagpanel=1#danh-sach-truyen" role="menuitem"
             class="flex min-h-11 items-center justify-center gap-2 rounded-xl text-sm font-semibold text-[#b85c48] transition hover:bg-[#b85c48]/10">
            ${svgIcon('tag', 'h-4 w-4')} Xem tất cả 23 tag
          </a>
        </div>
      </div>
    </div>
    <a href="shop.html"${onSpiritShop ? ' aria-current="page"' : ''}
       class="inline-flex whitespace-nowrap items-center gap-1.5 rounded-full px-3 py-1.5 text-sm transition ${onSpiritShop
        ? 'bg-[#b85c48]/10 font-semibold text-[#b85c48]'
        : 'text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-white/5'}">${svgIcon('gem', 'h-3.5 w-3.5 text-[#f59e0b]')}Tàng Bảo Các</a>`;
}
// ============================================================
// LỊCH SỬ TRUY CẬP — ghi nhận tự động mỗi khi mở trang
// - session_id ngẫu nhiên theo phiên (sessionStorage, giữ ổn định trong 1 phiên)
// - người dùng: user_id + tên hiển thị nếu đăng nhập, còn lại "Khách vãng lai"
// - chống spam F5: cùng 1 đường dẫn chỉ ghi tối đa 1 bản / 10 giây
// - yếu tố im lặng: lỗi ghi log không ảnh hưởng trải nghiệm
// ============================================================

function getVisitSessionId() {
  try {
    let id = sessionStorage.getItem('tvc_visit_session');
    if (!id) {
      id = 'sess-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      sessionStorage.setItem('tvc_visit_session', id);
    }
    return id;
  } catch {
    // sessionStorage bị chặn (privacy mode): dùng biến module như fallback
    if (!visitSessionFallback) {
      visitSessionFallback = 'sess-' + Math.random().toString(36).slice(2, 10);
    }
    return visitSessionFallback;
  }
}
let visitSessionFallback = null;

const visitLastPath = new Map(); // path -> timestamp ghi cuối (fallback khi sessionStorage bị chặn)
const VISIT_DEDUP_MS = 10 * 1000; // 10 giây
const VISIT_LAST_KEY = 'tvc_visit_last';

// Chống spam F5 (#86): mốc ghi cuối từng đường dẫn được lưu ở sessionStorage
// nên F5 liên tục trong cùng phiên vẫn bị chặn (Map trong bộ nhớ trước đây
// bị tạo lại sau mỗi lần tải trang nên vô hiệu). Storage bị chặn (privacy
// mode) thì fallback về Map trong bộ nhớ như cũ.
function visitRecentlySeen(path, now) {
  try {
    const raw = sessionStorage.getItem(VISIT_LAST_KEY);
    const map = raw ? JSON.parse(raw) : {};
    for (const k of Object.keys(map)) {
      if (typeof map[k] !== 'number' || now - map[k] > 60 * 1000) delete map[k];
    }
    if (typeof map[path] === 'number' && now - map[path] < VISIT_DEDUP_MS) return true;
    map[path] = now;
    sessionStorage.setItem(VISIT_LAST_KEY, JSON.stringify(map));
    return false;
  } catch {
    if (visitLastPath.has(path) && now - visitLastPath.get(path) < VISIT_DEDUP_MS) return true;
    visitLastPath.set(path, now);
    return false;
  }
}

// Chờ trạng thái auth đầu tiên (INITIAL_SESSION) tối đa chừng này khi
// trackPageVisit chạy mà header chưa kịp phân giải danh tính (#86) — tránh
// ghi nhầm Thành viên thành Khách vãng lai trên thiết bị chậm/đăng nhập lạnh.
function waitForInitialAuthSession(timeoutMs = 1200) {
  return new Promise((resolve) => {
    let done = false;
    let sub = null;
    const finish = () => {
      if (done) return;
      done = true;
      try { sub?.unsubscribe?.(); } catch { /* bỏ qua */ }
      resolve();
    };
    try {
      sub = onAuthStateChange(() => finish());
    } catch {
      finish();
      return;
    }
    setTimeout(finish, timeoutMs);
  });
}

function isMobileDevice() {
  try {
    if (typeof window !== 'undefined' && window.matchMedia) {
      return window.matchMedia('(max-width: 768px)').matches;
    }
  } catch { /* bỏ qua */ }
  return false;
}

// Ghi log truy cập (fire-and-forget, không chặn render) — MỌI lượt truy cập
// đều được ghi: Thành viên (mọi vai trò) lẫn Khách vãng lai (#86). Không có
// bất kỳ điều kiện chặn theo role nào ở đây; phía DB, recordVisitLog đã bỏ
// RETURNING để anon/authenticated cùng insert được qua RLS.
async function trackPageVisit() {
  try {
    const path = window.location.pathname + (window.location.search || '');
    const now = Date.now();
    if (visitRecentlySeen(path, now)) {
      return; // chống spam F5: cùng path trong 10s (kể cả qua F5)
    }

    const device = isMobileDevice() ? 'Mobile' : 'Desktop';
    const pageTitle = document.title || '';
    const referrer = document.referrer || null;

    // Phân giải danh tính (#86) — thứ tự ưu tiên:
    // 1) authCache của header (đã await renderAuthInto trước khi gọi hàm này
    //    trong mountHeader): có sẵn user + profile, không tốn thêm truy vấn.
    // 2) getCurrentUser() trực tiếp (cache chưa kịp nạp vì lý do nào đó).
    // 3) Chờ INITIAL_SESSION tối đa 1,2s rồi thử lại — chỉ khi header CHƯA
    //    phân giải xong (authCacheResolved = false) để lượt khách thật không
    //    phải chờ vô ích.
    let user = authCache.user || null;
    let profile = authCache.profile || null;
    if (!user) {
      try { user = await getCurrentUser(); } catch { /* khách */ }
    }
    if (!user && !authCacheResolved) {
      await waitForInitialAuthSession();
      try { user = await getCurrentUser(); } catch { /* khách */ }
      if (user && !profile) {
        try { ({ profile } = await fetchMyProfile(user.id)); } catch { /* bỏ qua */ }
      }
    }

    let displayName = 'Khách vãng lai';
    let userId = null;
    if (user) {
      userId = user.id;
      if (profile) {
        displayName = profile.display_name || user.email || 'Đang đăng nhập';
      } else {
        try {
          const { profile: fetched } = await fetchMyProfile(user.id);
          displayName = fetched?.display_name || user.email || 'Đang đăng nhập';
        } catch {
          displayName = user.email || 'Đang đăng nhập';
        }
      }
    }

    await recordVisitLog({
      session_id: getVisitSessionId(),
      user_id: userId,
      display_name: displayName,
      page_path: path,
      page_title: pageTitle,
      device_type: device,
      referrer,
    });
  } catch (e) {
    console.warn('[visit_log] Ghi nhận truy cập thất bại:', e);
  }
}

// ============================================================
// LINH THẠCH — Điểm danh hằng ngày tự động (#88): thành viên mở web trong
// ngày mới (giờ VN) được claim login_YYYY-MM-DD +10 âm thầm qua RPC;
// claimDailyQuest tự chặn trùng bằng cờ localStorage + server chống trùng.
// ============================================================

function maybeClaimLoginQuest() {
  if (!authCache.user) return;
  claimDailyQuest('login', `login_${todayVN()}`, 10, 'Điểm danh hằng ngày');
}

// Đồng bộ pill số dư Linh Thạch trên Header (#89): api.js bắn sự kiện
// 'tvc:stones-changed' kèm { delta } sau mỗi lần nhiệm vụ cộng thưởng hoặc
// tặng thành công — cập nhật mọi pill (desktop + drawer) và authCache tại
// chỗ, không tải lại trang. Đăng ký đúng 1 lần trong mountHeader.
let spiritSyncWired = false;
function wireSpiritBalanceSync() {
  if (spiritSyncWired) return;
  spiritSyncWired = true;
  window.addEventListener('tvc:stones-changed', (e) => {
    const delta = Number(e.detail?.delta) || 0;
    if (!delta) return;
    if (authCache.profile && 'spirit_stones' in authCache.profile) {
      authCache.profile.spirit_stones = Math.max(0, (Number(authCache.profile.spirit_stones) || 0) + delta);
    }
    document.querySelectorAll('[data-stones-balance]').forEach((el) => {
      const next = Math.max(0, (Number(el.dataset.stonesBalance) || 0) + delta);
      el.dataset.stonesBalance = String(next);
      el.textContent = next.toLocaleString('vi-VN');
    });
  });
}

// ============================================================
// THANH THÔNG BÁO TOÀN TRANG (global_banner)
// layout.js tự động đọc config site_settings và hiển thị thanh trên đầu
// mọi trang khi Admin đã BẬT. Chủ đề Dark-first: nền #121212.
// ============================================================

const BANNER_COLORS = {
  amber: {
    bar: 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300',
    dot: 'bg-amber-500',
    ring: 'focus:ring-amber-500/40',
  },
  red: {
    bar: 'border-red-500/30 bg-red-500/10 text-red-800 dark:bg-red-500/10 dark:text-red-300',
    dot: 'bg-red-500',
    ring: 'focus:ring-red-500/40',
  },
  blue: {
    bar: 'border-blue-500/30 bg-blue-500/10 text-blue-800 dark:bg-blue-500/10 dark:text-blue-300',
    dot: 'bg-blue-500',
    ring: 'focus:ring-blue-500/40',
  },
};

let bannerMounted = false;

export async function mountGlobalBanner() {
  if (bannerMounted) return;
  const { banner, error } = await fetchSiteBanner();
  if (error || !banner?.enabled || !banner.content) return;

  const color = BANNER_COLORS[banner.color] || BANNER_COLORS.amber;
  const el = document.createElement('div');
  el.id = 'global-banner';
  el.setAttribute('role', 'status');
  el.className = `border-b ${color.bar} px-4 py-2 text-center text-sm font-medium`;
  el.innerHTML = `
    <div class="mx-auto flex max-w-7xl items-center justify-center gap-2">
      <span class="inline-flex h-2 w-2 shrink-0 rounded-full ${color.dot}"></span>
      <span class="truncate">${escapeHtml(banner.content)}</span>
    </div>`;

  // Đặt thanh thông báo ngay trên đầu body (trước header) để hiển thị trên mọi trang
  const body = document.body;
  if (body) body.prepend(el);
  bannerMounted = true;
}

// ============================================================
// CHƯƠNG THÔNG BÁO (Notification Bell) — header toàn trang
// - Nút icon Chuông SVG (chỉ hiện khi đăng nhập), huy hiệu chấm đỏ/số lượng
//   khi có thông báo chưa đọc (is_read === false)
// - Popover danh sách mới nhất lên đầu; click thông báo -> đánh dấu đã đọc
//   + chuyển thẳng tới trang truyện; nút "Đánh dấu tất cả đã đọc"
// - Tự refresh nhẹ (focus + interval) để huy hiệu luôn mới
// ============================================================

let notifOpen = false;
let notifUserId = null;
let notifList = [];
let notifUnread = 0;
let notifPolling = null;
// Biến cờ cấp module chống gắn trùng sự kiện (thay this./DOM attribute)
let notifWired = false;

function ensureNotifPopover() {
  let pop = document.getElementById('notif-popover');
  if (pop) return pop;
  pop = document.createElement('div');
  pop.id = 'notif-popover';
  pop.className = 'fixed inset-x-0 top-[3.5rem] z-[65] hidden';
  pop.innerHTML = `
    <div class="mx-auto w-full max-w-[calc(100vw-2rem)] sm:max-w-md">
      <div class="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-2xl dark:border-white/10 dark:bg-[#161616]">
        <div class="flex items-center justify-between border-b border-stone-200 px-4 py-3 dark:border-white/10">
          <p class="flex items-center gap-1.5 text-sm font-semibold text-stone-800 dark:text-stone-100">
            ${svgIcon('bell', 'h-4 w-4 text-[#b85c48]')} Thông báo
          </p>
          <span class="flex items-center gap-1">
            <button type="button" id="notif-delete-all" title="Xóa toàn bộ thông báo"
                    class="text-xs font-medium text-red-500 transition hover:underline dark:text-red-400">Xóa tất cả</button>
            <button type="button" id="notif-mark-all"
                    class="text-xs font-medium text-[#b85c48] transition hover:underline dark:text-amber-400">Đánh dấu tất cả đã đọc</button>
            <button type="button" id="notif-close" aria-label="Đóng thông báo" title="Đóng thông báo"
                    class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-stone-400 transition hover:bg-stone-100 hover:text-[#b85c48] dark:hover:bg-white/10 dark:hover:text-stone-100">
              ${svgIcon('close', 'h-4 w-4')}
            </button>
          </span>
        </div>
        <div id="notif-list" class="max-h-[60vh] overflow-y-auto py-1"></div>
        <div class="border-t border-stone-200 px-4 py-3 dark:border-white/10">
          <button type="button" data-device-notif-btn aria-pressed="false"
                  class="flex w-full items-center justify-center gap-1.5 rounded-full bg-[#b85c48] px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[#a04f3d] disabled:cursor-not-allowed disabled:opacity-60">
            <span data-device-notif-icon class="inline-flex"></span>
            <span data-device-notif-label>Bật thông báo trên thiết bị</span>
          </button>
          <p class="mt-1.5 text-center text-[11px] text-stone-400">Nhận popup thông báo tức thì ngay cả khi đang ở tab khác.</p>
        </div>
      </div>
    </div>`;
  document.body.appendChild(pop);
  return pop;
}

function notifTypeIcon(n) {
  const type = typeof n === 'string' ? n : n?.type;
  const title = typeof n === 'string' ? '' : (n?.title || '');
  // Tặng Linh Thạch (#88/#91): RPC ghi type 'system' kèm tiền tố tiêu đề này
  // (CHECK của notifications chỉ cho comment/rating/author_approved/system).
  if (type === 'spirit_gift' || title.startsWith('Tặng Linh Thạch')) return svgIcon('gem', 'h-4 w-4 shrink-0 text-[#f59e0b]');
  if (type === 'system') return svgIcon('megaphone', 'h-4 w-4 shrink-0 text-[#f59e0b]');
  if (type === 'rating') return svgIcon('star', 'h-4 w-4 shrink-0 text-[#f59e0b]');
  if (type === 'author_approved') return svgIcon('crown', 'h-4 w-4 shrink-0 text-amber-500');
  // Thông báo Hộp thư "Nhắn Admin" / phản hồi dùng cùng type='comment' để
  // tương thích CHECK constraint của bảng notifications; nhận diện qua title.
  if (title.startsWith('Tin nhắn mới từ tác giả:') || title === 'Admin đã trả lời tin nhắn của bạn') {
    return svgIcon('mail', 'h-4 w-4 shrink-0 text-[#f59e0b]');
  }
  // Tin nhắn riêng Admin -> thành viên (#78): cùng icon thư vàng kim
  if (title.startsWith('Tin nhắn từ Admin')) return svgIcon('mail', 'h-4 w-4 shrink-0 text-[#f59e0b]');
  // Tương tác theo chương (#81): thả tim dùng icon tim nhấn #b85c48,
  // bình luận chương dùng bong bóng message-circle.
  if (title.startsWith('Có lượt thả tim')) return svgIcon('heart', 'h-4 w-4 shrink-0 text-[#b85c48]');
  if (title.startsWith('Có bình luận mới ở')) return svgIcon('message-circle', 'h-4 w-4 shrink-0 text-[#b85c48]');
  return svgIcon('quote', 'h-4 w-4 shrink-0 text-[#b85c48]');
}

// Đích chuyển hướng được tính từ dữ liệu chuẩn (story_id / chapter_id /
// type / title), tuyệt đối không phụ thuộc vào cột `link` không tồn tại
// trong public.notifications. chapter_id (tùy chọn, #81) mở thẳng chương.
function notifHref(n) {
  // Tặng Linh Thạch (#88/#91): bấm vào mở thẳng trang truyện được tặng
  // (đặt trước nhánh 'system' vốn về trang chủ).
  if (String(n?.title || '').startsWith('Tặng Linh Thạch') || n?.type === 'spirit_gift') {
    return n?.story_id ? `story.html?id=${encodeURIComponent(n.story_id)}` : 'javascript:void(0)';
  }
  // Thông báo hệ thống toàn trang: bấm vào (Chuông hay popup PWA) về trang chủ
  if (n?.type === 'system') return '/index.html';
  if (n?.title === 'Admin đã trả lời tin nhắn của bạn') return 'profile.html#admin-messages';
  // Tin nhắn riêng từ Admin (#78): đích là hộp Nhắn Admin mở sẵn để phản hồi
  if (String(n?.title || '').startsWith('Tin nhắn từ Admin')) return 'profile.html?reply=admin#admin-messages';
  if (String(n?.title || '').startsWith('Tin nhắn mới từ tác giả:')) return 'admin.html';
  if (n?.type === 'author_approved') return 'profile.html';
  // Thông báo thả tim/bình luận chương (#81): mở thẳng chương được nhắc tới
  if (n?.story_id && n?.chapter_id) {
    return `read.html?id=${encodeURIComponent(n.story_id)}&chapter=${encodeURIComponent(n.chapter_id)}`;
  }
  return n?.story_id ? `story.html?id=${encodeURIComponent(n.story_id)}` : 'javascript:void(0)';
}

export function renderNotifBell() {
  const btn = document.getElementById('notif-bell');
  const badge = document.getElementById('notif-badge');
  if (!btn) return;
  // Chỉ hiện chuông khi đăng nhập
  const loggedIn = !!authCache.user;
  btn.classList.toggle('hidden', !loggedIn);
  if (!loggedIn) {
    if (badge) badge.classList.add('hidden');
    notifUserId = null;
    stopNotifPolling();
    return;
  }
  if (notifUserId !== authCache.user.id) {
    notifUserId = authCache.user.id;
    refreshNotifications();
    startNotifPolling();
  }
  if (badge) {
    if (notifUnread > 0) {
      badge.classList.remove('hidden');
      badge.textContent = notifUnread > 99 ? '99+' : String(notifUnread);
    } else {
      badge.classList.add('hidden');
    }
  }
}

function renderNotifList() {
  const list = document.getElementById('notif-list');
  if (!list) return;
  if (!notifList.length) {
    list.innerHTML = '<p class="px-4 py-8 text-center text-sm text-stone-400">Chưa có thông báo mới.</p>';
    return;
  }
  list.innerHTML = notifList.map((n) => {
    const link = notifHref(n);
    const isAdminDm = String(n.title || '').startsWith('Tin nhắn từ Admin');
    const unreadCls = n.is_read ? '' : 'bg-[#b85c48]/5';
    const unreadDot = n.is_read ? '' : '<span class="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[#b85c48]"></span>';
    return `
      <div class="relative">
        <a href="${link}" data-notif-id="${escapeHtml(n.id)}" data-notif-admin="${isAdminDm ? '1' : ''}" data-notif-story="${escapeHtml(n.story_id || '')}"
           data-notif-href="${escapeHtml(link)}"
           class="flex items-start gap-2.5 py-3 pl-4 pr-11 transition hover:bg-stone-50 dark:hover:bg-white/5 ${unreadCls}">
          <span class="mt-0.5 inline-flex shrink-0">${notifTypeIcon(n)}</span>
          <div class="min-w-0 flex-1">
            <p class="flex items-center gap-1.5 text-sm font-semibold text-stone-800 dark:text-stone-100">${unreadDot}${escapeHtml(n.title)}</p>
            <p class="mt-0.5 whitespace-pre-line break-words text-sm leading-relaxed text-zinc-200">${escapeHtml(n.message)}</p>
            <p class="mt-0.5 text-[10px] text-stone-400">${escapeHtml(timeAgo(n.created_at))}</p>
          </div>
        </a>
        <button type="button" data-notif-delete="${escapeHtml(n.id)}" aria-label="Xóa thông báo này" title="Xóa thông báo này"
                class="absolute right-2 top-2 z-10 inline-flex h-7 w-7 items-center justify-center rounded-full text-stone-300 opacity-70 transition hover:bg-red-50 hover:text-red-500 dark:text-stone-500 dark:opacity-60 dark:hover:bg-red-950 dark:hover:text-red-400">
          ${svgIcon('trash', 'h-3.5 w-3.5')}
        </button>
      </div>`;
  }).join('');
}

async function refreshNotifications() {
  if (!notifUserId) return;
  try {
    const { notifications, error } = await fetchNotifications(notifUserId);
    if (error) { console.warn('[notifications] Tải danh sách lỗi:', error.message); return; }
    notifList = notifications ?? [];
    notifUnread = notifList.filter((n) => n.is_read === false).length;
    renderNotifBell();
    if (notifOpen) renderNotifList();
    if (typeof mobileMenuOpen !== 'undefined' && mobileMenuOpen && typeof renderMobileMenu === 'function') renderMobileMenu();
  } catch (e) {
    console.warn('[notifications] Tải danh sách lỗi:', e);
  }
}

export function openNotifPopover() {
  if (notifOpen) return;
  const pop = ensureNotifPopover();
  pop.classList.remove('hidden');
  notifOpen = true;
  document.getElementById('notif-bell')?.setAttribute('aria-expanded', 'true');
  updateDeviceNotifButtons();
  refreshNotifications();
}

export function closeNotifPopover() {
  const pop = document.getElementById('notif-popover');
  if (!pop || pop.classList.contains('hidden') || !notifOpen) return;
  pop.classList.add('hidden');
  notifOpen = false;
  document.getElementById('notif-bell')?.setAttribute('aria-expanded', 'false');
}

function startNotifPolling() {
  if (notifPolling) return;
  // Refresh nhẹ 60s + khi quay lại trang để huy hiệu luôn mới
  notifPolling = setInterval(refreshNotifications, 60 * 1000);
  window.addEventListener('focus', refreshNotifications, { once: false });
}

function stopNotifPolling() {
  if (notifPolling) { clearInterval(notifPolling); notifPolling = null; }
}

// Bind popover events (1 lần) — dùng delegation trên document
export function wireNotifPopover() {
  if (notifWired) return;
  notifWired = true;

  // Popover (và #notif-list / #notif-mark-all) được tạo động lần đầu — phải
  // tạo TRƯỚC khi gắn sự kiện, nếu không mọi click vào thông báo vô tác dụng.
  ensureNotifPopover();

  document.getElementById('notif-bell')?.addEventListener('click', (e) => {
    e.stopPropagation();
    notifOpen ? closeNotifPopover() : openNotifPopover();
  });

  // Nút X trên tiêu đề popover -> đóng hộp Chuông ngay
  document.getElementById('notif-close')?.addEventListener('click', () => closeNotifPopover());

  document.addEventListener('click', (e) => {
    if (!notifOpen) return;
    const pop = document.getElementById('notif-popover');
    const btn = document.getElementById('notif-bell');
    if (pop && !pop.contains(e.target) && btn && !btn.contains(e.target)) closeNotifPopover();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && notifOpen) closeNotifPopover();
  });

  document.getElementById('notif-list')?.addEventListener('click', async (e) => {
    // Nút thùng rác (#75): xóa lẻ thông báo ngay, không điều hướng
    const delBtn = e.target.closest('button[data-notif-delete]');
    if (delBtn) {
      e.preventDefault();
      e.stopPropagation();
      const delId = delBtn.dataset.notifDelete;
      const { error } = await deleteNotification(delId, notifUserId);
      if (error) {
        console.warn('[notifications] Xóa thông báo lỗi:', error);
        refreshNotifications();
        return;
      }
      notifList = notifList.filter((n) => n.id !== delId);
      notifUnread = notifList.filter((n) => n.is_read === false).length;
      renderNotifBell();
      renderNotifList();
      return;
    }
    const item = e.target.closest('a[data-notif-id]');
    if (!item) return;
    // Tin nhắn riêng từ Admin (#78): mở sẵn hộp "Nhắn Admin" điền tiêu đề
    // "Phản hồi Admin" để thành viên trả lời ngay (luồng 2 chiều)
    if (item.dataset.notifAdmin === '1') {
      await markNotificationRead(item.dataset.notifId);
      closeNotifPopover();
      openSupportModalWithSubject('Phản hồi Admin');
      refreshNotifications();
      return;
    }
    // Đánh dấu đã đọc trước khi chuyển trang
    await markNotificationRead(item.dataset.notifId);
    const href = item.dataset.notifHref
      || (item.dataset.notifStory ? `story.html?id=${encodeURIComponent(item.dataset.notifStory)}` : '');
    if (href && href !== 'javascript:void(0)') {
      window.location.href = href;
      return;
    }
    closeNotifPopover();
    refreshNotifications();
  });

  document.getElementById('notif-mark-all')?.addEventListener('click', async () => {
    if (!notifUserId) return;
    await markAllNotificationsRead(notifUserId);
    await refreshNotifications();
  });

  // Nút "Xóa tất cả" (#75): xác nhận nhanh bằng confirm() rồi xóa sạch hộp Chuông
  document.getElementById('notif-delete-all')?.addEventListener('click', async () => {
    if (!notifUserId) return;
    if (!window.confirm('Xóa toàn bộ thông báo? Thao tác không hoàn tác được.')) return;
    const { error } = await deleteAllNotifications(notifUserId);
    if (error) {
      console.warn('[notifications] Xóa tất cả thông báo lỗi:', error);
      refreshNotifications();
      return;
    }
    notifList = [];
    notifUnread = 0;
    renderNotifBell();
    renderNotifList();
  });
}

// ============================================================
// PWA + THÔNG BÁO THIẾT BỊ (Decision #66)
// - Đăng ký Service Worker /sw.js khi tải trang
// - Nút "Bật thông báo trên thiết bị" (svgIcon bell) trong hộp Chuông header
//   + thẻ Thông báo trên trang cá nhân (data-device-notif-btn); đổi thành
//   "Đã bật thông báo" khi Notification.permission === 'granted'
// - Khi đã đăng nhập + đã cấp quyền: nghe Supabase Realtime INSERT trên
//   public.notifications lọc user_id của chính mình -> cập nhật chấm đỏ
//   Chuông tức thì (không cần F5) + popup hệ thống qua SW showNotification
// ============================================================

let deviceNotifWired = false;
let deviceNotifChannel = null;
let deviceNotifUserId = null;
let serviceWorkerPromise = null;

function registerServiceWorker() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return Promise.resolve(null);
  if (!serviceWorkerPromise) {
    serviceWorkerPromise = navigator.serviceWorker.register('/sw.js').catch((e) => {
      console.warn('[pwa] Đăng ký Service Worker thất bại:', e);
      return null;
    });
  }
  return serviceWorkerPromise;
}

function deviceNotifPermission() {
  return typeof Notification !== 'undefined' ? Notification.permission : 'unsupported';
}

function updateDeviceNotifButtons() {
  const permission = deviceNotifPermission();
  const granted = permission === 'granted';
  document.querySelectorAll('[data-device-notif-btn]').forEach((btn) => {
    const icon = btn.querySelector('[data-device-notif-icon]');
    if (icon && !icon.innerHTML) icon.innerHTML = svgIcon('bell', 'h-4 w-4');
    const label = btn.querySelector('[data-device-notif-label]');
    const text = granted
      ? 'Đã bật thông báo'
      : permission === 'denied'
        ? 'Thông báo bị chặn trên thiết bị'
        : 'Bật thông báo trên thiết bị';
    if (label) label.textContent = text;
    btn.setAttribute('aria-pressed', String(granted));
    btn.disabled = granted;
    btn.dataset.state = granted ? 'granted' : permission === 'denied' ? 'denied' : 'off';
    btn.title = granted ? 'Thông báo trên thiết bị đang bật' : 'Bật thông báo trên thiết bị';
  });
}

async function enableDeviceNotifications() {
  if (!authCache.user) {
    window.location.href = 'login.html';
    return;
  }
  if (typeof Notification === 'undefined') {
    console.warn('[pwa] Trình duyệt không hỗ trợ Notification API.');
    return;
  }
  if (Notification.permission !== 'granted') {
    const permission = await Notification.requestPermission();
    updateDeviceNotifButtons();
    if (permission !== 'granted') {
      console.warn('[pwa] Người dùng chưa cấp quyền thông báo thiết bị:', permission);
      return;
    }
  }
  await registerServiceWorker();
  subscribeDeviceNotifications();
  updateDeviceNotifButtons();
}

function wireDeviceNotifButtons() {
  updateDeviceNotifButtons();
  if (deviceNotifWired) return;
  deviceNotifWired = true;
  // Dùng delegation: nút trong hộp Chuông (tạo động) lẫn thẻ trên profile.html
  // đều bắt được click kể cả khi phần tử xuất hiện sau lúc gắn sự kiện.
  document.addEventListener('click', (e) => {
    const btn = e.target?.closest?.('[data-device-notif-btn]');
    if (!btn || btn.disabled) return;
    e.preventDefault();
    enableDeviceNotifications();
  });
  window.addEventListener('focus', () => {
    updateDeviceNotifButtons();
    subscribeDeviceNotifications();
  });
}

async function unsubscribeDeviceNotifications() {
  if (!deviceNotifChannel) return;
  const channel = deviceNotifChannel;
  deviceNotifChannel = null;
  deviceNotifUserId = null;
  try { await supabase.removeChannel(channel); } catch { /* bỏ qua khi tháo kênh */ }
}

function subscribeDeviceNotifications() {
  const userId = authCache.user?.id;
  if (!userId || deviceNotifPermission() !== 'granted') return;
  if (deviceNotifChannel && deviceNotifUserId === userId) return;
  if (deviceNotifChannel) unsubscribeDeviceNotifications();
  deviceNotifUserId = userId;
  deviceNotifChannel = supabase
    .channel(`device-notifications-${userId}`)
    .on('postgres_changes', {
      event: 'INSERT',
      schema: 'public',
      table: 'notifications',
      filter: `user_id=eq.${userId}`,
    }, async (payload) => {
      const incoming = payload?.new;
      if (!incoming?.id) return;
      // Cập nhật chấm đỏ Chuông ngay lập tức (optimistic), rồi đồng bộ lại từ DB
      if (!notifList.some((n) => n.id === incoming.id)) {
        notifList = [incoming, ...notifList];
        notifUnread += 1;
        renderNotifBell();
        if (notifOpen) renderNotifList();
      }
      refreshNotifications();
      // Popup thông báo hệ thống của thiết bị (hiện cả khi ở tab khác / thu nhỏ)
      try {
        const registration = await registerServiceWorker();
        if (!registration) return;
        const url = notifHref(payload.new);
        await registration.showNotification(payload.new.title, {
          body: payload.new.message,
          tag: payload.new.id,
          icon: '/assets/pwa/icon-192.png',
          badge: '/assets/pwa/icon-192.png',
          data: { url },
        });
      } catch (e) {
        console.warn('[pwa] Không hiển thị được thông báo thiết bị:', e);
      }
    })
    .subscribe((status) => {
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        console.warn('[pwa] Kênh Realtime thông báo thiết bị gặp lỗi:', status);
      }
    });
}

// ============================================================
// NÚT NỔI "NHẮN VỚI ADMIN" (Floating Support Button) — mọi trang
// - Nút tròn gradient đồng/vàng kim #b85c48 → #f59e0b, góc dưới phải,
//   icon svgIcon('mail'), tooltip "Nhắn Admin", không đụng bố cục 5 tầng
// - Khách -> login.html | Thành viên/Tác giả -> Modal gửi tin tại chỗ
// - Admin -> huy hiệu số tin 'open' + mở thẳng admin.html?tab=messages
// ============================================================

let supportWired = false;

function ensureSupportFab() {
  let wrap = document.getElementById('support-fab-wrap');
  if (wrap) return wrap;
  wrap = document.createElement('div');
  wrap.id = 'support-fab-wrap';
  wrap.className = 'fixed bottom-5 right-5 z-40';
  wrap.innerHTML = `
    <button type="button" id="support-fab" aria-label="Nhắn Admin" title="Nhắn Admin"
            class="group relative flex h-14 w-14 items-center justify-center rounded-full
                   bg-gradient-to-br from-[#b85c48] to-[#f59e0b] text-white
                   shadow-[0_10px_30px_rgba(184,92,72,0.55)] ring-1 ring-white/30
                   transition duration-200 hover:scale-105 hover:shadow-[0_14px_36px_rgba(245,158,11,0.55)]
                   focus:outline-none focus:ring-2 focus:ring-[#f59e0b]">
      ${svgIcon('mail', 'h-6 w-6')}
      <span id="support-fab-badge"
            class="absolute -right-1 -top-1 hidden min-w-[20px] items-center justify-center rounded-full bg-red-500 px-1 text-[11px] font-bold leading-5 text-white ring-2 ring-white dark:ring-[#121212]"></span>
      <span class="pointer-events-none absolute right-[calc(100%_+_0.5rem)] top-1/2 -translate-y-1/2 whitespace-nowrap
                   rounded-full border border-stone-200 bg-white px-3 py-1 text-xs font-semibold text-stone-700 shadow-lg
                   opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100
                   dark:border-white/10 dark:bg-[#1c1c1c] dark:text-stone-100">Nhắn Admin</span>
    </button>`;
  document.body.appendChild(wrap);

  const modal = document.createElement('div');
  modal.id = 'support-modal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', 'support-modal-title');
  modal.className = 'fixed inset-0 z-[70] hidden items-center justify-center overflow-y-auto bg-black/50 p-3 sm:p-6';
  modal.innerHTML = `
    <div class="max-h-[90dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-2xl border border-stone-200 bg-white shadow-2xl dark:border-white/10 dark:bg-[#1c1c1c]">
      <div class="flex items-center justify-between border-b border-stone-200 px-5 py-3.5 dark:border-white/10">
        <h2 id="support-modal-title" class="flex items-center gap-2 text-base font-semibold text-stone-900 dark:text-white">
          <span class="inline-flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-[#b85c48] to-[#f59e0b] text-white">${svgIcon('mail', 'h-4 w-4')}</span>
          Nhắn với Admin
        </h2>
        <button type="button" id="support-modal-close" aria-label="Đóng" title="Đóng"
                class="rounded-full p-1 text-stone-400 transition hover:bg-stone-100 hover:text-stone-700 dark:hover:bg-white/10 dark:hover:text-stone-100">
          ${svgIcon('x', 'h-5 w-5')}
        </button>
      </div>
      <form id="support-form" class="space-y-3 px-5 py-4">
        <div>
          <label for="support-subject" class="mb-1 block text-sm font-medium text-stone-600 dark:text-stone-300">Tiêu đề</label>
          <input id="support-subject" type="text" maxlength="120" required
                 placeholder="VD: Cần hỗ trợ đăng chương mới"
                 class="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-800 placeholder:text-stone-400 focus:border-[#b85c48] focus:outline-none focus:ring-2 focus:ring-[#b85c48]/40 dark:border-white/10 dark:bg-white/5 dark:text-stone-100" />
        </div>
        <div>
          <label for="support-content" class="mb-1 block text-sm font-medium text-stone-600 dark:text-stone-300">Nội dung</label>
          <textarea id="support-content" rows="4" maxlength="2000" required
                    placeholder="Mô tả chi tiết để Admin hỗ trợ nhanh hơn..."
                    class="w-full resize-y rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-800 placeholder:text-stone-400 focus:border-[#b85c48] focus:outline-none focus:ring-2 focus:ring-[#b85c48]/40 dark:border-white/10 dark:bg-white/5 dark:text-stone-100"></textarea>
        </div>
        <div class="flex flex-wrap items-center gap-3">
          <button id="support-submit" type="submit"
                  class="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-br from-[#b85c48] to-[#f59e0b] px-5 py-2 text-sm font-semibold text-white shadow-sm transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-60">
            ${svgIcon('mail', 'h-4 w-4')} Gửi tin
          </button>
          <a href="profile.html#admin-messages"
             class="text-xs font-medium text-[#b85c48] transition hover:underline dark:text-[#d1745f]">
            Xem lịch sử phản hồi của Admin
          </a>
        </div>
        <p id="support-status" class="hidden text-xs"></p>
      </form>
    </div>`;
  document.body.appendChild(modal);
  return wrap;
}

function openSupportModal() {
  const modal = document.getElementById('support-modal');
  if (!modal) return;
  modal.classList.remove('hidden');
  modal.classList.add('flex');
  document.getElementById('support-subject')?.focus();
}

// Mở hộp Nhắn Admin điền sẵn tiêu đề (#78: từ thông báo "Tin nhắn từ Admin...")
function openSupportModalWithSubject(subject) {
  const subj = document.getElementById('support-subject');
  if (subj) subj.value = subject;
  openSupportModal();
  document.getElementById('support-content')?.focus();
}

function closeSupportModal() {
  const modal = document.getElementById('support-modal');
  if (!modal || modal.classList.contains('hidden')) return;
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

async function refreshSupportFab() {
  const badge = document.getElementById('support-fab-badge');
  const fab = document.getElementById('support-fab');
  if (!badge || !fab) return;
  if (!authCache.isAdmin) {
    badge.classList.add('hidden');
    badge.textContent = '';
    fab.title = 'Nhắn Admin';
    return;
  }
  fab.title = 'Hộp thư Tác giả — tin nhắn chờ phản hồi';
  try {
    const { messages, error } = await fetchAllAdminMessages();
    if (error) throw error;
    const open = (messages ?? []).filter((m) => m.status === 'open').length;
    badge.textContent = open > 99 ? '99+' : String(open);
    badge.classList.toggle('hidden', open === 0);
    badge.classList.toggle('flex', open > 0);
  } catch (e) {
    console.warn('[support] Không tải được số tin chờ trả lời:', e);
    badge.classList.add('hidden');
  }
}

function wireSupportFab() {
  if (supportWired) return;
  supportWired = true;
  ensureSupportFab();

  // Deep-link từ Chuông/popup đẩy "Tin nhắn từ Admin..." (#78): ?reply=admin
  // -> tự mở hộp Nhắn Admin điền sẵn tiêu đề "Phản hồi Admin" để trả lời ngay.
  try {
    if (new URLSearchParams(location.search).get('reply') === 'admin') {
      const q = new URLSearchParams(location.search);
      q.delete('reply');
      history.replaceState(null, '', location.pathname + (q.toString() ? `?${q}` : '') + location.hash);
      setTimeout(() => {
        if (authCache.user && !authCache.isAdmin) openSupportModalWithSubject('Phản hồi Admin');
      }, 500);
    }
  } catch { /* bỏ qua */ }

  // Trang đọc: khi mini-player nghe truyện hiện ở đáy màn hình, tạm nâng
  // nút nổi lên trên player để không che cụm nút điều khiển phát nhạc.
  const syncSupportFabOffset = () => {
    const wrap = document.getElementById('support-fab-wrap');
    const player = document.getElementById('mini-player');
    if (!wrap || !player) return;
    wrap.style.bottom = player.classList.contains('hidden') ? '' : '6rem';
  };
  syncSupportFabOffset();
  const miniPlayer = document.getElementById('mini-player');
  if (miniPlayer && typeof MutationObserver !== 'undefined') {
    new MutationObserver(syncSupportFabOffset)
      .observe(miniPlayer, { attributes: true, attributeFilter: ['class'] });
  }

  document.getElementById('support-fab')?.addEventListener('click', () => {
    if (!authCache.user) {
      window.location.href = 'login.html';
      return;
    }
    if (authCache.isAdmin) {
      window.location.href = 'admin.html?tab=messages';
      return;
    }
    openSupportModal();
  });

  document.getElementById('support-modal-close')?.addEventListener('click', closeSupportModal);
  document.getElementById('support-modal')?.addEventListener('click', (e) => {
    if (e.target?.id === 'support-modal') closeSupportModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeSupportModal();
  });

  document.getElementById('support-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!authCache.user) { window.location.href = 'login.html'; return; }
    const subjectInput = document.getElementById('support-subject');
    const contentInput = document.getElementById('support-content');
    const submitBtn = document.getElementById('support-submit');
    const statusEl = document.getElementById('support-status');
    const subject = (subjectInput?.value || '').trim();
    const content = (contentInput?.value || '').trim();
    if (!subject || !content) return;
    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Đang gửi…'; }

    const senderName = authCache.name
      || formatUserIdentity(authCache.profile, authCache.user.email || '').name
      || '';
    try {
      const { message, error } = await createAdminMessage({
        sender_id: authCache.user.id,
        sender_name: senderName,
        subject,
        content,
      });
      if (error) throw error;
      if (!message) throw new Error('Không lưu được tin nhắn.');
      await notifyAdminUsers({
        title: `Tin nhắn mới từ tác giả: ${senderName || 'Thành viên'}`,
        message: subject,
        story_id: null,
        excludeUserId: authCache.user.id,
      });
      if (subjectInput) subjectInput.value = '';
      if (contentInput) contentInput.value = '';
      if (statusEl) {
        statusEl.textContent = 'Đã gửi tin nhắn cho Admin. Xem phản hồi tại Trang cá nhân.';
        statusEl.className = 'text-xs text-emerald-600 dark:text-emerald-400';
      }
    } catch (err) {
      console.warn('[support] Gửi tin nhắn cho Admin thất bại:', err);
      if (statusEl) {
        statusEl.textContent = `Lỗi gửi tin nhắn: ${err?.message || err}`;
        statusEl.className = 'text-xs text-red-600';
      }
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = `${svgIcon('mail', 'h-4 w-4')} Gửi tin`;
      }
    }
  });
}

export async function mountHeader(opts = {}) {
  const header = document.getElementById('site-header');
  if (!header) return;

  const { onSearch } = opts;

  const curGenre = new URLSearchParams(location.search).get('genre') || '';
  const nav = desktopNavHtml(curGenre);

  header.className =
    'sticky top-0 z-40 border-b border-stone-200/80 bg-white/90 shadow-[0_1px_12px_rgba(0,0,0,0.06)] backdrop-blur-md dark:border-white/10 dark:bg-[#121212]/90 dark:shadow-[0_4px_24px_rgba(0,0,0,0.35)]';
  header.innerHTML = `
    <div class="mx-auto max-w-7xl px-4 sm:px-6">
      <div class="flex h-14 items-center gap-2 sm:gap-3">
        <a href="index.html" class="flex shrink-0 items-center gap-2">
          ${LOGO_SVG}
          <span class="bg-gradient-to-r from-[#b85c48] via-[#d1745f] to-[#f59e0b] bg-clip-text text-xl font-bold tracking-wide text-transparent" style="font-family:'Playfair Display','Noto Serif',Georgia,serif">Tài Văn Các</span>
        </a>

        <nav class="hidden md:flex items-center gap-0.5">${nav}</nav>

        <div class="flex-1"></div>

        <button type="button" id="search-toggle" aria-label="Tìm truyện" title="Tìm truyện (phím /)"
                aria-expanded="false" aria-controls="header-search-popover"
                class="hidden h-10 w-10 shrink-0 items-center justify-center rounded-full border border-stone-200 text-stone-600 shadow-sm transition hover:shadow-md hover:shadow-[#b85c48]/15
                       hover:bg-stone-100 hover:text-[#b85c48] md:inline-flex dark:border-white/10 dark:text-stone-300 dark:hover:bg-white/5">
          ${ICON_SEARCH_BUTTON}
        </button>

        <button type="button" id="theme-toggle" aria-label="Chuyển chế độ sáng/tối" title="Chuyển chế độ sáng/tối"
                class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-stone-200 text-stone-600 shadow-sm transition hover:shadow-md hover:shadow-[#b85c48]/15
                       hover:bg-stone-100 hover:text-[#b85c48] dark:border-white/10 dark:text-stone-300 dark:hover:bg-white/5">
          ${ICON_SUN}${ICON_MOON}
        </button>

        <button type="button" id="notif-bell" aria-label="Thông báo" title="Thông báo"
                aria-expanded="false" aria-controls="notif-popover"
                class="hidden relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-stone-200 bg-white text-stone-600 shadow-sm transition hover:bg-stone-100 hover:text-[#b85c48] hover:shadow-md hover:shadow-[#b85c48]/15 dark:border-white/10 dark:bg-white/[0.03] dark:text-zinc-300 dark:hover:bg-white/[0.08] dark:hover:text-white">
          ${ICON_BELL}
          <span id="notif-badge" class="absolute -top-1 -right-1 hidden inline-flex min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold leading-4 text-white ring-2 ring-white dark:ring-[#121212]"></span>
        </button>

        <div id="auth-area" class="flex min-w-0 shrink-0 items-center gap-2 text-sm">Đang tải...</div>

        <button type="button" id="menu-toggle" aria-label="Mở menu" aria-expanded="false" aria-controls="mobile-menu" title="Menu"
                class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-stone-200 text-stone-600 shadow-sm transition hover:shadow-md hover:text-[#b85c48] hover:bg-stone-100 md:hidden dark:border-white/10 dark:text-stone-300 dark:hover:bg-white/5">
          ${ICON_MENU}
        </button>
      </div>

    </div>`;

  // Render Mobile Menu Drawer ra document.body (portal) để thoát stacking
  // context của header (backdrop-blur) — drawer luôn nổi sắc nét trên mọi
  // thành phần, kể cả Mini-Player trên trang đọc.
  ensureMobileMenuPortal();

  // Nút Sáng/Tối — lưu lựa chọn vào localStorage (theme.js)
  document.getElementById('theme-toggle')?.addEventListener('click', () => toggleSiteTheme());

  // Menu Mobile (Hamburger) — drawer thả xuống trên điện thoại (<768px)
  bindMobileMenu(opts);

  // Presence online: mọi trang đều track (email/khách + trang đang xem)
  trackPresence();

  // Thanh tìm kiếm Popover Desktop (thả xuống ngay dưới header)
  wireSearchPopover(onSearch);
  // Popover "Khám phá" Desktop (#134)
  wireDiscoverDropdown();

  // Chuông thông báo — bind + render theo trạng thái đăng nhập
  wireNotifPopover();
  renderNotifBell();
  // PWA: đăng ký Service Worker + nút "Bật thông báo trên thiết bị"
  registerServiceWorker();
  wireDeviceNotifButtons();
  // Nút nổi "Nhắn với Admin" (portal ra body, không ảnh hưởng 5 tầng Trang chủ)
  wireSupportFab();
  refreshSupportFab();

  await renderAuthInto(document.getElementById('auth-area'));
  onAuthStateChange((session) => {
    // (#124) Tài khoản Google mới quay về từ OAuth: đồng bộ hồ sơ nếu thiếu.
    if (session?.user) ensureProfileForUser(session.user).catch(() => { /* đã warn trong auth.js */ });
    renderAuthInto(document.getElementById('auth-area'));
  });

  // Ghi nhận truy cập + thanh thông báo toàn trang (im lặng, không chặn render)
  mountGlobalBanner();
  trackPageVisit();
  wireSpiritBalanceSync(); // Pill Linh Thạch trên Header luôn tươi số dư (#89)
}

// ============================================================
// Thanh tìm kiếm Popover Desktop (Search Toggle)
// Nút icon kính lúp tròn trên header mở thanh tìm thả xuống ngay dưới
// header (portal ra body để thoát stacking context của backdrop-blur).
// Bấm icon hoặc phím "/" mở; Enter lọc (onSearch) hoặc chuyển hướng
// index.html?q=...; ESC / click ra ngoài đóng.
// ============================================================
let searchPopoverOpen = false;
let searchPopoverWired = false;
let searchSubmitFn = null;

function ensureSearchPopover() {
  let pop = document.getElementById('header-search-popover');
  if (pop) return pop;
  pop = document.createElement('div');
  pop.id = 'header-search-popover';
  pop.className = 'fixed inset-x-0 top-[3.5rem] z-[60] hidden';
  pop.innerHTML = `
    <div class="mx-auto w-full max-w-2xl px-4">
      <form id="header-search-form" role="search">
        <div class="relative">
          ${ICON_SEARCH}
          <input id="header-search-input" type="search" placeholder="Tìm truyện — nhập tên hoặc từ khóa..."
                 class="w-full rounded-2xl border border-stone-200 bg-white py-3 pl-10 pr-4 text-sm text-stone-800 shadow-2xl transition
                        placeholder:text-stone-400 focus:border-[#b85c48] focus:outline-none focus:ring-2 focus:ring-[#b85c48]/40
                        dark:border-white/10 dark:bg-[#161616] dark:text-stone-100 dark:shadow-[0_12px_40px_rgba(0,0,0,0.55)]" />
        </div>
      </form>
    </div>`;
  document.body.appendChild(pop);
  return pop;
}

function openSearchPopover() {
  if (searchPopoverOpen) return;
  const pop = ensureSearchPopover();
  pop.classList.remove('hidden');
  searchPopoverOpen = true;
  document.getElementById('search-toggle')?.setAttribute('aria-expanded', 'true');
  const input = pop.querySelector('#header-search-input');
  if (input) {
    input.value = '';
    setTimeout(() => input.focus(), 20);
  }
}

function closeSearchPopover() {
  const pop = document.getElementById('header-search-popover');
  if (!pop || pop.classList.contains('hidden') || !searchPopoverOpen) return;
  pop.classList.add('hidden');
  searchPopoverOpen = false;
  document.getElementById('search-toggle')?.setAttribute('aria-expanded', 'false');
}

function wireSearchPopover(onSearch) {
  // Lưu callback submit hiện tại (submit handler bind 1 lần, đọc biến này)
  searchSubmitFn = onSearch;

  // Nút toggle mở/đóng
  document.getElementById('search-toggle')?.addEventListener('click', (e) => {
    e.stopPropagation();
    searchPopoverOpen ? closeSearchPopover() : openSearchPopover();
  });

  // Submit: Enter trong ô — home dùng onSearch, trang khác chuyển hướng ?q=
  const pop = ensureSearchPopover();
  const form = pop.querySelector('#header-search-form');
  if (form && !form.dataset.bound) {
    form.dataset.bound = '1';
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const q = pop.querySelector('#header-search-input').value.trim();
      if (typeof searchSubmitFn === 'function') searchSubmitFn(q);
      else window.location.href = 'index.html' + (q ? `?q=${encodeURIComponent(q)}` : '');
      closeSearchPopover();
    });
  }

  // Wiring toàn cục (chỉ 1 lần): "/" mở, ESC đóng, click ngoài đóng
  if (searchPopoverWired) return;
  searchPopoverWired = true;
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && searchPopoverOpen) {
      closeSearchPopover();
      return;
    }
    if (e.key === '/' && !searchPopoverOpen) {
      const t = e.target;
      const tag = (t && t.tagName ? t.tagName : '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || (t && t.isContentEditable)) return;
      e.preventDefault();
      openSearchPopover();
    }
  });
  document.addEventListener('click', (e) => {
    if (!searchPopoverOpen) return;
    const popEl = document.getElementById('header-search-popover');
    const toggle = document.getElementById('search-toggle');
    if (popEl && !popEl.contains(e.target) && !(toggle && toggle.contains(e.target))) {
      closeSearchPopover();
    }
  });
}

// Popover "Khám phá" Desktop (#134) — click toggle mở/đóng, click ngoài/
// ESC đóng, chọn mục xong tự đóng (kể cả link cùng trang #danh-sach-truyen).
function wireDiscoverDropdown() {
  const toggle = document.getElementById('discover-dropdown-toggle');
  const panel = document.getElementById('discover-dropdown');
  if (!toggle || !panel) return;
  const chevron = document.getElementById('discover-chevron');
  const setOpen = (open) => {
    panel.classList.toggle('hidden', !open);
    toggle.setAttribute('aria-expanded', String(open));
    chevron?.classList.toggle('rotate-180', open);
  };
  toggle.addEventListener('click', (e) => {
    e.stopPropagation();
    setOpen(panel.classList.contains('hidden'));
  });
  panel.addEventListener('click', (e) => {
    if (e.target.closest('a')) setOpen(false);
  });
  document.addEventListener('click', (e) => {
    if (panel.classList.contains('hidden')) return;
    if (panel.contains(e.target) || toggle.contains(e.target)) return;
    setOpen(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !panel.classList.contains('hidden')) setOpen(false);
  });
}
async function renderAuthInto(container) {
  if (!container) return;

  const user = await getCurrentUser();
  if (!user) {
    authCache = { user: null, profile: null, isAdmin: false, canManage: false, name: '', emailMasked: '' };
    authCacheResolved = true;
    container.innerHTML = `
      <a href="login.html" class="rounded-full px-2.5 py-1.5 font-medium text-stone-600 transition hover:text-[#b85c48] dark:text-stone-300">Đăng nhập</a>
      <a href="login.html?tab=register" class="rounded-full bg-[#b85c48] px-4 py-1.5 font-semibold text-white shadow-[0_4px_16px_rgba(184,92,72,0.45)] ring-1 ring-white/20 transition hover:bg-[#a04f3d] hover:shadow-[0_6px_22px_rgba(184,92,72,0.55)]">Đăng ký</a>`;
    renderNotifBell();
    unsubscribeDeviceNotifications();
    updateDeviceNotifButtons();
    refreshSupportFab();
    if (mobileMenuOpen) renderMobileMenu();
    return;
  }

  let profile = null;
  try {
    ({ profile } = await fetchMyProfile(user.id));
  } catch { /* không ảnh hưởng trang chính */ }

  const role = profile?.role ?? 'reader';
  const canManage = role === 'admin' || (role === 'author' && profile?.is_approved === true);
  const identity = formatUserIdentity(profile, user.email || '');
  const name = identity.name;
  const emailMasked = identity.email;
  const isAdmin = role === 'admin';
  const tier = adminTierOf(profile); // 'owner' | 'vice_admin' | null (#85)

  // Lưu cache để drawer mobile dùng + re-render drawer nếu đang mở
  authCache = { user, profile, isAdmin, canManage, name, emailMasked };
  authCacheResolved = true;
  maybeClaimLoginQuest(); // Linh Thạch điểm danh hôm nay (#88) — âm thầm, êm
  const stonesBalance = Number(profile?.spirit_stones) || 0;
  const stonesPill = `<a href="profile.html#spirit-wallet" title="Số dư Linh Thạch — mở Ví Linh Thạch & Cảnh Giới" class="hidden items-center gap-1 rounded-full border border-[#f59e0b]/50 bg-[#f59e0b]/10 px-2.5 py-1 text-xs font-bold text-amber-700 transition hover:bg-[#f59e0b]/20 dark:text-amber-300 sm:inline-flex"><span class="text-[#f59e0b]">${svgIcon('gem', 'h-3.5 w-3.5')}</span><span data-stones-balance="${stonesBalance}">${stonesBalance.toLocaleString('vi-VN')}</span></a>`;

  // Mobile (<768px): chỉ avatar thu gọn; desktop: badge + avatar + tên + đăng xuất
  container.innerHTML = `
    ${isAdmin
      ? (tier === 'owner'
        ? `<a href="admin.html" class="hidden items-center gap-1 rounded-full bg-gradient-to-r from-[#f59e0b] to-[#d97706] px-3 py-1.5 font-extrabold uppercase tracking-wide text-[#251300] shadow-[0_0_14px_rgba(245,158,11,0.5)] ring-1 ring-amber-200/70 transition hover:brightness-105 lg:inline-flex">${svgIcon('crown', 'h-3.5 w-3.5')} OWNER</a>`
        : `<a href="admin.html" class="hidden items-center gap-1 rounded-full border border-sky-400/70 bg-sky-500/15 px-3 py-1.5 font-extrabold uppercase tracking-wide text-sky-700 shadow-[0_0_12px_rgba(56,189,248,0.3)] transition hover:bg-sky-500/25 dark:text-sky-300 lg:inline-flex">${svgIcon('shield', 'h-3.5 w-3.5')} PHÓ ADMIN</a>`)
      : canManage
        ? `<a href="admin.html" class="hidden items-center gap-1 rounded-full bg-[#b85c48] px-3 py-1.5 font-semibold text-white shadow-[0_4px_16px_rgba(184,92,72,0.45)] ring-1 ring-white/20 transition hover:bg-[#a04f3d] lg:inline-flex">${svgIcon('pen', 'h-3.5 w-3.5')} Sáng tác</a>`
        : ''}
    ${stonesPill}
    <a href="profile.html" aria-label="Tài khoản" title="Tài khoản (${emailMasked || name})"
       class="flex items-center rounded-full py-1 pl-0.5 pr-2 transition hover:bg-white/5 dark:hover:bg-white/5">
      ${avatarHtml(profile, user.email || '', { size: 'h-8 w-8', ringGold: isAdmin })}
      <span class="hidden max-w-[120px] truncate text-sm ${glowNameClass(profile, null) || 'font-medium text-stone-700 dark:text-stone-200'} lg:inline">${escapeHtml(name)}</span>
    </a>
    <button type="button" id="logout-btn" title="Đăng xuất" aria-label="Đăng xuất"
      class="hidden h-9 w-9 items-center justify-center rounded-full border border-stone-200 text-stone-500 transition
             hover:border-red-200 hover:bg-red-50 hover:text-red-600
             dark:border-white/10 dark:text-stone-400 dark:hover:border-red-900 dark:hover:bg-red-950 dark:hover:text-red-400 md:inline-flex">
      ${ICON_LOGOUT}
    </button>`;

  container.querySelector('#logout-btn')?.addEventListener('click', async () => {
    await signOut();
    window.location.reload();
  });

  // Cập nhật chuông thông báo + nút nổi hỗ trợ theo trạng thái đăng nhập
  renderNotifBell();
  updateDeviceNotifButtons();
  subscribeDeviceNotifications();
  refreshSupportFab();

  if (mobileMenuOpen) renderMobileMenu();
}

// Nội dung drawer Mobile: thẻ tài khoản + tìm kiếm + thể loại + đăng xuất
export function renderMobileMenu() {
  const body = document.getElementById('mobile-menu-body');
  if (!body) return;
  const { user, profile, isAdmin, canManage, name, emailMasked } = authCache;

  if (!user) {
    body.innerHTML = `
      <div class="flex flex-col gap-2">
        <a href="login.html" class="rounded-lg border border-stone-300 px-4 py-2.5 text-center text-sm font-medium text-stone-700 transition hover:border-[#b85c48] hover:text-[#b85c48] dark:border-white/10 dark:text-stone-300">Đăng nhập</a>
        <a href="login.html?tab=register" class="rounded-lg bg-[#b85c48] px-4 py-2.5 text-center text-sm font-semibold text-white shadow-sm transition hover:bg-[#a04f3d]">Đăng ký</a>
      </div>
      ${searchFormHtml()}
      <nav class="mt-3 flex flex-col gap-0.5">${navItemsHtml()}</nav>
    `;
    bindMobileSearch(body, window._headerOnSearch);
    return;
  }

  body.innerHTML = `
    <div class="flex items-center gap-3 rounded-xl border border-stone-200 bg-stone-50 p-3 dark:border-white/10 dark:bg-white/5">
      ${avatarHtml(profile, user.email || '', { size: 'h-11 w-11', ringGold: isAdmin })}
      <div class="min-w-0 flex-1">
        <p class="flex items-center gap-1.5 truncate font-semibold">
          <span class="min-w-0 truncate ${glowNameClass(profile, null) || 'text-stone-800 dark:text-stone-100'}">${escapeHtml(name)}</span>
          ${isAdmin
            ? adminBadgeHtml(profile)
            : canManage
              ? `<span class="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[#b85c48] px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">${svgIcon('pen', 'h-3 w-3')} SÁNG TÁC</span>`
              : ''}
        </p>
        <p class="truncate text-xs text-stone-400">${escapeHtml(emailMasked || '')}</p>
      </div>
    </div>
    <a href="profile.html#spirit-wallet" class="mt-3 flex items-center gap-2 rounded-lg border border-[#f59e0b]/50 bg-[#f59e0b]/10 px-4 py-2.5 text-sm font-semibold text-amber-600 transition hover:bg-[#f59e0b]/20 dark:text-amber-300">
      <span class="text-[#f59e0b]">${svgIcon('gem', 'h-4 w-4')}</span>
      <span data-stones-balance="${Number(profile?.spirit_stones) || 0}">${(Number(profile?.spirit_stones) || 0).toLocaleString('vi-VN')}</span> Linh Thạch
      <span class="ml-auto text-xs font-normal opacity-70">Xem ví</span>
    </a>
    ${isAdmin || canManage
      ? `<a href="admin.html" class="mt-3 block rounded-lg bg-[#b85c48] px-4 py-2.5 text-center text-sm font-semibold text-white shadow-sm transition hover:bg-[#a04f3d]">${svgIcon('pen', 'h-4 w-4')} Vào trang quản lý</a>`
      : ''}
    <button type="button" id="mobile-notif-bell" aria-label="Thông báo" title="Thông báo"
            class="mt-3 inline-flex w-full items-center gap-2 rounded-lg border border-stone-300 px-4 py-2.5 text-sm font-medium text-stone-700 transition hover:border-[#b85c48] hover:text-[#b85c48] dark:border-white/10 dark:text-stone-300">
      ${svgIcon('bell', 'h-4 w-4')} Thông báo
      ${notifUnread > 0 ? `<span class="ml-auto inline-flex min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold leading-4 text-white">${notifUnread > 99 ? '99+' : notifUnread}</span>` : ''}
    </button>
    ${searchFormHtml()}
    <nav class="mt-3 flex flex-col gap-0.5">${navItemsHtml()}</nav>
    <button type="button" id="mobile-logout-btn" class="mt-3 w-full rounded-lg border border-stone-200 px-4 py-2.5 text-sm font-medium text-red-600 transition hover:bg-red-50 dark:border-white/10 dark:hover:bg-red-950">${svgIcon('logout', 'h-4 w-4')} Đăng xuất</button>
  `;
  document.getElementById('mobile-notif-bell')?.addEventListener('click', () => {
    closeMobileMenu();
    openNotifPopover();
  });

  document.getElementById('mobile-logout-btn')?.addEventListener('click', async () => {
    await signOut();
    window.location.reload();
  });
  bindMobileSearch(body, window._headerOnSearch);
}

// Tìm kiếm trong drawer mobile (cùng logic submit như desktop)
function searchFormHtml() {
  return `
    <form id="mobile-search-form" class="mt-3" role="search">
      <div class="relative">
        ${ICON_SEARCH}
        <input id="mobile-search-input" type="search" placeholder="Tìm truyện..."
               class="w-full rounded-full border border-stone-300 bg-white py-2 pl-9 pr-10 text-sm text-stone-800 transition placeholder:text-stone-400 focus:border-[#b85c48] focus:outline-none focus:ring-2 focus:ring-[#b85c48]/40 dark:border-white/10 dark:bg-white/5 dark:text-stone-100" />
        <button type="submit" aria-label="Tìm truyện" title="Tìm truyện"
                class="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-full text-stone-400 transition hover:bg-stone-100 hover:text-[#b85c48] dark:hover:bg-white/10">${ICON_SEARCH}</button>
      </div>
    </form>`;
}

function bindMobileSearch(scope, onSearch) {
  const form = scope.querySelector('#mobile-search-form');
  if (!form) return;
  // Enter trong ô nhập + bấm nút icon kính lúp (submit) đều触发 form submit
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = scope.querySelector('#mobile-search-input').value.trim();
    // Đóng Mobile Menu Drawer ngay lập tức
    closeMobileMenu();
    if (typeof onSearch === 'function') {
      // Trang chủ: callback thực thi lọc + cuộn xuống kết quả
      onSearch(q);
    } else {
      // Trang khác: chuyển hướng về trang chủ với từ khóa ?q=
      window.location.href = 'index.html' + (q ? `?q=${encodeURIComponent(q)}` : '');
    }
  });
}

// Render Mobile Menu Drawer ra document.body (portal) để thoát stacking
// context của header (backdrop-blur). Backdrop z-40 nằm dưới, panel z-50
// nổi trên cùng với nền đặc sắc nét — không bao giờ bị mờ hay bị Mini-Player
// đè lên. Chạm backdrop/close/ESC để đóng.
function ensureMobileMenuPortal() {
  if (document.getElementById('mobile-menu')) return;

  const host = document.createElement('div');
  host.innerHTML = `
    <div id="mobile-menu-backdrop" class="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm md:hidden transition-opacity duration-200 opacity-0 pointer-events-none"></div>
    <div id="mobile-menu" class="fixed inset-x-0 top-[3.5rem] z-50 flex max-h-[calc(100dvh-3.5rem)] flex-col md:hidden transition-all duration-200 ease-out opacity-0 -translate-y-2 pointer-events-none">
      <div class="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col px-4 pb-4 pt-2">
        <div id="mobile-menu-content" class="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-2xl dark:border-white/10 dark:bg-[#161616]">
          <div class="flex shrink-0 items-center justify-between border-b border-stone-200 px-4 py-2.5 dark:border-white/10">
            <span class="text-sm font-semibold text-stone-700 dark:text-stone-200">Menu</span>
            <button type="button" id="mobile-menu-close" aria-label="Đóng menu"
                    class="flex h-8 w-8 items-center justify-center rounded-full text-stone-500 transition hover:bg-stone-100 hover:text-[#b85c48] dark:hover:bg-white/5">${ICON_CLOSE}</button>
          </div>
          <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-10 pt-4">
            <div id="mobile-menu-body">Đang tải...</div>
          </div>
        </div>
      </div>
    </div>`;
  document.body.appendChild(host);
}

// Điều khiển mở/đóng drawer Mobile (Hamburger)
export function bindMobileMenu(opts) {
  const toggle = document.getElementById('menu-toggle');
  const close = document.getElementById('mobile-menu-close');
  const backdrop = document.getElementById('mobile-menu-backdrop');
  const menu = document.getElementById('mobile-menu');
  if (!toggle || !menu) return;

  window._headerOnSearch = opts?.onSearch;

  const open = () => {
    mobileMenuOpen = true;
    // Khóa cuộn trang nền (#94) — vùng danh sách bên trong drawer vẫn cuộn
    // tự do nhờ overflow-y-auto + overscroll-contain ở portal.
    menuBodyOverflowBefore = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    menu.classList.remove('opacity-0', '-translate-y-2', 'pointer-events-none');
    menu.classList.add('opacity-100', 'translate-y-0');
    backdrop.classList.remove('opacity-0', 'pointer-events-none');
    backdrop.classList.add('opacity-100');
    toggle.setAttribute('aria-expanded', 'true');
    renderMobileMenu();
  };
  toggle.addEventListener('click', () => { mobileMenuOpen ? closeMobileMenu() : open(); });
  close?.addEventListener('click', closeMobileMenu);
  backdrop?.addEventListener('click', closeMobileMenu);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && mobileMenuOpen) closeMobileMenu(); });
}

// Đóng Mobile Menu Drawer (dùng khi tìm kiếm từ menu, submit form...)
export function closeMobileMenu() {
  if (!mobileMenuOpen) return;
  mobileMenuOpen = false;
  document.documentElement.style.overflow = menuBodyOverflowBefore;
  const menu = document.getElementById('mobile-menu');
  const backdrop = document.getElementById('mobile-menu-backdrop');
  const toggle = document.getElementById('menu-toggle');
  menu?.classList.remove('opacity-100', 'translate-y-0');
  menu?.classList.add('opacity-0', '-translate-y-2', 'pointer-events-none');
  backdrop?.classList.remove('opacity-100');
  backdrop?.classList.add('opacity-0', 'pointer-events-none');
  toggle?.setAttribute('aria-expanded', 'false');
}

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
