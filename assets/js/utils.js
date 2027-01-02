// ============================================================
// assets/js/utils.js
// Tiện ích dùng chung cho mọi trang.
// ============================================================

// Chống XSS: luôn escape dữ liệu do user nhập trước khi gắn vào HTML.
export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

// ============================================================
// DANH TÍNH USER — che email + định dạng hiển thị chuẩn mực
// ============================================================

// Che giấu email bảo mật: 'nguyenthanhtai@gmail.com' -> 'ngu***@gmail.com'
// Phần trước @ giữ 3 ký tự đầu + '***'; quá ngắn (≤3 ký tự) thì che toàn bộ.
export function maskEmail(email) {
  const raw = String(email || '').trim();
  const at = raw.indexOf('@');
  if (at <= 0) return raw ? '****' : '';
  const local = raw.slice(0, at);
  const domain = raw.slice(at); // từ '@' về sau (kể cả @)
  const shown = local.length > 3 ? local.slice(0, 3) + '***' : '***';
  return shown + domain;
}

// Hiển thị danh tính người dùng: ưu tiên display_name; nếu chưa đặt tên
// thì dùng email đã che (không bao giờ lộ nguyên địa chỉ email thật ra DOM).
// Trả { name, email } — name là tên hiển thị, email là email đã che (cho tooltip/aria).
export function formatUserIdentity(profile, fallbackEmail = '') {
  const displayName = String(profile?.display_name || '').trim();
  const masked = maskEmail(fallbackEmail || profile?.email || '');
  if (displayName) return { name: displayName, email: masked };
  return { name: masked || 'Thành viên', email: masked };
}

// Avatar tròn: ảnh thật nếu có avatar_url, ngược lại chữ cái đầu trên nền
// gradient ấm (#b85c48 -> #f59e0b). Thứ tự ưu tiên khung viền (#113): khung
// Tàng Bảo Các đang trang bị trước hết, tháo ra mới rơi về viền đặc quyền
// theo cấp quản trị (#85) — OWNER khung vàng đế vương 2 lớp, PHÓ ADMIN
// khung bạc-trời, tác giả Top 1-3 theo opts.topRank. ringGold cũ giữ
// làm fallback khi profile không đủ role. Toàn bộ đầu ra đã escape an toàn.
// Lớp phủ họa tiết SVG cho khung avatar Tàng Bảo Các (#100, thiết kế lại
// chi tiết tràn viền #101): SVG đặt trong wrapper `relative` của avatarHtml,
// pointer-events-none nên không cản tương tác. Lớp phủ mở rộng ra ngoài vành
// avatar qua .tvc-frame-overlay (inset -10% -> vòng tròn avatar chuẩn là tâm
// (50,50) bán kính r=42 trong viewBox 100x100, đúng ở mọi cỡ avatar từ w-8
// bình luận tới w-20 hồ sơ); họa tiết vươn từ r=42 ra tới ~r=60 tràn viền
// nghệ thuật mà không che mặt ở giữa; svg overflow visible nên chi tiết
// ngoài viewBox vẫn hiển thị. Góc độ đo theo chiều kim đồng hồ kiểu SVG:
// 0° = 3h, 90° = 6h (đáy), 180° = 9h, -90° = 12h (đỉnh).
function frameOverlayHtml(frameId) {
  const P = (deg, r) => {
    const a = (deg * Math.PI) / 180;
    return [Number((50 + r * Math.cos(a)).toFixed(1)), Number((50 + r * Math.sin(a)).toFixed(1))];
  };
  const star = (cx, cy, r, fill, cls = '') =>
    `<path d="M${cx} ${cy - r}l${(r * 0.22).toFixed(1)} ${(r * 0.78).toFixed(1)}l${(r * 0.78).toFixed(1)} ${(r * 0.22).toFixed(1)}l${(-r * 0.78).toFixed(1)} ${(r * 0.22).toFixed(1)}l${(-r * 0.22).toFixed(1)} ${(r * 0.78).toFixed(1)}l${(-r * 0.22).toFixed(1)} ${(-r * 0.78).toFixed(1)}l${(-r * 0.78).toFixed(1)} ${(-r * 0.22).toFixed(1)}l${(r * 0.78).toFixed(1)} ${(-r * 0.22).toFixed(1)}z" fill="${fill}" class="${cls}"/>`;
  const dot = (deg, r, rad, fill, cls = '', op = '') => {
    const [x, y] = P(deg, r);
    return `<circle cx="${x}" cy="${y}" r="${rad}" fill="${fill}"${cls ? ` class="${cls}"` : ''}${op ? ` opacity="${op}"` : ''}/>`;
  };
  const spark = (deg, r, size, fill, cls = '') => {
    const [x, y] = P(deg, r);
    return star(x, y, size, fill, cls);
  };
  // Chiếc lá ngọc vẽ hướng lên (-y), xoay chĩa ra ngoài tại góc deg
  // (tilt: nghiêng thêm theo vòng nguyệt quế ôm vành).
  const leaf = (deg, r, len, wid, fill, tilt = 0) => {
    const [x, y] = P(deg, r);
    return `<g transform="translate(${x} ${y}) rotate(${deg + 90 + tilt})">`
      + `<path d="M0 0Q${wid} ${(-len * 0.45).toFixed(1)} 0 ${-len}Q${-wid} ${(-len * 0.45).toFixed(1)} 0 0Z" fill="${fill}"/>`
      + `<path d="M0 -1.5L0 ${-len + 2}" stroke="#064e3b" stroke-width="0.7" opacity=".45"/></g>`;
  };
  // Vân mây xoắn cổ phong tại góc deg, bán kính r.
  const cloudCurl = (deg, r, tilt = 0) => {
    const [x, y] = P(deg, r);
    return `<g transform="translate(${x} ${y}) rotate(${deg + 90 + tilt})"><path d="M0 0a5 5 0 1 1 5 5 3 3 0 1 0-3-3 1.6 1.6 0 1 1 1.6 1.6" fill="none" stroke="#34d399" stroke-width="1.3" stroke-linecap="round"/></g>`;
  };
  // Tinh thể băng đa cạnh chĩa ra ngoài tại góc deg (fan: xòe độ).
  const crystal = (deg, r0, len, wid, fill, fan = 0) => {
    const [x, y] = P(deg, r0);
    const w2 = wid / 2;
    return `<g transform="translate(${x} ${y}) rotate(${deg + 90 + fan})">`
      + `<path d="M${-w2} 1.5L${(-w2 * 0.55).toFixed(1)} ${(-len * 0.55).toFixed(1)}L0 ${-len}L${(w2 * 0.55).toFixed(1)} ${(-len * 0.55).toFixed(1)}L${w2} 1.5L${(w2 * 0.4).toFixed(1)} 3.4L${(-w2 * 0.4).toFixed(1)} 3.4Z" fill="${fill}" stroke="#e0f2fe" stroke-width="0.7" stroke-opacity=".85"/>`
      + `<path d="M0 ${-len + 1.6}L0 -1" stroke="#f0f9ff" stroke-width="0.8" opacity=".65"/></g>`;
  };
  // Mảnh băng tinh hình thoi tại góc deg, bán kính r.
  const iceDiamond = (deg, r, s, fill, cls = '') => {
    const [x, y] = P(deg, r);
    return `<polygon points="${x},${(y - s).toFixed(1)} ${(x + s * 0.55).toFixed(1)},${y} ${x},${(y + s).toFixed(1)} ${((Number(x)) - s * 0.55).toFixed(1)},${y}" fill="${fill}"${cls ? ` class="${cls}"` : ''}/>`;
  };
  // Ngọn lửa chu sa 3 lớp (ngoài #b85c48, giữa #ef4444, lõi #f59e0b)
  // bốc ra ngoài tại góc deg.
  const flame = (deg, r0, len, wid, fan = 0) => {
    const [x, y] = P(deg, r0);
    const layer = (s) => `M0 0C${(wid * s).toFixed(1)} ${(-len * 0.32 * s).toFixed(1)} ${(wid * 0.72 * s).toFixed(1)} ${(-len * 0.72 * s).toFixed(1)} 0 ${(-len * s).toFixed(1)}C${(-wid * 0.85 * s).toFixed(1)} ${(-len * 0.66 * s).toFixed(1)} ${(-wid * s).toFixed(1)} ${(-len * 0.34 * s).toFixed(1)} 0 0Z`;
    return `<g transform="translate(${x} ${y}) rotate(${deg + 90 + fan})">`
      + `<path d="${layer(1)}" fill="#b85c48"/>`
      + `<path d="${layer(0.66)}" transform="translate(0 1.2)" fill="#ef4444"/>`
      + `<path d="${layer(0.38)}" transform="translate(0 2)" fill="#f59e0b"/></g>`;
  };

  const [cox1, coy1] = P(-95, 55);
  const [cox2, coy2] = P(-8, 55);
  const [cix1, ciy1] = P(-95, 48);

  // Dải bụi ngân hà (#104): chấm sao kép dọc cung xoắn ôm vành ngoài.
  let tinhtuDust = '';
  for (let i = 0, a = 205; a >= -80; a -= 8, i++) {
    const r = 52 + 2.2 * Math.sin(((a * Math.PI) / 180) * 2);
    tinhtuDust += dot(a, r, 1.1, i % 3 === 0 ? '#fde68a' : '#c4b5fd', i % 5 === 0 ? 'tvc-star-twinkle' : '', '.75');
    tinhtuDust += dot(a - 4, r + 2.6, 0.8, '#93c5fd', '', '.6');
  }

  const motifs = {
    // Ngọc Bích Lưu Ly (#101): vòng kép phát sáng + vành lá ngọc & vân mây
    // cổ phong ôm trọn nửa dưới (7h qua 6h tới 5h), đáy đính viên ngọc bích
    // giọt nước đa diện có phản quang trắng.
    frame_ngoc_bich:
      `<circle cx="50" cy="50" r="44.5" fill="none" stroke="#10b981" stroke-width="1.4" opacity=".85"/>`
      + `<circle cx="50" cy="50" r="47.5" fill="none" stroke="#34d399" stroke-width="1" stroke-dasharray="0.1 4.5" stroke-linecap="round" opacity=".55"/>`
      + [152, 134, 116].map((a) => leaf(a, 46, 10, 3.4, '#10b981', -18)).join('')
      + [28, 46, 64].map((a) => leaf(a, 46, 10, 3.4, '#34d399', 18)).join('')
      + [143, 107].map((a) => leaf(a, 47.5, 6.5, 2.4, '#6ee7b7', -8)).join('')
      + [37, 73].map((a) => leaf(a, 47.5, 6.5, 2.4, '#6ee7b7', 8)).join('')
      + cloudCurl(168, 45, 10) + cloudCurl(12, 45, -10)
      + `<polygon points="50,87.5 43.5,94.5 50,103.5 56.5,94.5" fill="#10b981" stroke="#a7f3d0" stroke-width="0.8" stroke-opacity=".9"/>`
      + `<polygon points="50,90.5 54.8,94.5 50,100 45.2,94.5" fill="#34d399" opacity=".85"/>`
      + `<polygon points="48.2,90.8 50,88.6 51.4,91 49.4,92.6" fill="#ffffff" opacity=".85"/>`
      + `<circle cx="40.5" cy="96.5" r="1.3" fill="#6ee7b7"/><circle cx="59.5" cy="96.5" r="1.3" fill="#6ee7b7"/>`
      + spark(215, 50, 2.4, '#6ee7b7', 'tvc-star-twinkle') + spark(-35, 50, 2.4, '#6ee7b7', 'tvc-star-twinkle tvc-star-twinkle-d1'),
    // Lam Bảo Huyền Băng (#101): 4 cụm tinh thể băng đa cạnh chĩa ra 4
    // hướng chính + mảnh băng tinh, sao tuyết lấp lánh quanh viền.
    frame_lam_bao:
      `<circle cx="50" cy="50" r="45.5" fill="none" stroke="#7dd3fc" stroke-width="1" stroke-dasharray="0.1 5" stroke-linecap="round" opacity=".4"/>`
      + crystal(-90, 43, 17, 6, '#38bdf8') + crystal(-90, 44, 11, 4.4, '#e0f2fe', -26) + crystal(-90, 44, 11, 4.4, '#818cf8', 26)
      + crystal(90, 43, 17, 6, '#38bdf8') + crystal(90, 44, 11, 4.4, '#818cf8', -26) + crystal(90, 44, 11, 4.4, '#e0f2fe', 26)
      + crystal(180, 43, 17, 6, '#38bdf8') + crystal(180, 44, 11, 4.4, '#7dd3fc', -26) + crystal(180, 44, 11, 4.4, '#818cf8', 26)
      + crystal(0, 43, 17, 6, '#38bdf8') + crystal(0, 44, 11, 4.4, '#818cf8', -26) + crystal(0, 44, 11, 4.4, '#7dd3fc', 26)
      + iceDiamond(45, 50, 3, '#bae6fd') + iceDiamond(135, 52, 2.4, '#7dd3fc', 'tvc-star-twinkle')
      + iceDiamond(225, 50, 3, '#818cf8') + iceDiamond(315, 52, 2.4, '#e0f2fe', 'tvc-star-twinkle tvc-star-twinkle-d1')
      + spark(22, 51, 2.6, '#bae6fd', 'tvc-star-twinkle') + spark(158, 51, 2.4, '#e0f2fe', 'tvc-star-twinkle tvc-star-twinkle-d2')
      + spark(202, 51, 2.6, '#7dd3fc', 'tvc-star-twinkle tvc-star-twinkle-d1') + spark(338, 51, 2.4, '#bae6fd', 'tvc-star-twinkle')
      + dot(68, 54, 1.1, '#ffffff', '', '.8') + dot(112, 54, 1.1, '#ffffff', '', '.8')
      + dot(-68, 54, 1.1, '#ffffff', '', '.8') + dot(-112, 54, 1.1, '#ffffff', '', '.8'),
    // Huyết Nguyệt Chu Sa (#101): trăng huyết lưỡi liềm lớn ôm cong viền
    // trên bên phải + dải lửa chu sa uốn lượn hai bên dưới + tàn lửa bay.
    frame_huyet_nguyet:
      `<circle cx="50" cy="50" r="44.5" fill="none" stroke="#b85c48" stroke-width="1" opacity=".35"/>`
      + `<path d="M${cox1} ${coy1}A55 55 0 0 1 ${cox2} ${coy2}A48 48 0 0 0 ${cix1} ${ciy1}Z" fill="#b85c48" stroke="#f59e0b" stroke-width="0.9" stroke-opacity=".85"/>`
      + dot(-70, 51.5, 1.5, '#7f1d1d', '', '.55') + dot(-35, 51.5, 1.1, '#7f1d1d', '', '.55')
      + spark(-128, 52, 2.6, '#fcd34d', 'tvc-star-twinkle tvc-star-twinkle-d1')
      + dot(180, 52, 1.3, '#fcd34d', 'tvc-star-twinkle')
      + [126, 142, 158].map((a, i) => flame(a, 44, [12, 16.5, 11][i], 4.6, [-14, 0, 14][i])).join('')
      + [22, 38, 54].map((a, i) => flame(a, 44, [11, 16.5, 12][i], 4.6, [14, 0, -14][i])).join('')
      + dot(118, 52, 1.3, '#fb923c', 'tvc-star-twinkle') + dot(152, 54, 1, '#f59e0b')
      + dot(62, 52, 1.3, '#f59e0b', 'tvc-star-twinkle tvc-star-twinkle-d1') + dot(28, 54, 1, '#fb923c', 'tvc-star-twinkle tvc-star-twinkle-d2'),
    // Tinh Tú Ngân Hà (#104): vành sao lớn nhỏ twinkle + dải bụi ngân hà
    // xoắn ôm vành ngoài (lớp phủ tràn -12% qua .tvc-frame-overlay-wide).
    frame_tinh_tu:
      tinhtuDust
      + spark(-140, 55, 6.5, '#fde68a', 'tvc-star-twinkle')
      + spark(-38, 57, 5, '#c4b5fd', 'tvc-star-twinkle tvc-star-twinkle-d1')
      + spark(140, 55, 5.5, '#93c5fd', 'tvc-star-twinkle tvc-star-twinkle-d1')
      + spark(42, 57, 6.5, '#fcd34d', 'tvc-star-twinkle tvc-star-twinkle-d2')
      + spark(-90, 56, 3.4, '#ffffff', 'tvc-star-twinkle tvc-star-twinkle-d2')
      + spark(90, 56, 3, '#fde68a', 'tvc-star-twinkle')
      + spark(180, 55, 3.2, '#c4b5fd', 'tvc-star-twinkle tvc-star-twinkle-d2')
      + spark(0, 56, 2.8, '#ffffff', 'tvc-star-twinkle tvc-star-twinkle-d1')
      + dot(-105, 50, 1.4, '#ffffff', 'tvc-star-twinkle') + dot(105, 51, 1.3, '#fde68a', 'tvc-star-twinkle tvc-star-twinkle-d1')
      + dot(180, 52, 1.3, '#c4b5fd') + dot(0, 52, 1.3, '#ffffff', 'tvc-star-twinkle tvc-star-twinkle-d2'),
  };
  const body = motifs[frameId];
  if (!body) return '';
  const wideCls = frameId === 'frame_tinh_tu' ? ' tvc-frame-overlay-wide' : '';
  return `<span class="tvc-frame-overlay${wideCls} pointer-events-none absolute" aria-hidden="true"><svg class="h-full w-full" viewBox="0 0 100 100" fill="none" aria-hidden="true">${body}</svg></span>`;
}

