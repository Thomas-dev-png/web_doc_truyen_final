// ============================================================
// assets/js/api.js
// Tầng dữ liệu: mọi truy vấn Supabase (bảng profiles/stories/chapters)
// đều nằm ở đây, các trang chỉ gọi hàm — không tự viết query.
//
// Quy ước: mỗi hàm trả về { ...data, error } (error = null nếu thành công).
// Bảo mật do RLS đảm nhiệm; frontend chỉ gọi publishable key.
// ============================================================

import { supabase } from './config.js';
import { toProgressValue, normalizeUnicode, parseChatContent, hasQuestFlag, questFlagSet, showToast, normalizeStoryTags, canonicalStoryTag } from './utils.js';

// Timeout an toàn cho truy vấn đọc: quá 8 giây thì coi như lỗi (throw) để
// các trang tự hiện thông báo nhẹ thay vì kẹt "Đang tải..." vô tận khi
// mạng chập chờn. Truy vấn nền bị bỏ kết quả nhưng không chặn giao diện.
const QUERY_TIMEOUT_MS = 8000;

function withTimeout(promise, label = 'Truy vấn') {
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${label} quá ${QUERY_TIMEOUT_MS / 1000} giây — mạng có thể đang chập chờn.`)),
      QUERY_TIMEOUT_MS,
    );
  });
  return Promise.race([Promise.resolve(promise), timeout]).finally(() => clearTimeout(timer));
}

// ============================================================
// TRUYỆN — danh sách trang chủ (chỉ 'published')
// Kèm số chương mỗi truyện qua embed `chapters(count)`. Nếu quan hệ
// chapters.story_id -> stories.id chưa có (chưa chạy SQL mục 2.2 của
// quytrinh.md) thì tự thử lại không đếm — danh sách vẫn hoạt động,
// chỉ ẩn huy hiệu số chương.
// ============================================================
const STORY_COLS =
  'id, title, description, cover_url, author_id, status, author_name, genre, progress_status, views, tags, story_type, featured_until';
// Bản không featured_until (#90): fallback khi DB chưa chạy sql/spirit_shop.sql
// để huy hiệu ĐỀ CỬ chỉ ẩn đi chứ danh sách không lỗi.
const STORY_COLS_BASE =
  'id, title, description, cover_url, author_id, status, author_name, genre, progress_status, views, tags, story_type';

export async function fetchStories({ search = '', genre = '', progress = '', tag = '', tags = [], story_type = '', sort = '', page = 1, pageSize = 12, all = false } = {}) {
  const limit = all ? 60 : pageSize;
  const from = (page - 1) * limit;
  const to = from + limit - 1;

  // (#132) Lọc tag chuyển hẳn xuống tầng JS: supabase-js KHÔNG có
  // phương thức over cho cột TEXT[] (gọi là văng lỗi runtime) — tuyệt đối
  // không dùng lại. Server chỉ query theo điều kiện thường (genre,
  // progress, story_type, search, sort); có tag chọn thì lấy cửa sổ
  // rộng rồi lọc đủ mọi tag đã chọn ở client (storyMatchesAllTags).
  const wantedTags = (Array.isArray(tags) && tags.length ? tags : (tag ? [tag] : []))
    .map((t) => canonicalStoryTag(t))
    .filter(Boolean);
  const filterByTags = wantedTags.length > 0;

  const buildQuery = (cols, useType = true) => {
    let query = supabase.from('stories').select(cols, { count: 'exact' }).eq('status', 'published');

    const keyword = search.trim();
    if (keyword) {
      // Escape ký tự đặc biệt của LIKE (%, _, \) để tìm kiếm đúng nghĩa đen.
      const escaped = keyword.replace(/[\\%_]/g, (c) => `\\${c}`);
      query = query.ilike('title', `%${escaped}%`);
    }
    if (genre) query = query.eq('genre', genre);

    // Trạng thái tiến độ: ongoing / completed / paused (giá trị enum tiếng Anh)
    if (progress) query = query.in('progress_status', [progress]);

    // Lọc theo định dạng truyện (#73): 'novel' (truyện chữ) / 'chat' (hội thoại)
    if (useType && story_type) query = query.eq('story_type', story_type === 'chat' ? 'chat' : 'novel');

    // (#132) Tag KHÔNG lọc ở server nữa (xem wantedTags ở đầu hàm) —
    // buildQuery chỉ còn các điều kiện thường kể trên.

    // Sắp xếp server-side: Mới cập nhật / Lượt xem cao nhất / Nhiều chương nhất
    let ordered = query;
    if (sort === 'updated') {
      ordered = query.order('created_at', { ascending: false });
    } else if (sort === 'views') {
      ordered = query.order('views', { ascending: false });
    } else if (sort === 'chapters') {
      ordered = query.order('chapters,count', { ascending: false });
    } else {
      ordered = query.order('title', { ascending: true });
    }

    // (#132) Lọc tag ở tầng JS: lấy cửa sổ rộng tối đa 1000 dòng (trần
    // mặc định của PostgREST) rồi lọc đủ tag + cắt trang ở client bên
    // dưới; không chọn tag nào thì phân trang/limit server như cũ.
    if (filterByTags) return ordered.range(0, 999);
    return all ? ordered.limit(limit) : ordered.range(from, to);
  };

  // Cố gắng lấy đủ: created_at (ngày đăng) + chapters(count) (số chương).
  // Nếu cột/quan hệ chưa có trên DB thì thử lại bộ cột cơ bản — danh sách
  // vẫn hoạt động, chỉ ẩn ngày đăng / huy hiệu số chương.
  let data, error, count;
  try {
    ({ data, error, count } = await withTimeout(buildQuery(`${STORY_COLS}, created_at, chapters(count)`), 'Tải danh sách truyện'));
  } catch (e) {
    return { stories: [], count: 0, error: e };
  }
  if (error) {
    try {
      ({ data, error, count } = await withTimeout(buildQuery(STORY_COLS_BASE), 'Tải danh sách truyện'));
    } catch (e) {
      return { stories: [], count: 0, error: e };
    }
  }
  if (error && /story_type/.test(error.message || '')) {
    // DB chưa có cột story_type (chưa chạy sql/chat_stories.sql) -> thử lại
    // KHÔNG lọc định dạng để danh sách vẫn hoạt động (mọi truyện coi như 'novel').
    try {
      ({ data, error, count } = await withTimeout(buildQuery(STORY_COLS_BASE, false), 'Tải danh sách truyện'));
    } catch (e) {
      return { stories: [], count: 0, error: e };
    }
  }

  let stories = data ?? [];
  let total = count ?? 0;
  if (filterByTags && !error) {
    // (#132) Lọc ở tầng JS bằng tên tag chuẩn: phủ cả dữ liệu cũ chưa
    // chuẩn hóa lẫn biến thể đồng nghĩa (đam mỹ -> Yaoi, bách hợp -> Yuri).
    const wants = wantedTags.map((t) => t.toLowerCase());
    stories = stories.filter((st) => storyMatchesAllTags(st.tags, wants));
    total = stories.length; // tổng truyện theo danh sách ĐÃ lọc tag
    stories = all ? stories.slice(0, limit) : stories.slice(from, to + 1); // +1: range() server bao hàm cả hai đầu, slice() thì không
  }

  return { stories, count: total, error };
}

// Điểm trung bình + tổng lượt đánh giá từng truyện từ bảng story_ratings
// (gom nhóm theo story_id). An toàn tuyệt đối: nếu bảng chưa có / trống /
// lỗi -> trả map rỗng (avgRating = 0, ratingCount = 0), không throw.
export async function fetchStoryRatingsSummary() {
  const map = {};
  try {
    const { data, error } = await withTimeout(
      supabase.from('story_ratings').select('story_id, rating'),
      'Tải điểm đánh giá',
    );
    if (error || !data?.length) return { map, error: error || null };
    for (const row of data) {
      const id = row.story_id;
      if (id == null) continue;
      const cur = map[id] || { sum: 0, count: 0 };
      cur.sum += Number(row.rating) || 0;
      cur.count += 1;
      map[id] = cur;
    }
    for (const id of Object.keys(map)) {
      const cur = map[id];
      map[id] = { avgRating: cur.count ? cur.sum / cur.count : 0, ratingCount: cur.count };
    }
    return { map, error: null };
  } catch (e) {
    return { map: {}, error: e };
  }
}

// ============================================================
// BỤC VINH DANH (#85) — Top truyện theo lượt xem / lượt thích chương
// + Top tác giả theo tổng lượt xem. Mọi hàm đều có cache nhẹ theo phiên
// trang và fallback êm (map/danh sách rỗng) khi DB chưa sẵn sàng.
// ============================================================

let topStoryIdsPromise = null;

// Top 1-3 truyện theo lượt xem (chỉ truyện đã xuất bản) — dùng gắn huy
// hiệu TOP trên ảnh bìa ở Trang chủ + Trang chi tiết (utils.topStoryRankOf).
export async function fetchTopStoryIdsByViews() {
  if (!topStoryIdsPromise) {
    topStoryIdsPromise = (async () => {
      try {
        const { stories, error } = await fetchStories({ sort: 'views', pageSize: 3 });
        if (error) {
          console.warn('[api] fetchTopStoryIdsByViews lỗi:', error);
          return [];
        }
        return (stories || []).slice(0, 3).map((s) => s.id).filter(Boolean);
      } catch (e) {
        console.warn('[api] fetchTopStoryIdsByViews thất bại:', e);
        return [];
      }
    })();
  }
  return topStoryIdsPromise;
}

let topAuthorRanksPromise = null;

// Hạng Top 1-3 của tác giả tính theo TỔNG lượt xem mọi truyện của họ.
// Trả Promise<Map author_id -> 1|2|3> đã cache cho cả phiên trang —
// các trang gọi await fetchTopAuthorRanks() rồi .get(authorId).
export async function fetchTopAuthorRanks() {
  if (!topAuthorRanksPromise) {
    topAuthorRanksPromise = (async () => {
      const ranks = new Map();
      try {
        const { data, error } = await withTimeout(
          supabase.from('stories').select('author_id, views').not('author_id', 'is', null).limit(1000),
          'Tải xếp hạng tác giả',
        );
        if (error) {
          console.warn('[api] fetchTopAuthorRanks lỗi:', error);
          return ranks;
        }
        const totals = new Map();
        for (const row of data ?? []) {
          if (!row.author_id) continue;
          totals.set(row.author_id, (totals.get(row.author_id) || 0) + (Number(row.views) || 0));
        }
        [...totals.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .forEach(([authorId], i) => ranks.set(authorId, i + 1));
        return ranks;
      } catch (e) {
        console.warn('[api] fetchTopAuthorRanks thất bại:', e);
        return ranks;
      }
    })();
  }
  return topAuthorRanksPromise;
}

// Đọc nhiều truyện theo danh sách id (thứ tự trả về KHÔNG đảm bảo — nơi gọi
// tự sắp xếp lại). Có fallback bỏ embed đếm chương khi DB thiếu quan hệ.
async function fetchStoriesByIds(ids) {
  if (!ids?.length) return { stories: [], error: null };
  const tries = [`${STORY_COLS}, created_at, chapters(count)`, STORY_COLS, STORY_COLS_BASE];
  let lastError = null;
  for (const cols of tries) {
    try {
      const { data, error } = await withTimeout(
        supabase.from('stories').select(cols).eq('status', 'published').in('id', ids),
        'Tải truyện xếp hạng',
      );
      if (!error) return { stories: data ?? [], error: null };
      lastError = error;
    } catch (e) {
      lastError = e;
    }
  }
  return { stories: [], error: lastError };
}

// Top truyện theo TỔNG lượt tim chương (bảng chapter_likes, #81): đếm tim
// theo từng chương rồi cộng dồn theo truyện cha. Bảng chưa có/không có tim
// -> trả danh sách rỗng êm (trang chủ tự ẩn nội dung tab).
export async function fetchTopStoriesByLikes(limit = 9) {
  try {
    const { data: likeRows, error } = await withTimeout(
      supabase.from('chapter_likes').select('chapter_id').limit(10000),
      'Tải lượt thích chương',
    );
    if (error) {
      console.warn('[api] fetchTopStoriesByLikes lỗi:', error);
      return { stories: [], error };
    }
    if (!likeRows?.length) return { stories: [], error: null };

    const perChapter = new Map();
    for (const row of likeRows) {
      if (row.chapter_id) perChapter.set(row.chapter_id, (perChapter.get(row.chapter_id) || 0) + 1);
    }
    // Chỉ cần vài chương đầu mỗi truyện ứng viên — lấy dư hơn limit để một
    // truyện có nhiều chương tim không bị cắt mất thứ hạng.
    const topChapters = [...perChapter.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, Math.max(limit * 3, limit));
    const { data: chapters, error: chError } = await withTimeout(
      supabase.from('chapters').select('id, story_id').in('id', topChapters.map(([id]) => id)),
      'Tải truyện của lượt thích',
    );
    if (chError) return { stories: [], error: chError };

    const storyOfChapter = new Map((chapters ?? []).map((c) => [c.id, c.story_id]));
    const perStory = new Map();
    for (const [chapterId, count] of topChapters) {
      const sid = storyOfChapter.get(chapterId);
      if (sid) perStory.set(sid, (perStory.get(sid) || 0) + count);
    }
    const ranked = [...perStory.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit);
    if (!ranked.length) return { stories: [], error: null };

    const { stories, error: storyError } = await fetchStoriesByIds(ranked.map(([id]) => id));
    if (storyError) return { stories: [], error: storyError };
    const byId = new Map(stories.map((s) => [s.id, s]));
    const ordered = ranked
      .filter(([id]) => byId.has(id))
      .map(([id, likeCount]) => ({ ...byId.get(id), likeCount }));
    return { stories: ordered, error: null };
  } catch (e) {
    console.warn('[api] fetchTopStoriesByLikes thất bại:', e);
    return { stories: [], error: e };
  }
}

// Lấy chương MỚI NHẤT của mỗi truyện (dải "Mới Lên Sóng" + huy hiệu
// CHƯƠNG MỚI trên Trang chủ, #80): 1 query các chương của cụm truyện,
// mỗi story_id giữ chương có created_at lớn nhất (hòa thì số chương cao
// hơn). Lỗi -> map rỗng, không chặn trang.
export async function fetchLatestChaptersBatch(storyIds) {
  const map = {};
  if (!storyIds?.length) return { map, error: null };
  try {
    const { data, error } = await withTimeout(
      supabase.from('chapters')
        .select('story_id, id, chapter_number, title, created_at')
        .in('story_id', storyIds)
        .order('created_at', { ascending: false })
        .limit(1000),
      'Tải chương mới nhất',
    );
    if (error) return { map, error };
    for (const ch of data ?? []) {
      const cur = map[ch.story_id];
      const t = new Date(ch.created_at || 0).getTime() || 0;
      const ct = cur ? (new Date(cur.created_at || 0).getTime() || 0) : -1;
      if (!cur || t > ct || (t === ct && (ch.chapter_number || 0) > (cur.chapter_number || 0))) {
        map[ch.story_id] = ch;
      }
    }
    return { map, error: null };
  } catch (e) {
    return { map, error: e };
  }
}

// Lấy chương đầu tiên của mỗi truyện trong 1 trang chủ (để nút "Đọc ngay")
export async function fetchFirstChapters(storyIds) {
  if (!storyIds?.length) return { map: {}, error: null };
  try {
    const { data, error } = await withTimeout(
      supabase
        .from('chapters')
        .select('id, story_id, chapter_number')
        .in('story_id', storyIds)
        .order('chapter_number', { ascending: true }),
      'Tải chương đầu truyện',
    );
    if (error) return { map: {}, error };
    const map = {};
    for (const row of data ?? []) {
      if (!map[row.story_id]) map[row.story_id] = row; // bản ghi chương số nhỏ nhất
    }
    return { map, error: null };
  } catch (e) {
    return { map: {}, error: e };
  }
}

// ============================================================
// TRUYỆN — chi tiết & CRUD (admin + tác giả)
// ============================================================
// Luôn select tường minh author_id (quyết định #61): trang chi tiết cần
// author_id để gửi thông báo cho tác giả khi có bình luận / đánh giá sao.
// #118: bảng stories KHÔNG có cột updated_at (schema gốc trong quytrinh.md
// chỉ có created_at) — từng để cột này trong select khiến PostgREST trả
// 400 ở mọi lượt tải truyện (Console read.html/story.html bẩn lỗi 400)
// trước khi fallback '*' chạy. Nay select đúng cột schema gốc + các cột
// migration đã có trong sql/; DB chưa chạy spirit_shop.sql (thiếu
// featured_until) thì thử bản thu hẹp, cuối cùng mới '*'.
const STORY_DETAIL_COLS =
  'id, title, description, cover_url, author_id, status, author_name, genre, progress_status, views, tags, story_type, created_at, featured_until';
const STORY_DETAIL_COLS_BASE =
  'id, title, description, cover_url, author_id, status, author_name, genre, progress_status, views, tags, story_type, created_at';

export async function fetchStoryById(id) {
  try {
    const tries = [STORY_DETAIL_COLS, STORY_DETAIL_COLS_BASE, '*'];
    let data = null;
    let error = null;
    for (const cols of tries) {
      ({ data, error } = await withTimeout(
        supabase.from('stories').select(cols).eq('id', id).maybeSingle(),
        'Tải thông tin truyện',
      ));
      if (!error) break;
    }
    return { story: data, error };
  } catch (e) {
    return { story: null, error: e };
  }
}

// Danh sách cho trang quản trị. RLS: admin thấy tất cả, tác giả chỉ thấy truyện của mình.
export async function fetchStoriesForAdmin({ authorId = null } = {}) {
  let query = supabase
    .from('stories')
    .select('id, title, description, cover_url, author_id, status, author_name, genre, progress_status, views, tags, story_type')
    .order('title', { ascending: true });
  // Cô lập dữ liệu: tác giả thường chỉ tải truyện của chính mình
  // (RLS đã chặn, thêm điều kiện để chặt chẽ ở phía client nữa).
  if (authorId) query = query.eq('author_id', authorId);
  const { data, error } = await query;
  return { stories: data ?? [], error };
}

// ------------------------------------------------------------
// progress_status có CHECK constraint trong DB (stories_progress_status_check).
// - Chuỗi rỗng '' luôn VI PHẠM CHECK (CHECK chỉ chấp nhận NULL, không chấp nhận
//   '') -> chuẩn hóa '' thành NULL trước khi ghi.
// - Nếu giá trị không nằm trong danh sách cho phép của DB -> retry 1 lần KHÔNG
//   gửi progress_status để truyện vẫn lưu được, kèm cảnh báo cho admin.
// ------------------------------------------------------------
const PROGRESS_CHECK_RE = /stories_progress_status_check/i;
const PROGRESS_WARNING = 'Truyện đã lưu nhưng "Tình trạng" bị bỏ trống vì không khớp ràng buộc stories_progress_status_check của database. Kiểm tra danh sách giá trị cho phép của cột progress_status trong Supabase (Database → stories → Check constraints) và cập nhật lại form.';

// Map mọi giá trị (kể cả legacy tiếng Việt) về enum tiếng Anh của DB;
// không nhận diện được / chuỗi rỗng -> NULL (CHECK luôn chấp nhận NULL).
// Chuẩn hóa tag dùng chung với utils (#131): ánh xạ đồng nghĩa/viết
// thường về tên chuẩn, chống trùng, tối đa 6 tag/truyện.
function normalizeTags(tags) {
  return normalizeStoryTags(tags);
}

// (#132) Truyện có chứa ĐỦ mọi tag đang chọn không: chuẩn hóa tags của
// truyện về tên chuẩn rồi so khớp không phân biệt hoa/thường (đam mỹ
// == Yaoi, bách hợp == Yuri, yuri == Yuri...). wantedLower do
// fetchStories truyền vào đã là tên chuẩn chữ thường.
function storyMatchesAllTags(storyTags, wantedLower) {
  if (!wantedLower?.length) return true;
  const owned = new Set(normalizeStoryTags(storyTags).map((t) => t.toLowerCase()));
  return wantedLower.every((w) => owned.has(w));
}

function normalizeProgress(v) {
  return toProgressValue(v) || null;
}

function isProgressCheckError(error) {
  return !!error && PROGRESS_CHECK_RE.test(error.message || '');
}

export async function createStory({
  title, description, cover_url, status = 'published',
  author_name = '', genre = '', progress_status = '', tags = [], story_type = 'novel',
}) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { story: null, error: new Error('Chưa đăng nhập.') };

  const payload = {
    title: normalizeUnicode(title).trim(),
    description: normalizeUnicode(description).trim(),
    cover_url: (cover_url || '').trim(),
    status,
    author_name: normalizeUnicode(author_name).trim(),
    genre: normalizeUnicode(genre).trim(),
    progress_status: normalizeProgress(progress_status),
    tags: normalizeTags(tags),
    story_type: story_type === 'chat' ? 'chat' : 'novel',
    author_id: user.id, // RLS insert yêu cầu author_id = auth.uid()
  };
  let { data, error } = await supabase.from('stories').insert(payload)
    .select().maybeSingle();
  if (payload.progress_status && isProgressCheckError(error)) {
    // Giá trị không nằm trong CHECK constraint -> retry KHÔNG gửi
    // progress_status (NULL luôn qua CHECK) để truyện vẫn được lưu.
    const retry = await supabase.from('stories').insert({ ...payload, progress_status: null })
      .select().maybeSingle();
    if (!retry.error) return { story: retry.data, error: null, warning: PROGRESS_WARNING };
    ({ data, error } = retry);
  }
  if (error && /story_type/.test(error.message || '')) {
    // DB chưa chạy sql/chat_stories.sql (thiếu cột story_type) -> retry không gửi
    // trường này để truyện vẫn được lưu (mặc định 'novel' ở DB mới).
    const retryPayload = { ...payload };
    delete retryPayload.story_type;
    const retry = await supabase.from('stories').insert(retryPayload).select().maybeSingle();
    if (!retry.error) return { story: retry.data, error: null };
    ({ data, error } = retry);
  }
  return { story: data, error };
}

export async function updateStory(id, fields) {
  const payload = {};
  if ('title' in fields) payload.title = normalizeUnicode(fields.title).trim();
  if ('description' in fields) payload.description = normalizeUnicode(fields.description).trim();
  if ('cover_url' in fields) payload.cover_url = (fields.cover_url || '').trim();
  if ('status' in fields) payload.status = fields.status;
  if ('author_name' in fields) payload.author_name = normalizeUnicode(fields.author_name).trim();
  if ('genre' in fields) payload.genre = normalizeUnicode(fields.genre).trim();
  if ('progress_status' in fields) payload.progress_status = normalizeProgress(fields.progress_status);
  if ('tags' in fields) payload.tags = normalizeTags(fields.tags);
  if ('story_type' in fields) payload.story_type = fields.story_type === 'chat' ? 'chat' : 'novel';

  let { data, error } = await supabase
    .from('stories')
    .update(payload)
    .eq('id', id)
    .select()
    .maybeSingle();
  if (error && payload.story_type && /story_type/.test(error.message || '')) {
    // DB chưa có cột story_type -> retry không gửi trường này
    const retryPayload = { ...payload };
    delete retryPayload.story_type;
    const retry = await supabase.from('stories').update(retryPayload).eq('id', id).select().maybeSingle();
    if (!retry.error) return { story: retry.data, error: null };
    ({ data, error } = retry);
  }
  if (payload.progress_status && isProgressCheckError(error)) {
    const retry = await supabase
      .from('stories')
      .update({ ...payload, progress_status: null })
      .eq('id', id)
      .select()
      .maybeSingle();
    if (!retry.error) return { story: retry.data, error: null, warning: PROGRESS_WARNING };
    ({ data, error } = retry);
  }
  return { story: data, error };
}

export async function deleteStory(id) {
  const { error } = await supabase.from('stories').delete().eq('id', id);
  return { error };
}

// ============================================================
// CHƯƠNG — danh sách, chi tiết & CRUD
// ============================================================
export async function fetchChapterList(storyId) {
  // Siêu nhẹ cho danh sách chương: CHỈ lấy metadata (tuyệt đối không tải
  // cột content nặng). Ưu tiên kèm created_at (ngày đăng từng chương) +
  // views (lượt đọc từng chương, #74); cột chưa có trên DB -> thử lại bộ
  // cột thu hẹp dần, danh sách vẫn hoạt động.
  const attempts = [
    'id, story_id, chapter_number, title, created_at, views',
    'id, story_id, chapter_number, title, created_at',
    'id, story_id, chapter_number, title',
  ];
  let data = null;
  let error = null;
  for (const cols of attempts) {
    try {
      ({ data, error } = await withTimeout(
        supabase.from('chapters').select(cols).eq('story_id', storyId)
          .order('chapter_number', { ascending: true }),
        'Tải danh sách chương',
      ));
    } catch (e) {
      return { chapters: [], error: e };
    }
    if (!error) break;
  }
  return { chapters: data ?? [], error };
}

export async function fetchChapterById(chapterId) {
  try {
    const { data, error } = await withTimeout(
      supabase.from('chapters').select('*').eq('id', chapterId).maybeSingle(),
      'Tải nội dung chương',
    );
    return { chapter: data, error };
  } catch (e) {
    return { chapter: null, error: e };
  }
}

export async function createChapter({ story_id, chapter_number, title, content }) {
  const { data, error } = await supabase
    .from('chapters')
    .insert({
      story_id,
      chapter_number: Number(chapter_number),
      title: normalizeUnicode(title).trim(),
      content: normalizeUnicode(content),
    })
    .select()
    .maybeSingle();
  return { chapter: data, error };
}

export async function updateChapter(id, fields) {
  const payload = {};
  if ('chapter_number' in fields) payload.chapter_number = Number(fields.chapter_number);
  if ('title' in fields) payload.title = normalizeUnicode(fields.title).trim();
  if ('content' in fields) payload.content = normalizeUnicode(fields.content);

  const { data, error } = await supabase
    .from('chapters')
    .update(payload)
    .eq('id', id)
    .select()
    .maybeSingle();
  return { chapter: data, error };
}

export async function deleteChapter(id) {
  const { error } = await supabase.from('chapters').delete().eq('id', id);
  return { error };
}

// ============================================================
// TRUYỆN CHAT — dàn nhân vật (public.story_characters, sql/chat_stories.sql)
// ============================================================

const CHARACTER_COLS = 'id, story_id, name, side, color, sort_order, avatar_url, created_at';
const CHARACTER_COLS_BASIC = 'id, story_id, name, side, color, sort_order, created_at';

function normalizeCharacterSide(side) {
  return side === 'right' ? 'right' : 'left';
}

function normalizeCharacterColor(color) {
  const value = String(color || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(value) ? value : '#b85c48';
}

// Dàn nhân vật của một truyện chat (theo thứ tự tạo).
export async function fetchStoryCharacters(storyId) {
  const load = (cols) => withTimeout(
    supabase.from('story_characters').select(cols)
      .eq('story_id', storyId)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true }),
    'Tải dàn nhân vật',
  );
  try {
    let { data, error } = await load(CHARACTER_COLS);
    if (error && /avatar_url/.test(error.message || '')) {
      // DB chưa chạy mục avatar_url trong sql/chat_stories.sql (#77) -> bản cơ bản
      ({ data, error } = await load(CHARACTER_COLS_BASIC));
    }
    return { characters: data ?? [], error };
  } catch (e) {
    return { characters: [], error: e };
  }
}

export async function createStoryCharacter({ story_id, name, side = 'left', color = '#b85c48', sort_order = 0, avatar_url = null }) {
  const payload = {
    story_id,
    name: normalizeUnicode(name).trim(),
    side: normalizeCharacterSide(side),
    color: normalizeCharacterColor(color),
    sort_order: Number(sort_order) || 0,
  };
  if (avatar_url) payload.avatar_url = avatar_url;
  let { data, error } = await supabase.from('story_characters').insert(payload)
    .select().maybeSingle();
  if (error && payload.avatar_url && /avatar_url/.test(error.message || '')) {
    // DB chưa có cột avatar_url -> thử lại không kèm ảnh
    delete payload.avatar_url;
    ({ data, error } = await supabase.from('story_characters').insert(payload).select().maybeSingle());
  }
  return { character: data, error };
}

export async function updateStoryCharacter(id, fields = {}) {
  const payload = {};
  if ('name' in fields) payload.name = normalizeUnicode(fields.name).trim();
  if ('side' in fields) payload.side = normalizeCharacterSide(fields.side);
  if ('color' in fields) payload.color = normalizeCharacterColor(fields.color);
  if ('sort_order' in fields) payload.sort_order = Number(fields.sort_order) || 0;
  if ('avatar_url' in fields) payload.avatar_url = fields.avatar_url || null;
  let { data, error } = await supabase
    .from('story_characters')
    .update(payload)
    .eq('id', id)
    .select()
    .maybeSingle();
  if (error && payload.avatar_url && /avatar_url/.test(error.message || '')) {
    // DB chưa có cột avatar_url -> thử lại không kèm ảnh
    const retryPayload = { ...payload };
    delete retryPayload.avatar_url;
    ({ data, error } = await supabase.from('story_characters').update(retryPayload).eq('id', id).select().maybeSingle());
  }
  return { character: data, error };
}

export async function deleteStoryCharacter(id) {
  const { error } = await supabase.from('story_characters').delete().eq('id', id);
  return { error };
}

// AVATAR NHÂN VẬT TRUYỆN CHAT (#77) — bucket 'avatars' dùng chung với ảnh
// đại diện tài khoản, thư mục con characters/{story_id}/. Ảnh được nén
// vuông 160x160 phía client (admin.js) trước khi tải lên.
const CHARACTER_AVATAR_BUCKET = 'avatars';

// Đường dẫn file trong bucket trích từ URL công khai (để dọn rác Storage)
function characterAvatarPathFromUrl(url) {
  try {
    const u = new URL(String(url || ''));
    const marker = `/object/public/${CHARACTER_AVATAR_BUCKET}/`;
    const i = u.pathname.indexOf(marker);
    return i >= 0 ? decodeURIComponent(u.pathname.slice(i + marker.length)) : null;
  } catch { return null; }
}

// Tải ảnh đại diện nhân vật đã nén lên Storage, trả URL công khai.
export async function uploadCharacterAvatar(blob, storyId, characterId = null) {
  const ext = blob?.type === 'image/png' ? 'png'
    : blob?.type === 'image/jpeg' ? 'jpg' : 'webp';
  const uniq = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const path = `characters/${storyId}/${characterId || 'new'}-${uniq}.${ext}`;
  const { error } = await supabase.storage.from(CHARACTER_AVATAR_BUCKET).upload(path, blob, {
    contentType: blob?.type || 'image/webp',
    cacheControl: '31536000', // tên file duy nhất mỗi lần -> cache dài hạn được
  });
  if (error) return { url: null, path: null, error };
  const { data } = supabase.storage.from(CHARACTER_AVATAR_BUCKET).getPublicUrl(path);
  return { url: data?.publicUrl ?? null, path, error: null };
}

// Xóa file ảnh đại diện trên Storage theo URL công khai — dọn rác khi đổi
// ảnh mới hoặc xóa nhân vật (#77). Không bao giờ throw.
export async function deleteCharacterAvatarByUrl(url) {
  const path = characterAvatarPathFromUrl(url);
  if (!path) return { error: null };
  try {
    const { error } = await supabase.storage.from(CHARACTER_AVATAR_BUCKET).remove([path]);
    return { error };
  } catch (e) { return { error: e }; }
}

// ============================================================
// PROFILE — hồ sơ, yêu cầu tác giả, duyệt tác giả (admin)
// ============================================================
export async function fetchMyProfile(userId) {
  try {
    const { data, error } = await withTimeout(
      supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
      'Tải hồ sơ',
    );
    return { profile: data, error };
  } catch (e) {
    return { profile: null, error: e };
  }
}

// Gửi phiếu đăng ký quyền Tác giả 30 giây (#97): lưu author_application
// (jsonb) + đặt cờ chờ duyệt requested_author; bút danh mới đồng thời
// cập nhật display_name. DB chưa có cột author_application -> fallback
// chỉ đặt cờ chờ duyệt như luồng cũ để không bao giờ kẹt người dùng.
export async function submitAuthorApplication(userId, application) {
  const pen = String(application?.pen_name || '').trim();
  const payload = { author_application: application, requested_author: true };
  if (pen) payload.display_name = pen;
  try {
    const { data, error } = await withTimeout(
      supabase.from('profiles').update(payload).eq('id', userId).select().maybeSingle(),
      'Gửi hồ sơ đăng ký Tác giả',
    );
    if (!error) return { profile: data, error: null };
    if (/author_application|column|schema cache/i.test(error.message || '')) {
      console.warn('[api] submitAuthorApplication: DB chưa có cột author_application, fallback đặt cờ chờ duyệt:', error.message);
      const fallbackPayload = { requested_author: true };
      if (pen) fallbackPayload.display_name = pen;
      const retry = await supabase.from('profiles').update(fallbackPayload).eq('id', userId).select().maybeSingle();
      return { profile: retry.data, error: retry.error };
    }
    console.warn('[api] submitAuthorApplication lỗi:', error.message || error);
    return { profile: null, error };
  } catch (e) {
    console.warn('[api] submitAuthorApplication lỗi:', e);
    return { profile: null, error: e };
  }
}

export async function requestAuthorRole(userId) {
  const { data, error } = await supabase
    .from('profiles')
    .update({ requested_author: true })
    .eq('id', userId)
    .select()
    .maybeSingle();
  return { profile: data, error };
}

// Danh sách yêu cầu làm tác giả (admin). RLS cho admin đọc toàn bộ profiles.
export async function fetchAuthorRequests() {
  // Kèm author_application (#97) cho thẻ xét duyệt; thiếu cột nào trên DB
  // cũ (admin_tier / author_application) thì thử lại bản thu hẹp hơn.
  const selectTries = [
    'id, email, role, is_approved, requested_author, is_banned, admin_tier, author_application',
    'id, email, role, is_approved, requested_author, is_banned, author_application',
    'id, email, role, is_approved, requested_author, is_banned, admin_tier',
    'id, email, role, is_approved, requested_author, is_banned',
  ];
  let data = null;
  let error = null;
  for (const cols of selectTries) {
    ({ data, error } = await supabase
      .from('profiles')
      .select(cols)
      .eq('requested_author', true)
      .eq('is_approved', false)
      .order('email', { ascending: true }));
    if (!error) break;
  }
  return { requests: data ?? [], error };
}

// Duyệt tác giả: role='author', is_approved=true (chỉ admin — RLS + trigger chặn).
// Đồng thời xóa cờ yêu cầu để dữ liệu sạch.
export async function approveAuthor(userId) {
  const { data, error } = await supabase
    .from('profiles')
    .update({ role: 'author', is_approved: true, requested_author: false })
    .eq('id', userId)
    .select()
    .maybeSingle();
  return { profile: data, error };
}

// Từ chối yêu cầu làm tác giả: chỉ xóa cờ requested_author (giữ role reader).
export async function rejectAuthor(userId) {
  const { data, error } = await supabase
    .from('profiles')
    .update({ requested_author: false })
    .eq('id', userId)
    .select()
    .maybeSingle();
  return { profile: data, error };
}

// Thu hồi quyền tác giả: về lại reader, tắt duyệt + xóa cờ yêu cầu.
export async function revokeAuthor(userId) {
  const { data, error } = await supabase
    .from('profiles')
    .update({ role: 'reader', is_approved: false, requested_author: false })
    .eq('id', userId)
    .select()
    .maybeSingle();
  return { profile: data, error };
}

// Toàn bộ thành viên (chỉ admin đọc được qua RLS profiles_select_own_or_admin).
export async function fetchMembers() {
  // Kèm author_application (#97) để thẻ "Đang chờ duyệt" hiện phiếu đăng ký;
  // kèm spirit_stones (#103) để hiện số dư + nút Cấp Linh Thạch;
  // DB cũ thiếu admin_tier/author_application/spirit_stones -> thu hẹp dần.
  const selectTries = [
    'id, email, display_name, role, is_approved, requested_author, is_banned, admin_tier, author_application, spirit_stones',
    'id, email, display_name, role, is_approved, requested_author, is_banned, author_application, spirit_stones',
    'id, email, role, is_approved, requested_author, is_banned, admin_tier, author_application',
    'id, email, role, is_approved, requested_author, is_banned, author_application',
    'id, email, role, is_approved, requested_author, is_banned, admin_tier',
    'id, email, role, is_approved, requested_author, is_banned',
  ];
  let data = null;
  let error = null;
  for (const cols of selectTries) {
    ({ data, error } = await supabase
      .from('profiles')
      .select(cols)
      .order('email', { ascending: true }));
    if (!error) break;
  }
  return { members: data ?? [], error };
}

// Đổi cấp quản trị OWNER <-> PHÓ ADMIN cho một tài khoản admin (#85).
// Chỉ chủ site (OWNER) gọi hàm này từ giao diện; role giữ nguyên 'admin'.
// DB chưa có cột admin_tier -> trả error để trang hiện thông báo nhẹ.
export async function updateUserAdminTier(userId, tier) {
  const value = tier === 'owner' ? 'owner' : 'vice_admin';
  try {
    const { data, error } = await withTimeout(
      supabase.from('profiles')
        .update({ admin_tier: value })
        .eq('id', userId)
        .eq('role', 'admin')
        .select('id, role, admin_tier')
        .maybeSingle(),
      'Đổi cấp quản trị',
    );
    return { profile: data, error };
  } catch (e) {
    console.warn('[api] updateUserAdminTier thất bại:', e);
    return { profile: null, error: e };
  }
}

// Cấp phát / điều chỉnh Linh Thạch cho thành viên (#103, chỉ Ban Quản Trị).
// RPC admin_grant_spirit_stones cộng/trừ có kẹp tối thiểu 0, trả số dư mới
// (integer) và tự gửi Chuông khi cấp cho người khác. amount âm = thu hồi.
export async function adminGrantSpiritStones(targetUserId, amount, reason = '') {
  const amt = Math.trunc(Number(amount));
  if (!targetUserId) {
    return { balance: null, error: new Error('Chưa chọn được thành viên nhận Linh Thạch.') };
  }
  if (!Number.isFinite(amt) || amt === 0) {
    return { balance: null, error: new Error('Số Linh Thạch không hợp lệ (phải khác 0).') };
  }
  try {
    const { data, error } = await withTimeout(
      supabase.rpc('admin_grant_spirit_stones', {
        p_target_user_id: targetUserId,
        p_amount: amt,
        p_reason: reason?.trim() ? reason.trim() : null,
      }),
      'Cấp phát Linh Thạch',
    );
    if (error) {
      console.warn('[api] adminGrantSpiritStones lỗi:', error.message || error);
      return { balance: null, error };
    }
    // RPC trả số dư mới dạng integer; chấp cả object {v_new_balance|balance}
    // để tương thích nếu DB đổi shape.
    const raw = typeof data === 'number'
      ? data
      : (data && typeof data === 'object' ? (data.v_new_balance ?? data.balance) : null);
    const balance = raw === null || raw === undefined || raw === '' || Number.isNaN(Number(raw))
      ? null
      : Number(raw);
    return { balance, error: null };
  } catch (e) {
    console.warn('[api] adminGrantSpiritStones thất bại:', e);
    return { balance: null, error: e };
  }
}

// Thống kê tổng quan (chỉ admin — RPC get_admin_stats đã tạo trên Supabase).
// Shape trả về có thể là object hoặc mảng 1 dòng; normalize ở phía gọi.
export async function getAdminStats() {
  const { data, error } = await supabase.rpc('get_admin_stats');
  const stats = Array.isArray(data) ? (data[0] ?? null) : (data ?? null);
  return { stats, error };
}

// ============================================================
// STORAGE — upload ảnh bìa vào bucket 'covers' (public)
// Frontend đã nén ảnh (≤800px, JPEG) trước đó — ở đây chỉ upload blob.
// Quyền upload do policy của bucket đảm nhiệm (xem sql/storage.sql).
// ============================================================
const COVER_BUCKET = 'covers';

function newCoverFileName(blob) {
  const ext = blob.type === 'image/png' ? 'png'
    : blob.type === 'image/webp' ? 'webp' : 'jpg';
  const id = crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${id}.${ext}`;
}

