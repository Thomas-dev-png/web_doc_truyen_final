// ============================================================
// assets/js/auth.js
// Toàn bộ tương tác với Supabase Auth (Email & Password).
// Các trang chỉ việc gọi hàm ở đây, không gọi supabase.auth trực tiếp.
//
// Quy ước: mọi hàm async trả về { data, error } (giống Supabase).
// ============================================================

import { supabase } from './config.js';

// --- Đăng ký -------------------------------------------------------------
// LƯU Ý: "Confirm email" đã được TẮT trong Supabase, nên signUp trả về
// session ngay (user đăng nhập được luôn). Nếu bạn bật Confirm email,
// data.session sẽ là null và user phải bấm link trong email.
// displayName (tùy chọn): lưu vào user metadata; profile column display_name
// được update riêng qua updateProfile sau khi đăng ký thành công.
export async function signUp(email, password, displayName) {
  // #123: tự trim email ngay tại tầng auth — khoảng trắng vô tình dính
  // từ bàn phím mobile/autofill không còn làm hỏng đăng ký/đăng nhập.
  const payload = { email: String(email || '').trim(), password };
  if (displayName) payload.data = { display_name: displayName };
  const { data, error } = await supabase.auth.signUp(payload);
  return { data, error };
}

// --- Đăng nhập -----------------------------------------------------------
export async function signIn(email, password) {
  const cleanEmail = String(email || '').trim();
  const { data, error } = await supabase.auth.signInWithPassword({ email: cleanEmail, password });
  return { data, error };
}

// --- Quên mật khẩu (#123) --------------------------------------------------
// Gửi email khôi phục: link trong email đưa người dùng về login.html kèm
// phiên khôi phục (detectSessionInUrl trong config.js) + hash type=recovery;
// trang login lắng nghe PASSWORD_RECOVERY để mở form đặt mật khẩu mới.
export async function requestPasswordReset(email) {
  const cleanEmail = String(email || '').trim();
  const { data, error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
    redirectTo: `${window.location.origin}/login.html`,
  });
  return { data, error };
}

// Đặt mật khẩu mới cho phiên hiện tại (phiên khôi phục từ email).
export async function updatePassword(newPassword) {
  const { data, error } = await supabase.auth.updateUser({ password: newPassword });
  return { data, error };
}