// Khung shop đang trang bị thật sự áp dụng — dùng để vẽ lớp phủ SVG (#100).
// Theo #113, khung Tàng Bảo Các đang trang bị THẮNG viền đặc quyền
// OWNER/PHÓ ADMIN/Top tác giả (chỉ khi đã tháo equipped_frame, avatar mới
// rơi về khung đặc quyền mặc định ở avatarFrameClass).
function equippedShopFrameItem(profile) {
  const item = spiritItemOf(profile?.equipped_frame);
  return item?.slot === 'frame' ? item : null;
}

export function avatarHtml(profile, fallbackEmail = '', opts = {}) {
  const size = opts.size || 'h-8 w-8';
  const ringGold = opts.ringGold === true;
  const url = String(profile?.avatar_url || '').trim();
  const { name } = formatUserIdentity(profile, fallbackEmail);
  const initial = escapeHtml((String(profile?.display_name || fallbackEmail || '?').trim().charAt(0) || '?').toUpperCase());
  const frameCls = avatarFrameClass(profile, opts.topRank);
  const ringCls = frameCls
    ? ` ${frameCls}`
    : (ringGold
      ? ' ring-2 ring-amber-400 shadow-[0_0_14px_rgba(245,158,11,0.35)]'
      : (opts.ring ? ' ring-1 ring-white/15' : ''));
  const shopFrame = equippedShopFrameItem(profile);
  // Chữ cái đầu luôn nằm sau ảnh (#111): ảnh lỗi/tải chậm tự gỡ để lộ
  // fallback, không bao giờ hiện icon ảnh vỡ.
  const initialSpan = `<span class="absolute inset-0 flex items-center justify-center rounded-full bg-gradient-to-br from-[#b85c48] to-[#f59e0b] font-semibold text-white">${initial}</span>`;
  const inner = initialSpan + (url
    ? `<img src="${escapeHtml(url)}" alt="${escapeHtml(name)}" loading="lazy" decoding="async" onerror="this.remove()" class="absolute inset-0 h-full w-full rounded-full object-cover" />`
    : '');
  return `<span class="relative inline-flex ${size} shrink-0 rounded-full${ringCls}">${inner}${shopFrame ? frameOverlayHtml(shopFrame.id) : ''}</span>`;
}

// ============================================================
// DANH HIỆU ĐẶC BIỆT (#85) — OWNER / PHÓ ADMIN + Tác giả Top 1-3
// ============================================================
// Phân cấp quản trị dựa trên profiles.role + profiles.admin_tier:
// role vẫn là 'admin' cho cả hai (tương thích RLS), admin_tier = 'owner'
// mới là OWNER; mọi admin còn lại là PHÓ ADMIN. DB chưa chạy SQL
// sql/admin_owner_tier.sql thì admin_tier vắng mặt -> tất cả là PHÓ ADMIN.
// Tác giả Top 1-3 tính theo TỔNG lượt xem truyện của tác giả
// (fetchTopAuthorRanks trong api.js) — các trang truyền rank qua opts.

export function adminTierOf(profile) {
  if (!profile || profile.role !== 'admin') return null;
  return profile.admin_tier === 'owner' ? 'owner' : 'vice_admin';
}

const TOP_AUTHOR_STYLES = {
  1: {
    frame: 'ring-2 ring-amber-400/85 shadow-[0_0_15px_rgba(245,158,11,0.30)]',
    card: 'border-amber-400/85 shadow-[0_0_15px_rgba(245,158,11,0.30)]',
    badge: 'bg-[#f59e0b] text-[#251300] shadow-[0_0_10px_rgba(245,158,11,0.45)] ring-1 ring-amber-200/80',
    name: 'bg-gradient-to-r from-[#fde047] via-[#f59e0b] to-[#d97706] bg-clip-text text-transparent drop-shadow-[0_0_6px_rgba(245,158,11,0.40)]',
  },
  2: {
    frame: 'ring-2 ring-slate-300/80 shadow-[0_0_12px_rgba(148,163,184,0.24)]',
    card: 'border-slate-300/80 shadow-[0_0_12px_rgba(148,163,184,0.24)]',
    badge: 'bg-[#94a3b8] text-white shadow-[0_0_10px_rgba(148,163,184,0.35)] ring-1 ring-slate-200/80',
    name: 'bg-gradient-to-r from-[#e2e8f0] via-[#94a3b8] to-[#cbd5e1] bg-clip-text text-transparent drop-shadow-[0_0_6px_rgba(148,163,184,0.45)]',
  },
  3: {
    frame: 'ring-2 ring-[#b85c48]/85 shadow-[0_0_12px_rgba(184,92,72,0.26)]',
    card: 'border-[#b85c48]/85 shadow-[0_0_12px_rgba(184,92,72,0.26)]',
    badge: 'bg-[#b85c48] text-white shadow-[0_0_10px_rgba(184,92,72,0.35)] ring-1 ring-[#d1745f]/70',
    name: 'bg-gradient-to-r from-[#e8a08a] via-[#b85c48] to-[#d97706] bg-clip-text text-transparent drop-shadow-[0_0_6px_rgba(184,92,72,0.45)]',
  },
};

export function topAuthorStyle(rank) {
  return TOP_AUTHOR_STYLES[Number(rank)] || null;
}

// Huy hiệu quản trị: OWNER kèm vương miện (vàng đế vương pha chu sa),
// PHÓ ADMIN kèm khiên (bạc trời/indigo). opts.size = 'sm' cho chỗ chật.
export function adminBadgeHtml(profile, opts = {}) {
  const tier = adminTierOf(profile);
  if (!tier) return '';
  const small = opts.size === 'sm';
  const pad = small ? 'px-1.5 py-0.5 text-[10px] sm:text-[11px] whitespace-nowrap' : 'px-2 py-0.5 text-[11px] whitespace-nowrap';
  const iconCls = small ? 'h-2.5 w-2.5' : 'h-3 w-3';
  if (tier === 'owner') {
    return `<span class="inline-flex shrink-0 items-center gap-1 rounded-full bg-gradient-to-r from-[#f59e0b] to-[#d97706] ${pad} font-extrabold uppercase tracking-wide text-[#251300] shadow-[0_0_12px_rgba(245,158,11,0.45)] ring-1 ring-amber-200/80">${svgIcon('crown', iconCls)} OWNER</span>`;
  }
  return `<span class="inline-flex shrink-0 items-center gap-1 rounded-full bg-sky-500/15 ${pad} font-extrabold uppercase tracking-wide text-sky-700 shadow-[0_0_10px_rgba(56,189,248,0.28)] ring-1 ring-sky-400/70 dark:bg-sky-400/10 dark:text-sky-300">${svgIcon('shield', iconCls)} PHÓ ADMIN</span>`;
}

// Huy hiệu nhỏ "Top 1/2/3" cạnh tên tác giả hạng cao nhất (#85).
export function topAuthorBadgeHtml(rank, opts = {}) {
  const style = topAuthorStyle(rank);
  if (!style) return '';
  const small = opts.size === 'sm';
  const pad = small ? 'px-1.5 py-0.5 text-[10px] sm:text-[11px] whitespace-nowrap' : 'px-2 py-0.5 text-[11px] whitespace-nowrap';
  const iconCls = small ? 'h-2.5 w-2.5' : 'h-3 w-3';
  return `<span class="inline-flex shrink-0 items-center gap-1 rounded-full ${style.badge} ${pad} font-extrabold uppercase tracking-wide">${svgIcon('crown', iconCls)} Top ${Number(rank)}</span>`;
}

// Cả hai danh hiệu cạnh nhau: người vừa là quản trị vừa là tác giả Top vẫn
// hiện trọn vẹn OWNER/PHÓ ADMIN lẫn Top 1-3 hài hòa (#85 mục 4).
export function identityBadgesHtml(profile, topRank, opts = {}) {
  const level = opts?.level ? levelBadgeHtml(profile, { size: 'sm' }) : '';
  const title = equippedTitleBadgeHtml(profile, { size: 'sm' });
  return `${adminBadgeHtml(profile, { size: 'sm' })}${topAuthorBadgeHtml(topRank, { size: 'sm' })}${level}${title}`;
}

// ============================================================
// LINH THẠCH & CẢNH GIỚI (#88) — helpers dùng chung toàn site.
// Cảnh giới tính từ profiles.total_exp; Linh Thạch (spirit_stones) do DB
// quản lý qua RPC claim_spirit_quest / gift_spirit_stones ở api.js.
// ============================================================

export const READER_LEVELS = [
  { min: 0, label: 'Luyện Khí', chip: 'border-stone-300 bg-stone-100 text-stone-600 dark:border-white/15 dark:bg-white/5 dark:text-stone-300' },
  { min: 100, label: 'Trúc Cơ', chip: 'border-sky-300 bg-sky-50 text-sky-600 dark:border-sky-400/40 dark:bg-sky-950/40 dark:text-sky-300' },
  { min: 300, label: 'Kim Đan', chip: 'border-amber-300 bg-amber-50 text-amber-600 dark:border-amber-400/40 dark:bg-amber-900/40 dark:text-amber-300' },
  { min: 700, label: 'Nguyên Anh', chip: 'border-violet-300 bg-violet-50 text-violet-600 dark:border-violet-400/40 dark:bg-violet-950/40 dark:text-violet-300' },
  { min: 1500, label: 'Hóa Thần', chip: 'border-[#b85c48]/50 bg-[#b85c48]/10 text-[#b85c48] dark:border-[#b85c48]/40 dark:text-[#e08a73]' },
  { min: 3000, label: 'Đại Thừa', chip: 'border-amber-400 bg-gradient-to-r from-[#f59e0b] to-[#d97706] text-white shadow-[0_0_10px_rgba(245,158,11,0.4)]' },
];

// Phân giải cảnh giới hiện tại từ tổng EXP. Trả kèm mốc kế tiếp + tiến độ
// % chặng hiện tại (100% khi đã Đại Thừa) để thanh tiến độ dùng chung.
export function readerLevelOf(totalExp) {
  const exp = Math.max(0, Number(totalExp) || 0);
  let index = 0;
  READER_LEVELS.forEach((lv, i) => { if (exp >= lv.min) index = i; });
  const cur = READER_LEVELS[index];
  const next = READER_LEVELS[index + 1] || null;
  const progress = next
    ? Math.min(100, Math.max(0, Math.round(((exp - cur.min) / (next.min - cur.min)) * 100)))
    : 100;
  return { index, exp, label: cur.label, chip: cur.chip, min: cur.min, next, progress };
}

