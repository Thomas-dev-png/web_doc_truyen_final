// ============================================================
// assets/js/api.js
// Tầng dữ liệu: mọi truy vấn Supabase (bảng profiles/stories/chapters)
// đều nằm ở đây, các trang chỉ gọi hàm — không tự viết query.
//
// Quy ước: mỗi hàm trả về { ...data, error } (error = null nếu thành công).
// Bảo mật do RLS đảm nhiệm; frontend chỉ gọi publishable key.
// ============================================================

import { supabase } from './config.js';

// ============================================================
// TRUYỆN — danh sách trang chủ (chỉ 'published')
// Kèm số chương mỗi truyện qua embed `chapters(count)`. Nếu quan hệ
// chapters.story_id -> stories.id chưa có (chưa chạy SQL mục 2.2 của
// quytrinh.md) thì tự thử lại không đếm — danh sách vẫn hoạt động,
// chỉ ẩn huy hiệu số chương.
// ============================================================
const STORY_COLS = 'id, title, description, cover_url, author_id, status';

export async function fetchStories({ search = '', page = 1, pageSize = 12 } = {}) {
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const buildQuery = (cols) => {
    let query = supabase.from('stories').select(cols, { count: 'exact' }).eq('status', 'published');

    const keyword = search.trim();
    if (keyword) {
      // Escape ký tự đặc biệt của LIKE (%, _, \) để tìm kiếm đúng nghĩa đen.
      const escaped = keyword.replace(/[\\%_]/g, (c) => `\\${c}`);
      query = query.ilike('title', `%${escaped}%`);
    }

    return query.order('title', { ascending: true }).range(from, to);
  };

  let { data, error, count } = await buildQuery(`${STORY_COLS}, chapters(count)`);
  if (error) {
    ({ data, error, count } = await buildQuery(STORY_COLS));
  }

  return { stories: data ?? [], count: count ?? 0, error };
}

// ============================================================
// TRUYỆN — chi tiết & CRUD (admin + tác giả)
// ============================================================
export async function fetchStoryById(id) {
  const { data, error } = await supabase
    .from('stories')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  return { story: data, error };
}

// Danh sách cho trang quản trị. RLS: admin thấy tất cả, tác giả chỉ thấy truyện của mình.
export async function fetchStoriesForAdmin() {
  const { data, error } = await supabase
    .from('stories')
    .select('id, title, description, cover_url, author_id, status')
    .order('title', { ascending: true });
  return { stories: data ?? [], error };
}

export async function createStory({ title, description, cover_url, status = 'published' }) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { story: null, error: new Error('Chưa đăng nhập.') };

  const { data, error } = await supabase
    .from('stories')
    .insert({
      title: title.trim(),
      description: (description || '').trim(),
      cover_url: (cover_url || '').trim(),
      status,
      author_id: user.id, // RLS insert yêu cầu author_id = auth.uid()
    })
    .select()
    .maybeSingle();
  return { story: data, error };
}

export async function updateStory(id, fields) {
  const payload = {};
  if ('title' in fields) payload.title = fields.title.trim();
  if ('description' in fields) payload.description = (fields.description || '').trim();
  if ('cover_url' in fields) payload.cover_url = (fields.cover_url || '').trim();
  if ('status' in fields) payload.status = fields.status;

  const { data, error } = await supabase
    .from('stories')
    .update(payload)
    .eq('id', id)
    .select()
    .maybeSingle();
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
  const { data, error } = await supabase
    .from('chapters')
    .select('id, chapter_number, title')
    .eq('story_id', storyId)
    .order('chapter_number', { ascending: true });
  return { chapters: data ?? [], error };
}

export async function fetchChapterById(chapterId) {
  const { data, error } = await supabase
    .from('chapters')
    .select('*')
    .eq('id', chapterId)
    .maybeSingle();
  return { chapter: data, error };
}

export async function createChapter({ story_id, chapter_number, title, content }) {
  const { data, error } = await supabase
    .from('chapters')
    .insert({
      story_id,
      chapter_number: Number(chapter_number),
      title: (title || '').trim(),
      content,
    })
    .select()
    .maybeSingle();
  return { chapter: data, error };
}

export async function updateChapter(id, fields) {
  const payload = {};
  if ('chapter_number' in fields) payload.chapter_number = Number(fields.chapter_number);
  if ('title' in fields) payload.title = (fields.title || '').trim();
  if ('content' in fields) payload.content = fields.content;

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
// PROFILE — hồ sơ, yêu cầu tác giả, duyệt tác giả (admin)
// ============================================================
export async function fetchMyProfile(userId) {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle();
  return { profile: data, error };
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
  const { data, error } = await supabase
    .from('profiles')
    .select('id, email, role, is_approved, requested_author')
    .eq('requested_author', true)
    .eq('is_approved', false)
    .order('email', { ascending: true });
  return { requests: data ?? [], error };
}

// Duyệt tác giả: role='author', is_approved=true (chỉ admin — RLS + trigger chặn).
export async function approveAuthor(userId) {
  const { data, error } = await supabase
    .from('profiles')
    .update({ role: 'author', is_approved: true })
    .eq('id', userId)
    .select()
    .maybeSingle();
  return { profile: data, error };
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
