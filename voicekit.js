// 기기에서 만드는 AI 목소리 F1·M1 (Supertonic 3). 서버도 횟수 제한도 없이 이 기기의 그래픽 칩(WebGPU)이 말소리를 만든다.
// index.html의 VoiceKit이 Worker로 띄운다 → 소리를 만드는 동안에도 칠판의 연필이 끊기지 않는다.
// 차례: 글 → 말 길이 예측 → 글 해석 → 잡음을 steps번 다듬기 → 소리. 원본 예제: supertone-oss-archive/supertonic web/helper.js (MIT)
// 목소리 모델은 OpenRAIL-M: 남을 속이거나 해치는 데 쓰면 안 되고, AI가 만든 목소리라고 밝혀야 한다 (설정 화면에 적어 둠)
'use strict';
const VK = {
  ort: 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort.webgpu.bundle.min.mjs',
  // half: 원본을 반으로 줄인 것 (같은 입력으로 견준 소리 일치도 0.999). 없어지거나 못 쓰는 기기면 원본(398MB). 주소의 긴 글자는 판 번호라 내용이 바뀌지 않는다
  repo: { half: 'https://huggingface.co/vikasghodke/supertonic-3-fp16-onnx/resolve/44f0620b9494b3ab0e925ec4ed5be3827cc1a2aa/', full: 'https://huggingface.co/Supertone/supertonic-3/resolve/3cadd1ee6394adea1bd021217a0e650ede09a323/' },
  size: { half: 201.5e6, full: 398.4e6 },
  nets: ['duration_predictor', 'text_encoder', 'vector_estimator', 'vocoder'],
  speed: 1.03,
};
let ort, cfg, index, net = {}, steps = 5;
const styles = {};

// 받은 파일은 브라우저 보관함에 둔다. mayGet이 아니면 새로 받지 않는다 (데이터 요금: 사용자가 목소리를 고를 때만 받는다)
async function file(url, mayGet, onBytes) {
  const box = await caches.open('voicekit-1'), hit = await box.match(url);
  if (hit) return hit.arrayBuffer();
  if (!mayGet) throw new Error('missing');
  const r = await fetch(url);
  if (!r.ok) throw new Error(`받기 실패 ${r.status}`);
  const parts = [], rd = r.body.getReader();
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); onBytes?.(value.length); }
  const blob = new Blob(parts), want = +r.headers.get('content-length');
  if (want && !r.headers.get('content-encoding') && blob.size !== want) throw new Error('받다가 끊겼어요');
  await box.put(url, new Response(blob)).catch(() => {});   // 보관할 자리가 없으면 이번에만 쓴다
  return blob.arrayBuffer();
}
const json = b => JSON.parse(new TextDecoder().decode(b));

async function load(mayGet) {
  const gpu = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
  if (!gpu) throw new Error('nogpu');
  for (const kind of gpu.features.has('shader-f16') ? ['half', 'full'] : ['full']) {
    try {
      const base = VK.repo[kind]; let got = 0;
      const get = p => file(base + p, mayGet, n => { got += n; postMessage({ get: Math.min(.99, got / VK.size[kind]), mb: Math.round(VK.size[kind] / 1e6) }); });
      cfg = json(await get('onnx/tts.json')); index = json(await get('onnx/unicode_indexer.json'));
      for (const v of ['F1', 'M1']) { const s = json(await get(`voice_styles/${v}.json`)); styles[v] = s; }
      const raw = {}; for (const n of VK.nets) raw[n] = await get(`onnx/${n}.onnx`);
      postMessage({ warm: true });
      ort ??= await import(VK.ort);
      for (const n of VK.nets) { net[n] = await ort.InferenceSession.create(new Uint8Array(raw[n]), { executionProviders: ['webgpu'], graphOptimizationLevel: 'all' }); delete raw[n]; }
      for (const v in styles) styles[v].t ??= Object.fromEntries(['style_ttl', 'style_dp'].map(k => [k, new ort.Tensor('float32', new Float32Array(styles[v][k].data.flat(Infinity)), styles[v][k].dims)]));
      break;
    } catch (e) { if (kind === 'full' || e instanceof TypeError || /끊겼/.test(e.message)) throw e; }   // 인터넷이 끊긴 것이면 큰 원본을 받으러 가지 않는다
  }
  // 첫 문장은 준비하느라 느리다: 미리 한 번 말해 보고, 두 번째로 이 기기의 빠르기를 잰다
  await say('안녕하세요. 오늘도 같이 해 볼게요.', 'F1');
  const t = performance.now(), w = await say('이 조건에서 무엇을 알 수 있는지 하나씩 살펴볼게요.', 'F1'), k = w.length / cfg.ae.sample_rate * 1000 / Math.max(1, performance.now() - t);
  if (k > 7) steps = 8;                                         // 아주 빠른 기기만 8단계 (보통 기기는 5단계로 빠르고 안정적으로)
  return k;                                                     // 말 1초를 만드는 데 1/k초
}