export async function uploadCover(blob) {
  const path = newCoverFileName(blob);

  const { error } = await supabase.storage
    .from(COVER_BUCKET)
    .upload(path, blob, {
      contentType: blob.type || 'image/jpeg',
      cacheControl: '31536000', // tên file là uuid mới mỗi lần -> cache dài hạn được
    });
  if (error) return { url: null, error };

  const { data } = supabase.storage.from(COVER_BUCKET).getPublicUrl(path);
  return { url: data?.publicUrl ?? null, error: null };
}

// ============================================================
// HỒ SƠ CÁ NHÂN — ảnh đại diện (avatars) + cập nhật thông tin
// ============================================================
const AVATAR_BUCKET = 'avatars';

// Upload ảnh đại diện đã nén (vuông 300x300, JPEG) lên bucket 'avatars'.
// Tên file: {user_id}-{timestamp}.jpg — mỗi lần upload là bản mới, cache bust tự nhiên.
export async function uploadAvatar(blob, userId) {
  const id = String(userId || '');
  const ext = blob.type === 'image/png' ? 'png'
    : blob.type === 'image/webp' ? 'webp' : 'jpg';
  const path = `${id}-${Date.now()}.${ext}`;

  const { error } = await supabase.storage
    .from(AVATAR_BUCKET)
    .upload(path, blob, {
      contentType: blob.type || 'image/jpeg',
      cacheControl: '31536000',
    });
  if (error) return { url: null, error };

  const { data } = supabase.storage.from(AVATAR_BUCKET).getPublicUrl(path);
  return { url: data?.publicUrl ?? null, error: null };
}

