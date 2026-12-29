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

// Ngày đăng DD/MM/YYYY ('' nếu thiếu/ sai định dạng)
export function formatDate(value) {
  if (!value) return '';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('vi-VN');
}