// 숫자는 한글로 바꿔서 준다: 숫자 모양 그대로 주면 빠뜨리거나 틀리게 읽는다 ("f(5)"의 5, "3분의 1")
const ONE = ['영', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구'], CNT = ['', '한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉'], TEN = ['', '열', '스물', '서른', '마흔', '쉰', '예순', '일흔', '여든', '아흔'];
function sino(d) {
  if (d.length > 16) return [...d].map(c => ONE[c]).join('');
  let n = +d, out = ''; if (!n) return '영';
  for (const [u, name] of [[1e12, '조'], [1e8, '억'], [1e4, '만'], [1, '']]) {
    const k = Math.floor(n / u) % 1e4; if (!k) continue;
    out += (k === 1 && u === 1e4 ? '' : [1000, 100, 10, 1].map((v, i) => { const c = Math.floor(k / v) % 10; return c ? (c > 1 || v === 1 ? ONE[c] : '') + ['천', '백', '십', ''][i] : ''; }).join('')) + name;
  }
  return out;
}
function sayable(s) {
  return String(s).replace(/[①-⑳]/g, c => c.charCodeAt(0) - 0x245f).replace(/(\d),(?=\d{3}(?!\d))/g, '$1')
    .replace(/(?<![\d.])([1-9]\d?) ?(번째|개(?!월)|가지|배(?!열)|명|살|시간|시(?![가-힣])|군데|곳|칸|줄|쌍|마리)/g, (_, n, u) => (n === '1' && u === '번째' ? '첫' : n === '20' ? '스무' : TEN[Math.floor(n / 10)] + CNT[n % 10]) + ' ' + u)
    .replace(/(\d+)(?:\.(\d+))?/g, (_, a, b) => sino(a) + (b ? '점 ' + [...b].map(c => ONE[c]).join('') : ''))
    .replace(/ 분의 /g, '분의 ').replace(/ ?%/g, ' 퍼센트').replace(/ ?°/g, '도').replace(/\s+/g, ' ').trim();
}

const noise = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
async function say(text, voice, lang = 'ko') {                   // lang: Supertonic의 언어 이름 (langkit.js의 vk)
  text = lang === 'ko' ? sayable(text) : String(text).trim();
  if (!/[a-zA-Z0-9가-힣\u3040-\u30ff\u3400-\u9fff]/.test(text)) return null;
  if (!/[.!?…,。！？、]$/.test(text)) text += '.';
  const st = styles[voice]?.t;
  if (!st) throw new Error('unknown voice: ' + voice);
  const ids = [...`<${lang}>${text.normalize('NFKD')}</${lang}>`].map(c => index[c.codePointAt(0)] ?? -1).filter(i => i >= 0), n = ids.length;
  if (!n) return null;
  const F = (a, d) => new ort.Tensor('float32', a, d), one = k => F(new Float32Array(k).fill(1), [1, 1, k]);
  const drop = (...ts) => { for (const t of ts) try { t?.dispose?.(); } catch {} };
  const text_ids = new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, n]), text_mask = one(n);
  let text_emb = null, latent_mask = null, x = null;
  try {
    const dpOut = await net.duration_predictor.run({ text_ids, style_dp: st.style_dp, text_mask });
    let sec = dpOut.duration.data[0] / VK.speed;
    drop(dpOut.duration);
    if (!Number.isFinite(sec) || sec < 0.08) sec = 0.25;
    if (sec > 45) sec = 45;
    const encOut = await net.text_encoder.run({ text_ids, style_ttl: st.style_ttl, text_mask });
    text_emb = encOut.text_emb;
    const sr = cfg.ae.sample_rate, dim = cfg.ttl.latent_dim * cfg.ttl.chunk_compress_factor;
    const L = Math.max(1, Math.ceil(sec * sr / (cfg.ae.base_chunk_size * cfg.ttl.chunk_compress_factor)));
    latent_mask = one(L);
    x = F(Float32Array.from({ length: dim * L }, noise), [1, dim, L]);
    const totalTensor = F(new Float32Array([steps]), [1]);
    try {
      for (let s = 0; s < steps; s++) {
        const stepTensor = F(new Float32Array([s]), [1]);
        const veOut = await net.vector_estimator.run({ noisy_latent: x, text_emb, style_ttl: st.style_ttl, latent_mask, text_mask, current_step: stepTensor, total_step: totalTensor });
        const nextX = F(new Float32Array(veOut.denoised_latent.data), [1, dim, L]);
        drop(stepTensor, veOut.denoised_latent, x);
        x = nextX;
      }
    } finally { drop(totalTensor); }
    const vocOut = await net.vocoder.run({ latent: x });
    const out = new Float32Array(vocOut.wav_tts.data.subarray(0, Math.min(vocOut.wav_tts.data.length, Math.max(1, Math.floor(sec * sr)))));
    drop(vocOut.wav_tts);
    return out;
  } finally {
    drop(x, latent_mask, text_emb, text_mask, text_ids);
  }
}
function wav(list, sr) {
  if (!list.length) list = [new Float32Array(Math.round(sr * 0.12))];
  const gap = Math.round(sr * .3), n = list.reduce((a, w) => a + w.length, gap * (list.length - 1)), v = new DataView(new ArrayBuffer(44 + n * 2)), str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true);
  let o = 44; for (const w of list) { for (const a of w) { v.setInt16(o, Math.max(-1, Math.min(1, a)) * 32767, true); o += 2; } o += gap * 2; }
  return new Blob([v.buffer], { type: 'audio/wav' });
}

