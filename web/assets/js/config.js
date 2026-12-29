// ============================================================
// assets/js/config.js
// Cấu hình dùng chung cho TOÀN BỘ trang (ES Module, không build).
//
// Cách lấy 2 giá trị dưới:
//   Supabase Dashboard -> Project Settings -> API
//     - Project URL                 -> SUPABASE_URL
//     - Publishable key (sb_publishable_...) -> SUPABASE_PUBLISHABLE_KEY
//
// LƯU Ý BẢO MẬT:
//   - Publishable key (sb_publishable_...) được thiết kế để public,
//     an toàn khi đặt trong code frontend. Bảo mật thật sự do RLS đảm nhiệm.
//   - TUYỆT ĐỐI không đưa service_role key vào frontend.
// ============================================================

import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

// --- THAY 2 GIÁ TRỊ NÀY BẰNG THÔNG TIN PROJECT CỦA BẠN ---------------------
export const SUPABASE_URL = 'https://znpjnrjhrsuxxfdxbofl.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_Gn4Vacii2p23rGqGMt-fPw_ot5PKdDb';
// -------------------------------------------------------------------------

// Singleton dùng chung cho mọi trang: import { supabase } from './config.js'
export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: true,      // giữ đăng nhập khi reload (localStorage)
    autoRefreshToken: true,   // tự làm mới access token
    detectSessionInUrl: true, // bắt token từ URL (dùng cho link xác thực nếu có)
  },
});

// Cảnh báo khi bạn chưa thay thông tin (không chặn chương trình, chỉ gợi ý)
if (SUPABASE_URL.includes('YOUR-PROJECT-REF') || SUPABASE_PUBLISHABLE_KEY.includes('YOUR_KEY')) {
  console.warn(
    '[config.js] Bạn chưa thay SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY. ' +
    'Mở file assets/js/config.js và thay bằng thông tin project Supabase của bạn.'
  );
}
