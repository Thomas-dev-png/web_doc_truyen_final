"""
Sinh PDF: Cẩm nang xây dựng Web đọc truyện & bộ prompt chuẩn.

Nội dung bám sát tài liệu gốc (Cam_Nang_Web_Doc_Truyen_Va_Bo_Prompt.pdf) và
quytrinh.md của repository, được trình bày lại theo hệ thống thiết kế trong
pdf_theme.py: bìa, mục lục tự động, timeline lộ trình, code SQL tô sáng cú pháp,
bảng nhật ký lỗi, checklist deploy và khối prompt có thể sao chép.

    python3 docs/build_handbook.py
"""

from __future__ import annotations

import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import pymupdf
from reportlab.lib import colors
from reportlab.platypus import (CondPageBreak, Flowable, KeepTogether, PageBreak, Spacer,
                                Table, TableStyle)

from pdf_theme import (ACCENT, ACCENT_2, ArchFlow, BODY, CODE_BG, CONTENT_W, INK, INK_2,
                       MUTED, P, PAPER, PAPER_2, PAGE_H, PAGE_W, PLUM, RULE, RULE_SOFT,
                       SAGE, SOFT, ST, WHITE, DocCanvas, Divider, HandbookDoc, Panel,
                       SectionHeader, StepNode, TocList, b, bullets, c, callout,
                       code_block, data_table, draw_cover, esc, lamp, muted)
import pdf_theme


OUT = os.path.join(HERE, "Cam_Nang_Web_Doc_Truyen.pdf")


# --------------------------------------------------------------------------
# Tiện ích trình bày
# --------------------------------------------------------------------------
def gap(h):
    return Spacer(1, h)


def two_col(cells, gapy=11, gapx=12):
    """Bố trí các Panel thành lưới 2 cột, chiều cao hàng bằng nhau."""
    w = (CONTENT_W - gapx) / 2
    for cell in cells:
        cell.fixed_w = w
    rows, row = [], []
    for cell in cells:
        row.append(cell)
        if len(row) == 2:
            rows.append(row)
            row = []
    if row:
        row.append(Spacer(1, 1))
        rows.append(row)
    t = Table(rows, colWidths=[w, w], hAlign="LEFT")
    t.setStyle(TableStyle([
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("RIGHTPADDING", (0, 0), (-1, -1), 0),
        ("TOPPADDING", (0, 0), (-1, -1), 0),
        ("BOTTOMPADDING", (0, 0), (-1, -1), gapy),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ]))
    return t


def stack_card(label, desc):
    return Panel([P(f'<font name="BVP-Semi" size="7.4" color="#B4532A">{esc(label.upper())}</font>',
                    pdf_theme.S("cl", fontSize=7.4, leading=10.5, spaceAfter=4)),
                  P(desc, pdf_theme.S("cd", fontSize=8.9, leading=13.6, textColor=BODY))],
                 bg=WHITE, border=RULE, radius=8, padx=12, pady=10)


def step_row(num, title, subtitle=None):
    node = StepNode(num)
    cell = [P(f'<font name="BVP-Bold" size="12.2" color="#111C2E">{esc(title)}</font>',
              pdf_theme.S("st", fontSize=12.2, leading=17, spaceAfter=1))]
    if subtitle:
        cell.append(P(f'<font color="#767D89">{esc(subtitle)}</font>',
                      pdf_theme.S("ss", fontSize=8.5, leading=12.4, spaceAfter=6)))
    t = Table([[node, cell]], colWidths=[30, CONTENT_W - 30], hAlign="LEFT")
    t.setStyle(TableStyle([
        ("LEFTPADDING", (0, 0), (0, 0), 0),
        ("RIGHTPADDING", (0, 0), (0, 0), 0),
        ("TOPPADDING", (0, 0), (0, 0), 1),
        ("LEFTPADDING", (1, 0), (1, 0), 9),
        ("RIGHTPADDING", (1, 0), (1, 0), 0),
        ("TOPPADDING", (1, 0), (1, 0), 0),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ]))
    return t


def ops_card(title, desc):
    return Panel([P(f'<font name="BVP-Semi" size="9.2" color="#111C2E">{esc(title)}</font>',
                    pdf_theme.S("oc", fontSize=9.2, leading=13, spaceAfter=3)),
                  P(desc, pdf_theme.S("od", fontSize=8.5, leading=13, textColor=SOFT))],
                 bg=WHITE, border=RULE, radius=8, padx=12, pady=9)


class CheckBox(Flowable):
    """Ô vuông nhỏ để đánh dấu checklist."""

    def __init__(self, size=7.4):
        Flowable.__init__(self)
        self.size = size

    def wrap(self, aW, aH):
        return (self.size + 4, self.size)

    def draw(self):
        cv = self.canv
        cv.setFillColor(WHITE)
        cv.setStrokeColor(colors.HexColor("#B9AC93"))
        cv.setLineWidth(0.9)
        cv.roundRect(0.5, 0.7, self.size, self.size, 1.8, stroke=1, fill=1)


