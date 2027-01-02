// ============================================================
// functions/api/ai-assistant.js — Decision #114 + #115 + #117: Trợ Lý AI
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
//
// Decision #115 (sửa 502 Bad Gateway trên bản live): tên model tĩnh dễ
// deprecated/không khả dụng với khóa mới nên hàm tự chọn model thông
// minh — thử lần lượt [env.GEMINI_MODEL, 'gemini-2.5-flash',
// 'gemini-3-flash-preview', 'gemini-2.5-flash-lite'], tất cả 404 thì
// GET /v1beta/models tự dò model Flash hỗ trợ generateContent đầu tiên.
// Lỗi upstream được ánh xạ thành thông báo tiếng Việt chi tiết theo mã
// Google (400 khóa không hợp lệ / 429 giới hạn / 403 chưa bật quyền /
// mã thực tế) thay vì thông báo chung chung; nội dung bị lọc an toàn
// (finishReason/blockReason SAFETY) báo rõ để người dùng sửa đoạn văn.
//
// Decision #117 (sửa 400 Bad Request trên bản live): payload dùng sai
// tên trường `system_instruction` (chuẩn v1beta là `systemInstruction`)
// cùng lỗi khóa còn khoảng trắng/dấu ngoặc thừa khi cấu hình trên
// Cloudflare khiến Google trả 400. Nay khóa luôn được làm sạch bằng
// trim + bỏ dấu ngoặc đầu/cuối, payload chỉ dùng trường chuẩn
// (systemInstruction + contents + generationConfig + safetySettings
// BLOCK_ONLY_HIGH), gặp 400/404 tự thử lần lượt chuỗi model ổn định
// rồi mới tới danh sách tự dò đã lọc loại trừ (embedding/imagen/veo/
// aqa/tts/image/robotics), và lỗi 400 cuối cùng kèm lý do rút gọn từ
// error.message của Google để dễ chẩn đoán.
// ============================================================

const GEMINI_TIMEOUT_MS = 15000;
// Giới hạn độ dài đầu vào theo chế độ (#117) — tránh vượt giới hạn token
// của model Flash nhỏ: tóm tắt chương được gửi tối đa ~18.000 ký tự,
// viết tiếp/chuốt văn/văn án tối đa ~8.000 ký tự.
const MODE_TEXT_LIMITS = { synopsis: 8000, continue: 8000, polish: 8000, summarize: 18000 };
// Danh sách model Flash ưu tiên (#117) — env.GEMINI_MODEL luôn đứng đầu
// khi được đặt; gặp 400/404 tự chuyển model tiếp theo trong danh sách,
// hết danh sách mới tự dò thêm qua GET /v1beta/models (đã lọc loại trừ).
const PREFERRED_MODELS = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-2.0-flash-lite', 'gemini-1.5-flash'];
const FRIENDLY_ERROR = 'Trợ lý AI đang tạm nghỉ hoặc chưa cấu hình khóa API, vui lòng thử lại sau.';
const API_KEY_INVALID_ERROR = 'Khóa API Gemini chưa hợp lệ, vui lòng kiểm tra lại GEMINI_API_KEY trên Cloudflare.';
const RATE_LIMIT_ERROR = 'Trợ lý AI đang chạm giới hạn lượt gọi miễn phí trong phút, vui lòng đợi 30 giây rồi thử lại.';
const FORBIDDEN_ERROR = 'Khóa API chưa được bật quyền truy cập Gemini API hoặc bị giới hạn khu vực.';
const SAFETY_ERROR = 'Nội dung bị bộ lọc an toàn của AI từ chối do có từ ngữ nhạy cảm, vui lòng sửa lại đoạn văn rồi thử lại.';
// Ngưỡng an toàn chỉ chặn mức cao (#115): tiểu thuyết mạng thường có cảnh
// bạo lực/tình cảm mạnh vừa phải — chặn cứng mặc định dễ từ chối oan,
// BLOCK_ONLY_HIGH giữ lại lớp bảo vệ nghiêm trọng nhất của Google.
const SAFETY_SETTINGS = [
  { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_ONLY_HIGH' },
  { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_ONLY_HIGH' },
  { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_ONLY_HIGH' },
  { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_ONLY_HIGH' },
];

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
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig,
        safetySettings: SAFETY_SETTINGS,
      }),
      signal,
    },
  );
  let data = null;
  try {
    data = await res.json();
  } catch { /* thân phản hồi không phải JSON — coi như rỗng bên dưới */ }
  const candidate = data?.candidates?.[0] || null;
  const text = (candidate?.content?.parts || [])
    .map((part) => (typeof part?.text === 'string' ? part.text : ''))
    .join('')
    .trim();
  return {
    status: res.status,
    ok: res.ok,
    text,
    finishReason: String(candidate?.finishReason || ''),
    blockReason: String(data?.promptFeedback?.blockReason || ''),
    errorMessage: String(data?.error?.message || ''),
    errorStatus: String(data?.error?.status || ''),
  };
}

