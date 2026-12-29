// ============================================================
// assets/js/admin.js  —  logic trang quản lý (admin.html)
// Dùng chung cho:
//   - Admin:   Tab "Duyệt tác giả" + Tab "Quản lý truyện/chương"
//   - Tác giả (đã duyệt): chỉ Tab "Quản lý truyện/chương" (của mình)
// Quyền thật do RLS đảm nhiệm; phần này chỉ ẩn/hiện giao diện.
// ============================================================

import { getCurrentUser } from './auth.js';
import { mountHeader, mountFooter } from './layout.js';
import {
  fetchMyProfile,
  fetchAuthorRequests, approveAuthor,
  fetchStoriesForAdmin, createStory, updateStory, deleteStory,
  fetchChapterList, fetchChapterById, createChapter, updateChapter, deleteChapter,
} from './api.js';
import { escapeHtml } from './utils.js';

const els = {
  loading: document.getElementById('admin-loading'),
  forbidden: document.getElementById('admin-forbidden'),
  app: document.getElementById('admin-app'),

  tabAuthors: document.getElementById('tab-authors'),
  tabStories: document.getElementById('tab-stories'),
  panelAuthors: document.getElementById('panel-authors'),
  panelStories: document.getElementById('panel-stories'),
  authorRequests: document.getElementById('author-requests'),
  authorCount: document.getElementById('author-count'),

  storyView: document.getElementById('story-view'),
  chapterView: document.getElementById('chapter-view'),
  storyList: document.getElementById('story-list'),
  chapterList: document.getElementById('chapter-list'),
  chapterStoryTitle: document.getElementById('chapter-story-title'),
  btnAddStory: document.getElementById('btn-add-story'),
  btnAddChapter: document.getElementById('btn-add-chapter'),
  chapterBack: document.getElementById('chapter-back'),

  storyModal: document.getElementById('story-modal'),
  storyModalTitle: document.getElementById('story-modal-title'),
  storyForm: document.getElementById('story-form'),
  storyId: document.getElementById('story-id'),
  storyTitle: document.getElementById('story-title'),
  storyDescription: document.getElementById('story-description'),
  storyCover: document.getElementById('story-cover'),
  storyStatus: document.getElementById('story-status'),
  storyFormError: document.getElementById('story-form-error'),
  storyCancel: document.getElementById('story-cancel'),

  chapterModal: document.getElementById('chapter-modal'),
  chapterModalTitle: document.getElementById('chapter-modal-title'),
  chapterForm: document.getElementById('chapter-form'),
  chapterId: document.getElementById('chapter-id'),
  chapterStoryId: document.getElementById('chapter-story-id'),
  chapterNumber: document.getElementById('chapter-number'),
  chapterTitle: document.getElementById('chapter-title'),
  chapterContent: document.getElementById('chapter-content'),
  chapterFormError: document.getElementById('chapter-form-error'),
  chapterCancel: document.getElementById('chapter-cancel'),

  confirmModal: document.getElementById('confirm-modal'),
  confirmMessage: document.getElementById('confirm-message'),
};

const state = {
  isAdmin: false,
  stories: [],
  currentStory: null,
  chapters: [],
};

// ------------------------- Tiện ích -------------------------

function openModal(id) {
  const m = document.getElementById(id);
  m.classList.remove('hidden');
  m.classList.add('flex');
}

function closeModal(id) {
  const m = document.getElementById(id);
  m.classList.add('hidden');
  m.classList.remove('flex');
}

function showFormError(el, message) {
  el.textContent = message;
  el.classList.remove('hidden');
}

