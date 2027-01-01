-- ============================================================
-- sql/profile_banner.sql — Decision #105: Ảnh Bìa Hồ Sơ Nghệ Thuật
-- (Profile Banner cho thẻ đầu Trang cá nhân & Hồ sơ công khai).
--
-- TRẠNG THÁI: migration này ĐÃ chạy trên Supabase (môi trường thật):
-- cột profiles.equipped_banner + RPC equip_spirit_item hỗ trợ khe
-- thứ 5 'banner'. File được lưu trong repo để tái lập/chuyển môi
-- trường, viết idempotent — chạy lại bao nhiêu lần cũng an toàn.
-- (Chạy SAU sql/spirit_shop_v2.sql của Decision #100/#102.)
--
-- Nội dung:
--   1) profiles.equipped_banner text (id vật phẩm Ảnh Bìa đang dùng)
--   2) RPC equip_spirit_item(p_slot, p_item_id) — mở rộng 5 khe:
--      'title' | 'frame' | 'name_color' | 'comment_skin' | 'banner'
--      (p_item_id null/rỗng = tháo trang bị ở khe đó)
--
-- Danh mục Ảnh Bìa (định nghĩa ở assets/js/utils.js, giá trừ qua
-- RPC buy_spirit_item(p_item_id, p_cost) như các khe khác):
--   banner_son_thuy   — Sơn Thủy Mặc Vũ        (150 Linh Thạch)
--   banner_truc_lam   — Trúc Lâm Thanh Phong   (200 Linh Thạch)
--   banner_tinh_ha    — Tinh Hà Vô Tận          (300 Linh Thạch)
--   banner_hoa_phuong — Cửu Thiên Hỏa Phượng    (450 Linh Thạch)
-- ============================================================

-- 1) Khe trang bị Ảnh Bìa trên profiles
alter table public.profiles
  add column if not exists equipped_banner text;

-- 2) Trang bị / tháo theo 5 khe (p_item_id null = tháo)
drop function if exists public.equip_spirit_item(text, text);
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
  if p_slot not in ('title', 'frame', 'name_color', 'comment_skin', 'banner') then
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
  elsif p_slot = 'banner' then
    update public.profiles
    set equipped_banner = nullif(trim(coalesce(p_item_id, '')), '')
    where id = v_uid;
  else
    update public.profiles
    set equipped_comment_skin = nullif(trim(coalesce(p_item_id, '')), '')
    where id = v_uid;
  end if;

  return true;
end;
$$;

-- Kiểm tra nhanh sau khi chạy (bỏ comment để chạy tay trong SQL Editor):
--   select equipped_banner, equipped_comment_skin from public.profiles limit 5;
