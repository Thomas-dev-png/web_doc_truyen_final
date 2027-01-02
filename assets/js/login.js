// ============================================================
// assets/js/login.js  —  logic trang đăng nhập / đăng ký (login.html)
// - Hỗ trợ ?tab=register (hoặc legacy ?mode=signup) mở thẳng form đăng ký
// - Hỗ trợ ?next=<url> (sau khi thành công chuyển hướng, chỉ relative)
// - Nút hiện/ẩn mật khẩu, spinner loading, đồng bộ display_name sau đăng ký
// - (#123) Tự trim email, lỗi đăng nhập thân thiện kèm gợi ý con mắt,
//   luồng Quên mật khẩu: gửi link khôi phục + đặt mật khẩu mới khi quay
//   lại từ email (PASSWORD_RECOVERY hoặc hash type=recovery)
// ============================================================

import { signIn, signUp, signOut, authErrorMessage, getCurrentUser, requestPasswordReset, updatePassword, onAuthEvent, signInWithGoogle, ensureProfileForUser } from './auth.js';
import { updateProfile } from './api.js';

const params = new URLSearchParams(location.search);
const next = sanitizeNext(params.get('next'));

// (#123) Link khôi phục mật khẩu từ email quay về kèm hash type=recovery
// (và access_token) — khi đó KHÔNG tự chuyển hướng như phiên thường.
const recoveryHashParams = new URLSearchParams(location.hash.replace(/^#/, ''));
const isRecoveryHash = recoveryHashParams.get('type') === 'recovery';
let recoveryMode = isRecoveryHash;

// --- Chống vòng lặp điều hướng ---
// Đã có phiên đăng nhập hợp lệ thì không hiển thị lại form đăng nhập/đăng
// ký: chuyển hướng ngay sang ?next=... (mặc định index.html). Dùng
// location.replace để nút Back không quay lại trang login.
(async () => {
  try {
    const user = await getCurrentUser();
    if (user && !recoveryMode) window.location.replace(next);
  } catch { /* chưa đăng nhập -> hiển thị form như thường */ }
})();

const els = {
  tabLogin: document.getElementById('tab-login'),
  tabSignup: document.getElementById('tab-signup'),
  loginForm: document.getElementById('login-form'),
  signupForm: document.getElementById('signup-form'),
  loginEmail: document.getElementById('login-email'),
  loginPassword: document.getElementById('login-password'),
  loginError: document.getElementById('login-error'),
  loginSubmit: document.getElementById('login-submit'),
  loginSubmitText: document.getElementById('login-submit-text'),
  loginSpinner: document.getElementById('login-spinner'),
  signupEmail: document.getElementById('signup-email'),
  signupDisplayName: document.getElementById('signup-display-name'),
  signupPassword: document.getElementById('signup-password'),
  signupConfirm: document.getElementById('signup-confirm'),
  signupError: document.getElementById('signup-error'),
  signupInfo: document.getElementById('signup-info'),
  signupSubmit: document.getElementById('signup-submit'),
  signupSubmitText: document.getElementById('signup-submit-text'),
  signupSpinner: document.getElementById('signup-spinner'),
  authTabs: document.getElementById('auth-tabs'),
  forgotLink: document.getElementById('forgot-link'),
  loginInfo: document.getElementById('login-info'),
  resetForm: document.getElementById('reset-form'),
  resetEmail: document.getElementById('reset-email'),
  resetError: document.getElementById('reset-error'),
  resetInfo: document.getElementById('reset-info'),
  resetSubmit: document.getElementById('reset-submit'),
  resetSubmitText: document.getElementById('reset-submit-text'),
  resetSpinner: document.getElementById('reset-spinner'),
  resetBack: document.getElementById('reset-back'),
  recoveryForm: document.getElementById('recovery-form'),
  recoveryPassword: document.getElementById('recovery-password'),
  recoveryConfirm: document.getElementById('recovery-confirm'),
  recoveryError: document.getElementById('recovery-error'),
  recoveryInfo: document.getElementById('recovery-info'),
  recoverySubmit: document.getElementById('recovery-submit'),
  recoverySubmitText: document.getElementById('recovery-submit-text'),
  recoverySpinner: document.getElementById('recovery-spinner'),
  googleBlock: document.getElementById('google-block'),
  googleLogin: document.getElementById('google-login'),
  googleLoginText: document.getElementById('google-login-text'),
  googleError: document.getElementById('google-error'),
};

// ?tab=register (hoặc legacy ?mode=signup) mở thẳng form Đăng ký
let mode = params.get('tab') === 'register' || params.get('mode') === 'signup' ? 'signup' : 'login';

// Chỉ cho chuyển hướng tương đối, tránh open redirect.
function sanitizeNext(value) {
  if (!value) return 'index.html';
  if (/^(https?:)?\/\//i.test(value) || value.startsWith('//')) return 'index.html';
  return value.replace(/^\/+/, '');
}

// (#123) Bốn "view" của trang: đăng nhập / đăng ký / quên mật khẩu /
// đặt mật khẩu mới. Thanh tab chỉ hiện ở 2 view đầu.
let view = mode;

function applyView() {
  const active = 'bg-white text-stone-800 shadow-sm dark:bg-stone-900 dark:text-stone-100';
  const inactive = 'text-stone-500 hover:text-stone-700 dark:text-stone-400 dark:hover:text-stone-200';
  const loginOn = view === 'login';
  const signupOn = view === 'signup';

  els.tabLogin.className = `rounded-lg px-3 py-2 transition-all duration-200 ${loginOn ? active : inactive}`;
  els.tabSignup.className = `rounded-lg px-3 py-2 transition-all duration-200 ${signupOn ? active : inactive}`;

  els.loginForm.classList.toggle('hidden', !loginOn);
  els.signupForm.classList.toggle('hidden', !signupOn);
  els.resetForm?.classList.toggle('hidden', view !== 'reset');
  els.recoveryForm?.classList.toggle('hidden', view !== 'recovery');
  els.authTabs?.classList.toggle('hidden', !loginOn && !signupOn);
  els.googleBlock?.classList.toggle('hidden', view === 'reset' || view === 'recovery');
}

function showView(nextView) {
  view = nextView;
  applyView();
}

function setError(el, message) {
  if (!el) return;
  el.textContent = message;
  el.classList.toggle('hidden', !message);
}

function setInfo(el, message) {
  if (!el) return;
  el.textContent = message;
  el.classList.toggle('hidden', !message);
}

// Trạng thái nút submit: loading spinner + disable
function setLoading(submitBtn, textEl, spinnerEl, isLoading, label) {
  if (!submitBtn) return;
  submitBtn.disabled = isLoading;
  if (textEl) textEl.textContent = label;
  if (spinnerEl) spinnerEl.classList.toggle('hidden', !isLoading);
}

// Hiện / Ẩn mật khẩu
function bindPasswordToggle(btnId, inputId, eyeId, eyeoffId) {
  const btn = document.getElementById(btnId);
  const input = document.getElementById(inputId);
  const eye = document.getElementById(eyeId);
  const eyeoff = document.getElementById(eyeoffId);
  if (!btn || !input) return;
  btn.addEventListener('click', () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    if (eye) eye.classList.toggle('hidden', show);
    if (eyeoff) eyeoff.classList.toggle('hidden', !show);
    btn.setAttribute('aria-label', show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
  });
}

function setMode(newMode) {
  mode = newMode;
  showView(newMode);
  setError(els.loginError, '');
  setError(els.signupError, '');
  setInfo(els.signupInfo, '');
  setInfo(els.loginInfo, '');
  setError(els.resetError, '');
  setInfo(els.resetInfo, '');
  setError(els.recoveryError, '');
  setInfo(els.recoveryInfo, '');

  // Đồng bộ URL để F5 giữ đúng form (giữ lại next)
  const q = new URLSearchParams();
  if (mode === 'signup') q.set('tab', 'register');
  if (next !== 'index.html') q.set('next', next);
  const qs = q.toString();
  history.replaceState(null, '', 'login.html' + (qs ? `?${qs}` : ''));
}

// --- Sự kiện tab ---
els.tabLogin.addEventListener('click', () => setMode('login'));
els.tabSignup.addEventListener('click', () => setMode('signup'));

// --- Nút hiện/ẩn mật khẩu ---
bindPasswordToggle('toggle-login-pw', 'login-password', 'icon-login-eye', 'icon-login-eyeoff');
bindPasswordToggle('toggle-signup-pw', 'signup-password', 'icon-signup-eye', 'icon-signup-eyeoff');
bindPasswordToggle('toggle-confirm-pw', 'signup-confirm', 'icon-confirm-eye', 'icon-confirm-eyeoff');
bindPasswordToggle('toggle-recovery-pw', 'recovery-password', 'icon-recovery-eye', 'icon-recovery-eyeoff');
bindPasswordToggle('toggle-recovery-confirm-pw', 'recovery-confirm', 'icon-recovery-confirm-eye', 'icon-recovery-confirm-eyeoff');

// --- Đăng nhập ---
els.loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  setError(els.loginError, '');
  setLoading(els.loginSubmit, els.loginSubmitText, els.loginSpinner, true, 'Đang đăng nhập…');

  try {
    const { error } = await signIn(els.loginEmail.value.trim(), els.loginPassword.value);
    if (error) {
      setError(els.loginError, authErrorMessage(error));
      return;
    }
    window.location.href = next;
  } catch (err) {
    setError(els.loginError, authErrorMessage(err));
  } finally {
    setLoading(els.loginSubmit, els.loginSubmitText, els.loginSpinner, false, 'Đăng nhập');
  }
});

// --- Đăng ký ---
els.signupForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  setError(els.signupError, '');
  setInfo(els.signupInfo, '');
  setLoading(els.signupSubmit, els.signupSubmitText, els.signupSpinner, true, 'Đang tạo tài khoản…');

  try {
    const email = els.signupEmail.value.trim();
    const password = els.signupPassword.value;
    const confirm = els.signupConfirm.value;
    const displayName = (els.signupDisplayName?.value || '').trim();

    if (password.length < 6) {
      setError(els.signupError, 'Mật khẩu cần ít nhất 6 ký tự.');
      return;
    }
    if (password !== confirm) {
      setError(els.signupError, 'Mật khẩu nhập lại không khớp.');
      return;
    }

    const { data, error } = await signUp(email, password, displayName);
    if (error) {
      setError(els.signupError, authErrorMessage(error));
      return;
    }

    // Confirm email đang BẬT thì không có session -> nhắc kiểm tra email.
    if (!data.session) {
      setInfo(els.signupInfo, 'Đăng ký thành công. Vui lòng kiểm tra email để xác nhận, rồi đăng nhập.');
      return;
    }

    // Tự động lưu display_name vào bảng profiles sau khi đăng ký thành công
    if (displayName) {
      try {
        await updateProfile(data.session.user.id, { display_name: displayName });
      } catch { /* nếu profile chưa kịp tạo, không chặn đăng nhập */ }
    }

    window.location.href = next;
  } catch (err) {
    setError(els.signupError, authErrorMessage(err));
  } finally {
    setLoading(els.signupSubmit, els.signupSubmitText, els.signupSpinner, false, 'Đăng ký');
  }
});