// Huy hiệu cảnh giới cạnh tên người dùng (Trang cá nhân + bình luận).
// Chỉ hiện khi hồ sơ có cột total_exp (tránh hiện sai với bản select cũ
// chưa lấy cột này); hài hòa khi đứng cùng OWNER/PHÓ ADMIN/Top (#85).
export function levelBadgeHtml(profile, { size = 'md' } = {}) {
  if (!profile || !('total_exp' in profile)) return '';
  const lv = readerLevelOf(profile.total_exp);
  const pad = size === 'sm' ? 'px-1.5 py-0.5 text-[10px] sm:text-[11px] whitespace-nowrap' : 'px-2 py-0.5 text-[11px] whitespace-nowrap';
  const iconCls = size === 'sm' ? 'h-2.5 w-2.5' : 'h-3 w-3';
  return `<span class="inline-flex shrink-0 items-center gap-1 rounded-full border ${lv.chip} ${pad} font-bold uppercase tracking-wide" title="Cảnh giới: ${lv.label}">${svgIcon('gem', iconCls)} ${lv.label}</span>`;
}

// ============================================================
// TÀNG BẢO CÁC (#90) — danh mục vật phẩm đổi bằng Linh Thạch.
// Danh hiệu (slot 'title') hiện cạnh tên; khung viền (slot 'frame') áp
// vào avatar theo ưu tiên #113 (thắng viền đặc quyền khi đang trang bị).
// Sở hữu/trang bị lưu ở
// profiles.unlocked_items / equipped_title / equipped_frame (RPC ở api.js).
// ============================================================

export const SPIRIT_ITEMS = {
  title_thu_sinh: {
    id: 'title_thu_sinh', slot: 'title', name: 'Thư Sinh Bạch Y', cost: 50,
    chip: 'border-stone-300 bg-stone-100 text-stone-600 dark:border-white/15 dark:bg-white/5 dark:text-stone-300',
  },
  title_doc_gia: {
    id: 'title_doc_gia', slot: 'title', name: 'Độc Giả Tâm Huyết', cost: 100,
    chip: 'border-[#b85c48]/60 bg-[#b85c48]/10 text-[#b85c48] dark:border-[#b85c48]/40 dark:text-[#e08a73]',
  },
  title_kiem_khach: {
    id: 'title_kiem_khach', slot: 'title', name: 'Kiếm Khách Tiêu Dao', cost: 200,
    chip: 'border-emerald-300 bg-emerald-50 text-emerald-600 dark:border-emerald-400/40 dark:bg-emerald-950/40 dark:text-emerald-300',
  },
  title_manh_thuong_quan: {
    id: 'title_manh_thuong_quan', slot: 'title', name: 'Mạnh Thường Quân', cost: 350,
    chip: 'border-amber-400 bg-gradient-to-r from-[#f59e0b] to-[#d97706] text-[#251300] shadow-[0_0_10px_rgba(245,158,11,0.4)]',
  },
  frame_ngoc_bich: {
    id: 'frame_ngoc_bich', slot: 'frame', name: 'Khung Ngọc Bích Lưu Ly', cost: 80,
    ring: 'tvc-frame-ngocbich',
  },
  frame_lam_bao: {
    id: 'frame_lam_bao', slot: 'frame', name: 'Khung Lam Bảo Huyền Băng', cost: 150,
    ring: 'tvc-frame-lambao',
  },
  frame_huyet_nguyet: {
    id: 'frame_huyet_nguyet', slot: 'frame', name: 'Khung Huyết Nguyệt Chu Sa', cost: 250,
    ring: 'tvc-frame-huyetnguyet',
  },
  frame_tinh_tu: {
    id: 'frame_tinh_tu', slot: 'frame', name: 'Khung Tinh Tú Ngân Hà', cost: 0, exclusive: true,
    ring: 'tvc-frame-tinhtu',
  },
  color_ngoc_bich: {
    id: 'color_ngoc_bich', slot: 'name_color', name: 'Ngọc Bích Thanh Tâm', cost: 90,
    nameCls: 'tvc-name-ngocbich',
  },
  color_chu_sa: {
    id: 'color_chu_sa', slot: 'name_color', name: 'Chu Sa Rực Lửa', cost: 140,
    nameCls: 'tvc-name-chusa',
  },
  color_vang_kim: {
    id: 'color_vang_kim', slot: 'name_color', name: 'Vàng Kim Lưu Ly', cost: 220,
    nameCls: 'tvc-name-vangkim',
  },
  skin_co_dien: {
    id: 'skin_co_dien', slot: 'comment_skin', name: 'Giấy Tuyên Cổ Điển', cost: 120,
    skinCls: 'tvc-skin-co-dien',
  },
  skin_dem_sao: {
    id: 'skin_dem_sao', slot: 'comment_skin', name: 'Ánh Trăng Huyền Bí', cost: 180,
    skinCls: 'tvc-skin-dem-sao',
  },
  skin_chu_sa: {
    id: 'skin_chu_sa', slot: 'comment_skin', name: 'Hỏa Ấn Chu Sa', cost: 260,
    skinCls: 'tvc-skin-chu-sa',
  },
  skin_ngan_ha: {
    id: 'skin_ngan_ha', slot: 'comment_skin', name: 'Ngân Hà Vô Tận', cost: 320,
    skinCls: 'tvc-skin-ngan-ha',
    description: 'Khoác dải ngân hà tím vàng lấp lánh cùng hành tinh có vành đai lên mọi hộp bình luận & đánh giá sao.',
  },
  skin_truc_nguyet: {
    id: 'skin_truc_nguyet', slot: 'comment_skin', name: 'Trúc Ảnh Thanh Phong', cost: 220,
    skinCls: 'tvc-skin-truc-nguyet',
    description: 'Khoác sắc xanh ngọc lục bảo thanh tịnh cùng cành trúc dưới ánh trăng lên mọi hộp bình luận & đánh giá sao.',
  },
  skin_phuong_hoang: {
    id: 'skin_phuong_hoang', slot: 'comment_skin', name: 'Phượng Vũ Cửu Thiên', cost: 350,
    skinCls: 'tvc-skin-phuong-hoang',
    description: 'Khoác hào quang phượng hoàng lửa và mây lành cổ phong lên mọi hộp bình luận & đánh giá sao.',
  },
  banner_son_thuy: {
    id: 'banner_son_thuy', slot: 'banner', name: 'Sơn Thủy Mặc Vũ', cost: 150,
    bannerCls: 'tvc-banner-sonthuy',
  },
  banner_truc_lam: {
    id: 'banner_truc_lam', slot: 'banner', name: 'Trúc Lâm Thanh Phong', cost: 200,
    bannerCls: 'tvc-banner-truclam',
  },
  banner_tinh_ha: {
    id: 'banner_tinh_ha', slot: 'banner', name: 'Tinh Hà Vô Tận', cost: 300,
    bannerCls: 'tvc-banner-tinhha',
  },
  banner_hoa_phuong: {
    id: 'banner_hoa_phuong', slot: 'banner', name: 'Cửu Thiên Hỏa Phượng', cost: 450,
    bannerCls: 'tvc-banner-hoaphuong',
  },
  title_thien_menh: {
    id: 'title_thien_menh', slot: 'title', name: 'Thiên Mệnh Chi Tử', cost: 0, exclusive: true,
    chip: 'border-amber-400 bg-gradient-to-r from-[#f59e0b] to-[#b85c48] text-white shadow-[0_0_10px_rgba(245,158,11,0.45)]',
  },
};

export const TITLE_ITEMS = Object.values(SPIRIT_ITEMS).filter((i) => i.slot === 'title');
export const FRAME_ITEMS = Object.values(SPIRIT_ITEMS).filter((i) => i.slot === 'frame');
export const NAME_COLOR_ITEMS = Object.values(SPIRIT_ITEMS).filter((i) => i.slot === 'name_color');
export const COMMENT_SKIN_ITEMS = Object.values(SPIRIT_ITEMS).filter((i) => i.slot === 'comment_skin');
export const BANNER_ITEMS = Object.values(SPIRIT_ITEMS).filter((i) => i.slot === 'banner');

// Class màu tên đang trang bị ('' khi chưa trang bị/không phải khe màu) —
// glowNameClass dùng để quyết định độ ưu tiên hiển thị tên (#100).
export function equippedNameColorClass(profile) {
  const item = spiritItemOf(profile?.equipped_name_color);
  return item?.slot === 'name_color' ? (item.nameCls || '') : '';
}

