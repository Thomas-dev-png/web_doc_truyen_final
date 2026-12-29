"""
Design system cho tài liệu PDF "Cẩm nang xây dựng Web đọc truyện".

Gồm: đăng ký font (Be Vietnam Pro + JetBrains Mono), bảng màu, các style
Paragraph dùng chung, một số flowable tuỳ biến (Panel bo góc, Callout,
CodeBlock có tô màu cú pháp SQL, SectionHeader, badge bước) và phần trang
(header/footer, bìa, mục lục, đánh số trang "x / N").
"""

from __future__ import annotations

import os
import re
from xml.sax.saxutils import escape as _escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT, TA_CENTER, TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas as pdfcanvas
from reportlab.platypus import (BaseDocTemplate, Flowable, Frame, KeepTogether,
                                PageTemplate, Paragraph, Spacer, Table, TableStyle)
from reportlab.platypus.tableofcontents import TableOfContents

HERE = os.path.dirname(os.path.abspath(__file__))
FONT_DIR = os.path.join(HERE, ".build", "fonts")

# --------------------------------------------------------------------------
# Bảng màu
# --------------------------------------------------------------------------
INK        = colors.HexColor("#111C2E")   # xanh mực đậm (tiêu đề, nền tối)
INK_2      = colors.HexColor("#1B2C44")
BODY       = colors.HexColor("#2C333D")   # màu chữ nội dung
MUTED      = colors.HexColor("#767D89")
SOFT       = colors.HexColor("#4A5462")
ACCENT     = colors.HexColor("#B4532A")   # terracotta
ACCENT_2   = colors.HexColor("#D9A24A")   # amber vàng
SAGE       = colors.HexColor("#4F7A63")   # xanh rêu (thành công / gợi ý)
PLUM       = colors.HexColor("#6A4C7C")
PAPER      = colors.HexColor("#FAF6EE")   # nền giấy ấm
PAPER_2    = colors.HexColor("#F4EEDF")
CODE_BG    = colors.HexColor("#F6F1E7")
RULE       = colors.HexColor("#E3DAC8")
RULE_SOFT  = colors.HexColor("#EFE8DA")
WHITE      = colors.white

# --------------------------------------------------------------------------
# Font
# --------------------------------------------------------------------------
SANS = "BVP"
MONO = "JBM"
SANS_DISPLAY = "BVP-Black"


# tên file đích -> đường dẫn tương đối trong gói @expo-google-fonts/*
FONT_FILES = {
    "BeVietnamPro_300Light.ttf": "300Light/BeVietnamPro_300Light.ttf",
    "BeVietnamPro_400Regular.ttf": "400Regular/BeVietnamPro_400Regular.ttf",
    "BeVietnamPro_400Regular_Italic.ttf": "400Regular_Italic/BeVietnamPro_400Regular_Italic.ttf",
    "BeVietnamPro_500Medium.ttf": "500Medium/BeVietnamPro_500Medium.ttf",
    "BeVietnamPro_600SemiBold.ttf": "600SemiBold/BeVietnamPro_600SemiBold.ttf",
    "BeVietnamPro_700Bold.ttf": "700Bold/BeVietnamPro_700Bold.ttf",
    "BeVietnamPro_800ExtraBold.ttf": "800ExtraBold/BeVietnamPro_800ExtraBold.ttf",
    "BeVietnamPro_900Black.ttf": "900Black/BeVietnamPro_900Black.ttf",
    "JetBrainsMono_400Regular.ttf": "400Regular/JetBrainsMono_400Regular.ttf",
    "JetBrainsMono_500Medium.ttf": "500Medium/JetBrainsMono_500Medium.ttf",
    "JetBrainsMono_700Bold.ttf": "700Bold/JetBrainsMono_700Bold.ttf",
}

FONT_PACKAGES = ("@expo-google-fonts/be-vietnam-pro", "@expo-google-fonts/jetbrains-mono")


def ensure_fonts():
    """Bảo đảm có đủ file TTF. Nếu thiếu, tải gói font từ npm rồi trích ra."""
    missing = [f for f in FONT_FILES if not os.path.exists(os.path.join(FONT_DIR, f))]
    if not missing:
        return
    import shutil
    import subprocess
    import tarfile
    import tempfile

    os.makedirs(FONT_DIR, exist_ok=True)
    tmp = tempfile.mkdtemp(prefix="fonts-")
    src_root = os.path.join(tmp, "pkg")
    os.makedirs(src_root, exist_ok=True)
    try:
        subprocess.run(["npm", "pack", *FONT_PACKAGES, "--silent"], cwd=tmp,
                       check=True, stdout=subprocess.DEVNULL)
        for tgz in sorted(os.listdir(tmp)):
            if not tgz.endswith(".tgz"):
                continue
            with tarfile.open(os.path.join(tmp, tgz)) as tf:
                tf.extractall(src_root)
        for name, rel in FONT_FILES.items():
            src = os.path.join(src_root, "package", rel)
            if os.path.exists(src):
                shutil.copyfile(src, os.path.join(FONT_DIR, name))
        still = [f for f in FONT_FILES if not os.path.exists(os.path.join(FONT_DIR, f))]
        if still:
            raise RuntimeError("không tìm thấy " + ", ".join(still))
    except Exception as exc:  # pragma: no cover
        raise SystemExit(
            "Thiếu font trong docs/.build/fonts và không tải được từ npm "
            f"({exc}). Chạy: npm pack {' '.join(FONT_PACKAGES)} rồi trích các file "
            ".ttf vào docs/.build/fonts/.") from exc
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def _reg(name, filename):
    pdfmetrics.registerFont(TTFont(name, os.path.join(FONT_DIR, filename)))


