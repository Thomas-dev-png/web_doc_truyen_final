-- ============================================================
-- sql/spirit_shop_v2.sql — Decision #100: Đại tu Tàng Bảo Các V2
-- (Khung Avatar SVG nghệ thuật, Màu Tên Gradient, Khung Thẻ Bình
-- Luận & Rương Báu May Mắn).
--
-- TRẠNG THÁI: migration này ĐÃ chạy trên Supabase (môi trường thật).
-- File được lưu trong repo để tái lập/chuyển môi trường, viết idempotent.
-- (Chạy SAU sql/spirit_shop.sql của Decision #90.)
--
-- Nội dung:
--   1) profiles.equipped_name_color text / equipped_comment_skin text
--   2) RPC equip_spirit_item(p_slot, p_item_id) — mở rộng 4 khe:
--      'title' | 'frame' | 'name_color' | 'comment_skin'
--   3) RPC open_mystery_chest(p_cost = 30) — Rương Báu May Mắn:
--      trừ p_cost Linh Thạch, quay thưởng (#102 cập nhật tỷ lệ + bảo hiểm):
--        · 44% Túi Khích Lệ       +15 Linh Thạch
--        · 34% Túi Trung Phẩm     +30 Linh Thạch
--        · 18% Túi Đại Cát        +60 Linh Thạch
--        ·  4% Vật phẩm Hiếm Độc quyền (frame_tinh_tu | title_thien_menh,
--          chưa sở hữu; nếu đã có cả hai thì rơi về Túi Đại Cát +60)
--      Bảo hiểm vận may: cột profiles.chest_pity_count đếm lượt mở liên
--      tiếp chưa trúng hiếm — đạt 24 thì lượt mở thứ 25 chắc chắn nổ ô
--      vật phẩm hiếm; trúng hiếm thì reset về 0.
--      Trả jsonb: { ok, balance, reward_type ('stones' | 'item'),
--                   reward_stones, reward_item, reward_label,
--                   unlocked_items, pity_count, pity_max }
-- ============================================================

-- 1) Hai khe trang bị mới trên profiles
alter table public.profiles
  add column if not exists equipped_name_color text,
  add column if not exists equipped_comment_skin text,
  add column if not exists chest_pity_count integer not null default 0;