def checklist_list(items):
    rows = []
    for text in items:
        rows.append([CheckBox(), P(text, pdf_theme.S(
            "cli", fontSize=8.7, leading=12.6, textColor=BODY))])
    t = Table(rows, colWidths=[15, CONTENT_W - 2 * 14 - 15])
    t.setStyle(TableStyle([
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("RIGHTPADDING", (0, 0), (-1, -1), 0),
        ("TOPPADDING", (0, 0), (-1, -1), 1.2),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 1.8),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ]))
    return Panel([t], bg=colors.HexColor("#FDFBF6"), border=RULE, radius=8,
                 padx=14, pady=8)


def check_item(text):
    """Một dòng checklist."""
    return Panel([P(text, pdf_theme.S("ci", fontSize=8.6, leading=13.2, textColor=BODY))],
                 bg=WHITE, border=RULE, radius=6, padx=12, pady=8,
                 accent=ACCENT_2, accent_w=2.6, border_w=0.7)


def checklist(cells):
    return two_col(cells, gapy=8)


def cdark(t):
    """Inline code trên nền tối."""
    return f'<font name="JBM" size="8" color="#E8C98A">{esc(t)}</font>'


def section_label(text, color=ACCENT):
    return P(f'<font name="BVP-Semi" size="7.6" color="#B4532A">{esc(text.upper())}</font>',
             pdf_theme.S("sl", fontSize=7.6, leading=10, spaceAfter=6))


# --------------------------------------------------------------------------
# Khối prompt
# --------------------------------------------------------------------------
PROMPT_TOKEN = re.compile(
    r"(\[[^\]\n]+\])"
    r"|((?:assets/js/)?[a-z_\-]+\.(?:js|html|md)\b)"
    r"|(\.ilike\(\))"
)


def rich_prompt(line):
    out, pos = [], 0
    for m in PROMPT_TOKEN.finditer(line):
        out.append(esc(line[pos:m.start()]))
        if m.group(1):
            out.append(lamp(esc(m.group(1))))
        else:
            out.append(c(m.group(1) or m.group(2) or m.group(3)))
        pos = m.end()
    out.append(esc(line[pos:]))
    return "".join(out)


def prompt_body(text, size=9.1):
    lead = size * 1.58
    num_style = pdf_theme.S("pn", fontSize=size, leading=lead, textColor=BODY,
                            leftIndent=13, firstLineIndent=-13, spaceAfter=2.2)
    dash_style = pdf_theme.S("pd", fontSize=size, leading=lead, textColor=BODY,
                             leftIndent=12, firstLineIndent=-12, spaceAfter=2.2)
    out = []
    for raw in text.strip("\n").split("\n"):
        line = raw.rstrip()
        if not line.strip():
            out.append(Spacer(1, 4))
            continue
        m = re.match(r"^(\d+)\.\s+(.*)$", line)
        if m:
            out.append(P(f'<font name="BVP-Semi" color="#9E4520">{m.group(1)}.</font>&nbsp;&nbsp;'
                         + rich_prompt(m.group(2)), num_style))
            continue
        if line.startswith("- "):
            out.append(P('<font color="#D9A24A">—</font>&nbsp;&nbsp;' + rich_prompt(line[2:]),
                         dash_style))
            continue
        out.append(P(rich_prompt(line),
                     pdf_theme.S("pp", fontSize=size, leading=lead, textColor=BODY,
                                 spaceAfter=2.2)))
    return out


def prompt_card(step, name, title, prompt_text, hint=None):
    head = [P(f'<font name="BVP-Semi" size="7.4" color="#B4532A">{esc(step.upper())}</font>'
              f'<font color="#C6B79E">&nbsp;&nbsp;·&nbsp;&nbsp;</font>'
              f'<font name="JBM" size="7.2" color="#9B9284">{esc(name.upper())}</font>',
              pdf_theme.S("ph", fontSize=7.4, leading=10, spaceAfter=3)),
            P(f'<font name="BVP-Bold" size="11.8" color="#111C2E">{esc(title)}</font>',
              pdf_theme.S("pt", fontSize=11.8, leading=16, spaceAfter=7))]
    inner = Panel(prompt_body(prompt_text), bg=colors.HexColor("#FFFDF7"),
                  border=colors.HexColor("#EADFC9"), radius=7, padx=13, pady=10,
                  accent=ACCENT_2, accent_w=2.6,
                  width=CONTENT_W - 2 * 14 - (2.6 + 4) - 2 * 13)
    head.append(inner)
    if hint:
        head.append(Spacer(1, 6))
        head.append(P(f'<font name="BVP-It" size="8" color="#767D89">{esc(hint)}</font>',
                      pdf_theme.S("hn", fontSize=8, leading=11.6)))
    return Panel(head, bg=WHITE, border=RULE, radius=9, padx=14, pady=12)


def step_heading(step, title, note=None):
    out = [P(f'<font name="BVP-Semi" size="7.6" color="#B4532A">{esc(step.upper())}</font>',
             pdf_theme.S("sh1", fontSize=7.6, leading=10.5, spaceAfter=2)),
           P(f'<font name="BVP-XBold" size="14" color="#111C2E">{esc(title)}</font>',
             pdf_theme.S("sh2", fontSize=14, leading=19, spaceAfter=4))]
    if note:
        out.append(P(note, pdf_theme.S("sh3", fontSize=9, leading=13.8, textColor=SOFT,
                                       spaceAfter=8)))
    return out


