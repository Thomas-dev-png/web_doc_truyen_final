# Bản PDF biên tập — Cẩm nang xây dựng Web đọc truyện

Thư mục này chứa bản PDF được thiết kế lại của tài liệu
`Cam_Nang_Web_Doc_Truyen_Va_Bo_Prompt.pdf` (bản gốc do người dùng gửi), cùng toàn bộ mã
nguồn sinh ra nó.

| Tệp | Vai trò |
| --- | --- |
| `Cam_Nang_Web_Doc_Truyen.pdf` | **Thành phẩm** — 10 trang A4, có mục lục, bookmark và chân trang. |
| `pdf_theme.py` | Hệ thống thiết kế: font, bảng màu, style chữ, flowable (Panel bo góc, callout, khối code tô sáng cú pháp, sơ đồ luồng, mục lục, bìa, chân trang). |
| `build_handbook.py` | Nội dung tài liệu (bám sát bản gốc + `quytrinh.md`) và quy trình build. |
| `.build/fonts/` | Font TTF (Be Vietnam Pro + JetBrains Mono). Tự tải từ npm khi thiếu, **không** commit vào Git. |

## Cách dựng lại

```bash
pip install reportlab pymupdf      # pymupdf chỉ dùng để đặt bookmark + kiểm tra số trang
python3 docs/build_handbook.py     # -> docs/Cam_Nang_Web_Doc_Truyen.pdf
```

Lần chạy đầu, nếu `docs/.build/fonts/` chưa có font, script sẽ tự gọi
`npm pack @expo-google-fonts/be-vietnam-pro @expo-google-fonts/jetbrains-mono` rồi trích
các file `.ttf` ra. Có thể tải thủ công và đặt vào `docs/.build/fonts/` nếu máy không có
npm.

## Cấu trúc bản PDF

1. **Bìa** — nền xanh mực, dải nhấn terracotta, mục lục tóm tắt 4 phần.
2. **Mục lục + hướng dẫn dùng** — mục lục tự vẽ có dot leader, số trang tự động;
   callout “Cách dùng tài liệu” và bảng thuật ngữ.
3. **Phần I — Quy trình** (mục 1–4): kiến trúc & bộ công cụ kèm sơ đồ luồng dữ liệu;
   lộ trình 4 giai đoạn dạng timeline; 3 khối SQL tô sáng cú pháp; bảng nhật ký lỗi,
   snippet cấp quyền admin, thẻ vận hành và checklist trước khi deploy.
4. **Phần II — Bộ prompt** (bước 1–4): 8 prompt trong thẻ riêng, placeholder
   `[trong ngoặc vuông]` được tô màu để dễ thay; kết bằng bảng tra nhanh và ghi chú phiên bản.

Nội dung kỹ thuật giữ nguyên so với bản gốc; phần trình bày, thứ tự mục, sơ đồ, bảng tra
cứu và checklist là phần biên tập thêm.

## Ghi chú kỹ thuật

- Font: **Be Vietnam Pro** (đủ dấu tiếng Việt) cho toàn bộ văn bản, **JetBrains Mono** cho
  code và nhãn kỹ thuật. Font này không có ký tự mũi tên, nên `pdf_theme.fixglyphs()` tự
  chuyển `→`, `↔` sang JetBrains Mono.
- Mục lục và nhãn chân trang được tính bằng cách build lặp tới khi số trang ổn định, sau đó
  đặt bookmark PDF bằng PyMuPDF.
- Khối SQL tô sáng cú pháp bằng bộ tokenizer nhỏ trong `pdf_theme._sql_tokens()`
  (keyword / type / builtin / string / comment).
