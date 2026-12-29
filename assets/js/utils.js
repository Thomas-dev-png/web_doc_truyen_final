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