def prompt_group(step, title, note, cards):
    """Bước + (các) prompt card, giữ tiêu đề luôn đi cùng thẻ đầu tiên."""
    head = step_heading(step, title, note)
    head[1]._toc = ("step", None, f"{step} · {title}", None)
    first = prompt_card(step, cards[0][0], cards[0][1], cards[0][2],
                        cards[0][3] if len(cards[0]) > 3 else None)
    out = [CondPageBreak(120), KeepTogether(head + [first])]
    for card in cards[1:]:
        name, ctitle, text = card[:3]
        hint = card[3] if len(card) > 3 else None
        out.append(Spacer(1, 11))
        out.append(KeepTogether([prompt_card(step, name, ctitle, text, hint)]))
    return out


# --------------------------------------------------------------------------
# NỘI DUNG
# --------------------------------------------------------------------------
def build_story(toc_entries=None):
    toc_entries = toc_entries or []
    story = []

    # ---------------- trang bìa ----------------
    story += [Spacer(1, 12), PageBreak()]

    # ---------------- mục lục + hướng dẫn ----------------
    story.append(P('<font name="BVP-Semi" size="7.6" color="#B4532A">MỤC LỤC</font>',
                   pdf_theme.S("tock", fontSize=7.6, leading=10, spaceAfter=3)))
    story.append(P('<font name="BVP-XBold" size="22" color="#111C2E">Nội dung tài liệu</font>',
                   pdf_theme.S("toct", fontSize=22, leading=27, spaceAfter=5)))
    story.append(P("Hai phần: quy trình triển khai đã kiểm chứng bằng dự án thật, và bộ prompt "
                   "tái sử dụng để dựng lại hoặc mở rộng hệ thống bằng AI.",
                   pdf_theme.S("tocd", fontSize=9.4, leading=14.6, textColor=SOFT, spaceAfter=2)))
    story.append(gap(10))
    story.append(TocList(toc_entries))
    story.append(gap(14))

    story.append(callout([
        P("Ba cách dùng thường gặp — chọn theo việc bạn đang làm:",
          pdf_theme.S("uh", fontSize=8.9, leading=13, spaceAfter=5, textColor=BODY)),
        *bullets([
            f'{b("Dựng lại từ đầu:")} đọc Phần I theo đúng thứ tự 1 → 4, chạy SQL ở mục 3, '
            f'đối chiếu lỗi ở mục 4.',
            f'{b("Nâng cấp dự án đang chạy:")} nhảy thẳng tới Prompt 4A – 4B trong Phần II để '
            f'giao việc cho AI Agent.',
            f'{b("Chỉ cần bộ prompt:")} Phần II được thiết kế để sao chép nguyên khối — '
            f'chỉ thay phần trong ' + lamp("[ngoặc vuông]") + '.',
        ], style="small"),
    ], kind="info", title="Cách dùng tài liệu"))

    story.append(gap(12))
    story.append(section_label("Thuật ngữ cần nắm"))
    story += data_table(
        ["Khái niệm", "Ý nghĩa trong tài liệu"],
        [
            ["RLS · Row Level Security",
             "Quy tắc ở tầng PostgreSQL quyết định từng dòng dữ liệu ai được đọc/ghi — "
             "hàng rào bảo mật thật sự của hệ thống."],
            ["Publishable key",
             "Khoá công khai nhúng trong frontend. Bị lộ không phải sự cố; quyền hạn vẫn do "
             "RLS quyết định."],
            ["Schema cache",
             "Bản đồ cấu trúc bảng mà PostgREST dùng để dựng API; phải làm mới bằng "
             + c("NOTIFY pgrst") + " sau mỗi lần đổi bảng."],
            ["Trigger bảo vệ quyền",
             "Hàm chạy trước khi UPDATE trên " + c("profiles") + ", chặn user tự đổi role, "
             "is_approved, email."],
        ],
        widths=[128, CONTENT_W - 128], zebra=True)

    # ==========================================================================
    # PHẦN I
    # ==========================================================================
    story.append(PageBreak())
    story.append(Divider("Phần I", "Quy trình xây dựng & vận hành hệ thống",
                         "Kiến trúc · Lộ trình 4 giai đoạn · SQL & RLS · Nhật ký lỗi"))
    story.append(gap(18))

    # ---- 1. Kiến trúc ----
    story.append(CondPageBreak(160))
    story.append(SectionHeader(1, "Kiến trúc hệ thống & bộ công cụ chuẩn", "Tổng quan"))
    story.append(P("Toàn bộ hệ thống chạy tĩnh: HTML5, Tailwind qua CDN và JavaScript thuần "
                   "đóng gói theo ES Modules. Supabase đảm nhiệm dữ liệu, xác thực và phân "
                   "quyền; Cloudflare Pages lo phần phát tán. Không có bước build, không có "
                   "máy chủ riêng.", ST["lead"]))
    story.append(two_col([
        stack_card("Frontend", "HTML5 · Tailwind CSS (CDN) · JavaScript thuần (ES Modules) — "
                               "chạy tĩnh trực tiếp, không cần bước build."),
        stack_card("Backend, dữ liệu & auth", "Supabase: PostgreSQL + Authentication + "
                                              "Row Level Security trên mọi bảng."),
        stack_card("Lưu trữ mã nguồn", "GitHub — "
                                       + c("Thomas-dev-png/web_doc_truyen_final")),
        stack_card("Hosting & deploy", "Cloudflare Pages / Workers: băng thông không giới hạn, "
                                       "máy chủ CDN đặt tại Việt Nam."),
        stack_card("AI hỗ trợ", "Arena AI (skill grill-me để chốt thiết kế) + AI Agent kết nối "
                                "GitHub để rà soát mã nguồn."),
        stack_card("Bảo mật", "Khoá publishable được phép công khai; mọi giới hạn quyền nằm ở "
                              "RLS và trigger, không nằm ở khoá."),
    ]))
    story.append(gap(2))
    story.append(section_label("Luồng dữ liệu ở mức cao"))
    story.append(ArchFlow([
        ("Người đọc", "Trình duyệt", ["Guest · Reader", "Author · Admin"]),
        ("Tầng tĩnh", "Cloudflare Pages", ["HTML · Tailwind", "JS ES Modules"]),
        ("Tầng API", "Supabase", ["PostgREST + Auth", "JWT · publishable key"]),
        ("Tầng dữ liệu", "PostgreSQL", ["RLS policy", "Trigger bảo vệ quyền"]),
    ]))
    story.append(gap(9))
    story.append(callout([
        P("Một khoá " + c("sb_publishable_...") + " bị lộ không phải sự cố. Một policy RLS "
          "viết sai thì có. Hãy dành thời gian rà policy thay vì che giấu khoá.",
          pdf_theme.S("cw", fontSize=8.9, leading=13.6, textColor=SOFT)),
    ], kind="warn", title="Nguyên tắc bảo mật"))

    # ---- 2. Lộ trình ----
    story.append(gap(14))
    story.append(CondPageBreak(170))
    story.append(SectionHeader(2, "Lộ trình 4 giai đoạn từ con số 0", "Triển khai"))
    story.append(P("Bốn giai đoạn dưới đây là thứ tự đã chạy thật: khoá kết nối trước, chốt "
                   "thiết kế sau, rồi mới sinh mã nguồn và deploy.", ST["lead"]))

    story.append(KeepTogether([
        step_row(1, "Khởi tạo Supabase & lấy khoá kết nối",
                 "Khoảng 10 phút · Project Settings → API Keys"),
        *bullets([
            f'Tạo project loại {b("Consumer web or mobile app")}, chọn vùng '
            f'{b("Southeast Asia (Singapore)")}, bật Data API, Grant API access và RLS.',
            f'Vào {b("Project Settings → API Keys")}, lấy {c("PROJECT_URL")} và '
            f'{c("PUBLISHABLE_KEY")} (dạng ' + c("sb_publishable_...") + ').',
            f'Tuyệt đối không dùng Secret key cho code frontend và không dán khoá thật vào '
            f'{c("quytrinh.md")}.',
        ]),
    ]))
    story.append(gap(13))

    story.append(KeepTogether([
        step_row(2, "Chốt thiết kế bằng grill-me & tạo quytrinh.md",
                 "14 điểm chuẩn · đầu vào cho mọi prompt phía sau"),
        *bullets([
            f'Guest xem danh sách và đọc chương {b("published")} không cần đăng nhập; tìm kiếm '
            f'server-side bằng {c(".ilike()")} (có escape ký tự đặc biệt) + phân trang '
            f'{b("12 truyện/trang")}.',
            f'3 vai trò {c("reader")}, {c("author")}, {c("admin")} tự động tạo qua trigger '
            f'{c("on_auth_user_created")}. User xin quyền tác giả ở {c("profile.html")} '
            f'({c("requested_author = true")}) → Admin duyệt ở {c("admin.html")}.',
            f'Dùng chung 1 trang {c("admin.html")} cho Admin và Author; tác giả đã duyệt tự xuất '
            f'bản ngay ({b("published")}), hỗ trợ chuyển {b("published")} ↔ {b("pending")}, '
            f'Full CRUD chương, ảnh bìa dán URL ngoài.',
            f'Tắt Confirm email (tránh giới hạn 2 mail/giờ), không làm quên mật khẩu, không lưu '
            f'tiến độ/bookmark trên DB — chỉ lưu theme & cỡ chữ ở {c("localStorage")}.',
        ]),
    ]))
    story.append(gap(13))

    story.append(KeepTogether([
        step_row(3, "Sinh mã nguồn từng phần trên Arena AI",
                 "18 tệp · chia 4 chặng prompt để đầu ra không bị đứt đoạn"),
        *bullets([
            f'Chia yêu cầu theo bốn chặng prompt ở Phần II (3A → 3D); mỗi chặng chỉ sinh một '
            f'lớp tệp, chạy được ngay trước khi sang chặng kế tiếp.',
        ]),
    ]))
    story.append(gap(8))
    story += code_block("""
web_doc_truyen_final/
├── index.html          # Trang chủ: danh sách truyện published, tìm kiếm, phân trang
├── story.html          # Chi tiết truyện + mục lục chương
├── read.html           # Đọc chương: chuyển chương Trước/Sau, đổi nền/cỡ chữ
├── login.html          # Đăng nhập & Đăng ký (?mode=signup)
├── profile.html        # Hồ sơ cá nhân & nút Gửi yêu cầu làm Tác giả
├── admin.html          # Trang quản lý dùng chung (Duyệt tác giả + CRUD truyện/chương)
├── quytrinh.md         # Tài liệu thiết kế chuẩn
└── assets/js/
    ├── config.js       # SUPABASE_URL & SUPABASE_PUBLISHABLE_KEY
    ├── auth.js         # signUp, signIn, signOut, session, dịch lỗi tiếng Việt
    ├── api.js          # Tầng gọi dữ liệu Supabase (CRUD truyện, chương, duyệt user)
    ├── utils.js        # Chống XSS (escapeHtml), debounce tìm kiếm, xử lý URL
    ├── layout.js       # Header/Footer & trạng thái đăng nhập dùng chung
    └── home|story|read|login|profile|admin.js   # Logic riêng từng trang
""", lang="tree", caption="Cấu trúc thư mục chuẩn — 18 tệp, tất cả ở thư mục gốc",
        keep=True, size=7.5, leading=11.3)
    story.append(gap(13))

    story.append(KeepTogether([
        step_row(4, "Đẩy lên GitHub & deploy Cloudflare Pages",
                 "10 phút · không cấu hình build"),
        *bullets([
            f'Dán khoá thật vào {c("assets/js/config.js")}; bảo đảm toàn bộ tệp nằm ở thư mục '
            f'gốc repository (không lồng trong thư mục con).',
            f'Connect Git trên Cloudflare Pages — {b("Framework preset: None")}, để trống '
            f'Build command và Output directory.',
            f'Lấy domain vừa deploy dán vào Supabase → Authentication → URL Configuration '
            f'({b("Site URL")} và {b("Redirect URLs")}).',
        ]),
    ]))

    # ---- 3. SQL ----
    story.append(CondPageBreak(430))
    story.append(SectionHeader(3, "Bộ mã SQL chuẩn khởi tạo Database & RLS", "Cơ sở dữ liệu"))
    story.append(P("Chạy tuần tự trong SQL Editor của Supabase, đúng thứ tự 1 → 2 → 3. Toàn bộ "
                   "khối lệnh có thể chạy lại nhiều lần mà không phá dữ liệu cũ.", ST["lead"]))

    story.append(P('<font name="BVP-Semi" size="9.4" color="#111C2E">1 · Ba bảng dữ liệu chính</font>',
                   pdf_theme.S("sq1", fontSize=9.4, leading=13, spaceAfter=6)))
    story += code_block("""
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID REFERENCES auth.users(id) ON DELETE CASCADE PRIMARY KEY,
  email TEXT NOT NULL,
  role TEXT DEFAULT 'reader' CHECK (role IN ('admin', 'author', 'reader')),
  is_approved BOOLEAN DEFAULT FALSE,
  requested_author BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.stories (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  cover_url TEXT,
  author_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  status TEXT DEFAULT 'published' CHECK (status IN ('pending', 'published')),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.chapters (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  story_id UUID REFERENCES public.stories(id) ON DELETE CASCADE NOT NULL,
  chapter_number INT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE (story_id, chapter_number)
);
""")
    story.append(gap(15))

    story.append(CondPageBreak(462))
    story.append(P('<font name="BVP-Semi" size="9.4" color="#111C2E">2 · Hàm phân quyền & trigger '
                   'chống tự nâng quyền</font>',
                   pdf_theme.S("sq2", fontSize=9.4, leading=13, spaceAfter=6)))
    story += code_block("""
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin');
$$;

CREATE OR REPLACE FUNCTION public.can_manage_stories()
RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid()
                 AND (p.role = 'admin' OR (p.role = 'author' AND p.is_approved)));
$$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.profiles (id, email) VALUES (NEW.id, NEW.email::text)
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

CREATE OR REPLACE FUNCTION public.enforce_profiles_update()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF public.is_admin() THEN RETURN NEW; END IF;
  IF NEW.role IS DISTINCT FROM OLD.role
     OR NEW.is_approved IS DISTINCT FROM OLD.is_approved
     OR NEW.email IS DISTINCT FROM OLD.email THEN
    RAISE EXCEPTION 'Forbidden: cannot change role/is_approved/email';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS profiles_enforce_update ON public.profiles;
CREATE TRIGGER profiles_enforce_update BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.enforce_profiles_update();
""")
    story.append(gap(15))

    story.append(KeepTogether([
        P('<font name="BVP-Semi" size="9.4" color="#111C2E">3 · Bật RLS & làm mới schema cache</font>',
          pdf_theme.S("sq3", fontSize=9.4, leading=13, spaceAfter=6)),
        *code_block("""
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stories  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chapters ENABLE ROW LEVEL SECURITY;

-- Bắt buộc sau mỗi lần tạo/đổi bảng, nếu không API sẽ trả lỗi schema cache
NOTIFY pgrst, 'reload schema';
"""),
    ]))
    story.append(gap(9))
    story.append(callout([
        P(f'Thiếu dòng {c("NOTIFY pgrst")} là nguyên nhân phổ biến nhất của lỗi '
          f'{c("Could not find the table ... in the schema cache")} — bảng đã có trong '
          f'PostgreSQL nhưng PostgREST vẫn dùng bản đồ schema cũ.',
          pdf_theme.S("cs", fontSize=8.9, leading=13.6, textColor=SOFT)),
    ], kind="note", title="Đừng bỏ qua bước cuối"))

    # ---- 4. Nhật ký lỗi ----
    story.append(gap(15))
    story.append(CondPageBreak(400))
    story.append(SectionHeader(4, "Nhật ký lỗi thực tế & vận hành hàng ngày", "Khắc phục"))
    story.append(P("Ba lỗi dưới đây xuất hiện ở hầu hết lần dựng đầu tiên. Ghi lại nguyên nhân "
                   "gốc để không mất thời gian lần thứ hai.", ST["lead"]))
    story += data_table(
        ["Lỗi gặp phải", "Nguyên nhân", "Cách khắc phục dứt điểm"],
        [
            [f'<font name="JBM" size="7.8" color="#9E4520">Could not find the table<br/>'
             f'&nbsp;&nbsp;\'public.stories\' in the<br/>&nbsp;&nbsp;schema cache</font>',
             "Chưa chạy SQL tạo bảng hoặc cache API chưa cập nhật.",
             'Chạy SQL tạo bảng + RLS policies trong SQL Editor kèm lệnh '
             + c("NOTIFY pgrst, 'reload schema'") + '.'],
            [f'{b("Đăng ký xong bị kẹt chờ mail")}<br/>{muted("hoặc lỗi giới hạn gửi thư")}',
             'Supabase bật sẵn Confirm email (giới hạn 2 mail/giờ).',
             f'Vào Authentication → Providers → Email, tắt {b("Confirm email")} và bấm Save.'],
            [f'<font name="JBM" size="7.8" color="#9E4520">ERROR: P0001: Forbidden:<br/>'
             f'&nbsp;&nbsp;cannot change role/<br/>&nbsp;&nbsp;is_approved/email</font>',
             f'Trigger bảo mật chặn sửa {c("role")} khi {c("auth.uid()")} rỗng trong SQL Editor.',
             "Tạm tắt trigger, cấp quyền rồi bật lại ngay (xem snippet bên dưới)."],
        ],
        widths=[150, 130, CONTENT_W - 280],
        caption="Bảng tra lỗi nhanh")

    story.append(gap(9))
    story += code_block("""
-- Cấp quyền admin thủ công mà không bị trigger chặn
ALTER TABLE public.profiles DISABLE TRIGGER profiles_enforce_update;

UPDATE public.profiles SET role = 'admin', is_approved = true
WHERE email = 'admin@example.com';

ALTER TABLE public.profiles ENABLE TRIGGER profiles_enforce_update;
""", caption="Snippet · cấp quyền admin đầu tiên", keep=True)

    story.append(gap(14))
    story.append(KeepTogether([
        P('<font name="BVP-Semi" size="9.4" color="#111C2E">Vận hành hàng ngày</font>',
          pdf_theme.S("ops", fontSize=9.4, leading=13, spaceAfter=7)),
        two_col([
            ops_card("Đăng truyện", "Đăng nhập → Quản lý → tab Quản lý Truyện → Thêm truyện "
                                    "& chương."),
            ops_card("Duyệt tác giả", "Quản lý → tab Duyệt Tác giả → bấm Duyệt."),
            ops_card("Ẩn truyện", f'Sửa trạng thái truyện từ {c("published")} sang {c("pending")}.'),
            ops_card("Đọc chương", "Chuyển chương Trước/Sau; theme và cỡ chữ lưu ở localStorage, "
                                   "không ghi DB."),
        ], gapy=8),
    ]))

    story.append(CondPageBreak(100))
    story.append(KeepTogether([
        P('<font name="BVP-XBold" size="12.4" color="#111C2E">Checklist trước khi deploy</font>',
          pdf_theme.S("ck", fontSize=12.4, leading=16, spaceAfter=6)),
        checklist_list([
            "Đã chạy đủ 3 khối SQL và kết thúc bằng " + c("NOTIFY pgrst") + ".",
            "Đã tắt Confirm email ở Authentication → Providers → Email.",
            c("config.js") + " đã có PROJECT_URL và publishable key thật.",
            "Toàn bộ tệp nằm ở thư mục gốc repository, không lồng thư mục con.",
            "Domain Cloudflare đã thêm vào URL Configuration (Site + Redirect).",
            "Đã có tài khoản " + c("role = 'admin'") + " để duyệt yêu cầu tác giả.",
        ]),
    ]))

    # ==========================================================================
    # PHẦN II
    # ==========================================================================
    story.append(PageBreak())
    story.append(Divider("Phần II", "Bộ prompt chuẩn để tái sử dụng cho AI",
                         "4 bước · 8 prompt · dùng lại cho mọi dự án web tĩnh + Supabase"))
    story.append(gap(16))
    story.append(P("Lưu sẵn bộ prompt theo đúng trình tự dưới đây để dùng cho các dự án web tĩnh "
                   "kết nối Supabase tiếp theo, hoặc để nâng cấp tính năng trên GitHub. Mỗi "
                   "prompt là một khối độc lập — sao chép nguyên văn, chỉ thay phần trong "
                   + lamp("[ngoặc vuông]") + ".", ST["lead"]))

    story += prompt_group("Bước 1", "Phỏng vấn thiết kế",
                          "Chốt mọi ngóc ngách về luồng duyệt, bảo mật RLS và giao diện trước "
                          "khi viết một dòng code nào.",
                          [("Prompt 1", "Kích hoạt grill-me chốt kiến trúc",
                            """Hãy kích hoạt chế độ grill-me để phỏng vấn tôi từng câu một nhằm chốt toàn bộ thiết kế cho dự án [TÊN DỰ ÁN, vd: web đọc truyện chữ].

Bối cảnh kỹ thuật đã chốt:
- Frontend: HTML5, Tailwind CSS (CDN), JavaScript thuần (ES Modules) để deploy tĩnh lên Cloudflare Pages.
- Backend & Auth: Supabase (PostgreSQL + RLS, sử dụng PROJECT_URL và PUBLISHABLE_KEY).
- Nghiệp vụ cốt lõi: [MÔ TẢ NGẮN VAI TRÒ & LUỒNG CHÍNH].

Hãy hỏi tôi từng câu một kèm gợi ý lựa chọn (Recommendation) để làm rõ mọi ngóc ngách về luồng duyệt, bảo mật RLS và giao diện trước khi xuất ra file quytrinh.md.""",
                            "Mẹo: trả lời từng câu, đừng gộp — mỗi câu trả lời là một dòng trong "
                            "quytrinh.md sau này.")])
    story.append(gap(14))

    story += prompt_group("Bước 2", "Chốt hạ & xuất tài liệu",
                          "Kết thúc phỏng vấn, lấy về bộ SQL hoàn chỉnh và file quytrinh.md làm "
                          "nguồn sự thật cho toàn dự án.",
                          [("Prompt 2", "Dừng hỏi, xuất quytrinh.md & bộ RLS policies",
                            """Tất cả các điểm đều đã rõ ràng. Hãy chốt toàn bộ câu hỏi tại đây, xuất cho tôi bộ mã SQL hoàn chỉnh (tạo bảng, trigger bảo vệ quyền, RLS policies có sẵn DROP POLICY IF EXISTS) và tổng hợp toàn bộ quyết định kỹ thuật + cấu trúc thư mục + lộ trình viết code vào file quytrinh.md hoàn chỉnh (không chèn API key thật) để tôi lưu về máy.""",
                            "Điều kiện dừng: quytrinh.md phải nêu đủ 14 điểm đã chốt và không chứa "
                            "khoá thật.")])
    story.append(gap(14))

    story += prompt_group("Bước 3", "Chuỗi prompt sinh code",
                          "Chia nhỏ theo lớp tệp để Arena AI không bị đứt đoạn — chạy xong chặng "
                          "nào kiểm tra chặng đó.",
                          [
                              ("Prompt 3A", "Nền tảng kết nối & xác thực",
                               """Dựa trên tài liệu quytrinh.md đã chốt, hãy viết theo thứ tự từng phần. Trước tiên viết giúp tôi 2 file nền tảng:
1. assets/js/config.js: Khởi tạo Supabase JS v2 qua CDN (+esm) với biến giữ chỗ SUPABASE_URL và SUPABASE_PUBLISHABLE_KEY.
2. assets/js/auth.js: Các hàm signUp, signIn, signOut, getSession, getCurrentUser và dịch lỗi Supabase Auth sang tiếng Việt."""),
                              ("Prompt 3B", "Tầng dữ liệu, tiện ích & trang chủ",
                               """Tiếp tục dự án, hãy viết các module dùng chung (assets/js/api.js, utils.js, layout.js có chống XSS và escape ký tự tìm kiếm) cùng với trang chủ index.html + assets/js/home.js (hiển thị danh sách truyện published, tìm kiếm server-side ilike, phân trang 12 mục/trang)."""),
                              ("Prompt 3C", "Các trang nội dung & tài khoản",
                               """Viết tiếp các cặp file giao diện và logic cho:
1. story.html + assets/js/story.js (chi tiết truyện + danh sách chương).
2. read.html + assets/js/read.js (đọc nội dung tách đoạn, chuyển chương Trước/Sau, đổi màu nền và cỡ chữ lưu vào localStorage).
3. login.html + assets/js/login.js (đăng nhập/đăng ký) và profile.html + assets/js/profile.js (xem hồ sơ & nút gửi yêu cầu làm tác giả)."""),
                              ("Prompt 3D", "Trang quản trị & chốt sổ tài liệu",
                               """Hoàn thiện dự án với admin.html + assets/js/admin.js (trang quản lý dùng chung cho admin và tác giả đã duyệt: tab duyệt yêu cầu tác giả, CRUD truyện/chương, chuyển trạng thái published/pending), bổ sung đầy đủ hàm vào api.js và cập nhật lại danh sách file mới nhất vào quytrinh.md."""),
                          ])
    story.append(gap(14))

    story += prompt_group("Bước 4", "Giao việc cho AI Agent trên GitHub",
                          "Khi repo đã có code thật: để Agent đọc quytrinh.md, rà soát và mở rộng "
                          "tính năng trực tiếp trên repository.",
                          [
                              ("Prompt 4A", "Rà soát toàn bộ repo trước khi deploy",
                               """Hãy đọc file quytrinh.md và rà soát toàn bộ mã nguồn trong repository này giúp tôi. Kiểm tra cú pháp JS, đối chiếu import/export giữa các module, kiểm tra khớp ID giữa HTML và JS, và rà soát các lỗi edge-case (null check, escape ký tự đặc biệt). Nếu code đang nằm trong thư mục con, hãy dùng git mv đưa toàn bộ ra thư mục gốc để deploy trực tiếp lên Cloudflare Pages."""),
                              ("Prompt 4B", "Nâng cấp tính năng mới về sau",
                               """Hãy đọc file quytrinh.md và cấu trúc code hiện tại trong repo để nắm rõ schema database và quy tắc RLS. Tôi muốn bổ sung thêm tính năng [TÊN TÍNH NĂNG MỚI, vd: lọc theo thể loại / lưu lịch sử đọc bằng localStorage]. Hãy đề xuất phương án gọn nhẹ nhất không phá vỡ dữ liệu cũ, viết SQL cập nhật (nếu cần), chỉnh sửa các file liên quan và cập nhật lại quytrinh.md.""",
                               "Ràng buộc quan trọng: không phá vỡ dữ liệu cũ, không đổi schema theo "
                               "hướng phải migrate thủ công."),
                          ])

    # ---- bảng tra nhanh + checklist ----
    story.append(gap(20))
    story.append(CondPageBreak(230))
    story.append(P('<font name="BVP-XBold" size="14.5" color="#111C2E">Bảng tra nhanh bộ prompt</font>',
                   pdf_theme.S("qr", fontSize=14.5, leading=19, spaceAfter=8)))
    story += data_table(
        ["Bước", "Prompt", "Đầu ra kỳ vọng"],
        [
            ["1", "Prompt 1 · grill-me", "Chuỗi câu hỏi có gợi ý lựa chọn về luồng duyệt, RLS, UI"],
            ["2", "Prompt 2 · chốt hạ", "Bộ SQL hoàn chỉnh + quytrinh.md (không có khoá thật)"],
            ["3", "Prompt 3A → 3D", "18 tệp: config, auth, api, utils, layout và 6 cặp trang"],
            ["4", "Prompt 4A · 4B", "Repo đã chuẩn hoá thư mục, sẵn sàng deploy; hoặc tính năng mới"],
        ],
        widths=[44, 132, CONTENT_W - 176],
        zebra=True)

    # ---- kết ----
    story.append(gap(13))
    story.append(KeepTogether([Panel([
        P('<font name="BVP-Semi" size="7.4" color="#D9A24A">KẾT TÀI LIỆU · PHIÊN BẢN 1.0</font>',
          pdf_theme.S("endk", fontSize=7.4, leading=10, spaceAfter=5)),
        P('Bộ prompt này đủ để dựng lại toàn bộ hệ thống từ con số 0, hoặc để AI Agent '
          'tự nâng cấp nó trong vài phút.',
          pdf_theme.S("endb", fontSize=9.8, leading=14.6, textColor=WHITE, spaceAfter=8)),
        P(f'Biên tập từ {cdark("quytrinh.md")} và repository '
          f'{cdark("Thomas-dev-png/web_doc_truyen_final")} · cập nhật 29.12.2026. Nội dung kỹ thuật '
          f'giữ nguyên so với bản gốc.',
          pdf_theme.S("endc", fontSize=8.2, leading=12.6,
                      textColor=colors.HexColor("#9FB0C4"))),
    ], bg=INK, border=None, radius=9, padx=16, pady=12)]))

    return story