// 우선순위 큐: 지금 말할 문장(priority 1)이 미리 받기(priority 0)보다 먼저 처리되고, 탐색·멈춤 때 안 시작한 미리 받기는 바로 비운다
const queue = [], canceled = new Set();
let working = false;
function enqueue(m) {
  const p = m.load ? 2 : (m.priority ?? 1);
  m._p = p;
  let idx = queue.length;
  for (let i = 0; i < queue.length; i++) if (queue[i]._p < p) { idx = i; break; }
  queue.splice(idx, 0, m);
  pump();
}
async function pump() {
  if (working) return;
  working = true;
  try {
    while (queue.length) {
      const m = queue.shift();
      if (!m.load && canceled.has(m.id)) { canceled.delete(m.id); postMessage({ id: m.id, canceled: true }); continue; }
      try {
        if (m.load) { postMessage({ ready: await load(m.mayGet) }); continue; }
        postMessage({ start: m.id });
        const list = [];
        for (const t of m.texts) {
          if (canceled.has(m.id)) break;
          const w = await say(t, m.voice, m.lang);
          if (w && w.length) list.push(w);
        }
        if (canceled.has(m.id)) { canceled.delete(m.id); postMessage({ id: m.id, canceled: true }); continue; }
        postMessage({ id: m.id, blob: wav(list, cfg.ae.sample_rate) });
      } catch (e) { postMessage(m.load ? { fail: String(e?.message || e) } : { id: m.id, err: String(e?.message || e) }); }
    }
  } finally { working = false; }
}
if (typeof importScripts === 'function') self.onmessage = ({ data: m }) => {
  if (m.bump != null) {
    const i = queue.findIndex(q => q.id === m.bump);
    if (i >= 0 && queue[i]._p < 1) { const [item] = queue.splice(i, 1); item.priority = 1; enqueue(item); }
    return;
  }
  if (m.cancel != null) {
    const i = queue.findIndex(q => q.id === m.cancel);
    if (i >= 0) { queue.splice(i, 1); postMessage({ id: m.cancel, canceled: true }); }
    else canceled.add(m.cancel);
    return;
  }
  if (m.cancelLow) {
    for (let i = queue.length - 1; i >= 0; i--) {
      if (queue[i]._p === 0) { const [q] = queue.splice(i, 1); postMessage({ id: q.id, canceled: true }); }
    }
    return;
  }
  enqueue(m);
};
if (typeof module !== 'undefined') module.exports = { sayable };   // 셀프테스트용