// Cập nhật hồ sơ: display_name (NFC chuẩn hóa) và avatar_url.
// Chỉ cập nhật các trường được cung cấp (undefined = giữ nguyên).
export async function updateProfile(id, fields = {}) {
  const patch = {};
  if (fields.display_name !== undefined) {
    patch.display_name = normalizeUnicode(String(fields.display_name).trim());
  }
  if (fields.avatar_url !== undefined) {
    patch.avatar_url = String(fields.avatar_url).trim();
  }
  const { error } = await supabase.from('profiles').update(patch).eq('id', id);
  if (error) return { profile: null, error };
  // Đọc lại hồ sơ kèm admin_tier (#85) — DB chưa có cột thì fallback bản cũ.
  let res = await supabase.from('profiles')
    .select('id, display_name, avatar_url, role, admin_tier')
    .eq('id', id)
    .maybeSingle();
  if (res.error) {
    res = await supabase.from('profiles')
      .select('id, display_name, avatar_url, role')
      .eq('id', id)
      .maybeSingle();
  }
  return { profile: res.data, error: res.error };
}

// Lấy profile của nhiều người dùng theo id — dùng để lấy danh tính
// (display_name, avatar_url, role, admin_tier #85) cho bình luận & đánh giá
// sao. DB chưa có cột admin_tier thì tự thử lại không kèm cột (#85).
// Trả Map id -> profile; id không có profile thì không có trong map.
export async function fetchProfilesByIds(ids) {
  const idList = (Array.isArray(ids) ? ids : [ids]).filter(Boolean);
  if (!idList.length) return { map: new Map(), error: null };
  try {
    // Kèm admin_tier (#85) + total_exp/spirit_stones (#88) cho huy hiệu cảnh
    // giới; thiếu cột nào trên DB cũ thì thử lại bản thu hẹp hơn bên dưới.
    const selectTries = [
      'id, display_name, avatar_url, role, admin_tier, total_exp, spirit_stones, unlocked_items, equipped_title, equipped_frame, equipped_name_color, equipped_comment_skin, equipped_banner',
      'id, display_name, avatar_url, role, admin_tier, total_exp, spirit_stones, unlocked_items, equipped_title, equipped_frame',
      'id, display_name, avatar_url, role, total_exp, spirit_stones, unlocked_items, equipped_title, equipped_frame',
      'id, display_name, avatar_url, role',
    ];
    let data = null;
    let error = null;
    for (const cols of selectTries) {
      ({ data, error } = await withTimeout(
        supabase.from('profiles').select(cols).in('id', idList),
        'Tải danh sách hồ sơ',
      ));
      if (!error) break;
    }
    const map = new Map();
    for (const p of data ?? []) map.set(p.id, p);
    return { map, error };
  } catch (e) {
    return { map: new Map(), error: e };
  }
}