// Class khung thẻ bình luận đang trang bị ('' khi không có) — story.js/
// read.js cộng vào thẻ bình luận ở vị trí nền/viền; theo #113 thắng khung
// thẻ đặc quyền của OWNER/PHÓ ADMIN/Top khi đang trang bị (#100).
export function commentSkinClass(profile) {
  const item = spiritItemOf(profile?.equipped_comment_skin);
  return item?.slot === 'comment_skin' ? (item.skinCls || '') : '';
}
// Lớp phủ SVG trang trí cho Khung thẻ bình luận (#104): span tuyệt đối phủ
// kín thẻ (bo góc theo thẻ, overflow hidden, pointer-events-none), họa tiết
// neo ở các góc/mép thẻ nên đẹp ở mọi bề rộng thẻ. Nội dung thẻ được CSS
// nâng z-index qua quy tắc `.tvc-skin-* > :not(.tvc-skin-overlay)`.
export function skinOverlayHtmlForItem(item) {
  if (!item || item.slot !== 'comment_skin') return '';
  const corner = (inner, cls) =>
    `<span class="tvc-skin-corner ${cls}" aria-hidden="true">${inner}</span>`;
  const star4 = (cx, cy, r, fill, cls = '') =>
    `<path d="M${cx} ${cy - r}l${(r * 0.22).toFixed(1)} ${(r * 0.78).toFixed(1)}l${(r * 0.78).toFixed(1)} ${(r * 0.22).toFixed(1)}l${(-r * 0.78).toFixed(1)} ${(r * 0.22).toFixed(1)}l${(-r * 0.22).toFixed(1)} ${(r * 0.78).toFixed(1)}l${(-r * 0.22).toFixed(1)} ${(-r * 0.78).toFixed(1)}l${(-r * 0.78).toFixed(1)} ${(-r * 0.22).toFixed(1)}l${(r * 0.78).toFixed(1)} ${(-r * 0.22).toFixed(1)}z" fill="${fill}" class="${cls}"/>`;

  let inner = '';
  if (item.id === 'skin_co_dien') {
    // Hồi văn xoắn vuông cổ phong 4 góc (nét vàng đồng theo currentColor
    // của CSS theo chế độ sáng/tối) + ấn triện son đỏ ở góc trên phải.
    const hoiVan = (cls) => corner(
      `<svg viewBox="0 0 60 60" class="h-full w-full" fill="none" aria-hidden="true">`
      + `<path d="M6 54V14q0-8 8-8h32q8 0 8 8v16q0 8-8 8H24q-8 0-8-8v-8q0-6 6-6h14" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>`
      + `<path d="M13 47V21q0-8 8-8h18q8 0 8 8v6q0 5-5 5H27" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" opacity=".55"/>`
      + `</svg>`, cls);
    inner = hoiVan('top-1.5 left-1.5 h-11 w-11 sm:h-14 sm:w-14')
      + hoiVan('top-1.5 right-1.5 h-11 w-11 -scale-x-100 sm:h-14 sm:w-14')
      + hoiVan('bottom-1.5 left-1.5 h-11 w-11 -scale-y-100 sm:h-14 sm:w-14')
      + hoiVan('bottom-1.5 right-1.5 h-11 w-11 rotate-180 sm:h-14 sm:w-14')
      + corner(`<span class="inline-flex h-7 w-7 rotate-6 items-center justify-center rounded-md bg-[#b91c1c]/85 text-white shadow-sm">${svgIcon('sparkles', 'h-3.5 w-3.5')}</span>`, 'top-3 right-3');
  } else if (item.id === 'skin_dem_sao') {
    // Ánh Trăng Huyền Bí (#106): trăng lưỡi liềm ánh bạc–vàng nhạt cân đối
    // góc trên phải + làn mây đêm vắt ngang chân trăng + sao băng chéo +
    // chòm sao 4 cánh twinkle rải dọc mép trên và mép phải thẻ.
    const crescent = corner(
      `<svg viewBox="0 0 64 64" class="h-full w-full" fill="none" aria-hidden="true">`
      + `<circle cx="34" cy="26" r="25" fill="#7dd3fc" opacity=".16"/>`
      + `<circle cx="34" cy="26" r="19" fill="#bae6fd" opacity=".2"/>`
      + `<path d="M42 4a27 27 0 1 0 18 40A22 22 0 0 1 42 4z" fill="#fefce8" stroke="#fbbf24" stroke-opacity=".65" stroke-width="1.2"/>`
      + `<path d="M42 4a27 27 0 1 0 18 40A22 22 0 0 1 42 4z" fill="#f1f5f9" opacity=".55" transform="translate(-1.5 -1) scale(.96)"/>`
      + `<ellipse cx="30" cy="47" rx="17" ry="5" fill="#e0f2fe" opacity=".5"/>`
      + `<ellipse cx="40" cy="44" rx="12" ry="4" fill="#f0f9ff" opacity=".55"/>`
      + `<ellipse cx="20" cy="49" rx="10" ry="3.4" fill="#bae6fd" opacity=".45"/>`
      + star4(14, 12, 3, '#fef9c3', 'tvc-star-twinkle')
      + star4(8, 34, 2.2, '#e0f2fe', 'tvc-star-twinkle tvc-star-twinkle-d1')
      + `<circle cx="20" cy="56" r="1.4" fill="#e0f2fe" class="tvc-star-twinkle tvc-star-twinkle-d2"/>`
      + `</svg>`, 'top-1.5 right-1.5 h-14 w-14 sm:h-[4.5rem] sm:w-[4.5rem]');
    const topBand = corner(
      `<svg viewBox="0 0 400 36" preserveAspectRatio="xMidYMid slice" class="h-full w-full" fill="none" aria-hidden="true">`
      + star4(30, 12, 3.4, '#ffffff', 'tvc-star-twinkle')
      + star4(88, 22, 2.6, '#bae6fd')
      + star4(150, 10, 3, '#e0f2fe', 'tvc-star-twinkle tvc-star-twinkle-d1')
      + star4(215, 20, 2.4, '#ffffff')
      + star4(280, 12, 3.2, '#bae6fd', 'tvc-star-twinkle tvc-star-twinkle-d2')
      + star4(340, 22, 2.6, '#e0f2fe')
      + star4(382, 10, 3, '#ffffff', 'tvc-star-twinkle')
      + `<circle cx="60" cy="26" r="1.3" fill="#ffffff" opacity=".8"/><circle cx="120" cy="28" r="1.1" fill="#bae6fd" opacity=".8"/><circle cx="185" cy="8" r="1.2" fill="#ffffff" opacity=".7"/><circle cx="248" cy="28" r="1.1" fill="#e0f2fe" opacity=".8"/><circle cx="312" cy="8" r="1.3" fill="#ffffff" opacity=".75"/>`
      + `<ellipse cx="70" cy="32" rx="42" ry="6" fill="#e0f2fe" opacity=".22"/><ellipse cx="150" cy="34" rx="34" ry="5" fill="#bae6fd" opacity=".18"/>`
      + `<path d="M262 6L306 20" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/>`
      + `<path d="M258 13L300 24" stroke="#bae6fd" stroke-width="1.2" stroke-linecap="round" opacity=".7"/>`
      + `<circle cx="306" cy="20" r="5" fill="#bae6fd" opacity=".3"/><circle cx="306" cy="20" r="2.2" fill="#ffffff"/>`
      + star4(238, 14, 2.6, '#fef9c3', 'tvc-star-twinkle tvc-star-twinkle-d1')
      + `</svg>`, 'inset-x-0 top-0 h-9 w-full');
    const rightBand = corner(
      `<svg viewBox="0 0 36 220" preserveAspectRatio="xMidYMid slice" class="h-full w-full" fill="none" aria-hidden="true">`
      + star4(14, 40, 2.8, '#e0f2fe', 'tvc-star-twinkle tvc-star-twinkle-d1')
      + star4(22, 85, 2.3, '#ffffff')
      + star4(12, 130, 2.7, '#bae6fd', 'tvc-star-twinkle tvc-star-twinkle-d2')
      + star4(20, 175, 2.3, '#e0f2fe')
      + `<circle cx="18" cy="62" r="1.2" fill="#ffffff" opacity=".8"/><circle cx="16" cy="158" r="1.2" fill="#bae6fd" opacity=".8"/>`
      + `</svg>`, 'top-0 right-0 h-full w-9');
    inner = topBand + rightBand + crescent;
  } else if (item.id === 'skin_ngan_ha') {
    // Ngân Hà Vô Tận (#112): đồ họa vector tinh vân uốn lượn góc phải —
    // dải ngân hà 3 lớp tím/lam/vàng kim + bụi sao dọc dải + sao 4 cánh
    // twinkle + sao băng mảnh; scrim trái (CSS) giữ chữ sắc nét tuyệt đối.
    let dust = '';
    const nebulaPalette = ['#ffffff', '#e9d5ff', '#bae6fd', '#fde68a'];
    for (let k = 0; k < 38; k++) {
      const t = k / 37;
      const x = Math.round(394 - t * 238 + ((k * 43) % 48) - 24);
      const y = Math.round(10 + t * 74 + ((k * 27) % 26) - 13);
      const r = (0.8 + ((k * 17) % 10) / 6).toFixed(1);
      dust += `<circle cx="${x}" cy="${y}" r="${r}" fill="${nebulaPalette[k % 4]}"${k % 3 === 0 ? ' class="tvc-star-twinkle"' : ''} opacity=".9"/>`;
    }
    const band = corner(
      `<svg viewBox="0 0 400 120" preserveAspectRatio="xMidYMid slice" class="h-full w-full" fill="none" aria-hidden="true">`
      + `<path d="M176 120C240 80 298 46 400 8V44C314 78 256 102 204 120Z" fill="#a855f7" opacity=".22"/>`
      + `<path d="M206 120C262 84 318 54 400 22V52C328 86 272 106 232 120Z" fill="#38bdf8" opacity=".16"/>`
      + `<path d="M238 120C288 90 338 64 400 38V58C348 90 304 108 266 120Z" fill="#fbbf24" opacity=".12"/>`
      + dust
      + star4(350, 20, 4, '#ffffff', 'tvc-star-twinkle')
      + star4(282, 48, 3.2, '#fde68a', 'tvc-star-twinkle tvc-star-twinkle-d1')
      + star4(212, 84, 2.8, '#e9d5ff', 'tvc-star-twinkle tvc-star-twinkle-d2')
      + `<path d="M302 26L346 46" stroke="#fde68a" stroke-width="1.8" stroke-linecap="round"/>`
      + `<circle cx="346" cy="46" r="5.5" fill="#fbbf24" opacity=".3"/><circle cx="346" cy="46" r="2.6" fill="#fef3c7"/>`
      + `</svg>`, 'top-0 right-0 h-24 w-full sm:h-28');
    inner = band + `<span class="tvc-nganha-scrim"></span>`;
  } else if (item.id === 'skin_truc_nguyet') {
    // Trúc Ảnh Thanh Phong (#112): trăng tròn mờ ảo + cành trúc góc phải,
    // lá trúc bay nhẹ (tắt khi prefers-reduced-motion qua .tvc-banner-leaf).
    const bambooSvg = `<svg viewBox="0 0 80 80" class="h-full w-full" fill="none" aria-hidden="true">`
      + `<circle cx="28" cy="20" r="16" fill="#ecfdf5" opacity=".18"/>`
      + `<circle cx="28" cy="20" r="9.5" fill="#f0fdf4" opacity=".9"/>`
      + `<path d="M52 80C50 58 54 34 60 14" stroke="#065f46" stroke-width="4" stroke-linecap="round"/>`
      + `<path d="M64 82C63 64 66 44 70 26" stroke="#047857" stroke-width="3.4" stroke-linecap="round"/>`
      + `<path d="M51 58h6M53 37h6M63 54h5M65 38h5" stroke="#052e22" stroke-width="1.6" opacity=".6"/>`
      + `<path d="M60 14Q70 7 78 11Q68 18 60 14Z" fill="#34d399"/>`
      + `<path d="M60 14Q52 5 44 6Q52 14 60 14Z" fill="#6ee7b7" opacity=".9"/>`
      + `<path d="M70 26Q78 20 79 30Q72 32 70 26Z" fill="#10b981"/>`
      + `<g transform="translate(12 42) rotate(24)"><path class="tvc-banner-leaf" d="M0 0Q8-2.5 16 1Q8 4.5 0 0Z" fill="#6ee7b7"/></g>`
      + `<g transform="translate(20 58) rotate(-28)"><path class="tvc-banner-leaf" style="animation-delay:-3s" d="M0 0Q7-2 14 1Q7 4 0 0Z" fill="#34d399"/></g>`
      + star4(44, 12, 2.6, '#d1fae5', 'tvc-star-twinkle')
      + `</svg>`;
    const leafSprig = `<svg viewBox="0 0 48 48" class="h-full w-full" fill="none" aria-hidden="true">`
      + `<path d="M10 40C16 28 26 18 40 12" stroke="#065f46" stroke-width="2.4" stroke-linecap="round" opacity=".8"/>`
      + `<path d="M24 26Q34 20 40 24Q32 30 24 26Z" fill="#34d399" opacity=".9"/>`
      + `<path d="M18 32Q26 28 32 32Q24 36 18 32Z" fill="#10b981" opacity=".85"/>`
      + `</svg>`;
    inner = corner(bambooSvg, 'top-0 right-0 h-20 w-20 sm:h-24 sm:w-24')
      + corner(leafSprig, 'bottom-1.5 left-1.5 h-10 w-10 opacity-70');
  } else if (item.id === 'skin_phuong_hoang') {
    // Phượng Vũ Cửu Thiên (#112): lông vũ phượng uốn lượn + mây lành cổ
    // phong nét vàng kim góc phải, đồng bộ ngôn ngữ banner_hoa_phuong.
    const phoenixSvg = `<svg viewBox="0 0 80 80" class="h-full w-full" fill="none" aria-hidden="true">`
      + `<path d="M14 66C30 44 52 30 74 26" stroke="#f59e0b" stroke-width="2.4" stroke-linecap="round" opacity=".85"/>`
      + `<path d="M20 72C36 54 56 42 76 38" stroke="#ef4444" stroke-width="2" stroke-linecap="round" opacity=".8"/>`
      + `<path d="M26 76C40 62 58 52 76 50" stroke="#fbbf24" stroke-width="1.8" stroke-linecap="round" opacity=".75"/>`
      + `<path d="M66 34C56 18 58 6 68 2C70 14 70 24 66 34Z" fill="#ef4444" opacity=".9"/>`
      + `<path d="M64 36C50 24 44 12 46 2C56 10 62 22 64 36Z" fill="#f97316" opacity=".85"/>`
      + `<path d="M62 38C48 32 38 24 34 14C46 16 58 26 62 38Z" fill="#f59e0b" opacity=".8"/>`
      + `<path d="M8 56a7 7 0 1 1 7-7" stroke="#fbbf24" stroke-width="2" stroke-linecap="round" opacity=".8"/>`
      + `<path d="M22 70a6 6 0 1 1 6-6" stroke="#fb923c" stroke-width="1.8" stroke-linecap="round" opacity=".7"/>`
      + `<circle cx="78" cy="16" r="1.8" fill="#fde68a" class="tvc-star-twinkle"/>`
      + `<circle cx="30" cy="14" r="1.5" fill="#fb923c" class="tvc-star-twinkle tvc-star-twinkle-d1"/>`
      + `<circle cx="52" cy="8" r="1.4" fill="#fbbf24" class="tvc-star-twinkle tvc-star-twinkle-d2"/>`
      + `</svg>`;
    const wispSvg = `<svg viewBox="0 0 48 48" class="h-full w-full" fill="none" aria-hidden="true">`
      + `<path d="M24 44C12 34 10 20 24 4C38 20 36 34 24 44Z" fill="#b85c48" opacity=".7"/>`
      + `<path d="M24 40C17 32 16 22 24 12C32 22 31 32 24 40Z" fill="#f59e0b" opacity=".75"/>`
      + `</svg>`;
    inner = corner(phoenixSvg, 'top-0 right-0 h-20 w-20 sm:h-24 sm:w-24')
      + corner(wispSvg, 'bottom-0 left-0 h-12 w-12 opacity-80');
  } else if (item.id === 'skin_chu_sa') {
    // Mây lửa & ngọn lửa chu sa 3 lớp ôm góc trên phải + góc dưới trái.
    const flameSvg = (flip) => `<svg viewBox="0 0 80 80" class="h-full w-full" fill="none" aria-hidden="true">`
      + `<g transform="${flip ? 'translate(24 78) rotate(-14) scale(.82)' : 'translate(40 78) rotate(14)'}">`
      + `<path d="M0 0C-20-16-22-38 0-72C22-38 20-16 0 0Z" fill="#b85c48" opacity=".92"/>`
      + `<path d="M0-6C-13-18-14-34 0-54C14-34 13-18 0-6Z" fill="#ef4444"/>`
      + `<path d="M0-10C-7-18-7-28 0-40C7-28 7-18 0-10Z" fill="#f59e0b"/>`
      + `<path d="M-14-2C-24-10-26-20-20-30C-12-22-10-12-14-2Z" fill="#ef4444" opacity=".85"/>`
      + `<path d="M14-2C24-10 26-20 20-30C12-22 10-12 14-2Z" fill="#f97316" opacity=".85"/>`
      + `</g>`
      + `<circle cx="18" cy="20" r="2" fill="#fbbf24" class="tvc-star-twinkle"/>`
      + `<circle cx="64" cy="14" r="1.6" fill="#fb923c" class="tvc-star-twinkle tvc-star-twinkle-d1"/>`
      + `<circle cx="70" cy="34" r="1.3" fill="#fbbf24" class="tvc-star-twinkle tvc-star-twinkle-d2"/>`
      + `</svg>`;
    inner = corner(flameSvg(false), 'top-0 right-0 h-20 w-20 sm:h-24 sm:w-24')
      + corner(flameSvg(true), 'bottom-0 left-0 h-14 w-14 opacity-90 sm:h-16 sm:w-16');
  }
  if (!inner) return '';
  return `<span class="tvc-skin-overlay" aria-hidden="true">${inner}</span>`;
}

// Lớp phủ SVG cho thẻ bình luận của một hồ sơ (theo equipped_comment_skin).
export function commentSkinOverlayHtml(profile) {
  return skinOverlayHtmlForItem(spiritItemOf(profile?.equipped_comment_skin));
}

// Ảnh bìa hồ sơ (#105): lớp nền gradient (CSS .tvc-banner-*) + lớp phủ
// họa tiết SVG pointer-events-none phủ kín thẻ + scrim nhẹ ở trái để
// avatar/tên/huy hiệu luôn rõ nét. Dùng cho thẻ đầu Trang cá nhân, Hồ sơ
// công khai và Live Preview trong Tàng Bảo Các.
export function equippedBannerItem(profile) {
  const item = spiritItemOf(profile?.equipped_banner);
  return item?.slot === 'banner' ? item : null;
}

