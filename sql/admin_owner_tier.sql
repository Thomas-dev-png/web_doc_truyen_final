-- ============================================================
-- Decision #85 — Phân cấp OWNER / PHÓ ADMIN qua profiles.admin_tier
-- Chạy 1 lần trong Supabase SQL Editor (chạy lại nhiều lần vẫn an toàn).
--
-- Thiết kế:
-- - role 'admin' giữ nguyên cho CẢ owner lẫn phó admin → tương thích 100%
--   với toàn bộ RLS policy hiện tại (is_admin() chỉ kiểm tra role).
-- - admin_tier chỉ dùng để PHÂN BIỆT HIỂN THỊ: 'owner' | 'vice_admin'.
--   Mọi tài khoản admin có admin_tier khác 'owner' (kể cả NULL) đều là
--   PHÓ ADMIN ở giao diện.
-- - Trigger enforce_profiles_update chỉ chặn sửa role/is_approved/email
--   nên admin đổi admin_tier qua RLS profiles_update_admin bình thường;
--   người thường tự sửa admin_tier cũng vô hại vì giao diện chỉ đọc
--   danh hiệu khi role === 'admin'.
-- ============================================================

alter table public.profiles
  add column if not exists admin_tier text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_admin_tier_check'
  ) then
    alter table public.profiles
      add constraint profiles_admin_tier_check
      check (admin_tier is null or admin_tier in ('owner', 'vice_admin'));
  end if;
end $$;

-- Mặc định mọi admin hiện có là PHÓ ADMIN (chạy lại không ghi đè OWNER đã đặt).
update public.profiles
set admin_tier = 'vice_admin'
where role = 'admin' and admin_tier is null;

-- Đặt OWNER đầu tiên (thay email bên dưới bằng email tài khoản chủ site):
-- update public.profiles set admin_tier = 'owner' where email = 'admin@example.com';

comment on column public.profiles.admin_tier is
  'Phân cấp quản trị (#85): owner = OWNER (vương miện vàng), vice_admin = PHÓ ADMIN (khiên). Chỉ phân biệt hiển thị, role vẫn là admin cho cả hai.';