ensure_fonts()

_reg("BVP",       "BeVietnamPro_400Regular.ttf")
_reg("BVP-It",    "BeVietnamPro_400Regular_Italic.ttf")
_reg("BVP-Light", "BeVietnamPro_300Light.ttf")
_reg("BVP-Med",   "BeVietnamPro_500Medium.ttf")
_reg("BVP-Semi",  "BeVietnamPro_600SemiBold.ttf")
_reg("BVP-Bold",  "BeVietnamPro_700Bold.ttf")
_reg("BVP-XBold", "BeVietnamPro_800ExtraBold.ttf")
_reg("BVP-Black", "BeVietnamPro_900Black.ttf")
_reg("JBM",       "JetBrainsMono_400Regular.ttf")
_reg("JBM-Med",   "JetBrainsMono_500Medium.ttf")
_reg("JBM-Bold",  "JetBrainsMono_700Bold.ttf")

pdfmetrics.registerFontFamily(
    "BVP", normal="BVP", bold="BVP-Bold", italic="BVP-It", boldItalic="BVP-Bold")
pdfmetrics.registerFontFamily(
    "JBM", normal="JBM", bold="JBM-Bold", italic="JBM", boldItalic="JBM-Bold")

# --------------------------------------------------------------------------
# Kích thước trang
# --------------------------------------------------------------------------
PAGE_W, PAGE_H = A4
LM, RM, TM, BM = 56, 56, 64, 62
CONTENT_W = PAGE_W - LM - RM


# --------------------------------------------------------------------------
# Style chữ
# --------------------------------------------------------------------------
def S(name, **kw):
    base = dict(fontName=SANS, fontSize=9.8, leading=15.6, textColor=BODY,
                alignment=TA_LEFT, spaceBefore=0, spaceAfter=0)
    base.update(kw)
    return ParagraphStyle(name, **base)


ST = {
    "body":    S("body", spaceAfter=7),
    "body_t":  S("body_t", spaceAfter=4),
    "lead":    S("lead", fontName="BVP-Light", fontSize=12.4, leading=20.4,
                 textColor=SOFT, spaceAfter=11),
    "h3":      S("h3", fontName="BVP-Bold", fontSize=11.4, leading=17, textColor=INK,
                 spaceBefore=9, spaceAfter=6),
    "h4":      S("h4", fontName="BVP-Semi", fontSize=10, leading=15.5, textColor=INK,
                 spaceBefore=6, spaceAfter=3),
    "bullet":  S("bullet", leftIndent=15, bulletIndent=2, spaceAfter=5.5,
                 bulletFontName="BVP-Bold", bulletFontSize=9.8, bulletColor=ACCENT),
    "label":   S("label", fontName="BVP-Semi", fontSize=7.6, leading=11,
                 textColor=ACCENT, spaceAfter=2),
    "caption": S("caption", fontName="BVP-It", fontSize=8.2, leading=12.6, textColor=MUTED),
    "small":   S("small", fontSize=8.8, leading=13.6, textColor=SOFT, spaceAfter=4),
    "mono":    S("mono", fontName=MONO, fontSize=8.1, leading=12.2, textColor=BODY),
    "table":   S("table", fontSize=8.5, leading=12.8, textColor=BODY),
    "table_h": S("table_h", fontName="BVP-Semi", fontSize=7.6, leading=11, textColor=WHITE),
    "chip":    S("chip", fontName="BVP-Med", fontSize=8, leading=11, textColor=SOFT),
}


# --------------------------------------------------------------------------
# Helper markup
# --------------------------------------------------------------------------
def esc(t):
    return _escape(str(t))


def b(t):
    return f'<font name="BVP-Bold" color="#111C2E">{t}</font>'


def acc(t):
    return f'<font name="BVP-Semi" color="#B4532A">{t}</font>'


def muted(t):
    return f'<font color="#767D89">{t}</font>'


def c(t):
    """Inline code (chip nền nhạt, không đệm khoảng trắng ở cuối)."""
    return (f'<font name="JBM" size="8.2" color="#1B2C44" backColor="#F2EBDD">'
            f'&nbsp;{esc(t)}</font>')


def lamp(t):
    """Đèn nhấn (highlight) cho placeholder trong prompt."""
    return f'<font name="BVP-Semi" color="#B4532A" backColor="#FBEFD9">{t}</font>'


ARROW_RE = re.compile("(\u2192|\u2194)")


def fixglyphs(text):
    """Be Vietnam Pro không có mũi tên — thay bằng ký tự của JetBrains Mono."""
    def sub(m):
        ch = m.group(1)
        pad = "&nbsp;" if ch == "\u2194" else ""
        return f'<font name="JBM">{pad}{ch}{pad}</font>'
    return ARROW_RE.sub(sub, text)


def P(text, style="body", **kw):
    return Paragraph(fixglyphs(text), ST[style] if isinstance(style, str) else style, **kw)


def bullets(items, style="bullet", mark="•"):
    return [Paragraph(fixglyphs(t), ST[style], bulletText=mark) for t in items]


