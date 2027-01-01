-- ============================================================
-- sql/author_analytics.sql — Decision #110: Bảng Thành tích
-- Sáng tác nâng cao (Thống kê Linh Thạch được tặng, Lượt thích
-- chương, Thành tích từng bộ truyện & Lượt tặng gần nhất).
--
-- TRẠNG THÁI: RPC này ĐÃ chạy trên Supabase (môi trường thật).
-- File được lưu trong repo để tái lập/chuyển môi trường, viết
-- idempotent — chạy lại bao nhiêu lần cũng an toàn.
--
-- Nội dung: RPC public.get_author_analytics(p_author_id uuid)
-- trả JSONB:
--   total_stones        tổng Linh Thạch độc giả tặng tác giả
--   total_gifts         tổng số lượt tặng quà
--   total_chapter_likes tổng lượt thích trên mọi chương
--   stories[]           từng bộ truyện (story_id, title, cover_url,
--                       status, views, chapters_count, chapter_likes,
--                       stones_received, gifts_count) xếp theo
--                       Linh Thạch giảm dần rồi lượt thích giảm dần
--   recent_gifts[]      5 lượt tặng gần nhất (id, amount, message,
--                       created_at, story_title, sender_name)
-- p_author_id NULL -> lấy theo auth.uid() (người dùng hiện tại).
-- ============================================================

drop function if exists public.get_author_analytics(uuid);

create or replace function public.get_author_analytics(p_author_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_author uuid := coalesce(p_author_id, auth.uid());
  v_result jsonb;
begin
  if v_author is null then
    return jsonb_build_object(
      'total_stones', 0,
      'total_gifts', 0,
      'total_chapter_likes', 0,
      'stories', '[]'::jsonb,
      'recent_gifts', '[]'::jsonb
    );
  end if;

  select jsonb_build_object(
    'total_stones', coalesce((
      select sum(amount) from public.story_gifts where author_id = v_author
    ), 0),
    'total_gifts', coalesce((
      select count(*) from public.story_gifts where author_id = v_author
    ), 0),
    'total_chapter_likes', coalesce((
      select count(*)
      from public.chapter_likes cl
      join public.chapters c on c.id = cl.chapter_id
      join public.stories s on s.id = c.story_id
      where s.author_id = v_author
    ), 0),
    'stories', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'story_id', s.id,
          'title', s.title,
          'cover_url', s.cover_url,
          'status', s.status,
          'views', coalesce(s.views, 0),
          'chapters_count', ch.cnt,
          'chapter_likes', ch2.likes,
          'stones_received', coalesce(g.stones, 0),
          'gifts_count', coalesce(g.cnt, 0)
        )
        order by coalesce(g.stones, 0) desc, ch2.likes desc, s.views desc nulls last
      )
      from public.stories s
      left join lateral (
        select count(*) as cnt
        from public.chapters c
        where c.story_id = s.id
      ) ch on true
      left join lateral (
        select
          count(*) as likes
        from public.chapter_likes cl
        join public.chapters c on c.id = cl.chapter_id
        where c.story_id = s.id
      ) ch2 on true
      left join lateral (
        select
          count(*) as cnt,
          coalesce(sum(amount), 0) as stones
        from public.story_gifts sg
        where sg.story_id = s.id
      ) g on true
      where s.author_id = v_author
    ), '[]'::jsonb),
    'recent_gifts', coalesce((
      select jsonb_agg(item order by item ->> 'created_at' desc)
      from (
        select jsonb_build_object(
          'id', sg.id,
          'amount', sg.amount,
          'message', sg.message,
          'created_at', sg.created_at,
          'story_title', s.title,
          'sender_name', coalesce(p.display_name, 'Độc giả')
        ) as item
        from public.story_gifts sg
        left join public.stories s on s.id = sg.story_id
        left join public.profiles p on p.id = sg.sender_id
        where sg.author_id = v_author
        order by sg.created_at desc
        limit 5
      ) recent
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

-- Kiểm tra nhanh sau khi chạy (bỏ comment để chạy tay trong SQL Editor):
--   select public.get_author_analytics();
--   select public.get_author_analytics('00000000-0000-0000-0000-000000000000');