// ============================================================
// HỒ SƠ CÔNG KHẢI (#96) — xem profile.html?id=<userId> của người khác.
// Chỉ lấy cột công khai (không email/số dư Linh Thạch); thiếu cột nào
// trên DB cũ thì thử lại bản thu hẹp hơn. Lỗi êm: trả { profile: null }.
// ============================================================

export async function fetchPublicProfile(userId) {
  if (!userId) return { profile: null, error: null };
  try {
    const selectTries = [
      'id, display_name, avatar_url, role, admin_tier, is_approved, total_exp, equipped_title, equipped_frame, equipped_name_color, equipped_comment_skin, equipped_banner, created_at',
      'id, display_name, avatar_url, role, admin_tier, is_approved, total_exp, equipped_title, equipped_frame',
      'id, display_name, avatar_url, role, admin_tier, total_exp, equipped_title, equipped_frame',
      'id, display_name, avatar_url, role',
    ];
    let data = null;
    let error = null;
    for (const cols of selectTries) {
      ({ data, error } = await withTimeout(
        supabase.from('profiles').select(cols).eq('id', userId).maybeSingle(),
        'Tải hồ sơ công khai',
      ));
      if (!error) break;
    }
    if (error) console.warn('[api] fetchPublicProfile lỗi:', error.message || error);
    return { profile: data || null, error };
  } catch (e) {
    console.warn('[api] fetchPublicProfile lỗi:', e);
    return { profile: null, error: e };
  }
}

// Tác phẩm đã xuất bản của một tác giả (trang hồ sơ công khai #96).
export async function fetchStoriesByAuthorId(authorId) {
  if (!authorId) return { stories: [], error: null };
  try {
    const selectTries = [
      'id, title, cover_url, author_id, author_name, genre, progress_status, views, story_type, created_at',
      'id, title, cover_url, author_id, author_name, genre, progress_status, views',
      'id, title, cover_url, genre, views',
    ];
    let data = null;
    let error = null;
    for (const cols of selectTries) {
      ({ data, error } = await withTimeout(
        supabase.from('stories').select(cols)
          .eq('author_id', authorId).eq('status', 'published')
          .order('views', { ascending: false }).limit(60),
        'Tải truyện của tác giả',
      ));
      if (!error) break;
    }
    if (error) console.warn('[api] fetchStoriesByAuthorId lỗi:', error.message || error);
    return { stories: data ?? [], error };
  } catch (e) {
    console.warn('[api] fetchStoriesByAuthorId lỗi:', e);
    return { stories: [], error: e };
  }
}

// ============================================================
// LINH THẠCH — Nhiệm vụ hằng ngày + Tặng Linh Thạch đề cử tác giả (#88)
// RPC phía DB: claim_spirit_quest(p_quest_key, p_reward) cộng thưởng tự
// động và chống trùng lặp theo khóa; gift_spirit_stones(p_story_id,
// p_amount, p_message) trừ người tặng, cộng tác giả, lưu story_gifts và
// bắn Chuông cho tác giả. Mọi hàm đều êm: lỗi chỉ console.warn, không ném.
// ============================================================

// Nhận thưởng nhiệm vụ tự động. Trả { granted, error } — granted suy từ
// kết quả RPC một cách phòng thủ (bool/number/object/void đều xử lý được);
// phía giao diện còn chặn trùng thêm bằng cờ localStorage theo ngày.
export async function claimSpiritQuest(questKey, reward) {
  try {
    const { data, error } = await supabase.rpc('claim_spirit_quest', {
      p_quest_key: questKey,
      p_reward: reward,
    });
    if (error) {
      console.warn('[api] claimSpiritQuest lỗi:', error.message || error);
      return { granted: false, error };
    }
    let granted;
    if (typeof data === 'boolean') granted = data;
    else if (typeof data === 'number') granted = data > 0;
    else if (data && typeof data === 'object') granted = data.granted ?? data.claimed ?? data.success ?? true;
    else granted = true; // RPC trả void: server đã xử lý (và tự chống trùng)
    return { granted, error: null, data };
  } catch (e) {
    console.warn('[api] claimSpiritQuest thất bại:', e);
    return { granted: false, error: e };
  }
}

// Nhận thưởng nhiệm vụ hằng ngày dùng chung cho mọi trang (#88): chặn phía
// giao diện bằng cờ localStorage theo ngày VN (kind + giá trị cờ tùy biến —
// nhiệm vụ đọc chương dùng kind 'read' với giá trị = số chương đã thưởng),
// gọi RPC claimSpiritQuest và bắn toast nhẹ khi được thưởng thật. Server/RPC
// vẫn là lớp chống trùng lặp cuối cùng theo khóa nhiệm vụ.
export async function claimDailyQuest(kind, questKey, reward, label, { flagValue = '1', force = false } = {}) {
  // force = bỏ qua cờ chặn (nhiệm vụ đọc chương dùng cờ làm bộ đếm 0..3,
  // giá trị cờ mới do nơi gọi quyết định khi được thưởng).
  if (!force && hasQuestFlag(kind)) return { granted: false, skipped: true };
  const { granted, error } = await claimSpiritQuest(questKey, reward);
  if (granted) {
    questFlagSet(kind, flagValue);
    showToast(`+${reward} Linh Thạch${label ? ` — ${label}` : ''} đã vào ví của bạn!`);
    // Báo cho Header cập nhật pill số dư ngay, không tải lại trang (#89).
    try { window.dispatchEvent(new CustomEvent('tvc:stones-changed', { detail: { delta: reward } })); } catch { /* bỏ qua */ }
  }
  return { granted, error };
}

// Tặng Linh Thạch cho tác giả của truyện qua RPC gift_spirit_stones.
export async function giftSpiritStones(storyId, amount, message) {
  try {
    const { data, error } = await supabase.rpc('gift_spirit_stones', {
      p_story_id: storyId,
      p_amount: Math.max(1, Math.floor(Number(amount) || 0)),
      p_message: (message || '').trim() || null,
    });
    if (error) console.warn('[api] giftSpiritStones lỗi:', error.message || error);
    else {
      // Trừ số dư hiển thị trên Header ngay sau khi tặng thành công (#89).
      try { window.dispatchEvent(new CustomEvent('tvc:stones-changed', { detail: { delta: -Math.max(1, Math.floor(Number(amount) || 0)) } })); } catch { /* bỏ qua */ }
    }
    return { data, error };
  } catch (e) {
    console.warn('[api] giftSpiritStones thất bại:', e);
    return { data: null, error: e };
  }
}

// Danh sách lượt tặng gần nhất của một truyện (dòng vinh danh ở trang chi
// tiết #88) — select('*') để không phụ thuộc tên cột phụ ngoài các trường
// quen thuộc; nơi gọi tự suy sender/amount phòng thủ theo nhiều tên cột.
export async function fetchStoryGifts(storyId, limit = 50) {
  try {
    const { data, error } = await withTimeout(
      supabase
        .from('story_gifts')
        .select('*')
        .eq('story_id', storyId)
        .order('created_at', { ascending: false })
        .limit(Math.min(Math.max(Number(limit) || 50, 1), 200)),
      'Tải lượt tặng Linh Thạch',
    );
    if (error) {
      console.warn('[api] fetchStoryGifts lỗi:', error.message || error);
      return { gifts: [], error };
    }
    return { gifts: data ?? [], error: null };
  } catch (e) {
    console.warn('[api] fetchStoryGifts thất bại:', e);
    return { gifts: [], error: e };
  }
}

// ============================================================
// TÀNG BẢO CÁC (#90) — Mua vật phẩm / Trang bị / Đề Cử truyện 24h.
// RPC phía DB: buy_spirit_item(p_item_id, p_cost),
// equip_spirit_item(p_slot, p_item_id) (p_item_id null = tháo xuống),
// boost_story_with_stones(p_story_id, p_cost) cộng dồn featured_until.
// Mua/đề cử thành công bắn sự kiện tvc:stones-changed để Header (#89)
// và thẻ Ví nơi khác đồng bộ số dư ngay.
// ============================================================