function bannerMotifHtml(item) {
  const star4 = (cx, cy, r, fill, cls = '') =>
    `<path d="M${cx} ${cy - r}l${(r * 0.22).toFixed(1)} ${(r * 0.78).toFixed(1)}l${(r * 0.78).toFixed(1)} ${(r * 0.22).toFixed(1)}l${(-r * 0.78).toFixed(1)} ${(r * 0.22).toFixed(1)}l${(-r * 0.22).toFixed(1)} ${(r * 0.78).toFixed(1)}l${(-r * 0.22).toFixed(1)} ${(-r * 0.78).toFixed(1)}l${(-r * 0.78).toFixed(1)} ${(-r * 0.22).toFixed(1)}l${(r * 0.78).toFixed(1)} ${(-r * 0.22).toFixed(1)}z" fill="${fill}" class="${cls}"/>`;

  if (item.id === 'banner_son_thuy') {
    // Sơn Thủy Mặc Vũ (#112): đồ họa sơn thủy vector đa lớp — dãy núi uốn
    // lượn mềm viền sáng sương, trăng tròn phản chiếu mặt nước gợn sóng,
    // bóng cành tùng góc phải và thuyền nhỏ neo bên bờ.
    return `<svg viewBox="0 0 400 120" preserveAspectRatio="xMidYMid slice" class="h-full w-full" fill="none" aria-hidden="true">`
      + `<circle cx="322" cy="30" r="26" fill="#e2e8f0" opacity=".12"/>`
      + `<circle cx="322" cy="30" r="17" fill="#f1f5f9" opacity=".28"/>`
      + `<circle cx="322" cy="30" r="11" fill="#f8fafc" opacity=".92"/>`
      + `<path d="M0 120V96C40 78 74 84 104 70C136 55 168 66 200 54C234 42 268 58 300 48C336 37 368 52 400 44V120Z" fill="#94a3b8" opacity=".4"/>`
      + `<path d="M0 96C40 78 74 84 104 70C136 55 168 66 200 54C234 42 268 58 300 48C336 37 368 52 400 44" stroke="#e2e8f0" stroke-width="1.6" opacity=".35"/>`
      + `<path d="M30 94C90 84 152 94 212 86C272 78 332 88 392 80" stroke="#f1f5f9" stroke-width="5" stroke-linecap="round" opacity=".16"/>`
      + `<path d="M0 120V106C52 88 88 100 126 86C166 72 204 88 244 76C286 64 322 80 360 70C378 65 390 68 400 66V120Z" fill="#475569" opacity=".62"/>`
      + `<path d="M0 120V112C60 106 120 114 180 108C240 102 300 112 360 106C378 104 392 106 400 105V120Z" fill="#334155" opacity=".78"/>`
      + `<path d="M298 113h48M306 117h32M314 120h16" stroke="#e2e8f0" stroke-width="1.6" stroke-linecap="round" opacity=".45"/>`
      + `<g transform="translate(336 100)">`
      + `<path d="M-10 6h24l-4 6H-6Z" fill="#1e293b" opacity=".9"/>`
      + `<path d="M0 6V-10l9 12Z" fill="#e2e8f0" opacity=".75"/>`
      + `<path d="M0 6V-10" stroke="#1e293b" stroke-width="1.4"/>`
      + `</g>`
      + `<path d="M400 4C378 10 362 18 352 30" stroke="#0f172a" stroke-width="3" stroke-linecap="round" opacity=".85"/>`
      + `<path d="M384 16l-12 2M372 24l-11 4M362 12l-3 10" stroke="#0f172a" stroke-width="2" stroke-linecap="round" opacity=".8"/>`
      + `<circle cx="356" cy="24" r="2" fill="#0f172a" opacity=".8"/><circle cx="368" cy="18" r="1.6" fill="#0f172a" opacity=".7"/>`
      + `</svg>`;
  }

  if (item.id === 'banner_truc_lam') {
    // Trúc Lâm Thanh Phong (#112 trau chuốt từ #105): khóm trúc góc phải
    // nhiều lớp xa mờ – gần nét tạo chiều sâu, sương mỏng chân trúc và
    // lá rơi nhẹ (tắt khi prefers-reduced-motion qua .tvc-banner-leaf).
    const stalk = (x, fill, hgt, opacity = 1) => {
      const top = 120 - hgt;
      return `<g opacity="${opacity}">`
        + `<path d="M${x} 120C${x - 3} ${120 - hgt * 0.4} ${x + 3} ${top + hgt * 0.55} ${x} ${top}h6C${x + 7} ${top + hgt * 0.5} ${x + 4} ${120 - hgt * 0.35} ${x + 6} 120Z" fill="${fill}"/>`
        + `<path d="M${x - 1} ${top + 22}h8M${x - 1} ${top + 52}h8M${x} ${top + 82}h8" stroke="#052e22" stroke-width="1.4" opacity=".55"/>`
        + `</g>`;
    };
    const leafCluster = (x, y, sc, fill, opacity = 1) =>
      `<g transform="translate(${x} ${y}) scale(${sc})" opacity="${opacity}"><path d="M0 0Q12-4 26 1Q12 6 0 0Z" fill="${fill}"/><path d="M0 0Q-12-5-24-1Q-12 4 0 0Z" fill="${fill}" opacity=".8"/></g>`;
    const falling = (x, y, rot, delay, fill) =>
      `<g transform="translate(${x} ${y}) rotate(${rot})"><path class="tvc-banner-leaf" style="animation-delay:${delay}" d="M0 0Q8-2.5 16 1Q8 4.5 0 0Z" fill="${fill}"/></g>`;
    return `<svg viewBox="0 0 400 120" preserveAspectRatio="xMidYMid slice" class="h-full w-full" fill="none" aria-hidden="true">`
      + `<ellipse cx="356" cy="118" rx="82" ry="18" fill="#10b981" opacity=".18"/>`
      + stalk(298, '#34d399', 92, .45) + stalk(391, '#34d399', 100, .5)
      + leafCluster(306, 34, .8, '#6ee7b7', .55) + leafCluster(388, 26, .85, '#6ee7b7', .55)
      + stalk(316, '#065f46', 104) + stalk(336, '#047857', 116) + stalk(358, '#059669', 96) + stalk(378, '#065f46', 108)
      + leafCluster(322, 24, 1, '#34d399') + leafCluster(342, 14, 1.15, '#6ee7b7') + leafCluster(364, 32, .9, '#34d399')
      + leafCluster(330, 60, .8, '#10b981') + leafCluster(368, 68, .85, '#34d399')
      + `<path d="M292 108C330 100 366 104 400 100" stroke="#d1fae5" stroke-width="4" stroke-linecap="round" opacity=".14"/>`
      + falling(258, 22, 24, '-1s', '#6ee7b7') + falling(284, 46, -18, '-3.5s', '#34d399')
      + falling(238, 60, 40, '-5s', '#10b981') + falling(304, 72, 60, '-2s', '#6ee7b7')
      + falling(268, 86, -30, '-6.5s', '#34d399')
      + `</svg>`;
  }

  if (item.id === 'banner_tinh_ha') {
    // Tinh Hà Vô Tận (#112): đồ họa tinh hà vector đồng bộ skin_dem_sao —
    // dải tinh vân uốn lượn 3 lớp tím/lam/vàng kim, bụi sao dọc dải, vệt
    // sao băng mảnh thanh thoát và sao 4 cánh twinkle.
    let dust = '';
    const palette = ['#ffffff', '#c4b5fd', '#bae6fd', '#fde68a'];
    for (let i = 0; i < 42; i++) {
      const t = i / 41;
      const x = Math.round(392 - t * 250 + ((i * 47) % 52) - 26);
      const y = Math.round(10 + t * 82 + ((i * 31) % 26) - 13);
      const r = (0.8 + ((i * 13) % 10) / 6).toFixed(1);
      dust += `<circle cx="${x}" cy="${y}" r="${r}" fill="${palette[i % 4]}"${i % 4 === 0 ? ' class="tvc-star-twinkle"' : ''} opacity=".9"/>`;
    }
    return `<svg viewBox="0 0 400 120" preserveAspectRatio="xMidYMid slice" class="h-full w-full" fill="none" aria-hidden="true">`
      + `<path d="M168 120C236 78 296 44 400 4V42C312 78 252 104 198 120Z" fill="#7c3aed" opacity=".20"/>`
      + `<path d="M196 120C258 82 316 52 400 18V50C326 84 270 106 224 120Z" fill="#2563eb" opacity=".16"/>`
      + `<path d="M228 120C282 88 334 62 400 34V56C342 88 296 108 256 120Z" fill="#f59e0b" opacity=".10"/>`
      + dust
      + `<path d="M286 18L332 40" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round"/>`
      + `<circle cx="332" cy="40" r="5" fill="#7dd3fc" opacity=".35"/><circle cx="332" cy="40" r="2.4" fill="#ffffff"/>`
      + star4(352, 22, 4, '#ffffff', 'tvc-star-twinkle')
      + star4(258, 66, 3.2, '#fde68a', 'tvc-star-twinkle tvc-star-twinkle-d1')
      + star4(150, 30, 2.8, '#c4b5fd', 'tvc-star-twinkle tvc-star-twinkle-d2')
      + `</svg>`;
  }

  // banner_hoa_phuong — Cửu Thiên Hỏa Phượng: phượng lửa tỏa hào quang
  // bên phải + dải mây lửa cuộn ở đuôi, mây xoắn rải phía trái.
  return `<svg viewBox="0 0 400 120" preserveAspectRatio="xMidYMid slice" class="h-full w-full" fill="none" aria-hidden="true">`
    + `<g transform="translate(306 68) scale(.78)">`
    + `<path d="M-6 20C-52 34-96 26-126 2" stroke="#f59e0b" stroke-width="3" stroke-linecap="round" opacity=".85"/>`
    + `<path d="M-2 30C-44 52-84 52-114 34" stroke="#ef4444" stroke-width="2.4" stroke-linecap="round" opacity=".8"/>`
    + `<path d="M4 36C-26 62-58 68-86 58" stroke="#fbbf24" stroke-width="2" stroke-linecap="round" opacity=".75"/>`
    + `<path d="M-118 6a8 8 0 1 1 8-8" stroke="#f59e0b" stroke-width="2.2" stroke-linecap="round"/>`
    + `<path d="M-108 38a6.5 6.5 0 1 1 6.5-6.5" stroke="#ef4444" stroke-width="2" stroke-linecap="round" opacity=".85"/>`
    + `<path d="M6 22C36-14 72-26 104-18C76-4 42 12 14 30Z" fill="#ef4444" opacity=".92"/>`
    + `<path d="M2 12C26-16 54-26 80-22C56-10 28 4 8 20Z" fill="#f97316" opacity=".9"/>`
    + `<path d="M-2 4C14-22 36-32 58-30C38-18 16-4 2 12Z" fill="#f59e0b" opacity=".9"/>`
    + `<path d="M-24 16C-36-6-32-28-16-48C-2-28 0-4-8 18Z" fill="#f97316" opacity=".85"/>`
    + `<path d="M-4 28C-16 6-12-18 2-36C14-16 14 8 4 28Z" fill="#fbbf24"/>`
    + `<circle cx="4" cy="-40" r="5" fill="#fde68a"/>`
    + `<path d="M2-44l-7-9M6-45l0-11M10-43l7-8" stroke="#f59e0b" stroke-width="2.2" stroke-linecap="round"/>`
    + `</g>`
    + `<path d="M52 96a10 10 0 1 1 10-10" stroke="#f59e0b" stroke-width="2" stroke-linecap="round" opacity=".6"/>`
    + `<path d="M112 26a8 8 0 1 1 8-8" stroke="#fb923c" stroke-width="1.8" stroke-linecap="round" opacity=".55"/>`
    + `<circle cx="150" cy="88" r="2" fill="#fbbf24" class="tvc-star-twinkle"/><circle cx="196" cy="30" r="1.7" fill="#fb923c" class="tvc-star-twinkle tvc-star-twinkle-d1"/><circle cx="88" cy="52" r="1.5" fill="#f59e0b" class="tvc-star-twinkle tvc-star-twinkle-d2"/>`
    + `</svg>`;
}

// Lớp nền gradient + họa tiết vector SVG + scrim cho một Ảnh Bìa
// (item slot 'banner', #112: toàn bộ vector nghệ thuật, không ảnh chụp).
export function bannerLayersHtml(item) {
  if (!item || item.slot !== 'banner') return '';
  return `<span class="tvc-banner-bg ${item.bannerCls}" aria-hidden="true"></span>`
    + `<span class="tvc-banner-overlay" aria-hidden="true">${bannerMotifHtml(item)}</span>`
    + `<span class="tvc-banner-scrim" aria-hidden="true"></span>`;
}

// Lớp phủ Ảnh Bìa đang trang bị của một hồ sơ ('' khi chưa trang bị).
export function profileBannerHtml(profile) {
  return bannerLayersHtml(equippedBannerItem(profile));
}

export const BOOST_COST = 200; // Linh Thạch cho 1 lượt Đề Cử truyện 24h

export function spiritItemOf(itemId) {
  return itemId ? (SPIRIT_ITEMS[itemId] || null) : null;
}

// Badge danh hiệu đang trang bị của người dùng (kèm ở bình luận/đánh giá/
// trang cá nhân qua identityBadgesHtml); '' khi chưa trang bị.
export function equippedTitleBadgeHtml(profile, { size = 'md' } = {}) {
  const item = spiritItemOf(profile?.equipped_title);
  if (!item || item.slot !== 'title') return '';
  const pad = size === 'sm' ? 'px-1.5 py-0.5 text-[10px] sm:text-[11px] whitespace-nowrap' : 'px-2 py-0.5 text-[11px] whitespace-nowrap';
  const iconCls = size === 'sm' ? 'h-2.5 w-2.5' : 'h-3 w-3';
  return `<span class="inline-flex shrink-0 items-center gap-1 rounded-full border ${item.chip} ${pad} font-bold uppercase tracking-wide" title="Danh hiệu: ${item.name}">${svgIcon('sparkles', iconCls)} ${item.name}</span>`;
}

// Truyện đang trong thời gian Đề Cử 24h bằng Linh Thạch (#90)?
export function isStoryFeatured(story, nowMs = Date.now()) {
  if (!story?.featured_until) return false;
  const until = new Date(story.featured_until).getTime();
  return Number.isFinite(until) && until > nowMs;
}

// Huy hiệu ĐỀ CỬ 24h bằng Linh Thạch (#90): từ #121 hiển thị ở CỘT THÔNG
// TIN (thẻ truyện trang chủ, trang chi tiết, dải Đề Cử) thay vì đè lên
// ảnh bìa — kích thước micro-badge siêu gọn như mọi nhãn bìa khác.
export function featuredBadgeHtml(story) {
  if (!isStoryFeatured(story)) return '';
  return `<span class="inline-flex items-center gap-1 whitespace-nowrap rounded bg-gradient-to-r from-[#f59e0b] to-[#d97706] px-1.5 py-0.5 text-[9px] font-semibold uppercase leading-none tracking-tight text-[#251300] shadow-md sm:text-[10px]">${svgIcon('sparkles', 'h-2.5 w-2.5')} Đề Cử</span>`;
}

// Ngày hôm nay theo giờ Việt Nam (YYYY-MM-DD) — khóa nhiệm vụ hằng ngày (#88).
export function todayVN() {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date());
  } catch {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }
}

// Cờ "đã nhận nhiệm vụ hôm nay" lưu localStorage (theo dõi phía giao diện;
// DB/RPC claim_spirit_quest mới là nơi chống trùng lặp thật sự).
export function questFlagGet(kind) {
  try { return localStorage.getItem(`tvc_q_${kind}_${todayVN()}`); } catch { return null; }
}
export function questFlagSet(kind, value = '1') {
  try { localStorage.setItem(`tvc_q_${kind}_${todayVN()}`, String(value)); } catch { /* bỏ qua */ }
}
export function hasQuestFlag(kind) {
  return questFlagGet(kind) != null;
}

