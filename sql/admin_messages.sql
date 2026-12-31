-- ============================================================
-- sql/admin_messages.sql — Hộp thư "Nhắn với Admin" + Chuông thông báo
-- Chạy 1 lần trong Supabase → SQL Editor (quyết định #63).
-- Yêu cầu: public.is_admin() (đã định nghĩa ở mục 4.1 quytrinh.md)
--          và bảng public.notifications (sql/notifications_events.sql).
-- ============================================================

create table if not exists public.admin_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users(id) on delete cascade,
  sender_name text not null default '',
  subject text not null,
  content text not null,
  admin_reply text,
  status text not null default 'open' check (status in ('open', 'replied')),
  created_at timestamptz not null default now()
);

create index if not exists admin_messages_sender_created_idx
  on public.admin_messages (sender_id, created_at desc);
create index if not exists admin_messages_status_created_idx
  on public.admin_messages (status, created_at desc);

alter table public.admin_messages enable row level security;

-- Thành viên đăng nhập: INSERT tin nhắn của chính mình
drop policy if exists admin_messages_insert_own on public.admin_messages;
create policy admin_messages_insert_own on public.admin_messages
  for insert with check (auth.uid() = sender_id);

-- Thành viên: SELECT tin của chính mình; Admin: SELECT tất cả
drop policy if exists admin_messages_select_own_or_admin on public.admin_messages;
create policy admin_messages_select_own_or_admin on public.admin_messages
  for select using (auth.uid() = sender_id or public.is_admin());

-- Admin: UPDATE (trả lời) tất cả tin nhắn
drop policy if exists admin_messages_update_admin on public.admin_messages;
create policy admin_messages_update_admin on public.admin_messages
  for update using (public.is_admin()) with check (public.is_admin());

-- Admin: DELETE tất cả tin nhắn
drop policy if exists admin_messages_delete_admin on public.admin_messages;
create policy admin_messages_delete_admin on public.admin_messages
  for delete using (public.is_admin());

-- ============================================================
-- RPC lấy danh sách user_id của Admin để ghi thông báo Chuông.
-- security definer -> không cần mở quyền SELECT toàn bảng profiles
-- cho người dùng thường (giữ nguyên RLS profiles_select_own_or_admin).
-- ============================================================
create or replace function public.get_admin_user_ids()
returns table (id uuid)
language sql stable security definer set search_path = public as $$
  select p.id from public.profiles p where p.role = 'admin';
$$;

grant execute on function public.get_admin_user_ids() to authenticated, anon;