export function dispatchStonesChanged(delta) {
  try { window.dispatchEvent(new CustomEvent('tvc:stones-changed', { detail: { delta } })); } catch { /* bỏ qua */ }
}

export async function buySpiritItem(itemId, cost) {
  try {
    const { data, error } = await supabase.rpc('buy_spirit_item', {
      p_item_id: itemId,
      p_cost: Math.max(1, Math.floor(Number(cost) || 0)),
    });
    if (error) {
      console.warn('[api] buySpiritItem lỗi:', error.message || error);
      return { data: null, error };
    }
    dispatchStonesChanged(-Math.max(1, Math.floor(Number(cost) || 0)));
    return { data, error: null };
  } catch (e) {
    console.warn('[api] buySpiritItem thất bại:', e);
    return { data: null, error: e };
  }
}

export async function equipSpiritItem(slot, itemId) {
  try {
    const { data, error } = await supabase.rpc('equip_spirit_item', {
      p_slot: slot,
      p_item_id: itemId || null,
    });
    if (error) console.warn('[api] equipSpiritItem lỗi:', error.message || error);
    return { data, error };
  } catch (e) {
    console.warn('[api] equipSpiritItem thất bại:', e);
    return { data: null, error: e };
  }
}

export async function boostStoryWithStones(storyId, cost) {
  try {
    const { data, error } = await supabase.rpc('boost_story_with_stones', {
      p_story_id: storyId,
      p_cost: Math.max(1, Math.floor(Number(cost) || 0)),
    });
    if (error) {
      console.warn('[api] boostStoryWithStones lỗi:', error.message || error);
      return { data: null, error };
    }
    dispatchStonesChanged(-Math.max(1, Math.floor(Number(cost) || 0)));
    return { data, error: null };
  } catch (e) {
    console.warn('[api] boostStoryWithStones thất bại:', e);
    return { data: null, error: e };
  }
}

// Truyện đang Đề Cử 24h còn hạn (#90) cho dải Truyện Đề Cử ngoài Trang chủ.
// Mở Rương Báu May Mắn (#100): RPC open_mystery_chest trừ p_cost, quay
// thưởng Linh Thạch hoặc vật phẩm hiếm độc quyền và trả jsonb chi tiết.
// Cập nhật số dư qua tvc:stones-changed (delta ròng) để Header/Ví đồng bộ.
export async function openMysteryChest(cost = 30, opts = {}) {
  const c = Math.max(1, Math.floor(Number(cost) || 30));
  try {
    const { data, error } = await withTimeout(
      supabase.rpc('open_mystery_chest', { p_cost: c }),
      'Mở Rương Báu',
    );
    if (error) {
      console.warn('[api] openMysteryChest lỗi:', error.message || error);
      return { ok: false, reward: null, error };
    }
    const reward = (data && typeof data === 'object') ? data : {};
    const net = (Number(reward.reward_stones) || 0) - c;
    // opts.dispatch === false: shop.js tự bắn sự kiện sau hiệu ứng hạt ngọc
    // bay lên Ví (#102) để Header/Ví nhảy số đúng khoảnh khắc chạm đích.
    if (net !== 0 && opts?.dispatch !== false) dispatchStonesChanged(net);
    return { ok: reward.ok !== false, reward, error: null };
  } catch (e) {
    console.warn('[api] openMysteryChest thất bại:', e);
    return { ok: false, reward: null, error: e };
  }
}

export async function fetchFeaturedStories(limit = 6) {
  const nowIso = new Date().toISOString();
  const tries = [`${STORY_COLS}, created_at`, STORY_COLS_BASE];
  let lastError = null;
  for (const cols of tries) {
    try {
      const { data, error } = await withTimeout(
        supabase
          .from('stories')
          .select(cols)
          .eq('status', 'published')
          .gt('featured_until', nowIso)
          .order('featured_until', { ascending: false })
          .limit(Math.min(Math.max(Number(limit) || 6, 1), 24)),
        'Tải truyện Đề Cử',
      );
      if (!error) return { stories: data ?? [], error: null };
      lastError = error;
    } catch (e) {
      lastError = e;
    }
  }
  console.warn('[api] fetchFeaturedStories lỗi:', lastError?.message || lastError);
  return { stories: [], error: lastError };
}

// Danh sách truyện chọn để Đề Cử 24h ở Tàng Bảo Các (#90): truyện của
// chính người dùng trước (nếu có), kèm truyện nổi bật đã duyệt để tìm nhanh.
export async function fetchBoostableStories(userId) {
  const lite = (s) => ({ id: s.id, title: s.title || '', featured_until: s.featured_until || null });
  let own = [];
  if (userId) {
    try {
      const { data, error } = await withTimeout(
        supabase
          .from('stories')
          .select('id, title, featured_until, views')
          .eq('status', 'published')
          .eq('author_id', userId)
          .order('views', { ascending: false })
          .limit(20),
        'Tải truyện của tôi để Đề Cử',
      );
      if (error) console.warn('[api] fetchBoostableStories (truyện của tôi) lỗi:', error.message || error);
      else own = (data ?? []).map(lite);
    } catch (e) {
      console.warn('[api] fetchBoostableStories thất bại:', e);
    }
  }
  let popular = [];
  try {
    const { stories, error } = await fetchStories({ sort: 'views', page: 1, pageSize: 20 });
    if (!error) {
      const ownIds = new Set(own.map((s) => s.id));
      popular = (stories ?? []).filter((s) => !ownIds.has(s.id)).map(lite);
    }
  } catch (e) {
    console.warn('[api] fetchBoostableStories (nổi bật) thất bại:', e);
  }
  return { own, popular };
}

// ============================================================
// LƯỢT XEM — RPC increment_story_views(p_story_id)
// (hàm đã tạo trên Supabase; read.js gọi kèm sessionStorage chống spam F5)
// ============================================================
export async function incrementStoryViews(storyId) {
  const { error } = await supabase.rpc('increment_story_views', { p_story_id: storyId });
  return { error };
}

// LƯỢT ĐỌC TỪNG CHƯƠNG — RPC increment_chapter_views(p_story_id, p_chapter_id)
// (sql/chapter_views_and_ranks.sql: tăng chapters.views + stories.views
// nguyên tử). RPC chưa tồn tại/lỗi -> fallback incrementStoryViews(storyId).
export async function incrementChapterViews(storyId, chapterId) {
  try {
    const { error } = await withTimeout(
      supabase.rpc('increment_chapter_views', { p_story_id: storyId, p_chapter_id: chapterId }),
      'Đếm lượt đọc chương',
    );
    if (!error) return { error: null };
    console.warn('[api] RPC increment_chapter_views lỗi, dùng fallback đếm lượt truyện:', error);
  } catch (e) {
    console.warn('[api] increment_chapter_views thất bại, dùng fallback đếm lượt truyện:', e);
  }
  return incrementStoryViews(storyId);
}

// ============================================================
// THỐNG KÊ TÁC GIẢ — nền cho Danh hiệu Cấp bậc (#74)
// ============================================================