function toast(message, type = 'info') {
  const el = document.createElement('div');
  el.className = `fixed bottom-4 right-4 z-[60] max-w-xs rounded-lg px-4 py-2 text-sm text-white shadow-lg ${
    type === 'error' ? 'bg-red-600' : 'bg-stone-800'
  }`;
  el.textContent = message;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

// Xác nhận xóa (dùng Promise cho gọn)
function confirmAction(message) {
  return new Promise((resolve) => {
    els.confirmMessage.textContent = message;
    openModal('confirm-modal');

    const ok = document.getElementById('confirm-ok');
    const cancel = document.getElementById('confirm-cancel');
    const done = (result) => {
      ok.onclick = null;
      cancel.onclick = null;
      closeModal('confirm-modal');
      resolve(result);
    };
    ok.onclick = () => done(true);
    cancel.onclick = () => done(false);
  });
}

// ------------------------- Tab -------------------------

function setTab(name) {
  const active = 'border-amber-600 text-amber-700';
  const inactive = 'border-transparent text-stone-500 hover:text-stone-800';
  els.tabAuthors.className = `border-b-2 px-4 py-2 text-sm font-medium ${name === 'authors' ? active : inactive}`;
  els.tabStories.className = `border-b-2 px-4 py-2 text-sm font-medium ${name === 'stories' ? active : inactive}`;
  els.panelAuthors.classList.toggle('hidden', name !== 'authors');
  els.panelStories.classList.toggle('hidden', name === 'authors');
}

els.tabAuthors.addEventListener('click', () => setTab('authors'));
els.tabStories.addEventListener('click', () => setTab('stories'));

// ------------------------- Duyệt tác giả -------------------------

async function loadAuthorRequests() {
  const { requests, error } = await fetchAuthorRequests();
  if (error) {
    els.authorRequests.innerHTML = `<p class="text-red-600">Lỗi: ${escapeHtml(error.message)}</p>`;
    return;
  }
  els.authorCount.textContent = requests.length ? String(requests.length) : '';

  if (!requests.length) {
    els.authorRequests.innerHTML = '<p class="text-stone-500">Không có yêu cầu làm tác giả nào.</p>';
    return;
  }

  els.authorRequests.innerHTML = `
    <ul class="divide-y divide-stone-200 overflow-hidden rounded-xl border border-stone-200 bg-white">
      ${requests.map((r) => `
        <li class="flex items-center justify-between gap-3 px-4 py-3">
          <div class="min-w-0">
            <p class="truncate font-medium">${escapeHtml(r.email)}</p>
            <p class="text-xs text-stone-400">Đã gửi yêu cầu</p>
          </div>
          <button type="button" data-approve="${r.id}"
                  class="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700">
            Duyệt
          </button>
        </li>`).join('')}
    </ul>`;
}

els.authorRequests.addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-approve]');
  if (!btn) return;
  btn.disabled = true;
  const { error } = await approveAuthor(btn.dataset.approve);
  if (error) {
    toast(`Lỗi duyệt: ${error.message}`, 'error');
    btn.disabled = false;
    return;
  }
  toast('Đã duyệt tác giả.');
  await loadAuthorRequests();
});

// ------------------------- Truyện -------------------------

async function loadStories() {
  const { stories, error } = await fetchStoriesForAdmin();
  if (error) {
    els.storyList.innerHTML = `<p class="text-red-600">Lỗi: ${escapeHtml(error.message)}</p>`;
    return;
  }
  state.stories = stories;
  renderStories();
}

function renderStories() {
  if (!state.stories.length) {
    els.storyList.innerHTML = '<p class="text-stone-500">Chưa có truyện nào. Bấm "Thêm truyện" để tạo.</p>';
    return;
  }
  els.storyList.innerHTML = `
    <ul class="divide-y divide-stone-200 overflow-hidden rounded-xl border border-stone-200 bg-white">
      ${state.stories.map((s) => {
        const badge = s.status === 'published'
          ? '<span class="rounded bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-700">Công bố</span>'
          : '<span class="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">Ẩn</span>';
        return `
        <li class="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div class="min-w-0 flex-1">
            <p class="font-medium">${escapeHtml(s.title)} ${badge}</p>
          </div>
          <div class="flex gap-2">
            <button type="button" data-chapters="${s.id}"
                    class="rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-medium hover:bg-stone-100">Chương</button>
            <button type="button" data-edit-story="${s.id}"
                    class="rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-medium hover:bg-stone-100">Sửa</button>
            <button type="button" data-delete-story="${s.id}"
                    class="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50">Xóa</button>
          </div>
        </li>`;
      }).join('')}
    </ul>`;
}

