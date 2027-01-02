// ============================================================
// functions/api/ai-assistant.js — Decision #114 + #115 + #117 + #125-#127: Trợ Lý AI
// qua Cloudflare Pages Function (route POST /api/ai-assistant).
//
// Proxy bảo mật tới nhà cung cấp AI: GROQ_API_KEY là nguồn chính từ #125,
// GEMINI_API_KEY chỉ là dự phòng khi chưa cấu hình Groq (#114-#119, #126). Khóa chỉ đọc từ biến môi
// trường phía server (context.env), tuyệt đối không lộ ra client.
//
// Năm chế độ (mode): 'synopsis' | 'continue' | 'polish' | 'summarize' | 'pick_quote'.
// Decision #136 (thẻ trích dẫn trang đọc): 'pick_quote' trích nguyên văn
// 1-2 câu đắt nhất của chương (đầu ra khóa ~220 ký tự qua finalizeModeText);
// giữ nguyên chuỗi Groq #127 và quy tắc không fallback Gemini khi có khóa.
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
//
// Decision #118 (sửa 404 model trên bản live): Google trả tên model
// dạng "models/gemini-..." khi tự dò — ghép chuỗi thô vào endpoint tạo
// URL lặp ".../models/models/..." khiến mọi model đều 404. Nay mọi tên
// model (env, danh sách ưu tiên, tự dò) đều qua normalizeModelName()
// cắt tiền tố "models/" trước khi ghép URL; bước GET /v1beta/models
// lỗi HTTP được giữ lại error.message gốc để thông báo cuối nêu rõ
// nguyên nhân (khóa sai/chưa bật API) kèm tên model cuối cùng đã thử,
// thay vì lỗi 404 chung chung. Tự dò theo tối đa 3 trang, ưu tiên
// flash mới nhất: 2.5-flash -> 2.0-flash -> flash-latest -> 1.5-flash.
//
// Decision #119 (định tuyến qua Cloudflare AI Gateway): Google từ chối
// lời gọi thẳng từ Cloudflare Pages bằng "User location is not
// supported for the API use" — khi đã cấu hình GEMINI_GATEWAY_URL trên
// dashboard, mọi lời gọi (cả generateContent lẫn tự dò /models) đi qua
// endpoint account-scoped của AI Gateway (chuẩn hóa về đuôi
// /google-ai-studio/v1beta cho cả dạng api.cloudflare.com/.../ai/run
// lẫn gateway.ai.cloudflare.com/v1/...), kèm header cf-aig-gateway-id
// (GEMINI_GATEWAY_ID, mặc định 'taivancac-ai') và khóa qua cả ?key= lẫn
// x-goog-api-key; chưa cấu hình gateway thì fallback gọi thẳng Google.
//
// Decision #125 (chuyển nguồn chính sang Groq): Gemini chặn IP của
// Cloudflare Pages tại Việt Nam ("User location is not supported..."),
// nên khi có GROQ_API_KEY, trợ lý AI gọi Groq trước (OpenAI-compatible
// chat/completions; chuỗi llama-3.3-70b-versatile -> qwen/qwen3-32b ->
// llama-3.1-8b-instant; cắt khối <think> khỏi kết quả); Gemini kèm AI
// Gateway (#119) thành dự phòng cuối khi Groq lỗi/không cấu hình. Lỗi
// Groq 401/429 và thiếu cả hai khóa có thông báo tiếng Việt riêng.
//
// Decision #126 (xử lý quá tải 503 của Groq + ngắt fallback Gemini):
// chuỗi model đổi thành [llama-3.3-70b-versatile, llama-3.1-8b-instant,
// qwen/qwen3-32b, gemma2-9b-it] (8B lên vị trí 2 vì cực ổn định); mọi lỗi
// tạm thời (429/500/502/503/504/400/404) đều chuyển model tiếp theo.
// Khi ĐÃ có GROQ_API_KEY thì TUYỆT ĐỐI không fallback sang Gemini nữa
// (sẽ dính lỗi chặn vùng) — toàn chuỗi lỗi cuối 503 được nghỉ ~400ms
// thử lại đúng 1 nhịp rồi báo lỗi quá tải tiếng Việt; Gemini chỉ chạy
// khi groqKey trống.
//
// Decision #127 (cập nhật model Groq hiện hành + tự dò model sống):
// model gemma2-9b-it đã bị Groq khai tử (400 decommissioned của nó đè
// lỗi tạm thời của các model trước nó) nên chuỗi ưu tiên đổi thành
// [llama-3.3-70b-versatile, openai/gpt-oss-120b, openai/gpt-oss-20b,
// llama-3.1-8b-instant] (xóa hẳn gemma2-9b-it và qwen/qwen3-32b). Hết
// chuỗi ưu tiên — kể cả sau nhịp nghỉ 400ms thử lại khi lỗi cuối 503
// (#126) — mà vẫn thất bại và không phải 401 khóa sai, handler tự gọi
// GET /openai/v1/models, lọc bỏ model không sinh văn bản chat
// (whisper/orpheus/tts/guard/safeguard/moderation/vision) cùng các
// model đã thử, rồi thử tối đa 2 model khả dụng đầu tiên. Mọi quy tắc
// #126 giữ nguyên: cắt <think>, không fallback Gemini khi có groqKey,
// 401 dừng ngay.
// ============================================================