// --- Đăng nhập Google OAuth (#124) -----------------------------------------
// safePath chỉ chấp nhận đường dẫn nội bộ tuyệt đối (bắt đầu bằng '/'
// nhưng không phải '//') để tránh open-redirect; mặc định về trang chủ.
export async function signInWithGoogle(redirectPath) {
  const safePath = (typeof redirectPath === 'string' && redirectPath.startsWith('/') && !redirectPath.startsWith('//'))
    ? redirectPath
    : '/index.html';
  try {
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}${safePath}` },
    });
    return { data, error };
  } catch (error) {
    return { data: null, error };
  }
}

// --- Đăng xuất -----------------------------------------------------------
export async function signOut() {
  const { error } = await supabase.auth.signOut();
  return { error };
}

// --- Session / User hiện tại --------------------------------------------
// getSession(): đọc session đã lưu (localStorage) — nhanh, không gọi mạng.
export async function getSession() {
  const { data } = await supabase.auth.getSession();
  return data.session; // null nếu chưa đăng nhập
}

// getUser(): gọi Supabase để xác thực token & lấy user (chắc chắn hợp lệ).
export async function getUser() {
  const { data } = await supabase.auth.getUser();
  return data.user; // null nếu chưa đăng nhập
}

// Tiện ích: user hiện tại hoặc null.
export async function getCurrentUser() {
  const { data } = await supabase.auth.getSession();
  return data.session?.user ?? null;
}

// --- Theo dõi trạng thái đăng nhập ---------------------------------------
// callback(session) được gọi khi: đăng nhập, đăng xuất, token tải lần đầu.
// Trả về subscription; gọi subscription.unsubscribe() khi muốn ngắt.
export function onAuthStateChange(callback) {
  return supabase.auth.onAuthStateChange((_event, session) => callback(session));
}

// Như trên nhưng truyền cả event — dùng cho luồng khôi phục mật khẩu
// (event === 'PASSWORD_RECOVERY') ở trang login (#123).
export function onAuthEvent(callback) {
  return supabase.auth.onAuthStateChange((event, session) => callback(event, session));
}

// Đồng bộ hồ sơ sau khi đăng nhập (#124): bảo đảm bảng profiles có bản ghi
// cho user (trigger handle_new_user thường đã tạo — đây là lớp dự phòng
// phía client, nhất là với tài khoản Google). Thiếu bản ghi -> tạo mới với
// display_name từ user_metadata.full_name/name hoặc phần trước @ của
// email; đã có mà trống tên -> bổ sung. Đánh dấu localStorage theo user
// để không truy vấn thừa ở mỗi lần đổi token. Trả true nếu đã đồng bộ.
export async function ensureProfileForUser(user) {
  if (!user?.id) return false;
  const flagKey = `tvc_profile_synced_${user.id}`;
  try {
    if (localStorage.getItem(flagKey)) return true;
  } catch { /* bỏ qua */ }
  const meta = user.user_metadata || {};
  const displayName = String(meta.full_name || meta.name || String(user.email || '').split('@')[0] || '').trim();
  try {
    const { data: profile, error: selError } = await supabase
      .from('profiles')
      .select('id, display_name')
      .eq('id', user.id)
      .maybeSingle();
    if (selError) throw selError;
    if (!profile) {
      const { error: insError } = await supabase.from('profiles').insert({
        id: user.id,
        email: user.email || '',
        display_name: displayName,
        role: 'reader',
      });
      // 23505 = trigger đã tạo bản ghi giữa lúc truy vấn — coi như xong.
      if (insError && insError.code !== '23505') throw insError;
    } else if (!String(profile.display_name || '').trim() && displayName) {
      await supabase.from('profiles').update({ display_name: displayName }).eq('id', user.id);
    }
    try { localStorage.setItem(flagKey, '1'); } catch { /* bỏ qua */ }
    return true;
  } catch (e) {
    console.warn('[auth] Đồng bộ hồ sơ người dùng lỗi:', e);
    return false;
  }
}

// --- Dịch lỗi Auth sang tiếng Việt --------------------------------------
const VI_AUTH_ERRORS = {
  // #123: lỗi đăng nhập sai thường do dính dấu cách/chữ hoa/bộ gõ — hướng
  // dẫn bật biểu tượng con mắt kiểm tra lại thay vì báo khô khan.
  'Invalid login credentials':
    'Email hoặc mật khẩu chưa chính xác. Hãy bật biểu tượng con mắt để kiểm tra lại chữ hoa/thường và bộ gõ tiếng Việt.',
  'Invalid email or password':
    'Email hoặc mật khẩu chưa chính xác. Hãy bật biểu tượng con mắt để kiểm tra lại chữ hoa/thường và bộ gõ tiếng Việt.',
  'Rate limit exceeded':
    'Bạn đã gửi quá nhiều yêu cầu trong thời gian ngắn. Vui lòng đợi vài phút rồi thử lại.',
  'Email not confirmed': 'Email chưa được xác nhận. Vui lòng kiểm tra hộp thư.',
  'User already registered': 'Email này đã được đăng ký. Vui lòng đăng nhập.',
  'Password should be at least 6 characters': 'Mật khẩu cần ít nhất 6 ký tự.',
  'Unable to validate email address: no sending domain configured':
    'Hệ thống chưa cấu hình gửi email. Liên hệ quản trị viên.',
  'Signup disabled': 'Đăng ký đang bị tắt.',
};

export function authErrorMessage(error) {
  if (!error) return '';
  const message = String(error.message || '');
  if (VI_AUTH_ERRORS[message]) return VI_AUTH_ERRORS[message];
  // (#124) Provider Google chưa bật/thiếu cấu hình trên Supabase.
  if (/provider.*not enabled|not enabled.*provider|Unsupported provider/i.test(message)) {
    return 'Đăng nhập bằng Google chưa được bật trên hệ thống. Vui lòng đăng nhập bằng email/mật khẩu.';
  }
  return message || 'Đã xảy ra lỗi, vui lòng thử lại.';
}
