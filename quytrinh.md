# QUY TRÌNH XÂY DỰNG WEB ĐỌC TRUYỆN CHỮ (BẢN CẬP NHẬT CUỐI)

> Bản này gộp: nội dung gốc + các quyết định kỹ thuật đã thống nhất + RLS policies + cấu trúc file + lộ trình viết code.
> Cập nhật: 2026-12-29.

---

## 1. Kiến trúc & Công nghệ
- **Frontend:** HTML5, Tailwind CSS (qua CDN), JavaScript thuần (ES Modules) — không build, chạy trực tiếp.
- **Thương hiệu:** **Tài Văn Các** — logo SVG biểu tượng "các" (mái cong + bảng hiệu, gradient nhấn `#d1745f → #b85c48`) + favicon `assets/img/favicon.svg`; tên hiển thị ở header, footer và toàn bộ thẻ `<title>`.
- **Giao diện (bản 2.0 — dark-first):** nền tối sâu `#121212`, card `#1c1c1c`, viền `white/10`, chữ trắng sắc nét, màu nhấn **đỏ san hô/cam đất `#b85c48`** (hover `#a04f3d`, nhạt `#d1745f`). **Light Mode giữ nguyên**, tự dùng màu sáng tương ứng (card trắng, viền stone). **Chế độ Sáng/Tối** ở header (`theme.js`), lần đầu theo hệ thống (`prefers-color-scheme`), sau đó lưu `localStorage` (`truyen_site_theme`); Tailwind cấu hình `darkMode: 'class'` từng trang.
- **Header 1 hàng:** trái — logo + menu lọc nhanh (Trang chủ, **Tủ sách**, Tiên hiệp, Đô thị, Ngôn tình, Huyền huyễn, Tự sáng tác → `index.html?genre=...`); phải — ô tìm kiếm viên thuốc, nút Sáng/Tối, nút Đăng nhập và nút Đăng ký/Quản lý bo tròn màu nhấn.
- **Backend & Database:** Supabase (Auth + PostgreSQL), Supabase JS SDK v2 (import qua CDN `jsDelivr +esm`).
- **Lưu ảnh bìa:** Supabase Storage — bucket `covers` (public). Ảnh được nén ngay trên trình duyệt (≤800px cạnh dài, JPEG) rồi mới upload (xem `utils.js`, `api.js`).
- **Thông số kết nối:** `PROJECT_URL` và `PUBLISHABLE_KEY` (`sb_publishable_...`) đặt trong `assets/js/config.js`. Khoá publishable an toàn khi public; bảo mật thật sự do RLS đảm nhiệm.
- **Deploy:** Cloudflare Pages (site tĩnh, không build — xem mục 10). Cần thêm domain vào **Supabase → Authentication → URL Configuration**.

## 2. Database (đã tạo sẵn trên Supabase, bật RLS)