# --------------------------------------------------------------------------
# Flowable: Panel bo góc
# --------------------------------------------------------------------------
class Panel(Flowable):
    """Khối bo góc chứa danh sách flowable con."""

    def __init__(self, content, bg=PAPER, border=RULE, radius=9, padx=15, pady=13,
                 accent=None, accent_w=3.2, width=None, flat_top=False, flat_bottom=False,
                 border_w=0.8):
        Flowable.__init__(self)
        self.content = [f for f in content if f is not None]
        self.bg, self.border, self.radius = bg, border, radius
        self.padx, self.pady = padx, pady
        self.accent, self.accent_w = accent, accent_w
        self.fixed_w = width
        self.flat_top, self.flat_bottom = flat_top, flat_bottom
        self.border_w = border_w
        self._heights = []

    def _inner_w(self, outer):
        extra = self.accent_w if self.accent else 0
        return outer - 2 * self.padx - extra

    def _offset_x(self):
        return self.padx + (self.accent_w + 4 if self.accent else 0)

    def _measure(self, inner_w):
        heights = []
        for f in self.content:
            _, h = f.wrap(inner_w, 10 ** 6)
            heights.append(h)
        return heights

    def wrap(self, aW, aH):
        self.width = self.fixed_w or aW
        inner = self._inner_w(self.width)
        self._heights = self._measure(inner)
        self._inner = inner
        self.height = sum(self._heights) + 2 * self.pady
        return (self.width, self.height)

    def split(self, aW, aH):
        inner = self._inner_w(self.fixed_w or aW)
        heights = self._measure(inner)
        room = aH - 2 * self.pady
        if room < 18:
            return []
        acc, k = 0.0, 0
        rest = list(self.content)
        for i, h in enumerate(heights):
            if acc + h > room:
                # nếu phần tử vượt chỗ là một Panel lồng nhau, tách luôn nó
                if isinstance(self.content[i], Panel) and i > 0:
                    sub = self.content[i].split(inner, room - acc)
                    if len(sub) == 2:
                        head = Panel(self.content[:i] + [sub[0]], self.bg, self.border,
                                     self.radius, self.padx, self.pady, self.accent,
                                     self.accent_w, self.fixed_w,
                                     flat_top=self.flat_top, flat_bottom=True)
                        tail = Panel([sub[1]] + self.content[i + 1:], self.bg, self.border,
                                     self.radius, self.padx, self.pady, self.accent,
                                     self.accent_w, self.fixed_w,
                                     flat_top=True, flat_bottom=self.flat_bottom)
                        return [head, tail]
                break
            acc += h
            k = i + 1
        if k == 0 or k == len(self.content):
            return []
        head = Panel(self.content[:k], self.bg, self.border, self.radius, self.padx,
                     self.pady, self.accent, self.accent_w, self.fixed_w,
                     flat_top=self.flat_top, flat_bottom=True)
        tail = Panel(self.content[k:], self.bg, self.border, self.radius, self.padx,
                     self.pady, self.accent, self.accent_w, self.fixed_w,
                     flat_top=True, flat_bottom=self.flat_bottom)
        return [head, tail]

    def draw(self):
        cv = self.canv
        r = self.radius
        w, h = self.width, self.height
        p = cv.beginPath()
        tl = 0 if self.flat_top else r
        tr = 0 if self.flat_top else r
        br = 0 if self.flat_bottom else r
        bl = 0 if self.flat_bottom else r
        p.moveTo(bl, 0)
        p.lineTo(w - br, 0)
        if br:
            p.arcTo(w - 2 * br, 0, w, 2 * br, startAng=270, extent=90)
        p.lineTo(w, h - tr)
        if tr:
            p.arcTo(w - 2 * tr, h - 2 * tr, w, h, startAng=0, extent=90)
        p.lineTo(tl, h)
        if tl:
            p.arcTo(0, h - 2 * tl, 2 * tl, h, startAng=90, extent=90)
        p.lineTo(0, bl)
        if bl:
            p.arcTo(0, 0, 2 * bl, 2 * bl, startAng=180, extent=90)
        p.close()

        if self.bg is not None:
            cv.setFillColor(self.bg)
        cv.setStrokeColor(self.border if self.border else colors.transparent)
        cv.setLineWidth(self.border_w)
        cv.drawPath(p, stroke=1 if self.border else 0, fill=1 if self.bg else 0)

        if self.accent:
            cv.saveState()
            cv.setFillColor(self.accent)
            top_inset = 0 if self.flat_top else 3
            bot_inset = 0 if self.flat_bottom else 3
            cv.roundRect(0, bot_inset, self.accent_w,
                         h - top_inset - bot_inset, self.accent_w / 2, stroke=0, fill=1)
            cv.restoreState()

        y = h - self.pady
        x = self._offset_x()
        for f, fh in zip(self.content, self._heights):
            f.drawOn(cv, x, y - fh)
            y -= fh


def callout(content, kind="info", title=None, fill=None):
    """Callout: info (rêu) · warn (hổ phách) · note (mận)."""
    palette = {
        "info": (SAGE,   colors.HexColor("#F4F7F2"), colors.HexColor("#DDE6DC")),
        "warn": (ACCENT_2, colors.HexColor("#FDF7EA"), colors.HexColor("#EFE1C4")),
        "note": (PLUM,   colors.HexColor("#F8F4F9"), colors.HexColor("#E7DCEA")),
        "hot":  (ACCENT, colors.HexColor("#FCF3EE"), colors.HexColor("#F0DCCF")),
    }
    bar, bg, bd = palette.get(kind, palette["info"])
    body = []
    if title:
        hexval = "#" + bar.hexval()[2:]
        body.append(P(f'<font name="BVP-Bold" size="8.8" color="{hexval}">{esc(title.upper())}</font>',
                      S("cot", fontSize=8.8, leading=13, spaceAfter=4)))
    body.extend(content if isinstance(content, (list, tuple)) else [content])
    return Panel(body, bg=fill or bg, border=bd, accent=bar, padx=15, pady=12, radius=8)


