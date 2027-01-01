-- ============================================================
-- sql/fix_gift_notification.sql — Sửa lỗi Chuông tác giả KHÔNG nhận
-- thông báo khi độc giả Tặng Linh Thạch (sửa RPC gift_spirit_stones).
-- Idempotent: chạy lại bao nhiêu lần cũng được trong Supabase SQL Editor.
-- Bản sửa này cũng đã đồng bộ vào sql/spirit_stones_and_gifts.sql.
--
-- NGUYÊN NHÂN LỖI (#88 -> #91):
--   Bảng public.notifications có CHECK constraint:
--     type in ('comment', 'rating', 'author_approved', 'system')
--   RPC cũ chèn type = 'spirit_gift' (không hợp lệ) rồi bọc
--   `EXCEPTION WHEN OTHERS THEN NULL` nuốt mất lỗi -> tiền vẫn trừ/cộng
--   thành công nhưng KHÔNG có dòng thông báo nào cho tác giả.
--
-- CÁCH SỬA:
--   - Ghi thông báo type = 'system' (hợp lệ mọi môi trường) kèm tiền tố
--     tiêu đề "Tặng Linh Thạch: ..." — layout.js nhận diện tiền tố này để
--     hiện icon gem hổ phách và bấm vào mở thẳng trang truyện (story_id).
--   - Tên người tặng đọc qua to_jsonb(p)->>'display_name' (fallback tiền
--     tố email) — không suy diễn cột full_name/username không tồn tại.
--   - Bỏ hẳn khối EXCEPTION: lỗi SQL phải nổ ra rõ ràng thay vì bị che.
-- ============================================================

create or replace function public.gift_spirit_stones(p_story_id uuid, p_amount integer, p_message text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_author uuid;
  v_balance integer;
  v_sender_name text;
  v_story_title text;
  v_sender public.profiles%ROWTYPE;
begin
  if v_uid is null then
    raise exception 'Bạn cần đăng nhập để tặng Linh Thạch.';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Số Linh Thạch tặng phải lớn hơn 0.';
  end if;

  select author_id, title into v_author, v_story_title
  from public.stories
  where id = p_story_id;

  if v_author is null then
    raise exception 'Không tìm thấy truyện.';
  end if;
  if v_author = v_uid then
    raise exception 'Bạn không thể tặng Linh Thạch cho truyện của chính mình.';
  end if;

  select coalesce(spirit_stones, 0) into v_balance
  from public.profiles
  where id = v_uid
  for update;

  if coalesce(v_balance, 0) < p_amount then
    raise exception 'Số dư Linh Thạch của bạn không đủ.';
  end if;

  update public.profiles
  set spirit_stones = spirit_stones - p_amount
  where id = v_uid;

  update public.profiles
  set spirit_stones = coalesce(spirit_stones, 0) + p_amount
  where id = v_author;

  insert into public.story_gifts (story_id, sender_id, author_id, amount, message)
  values (p_story_id, v_uid, v_author, p_amount, nullif(trim(coalesce(p_message, '')), ''));

  -- Tên người tặng đọc qua to_jsonb (không suy diễn cột full_name/username
  -- có thể không tồn tại): display_name -> tiền tố email -> mặc định.
  select p into v_sender
  from public.profiles p
  where p.id = v_uid;

  v_sender_name := coalesce(
    nullif(trim(to_jsonb(v_sender)->>'display_name'), ''),
    nullif(split_part(coalesce(to_jsonb(v_sender)->>'email', ''), '@', 1), ''),
    'Một độc giả'
  );

  -- Chuông thông báo cho tác giả (#88, sửa #91): KHÔNG bọc EXCEPTION che lỗi.
  -- Bảng notifications chỉ cho phép type in
  -- ('comment','rating','author_approved','system') (CHECK constraint) nên
  -- dùng type 'system' hợp lệ + tiền tố tiêu đề 'Tặng Linh Thạch:' để
  -- layout.js nhận diện icon gem và mở thẳng trang truyện theo story_id.
  insert into public.notifications (user_id, story_id, type, title, message)
  values (
    v_author,
    p_story_id,
    'system',
    'Tặng Linh Thạch: ' || v_sender_name || ' tặng bạn ' || p_amount || ' Linh Thạch',
    'Truyện "' || coalesce(nullif(trim(v_story_title), ''), 'một truyện của bạn') || '"'
      || case
           when nullif(trim(coalesce(p_message, '')), '') is null
             then ' vừa nhận thêm ' || p_amount || ' Linh Thạch từ ' || v_sender_name || '.'
           else ' — lời nhắn: "' || trim(p_message) || '"'
         end
  );

  return true;
end;
$$;

grant execute on function public.gift_spirit_stones(uuid, integer, text) to authenticated;

-- Kiểm tra nhanh sau khi chạy (tùy chọn): tặng thử 1 truyện rồi xem
--   select user_id, type, title, message, story_id, created_at
--   from public.notifications order by created_at desc limit 5;
