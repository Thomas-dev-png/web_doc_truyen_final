// ============================================================
// functions/api/ai-assistant.js — Decision #114: Trợ Lý AI An Toàn
// qua Cloudflare Pages Function (route POST /api/ai-assistant).
//
// Proxy bảo mật tới Google Gemini API: khóa GEMINI_API_KEY chỉ đọc từ
// biến môi trường phía server (context.env), tuyệt đối không lộ ra
// client — gửi lên Google qua header x-goog-api-key, không nằm trong URL.
//
// Bốn chế độ (mode): 'synopsis' | 'continue' | 'polish' | 'summarize'.
// Mọi lỗi (thiếu khóa, quá tải 429, timeout, JSON hỏng...) đều trả JSON
// { ok: false, error: <thông điệp thân thiện> } với status phù hợp —
// không bao giờ crash 500.
// ============================================================

const GEMINI_TIMEOUT_MS = 15000;
const MAX_TEXT_CHARS = 12000;
const DEFAULT_MODEL = 'gemini-2.5-flash';
const FALLBACK_MODEL = 'gemini-2.0-flash';
const FRIENDLY_ERROR = 'Trợ lý AI đang tạm nghỉ hoặc chưa cấu hình khóa API, vui lòng thử lại sau.';

// Lời nhắc hệ thống tiếng Việt theo từng chế độ — đúng văn phong tiểu
// thuyết mạng / tiên hiệp / kiếm hiệp / đô thị, tuyệt đối không emoji.
const MODE_PROMPTS = {
  synopsis: {
    temperature: 0.9,
    maxOutputTokens: 700,
    system: 'Bạn là biên tập viên văn án truyện chữ tiếng Việt giàu kinh nghiệm cho các thể loại tiên hiệp, kiếm hiệp, huyền huyễn, đô thị và ngôn tình. '
      + 'Hãy viết MỘT đoạn văn án (lời giới thiệu truyện) lôi cuốn khoảng 120-180 từ bằng tiếng Việt: mở đầu bằng móc câu hấp dẫn, gợi rõ xung đột và điểm khác biệt của truyện, kết thúc bằng lời mời đọc đầy hứa hẹn. '
      + 'Chỉ trả đoạn văn án, không tiêu đề, không lời dẫn, không dùng emoji.',
    buildUser: ({ title, genre, idea }) => [
      `Tên truyện: ${title || '(chưa có tên)'}`,
      `Thể loại: ${genre || '(chưa xác định)'}`,
      idea ? `Ý tưởng / nháp giới thiệu của tác giả:\n${idea}` : 'Tác giả chưa có nháp — hãy dựa vào tên truyện và thể loại để sáng tạo.',
      'Hãy viết văn án truyện khoảng 120-180 từ.',
    ].join('\n'),
  },
  continue: {
    temperature: 0.85,
    maxOutputTokens: 1400,
    system: 'Bạn là trợ lý bút pháp đồng hành cùng tác giả truyện chữ tiếng Việt (tiên hiệp, kiếm hiệp, huyền huyễn, đô thị, ngôn tình). '
      + 'Hãy viết tiếp ngay sau đoạn đang viết dở: giữ đúng giọng văn, ngôi kể, xưng hô và tên nhân vật; mạch truyện liền lạc, giàu hình ảnh, đối thoại tự nhiên. '
      + 'Viết 2-3 đoạn văn (khoảng 250-350 từ), chỉ trả phần viết tiếp, không lặp lại đoạn cũ, không chú thích, không dùng emoji.',
    buildUser: ({ text }) => `ĐOẠN ĐANG VIẾT DỞ (kết thúc đúng tại đây, hãy viết tiếp nối):\n---\n${text}\n---\nHãy viết tiếp 2-3 đoạn văn mạch lạc nối trực tiếp đoạn trên.`,
  },
  polish: {
    temperature: 0.6,
    maxOutputTokens: 1800,
    system: 'Bạn là biên tập viên văn học tiếng Việt. Hãy chuốt lại đoạn văn được gửi: sửa chính tả, ngắt câu cho mượt, làm giàu hình ảnh và nhịp điệu, nhưng giữ nguyên ý gốc, tên nhân vật, tình tiết và giọng văn của tác giả. '
      + 'Chỉ trả đoạn văn đã chuốt lại, không giải thích, không đặt tiêu đề, không dùng emoji.',
    buildUser: ({ text }) => `Đoạn văn cần biên tập:\n---\n${text}\n---\nHãy trả lại đoạn văn đã chuốt cho mượt mà và chuẩn chính tả tiếng Việt.`,
  },
  summarize: {
    temperature: 0.4,
    maxOutputTokens: 700,
    system: 'Bạn là trợ lý tóm tắt cho độc giả truyện chữ tiếng Việt. Hãy tóm tắt nội dung chương được gửi thành 3-4 gạch đầu dòng thật súc tích, dễ nắm bắt: mỗi gạch một dòng bắt đầu bằng dấu "- ", nêu rõ diễn biến và điểm nhấn quan trọng nhất của chương. '
      + 'Không thêm chi tiết ngoài nội dung chương, không lời dẫn đầu hay kết luận dài, không dùng emoji.',
    buildUser: ({ text }) => `Nội dung chương cần tóm tắt:\n---\n${text}\n---\nHãy tóm tắt thành 3-4 gạch đầu dòng, mỗi dòng bắt đầu bằng dấu "- ".`,
  },
};

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function friendlyError(status = 502) {
  return jsonResponse({ ok: false, error: FRIENDLY_ERROR }, status);
}

