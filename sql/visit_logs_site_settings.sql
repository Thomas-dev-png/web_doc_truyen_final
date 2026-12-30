-- ============================================================
-- sql/visit_logs_site_settings.sql — Ghi nhận Lịch sử Truy cập + Thông báo Toàn trang
-- Chạy 1 lần trong Supabase → SQL Editor.
-- Bổ sung cho mục 4.6 (Lịch sử truy cập) + 4.7 (Thông báo toàn trang) trong quytrinh.md.
-- ============================================================

-- 1) Bảng visit_logs — nhật ký truy cập mọi trang (ghi bởi layout.js)
create table if not exists public.visit_logs (
  id uuid primary key default gen_random_uuid(),
  session_id text not null,               -- id phiên ngẫu nhiên (1 session = 1 id)
  user_id uuid references auth.users(id) on delete cascade,  -- null = khách vãng lai
  display_name text,                      -- tên hiển thị nếu đăng nhập, null/'Khách vãng lai' nếu không
  page_path text not null,                -- đường dẫn trang (kể cả query)
  page_title text,                        -- tiêu đề trang
  device_type text not null default 'Desktop' check (device_type in ('Mobile','Desktop')),
  referrer text,                          -- nguồn truy cập (document.referrer)
  created_at timestamptz not null default now()
);

create index if not exists visit_logs_created_idx
  on public.visit_logs (created_at desc);
create index if not exists visit_logs_session_idx
  on public.visit_logs (session_id);
create index if not exists visit_logs_path_idx
  on public.visit_logs (page_path);

alter table public.visit_logs enable row level security;

-- 2) Ai cũng được GHI log (khách lẫn người dùng) — chỉ INSERT, không chọn/xóa
drop policy if exists visit_logs_insert_public on public.visit_logs;
create policy visit_logs_insert_public on public.visit_logs
  for insert with check (true);

-- 3) Chỉ ADMIN được ĐỌC (tab Lịch sử truy cập) và XÓA (dọn log cũ)
drop policy if exists visit_logs_select_admin on public.visit_logs;
create policy visit_logs_select_admin on public.visit_logs
  for select using (public.is_admin());

drop policy if exists visit_logs_delete_admin on public.visit_logs;
create policy visit_logs_delete_admin on public.visit_logs
  for delete using (public.is_admin());

-- ============================================================
-- site_settings — bảng cấu hình toàn trang (key-value, value JSON)
-- ============================================================

create table if not exists public.site_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.site_settings enable row level security;

-- 4) Ai cũng ĐỌC được (layout.js trên mọi trang cần đọc thanh thông báo)
drop policy if exists site_settings_select_public on public.site_settings;
create policy site_settings_select_public on public.site_settings
  for select using (true);

-- 5) Chỉ ADMIN được ghi/xóa (Admin设置 thanh thông báo)
drop policy if exists site_settings_write_admin on public.site_settings;
create policy site_settings_write_admin on public.site_settings
  for all using (public.is_admin()) with check (public.is_admin());

-- ============================================================
-- Hàm RPC: thống kê nhanh cho tab Lịch sử truy cập (chỉ admin)
--   views_today : lượt xem hôm nay
--   sessions    : số phiên (session_id khác nhau)
--   mobile      : lượt truy cập Mobile
--   desktop     : lượt truy cập Desktop
-- ============================================================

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
-- Ghi chú:
-- - Thanh thông báo toàn trang: key = 'global_banner', value =
--   { "enabled": true, "content": "...", "color": "amber|red|blue" }
--   -> Vàng hổ phách (amber) / Đỏ khẩn cấp (red) / Xanh thông báo (blue)
-- - Nếu hàm public.is_admin() chưa có, tạo trước:
--   create or replace function public.is_admin() returns boolean
--     language sql security definer as $$
--     select exists (select 1 from public.profiles p
--                   where p.id = auth.uid() and p.role = 'admin');
--   $$;
-- - visit_logs ghi liên tục nên tự động dọn bằng nút "Dọn dẹp log cũ (> 7 ngày)"
--   trong tab Lịch sử truy cập (admin) hoặc schedule delete.