-- 2) Trang bị / tháo theo 4 khe (p_item_id null = tháo)
create or replace function public.equip_spirit_item(p_slot text, p_item_id text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_owned text[];
begin
  if v_uid is null then
    raise exception 'Bạn cần đăng nhập để trang bị vật phẩm.';
  end if;
  if p_slot not in ('title', 'frame', 'name_color', 'comment_skin') then
    raise exception 'Khe trang bị không hợp lệ.';
  end if;

  if p_item_id is not null and trim(p_item_id) <> '' then
    select coalesce(unlocked_items, '{}'::text[]) into v_owned
    from public.profiles
    where id = v_uid;

    if not (p_item_id = any (v_owned)) then
      raise exception 'Bạn chưa sở hữu vật phẩm này.';
    end if;
  end if;

  if p_slot = 'title' then
    update public.profiles
    set equipped_title = nullif(trim(coalesce(p_item_id, '')), '')
    where id = v_uid;
  elsif p_slot = 'frame' then
    update public.profiles
    set equipped_frame = nullif(trim(coalesce(p_item_id, '')), '')
    where id = v_uid;
  elsif p_slot = 'name_color' then
    update public.profiles
    set equipped_name_color = nullif(trim(coalesce(p_item_id, '')), '')
    where id = v_uid;
  else
    update public.profiles
    set equipped_comment_skin = nullif(trim(coalesce(p_item_id, '')), '')
    where id = v_uid;
  end if;

  return true;
end;
$$;

-- 3) Rương Báu May Mắn (#102): trừ phí mở + quay thưởng minh bạch kèm
--    bảo hiểm vận may (pity): 4% vật phẩm hiếm độc quyền, chắc chắn nổ ở
--    lượt mở thứ 25 liên tiếp chưa trúng; còn lại 18% Túi Đại Cát +60 LT,
--    34% Túi Trung Phẩm +30 LT, 44% Túi Khích Lệ +15 LT.
create or replace function public.open_mystery_chest(p_cost integer default 30)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_cost integer := coalesce(nullif(p_cost, 0), 30);
  v_balance integer;
  v_owned text[];
  v_pity integer;
  v_roll double precision := random();
  v_force_item boolean := false;
  v_reward_type text := 'stones';
  v_reward_stones integer := 0;
  v_reward_item text := null;
  v_reward_label text := '';
  v_pool text[] := array[]::text[];
  v_item text;
  v_new_pity integer := null;
begin
  if v_uid is null then
    raise exception 'Bạn cần đăng nhập để mở Rương Báu.';
  end if;
  if v_cost <= 0 then
    raise exception 'Chi phí mở Rương Báu không hợp lệ.';
  end if;

  select coalesce(spirit_stones, 0), coalesce(unlocked_items, '{}'::text[]),
         coalesce(chest_pity_count, 0)
    into v_balance, v_owned, v_pity
  from public.profiles
  where id = v_uid
  for update;

  if not found then
    raise exception 'Không tìm thấy hồ sơ của bạn.';
  end if;
  if v_balance < v_cost then
    raise exception 'Số dư Linh Thạch của bạn không đủ.';
  end if;

  -- Trừ phí mở rương trước khi quay
  v_balance := v_balance - v_cost;

  -- Bảo hiểm vận may: 24 lượt trước chưa trúng hiếm -> lượt này (thứ 25)
  -- chắc chắn vào ô vật phẩm hiếm nếu còn vật phẩm chưa sở hữu (#102).
  v_force_item := v_pity >= 24;

  -- Quay thưởng: 4% vật phẩm độc quyền, 18% +60, 34% +30, 44% +15
  if v_force_item or v_roll < 0.04 then
    foreach v_item in array array['frame_tinh_tu', 'title_thien_menh'] loop
      if not (v_item = any (v_owned)) then
        v_pool := array_append(v_pool, v_item);
      end if;
    end loop;

    if coalesce(array_length(v_pool, 1), 0) > 0 then
      v_reward_item := v_pool[1 + floor(random() * array_length(v_pool, 1))::int];
      v_reward_type := 'item';
      v_reward_label := case v_reward_item
        when 'frame_tinh_tu' then 'Khung Tinh Tú Ngân Hà (độc quyền Rương Báu)'
        when 'title_thien_menh' then 'Danh hiệu Thiên Mệnh Chi Tử (độc quyền Rương Báu)'
        else v_reward_item
      end;
      v_owned := array_append(v_owned, v_reward_item);
      v_new_pity := 0;
      update public.profiles
      set spirit_stones = v_balance,
          unlocked_items = v_owned,
          chest_pity_count = 0
      where id = v_uid;
    else
      -- Đã sở hữu cả hai vật phẩm độc quyền -> rơi về Túi Đại Cát +60 LT
      -- (khối cộng Linh Thạch bên dưới xử lý, bảo hiểm reset về 0)
      v_reward_stones := 60;
      v_reward_label := 'Túi Đại Cát · +60 Linh Thạch';
      v_new_pity := 0;
    end if;
  elsif v_roll < 0.22 then
    v_reward_stones := 60;
    v_reward_label := 'Túi Đại Cát · +60 Linh Thạch';
  elsif v_roll < 0.56 then
    v_reward_stones := 30;
    v_reward_label := 'Túi Trung Phẩm · +30 Linh Thạch';
  else
    v_reward_stones := 15;
    v_reward_label := 'Túi Khích Lệ · +15 Linh Thạch';
  end if;

  if v_reward_type = 'stones' and v_reward_item is null then
    -- Lượt chưa trúng hiếm: tích lũy bảo hiểm + cộng Linh Thạch thưởng
    if v_new_pity is null then
      v_new_pity := least(v_pity + 1, 24);
    end if;
    v_balance := v_balance + v_reward_stones;
    update public.profiles
    set spirit_stones = v_balance,
        chest_pity_count = v_new_pity
    where id = v_uid;
  end if;

  return jsonb_build_object(
    'ok', true,
    'balance', v_balance,
    'reward_type', v_reward_type,
    'reward_stones', v_reward_stones,
    'reward_item', v_reward_item,
    'reward_label', v_reward_label,
    'unlocked_items', v_owned,
    'pity_count', v_new_pity,
    'pity_max', 25
  );
end;
$$;

-- ============================================================
-- Kiểm tra nhanh sau khi chạy (tùy chọn):
--   select equipped_name_color, equipped_comment_skin, chest_pity_count from public.profiles limit 5;
--   select public.open_mystery_chest(30); -- chạy bằng tài khoản đã đăng nhập
-- ============================================================
