-- ============================================================
-- sql/chat_stories.sql — Truyện Chat kiểu NovelToon (quyết định #72)
-- - stories.story_type: 'novel' (truyện chữ truyền thống) | 'chat' (hội thoại)
-- - public.story_characters: dàn nhân vật của truyện chat
--   (tên + vị trí bong bóng trái/phải + màu nền bong bóng).
-- - Nội dung chương chat được lưu ở chapters.content dưới dạng chuỗi JSON:
--   mảng [{ id, type: 'dialogue'|'narrator'|'system', character_id, text }]
-- Chạy file này 1 lần trên Supabase (SQL Editor) trước khi dùng tính năng.
-- ============================================================

-- 1) Cột định dạng truyện + CHECK ('novel' | 'chat'), mặc định 'novel'
alter table public.stories
  add column if not exists story_type text not null default 'novel';

do $$
begin
  alter table public.stories drop constraint if exists stories_story_type_check;
  alter table public.stories add constraint stories_story_type_check
    check (story_type in ('novel', 'chat'));
exception
  when undefined_table then null;  -- bảng stories chưa tồn tại ở môi trường này
end $$;

-- 2) Bảng dàn nhân vật của truyện chat
create table if not exists public.story_characters (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references public.stories(id) on delete cascade,
  name text not null,
  side text not null default 'left' check (side in ('left', 'right')),
  color text not null default '#b85c48',
  avatar_url text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists story_characters_story_idx
  on public.story_characters (story_id, sort_order, created_at);

-- Nâng cấp #77: thêm cột ảnh đại diện nhân vật cho DB đã tạo bảng ở đợt #72
alter table public.story_characters add column if not exists avatar_url text;

-- 3) RLS: đọc công khai (dàn nhân vật hiển thị cùng truyện);
--    thêm/sửa/xóa chỉ tác giả của truyện hoặc Admin.
alter table public.story_characters enable row level security;

drop policy if exists story_characters_select_public on public.story_characters;
create policy story_characters_select_public on public.story_characters
  for select using (true);

drop policy if exists story_characters_insert_owner on public.story_characters;
create policy story_characters_insert_owner on public.story_characters
  for insert with check (
    public.is_admin()
    or exists (
      select 1 from public.stories s
      where s.id = story_id and s.author_id = auth.uid()
    )
  );

drop policy if exists story_characters_update_owner on public.story_characters;
create policy story_characters_update_owner on public.story_characters
  for update using (
    public.is_admin()
    or exists (
      select 1 from public.stories s
      where s.id = story_id and s.author_id = auth.uid()
    )
  )
  with check (
    public.is_admin()
    or exists (
      select 1 from public.stories s
      where s.id = story_id and s.author_id = auth.uid()
    )
  );

drop policy if exists story_characters_delete_owner on public.story_characters;
create policy story_characters_delete_owner on public.story_characters
  for delete using (
    public.is_admin()
    or exists (
      select 1 from public.stories s
      where s.id = story_id and s.author_id = auth.uid()
    )
  );