// --- Quên mật khẩu (#123) ---
els.forgotLink?.addEventListener('click', () => {
  setError(els.loginError, '');
  setInfo(els.loginInfo, '');
  // Điền sẵn email đang gõ ở form đăng nhập (đã trim) cho tiện.
  if (els.resetEmail && !els.resetEmail.value.trim()) {
    els.resetEmail.value = els.loginEmail.value.trim();
  }
  showView('reset');
  els.resetEmail?.focus();
});
els.resetBack?.addEventListener('click', () => setMode('login'));

els.resetForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  setError(els.resetError, '');
  setInfo(els.resetInfo, '');
  const email = els.resetEmail.value.trim();
  if (!email) {
    setError(els.resetError, 'Vui lòng nhập email đã đăng ký.');
    return;
  }
  setLoading(els.resetSubmit, els.resetSubmitText, els.resetSpinner, true, 'Đang gửi…');
  try {
    const { error } = await requestPasswordReset(email);
    if (error) {
      setError(els.resetError, authErrorMessage(error));
      return;
    }
    setInfo(els.resetInfo, 'Đã gửi link đặt lại mật khẩu tới email của bạn. Vui lòng kiểm tra hộp thư (kể cả thư mục Spam) và bấm vào link trong email.');
  } catch (err) {
    setError(els.resetError, authErrorMessage(err));
  } finally {
    setLoading(els.resetSubmit, els.resetSubmitText, els.resetSpinner, false, 'Gửi link đặt lại mật khẩu');
  }
});

