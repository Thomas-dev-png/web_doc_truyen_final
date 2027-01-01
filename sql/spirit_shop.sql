-- ============================================================
-- sql/spirit_shop.sql — Decision #90: Tàng Bảo Các (đổi Danh hiệu,
-- Khung viền Avatar & Thẻ Đề Cử Truyện 24h bằng Linh Thạch).
--
-- TRẠNG THÁI: migration này ĐÃ chạy trên Supabase (môi trường thật).
-- File được lưu trong repo để tái lập/chuyển môi trường, viết idempotent.
--
-- Nội dung:
--   1) profiles.unlocked_items text[] / equipped_title / equipped_frame
--   2) stories.featured_until timestamptz (hết hạn Đề Cử nổi bật)
--   3) RPC buy_spirit_item(p_item_id, p_cost)
--      equip_spirit_item(p_slot, p_item_id)   (p_item_id null = tháo)
--      boost_story_with_stones(p_story_id, p_cost) (cộng dồn 24h/lượt)
-- Giá từng vật phẩm do client truyền lên theo danh mục chuẩn ở
-- assets/js/utils.js (SPIRIT_ITEMS) — RPC kiểm tra số dư trước khi trừ.
-- ============================================================

-- 1) Kho vật phẩm + trang bị trên profiles
alter table public.profiles
  add column if not exists unlocked_items text[] not null default '{}',
  add column if not exists equipped_title text,
  add column if not exists equipped_frame text;

-- 2) Thời điểm hết hạn Đề Cử trên stories
alter table public.stories
  add column if not exists featured_until timestamptz;

create index if not exists stories_featured_idx
  on public.stories (featured_until desc)
  where featured_until is not null;

-- 3a) Mua vật phẩm: trừ Linh Thạch + thêm vào kho (chống mua trùng)
create or replace function public.buy_spirit_item(p_item_id text, p_cost integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_balance integer;
  v_owned text[];
begin
  if v_uid is null then
    raise exception 'Bạn cần đăng nhập để mua vật phẩm.';
  end if;
  if p_item_id is null or trim(p_item_id) = '' then
    raise exception 'Vật phẩm không hợp lệ.';
  end if;
  if p_cost is null or p_cost <= 0 then
    raise exception 'Giá vật phẩm không hợp lệ.';
  end if;

  select coalesce(spirit_stones, 0), coalesce(unlocked_items, '{}'::text[])
    into v_balance, v_owned
  from public.profiles
  where id = v_uid
  for update;

  if p_item_id = any (v_owned) then
    raise exception 'Bạn đã sở hữu vật phẩm này.';
  end if;
  if v_balance < p_cost then
    raise exception 'Số dư Linh Thạch của bạn không đủ.';
  end if;

  update public.profiles
  set spirit_stones = spirit_stones - p_cost,
      unlocked_items = array_append(coalesce(unlocked_items, '{}'::text[]), p_item_id)
  where id = v_uid;

  return true;
end;
$$;

-- 3b) Trang bị / tháo theo khe ('title' | 'frame'); p_item_id null = tháo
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
  if p_slot not in ('title', 'frame') then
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
  else
    update public.profiles
    set equipped_frame = nullif(trim(coalesce(p_item_id, '')), '')
    where id = v_uid;
  end if;

  return true;
end;
$$;

-- 3c) Đề Cử truyện 24h bằng Linh Thạch: cộng dồn thời gian nếu đang còn hạn
create or replace function public.boost_story_with_stones(p_story_id uuid, p_cost integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_balance integer;
  v_until timestamptz;
  v_base timestamptz;
begin
  if v_uid is null then
    raise exception 'Bạn cần đăng nhập để Đề Cử truyện.';
  end if;
  if p_cost is null or p_cost <= 0 then
    raise exception 'Chi phí Đề Cử không hợp lệ.';
  end if;

  select featured_until into v_until
  from public.stories
  where id = p_story_id and status = 'published'
  for update;

  if not found then
    raise exception 'Không tìm thấy truyện đã duyệt.';
  end if;

  select coalesce(spirit_stones, 0) into v_balance
  from public.profiles
  where id = v_uid
  for update;

  if v_balance < p_cost then
    raise exception 'Số dư Linh Thạch của bạn không đủ.';
  end if;

  update public.profiles
  set spirit_stones = spirit_stones - p_cost
  where id = v_uid;

  v_base := greatest(coalesce(v_until, now()), now());
  update public.stories
  set featured_until = v_base + interval '24 hours'
  where id = p_story_id;

  return true;
end;
$$;

-- ============================================================
-- Kiểm tra nhanh sau khi chạy (tùy chọn):
--   select unlocked_items, equipped_title, equipped_frame from public.profiles limit 5;
--   select id, title, featured_until from public.stories
--     where featured_until > now() order by featured_until desc limit 6;
-- ============================================================