# --------------------------------------------------------------------------
# Code block có tô sáng cú pháp
# --------------------------------------------------------------------------
SQL_KEYWORDS = set("""
create or replace function returns language plpgsql sql stable immutable volatile
security definer invoker set search_path as begin end declare if then else elsif
raise exception notice return table select from where exists and or not null
primary key references on delete cascade update no action default check in unique
insert into values alter enable row level policy for using with to trigger after
before each grant execute notify policy drop add constraint index type boolean
text uuid int integer bigint timestamp with time zone now current_timestamp
gen_random_uuid auth uid public new old conflict do nothing distinct is true false
order by limit offset asc desc coalesce when case cast interval language body
sqlerrm message detail hint errcode
""".split())

TREE_RE = re.compile(r"(#.*)$")


SQL_TYPES = set("text uuid int integer bigint boolean timestamp json jsonb".split())
SQL_BUILTIN = set("now gen_random_uuid current_timestamp auth uid public pgrst".split())


def _sql_tokens(line):
    out = []
    for m in re.finditer(r"(--[^\n]*)|('(?:[^']|'')*')|(\b\d+\b)|([A-Za-z_][A-Za-z0-9_]*)|(\s+)|(.)", line):
        com, st, num, word, ws, other = m.groups()
        if com:
            out.append(f'<font color="#9B9284">{esc(com)}</font>')
        elif st:
            out.append(f'<font color="#4F7A63">{esc(st)}</font>')
        elif num:
            out.append(f'<font color="#B4532A">{num}</font>')
        elif word:
            low = word.lower()
            if low in SQL_BUILTIN:
                out.append(f'<font color="#3E6172">{word}</font>')
            elif low in SQL_TYPES:
                out.append(f'<font color="#4F7A63">{word}</font>')
            elif low in SQL_KEYWORDS:
                out.append(f'<font name="JBM-Bold" color="#9E4520">{word}</font>')
            else:
                out.append(f'<font color="#3A4653">{esc(word)}</font>')
        elif ws:
            out.append(ws.replace(" ", "&nbsp;").replace("\t", "&nbsp;" * 2))
        else:
            out.append(f'<font color="#8A7F70">{esc(other)}</font>')
    return "".join(out)


def _tree_line(line):
    m = TREE_RE.search(line)
    if not m:
        return esc(line).replace(" ", "&nbsp;")
    code, comment = line[:m.start(1)], m.group(1)
    return (esc(code).replace(" ", "&nbsp;") +
            f'<font color="#9B9284">{esc(comment)}</font>')


def _plain_line(line):
    return esc(line).replace(" ", "&nbsp;") if line.strip() else "&nbsp;"


def code_block(code, lang="sql", caption=None, width=CONTENT_W, keep=False,
               size=8.0, leading=12.4):
    """Trả về list flowable: (caption?) + bảng code một cột, mỗi dòng một row
    để có thể ngắt trang tự nhiên."""
    lines = code.strip("\n").split("\n")
    para_style = S("code", fontName=MONO, fontSize=size, leading=leading, textColor=BODY)
    rows = []
    for ln in lines:
        if lang == "sql":
            txt = _sql_tokens(ln) if ln.strip() else "&nbsp;"
        elif lang == "tree":
            txt = _tree_line(ln) if ln.strip() else "&nbsp;"
        else:
            txt = _plain_line(ln)
        rows.append([Paragraph(txt, para_style)])

    t = Table(rows, colWidths=[width])
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), CODE_BG),
        ("LINEBEFORE", (0, 0), (0, -1), 2.2, ACCENT_2),
        ("BOX", (0, 0), (-1, -1), 0.7, RULE),
        ("LEFTPADDING", (0, 0), (-1, -1), 13),
        ("RIGHTPADDING", (0, 0), (-1, -1), 12),
        ("TOPPADDING", (0, 0), (-1, -1), 0),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
        ("TOPPADDING", (0, 0), (-1, 0), 4),
        ("BOTTOMPADDING", (0, -1), (-1, -1), 4),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ]))
    out = []
    if caption:
        tag = ("&nbsp;&nbsp;<font name=\"JBM\" size=\"7\" color=\"#767D89\">"
               + ("SQL" if lang == "sql" else "TXT") + "</font>")
        out.append(P(f'<font name="BVP-Semi" size="7.6" color="#B4532A">{caption.upper()}</font>'
                     + tag, S("cap", fontSize=7.6, leading=10, spaceAfter=4)))
    if keep:
        from reportlab.platypus import KeepTogether
        return [KeepTogether(out + [t])]
    out.append(t)
    return out


