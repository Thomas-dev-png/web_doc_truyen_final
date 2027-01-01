-- ============================================================
-- sql/admin_grant_stones.sql — Decision #103: Công cụ Cấp Phát /
-- Điều Chỉnh Linh Thạch dành riêng cho Ban Quản Trị.
--
-- TRẠNG THÁI: RPC này ĐÃ chạy trên Supabase (môi trường thật).
-- File được lưu trong repo để tái lập/chuyển môi trường, viết idempotent
-- (DROP FUNCTION IF EXISTS trước khi tạo lại).
--
-- Nội dung:
--   1) Hàm phụ public.is_admin() (định nghĩa lại idempotent, đúng chuẩn
--      mục 4.1 quytrinh.md: role = 'admin').
--   2) RPC admin_grant_spirit_stones(p_target_user_id, p_amount, p_reason):
--      - Chỉ Ban Quản Trị gọi được: is_admin() = true hoặc
--        admin_tier IN ('owner', 'vice_admin') theo mô hình phân cấp #85.
--      - p_amount > 0: cấp thêm; p_amount < 0: thu hồi (số dư kẹp tối
--        thiểu 0); p_amount = 0/null bị từ chối.
--      - Trả về số dư mới (integer) của người nhận.
--      - Tự gửi thông báo Chuông (type 'system') cho người nhận khi cấp
--        cho thành viên khác (không gửi cho chính người thao tác).
-- ============================================================

-- 1) Hàm kiểm tra quyền quản trị (chuẩn mục 4.1 quytrinh.md)
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles p
                 where p.id = auth.uid() and p.role = 'admin');
$$;

-- 2) Cấp phát / điều chỉnh Linh Thạch
drop function if exists public.admin_grant_spirit_stones(uuid, integer, text);

create function public.admin_grant_spirit_stones(
  p_target_user_id uuid,
  p_amount integer,
  p_reason text default null
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_balance integer;
  v_new_balance integer;
  v_target_name text;
  v_actor_name text;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  if v_uid is null then
    raise exception 'Bạn cần đăng nhập để thực hiện thao tác này.';
  end if;

  -- Quyền quản trị: is_admin() hoặc thuộc phân cấp OWNER / PHÓ ADMIN (#85)
  if not (
    public.is_admin()
    or exists (
      select 1 from public.profiles p
      where p.id = v_uid
        and p.admin_tier in ('owner', 'vice_admin')
    )
  ) then
    raise exception 'Bạn không có quyền quản trị để cấp phát Linh Thạch.';
  end if;

  if p_target_user_id is null then
    raise exception 'Chưa chọn được thành viên nhận Linh Thạch.';
  end if;
  if p_amount is null or p_amount = 0 then
    raise exception 'Số Linh Thạch không hợp lệ (phải khác 0).';
  end if;

  select coalesce(spirit_stones, 0),
         nullif(trim(display_name), '')
    into v_balance, v_target_name
  from public.profiles
  where id = p_target_user_id
  for update;

  if not found then
    raise exception 'Không tìm thấy thành viên nhận Linh Thạch.';
  end if;

  -- Cộng/trừ có kẹp tối thiểu 0 (không bao giờ âm số dư)
  v_new_balance := greatest(v_balance + p_amount, 0);

  update public.profiles
  set spirit_stones = v_new_balance
  where id = p_target_user_id;

  -- Gửi Chuông cho người nhận khi thao tác lên thành viên khác (#103);
  -- type 'system' hợp lệ theo CHECK của bảng notifications (bài học #91).
  if p_target_user_id <> v_uid then
    select nullif(trim(display_name), '')
      into v_actor_name
    from public.profiles
    where id = v_uid;

    insert into public.notifications (user_id, story_id, type, title, message)
    values (
      p_target_user_id,
      null,
      'system',
      'Cấp phát Linh Thạch: ' || coalesce(v_actor_name, 'Ban Quản Trị')
        || ' ' || case when p_amount > 0 then '+' else '-' end
        || abs(p_amount)::text || ' Linh Thạch',
      'Ban Quản Trị vừa '
        || case when p_amount > 0 then 'cấp thêm ' else 'thu hồi '
           end
        || abs(p_amount)::text
        || ' Linh Thạch cho tài khoản của bạn'
        || case when v_reason is not null
             then '. Lý do: ' || v_reason else '' end
        || '. Số dư hiện tại: ' || v_new_balance::text || ' Linh Thạch.'
    );
  end if;

  return v_new_balance;
end;
$$;

grant execute on function public.admin_grant_spirit_stones(uuid, integer, text)
  to authenticated;

-- ============================================================
-- Kiểm tra nhanh sau khi chạy (tùy chọn):
--   select public.admin_grant_spirit_stones('<uuid>', 500, 'Admin test hệ thống');
--   -- tài khoản thường gọi sẽ bị chặn: 'Bạn không có quyền quản trị...'
-- ============================================================
