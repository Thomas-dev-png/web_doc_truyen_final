-- ============================================================
-- sql/notifications_events.sql — Chuông thông báo + Sự kiện tùy chỉnh
-- Chạy 1 lần trong Supabase → SQL Editor.
-- Bổ sung cho mục 4.8 (Thông báo Chuông) + 4.9 (Sự kiện tùy chỉnh) trong quytrinh.md.
-- Lưu ý: bảng site_settings đã tạo ở sql/visit_logs_site_settings.sql.
-- ============================================================

-- 1) Bảng notifications — thông báo cộng đồng (chuông header)
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  story_id uuid references public.stories(id) on delete cascade,
  type text not null default 'comment'
    check (type in ('comment', 'rating', 'author_approved', 'system')),
  title text not null,
  message text not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists notifications_user_created_idx
  on public.notifications (user_id, created_at desc);
create index if not exists notifications_user_read_idx
  on public.notifications (user_id, is_read);

alter table public.notifications enable row level security;

-- 2) Ai cũng được INSERT (client tạo thông báo ở 3 sự kiện: bình luận,
--    đánh giá sao, duyệt tác giả). Không cho update/delete ngoài chính chủ.
drop policy if exists notifications_insert_public on public.notifications;
create policy notifications_insert_public on public.notifications
  for insert with check (true);

-- 3) Đọc: chính chủ hoặc admin (RLS select own/admin)
drop policy if exists notifications_select_own on public.notifications;
create policy notifications_select_own on public.notifications
  for select using (auth.uid() = user_id or public.is_admin());

-- 4) Đánh dấu đã đọc: chỉ chính chủ (is_read = true)
drop policy if exists notifications_update_own_read on public.notifications;
create policy notifications_update_own_read on public.notifications
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 5) Xóa: chính chủ hoặc admin
drop policy if exists notifications_delete_owner_or_admin on public.notifications;
create policy notifications_delete_owner_or_admin on public.notifications
  for delete using (user_id = auth.uid() or public.is_admin());

-- ============================================================
-- Realtime: phát sự kiện INSERT trên notifications để Header cập nhật
-- chấm đỏ tức thì + popup thông báo thiết bị (PWA, quyết định #66).
-- Bọc DO-block để chạy lại không lỗi khi bảng đã có trong publication.
-- ============================================================
do $$
begin
  alter publication supabase_realtime add table public.notifications;
exception
  when duplicate_object then null;  -- đã có trong publication
  when undefined_object then null;  -- môi trường chưa có publication này
end $$;

-- ============================================================
-- Thông báo hệ thống toàn thành viên (quyết định #67):
-- Admin lưu "Thanh thông báo toàn trang" kèm checkbox gửi Chuông ->
-- RPC broadcast_notification chèn 1 dòng notifications type='system'
-- cho mỗi thành viên (trừ chính Admin đang gửi), trả về số dòng đã gửi.
-- ============================================================

-- Mở rộng CHECK cho các DB đã tạo bảng từ trước (thêm giá trị 'system').
do $$
begin
  alter table public.notifications drop constraint if exists notifications_type_check;
  alter table public.notifications add constraint notifications_type_check
    check (type in ('comment', 'rating', 'author_approved', 'system'));
exception
  when undefined_table then null;  -- bảng chưa tồn tại ở môi trường này
end $$;

create or replace function public.broadcast_notification(
  p_title text,
  p_message text,
  p_exclude_self boolean default true
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer := 0;
begin
  if not public.is_admin() then
    raise exception 'Chỉ Admin mới được gửi thông báo toàn hệ thống';
  end if;

  insert into public.notifications (user_id, story_id, type, title, message)
  select p.id, null, 'system', p_title, p_message
  from public.profiles p
  where coalesce(p_exclude_self, true) = false
     or p.id <> auth.uid();

  get diagnostics v_count = row_count;
  return v_count;
end $$;

grant execute on function public.broadcast_notification(text, text, boolean) to authenticated;

-- ============================================================
-- site_settings: key 'active_event' — cấu hình sự kiện tùy chỉnh
-- (bảng site_settings đã có policy: select public, write admin)
-- value JSON = {
--   "enabled": true,
--   "name": "Đua Top Tác Giả Tuần",
--   "description": "Thể lệ sự kiện...",
--   "prize": "Phần thưởng...",
--   "end_date": "2027-01-31",
--   "tag": "EventTuan1"   -- tag tham gia (tùy chọn)
-- }
-- ============================================================

-- ============================================================
-- Ghi chú:
-- - Nếu hàm public.is_admin() chưa có, tạo trước:
--   create or replace function public.is_admin() returns boolean
--     language sql security definer as $$
--     select exists (select 1 from public.profiles p
--                   where p.id = auth.uid() and p.role = 'admin');
--   $$;
-- - Cột tags (TEXT[]) trên public.stories: đã có theo yêu cầu —
--   nếu DB chưa có, chạy:
--   alter table public.stories add column if not exists tags text[] default '{}';
-- - Tag được ghi ở client đã trim + chống trùng + tối đa 6 tag/truyện.