# --------------------------------------------------------------------------
# Tiêu đề mục + badge
# --------------------------------------------------------------------------
class SectionHeader(Flowable):
    def __init__(self, number, title, kicker=None, width=CONTENT_W):
        Flowable.__init__(self)
        self.number, self.title, self.kicker = number, title, kicker
        self.width = width
        self.pad_top, self.pad_bottom = 4, 4
        self._toc = ("sec", number, title)

    def wrap(self, aW, aH):
        self.width = aW
        self.h_kicker = 13 if self.kicker else 0
        max_w = aW - 78
        size = 21.0
        while size > 14.5 and pdfmetrics.stringWidth(self.title, "BVP-XBold", size) > max_w:
            size -= 0.5
        self.title_size = size
        self.h_title = self.title_size * 1.22
        self.height = self.pad_top + self.h_kicker + self.h_title + 16
        return (self.width, self.height)

    def draw(self):
        cv = self.canv
        w = self.width
        y = self.height
        y -= self.pad_top

        # số mục lớn, mờ
        cv.saveState()
        cv.setFont(SANS_DISPLAY, 46)
        cv.setFillColor(colors.HexColor("#EFE6D3"))
        cv.drawRightString(w, y - 40, f"{self.number:02d}")
        cv.restoreState()

        if self.kicker:
            cv.saveState()
            cv.setFont("BVP-Semi", 7.8)
            cv.setFillColor(ACCENT)
            cv.drawString(0, y - 9, self.kicker.upper(), charSpace=1.5)
            cv.restoreState()
            y -= self.h_kicker

        cv.saveState()
        cv.setFont("BVP-XBold", self.title_size)
        cv.setFillColor(INK)
        cv.drawString(0, y - self.title_size * 0.95, self.title)
        cv.restoreState()
        y -= self.h_title

        cv.setStrokeColor(RULE)
        cv.setLineWidth(0.9)
        cv.line(0, y - 2, w, y - 2)
        cv.setStrokeColor(ACCENT)
        cv.setLineWidth(2.2)
        cv.line(0, y - 2, 46, y - 2)




class Divider(Flowable):
    """Dải phân cách Phần I / Phần II."""

    def __init__(self, kicker, title, note=None, width=CONTENT_W):
        Flowable.__init__(self)
        self.kicker, self.title, self.note = kicker, title, note
        self.width = width
        self._toc = ("part", None, title)

    def wrap(self, aW, aH):
        self.width = aW
        self.height = 74 if not self.note else 92
        return (self.width, self.height)

    def draw(self):
        cv, w, h = self.canv, self.width, self.height
        cv.saveState()
        cv.setFillColor(INK)
        cv.roundRect(0, 0, w, h, 10, stroke=0, fill=1)
        # vòng cung trang trí
        cv.setStrokeColor(colors.Color(1, 1, 1, alpha=0.10))
        cv.setLineWidth(1)
        for i, rr in enumerate((70, 96, 122)):
            cv.circle(w - 30, h * 0.5, rr, stroke=1, fill=0)
        cv.setFillColor(ACCENT_2)
        cv.roundRect(0, 0, 4.2, h, 2, stroke=0, fill=1)
        cv.restoreState()

        cv.saveState()
        cv.setFillColor(ACCENT_2)
        cv.setFont("BVP-Semi", 8)
        cv.drawString(20, h - 24, self.kicker.upper(), charSpace=1.6)
        cv.setFillColor(WHITE)
        cv.setFont("BVP-XBold", 17)
        cv.drawString(20, h - 46, self.title)
        if self.note:
            cv.setFillColor(colors.HexColor("#AFC0D2"))
            cv.setFont("BVP-Light", 9)
            cv.drawString(20, h - 64, self.note)
        cv.restoreState()




class StepNode(Flowable):
    """Chấm tròn đánh số cho trục lộ trình."""

    def __init__(self, num, size=24):
        Flowable.__init__(self)
        self.num, self.size = num, size

    def wrap(self, aW, aH):
        return (self.size, self.size)

    def draw(self):
        cv = self.canv
        cv.setFillColor(PAPER)
        cv.setStrokeColor(ACCENT_2)
        cv.setLineWidth(1.4)
        cv.circle(self.size / 2, self.size / 2, self.size / 2 - 1, stroke=1, fill=1)
        cv.setFillColor(ACCENT)
        cv.setFont("BVP-Bold", 10)
        cv.drawCentredString(self.size / 2, self.size / 2 - 3.6, str(self.num))




class ArchFlow(Flowable):
    """Sơ đồ luồng dữ liệu mức cao: 4 khối, không có máy chủ trung gian."""

    def __init__(self, nodes, width=CONTENT_W, height=74):
        Flowable.__init__(self)
        self.nodes = nodes
        self.width = width
        self.height = height

    def wrap(self, aW, aH):
        self.width = aW
        return (self.width, self.height)

    def draw(self):
        cv = self.canv
        n = len(self.nodes)
        gap = 19
        bw = (self.width - gap * (n - 1)) / n
        y0, bh = 0, self.height
        for i, (label, title, sub) in enumerate(self.nodes):
            x = i * (bw + gap)
            cv.setFillColor(WHITE)
            cv.setStrokeColor(RULE)
            cv.setLineWidth(0.8)
            cv.roundRect(x, y0, bw, bh, 7, stroke=1, fill=1)
            cv.setFillColor(ACCENT)
            cv.setFont("BVP-Semi", 6.4)
            cv.drawString(x + 9, y0 + bh - 15, label.upper(), charSpace=0.9)
            cv.setFillColor(INK)
            cv.setFont("BVP-Bold", 8.6)
            cv.drawString(x + 9, y0 + bh - 30, title)
            cv.setFillColor(MUTED)
            cv.setFont("BVP", 7)
            for j, line in enumerate(sub):
                cv.drawString(x + 9, y0 + bh - 43 - j * 9.6, line)
            if i < n - 1:
                ax0 = x + bw + 3
                ax1 = x + bw + gap - 3
                ay = y0 + bh / 2
                cv.setStrokeColor(ACCENT_2)
                cv.setLineWidth(1.1)
                cv.line(ax0, ay, ax1 - 3, ay)
                cv.setFillColor(ACCENT_2)
                pth = cv.beginPath()
                pth.moveTo(ax1, ay)
                pth.lineTo(ax1 - 4.6, ay + 2.6)
                pth.lineTo(ax1 - 4.6, ay - 2.6)
                pth.close()
                cv.drawPath(pth, stroke=0, fill=1)