// Toast nhẹ góc phải-dưới dùng chung cho thông báo nhận Linh Thạch (#88) —
// tự biến mất sau vài giây, không chặn tương tác, lỗi êm qua console.warn.
export function showToast(message, { icon = 'gem', timeout = 3600 } = {}) {
  try {
    const el = document.createElement('div');
    el.className = 'fixed bottom-4 right-4 z-[80] flex max-w-xs items-center gap-2 rounded-2xl border border-amber-300/60 bg-white px-3.5 py-2.5 text-sm font-medium text-stone-800 shadow-2xl dark:border-amber-400/40 dark:bg-[#1c1c1c] dark:text-stone-100';
    const iconWrap = document.createElement('span');
    iconWrap.className = 'shrink-0 text-[#f59e0b]';
    iconWrap.innerHTML = svgIcon(icon, 'h-4 w-4');
    const text = document.createElement('span');
    text.textContent = message;
    el.appendChild(iconWrap);
    el.appendChild(text);
    document.body.appendChild(el);
    setTimeout(() => {
      el.style.transition = 'opacity .3s ease';
      el.style.opacity = '0';
      setTimeout(() => el.remove(), 320);
    }, timeout);
  } catch (e) {
    console.warn('[utils] showToast lỗi:', e);
  }
}

// Các gói Tặng Linh Thạch chọn nhanh ở modal (#88).
export const GIFT_PACKAGES = [
  { amount: 10, label: 'Trà Đạo' },
  { amount: 30, label: 'Đèn Lồng' },
  { amount: 50, label: 'Linh Chi' },
  { amount: 100, label: 'Tiên Đan' },
];

// Class hào quang cho TÊN hiển thị. Thứ tự ưu tiên (#113): màu tên Tàng
// Bảo Các đang trang bị trước hết; tháo màu tên mới rơi về gradient danh
// tính OWNER/PHÓ ADMIN, rồi hào quang Top. Trả '' khi không có gì (màu gốc).
export function glowNameClass(profile, topRank) {
  // Màu tên Tàng Bảo Các (#113) thắng cả gradient danh tính OWNER/PHÓ ADMIN
  // lẫn hào quang Top: gradient chữ + glow text-shadow xung đột nhau nên
  // chỉ giữ một lớp hiển thị.
  const nameColorCls = equippedNameColorClass(profile);
  if (nameColorCls) return `${nameColorCls} font-extrabold`;
  const tier = adminTierOf(profile);
  if (tier === 'owner') {
    return 'bg-gradient-to-r from-[#fde047] via-[#f59e0b] to-[#d97706] bg-clip-text font-extrabold text-transparent drop-shadow-[0_0_6px_rgba(245,158,11,0.40)]';
  }
  if (tier === 'vice_admin') {
    return 'bg-gradient-to-r from-[#7dd3fc] via-[#38bdf8] to-[#818cf8] bg-clip-text font-extrabold text-transparent drop-shadow-[0_0_6px_rgba(56,189,248,0.35)]';
  }
  const style = topAuthorStyle(topRank);
  return style ? `${style.name} font-extrabold` : '';
}

// Khung viền avatar theo thứ tự ưu tiên (#113): khung Tàng Bảo Các đang
// trang bị trước hết (kể cả OWNER/PHÓ ADMIN/Top tác giả); khi tháo khung
// mới rơi về viền đặc quyền OWNER > PHÓ ADMIN > Top 1 > Top 2 > Top 3 —
// OWNER là viền 2 lớp: ring vàng đế vương + lót trong chu sa #b85c48 +
// hào quang vàng, đúng chuẩn #85.
export function avatarFrameClass(profile, topRank) {
  const shopFrame = spiritItemOf(profile?.equipped_frame);
  if (shopFrame?.slot === 'frame') return shopFrame.ring;
  const tier = adminTierOf(profile);
  if (tier === 'owner') {
    return 'ring-2 ring-amber-400 shadow-[0_0_16px_rgba(245,158,11,0.38),inset_0_0_0_2px_#b85c48]';
  }
  if (tier === 'vice_admin') {
    return 'ring-2 ring-sky-400/75 shadow-[0_0_12px_rgba(56,189,248,0.25)]';
  }
  const style = topAuthorStyle(topRank);
  if (style) return style.frame;
  return '';
}

// Huy hiệu TOP 1/2/3 trên ảnh bìa truyện (#85 mục 3): vàng kim / bạc / đồng,
// kèm vương miện. Thứ hạng do trang xác định bằng topStoryRankOf().
const TOP_STORY_BADGE_STYLES = {
  // (#135) Hạ độ sáng nhẹ (vàng hổ phách đậm, bạc trầm, đất nung sâu, glow dịu)
  // cho hòa tông dark-first; giữ phân biệt hạng 1/2/3 bằng sắc độ.
  1: 'bg-[#d97706] text-[#251300] shadow-[0_0_8px_rgba(217,119,6,0.35)] ring-1 ring-amber-200/50',
  2: 'bg-[#7c8da6] text-white shadow-md ring-1 ring-slate-200/60',
  3: 'bg-[#a34f3d] text-white shadow-md ring-1 ring-[#d1745f]/50',
};

export function topStoryBadgeHtml(rank) {
  const cls = TOP_STORY_BADGE_STYLES[Number(rank)];
  if (!cls) return '';
  // Micro-badge (#121): chữ 9px mobile / 10px desktop, leading-none,
  // whitespace-nowrap (không bao giờ xuống 2 dòng), cao ~16-18px.
  return `<span class="inline-flex items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase leading-none tracking-tight sm:text-[10px] ${cls}">${svgIcon('crown', 'h-2.5 w-2.5')} TOP ${Number(rank)}</span>`;
}

// Nhãn góc bìa chuẩn #121: TỐI ĐA 2 micro-badge ở 2 góc đối diện bên TRÁI
// ảnh bìa (chiếm <15% diện tích bìa, không che artwork):
// - Góc trên-trái: huy hiệu TOP nếu có hạng; KHÔNG có hạng mới hiện MỚI.
// - Góc dưới-trái: CHAT nếu là truyện chat (icon message h-2.5 w-2.5).
// Cụm nhãn chi tiết (Truyện Chat / Chương mới / tình trạng / Đề Cử) nằm
// ở cột thông tin bên phải bìa nên không bị mất khi bìa thu gọn nhãn.
export function coverFreshBadgeHtml(freshKind) {
  const base = 'inline-flex items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase leading-none tracking-tight shadow-md sm:text-[10px]';
  if (freshKind === 'new') {
    return `<span class="${base} bg-[#b85c48] text-white">Mới</span>`;
  }
  if (freshKind === 'chapter') {
    return `<span class="${base} bg-emerald-600 text-white">${svgIcon('sparkles', 'h-2.5 w-2.5')} Mới</span>`;
  }
  return '';
}

export function coverChatBadgeHtml() {
  return `<span class="inline-flex items-center gap-1 whitespace-nowrap rounded bg-gradient-to-r from-[#f59e0b] to-[#d97706] px-1.5 py-0.5 text-[9px] font-semibold uppercase leading-none tracking-tight text-[#251300] shadow-md sm:text-[10px]">${svgIcon('message', 'h-2.5 w-2.5')} Chat</span>`;
}

// Cụm nhãn góc bìa (#121) — trả HTML đã neo vị trí tuyệt đối để ghép
// thẳng vào khung bìa `relative`. freshKind: 'new' | 'chapter' | ''.
export function coverCornerBadgesHtml({ rank = null, freshKind = '', isChat = false } = {}) {
  const topBadge = topStoryBadgeHtml(rank) || coverFreshBadgeHtml(freshKind);
  const topLeft = topBadge ? `<span class="absolute left-1.5 top-1.5 z-10">${topBadge}</span>` : '';
  const bottomLeft = isChat ? `<span class="absolute bottom-1.5 left-1.5 z-10">${coverChatBadgeHtml()}</span>` : '';
  return `${topLeft}${bottomLeft}`;
}

// Tìm hạng Top (1-3) của một truyện trong danh sách id đã xếp hạng sẵn.
export function topStoryRankOf(rankedIds, storyId) {
  if (!Array.isArray(rankedIds) || !storyId) return null;
  const idx = rankedIds.indexOf(storyId);
  return idx >= 0 && idx < 3 ? idx + 1 : null;
}

// ============================================================
// PHIẾU ĐĂNG KÝ QUYỀN TÁC GIẢ (#97) — danh mục thể loại + nhãn hình thức
// tác phẩm dùng chung cho form ở Trang cá nhân và thẻ xét duyệt Admin.
// ============================================================

export const AUTHOR_GENRES = ['Tiên Hiệp', 'Đô Thị', 'Ngôn Tình', 'Huyền Huyễn', 'Tự Sáng Tác', 'Khác'];

export const AUTHOR_SOURCE_META = {
  original: {
    label: 'Tự sáng tác 100%',
    desc: 'Tác phẩm tự sáng tác 100%',
    chip: 'border-emerald-400/60 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
    icon: 'pen',
  },
  translated: {
    label: 'Truyện dịch / Chuyển ngữ',
    desc: 'Truyện dịch / Chuyển ngữ (có nguồn rõ ràng)',
    chip: 'border-sky-400/60 bg-sky-500/10 text-sky-700 dark:text-sky-300',
    icon: 'book',
  },
  collected: {
    label: 'Sưu tầm / Chia sẻ lại',
    desc: 'Sưu tầm / Chia sẻ lại (ghi rõ tác giả gốc)',
    chip: 'border-amber-400/60 bg-amber-500/10 text-amber-700 dark:text-amber-300',
    icon: 'layers',
  },
};

// Badge phân biệt hình thức tác phẩm trên phiếu đăng ký: xanh ngọc =
// tự sáng tác, xanh lam = truyện dịch, hổ phách = sưu tầm (#97).
export function authorSourceBadgeHtml(sourceType, { size = 'sm' } = {}) {
  const meta = AUTHOR_SOURCE_META[String(sourceType || '')];
  if (!meta) return '';
  const pad = size === 'sm' ? 'px-1.5 py-0.5 text-[10px] sm:text-[11px] whitespace-nowrap' : 'px-2 py-0.5 text-[11px] whitespace-nowrap';
  const iconCls = size === 'sm' ? 'h-2.5 w-2.5' : 'h-3 w-3';
  return `<span class="inline-flex shrink-0 items-center gap-1 rounded-full border ${meta.chip} ${pad} font-bold uppercase tracking-wide">${svgIcon(meta.icon, iconCls)} ${meta.label}</span>`;
}

// ============================================================
// ICON VECTOR (SVG) — dùng thay emoji trên mọi nút điều khiển.
// Nét mảnh 1.75px, bo tròn đầu/d góc (linecap/linejoin round) để đồng nhất
// với hệ màu Dark-first; icon filled (play/pause/skip/sao) dùng currentColor
// để nút tự quyết định màu (vd tam giác trắng fill #ffffff trên nút #b85c48).
// ============================================================
const ICON_PATHS = {
  book: '<path d="M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2z"/><path d="M22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7z"/>',
  headphones: '<path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/>',
  pen: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  refresh: '<polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>',
  eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 11 8 11 8a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 1 12s4 8 11 8a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" y1="2" x2="22" y2="22"/>',
  layers: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
  tag: '<path d="M20.59 13.41 11 3H4v7l9.59 9.59a2 2 0 0 0 2.82 0l4.18-4.18a2 2 0 0 0 0-2.82z"/><circle cx="7.5" cy="7.5" r="1" fill="currentColor" stroke="none"/>',
  clock: '<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  close: '<path d="M18 6 6 18M6 6l12 12"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
  maximize: '<path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/>',
  minimize: '<path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3"/>',
  user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>',
  moon: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
  crown: '<path d="M2.5 18.5h19"/><path d="M4.5 16.5 3 6l5.2 4L12 4.5 15.8 10 21 6l-1.5 10.5z"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  heart: '<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>',
  thumbsUp: '<path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3H14z"/><path d="M7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"/>',
  arrowUp: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  alert: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  volume: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>',
  volume2: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>',
  volumeX: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" x2="17" y1="9" y2="15"/><line x1="17" x2="23" y1="9" y2="15"/>',
  disc: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2"/>',
  mobile: '<rect x="7" y="2" width="10" height="20" rx="2.5"/><path d="M11 18.5h2"/>',
  desktop: '<rect x="2.5" y="3.5" width="19" height="13" rx="2"/><path d="M8 21h8M12 16.5v4.5"/>',
  history: '<path d="M21 12a9 9 0 1 1-9-9"/><path d="M3 3v5h5"/><path d="M12 7v5l3.5 2"/>',
  trash: '<path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/>',
  bell: '<path d="M18 8a6 6 0 1 0-12 0c0 6-3 7-3 7h18s-3-1-3-7"/><path d="M13.5 20a2 2 0 0 1-3 0"/>',
  message: '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>',
  'message-circle': '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>',
  arrowDown: '<path d="M12 5v14M19 12l-7 7-7-7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  megaphone: '<path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
  filter: '<path d="M3 5h18l-7 8v6l-4 2v-8z"/>',
  lock: '<rect x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5"/>',
  bold: '<path d="M14 12a4 4 0 0 0 0-8H6v8"/><path d="M15 20a4 4 0 0 0 0-8H6v8"/><path d="M6 4v16"/>',
  italic: '<path d="M19 4h-5M10 20h5"/><path d="m14 4-4 16"/>',
  underline: '<path d="M6 4v6a6 6 0 0 0 12 0V4"/><path d="M4 20h16"/>',
  quote: '<path d="M9.5 11H6a2 2 0 0 1-2-2V6.5A2.5 2.5 0 0 1 6.5 4H8a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2h-1"/><path d="M19.5 11H16a2 2 0 0 1-2-2V6.5A2.5 2.5 0 0 1 16.5 4H18a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2h-1"/>',
  separator: '<path d="M3 12h5M16 12h5"/><rect x="10.4" y="10.4" width="3.2" height="3.2" rx="0.8" transform="rotate(45 12 12)"/>',
  repeat: '<polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>',
  shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5A5.5 5.5 0 0 0 9.5 20H13"/>',
  columns: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>',
  reply: '<polyline points="9 17 4 12 9 7"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/>',
  flag: '<path d="M4 21V4"/><path d="M4 4h12l-2 4 2 4H4"/>',
  trophy: '<path d="M8 21h8"/><path d="M12 17v4"/><path d="M7 4h10v4a5 5 0 0 1-10 0z"/><path d="M7 4H4v2a3 3 0 0 0 3 3M17 4h3v2a3 3 0 0 1-3 3"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
  sparkles: '<path d="M12 3l1.8 4.6L18.4 9l-4.6 1.4L12 15l-1.8-4.6L5.6 9l4.6-1.4z"/><path d="M19 14l.9 2.2L22 17l-2.1.8L19 20l-.9-2.2L16 17l2.1-.8z"/>',
  gem: '<path d="M7 3h10l4 6-9 12L3 9z"/><path d="M3 9h18"/><path d="M12 21 8.5 9 10.5 3h3L15.5 9z"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.59 13.51 6.83 3.98"/><path d="m15.41 6.51-6.82 3.98"/>',
  gift: '<polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5"/><line x1="12" y1="22" x2="12" y2="7"/><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/>',
  scissors: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><line x1="20" y1="4" x2="8.12" y2="15.88"/><line x1="14.56" y1="14.56" x2="20" y2="20"/><line x1="8.12" y1="8.12" x2="12" y2="12"/>',
};