// --- Đặt lại mật khẩu mới từ link email (#123) ---
onAuthEvent((event, session) => {
  // (#124) Đăng nhập (kể cả từ Google) quay về trang này: bảo đảm hồ sơ.
  if (event === 'SIGNED_IN' && session?.user) {
    ensureProfileForUser(session.user).catch(() => { /* đã warn trong auth.js */ });
  }
  if (event === 'PASSWORD_RECOVERY') {
    recoveryMode = true;
    showView('recovery');
    els.recoveryPassword?.focus();
  }
});

els.recoveryForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  setError(els.recoveryError, '');
  setInfo(els.recoveryInfo, '');
  const password = els.recoveryPassword.value;
  const confirm = els.recoveryConfirm.value;
  if (password.length < 6) {
    setError(els.recoveryError, 'Mật khẩu mới cần ít nhất 6 ký tự.');
    return;
  }
  if (password !== confirm) {
    setError(els.recoveryError, 'Mật khẩu nhập lại không khớp.');
    return;
  }
  setLoading(els.recoverySubmit, els.recoverySubmitText, els.recoverySpinner, true, 'Đang lưu…');
  try {
    const { error } = await updatePassword(password);
    if (error) {
      setError(els.recoveryError, authErrorMessage(error));
      return;
    }
    // Phiên khôi phục chỉ dùng để đặt mật khẩu — đăng xuất rồi về form
    // đăng nhập (setMode cũng dọn hash chứa token khôi phục khỏi URL).
    try { await signOut(); } catch { /* bỏ qua */ }
    recoveryMode = false;
    setMode('login');
    setInfo(els.loginInfo, 'Đặt lại mật khẩu thành công. Hãy đăng nhập bằng mật khẩu mới.');
  } catch (err) {
    setError(els.recoveryError, authErrorMessage(err));
  } finally {
    setLoading(els.recoverySubmit, els.recoverySubmitText, els.recoverySpinner, false, 'Lưu mật khẩu mới');
  }
});

