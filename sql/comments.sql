-- ============================================================
-- sql/comments.sql — Bảng bình luận + RLS policies
-- Chạy 1 lần trong Supabase → SQL Editor (nếu chưa có bảng comments).
-- LƯU Ý: schema này khớp với code trong assets/js/api.js (fetchComments /
-- createComment). Nếu bảng comments của bạn đã có với tên cột khác,
-- hãy chỉnh SELECT/INSERT trong api.js cho khớp thay vì chạy file này.
-- ============================================================

-- 1) Bảng comments (nếu đã tạo rồi thì bỏ qua khối này)
create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references public.stories(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  email text,
  content text not null,
  created_at timestamptz not null default now()
);

create index if not exists comments_story_created_idx
  on public.comments (story_id, created_at desc);

alter table public.comments enable row level security;

-- 2) Ai cũng ĐỌC được bình luận (kể cả khách chưa đăng nhập)
drop policy if exists comments_select_public on public.comments;
create policy comments_select_public on public.comments
  for select using (true);

-- 3) Chỉ người ĐÃ ĐĂNG NHẬP được viết bình luận và chỉ viết với user_id của mình
drop policy if exists comments_insert_own on public.comments;
create policy comments_insert_own on public.comments
  for insert with check (auth.uid() = user_id);

-- 4) Xóa: chủ bình luận hoặc admin (dùng lại hàm is_admin có sẵn)
drop policy if exists comments_delete_owner_or_admin on public.comments;
create policy comments_delete_owner_or_admin on public.comments
  for delete using (user_id = auth.uid() or public.is_admin());

-- Ghi chú:
-- - Không có policy update: bình luận đăng rồi không sửa được (v1).
-- - user_id được kiểm bằng auth.uid() nên client không thể giả mạo danh tính.