const ICON_FILLED = {
  play: '<polygon points="7 4.5 19.5 12 7 19.5"/>',
  pause: '<rect x="6" y="4.5" width="4" height="15" rx="1.6"/><rect x="14" y="4.5" width="4" height="15" rx="1.6"/>',
  stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="2"/>',
  skipBack: '<polygon points="19 19 10 12 19 5"/><rect x="4.2" y="5" width="2.1" height="14" rx="1"/>',
  skipForward: '<polygon points="5 5 14 12 5 19"/><rect x="17.7" y="5" width="2.1" height="14" rx="1"/>',
  rewind: '<polygon points="11.5 19 3 12 11.5 5"/><polygon points="20.5 19 12 12 20.5 5"/>',
  fastForward: '<polygon points="12.5 5 21 12 12.5 19"/><polygon points="3.5 5 12 12 3.5 19"/>',
  star: '<polygon points="12 2.5 14.9 8.4 21.4 9.35 16.7 13.93 17.8 20.4 12 17.35 6.2 20.4 7.3 13.93 2.6 9.35 9.1 8.4"/>',
};

export function svgIcon(name, cls = 'h-4 w-4') {
  if (name in ICON_FILLED) {
    return `<svg class="${cls}" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_FILLED[name]}</svg>`;
  }
  const body = ICON_PATHS[name] || '';
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

// ============================================================
// VĂN BẢN TIẾNG VIỆT — chuẩn hóa Unicode NFC + định dạng giàu (rich text)
// Nội dung chương dùng cú pháp ngắn: **đậm**, *nghiêng*, __gạch chân__,
// dòng riêng --- = dải phân cảnh, đầu dòng > = khối trích dẫn.
// Mọi đầu ra HTML đều escape trước rồi mới thay marker -> chống XSS.
// ============================================================

// Ghép dấu rời thành ký tự chuẩn (é thay vì e + ´) — sửa lỗi vỡ dấu tiếng Việt.
export function normalizeUnicode(value) {
  return String(value ?? '').normalize('NFC');
}

// Chuẩn hóa toàn bộ chương: NFC, ngoặc kép cong, dấu ba chấm …, xóa
// khoảng trắng thừa (kể cả trước dấu câu), đoạn cách đúng 1 dòng trống.
export function normalizeChapterText(value) {
  return String(value ?? '')
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/ /g, ' ')
    .replace(/"([^"\n]*)"/g, '“$1”')
    .replace(/\.{3,}/g, '…')
    .split('\n')
    .map((line) => line
      .trim()
      .replace(/[ \t]+/g, ' ')
      .replace(/ +([,.!?;:])/g, '$1')
      .replace(/ +…/g, '…'))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Tách đoạn thoại dính liền trong đoạn văn dài thành từng đoạn riêng (#82):
// ngắt dòng kép trước/sau câu hội thoại mở bằng dấu ngoặc kép cong/thẳng
// (“...” / "...") hoặc gạch đầu dòng thoại "- ", kể cả khi thoại nằm giữa
// dòng hoặc đầu dòng đơn. Ngoặc kép thẳng được ghép cặp thành ngoặc cong
// trước khi tách; văn bản không có thoại dính liền thì giữ nguyên.
export function splitDialogueParagraphs(value) {
  let text = String(value ?? '').normalize('NFC').replace(/\r\n?/g, '\n');
  let quoteOpen = false;
  let converted = '';
  for (const ch of text) {
    if (ch === '"') {
      converted += quoteOpen ? '”' : '“';
      quoteOpen = !quoteOpen;
    } else {
      converted += ch;
    }
  }
  text = normalizeChapterText(converted);
  return text.split(/\n{2,}/).map((paragraph) => {
    const out = paragraph
      .replace(/([^\s])\s+(“)/g, '$1\n\n$2')
      .replace(/”\s+(?=[“A-ZÀ-Ỹ])/g, '”\n\n')
      .replace(/([.!?…])\s+-\s+/g, '$1\n\n- ')
      .replace(/”\s+-\s+/g, '”\n\n- ')
      .replace(/([^\s])\s+-\s+(?=[A-ZÀ-Ỹ])/g, '$1\n\n- ');
    const parts = [];
    let current = [];
    for (const rawLine of out.split('\n')) {
      const line = rawLine.trim();
      if (!line) {
        if (current.length) { parts.push(current.join('\n')); current = []; }
        continue;
      }
      const startsDialogue = line.startsWith('- ') || line.startsWith('“');
      if (startsDialogue && current.length) {
        parts.push(current.join('\n'));
        current = [line];
      } else {
        current.push(line);
      }
    }
    if (current.length) parts.push(current.join('\n'));
    return parts.join('\n\n');
  }).join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
}

// Escape HTML rồi chuyển marker thành thẻ định dạng (an toàn cho trang đọc + xem trước).
export function richTextToHtml(value) {
  return escapeHtml(value)
    .replace(/\*\*([^*]+?)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_]+?)__/g, '<u>$1</u>')
    .replace(/\*([^*]+?)\*/g, '<em>$1</em>');
}

// Dải phân cảnh nghệ thuật cho dòng --- (đường kẻ + 3 hình thoi nhấn).
export function sceneBreakHtml() {
  return '<div class="my-8 flex items-center justify-center gap-3" aria-hidden="true">'
    + '<span class="h-px w-16 bg-[#b85c48]/40"></span>'
    + '<span class="h-1.5 w-1.5 rotate-45 bg-[#b85c48]"></span>'
    + '<span class="h-2 w-2 rotate-45 bg-[#b85c48]/70"></span>'
    + '<span class="h-1.5 w-1.5 rotate-45 bg-[#b85c48]"></span>'
    + '<span class="h-px w-16 bg-[#b85c48]/40"></span></div>';
}

// Render toàn bộ nội dung chương (xem trước ở Phòng Sáng Tác):
// đoạn -> <p>, > trích dẫn -> <blockquote>, --- -> dải phân cảnh.
export function renderContentHtml(content) {
  const paragraphs = String(content || '')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!paragraphs.length) return '<p class="opacity-60">Chương chưa có nội dung.</p>';
  return paragraphs.map((p) => {
    if (p === '---') return sceneBreakHtml();
    if (p.startsWith('>')) {
      const inner = p.split('\n').map((l) => l.replace(/^\s*>\s?/, '')).join('\n');
      return `<blockquote class="mb-5 border-l-[3px] border-[#b85c48] bg-[#b85c48]/5 px-4 py-3">${richTextToHtml(inner).replace(/\n/g, '<br>')}</blockquote>`;
    }
    return `<p class="mb-5 leading-relaxed">${richTextToHtml(p).replace(/\n/g, '<br>')}</p>`;
  }).join('');
}

// Bỏ mọi ký tự đánh dấu trước khi đưa cho giọng đọc (TTS nghe tự nhiên).
export function stripRichMarkers(value) {
  return String(value ?? '')
    .replace(/\s*---\s*/g, ', ')
    .replace(/\*\*|__/g, '')
    .replace(/\*/g, '')
    .replace(/ +,/g, ',')
    .replace(/ {2,}/g, ' ')
    .trim();
}

// Trì hoãn gọi hàm (dùng cho ô tìm kiếm gõ từng phím).
export function debounce(fn, delay = 300) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

// URL các trang (tái sử dụng ở nhiều nơi).
export function storyUrl(id) {
  return `story.html?id=${encodeURIComponent(id)}`;
}

export function readUrl(storyId, chapterId) {
  return `read.html?story=${encodeURIComponent(storyId)}&chapter=${encodeURIComponent(chapterId)}`;
}

// ============================================================
// SEO — cập nhật động <title> + meta description/OG/Twitter/canonical
// theo truyện/chương vừa tải (story.js/read.js). Thẻ chưa có trong head
// thì tự tạo; lỗi DOM bị bỏ qua để không chặn luồng đọc truyện chính.
// ============================================================

// Chuẩn hoá văn bản mô tả xuống <= max ký tự: gỡ marker rich-text, gộp
// khoảng trắng, cắt bằng dấu …; rỗng thì dùng fallback.
export function seoDescriptionText(value, fallback = '', max = 160) {
  const text = String(value ?? '').replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim();
  const source = text || String(fallback ?? '').replace(/\s+/g, ' ').trim();
  if (source.length <= max) return source;
  return `${source.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

export function updateSeoMeta({ title, description, image, url, type } = {}) {
  try {
    if (typeof document === 'undefined' || !document.head) return;
    if (title) document.title = title;

    let absoluteImage = image || '';
    if (absoluteImage && !/^https?:\/\//i.test(absoluteImage) && !absoluteImage.startsWith('data:')) {
      try { absoluteImage = new URL(absoluteImage, globalThis.location?.href || 'https://taivancac.pages.dev/').href; } catch { /* giữ nguyên */ }
    }

    const upsertMeta = (key, value, isProperty = false) => {
      if (!value) return;
      const attr = isProperty ? 'property' : 'name';
      let el = document.head.querySelector(`meta[${attr}="${key}"]`);
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.setAttribute('content', value);
    };

    upsertMeta('description', description, false);
    upsertMeta('og:title', title, true);
    upsertMeta('og:description', description, true);
    upsertMeta('og:image', absoluteImage, true);
    if (type) upsertMeta('og:type', type, true);
    upsertMeta('twitter:title', title, false);
    upsertMeta('twitter:description', description, false);
    upsertMeta('twitter:image', absoluteImage, false);

    if (url) {
      upsertMeta('og:url', url, true);
      let canonical = document.head.querySelector('link[rel="canonical"]');
      if (!canonical) {
        canonical = document.createElement('link');
        canonical.setAttribute('rel', 'canonical');
        document.head.appendChild(canonical);
      }
      canonical.setAttribute('href', url);
    }
  } catch { /* SEO là phần tăng cường — không chặn trang chính */ }
}

// Chia sẻ nhanh trang hiện tại (#109): ưu tiên Web Share API của hệ điều
// hành (điện thoại), không có thì sao chép URL vào clipboard + toast.
// Trả 'shared' | 'copied' | 'cancelled' | 'failed'; lỗi êm, không chặn trang.
export async function sharePageLink({ title = '', text = '', url = '', copiedMessage = 'Đã sao chép liên kết — sẵn sàng dán lên Facebook hoặc Zalo!' } = {}) {
  const shareUrl = url || globalThis.location?.href || 'https://taivancac.pages.dev/';
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: title || undefined, text: text || undefined, url: shareUrl });
        return 'shared';
      } catch (e) {
        if (e?.name === 'AbortError') return 'cancelled'; // người dùng tự đóng hộp thoại
        console.warn('[utils] navigator.share lỗi, chuyển sang sao chép liên kết:', e);
      }
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(shareUrl);
      showToast(copiedMessage, { icon: 'share' });
      return 'copied';
    }
  } catch (e) {
    console.warn('[utils] sharePageLink lỗi:', e);
  }
  showToast('Không chia sẻ tự động được trên thiết bị này — hãy sao chép thủ công đường dẫn trên thanh địa chỉ.', { icon: 'share' });
  return 'failed';
}

// ============================================================
// TRUYỆN CHAT — parse/serialize nội dung hội thoại (chapters.content JSON)
// Định dạng: mảng [{ id, type:'dialogue'|'narrator'|'system', character_id, text }]
// ============================================================

export function makeChatMessageId() {
  try {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  } catch { /* môi trường cũ */ }
  return `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

// Parse chapters.content: JSON array hợp lệ -> mảng message đã chuẩn hoá;
// không phải JSON (chương văn xuôi) -> [].
export function parseChatContent(content) {
  try {
    const parsed = typeof content === 'string' ? JSON.parse(content) : content;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((m) => m && typeof m === 'object' && typeof m.text === 'string')
      .map((m) => ({
        id: m.id || makeChatMessageId(),
        type: ['dialogue', 'narrator', 'system'].includes(m.type) ? m.type : 'dialogue',
        character_id: m.character_id || null,
        text: String(m.text).normalize('NFC'),
      }));
  } catch {
    return [];
  }
}

// Serialize danh sách thoại -> chuỗi JSON lưu chapters.content (bỏ tin rỗng).
export function serializeChatContent(messages) {
  const list = (messages ?? [])
    .map((m) => ({
      id: m.id || makeChatMessageId(),
      type: ['dialogue', 'narrator', 'system'].includes(m.type) ? m.type : 'dialogue',
      character_id: m.type === 'dialogue' ? (m.character_id || null) : null,
      text: String(m.text ?? '').normalize('NFC').trim(),
    }))
    .filter((m) => m.text.length > 0);
  return JSON.stringify(list);
}

// Chuyển mảng thoại thành văn bản đọc tự nhiên cho Audio TTS:
// thoại nhân vật -> "[Tên nhân vật]: [Lời thoại]", dẫn chuyện/hệ thống -> nguyên văn.
// Bỏ emoji khỏi văn bản ở tầng hiển thị (không sửa dữ liệu gốc): tiêu đề /
// mô tả card (#133, chuyển về utils từ #136 để trang đọc dùng cho thẻ trích
// dẫn) — gồm cả biến thể VS16 + nối ZWJ.
export function stripCardEmoji(text) {
  return String(text ?? '')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function chatMessagesToText(messages, charactersById) {
  return (messages ?? [])
    .map((m) => {
      const text = String(m.text ?? '').trim();
      if (!text) return '';
      if (m.type === 'dialogue') {
        const name = charactersById?.get?.(m.character_id)?.name || 'Nhân vật';
        return `${name}: ${text}`;
      }
      return text;
    })
    .filter(Boolean)
    .join('\n');
}

// ============================================================
// ẢNH BÌA — kiểm tra & nén ngay trên trình duyệt trước khi upload
// Giới hạn đã chốt: JPG / PNG / WebP, tối đa 2MB, thu về ≤800px.
// ============================================================
export const COVER_MAX_BYTES = 2 * 1024 * 1024; // 2MB
export const COVER_TYPES = /^image\/(jpeg|png|webp)$/;
export const COVER_MAX_DIM = 800;

// Trả về chuỗi lỗi (hoặc null nếu hợp lệ)
export function validateCoverFile(file) {
  if (!COVER_TYPES.test(file.type)) return 'Ảnh bìa chỉ chấp nhận định dạng JPG, PNG hoặc WebP.';
  if (file.size > COVER_MAX_BYTES) return 'Ảnh bìa tối đa 2MB. Vui lòng chọn ảnh nhỏ hơn.';
  return null;
}

// Nén ảnh: thu nhỏ về tối đa `maxDim`px cạnh dài, xuất JPEG (nền trắng
// cho PNG trong suốt). Trả về Promise<Blob>.
export function compressImage(file, maxDim = COVER_MAX_DIM, quality = 0.82) {
  const invalid = validateCoverFile(file);
  if (invalid) return Promise.reject(new Error(invalid));

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff'; // nền trắng cho PNG trong suốt
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);

      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error('Không xử lý được ảnh. Vui lòng thử ảnh khác.'));
            return;
          }
          resolve(blob);
        },
        'image/jpeg',
        quality,
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Không đọc được ảnh. File có thể bị hỏng.'));
    };

    img.src = url;
  });
}