// --- Tiếp tục với Google (#124) ---
// Đích sau OAuth: ưu tiên ?redirect=..., không có thì dùng ?next= sẵn có
// (chuẩn hóa về đường dẫn nội bộ tuyệt đối để signInWithGoogle kiểm tra).
const rawRedirect = params.get('redirect') || next;
const googleRedirect = rawRedirect.startsWith('/') ? rawRedirect : `/${rawRedirect}`;

function setGoogleError(message) {
  if (!els.googleError) return;
  els.googleError.textContent = message;
  els.googleError.classList.toggle('hidden', !message);
}

// Google/Supabase có thể trả lỗi ngược về login.html qua query hoặc hash
// (error/error_description) — hiện lỗi tiếng Việt một lần rồi dọn tham
// số lỗi khỏi URL (giữ nguyên hash khôi phục mật khẩu nếu có).
(() => {
  const fromSearch = new URLSearchParams(location.search);
  const fromHash = new URLSearchParams(location.hash.replace(/^#/, ''));
  const desc = fromSearch.get('error_description') || fromHash.get('error_description')
    || fromSearch.get('error') || fromHash.get('error');
  if (!desc) return;
  const cleanDesc = desc.replace(/\+/g, ' ').trim().slice(0, 160);
  setGoogleError(`Đăng nhập Google không thành công${cleanDesc ? `: ${cleanDesc}` : ''}. Vui lòng thử lại hoặc đăng nhập bằng email.`);
  fromSearch.delete('error');
  fromSearch.delete('error_description');
  const qs = fromSearch.toString();
  const keepHash = fromHash.get('type') === 'recovery' ? location.hash : '';
  history.replaceState(null, '', 'login.html' + (qs ? `?${qs}` : '') + keepHash);
})();

els.googleLogin?.addEventListener('click', async () => {
  setGoogleError('');
  els.googleLogin.disabled = true;
  els.googleLoginText.textContent = 'Đang chuyển hướng tới Google…';
  try {
    const { data, error } = await signInWithGoogle(googleRedirect);
    if (error) {
      setGoogleError(authErrorMessage(error));
      els.googleLogin.disabled = false;
      els.googleLoginText.textContent = 'Tiếp tục với Google';
      return;
    }
    // Thường trình duyệt tự chuyển hướng tới Google; dự phòng khi SDK
    // trả về URL mà chưa điều hướng.
    if (data?.url) window.location.href = data.url;
  } catch (err) {
    setGoogleError(authErrorMessage(err));
    els.googleLogin.disabled = false;
    els.googleLoginText.textContent = 'Tiếp tục với Google';
  }
});

// --- Khởi động ---
setMode(mode);
if (recoveryMode) showView('recovery');