function openStoryModal(story) {
  els.storyModalTitle.textContent = story ? 'Sửa truyện' : 'Thêm truyện';
  els.storyId.value = story?.id || '';
  els.storyTitle.value = story?.title || '';
  els.storyDescription.value = story?.description || '';
  els.storyCover.value = story?.cover_url || '';
  els.storyStatus.value = story?.status || 'published';
  els.storyFormError.classList.add('hidden');
  openModal('story-modal');
}

els.btnAddStory.addEventListener('click', () => openStoryModal(null));

els.storyForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = els.storyId.value;
  const fields = {
    title: els.storyTitle.value,
    description: els.storyDescription.value,
    cover_url: els.storyCover.value,
    status: els.storyStatus.value,
  };
  if (!fields.title.trim()) {
    showFormError(els.storyFormError, 'Vui lòng nhập tiêu đề.');
    return;
  }

  const { error } = id ? await updateStory(id, fields) : await createStory(fields);
  if (error) {
    showFormError(els.storyFormError, error.message);
    return;
  }
  closeModal('story-modal');
  toast(id ? 'Đã cập nhật truyện.' : 'Đã thêm truyện.');
  await loadStories();
});

els.storyCancel.addEventListener('click', () => closeModal('story-modal'));

els.storyList.addEventListener('click', async (e) => {
  const chaptersBtn = e.target.closest('button[data-chapters]');
  const editBtn = e.target.closest('button[data-edit-story]');
  const deleteBtn = e.target.closest('button[data-delete-story]');

  if (chaptersBtn) {
    const story = state.stories.find((s) => s.id === chaptersBtn.dataset.chapters);
    if (story) await openChapters(story);
    return;
  }
  if (editBtn) {
    const story = state.stories.find((s) => s.id === editBtn.dataset.editStory);
    if (story) openStoryModal(story);
    return;
  }
  if (deleteBtn) {
    const story = state.stories.find((s) => s.id === deleteBtn.dataset.deleteStory);
    if (!story) return;
    const ok = await confirmAction(`Xóa truyện "${story.title}"? Thao tác không hoàn tác được.`);
    if (!ok) return;
    const { error } = await deleteStory(story.id);
    if (error) { toast(`Lỗi xóa: ${error.message}`, 'error'); return; }
    toast('Đã xóa truyện.');
    await loadStories();
  }
});

// ------------------------- Chương -------------------------

async function openChapters(story) {
  state.currentStory = story;
  els.chapterStoryTitle.textContent = story.title;
  els.storyView.classList.add('hidden');
  els.chapterView.classList.remove('hidden');
  await loadChapters();
}

async function loadChapters() {
  const { chapters, error } = await fetchChapterList(state.currentStory.id);
  if (error) {
    els.chapterList.innerHTML = `<p class="text-red-600">Lỗi: ${escapeHtml(error.message)}</p>`;
    return;
  }
  state.chapters = chapters;
  renderChapters();
}

function renderChapters() {
  if (!state.chapters.length) {
    els.chapterList.innerHTML = '<p class="text-stone-500">Chưa có chương nào.</p>';
    return;
  }
  els.chapterList.innerHTML = `
    <ul class="divide-y divide-stone-200 overflow-hidden rounded-xl border border-stone-200 bg-white">
      ${state.chapters.map((c) => {
        const label = c.title?.trim() || `Chương ${c.chapter_number}`;
        return `
        <li class="flex items-center justify-between gap-3 px-4 py-3">
          <p class="min-w-0 truncate text-sm">
            <span class="mr-2 font-medium text-stone-400">${c.chapter_number}.</span>${escapeHtml(label)}
          </p>
          <div class="flex gap-2">
            <button type="button" data-edit-chapter="${c.id}"
                    class="rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-medium hover:bg-stone-100">Sửa</button>
            <button type="button" data-delete-chapter="${c.id}"
                    class="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50">Xóa</button>
          </div>
        </li>`;
      }).join('')}
    </ul>`;
}

