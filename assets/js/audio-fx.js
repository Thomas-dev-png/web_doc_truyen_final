// ============================================================
// assets/js/audio-fx.js — Hiệu ứng & âm nền bằng Web Audio API (Decision #129)
// 100% tổng hợp tại trình duyệt: 0KB file âm thanh, 0 chi phí API.
// AudioContext chỉ khởi tạo lười sau tương tác người dùng (chính sách
// autoplay của trình duyệt); mọi lỗi đều nuốt im lặng — âm thanh là gia
// vị, không bao giờ được làm hỏng luồng đọc truyện.
// ============================================================

let fxCtx = null;

function audioCtx() {
  try {
    if (!fxCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      fxCtx = new AC();
    }
    if (fxCtx.state === 'suspended') fxCtx.resume().catch(() => {});
    return fxCtx;
  } catch {
    return null;
  }
}

// Tiếng "pop" ngắn êm tai khi bong bóng thoại nhân vật xuất hiện (#129):
// sine tần số quét xuống nhanh + phong bao gain mềm, không chói tai.
export function playChatPop() {
  const ctx = audioCtx();
  if (!ctx) return;
  try {
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(620, t);
    osc.frequency.exponentialRampToValueAtTime(240, t + 0.09);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.16, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.13);
  } catch { /* bỏ qua — âm thanh lỗi không được làm vỡ luồng đọc */ }
}

// Tiếng chime trầm ấm cho tin Hệ thống (#129): chuông sine 2 lớp, lớp
// ngân phụ đến trễ nhẹ như tiếng chuông ping nhỏ.
export function playChatChime() {
  const ctx = audioCtx();
  if (!ctx) return;
  try {
    const t = ctx.currentTime;
    const bell = (freq, peak, delay) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = t + delay;
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(peak, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.8);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.85);
    };
    bell(1046.5, 0.07, 0);    // C6 — nốt chính
    bell(1568, 0.028, 0.09);  // G6 — ngân phụ
  } catch { /* bỏ qua */ }
}

// ---- Âm nền thư giãn: nhiễu trắng qua bộ lọc (0KB) -------------------------
let noiseBufferCache = null;

function noiseBuffer(ctx) {
  if (noiseBufferCache && noiseBufferCache.sampleRate === ctx.sampleRate) return noiseBufferCache;
  const seconds = 2;
  const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  noiseBufferCache = buffer;
  return buffer;
}

let ambient = null; // { source, filter, gain, lfo } của nhánh đang phát

// volume01 (0..1 từ thanh trượt) -> gain thật: trần 0.4 để âm nền không
// bao giờ át giọng đọc; mặc định UI 15% -> gain 0.06, vừa đủ làm nền.
function ambientGainValue(volume01) {
  const v = Math.min(1, Math.max(0, Number(volume01) || 0));
  return v * 0.4;
}

// Bắt đầu âm nền: 'rain' (mưa đêm nhẹ, lowpass mềm) | 'wind' (gió tĩnh,
// bandpass + LFO lên/xuống tần số chậm như gió lùa). Đang phát mà gọi lại
// (kể cả đổi loại) thì dừng nhánh cũ trước, tránh chồng tiếng.
export function startAmbient(kind, volume01 = 0.15) {
  if (kind !== 'rain' && kind !== 'wind') {
    stopAmbient();
    return;
  }
  const ctx = audioCtx();
  if (!ctx) return;
  try {
    stopAmbient(true);
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer(ctx);
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    gain.gain.value = 0;
    let lfo = null;
    if (kind === 'rain') {
      filter.type = 'lowpass';
      filter.frequency.value = 850;
      filter.Q.value = 0.4;
    } else {
      filter.type = 'bandpass';
      filter.frequency.value = 480;
      filter.Q.value = 0.7;
      lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.09;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 170;
      lfo.connect(lfoGain).connect(filter.frequency);
    }
    source.connect(filter).connect(gain).connect(ctx.destination);
    source.start();
    if (lfo) lfo.start();
    gain.gain.setTargetAtTime(ambientGainValue(volume01), ctx.currentTime, 0.4);
    ambient = { source, filter, gain, lfo };
  } catch { /* bỏ qua */ }
}

export function setAmbientVolume(volume01) {
  if (!ambient || !fxCtx) return;
  try {
    ambient.gain.gain.setTargetAtTime(ambientGainValue(volume01), fxCtx.currentTime, 0.15);
  } catch { /* bỏ qua */ }
}

// Dừng âm nền: hạ gain mềm rồi ngắt hẳn sau một nhịp ngắn. immediate=true
// dùng khi chuyển loại ngay (startAmbient mới sắp thay thế).
export function stopAmbient(immediate = false) {
  if (!ambient) return;
  const current = ambient;
  ambient = null;
  try {
    if (fxCtx) {
      current.gain.gain.cancelScheduledValues(fxCtx.currentTime);
      current.gain.gain.setTargetAtTime(0, fxCtx.currentTime, immediate ? 0.03 : 0.12);
    }
    setTimeout(() => {
      try { current.source.stop(); } catch { /* đã dừng */ }
      try {
        current.source.disconnect();
        current.filter.disconnect();
        current.gain.disconnect();
      } catch { /* bỏ qua */ }
      if (current.lfo) {
        try { current.lfo.stop(); current.lfo.disconnect(); } catch { /* bỏ qua */ }
      }
    }, immediate ? 80 : 350);
  } catch { /* bỏ qua */ }
}