# --------------------------------------------------------------------------
# Bảng dữ liệu
# --------------------------------------------------------------------------
def data_table(header, rows, widths, caption=None, zebra=True, head_bg=INK,
               align_center_cols=()):
    data = [[Paragraph(fixglyphs(h), ST["table_h"]) for h in header]]
    for r in rows:
        data.append([Paragraph(fixglyphs(cell), ST["table"]) if isinstance(cell, str) else cell
                     for cell in r])
    t = Table(data, colWidths=widths, repeatRows=1)
    style = [
        ("BACKGROUND", (0, 0), (-1, 0), head_bg),
        ("TEXTCOLOR", (0, 0), (-1, 0), WHITE),
        ("LEFTPADDING", (0, 0), (-1, -1), 9),
        ("RIGHTPADDING", (0, 0), (-1, -1), 9),
        ("TOPPADDING", (0, 0), (-1, -1), 7),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LINEBELOW", (0, 1), (-1, -1), 0.6, RULE),
        ("LINEAFTER", (0, 0), (-2, -1), 0.6, RULE_SOFT),
        ("BOX", (0, 0), (-1, -1), 0.7, RULE),
        ("TOPPADDING", (0, 0), (-1, 0), 8),
        ("BOTTOMPADDING", (0, 0), (-1, 0), 8),
    ]
    if zebra:
        for i in range(1, len(data)):
            if i % 2 == 1:
                style.append(("BACKGROUND", (0, i), (-1, i), colors.HexColor("#FBF8F2")))
    t.setStyle(TableStyle(style))
    out = []
    if caption:
        out.append(P(f'<font name="BVP-Semi" size="7.6" color="#B4532A">{caption.upper()}</font>',
                     S("cap2", fontSize=7.6, leading=10, spaceAfter=4)))
    out.append(t)
    return out




# --------------------------------------------------------------------------
# Mục lục tự vẽ (dot leader, phân cấp Phần / Mục / Bước)
# --------------------------------------------------------------------------
class TocList(Flowable):
    def __init__(self, entries, width=CONTENT_W):
        Flowable.__init__(self)
        self.entries = entries or []
        self.width = width

    def _row_h(self, kind):
        return {"part": 27, "sec": 20, "step": 16.5}.get(kind, 20)

    def wrap(self, aW, aH):
        self.width = aW
        h = 0
        for i, (kind, num, title, page) in enumerate(self.entries):
            if kind == "part" and i:
                h += 11
            h += self._row_h(kind)
        self.height = max(h, 1)
        return (self.width, self.height)

    def draw(self):
        cv, w = self.canv, self.width
        y = self.height
        for i, (kind, num, title, page) in enumerate(self.entries):
            if kind == "part" and i:
                y -= 11
            rh = self._row_h(kind)
            base = y - rh + (7.5 if kind == "part" else 6)
            if kind == "part":
                cv.setFillColor(ACCENT_2)
                cv.rect(0, base - 1.4, 3, 11, stroke=0, fill=1)
                label = title.upper()
                cv.setFont("BVP-Bold", 10)
                size = 10
                x0 = 11
                page_txt = str(page or "")
                cv.setFillColor(INK)
                cv.drawString(x0, base, label)
                lab_w = cv.stringWidth(label, "BVP-Bold", size)
                cv.setFont("BVP-Bold", 9)
                cv.setFillColor(INK)
                cv.drawRightString(w, base, page_txt)
                self._dots(cv, x0 + lab_w + 6, w - 16, base + 2.4, "#CFC3AC", 1.0)
            elif kind == "sec":
                label = f"{num}. {title}" if num else title
                cv.setFillColor(INK)
                cv.setFont("BVP-Semi", 9.4)
                cv.drawString(0, base, label)
                lab_w = cv.stringWidth(label, "BVP-Semi", 9.4)
                cv.setFillColor(SOFT)
                cv.setFont("JBM", 8.2)
                cv.drawRightString(w, base, str(page or ""))
                self._dots(cv, lab_w + 6, w - 14, base + 2, "#DBD0BA", 0.95)
            else:
                cv.setFillColor(SOFT)
                cv.setFont("BVP", 8.6)
                cv.drawString(16, base, title)
                lab_w = 16 + cv.stringWidth(title, "BVP", 8.6)
                cv.setFillColor(MUTED)
                cv.setFont("JBM", 8)
                cv.drawRightString(w, base, str(page or ""))
                self._dots(cv, lab_w + 6, w - 13, base + 2, "#E3DACA", 0.9)
            y -= rh

    @staticmethod
    def _dots(cv, x0, x1, y, color, r):
        if x1 - x0 < 12:
            return
        cv.saveState()
        cv.setFillColor(colors.HexColor(color))
        x = x0
        while x < x1 - 2:
            cv.circle(x, y, r, stroke=0, fill=1)
            x += 4.4
        cv.restoreState()


