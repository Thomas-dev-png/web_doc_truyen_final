-- ============================================================
-- sql/storage.sql — Supabase Storage: bucket ảnh bìa truyện
-- Chạy 1 lần trong Supabase → SQL Editor.
-- (Bổ sung cho mục 4.1–4.4 trong quytrinh.md)
-- ============================================================

-- 1) Tạo bucket public 'covers' — đọc ảnh qua URL công khai, không cần đăng nhập
insert into storage.buckets (id, name, public)
values ('covers', 'covers', true)
on conflict (id) do update set public = true;

-- 2) Ai cũng ĐỌC được ảnh bìa (trang chủ / trang chi tiết cho khách xem)
drop policy if exists covers_public_read on storage.objects;
create policy covers_public_read on storage.objects for select
  using (bucket_id = 'covers');

-- 3) Chỉ TÁC GIẢ ĐÃ DUYỆT hoặc ADMIN được upload ảnh bìa
drop policy if exists covers_writer_insert on storage.objects;
create policy covers_writer_insert on storage.objects for insert
  with check (
    bucket_id = 'covers'
    and auth.role() = 'authenticated'
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and (p.role = 'admin' or (p.role = 'author' and p.is_approved))
    )
  );

-- 4) Sửa / xóa file: đúng người sở hữu file (owner_id) hoặc admin
drop policy if exists covers_writer_update on storage.objects;
create policy covers_writer_update on storage.objects for update
  using (
    bucket_id = 'covers'
    and (owner_id = auth.uid() or public.is_admin())
  );

drop policy if exists covers_writer_delete on storage.objects;
create policy covers_writer_delete on storage.objects for delete
  using (
    bucket_id = 'covers'
    and (owner_id = auth.uid() or public.is_admin())
  );

-- Ghi chú:
-- - Mỗi file upload được đặt tên bằng uuid nên thực tế hầu như không cần update.
-- - Ảnh không tự xóa khi xóa truyện (giữ đơn giản; có thể dọn tay trong dashboard).
-- - Nếu dự án cũ dùng cột `owner` thay vì `owner_id`, thay `owner_id` bằng
--   `(storage.objects.owner)::text::uuid` trong 2 policy ở mục 4.
