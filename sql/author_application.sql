-- ============================================================
-- sql/author_application.sql — Phiếu Đăng Ký Quyền Tác Giả (#97)
-- Idempotent: chạy lại bao nhiêu lần cũng được trong Supabase SQL Editor.
--
-- Thêm cột jsonb `author_application` vào public.profiles để lưu phiếu
-- đăng ký 30 giây của thành viên thường, gồm các trường:
--   pen_name       — bút danh dự kiến
--   primary_genre  — thể loại sở trường
--   source_type    — original | translated | collected
--   pitch          — đôi lời giới thiệu / ý tưởng bộ truyện đầu tay
--   social_link    — liên kết mạng xã hội (tùy chọn)
--   committed      — đã tích cam kết (luôn true khi gửi hợp lệ)
--   submitted_at   — mốc gửi hồ sơ (ISO 8601)
--
-- Trạng thái chờ duyệt vẫn dùng cột requested_author hiện có; Admin xem
-- phiếu trong tab "Đang chờ duyệt" và gửi kèm lý do khi Từ chối qua
-- Chuông thông báo (public.notifications, không cần thêm cột).
-- ============================================================

alter table public.profiles
  add column if not exists author_application jsonb default null;

comment on column public.profiles.author_application
  is 'Phiếu đăng ký quyền Tác giả (#97): {pen_name, primary_genre, source_type, pitch, social_link, committed, submitted_at}';
