// ============================================================
// assets/js/login.js  —  logic trang đăng nhập / đăng ký (login.html)
// - Hỗ trợ ?mode=signup (mở thẳng form đăng ký)
// - Hỗ trợ ?next=<url> (sau khi thành công chuyển hướng, chỉ relative)
// ============================================================

import { signIn, signUp, authErrorMessage, getCurrentUser } from './auth.js';

const params = new URLSearchParams(location.search);
const next = sanitizeNext(params.get('next'));

// --- Chống vòng lặp điều hướng ---
// Đã có phiên đăng nhập hợp lệ thì không hiển thị lại form đăng nhập/đăng
// ký: chuyển hướng ngay sang ?next=... (mặc định index.html). Dùng
// location.replace để nút Back không quay lại trang login.
(async () => {
  try {
    const user = await getCurrentUser();
    if (user) window.location.replace(next);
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
  signupEmail: document.getElementById('signup-email'),
  signupPassword: document.getElementById('signup-password'),
  signupConfirm: document.getElementById('signup-confirm'),
  signupError: document.getElementById('signup-error'),
  signupInfo: document.getElementById('signup-info'),
};

let mode = params.get('mode') === 'signup' ? 'signup' : 'login';

// Chỉ cho chuyển hướng tương đối, tránh open redirect.
function sanitizeNext(value) {
  if (!value) return 'index.html';
  if (/^(https?:)?\/\//i.test(value) || value.startsWith('//')) return 'index.html';
  return value.replace(/^\/+/, '');
}

function setTabActive() {
  const active = 'bg-white text-stone-800 shadow-sm dark:bg-stone-900 dark:text-stone-100';
  const inactive = 'text-stone-500 hover:text-stone-700 dark:text-stone-400 dark:hover:text-stone-200';
  const loginOn = mode === 'login';

  els.tabLogin.className = `rounded-md px-3 py-2 ${loginOn ? active : inactive}`;
  els.tabSignup.className = `rounded-md px-3 py-2 ${loginOn ? inactive : active}`;

  els.loginForm.classList.toggle('hidden', !loginOn);
  els.signupForm.classList.toggle('hidden', loginOn);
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

function setMode(newMode) {
  mode = newMode;
  setTabActive();
  setError(els.loginError, '');
  setError(els.signupError, '');
  setInfo(els.signupInfo, '');

  // Đồng bộ URL để F5 giữ đúng form (giữ lại next)
  const q = new URLSearchParams();
  if (mode === 'signup') q.set('mode', 'signup');
  if (next !== 'index.html') q.set('next', next);
  const qs = q.toString();
  history.replaceState(null, '', 'login.html' + (qs ? `?${qs}` : ''));
}

// --- Sự kiện tab ---
els.tabLogin.addEventListener('click', () => setMode('login'));
els.tabSignup.addEventListener('click', () => setMode('signup'));

// --- Đăng nhập ---
els.loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  setError(els.loginError, '');

  const { error } = await signIn(els.loginEmail.value.trim(), els.loginPassword.value);
  if (error) {
    setError(els.loginError, authErrorMessage(error));
    return;
  }
  window.location.href = next;
});

// --- Đăng ký ---
els.signupForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  setError(els.signupError, '');
  setInfo(els.signupInfo, '');

  const email = els.signupEmail.value.trim();
  const password = els.signupPassword.value;
  const confirm = els.signupConfirm.value;

  if (password.length < 6) {
    setError(els.signupError, 'Mật khẩu cần ít nhất 6 ký tự.');
    return;
  }
  if (password !== confirm) {
    setError(els.signupError, 'Mật khẩu nhập lại không khớp.');
    return;
  }

  const { data, error } = await signUp(email, password);
  if (error) {
    setError(els.signupError, authErrorMessage(error));
    return;
  }

  // Confirm email đang BẬT thì không có session -> nhắc kiểm tra email.
  if (!data.session) {
    setInfo(els.signupInfo, 'Đăng ký thành công. Vui lòng kiểm tra email để xác nhận, rồi đăng nhập.');
    return;
  }
  window.location.href = next;
});

// --- Khởi động ---
setMode(mode);
