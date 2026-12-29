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