# --------------------------------------------------------------------------
# Trang trí trang
# --------------------------------------------------------------------------
def _draw_page_furniture(cv, page_no, total, section_label):
    # header
    cv.saveState()
    cv.setFillColor(ACCENT_2)
    cv.roundRect(LM, PAGE_H - TM + 24, 14, 3.2, 1.6, stroke=0, fill=1)
    cv.setFillColor(MUTED)
    cv.setFont("BVP-Semi", 7.2)
    cv.drawString(LM + 21, PAGE_H - TM + 22.5, "CẨM NANG XÂY DỰNG WEB ĐỌC TRUYỆN",
                  charSpace=1.3)
    cv.setFont("JBM", 7.2)
    cv.setFillColor(colors.HexColor("#A9A08F"))
    cv.drawRightString(PAGE_W - RM, PAGE_H - TM + 22.5, "v1.0 · 2026")
    cv.setStrokeColor(RULE_SOFT)
    cv.setLineWidth(0.7)
    cv.line(LM, PAGE_H - TM + 15, PAGE_W - RM, PAGE_H - TM + 15)
    cv.restoreState()

    # footer
    cv.saveState()
    cv.setStrokeColor(RULE_SOFT)
    cv.setLineWidth(0.7)
    cv.line(LM, BM - 22, PAGE_W - RM, BM - 22)
    cv.setFillColor(MUTED)
    cv.setFont("JBM", 7.2)
    cv.drawString(LM, BM - 34, "Thomas-dev-png / web_doc_truyen_final")
    cv.drawRightString(PAGE_W - RM, BM - 34, f"Trang {page_no} / {total}")
    cv.setFillColor(ACCENT)
    cv.setFont("BVP-Semi", 7.2)
    cv.drawCentredString(PAGE_W / 2, BM - 34, section_label.upper(), charSpace=1.2)
    cv.restoreState()


SECTION_LABELS = {}


class HandbookDoc(BaseDocTemplate):
    def __init__(self, filename, **kw):
        BaseDocTemplate.__init__(self, filename, pagesize=A4,
                                 leftMargin=LM, rightMargin=RM,
                                 topMargin=TM, bottomMargin=BM,
                                 title="Cẩm nang xây dựng Web đọc truyện & bộ prompt chuẩn",
                                 author="Thomas-dev-png",
                                 subject="Quy trình triển khai Supabase + GitHub + Cloudflare Pages",
                                 creator="Arena.ai",
                                 **kw)
        frame = Frame(LM, BM, CONTENT_W, PAGE_H - TM - BM,
                      leftPadding=0, rightPadding=0, topPadding=0, bottomPadding=0,
                      id="body")
        self.addPageTemplates([PageTemplate(id="body", frames=[frame])])
        self.current_part = "GIỚI THIỆU"
        self.toc_entries = []

    def afterFlowable(self, flowable):
        toc = getattr(flowable, "_toc", None)
        if toc:
            kind, num, title = toc[0], toc[1], toc[2]
            self.toc_entries.append((kind, num, title, self.page))


class DocCanvas(pdfcanvas.Canvas):
    """Canvas đánh số trang kiểu 'x / N' + vẽ header/footer."""

    def __init__(self, *a, **kw):
        pdfcanvas.Canvas.__init__(self, *a, **kw)
        self._saved_page_states = []

    def showPage(self):
        self._saved_page_states.append(dict(self.__dict__))
        self._startPage()

    def save(self):
        total = len(self._saved_page_states)
        for state in self._saved_page_states:
            self.__dict__.update(state)
            if self._pageNumber == 1:
                draw_cover(self)
            else:
                _draw_page_furniture(self, self._pageNumber, total,
                                     SECTION_LABELS.get(self._pageNumber, ""))
            pdfcanvas.Canvas.showPage(self)
        pdfcanvas.Canvas.save(self)


