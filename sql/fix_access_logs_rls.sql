-- ============================================================
-- sql/fix_access_logs_rls.sql — Decision #86: sửa lỗi Lịch sử truy cập
-- (visit_logs) chỉ ghi nhận Admin, bỏ sót Thành viên & Khách vãng lai.
-- Idempotent — chạy bao nhiêu lần cũng được trong Supabase → SQL Editor.
--
-- NGUYÊN NHÂN LỖI (đã sửa kèm ở assets/js/api.js):
--   recordVisitLog() từng insert kèm `.select('id')` (RETURNING). PostgREST
--   đòi quyền SELECT trên hàng vừa chèn để trả về, mà SELECT của visit_logs
--   chỉ mở cho Admin -> insert của Khách (anon) và Thành viên (authenticated
--   thường) bị lỗi + rollback toàn bộ, chỉ Admin ghi được log.
--   Bản sửa phía client: bỏ hẳn RETURNING khi ghi log (ghi "bắn là quên").
--
-- File này củng cố phía DB cho chắc chắn trên mọi môi trường:
--   1) Bảng visit_logs + index (tạo mới nếu chưa có).
--   2) RLS: INSERT cho anon + authenticated (mọi lượt truy cập đều ghi
--      được, kể cả khách user_id = null); SELECT/DELETE chỉ Admin
--      (public.is_admin()).
--   3) GRANT tường minh: bảng tạo bằng SQL thuần không tự có quyền theo
--      role anon/authenticated — thiếu grant thì PostgREST trả
--      "permission denied" trước cả khi xét RLS policy.
--   4) RPC get_visit_stats() cho 4 thẻ KPI (toàn bộ bản ghi, không lọc
--      theo người dùng hiện tại).
-- ============================================================

-- 0) Hàm phân quyền dùng chung (tạo mới nếu chưa có)
create or replace function public.is_admin()
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin'
  );
$$;

-- 1) Bảng nhật ký truy cập (tên kỹ thuật: visit_logs)
create table if not exists public.visit_logs (
  id uuid primary key default gen_random_uuid(),
  session_id text not null,               -- id phiên ngẫu nhiên (1 session = 1 id)
  user_id uuid references auth.users(id) on delete cascade,  -- null = khách vãng lai
  display_name text,                      -- tên hiển thị nếu đăng nhập, "Khách vãng lai" nếu không
  page_path text not null,                -- đường dẫn trang (kể cả query)
  page_title text,                        -- tiêu đề trang
  device_type text not null default 'Desktop' check (device_type in ('Mobile', 'Desktop')),
  referrer text,                          -- nguồn truy cập (document.referrer)
  created_at timestamptz not null default now()
);

create index if not exists visit_logs_created_idx
  on public.visit_logs (created_at desc);
create index if not exists visit_logs_session_idx
  on public.visit_logs (session_id);
create index if not exists visit_logs_path_idx
  on public.visit_logs (page_path);
create index if not exists visit_logs_user_idx
  on public.visit_logs (user_id);

alter table public.visit_logs enable row level security;

-- 2) INSERT: anon + authenticated (khách lẫn thành viên đều ghi được)
drop policy if exists visit_logs_insert_public on public.visit_logs;
create policy visit_logs_insert_public on public.visit_logs
  for insert to anon, authenticated
  with check (true);

-- 3) SELECT: chỉ Admin đọc nhật ký
drop policy if exists visit_logs_select_admin on public.visit_logs;
create policy visit_logs_select_admin on public.visit_logs
  for select to authenticated
  using (public.is_admin());

-- 4) DELETE: chỉ Admin dọn/xóa nhật ký
drop policy if exists visit_logs_delete_admin on public.visit_logs;
create policy visit_logs_delete_admin on public.visit_logs
  for delete to authenticated
  using (public.is_admin());

-- 5) GRANT cấp bảng theo role (RLS vẫn là lớp chặn theo hàng chính)
grant insert on public.visit_logs to anon, authenticated;
grant select, delete on public.visit_logs to authenticated;

-- 6) RPC thống kê 4 thẻ KPI cho tab Lịch sử truy cập (chỉ Admin gọi qua RLS
--    của client; thân hàm security definer nên đếm được toàn bộ bản ghi —
--    KHÔNG lọc theo user hiện tại)
create or replace function public.get_visit_stats()
returns table (
  views_today integer,
  sessions integer,
  mobile integer,
  desktop integer
)
language sql
security definer
set search_path = public
as $$
  select
    (select count(*) from public.visit_logs
       where created_at >= date_trunc('day', now()))::integer,
    (select count(distinct session_id) from public.visit_logs)::integer,
    (select count(*) from public.visit_logs where device_type = 'Mobile')::integer,
    (select count(*) from public.visit_logs where device_type = 'Desktop')::integer;
$$;

-- ============================================================
-- Kiểm tra nhanh sau khi chạy (tùy chọn):
--   select policyname, cmd, roles, qual, with_check
--   from pg_policies where tablename = 'visit_logs';
--   select * from public.get_visit_stats();
-- ============================================================