function failWith(message, status = 400) {
  return jsonResponse({ ok: false, error: message }, status);
}

// Chùm ký tự đầu vào giữ nguyên định dạng đoạn văn — chỉ cắt cứng ở mức
// tối đa cho phép để không vượt giới hạn của nhà cung cấp.
function sliceInput(value, max) {
  return String(value ?? '').slice(0, max);
}

async function callGemini(model, apiKey, systemPrompt, userPrompt, generationConfig, signal) {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig,
      }),
      signal,
    },
  );
  let data = null;
  try {
    data = await res.json();
  } catch { /* thân phản hồi không phải JSON — coi như rỗng bên dưới */ }
  const text = (data?.candidates?.[0]?.content?.parts || [])
    .map((part) => (typeof part?.text === 'string' ? part.text : ''))
    .join('')
    .trim();
  return { status: res.status, ok: res.ok, text };
}

export async function onRequestPost(context) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);
  try {
    const { request, env } = context;

    // Chỉ chấp nhận POST JSON (route onRequestPost đã chặn phương thức;
    // kiểm tra thêm Content-Type để tránh body lạ).
    const contentType = String(request.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('application/json')) {
      return failWith('Yêu cầu phải gửi dữ liệu dạng JSON.', 415);
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return failWith('Dữ liệu gửi lên không hợp lệ.', 400);
    }

    const mode = String(body?.mode || '');
    const prompt = MODE_PROMPTS[mode];
    if (!prompt) {
      return failWith('Chế độ trợ lý AI không hợp lệ.', 400);
    }

    const title = sliceInput(body?.title, 300).trim();
    const genre = sliceInput(body?.genre, 100).trim();
    const text = sliceInput(body?.text, MAX_TEXT_CHARS);
    const idea = sliceInput(body?.idea ?? body?.text, MAX_TEXT_CHARS);

    if (mode === 'synopsis') {
      if (!title && !idea.trim()) {
        return failWith('Hãy nhập tên truyện hoặc ý tưởng sơ bộ trước khi nhờ AI viết văn án.', 400);
      }
    } else if (!text.trim()) {
      return failWith('Chưa có nội dung để xử lý — hãy viết thêm rồi thử lại.', 400);
    }

    const apiKey = String(env?.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      return friendlyError(503);
    }

    const userPrompt = prompt.buildUser({ title, genre, text, idea });
    const generationConfig = {
      temperature: prompt.temperature,
      maxOutputTokens: prompt.maxOutputTokens,
    };
    // Model chính -> model dự phòng khi model chính không tồn tại (404);
    // quá tải 429 dùng chung hạn mức nên không thử model dự phòng.
    const models = [...new Set([String(env?.GEMINI_MODEL || '').trim() || DEFAULT_MODEL, FALLBACK_MODEL])];

    for (let i = 0; i < models.length; i += 1) {
      const result = await callGemini(models[i], apiKey, prompt.system, userPrompt, generationConfig, controller.signal);
      if (result.status === 404 && i < models.length - 1) continue;
      if (!result.ok) {
        return friendlyError(result.status === 429 ? 429 : 502);
      }
      if (!result.text) {
        return friendlyError(502);
      }
      return jsonResponse({ ok: true, mode, text: result.text }, 200);
    }
    return friendlyError(502);
  } catch (e) {
    // Timeout (AbortError) hoặc lỗi mạng: vẫn trả JSON thân thiện.
    if (e?.name === 'AbortError') return friendlyError(504);
    console.warn('[ai-assistant] Lỗi xử lý:', e);
    return friendlyError(502);
  } finally {
    clearTimeout(timer);
  }
}
