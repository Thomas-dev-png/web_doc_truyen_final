-- ============================================================
-- sql/chapter_likes_and_comments.sql — Thả tim & bình luận theo chương (#81)
-- Chạy 1 lần trong Supabase → SQL Editor. File này idempotent (chạy lại
-- an toàn): bổ sung chapter_likes, comments.chapter_id và
-- notifications.chapter_id để Chuông tác giả mở thẳng đúng chương.
-- Lưu ý: public.is_admin() phải đã tồn tại (xem quytrinh.md mục 4.1).
-- ============================================================

-- 1) comments.chapter_id (nullable): null = bình luận cấp truyện như cũ,
--    có giá trị = bình luận thuộc riêng 1 chương của truyện.
alter table public.comments
  add column if not exists chapter_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'comments_chapter_id_fkey'
  ) then
    alter table public.comments
      add constraint comments_chapter_id_fkey
      foreign key (chapter_id) references public.chapters(id) on delete cascade;
  end if;
exception
  when undefined_table then null; -- bảng comments chưa tồn tại ở môi trường này
end $$;

create index if not exists comments_chapter_created_idx
  on public.comments (chapter_id, created_at desc)
  where chapter_id is not null;

-- 2) chapter_likes: mỗi user tối đa 1 lượt thích / chương (PK kép).
create table if not exists public.chapter_likes (
  chapter_id uuid not null references public.chapters(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (chapter_id, user_id)
);

create index if not exists chapter_likes_user_idx
  on public.chapter_likes (user_id);

alter table public.chapter_likes enable row level security;

-- 3) RLS chapter_likes:
--    - SELECT: công khai (ai cũng thấy tổng lượt thích; trạng thái của
--      chính mình được lọc thêm bằng user_id ở client).
--    - INSERT: chỉ chính chủ (user_id = auth.uid()).
--    - DELETE: chỉ chính chủ (thu hồi lượt thích của mình).
drop policy if exists chapter_likes_select_public on public.chapter_likes;
create policy chapter_likes_select_public on public.chapter_likes
  for select using (true);

drop policy if exists chapter_likes_insert_own on public.chapter_likes;
create policy chapter_likes_insert_own on public.chapter_likes
  for insert with check (auth.uid() = user_id);

drop policy if exists chapter_likes_delete_own on public.chapter_likes;
create policy chapter_likes_delete_own on public.chapter_likes
  for delete using (auth.uid() = user_id);

-- 4) notifications.chapter_id (nullable, #81): thông báo thả tim/bình luận
--    chương gắn thêm chương bị nhắc để bấm Chuông mở thẳng
--    read.html?id={story_id}&chapter={chapter_id}.
--    Thiếu cột này code tự gửi lại không kèm chapter_id (vẫn mở trang truyện).
alter table public.notifications
  add column if not exists chapter_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'notifications_chapter_id_fkey'
  ) then
    alter table public.notifications
      add constraint notifications_chapter_id_fkey
      foreign key (chapter_id) references public.chapters(id) on delete set null;
  end if;
exception
  when undefined_table then null; -- bảng notifications chưa tồn tại ở môi trường này
end $$;

create index if not exists notifications_chapter_idx
  on public.notifications (chapter_id)
  where chapter_id is not null;

-- Ghi chú:
-- - comments giữ nguyên RLS có sẵn (sql/comments.sql): đọc công khai,
--   insert chỉ chính chủ, xóa bởi chủ bình luận hoặc admin. Bình luận
--   chương dùng chung chính sách này, chỉ thêm điều kiện lọc chapter_id.
-- - notifications giữ nguyên CHECK type hiện có ('comment' | 'rating' |
--   'author_approved' | 'system'); thông báo tương tác chương dùng
--   type='comment' và nhận diện qua title/chapter_id ở layout.js.