# --------------------------------------------------------------------------
# Build: lặp tới khi số trang trong mục lục ổn định
# --------------------------------------------------------------------------
def build(path, entries=None):
    doc = HandbookDoc(path)
    doc.build(build_story(entries), canvasmaker=DocCanvas)
    return doc.toc_entries


PART_LABELS = ["Phần I · Quy trình", "Phần II · Bộ prompt"]


def labels_from_entries(entries, total):
    """Nhãn chân trang: suy ra từ trang bắt đầu của từng Phần."""
    parts = [(e[3], PART_LABELS[i] if i < len(PART_LABELS) else e[2])
             for i, e in enumerate([e for e in entries if e[0] == "part"])]
    labels = {}
    for page in range(1, total + 1):
        lab = "Mục lục"
        for start, name in parts:
            if page >= start:
                lab = name
        labels[page] = lab
    return labels


def main():
    tmp = OUT.replace(".pdf", ".tmp.pdf")
    entries = []
    for _ in range(6):
        new = build(tmp, entries)
        if new == entries:
            break
        entries = new

    total = len(pymupdf.open(tmp))
    pdf_theme.SECTION_LABELS.update(labels_from_entries(entries, total))
    build(OUT, entries)

    # Bookmark/outline của PDF (điều hướng ở thanh bên trình đọc)
    level_of = {"part": 1, "sec": 2, "step": 2}
    outline = []
    for kind, num, title, page in entries:
        label = title if kind == "part" else (f"{num}. {title}" if num else title)
        outline.append([level_of.get(kind, 3), label, page])
    doc = pymupdf.open(OUT)
    doc.set_toc(outline)
    fixed = OUT.replace(".pdf", ".fixed.pdf")
    doc.save(fixed, garbage=3, deflate=True)
    doc.close()
    os.replace(fixed, OUT)
    if os.path.exists(tmp):
        os.remove(tmp)
    print(f"Đã tạo: {OUT} · {total} trang · {len(entries)} mục lục")


if __name__ == "__main__":
    main()
