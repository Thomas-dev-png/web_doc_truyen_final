-- ============================================================
-- sql/follows.sql — Theo dõi truyện (dùng gửi thông báo "Chương mới")
-- Chạy 1 lần trong Supabase → SQL Editor (quyết định #61).
-- ============================================================

create table if not exists public.follows (
  user_id uuid not null references auth.users(id) on delete cascade,
  story_id uuid not null references public.stories(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, story_id)
);

create index if not exists follows_story_id_idx on public.follows (story_id);

alter table public.follows enable row level security;

-- Đọc: chính mình, tác giả truyện (để gửi thông báo chương mới) hoặc admin
drop policy if exists follows_select_own_or_author_or_admin on public.follows;
create policy follows_select_own_or_author_or_admin on public.follows
  for select using (
    auth.uid() = user_id
    or public.is_admin()
    or exists (select 1 from public.stories s
               where s.id = follows.story_id and s.author_id = auth.uid())
  );

-- Ghi / bỏ theo dõi: chỉ chính mình
drop policy if exists follows_insert_own on public.follows;
create policy follows_insert_own on public.follows
  for insert with check (auth.uid() = user_id);

drop policy if exists follows_delete_own on public.follows;
create policy follows_delete_own on public.follows
  for delete using (auth.uid() = user_id);