### 2.1 Schema hiện có
- `profiles`: `id` (uuid), `email` (text), `role` ('admin' | 'author' | 'reader'), `is_approved` (boolean), `requested_author` (boolean).
- `stories`: `id` (uuid), `title` (text), `description` (text), `cover_url` (text), `author_id` (uuid), `status` ('pending' | 'published'), `author_name` (text — bút danh), `genre` (text), `progress_status` (text — **enum tiếng Anh theo CHECK**: 'ongoing' | 'completed' | 'paused', UI hiển thị tiếng Việt qua `progressInfo`), `views` (int — lượt xem), `created_at` (timestamptz — ngày đăng; **nếu chưa có cột**, chạy: `alter table public.stories add column if not exists created_at timestamptz not null default now();` — trang chủ tự ẩn cột ngày nếu thiếu).
- `chapters`: `id` (uuid), `story_id` (uuid), `chapter_number` (int), `title` (text), `content` (text), `created_at` (timestamptz — ngày đăng chương; trang chi tiết tự fallback bộ cột cơ bản nếu thiếu).
- `comments` (mới): `id` (uuid), `story_id` (uuid), `user_id` (uuid), `email` (text), `content` (text), `created_at` (timestamptz) — RLS xem mục 4.6.
- `story_ratings`: `id` (uuid), `story_id` (uuid), `user_id` (uuid), `rating` (int 1–5) — đánh giá sao trang chi tiết (quyết định #36); code tự ẩn/nhẹ nhàng nếu bảng chưa sẵn sàng, không cần chạy thêm SQL.
- `follows` (quyết định #61): `user_id` (uuid), `story_id` (uuid), `created_at` (timestamptz) — lưu người Theo dõi truyện để gửi thông báo "Chương mới"; schema + RLS trong `sql/follows.sql`.
- `admin_messages` (quyết định #63): `id` (uuid), `sender_id` (uuid), `sender_name` (text), `subject` (text), `content` (text), `admin_reply` (text), `status` ('open' | 'replied'), `created_at` (timestamptz) — Hộp thư "Nhắn với Admin"; schema + RLS + RPC `get_admin_user_ids()` trong `sql/admin_messages.sql`.
- **Storage:** bucket `covers` (public) chứa ảnh bìa truyện — tạo bucket + policies bằng `sql/storage.sql` (xem mục 4.5).
- **RPC:** `increment_story_views(p_story_id)` — tăng `views` cho truyện; `get_admin_stats()` — thống kê tổng quan cho dashboard admin (shape trả về được code chuẩn hóa linh hoạt: object hoặc mảng 1 dòng, tên cột phổ biến — xem `pickNum` trong `admin.js`).

### 2.2 Ràng buộc & index (đề xuất, chạy khi bảng còn trống / đã dọn dữ liệu)
```sql
alter table public.chapters
  add constraint chapters_story_id_fkey
  foreign key (story_id) references public.stories(id) on delete cascade;

alter table public.chapters
  add constraint chapters_story_number_key unique (story_id, chapter_number);

alter table public.profiles
  add constraint profiles_id_fkey
  foreign key (id) references auth.users(id) on delete cascade;

create index if not exists chapters_story_id_idx on public.chapters (story_id);
create index if not exists stories_status_idx on public.stories (status);
create index if not exists stories_author_id_idx on public.stories (author_id);
```

## 3. Xác thực (Supabase Auth)
- Đăng ký / đăng nhập bằng **Email & Password**.
- **TẮT** "Confirm email" → đăng ký xong đăng nhập được ngay.
- **Không** làm: quên mật khẩu, đổi mật khẩu, đổi email (phạm vi v1).
- Không có trang riêng cho "quản trị viên đặc biệt": admin là user có `role = 'admin'`.
- **Admin đầu tiên:** đăng ký 6 tài khoản bình thường, rồi chạy SQL:
  ```sql
  update public.profiles set role = 'admin' where email = 'admin@example.com';
  ```
- **Profile tự tạo** khi đăng ký (trigger, xem mục 4.1).

## 4. RLS Policies

### 4.1 Hàm phụ + trigger
```sql
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p
                 where p.id = auth.uid() and p.role = 'admin');
$$;

create or replace function public.can_manage_stories()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p
                 where p.id = auth.uid()
                   and (p.role = 'admin' or (p.role = 'author' and p.is_approved)));
$$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email::text);
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users for each row execute function public.handle_new_user();

-- Chặn user thường tự sửa role/is_approved/email (chống leo thang quyền)
create or replace function public.enforce_profiles_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.is_admin() then return new; end if;
  if new.role is distinct from old.role
     or new.is_approved is distinct from old.is_approved
     or new.email is distinct from old.email then
    raise exception 'Forbidden: cannot change role/is_approved/email';
  end if;
  return new;
end $$;

drop trigger if exists profiles_enforce_update on public.profiles;
create trigger profiles_enforce_update
  before update on public.profiles for each row execute function public.enforce_profiles_update();
```

### 4.2 RLS `profiles`
```sql
alter table public.profiles enable row level security;

drop policy if exists profiles_select_own_or_admin on public.profiles;
create policy profiles_select_own_or_admin on public.profiles for select
  using (auth.uid() = id or public.is_admin());

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles for update
  using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists profiles_update_admin on public.profiles;
create policy profiles_update_admin on public.profiles for update
  using (public.is_admin()) with check (public.is_admin());
```

### 4.3 RLS `stories`
```sql
alter table public.stories enable row level security;

drop policy if exists stories_select on public.stories;
create policy stories_select on public.stories for select
  using (status = 'published' or author_id = auth.uid() or public.is_admin());

drop policy if exists stories_insert on public.stories;
create policy stories_insert on public.stories for insert
  with check (public.can_manage_stories() and author_id = auth.uid());

drop policy if exists stories_update_owner on public.stories;
create policy stories_update_owner on public.stories for update
  using (author_id = auth.uid()) with check (author_id = auth.uid());

drop policy if exists stories_update_admin on public.stories;
create policy stories_update_admin on public.stories for update
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists stories_delete_owner on public.stories;
create policy stories_delete_owner on public.stories for delete
  using (author_id = auth.uid());

drop policy if exists stories_delete_admin on public.stories;
create policy stories_delete_admin on public.stories for delete
  using (public.is_admin());
```

### 4.4 RLS `chapters`
Quyền đọc chương = quyền đọc truyện cha (tự động tôn trọng `status` và chủ sở hữu).
```sql
alter table public.chapters enable row level security;

drop policy if exists chapters_select on public.chapters;
create policy chapters_select on public.chapters for select
  using (exists (select 1 from public.stories s where s.id = chapters.story_id));

drop policy if exists chapters_insert on public.chapters;
create policy chapters_insert on public.chapters for insert
  with check (exists (select 1 from public.stories s
                      where s.id = chapters.story_id
                        and (s.author_id = auth.uid() or public.is_admin())));

drop policy if exists chapters_update on public.chapters;
create policy chapters_update on public.chapters for update
  using (exists (select 1 from public.stories s
                 where s.id = chapters.story_id
                   and (s.author_id = auth.uid() or public.is_admin())))
  with check (exists (select 1 from public.stories s
                      where s.id = chapters.story_id
                        and (s.author_id = auth.uid() or public.is_admin())));

drop policy if exists chapters_delete on public.chapters;
create policy chapters_delete on public.chapters for delete
  using (exists (select 1 from public.stories s
                 where s.id = chapters.story_id
                   and (s.author_id = auth.uid() or public.is_admin())));
```

### 4.5 Storage `covers` (ảnh bìa — upload trực tiếp)
Bucket + policies nằm gọn trong file **`sql/storage.sql`** — chạy 1 lần trong SQL Editor:
- Bucket `covers` **public** (đọc ảnh qua URL công khai, khách không cần đăng nhập).
- `select`: công khai. `insert`: chỉ tác giả **đã duyệt** hoặc admin (kiểm tra qua bảng `profiles`).
- `update` / `delete`: đúng chủ file (`owner_id = auth.uid()`) hoặc admin.

### 4.6 Bình luận `comments`
Schema + policies nằm trong **`sql/comments.sql`** (schema khớp code trong `api.js`):
- `select`: công khai (kể cả khách chưa đăng nhập).
- `insert`: yêu cầu `auth.uid() = user_id` — client không thể giả mạo danh tính.
- `delete`: chủ bình luận hoặc admin (`public.is_admin()`). Không có update (đăng rồi không sửa — v1).

## 5. Quyết định chức năng (đã thống nhất)
| # | Điểm | Quyết định |
|---|------|-----------|
| 1 | Quyền đọc | Guest (anon) xem listing + đọc chương truyện `published` |
| 2 | Xuất bản | Tác giả tự xuất bản ngay (`published`) |
| 3 | Tạo profile | DB trigger `on_auth_user_created` |
| 4 | Admin đầu tiên | Gán thủ công bằng SQL |
| 5 | Xác nhận email | Tắt |
| 6 | RLS policies | Đề xuất ở mục 4 |
| 7 | Ảnh bìa | **Upload trực tiếp từ máy** → Supabase Storage bucket `covers` (JPG/PNG/WebP ≤2MB, tự nén ≤800px) |
| 8 | Trang quản lý | 1 trang dùng chung cho admin + author |
| 9 | Chương | Full CRUD (thêm/sửa/xóa) |
| 10 | Nội dung chương | Plain text, tách đoạn bằng dòng trống |
| 11 | Tìm kiếm | Server-side `ilike` + phân trang |
| 12 | Quên mật khẩu | Không |
| 13 | Tiến độ/bookmark | Không |
| 14 | `pending` | Admin/tác giả chuyển `published` ↔ `pending` |
| 15 | Hero banner | Trang chủ có hero gọn, sang trọng (tông amber/stone, hỗ trợ dark mode) |
| 16 | Huy hiệu số chương trên card | Đếm qua embed `chapters(count)`; tự ẩn nếu DB chưa chạy SQL quan hệ (mục 2.2) |
| 17 | Trải nghiệm đọc | Thanh tiến độ cuộn ở mép trên + phím **← / →** chuyển chương Trước/Sau |
| 18 | Thông tin truyện | `author_name`, `genre`, `progress_status` nhập ở form quản lý; hiển thị trên chi tiết truyện (kèm tổng chương + lượt xem); trang chủ có bộ lọc thể loại + huy hiệu tình trạng |
| 19 | Lượt xem | RPC `increment_story_views` khi mở chương đọc; `sessionStorage` chặn đếm lại khi F5 trong cùng phiên; hiển thị ở trang chủ + chi tiết |
| 20 | Bình luận | Ở trang chi tiết, dưới danh sách chương; ai cũng xem; đã đăng nhập mới gửi; xóa: chủ bình luận hoặc admin |
| 21 | Header & Tủ sách | Header 1 hàng + menu lọc nhanh; **Tủ sách** (Đang theo dõi + Đọc dở) lưu `localStorage`, hiển thị tại `index.html#tu-sach` |
| 22 | Card ngang trang chủ | Lưới 2 cột (desktop): cover 3:4 + huy hiệu 🎧 Audio; phải: tên, Tác giả · Thể loại · Trạng thái, Số chương · Lượt xem · Ngày đăng (DD/MM/YYYY), mô tả 2 dòng, nút **Đọc ngay** + **🎧 Nghe Audio**; tiêu đề kèm dòng phụ "Vừa đọc vừa nghe — trải nghiệm truyện theo cách mới"; phân trang `‹ Trang X / Y ›` góc phải |
| 23 | Trang chi tiết 2.0 | Card tối `#1c1c1c`: cover trái + tiêu đề lớn, tag viên thuốc (trạng thái xanh lá trầm/hổ phách, thể loại, bút danh), chỉ số 👁 lượt xem · 📖 số chương; nút **Đọc ngay/Đọc tiếp Chương X** + **🎧 Nghe tiếp** (màu nhấn), **♡ Theo dõi** (Tủ sách), **👍 Đề cử** (localStorage); nút tròn **↑** cuộn đầu trang |
| 24 | Nghe Audio | `window.speechSynthesis` giọng vi-VN đọc **từng câu** (`splitSentences`): bấm trực tiếp câu bất kỳ để nghe từ đó, highlight câu đang đọc (nền nhấn 20% + viền trái, đẹp trên cả 3 nền Trắng/Vàng giấy/Tối) + tự cuộn giữ giữa màn hình. Hai mode nghe: **Đọc & Nghe** (mini-player kính mờ cố định đáy màn hình — ảnh bìa + tên chương/truyện + thanh tiến trình + chỉ số Câu x/y + −5/+5/Play/tốc độ/Đĩa Than/✕) và **Đĩa Than** toàn màn hình (đĩa vinyl xoay khi phát với ảnh bìa tròn ở tâm + Live Lyrics 3 dòng + ❮❮/−5/Play/+5/❯❯ + tốc độ + **hẹn giờ tắt** 15/30/60 phút hoặc hết chương + drawer chọn chương); chuyển chương khi đang nghe tự giữ autoplay — hết chương **tự chuyển chương kế tiếp**; mở từ nút Nghe truyện kèm `?autoplay=1` tự phát; **tự lưu chương đang đọc** vào `localStorage` cho "Đọc tiếp" |
| 25 | Admin Dashboard — Online | Supabase **Realtime Presence** channel `online-users` (`layout.js` track mọi phiên: email hoặc 'Khách vãng lai' + trang đang xem; `admin.js` hiển thị số Live + danh sách từng phiên, chấm xanh nhấp nháy) — chỉ admin thấy |
| 26 | KPI tổng quan | RPC **`get_admin_stats`** (đã tạo trên Supabase) → 4 thẻ: Đang Online (Live), Tổng Truyện/Chương, Tổng Lượt Xem, Thành Viên/Tác Giả. Code chuẩn hóa tên cột linh hoạt; `views` format qua `formatViews` |
| 27 | Ủy quyền & Thành viên | Tab mới thay "Duyệt tác giả" (chỉ admin), 3 nhóm: (a) Đang chờ duyệt — Duyệt/Từ chối; (b) Đang ủy quyền Tác giả — Thu hồi quyền về reader; (c) Tất cả Độc giả — Cấp quyền Tác giả trực tiếp. Tài khoản admin không hiện trong danh sách |
| 28 | Giám sát hệ thống | Danh sách truyện của admin hiện **bút danh + email người đăng** (từ `fetchMembers` map `author_id → email`) + nút **Ẩn/Hiện** nhanh; tab **Bình luận mới nhất**: 20 bình luận toàn web kèm tên truyện + email + Xóa nhanh |
| 29 | Tác giả thường trên admin | Chỉ thấy khu vực quản lý truyện/chương của mình — ẩn toàn bộ KPI, danh sách online, tab Ủy quyền và tab Bình luận |
| 30 | Nhận diện vai trò | Header: admin thấy nút **👑 ADMIN** (viền vàng kim trên nền nhấn), tác giả đã duyệt thấy **✍️ Sáng tác**; `admin.html` hiển thị tiêu đề riêng (Trung tâm Quản trị / Phòng Sáng Tác) + badge vai trò |
| 31 | Cô lập dữ liệu tác giả | `fetchStoriesForAdmin({ authorId })` lọc `author_id` server-side; client lọc chặt thêm; **admin** chuyển đổi **"Truyện của tôi" / "Tất cả truyện trên web"** (kèm email người đăng) |
| 32 | Phòng soạn thảo chương | **Writer toàn màn hình**: số chương + tiêu đề lớn + vùng soạn serif rộng, **Tab thụt lề**; thanh công cụ: **đếm từ + thời gian đọc** (~220 từ/phút), **✨ Chuẩn hóa đoạn văn**, **Soạn thảo/Xem trước**, **tự lưu nháp localStorage `tvc_chapter_draft`** (mỗi 0.8s, khôi phục khi mở lại, xóa khi lưu thành công) |
| 33 | Fix CHECK constraint | DB có ràng buộc `stories_progress_status_check` nhận **enum tiếng Anh** `ongoing`/`completed`/`paused` — form cũ gửi tiếng Việt/`''` nên vi phạm. Fix: `toProgressValue` (utils.js) map mọi giá trị (kể cả legacy tiếng Việt: 'Đang ra', 'Hoàn thành', 'Tạm dừng', 'Đang tiến hành', 'Full'…) → enum trước khi ghi; `''`/không nhận diện được → NULL; nếu vẫn vấp CHECK → **retry 1 lần không gửi progress_status** để truyện vẫn lưu được + toast cảnh báo (xem `api.js`) |
| 34 | Audio v2 — theo câu | `read.js` tách chương thành câu hoàn chỉnh (`splitSentences` + `softSplit` câu >280 ký tự tại dấu phẩy), bọc `<span class="tts-sentence" data-sentence-index>`; **generation counter** (`tts.generation`) hủy utterance cũ dứt điểm khi tua/đổi tốc độ/chọn câu — chống chồng giọng/kẹt bộ đọc; Chrome speak-sau-cancel được đợi 80ms; highlight qua `.tts-active` (read.html `<style>`, box-shadow inset không lệch layout); thanh tiến trình `<input type=range>` dùng event `change` (thả tay mới nhảy) |
| 35 | Audio v3 — Mini-Player & Đĩa Than | Header Reader tối giản: quay-lại + nút chuyển nhanh [📖 Đọc & Nghe ⇄ 🎧 Đĩa Than] + chọn chương + popover `[Aa]` (nền/fon ẩn mặc định). **Mini-Player** kính mờ cố định đáy — chỉ hiện khi bấm Nghe/bấm câu; `syncPlayerUI()` đồng bộ cả 2 player. **Đĩa Than**: đĩa CSS vân repeating-radial + `.vinyl-spinning` xoay khi playing + hào quang `#b85c48` pulse, Live Lyrics prev/current/next, sleep timer (setInterval đếm ngược MM:SS / stopAtChapterEnd), TOC drawer; footer có nút [🎧 Nghe truyện] lớn |
| 36 | Trang chi tiết 3.0 + Đánh giá sao | Hero: bìa trái đổ bóng sâu + hào quang nhấn, tiêu đề lớn, badge trạng thái (chấm màu) & thể loại; **lưới Metadata 5 ô** (✍️ Tác giả nổi bật · 📅 Ngày đăng dd/mm/yyyy từ `created_at` · 🔄 Cập nhật = chương mới nhất/`updated_at` · 👁️ Lượt xem · 📚 Tổng chương); văn án **thu gọn 4 dòng** + Xem thêm/Thu gọn khi tràn. **Đánh giá sao**: bảng `story_ratings` — điểm trung bình vàng `#f59e0b` (sao lẻ theo %), hover 1–5 sao, upsert `story_id,user_id` (fallback update/insert thủ công nếu chưa có unique constraint), optimistic + hoàn tác khi lỗi; khách bấm sao được mời đăng nhập. Danh sách chương: nút **Cũ nhất/Mới nhất** + ngày đăng từng chương (`formatDate`) |
| 37 | Logo & Icon SVG toàn trang | Logo mới (`layout.js`): **cổ thư đang mở + mái đình phương Đông cách điệu + sao/ánh sáng bay lên**, gradient tuyến tính `#b85c48 → #d1745f → #f59e0b` + `drop-shadow` phát sáng dịu (bỏ ô vuông cũ; `favicon.svg` vẽ lại đồng bộ). Wordmark serif cổ điển (`'Playfair Display','Noto Serif',Georgia`) tô gradient ánh kim. **Hệ icon `svgIcon()` trong `utils.js`**: nét mảnh **1.75px** bo tròn đầu/góc cho icon line (sách, tai nghe, bút, lịch, mắt, sao...), icon **filled `currentColor`** cho play/pause/stop/skip/rewind/sao — thay toàn bộ emoji trên nút bấm (Mini-Player, Đĩa Than, header 👑/✍️, meta & nút ở trang chi tiết, card trang chủ). Nút Play tròn lớn: tam giác **trắng tinh khiết `fill="#ffffff"`** bo góc, `translate-x-[2px]` cân thị giác, nền `#b85c48` bóng phát sáng + ring trắng mờ; Header/Player/nút chính (Đọc ngay, Đăng ký, ADMIN) thêm viền `white/10` + đổ bóng sâu |
| 38 | Phòng Sáng Tác 2.0 + Rich Text đồng bộ | **Phân quyền cứng**: tác giả thường bị **loại khỏi DOM** KPI/Realtime + 2 tab Ủy quyền/Bình luận + thanh tab (chỉ thấy "Tác phẩm của tôi"), `setTab` ép về 'stories'; admin giữ đủ 3 tab + thống kê. **NFC triệt để**: `normalizeUnicode` (utils) áp dụng khi gõ (giữ con trỏ, bỏ qua lúc IME composing) / dán / mở chương / trước khi lưu ở cả `admin.js` lẫn `api.js` (tiêu đề + nội dung) — hết vỡ dấu (Hă´n→Hắn). Font soạn 'Be Vietnam Pro'/'Inter'/'Noto Serif' 17.5px, giãn dòng 1.8. **Toolbar SVG** (`svgIcon`): **Đậm** Ctrl+B, *Nghiêng* Ctrl+I, <u>Gạch</u> Ctrl+U, trích dẫn `>`, dải phân cảnh `---`; **Tìm & Thay thế** hàng loạt + đếm kết quả; **Chuẩn hóa văn bản** (`normalizeChapterText`: NFC + ngoặc kép cong + … + khoảng trắng + đoạn chuẩn); **Toàn màn hình** (Fullscreen API); **Chia đôi** trái viết/phải xem trước trực tiếp (lg). **Đồng bộ trang đọc**: `richTextToHtml` (escape→`<strong>/<em>/<u>`, chống XSS) + `sceneBreakHtml` + blockquote dùng chung `utils.js` cho cả preview và `read.js` theo từng câu highlight; TTS phát bản `stripRichMarkers` (bỏ **, *, __, ---) |
| 39 | Story loading — song song + timeout + skeleton | **Cô lập lỗi**: `story.js` tách 3 section độc lập (`loadChaptersSection`/`loadCommentsSection`/`loadRatingsSection`, mỗi hàm try/catch/finally + `console.warn/error`) chạy **song song bằng `Promise.allSettled`** ngay sau khi có truyện; phiên đăng nhập (`loadCurrentUser`) chạy nền riêng — lỗi/bảng `story_ratings` chưa có chỉ rơi về trạng thái mặc định "Chưa có đánh giá" (khung sao vẫn hiện), không còn kẹt "Đang tải…" hay chết script. **Timeout 8s** (`withTimeout` trong `api.js`) cho mọi truy vấn đọc (truyện/chương/bình luận/đánh giá/hồ sơ/danh sách trang chủ) — mạng chập chờn tự thành thông báo lỗi nhẹ thay vì treo. **Truy vấn nhẹ**: danh sách chương chỉ `id, story_id, chapter_number, title, created_at` (không `content`); trang chủ chỉ cột metadata của card. **Skeleton pulse** `#262626` thay mọi chữ "Đang tải..." ở `story.html`/`index.html` (hero, hàng chương, thẻ bình luận, lưới truyện, tủ sách) chống giật layout |
| 40 | Hồ sơ cá nhân + Danh tính độc giả/VIP Admin | **Hồ sơ & Avatar** (`profile.html`/`profile.js`/`layout.js`/`api.js`): cập nhật **Tên hiển thị `display_name`** + **Upload ảnh đại diện** lên bucket `avatars` (`uploadAvatar`), tự nén **crop vuông 300×300** JPEG, giới hạn ≤2MB JPG/PNG/WebP (giống cơ chế bìa truyện). Avatar thật hiển thị ngay trên **Header** (`renderAuthInto` dùng `avatarHtml`) và trang Hồ sơ; chưa có avatar thì chữ cái đầu trên gradient `#b85c48→#f59e0b`. **Che email & danh tính chuẩn** (`utils.js`): `maskEmail` che email (`nguyenthanhtai@gmail.com → nguy***@gmail.com`), `formatUserIdentity(profile, fb)` ưu tiên `display_name`, ngược lại dùng email đã che — **không bao giờ lộ nguyên địa chỉ email**. **Admin đặc quyền** (`story.html`/`story.js`): bình luận/đánh giá của `role==='admin'` có **khung viền vàng kim** `rgba(245,158,11,.55)` + **đổ bóng ánh vàng** `0 0 18px rgba(245,158,11,.12)` + nền ánh kim tối ấm (class `tvc-admin-card`); avatar **viền vàng phát sáng** `ring-2 ring-amber-400`; tên **gradient vàng kim–hổ phách** `#fde047→#f59e0b→#d97706` kèm **shimmer** (`tvc-admin-name`, keyframes trong `story.html`); huy hiệu **Vương miện ADMIN** SVG (`svgIcon('crown')`) — "ADMIN" ở bình luận, "ADMIN ĐÁNH GIÁ" ở mục chấm sao. Bình luận/đánh giá tải danh tính (`display_name, avatar_url, role`) qua `fetchProfilesByIds` — avatar tròn sắc nét bên cạnh tên |
| 41 | Đại tu Responsive Mobile — header & mini-player | **Khóa chống tràn ngang**: `html, body { overflow-x: hidden; max-width: 100% }` (style toàn 6 trang HTML) + class `overflow-x-hidden` trên `body` — điện thoại luôn khít 100% chiều rộng, không trượt ngang. **Header Mobile chuẩn 1 hàng** (`layout.js`, breakpoint `md=768`): mobile **ẩn** hàng menu thể loại trải ngang + ẩn chuỗi tên/email cạnh avatar, chỉ giữ **Logo trái** + **Nút Sáng/Tối** + **Avatar tròn thu gọn** (viền vàng nếu admin) + **Nút Hamburger ☰ SVG**. Bấm hamburger mở **Mobile Menu Drawer** thả xuống mượt (transition opacity/translate, backdrop mờ, ESC đóng) chứa: thẻ tài khoản (Avatar + Tên đầy đủ + Huy hiệu ADMIN/Sáng tác), thanh tìm kiếm, danh sách Thể loại (Trang chủ/Tủ sách/các thể loại) + nút Đăng xuất. Desktop (≥768px) giữ dropdown thể loại + tên giới hạn `max-w-[7rem] truncate`. **Mini-Player Mobile** (`read.html`/`read.js`, breakpoint `sm=640`): mobile thu gọn — trái **bìa vuông + tiêu đề chương 1 dòng `truncate` + tên truyện mờ**, phải chỉ **Play/Pause tròn `#b85c48`** + **Đóng ✕**; **ẩn** tiến độ/`-5`/`+5`/`1x`/mở đĩa; **chạm vào tên chương** → nhảy ngay **Chế độ Đĩa Than toàn màn hình** (`mp-meta` bind `enterVinyl`). Desktop (≥640px) giữ đầy đủ điều khiển |
| 42 | Thiết kế lại trang Đăng nhập/Đăng ký | **Nhận diện thương hiệu** (`login.html`): thay logo ô vuông cũ bằng **Logo Cổ thư ánh kim + Mái đình** (đồng bộ `layout.js`), chữ serif "Tài Văn Các" tô gradient `#fde047→#f59e0b→#b85c48`; **ambient glow** nền dịu từ `#b85c48`/`#f59e0b` mờ phía sau form; nút **← Về trang chủ** góc trên trái. **Fix autofill**: CSS `input:-webkit-autofill` với `-webkit-box-shadow: 0 0 0 1000px #161616 inset` + `-webkit-text-fill-color:#f3f4f6` — ô email/mật khẩu khi autofill **không bị mảng trắng chói**. **Form nâng cấp**: icon SVG **Mail** (email)/**Lock** (mật khẩu) trong ô, nút **Con mắt** SVG hiện/ẩn mật khẩu, nút chính gradient `#b85c48→#c96b56` + đổ bóng phát sáng + **spinner SVG** khi xử lý. **Tab viên thuốc** Đăng nhập/Đăng ký mượt. **Đăng ký** thêm ô **Tên hiển thị (Bút danh)** (tùy chọn, `auth.js signUp` nhận `display_name`, sau thành công `login.js` tự `updateProfile` lưu vào bảng `profiles`) + ô **Nhập lại mật khẩu** kiểm tra khớp. Giữ logic redirect `?next=` thông minh, chống vòng lặp |
| 43 | Fix Mobile Menu Drawer mờ & Mini-Player đè lên | **Nguyên nhân**: drawer nằm trong thẻ `<header>` có `backdrop-blur-md` tạo stacking context giữ kẹt z-index, kết hợp `Mini-Player z-[60]` đè lên khiến nội dung menu bị mờ nhòe. **Fix**: render Mobile Menu Drawer **ra `document.body` (portal)** qua `ensureMobileMenuPortal()` để thoát stacking context của header. **Z-index tách biệt**: backdrop nền mờ `z-40` nằm **dưới**, panel ngăn kéo `z-50` nổi **trên cùng** với nền đặc sắc nét `#161616` (không `backdrop-blur`) — chữ bên trong sắc nét 100%. **Mini-Player** hạ xuống `z-30` (`read.html`) — thấp hơn backdrop & drawer, nên khi mở menu trên trang đọc, Mini-Player **không đè lên menu** |
| 44 | Mobile Menu Drawer: tìm kiếm trọn vẹn + nút Đăng ký làm tác giả | **Thanh tìm kiếm trong drawer** (`layout.js`): thêm **nút icon kính lúp** SVG bên phải ô nhập (submit cùng form) — bấm icon **hoặc Enter** đều kích hoạt; submit tự động **đóng Mobile Menu Drawer ngay**. **Chuyển hướng phân nhánh**: trang chủ (có `onSearch`) → gọi callback để đồng bộ từ khóa vào ô tìm chính, lọc truyện và **tự cuộn xuống danh sách kết quả** (`scrollIntoView` tới `#story-grid`/`#danh-sach-truyen`); các trang khác → chuyển hướng **`index.html?q=<từ khóa>`**. **Trang chủ đọc `?q=`** (liên kết từ các trang khác) như `?search=`, tự hiển thị kết quả khi load. **Nút Đăng ký làm tác giả** (Hero trang chủ + menu drawer): **chưa đăng nhập** → `login.html?tab=register&next=profile.html` (sau đăng ký tự nhảy đến trang cá nhân); **đã đăng nhập** → `profile.html` (khu vực tác giả). **`login.js`** tự động mở/kích hoạt **Tab Đăng ký** khi URL có **`?tab=register`** (giữ hỗ trợ legacy `?mode=signup`), F5 giữ đúng form |
| 45 | Tinh gọn Header Desktop — Search Toggle + Dropdown Thể loại | **Bỏ ô `<input>` tìm kiếm dài cố định** trên header Desktop (gây tràn mép phải ở `index.html`): thay bằng **nút icon Kính lúp SVG tròn** (cùng kích thước/phong cách nút Đổi Sáng/Tối) nằm ngay bên trái nút Sáng/Tối, **hiện trên mọi trang Desktop**. Bấm icon hoặc **phím `/`** mở **Search Bar Popover** thả xuống ngay dưới header (portal ra `document.body`, `z-[60]`, nền đặc `#161616`/trắng sắc nét, shadows sâu), **tự động focus** ô nhập; **Enter** lọc truyện trên trang chủ (`onSearch`) hoặc chuyển hướng **`index.html?q=<từ khóa>`** ở các trang khác; **ESC** hoặc **click ra ngoài** đóng. **Menu Desktop gom gọn 4 mục**: `Trang chủ`, `Tủ sách`, **nút dropdown `Thể loại ▾`** (bảng đề thả xuống: Tiên hiệp, Đô thị, Ngôn tình, Huyền huyễn — highlight trạng thái hiện tại), `Tự sáng tác`. Container header đổi thành **`max-w-7xl mx-auto px-4 sm:px-6`**; cụm tài khoản bên phải (Huy hiệu ADMIN + Avatar + Tên hiển thị + Nút Đăng xuất) có `min-w-0` + tên `truncate` — badge ADMIN/Sáng tác + tên chỉ hiện từ **`lg` (≥1024px)** để **không bao giờ bị cắt/tràn** ở md, luôn nằm trọn trong container với khoảng thở mép phải. **bonus**: header không còn tạo `#search-form` trùng id với form tìm kiếm nội dung của `index.html` |
| 46 | Nâng cấp kêu gọi Tác giả + Khung mở đầu mẫu | **Trang chủ**: nút Hero "Đăng ký làm tác giả" đổi thành **"Bắt đầu sáng tác"** kèm **icon cây bút SVG** (1.75px stroke) — chưa đăng nhập → `login.html?tab=register&next=profile.html`; đã đăng nhập → **`admin.html`** (admin / tác giả đã duyệt — có quyền quản lý) hoặc **`profile.html`** (tác giả chờ duyệt, qua `fetchMyProfile` xác định quyền). Bổ sung khối thẻ **"Góc Tác Giả — Biến ý tưởng thành tác phẩm"** ngay sau Hero, liệt kê 3 đặc quyền: **Tự động hóa Sách nói (Audio TTS)** (mọi chương tự có trình đọc giọng nói + Đĩa Than), **Phòng Sáng Tác chuẩn mực** (chống vỡ dấu tiếng Việt, đậm/nghiêng/gạch chân, chia đôi màn hình xem trước), **Tôn vinh Bút danh & Độc giả** (Avatar tùy chỉnh, đánh giá 5 sao, bình luận tương tác) — toàn SVG icon, không emoji. **Phòng Sáng Tác** (`admin.html`/`admin.js`): thêm thanh gợi ý **"Khởi đầu nhanh theo thể loại"** (Tiên hiệp, Đô thị, Ngôn tình, Huyền huyễn) ngay trên khung soạn thảo chương; **chỉ chèn** đoạn mở đầu gợi ý giàu hình ảnh (template riêng từng thể loại, chứa dải phân cảnh `---` mẫu) **khi khung đang trống**, ngược lại toast cảnh báo — giúp tác giả mới vượt qua bỡ ngỡ và viết tiếp dễ dàng (chèn xong tự dispatch `input` để đếm từ/đựng nháp/see preview). **Header Desktop**: tên hiển thị `max-w-[120px] truncate` (giữ nguyên Search Toggle + Dropdown Thể loại + `max-w-7xl` từ #45), cụm tài khoản không bao giờ tràn |
| 47 | Fix skeleton kẹt Danh sách truyện trên Trang chủ (hậu PR #24) | **Nguyên nhân**: PR #24 bỏ ô `<input>` tìm kiếm khỏi header — selector `#search-form`/`#search-input` trong `home.js` (trước đây gắn vào form tìm kiếm của header) giờ trả **null**; `bindEvents()` gắn sự kiện không kiểm tra null → `TypeError: Cannot read properties of null` → `init()` dừng trước `loadStories()` → grid kẹt khung xương vĩnh viễn. **Fix**: (1) `index.html` bổ sung **ô tìm kiếm chính `#search-form`/`#search-input`** ngay khu vực Danh sách truyện (trở lại UI tìm kiếm của trang chủ, icon kính lúp SVG inline 1.75px) — selector khớp 100%; (2) `bindEvents()` toàn bộ dùng **kiểm tra tồn tại** (`?.`) trước `addEventListener`/đọc thuộc tính (form, input, pagination, headerPagination, genreFilter, shelf); `renderPagination` null-safe. (3) **Cô lập render**: `loadStories` wrap phần render (grid/meta/pagination) trong **`try/catch/finally`** — lỗi giao diện phụ không làm mất danh sách, có **`renderGridFallback`** render tối thiểu (tiêu đề + tác giả + thể loại), `finally` tắt `aria-busy`; **`renderError`** nâng cấp thành thông báo rõ ràng + nút **"Thử lại"** (`#grid-retry`) thay vì chỉ chữ đỏ. (4) Thêm icon `alert` SVG vào `utils.js`. **Kiểm thử thực thi thật**: jsdom load **index.html thật** — 4/4 scenario: render đầy đủ 3 truyện (skeleton tắt, `aria-busy=false`, chips + meta OK), form tìm kiếm filter đúng, lỗi kết nối hiện thông báo + Thử lại khôi phục, **DOM thiếu `#search-form` không còn TypeError**; regression toàn bộ (header 7/7, mobile drawer 3/3, hero CTA 3 mode, admin starter 3/3, login tab) pass |
| 48 | Bảng Xếp Hạng + Bộ Lọc Nâng Cao trên Trang chủ | **Tổng hợp đánh giá** (`api.js`): thêm `fetchStoryRatingsSummary()` — gom nhóm `public.story_ratings` theo `story_id` lấy điểm trung bình + tổng lượt đánh giá, **bọc try/catch** an toàn — bảng chưa có/trống/lỗi → `avgRating = 0, ratingCount = 0`, không throw, không treo trang. **Badge sao**: thẻ truyện hiển thị icon sao SVG vàng `#f59e0b` + điểm (`4.9`) kèm số lượt khi có đánh giá. **Bảng Xếp Hạng Tài Văn Các** (`index.html`/`home.js`): 3 tab — **Top Lượt xem** (`views` desc), **Top Đánh giá cao** (`avgRating` desc, bằng điểm thì ưu tiên `ratingCount` cao hơn — sắp xếp client-side trên pool top-30 vì không join trên server), **Truyện mới nhất** (`created_at` desc) — Top 6 dạng danh sách thẻ: **hạng 1-3 có huy hiệu thứ hạng** (vàng `#f59e0b` / bạc `#cbd5e1` / đồng `#d97706`) + ảnh bìa thu nhỏ + tiêu đề + bút danh + chỉ số (lượt xem / điểm sao / số chương), click mở thẳng `story.html?id=`. **Bộ Lọc Nâng Cao**: thanh công cụ trên lưới hỗ trợ **lọc đồng thời** — từ khóa (tên truyện/tác giả) + Thể loại (chips) + **Trạng thái** (Tất cả/Đang ra `ongoing`/Hoàn thành `completed`/Tạm dừng `paused`, qua `fetchStories` thêm `progress` + `in('progress_status')`) + **Sắp xếp** (Mới cập nhật/Lượt xem cao nhất/Đánh giá sao cao nhất/Nhiều chương nhất — sort `rating` lấy toàn bộ kết quả (cap 60) sắp xếp client-side phân trang trong bộ nhớ). Đếm kết quả **"Hiển thị N tác phẩm"** + nút **"Xóa bộ lọc"** chỉ hiện khi có điều kiện bật; giao diện flex-wrap không tràn ngang. **Kiểm thử**: jsdom + index.html thật — 3 mode ratings (có dữ liệu 8/8 / trống / lỗi): grid + badge sao, 3 tab leaderboard đúng thứ tự, lọc trạng thái, sắp xếp, xóa bộ lọc, tab dùng cache; regression toàn bộ pass |
| 49 | **Tái cấu trúc bố cục Trang chủ** — gọn gàng, ưu tiên trải nghiệm đọc | Thay đổi **luồng 5 tầng** theo thứ tự ưu tiên người đọc: **Tầng 1 Hero tinh gọn** (giảm padding `py-6/py-8`, giữ 2 nút Khám phá truyện / Bắt đầu sáng tác) → **Tầng 2 Tủ sách 1 tầng** (gom Đọc dở + Đang theo dõi thành 1 khối, **2 tab chuyển đổi nhanh** Đang đọc dở / Đang theo dõi, mỗi tab tối đa 4 thẻ; **chỉ hiện khi có dữ liệu**, rỗng thì ẩn cả khối) → **Tầng 3 Kho Truyện Chính** (di chuyển lên trung tâm; **bỏ ô tìm kiếm chính** — Header Kính lúp đã có popover chung cho toàn trang + Mobile Drawer, vẫn giữ filter keyword qua Header Search Popover/Mobile Drawer `onSearch`) → **Tầng 4 Bảng Xếp Hạng Tài Văn Các** (giữ nguyên 3 tab) → **Tầng 5 Góc Tác Giả** (3 đặc quyền chuyển xuống cuối trang, phía trên Footer). **Bộ lọc & sắp xếp** gom thành **1 hàng** (flex-wrap): Thể loại chips + Trạng thái (Tất cả/Đang ra/Hoàn thành/Tạm dừng) + Sắp xếp select, kèm đếm "Hiển thị N tác phẩm" + nút Xóa bộ lọc. **Thẻ truyện đồng bộ nút bấm**: **bỏ badge "Audio" đè góc ảnh bìa**; mỗi thẻ chỉ 1 **nút hành động chính** ở đáy (**Đọc ngay** nếu ≥1 chương, **Xem chi tiết** nếu 0 chương) kèm **icon Tai nghe nhỏ** bên cạnh mở nhanh chế độ nghe Audio. Icon vẫn 100% `svgIcon()`, hệ màu Dark-first giữ nguyên. **Kiểm thử**: jsdom + index.html thật — 7 scenario (render đầy đủ, header search filter, lỗi+Thử lại, null-guard shelf-tabs, shelf tabs chuyển đổi/chỉ hiện khi có dữ liệu/rỗng ẩn, card 1 nút chính + icon tai nghe không badge Audio) + regression leaderboard 3 mode ratings + toàn bộ suite (header 7/7, mobile 3/3, hero CTA, admin starter, login) pass |
| 50 | **Trang trí Tết Đinh Mùi 2027** trên Trang chủ | **Băng rôn chúc mừng** (`index.html`): dải mảnh ở đầu trang, nền **gradient đỏ son trầm `#7f1d1d` → `#450a0a`** + **viền dưới vàng kim `#f59e0b/40`**, nội dung icon SVG **đèn lồng** (bên trái) + **hoa mai vàng** (bên phải) + dòng chữ ánh kim "Chúc Mừng Năm Mới Đinh Mùi 2027 — Tài Văn Các kính chúc độc giả & tác giả một năm vạn sự hanh thông, bút lực dồi dào", nút **đóng ✕ SVG** góc phải — **lưu trạng thái ẩn vào `sessionStorage`** (`tvc_ribbon_closed`), F5 giữ trạng thái. **Hero Banner cổ phong** (`index.html`): giữ kích thước gọn & 2 nút, thêm **viền vàng `border-amber-500/25`** + ánh sáng nền ấm **đỏ trầm `#991b1b/10` + hổ phách `amber-500/10`**; **2 họa tiết SVG cành mai vàng & đèn lồng treo** tinh xảo, `pointer-events-none`, mờ nhẹ ở **góc trên phải + góc đối xứng trái**, tuyệt đối không che chữ; **huy hiệu "XUÂN ĐINH MÙI 2027"** viền vàng kim ngay cạnh nhãn phía trên tiêu đề chính. **Hiệu ứng cánh hoa mai rơi** (`home.js` + `index.html`): **canvas** `#petal-canvas` **`pointer-events-none`** phủ kín (`fixed inset-0 h-full w-full`, không tràn ngang), tối đa **15 cánh desktop / 10 cánh mobile** (mobile giảm để đảm bảo mượt), rơi chậm, sway + xoay nhẹ, **rAF 60fps**, tự resized theo DPR; **nút icon hoa mai SVG** `#petal-toggle` trên thanh công cụ (`aria-pressed`, trạng thái lưu `sessionStorage` `tvc_petal_on`), mặc định **bật** trừ khi người dùng tắt hoặc `prefers-reduced-motion: reduce`; không hỗ trợ canvas thì bỏ qua an toàn. **Kiểm thử**: jsdom + index.html thật — 7 scenario Tết (ribbon hiện/đóng/lưu sessionStorage/F5 giữ trạng thái, Hero viền vàng + họa tiết SVG + huy hiệu, toggle cánh hoa, canvas không tràn, 0 emoji, bố cục 5 tầng giữ nguyên) + regression toàn bộ pass |
| 51 | **Thay thế cành mai bằng cụm Đèn lồng đôi + Quạt xếp + Vân mây Á Đông** | **Gỡ bỏ hoàn toàn** họa tiết SVG **cành mai vàng** góc phải Hero, lớp **canvas cánh hoa rơi** trên màn hình và **nút icon hoa mai** trên thanh công cụ lọc (và toàn bộ code petal trong `home.js` — canvas, rAF loop, toggle, sessionStorage `tvc_petal_on`). **Thay thế bằng cụm đồ họa Tết Cổ Phong & Thư Các tinh xảo** (`index.html`): cụm SVG vector **nét mảnh `stroke-width="1.2"`**, màu **vàng kim `#f59e0b` pha đỏ trầm `#b85c48`**, **độ mờ `opacity-35` (~0.22-0.35)**, `pointer-events-none` ở góc trên bên phải Hero gồm: **hai chiếc đèn lồng cổ điển** treo **so le cao độ** (1 trước vàng kim, 1 sau đỏ trầm nhỏ hơn) với **dây tua rua thanh mảnh**, **một chiếc quạt xếp xòe nan** tinh tế nằm chếch phía sau cụm đèn, **dải vân mây cổ điển** uốn lượn tạo chiều sâu như tranh thủy mặc. **Bổ sung viền góc cổ điển (corner ornament)** nét mảnh ở **góc trên bên trái** và **góc dưới bên phải** của khung Hero như trang bìa cổ thư sang trọng. **Giữ nguyên** huy hiệu `XUÂN ĐINH MÙI 2027`, dải băng rôn chúc Tết trên cùng và ánh sáng nền ấm áp của Hero. **Kiểm thử**: jsdom + index.html thật — 7 scenario Tết (ribbon, hero viền vàng + huy hiệu, cụm đèn lồng đôi/quạt/vân mây không còn cành mai, viền góc 2 góc, 0 emoji, bố cục 5 tầng giữ nguyên) + regression toàn bộ pass |
| 52 | **Thay thế cụm góc phải Hero bằng Mái Đình Thư Các & Đèn Lồng Đón Xuân** | **Gỡ bỏ** cụm **quạt xếp** cũ (chồng nét như lồng bàn) và **2 cụm viền góc/lá thừa** ở góc trên trái & góc dưới phải của khung Hero. **Vẽ lại cụm kiến trúc "Mái Đình Thư Các & Đèn Lồng Đón Xuân"** (`index.html`, SVG **nét mảnh `stroke-width="1.2"`, `opacity-35` (~0.25–0.35), màu vàng kim `#f59e0b` & đỏ trầm `#b85c48`**, `pointer-events-none`, **tách bạch tuyệt đối không chồng nét**): **vòng trăng tròn mờ phía sau** (`fill` opacity `0.06`, không nét gạch chéo) làm nền tôn lên các chi tiết; **mái đình cong cổ điển** vút thanh thoát ở góc trên phải — **đồng điệu biểu tượng Logo Tài Văn Các** (nhịp mái cong `C`, quả vút góc mái, chân mái liêm); **hai chiếc đèn lồng treo** từ chân mái ở **2 vị trí lệch hoàn toàn** (1 vàng kim, 1 đỏ trầm), giữ **khoảng thở thoáng**, không đè lên nét mái hay chồng lên nhau. **Giữ nguyên** huy hiệu `XUÂN ĐINH MÙI 2027` và dải băng rôn chúc Tết trên cùng. **Kiểm thử**: jsdom + index.html thật — 7 scenario Tết (ribbon, hero viền vàng + huy hiệu, cụm Mái Đình/đèn lồng tách bạch không còn quạt, viền góc thừa đã dọn, 0 emoji, bố cục 5 tầng giữ nguyên) + regression toàn bộ pass |
| 53 | **Nâng cấp khu vực Quản trị (chỉ `role === 'admin'`)** — Ghi nhận truy cập · Toàn bộ truyện · Khóa tài khoản · Thông báo toàn trang | **1) Lịch sử truy cập**: `layout.js` tự động ghi `public.visit_logs` mỗi khi mở trang (session_id ngẫu nhiên theo phiên lưu `sessionStorage`, user_id + tên hiển thị nếu đăng nhập hoặc "Khách vãng lai", page_path, page_title, device_type Mobile/Desktop theo `matchMedia('(max-width: 768px)')`, referrer); **chống spam F5**: cùng 1 đường dẫn chỉ ghi tối đa 1 bản / **10 giây**; ghi log **im lặng** (lỗi chỉ `console.warn`, không làm hỏng trang). Tab **"Lịch sử truy cập"** (admin): KPI nhanh (lượt xem hôm nay, số phiên, Mobile vs Desktop qua RPC `get_visit_stats`), bảng nhật ký **mới nhất lên đầu** (Thời gian, Người dùng/Khách, Trang có link, Thiết bị **icon SVG** Mobile/Desktop, Nguồn), tìm kiếm theo tên/trang/nguồn, lọc Thành viên/Khách, nút **"Dọn dẹp log cũ (> 7 ngày)"** (confirm + `deleteOldVisitLogs`). **2) Toàn bộ truyện**: tab **"Tất cả truyện"** (admin) — liệt kê **toàn bộ truyện mọi tác giả** (tên, bút danh, thể loại, số chương — đếm client-side qua 1 query chapters, lượt xem, trạng thái Đang ra/Hoàn thành/Tạm dừng + Công bố/Ẩn); admin trực tiếp **Chỉnh sửa** (mở form truyện), **Đổi trạng thái** luân chuyển Đang ra → Hoàn thành → Tạm dừng, **Xóa** (hộp thoại xác nhận). **3) Khóa/Mở khóa tài khoản** (`profiles.is_banned`): tab **Ủy quyền / Thành viên** thêm nút **"Khóa tài khoản / Mở khóa"** (confirm + `banUser`/`unbanUser`); **kiểm tra `is_banned`** ở `story.js` (gửi bình luận — thay khung soạn bằng thông báo chặn + chặn submit; đánh giá sao — nút sao disabled + thông báo) và `admin.js` (vào phòng sáng tác — toast chặn); trạng thái "Tài khoản bị khóa" hiển thị trong danh sách thành viên. **4) Thanh thông báo toàn trang**: khu vực nhỏ trong Admin để nhập nội dung, chọn màu (**Vàng hổ phách / Đỏ khẩn cấp / Xanh thông báo**) + **Bật/Tắt** switch, lưu vào `public.site_settings` (`key='global_banner'`, value JSON); `layout.js` tự động đọc + **hiển thị thanh trên đầu mọi trang** khi Admin bật (prepend vào body, escape nội dung, 3 màu token). **Phân quyền cứng**: tài khoản `author` thường **tuyệt đối không thấy** các tab quyền lực của Admin (Lịch sử truy cập, Tất cả truyện, khóa tài khoản, thông báo) — `init()` loại bỏ khỏi DOM + `setTab` ép về 'stories'. Icon 100% `svgIcon()` (thêm mobile/desktop/history/trash/bell/filter/lock), 0 emoji. **SQL**: `sql/visit_logs_site_settings.sql` — bảng `visit_logs` (insert public, select/delete admin) + `site_settings` (select public, write admin) + RPC `get_visit_stats`. **Kiểm thử**: jsdom harness — admin 31 checks (2 tab mới + panel + visit stats/list/icon/Khách + tất cả truyện cột/nút + cycle trạng thái + edit/xóa + banner toggle/save + dọn log), author 13 checks (tất cả tab Admin bị xóa khỏi DOM, chỉ thấy Quản lý truyện), layout visit/banner 14 checks × 3 màu + Mobile/Desktop + 10s anti-spam + khách/đăng nhập, story ban gate 8 checks (banned chặn bình luận+đánh giá, normal OK), regression toàn bộ suite pass |
| 54 | **Chuông Thông Báo (Notification Bell)** | Nút **icon Chuông SVG** trên Header (cạnh Kính lúp/Sáng-Tối Desktop; trong thanh điều hướng Mobile) **chỉ hiện khi đăng nhập**; **huy hiệu chấm đỏ/số lượng** khi có thông báo chưa đọc (`is_read === false`); bấm mở **Popover** danh sách (**mới nhất lên đầu**), bấm từng thông báo -> **chuyển thẳng trang truyện tương ứng + đánh dấu `is_read = true`**, có nút **"Đánh dấu tất cả đã đọc"** (`markAllNotificationsRead`); tự refresh nhẹ (focus + 60s interval) để huy hiệu luôn mới. Tự động tạo thông báo `public.notifications` ở **3 sự kiện**: **bình luận mới** -> thông báo tác giả (tránh tự thông báo khi tác giả tự bình luận), **đánh giá sao** -> thông báo tác giả kèm số sao, **Admin duyệt quyền tác giả** -> chúc mừng người được duyệt. Icon 100% `svgIcon()` (bell/quote/star/crown), 0 emoji. **SQL**: `sql/notifications_events.sql` — bảng `public.notifications` (user_id, story_id, type `comment|rating|author_approved`, title, message, is_read, created_at) + RLS (insert public, select own/admin, update own read-only, delete own/admin) + ghi chú tạo `public.is_admin()` + `alter table stories add tags text[]` nếu chưa có |
| 55 | **Custom Tags (Tag tùy chỉnh)** | Cột `public.stories.tags TEXT[]` đã có. Form **Thêm/Sửa truyện** trong Admin thêm ô nhập **tag** (**dấu phẩy/Enter** thêm chip, **tối đa 6 tag**, trim + **chống trùng** + loại ký tự nguy hiểm `[%_]` qua `normalizeTags`); **hiển thị chip tag** trên **thẻ truyện Trang chủ** và **trang Chi tiết** (viền vàng `#f59e0b/40`, click lọc); **bấm chip tag -> tự động lọc** danh sách truyện trên Trang chủ (URL `?tag=...` + chip lọc có nút x bỏ lọc). Icon 100% `svgIcon()` (tag), 0 emoji |
| 56 | **Bảng Điều Khiển Sự Kiện Tùy Chỉnh (Event Dashboard)** | Tab **"Quản lý Sự kiện"** trong Admin (**chỉ `role === 'admin'`**, tác giả thường không thấy) lưu vào `public.site_settings` **key `active_event`** (JSON: `enabled`/`name`/`description`/`prize`/`end_date`/`tag`). Admin tùy chỉnh **bật/tắt, tên, mô tả, phần thưởng, ngày kết thúc, tag tham gia (tùy chọn)**. **Trang chủ** chỉ hiển thị khối **"Sự Kiện Đang Diễn Ra"** (**viền vàng `#f59e0b`**) khi `enabled === true`; nếu có **tag tham gia**, khối tự **liệt kê truyện gắn tag** (tối đa 4 thẻ) + nút **"Xem tất cả truyện"** lọc theo tag. Icon 100% `svgIcon()` (thêm flag/trophy), 0 emoji |
| 57 | **Fix lọc Thành viên/Khách vãng lai + nút Xóa tất cả log + làm mới KPI** | Sửa lỗi lọc trong `fetchVisitLogs`: **Thành viên** dùng `.not('user_id', 'is', null)` và **Khách vãng lai** dùng `.is('user_id', null)` — thay thế cú pháp sai `.is('user_id', 'not.is.null')` / `.is('user_id', 'is.null')`. **Bổ sung nút "Xóa tất cả log"** (`btn-delete-all-visits`, đỏ khẩn cấp) trong tab **Lịch sử truy cập** — xác nhận rõ + gọi **`deleteAllVisitLogs()`** (xóa toàn bộ bảng `visit_logs`, RLS chỉ admin), sau đó **làm mới cả KPI** (`fetchVisitStats`) và danh sách (`fetchVisitLogs`) |
| 58 | **Fix crash Chuông Thông Báo** — thay `this.notifWired` bằng biến cờ cấp module | Sửa lỗi runtime `Cannot read properties of undefined (reading 'notifWired')` tại `wireNotifPopover` (layout.js) treo toàn bộ trang chủ ở trạng thái "Đang tải...". **Nguyên nhân**: trong ES Module, hàm độc lập `wireNotifPopover()` không có `this` hợp lệ khi đọc/gán thuộc tính chống gắn trùng. **Fix**: thay `this.notifWired` (hoặc `document.dataset.notifWired`) bằng **biến cờ cấp module `let notifWired = false;`** — kiểm tra/gán trong cùng module, an toàn tuyệt đối, không phụ thuộc ngữ cảnh `this` hay DOM attribute. Kiểm tra toàn bộ phần Chuông thông báo: không còn chỗ nào dùng `this.` trong hàm độc lập. `node --check assets/js/*.js` pass |
| 59 | **Fix hiển thị khối Sự Kiện Đang Diễn Ra** — bổ sung container trong index.html | Sự kiện đã lưu vào site_settings key active_event nhưng Trang chủ không hiển thị khối "Sự Kiện Đang Diễn Ra". **Nguyên nhân**: index.html **thiếu container** DOM để home.js ghi nội dung — renderEventSection tìm #event-section không thấy, bỏ qua. **Fix**: thêm <section id="event-section"> ngay dưới Hero Banner, trước phần Tủ sách (Tầng 2). home.js renderEventSection đã đọc đúng JSON (enabled/name/description/prize/end_date/tag) và **hiển thị kể cả khi chưa có truyện gắn tag** (thể hiện "Chưa có truyện nào tham gia sự kiện này"). loadActiveEventSection() gọi trong init() cùng lúc với loadStories. node --check assets/js/*.js pass |
| 60 | **Fix Tag tham gia sự kiện** — đủ cột tags + gom tag đang gõ + so sánh không phân biệt hoa/thường | Khối Sự Kiện báo "Chưa có truyện nào tham gia" dù đã gắn tag Cool-writer cho truyện. **Nguyên nhân 3 điểm**: (1) **api.js** — `STORY_COLS` và `fetchStoriesForAdmin` select thiếu cột `tags` -> `story.tags` luôn undefined; **fix**: thêm `tags` vào danh sách cột trả về. (2) **admin.js** — tag gõ dở trong input không được gom khi bấm "Lưu truyện" (cần Enter/phẩy); **fix**: trong handler submit tự động `addStoryTag(els.storyTags.value)` rồi clear input. (3) **home.js** — so sánh tag phân biệt hoa/thường; **fix**: thêm helper `normTag()` (trim + toLowerCase) — chuẩn hóa tag sự kiện lẫn `story.tags` trước khi so sánh trong `renderEventSection`, `loadActiveEventSection` (có fallback fetch toàn bộ + lọc client-side khi server over() không khớp hoa/thường), và `loadStories` khi lọc tag trên Trang chủ. `node --check assets/js/*.js` pass |
| 61 | **Đủ `author_id` + Chuông thông báo Bình luận / Đánh giá / Chương mới** | (1) **api.js** — `fetchStoryById()` select tường minh `STORY_DETAIL_COLS` **luôn bao gồm `author_id`** (fallback `'*'` nếu DB thiếu cột mở rộng); thêm `createNotification()` ghi vào `public.notifications` (`insertNotification` giữ làm alias) và `fetchStoryFollowerIds()` đọc `user_id` từ bảng `follows`. (2) **story.js** — khi gửi bình luận mới hoặc đánh giá sao (`story_ratings`) thành công, nếu `story.author_id` tồn tại và khác `currentUser.id` thì gọi `createNotification()` (`user_id: story.author_id`, `story_id: story.id`, `type: 'comment'` / `'rating'`, kèm `title`, `message`), `console.warn` nếu có lỗi; tránh tự thông báo khi tác giả tự tương tác. (3) **admin.js** — **chỉ khi tạo chương mới** (không tính sửa chương cũ), lấy danh sách `user_id` từ bảng `follows` theo `story_id`, **loại trừ chính tác giả**, rồi gọi `createNotification()` cho từng người với `type: 'comment'`, `title: 'Chương mới: ' + story.title`, `message: 'Vừa cập nhật ' + chapter.title` (lỗi chỉ `console.warn`, không chặn lưu chương). **SQL**: `sql/follows.sql` — bảng `follows` (user_id, story_id, created_at) + RLS (chính mình / tác giả truyện / admin đọc; chỉ chính mình insert/delete). `node --check assets/js/*.js` pass |
| 62 | **Fix nút "Xóa tất cả log" trong Admin** — `DELETE requires a WHERE clause` | Nút **"Xóa tất cả log"** (tab Lịch sử truy cập) báo lỗi `Lỗi xóa log: DELETE requires a WHERE clause` vì `deleteAllVisitLogs()` trong `api.js` gọi `.from('visit_logs').delete()` không có điều kiện `WHERE`, bị PostgREST/Supabase từ chối. **Fix**: thêm điều kiện luôn đúng `.not('id', 'is', null)` vào chuỗi xóa (`.delete().not('id', 'is', null).select('id')`) — vẫn xóa toàn bộ bảng `visit_logs` (RLS chỉ admin), sau đó `admin.js` làm mới KPI + danh sách như cũ. `node --check assets/js/*.js` pass |
| 63 | **Sửa triệt để Chuông thông báo + Hộp thư "Nhắn với Admin"** | **1) Chuông (`layout.js` / `api.js` / `story.js`)**: `fetchNotifications()` xác nhận truy vấn đúng `public.notifications` theo `user_id = currentUser.id`, `order('created_at', {ascending:false})`, đủ cột `id, user_id, story_id, type, title, message, is_read, created_at` (tuyệt đối không dùng cột `link` — đích chuyển hướng được tính client-side từ `story_id`/`type`/`title`); `createNotification()` **bỏ `.select('id')`** sau insert để RETURNING không bị chặn bởi RLS SELECT khi gửi thông báo cho người khác; `wireNotifPopover()` gọi `ensureNotifPopover()` **trước** khi gắn sự kiện cho `#notif-list`/`#notif-mark-all` (trước đây gắn vào phần tử chưa tồn tại) + `refreshNotifications()` bọc try/catch; `story.js` thêm `resolveStoryAuthorId()` (fallback fetch lại nếu thiếu `author_id`), `notifyStoryAuthor()` cho bình luận/đánh giá, và `notifyAdminUsers()` khi bình luận chứa từ khóa `@admin`/`admin`/`hỗ trợ`/`báo lỗi` từ thành viên khác; `admin.js` báo Admin khi có truyện mới đăng. **2) Hộp thư Hỗ trợ**: `sql/admin_messages.sql` — bảng `public.admin_messages` (`id`, `sender_id`, `sender_name`, `subject`, `content`, `admin_reply`, `status` `'open'|'replied'`, `created_at`) + RLS (thành viên insert/select tin của mình; admin select/update/delete tất cả) + RPC `get_admin_user_ids()` security definer; `api.js` thêm `fetchAdminUserIds`/`notifyAdminUsers` + CRUD `admin_messages`; `profile.html`/`profile.js` thêm khối **"Hộp thư Hỗ trợ / Nhắn Admin"** (form Tiêu đề + Nội dung + lịch sử kèm phản hồi Admin; khi gửi tự `notifyAdminUsers()` với title `"Tin nhắn mới từ tác giả: [Tên]"`), `admin.html` thêm nút lối tắt **"Nhắn Admin"** trong Phòng Sáng Tác; `admin.html`/`admin.js` thêm tab **"Hộp thư Tác giả"** (huy hiệu số tin chưa trả lời) — Admin đọc, **"Gửi phản hồi"** cập nhật `admin_reply` + `status='replied'` và gọi `createNotification()` cho người gửi với `title: 'Admin đã trả lời tin nhắn của bạn'`, `message: subject`. 100% icon vector `svgIcon()`, 0 emoji. `node --check assets/js/*.js` pass |
| 64 | **Nút nổi "Nhắn với Admin" toàn trang** | `layout.js` thêm **Floating Support Button** được portal ra `document.body` (`fixed bottom-5 right-5 z-40`) nên luôn hiện ở góc dưới phải mà **không thay đổi bố cục 5 tầng của Trang chủ**: nút tròn 56px nền gradient `#b85c48 → #f59e0b`, icon vector `svgIcon('mail')` và tooltip/nhãn **"Nhắn Admin"**. **Khách chưa đăng nhập** bấm nút sẽ chuyển tới `login.html`; **Thành viên/Tác giả đã đăng nhập** mở Modal "Nhắn với Admin" ngay tại chỗ gồm Tiêu đề, Nội dung, nút **Gửi tin** và link **"Xem lịch sử phản hồi của Admin"** dẫn tới `profile.html#admin-messages` — gửi qua `createAdminMessage()` vào `public.admin_messages`, sau đó `notifyAdminUsers()` báo Chuông cho mọi Admin với title `"Tin nhắn mới từ tác giả: [Tên]"` (lỗi hiển thị tại Modal + `console.warn`, không chặn đóng Modal); Modal đóng bằng nút X, click nền hoặc phím Esc. **Admin** thấy huy hiệu đỏ đếm tin `status = 'open'` ('99+' khi vượt 99) được làm mới theo trạng thái đăng nhập qua `fetchAllAdminMessages()`, bấm nút sẽ mở thẳng `admin.html?tab=messages`; `admin.js` đọc query này và chỉ mở tab **"Hộp thư Tác giả"** cho Admin. Tránh chồng lấn: nút cuộn lên đầu ở `story.js` được dời lên trên bên mobile và sang trái bên desktop; ở trang đọc, nút nổi tự nâng lên trên mini-player khi player hiện. 100% `svgIcon()`, 0 emoji. `node --check assets/js/*.js` pass |
| 65 | **Hiện tên người tương tác trên Chuông + nút "Trả lời" bình luận** | `story.js` thêm `getActorName(profile, user)` = `profile?.display_name || user?.email?.split('@')[0] || 'Một độc giả'` và dùng trong câu chữ thông báo thay cho ẩn danh: đánh giá sao ghi **"`[Tên] vừa đánh giá [N] sao cho \"[Tên truyện]\".`"**, bình luận mới ghi **"`[Tên] vừa bình luận trong \"[Tên truyện]\": \"[nội dung rút gọn]\"`"** (vẫn qua `notifyStoryAuthor()`, tránh tự thông báo). Mỗi bình luận trong `renderComments()` có thêm nút nhỏ **"Trả lời"** (`svgIcon('reply')` — icon mới trong `utils.js`, cạnh nút Xóa/thời gian): bấm sẽ cuộn lên ô nhập bình luận, điền sẵn tiền tố **`@[Tên] `**, đặt con trỏ cuối dòng và lưu **`replyToUserId`** của chủ bình luận; gửi thành công ngoài thông báo cho tác giả còn gọi `notifyReplyToCommentOwner()` → `createNotification()` vào Chuông chủ bình luận với `title: 'Có người trả lời bình luận của bạn'`, `message: '[Tên] đã nhắc đến bạn trong "[Tên truyện]".'` — bỏ qua khi tự trả lời chính mình hoặc người được trả lời là tác giả truyện (đã có thông báo bình luận, tránh trùng 2 thông báo); xóa đích trả lời sau khi gửi thành công, lỗi chỉ `console.warn`. 100% `svgIcon()`, 0 emoji. `node --check assets/js/*.js sw.js` pass |
| 66 | **Biến web thành PWA + Thông báo đẩy trình duyệt (Realtime)** | **PWA**: `manifest.webmanifest` ở gốc (`name`/`short_name` "Tài Văn Các", `start_url: "/index.html"`, `display: "standalone"`, `background_color: "#121212"`, `theme_color: "#b85c48"`, bộ icon PNG 192/512 + SVG + maskable trong `assets/pwa/` vẽ từ họa tiết logo Tài Văn Các) và `sw.js` ở gốc (`skipWaiting` lúc install, `clients.claim` lúc activate, `notificationclick` đóng thông báo rồi **focus cửa sổ đúng trang đích** — điều hướng bằng `navigate()` nếu đang ở trang khác, hoặc `openWindow` khi chưa có cửa sổ; URL đích luôn bị ép về origin hiện tại). Cả 6 trang (`index/story/read/login/profile/admin.html`) gắn `<link rel="manifest" href="/manifest.webmanifest">` + `<meta name="theme-color" content="#121212">`. **Thông báo thiết bị** (`layout.js`): đăng ký `navigator.serviceWorker.register('/sw.js')` khi tải trang; nút **`svgIcon('bell')` "Bật thông báo trên thiết bị"** (`data-device-notif-btn`, gắn bằng delegation) đặt trong hộp Chuông header **và** thẻ "Thông báo trên thiết bị" trên `profile.html` — bấm để xin quyền `Notification.requestPermission()` (chưa đăng nhập → `login.html`), khi `Notification.permission === 'granted'` nhãn đổi thành **"Đã bật thông báo"** và nút bị khóa; khi đã đăng nhập + đã cấp quyền, đăng ký kênh **Supabase Realtime `postgres_changes` INSERT trên `public.notifications` lọc `user_id=eq.[currentUser.id]`** (tháo kênh khi đăng xuất/đổi tài khoản): mỗi tin mới tới thì **cập nhật chấm đỏ Chuông tức thì** (optimistic + `refreshNotifications()`, không cần F5) và gọi `registration.showNotification(title, { body: message, tag: id, data: { url } })` với `url` tính từ `notifHref()` (trang truyện / `admin.html` / `profile.html#admin-messages`) để popup hệ thống hiện cả khi ở tab khác hoặc thu nhỏ trình duyệt. SQL: `sql/notifications_events.sql` bổ sung DO-block thêm bảng `notifications` vào publication `supabase_realtime` (chạy lại an toàn). Menu mobile giữ nguyên không thêm nút. 100% `svgIcon()`, 0 emoji. `node --check assets/js/*.js sw.js` pass, manifest hợp lệ JSON |
| 67 | **Thanh thông báo toàn trang phát Chuông cho toàn bộ thành viên** | Khung **"Thanh thông báo toàn trang"** (`admin.html`) thêm checkbox **`banner-send-bell` — "Gửi kèm vào Chuông thông báo cho toàn bộ thành viên"** (mặc định tích chọn, ngay trên nút **Lưu thông báo**). `saveBanner()` trong `admin.js` vẫn lưu `site_settings` qua `upsertSiteBanner()` như cũ; **chỉ khi** công tắc *"Bật thanh thông báo"* đang BẬT + nội dung không rỗng + checkbox đang tích mới gọi `broadcastNotification()` trong `api.js` (tầng dữ liệu): ưu tiên **RPC `supabase.rpc('broadcast_notification', { p_title: 'Thông báo từ Ban Quản Trị', p_message: content, p_exclude_self: true })`** (security definer, trả số dòng đã gửi, loại trừ Admin đang gửi); RPC chưa tồn tại thì **fallback** lấy toàn bộ `profiles` (loại trừ phiên Admin hiện tại) rồi **insert hàng loạt theo lô 500** vào `public.notifications` với `type: 'system'`, `story_id: null`. Admin thấy xác nhận rõ ràng cả ở trạng thái khung lẫn toast: **"Đã lưu banner và gửi thông báo chuông tới X thành viên."** (X từ RPC/fallback; lỗi phát chuông hiện riêng "Đã lưu banner nhưng gửi chuông thất bại: ..." và `console.warn`, banner vẫn được lưu). Phía nhận (`layout.js`): `notifTypeIcon()` nhận diện `type === 'system'` bằng **`svgIcon('megaphone')` màu vàng kim `#f59e0b`** (icon mới trong `utils.js`); `notifHref()` đưa thông báo hệ thống về **`/index.html`** — bấm mục Chuông (đã có sẵn luồng đánh dấu đã đọc trước khi chuyển trang) hay popup PWA đều về trang chủ; đồng thời các dòng `system` phát qua Realtime nên thành viên đã bật thông báo thiết bị nhận popup hệ thống tức thì như Decision #66. **SQL** trong `sql/notifications_events.sql`: CHECK `type` mở rộng thêm `'system'` (cả khai báo tạo bảng lẫn DO-block ALTER cho DB cũ) + RPC `public.broadcast_notification(p_title, p_message, p_exclude_self)` (chỉ `is_admin()` được gọi, insert `type='system'` cho mọi `profiles` trừ `auth.uid()` khi `p_exclude_self`, `grant execute ... to authenticated`). 100% `svgIcon()`, 0 emoji. `node --check assets/js/*.js` pass |
| 68 | **Cải thiện đóng/mở hộp Chuông thông báo (desktop + mobile)** | Popover `#notif-popover` trong `layout.js` (`ensureNotifPopover`/`wireNotifPopover`): thêm **nút đóng `X` (`#notif-close`, `aria-label="Đóng thông báo"`, icon vector `svgIcon('close')` — bổ sung icon `close` vào `utils.js`)** ngay bên phải nút *"Đánh dấu tất cả đã đọc"* trên tiêu đề hộp Chuông; bấm nút X đóng hộp ngay qua `closeNotifPopover()`, bên cạnh hai cách đóng sẵn có là nhấn **phím Escape** và **chạm/click ra ngoài** popover lẫn nút Chuông (document click delegation kiểm tra `pop.contains(target)` + nút `#notif-bell`). **Mobile**: wrapper popover đổi từ `max-w-md px-4` thành **`max-w-[calc(100vw-2rem)] sm:max-w-md`** — trên màn hình nhỏ hộp Chuông luôn chừa hở mép 1rem mỗi bên để vẫn thấy vùng tối bên ngoài và dễ chạm đóng, từ breakpoint `sm` trở lên giữ bề rộng `max-w-md` như cũ trên máy tính. 100% icon vector `svgIcon()`, 0 emoji. `node --check assets/js/*.js` pass |
| 69 | **Technical SEO + thẻ chia sẻ mạng xã hội (meta/canonical/OG/JSON-LD động)** | Tên miền chính thức `https://taivancac.pages.dev`. **robots.txt** ở gốc: `User-agent: *` + `Allow: /`, chặn `/admin.html` + `/profile.html` + `/login.html`, khai báo `Sitemap: https://taivancac.pages.dev/sitemap.xml`. **sitemap.xml** ở gốc: trang chủ (`priority 1.0`, `changefreq daily`) + `/story.html` (`priority 0.8`). **Meta tĩnh**: cả `index.html`/`story.html`/`read.html` đều có `description` + `keywords` + `<link rel="canonical">` về URL chính thức + bộ **Open Graph** (`og:title/description/type/url/image`, ảnh đại diện chuẩn `/assets/pwa/icon-512.png`, `og:locale vi_VN`, `og:site_name`) + **Twitter Card `summary_large_image`**; riêng `index.html` thêm **JSON-LD `WebSite`** (kèm `SearchAction` trỏ `index.html?q={search_term_string}`). **SEO động**: `utils.js` thêm `seoDescriptionText()` (gỡ marker rich-text, gộp khoảng trắng, cắt ≤160 ký tự) và `updateSeoMeta()` (upsert `document.title`, `meta description`, `og:title/description/image/type/url`, `twitter:title/description/image`, `link[rel=canonical]` — tự tạo thẻ nếu chưa có, lỗi DOM bị bỏ qua); `story.js` gọi ngay khi tải xong truyện (title `"<Tên truyện> — Tài Văn Các"`, mô tả từ `story.description`, `og:image` = **`story.cover_url` thật**, canonical `/story.html?id=...`, `og:type=book`) và `read.js` gọi khi tải xong chương (title `"<Tên truyện>: <Chương> — Tài Văn Các"`, ảnh bìa truyện, canonical `/read.html?story=...&chapter=...`) — Googlebot đọc trang sau khi JS chạy sẽ thấy đúng meta của từng truyện/chương. `node --check assets/js/*.js` pass |
| 70 | **Thay họa tiết lồng đèn Hero bằng vân mây thanh thoát** | Cụm trang trí góc phải Hero Banner (`index.html`): **gỡ toàn bộ hai lồng đèn SVG** (đèn trái vàng kim + đèn phải đỏ trầm treo dưới chân mái) và thay bằng **hai đám vân mây cổ điển** — cụm mây uốn lượn 3 múi với **xoắn mây ruyi bên trong** và đuôi mây lượn hai bên, kèm hai dải mây mỏng phía dưới; đám trái nét `#f59e0b`, đám phải nét `#d97706` (đồng điệu tông đồng/vàng kim), `stroke-width="1.2"` mảnh mai. Vòng trăng mờ và mái đình cong (đồng điệu logo) ở cùng cụm được giữ nguyên phía trên, mây nằm gọn dưới chân mái đúng vị trí lồng đèn cũ, không chồng nét lên mái. Độ mờ tổng thể của cả cụm SVG giảm từ `opacity-35` xuống **`opacity-20`** (nét con 0.45–0.9 nhân với 0.2 cho hiệu ứng 0.15–0.25 dịu nhẹ trên nền Hero `#1c1c1c`, không chìm chữ); giữ nguyên `pointer-events-none` + `absolute` góc phải + `aria-hidden` nên không cản thao tác bấm nút. Các họa tiết Tết khác (dải băng rôn đầu trang, huy hiệu xuân) giữ nguyên. `quytrinh.md` quyết định này; `node --check assets/js/*.js` pass |
| 71 | **Chuẩn 3 phần Header/Body/Footer cho Modal Admin trên mobile (hết tràn màn hình)** | `#story-modal` trong `admin.html` được tái cấu trúc: lớp phủ `overflow-y-auto p-3 sm:p-6`, khung trong `flex max-h-[90dvh] flex-col overflow-hidden`, **Header** mới `shrink-0` (tiêu đề + nút đóng X `#story-close` icon `svgIcon('close')` do `admin.js` nối `closeModal('story-modal')` và fill icon), form `flex min-h-0 flex-1 flex-col` với **Body** `flex-1 overflow-y-auto overscroll-contain min-h-0 px-4 py-3` chứa toàn bộ ô nhập (Tiêu đề/Mô tả/Bút danh/Tags/Ảnh bìa/Trạng thái), **Footer** ghim đáy `shrink-0 border-t bg-white dark:bg-[#1c1c1c] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]` chứa nút Hủy + Lưu truyện — nút Lưu luôn trong tầm nhìn, không bị thanh điều hướng điện thoại che, form dài vuốt cuộn mượt bên trong modal thay vì tràn khỏi màn hình. Kiểm tra chéo: `#confirm-modal` (overlay `overflow-y-auto p-3 sm:p-6`, khung `max-h-[90dvh] overflow-y-auto overscroll-contain`); **modal sửa chương** toàn màn hình giữ nguyên thiết kế fullscreen nhưng khóa chặt flex 3 phần — header + thanh công cụ `shrink-0`, vùng soạn `min-h-0 flex-1` với `#ch-editor-wrap` thêm `overscroll-contain`, dòng lỗi `shrink-0` (nút Lưu chương nằm header luôn hiển thị); **Modal nhắn Admin** trong `layout.js` (overlay `overflow-y-auto p-3 sm:p-6`, khung đã có `max-h-[90dvh] overflow-y-auto` nay thêm `overscroll-contain`). Kiểm tra thẻ đóng/mở của `#story-modal` cân bằng 20/20. 100% icon vector `svgIcon()`, 0 emoji. `node --check assets/js/*.js` pass |









## 6. User Flows
1. **Độc giả (Guest / Reader):**
   - Trang chủ: hero giới thiệu + **Tủ sách** (theo dõi & đọc dở) + danh sách truyện dạng **card ngang 2 cột** (bút danh, thể loại, trạng thái, số chương, lượt xem, ngày đăng; nút Đọc ngay / 🎧 Nghe Audio); tìm kiếm theo tên (server-side `ilike`), **lọc thể loại** (chips + menu header), phân trang `‹ Trang X / Y ›`.
   - Bấm vào truyện → trang chi tiết card tối với tag tình trạng/thể loại/bút danh, chỉ số lượt xem/số chương, nút **Đọc ngay/Đọc tiếp**, **🎧 Nghe tiếp**, **♡ Theo dõi**, **👍 Đề cử** → danh sách chương → **bình luận**.
   - Trang đọc: chuyển chương **Trước/Sau** (bấm nút hoặc phím **← / →**), **🎧 Nghe audio** (Nghe/Tạm dừng, tốc độ 1x–1.5x, tự chuyển chương), đổi màu nền (Trắng / Vàng giấy / Tối), tăng/giảm cỡ chữ, **thanh tiến độ cuộn** → lưu tùy chọn + tiến độ đọc vào `localStorage`; mở chương sẽ **+1 lượt xem** cho truyện (1 lần/phiên).
   - Trang chi tiết truyện: xem đầy đủ bút danh, thể loại, tình trạng, lượt xem, tổng số chương; **bình luận** dưới danh sách chương (đăng nhập để gửi; xóa bình luận của mình nếu là chủ/admin).
2. **Xin quyền Tác giả:**
   - Đăng ký/đăng nhập bằng Email & Password.
   - Nút **"Đăng ký làm tác giả"** ở hero trang chủ: đã đăng nhập → thẳng `profile.html`; chưa → `login.html?mode=signup&next=profile.html`.
   - `login.html` **tự chuyển hướng** sang `?next=...` (mặc định `index.html`) nếu phát hiện người dùng đã có phiên đăng nhập hợp lệ — không hiện lại form.
   - Vào `profile.html`; nếu `is_approved = false` hiện nút **"Gửi yêu cầu làm Tác giả"** → bấm cập nhật `requested_author = true`.
3. **Admin / Author (`admin.html` — dashboard dùng chung, quyền thật do RLS):**
   - **Admin ("Trung tâm Quản trị", nút 👑 ADMIN ở header):** KPI tổng quan (RPC `get_admin_stats` + online Live theo Realtime Presence), danh sách người đang online; tab **Ủy quyền & Thành viên**; tab **Quản lý Truyện** toàn hệ thống với chuyển đổi **"Truyện của tôi" / "Tất cả truyện trên web"** (bút danh + email người đăng, Ẩn/Hiện nhanh); tab **Bình luận mới nhất**.
   - **Tác giả ("Phòng Sáng Tác", nút ✍️ Sáng tác):** chỉ quản lý **truyện của chính mình** (lọc `author_id` cả server lẫn client) + **Phòng soạn thảo chương toàn màn hình** (đếm từ, thời gian đọc, chuẩn hóa đoạn văn, xem trước, tự lưu nháp, Tab thụt lề).
   - Realtime Presence track từ `layout.js` trên **mọi trang** (kênh `online-users`, mỗi tab = 1 phiên).

## 7. Giả định mặc định
- UI tiếng Việt.
- Thể loại (danh sách cố định): Tiên hiệp, Đô thị, Ngôn tình, Huyền huyễn, Kiếm hiệp, Tự sáng tác, Khác.
- `progress_status` trong DB là **enum tiếng Anh** theo CHECK `stories_progress_status_check`: `'ongoing'` (Đang ra) | `'completed'` (Hoàn thành) | `'paused'` (Tạm dừng). Form gửi giá trị enum; UI hiển thị tiếng Việt qua `progressInfo`/`toProgressValue` trong `utils.js`; dữ liệu legacy tiếng Việt được tự map; `''`/không hợp lệ → NULL (kèm retry không gửi cột nếu vẫn vấp CHECK — quyết định #33). Badge: emerald = Hoàn thành, đỏ san hô/hổ phách = Đang ra, xám = Tạm dừng.
- Bảng `comments` theo schema trong `sql/comments.sql` — nếu cấu trúc thực tế khác, sửa cột trong `api.js`.
- LocalStorage keys: `truyen_site_theme` (theme), `truyen_theme` / `truyen_font_size` (tùy chọn đọc), **`tvc_follows`** (Theo dõi — Tủ sách), **`tvc_nominated`** (Đã đề cử), **`tvc_progress`** (đọc dở — Đọc tiếp), **`tvc_tts_rate`** (tốc độ nghe), **`tvc_chapter_draft`** (nháp soạn chương), `tvc_viewed_<id>` (sessionStorage — chặn đếm view F5).
- Trình nghe audio dùng `speechSynthesis` của trình duyệt — cần giọng tiếng Việt cài trên máy/điện thoại; một số trình duyệt chặn tự phát không có thao tác người dùng (trang hiện gợi ý bấm 🎧).
- **Online Presence** dùng Realtime Presence của Supabase (kênh `online-users`) — **không cần bảng DB**; mỗi tab mở = 1 phiên online, untrack khi rời trang. Nếu dự án tắt Realtime, admin ẩn danh sách online nhưng các khu vực khác vẫn chạy.
- `chapter.title` không bắt buộc → mặc định "Chương {n}".
- `chapter_number` duy nhất mỗi truyện, sắp xếp tăng dần.
- Phân trang 12 truyện/trang (hoặc nút "Xem thêm").
- Không có lịch sử đọc / bookmark (v1). Đánh giá sao 1–5 đã có từ quyết định #36 (bảng `story_ratings`).

## 8. Cấu trúc file (hoàn chỉnh)
```
├── index.html       trang chủ: hero + listing + search + phân trang   ✅
├── story.html       chi tiết truyện + danh sách chương                ✅
├── read.html        đọc chương: prev/next, đổi nền, cỡ chữ, thanh tiến độ, phím ← → ✅
├── login.html       đăng nhập + đăng ký                               ✅
├── profile.html     tài khoản, trạng thái tác giả                     ✅
├── admin.html       quản lý dùng chung: duyệt tác giả + truyện/chương  ✅
├── sql/storage.sql  bucket + policies cho ảnh bìa (Supabase Storage)   ✅
├── sql/comments.sql bảng bình luận + RLS policies                      ✅
├── sql/visit_logs_site_settings.sql  visit_logs + site_settings + RPC ✅
├── sql/follows.sql  bảng follows + RLS (thông báo chương mới)             ✅
├── sql/admin_messages.sql  hộp thư Nhắn Admin + RLS + RPC admin IDs       ✅
├── assets/img/favicon.svg  logo "Tài Văn Các" (favicon)                ✅
└── assets/js/
    ├── config.js    PROJECT_URL + PUBLISHABLE_KEY + supabase client    ✅
    ├── auth.js      signIn/signUp/signOut/getSession                  ✅
    ├── api.js       tầng dữ liệu (stories/chapters/profile/CRUD/upload ảnh bìa) ✅
    ├── layout.js    header/footer + nút Sáng/Tối + khu vực auth        ✅
    ├── theme.js     Chế độ Sáng/Tối (localStorage + hệ thống)         ✅
    ├── utils.js     escapeHtml, debounce, URL helper, nén ảnh bìa     ✅
    ├── home.js      logic trang chủ                                   ✅
    ├── story.js     logic trang chi tiết truyện                       ✅
    ├── read.js      logic trang đọc                                   ✅
    ├── login.js     logic đăng nhập/đăng ký                           ✅
    ├── profile.js   logic trang cá nhân                               ✅
    └── admin.js     logic trang quản lý                               ✅
```

## 9. Lộ trình viết code (theo từng file) — ĐÃ HOÀN THÀNH
1. `assets/js/config.js` ✅
2. `assets/js/auth.js` ✅
3. `assets/js/api.js` + `assets/js/utils.js` ✅
4. `assets/js/layout.js` ✅
5. `index.html` + `assets/js/home.js` ✅
6. `story.html` + `assets/js/story.js` ✅
7. `read.html` + `assets/js/read.js` ✅
8. `login.html` + `assets/js/login.js` ✅
9. `profile.html` + `assets/js/profile.js` ✅
10. `admin.html` + `assets/js/admin.js` ✅

## 10. Deploy (Cloudflare Pages)
Site tĩnh, không build — deploy trực tiếp từ thư mục gốc của repo:
1. Cloudflare Dashboard → **Workers & Pages → Create → Pages → Connect to Git** → chọn repo.
2. **Framework preset:** `None` · **Build command:** *(trống)* · **Build output directory:** *(trống)* → **Deploy**.
3. Mỗi lần push lên `main` sẽ tự động deploy lại.
4. Thêm domain Pages (vd `ten-site.pages.dev`) vào **Supabase → Authentication → URL Configuration**:
   - **Site URL:** `https://ten-site.pages.dev`
   - **Redirect URLs:** `https://ten-site.pages.dev/**` (hoặc liệt kê từng trang)
5. `SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY` đã đặt trong `assets/js/config.js`.

## 11. Việc còn lại trước khi chạy thật
1. **Chạy SQL** trong Supabase SQL Editor (mục 2.2 + 4.1 + 4.2 + 4.3 + 4.4 + **4.5 — file `sql/storage.sql`** + **4.6/4.7 — file `sql/visit_logs_site_settings.sql`** + **4.8 — file `sql/notifications_events.sql`** (bảng `notifications`, RLS + ghi chú tạo `public.is_admin()` và `alter table stories add tags text[]`) + **`sql/follows.sql`** (bảng `follows` + RLS cho thông báo chương mới) + **`sql/admin_messages.sql`** (bảng `admin_messages` + RLS + RPC `get_admin_user_ids()` cho Hộp thư Nhắn Admin)) để tạo ràng buộc, trigger, hàm, policies, bucket ảnh bìa, bảng `visit_logs`/`site_settings`/`follows`/`admin_messages` và RPC `get_visit_stats`/`get_admin_user_ids`.
2. **Tạo admin đầu tiên:** đăng ký 1 tài khoản rồi chạy
   `update public.profiles set role = 'admin' where email = 'admin@example.com';`
3. **Tắt Confirm email:** Supabase → Authentication → Sign In / Providers → Email → "Confirm email" = OFF.
4. **Thay key** trong `assets/js/config.js`.
5. **Chạy thử:** mở bằng static server (ví dụ `python3 -m http.server`) — ES Modules không chạy đúng từ `file://`.
6. **Test luồng:** đăng ký → gửi yêu cầu tác giả → admin duyệt → tạo truyện (nhập bút danh/thể loại/tình trạng, **upload ảnh bìa**) + chương → đọc (xem lượt xem tăng, phím ← →, thanh tiến độ) → tìm kiếm + **lọc thể loại** ở trang chủ → bình luận ở trang chi tiết (gửi + xóa) → nút Sáng/Tối ở header.
7. **Deploy:** Cloudflare Pages (xem mục 10) + thêm domain vào Supabase URL Configuration.

> Ghi chú: schema chưa có `created_at` nên danh sách truyện sắp theo `title`. Muốn "mới nhất trước",
> thêm `created_at timestamptz default now()` vào `stories` rồi đổi `.order(...)`.