# --------------------------------------------------------------------------
# Bìa
# --------------------------------------------------------------------------
def draw_cover(cv):
    w, h = PAGE_W, PAGE_H
    cv.saveState()
    cv.linearGradient(0, h, 0, 0, (colors.HexColor("#0A1422"), colors.HexColor("#1E334C")),
                      extend=True)
    cv.restoreState()

    # lưới điểm mờ góc phải trên
    cv.saveState()
    cv.setFillColor(colors.Color(1, 1, 1, alpha=0.09))
    x0, y0 = w - 214, h - 196
    for i in range(9):
        for j in range(7):
            cv.circle(x0 + i * 15, y0 + j * 15, 0.85, stroke=0, fill=1)
    cv.restoreState()

    # vòng cung dưới phải
    cv.saveState()
    for i, rr in enumerate((60, 92, 124, 156, 188)):
        cv.setStrokeColor(colors.Color(0.85, 0.65, 0.29, alpha=0.18 - i * 0.028))
        cv.setLineWidth(0.9)
        cv.circle(w - 40, -30, rr, stroke=1, fill=0)
    cv.restoreState()

    # dải nhấn dọc theo khối tiêu đề
    cv.saveState()
    cv.setFillColor(ACCENT)
    cv.roundRect(LM, 402, 3.4, 156, 1.7, stroke=0, fill=1)
    cv.restoreState()

    # monogram: dải đánh dấu sách
    top = h - 134
    cv.saveState()
    cv.setFillColor(ACCENT_2)
    pth = cv.beginPath()
    pth.moveTo(LM, top)
    pth.lineTo(LM + 24, top)
    pth.lineTo(LM + 24, top + 30)
    pth.lineTo(LM + 12, top + 22)
    pth.lineTo(LM, top + 30)
    pth.close()
    cv.drawPath(pth, stroke=0, fill=1)
    cv.restoreState()

    cv.saveState()
    cv.setFillColor(colors.HexColor("#C9D4E2"))
    cv.setFont("BVP-Semi", 8)
    cv.drawString(LM + 36, top + 10, "CẨM NANG KỸ THUẬT", charSpace=2.2)
    cv.restoreState()

    # khối tiêu đề
    x = LM + 18
    y = h - 300
    cv.saveState()
    cv.setFillColor(WHITE)
    cv.setFont("BVP-XBold", 34)
    cv.drawString(x, y, "CẨM NANG XÂY DỰNG")
    cv.drawString(x, y - 42, "WEB ĐỌC TRUYỆN")
    cv.restoreState()

    cv.saveState()
    cv.setFillColor(ACCENT_2)
    cv.roundRect(x, y - 74, 54, 3.4, 1.7, stroke=0, fill=1)
    cv.restoreState()

    cv.saveState()
    cv.setFillColor(colors.HexColor("#BAC8D8"))
    cv.setFont("BVP-Light", 13.2)
    cv.drawString(x, y - 108, "Quy trình triển khai thực tế")
    cv.drawString(x, y - 128, "& bộ prompt chuẩn cho AI")
    cv.restoreState()

    # chips
    chips = ["Supabase", "Tailwind CSS", "JavaScript", "Cloudflare Pages", "GitHub"]
    cx = x
    cy = y - 178
    cv.saveState()
    cv.setFont("BVP-Med", 8.4)
    for chip in chips:
        tw = cv.stringWidth(chip, "BVP-Med", 8.4) + 22
        cv.setFillColor(colors.Color(1, 1, 1, alpha=0.06))
        cv.setStrokeColor(colors.Color(1, 1, 1, alpha=0.20))
        cv.setLineWidth(0.7)
        cv.roundRect(cx, cy, tw, 21, 10.5, stroke=1, fill=1)
        cv.setFillColor(colors.HexColor("#D6E0EC"))
        cv.drawString(cx + 11, cy + 6.4, chip)
        cx += tw + 7
    cv.restoreState()

    # mục lục tóm tắt trên bìa
    cv.saveState()
    cv.setFillColor(colors.HexColor("#7E93AA"))
    cv.setFont("BVP-Semi", 7.4)
    cv.drawString(x, 300, "TRONG TÀI LIỆU NÀY", charSpace=1.8)
    cv.restoreState()

    items = [("01", "Kiến trúc & bộ công cụ"), ("02", "Lộ trình 4 giai đoạn"),
             ("03", "SQL, RLS & nhật ký lỗi"), ("04", "Bộ prompt tái sử dụng")]
    cv.saveState()
    for i, (num, label) in enumerate(items):
        col = i % 2
        row = i // 2
        ix = x + col * 236
        iy = 268 - row * 28
        cv.setFillColor(ACCENT_2)
        cv.setFont("JBM", 8)
        cv.drawString(ix, iy, num)
        cv.setFillColor(colors.HexColor("#D6E0EC"))
        cv.setFont("BVP-Med", 9.2)
        cv.drawString(ix + 20, iy, label)
    cv.restoreState()

    # mô tả ngắn
    cv.saveState()
    cv.setFillColor(colors.HexColor("#8C9FB4"))
    cv.setFont("BVP", 9)
    cv.drawString(x, 196,
                  "Tài liệu song song: kho prompt tái sử dụng cho AI, kèm nhật ký lỗi")
    cv.drawString(x, 181,
                  "thực tế khi dựng web trên Supabase + GitHub + Cloudflare Pages.")
    cv.restoreState()

    # chân bìa
    cv.saveState()
    cv.setStrokeColor(colors.Color(1, 1, 1, alpha=0.16))
    cv.setLineWidth(0.8)
    cv.line(LM, 118, w - RM, 118)
    cv.setFillColor(colors.HexColor("#8FA2B7"))
    cv.setFont("JBM", 7.6)
    cv.drawString(LM, 100, "PHIÊN BẢN 1.0  ·  29.12.2026")
    cv.drawRightString(w - RM, 100, "18 tệp nguồn  ·  8 prompt")
    cv.setFont("BVP-Semi", 7.6)
    cv.setFillColor(ACCENT_2)
    cv.drawString(LM, 82, "THOMAS-DEV-PNG / WEB_DOC_TRUYEN_FINAL", charSpace=1.4)
    cv.restoreState()


# --------------------------------------------------------------------------
# Mục lục
# --------------------------------------------------------------------------
def make_toc():
    toc = TableOfContents()
    toc.levelStyles = [
        ParagraphStyle(name="TOC0", fontName="BVP-Bold", fontSize=10.4, leading=20,
                       textColor=INK, spaceBefore=9, spaceAfter=1, leftIndent=0,
                       firstLineIndent=0, rightIndent=26),
        ParagraphStyle(name="TOC1", fontName="BVP", fontSize=9.2, leading=17,
                       textColor=SOFT, leftIndent=16, rightIndent=26,
                       spaceBefore=1, spaceAfter=0),
    ]
    toc.dotsMinLevel = 0
    return toc