async function openChapterModal(chapterId) {
  let chapter = null;
  if (chapterId) {
    const { chapter: found, error } = await fetchChapterById(chapterId);
    if (error || !found) {
      toast('Không tìm thấy chương.', 'error');
      return;
    }
    chapter = found;
  }

  const nextNumber = state.chapters.length
    ? Math.max(...state.chapters.map((c) => c.chapter_number)) + 1
    : 1;

  els.chapterModalTitle.textContent = chapter ? 'Sửa chương' : 'Thêm chương';
  els.chapterId.value = chapter?.id || '';
  els.chapterStoryId.value = state.currentStory.id;
  els.chapterNumber.value = chapter?.chapter_number ?? nextNumber;
  els.chapterTitle.value = chapter?.title || '';
  els.chapterContent.value = chapter?.content || '';
  els.chapterFormError.classList.add('hidden');
  openModal('chapter-modal');
}

els.btnAddChapter.addEventListener('click', () => openChapterModal(null));

els.chapterBack.addEventListener('click', () => {
  els.chapterView.classList.add('hidden');
  els.storyView.classList.remove('hidden');
  state.currentStory = null;
  state.chapters = [];
});

els.chapterForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = els.chapterId.value;
  const fields = {
    chapter_number: els.chapterNumber.value,
    title: els.chapterTitle.value,
    content: els.chapterContent.value,
  };
  if (!fields.content.trim()) {
    showFormError(els.chapterFormError, 'Nội dung chương không được để trống.');
    return;
  }

  const { error } = id
    ? await updateChapter(id, fields)
    : await createChapter({ ...fields, story_id: els.chapterStoryId.value });

  if (error) {
    showFormError(els.chapterFormError, error.message);
    return;
  }
  closeModal('chapter-modal');
  toast(id ? 'Đã cập nhật chương.' : 'Đã thêm chương.');
  await loadChapters();
});

els.chapterCancel.addEventListener('click', () => closeModal('chapter-modal'));

els.chapterList.addEventListener('click', async (e) => {
  const editBtn = e.target.closest('button[data-edit-chapter]');
  const deleteBtn = e.target.closest('button[data-delete-chapter]');

  if (editBtn) {
    await openChapterModal(editBtn.dataset.editChapter);
    return;
  }
  if (deleteBtn) {
    const chapter = state.chapters.find((c) => c.id === deleteBtn.dataset.deleteChapter);
    if (!chapter) return;
    const ok = await confirmAction(`Xóa chương ${chapter.chapter_number}? Thao tác không hoàn tác được.`);
    if (!ok) return;
    const { error } = await deleteChapter(chapter.id);
    if (error) { toast(`Lỗi xóa: ${error.message}`, 'error'); return; }
    toast('Đã xóa chương.');
    await loadChapters();
  }
});

// ------------------------- Khởi động -------------------------

async function init() {
  await mountHeader({ search: false });
  mountFooter();

  const user = await getCurrentUser();
  if (!user) {
    window.location.href = 'login.html?next=admin.html';
    return;
  }

  let profile = null;
  try {
    ({ profile } = await fetchMyProfile(user.id));
  } catch { /* xử lý bằng quyền mặc định */ }

  const role = profile?.role ?? 'reader';
  const approved = profile?.is_approved === true;
  state.isAdmin = role === 'admin';
  const canManage = state.isAdmin || (role === 'author' && approved);

  if (!canManage) {
    els.loading.classList.add('hidden');
    els.forbidden.classList.remove('hidden');
    return;
  }

  // Tab "Duyệt tác giả" chỉ dành cho admin
  if (!state.isAdmin) els.tabAuthors.classList.add('hidden');

  els.loading.classList.add('hidden');
  els.app.classList.remove('hidden');

  setTab(state.isAdmin ? 'authors' : 'stories');
  if (state.isAdmin) await loadAuthorRequests();
  await loadStories();
}

init();