function countWordsOfChapter(content) {
  const text = String(content ?? '');
  if (!text.trim()) return 0;
  // Truyện chat: content là chuỗi JSON hội thoại -> đếm chữ trong các lời thoại
  const messages = parseChatContent(text);
  const plain = messages.length
    ? messages.map((m) => m.text).join(' ')
    : text.replace(/[*_>#]/g, ' '); // bỏ marker định dạng giàu (** * __ >)
  return plain.split(/\s+/).filter(Boolean).length;
}

// Tổng số chương đã đăng của một tác giả (huy hiệu Danh hiệu Tác giả công khai)
export async function fetchAuthorChapterTotal(authorId) {
  if (!authorId) return { total: 0, error: null };
  try {
    const { data: stories, error } = await withTimeout(
      supabase.from('stories').select('id').eq('author_id', authorId),
      'Tải truyện của tác giả',
    );
    if (error) return { total: 0, error };
    if (!stories?.length) return { total: 0, error: null };
    const { count, error: countError } = await withTimeout(
      supabase.from('chapters').select('id', { count: 'exact', head: true })
        .in('story_id', stories.map((s) => s.id)),
      'Đếm chương của tác giả',
    );
    return { total: count ?? 0, error: countError };
  } catch (e) {
    return { total: 0, error: e };
  }
}

// Thống kê đầy đủ cho Bảng Thành tích Phòng Sáng Tác: tổng chương, tổng chữ
// sáng tác (tự đếm từ nội dung chương; truyện chat tính chữ trong thoại),
// tổng lượt đọc truyện, chương có lượt đọc cao nhất. Cột chapters.views
// chưa có trên DB -> thử lại không kèm views (coi như 0).
export async function fetchAuthorStats(authorId) {
  const empty = { chapterCount: 0, wordCount: 0, totalViews: 0, topChapter: null };
  if (!authorId) return { stats: empty, error: null };
  try {
    const { data: stories, error: sErr } = await withTimeout(
      supabase.from('stories').select('id, views').eq('author_id', authorId),
      'Tải truyện của tác giả',
    );
    if (sErr) return { stats: empty, error: sErr };
    const ids = (stories ?? []).map((s) => s.id);
    const totalViews = (stories ?? []).reduce((sum, s) => sum + (Number(s.views) || 0), 0);
    if (!ids.length) return { stats: { ...empty, totalViews }, error: null };

    const loadChapters = (cols) => withTimeout(
      supabase.from('chapters').select(cols).in('story_id', ids)
        .order('chapter_number', { ascending: true }),
      'Tải chương của tác giả',
    );
    let { data: chapters, error: cErr } = await loadChapters('id, story_id, chapter_number, title, content, views');
    if (cErr) ({ data: chapters, error: cErr } = await loadChapters('id, story_id, chapter_number, title, content'));
    if (cErr) return { stats: empty, error: cErr };

    let wordCount = 0;
    let topChapter = null;
    for (const ch of chapters ?? []) {
      wordCount += countWordsOfChapter(ch.content);
      const views = Number(ch.views) || 0;
      if (!topChapter || views > topChapter.views) {
        topChapter = { chapter_number: ch.chapter_number, title: ch.title || '', views };
      }
    }
    return {
      stats: { chapterCount: (chapters ?? []).length, wordCount, totalViews, topChapter },
      error: null,
    };
  } catch (e) {
    return { stats: empty, error: e };
  }
}

// ============================================================
// BÌNH LUẬN — bảng comments (xem schema + policies: sql/comments.sql)
// RLS: ai cũng đọc; đã đăng nhập mới viết (user_id = auth.uid());
// xóa: chủ bình luận hoặc admin.
// ============================================================
// ============================================================
// THÀNH TÍCH SÁNG TÁC NÂNG CAO (#110) — sql/author_analytics.sql:
// RPC get_author_analytics(p_author_id) trả JSONB { total_stones,
// total_gifts, total_chapter_likes, stories[], recent_gifts[] }.
// DB cũ chưa có RPC/bảng đồng bộ -> tự tính dự phòng từ stories +
// chapters + chapter_likes + story_gifts hiện có; luôn trả analytics
// hợp lệ (kể cả rỗng) để Bảng Thành tích không bao giờ trắng trang.
// ============================================================

const EMPTY_AUTHOR_ANALYTICS = {
  total_stones: 0, total_gifts: 0, total_chapter_likes: 0, stories: [], recent_gifts: [],
};

function normalizeAuthorAnalytics(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const stories = Array.isArray(raw.stories) ? raw.stories : [];
  const recent = Array.isArray(raw.recent_gifts) ? raw.recent_gifts : [];
  return {
    total_stones: Number(raw.total_stones) || 0,
    total_gifts: Number(raw.total_gifts) || 0,
    total_chapter_likes: Number(raw.total_chapter_likes) || 0,
    stories: stories.map((s) => ({
      story_id: s.story_id ?? s.id ?? '',
      title: s.title || 'Chưa đặt tên',
      cover_url: s.cover_url || '',
      status: s.status || '',
      views: Number(s.views) || 0,
      chapters_count: Number(s.chapters_count) || 0,
      chapter_likes: Number(s.chapter_likes) || 0,
      stones_received: Number(s.stones_received) || 0,
      gifts_count: Number(s.gifts_count) || 0,
    })),
    recent_gifts: recent.map((g) => ({
      id: g.id ?? '',
      amount: Number(g.amount) || 0,
      message: g.message || '',
      created_at: g.created_at || '',
      story_title: g.story_title || '',
      sender_name: g.sender_name || 'Độc giả',
    })),
  };
}

async function computeAuthorAnalyticsFallback(authorId) {
  const { stories } = await fetchStoriesByAuthorId(authorId);
  const list = (stories ?? []).map((s) => ({
    story_id: s.id,
    title: s.title || 'Chưa đặt tên',
    cover_url: s.cover_url || '',
    status: s.status || '',
    views: Number(s.views) || 0,
    chapters_count: 0,
    chapter_likes: 0,
    stones_received: 0,
    gifts_count: 0,
  }));
  if (!list.length) return { ...EMPTY_AUTHOR_ANALYTICS };

  // Số chương + lượt thích chương (đếm dòng chapter_likes như #81).
  try {
    const ids = list.map((s) => s.story_id);
    const [chaptersRes, likesRes] = await Promise.all([
      withTimeout(supabase.from('chapters').select('id, story_id').in('story_id', ids), 'Đếm chương theo truyện'),
      withTimeout(supabase.from('chapter_likes').select('chapter_id').limit(10000), 'Đếm lượt thích chương'),
    ]);
    const chapterStory = new Map();
    for (const ch of chaptersRes.data ?? []) {
      chapterStory.set(ch.id, ch.story_id);
      const row = list.find((s) => s.story_id === ch.story_id);
      if (row) row.chapters_count += 1;
    }
    if (!likesRes.error) {
      for (const like of likesRes.data ?? []) {
        const row = list.find((s) => s.story_id === chapterStory.get(like.chapter_id));
        if (row) row.chapter_likes += 1;
      }
    } else {
      console.warn('[api] computeAuthorAnalyticsFallback: đếm chapter_likes lỗi:', likesRes.error.message || likesRes.error);
    }
  } catch (e) {
    console.warn('[api] computeAuthorAnalyticsFallback: đếm chương/lượt thích lỗi:', e);
  }

  // Linh Thạch nhận theo từng truyện + dòng chảy tri ân gần nhất.
  const allGifts = [];
  const senderIds = new Set();
  for (const row of list.slice(0, 30)) {
    try {
      const { gifts } = await fetchStoryGifts(row.story_id, 50);
      for (const g of gifts ?? []) {
        row.stones_received += Number(g.amount) || 0;
        row.gifts_count += 1;
        if (g.sender_id) senderIds.add(g.sender_id);
        allGifts.push({
          id: g.id ?? '',
          amount: Number(g.amount) || 0,
          message: g.message || '',
          created_at: g.created_at || '',
          story_title: row.title,
          sender_name: 'Độc giả',
          _senderId: g.sender_id || '',
        });
      }
    } catch (e) {
      console.warn('[api] computeAuthorAnalyticsFallback: tải quà truyện lỗi:', e);
    }
  }

  let senderNames = new Map();
  if (senderIds.size) {
    try {
      ({ map: senderNames } = await fetchProfilesByIds([...senderIds]));
    } catch (e) {
      console.warn('[api] computeAuthorAnalyticsFallback: tên người tặng lỗi:', e);
    }
  }
  const recent = allGifts
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
    .slice(0, 5)
    .map((g) => ({
      id: g.id,
      amount: g.amount,
      message: g.message,
      created_at: g.created_at,
      story_title: g.story_title,
      sender_name: senderNames.get(g._senderId)?.display_name || 'Độc giả',
    }));

  list.sort((a, b) => (b.stones_received - a.stones_received) || (b.chapter_likes - a.chapter_likes) || (b.views - a.views));
  return {
    total_stones: list.reduce((sum, s) => sum + s.stones_received, 0),
    total_gifts: list.reduce((sum, s) => sum + s.gifts_count, 0),
    total_chapter_likes: list.reduce((sum, s) => sum + s.chapter_likes, 0),
    stories: list,
    recent_gifts: recent,
  };
}

export async function fetchAuthorAnalytics(authorId = null) {
  if (!authorId) return { analytics: { ...EMPTY_AUTHOR_ANALYTICS }, error: null };
  try {
    const { data, error } = await withTimeout(
      supabase.rpc('get_author_analytics', { p_author_id: authorId || null }),
      'Tải thành tích sáng tác nâng cao',
    );
    const normalized = !error ? normalizeAuthorAnalytics(data) : null;
    if (normalized) return { analytics: normalized, error: null };
    console.warn('[api] RPC get_author_analytics chưa khả dụng, tự tính dự phòng:', error?.message || 'dữ liệu rỗng');
  } catch (e) {
    console.warn('[api] fetchAuthorAnalytics lỗi RPC, tự tính dự phòng:', e);
  }
  try {
    return { analytics: await computeAuthorAnalyticsFallback(authorId), error: null };
  } catch (e) {
    console.warn('[api] computeAuthorAnalyticsFallback thất bại, trả số liệu rỗng:', e);
    return { analytics: { ...EMPTY_AUTHOR_ANALYTICS }, error: null };
  }
}

export async function fetchComments(storyId) {
  // #81: kèm chapter_id + embed chapters(id, chapter_number, title) để trang
  // chi tiết gắn badge "Chương N" cho bình luận theo chương. Nếu DB chưa có
  // cột/FK chapter_id thì thử lại tuần tự (chỉ chapter_id, rồi bản legacy)
  // và tự join tay bằng 1 query chapters — bình luận truyện cũ không mất.
  const runQuery = async (cols) => {
    try {
      return await withTimeout(
        supabase
          .from('comments')
          .select(cols)
          .eq('story_id', storyId)
          .order('created_at', { ascending: false })
          .limit(100),
        'Tải bình luận',
      );
    } catch (e) {
      return { data: null, error: e };
    }
  };
  try {
    let { data, error } = await runQuery('id, story_id, chapter_id, user_id, email, content, created_at, chapters(id, chapter_number, title)');
    if (error) {
      console.warn('[comments] Lấy bình luận kèm chương lỗi, thử lại không embed:', error.message || error);
      ({ data, error } = await runQuery('id, story_id, chapter_id, user_id, email, content, created_at'));
    }
    if (error) {
      console.warn('[comments] DB chưa có comments.chapter_id, tải bình luận theo bản cũ:', error.message || error);
      ({ data, error } = await runQuery('id, story_id, user_id, email, content, created_at'));
    }
    const comments = data ?? [];
    if (!error && comments.some((c) => c.chapter_id && !c.chapters && !c.chapter)) {
      try {
        const chapterIds = [...new Set(comments.map((c) => c.chapter_id).filter(Boolean))];
        const { data: chapters, error: chError } = await withTimeout(
          supabase.from('chapters').select('id, chapter_number, title').in('id', chapterIds),
          'Tải thông tin chương của bình luận',
        );
        if (chError) {
          console.warn('[comments] Không tải được thông tin chương kèm bình luận:', chError.message || chError);
        } else {
          const byId = new Map((chapters ?? []).map((ch) => [ch.id, ch]));
          comments.forEach((c) => {
            const ch = byId.get(c.chapter_id);
            if (ch) { c.chapters = ch; c.chapter = ch; }
          });
        }
      } catch (e) {
        console.warn('[comments] Lỗi tải thông tin chương kèm bình luận:', e);
      }
    }
    comments.forEach((c) => { c.chapter = c.chapters || c.chapter || null; });
    return { comments, error: error || null };
  } catch (e) {
    console.warn('[comments] Lỗi tải bình luận:', e);
    return { comments: [], error: e };
  }
}

export async function createComment({ story_id, chapter_id = null, user_id, email, content }) {
  const basePayload = { story_id, user_id, email: email || '', content: String(content ?? '').trim() };
  const payload = chapter_id ? { ...basePayload, chapter_id } : basePayload;
  const insert = (body) => supabase.from('comments').insert(body).select().maybeSingle();
  try {
    let { data, error } = await insert(payload);
    // DB chưa chạy SQL thêm comments.chapter_id: gửi lại ở cấp truyện để
    // hành động chính không vỡ (bình luận chương chỉ dùng khi cột đã có).
    if (error && chapter_id && /chapter_id|column|schema cache|could not find/i.test(error.message || '')) {
      console.warn('[comments] DB chưa có comments.chapter_id, gửi bình luận ở cấp truyện:', error.message);
      ({ data, error } = await insert(basePayload));
    }
    if (error) console.warn('[comments] Gửi bình luận thất bại:', error.message || error);
    return { comment: data, error: error || null };
  } catch (e) {
    console.warn('[comments] Lỗi gửi bình luận:', e);
    return { comment: null, error: e };
  }
}

export async function deleteComment(id) {
  const { error } = await supabase.from('comments').delete().eq('id', id);
  return { error };
}

// ============================================================
// THẢ TIM & BÌNH LUẬN THEO CHƯƠNG (#81) — sql/chapter_likes_and_comments.sql
// chapter_likes(chapter_id, user_id) PK kép; comments.chapter_id nullable
// (null = bình luận cấp truyện như trước). Mọi hàm bọc try/catch + warn,
// không bao giờ throw làm crash trang đọc.
// ============================================================

// Tổng lượt thích của chương + user hiện tại đã thích hay chưa.
// -> { count, liked, error } (error kèm theo để UI rollback optimistic).
export async function getChapterLikeStats(chapterId, userId = null) {
  if (!chapterId) return { count: 0, liked: false, error: null };
  try {
    const countPromise = withTimeout(
      supabase.from('chapter_likes').select('user_id', { count: 'exact', head: true }).eq('chapter_id', chapterId),
      'Đếm lượt thích chương',
    );
    const likedPromise = userId
      ? withTimeout(
          supabase.from('chapter_likes').select('user_id').eq('chapter_id', chapterId).eq('user_id', userId).limit(1),
          'Kiểm tra lượt thích chương',
        )
      : Promise.resolve({ data: [], error: null });
    const [countRes, likedRes] = await Promise.all([countPromise, likedPromise]);
    const error = countRes.error || likedRes.error || null;
    if (error) console.warn('[chapter_likes] Tải trạng thái thích chương lỗi:', error.message || error);
    return {
      count: Number(countRes.count) || 0,
      liked: (likedRes.data ?? []).length > 0,
      error,
    };
  } catch (e) {
    console.warn('[chapter_likes] Lỗi tải trạng thái thích chương:', e);
    return { count: 0, liked: false, error: e };
  }
}

// Bật/tắt thả tim: currentlyLiked=true -> xóa dòng; false -> insert dòng.
// Trả về { liked: trạng thái mới, error }; trùng PK (đã thích ở thiết bị
// khác) được coi là liked=true thành công, không báo lỗi.
export async function toggleChapterLike(chapterId, userId, currentlyLiked) {
  const wasLiked = currentlyLiked === true;
  if (!chapterId || !userId) {
    const error = new Error('Thiếu thông tin chương hoặc người dùng để thả tim.');
    console.warn('[chapter_likes] Không thể toggle lượt thích:', error.message);
    return { liked: wasLiked, error };
  }
  try {
    if (wasLiked) {
      const { error } = await supabase
        .from('chapter_likes')
        .delete()
        .eq('chapter_id', chapterId)
        .eq('user_id', userId);
      if (error) {
        console.warn('[chapter_likes] Bỏ thích chương thất bại:', error.message || error);
        return { liked: true, error };
      }
      return { liked: false, error: null };
    }
    const { error } = await supabase
      .from('chapter_likes')
      .insert({ chapter_id: chapterId, user_id: userId });
    if (error && error.code !== '23505') {
      console.warn('[chapter_likes] Thả tim chương thất bại:', error.message || error);
      return { liked: false, error };
    }
    return { liked: true, error: null };
  } catch (e) {
    console.warn('[chapter_likes] Lỗi toggle lượt thích chương:', e);
    return { liked: wasLiked, error: e };
  }
}

// Bình luận riêng của 1 chương (mới nhất trước — cùng thứ tự story.js),
// kèm profile (display_name/avatar_url/role) của người bình luận qua
// fetchProfilesByIds giống cơ chế danh tính ở trang chi tiết truyện.
export async function getChapterComments(chapterId) {
  if (!chapterId) return { comments: [], error: null };
  try {
    const { data, error } = await withTimeout(
      supabase
        .from('comments')
        .select('id, story_id, chapter_id, user_id, email, content, created_at')
        .eq('chapter_id', chapterId)
        .order('created_at', { ascending: false })
        .limit(100),
      'Tải bình luận chương',
    );
    if (error) {
      console.warn('[comments] Tải bình luận chương lỗi:', error.message || error);
      return { comments: [], error };
    }
    const comments = data ?? [];
    const commenterIds = [...new Set(comments.map((c) => c.user_id).filter(Boolean))];
    if (commenterIds.length) {
      const { map, error: pError } = await fetchProfilesByIds(commenterIds);
      if (pError) console.warn('[comments] Không tải được hồ sơ người bình luận chương:', pError.message || pError);
      comments.forEach((c) => { c.profile = map.get(c.user_id) || null; });
    }
    return { comments, error: null };
  } catch (e) {
    console.warn('[comments] Lỗi tải bình luận chương:', e);
    return { comments: [], error: e };
  }
}

// Gửi bình luận gắn cả story_id + chapter_id (dùng lại createComment).
export async function addChapterComment({ storyId, chapterId, userId, email, content }) {
  if (!storyId || !chapterId || !userId || !String(content ?? '').trim()) {
    const error = new Error('Thiếu thông tin truyện, chương hoặc nội dung bình luận.');
    console.warn('[comments] Không thể gửi bình luận chương:', error.message);
    return { comment: null, error };
  }
  return createComment({
    story_id: storyId,
    chapter_id: chapterId,
    user_id: userId,
    email: email || '',
    content,
  });
}

// ============================================================
// ĐÁNH GIÁ SAO — bảng story_ratings (id, story_id, user_id, rating)
// RLS (theo cấu hình Supabase hiện có): ai cũng đọc được điểm của truyện;
// đã đăng nhập mới ghi được đánh giá của chính mình (user_id = auth.uid()).
// ============================================================

// Tính điểm trung bình + tổng số từ danh sách rating thô.
export function summarizeRatings(ratings = []) {
  const valid = (ratings ?? [])
    .map((r) => ({ user_id: r.user_id, rating: Number(r.rating) || 0 }))
    .filter((r) => r.rating >= 1 && r.rating <= 5);
  const count = valid.length;
  const average = count ? valid.reduce((sum, r) => sum + r.rating, 0) / count : 0;
  return { ratings: valid, average, count };
}

export async function fetchStoryRatings(storyId) {
  try {
    const { data, error } = await withTimeout(
      supabase.from('story_ratings').select('user_id, rating').eq('story_id', storyId),
      'Tải đánh giá sao',
    );
    if (error) return { ratings: [], average: 0, count: 0, error };
    return { ...summarizeRatings(data ?? []), error: null };
  } catch (e) {
    return { ratings: [], average: 0, count: 0, error: e };
  }
}

// Gửi/cập nhật 1 sao: upsert theo cặp khóa (story_id, user_id).
// Nếu DB chưa có unique constraint cho onConflict -> fallback thủ công:
// đã có đánh giá của user thì update, chưa thì insert.
export async function upsertStoryRating({ story_id, user_id, rating }) {
  const value = Math.min(5, Math.max(1, Math.round(Number(rating) || 0)));
  if (!story_id || !user_id) return { rating: null, error: new Error('Thiếu truyện hoặc người dùng.') };

  const payload = { story_id, user_id, rating: value };
  let { data, error } = await supabase
    .from('story_ratings')
    .upsert(payload, { onConflict: 'story_id,user_id' })
    .select()
    .maybeSingle();

  if (error) {
    const { data: existing } = await supabase
      .from('story_ratings')
      .select('id')
      .eq('story_id', story_id)
      .eq('user_id', user_id)
      .maybeSingle();
    if (existing?.id) {
      ({ data, error } = await supabase
        .from('story_ratings')
        .update({ rating: value })
        .eq('id', existing.id)
        .select()
        .maybeSingle());
    } else {
      ({ data, error } = await supabase
        .from('story_ratings')
        .insert(payload)
        .select()
        .maybeSingle());
    }
  }
  return { rating: data, error };
}

// Bình luận mới nhất toàn web (chỉ admin — dùng ở tab giám sát).
// Không dùng embed FK (tránh phụ thuộc tên quan hệ): lấy 20 bình luận
// rồi tra tiêu đề truyện bằng 1 query thứ hai theo story_id.
export async function fetchAllComments(limit = 20) {
  const { data, error } = await supabase
    .from('comments')
    .select('id, story_id, user_id, email, content, created_at')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) return { comments: [], titles: {}, error };

  const storyIds = [...new Set((data ?? []).map((c) => c.story_id).filter(Boolean))];
  const titles = {};
  if (storyIds.length) {
    const { data: stories, error: storyError } = await supabase
      .from('stories')
      .select('id, title')
      .in('id', storyIds);
    if (!storyError) for (const s of stories ?? []) titles[s.id] = s.title;
  }
  return { comments: data ?? [], titles, error: null };
}

// ============================================================
// LỊCH SỬ TRUY CẬP (visit_logs) — ghi nhận tự động từ layout.js
// ============================================================

// Ghi 1 bản ghi truy cập. Yếu tố nhẹ/im lặng: lỗi mạng/DB KHÔNG ném,
// chỉ console.warn — việc ghi log tuyệt đối không làm hỏng trải nghiệm trang.
//
// LƯU Ý QUAN TRỌNG (#86): TUYỆT ĐỐI không thêm `.select('id')` (RETURNING)
// vào câu insert ở đây. Hàng trả về đòi quyền SELECT theo RLS, mà SELECT của
// visit_logs chỉ mở cho Admin -> lượt truy cập của Thành viên/Khách vãng lai
// bị PostgREST trả lỗi và ROLLBACK toàn bộ insert (chỉ Admin ghi được log).
// Ghi "bắn là quên" để mọi vai trò (anon + authenticated) đều ghi nhận được.
export async function recordVisitLog(entry) {
  const payload = {
    session_id: entry.session_id || 'unknown',
    user_id: entry.user_id ?? null,
    display_name: entry.display_name ?? null,
    page_path: entry.page_path || '/',
    page_title: entry.page_title ?? null,
    device_type: entry.device_type === 'Mobile' ? 'Mobile' : 'Desktop',
    referrer: entry.referrer ?? null,
  };
  try {
    const { error } = await supabase
      .from('visit_logs')
      .insert(payload);
    if (error) console.warn('[visit_log] Ghi log thất bại:', error.message);
  } catch (e) {
    console.warn('[visit_log] Ghi log lỗi:', e);
  }
  return null;
}

// Danh sách nhật ký (chỉ admin — RLS chặn). Tìm theo tên/trang, lọc thành viên/khách.
export async function fetchVisitLogs({ search = '', filter = 'all', limit = 100 } = {}) {
  let query = supabase
    .from('visit_logs')
    .select('id, session_id, user_id, display_name, page_path, page_title, device_type, referrer, created_at')
    .order('created_at', { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 500));

  if (filter === 'member') query = query.not('user_id', 'is', null);
  else if (filter === 'guest') query = query.is('user_id', null);

  // Bỏ ký tự phá vỡ cú pháp bộ lọc `or()` của PostgREST (dấu phẩy/ngoặc)
  // khỏi từ khóa người dùng gõ để truy vấn không lỗi 400.
  const term = String(search || '').trim().replace(/[,()]/g, ' ').trim();
  if (term) {
    const q = `%${term}%`;
    query = query.or(`display_name.ilike.${q},page_path.ilike.${q},page_title.ilike.${q},referrer.ilike.${q}`);
  }
  const { data, error } = await query;
  return { logs: data ?? [], error };
}

// Đếm nhanh (chỉ admin): lượt xem hôm nay + số phiên + tỷ lệ thiết bị.
export async function fetchVisitStats() {
  const { data, error } = await supabase.rpc('get_visit_stats');
  const stats = Array.isArray(data) ? (data[0] ?? null) : (data ?? null);
  return { stats, error };
}

// Dọn log cũ (chỉ admin — RLS chặn delete). days = số ngày tuổi tối đa giữ lại.
export async function deleteOldVisitLogs(days = 7) {
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await supabase
    .from('visit_logs')
    .delete()
    .lt('created_at', cutoff)
    .select('id');
  return { deleted: data ?? [], error };
}

// Xóa TẤT CẢ log truy cập (chỉ admin — RLS chặn delete). Hành động hủy có xác nhận ở UI.
// PostgREST/Supabase từ chối DELETE không có WHERE ("DELETE requires a WHERE clause"):
// thêm điều kiện luôn đúng `.not('id', 'is', null)` để vẫn xóa toàn bộ bản ghi.
export async function deleteAllVisitLogs() {
  const { data, error } = await supabase
    .from('visit_logs')
    .delete()
    .not('id', 'is', null)
    .select('id');
  return { deleted: data ?? [], error };
}

// ============================================================
// THIẾT LẬP THOẠI THÔNG BÁO TOÀN TRANG (site_settings)
// ============================================================

// Đọc cấu hình thanh thông báo (ai cũng đọc được — RLS select public).
export async function fetchSiteBanner() {
  try {
    const { data, error } = await withTimeout(
      supabase.from('site_settings').select('value').eq('key', 'global_banner').maybeSingle(),
      'Tải thông báo toàn trang',
    );
    const config = data?.value ?? null;
    return { banner: config, error };
  } catch (e) {
    return { banner: null, error: e };
  }
}

// Lưu cấu hình thanh thông báo (chỉ admin — RLS chặn write).
// color: 'amber' (Vàng hổ phách) | 'red' (Đỏ khẩn cấp) | 'blue' (Xanh thông báo)
export async function upsertSiteBanner({ enabled = false, content = '', color = 'amber' } = {}) {
  const value = {
    enabled: enabled === true,
    content: String(content ?? '').trim(),
    color: ['amber', 'red', 'blue'].includes(color) ? color : 'amber',
  };
  const { data, error } = await supabase
    .from('site_settings')
    .upsert({ key: 'global_banner', value, updated_at: new Date().toISOString() }, { onConflict: 'key' })
    .select('key, value, updated_at')
    .maybeSingle();
  return { banner: value, saved: data, error };
}

// ============================================================
// QUẢN LÝ TOÀN BỘ TRUYỆN (chỉ admin)
// ============================================================

// Toàn bộ truyện mọi tác giả: kèm bút danh + số chương + lượt xem + trạng thái.
export async function fetchAllStoriesForAdmin() {
  const { data: stories, error } = await supabase
    .from('stories')
    .select('id, title, author_id, author_name, genre, progress_status, views, status, description, cover_url')
    .order('created_at', { ascending: false });
  if (error || !stories?.length) return { stories: [], error };

  // Đếm chương theo từng truyện (1 query, đếm trong JS)
  const ids = stories.map((s) => s.id);
  const { data: chapters } = await supabase
    .from('chapters')
    .select('story_id')
    .in('story_id', ids);
  const counts = new Map();
  for (const c of chapters ?? []) counts.set(c.story_id, (counts.get(c.story_id) || 0) + 1);

  const list = stories.map((s) => ({ ...s, chapter_count: counts.get(s.id) || 0 }));
  return { stories: list, error: null };
}

// ============================================================
// KHÓA / MỞ KHÓA TÀI KHOẢN (profiles.is_banned)
// ============================================================

export async function banUser(userId) {
  const { data, error } = await supabase
    .from('profiles')
    .update({ is_banned: true })
    .eq('id', userId)
    .select('id, email, is_banned')
    .maybeSingle();
  return { profile: data, error };
}

export async function unbanUser(userId) {
  const { data, error } = await supabase
    .from('profiles')
    .update({ is_banned: false })
    .eq('id', userId)
    .select('id, email, is_banned')
    .maybeSingle();
  return { profile: data, error };
}

// Thông tin tài khoản đang đăng nhập (dùng để kiểm tra is_banned ở trang truyện).
export async function fetchBanStatus(userId) {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, is_banned')
    .eq('id', userId)
    .maybeSingle();
  return { banned: data?.is_banned === true, profile: data, error };
}

// ============================================================
// CHƯƠNG THÔNG BÁO (notifications) — Chuông header
// ============================================================

// Danh sách user_id đang Theo dõi một truyện từ bảng public.follows.
// Dùng khi tác giả đăng chương mới để gửi thông báo "Chương mới".
// Lỗi bảng chưa có / mạng -> trả mảng rỗng, không làm hỏng thao tác chính.
export async function fetchStoryFollowerIds(storyId) {
  if (!storyId) return { userIds: [], error: null };
  try {
    const { data, error } = await withTimeout(
      supabase.from('follows').select('user_id').eq('story_id', storyId),
      'Tải danh sách theo dõi',
    );
    if (error) {
      console.warn('[notifications] Không tải được danh sách theo dõi:', error.message);
      return { userIds: [], error };
    }
    const userIds = [...new Set((data ?? []).map((r) => r.user_id).filter(Boolean))];
    return { userIds, error: null };
  } catch (e) {
    console.warn('[notifications] Lỗi tải danh sách theo dõi:', e);
    return { userIds: [], error: e };
  }
}

// Ghi 1 thông báo vào public.notifications (fire-and-forget, an toàn tuyệt đối:
// lỗi chỉ console.warn, không ảnh hưởng hành động chính của người dùng).
// KHÔNG dùng .select('id') sau insert: RETURNING chịu chi phối bởi RLS SELECT
// (chính chủ/admin), dễ vô hiệu hóa thông báo gửi CHO NGƯỜI KHÁC.
// Chỉ insert thuần — policy notifications_insert_public cho phép mọi phiên ghi.
export async function createNotification({ user_id, story_id = null, chapter_id = null, type = 'comment', title, message }) {
  if (!user_id) return { error: null };
  const basePayload = { user_id, story_id, type, title, message };
  const payload = chapter_id ? { ...basePayload, chapter_id } : basePayload;
  const insert = (body) => supabase.from('notifications').insert(body);
  try {
    let { error } = await insert(payload);
    // DB chưa chạy SQL thêm notifications.chapter_id (#81): gửi lại không
    // kèm chapter_id để Chuông vẫn hoạt động (mở trang truyện thay vì
    // thẳng chương) — không chặn hành động thả tim/bình luận chính.
    if (error && chapter_id && /chapter_id|column|schema cache|could not find/i.test(error.message || '')) {
      console.warn('[notifications] DB chưa có notifications.chapter_id, gửi thông báo không kèm chương:', error.message);
      ({ error } = await insert(basePayload));
    }
    if (error) console.warn('[notifications] Ghi thông báo thất bại:', error.message || error);
    return { error: error || null };
  } catch (e) {
    console.warn('[notifications] Ghi thông báo lỗi:', e);
    return { error: e };
  }
}

// Giữ tương thích tên cũ cho các module đã gọi insertNotification.
export const insertNotification = createNotification;

// Lấy danh sách user_id có role='admin' (qua RPC security definer để không phải
// mở RLS SELECT của bảng profiles). Fallback sang profiles nếu RPC chưa chạy SQL.
export async function fetchAdminUserIds() {
  try {
    try {
      const { data, error } = await withTimeout(supabase.rpc('get_admin_user_ids'), 'Tải danh sách Admin');
      if (!error && Array.isArray(data)) {
        return { userIds: [...new Set(data.map((r) => (typeof r === 'string' ? r : r?.id)).filter(Boolean))], error: null };
      }
    } catch { /* RPC chưa tạo trên DB -> thử fallback profiles bên dưới */ }
    const { data: rows, error: pError } = await withTimeout(
      supabase.from('profiles').select('id').eq('role', 'admin'),
      'Tải danh sách Admin',
    );
    if (pError) {
      console.warn('[notifications] Không lấy được danh sách Admin:', pError.message);
      return { userIds: [], error: pError };
    }
    return { userIds: [...new Set((rows ?? []).map((r) => r.id).filter(Boolean))], error: null };
  } catch (e) {
    console.warn('[notifications] Lỗi tải danh sách Admin:', e);
    return { userIds: [], error: e };
  }
}

// Gửi cùng 1 thông báo tới mọi tài khoản Admin (loại trừ người gây ra sự kiện).
export async function notifyAdminUsers({ title, message, story_id = null, excludeUserId = null }) {
  try {
    const { userIds, error } = await fetchAdminUserIds();
    if (error) return { error };
    const targets = userIds.filter((uid) => uid && uid !== excludeUserId);
    if (!targets.length) return { error: null };
    const results = await Promise.allSettled(targets.map((uid) =>
      createNotification({ user_id: uid, story_id, type: 'comment', title, message })));
    const failed = results.filter((r) => r.status === 'rejected' || r.value?.error);
    if (failed.length) {
      console.warn('[notifications] Một số thông báo Admin ghi thất bại:', failed.length);
    }
    return { error: null };
  } catch (e) {
    console.warn('[notifications] Lỗi gửi thông báo tới Admin:', e);
    return { error: e };
  }
}

// Báo Chuông tác giả khi có thả tim/bình luận theo chương (#81).
// Bỏ qua khi tác giả tự tương tác với chương của mình; gửi kèm chapter_id
// để layout.js mở thẳng read.html?id={story_id}&chapter={chapter_id}.
// type='comment' để tương thích CHECK constraint hiện có của notifications.
export async function notifyStoryAuthorAboutChapter({
  authorId, storyId, chapterId = null, actorId, actorName = '',
  kind = 'comment', chapterNumber = null, chapterTitle = '',
  storyTitle = '', content = '',
}) {
  if (!authorId || !actorId || actorId === authorId) return { error: null };
  const actor = String(actorName || '').trim() || 'Một độc giả';
  const titleText = String(chapterTitle || '').trim();
  const chapterLabel = chapterNumber
    ? `Chương ${chapterNumber}${titleText ? ` · ${titleText}` : ''}`
    : 'chương này';
  const storyLabel = String(storyTitle || '').trim() || 'truyện của bạn';
  const isLike = kind === 'like';
  const snippet = String(content || '').trim();
  if (!isLike && !snippet) return { error: null };
  const short = snippet.length > 100 ? `${snippet.slice(0, 100)}…` : snippet;
  const title = isLike
    ? 'Có lượt thả tim chương mới'
    : `Có bình luận mới ở ${chapterLabel}`;
  const message = isLike
    ? `${actor} đã thả tim ${chapterLabel} trong "${storyLabel}".`
    : `${actor} vừa bình luận ${chapterLabel} trong "${storyLabel}": "${short}"`;
  return createNotification({
    user_id: authorId,
    story_id: storyId,
    chapter_id: chapterId,
    type: 'comment',
    title,
    message,
  });
}

// Phát thông báo hệ thống (type='system') tới TOÀN BỘ thành viên — chỉ Admin dùng
// (gắn với nút "Lưu thông báo" của Thanh thông báo toàn trang).
// Ưu tiên RPC broadcast_notification (security definer, trả số dòng đã gửi,
// tự loại trừ chính Admin đang gửi); nếu RPC chưa tạo trên DB thì fallback:
// lấy toàn bộ profiles rồi insert hàng loạt vào public.notifications.
// Trả { count, error, via } để Admin hiển thị "đã gửi tới X thành viên".
export async function broadcastNotification({ title, message }) {
  try {
    const { data, error } = await withTimeout(
      supabase.rpc('broadcast_notification', {
        p_title: title,
        p_message: message,
        p_exclude_self: true,
      }),
      'Gửi thông báo toàn hệ thống',
    );
    if (!error) {
      const count = typeof data === 'number' ? data : (Array.isArray(data) ? data.length : null);
      return { count, error: null, via: 'rpc' };
    }
    console.warn('[notifications] RPC broadcast_notification chưa khả dụng, fallback insert hàng loạt:', error.message);

    const { data: rows, error: pError } = await withTimeout(
      supabase.from('profiles').select('id'),
      'Tải danh sách thành viên',
    );
    if (pError) {
      console.warn('[notifications] Không tải được danh sách thành viên để phát thông báo:', pError.message);
      return { count: 0, error: pError, via: 'fallback' };
    }
    let targets = [...new Set((rows ?? []).map((r) => r.id).filter(Boolean))];
    try {
      const { data: authData } = await supabase.auth.getUser();
      if (authData?.user?.id) targets = targets.filter((uid) => uid !== authData.user.id);
    } catch { /* không lấy được phiên hiện tại -> giữ nguyên danh sách */ }

    let count = 0;
    const CHUNK = 500;
    for (let i = 0; i < targets.length; i += CHUNK) {
      const chunk = targets.slice(i, i + CHUNK).map((uid) => ({
        user_id: uid,
        story_id: null,
        type: 'system',
        title,
        message,
      }));
      const { error: insError } = await supabase.from('notifications').insert(chunk);
      if (insError) {
        console.warn('[notifications] Phát thông báo hàng loạt thất bại:', insError.message);
        return { count, error: insError, via: 'fallback' };
      }
      count += chunk.length;
    }
    return { count, error: null, via: 'fallback' };
  } catch (e) {
    console.warn('[notifications] Lỗi phát thông báo toàn hệ thống:', e);
    return { count: 0, error: e, via: 'fallback' };
  }
}

// Tự dọn thông báo quá 48 giờ của user (#75): xóa ngầm trên Supabase,
// throttle tối đa 1 lần/10 phút trong phiên để polling Chuông không bắn
// lệnh xóa liên tục. Fire-and-forget — lỗi chỉ console.warn.
let lastNotificationsPurgeAt = 0;
function purgeStaleNotifications(userId) {
  const now = Date.now();
  if (now - lastNotificationsPurgeAt < 10 * 60 * 1000) return;
  lastNotificationsPurgeAt = now;
  const cutoffIso = new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString();
  supabase.from('notifications').delete()
    .eq('user_id', userId).lt('created_at', cutoffIso)
    .then(({ error }) => {
      if (error) console.warn('[notifications] Dọn thông báo quá 48 giờ lỗi:', error);
    })
    .catch((e) => console.warn('[notifications] Dọn thông báo quá 48 giờ lỗi:', e));
}

// Danh sách thông báo của user (mới nhất lên đầu). RLS chặn người khác.
// Tự lọc bỏ thông báo cũ hơn 48 giờ khỏi danh sách trả về + xóa ngầm
// các bản ghi quá hạn đó (#75). Ngày giờ không hợp lệ -> giữ lại (chưa rõ tuổi).
export async function fetchNotifications(userId, { limit = 20 } = {}) {
  const pageLimit = Math.min(Math.max(limit, 1), 50);
  // #81: thêm chapter_id để Chuông mở thẳng chương; DB cũ chưa có cột này
  // thì thử lại bản legacy — hộp Chuông không bao giờ vỡ vì thiếu cột.
  let result = await supabase
    .from('notifications')
    .select('id, user_id, story_id, chapter_id, type, title, message, is_read, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(pageLimit);
  if (result.error) {
    console.warn('[notifications] Tải thông báo kèm chapter_id lỗi, thử lại bản cũ:', result.error.message || result.error);
    result = await supabase
      .from('notifications')
      .select('id, user_id, story_id, type, title, message, is_read, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(pageLimit);
  }
  const { data, error } = result;
  if (error) return { notifications: data ?? [], error };
  purgeStaleNotifications(userId);
  const cutoff = Date.now() - 2 * 24 * 60 * 60 * 1000;
  const fresh = (data ?? []).filter((n) => {
    const t = Date.parse(n.created_at || '');
    return Number.isNaN(t) || t >= cutoff;
  });
  return { notifications: fresh, error: null };
}

// Xóa 1 thông báo của chính user (nút thùng rác trên thẻ thông báo, #75)
export async function deleteNotification(id, userId) {
  const { error } = await supabase.from('notifications').delete()
    .eq('id', id).eq('user_id', userId);
  return { error };
}

// Xóa toàn bộ thông báo của user (nút "Xóa tất cả" trong hộp Chuông, #75)
export async function deleteAllNotifications(userId) {
  const { error } = await supabase.from('notifications').delete()
    .eq('user_id', userId);
  return { error };
}

// Đánh dấu 1 thông báo đã đọc (RLS: chỉ chính chủ)
export async function markNotificationRead(id) {
  const { data, error } = await supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('id', id)
    .select('id, is_read')
    .maybeSingle();
  return { notification: data, error };
}

// Đánh dấu tất cả thông báo của user đã đọc
export async function markAllNotificationsRead(userId) {
  const { data, error } = await supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('user_id', userId)
    .eq('is_read', false)
    .select('id, is_read');
  return { updated: data ?? [], error };
}

// ============================================================
// SỰ KIỆN TÙY CHỈNH (site_settings key='active_event')
// ============================================================

// Đọc cấu hình sự kiện (ai cũng đọc được — RLS select public).
export async function fetchActiveEvent() {
  try {
    const { data, error } = await withTimeout(
      supabase.from('site_settings').select('value').eq('key', 'active_event').maybeSingle(),
      'Tải sự kiện',
    );
    return { event: data?.value ?? null, error };
  } catch (e) {
    return { event: null, error: e };
  }
}

// Lưu cấu hình sự kiện (chỉ admin — RLS chặn write).
export async function upsertActiveEvent({ enabled = false, name = '', description = '', prize = '', end_date = '', tag = '' } = {}) {
  const value = {
    enabled: enabled === true,
    name: String(name ?? '').trim(),
    description: String(description ?? '').trim(),
    prize: String(prize ?? '').trim(),
    end_date: String(end_date ?? '').trim(),
    tag: String(tag ?? '').trim(),
  };
  const { data, error } = await supabase
    .from('site_settings')
    .upsert({ key: 'active_event', value, updated_at: new Date().toISOString() }, { onConflict: 'key' })
    .select('key, value, updated_at')
    .maybeSingle();
  return { event: value, saved: data, error };
}

// ============================================================
// HỘP THƯ "NHẮN WITH ADMIN" (public.admin_messages — quyết định #63)
// RLS: thành viên gửi/đọc tin của chính mình; admin đọc/trả lời/xóa tất cả.
// ============================================================

export async function createAdminMessage({ sender_id, sender_name, subject, content }) {
  const { data, error } = await supabase
    .from('admin_messages')
    .insert({
      sender_id,
      sender_name: normalizeUnicode(sender_name).trim(),
      subject: normalizeUnicode(subject).trim(),
      content: normalizeUnicode(content).trim(),
    })
    .select()
    .maybeSingle();
  return { message: data, error };
}

// Lịch sử tin nhắn của chính thành viên (mới nhất lên đầu)
export async function fetchMyAdminMessages(senderId) {
  try {
    const { data, error } = await withTimeout(
      supabase.from('admin_messages')
        .select('id, sender_id, sender_name, subject, content, admin_reply, status, created_at')
        .eq('sender_id', senderId)
        .order('created_at', { ascending: false })
        .limit(50),
      'Tải hộp thư hỗ trợ',
    );
    return { messages: data ?? [], error };
  } catch (e) {
    return { messages: [], error: e };
  }
}

// Toàn bộ tin nhắn (chỉ admin — RLS chặn người khác)
export async function fetchAllAdminMessages() {
  try {
    const { data, error } = await withTimeout(
      supabase.from('admin_messages')
        .select('id, sender_id, sender_name, subject, content, admin_reply, status, created_at')
        .order('created_at', { ascending: false })
        .limit(100),
      'Tải hộp thư tác giả',
    );
    return { messages: data ?? [], error };
  } catch (e) {
    return { messages: [], error: e };
  }
}

// Admin trả lời tin nhắn -> lưu admin_reply + đổi status = 'replied'
export async function replyAdminMessage(id, admin_reply) {
  const { data, error } = await supabase
    .from('admin_messages')
    .update({ admin_reply: normalizeUnicode(admin_reply).trim(), status: 'replied' })
    .eq('id', id)
    .select()
    .maybeSingle();
  return { message: data, error };
}

export async function deleteAdminMessage(id) {
  const { error } = await supabase.from('admin_messages').delete().eq('id', id);
  return { error };
}