// Định dạng dung lượng cho UI ("320 KB", "1.2 MB")
export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// ============================================================
// THÔNG TIN TRUYỆN — danh sách dùng chung (admin + trang chủ)
// ============================================================
export const GENRES = ['Tiên hiệp', 'Đô thị', 'Ngôn tình', 'Huyền huyễn', 'Kiếm hiệp', 'Tự sáng tác', 'Khác'];

// ------------------------------------------------------------
// Danh mục TAG CHUẨN phân nhóm dùng chung toàn trang (#131):
// bộ chọn chip trong Phòng Sáng Tác, lọc nhanh ở trang chủ và
// chuẩn hóa mọi tag nhập tự do về đúng tên chuẩn. Không emoji.
// ------------------------------------------------------------
export const CURATED_TAG_GROUPS = [
  { name: 'Tình cảm & CP', tags: ['Yuri', 'Yaoi', 'Ngôn tình', 'Không CP', 'Harem', 'Thanh mai trúc mã'] },
  { name: 'Nhân vật & Bàn tay vàng', tags: ['Yandere', 'Tsundere', 'Nữ cường', 'Phản diện', 'Hệ thống', 'Trọng sinh', 'Xuyên không', 'Tổng tài'] },
  { name: 'Bối cảnh & Sắc thái', tags: ['Học đường', 'Cổ đại', 'Mạt thế', 'Linh dị', 'Ngọt sủng', 'Ngược', 'Hài hước', 'Tâm lý', 'Trinh thám'] },
];
export const CURATED_TAGS = CURATED_TAG_GROUPS.flatMap((g) => g.tags);
// Tag nổi bật hiển thị trước ở hàng lọc nhanh trang chủ (#131); bấm
// "Xem tất cả tag" sẽ mở rộng đủ danh mục chuẩn ở trên.
export const FEATURED_TAGS = ['Yuri', 'Yaoi', 'Yandere', 'Hệ thống', 'Trọng sinh', 'Xuyên không', 'Học đường', 'Ngọt sủng', 'Ngược', 'Linh dị'];

// Biến thể đồng nghĩa / viết thường / không dấu -> tên tag chuẩn
const TAG_SYNONYMS = {
  'bách hợp': 'Yuri', 'bach hop': 'Yuri', 'gl': 'Yuri', 'girl love': 'Yuri', 'girls love': 'Yuri',
  'đam mỹ': 'Yaoi', 'dam my': 'Yaoi', 'bl': 'Yaoi', 'boy love': 'Yaoi', 'boys love': 'Yaoi',
  'he thong': 'Hệ thống', 'system': 'Hệ thống',
  'trong sinh': 'Trọng sinh', 'rebirth': 'Trọng sinh',
  'xuyen khong': 'Xuyên không', 'transmigration': 'Xuyên không',
  'khong cp': 'Không CP', 'ngon tinh': 'Ngôn tình', 'thanh mai truc ma': 'Thanh mai trúc mã',
  'nu cuong': 'Nữ cường', 'phan dien': 'Phản diện', 'tong tai': 'Tổng tài',
  'hoc duong': 'Học đường', 'co dai': 'Cổ đại', 'mat the': 'Mạt thế', 'linh di': 'Linh dị',
  'ngot sung': 'Ngọt sủng', 'nguoc': 'Ngược', 'hai huoc': 'Hài hước',
  'tam ly': 'Tâm lý', 'trinh tham': 'Trinh thám',
};
const TAG_CANONICAL_MAP = (() => {
  const map = new Map();
  for (const t of CURATED_TAGS) map.set(t.toLowerCase(), t);
  for (const [k, v] of Object.entries(TAG_SYNONYMS)) map.set(k, v);
  return map;
})();

// Chuẩn hóa 1 tag: trim + gộp khoảng trắng thừa, ánh xạ biến thể đồng
// nghĩa/viết thường về tên chuẩn; tag tự do giữ nguyên chữ nhưng viết
// hoa chữ cái đầu. Trả '' nếu rỗng (#131).
export function canonicalStoryTag(tag) {
  const cleaned = String(tag ?? '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  return TAG_CANONICAL_MAP.get(cleaned.toLowerCase())
    || cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

// Chuẩn hóa danh sách tag của 1 truyện (#131): nhận chuỗi (cách nhau dấu
// phẩy) hoặc mảng, ánh xạ về tên chuẩn, loại trùng (không phân biệt
// hoa/thường + đồng nghĩa cùng đích), giới hạn tối đa 6 tag/truyện.
export function normalizeStoryTags(rawTags) {
  const parts = Array.isArray(rawTags) ? rawTags : String(rawTags ?? '').split(/[,\uff0c]/);
  const out = [];
  const seen = new Set();
  for (const part of parts) {
    const canonical = canonicalStoryTag(part);
    if (!canonical) continue;
    const key = canonical.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(canonical);
    if (out.length >= 6) break;
  }
  return out;
}

// ------------------------------------------------------------
// progress_status trong DB là enum tiếng Anh theo CHECK constraint
// stories_progress_status_check: 'ongoing' | 'completed' | 'paused'.
// UI luôn hiển thị tiếng Việt; dữ liệu legacy tiếng Việt cũng map được.
// ------------------------------------------------------------
const PROGRESS_LABELS = {
  ongoing: { label: 'Đang ra', cls: 'bg-[#b85c48]/90' },
  completed: { label: 'Hoàn thành', cls: 'bg-emerald-600/90' },
  paused: { label: 'Tạm dừng', cls: 'bg-stone-500/90' },
};

const PROGRESS_LEGACY = {
  'đang ra': 'ongoing',
  'đang tiến hành': 'ongoing',
  'hoàn thành': 'completed',
  'hoàn tất': 'completed',
  full: 'completed',
  'tạm dừng': 'paused',
  'tạm hoãn': 'paused',
};

// Chuỗi bất kỳ -> giá trị enum hợp lệ cho DB ('' nếu không nhận diện được)
export function toProgressValue(value) {
  const key = (value || '').trim().toLowerCase();
  if (key in PROGRESS_LABELS) return key;
  return PROGRESS_LEGACY[key] || '';
}

// Giá trị DB/legacy -> { label tiếng Việt, class màu badge }
export function progressInfo(value) {
  return PROGRESS_LABELS[toProgressValue(value)] || { label: (value || '').trim(), cls: 'bg-stone-500/90' };
}

// Định dạng lượt xem: 930 -> "930", 12400 -> "12.4k", 1300000 -> "1.3M"
export function formatViews(n) {
  const v = Number(n) || 0;
  if (v < 1000) return String(v);
  if (v < 1_000_000) return `${(v / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return `${(v / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
}

// Thời gian tương đối cho bình luận ("vừa xong", "5 phút trước", ...)
export function timeAgo(dateStr) {
  const then = new Date(dateStr).getTime();
  if (Number.isNaN(then)) return '';
  const diff = Math.max(0, Date.now() - then);
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'vừa xong';
  if (minutes < 60) return `${minutes} phút trước`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} giờ trước`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} ngày trước`;
  return new Date(dateStr).toLocaleDateString('vi-VN');
}

// ============================================================
// TỦ SÁCH (localStorage) — Theo dõi / Đề cử / Tiến độ đọc dở
// - tvc_follows:   [{id,title,cover_url,author_name,genre,progress_status,at}]
// - tvc_nominated: [storyId]
// - tvc_progress:  { [storyId]: {chapterId, chapterNumber, storyTitle, ...} }
// ============================================================
const FOLLOWS_KEY = 'tvc_follows';
const NOMINATED_KEY = 'tvc_nominated';
const PROGRESS_KEY = 'tvc_progress';

function readJson(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return value ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

export function getFollows() {
  return readJson(FOLLOWS_KEY, []);
}

export function isFollowed(id) {
  return getFollows().some((s) => s.id === id);
}

// Thêm/bỏ theo dõi; trả về true nếu giờ đang theo dõi
export function toggleFollow(story) {
  const list = getFollows();
  const i = list.findIndex((s) => s.id === story.id);
  if (i >= 0) {
    list.splice(i, 1);
  } else {
    list.unshift({
      id: story.id,
      title: story.title || '',
      cover_url: story.cover_url || '',
      author_name: story.author_name || '',
      genre: story.genre || '',
      progress_status: story.progress_status || '',
      at: Date.now(),
    });
  }
  writeJson(FOLLOWS_KEY, list);
  return i < 0;
}

export function removeFollow(id) {
  writeJson(FOLLOWS_KEY, getFollows().filter((s) => s.id !== id));
}

export function isNominated(id) {
  return readJson(NOMINATED_KEY, []).includes(id);
}

// Bật/tắt đề cử; trả về true nếu giờ đã đề cử
export function toggleNominated(id) {
  const list = readJson(NOMINATED_KEY, []);
  const i = list.indexOf(id);
  if (i >= 0) list.splice(i, 1);
  else list.push(id);
  writeJson(NOMINATED_KEY, list);
  return i < 0;
}

export function getReadingProgress() {
  return readJson(PROGRESS_KEY, {});
}

export function getProgressFor(storyId) {
  return getReadingProgress()[storyId] || null;
}

// Lưu chương đang đọc dở (gọi từ read.js khi mở chương)
export function saveProgress(story, chapter) {
  if (!story?.id || !chapter?.id) return;
  const map = getReadingProgress();
  map[story.id] = {
    chapterId: chapter.id,
    chapterNumber: chapter.chapter_number,
    storyTitle: story.title || '',
    cover_url: story.cover_url || '',
    author_name: story.author_name || '',
    genre: story.genre || '',
    progress_status: story.progress_status || '',
    at: Date.now(),
  };
  writeJson(PROGRESS_KEY, map);
}

// ============================================================
// DANH HIỆU CẤP BẬC — tính tự động từ thành tích thật (Quyết định #74)
// Không lưu thêm điểm/cột nào: Tác giả theo TỔNG SỐ CHƯƠNG đã đăng;
// Độc giả theo tổng số chương đã lưu đọc trong Tủ sách (theo chương xa
// nhất của từng truyện có tiến độ). Trả về { name, min, count,
// nextName, nextAt, remaining, progress 0..1 } để hiển thị huy hiệu +
// thanh tiến độ thăng cấp.
// ============================================================

function rankForCount(tiersAsc, count) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  let idx = 0;
  tiersAsc.forEach((t, i) => { if (n >= t.min) idx = i; });
  const cur = tiersAsc[idx];
  const next = tiersAsc[idx + 1] || null;
  return {
    name: cur.name,
    min: cur.min,
    count: n,
    nextName: next?.name || null,
    nextAt: next ? next.min : null,
    remaining: next ? Math.max(0, next.min - n) : 0,
    progress: next
      ? Math.min(1, Math.max(0, (n - cur.min) / (next.min - cur.min)))
      : 1,
  };
}

// Danh hiệu Tác giả theo tổng số chương đã đăng (0 / 1-2 / 3-9 / 10-24 / 25+)
export function getAuthorRank(totalChapters) {
  return rankForCount([
    { min: 0, name: 'Mới Nhập Môn' },
    { min: 1, name: 'Tập Sự Bút Nghiên' },
    { min: 3, name: 'Tân Tú Văn Đàn' },
    { min: 10, name: 'Diệu Bút Sinh Hoa' },
    { min: 25, name: 'Đại Tông Sư' },
  ], totalChapters);
}

// Danh hiệu Độc giả theo số chương đã lưu đọc trong Tủ sách (0-4 / 5-19 / 20+)
export function getReaderRank(savedChapters) {
  return rankForCount([
    { min: 0, name: 'Thư Sinh Tập Đọc' },
    { min: 5, name: 'Mọt Sách Chính Hiệu' },
    { min: 20, name: 'Tri Âm Văn Đàn' },
  ], savedChapters);
}

// Ngày đăng DD/MM/YYYY ('' nếu thiếu/ sai định dạng)
export function formatDate(value) {
  if (!value) return '';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('vi-VN');
}
