-- ============================================================
-- sql/chapter_views_and_ranks.sql — Lượt đọc từng chương + nền cho
-- Danh hiệu Cấp bậc & Bảng Thống Kê Góc Tác Giả (quyết định #74)
-- - public.chapters.views: số lượt đọc riêng của từng chương
-- - RPC public.increment_chapter_views(p_story_id, p_chapter_id):
--   tăng đồng thời lượt đọc chương + lượt xem truyện (atomic).
-- Danh hiệu (Tác giả/Độc giả) được TÍNH tự động phía client từ thành
-- tích thật (utils.js getAuthorRank/getReaderRank) — không lưu cột điểm.
-- Chạy file này 1 lần trên Supabase (SQL Editor).
-- ============================================================

-- 1) Cột lượt đọc riêng từng chương
alter table public.chapters
  add column if not exists views bigint not null default 0;

-- 2) RPC tăng lượt đọc chương + lượt xem truyện cùng lúc
create or replace function public.increment_chapter_views(p_story_id uuid, p_chapter_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.chapters
     set views = views + 1
   where id = p_chapter_id and story_id = p_story_id;

  update public.stories
     set views = views + 1
   where id = p_story_id;
end;
$$;

grant execute on function public.increment_chapter_views(uuid, uuid) to anon, authenticated;
