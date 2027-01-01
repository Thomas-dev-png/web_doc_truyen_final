-- ============================================================
-- sql/spirit_stones_and_gifts.sql — Decision #88: Hệ thống Linh Thạch,
-- Cảnh giới (Level) & Tặng Linh Thạch đề cử Tác giả.
--
-- TRẠNG THÁI: migration này ĐÃ chạy trên Supabase (môi trường thật).
-- File được lưu trong repo để tái lập/chuyển môi trường, viết idempotent
-- (chạy lại không lỗi, không mất dữ liệu).
--
-- Nội dung:
--   1) profiles.spirit_stones (mặc định 20 cho tân thủ) + profiles.total_exp
--   2) Bảng spirit_quest_claims — sổ nhận thưởng nhiệm vụ (chống trùng).
--   3) RPC claim_spirit_quest(p_quest_key, p_reward): cộng Linh Thạch,
--      chống nhận trùng theo (user_id, quest_key), trả boolean đã nhận.
--   4) Bảng story_gifts + RPC gift_spirit_stones(p_story_id, p_amount,
--      p_message): trừ người tặng, cộng tác giả, lưu lượt tặng, bắn Chuông.
-- ============================================================

-- 1) Cột Linh Thạch + EXP trên profiles (default điền luôn cho hàng cũ)
alter table public.profiles
  add column if not exists spirit_stones integer not null default 20,
  add column if not exists total_exp integer not null default 0;

-- 2) Sổ nhận thưởng nhiệm vụ hằng ngày (#88)
create table if not exists public.spirit_quest_claims (
  user_id uuid not null references auth.users(id) on delete cascade,
  quest_key text not null,                -- login_YYYY-MM-DD | read_ch_YYYY-MM-DD_N | interact_... | publish_...
  reward integer not null,
  claimed_at timestamptz not null default now(),
  primary key (user_id, quest_key)
);

alter table public.spirit_quest_claims enable row level security;
-- Không tạo policy đọc/ghi trực tiếp cho client: chỉ RPC security definer
-- được chạm vào bảng này.

-- 3) RPC nhận thưởng nhiệm vụ tự động (chống trùng theo khóa)
create or replace function public.claim_spirit_quest(p_quest_key text, p_reward integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_reward integer := greatest(coalesce(p_reward, 0), 0);
begin
  if v_uid is null then
    return false;
  end if;

  insert into public.spirit_quest_claims (user_id, quest_key, reward)
  values (v_uid, p_quest_key, v_reward)
  on conflict (user_id, quest_key) do nothing;

  if not found then
    return false; -- đã nhận khóa này rồi (RPC không cộng trùng)
  end if;

  update public.profiles
  set spirit_stones = coalesce(spirit_stones, 0) + v_reward
  where id = v_uid;

  return true;
end;
$$;

-- 4) Bảng lượt tặng Linh Thạch cho tác giả
create table if not exists public.story_gifts (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references public.stories(id) on delete cascade,
  sender_id uuid references auth.users(id) on delete set null,
  author_id uuid references auth.users(id) on delete set null,
  amount integer not null check (amount > 0),
  message text,
  created_at timestamptz not null default now()
);

create index if not exists story_gifts_story_idx
  on public.story_gifts (story_id, created_at desc);

alter table public.story_gifts enable row level security;

drop policy if exists story_gifts_select_public on public.story_gifts;
create policy story_gifts_select_public on public.story_gifts
  for select using (true);

grant select on public.story_gifts to anon, authenticated;

-- 5) RPC tặng Linh Thạch: trừ người tặng -> cộng tác giả -> lưu lượt tặng
--    -> bắn Chuông cho tác giả (chặn lỗi số dư bằng exception thân thiện)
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

-- ============================================================
-- Kiểm tra nhanh sau khi chạy (tùy chọn):
--   select spirit_stones, total_exp from public.profiles limit 5;
--   select * from public.claim_spirit_quest('login_' || to_char(now() at time zone 'Asia/Ho_Chi_Minh','YYYY-MM-DD'), 10);
--   select count(*) from public.story_gifts;
-- ============================================================