// Lý do rút gọn từ error.message của Google (#117) — gộp khoảng trắng,
// cắt tối đa 120 ký tự để thông báo lỗi 400 vẫn gọn trên giao diện.
function shortGoogleReason(message) {
  const cleaned = String(message || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  return cleaned.length > 120 ? `${cleaned.slice(0, 117).trimEnd()}...` : cleaned;
}

// Ánh xạ lỗi upstream Google thành thông điệp tiếng Việt chi tiết (#115/#117)
// — giữ nguyên shape { ok: false, error } cho client.
function upstreamErrorResponse(result) {
  const detail = `${result.errorStatus || ''} ${result.errorMessage || ''}`;
  if (result.status === 400 && /API_KEY_INVALID|API key not valid/i.test(detail)) {
    return failWith(API_KEY_INVALID_ERROR, 400);
  }
  if (result.status === 400) {
    const reason = shortGoogleReason(result.errorMessage);
    return failWith(
      reason
        ? `Không thể kết nối máy chủ AI (mã 400: ${reason})`
        : 'Không thể kết nối máy chủ AI (mã 400), vui lòng thử lại sau.',
      400,
    );
  }
  if (result.status === 429) {
    return failWith(RATE_LIMIT_ERROR, 429);
  }
  if (result.status === 403) {
    return failWith(FORBIDDEN_ERROR, 403);
  }
  return failWith(`Không thể kết nối máy chủ AI (mã ${result.status}), vui lòng thử lại sau.`, 502);
}

// Kết quả một lần gọi Gemini -> Response cuối cho client (#115):
// bị lọc an toàn (prompt bị chặn hoặc candidate dừng vì SAFETY) báo rõ
// 422 để người dùng sửa đoạn văn; lỗi upstream ánh xạ chi tiết ở trên.
function geminiResultResponse(result, mode) {
  if (result.blockReason === 'SAFETY' || result.finishReason === 'SAFETY') {
    return failWith(SAFETY_ERROR, 422);
  }
  if (!result.ok) {
    return upstreamErrorResponse(result);
  }
  if (!result.text) {
    return friendlyError(502);
  }
  return jsonResponse({ ok: true, mode, text: result.text }, 200);
}

// Tự dò model (#115 + #117): gọi GET /v1beta/models rồi lọc lấy các model
// Flash hỗ trợ generateContent, loại bỏ mọi model embedding / imagen /
// veo / aqa / tts / image / robotics (gọi sai loại model là nguyên nhân
// 400 kinh điển) — chuỗi model dò được nối tiếp sau danh sách ưu tiên.
// Trả mảng rỗng khi không tìm được / lỗi mạng.
const DISCOVER_EXCLUDED = ['embedding', 'imagen', 'veo', 'aqa', 'tts', 'image', 'robotics'];
async function discoverGeminiFlashModels(apiKey, signal) {
  try {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
      method: 'GET',
      headers: { 'x-goog-api-key': apiKey },
      signal,
    });
    if (!res.ok) return [];
    let data = null;
    try { data = await res.json(); } catch { return []; }
    const models = Array.isArray(data?.models) ? data.models : [];
    return models
      .map((m) => ({
        name: String(m?.name || ''),
        methods: Array.isArray(m?.supportedGenerationMethods) ? m.supportedGenerationMethods : [],
      }))
      .filter((m) => /flash/i.test(m.name)
        && m.methods.includes('generateContent')
        && !DISCOVER_EXCLUDED.some((bad) => m.name.toLowerCase().includes(bad)))
      .map((m) => m.name.replace(/^models\//, ''));
  } catch (e) {
    console.warn('[ai-assistant] Tự dò model Gemini lỗi:', e);
    return [];
  }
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
    const textLimit = MODE_TEXT_LIMITS[mode] || 8000;
    const text = sliceInput(body?.text, textLimit);
    const idea = sliceInput(body?.idea ?? body?.text, 8000);

    if (mode === 'synopsis') {
      if (!title && !idea.trim()) {
        return failWith('Hãy nhập tên truyện hoặc ý tưởng sơ bộ trước khi nhờ AI viết văn án.', 400);
      }
    } else if (!text.trim()) {
      return failWith('Chưa có nội dung để xử lý — hãy viết thêm rồi thử lại.', 400);
    }

    // Làm sạch khóa (#117): bỏ khoảng trắng và dấu ngoặc kép thừa hay gặp
    // khi cấu hình biến môi trường trên Cloudflare — khóa "sạch" mới
    // không bị Google trả 400 API key not valid oan.
    const apiKey = String(env?.GEMINI_API_KEY || '').trim().replace(/^["']+|["']+$/g, '').trim();
    if (!apiKey) {
      return friendlyError(503);
    }

    const userPrompt = prompt.buildUser({ title, genre, text, idea });
    const generationConfig = {
      temperature: prompt.temperature,
      maxOutputTokens: prompt.maxOutputTokens,
    };
    // Tự chọn model (#115 + #117): thử lần lượt env.GEMINI_MODEL rồi chuỗi
    // model Flash ổn định; gặp 400 (tham số/model không hỗ trợ) hoặc 404
    // thì TỰ ĐỘNG thử model tiếp theo thay vì trả lỗi ngay. Hết chuỗi ưu
    // tiên mới tự dò thêm qua GET /v1beta/models (đã lọc loại trừ). Lỗi
    // 429/403 dùng chung khóa/hạn mức nên thông báo chi tiết ngay; nội
    // dung bị lọc an toàn cũng trả ngay vì đổi model không đổi kết quả.
    const envModel = String(env?.GEMINI_MODEL || '').trim();
    const preferredModels = [...new Set([envModel, ...PREFERRED_MODELS].filter(Boolean))];
    const triedModels = new Set();
    let lastResult = null;

    const attemptModels = async (models) => {
      for (const model of models) {
        if (triedModels.has(model)) continue;
        triedModels.add(model);
        const result = await callGemini(model, apiKey, prompt.system, userPrompt, generationConfig, controller.signal);
        if (result.blockReason === 'SAFETY' || result.finishReason === 'SAFETY') {
          return geminiResultResponse(result, mode);
        }
        if (result.ok && result.text) {
          return geminiResultResponse(result, mode);
        }
        if (!result.ok && result.status !== 400 && result.status !== 404) {
          return geminiResultResponse(result, mode);
        }
        lastResult = result; // 400/404 (hoặc 200 rỗng): thử model tiếp theo
      }
      return null;
    };

    const firstPass = await attemptModels(preferredModels);
    if (firstPass) return firstPass;

    const discoveredModels = await discoverGeminiFlashModels(apiKey, controller.signal);
    const secondPass = await attemptModels(discoveredModels);
    if (secondPass) return secondPass;

    if (lastResult && !lastResult.ok) return upstreamErrorResponse(lastResult);
    if (lastResult) return friendlyError(502);
    return failWith('Không thể kết nối máy chủ AI (mã 404), vui lòng thử lại sau.', 502);
  } catch (e) {
    // Timeout (AbortError) hoặc lỗi mạng: vẫn trả JSON thân thiện.
    if (e?.name === 'AbortError') return friendlyError(504);
    console.warn('[ai-assistant] Lỗi xử lý:', e);
    return friendlyError(502);
  } finally {
    clearTimeout(timer);
  }
}
