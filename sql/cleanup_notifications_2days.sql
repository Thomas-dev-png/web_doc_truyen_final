-- ============================================================
-- sql/cleanup_notifications_2days.sql — Tự động dọn thông báo quá
-- 2 ngày (48 giờ) (quyết định #75)
-- - Trigger AFTER INSERT trên public.notifications: mỗi thông báo mới
--   được ghi sẽ kích hoạt xóa mọi thông báo cũ hơn 48 giờ CỦA CÙNG user
--   (hộp Chuông luôn sạch, không cần cron bên ngoài).
-- - Kèm lệnh dọn toàn bộ bản ghi quá hạn hiện có ngay khi chạy file.
-- Phía client, api.js fetchNotifications() cũng tự lọc bỏ thông báo
-- quá 48 giờ khỏi danh sách trả về + xóa ngầm (phòng khi trigger chưa
-- kịp chạy với các bản ghi cũ).
-- Chạy file này 1 lần trên Supabase (SQL Editor).
-- ============================================================

create or replace function public.prune_old_notifications()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.notifications
   where user_id = new.user_id
     and created_at < now() - interval '2 days';
  return new;
end;
$$;

drop trigger if exists trg_notifications_prune_old on public.notifications;

create trigger trg_notifications_prune_old
  after insert on public.notifications
  for each row
  execute function public.prune_old_notifications();

-- Dọn ngay toàn bộ thông báo quá 48 giờ hiện có của mọi user
delete from public.notifications
 where created_at < now() - interval '2 days';