const GEMINI_TIMEOUT_MS = 15000;
// Giới hạn độ dài đầu vào theo chế độ (#117) — tránh vượt giới hạn token
// của model Flash nhỏ: tóm tắt chương được gửi tối đa ~18.000 ký tự,
// viết tiếp/chuốt văn/văn án tối đa ~8.000 ký tự.
const MODE_TEXT_LIMITS = { synopsis: 8000, continue: 8000, polish: 8000, summarize: 18000, pick_quote: 12000 };
// Danh sách model Flash ưu tiên (#117) — env.GEMINI_MODEL luôn đứng đầu
// khi được đặt; gặp 400/404 tự chuyển model tiếp theo trong danh sách,
// hết danh sách mới tự dò thêm qua GET /v1beta/models (đã lọc loại trừ).
const PREFERRED_MODELS = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-flash-latest', 'gemini-2.0-flash-lite', 'gemini-1.5-flash'];
// Groq — nguồn chính từ #125 (không chặn khu vực Cloudflare như Gemini):
// thử lần lượt chuỗi GROQ_MODELS hiện hành (#127: đã bỏ hoàn toàn
// gemma2-9b-it bị khai tử và qwen/qwen3-32b; env.GROQ_MODEL nếu đặt
// được thử trước chuỗi). Hết chuỗi ưu tiên mới tự dò model sống qua
// GET /openai/v1/models (#127).
const GROQ_CHAT_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODELS_URL = 'https://api.groq.com/openai/v1/models';
const GROQ_MODELS = ['llama-3.3-70b-versatile', 'openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'llama-3.1-8b-instant'];
// (#127) model không sinh văn bản chat thông thường — lọc khỏi kết quả
// tự dò; tối đa bấy nhiêu model tự dò được thử nối tiếp.
const GROQ_DISCOVER_EXCLUDED = ['whisper', 'orpheus', 'tts', 'guard', 'safeguard', 'moderation', 'vision'];
const GROQ_DISCOVER_MAX = 2;
const GROQ_KEY_INVALID_ERROR = 'Khóa API Groq chưa hợp lệ, vui lòng kiểm tra lại GROQ_API_KEY trên Cloudflare.';
const GROQ_RATE_LIMIT_ERROR = 'Trợ lý AI đang nhận nhiều yêu cầu, vui lòng thử lại sau vài giây.';
const NO_PROVIDER_KEY_ERROR = 'Chưa cấu hình GROQ_API_KEY trên máy chủ Cloudflare.';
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
  pick_quote: {
    temperature: 0.5,
    maxOutputTokens: 200,
    system: 'Bạn là biên tập viên trích dẫn cho truyện chữ tiếng Việt. Hãy chọn đúng 1 câu hoặc đoạn thoại/đoạn văn ấn tượng nhất trong nội dung chương được gửi. '
      + 'Chỉ trả nguyên văn câu/đoạn đó (giữ nguyên từng chữ của tác giả, tối đa 220 ký tự), không thêm lời dẫn, không giải thích, không bọc ngoặc kép bao ngoài, không dùng emoji.',
    buildUser: ({ text }) => `Nội dung chương:\n---\n${text}\n---\nHãy trích đúng một câu/đoạn đắt giá nhất, nguyên văn, tối đa 220 ký tự.`,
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

// Chuẩn hóa tên model (#118): Google trả name dạng "models/gemini-..."
// khi tự dò — luôn cắt tiền tố "models/" TRƯỚC khi ghép vào endpoint,
// tránh URL lặp ".../models/models/..." khiến Google trả 404 toàn bộ.
function normalizeModelName(raw) {
  return String(raw || '').trim().replace(/^models\//i, '');
}

function isApiKeyInvalidText(text) {
  return /API_KEY_INVALID|API key not valid/i.test(String(text || ''));
}

// Định tuyến Gemini qua Cloudflare AI Gateway (#119): Google từ chối
// các request xuất phát từ hạ tầng Cloudflare Pages ("User location is
// not supported for the API use") — khi dự án đã cấu hình
// GEMINI_GATEWAY_URL, mọi lời gọi Gemini đi qua endpoint account-scoped
// của Gateway kèm header cf-aig-gateway-id; chưa cấu hình thì fallback
// gọi thẳng Google như cũ, tuyệt đối không đổi shape response.
const DIRECT_GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
const DEFAULT_GATEWAY_ID = 'taivancac-ai';

// Làm sạch biến môi trường do người dùng dán trên dashboard Cloudflare
// (khoảng trắng / dấu ngoặc thừa / dấu gạch chéo cuối URL) — cùng phép
// làm sạch đã áp cho GEMINI_API_KEY từ #117.
function cleanEnvText(value, { stripTrailingSlashes = false } = {}) {
  let cleaned = String(value || '').trim().replace(/^["']+|["']+$/g, '').trim();
  if (stripTrailingSlashes) cleaned = cleaned.replace(/\/+$/, '');
  return cleaned;
}

// Chuẩn hóa URL gốc của AI Gateway về dạng kết thúc bằng
// "/google-ai-studio/v1beta" để nối tiếp "/models/<model>:generateContent":
// - api.cloudflare.com/client/v4/accounts/<id>/ai/run (hoặc .../ai):
//   thay đuôi thành /ai/gateway/google-ai-studio/v1beta;
// - gateway.ai.cloudflare.com/v1/<account>/<gateway>: nối đuôi còn thiếu;
// - đã có sẵn /google-ai-studio (kèm hay chưa kèm /v1beta): giữ nguyên,
//   chỉ bổ sung /v1beta nếu thiếu;
// - định dạng account-scoped khác từ dashboard: giữ nguyên gốc đã cho.
function resolveGatewayBaseUrl(gatewayUrl) {
  const base = cleanEnvText(gatewayUrl, { stripTrailingSlashes: true });
  if (!base) return DIRECT_GEMINI_BASE_URL;
  const lower = base.toLowerCase();
  if (lower.includes('api.cloudflare.com/client/v4/accounts/')) {
    let root = base;
    if (lower.endsWith('/ai/run')) root = base.slice(0, -'/ai/run'.length);
    else if (lower.endsWith('/ai')) root = base.slice(0, -'/ai'.length);
    const rootLower = root.toLowerCase();
    if (rootLower.includes('/google-ai-studio')) {
      return rootLower.endsWith('/v1beta') ? root : `${root}/v1beta`;
    }
    return `${root}/ai/gateway/google-ai-studio/v1beta`;
  }
  if (lower.includes('gateway.ai.cloudflare.com/v1/')) {
    if (!lower.includes('/google-ai-studio')) return `${base}/google-ai-studio/v1beta`;
    return lower.endsWith('/v1beta') ? base : `${base}/v1beta`;
  }
  return base;
}

// Route Gemini đầy đủ từ env: { baseUrl, gatewayId } — gatewayId chỉ gắn
// khi thực sự gọi qua Gateway (mặc định 'taivancac-ai' nếu để trống).
function resolveGatewayRoute(env) {
  const baseUrl = resolveGatewayBaseUrl(env?.GEMINI_GATEWAY_URL || '');
  const viaGateway = baseUrl !== DIRECT_GEMINI_BASE_URL;
  const gatewayId = cleanEnvText(env?.GEMINI_GATEWAY_ID || '');
  return { baseUrl, gatewayId: viaGateway ? (gatewayId || DEFAULT_GATEWAY_ID) : '' };
}

// Header cho mọi lời gọi Gemini: khóa qua x-goog-api-key (tương thích cả
// đường gọi thẳng lẫn qua Gateway) + cf-aig-gateway-id khi qua Gateway.
function geminiRequestHeaders(apiKey, gatewayId, extra = {}) {
  return {
    'x-goog-api-key': apiKey,
    ...(gatewayId ? { 'cf-aig-gateway-id': gatewayId } : {}),
    ...extra,
  };
}

// ---- Groq: nguồn chính từ #125 -------------------------------------------
// Groq không chặn IP Cloudflare tại Việt Nam như Gemini và phản hồi rất
// nhanh; API tương thích chuẩn OpenAI (chat/completions). Mọi kết quả
// đều cắt khối suy nghĩ <think>...</think> trước khi trả client.
function cleanGroqText(raw) {
  return String(raw ?? '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/i, '')
    .trim();
}

// (#136) Chốt đầu ra riêng cho pick_quote: cắt khối <think> còn sót (đường
// Gemini không qua cleanGroqText), gộp khoảng trắng, bỏ ngoặc kép bao ngoài
// và khóa tối đa ~220 ký tự tại biên câu/từ gần nhất.
function clampQuoteOutput(raw) {
  let t = String(raw ?? '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[“"‘']+/, '')
    .replace(/[”"’']+$/, '')
    .trim();
  if (t.length <= 220) return t;
  const cut = t.slice(0, 220);
  const lastStop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '), cut.lastIndexOf('… '));
  if (lastStop >= 80) return cut.slice(0, lastStop + 1).trim();
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace >= 80 ? cut.slice(0, lastSpace) : cut).trim();
}

// Áp chuẩn đầu ra theo mode trước khi trả client (#136): chỉ pick_quote
// bị khóa độ dài; các mode khác giữ nguyên văn bản như cũ.
function finalizeModeText(mode, text) {
  return mode === 'pick_quote' ? clampQuoteOutput(text) : text;
}

async function callGroq(model, apiKey, systemPrompt, userPrompt, generationConfig, signal) {
  const res = await fetch(GROQ_CHAT_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      temperature: generationConfig.temperature,
      max_tokens: generationConfig.maxOutputTokens,
    }),
    signal,
  });
  let data = null;
  try {
    data = await res.json();
  } catch { /* thân phản hồi không phải JSON — coi như rỗng bên dưới */ }
  return {
    status: res.status,
    ok: res.ok,
    model,
    text: cleanGroqText(data?.choices?.[0]?.message?.content || ''),
    errorMessage: String(data?.error?.message || ''),
    errorStatus: String(data?.error?.code || data?.error?.type || ''),
  };
}

// Tự dò model Groq đang hoạt động qua GET /openai/v1/models (#127):
// khi mọi model trong chuỗi ưu tiên đều lỗi (kể cả 400 decommissioned /
// 404 model đã biến mất), lấy danh sách model hiện có trên tài khoản
// Groq, loại các model không sinh văn bản chat (whisper/tts/guard/
// vision...) và các model đã thử, trả tối đa GROQ_DISCOVER_MAX model
// khả dụng đầu tiên (giữ nguyên thứ tự Groq trả về) để thử nối tiếp.
// Dò lỗi HTTP/mạng thì trả danh sách rỗng kèm reason — lỗi cuối vẫn bám
// theo kết quả chuỗi ưu tiên; riêng AbortError (timeout tổng) rethrow.
async function discoverGroqModels(apiKey, signal, excludeIds = new Set()) {
  const found = [];
  let reason = '';
  try {
    const res = await fetch(GROQ_MODELS_URL, {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}` },
      signal,
    });
    let data = null;
    try { data = await res.json(); } catch { /* thân phản hồi không phải JSON */ }
    if (!res.ok) {
      reason = String(data?.error?.message || `HTTP ${res.status}`);
      return { models: found, reason };
    }
    const items = Array.isArray(data?.data) ? data.data : [];
    for (const item of items) {
      const id = String(item?.id || '').trim();
      if (!id || excludeIds.has(id) || found.includes(id)) continue;
      const lower = id.toLowerCase();
      if (GROQ_DISCOVER_EXCLUDED.some((bad) => lower.includes(bad))) continue;
      found.push(id);
      if (found.length >= GROQ_DISCOVER_MAX) break;
    }
  } catch (e) {
    if (e?.name === 'AbortError') throw e;
    console.warn('[ai-assistant] Tự dò model Groq lỗi:', e);
    reason = String(e?.message || e || '');
  }
  return { models: found, reason };
}

async function callGemini(model, apiKey, systemPrompt, userPrompt, generationConfig, signal, route = { baseUrl: DIRECT_GEMINI_BASE_URL, gatewayId: '' }) {
  const cleanModel = normalizeModelName(model);
  const res = await fetch(
    `${route.baseUrl}/models/${encodeURIComponent(cleanModel)}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: geminiRequestHeaders(apiKey, route.gatewayId, { 'Content-Type': 'application/json' }),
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

// Ánh xạ lỗi upstream Google thành thông điệp tiếng Việt chi tiết (#115/#117/#118)
// — giữ nguyên shape { ok: false, error } cho client. Tham số extra mang
// model cuối cùng đã thử + lý do bước tự dò thất bại (nếu có) để thông
// báo 404/400 luôn nói rõ thử model nào và vì sao tự dò không cứu được.
function upstreamErrorResponse(result, extra = {}) {
  const detail = `${result.errorStatus || ''} ${result.errorMessage || ''} ${extra.discoveryReason || ''}`;
  if (result.status === 400 && isApiKeyInvalidText(detail)) {
    return failWith(API_KEY_INVALID_ERROR, 400);
  }
  const modelPart = extra.model ? ` - model: ${extra.model}` : '';
  if (result.status === 400) {
    const reason = shortGoogleReason(result.errorMessage);
    return failWith(
      reason
        ? `Không thể kết nối máy chủ AI (mã 400: ${reason})${modelPart}`
        : `Không thể kết nối máy chủ AI (mã 400${modelPart}), vui lòng thử lại sau.`,
      400,
    );
  }
  if (result.status === 429) {
    return failWith(RATE_LIMIT_ERROR, 429);
  }
  if (result.status === 403) {
    return failWith(FORBIDDEN_ERROR, 403);
  }
  const discReason = shortGoogleReason(extra.discoveryReason);
  return failWith(
    `Không thể kết nối máy chủ AI (mã ${result.status}${modelPart}), vui lòng thử lại sau.${discReason ? ` (Tự dò model lỗi: ${discReason})` : ''}`,
    502,
  );
}

// Lỗi Groq cuối cùng khi đã có groqKey — không bao giờ rơi sang Gemini
// (#126): 401 khóa sai / 429 quá tải / 5xx quá tải có câu riêng; còn
// lại kèm lý do rút gọn từ Groq + tên model cuối cùng đã thử (#127).
function groqFailureResponse(result) {
  if (!result) return friendlyError(502);
  if (result.status === 401) return failWith(GROQ_KEY_INVALID_ERROR, 401);
  if (result.status === 429) return failWith(GROQ_RATE_LIMIT_ERROR, 429);
  // (#126) 5xx của Groq thường là quá tải tạm thời ở giờ cao điểm.
  if (result.status === 500 || result.status === 502 || result.status === 503 || result.status === 504) {
    return failWith(`Máy chủ AI Groq đang quá tải tạm thời (mã ${result.status}), bạn vui lòng bấm thử lại sau vài giây.`, 502);
  }
  const reason = shortGoogleReason(result.errorMessage);
  const modelPart = result.model ? ` - model: ${result.model}` : '';
  if (result.status) {
    return failWith(
      reason
        ? `Không thể kết nối máy chủ AI (mã ${result.status}: ${reason})${modelPart}`
        : `Không thể kết nối máy chủ AI (mã ${result.status}${modelPart}), vui lòng thử lại sau.`,
      502,
    );
  }
  return friendlyError(502);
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
  return jsonResponse({ ok: true, mode, text: finalizeModeText(mode, result.text) }, 200); // (#136)
}

// Tự dò model (#115 + #117 + #118): gọi GET /v1beta/models (theo tối đa
// 3 trang qua nextPageToken) rồi lọc lấy các model Flash hỗ trợ
// generateContent, loại bỏ mọi model embedding / imagen / veo / aqa /
// tts / image / robotics (gọi sai loại model là nguyên nhân 400 kinh
// điển) — chuỗi model dò được nối tiếp sau danh sách ưu tiên. Tên model
// luôn qua normalizeModelName() cắt tiền tố "models/" (#118). Nếu bước
// GET lỗi HTTP, giữ lại error.message/status gốc của Google trong
// errorReason/errorStatus để thông báo cuối nêu rõ nguyên nhân thật
// (khóa sai, chưa bật Generative Language API...) thay vì che bằng 404.
const DISCOVER_EXCLUDED = ['embedding', 'imagen', 'veo', 'aqa', 'tts', 'image', 'robotics'];
// Thứ tự ưu tiên khi tự dò (#118): dòng flash mới nhất trước; các model
// flash còn lại xếp tiếp theo số phiên bản giảm dần.
const DISCOVER_PRIORITY = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-flash-latest', 'gemini-2.0-flash-lite', 'gemini-1.5-flash'];

function modelVersionScore(name) {
  const m = String(name || '').match(/gemini-(\d+)(?:\.(\d+))?/i);
  if (!m) return 0;
  return Number(m[1]) * 1000 + (Number(m[2]) || 0) * 10;
}

async function discoverGeminiFlashModels(apiKey, signal, route = { baseUrl: DIRECT_GEMINI_BASE_URL, gatewayId: '' }) {
  const found = [];
  let errorReason = '';
  let errorStatus = '';
  let pageToken = '';
  try {
    for (let page = 0; page < 3; page += 1) {
      const url = new URL(`${route.baseUrl}/models`);
      url.searchParams.set('key', apiKey);
      if (pageToken) url.searchParams.set('pageToken', pageToken);
      const res = await fetch(url.toString(), {
        method: 'GET',
        headers: geminiRequestHeaders(apiKey, route.gatewayId),
        signal,
      });
      let data = null;
      try { data = await res.json(); } catch { /* thân phản hồi không phải JSON */ }
      if (!res.ok) {
        errorStatus = String(data?.error?.status || res.status || '');
        errorReason = String(data?.error?.message || '');
        break;
      }
      const models = Array.isArray(data?.models) ? data.models : [];
      for (const item of models) {
        const name = normalizeModelName(item?.name);
        const methods = Array.isArray(item?.supportedGenerationMethods) ? item.supportedGenerationMethods : [];
        if (!name || !/flash/i.test(name)) continue;
        if (!methods.includes('generateContent')) continue;
        const lower = name.toLowerCase();
        if (DISCOVER_EXCLUDED.some((bad) => lower.includes(bad))) continue;
        if (!found.includes(name)) found.push(name);
      }
      pageToken = String(data?.nextPageToken || '');
      if (!pageToken) break;
    }
  } catch (e) {
    console.warn('[ai-assistant] Tự dò model Gemini lỗi:', e);
    if (!errorReason) errorReason = String(e?.message || e || '');
  }
  found.sort((a, b) => {
    const ra = DISCOVER_PRIORITY.indexOf(a);
    const rb = DISCOVER_PRIORITY.indexOf(b);
    const pa = ra === -1 ? DISCOVER_PRIORITY.length : ra;
    const pb = rb === -1 ? DISCOVER_PRIORITY.length : rb;
    if (pa !== pb) return pa - pb;
    return modelVersionScore(b) - modelVersionScore(a);
  });
  return { models: found, errorReason, errorStatus };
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

    // Khóa nhà cung cấp (#125): GROQ_API_KEY là nguồn chính (không chặn
    // khu vực Cloudflare như Gemini), GEMINI_API_KEY là dự phòng cuối.
    // Cả hai đều làm sạch khoảng trắng/dấu ngoặc thừa (#117) trước khi dùng.
    const groqKey = cleanEnvText(env?.GROQ_API_KEY || '');
    const geminiKey = String(env?.GEMINI_API_KEY || '').trim().replace(/^["']+|["']+$/g, '').trim();
    if (!groqKey && !geminiKey) {
      return failWith(NO_PROVIDER_KEY_ERROR, 503);
    }

    const userPrompt = prompt.buildUser({ title, genre, text, idea });
    const generationConfig = {
      temperature: prompt.temperature,
      maxOutputTokens: prompt.maxOutputTokens,
    };

    // Ưu tiên 1 — Groq (#126 + #127): khi ĐÃ cấu hình groqKey chỉ chạy
    // Groq, TUYỆT ĐỐI không rơi sang Gemini (sẽ dính lỗi chặn vùng của
    // Google). Thử chuỗi model ưu tiên; 401 khóa sai dừng ngay; mọi lỗi
    // tạm thời khác (429/500/502/503/504/400/404, mạng, 200 rỗng)
    // chuyển model tiếp theo. Toàn chuỗi lỗi cuối 503 -> nghỉ ~400ms
    // thử lại đúng 1 nhịp (#126). Vẫn thất bại (và không phải 401) ->
    // tự dò model sống qua GET /openai/v1/models (#127), thử tối đa 2
    // model chưa thử đầu tiên. Hết cách -> báo lỗi Groq theo mã.
    if (groqKey) {
      const groqModels = [...new Set([cleanEnvText(env?.GROQ_MODEL || ''), ...GROQ_MODELS].filter(Boolean))];
      const triedGroqModels = new Set();
      const attemptGroqModels = async (models) => {
        let last = null;
        for (const model of models) {
          triedGroqModels.add(model);
          let result = null;
          try {
            result = await callGroq(model, groqKey, prompt.system, userPrompt, generationConfig, controller.signal);
          } catch (e) {
            if (e?.name === 'AbortError') throw e;
            last = { status: 0, ok: false, text: '', errorMessage: String(e?.message || e || '') };
            continue;
          }
          if (result.ok && result.text) return { result, last: null };
          last = result;
          if (result.status === 401) break;
        }
        return { result: null, last };
      };

      let outcome = await attemptGroqModels(groqModels);
      if (!outcome.result && outcome.last?.status === 503) {
        await new Promise((resolve) => setTimeout(resolve, 400));
        outcome = await attemptGroqModels(groqModels);
      }
      if (!outcome.result && outcome.last?.status !== 401) {
        const discovered = await discoverGroqModels(groqKey, controller.signal, triedGroqModels);
        if (discovered.models.length) {
          console.warn('[ai-assistant] Tự dò model Groq, thử:', discovered.models.join(', '));
          const second = await attemptGroqModels(discovered.models);
          if (second.result) {
            return jsonResponse({ ok: true, mode, text: finalizeModeText(mode, second.result.text) }, 200); // (#136)
          }
          if (second.last) outcome = second;
        }
      }
      if (outcome.result) {
        return jsonResponse({ ok: true, mode, text: finalizeModeText(mode, outcome.result.text) }, 200); // (#136)
      }
      return groqFailureResponse(outcome.last);
    }

    // Chỉ khi CHƯA cấu hình groqKey mới dùng Gemini (#126) — lúc này
    // geminiKey chắc chắn có (đã chặn thiếu cả hai khóa ở trên). Toàn bộ
    // cơ chế tự chọn/tự dò model, AI Gateway và chẩn đoán lỗi #114-#119
    // giữ nguyên như cũ.
    const route = resolveGatewayRoute(env);
    if (route.gatewayId) {
      console.warn('[ai-assistant] Gọi Gemini qua AI Gateway:', route.gatewayId, route.baseUrl);
    }
    // Tự chọn model (#115 + #117): thử lần lượt env.GEMINI_MODEL rồi chuỗi
    // model Flash ổn định; gặp 400 (tham số/model không hỗ trợ) hoặc 404
    // thì TỰ ĐỘNG thử model tiếp theo thay vì trả lỗi ngay. Hết chuỗi ưu
    // tiên mới tự dò thêm qua GET /v1beta/models (đã lọc loại trừ). Lỗi
    // 429/403 dùng chung khóa/hạn mức nên thông báo chi tiết ngay; nội
    // dung bị lọc an toàn cũng trả ngay vì đổi model không đổi kết quả.
    const envModel = normalizeModelName(env?.GEMINI_MODEL || '');
    const preferredModels = [...new Set([envModel, ...PREFERRED_MODELS].filter(Boolean))];
    const triedModels = new Set();
    let lastResult = null;
    let lastTriedModel = '';

    const attemptModels = async (models) => {
      for (const rawModel of models) {
        const model = normalizeModelName(rawModel);
        if (!model || triedModels.has(model)) continue;
        triedModels.add(model);
        lastTriedModel = model;
        const result = await callGemini(model, geminiKey, prompt.system, userPrompt, generationConfig, controller.signal, route);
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

    const discovered = await discoverGeminiFlashModels(geminiKey, controller.signal, route);
    const secondPass = await attemptModels(discovered.models);
    if (secondPass) return secondPass;

    // #118: thông báo cuối luôn kèm tên model cuối cùng đã thử (+ lý do
    // bước tự dò thất bại nếu có); khóa bị Google từ chối ngay từ bước
    // GET /v1beta/models cũng được nhận diện thành câu khóa không hợp lệ.
    if (isApiKeyInvalidText(discovered.errorReason)) {
      return failWith(API_KEY_INVALID_ERROR, 400);
    }
    if (lastResult && !lastResult.ok) {
      return upstreamErrorResponse(lastResult, { model: lastTriedModel, discoveryReason: discovered.errorReason });
    }
    if (lastResult) return friendlyError(502);
    const discReason = shortGoogleReason(discovered.errorReason);
    return failWith(
      `Không thể kết nối máy chủ AI (mã 404${lastTriedModel ? ` - model: ${lastTriedModel}` : ''}), vui lòng thử lại sau.${discReason ? ` (Tự dò model lỗi: ${discReason})` : ''}`,
      502,
    );

  } catch (e) {
    // Timeout (AbortError) hoặc lỗi mạng: vẫn trả JSON thân thiện.
    if (e?.name === 'AbortError') return friendlyError(504);
    console.warn('[ai-assistant] Lỗi xử lý:', e);
    return friendlyError(502);
  } finally {
    clearTimeout(timer);
  }
}
