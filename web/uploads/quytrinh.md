# QUY TRÌNH XÂY DỰNG WEB ĐỌC TRUYỆN CHỮ

## 1. Kiến trúc & Công nghệ
- **Frontend:** HTML5, Tailwind CSS (qua CDN), JavaScript thuần (ES Modules) để dễ chạy trực tiếp và deploy lên Vercel/GitHub Pages mà không cần build phức tạp.
- **Backend & Database:** Supabase JS SDK v2 (`@supabase/supabase-js`).
- **Thông số kết nối:** Sử dụng `PROJECT_URL` và `PUBLISHABLE_KEY` (`sb_publishable_...`).

## 2. Cấu trúc Database (Đã tạo sẵn trên Supabase)
- `profiles`: `id` (uuid), `email` (text), `role` ('admin' | 'author' | 'reader'), `is_approved` (boolean), `requested_author` (boolean).
- `stories`: `id` (uuid), `title` (text), `description` (text), `cover_url` (text), `author_id` (uuid), `status` ('pending' | 'published').
- `chapters`: `id` (uuid), `story_id` (uuid), `chapter_number` (int), `title` (text), `content` (text).

## 3. Phân quyền & Luồng hoạt động (User Flows)
1. **Độc giả (Guest / Reader):**
   - Xem danh sách truyện có `status = 'published'` ở trang chủ, tìm kiếm theo tên truyện.
   - Bấm vào truyện -> Xem giới thiệu + danh sách chương -> Bấm đọc chương.
   - Trang đọc truyện hỗ trợ: Chuyển chương Trước/Sau, Đổi màu nền (Trắng / Vàng giấy / Tối), Tăng/Giảm cỡ chữ (lưu tùy chọn vào `localStorage`).
2. **Xin quyền Tác giả (Author Request):**
   - Người dùng đăng ký/đăng nhập bằng Email & Password qua Supabase Auth.
   - Vào trang Cá nhân (`profile.html`), nếu `is_approved = false`, hiển thị nút **"Gửi yêu cầu làm Tác giả"**. Khi bấm, cập nhật `requested_author = true`.
3. **Quản trị viên (Admin - Dashboard):**
   - Chỉ tài khoản có `role = 'admin'` mới truy cập được trang quản trị (`admin.html`).
   - Tab 1 (Duyệt Tác giả): Liệt kê các user có `requested_author = true` và `is_approved = false`. Admin bấm **"Duyệt"** -> Cập nhật `role = 'author'`, `is_approved = true`.
   - Tab 2 (Quản lý Truyện): Admin và Author đã duyệt (`is_approved = true`) có thể tạo truyện mới, thêm chương mới, sửa hoặc xóa truyện của mình (Admin xóa/sửa được mọi truyện).
