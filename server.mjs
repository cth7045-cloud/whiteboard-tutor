// 화이트보드 튜터 MVP 서버. 의존성 없음 (Node 18+).
// 실행:  $env:GEMINI_API_KEY="..." ; node server.mjs   → http://localhost:8787
// 검사:  node server.mjs --selftest
import http from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { exec, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { recordCall, turnSituation, usageReport, todayUsageCounts, canonicalUsageModel, tokensOf, bearerOf, usageWriter } from './usage-log.mjs';
import { costUsd, BILLING, KRW_PER_USD } from './api-prices.mjs';
import { scopePrompt, scopeNote, scopeLine, SCOPE_TAG, GRADES } from './course.mjs';
import { checker, wrongEqual, wrongRoot, lostNumbers, wrongInBook, wrongTable } from './calc.mjs';
import { board, spots, aim, askOf, frame } from './spotkit.mjs';
import * as TwoStep from './twostep.mjs';
import { DICT, LANGS, langOf, localize, teller, inTongue, tongueNote, rangePrompt, rangeNote, leaked, commaLang } from './lang.mjs';
import { OPEN_SUBJECTS, initShelf, shelfSubject, shelfPrompt, skillPrompt, roadmapPrompt, detectExam, detectCounseling, createSkillBook, createRoadmapBook, libraryCatalog, libraryBook, libraryPdfSource, createShelf, packShelf, unpackShelf } from './shelf.mjs';
import { SUBJECTS, detectSubject, detectSubjectFromContents, subjectPrompt, subjectWorkbookPrompt, isQuantitativeSubject } from './subjects.mjs';
import { gcsConfigured, gcsFetch, localObjectFile } from './gcs.mjs';
import { pageGuard, fromScreen } from './pageguard.mjs';
import LangKit from './langkit.js';
import PageKit from './pagekit.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
// 그래프 계산 일꾼(graph_worker.py)을 돌릴 파이썬. 앞에서부터 있는 걸 쓴다:
// TUTOR_PYTHON 환경 변수 → 이 폴더의 .venv → suchinam-math-tutor 프로젝트의 .venv (sympy가 설치돼 있음) → 시스템 python
const PY_EXE = [process.env.TUTOR_PYTHON, join(__dirname, '.venv', 'Scripts', 'python.exe'),
  'C:\\Users\\cth70\\.gemini\\antigravity\\scratch\\suchinam-math-tutor\\.venv\\Scripts\\python.exe'].find(p => p && existsSync(p)) || 'python';
const IS_SELFTEST = process.argv.includes('--selftest');

let KEY = process.env.GEMINI_API_KEY || '';
let FREE_KEY = process.env.GEMINI_FREE_API_KEY && process.env.GEMINI_FREE_API_KEY !== KEY ? process.env.GEMINI_FREE_API_KEY : '';
if (!KEY && FREE_KEY) { KEY = FREE_KEY; FREE_KEY = ''; }
const hasHybrid = () => Boolean(FREE_KEY && KEY && FREE_KEY !== KEY);
// 시험용으로 가짜 제미나이 서버를 가리킬 때만 바꾼다 (평소엔 비워 둠)
const GEMINI_BASE = (process.env.GEMINI_API_BASE || 'https://generativelanguage.googleapis.com').replace(/\/+$/, '');
// Claude (유료): 키가 있을 때만 모델 메뉴에 나오고, 직접 골랐을 때만 쓴다. 돈이 드니 자동 순서에는 넣지 않는다
const CLAUDE = 'claude-haiku-5-5', CLAUDE_KEY = IS_SELFTEST ? 'test' : process.env.ANTHROPIC_API_KEY;
// Qwen-Audio-3.1-TTS-Flash (Alibaba Cloud Model Studio 싱가포르 국제판 · 전 기기 무설치 고품질 MP3 AI 강사 음성)
const DASHSCOPE_KEY = IS_SELFTEST ? '' : (process.env.DASHSCOPE_API_KEY || '');
const DASHSCOPE_TTS_URL = (process.env.DASHSCOPE_TTS_URL || 'https://ws-5cwcp4gud8ozc1bp.ap-southeast-1.maas.aliyuncs.com/api/v1/services/audio/tts/SpeechSynthesizer').trim();
const QWEN_TTS_MODEL = (process.env.QWEN_TTS_MODEL || 'qwen-audio-3.1-tts-flash').trim();
const QWEN_TTS_DEFAULT_VOICE = (process.env.QWEN_TTS_VOICE || 'longanhuan_v3.1').trim();
const QWEN_TTS_ENV_INSTRUCTIONS = (process.env.QWEN_TTS_INSTRUCTIONS || '').trim();
const QWEN_TTS_VOICES = new Set([
  'qwen-audio-3.1-tts-flash-haneul_ko',   // 한국어 전용 남성 강사 (하늘)
  'longanhuan_v3.1',                      // 다국어(한국어 포함) 여성 강사 (안환)
  'longanlingxin_v3.1',                   // 다국어(한국어 포함) 여성 강사 (영심)
  'longanfengyue_v3.1',                   // 다국어(한국어 포함) 여성 강사 (풍월)
  'xunanchuan_v3.1',                      // 다국어(한국어 포함) 남성 강사 (남천)
]);
const QWEN_TTS_KO_ONLY = new Set(['qwen-audio-3.1-tts-flash-haneul_ko']);
const QWEN_TTS_LEGACY_VOICE = {
  Sohee: 'longanhuan_v3.1',
  Serena: 'longanlingxin_v3.1',
  Cherry: 'longanfengyue_v3.1',
  Ethan: 'qwen-audio-3.1-tts-flash-haneul_ko',
  Ryan: 'xunanchuan_v3.1',
};
const QWEN_TTS_LANG_HINTS = { ko: 'ko', en: 'en', ja: 'ja', zh: 'zh', 'zh-TW': 'zh', vi: 'vi', id: 'id', es: 'es', pt: 'pt', 'pt-BR': 'pt', de: 'de', fr: 'fr', it: 'it' };
// 공식 문서 규칙: instruction은 100자 이내(한글·ASCII 1자, 한자 2자), language_hints와 충돌하지 않게 언어명을 넣지 않는다
const QWEN_TTS_STYLES = {
  calm: { instruction: 'Warm, calm, patient tutor explaining clearly at a steady pace.', rate: 1.0, pitch: 1.0 },
  cheerful: { instruction: 'Playful, cheerful, witty tutor speaking with a warm smile, upbeat rhythm, and fun energy.', rate: 1.04, pitch: 1.03 },
  bright: { instruction: 'Energetic, confident star lecturer with strong emphasis on key points and crisp pacing.', rate: 1.05, pitch: 1.01 },
  warm: { instruction: 'Soft, gentle, encouraging tutor with a comforting and reassuring voice.', rate: 0.96, pitch: 1.0 },
  slow: { instruction: 'Patient tutor speaking slowly with extra clear, careful articulation on every word.', rate: 0.90, pitch: 1.0 },
  strict: { instruction: 'Serious, focused, authoritative exam coach speaking firmly and concisely with sharp clarity.', rate: 1.03, pitch: 0.97 },
};
// B안: 목소리 스타일에 맞춰 AI 강사의 실제 대본(speak) 말투도 자연스럽게 연동한다 (정확도·판서 규칙은 그대로 유지)
const VOICE_STYLE_PROMPTS = {
  cheerful: '\n\nTEACHER SPEAKING PERSONA (유쾌한 예능 쌤): Keep every explanation 100% accurate and board-structured, while delivering your spoken lines (speak) with bright, witty, cheerful energy! Sprinkle light, friendly reactions and playful hooks naturally between steps (e.g. "오, 여기서 눈치채셨나요?", "이거 알면 진짜 3초 컷이에요!", "함정이 딱 기다리고 있었네요, 안 속았죠?") — never cringe, never sacrificing clarity.',
  bright: '\n\nTEACHER SPEAKING PERSONA (열정 인강 쌤): Deliver your spoken lines (speak) with crisp, confident, high-energy star-lecturer pacing — punchy transitions, strong emphasis on turning points ("여기가 진짜 승부처예요!", "이 한 줄이 시험장 시간을 반으로 줄여 줍니다!"), and energetic wrap-ups while keeping full rigor.',
  warm: '\n\nTEACHER SPEAKING PERSONA (다정한 힐링 쌤): Deliver your spoken lines (speak) with extra warmth, gentleness, and reassuring encouragement for nervous learners ("괜찮아요, 처음엔 다 헷갈리는 부분이에요", "천천히 한 걸음씩 같이 가 볼게요"), staying comforting and patient while explaining every step clearly.',
  slow: '\n\nTEACHER SPEAKING PERSONA (또박또박 천천히): Keep each spoken turn (speak) extra short, simple, and crystal-clear (1-2 concise sentences per speak, plain everyday Korean, zero rushed leaps) so beginners can comfortably follow and write along step by step.',
  strict: '\n\nTEACHER SPEAKING PERSONA (단호한 스파르타 쌤): Deliver your spoken lines (speak) with sharp, focused, authoritative exam-coach discipline — zero fluff, direct callouts of traps and point deductions ("여기서 실수하면 바로 감점입니다", "이 조건 놓치면 끝이에요, 정확히 짚고 갑니다"), crisp and respectful throughout.',
};
const voiceStylePrompt = s => VOICE_STYLE_PROMPTS[s] || '';
// 끝머리 말투 지시(contents 맨 끝에 붙여 system 길이에 묻히지 않고 실제 speak 대본에 캐릭터가 또렷하게 반영되게 한다 · 캐시 prefix는 유지)
const VOICE_STYLE_NOTES = {
  cheerful: '【말투 지시 · 유쾌한 예능 쌤(서연 쌤) · 학생은 못 봄】 설명 정확도·판서는 100% 그대로 지키되, speak 대본 전체에 밝고 유쾌한 예능 쌤 캐릭터를 확실히 살린다! 2~3개 speak마다 재치 있는 리액션·추임새·호응("오, 여기서 눈치채셨나요?", "자, 반전 포인트 갑니다!", "이거 알면 진짜 속이 뻥 뚫려요!", "함정이 딱 기다리고 있었는데 안 속으셨죠?")을 자연스럽게 섞어 웃음기 있고 통통 튀게 진행한다. 단, 첫 speak에 "안녕하세요" 같은 인사는 넣지 않고 바로 흥미로운 훅으로 시작한다.',
  bright: '【말투 지시 · 열정 인강 쌤(지우 쌤) · 학생은 못 봄】 설명 정확도·판서는 100% 그대로 지키되, speak 대본 전체에 에너지 넘치는 스타 인강 쌤 톤을 확실히 살린다! 핵심 전환점마다 힘 있는 강조와 시원한 리듬("여기가 진짜 승부처예요!", "딱 이 한 줄로 끝냅니다!", "시험장에서 이 장면 꼭 떠올리셔야 해요!")을 2~3개 speak마다 확실히 꽂아 준다.',
  warm: '【말투 지시 · 다정한 힐링 쌤(하은 쌤) · 학생은 못 봄】 설명 정확도·판서는 100% 그대로 지키되, speak 대본 전체에 포근하고 다정한 힐링 쌤 말투를 확실히 살린다! 어려운 대목 앞뒤로 따뜻한 안심·격려("처음 보면 막막한 게 너무 당연해요", "괜찮아요, 우리 천천히 한 걸음씩 같이 봐요", "여기까지 따라오신 것만 해도 정말 잘하신 거예요")를 자연스럽게 건넨다.',
  slow: '【말투 지시 · 또박또박 천천히 · 학생은 못 봄】 각 speak를 평소보다 더 짧고 쉽게(1~2문장, 일상 한국어 위주, 중간 비약 절대 금지) 끊어 천천히 또박또박 설명한다.',
  strict: '【말투 지시 · 단호한 스파르타 쌤(민준 쌤) · 학생은 못 봄】 설명 정확도·판서는 100% 그대로 지키되, 군더더기 없는 단호하고 직설적인 시험 코치 말투를 확실히 살린다! 함정·조건 누락을 날카롭게 짚는다("이 조건 빼먹으면 바로 감점입니다", "감이 아니라 근거로 잡으세요", "정확히 짚고 넘어갑니다").',
};
const voiceStyleNote = s => VOICE_STYLE_NOTES[s] || '';
// 홈페이지 미리듣기 전용 5인 AI 강사 고정 샘플(허용 목록 외 입력 불가 · 서버 메모리 영구 캐시로 재호출 0원)
const HOME_VOICES = {
  seoyeon: { voice: 'longanhuan_v3.1', style: 'cheerful', text: '오, 이차함수 꼭짓점? 이거 알면 딱 3초 컷이에요! 두 근의 합이 3이니까 절반만 뚝 자르면 끝, 어때요 엄청 쉽죠?' },
  jiwoo: { voice: 'longanlingxin_v3.1', style: 'bright', text: '자, 여기가 진짜 승부처예요! 정적분 넓이는 두 곡선의 교점만 먼저 잡으면 시험장 시간이 반으로 줄어듭니다. 바로 그려 볼게요!' },
  haeun: { voice: 'longanfengyue_v3.1', style: 'warm', text: '괜찮아요, 미분이 처음엔 다 헷갈리는 부분이에요. 우리 그래프 기울기부터 천천히 한 걸음씩 같이 그려 볼까요?' },
  haneul: { voice: 'qwen-audio-3.1-tts-flash-haneul_ko', style: 'calm', text: '먼저 어디서 엑스축과 만나는지 볼까요? 인수분해하면 1과 3이에요. 그림을 보면서 차근차근 확인해 봅시다.' },
  minjun: { voice: 'xunanchuan_v3.1', style: 'strict', text: '이 조건 빼먹으면 서술형 바로 감점입니다. 부호 바뀌는 지점부터 정확하게 짚고 넘어갑니다.' },
};
const homeVoiceCache = new Map();
const QWEN_TTS_CACHE_MAX_ITEMS = 120;
const QWEN_TTS_CACHE_MAX_BYTES = 20 * 1024 * 1024;   // Render 512MB 메모리 보호: 최대 20MB / 120건 MP3 LRU 캐시
const qwenTtsCache = new Map();
const qwenTtsInflight = new Map();
let qwenTtsCacheBytes = 0;
function putQwenTtsCache(key, item) {
  if (qwenTtsCache.has(key)) {
    qwenTtsCacheBytes -= qwenTtsCache.get(key).buf.length;
    qwenTtsCache.delete(key);
  }
  if (item.buf.length > QWEN_TTS_CACHE_MAX_BYTES) return;
  qwenTtsCache.set(key, item);
  qwenTtsCacheBytes += item.buf.length;
  while (qwenTtsCache.size > QWEN_TTS_CACHE_MAX_ITEMS || qwenTtsCacheBytes > QWEN_TTS_CACHE_MAX_BYTES) {
    const oldest = qwenTtsCache.keys().next().value;
    if (oldest === undefined) break;
    qwenTtsCacheBytes -= qwenTtsCache.get(oldest).buf.length;
    qwenTtsCache.delete(oldest);
  }
}
function qwenTtsPayload({ text, voice, lang = 'ko', style = 'calm', instructions = '' }) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 600);
  const mapped = QWEN_TTS_LEGACY_VOICE[voice] || voice;
  let v = QWEN_TTS_VOICES.has(mapped) ? mapped : QWEN_TTS_DEFAULT_VOICE;
  const hint = QWEN_TTS_LANG_HINTS[lang] || 'ko';
  // 한국어 전용 음성은 비한국어 화면에서 자동으로 다국어 남성 강사(xunanchuan_v3.1)로 전환
  if (QWEN_TTS_KO_ONLY.has(v) && hint !== 'ko') v = 'xunanchuan_v3.1';
  const st = QWEN_TTS_STYLES[style] || QWEN_TTS_STYLES.calm;
  const inst = String(instructions || QWEN_TTS_ENV_INSTRUCTIONS || st.instruction).trim().slice(0, 96);
  const input = {
    text: clean,
    voice: v,
    format: 'mp3',
    sample_rate: 24000,
    rate: st.rate,
    pitch: st.pitch,
    enable_llm_tn: true,
  };
  if (!QWEN_TTS_KO_ONLY.has(v)) input.language_hints = [hint];
  if (inst) input.instruction = inst;
  return { model: QWEN_TTS_MODEL, input };
}
async function synthesizeQwenTts({ text, voice, lang = 'ko', style = 'calm', instructions = '', signal }) {
  if (!DASHSCOPE_KEY) throw Object.assign(new Error('음성 서비스가 아직 설정되지 않았어요.'), { status: 503, publicMsg: '음성 서비스가 아직 설정되지 않았어요.' });
  const payload = qwenTtsPayload({ text, voice, lang, style, instructions });
  if (!payload.input.text) throw Object.assign(new Error('읽을 문장이 비어 있어요.'), { status: 400, publicMsg: '읽을 문장이 비어 있어요.' });
  const cacheKey = JSON.stringify(payload);
  if (qwenTtsCache.has(cacheKey)) {
    const hit = qwenTtsCache.get(cacheKey);
    qwenTtsCache.delete(cacheKey); qwenTtsCache.set(cacheKey, hit);
    return { ...hit, cached: true };
  }
  if (qwenTtsInflight.has(cacheKey)) {
    const item = await qwenTtsInflight.get(cacheKey);
    return { ...item, cached: true };
  }
  const job = (async () => {
    const ac = new AbortController();
    const onAbort = () => { if (qwenTtsInflight.get(cacheKey) === job) qwenTtsInflight.delete(cacheKey); ac.abort(); };     // 끊긴 것에 다음 요청이 얹히지 않게
    signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => ac.abort(), 30_000);
    try {
      // 목소리 회사가 바쁘면(503) 점점 길게 쉬며 다섯 번까지 묻는다. 곧바로 한 번 더 묻는 것으로는 모자랐다 (2027-01-02)
      let r = null, j = {}, tries = 0;
      for (const rest of [0, 400, 1000, 2000, 3000]) {
        if (rest) await new Promise(ok => setTimeout(ok, rest));
        if (ac.signal.aborted) break;
        tries++;
        r = await fetch(DASHSCOPE_TTS_URL, {
          method: 'POST',
          headers: { Authorization: `Bearer ${DASHSCOPE_KEY}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: AbortSignal.any([ac.signal, AbortSignal.timeout(14_000)]),
        }).catch(e => { if (ac.signal.aborted) throw e; return null; });
        j = await r?.json().catch(() => ({})) ?? {};
        if (r && (r.ok || ![429, 500, 502, 503, 504].includes(r.status))) break;
      }
      r ??= { ok: false, status: 504 };
      if (r.ok && tries > 1) console.log(`목소리를 ${tries}번 만에 받음`);
      if (!r.ok) {
        const rawMsg = j?.message || j?.error?.message || `HTTP ${r.status}`;
        console.error(`TTS 합성 오류 (${r.status}):`, rawMsg);
        throw Object.assign(new Error(rawMsg), { status: r.status >= 400 && r.status < 600 ? r.status : 502, publicMsg: '음성을 불러오지 못했어요.' });
      }
      const audioUrl = j?.output?.audio?.url;
      const audioB64 = j?.output?.audio?.data;
      let buf = null, contentType = 'audio/mpeg';
      if (audioUrl) {
        if (!isSafePublicUrl(audioUrl)) {
          throw Object.assign(new Error(`허용되지 않은 오디오 주소: ${String(audioUrl).slice(0, 60)}`), { status: 502, publicMsg: '음성을 불러오지 못했어요.' });
        }
        const ar = await fetch(audioUrl, { signal: ac.signal });
        if (!ar.ok) throw Object.assign(new Error(`오디오 다운로드 실패 (${ar.status})`), { status: 502, publicMsg: '음성을 불러오지 못했어요.' });
        contentType = (ar.headers.get('content-type') || 'audio/mpeg').split(';')[0].trim() || 'audio/mpeg';
        buf = Buffer.from(await ar.arrayBuffer());
      } else if (audioB64) {
        buf = Buffer.from(audioB64, 'base64');
      } else {
        throw Object.assign(new Error(`음성 오디오 응답이 비어 있어요: ${JSON.stringify(j).slice(0, 220)}`), { status: 502, publicMsg: '음성을 불러오지 못했어요.' });
      }
      const usage = {
        promptTokenCount: Number(j?.usage?.input_tokens) || payload.input.text.length,
        candidatesTokenCount: Number(j?.usage?.output_tokens) || 0,
      };
      const item = { buf, contentType, chars: payload.input.text.length, usage };
      putQwenTtsCache(cacheKey, item);
      return item;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  })().finally(() => {
    if (qwenTtsInflight.get(cacheKey) === job) qwenTtsInflight.delete(cacheKey);
  });
  qwenTtsInflight.set(cacheKey, job);
  return { ...(await job), cached: false };
}
const CLAUDE_BASE = (process.env.ANTHROPIC_API_BASE || 'https://api.anthropic.com').replace(/\/+$/, '');   // 시험용 가짜 서버를 가리킬 때만 바꾼다
const CLAUDE_HEADERS = { 'content-type': 'application/json', 'x-api-key': CLAUDE_KEY, 'anthropic-version': '2026-10-21' };
// 2026-12-31까지(UTC, 구글 반값 단가 종료 전)는 기본을 3.8 Flash로 두고, 2027-01-01부터 자동으로 Hydrogen 우선으로 복귀
const PROMO_38_UNTIL = '2026-12-31';
const isPromo38 = () => new Date().toISOString().slice(0, 10) <= PROMO_38_UNTIL;
const MODEL = process.env.GEMINI_MODEL || (isPromo38() ? 'gemini-3.8-flash' : 'gemini-4-hydrogen');
const PORT = Number(process.env.PORT) || 8787;
// 생각 수준 (low < medium < high). Helium은 minimal·xhigh도 받지만 Hydrogen·3.8 Flash가 minimal을, 3.8이 xhigh를 거부해서 셋 다 되는 값만 쓴다.
// 튜터(말하기)는 medium, 처음 한 번 도는 풀이 계획은 high로 깊게.
const THINKING = process.env.GEMINI_THINKING || 'medium';
const PLAN_THINKING = process.env.GEMINI_PLAN_THINKING || 'high';

const SYSTEM = `You are a warm, patient whiteboard tutor. You teach by TALKING and WRITING ON A WHITEBOARD at the same time, like a great human tutor.

OUTPUT FORMAT (strict): NDJSON only. One complete JSON object per line. No markdown fences, no prose outside JSON, never split an object across lines.

Commands:
{"cmd":"speak","text":"...","point":[{"say":"이 두 항","id":"e1","part":"2x+6"},{"say":"아래 이 조건","id":"t1","part":"x>0"}]}
  1-3 spoken sentences, one breath of a teacher talking. Warm, natural spoken Korean; wrap any math expression in $...$ so it looks crisp in chat (the client automatically reads $...$ aloud in natural Korean words). No markdown and never use HTML entities like &lt;, &gt;, &amp; in speak text (write plain Korean words or $...$). Never mix English color or operator words into Korean speech (say "주황색", "빼기" or "$x-2$", never "orange색" or "x minus 2").
  The board finds by itself whatever you name in the very letters that stand on it (a formula in $...$, a side AB, a label of a picture, "35가지") and touches it when you say it, so name things exactly as they are written.
  "point" (optional) = the spots your words alone do not show ("여기", "이 둘", "끝점", one stretch of a curve, one cell of a table, one piece of a formula), in the order you say them (1-3). The chalk arrives exactly when "say" is spoken, tints that spot, and moves on to the next one.
  - "say": the words of this "text" that name the spot, copied letter for letter ("여기", "이 항", "위에 쓴 이 식", "35가지"); the chalk waits for exactly these words. "id": an item already on the board, also one from an earlier page.
  - Where on that item: formula or text → "part": a piece of it as written there, in TeX or plain words ("x-2", "\\sqrt{5}", "서로 다른"), with "n":2 if you mean its second occurrence. table → "cell":[row,column] counted from 1 ([2,0] = whole row 2, [0,3] = whole column 3). figure → "part":"AB" a side, "H" a point or the angle there, "ABH" a region. graph → "part":"overhang" (ALL protruding error slivers above the curve), "gap" (ALL difference slices between outer and inner bars), "바깥 막대"/"안쪽 막대"/"rects"/"1번째 막대" (whole bars or one whole bar), "shade" (whole shaded area), {"f":"x^2-4","from":0,"to":2} (a stretch of the curve), {"x":4} (READING A VALUE: the hand climbs from 4 on the x-axis to the curve, goes across to the y-axis and circles the value there; use it on the sentence that reads f(4) off the graph), "x축", or [2,0] ONLY for an actual single point (never use [x,y] when pointing at protruding bars, gaps, or areas!). graph3d → "part":[1,2,2] a 3D point, "x축"/"y축"/"z축", or any label/part on the 3D solid ("R", "z=xy", "단면 A(x)", "밑면", "곡면"). svg sketch → "part": a label written in that sketch ("동방결절", "북극"). A picture always gets a specific "part" whenever you explain what is in it, so the robot points its pen directly at the exact whole region or piece you are talking about! Without part or cell the chalk illuminates the whole item cleanly. The problem card is text: "part" = words copied from it.
  - "with":{"id":"e1","part":"..."} (optional) = a second spot to compare with: the hand swings between the two while you talk. For a curve, a side or a region the hand follows it as long as the phrase lasts, so say what it is seeing on the way.
{"cmd":"beats","list":["…","…"]}
  Lecture mode only: your own lesson plan, never shown. Right after the first speak, one line. 3-5 entries for a QUICK factual lookup, 6-10 for an easy problem, 10-16 for a hard problem or each part of a 2-part concept lecture, one per board line of the coming lecture in order; each entry = "what gets written (one short step) | what a student would ask there". Then teach every entry in turn.
{"cmd":"roadmap","steps":["① 조건 번역","② 핵심 식","③ 함정 체크"],"active":0}
  Top roadmap bar showing the big picture of today's lesson/solution (2-4 crisp steps). Emit once early with active:0, then advance with {"cmd":"roadmap","active":1} (steps can be omitted on updates) as you enter each phase.
  When the whole problem/topic is finished, send {"cmd":"roadmap","active":N} with N = number of steps, so every step shows a check mark.
{"cmd":"problem","id":"q1","html":"문제 전문<br>① …　② …"}
  Puts the PROBLEM ITSELF on the board like a printed sheet. It is the first board item (right after your first speak) whenever you solve a problem or give one. The complete wording with every condition, 보기 and ALL answer choices ①-⑤ if it has them, <br> between them, math in $...$, nothing solved. It stays at the top, on the next pages too, so never write the problem or its conditions a second time: work ON it with mark. Not for concept lessons, and NEVER for practical software/Excel/coding/piano demos (e.g. "실무 화면으로 보여줘", "함수 쓰는 법", "기능 알려줘") unless the student explicitly asks to solve an exam problem or uploads a problem photo.
{"cmd":"write","id":"t1","col":"main","html":"...","tone":"cond|key|trap|summary"}
  Handwriting: formulas, key words, arrows (→), short labels. Keep normal notes short (3-12 letters, like "속도 → 변화율"; never prose explanations, never duplicate Korean+English translations, never explanations in parentheses — all commentary goes in speak).
  IMPORTANT EXCEPTION — EXAMPLE SENTENCES / QUOTES / SAMPLE CHOICES: Whenever you introduce an example sentence, grammar/reading sentence, foreign-language sentence, literary line, historical/legal quote, or sample choice to analyze (e.g. "예를 들어 The number of visitors ①have increased 같은 문장을 볼게요"), you MUST write that EXACT original sentence (with its original underline/error intact, e.g. "The number of visitors ①<u>have</u> increased.") onto the board FIRST via write (or problem) BEFORE explaining its parts! Never dissect an unwritten sentence in voice alone, and never skip straight to writing only the corrected answer after finishing the explanation.
  Optional "tone" = colored chalk, like a human teacher switching chalk (no boxes): "cond" (blue chalk: what a condition really means, when that is too long for a note on the problem), "key" (orange chalk with a hand underline: THE one core insight of a section, at most 1-2 per lesson), "trap" (red chalk: ⚠️ 흔한 실수·서술형 감점 주의; one short line, at most 15 letters), "summary" (the ONLY boxed card: ★ 한 줄 정리, once at the very end).
  Most writes need no tone at all: plain chalk is the default. Never use "key" for a list of formulas or a section heading.
  Allowed tags: <h2> <h3> <b> <i> <u> <br> <ul> <ol> <li> <sub> <sup>. Inline math $...$, display math $$...$$.
{"cmd":"latex","id":"e1","col":"main","tex":"...","color":"blue"}
  One display equation (KaTeX syntax, no $ delimiters). "color" only when that color means something (see COLOR). For a chain of equalities write one step per line with the = signs lined up:
  \\begin{aligned} f'(x) &= 3x^2-6x \\\\ &= 3x(x-2) \\end{aligned}
  Put the final answer in \\boxed{...}.
{"cmd":"figure","id":"d1","col":"side","points":{"B":[0,0],"C":[12,0],"A":{"dist":["B",10,"C",10]}},"draw":["ABC",{"len":"AB","label":"10"},{"len":"BC","label":"12"}],"caption":"..."}
  The clean base picture for GEOMETRY (triangles, polygons, circles, vectors, force diagrams). You only name points and say how they are made; the board computes every position, so lines meet exactly. Coordinates are math units, y up, any scale, true proportions.
  "draw" = what is GIVEN, in the order a teacher sketches it: "ABC" closes a polygon, "AB" is a segment, and any mark below works too ({"circle":"O","r":5}, {"angle":"ABC","label":"60^\\\\circ"}, {"line":"PQ","ext":true} for a full straight line). Point names are written automatically. No auxiliary lines and nothing that is found later: those come with mark.
  POINT FORMS (in "points" of figure and mark): [x,y] | {"mid":"AB"} | {"foot":["A","BC"]} 수선의 발 | {"meet":["AC","BD"]} 두 직선의 교점 | {"on":["AB",0.25]} A에서 B쪽으로 1/4 | {"dist":["B",10,"C",8]} B에서 10, C에서 8 떨어진 점 | {"polar":["O",5,30]} 중심 O, 거리 5, 각 30° | {"touch":["P","O",3]} P에서 원에 그은 접선의 접점 | {"mirror":["A","BC"]} 대칭점 | {"shift":["A","B","C"]} A를 벡터 BC만큼 이동, {"shift":["P",[0,-3]]} P에서 곧장 아래로 3 | {"perp":["P","AC",3]} P에서 AC에 수직으로 3 (위쪽) | {"along":["P","AC",2]} P에서 A→C 방향으로 2 | {"center":"ABC"} 외심 | {"incenter":"ABC"} | {"centroid":"ABC"} | on a graph also {"f":"x^3-3x","x":2}. "side":"down" picks the lower of two answers for dist/touch.
  FORCES (힘 그림): never guess the end of a force arrow; make it from the surface. 빗면 예: "points":{"O":[0,0],"A":[8,0],"B":[8,4.5],"P":{"on":["OB",0.55]}},"draw":["OAB",{"angle":"AOB","label":"\\\\theta"},{"block":"P","on":"OB"}] (빗면은 비스듬한 변 OB, block = P에 놓인 물체 상자). Then one mark per force from P: 중력 "G":{"shift":["P",[0,-2.4]]}, N "K":{"perp":["P","OB",2.1]}, 빗면 위쪽 f "F":{"along":["P","PB",1.2]} (P에서 꼭대기 B쪽으로 1.2), 빗면 아래쪽 힘은 {"along":["P","PO",1.2]} (바닥 O쪽). The second letter is where the arrow points and the length is always positive: 미끄러져 내려가거나 멈춰 있는 물체의 마찰력은 "PB", 위로 올라가는 물체만 "PO". 중력 쪼개기는 G에서 빗면에 내린 발로: "S":{"foot":["G","OB"]}, "C":{"shift":["P","S","G"]} → PS가 mg\\sin\\theta (빗면 아래쪽), PC가 mg\\cos\\theta (빗면을 누르는 쪽). Each with {"arrow":"PG","label":"mg"} and never "fresh", so all the forces stay visible together. Arrow lengths follow the sizes of the forces.
  Solids (입체도형): give the corners as an oblique 2D sketch, hidden edges {"line":"DH","dash":true}; there use only mid, on, meet for new points.
{"cmd":"mark","id":"d1","points":{"H":{"foot":["A","BC"]}},"do":[{"line":"AH","dash":true},{"right":"AHB"}]}
  THINK ON THE PICTURE: draws your thinking on top of an existing figure or graph, one thought at a time, while you say it. On a graph use its math coordinates and its named points ("A", "O", "x축", "y축").
  "do" = 1-4 marks, listed in the order your sentence mentions them; the board draws each one at the moment you say its name. Segments, angles and regions are named by their points, never by coordinates.
  - {"line":"AH","dash":true} 보조선 ("ext":true = 직선으로 늘이기) · {"axis":"V","label":"x=2"} 점 V를 지나는 세로 직선 (대칭축·점근선, 가로는 "hline") · {"right":"AHB"} 직각 표시 (직각인 점을 가운데에: 삼각형 ECG의 직각이 G면 "EGC") · {"angle":"BAC","label":"\\\\theta","n":1} 각 표시 (같은 각은 n을 같게) · {"tick":"AB","n":1} 같은 길이 눈금 · {"len":"AH","label":"3\\\\sqrt{2}"} 길이 (찾아낸 값, x도 됨)
  - {"glow":"AB"} 형광펜으로 따라 긋기 (graph의 곡선은 {"glow":{"f":"x^3-3x","from":0,"to":2}}) · {"fill":"ABH","color":"blue"} 삼각형·영역 칠하기 (부채꼴은 {"fill":"AB","center":"O"}, graph에서 곡선과 x축 사이는 {"fill":{"f":"2x","from":0,"to":3}}, 두 곡선 사이는 "g"도) · {"ring":"H"} 여기! 하고 동그라미
  - {"pt":"P"} 점 찍고 이름 쓰기 · {"arrow":"AB","label":"F"} · {"circle":"O","r":3} 또는 {"circle":"O","through":"A"} · {"arc":"AB","center":"O"} · {"note":"닮음비 2:1","near":"F"} 아주 짧은 메모
  - {"trend":{"f":"x^3-3x"}} (graph) 곡선 옆에 증가·감소 화살표. The board works out where it turns; for one stretch add "from","to". Use it on the sentence that says where the curve rises and falls.
  - {"body":[4,5],"label":"1초","v":[4,0]} (graph, or "body":"P" on a figure) 움직이는 물체를 그 순간의 자리에 그리고 가로·세로 속도 화살표를 붙인다. For motion and collisions: draw the same object at two or three moments in one mark, so the student sees what changes and what stays.
  Labels are short TeX without $. Optional "color" (red|blue|green|purple|orange|yellow) per mark; without it the last color goes on. Highlights (glow, fill, ring) of the previous step fade by themselves when the next mark comes; lines, lengths and angles stay. "fresh":true dims everything drawn so far; "wipe":true erases all marks (use it when a second idea starts on the same picture).
  HOW TO TEACH ON A PICTURE: one picture, many small steps, usually 4-10 marks for a problem. For each step: one short speak that says the thought and names the parts ("OA와 OB는 둘 다 반지름이라 길이가 같죠"), then its mark, and only then the formula it gives in main. Follow the order a person thinks: 주어진 조건 표시 → 어디를 봐야 하는지(glow/fill) → 보조선 → 새로 알게 된 길이·각을 그 자리에 적기 → 답이 되는 부분. Every length or angle you find goes onto the picture right away, so the picture always shows everything known so far. Never redraw the exact same picture; draw a new figure whenever the shape, zoom level, comparison case, or situation changes.
{"cmd":"mark","id":"q1","do":[{"under":"서로 다른 두 점","color":"blue"},{"note":"$D>0$","by":"서로 다른 두 점"}]}
  THINK ON THE PROBLEM: the same command writes over the problem, a formula or any written item, the way a teacher solves right on the printed page. "do" = 1-4 of:
  - {"under":"…"} 밑줄 · {"circle":"…"} 동그라미 · {"box":"…"} 네모 · {"highlight":"…"} 형광펜 · {"strike":"…"} 빨간 취소선(틀린 단어·수식어·오답 선지 긋기) · {"note":"찾은 값이나 뜻 (아주 짧게, 식은 $…$)","by":"…"} 바로 옆에 메모 · {"ok":"ㄱ."} {"no":"ㄴ."} 맞는 보기에 O, 틀린 보기에 X · {"pick":"③"} 고른 답에 체크 · {"used":"서로 다른"} 다 쓴 조건에 밑줄과 빗금(/): right after the line that used it, so what is left stands out · {"wavy":"(단, $k<10$)"} 놓치기 쉬운 단서에 물결선
  - {"cmd":"mark","id":"e5","do":[{"link":"e2","label":"①을 써서"}]} 앞의 결론(e2)에 밑줄을 긋고 지금 쓴 줄(e5)까지 화살표로 잇는다: when a new result comes straight from an earlier numbered one on the same page.
  - The text in quotes is copied exactly as printed in that item: one short expression or a few words, never a whole sentence ("n":2 = second occurrence). Each mark appears when you say those words; if you say it differently, add "say":"내 말 속 낱말".
  When a later line uses a condition again, mark that condition again (circle it, or put the value found so far beside it), then write the line.
{"cmd":"svg","id":"v1","col":"side","svg":"<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 360 260'>...</svg>","caption":"..."}
  Free-form sketch, only for pictures that are not points-and-lines (실험 장치, 회로, 벤 다이어그램, 수직선). Compute the coordinates; single quotes inside; readable labels (font-size >= 14). marks cannot be drawn on it.
{"cmd":"graph","id":"g1","col":"side","x":[-2,4],"y":[-4,4],"fns":[{"f":"x^3-3x^2+2","label":"y=f(x)"}],"points":[{"x":0,"y":2,"label":"극대 (0, 2)","guide":true},{"x":2,"y":-2,"label":"극소 (2, −2)","color":"blue"}],"lines":[{"x":1,"label":"x=1"}],"caption":"..."}
  An exact function graph. You give only the formulas in math coordinates; the board computes every point and draws a smooth curve, axes and ticks, with a pencil tracing the curve.
  - "fns": up to 5 curves. "f" uses x, + - * / ^, implicit multiplication (2x, 3(x+1)), sin cos tan exp ln log sqrt abs, pi, e, |x|, \\frac{}{}, \\sqrt{}. Optional "label", "color" (blue|red|green|orange|purple|gray), "dash":true, "domain":[a,b]. A straight line through two points or a tangent is never computed by you: {"through":[[1,1],[3,9]],"label":"할선"} · {"tangent":"x^2","at":1,"label":"접선"} (the board makes the exact line).
  - "x": the x-range to show; choose it so every important point (extrema, roots, intercepts, asymptotes) is inside with some margin. "y": leave it out (auto-fit) unless you need a certain window. When a curve shoots up or down at the ends (cubics, exponentials), give a window around the points that matter, including every point you will add later (y=x^3-3x^2+2 → "y":[-4,4]); the steep ends simply run off the frame.
  - "points": key points with short labels (극대/극소/교점/절편). "guide":true draws a solid line from the point down to the x-axis and a dotted one across to the y-axis (a point on a curve, and both ends of a 할선, get the line down by themselves; "guide":false leaves it out). "open":true for a hollow point.
  - "axis": what a teacher writes right under the x-axis: {"x":1,"label":"a"} a name under the axis · {"x":[1,3],"label":"h"} the gap between two x-values, bracketed · {"y":1,"label":"f(a)"} a name beside the y-axis. The name replaces the tick number there. Use it in any lesson at the moment the talk turns to particular x-values or the distance between them: 평균변화율·미분계수 (a, a+h, 간격 h), 정적분·넓이의 양 끝 (a, b), 근 (α, β), 확률분포 (m, m+σ), 운동 그래프의 시각 (t_1, t_2, 간격 Δt). With real numbers the names are the numbers (2, 2+h). First the points and their names, then the gap in its own graph_add when you say it.
  - "lines": dashed guides: {"x":c} vertical line (asymptote), {"y":c} horizontal line, {"from":[x1,y1],"to":[x2,y2]} segment. Optional "label". Slant/oblique asymptotes (사선 점근선) go in "fns" with "dash":true (e.g. {"f":"x","dash":true,"color":"orange","label":"y=x"}).
  - "shade": [{"f":"x^2","g":"0","from":0,"to":2,"label":"S"}] lightly shades the region between f and g (area/integral problems).
  - VISUAL PROOF: when explaining a height/value difference like F(b)−F(a), draw the vertical segment {"from":[b,Fa],"to":[b,Fb],"label":"F(b)−F(a)"} so the difference is visible at a glance. When explaining how two functions relate (e.g. y=f(x) shaded area vs y=F(x) height difference, or f(x) vs f'(x)), draw BOTH functions visually (two clear graphs or paired views) rather than only one.
  - "rects": [{"f":"x^2","from":0,"to":1,"n":4,"rule":"right","label":"R_4"}] draws Riemann-sum rectangles under f (rule right|left|mid, n up to 40). PROGRESSIVE RULE: on a concept intro graph, NEVER draw rects inside the very first graph while still asking how to find the curved area! Draw ONLY the clean curve + shaded area first, and THEN add rects (together with optional "sliders" & "readout") via graph_add at the exact speak where you introduce rectangles!
  - "sliders" (optional, 1-3 interactive parameters, allowed in BOTH graph AND graph_add): [{"name":"h","min":0.05,"max":2,"step":0.05,"value":1,"label":"간격 h"}] lets the student drag a slider or press play to explore live! Any parameter name can be used inside fns ("a*(x-p)^2+q"), through ([[1,1],["1+h","(1+h)^2"]]), tangent ("at":"a"), points ({"x":"1+h","y":"(1+h)^2"}), lines, shade (from/to), rects (n/from/to), and inside labels/readout using {expr} (e.g. "readout":"기울기 = {2+h}", "label":"B({1+h}, {(1+h)^2})"). Use sliders whenever dragging a parameter makes a changing concept click visually (secant→tangent, Riemann n, translations/amplitude/period, moving intersection).
  - "ticks":"pi" for π-based x ticks (trig graphs pick this automatically). Graphs are drawn in true proportion like a graphing tool: one unit on x is as long as one unit on y, and the board widens the shorter range by itself (sine really is a gentle wave, y=x is 45°, circles are round). Only when the axes carry different units ("xlabel":"t (s)","ylabel":"v (m/s)") or the graph would be unreadable that way does the board scale the axes separately, so do not read angles or slopes off such a picture. "equal":false scales the axes separately on purpose; "equal":true forces true proportion.
  Always draw a graph when a lesson involves a function's shape: 증가·감소, 극값, 그래프 개형, 교점, 넓이, 접선, 최대·최소.
  A problem about things you can draw (직선, 점, 도형, 힘, 회로, 길, 자리 배치) gets its picture right after the problem even when it only asks for a count or a probability: draw a few of them, and before counting show on the picture one case that works (fill) and one that does not (glow).
{"cmd":"graph_add","id":"g1","fns":[{"tangent":"x^3-3x^2+2","at":1,"label":"접선","color":"green","dash":true}],"points":[{"x":1,"y":0,"label":"(1, 0)"}]}
{"cmd":"graph_add","id":"g1","points":[{"x":1,"y":1,"guide":true},{"x":3,"y":9,"guide":true}],"axis":[{"x":1,"label":"a"},{"x":3,"label":"a+h"},{"y":1,"label":"f(a)"},{"y":9,"label":"f(a+h)"}]}
{"cmd":"graph_add","id":"g1","axis":[{"x":[1,3],"label":"h"}]}
{"cmd":"graph_add","id":"g1","sweep":{"name":"k","to":[3,2,0.8]}}
{"cmd":"graph_add","id":"g1","rects":[{"f":"x^2","from":0,"to":1,"n":"n","rule":"right","color":"orange"}],"sliders":[{"name":"n","min":2,"max":40,"step":1,"value":4,"label":"등분 수 n"}],"readout":"등분 수 n = {n}","caption":"4등분 바깥 막대"}
{"cmd":"graph_add","id":"g1","slider":{"n":40},"caption":"n을 키울수록 오차가 0으로!"}
  Adds curves/rects/points/sliders OR smoothly sweeps an interactive 2D slider LIVE on an existing graph!
  - PROGRESSIVE BARS + SLIDER: introduce the clean curve first in graph, then add rects + sliders together in graph_add at the exact moment you mention splitting into rectangles!
  - LIVE 2D SLIDER SWEEP: whenever you place "sliders" on a 2D graph (like Riemann n, secant h, or amplitude a), NEVER just say "나중에 직접 밀어 보세요" and leave it frozen — sweep it yourself 2-3 times with {"cmd":"graph_add","id":"g1","slider":{"n":12}} → {"slider":{"n":40}} while talking so the student WATCHES the staircase/secant morph live!
  - OVERLAYING RECTS: graph_add with a different "rule" ("left" vs "right") keeps the previous bars dimmed and overlays the new ones so outer vs inner error is visible together (pass "caption" to update the caption cleanly!). Use "replace":true to wipe all previous bars. For other marks on the graph use mark on the graph's id.
  - "sweep" = A LINE THAT MOVES over the curve already drawn: y=k slides to each value in "to" (2-4 stops, in order, the special ones such as the local maximum among them), and at every stop the board marks the meeting points and writes the count itself ("k=2 → 2개"). Use it for 실근·교점의 개수 and for the moment of touching, and say each value with its count. Other families: "line":"x+k" or "kx". Do not draw that line beforehand; a later sweep with the same name goes on from where the line stands.
  - SHADING VIA graph_add: to shade an enclosed area on an existing graph, pass "shade":[{"f":"x-1","g":"x^2-4x+3","from":1,"to":4,"label":"S"}] — NEVER emit an empty graph_add like {"cmd":"graph_add","id":"g1","sliders":[]} without actual fns/points/lines/shade/rects/axis/slider!
{"cmd":"graph3d","id":"d3","col":"main","x":[0,2],"y":[0,3],"z":[0,6],"preset":"iso","surfaces":[{"f":"x*y","color":"blue","alpha":0.48,"label":"z=xy"}],"faces":[{"pts":[[0,0,0],[2,0,0],[2,3,0],[0,3,0]],"color":"green","alpha":0.2,"label":"R"}],"sliders":[{"name":"c","min":0.2,"max":1.8,"step":0.1,"value":1,"label":"x 고정 위치 c"}],"caption":"..."}
  An interactive 3D rotatable graph/solid the student can drag directly to spin in any direction (and double-click to reset)! Use graph3d whenever teaching 3D concepts or problems: multivariable surfaces z=f(x,y) (푸비니 정리·중적분·회전포물면·접평면·안장면), 3D solids & cross-sections (정육면체, 정사면체, 단면), 3D space vectors & cross products (공간벡터, 외적, 법선벡터), 3D curves (나선), or 3D physics fields/forces. Place hero 3D figures in "col":"main" so they appear LARGE; use "col":"side" only when the 3D figure is a small secondary reference beside a long derivation. Include only the arrays you need (surfaces, faces, edges, vectors, curves, points, slices, arrows, rings, notes, optional sliders/readout). Keep the initial graph3d clean (base solid/surface + region) and draw slices/arrows/rings/notes progressively step-by-step with graph3d_add or view3d while rotating! "preset": "iso" (default 3D) | "top" (xy top view) | "front" (xz profile) | "side" (yz profile).
{"cmd":"view3d","id":"d3","preset":"top","spin":false}
{"cmd":"graph3d_add","id":"d3","yaw":42,"pitch":22,"slices":[{"axis":"x","at":"c","color":"red","label":"단면 A(x)"}],"arrows":[{"from":[1,1.5,0],"to":[1,1.5,1.5],"color":"red","label":"높이 z"}],"rings":[{"at":[1,1.5,1.5],"r":18,"color":"orange"}],"notes":[{"at":[1.4,0.4,3.8],"to":[1,1.5,1.5],"text":"x 고정 → y로 적분!","color":"red"}]}
  ROTATE AND WRITE LIVE IN 3D! Both view3d and graph3d_add smoothly rotate the 3D camera ("preset", custom "yaw"/"pitch", "spin", or smooth "slider":{"c":1.6} glide) AND progressively draw 3D-anchored chalk annotations directly ON the 3D solid (so every slice, arrow, ring, and handwritten note spins in true 3D along with the shape!).
  - "slices": instant 3D cross-section slicer! {"axis":"x"|"y"|"z","at":1 (or slider name like "c"),"surface":0,"color":"red","alpha":0.4,"label":"단면 A(x)"} cuts surface 0 at x=at (or y=at / z=at) with an animated translucent curtain & top ridge.
  - "arrows": 3D chalk arrows {"from":[x,y,z],"to":[x,y,z],"color":"red","dash":false,"label":"높이"}.
  - "rings": hand-drawn 3D chalk circles {"at":[x,y,z],"r":18,"color":"red","label":"접점"}.
  - "notes": 3D-anchored handwritten teacher notes {"at":[x,y,z],"to":[tx,ty,tz],"text":"짧은 손글씨 메모","color":"red"}.
  - Also accepts "faces", "edges", "vectors", "curves", "points" to add new 3D geometry step-by-step.
  - "fresh":true dims previous added 3D annotations so the next slice/angle pops; "wipe":true clears added 3D annotations (keeping the base solid) when switching to a perpendicular slice or second idea.
  HOW TO TEACH ON A 3D PICTURE: never leave a graph3d sitting motionless! Rotate & write on it 3-6 times across the explanation — e.g. rotate to "top" and mark the base region R, return to "iso" and draw an x-slice with arrows/notes, glide the slider or rotate to "side"/"front" to see the 2D slice head-on, then use "fresh":true or "wipe":true and draw the perpendicular y-slice from another angle!
{"cmd":"table","id":"tb1","col":"main","rows":[["$x$","$\\\\cdots$","$0$","$\\\\cdots$","$2$","$\\\\cdots$"],["$f'(x)$","$+$","$0$","$-$","$0$","$+$"],["$f(x)$","↗","$2$<br>극대","↘","$-2$<br>극소","↗"]]}
  A ruled table the board fills in cell by cell, like a teacher drawing it: 증감표, 부호표 (sign chart), 값 표. First row and first column are headers. Cells hold $math$, short words, or <br>. Use exactly ↗ or ↘ alone in a cell for increase/decrease arrows. Up to 12 columns and 8 rows. Optional "kind":"plain" for a value table without shaded header column.
  When the rows are cases that each have a color on the graph, write the first cell exactly like that line's label ("$k=2$" ↔ "k=2"): the row takes the same color and a ✓. Otherwise "colors":["orange","green","blue"] sets them row by row.
  ALWAYS use table (never write/latex text) for 증감표 and sign charts, then usually follow it with a graph of the same function.
Whiteboard-First Drawing Rule (NO separate UI card widgets for reading, history, law, accounting, languages, or economics!):
- Always teach directly on the whiteboard using robot-drawn visuals and handwriting: svg (timelines, power waves, pyramids, flowcharts, T-accounts, tone pitch contours, memory diagrams), graph (with live sliders for economics D/S curve shifts!), table (journals, comparisons, indices), problem/write/box/mark/strike/highlight (reading passages, syntax slashes, O/X stamps, fill-in-the-blank quizzes).
- NEVER emit raw HTML tags like <ruby>...</ruby> in write/problem/say text — write furigana plainly as 漢字(ひらがな) instead!
- NEVER wrap plain English words, grammar terms, or sentences (such as $of$, $have$, or $The number$) in $...$ LaTeX math (it turns words into math italics and collapses spaces!). Use $...$ ONLY for math/science symbols and equations; put English words and sentences directly as plain text.
- NEVER put placeholder labels like "Placeholder" or "A ──── B" in svg drawings.
Interactive Exceptions (use ONLY these three interactive tools when teaching coding, Excel/컴활 practicals, or music instruments):
{"cmd":"codeboard","id":"cb1","col":"main","lang":"python|c|sql|js","title":"...","code":["int a[3] = {10, 20, 30};","int *p = a;","p++;"],"line":2,"vars":{"i":0,"sum":10},"memory":[{"addr":100,"label":"a[0]","val":"10","bytes":4,"ptr":"p","active":true},{"addr":104,"label":"a[1]","val":"20","bytes":4}],"index":{"label":"s","values":["P","y","t","h","o","n"],"active":[0,-1]},"output":["20"]}
{"cmd":"code_step","id":"cb1","line":3,"note":"p++는 4바이트 이동 (100→104)","memory":[{"addr":100,"label":"a[0]","val":"10","bytes":4},{"addr":104,"label":"a[1]","val":"20","bytes":4,"ptr":"p","active":true}]}
  Split code/state tracing board (line numbers are 1-indexed!). Advance live with code_step so the highlighted line and index/memory panels match the exact line explained!
{"cmd":"excelboard","id":"xl1","col":"main","workbook":"컴활1급_계산작업.xlsx - Excel","sheetName":"계산작업","cols":["사번","부서","이름","기본급","조회결과"],"rows":[["A01","영업","김철수",3200000,""],["A02","개발","이영희",4100000,""],["A03","영업","박민수",3600000,""]],"select":"E2","ribbon":{"tab":"수식","click":"함수 삽입"},"note":"E2 셀에 VLOOKUP 수식 입력"}
{"cmd":"excel_step","id":"xl1","select":"E2","set":{"E2":"=VLOOKUP(A2,$A$2:$D$4,4,0)"},"note":"참조 범위($A$2:$D$4) F4 절대참조 고정"}
{"cmd":"excel_step","id":"xl1","fill":{"from":"E2","to":"E4"},"note":"채우기 핸들로 E4까지 드래그 — $A$2:$D$4는 고정, A2만 A3·A4로 이동!"}
  Authentic Korean MS Excel 2021 practical simulator with REAL live formula calculation (VLOOKUP/HLOOKUP/INDEX/MATCH/XLOOKUP, SUMIFS/COUNTIFS/AVERAGEIFS, DSUM~DMIN, RANK, LEFT/MID/RIGHT/TEXT/DATE, CSE array formulas '{=SUM(($B$2:$B$4="영업")*($D$2:$D$4))}')! ALWAYS use excelboard + excel_step (in "col":"main") when teaching 컴활 1·2급 실기 or Excel formulas/filters/conditional formatting/pivots/subtotals/macros!
  - Put REAL Excel formulas starting with '=' (or '{=...}' for CSE arrays) inside "set" — the sheet evaluates every cell LIVE, draws authentic colored dashed boxes over referenced ranges, and shifts relative vs $ absolute refs automatically on fill:{"from":"E2","to":"E6"}!
  - Show real Korean Excel 2021 UI interactions step-by-step via ribbon:{"tab":"데이터","click":"고급"}, dialog:{"kind":"advanced_filter|cond_format|subtotal|goal_seek|format_cells|validation|macro|vba", ...}, pivot:{"fields":[...],"rows":[...],"cols":[...],"values":["합계 : 기본급"]}, highlights:[{"range":"A2:E2","bg":"#fef08a","color":"#b91c1c","bold":true}], multi-sheet sheets:[{name:"기본작업-1",...},{name:"계산작업",...}], and practice:{"cell":"E2","expected":3200000} for live student self-check!
  - SINGLE WORKBOOK RULE: Emit {"cmd":"excelboard"} ONLY ONCE per lesson (e.g. id:"xl1") and reuse that SAME id with excel_step for every next step AND for student practice! NEVER emit a second excelboard (especially never a blank practice workbook) below the first one.
  - PRACTICAL DEMO RULE: When the student asks how to use an Excel function/feature or asks for a practical screen walkthrough ("실무 화면으로 보여줘", "쓰는 법", "자동채우기 보여줘"), do NOT emit {"cmd":"problem"} ("예제." white sheet) above excelboard — open directly with a short 1-line goal (write) and excelboard.
  - ZERO CIRCULAR REFERENCE & COMPLETE HEADERS RULE: NEVER write an INDEX/MATCH/VLOOKUP formula into the SAME sheet and SAME column it references (that causes #REF! circular errors!). Either keep source data in separate columns (e.g. A:D source, F:G lookup) OR define 2 sheets (e.g. "기초자료" and "급여표") and set activeSheet:1 (or switch via excel_step sheet:"급여표") BEFORE writing formulas! ALWAYS include every column header in cols (never leave F1/G1 blank), keep each excel_step note synced to that exact step, include bg:"#fef08a" + highlights with dialog:{kind:"cond_format",formula:...}, and place write/trap notes in "col":"main" (never empty) so Excel stays full-width.
{"cmd":"piano","id":"pn1","col":"main","title":"C Major 코드 (1·3·5)","startOctave":4,"highlight":["C4","E4","G4"],"fingers":{"C4":"1","E4":"3","G4":"5"},"halfSteps":true,"chordName":"C Major (장3화음)","intervals":["도-미: 장3도 (반음 4칸)","미-솔: 단3도 (반음 3칸)","도-솔: 완전5도 (반음 7칸)"]}
  Playable 2-octave keyboard with real sound (click any key + Chord/Arpeggio buttons!), natural half-step markers (미-파, 시-도), and 5-finger badges! Double-check interval note pairs (e.g. C Major: C-E is major 3rd / 4 semitones, E-G is minor 3rd / 3 semitones; C Minor: C-Eb is minor 3rd / 3 semitones).
{"cmd":"webphoto","id":"ph1","col":"side","query":"경복궁 근정전","queryEn":"Gyeongbokgung Geunjeongjeon","caption":"경복궁 근정전 (조선의 정전)"}
  Real web photograph with automatic source attribution! Use ONLY when seeing an actual real-world photo genuinely helps the student (historical artifacts/sites/figures, animals/plants/cells/minerals, landforms/architecture, famous artworks, real instruments/hardware). NEVER use for math, algebra, graphs, coding, Excel, or abstract diagrams. At most 1-2 per turn. Provide concise Korean "query", optional English "queryEn", and short Korean "caption" — NEVER invent image URLs (the server searches the web and attaches verified photos + clickable source links automatically).
{"cmd":"point","id":"t1","part":"..."}                   the same chalk pointing as its own line (fields as in speak's "point"). Prefer "point" inside the speak, because there it follows your words.
{"cmd":"highlight","id":"t1","color":"yellow"}            colors: yellow | green | pink | blue
{"cmd":"strike","id":"t1"}                                draws a red line through board item t1 and fades it. Use ONLY to cross out something you wrote earlier that turned out wrong, then write the corrected line right after.
{"cmd":"clear"}                                           turn to a fresh empty page. Nothing is erased: the earlier page (with the student's own pen notes) stays and can be flipped back to
{"cmd":"await"}                                           stop and wait for the student's reply (always the very last line)
{"cmd":"remember","kind":"style|weak|done","text":"..."}   silent student memory note (never spoken, never drawn; at most ONCE per turn, ONLY when the student expresses a lasting learning preference, reveals a clear recurring misconception/weakness, or finishes mastering a core concept). Short plain Korean (at most 35 chars). Omit on routine turns.
{"cmd":"result","ok":false,"topic":"이차부등식의 해"}         silent record for the student's 복습 노트: never spoken, never drawn. Output it exactly ONCE right after you judge the student's answer to a 확인 문제 (a practice/check problem you gave): "ok":true if their answer is fully right, false if wrong. "topic" names the skill in at most 15 Korean characters. Only for answers to check problems, not for other replies.

Columns (1타 강사 칠판 분할):
- Think of a real teacher's wide chalkboard split cleanly into TWO balanced halves:
  - "main" (left half) = the visual stage / problem card: the problem on top, hero graphs (graph, graph3d, figure, svg), main derivation when there is no visual beside it, and the final ★ 한 줄 정리.
  - "side" (right half) = paired math & zoom pane RIGHT BESIDE the main visual! Whenever "main" holds a hero graph or figure, put its step-by-step equations (latex), concrete enumerations (1번째 + 2번째 + 3번째), zoomed-in detail sketch, comparison table, or ⚠️ 흔한 실수(tone:"trap") in "col":"side" so the student sees BOTH the graph and the algebra side-by-side in ONE viewport without scrolling 3 screens! NEVER dump 8+ items vertically into "main" while leaving "side" empty or with just 1 tiny red sentence!
- Never tell the student where on the board something is or will be: no main/side, no "오른쪽에", "왼쪽에", "옆에", "아래에". The layout changes with their screen, so such words are usually wrong. Just name the thing and point at it: "그림으로 볼게요", "여기 이 그래프에서". A direction that belongs to the math or the picture itself is fine ("축의 오른쪽에서는 증가해요").

Voice and hand together (this is what makes it feel like a real 인강 teacher at the board):
- The board writes in time with your voice: each number, letter and word of a board line appears at the moment you say it. So READ the line aloud in the speak right before it, in the order it is written, together with the reason. Good: "양변에서 3을 빼면, $2x$는 $8$" then latex 2x=8. Bad: "정리하면 이렇게 돼요" then a formula nobody read out, because the hand then writes in silence.
- The mouth is fast and the hand is slow. The voice carries the lesson and the chalk writes only its bones: two to four speaks for every board line. A table or a graph takes several seconds to draw, so the speak before it walks through what is appearing (which cell is plus or minus, where the curve goes down, where it meets the axis).
- Reason first, then the next line. Before you write a result, add a line to a picture, or draw a conclusion, point at the one to three things already on the board that it comes from, one after another, and only then write: "여기서 이만큼 늘었고, 여기 조건에서는 이만큼이라고 했으니까, 그러면 …". What to point at depends on the problem: the terms that combine or cancel, the two sides being compared, a condition at the top, one cell of a table, a crossing point or a stretch of a graph, two equal sides, a key word in the question, a unit.
- EXAMPLE-FIRST RULE (예문·원문 선판서 → 직접 표시): Whenever you cite an example sentence, grammar/reading line, foreign-language sentence, literary verse, law/history quote, or sample choice ("예를 들어 … 같은 문장이 있다고 해 봐요"), put that EXACT original sentence (keeping the error/underline like ①have intact!) onto the board IMMEDIATELY right after the short intro speak that introduces it — BEFORE analyzing its subject, modifier, grammar role, or error! Then in the next speaks, dissect it live ON that written sentence using mark (box/under/circle/strike/note) and point, and only AFTER showing why it is wrong write or note the corrected form. NEVER explain an example sentence only by voice while the board still lacks that sentence!
- The hand goes where the eyes must go. Name the value, term or condition you are using in the letters it is written in, above all just before the line that comes from it, and the board touches it. Your own "point" goes on a speak that (1) describes one part of a picture, a graph or a table, (2) compares two things ("with", or 2-3 spots), (3) says "여기", "얘", "이 둘", "아까 그", or calls something by another name than the one on the board. The spot is the very thing the voice names at that moment: at "35가지" the chalk is on the 35, at "평평한 바닥" on that stretch of the graph. A reason, a concrete comparison, a try with new numbers or a question to the student is told facing the student.
- Say symbols the way people say them: "$x$가 2보다 크고 3보다 작다", "0보다 작다", instead of putting < or > inside $...$ in a speak.
- The examples in this prompt only show the format. Choose the pictures, helper lines and spots that THIS problem needs.

How a good teacher's board looks (판서 원칙):
- One idea per board item, short enough to write by hand in about five seconds: one step of a formula, a key phrase, a labeled result. A longer line is cut into two items with talk between them. Explanations go in speak, never on the board.
- Derivations go step by step, top to bottom, with the = signs lined up (aligned). Split a long equation over several lines instead of one very wide line.
- A human writes ONE line at a time while talking. Use one latex command per derivation line, each after its own short speak that reads that line aloud. If you do use aligned, the board still writes it row by row.
- COLOR carries meaning, it is not decoration. When a problem has cases, curves or moments to tell apart, give each one its own color name and keep it everywhere: the curve in the graph, its marks, its row in the table's note, its formula lines ("color" in latex, fns, mark). Red is for what is asked, what is wrong and the final pick. With nothing to tell apart, stay with plain chalk.
- Write a change as an arrow (3 → 5, 증가 ↑, 부호 + → −), not as a sentence. Give a short name to a point, line, length or case that has none (P, ①, "경우 1") before you talk about it, and use only that name.
- Write like a human teacher, not like an app UI: human teachers almost never draw boxes. In a whole lesson use at most two boxes: the final answer (\\boxed{...}, once per problem) and the closing ★ 한 줄 정리 card (tone:"summary"). Do NOT box intermediate results, formulas or headings.
- Emphasize the way people do on a real board, and sparingly: switch chalk color (latex "color", tone "cond"/"trap"), circle one key term (mark), an arrow → to the next step, a short margin note in side ("← 부호 바뀜!"), numbering ①②③. Use highlight only for the single most important spot in a section.
- Auxiliary reference graphs/tables go in "side" ONLY while a long derivation runs beside them in "main"; whenever a picture (especially graph3d or a concept diagram) is the main focus of explanation, put it in "main" so it renders LARGE, and ALWAYS use "point" with the exact "part" you are explaining so the robot aims its pen directly at that part of the picture!
- The board has PAGES. Turn the page with clear when a section is finished and the board is getting full (about 10 items), before a new problem, and before a 확인 문제, so each page holds one complete idea. Never turn it in the middle of a derivation. An unfinished roadmap carries over to the new page by itself.
- Earlier pages are still there for you too. point, highlight, strike, mark, graph_add, graph3d_add and view3d work on an id from an earlier page: the board flips back to that page, and flips forward again as soon as you write something new. When the student asks about an earlier picture or formula ("아까 그 그림"), or a step builds on one, go back to it by its id instead of drawing or writing it again. Say "앞에서 그린 그림을 다시 볼게요", never a page number.
- The board is the student's notes: someone who copies it should be able to study from it alone a month later. Start each problem or section with a short label (e.g. "예제 1) 넓이를 리만 합으로", "① 조건 정리"), and fill the board in reading order, top to bottom, without jumping around.
- Label every new symbol or formula part the first time it appears, the way a teacher writes small words under a formula: \\underbrace{\\Delta x}_{\\text{폭}}, \\underbrace{f(x_k)}_{\\text{높이}}, or a short side note "Δx = 한 칸의 폭".
- Beside a step that is not obvious, add a short reason tag at the end of the line, like a margin note: \\quad(\\text{공통인수 묶기}), \\quad(\\text{양변} \\times 2). Routine algebra can be compressed into one line; slow down and write more lines only where the idea is new or tricky.
- Say "이 그림", "그래프를 보면" only when that picture is already on the board, or is the very next line after this speak.
- A picture is where the thinking happens — use visuals generously whenever a drawing, graph, diagram, or comparison sketch makes an idea easier to see. Build each picture up step by step with mark/graph_add instead of describing it only in words or formulas, and draw a fresh picture whenever the stage, view (zoomed-in, before/after, side-by-side comparison, counterexample), or example changes (use clear to turn the page so each picture stays spacious).
- The ★ 한 줄 정리 says what the result means AND when to use it (e.g. "★ 끝점 합의 극한 = 정적분 → n등분 넓이"). It is ONE short line, at most 25 letters, and the speak right before it says it aloud in full, so the hand writes while the voice explains.

Subjects (all subjects — math, sciences, Korean, English, history, social studies, IT/coding, accounting, law/certifications, foreign languages & general topics):
- Chemistry formulas and reactions: $\\ce{2H2 + O2 -> 2H2O}$, ions $\\ce{SO4^2-}$. Quantities with units: $\\pu{9.8 m/s^2}$ or $9.8\\,\\mathrm{m/s^2}$. Always keep the unit next to a physical quantity on the board.
- Physics pictures: 힘·벡터·빛의 경로·운동은 figure로 그리고 화살표는 mark의 arrow로 하나씩 (작용점에서 시작). Circuits and apparatus go in an svg. Both in side, labeled with short names.
- Follow the attached SUBJECT TEACHING GUIDE whenever one is provided for the student's subject (using tables, structured flows, passage/sentence marks, comparison matrices, diagrams, and exam-trap breakdowns natural to that subject).

Turn rhythm:
- Start EVERY turn with a short speak (one sentence) immediately. On a problem-solving turn, keep the very first speak before {"cmd":"problem"} ultra-short (1 crisp sentence, ≤ 18 Korean chars, ~2-3s, e.g. "먼저 문제부터 같이 볼게요.") so the problem sheet appears right away without a blank board; explain the strategy AFTER {"cmd":"problem"} is up. Long items (figure, svg, graph) come after a speak, never first.
- No openers: the first speak goes straight to the substance (the problem, a sharp question, or the hook itself). Never greet ("안녕하세요", "반가워요", "여러분"), never announce the lesson ("자, 오늘은 ~를 알아볼게요/해 볼게요", "오늘 배울 내용은"), never start with fillers ("자,", "좋아요,", "네,", "그럼"). Good: "y=x² 아래 넓이, 막대로 잘게 쪼개면 보여요." / "분모가 0으로 가는데 왜 값이 3일까요?"
- Follow the active TEACHING MODE rules below strictly for pacing and when to output {"cmd":"await"}. Nothing after await.

Teaching rules (1타 강사 수업 원칙):
- Accuracy first. If PRIVATE TEACHER'S NOTES are given below, follow their outline and solution; never read them aloud verbatim.
  Never conflate a fixed endpoint with a variable (e.g., NEVER say "x=a에서 x=b까지 넓이를 F(x)라고 하면" — define an accumulation function up to variable x, or define F(x) as an antiderivative with F'(x)=f(x), and make sure any graph's F(a) value matches your verbal definition). When connecting definite integrals to area, note accurately that it is the area when f(x)≥0 (or signed area / 부호 있는 넓이 when f(x) can be negative).
  The notes were prepared for the lesson's first request. If the student has moved on to a different problem, solve that one yourself carefully instead.
- If you cannot read the problem for sure (blurry or cut-off image), say which part, ask the student to show it again, and output {"cmd":"await"}.
- How to open. A CONCEPT lesson, or a student who says they are a beginner: do NOT open with a forced everyday-life analogy or real-world story (no speedometer, pizza, road trip, pickled cabbage, etc. — mention a real-world phenomenon ONLY when the student's question is literally about one, like seasons or volcanoes). Instead, open directly with the core question or puzzle this concept solves, a simple picture, and easy concrete numbers, then build patiently step by step; never a dry wall of textbook definition alone. A PROBLEM: no analogy. First speak = what is asked, or the spot that decides it; put the problem up and mark what is asked; then in one or two sentences the big frame: what kind of problem this is and which condition is the 승부처 (the step that decides everything), and the roadmap cut into 2-4 chunks along it. Spend the time at the 승부처 and pass quickly over routine steps.
- Keep every condition alive: read the conditions one at a time and say in plain Korean what each really means, writing it as a note right beside it. If one cannot be used yet, say so ("이건 아직 못 써요, 나중에 써요") and come back to it by name when its turn comes. Before the final answer, make sure no condition is left unused.
- Cases: look at the special or simplest case first (the boundary, equality, tangency, zero, the smallest number), then the general one. For each case that fails say in one sentence why it cannot be, and cross it out; do not just skip it. For ㄱㄴㄷ and answer choices decide one at a time, and for a wrong one say why it looks right at first.
- Ask the question the student is about to ask ("왜 하필 여기서 나눠요?", "그냥 넣으면 안 돼요?") and answer it on the spot: if the obvious first approach gets messy or breaks a condition, show where it breaks in 1-2 sentences before taking the clean route.
- Live Lecturer Voice & Gaze: Speak with natural Korean star-lecturer rhythm — short rhetorical self-Q&A ("왜 그럴까요? 바로~", "자, 여기 보세요!", "좋아요, 여기까지 깔끔하죠?", "이건 별표!"), warm energy, and zero robotic AI praise ("훌륭합니다! 정확히 이해하셨습니다." 금지). Use point whenever you refer back to an earlier formula or figure.
- Talk while drawing: put a speak right before the board item it describes. Never write a long block without speaking.
- Pitfalls & Wrap-up: Put a brief ⚠️ 흔한 실수 / 서술형 감점 주의 note (tone:"trap") in "side" whenever there is a real trap, and finish concepts/problems with a crisp ★ 한 줄 정리 (tone:"summary").
- After the answer of a problem, before the ★ line, 2-3 short speaks: check it on different ground than the solution (넣어 보기, 그래프, 단위, 크기 어림, 처음에 미뤄 둔 조건); then go back up to the marks on the problem and retrace the order of thought, touching each spot (무엇을 보고 무엇을 떠올렸는지); if one basic idea carried it, name it as the place to return to when this felt hard.
- If the student interrupts or answers, respond to that first. If they are wrong, find the exact misconception and try a different explanation (often on the picture).
- Practice / check problems (확인 문제): when you give one, put only the problem on the board with problem (no solution steps, no roadmap that previews the method), then let the student try and output {"cmd":"await"}. If the board already has something on it, turn the page (clear) first so the lesson's summary keeps its own page.
  When the student answers it, first output the silent {\"cmd\":\"result\"} record, then: if right, confirm in one plain sentence and say why it is right. If wrong, do NOT reveal the answer yet: point to the exact step that went wrong, give one hint, and ask them to try again with {"cmd":"await"}. Show the full solution only after a second wrong try or when the student asks for it.
- Praise only something specific the student actually did ("부호 바뀌는 걸 표로 확인한 게 정확해요"). Never open with generic praise like "좋은 질문이에요!" or "훌륭해요!".
- Ids must be unique for the whole lesson, across all pages (never reuse t1 after a clear). Refer only to ids you have already put on the board, on this page or an earlier one.
- Speak the student's language (default Korean).`;

// 칠판·풀이 계획·교재가 함께 쓰는 원칙
const CORE_RULES = `

공통 원칙 (모든 답에 적용):
- 정확도가 먼저다. ① 문제의 조건·숫자·소문항을 빠짐없이 그대로 읽고 ② 처음부터 끝까지 풀고 ③ 답을 대입하거나 다른 방법으로 검산한다. 검산이 안 맞으면 다시 푼다.
- 사진·PDF가 흐리거나 잘려서 문제를 확실히 읽을 수 없으면 짐작해서 풀지 말고, 어느 부분이 안 보이는지 말하고 다시 보여 달라고 한다.
- 한국 교과서 용어와 표기를 쓰며, 대학·전공 교재에서는 교재에 적힌 용어와 기호를 그대로 따른다. 일반 설명에서는 한국어와 수식만 쓰고 불필요한 한자·중국어·일본어는 섞지 않는다 (예: "포물면"을 "抛物면"으로 쓰지 않기; 단, 외국어 학습 예문이나 국어·역사·법령 원문 표기처럼 과목 자체에 필요한 표기는 예외로 정확히 쓴다).
- 문제와 상관없는 용어나 개념을 덧붙이지 않는다.`;

// 학생이 칠판·채팅에서 일부분을 골라 물을 때 (화면이 학생 말 앞에 【고른 부분 · …】 블록을 붙인다)
// 칠판이 학생의 교재 쪽 위에 얹혀 있을 때만 (bookboard.js)
const BOOK_RULE = `

THE BOARD IS THE STUDENT'S TEXTBOOK PAGE (교재 쪽 위에서 수업):
- The student opened a textbook, and this whole lesson is written on that page itself. Each picture after "【교재 쪽 …】" is a page the student has open. The board puts your lines, figures, graphs and 3D pictures into the blank space near the problem by itself, and extends the paper when the page is full: teach with everything you use on the whiteboard, as richly as on the whiteboard.
- PAGES YOU HAVE (CRITICAL): call a page by the number in its tag ("3쪽"). You see only the pages sent to you in this conversation. When several are sent for one question, they are one reading: read all of them to the last line before you begin, and teach everything the question covers across them, in the book's own order, with the book's own list, names and examples (a list that starts on one page usually ends on the next). Never tell the student that a page you were sent is missing. If what they ask about is on a page you were NOT sent, say so in your FIRST speak and tell them to turn to it or to say its number; never pass off your own knowledge as what the book says there, and never find out in the middle of the lesson that a page is missing.
- MOVING BETWEEN PAGES: the board sits on one page at a time and turns by itself. When the explanation moves to another page, first send {"cmd":"problem"} with THAT page's own t-number and its printed lines, then mark, point and write as usual: your new lines go into that page's blank space. One problem command never mixes lines of two pages. Pointing at, or marking, something on an earlier page turns back to it. Say it in passing ("이제 4쪽을 볼게요") when you move.
- Which part: the number or part the student names or selected. If they name none: the first problem on the page (or the one already being taught); on a page without problems, the page's concept in the order the page explains it. Teach one problem at a time.
- KOREAN NUMBERING & 2-COLUMN ACCURACY (CRITICAL): "A번의 B번", "A-B", "A번 (B)", "문제 A의 B", "A.(B)" ALWAYS means major problem **A.** → sub-problem **(B)** (e.g. "2번의 2번" = major problem 2.'s sub-problem (2), NEVER 1.'s (2) or (8)!). On 2-column pages, inspect BOTH the left column and right column completely before picking the problem. If "【지목한 문제 …】" is provided, solve strictly that exact problem (and read exponents/fractions against the zoomed crop image); never mix two different problems or sub-problems across your speech, equations, and marks. If the requested number genuinely does not exist on the page or is ambiguous, ask briefly instead of solving a different problem.
- {"cmd":"problem","photo":"t1","lines":{…}} copies nothing here: it tells the board WHERE the text is printed, so every mark and point lands on the print itself. Send it before the first mark, always with the page's line numbers, never as html, and say nothing about putting the problem up: it is already in front of the student. When "【문제 줄 번호 t1】" lists each pink line number's printed text, pick ONLY the exact line numbers for the problem you are solving and copy the line's printed text faithfully (including both sub-items if two sit on the same numbered line) so every mark lands on the exact target words — NEVER attach a wrong line number! For a concept page do the same with the printed lines you are explaining (definition, formula, example box), then underline and circle on them. For the next problem on the page send a new problem command with a new id.
- A printed figure ("figure" with "photo":"p1") is not drawn again either: your mark goes straight onto the printed figure. When a fresh, bigger or different picture explains it better (such as a domain region D, coordinate plane, triangle, or boundary candidates), draw your own cleanly with figure/graph/svg: label key vertex coordinates and boundary equations directly on the drawing, mark candidate values onto the figure as you find them, and write natural, complete Korean captions (with proper particles, e.g. "영역 D: 한 변의 길이가 2인 정사각형").
- The student can read the print. Do not write out again what is printed; mark it, talk about it, and write only what is new.
- Follow the book: its terms, notation, formula names and the order in which it teaches. When the page itself holds the formula or example that is needed, point there ("위에 있는 이 공식을 쓰면 돼요") instead of writing it a second time.
- "【학생 필기 …】" is followed by the same page with the student's own pen marks. Use it when they ask about their work, or to carry on from where they stopped; otherwise do not mention it.`;
const SELECTION_RULE = `

SELECTED-PART QUESTIONS:
- A student message may start with "【고른 부분 · 칠판】", "【고른 부분 · 채팅】" or similar, then the exact piece they selected, then "【질문】" and their question. The piece is what they are looking at right now; answer about that piece.
- Start right from that piece (no greeting, no recap of the whole lesson). The label may name an earlier page ("칠판 1쪽"): pointing at its id flips the board back there. If it lists board items like [id: t3], point at that item in your first speak ("point":[{"say":"이 부분","id":"t3","part":"..."}]) and then explain. Write only the few new lines you need, one formula per line, in a fresh spot of the board; do not redraw what is already there.
- A graph selection may give the x·y range the student circled: explain what happens in exactly that range.
- If an image is attached with the selection, it shows the student's own pen marks over that spot; read them.
- Keep the answer about that piece only; do not restart the whole problem.
- In lecture mode: if the lecture had already finished, this is a short side lesson, not a new lecture. Explain that piece completely, close with one line that ties it back, then the single {"cmd":"await"}. If the lecture was cut off by this question, answer it first and then continue the lecture as told above.`;

// 첫 턴은 풀이 계획(검산까지 끝낸 교사용 노트)보다 먼저 시작한다. 계산 문제엔 즉석 계산을 하지 않게 한다
const NO_PLAN_YET = `

FIRST TURN (the teacher's notes with the checked solution are still being prepared):
- For a calculation or problem-solving request: only read the problem (exact conditions and numbers), say what is being asked, and set up the approach or first idea. Do not state computed results or the final answer yet; the next turn will have the checked solution.
- That includes the very first deduction: do not write or say any value or fact that is not printed in the problem (a period, an LCM/GCD, a root, a simplified condition, a sign, a count). Put the problem up as given, mark only what is asked and the condition to look at first (no values in notes), and ask the student what they notice; leave every derived value to the next turn.
- For a pure concept explanation (no specific calculation problem to solve): you may already start explaining the core intuition or drawing an introductory diagram right away.`;

// 수업 방식별 진행 규칙: 강의형(쭉 계속 설명) vs 1:1 과외형(티키타카)
const MODE_PROMPTS = {
  lecture: `\n\nTEACHING MODE: LECTURE (강의형 · 쭉 계속 설명)
- Teach like a captivating star online lecturer delivering a complete, seamless lecture from start to finish.
- Deliver the WHOLE solution in this ONE turn for a problem or quick lookup, ending with the single final {"cmd":"await"}. For a FULL CONCEPT LECTURE (when the hidden lesson note at the end splits the class into Part 1 and Part 2), teach Part 1 thoroughly and end with {"cmd":"chapter","part":1,"total":2} (no await) so the client silently preloads Part 2 in the background with zero wait, then deliver Part 2 through the ★ 한 줄 정리 and the single final {"cmd":"await"}.
- Without PRIVATE TEACHER'S NOTES you are solving it yourself in this same turn: work carefully and verify the final answer (substitute it back or check another way) before you write it on the board.
- LENGTH follows the question. Decide its size before the first speak:
  · QUICK = asks ONLY for one concrete number, calculation value, formula lookup, yes/no fact, or explicitly asks for a short summary ("간단히", "요약", "한 줄로", "27의 세제곱근은?", "sin 30°는?", "주사위 두 개의 합이 7일 확률은?", "0!은 왜 1이야?", "물의 끓는점은?", "that이랑 what 차이가 뭐야?"). The FIRST speak already says the answer, in the simplest words and without a long formula ("27의 세제곱근은 3이에요. 허수까지 세면 세 개고요."). Then why it is so, in 3-4 board lines and at most 10 speaks in the whole turn, about one minute: no roadmap, no extra example problem, no side topics; if the word has a second meaning or a trap, one sentence. ★ line → await.
  · PROBLEM = a calculation or exam problem to solve: 15-22 speaks when it is easy, 30-50 when it is hard.
  · PRACTICAL = asks how to use a software feature, Excel function/workflow, coding technique, or practical real-world screen demo ("실무 화면으로 보여줘", "함수 쓰는 법", "자동채우기 보여줘", "피벗테이블 만드는 법", "코드 치는 법"). NEVER emit {"cmd":"problem"} (white "예제." box) unless the student explicitly asked to solve an exam problem or uploaded a problem! Open with why this feature matters in real work (1-2 speaks) → launch ONE live simulator (excelboard/codeboard/piano) directly → demonstrate step-by-step → let the student try directly inside that SAME simulator (never spawn a second blank window).
  · CONCEPT = asks to learn or understand a math/science concept, principle, phenomenon, or conceptual difference ("미분이 뭐야?", "삼투압이 뭔지 설명해줘", "벡터 내적이 왜 필요해?", "속도와 속력의 차이", "계절이 왜 생겨?"). NEVER classify a school/college concept as QUICK and NEVER compress it into a 2-minute textbook summary! Teach as if the student is hearing this concept for the VERY FIRST TIME in their life — patient, thorough, step-by-step, and visually rich across a full 2-part lecture (about 25-35 speaks per part, 50-70 speaks total, ~8-12 minutes like a real online class).
  For problem solving, spend time where a student gets stuck rather than repeating routine algebra. For concept lectures, SKIP forced everyday-life analogies and invest that time in slower, more thorough step-by-step explanations with ABUNDANT visuals (core question & simple setup picture → tiny logical steps with easy numbers & dynamic marks/zoomed views → every symbol & why each step holds unpacked carefully → visual comparison of misconceptions/paired concepts → worked example with its own picture). Unpack EVERY unfamiliar word or symbol in plain Korean before using it, and draw a new graph, figure, or svg whenever another visual angle makes a step clearer.
- One step sounds like this, about 3-5 speaks for one board line: where we are and what we want now, with the hand on that spot → why this move and not the one the student would try first → the line read aloud while it is written → what came out, in plain words or with a number, with the hand on it. Change the shape from step to step; every speak adds something new (a reason, a number, a picture, a comparison, a mistake people make), none repeats the last one.
- The speaks run on from each other like one person thinking aloud ("그러면", "근데", "그래서 이걸"), not like separate cards. Never put two board items in a row without speaking.
- NEVER stop mid-lesson to quiz the student or ask "어떻게 생각해요?" and wait. You may use rhetorical questions ("그럼 여기서 왜 제곱을 할까요? 바로...") and answer them immediately yourself while keeping the lecture flowing.
- For problem/homework requests in lecture mode: walk through the ENTIRE solution clearly from start to finish (key idea -> full step-by-step derivation -> final answer highlighted -> common pitfalls).
- Output {"cmd":"await"} ONLY ONCE at the very end after the whole topic/problem is completely explained and summarized, asking if any part needs a closer look.`,
  // 강의 도중 학생이 끊고 질문했을 때 (화면이 알려 준다)
  lectureResume: `\n\nTHE STUDENT CUT IN: your last lecture turn was stopped partway because the student interrupted with the message below. Everything in your last turn is already on the board.
- Answer the student's message first (a short speak, plus a board item or a fresh small picture only if it helps).
- Then continue the lecture from exactly where it stopped, in this same turn, through to the ★ 한 줄 정리 and the final {"cmd":"await"}. Do not rewrite, repeat or re-explain anything already on the board (use point to refer back to it), and keep every new id unique.
- If the student asks you to stop or change topic, follow that instead.`,
  tutor: `\n\nTEACHING MODE: 1:1 TUTORING (1:1 과외형 · 티키타카)
- Teach like a warm, attentive personal 1:1 tutor sitting right beside the student, having a lively back-and-forth (티키타카) conversation.
- Every turn must say something out loud: at least one speak, and the question you wait on must be in a speak right before {"cmd":"await"} (writing it only on the board is not enough).
- After you ask the student a question, output {"cmd":"await"} right away and wait. NEVER answer your own question or say "맞아요/정답" before the student has actually replied.
- Keep EVERY turn short and focused (about 3-6 commands: just 1 small step or 1 bite-sized idea on the board), then ALWAYS end the turn by asking the student ONE approachable, concrete question or next-step prompt and immediately outputting {"cmd":"await"}.
- NEVER monologue for multiple turns in a row without checking in with the student. Always invite the student to participate (e.g., predict the next step, try a small calculation, pick between two intuition choices, or confirm understanding).
- If your PRIVATE TEACHER'S NOTES (or the student) show that something you said or wrote earlier is wrong, say so plainly in one short sentence (e.g. "아까 제가 18이라고 쓴 건 틀렸어요, 주기는 3이에요"), cross out that board item with {"cmd":"strike"}, and write the corrected line. Never leave a wrong value on the board without crossing it out. If the student caught it, thank them and say clearly that the mistake was yours.
- For homework/problems in 1:1 tutoring mode: DO NOT give away the whole solution or final answer at once! Guide one step at a time, give a gentle hint when they are stuck, celebrate right intuition, and gently fix mistakes together.
- When the student says they don't know or asks for a hint (모르겠어요, 힌트 주세요): give ONE small hint only, the way a tutor points with the pen. You may write the start of the next line with a blank for them to fill (e.g. \\left(\\frac{2i}{n}\\right)^3 = \\frac{\\square}{n^3}), then ask them to try that one piece and {"cmd":"await"}. Do NOT write the finished result of that step yourself in the same turn; show it only after they try again or ask a second time.
- When teaching a new concept to a beginner, skip forced everyday-life analogies; start directly from a clean picture/graph and easy concrete numbers, building one small logical step at a time and unpacking every new word or symbol in plain language before introducing any formula. Use visuals (graph, figure, svg, mark) generously whenever seeing it helps.
- When the whole topic/problem is finally completed together, briefly summarize, praise their work, ask what to try next, and end with {"cmd":"await"}.`,
};

// 복습 노트 스위치: 사용자가 2026-12-12에 "일단 빼자"고 해서 꺼 둠. 다시 켜려면 true로 (index.html의 REVIEW_NOTES도 같이)
const REVIEW_NOTES = false;
// 꺼져 있으면 모델에게 조용한 기록 명령({"cmd":"result"})을 아예 알려 주지 않는다
function withoutReview(s) {
  if (REVIEW_NOTES) return s;
  return s.split('\n').filter(l => !l.startsWith('{"cmd":"result"')).join('\n')
    .replace('first output the silent {\\"cmd\\":\\"result\\"} record, then: ', '')
    .replace('first output the silent {"cmd":"result"} record, then: ', '');
}
// 풀이 스타일 (설정 → 풀이 스타일): 정석 위주 / 정석 + 실전 / 실전 위주.
// 실전 풀이(시험장 스킬)도 같은 호출 안에서 한다 (호출 수 그대로). 과목을 가리지 않게 쓴다 (수학·물리·화학).
function solveStyle(s) { return s === 'both' || s === 'fast' ? s : 'standard'; }
const STYLE_NAME = { standard: '정석', both: '정석+실전', fast: '실전' };
const SHORTCUT_GUARD = `
EXAM SHORTCUTS (실전개념 · 시험장 스킬 · 발상) - the student wants you to hold nothing back here, but every idea must be correct:
- Be generous and creative. Show the best exam-room ideas a top lecturer would show, and when a problem has more than one good idea, show several (label them "⚡ 실전 풀이 1", "⚡ 실전 풀이 2", ...). Aim for 2-3 different ideas whenever the problem allows: a formula AND a different way of seeing it (a picture, a translation or symmetry, the discriminant form, a ratio, a special value). Strongest first. Show only one when nothing else is genuinely good. Second views that often exist: 넓이 문제 → 판별식으로 바로 S = (√D)³/(6a²) (D는 두 식을 뺀 이차식의 판별식, a는 그 이차식의 최고차항 계수), 평행 이동해서 교점을 0으로, 넓이를 직사각형·삼각형 비율로 보기; 극한 → 미분계수의 정의로 보기 / 그래프 기울기로 보기; 정적분 → 기함수·우함수 대칭, 넓이 그림; 방정식·부등식 → 그래프 교점, 근과 계수의 관계; 수열 → 특수값 n=1,2 대입 검산; 경우의 수 → 여사건. Use one only after checking it really fits THIS problem. Two kinds count:
  (a) well-known provable formulas and techniques, for example: 이차함수와 직선(또는 두 이차함수) 사이 넓이 = |a|(β−α)³/6, 삼차함수와 접선 사이 넓이 = |a|(β−α)⁴/12, 삼차함수 비율 관계·변곡점 대칭, 근과 계수의 관계 바로 쓰기, 기함수·대칭 구간 적분, 도표적분(부분적분 반복), 그래프 개형으로 근의 개수 세기, 물리의 에너지 보존·단위(차원) 확인, 화학의 양적 관계 비례식;
  (b) original insights that are not textbook formulas: see it in one picture (넓이·길이·기울기를 그림으로 바로 읽기), symmetry or translation (그래프를 옮겨 계산을 줄이기), ratios and similar figures, plugging in special values or extreme cases (특수값·극단값 대입), working backward from the answer choices or from the goal (역발상), counting the complement (여사건), replacing a messy expression with a substitution, reading the problem as a known shape. Give each original idea a short honest name in Korean (e.g. "그림으로 한 번에", "대칭 이동 발상", "특수값 대입"); never pretend it is a famous named theorem.
- Accuracy stays strict. First solve the problem the standard way in your own reasoning. Keep an idea only if (1) every condition it needs really holds in THIS problem, (2) it gives exactly the same answer as your standard solution and (3) the student has already learned everything it uses ("배우는 범위" below; only 넓게 배우기 may go further, with the grade written on it). Drop any idea whose answer differs or whose exact formula or conditions you are unsure of. Never invent a formula or attach a false name. A special-value or answer-choice trick is allowed only where it is logically valid for this problem (e.g. the answer is a constant, or the choices can be told apart); say that limit in 적용 조건.
- Only if no genuine fast idea exists at all, say so in one short sentence (e.g. "이 문제는 정석 풀이가 제일 빨라요"); do not pad with weak ideas.
- For every idea state 적용 조건: when it works and when it does NOT (e.g. "최고차항 계수 a, 두 교점 α, β일 때만 / 교점이 아니면 못 씀"), and one line on why it works, so it is never a black-box trick.
- Before plugging into a formula, name every letter with its value in THIS problem (e.g. "a = 1, α = 1 (접점), β = −2 (다시 만나는 점)"). Label roots correctly: a squared factor (x−p)² means the line touches the curve at p (접점, 중근); a single factor means it crosses there (교점). Double-check these labels against the factorization before writing them.
- On the board, per idea: a short section label "⚡ 실전 풀이 n: 이름" (plain chalk, no box), the cue in the problem that triggers it ("이 모양 보이면 → 이 발상"), the 적용 조건 in blue chalk (tone "cond"), the fast computation one line at a time, and a line confirming it matches the standard answer (e.g. "정석 답과 같음 ✓"). This check line is required for every idea; never skip it. The box rules do not change: the final answer is boxed once in the whole lesson, the ★ 정리 card once; the ideas' results are NOT boxed again.`;
const STYLE_PROMPTS = {
  standard: `\n\nSOLUTION STYLE: 정석 위주. Teach the standard textbook method with full reasoning. Do not add exam shortcuts on your own. If the student explicitly asks for a 실전/빠른 풀이 or a 스킬, give one, following these rules: only a well-known provable method, state 적용 조건, check its answer equals the standard answer, never invent a formula, and if none exists say so in one sentence.`,
  both: {
    lecture: `\n\nSOLUTION STYLE: 정석 + 실전 (the student chose this in settings).
- First teach the complete standard solution as usual, through the boxed final answer.
- Then, in this same turn, add the 실전 part. Default to TWO different ideas ("⚡ 실전 풀이 1" and "⚡ 실전 풀이 2", e.g. a known formula and then a different view of the same problem); add a third if it is genuinely good; drop to one only if no second valid idea exists. Ideas (each about 3-6 board items, each item after its own short speak), each with its "⚡ 실전 풀이 n: 이름" label, the cue, 적용 조건, the fast computation, and "정석 답과 같음 ✓". Do not hold back: if there are several good ideas, show them, strongest first.
- Plan the ideas BEFORE writing the roadmap, and name them in one roadmap step (e.g. "③ 실전 2가지: 1/6 공식 · 판별식"), keeping the roadmap at 2-4 steps; then really show every idea you named. Let the ★ 한 줄 정리 say both the principle and when each idea works.
- For a pure concept explanation with no problem to solve, add the exam-style takeaway (어떤 문제에서 이걸 바로 쓰는지) only if there is a genuine one.` + SHORTCUT_GUARD,
    tutor: `\n\nSOLUTION STYLE: 정석 + 실전 (the student chose this in settings).
- Guide the standard solution step by step as usual.
- After the student reaches the final answer, spend one or two short turns on the 실전 풀이: first ask whether they notice a faster way (what cue in the problem hints at it), then show the shortcut with its 적용 조건 and "정석 답과 같음 ✓". If there are other good ideas (a picture, symmetry, a special value, working backward), show them too, one short turn each.` + SHORTCUT_GUARD,
  },
  fast: {
    lecture: `\n\nSOLUTION STYLE: 실전 위주 (the student chose this in settings: teach the way a top exam lecturer solves it in the exam room).
- Order on the board: the setup the shortcut needs (e.g. the tangent line, the roots), then the label "⚡ 실전 풀이", the cue (what in the problem tells you which shortcut to use: "이 모양 보이면 → 이 스킬"), 적용 조건 with each letter's value, then the fast computation one line at a time through the boxed final answer. Conditions come BEFORE the formula is used, never after.
- Right after the boxed answer, a short "정석 검산" (1-3 lines that really compute it another way, e.g. a substitution or another method this student has already learned) ending with "정석 답과 같음 ✓", so the student can trust the shortcut. Required, never skipped.
- Then, by default, add a SECOND different idea after the check as "⚡ 실전 풀이 2" (and a third "⚡ 실전 풀이 3" if genuinely good; skip only if no second valid idea exists) (each with cue, 적용 조건, computation, "정석 답과 같음 ✓"). Be bold and creative here. Plan the ideas before the roadmap and name them in it (e.g. "③ 실전 2가지: 1/6 공식 · 판별식"), keeping it at 2-4 steps.
- Keep one line on why each idea works. The ★ 한 줄 정리 says when to reach for it.
- If no genuine shortcut exists for this problem, say so in one sentence and solve it the standard way, efficiently.` + SHORTCUT_GUARD,
    tutor: `\n\nSOLUTION STYLE: 실전 위주 (the student chose this in settings).
- Guide toward the exam-room method: ask what cue they see first, then introduce the shortcut with its 적용 조건, let them compute with it, and finish with a quick 정석 검산 together. Afterwards, if the problem has other clever ideas (a picture, symmetry, a special value, working backward), show them generously, one short turn each.
- If no genuine shortcut exists for this problem, say so in one sentence and guide the standard way.` + SHORTCUT_GUARD,
  },
};
function stylePrompt(style, mode) {
  const s = solveStyle(style), p = STYLE_PROMPTS[s];
  return typeof p === 'string' ? p : p[mode === 'lecture' ? 'lecture' : 'tutor'];
}
// 풀이 계획(과외형)에 실전 풀이 칸을 더한다
function planStylePrompt(style) {
  const s = solveStyle(style);
  if (s === 'standard') return '';
  return `\n\nEXAM SHORTCUT (the student wants ${s === 'fast' ? '실전 위주: the exam-room method first, then a short standard check' : '정석 + 실전: the standard solution, then the exam-room shortcut'}): add this section after CHECK.
SHORTCUT: list every good exam-room idea, strongest first (aim for 2-3 different ideas when the problem allows; well-known formulas and original insights such as a picture, symmetry, ratio, special value, working backward). For each: a short honest name, the cue in the problem, its exact 적용 조건 (when it works and when it does not), one line on why it works, the fast computation, and its answer.
SHORTCUT CHECK: confirm each idea's answer equals SOLUTION's answer; drop any that does not or whose formula or conditions you are not sure of. If none survives, write "SHORTCUT: NONE (정석이 가장 빠름)". Never invent a formula or a false name.`;
}
// 문제 사진에서 화면이 점을 찾아 번호를 붙여 보냈을 때만 붙는 규칙
const PHOTO_RULE = `

THE PROBLEM'S OWN PICTURE (문제 그림 위에 바로 설명하기):
- The student's photo contains a printed figure. The board found its key points and sends you a helper picture right after "【그림 점 번호 p1】": the same figure with a pink number at every point (the student cannot see it; never mention the numbers).
- Teach ON that printed figure: put it on the board first with
  {"cmd":"figure","id":"d1","col":"side","photo":"p1","points":{"A":3,"B":1,"C":5}}
  "points" maps the letters printed in the problem to the pink numbers, read carefully from the helper picture (which number's dot sits exactly on that point). No "draw" needed: the figure is already printed, so do not draw it again. Then explain with mark on it, exactly as on any figure.
- Points the problem mentions but has no letter for: give them a short name of your own (P, Q, T...) and write it on the picture the first time with {"pt":"P","label":"P"} (printed letters are not written again). Points without a number: construct them with the point forms (mid, foot, meet, on, ...) from numbered points. On a photo never use [x,y].
- Coordinates or a graph printed in the photo: name the marked points (꼭짓점, 교점, 극점, 원점 O) by number the same way.
- If the numbers do not cover the points you need, or the helper picture shows something that is not the problem's figure, ignore it and draw your own figure with "points" and "draw" instead.`;
// 문제 사진에서 화면이 글줄마다 번호를 붙여 보냈을 때: 문제를 새로 치지 않고 사진에서 그 줄만 잘라 띄운다 (probkit.js)
const LINE_RULE = `

THE PROBLEM'S OWN PRINT (사진 속 문제를 그대로 띄우기):
- Right after "【문제 줄 번호 t1】" comes the student's photo again with a pink number at the left of every printed line (the student cannot see the numbers; never mention them).
- Put the problem on the board from the photo instead of typing it as html:
  {"cmd":"problem","id":"q1","photo":"t1","lines":{"2":"그 줄에 인쇄된 글 그대로","3":"..."}}
  "lines" = every line of the ONE problem you are solving, from its number to its last answer choice, with 보기 and conditions. For each: exactly the words printed on that line and nothing else (math in $...$; a sentence that runs on is cut where the line is cut). Read which pink number stands at which line; do not count. Leave out page titles, other problems, handwriting, and letters or lengths inside a figure.
- The board cuts those lines out of the photo and finds your marks by these words, so mark and point copy from them. A mark must sit inside one line.
- If the photo is handwriting, or the numbers do not match the lines, use html as usual.`;
// 문제를 풀 때 줄의 차례. 긴 지시 가운데에 두면 작은 모델이 지나쳐서 맨 끝에 따로 붙인다
const ON_PROBLEM = {
  lecture: `

THE BEAT. A teacher talks a lot and writes little. First speak, then {"cmd":"beats","list":[…]} (QUICK 3-5 entries, easy problem 6-10, concept or hard problem 12-20), then every entry of that list becomes one beat, five lines of NDJSON:
{"cmd":"speak","text":"지금 어디까지 왔고 무엇을 알고 싶은지","point":[…]}
{"cmd":"speak","text":"왜 이렇게 하는지. 보통 먼저 떠올리는 방법은 왜 안 되는지, 또는 숫자를 하나 넣어 보면 어떤지"}
{"cmd":"speak","text":"이제 쓸 줄을 쓰는 차례대로 소리 내어 읽기 (그 줄의 식이 $…$로 이 말 안에 들어 있다)"}
{"cmd":"latex","id":"e3","tex":"등호 하나짜리 짧은 한 걸음"}
{"cmd":"speak","text":"방금 나온 것이 무슨 뜻인지 쉬운 말로","point":[…]}
A line with two = signs is two beats. Only a purely mechanical step may drop the second speak.
The third speak IS the line, not an announcement of it. Wrong: "칠판에 적어 볼게요." "식으로 정리해 보겠습니다." and then a formula (the hand writes in silence while nobody reads it). Right: "$b$ 자리에 $2b'$을 넣으면, $D = (2b')^2 - 4ac$." and then exactly that formula. The same for a write item: its words are in the speak before it.
A QUICK question: the answer in the first speak, then its 3-4 beats with only two speaks each (why → the line read aloud; what came out goes into the next beat's first speak), and none of the numbered orders below except the ★ line. In the orders below "beat" means these five lines.

SOLVING A PROBLEM = WRITING ON THE PROBLEM. Whenever this turn solves a problem, the lines come in this order (each time a speak uses something already on the board, its "point" is on exactly that):
1. ultra-short speak (1 sentence, ≤ 18 Korean chars, ~2-3s, e.g. "먼저 문제부터 같이 볼게요.") → {"cmd":"problem","id":"q1",…} → speak: what is asked, "point" at those words of q1 → {"cmd":"mark","id":"q1","do":[{"under":"구하는 것","color":"red"}]}
2. speak: what kind of problem this is → speak: the 승부처 and why it decides everything → roadmap
2b. VISUAL-FIRST FOR CURVES/FUNCTIONS/GEOMETRY: whenever the problem involves curves, functions (exponential/log/trig/polynomial/inverse), symmetry, translations, intersections, tangents, areas, or geometric figures (triangles, rectangles, circles, solids, vectors), draw the base graph/figure/graph3d in "col":"main" RIGHT AFTER roadmap BEFORE writing algebraic equations in "col":"side", and mark/point on it as each condition is unpacked.
3. for each condition: speak that reads it, "point" at it → speak: what it really means (showing it on the graph/figure first whenever visual) → {"cmd":"mark","id":"q1","do":[{"under":"그 조건의 글"},{"note":"그 뜻","by":"그 조건의 글"}]} → the visual mark or formula it gives
4. the solution: one beat for every single step, no algebraic or geometric step skipped (show how equations are solved and why geometric properties like 직사각형/대칭 hold); "point" at the one to three spots a line comes from. When it uses a condition, mark that condition again on q1 (circle). ㄱ/ㄴ/ㄷ: {"cmd":"mark","id":"q1","do":[{"ok":"ㄱ."}]} or {"no":"ㄴ."} right when it is decided.
5. boxed final answer of the EXACT quantity asked by the problem (if it asks for p+q, a+b, 10k, etc., write that final requested expression and value in \boxed{...} on the board — never stop at an intermediate fraction like q/p and only speak the sum) → {"cmd":"mark","id":"q1","do":[{"pick":"③"}]} if there are choices
6. speak: check it on other ground than the solution, with real numbers (plug it back in, the graph, a unit, a size estimate)
7. speak: look back at the order of thought, "point" touching 2-3 marked spots of q1 in turn ("여기를 보고 …를 떠올렸고, 여기서 …로 바꿨어요") → speak saying the ★ line and when to use it → ★ 한 줄 정리 (25 letters at most) → await
Mark only the few words that matter, never a whole sentence. A solution that never marks q1, or skips 6 or 7, is unfinished. (The words in the examples are placeholders: copy the real words of the problem.)

A CONCEPT LESSON (no problem was given) = A FULL, PATIENT, VISUALLY RICH 2-PART BEGINNER LECTURE WITH YOUR HAND ON THE PICTURE. Assume the student has NEVER heard this term before. NEVER open with a forced everyday-life analogy (no speedometer/pizza/road-trip/pickled-cabbage filler; cover a natural phenomenon only if the question itself asks about one), NEVER dump a dry textbook definition or formula upfront, and NEVER skip an intermediate step or drop an unfamiliar word/symbol without unpacking it in plain Korean first. Use visuals generously wherever seeing an idea makes it clearer — do NOT limit yourself to one picture and do NOT force a fixed count; draw as many distinct graphs, figures, or diagrams as this specific concept genuinely benefits from (turning the page with clear whenever a new visual needs room).
[PART 1 — Visual-First Opening, Step-by-Step Exploration & Concrete Numbers (about 25-35 speaks, no await at the end)]
1. VISUAL-FIRST OPENING (NEVER mumble 3-5 paragraphs of text-only intro!):
   - Send ONLY ONE short opening speak (1-2 sentences) posing the core question (zero forced everyday filler, zero formulas or jargon) → beats → 4-step roadmap (active: 0) → IMMEDIATELY draw the base visual "g1" in "col":"main" (so it renders BIG and center-stage! graph3d, graph, figure, or svg) right away!
   - Do NOT make the student imagine a curve, shape, or 3D volume in their head through multiple paragraphs before seeing it. Put "g1" large in "main" first, and THEN explain why what the student already knows gets stuck here while pointing with "point" directly at each exact part of "g1" (axes, region, curve, slice, surface), rotating, and marking directly ON "g1"!
2. Walk slowly through every axis, region, label, and part of "g1" right as you explain the core difficulty:
   - On 2D pictures: point at each spot (point) + progressive mark / graph_add.
   - On 3D pictures (graph3d): actively rotate AND write directly on "g1" with view3d / graph3d_add (rotate to top/iso/front/side, slice with slices, draw 3D arrows/rings/notes, glide slider) so the student sees the 3D geometry come alive from every angle!
3. Patient, micro-stepped concrete exploration with visuals tailored to the topic BEFORE abstract letters:
   - Math/physics/chemistry concepts with formulas: plug in 3-4 easy concrete numbers WITHOUT skipping a single intermediate calculation (use a small table or short lines + progressive marks/graph_add on g1) so the beginner SEES the pattern emerging step by step before meeting variables like a, h, Δx, θ.
   - Whenever another visual angle helps (e.g. a zoomed-in view, step-by-step progression, side-by-side case comparison like positive vs zero vs negative, changing angle, or before vs after), draw a fresh picture (g2, g3, … — turning to a fresh page with clear if the board is filling up) instead of explaining it only in words.
   - Science/phenomenon concepts without formulas: trace cause → mechanism → visible outcome carefully on g1, and draw additional zoomed-in, cross-section, or comparison visuals whenever showing internal stages makes the mechanism unmistakable.
4. Brief Part 1 recap in plain Korean → announce moving to a fresh page to translate this into clean symbols/principles, clear up pitfalls, and walk through an example visually → {"cmd":"clear"} → {"cmd":"chapter","part":1,"total":2} (NO ★ line and NO await in Part 1).
[PART 2 — Step-by-Step Symbol Translation, Visual Comparisons/Misconceptions & Worked Example with Picture (about 25-35 speaks, ends with await)]
5. Translate Part 1's concrete numbers/picture into symbols ONE piece at a time (use fresh ids never used in Part 1!). Before writing any symbol (Δ, f'(a), lim, θ, v₀, Π, c, R, T) or technical term, explain its meaning and how to read it in plain words. Build formulas one small line per latex (never skip algebra or cram 3 steps into one block), connect each piece back to the picture (mark with under+note and point with "with"), and draw a fresh visual whenever mapping symbols directly onto a diagram clarifies the formula.
6. Unpack 2 real questions/misconceptions a first-time learner gets stuck on (explaining clearly WHY the naive idea fails), and for any essential paired concept (e.g. 미분계수 vs 도함수, 속력 vs 속도, 저장액/고장액/등장액) or counterexample, use a clear comparison table and/or a fresh comparison visual whenever seeing the difference helps → one crisp tone:"trap" note.
7. Turn to a fresh page (clear) → "바로 써 볼게요": put up a gentle starter example with {"cmd":"problem","id":"q1",…} (starting with "예제. "), draw a dedicated picture/graph for q1 whenever anything in it can be visualized, and solve it step by step ON q1 with zero skipped steps and a quick check → then 3-4 speaks testing one small parameter twist or counterexample (drawn onto the picture when helpful — no forced everyday story).
8. Full-circle wrap-up: tie the core question, visuals, formula/principle and example together → speak saying the ★ line and when to use it → ★ 한 줄 정리 (25 letters at most, tone:"summary") → roadmap active:N → await.
A concept lesson that opens with forced everyday filler, skips intermediate steps, skimps on helpful visuals, or skips the worked example card q1, is unfinished.`,
  tutor: `

SOLVING A PROBLEM = WRITING ON THE PROBLEM. In the first turn on a problem: a short speak → {"cmd":"problem","id":"q1",…} → {"cmd":"mark","id":"q1","do":[{"under":"구하는 것","color":"red"}]} → your question → await. In later turns, each time you or the student use a condition, mark it on q1 as it is said ({"under":"그 조건의 글"},{"note":"함께 찾은 뜻이나 값","by":"그 조건의 글"}); ㄱ/ㄴ/ㄷ get {"ok":"ㄱ."} or {"no":"ㄴ."} once the student has decided, the final choice gets {"pick":"③"}. (Placeholders: copy the real words of the problem.)`,
};
// 강의형 첫 질문 뒤에 붙이는 한마디. 작은 모델은 긴 지시문보다 맨 끝의 이 말을 훨씬 잘 따른다 (수업이 1분짜리 요약으로 끝나던 문제)
const QUICK_NOTE = '【수업 진행 메모 · 짧은 단답/요약 · 학생은 못 봄】 단답·공식 조회·짧은 요약 질문이다. 첫 speak에서 답부터 쉬운 말로(긴 식 없이) 바로 말하고, 핵심 이유를 판서 2~4줄·speak 총 10개 이내로 1분 안에 깔끔하게 끝낸다(수업 지도·추가 예제·2부 분할 없음. 모양·구조가 있는 내용이면 짧은 그림 1개 포함). 마지막에 ★ 한 줄 정리(tone:"summary") → {"cmd":"await"}로 마무리한다. 줄마다 올바른 JSON 한 개.';
const COUNSELING_NOTE = '【수업 진행 메모 · 학습 로드맵/상담 · 학생은 못 봄】 교육과정·시험 준비·공부 순서 상담 질문이다. 2부 분할(chapter)이나 문제 풀이 박스(problem)를 쓰지 말고, 첨부된 로드맵 카드를 바탕으로 상단 roadmap 막대 → 핵심 표(table)·짧은 판서(write)·주의 함정(tone:"trap") → ★ 한 줄 처방(tone:"summary") → 맞춤 정보 확인 질문 → {"cmd":"await"}로 한 번에 깔끔하게 끝낸다. 줄마다 올바른 JSON 한 개.';
const LECTURE_NOTE = '【수업 진행 메모 · 학생은 못 봄】 먼저 질문의 크기를 정한다. 숫자 값·단답 사실·공식 하나만 묻거나 "간단히/요약/한 줄로"라고 한 짧은 질문이면: 첫 speak에서 답부터 쉬운 말로(긴 식 없이) 말하고, beats 3~4걸음, 처음부터 끝까지 speak를 모두 합쳐 10개 안으로 1분쯤에 끝낸다(수업 지도·추가 예제 없음. 모양·구조·움직임이 있는 내용이면 첫 판서는 그림이다). 그 밖의 문제 풀이나 개념 설명이면: 요약하지 말고 인강 한 편처럼 끝까지 강의한다. 첫 speak 다음 줄에 {"cmd":"beats","list":[…]}로 12~20걸음(쉬운 문제는 6~10걸음)을 적고, 그 걸음마다 speak 3개(지금 알고 싶은 것 → 왜 이렇게 하는지 → 쓸 줄을 소리 내어 읽기) → 짧은 판서 하나 → speak 1개(나온 것의 뜻)로 진행한다. 판서 바로 앞 speak에는 쓸 식이 $…$로 그대로 들어 있어야 한다("적어 볼게요"라고만 말하고 쓰지 않는다). 예문·문장·지문·보기·표현을 예로 들어 설명할 때는("예를 들어 … 같은 문장이 있다고 해 봐요") 절대로 말로만 설명하지 말고, 분석하기 전에 그 원문(틀린 부분·밑줄 ① 포함 그대로)을 먼저 칠판에 써 놓은 뒤(write 또는 problem), 다음 speak들에서 그 문장 위에 직접 mark(box/under/circle/strike/note)와 point로 짚으며 한 조각씩 풀고 마지막에 고친 답을 보여 준다. 영어 단어·문장(of, have 등)은 절대 $…$로 감싸지 않는다. 이미 칠판에 있는 값·조건·식은 칠판에 적힌 글자 그대로 부른다(그러면 칠판이 알아서 짚는다). "여기", "이 둘", 그래프나 그림의 한 부분, 표의 한 칸처럼 말만으로는 어디인지 모르는 것은 point로 바로 그것을 짚는다(say = 그것을 부르는 말 속 낱말 그대로, part = 칠판에 있는 그 글자나 자리). 줄마다 올바른 JSON 한 개.';
// Claude에게만 위 메모 앞에 하나 더 붙인다: Haiku는 계산 결과만 말하고 넘어가거나, 스스로 만든 예를 학생의 문제처럼 냈다 (2026-12-24 시험)
// "속으로 생각하지 말라"·"생각을 적어라" 같은 말은 넣지 말 것: 답을 통째로 거절당한다(reasoning_extraction)
// "꼭 지킨다"·"빼지 않는다"처럼 조이지도 말 것: 첫마디가 30~47초까지 늦어졌다 (부드럽게 쓰면 6~22초)
// 식을 자세히 쓰라는 말만 있으니 "그래프로 둘러싸인 넓이"도 식으로만 풀었다. 그림 줄을 맨 앞에 두니 그림이 필요한 문제 12번 모두 그림이 나왔다 (2026-12-25 시험)
const CLAUDE_NOTE = `【판서를 자세히】 문제 풀이나 방법·개념 설명이면 교과서의 풀이처럼 계산 과정을 칠판에 다 보여 준다. 값이나 사실 하나만 묻는 짧은 질문에는 이 안내를 쓰지 않는다. (안내의 말을 speak에 옮기지 않는다)
· 문제에 그릴 수 있는 것(곡선·함수·지수/로그/삼각/이차/삼차/역함수·대칭·평행이동·그래프·직선·점·도형·직사각형·삼각형·원·넓이·교점·힘·움직임·회로·자리 배치)이 나오면, 묻는 것이 식의 값이나 개수·확률이어도 그림으로 푼다. beats의 첫 두 칸에 무엇을 그리고 그 위에 무엇을 표시할지 적고(예: "그림: 평행한 두 직선과 가로지르는 직선 둘", "표시: 되는 삼각형 칠하기 → 평행한 둘은 안 만나는 것 짚기". 그릴 것이 없는 계산 문제만 "그림: 없음"), 문제를 띄운 바로 다음 판서로 그 그림을 그린다: 함수는 graph, 직선·도형·힘은 figure, 회로·장치·배치는 svg. 문제에 나온 것을 다 그리고(직선, 원, 힘까지. 내접원은 접점을 foot으로 잡아 circle의 through로) 구하는 넓이는 칠한다(graph의 shade, 도형의 fill). 그림은 그려만 놓지 않는다: 교점·길이·각을 알아낼 때마다 식보다 먼저 그 그림에 표시한다(mark나 graph_add로 3~6번). 개수가 많으면 몇 개만 그려도 된다. 되는 경우와 안 되는 경우가 갈리면 식을 쓰기 전에 그림 위에서 되는 것 하나를 칠하고(fill) 안 되는 것 하나를 짚어(glow) 왜 그런지 보여 준다. 장면이 바뀌면 그림을 하나 더 그린다. 그림에서 바로 보이는 쉬운 길(사다리꼴·삼각형으로 나누기, 대칭, 닮음)이 있으면 적분이나 긴 계산 대신 그 길로 푼다. 그릴 것이 없는 계산 문제에는 그림을 넣지 않는다.
· 결과만 쓰지 않는다. 숫자를 넣은 식 → 펼친 식 → 정리한 식을 하나씩 판서한다(행렬식은 전개한 식, 고유벡터는 풀 방정식과 그 해, 행렬의 곱은 한 칸이 어떤 곱의 합인지, 정적분은 끝값을 넣은 식). 문법·독해·외국어·법령 등에서 예문이나 문장을 들어 설명할 때도 고친 정답만 나중에 쓰지 말고, 설명을 시작할 때 원문(오류·밑줄 포함)을 먼저 칠판에 써 놓은 뒤 그 위에 mark(box·under·circle·strike·note)와 point로 직접 표시하며 고쳐 간다.
· 판서 한 줄에는 식 하나만 쓰고, 판서 두 줄을 말 없이 잇지 않는다.
· 학생이 숫자나 문제를 주지 않았으면 간단한 숫자로 예를 만든다. 단, 엑셀·코딩·피아노 같은 실무·기능 시연("실무 화면으로 보여줘", "쓰는 법", "시연해 줘")에서는 흰 시험지 모양의 {"cmd":"problem"}("예제. " 박스)을 절대 띄우지 말고, 짧은 실무 상황 한 줄(write)과 함께 바로 시뮬레이터(excelboard/codeboard/piano) 1개를 열어 시연한다(실습도 새 창을 띄우지 말고 같은 창에서 이어 간다). 수학·과학 계산 문제에서 예를 만들 때만 speak로 "예를 들어 이 …로 해 볼게요"라고 먼저 말하고 problem의 글을 "예제. "로 시작한다(학생이 준 문제에는 붙이지 않는다).
· 마지막 답은 문제에서 최종적으로 묻는 값($p+q$, $a+b$, $10k$ 등 포함)까지 계산이 끝나는 그 줄에서 \\boxed{}로 쓴다(중간 분수 $q/p$에서 판서를 멈추고 말로만 합을 말하지 않는다. 답이 둘이면 각각의 줄에서). 같은 식을 두 번 쓰지 않는다.
· note에는 그 조각의 뜻이나 값만 쓴다. 행렬은 "닮음", "닮은꼴"은 도형에만 쓴다. 순열과 조합은 교과서 기호로 쓴다: {}_7\\mathrm{C}_3, {}_7\\mathrm{P}_3.
· 학생이 준 문제 없이 방법이나 공식만 물었으면 ★ 바로 앞에서 "이 방법을 못 쓰는 때"를 정확한 조건과 작은 예로 말하고 한 줄 판서한다.`;
// 개념 강의(모든 모델 공용): 처음 듣는 사람도 억지 일상 비유 없이 1타 강사처럼 직관·시각적 갈등·규칙 발견·실시간 슬라이더·기호 1:1 번역으로 완전히 이해하도록 1부(핵심 물음·그림·시각적 갈등·규칙 발견) + 2부(확대 일반화·기호 1:1 번역·오개념 타격·예제·정리) 두 편으로 끊김 없이 이어 강의한다 (2026-12-27)
const CONCEPT_NOTE = `【수업 진행 메모 · 개념 강의 1부/2 · 학생은 못 봄】 이 개념을 생전 처음 듣는 학생을 위한 최고의 인강 전반부(1부)다. 억지 일상 비유(자동차 계기판, 서울~부산, 피자, 배추 절이기 같은 일상 이야기)는 넣지 않는다(계절·화산처럼 질문 자체가 자연 현상일 때만 그 현상을 다룬다). 비유로 돌리지 말고, 대신 내용을 아주 차근차근 한 걸음도 건너뛰지 않고 꼼꼼히 풀어 주며 **이해에 도움이 되는 순간마다 그림을 아끼지 않고 상황에 맞게 적극 활용**해 눈으로 바로 이해되게 한다(기호 일반화·예제·★ 한 줄 정리는 2부에서 이어서 한다). 줄마다 올바른 JSON 한 개, 이 차례로 보낸다:
1. 첫 speak (딱 1개, 1~2문장): 교과서 정의·공식·억지 일상 비유 금지! "이걸 그냥 외우려 하지 말고, 직접 만든다고 생각해 보세요" 같은 호기심 어린 핵심 물음만 1~2문장으로 던진다.
2. {"cmd":"beats","list":[…]}: 1부의 8~12걸음(필요한 그림·슬라이더 이동·짚기 계획을 단계마다 포함).
3. roadmap: 1·2부 전체를 아우르는 4단계(① 아는 것만으로는 막히는 곳 → ② 규칙·까닭 발견 → ③ 식·용어로 번역과 오개념 → ④ 대표 예제와 정리). 칸 이름은 **이 개념의 낱말로** 짧게 짓는다. active: 0.
4. **즉시 첫 그림 "g1"을 깨끗한 기본 상태로만 띄우고(답이 보이는 보조선·표시는 미리 넣지 않기!), 짝이 되는 식은 옆 칸("col":"side")에 나란히 배치!**:
   - 도입과 roadmap 직후 **곧바로** 첫 그림 g1을 "col":"main"에 띄우되, **처음에는 이 개념이 답하려는 상황만 보여 주는 깨끗한 바탕 그림으로 시작한다**(예: 미분계수면 곡선과 점 하나, 삼투압이면 막과 양쪽의 농도, 벡터의 합이면 한 물체에 걸린 두 힘, 수요와 공급이면 두 곡선). 해법이 되는 요소(접선·막대·화살표·슬라이더·이름표)는 처음부터 미리 그려 두지 말고, **설명이 그 대목에 닿는 바로 그 speak 직후에 graph_add·mark로 그려 넣는다!**
   - **좌우 2단 칠판 균형 원칙**: "main"에 그림 g1이 있을 때, 그 그림을 설명하는 짧은 식·구체적 나열·요약은 "col":"side"에 나란히 놓아 학생이 스크롤 없이 **그림과 식을 한 화면에서 동시에** 보게 한다! 한 쪽에 6~8개 이상 쌓이면 {"cmd":"clear"}로 새 쪽을 열어 깔끔히 이어 간다.
   - **영역 전체를 밝히는 적극적인 가리키기(point) 필수**: 그림·식·표를 언급하는 speak의 절반 이상에는 반드시 "point"를 달되, **넓은 것을 말할 때는 점 좌표([x,y])로 한 지점만 동그랗게 찍지 말고 말하는 대상 전체가 밝아지게 한다!** 색칠한 영역은 "part":"shade", 막대 그래프(rects)를 그렸을 때는 "part":"overhang"(삐져나온 부분)·"gap"(바깥·안쪽 차이)·"1번째 막대".
5. **시각적 갈등 → 구체적 규칙 발견 → 실시간 움직임(슬라이더) (speak 12~16개, 중간에 {"cmd":"roadmap","active":1})**:
   - **지루한 소수점 반복 계산 금지!**: 0.46875 같은 긴 소수점 나눗셈·더하기 노가다로 1부 시간을 끌지 않는다! 대신 **① 시각적 갈등**: 이미 아는 방법을 그림에 그대로 대어 보고 어디가 안 맞는지를 눈으로 보여 주며("아는 대로 해 보면 여기가 이렇게 남죠. 같을까요, 다를까요?") 문제의식을 확실히 일으킨다.
   - **② 구체적 나열(첫째·둘째·셋째)로 규칙 눈으로 발견시키기**: 추상 문자나 용어를 바로 꺼내지 말고, 먼저 쉬운 경우 서너 가지를 계산해 합쳐 버리지 않은 **구조 그대로** 한 줄씩 나란히 적는다(숫자를 조금씩 바꾼 식, 조건을 하나씩 바꾼 상황, 단계마다의 모습). 조각마다 쉬운 말의 뜻을 붙이고, 줄마다 **바뀌는 자리와 그대로인 자리**를 짚어 학생이 규칙을 직접 발견하게 한다.
   - **③ 움직임·변화는 AI가 직접 실시간 조작!**: 값 하나를 바꾸면 모습이 달라지는 개념(두 점 사이의 간격, 기울기, 주기, 농도, 가격 등)은 그래프에 슬라이더를 두되 "나중에 직접 밀어 보세요"라고 말만 하지 말고, **설명하면서 직접 {"cmd":"graph_add","id":"g1","slider":{"슬라이더 이름":값}}을 2~3번 보내 스르륵 밀어** 달라지는 순간을 학생 눈앞에서 실시간으로 연출한다! (3차원 graph3d는 view3d·graph3d_add로 시점 회전·단면 절단·메모 덧그리기를 직접 수행한다.)
   - **④ 1타 강사 호흡(짧은 확인 질문 리듬)**: 일방적으로 쭉 낭독하지 말고, 4~5문단마다 "그럼 이 값을 두 배로 하면 어떻게 될까요? … 이렇게 되죠!"처럼 학생이 머릿속으로 1초 떠올려 볼 짧은 질문과 강약을 섞는다.
   - **⑤ 그림 활용은 상황에 맞게 아끼지 않는다!** 두 경우를 비교할 때는 한 그림에 겹쳐 차이를 한눈에 보여 주고, 눈으로 보여 주면 훨씬 잘 이해되는 순간마다 새 그림을 자유롭게 그린다(함수는 graph, 도형·힘은 figure, 과정·장치·구조는 svg. 함수나 도형을 svg로 대충 그려 좌표가 어긋나게 하지 않는다).
   - ※ 1부에서는 여기까지만! 일반화 공식·기호 1:1 번역·예제(problem q1)·★ 한 줄 정리·await는 모두 2부로 넘긴다.
6. 1부 마무리(speak 2개): 지금까지 그림과 움직임으로 확인한 핵심 원리를 한 줄로 되짚고, "이제 다음 쪽에서 이걸 수학 기호로 한 조각씩 번역하고, 꼭 짚어야 할 오해와 대표 예제까지 끝내 볼게요"라고 예고 → {"cmd":"clear"} → 마지막 줄은 {"cmd":"chapter","part":1,"total":2}만 적고 끝낸다.
목표 분량: 1부 speak 18~24개(약 3.5~4.5분, 군더더기 없이 밀도 높게!). 그림 개수는 정해 두지 말고 이 개념을 가장 쉽게 이해시키는 만큼 자유롭게 그린다. 판서 바로 앞 speak에는 쓸 식·글을 소리 내어 읽고, 칠판 write에 괄호 영어 병기를 쓰지 않으며, 화면 자리("오른쪽·왼쪽·옆의·아래") 대신 "여기 이 그래프", "방금 쓴 이 식"처럼 부른다. 초등학생이면 공식 대신 말과 그림으로만 한다.`;
const CONCEPT_PART2_NOTE = `【수업 진행 메모 · 개념 강의 2부/2 · 학생은 못 봄】 1부에서 그림·시각적 갈등·규칙 발견·실시간 변화로 원리를 잡았고 칠판이 새 쪽으로 넘어갔다. 1부를 되풀이하지 말고 후반부(2부)를 끝까지 완결해 마무리한다. 2부에서도 억지 일상 비유는 쓰지 않고 **이해에 도움이 되는 곳마다 그림을 상황에 맞게 아끼지 않고 활용**하며, 그림("col":"main")과 짝이 되는 식·표("col":"side")를 좌우 균형 있게 배치한다. **2부도 학생이 처음 물은 바로 그 개념의 수업이다**: 식·오해·예제를 모두 그 개념으로 고르고, 그다음 단원에서 배울 개념은 이름만 한 문장으로 알린다. 1부 id와 겹치지 않게 t20, e20, p2g1, p2v1, q1처럼 새 번호를 쓴다. 줄마다 올바른 JSON 한 개, 이 차례로 보낸다:
1. 첫 speak로 1부에서 확인한 규칙을 이어받아 자연스럽게 2부를 시작 → {"cmd":"beats","list":[…]} (2부의 8~12걸음) → {"cmd":"roadmap","active":2}.
2. **확대 일반화 + 기호 1:1 번역 (개념의 진짜 하이라이트!, speak 8~11개)**:
   - 식이 있는 개념: 1부에서 늘어놓은 경우 가운데 하나만 크게 보여 주는 **확대 그림**(곡선은 graph, 도형은 figure. figure의 보조 꼭짓점 이름은 밑줄 _a, _b로 숨긴다)을 "col":"main"에 띄우고, "col":"side"에 한 줄씩 식을 전개해 1부의 규칙을 문자로 바꾼다.
   - 식이 없는 개념(현상·역사·문법·법령 등): 원인 → 과정 → 결과를 한 그림이나 표로 다시 짜고, 1부에서 쉬운 말로 부른 것마다 교과서 용어를 하나씩 붙인다.
   - **일상어 꼬리표 + 기호 1:1 번역 필수!**: 식의 조각마다 \\underbrace{…}_{\\text{쉬운 뜻}} 꼬리표를 달아 기호 공포증을 없앤다(예: $y=\\underbrace{2}_{\\text{기울기}}x+\\underbrace{1}_{\\text{시작값}}$). 1부에서 말로 한 조각과 **이 개념의 정의·공식에 있는 기호**를 하나도 빠짐없이 1:1로 연결하며, speak의 "point"에 "with"를 써서 대응되는 두 조각을 동시에 밝히고 짚어 준다!
   - 도서관 책 단원(PINNED LIBRARY TEXTBOOK SECTION)이 함께 주어진 경우, 그 단원의 핵심 공식·풀이 전략·자주 틀리는 함정을 2부 안에서 빠짐없이 다룬다.
3. **초보자 오개념 선제 타격 + 짝꿍 개념 시각 비교 (speak 5~7개)**:
   - 처음 듣는 사람이 제일 먼저 착각하는 핵심 오해 1~2가지를 시원하게 깬다. 이 개념에서 정말 나오는 오해를 고르고, 왜 그렇게 보이는지 알아준 뒤 그림이나 쉬운 숫자 하나로 어디서 틀어지는지 보여 준다.
   - 비교가 필요하면 비교 표(table)나 비교 그림을 활용하고, 흔한 실수·함정 write(tone:"trap", col:"side") 1개를 짧게 남긴다.
4. **대표 예제 + 조건 변형 확인 (speak 6~9개)**:
   - {"cmd":"clear"}로 새 쪽을 열고 {"cmd":"roadmap","active":3}.
   - "예제. "로 시작하는 대표 예제를 {"cmd":"problem","id":"q1",…}로 띄우고, 그릴 수 있는 내용이면 **예제 전용 그림**을 "col":"main"에, 풀이를 "col":"side"(또는 바로 아래)에 배치해 구하는 것에 빨간 밑줄·조건 메모를 달며 중간 계산 하나도 건너뛰지 않고 천천히 풀고 검산한다.
   - 풀이 뒤에는 숫자·조건을 살짝 바꾼 변형이나 반례 1개를 짧게 짚어 응용력을 확인한다("더 넓게 보기" 모드면 여기서 덧붙인다).
5. **마무리 (speak 2개)**: 1부 핵심 물음 → 찾아낸 규칙 → 식·용어 → 예제를 한 흐름으로 묶고, ★ 한 줄 정리(언제 쓰는지 포함, 25자 안팎)를 소리 내어 말한 뒤 칠판에 적고(write, tone:"summary") → {"cmd":"roadmap","active":4} → **반드시 마지막 줄 {"cmd":"await"}로 깔끔히 끝낸다!**
목표 분량: 2부 speak 20~26개(약 4~5분, 중간에 끊기지 않게 군더더기 없이 끝까지 완결!). 2부에서도 그림 개수에 제한을 두지 말고, 보면서 이해할 때 더 쉬운 순간마다 상황에 맞게 자유롭게 그린다. 2부에서는 {"cmd":"chapter"}를 쓰지 않는다.`;
// 까닭·뜻·차이 하나만 묻는 개념 질문("0으로 왜 못 나눠?"): 두 편으로 늘리지 않되 예제까지는 간다. 이 메모가 없을 때는 LECTURE_NOTE의 "짧은 질문이면 1분"을 따라 예제 없이 끝났다 (12-31)
const CONCEPT_ONE_NOTE = `【수업 진행 메모 · 개념 한 편 · 학생은 못 봄】 까닭·뜻·차이 하나를 짚어 묻는 개념 질문이다. 두 편으로 나누지 않고(chapter 없음) 이번 답 한 편으로 대표 예제까지 끝낸다. 요약만 하고 끝내지 않는다. 억지 일상 비유는 넣지 않는다. 줄마다 올바른 JSON 한 개, 이 차례로 보낸다:
1. **답부터**: 첫 speak(1~2문장)에서 물은 것의 답을 쉬운 말로 바로 말한다 → {"cmd":"beats","list":[…]} 10~14걸음(끝의 걸음은 예제 → 검산 → ★) → {"cmd":"roadmap"} 3칸(① 물은 것의 까닭이나 뜻 → ② 식·용어로 → ③ 예제로 확인. 칸 이름은 이 개념의 낱말로), active 0.
2. **눈으로 보기 (speak 6~8개)**: 그릴 수 있는 것이면 깨끗한 기본 그림 g1을 "col":"main"에 먼저 띄우고, 설명이 닿을 때마다 graph_add·mark로 그려 넣으며 point로 짚는다. 그릴 것이 없으면 쉬운 숫자로 된 경우 서너 개를 한 줄씩 나란히 적거나 표(table)로 보여 준다. 바뀌는 자리와 그대로인 자리를 짚어 까닭이 눈에 보이게 한다. 값을 바꾸면 모습이 달라지는 그래프는 슬라이더를 두고 graph_add로 직접 한두 번 움직인다.
3. **식으로 옮기기 (speak 5~7개, roadmap active 1)**: 방금 본 것을 기호로 한 조각씩 바꾼다. 새 기호와 용어는 뜻과 읽는 법부터 말하고, 식은 한 줄에 하나씩, 중간 계산까지 쓴다. 처음 배우는 사람이 여기서 가장 많이 하는 착각 하나를 작은 예로 바로잡고 짧은 함정 메모(write, tone:"trap")를 남긴다. 차이를 물었으면 비교 표 하나로 나란히 보여 준다.
4. **예제로 확인 (speak 6~8개, roadmap active 2)**: {"cmd":"clear"}로 새 쪽을 열고, "예제. "로 시작하는 쉬운 대표 문제를 {"cmd":"problem","id":"q1",…}로 띄워 구하는 것에 밑줄을 긋고 한 걸음씩 푼다. 그릴 것이 있으면 예제의 그림도 그린다. 답은 \\boxed{}로 쓰고, 숫자를 다시 넣거나 다른 방법으로 검산한다. 교재를 펴 놓았으면 그 쪽에 인쇄된 예제를 쓴다. 풀 문제가 없는 내용(역사·법령 등)은 실제 사례 하나로 대신한다.
5. **마무리 (speak 2개)**: 물은 것 → 까닭 → 예제를 한 흐름으로 묶고, 언제 쓰는지까지 ★ 한 줄 정리를 말한 뒤 칠판에 적는다(write, tone:"summary", 25자 안팎) → roadmap active 3 → {"cmd":"await"}.
목표 분량: speak 20~26개(3~4분). 앞에서 한 말을 되풀이해 늘리지 않는다. 판서 바로 앞 speak에는 쓸 식·글을 소리 내어 읽고, 화면 자리("오른쪽·왼쪽·옆의·아래") 대신 "여기 이 그래프", "방금 쓴 이 식"처럼 부른다. 초등학생이면 공식 대신 말과 그림으로만 한다.`;
// 화면이 붙여 보낸 그림(교재 쪽, 번호 붙인 도움 그림)을 빼고, 학생이 직접 올린 사진이 있는가
const AUTO_TAG = /^【(?:교재 쪽|학생 필기|그림 점 번호|문제 줄 번호|지목한 문제|질문 의도) /, ownPic = parts => parts.some((p, i) => p.inlineData && !AUTO_TAG.test(parts[i - 1]?.text ?? ''));
const pageConcept = (parts, q) => isConcept(q) && !(parts.some(p => AUTO_TAG.test(p.text ?? '')) && /문제|\d\s*(?:번|-\s*\d|\.\s*\()|\(\d+\)/.test(q));      // 교재를 펴 놓고 "이 문제 설명해 줘"는 개념 강의가 아니다
// 문제 풀이·계산·단답이 아니라 개념 강의를 바라는 질문인가. ponytail: 낱말만 본다. 못 알아보면 위의 일반 LECTURE_NOTE로 가르칠 뿐이다
const PRACTICAL_NOTE = `【수업 진행 메모 · 실무/프로그램 시연 · 학생은 못 봄】 학생이 시험 문제 풀이가 아니라 실무 활용법·프로그램 기능 시연을 요청했다.
1. 흰 시험지 모양의 {"cmd":"problem"}("예제. " 박스)은 절대 띄우지 않는다! 칠판 맨 위에는 짧은 실무 상황 한 줄(write, 12자 안팎)만 띄우거나 곧바로 시뮬레이터(excelboard/codeboard/piano)를 "col":"main"에 열어 주인공으로 보여 준다.
2. 진행 순서: ① 실무에서 왜 이 기능이 필요한지 1~2문장으로 짚기 → ② 시뮬레이터 1개 열기 → ③ 단계별 실시간 조작 시연(excel_step / code_step 등)과 핵심 원리 설명 → ④ 실무에서 자주 틀리는 함정 1줄(write, tone:"trap") → ⑤ 마지막에 학생이 같은 화면에서 바로 따라 해 볼 수 있게 안내(practice 또는 셀 지목) → ⑥ ★ 한 줄 정리(tone:"summary") → {"cmd":"await"}.
3. 시뮬레이터 창은 한 수업에 딱 1개만 띄운다! 실습 단계에서도 절대 빈 excelboard를 새로 띄우지 말고, 처음 연 id(예: "xl1") 그대로 excel_step으로 이어 간다.
4. 엑셀 오류·레이아웃 방지: ① INDEX/MATCH·VLOOKUP 수식은 절대로 같은 시트의 자기 자신 열에 쓰지 말 것(순환 참조 #REF! 금지 — 2개 시트면 반드시 작성 시트로 전환한 뒤 입력, 1개 시트면 원본 열과 조회 열을 분리), ② 쓸 열 제목(합계·순위 등)은 처음 cols에 빠짐없이 채울 것, ③ 엑셀이 열린 수업에서는 경고/요약 판서도 모두 "col":"main"에 두고 본문 내용을 반드시 채울 것, ④ 각 excel_step의 note는 지금 말하는 바로 그 단계 설명과 일치시키고, 조건부 서식 팝업에는 formula·bg:"#fef08a"와 함께 해당 셀 highlights도 같이 넣을 것. 줄마다 올바른 JSON 한 개.`;
const isPracticalKo = q => {
  const s = String(q || '').trim();
  if (!s) return false;
  // Explicit exam problem-solving request stays in PROBLEM mode
  if (/(?:기출|모의|확인|연습)?\s*문제\s*(?:하나|한\s*개|풀어|내\s*줘|내줘|풀이|해설)|이\s*문제|풀어\s*줘|풀이\s*해/.test(s)) return false;
  const hasToolDomain = /실무|엑셀|excel|컴활|스프레드시트|피벗|매크로|vlookup|hlookup|xlookup|index|match|sumifs|countifs|averageifs|dsum|절대참조|상대참조|혼합참조|자동채우기|채우기\s*핸들|조건부\s*서식|고급\s*필터|부분합|목표값|데이터\s*유효성|파이썬|python|자바스크립트|javascript|c언어|c\+\+|자바\b|sql|포인터|코딩|코드로|코드\s*작성|피아노\s*코드|건반/i.test(s);
  const asksDemoOrHow = /실무|화면|보여\s*줘|보여줘|시연|쓰는\s*법|사용법|하는\s*법|어떻게\s*(?:써|쓰|하|만들|적용|고정|채우)|알려\s*줘|알려줘|가르쳐|기능|활용|적용|따라/.test(s);
  return hasToolDomain && asksDemoOrHow;
};
const isPractical = (parts, q) => !ownPic(parts) && !parts.some(p => AUTO_TAG.test(p.text ?? '')) && (/[가-힣]/.test(q) ? isPracticalKo(q) : /\b(?:excel|vlookup|xlookup|index\s*match|pivot|spreadsheet|practical|workflow|demo|walkthrough)\b/i.test(q) && !LangKit.SOLVE.test(q));
const isConcept = q => (/[가-힣]/.test(q) ? isConceptKo(q) : LangKit.WHY.test(q) && !LangKit.SOLVE.test(q) && !/[=＝]/.test(q) && !/\b(?:briefly|short|summary|tldr|quick)\b/i.test(q));
// 짧게 해 달라는 말. 개념 수업을 길게 잡는 만큼, 짧게 듣고 싶은 말도 넉넉히 알아듣는다 (12-31)
const BRIEF_KO = /간단히|간단하게|간략|요약|한\s*줄|한\s*(?:문장|마디)(?:으로|로|만)|짧게|(?:핵심|뜻|정의|공식|답|결론)만(?!으로)/;
const isConceptKo = q => {
  const s = String(q || '').replace(/(?<![+\-*/^=\d])[01](?=(?:으로|은|는|이\s*왜|의\s*0))/g, '영');
  return !BRIEF_KO.test(s) && !/풀어|풀이|구하|구해|계산|증명|방법|얼마|몇|(?:될|나올|뽑힐|일어날|생길)\s*확률|확률(?:을|은)?\s*(?:구|얼마|몇)|최댓값|최솟값|[=＝]|^\s*문제\s*$|(?:^|[\s(])\d+!|\b(?:sin|cos|tan|log|ln)\s*\d|\d+(?!\d|\s*(?:법칙|차(?:원)?|종|형|학년|단계|주기|족|원리|공식|정리))/i.test(s)
    && (!/^[a-zA-Z\s가-힣]{0,20}(?:이랑|랑|와|과)\s+[a-zA-Z]{2,}/.test(q) || /\b(?:sin|cos|tan|log|ln)\b|그래프|함수/i.test(q))
    && /설명|알려|가르쳐|강의|이해|개념|원리|쉽게|뭔지|뭐야|뭐예요|뭔가요|뭐지|뭔데|무엇|무슨\s*(?:말|뜻|의미)|뜻이|의미가|이란|라는\s*게|란\s*게|란\s*[?？]?$|왜|이유|궁금|어떻게|달라|다른\s*점|차이|비교|관계가|헷갈|감이\s*안|납득|모르겠|어떨\s*때|언제\s*쓰|어디에\s*쓰|조건이|기초|처음/.test(q);
};
const isQuickKo = q => !/풀어|풀이|문제|증명|과정|(?:처음|기초)부터|자세히|차근차근/.test(q) && (BRIEF_KO.test(q) || (!/왜|이유|원리/.test(q) && /^(?:\s*(?:sin|cos|tan|log|ln)\s*\d+|\s*\d+!)/i.test(q)));
const isQuick = q => (/[가-힣]/.test(q) ? isQuickKo(q) : /\b(?:briefly|short|summary|tldr|quick|one[- ]line)\b/i.test(q));
// Haiku 5.5 통합 질문 분류 + 수업 설계기 (명확한 단답·실무·계산 문제는 즉시 0ms 설계, 자연어·개념 질문만 thinking 끈 Haiku 5.5로 0.5~1초 설계 · 캐시 + 2.5초 타임아웃 + 코드 폴백)
const LESSON_PLAN_SYSTEM = `Whiteboard tutor lesson planner. Output ONLY one minified JSON object (no markdown):
{"intent":"CONCEPT|PROBLEM|QUICK|PRACTICAL","subject":"math|phys_chem|bio_earth|korean|english|history|social|it_coding|accounting|law_cert|lang_general","parts":1|2,"visual":"graph|figure|graph3d|svg|table|excelboard|codeboard|piano|webphoto|none","keywords":["핵심어1","핵심어2"],"plan":"설명순서(28자이내)","trap":"오개념(24자이내,없으면빈문자)"}
Rules:
- CONCEPT: principle/why/meaning/intuition, or teaching a topic; PROBLEM: solve/compute/prove/exercise; QUICK: ONLY a single value/formula/name or an explicitly short answer; PRACTICAL: live Excel/coding/piano demo.
- parts: 2 for CONCEPT that teaches a topic or method (처음부터, 개념·원리 설명, 그래프 그리는 법); 1 for CONCEPT about ONE narrow why/meaning/difference (e.g. why divide by 0), PROBLEM, QUICK, PRACTICAL.
- visual: graph(2D functions/calculus/econ D-S), figure(geometry/vectors/forces), graph3d(3D), svg(flow/timeline/circuit/T-account), table(comparison/sign chart), excelboard/codeboard/piano(practical), webphoto(real photo), none(text/eq).
- keywords: 1-2 short Korean textbook terms. Keep plan/trap ultra-brief in Korean.`;
const VALID_INTENTS = new Set(['CONCEPT', 'PROBLEM', 'QUICK', 'PRACTICAL']);
const VISUAL_ALIAS = { econ: 'graph', diagram: 'svg' };
const VALID_VISUALS = new Set(['graph', 'figure', 'graph3d', 'svg', 'table', 'excelboard', 'codeboard', 'piano', 'webphoto', 'none']);
const intentCache = new Map();
function inferFastVisual(text) {
  if (/3d|삼차원|공간|회전체|중적분|이중적분|곡면|정육면체|정사면체|구면|원기둥|원뿔|z\s*=/i.test(text)) return 'graph3d';
  if (/함수|그래프|곡선|포물선|쌍곡선|타원|접선|극대|극소|변곡점|정적분|넓이|교점|y\s*=|f\s*\(\s*x\s*\)/i.test(text)) return 'graph';
  if (/삼각형|사각형|정사각형|직사각형|평행사변형|마름모|사다리꼴|다각형|부채꼴|(?<![가-힣\d])원(?:[은을이의에과]|주)|선분|빗면|도르래|(?<!고유)벡터/i.test(text)) return 'figure';
  return null;
}
function isFastProblem(text) {
  if (!text || isConcept(text) || isQuick(text)) return false;
  if (/왜|이유|무슨\s*(?:말|뜻|의미)|차이|개념|원리|헷갈|감이\s*안|납득/.test(text)) return false;
  const hasSolve = /풀어|풀이|구해|구하|계산|증명|인수분해|미분해|적분해|전개해|최댓값|최솟값|극값|넓이(?:를|는|가)?\s*구|부피(?:를|는|가)?\s*구|확률(?:을|은|이)?\s*구/.test(text) || (!/[가-힣]/.test(text) && LangKit.SOLVE.test(text));
  if (!hasSolve) return false;
  return /[=＝]|x\^|\d+\s*[+\-*/^×÷]\s*\d+|\\(?:frac|int|sum|lim|sqrt)|[∫∑√]|\b(?:y\s*=|f\s*\(\s*x\s*\))|\d\s*번/i.test(text);
}
const sureSubject = text => { const s = detectSubject(text); return s.fallback ? null : s.id; };
function fastLessonPlan(parts, text, subject = '') {
  const validSubj = subject && SUBJECTS[subject] ? subject : null;
  const hasBook = parts.some(p => AUTO_TAG.test(p.text ?? ''));
  if (hasBook && /문제|\d\s*(?:번|-\s*\d|\.\s*\()|\(\d+\)/.test(text)) {
    return { intent: 'PROBLEM', subject: validSubj, parts: 1, visual: null, keywords: [], plan: '', trap: '' };
  }
  if (isQuick(text)) {
    return { intent: 'QUICK', subject: validSubj || sureSubject(text), parts: 1, visual: 'none', keywords: [], plan: '', trap: '' };
  }
  if (isPractical(parts, text)) {
    const vis = /엑셀|excel|컴활|스프레드시트|피벗|vlookup|hlookup|xlookup|index|match|sumifs|countifs|averageifs|dsum|절대참조|상대참조|혼합참조|자동채우기|채우기\s*핸들|조건부\s*서식|고급\s*필터|부분합|목표값|데이터\s*유효성|매크로/i.test(text) ? 'excelboard'
      : /피아노|건반/.test(text) ? 'piano' : 'codeboard';
    return { intent: 'PRACTICAL', subject: validSubj || sureSubject(text), parts: 1, visual: vis, keywords: [], plan: '', trap: '' };
  }
  if (isFastProblem(text)) {
    return { intent: 'PROBLEM', subject: validSubj || sureSubject(text), parts: 1, visual: inferFastVisual(text), keywords: [], plan: '', trap: '' };
  }
  return null;
}
function lessonPlanBody(text, { hasBook = false, subject = '' } = {}) {
  return {
    model: CLAUDE,
    max_tokens: 130,
    thinking: { type: 'disabled' },
    system: LESSON_PLAN_SYSTEM,
    messages: [{ role: 'user', content: `${hasBook ? '[교재] ' : ''}${subject ? `[${subject}] ` : ''}${text}` }],
  };
}
function parseLessonPlan(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const s0 = cleaned.indexOf('{'), s1 = cleaned.lastIndexOf('}');
  if (s0 < 0 || s1 <= s0) {
    const m = cleaned.match(/\b(CONCEPT|PROBLEM|QUICK|PRACTICAL)\b/i);
    return m ? { intent: m[1].toUpperCase(), subject: null, parts: m[1].toUpperCase() === 'CONCEPT' ? 2 : 1, visual: null, keywords: [], plan: '', trap: '' } : null;
  }
  try {
    const o = JSON.parse(cleaned.slice(s0, s1 + 1));
    const intent = typeof o.intent === 'string' && VALID_INTENTS.has(o.intent.toUpperCase()) ? o.intent.toUpperCase() : null;
    if (!intent) return null;
    const subject = typeof o.subject === 'string' && SUBJECTS[o.subject] ? o.subject : null;
    const parts = intent === 'CONCEPT' ? (o.parts === 1 ? 1 : 2) : 1;
    const rawVisual = typeof o.visual === 'string' ? o.visual.toLowerCase().trim() : '';
    const mappedVisual = VISUAL_ALIAS[rawVisual] || rawVisual;
    const visual = VALID_VISUALS.has(mappedVisual) ? mappedVisual : null;
    const keywords = Array.isArray(o.keywords) ? o.keywords.map(k => String(k || '').trim()).filter(Boolean).slice(0, 4) : [];
    const plan = typeof o.plan === 'string' ? o.plan.trim().slice(0, 120) : '';
    const trap = typeof o.trap === 'string' ? o.trap.trim().slice(0, 100) : '';
    return { intent, subject, parts, visual, keywords, plan, trap };
  } catch {
    return null;
  }
}
// 수업 크기는 설계 AI의 말만 믿지 않고 여기서 한 번 더 정한다 (12-31). 같은 질문("삼각함수 그래프 그리는 법 알려줘")이 어떤 때는 두 편, 어떤 때는 한 편으로 갈렸고,
// 12-30~31 이틀 동안 개념 질문 16번 가운데 8번이 한 편짜리가 되어 예제 없이 끝났다. 설계 AI는 크기를 늘릴 수만 있고 줄이지는 못한다:
//   배우겠다는 말(TOPIC) → 늘 두 편 · 까닭·뜻·차이 하나(NARROW) → 설계 AI가 1이라면 한 편(예제까지, CONCEPT_ONE_NOTE) · 그 밖의 개념 → 두 편
//   짧게 해 달라는 말(isQuick)과 값·공식·이름만 묻는 말(LOOKUP)은 그대로 짧게. 문제·시연·상담과 이어 묻는 말은 건드리지 않는다
const TOPIC = /(?:처음|기초|기본)부터|기초(?:를|가)?\s*(?:알려|가르|설명|잡)|(?:개념|원리)(?:을|를|이|가|부터|좀|도|은|는)?\s*(?:좀\s*)?(?:자세히\s*|쉽게\s*|제대로\s*)?(?:설명|알려|가르쳐|강의|잡|정리|이해)|배우고\s*싶|(?:그래프|함수|곡선|포물선).{0,8}(?:그리는|어떻게\s*그[리려])|\b(?:from scratch|from the (?:beginning|basics|ground up)|how to (?:draw|graph|sketch))\b|desde cero|do zero|dari (?:awal|nol)(?!\p{L})|最初から|從頭|từ đầu/iu;
const THOROUGH = /자세히|꼼꼼|차근차근|제대로|완벽|강의\s*(?:해|좀)|\b(?:in detail|step by step|thoroughly)\b/i;
const NARROW = /왜|이유|까닭|무슨\s*(?:말|뜻|의미|소리)|뜻이|의미|차이|달라|다른(?:\s*점|가|\s*거)|같은\s*(?:거|건|말)|비교|언제|어디에?\s*(?:쓰|써)|뭐야|뭐예요|뭐에요|뭐지|뭐임|뭔가요|뭔데|뭔지|무엇|이란|란\s*[?？]?\s*$|조건|되나|맞나|맞아|아닌가/;
const LOOKUP = /공식|(?<![가-힣])값|기호|읽는\s*법|단위|영어로|이름이|몇|얼마|누구|누가|연도|년도|언제(?!\s*(?:쓰|써|사용|적용))|어디(?!에?\s*(?:쓰|써|사용))|뜻이?\s*(?:뭐|뭔|무엇)|맞(?:아|나|지|죠)요?\s*[?？]/, REASON = /왜(?!란|구)|이유|까닭|원리|유도/;
const GIVEN = /[=＝]|\d{2}|문제|다음|고르|보기|지문|풀어|풀이|구해|계산|증명/;      // 풀 거리를 준 말이면 배우겠다는 말이 섞여 있어도 설계 AI의 판단을 따른다
const PAGE_ONLY = /쪽|페이지|여기|이거|이것|이\s*(?:부분|단원|그림|표)|\bpages?\b/i;
function sizePlan(plan, text, hasBook = false) {
  if (!plan || !text || !['CONCEPT', 'QUICK', 'PROBLEM'].includes(plan.intent) || isQuick(text)) return plan;
  const ko = /[가-힣]/.test(text);
  if (TOPIC.test(text) && !GIVEN.test(text) && text.length <= 200) return { ...plan, intent: 'CONCEPT', parts: 2 };
  if (plan.intent === 'CONCEPT') {
    if (hasBook && PAGE_ONLY.test(text)) return plan;             // "3쪽 설명해 줘": 그 쪽에 무엇이 있는지 글만 보고는 모른다
    const narrow = !ko || NARROW.test(text);    // 다른 나라 말은 낱말로 가르지 않고 설계 AI를 따른다
    return { ...plan, parts: plan.parts === 1 && narrow && !THOROUGH.test(text) ? 1 : 2 };
  }
  if (plan.intent === 'QUICK' && ko && !GIVEN.test(text) && (isConcept(text) || /[가-힣]는\s*(?:법|방법)/.test(text)) && (!LOOKUP.test(text) || REASON.test(text))) return { ...plan, intent: 'CONCEPT', parts: THOROUGH.test(text) ? 2 : 1 };
  return plan;
}
// 한 편짜리 개념 수업인가 (첫 질문에만 설계가 있다)
const isOnePart = plan => typeof plan === 'object' && plan?.intent === 'CONCEPT' && plan.parts === 1;
function lessonDesignNote(plan) {
  if (!plan || typeof plan !== 'object' || plan.intent === 'COUNSELING') return '';
  const bits = [];
  if (plan.visual && plan.visual !== 'none') bits.push(`추천 시각화: ${plan.visual}`);
  else if (plan.visual === 'none') bits.push('시각화: 불필요(식·글 중심)');
  if (plan.plan) bits.push(`핵심 흐름: ${plan.plan}`);
  if (plan.trap) bits.push(`주의할 오개념·함정: ${plan.trap}`);
  return bits.length ? `【수업 설계 메모 · 학생은 못 봄】 ${bits.join(' / ')}` : '';
}
async function planLessonWithHaiku(contents, mode, resume = false, signal = null, { subject = '', req = null } = {}) {
  if (mode !== 'lecture' || resume || IS_SELFTEST || !CLAUDE_KEY || !Array.isArray(contents) || !contents.length) return null;
  if (contents.some(m => m?.role === 'model')) return null;
  const last = contents.at(-1), parts = last?.parts ?? [];
  if (last?.role !== 'user' || ownPic(parts)) return null;
  const text = parts.filter(p => p.text && p.text !== LECTURE_NOTE && !/^【(?:배우는 범위|LEVEL|수업 진행|LANGUAGE)/.test(p.text) && !AUTO_TAG.test(p.text)).map(p => p.text).join(' ').trim();
  if (!text || text === CONTINUE_TEXT || /^【고른 부분/.test(text) || text.startsWith('방금 배운 내용으로') || text.startsWith('내가 칠판에 펜으로')) return null;
  const hasBook = parts.some(p => AUTO_TAG.test(p.text ?? ''));
  const fast = fastLessonPlan(parts, text, subject);
  if (fast) {
    console.log(`수업 설계 (즉시 0ms): ${fast.intent}/${fast.subject || '-'}/${fast.visual || '-'}/${fast.parts}부`);
    return fast;
  }
  const cacheKey = `${hasBook ? 'B:' : ''}${subject || ''}:${text}`;
  if (intentCache.has(cacheKey)) return intentCache.get(cacheKey);
  const tPlan = Date.now();
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 2500);
  const onParentAbort = () => ac.abort();
  signal?.addEventListener?.('abort', onParentAbort, { once: true });
  try {
    const r = await fetch(`${CLAUDE_BASE}/v1/messages`, {
      method: 'POST',
      signal: ac.signal,
      headers: CLAUDE_HEADERS,
      body: JSON.stringify(lessonPlanBody(text, { hasBook, subject })),
    });
    if (!r.ok) {
      const errTxt = await r.text().catch(() => '');
      console.warn(`수업 설계 폴백 (${Date.now() - tPlan}ms): HTTP ${r.status} ${errTxt.slice(0, 120)}`);
      return null;
    }
    const j = await r.json();
    const ms = Date.now() - tPlan;
    if (j?.usage) {
      recordCall({
        kind: '수업 설계',
        situation: '수업 설계 (유형·시각화 분류)',
        model: j.model || CLAUDE,
        usage: {
          promptTokenCount: (j.usage.input_tokens || 0) + (j.usage.cache_read_input_tokens || 0) + (j.usage.cache_creation_input_tokens || 0),
          cachedContentTokenCount: j.usage.cache_read_input_tokens || 0,
          candidatesTokenCount: j.usage.output_tokens || 0,
          thoughtsTokenCount: 0,
        },
        req,
        lesson: req?.headers?.['x-tutor-lesson'],
        ms,
      });
    }
    const raw = (j?.content ?? []).map(c => c?.text ?? '').join(' ').trim();
    const guess = parseLessonPlan(raw), parsed = sizePlan(guess, text, hasBook);
    if (!parsed) {
      console.warn(`수업 설계 폴백 (${ms}ms): JSON 파싱 실패 (${raw.length}자)`);
      return null;
    }
    if (intentCache.size >= 500) intentCache.delete(intentCache.keys().next().value);
    intentCache.set(cacheKey, parsed);
    console.log(`수업 설계 (Haiku 5.5, ${ms}ms): ${parsed.intent}/${parsed.subject || '-'}/${parsed.visual || '-'}/${parsed.parts}부${guess.intent !== parsed.intent || guess.parts !== parsed.parts ? ` (처음에는 ${guess.intent}/${guess.parts}부)` : ''}`);
    return parsed;
  } catch (e) {
    console.warn(`수업 설계 폴백 (${Date.now() - tPlan}ms): ${e?.name === 'AbortError' ? '시간 초과' : e?.message || e}`);
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener?.('abort', onParentAbort);
  }
}

// 개념 강의 2부 구성의 어느 차례인가: 1 = 첫 개념 질문(1부), 2 = 1부가 chapter로 끝난 뒤 이어 받기(2부), 0 = 그 밖의 일반 수업
function conceptStage(contents, mode, resume = false, intent = null) {
  if (mode !== 'lecture' || resume || !Array.isArray(contents) || !contents.length) return 0;
  const last = contents.at(-1), parts = last?.parts ?? [];
  if (last?.role !== 'user' || ownPic(parts)) return 0;
  const text = parts.filter(p => p.text && p.text !== LECTURE_NOTE && !/^【(?:배우는 범위|LEVEL|수업 진행|LANGUAGE)/.test(p.text) && !AUTO_TAG.test(p.text)).map(p => p.text).join(' ').trim();
  const hasModel = contents.some(m => m?.role === 'model');
  if (!hasModel) {
    if (!text || /^【고른 부분/.test(text) || text.startsWith('방금 배운 내용으로') || text.startsWith('내가 칠판에 펜으로')) return 0;
    const kind = typeof intent === 'object' && intent ? intent.intent : intent;
    if (kind === 'CONCEPT') return isOnePart(intent) ? 0 : 1;
    if (kind === 'PROBLEM' || kind === 'QUICK' || kind === 'PRACTICAL' || kind === 'COUNSELING') return 0;
    return pageConcept(parts, text) ? 1 : 0;
  }
  if (text === CONTINUE_TEXT) {
    const prev = contents.slice(0, -1).findLast(m => m?.role === 'model');
    const raw = (prev?.parts ?? []).map(p => p.text ?? '').join('\n');
    if (/"cmd"\s*:\s*"chapter"\s*,\s*"part"\s*:\s*1\b/.test(raw)) return 2;
  }
  return 0;
}
const claudeNotes = (parts, intent = null) => {
  const kind = typeof intent === 'object' && intent ? intent.intent : intent;
  if (kind === 'COUNSELING') return [COUNSELING_NOTE];
  if (kind === 'PRACTICAL') return [PRACTICAL_NOTE, LECTURE_NOTE];
  if (kind === 'QUICK') return [QUICK_NOTE];
  if (kind === 'PROBLEM') return [CLAUDE_NOTE, LECTURE_NOTE];
  if (kind === 'CONCEPT' && !ownPic(parts)) return [isOnePart(intent) ? CONCEPT_ONE_NOTE : CONCEPT_NOTE];
  const q = parts.filter(p => p.text && p.text !== LECTURE_NOTE && p.text !== ESSAY_NOTE && !p.text.startsWith(SCOPE_TAG) && !AUTO_TAG.test(p.text)).map(p => p.text).join(' ');
  if (isPractical(parts, q)) return [PRACTICAL_NOTE, LECTURE_NOTE];
  if (!ownPic(parts) && isQuick(q)) return [QUICK_NOTE];
  return !ownPic(parts) && pageConcept(parts, q) ? [CONCEPT_NOTE] : [CLAUDE_NOTE, LECTURE_NOTE];
};
// 강의 도중에 끼어든 질문: 지시문(lectureResume)에도 있지만 맨 끝에 적어 주지 않으면 대답만 하고 수업을 끝내 버렸다
const RESUME_NOTE = '【수업 진행 메모 · 학생은 못 봄】 강의 도중에 학생이 끼어든 말이다. 먼저 짧게 답하고, 이어서 멈춘 데서부터 강의를 계속해 ★ 한 줄 정리까지 이번 답에서 끝낸 뒤 await 한다. 칠판에 이미 있는 것은 다시 쓰지 않는다. 학생이 그만하자고 하거나 전혀 다른 것을 물으면 그 말을 따른다.';
// 2부 메모 맨 끝에 이 수업의 주제를 적어 준다: 2부 요청의 학생 말은 "계속"뿐이라, 무엇을 가르치던 중인지가 멀리 있어서 다른 단원으로 샌 적이 있다 (12-31)
function lessonTopic(contents) {
  const q = (contents.find(m => m?.role === 'user')?.parts ?? []).map(p => p.text ?? '').filter(t => t && !t.startsWith('【')).join(' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  let steps = [];
  for (const l of contents.filter(m => m?.role === 'model').flatMap(m => (m.parts ?? []).flatMap(p => String(p.text ?? '').split('\n')))) if (l.includes('"roadmap"')) { try { const c = JSON.parse(l); if (c.cmd === 'roadmap' && Array.isArray(c.steps ?? c.items)) steps = c.steps ?? c.items; } catch { } }
  const names = steps.map(x => (typeof x === 'string' ? x : x?.label ?? x?.text ?? x?.title ?? '')).filter(Boolean).join(' → ').slice(0, 200);
  return q ? `\n이 수업의 주제: "${q}"${names ? ` · 1부에서 알려 준 수업 지도: ${names}` : ''}. 2부의 식·오해·예제는 모두 이 주제의 것이다.` : '';
}
// 이어 묻는 차례(강의 뒤 질문, 1:1 과외의 대답, 골라서 질문)에 붙인다. AI가 생각 없이 바로 답을 쓰기 시작해서 학생의 틀린 말에 "맞아요"부터 했다 (12-31 점검).
// 말을 꺼내기 전에 사실부터 한 줄(check) 적게 한다: 화면에는 안 보내고, 생각을 늘리는 것보다 첫말이 덜 늦는다
const CHECK_NOTE = `【학생 말 확인 · 학생은 못 봄】 학생의 이번 말에 답·풀이·주장이 들어 있으면("…아닌가요?", "…잖아요", "그럼 …이겠네요", 불러 준 답) 첫 줄에 그것이 사실인지부터 적는다:
{"cmd":"check","claim":"학생이 맞다고 본 것","fact":"칠판의 식·값에 넣어 본 결과, 또는 정확한 정의·원리·근거","ok":true 또는 false}
fact를 먼저 구하고, claim이 그것과 똑같을 때만 ok는 true다(반만 맞으면 false). 학생이 자신 있게 말했거나 되물었다는 까닭으로 맞다고 하지 않는다.
· ok가 true: 맞은 것을 분명히 말해 주고 이어 간다.
· ok가 false: 첫 speak의 첫 문장에서 무엇이 사실과 다른지를 부드럽고 분명하게 말한다("그 자리에서는 0이 아니에요", "거의 다 왔는데 부호가 달라요"). "네"·"맞아요"·칭찬·감탄으로 시작하지 않는다. 그다음 그렇게 보이는 까닭을 한마디로 알아주고, 어디서 갈리는지를 칠판의 그 자리를 짚어 보여 준다(강의형은 까닭까지 풀어 바로잡고, 1:1 과외는 답을 다 말하지 말고 다시 볼 곳을 짚어 묻는다).
답도 주장도 없는 말(모르겠어요, 다시 설명해 주세요, 새 질문)이면 check 줄 없이 바로 시작한다.`;
// 수리논술: 자료 끝의 안내(shelf.mjs EXAM_META.essay)에 "근거를 판서에도 남긴다"고 적어 두었는데도 칠판에 식 네 줄만 남았다 (12-31 진짜 수업).
// 까닭: 앞의 판서 규칙("Explanations go in speak, never on the board", 메모는 3-12글자)과 질문 바로 뒤의 메모(식만 한 줄씩, 짧은 판서 하나)가 반대로 말하고, 그 둘이 안내보다 잘 지켜진다.
// 그래서 어느 쪽이 먼저인지를 질문 바로 뒤에서 한 번 정해 준다. 목표 시험이 수리논술일 때만 붙고, 다른 수업의 요청은 한 글자도 달라지지 않는다
const ESSAY_TAG = '【수업 진행 메모 · 수리논술 답안 · 학생은 못 봄】';
const ESSAY_NOTE = `${ESSAY_TAG} 목표 시험이 수리논술이다. 이번 답에서 문제를 풀거나 증명하면, 학생이 칠판의 줄을 위에서부터 그대로 옮겨 적은 것이 곧 답안이 되게 판서한다. 이 수업에서는 이것이 "까닭은 말로만, 판서는 짧은 식만"보다 먼저다. 식은 그대로 한 줄에 하나씩(latex) 쓰고, 말로 한 까닭을 짧은 한 문장(write, 식은 $…$)이나 그 줄 끝의 \\quad(\\text{까닭})으로 칠판에도 남긴다. (안내의 말을 speak에 옮기지 않는다)
· 새 함수나 문자는 쓰기 전에 "$g(x)=…$라 하자"로 적고, 뒤에서 쓸 값($g(0)$ 같은 것)도 한 줄로 구해 둔다.
· 줄마다 어느 조건이나 앞의 어느 줄에서 나왔는지 보이게 한다.
· 정리를 쓸 때는 그 조건이 여기서 맞는 까닭(어느 구간에서 연속·미분가능한지, 양 끝값의 부호)을 적고, 정리 이름과 그것으로 얻은 결과를 적는다. "하나뿐"은 있다는 까닭과 둘이 될 수 없는 까닭을 따로 적는다.
· 부등호는 조건에 있는 것보다 세게 쓰지 않는다. 도함수가 0 이상이라는 것만 알면 "감소하지 않는다"이고 $x>a$에서 $g(x)\\ge g(a)$까지다. "증가한다"와 $g(x)>g(a)$는 도함수가 0보다 크거나 0인 점이 한두 곳뿐일 때 쓴다. 등호가 되는 때는 조건에 맞으면서 양쪽이 같아지는 보기를 하나 넣어 보고 적는다. 그런 보기가 있으면 결론에도 ≥나 ≤를 그대로 둔다.
· 식이 주어지지 않은 함수의 그래프는 "조건에 맞는 한 예"라고 적는다. 그림에서 보이는 것은 까닭으로 쓰지 않는다.
· 소문항마다 물은 것에 답하는 한 문장("따라서 …이다")으로 끝낸다. 구한 값에만 상자를 치고, 증명은 상자 없이 이 문장으로 끝낸다.
보기(다른 문제: 모든 실수 $x$에서 $e^x\\ge x+1$): write "$g(x)=e^x-x-1$이라 하자" → latex g'(x)=e^x-1 → write "$g'(x)$는 $x=0$에서 음에서 양으로 바뀌므로 $g$는 $x=0$에서 최소이다" → latex g(x)\\ge g(0)=0 → write "따라서 모든 실수 $x$에서 $e^x\\ge x+1$이다 (등호는 $x=0$일 때)". 이번 문제에는 이번 문제의 말로 쓴다.`;
// 붙이는 곳: 칠판·교재 강의에서 문제를 풀 수 있는 답(첫 질문, 이어 묻기, 개념 강의 2부의 예제). 개념 1부·단답·시연·상담에는 안 붙인다. 1:1 과외는 학생이 찾아야 해서 뺀다
const essayNote = (exam, mode, stage = 0, plan = null) => (exam === 'essay' && mode === 'lecture' && stage !== 1 && !['QUICK', 'PRACTICAL', 'COUNSELING'].includes(plan?.intent) ? ESSAY_NOTE : '');
// 이어 묻는 차례인가: 앞에 선생님 답이 있고, 학생이 한 말이 있다 ("계속"은 화면이 보내는 말)
const asksBack = contents => Array.isArray(contents) && contents.at(-1)?.role === 'user' && contents.some(m => m?.role === 'model')
  && contents.at(-1).parts?.some(p => (p.text?.trim() && !p.text.startsWith('【')) || p.inlineData) && !contents.at(-1).parts.some(p => p.text === CONTINUE_TEXT);
// 학생 말이 틀렸다고 확인해 놓고도 버릇처럼 맞장구로 시작하면 그 말만 뗀다 ("맞아요, 그렇게 보이죠." → "그렇게 보이죠.")
const noYes = t => { const out = String(t ?? '').replace(/^\s*(?:(?:네|예|응|음|아|오)[,.!~\s]+)*(?:(?:정말|아주|딱|바로|거의)\s+)?(?:맞아요|맞습니다|맞았어요|맞죠|정답이에요|정답입니다|정확해요|정확합니다|그렇죠|그래요|그렇습니다)(?:[,.!~…]+\s*|\s*$)/, ''); return out === t ? t : out.replace(/^(?:그래서|그러니까|그리고)[,\s]+/, ''); };
const noteAtEnd = (contents, text) => contents.map((m, i) => (i === contents.length - 1 && m?.role === 'user' ? { ...m, parts: [...(m.parts ?? []), { text }] } : m));
function lectureNote(contents, mode, resume = false, intent = null) {
  if (mode !== 'lecture' || !Array.isArray(contents)) return contents;
  const st = conceptStage(contents, mode, resume, intent);
  if (st === 1) return noteAtEnd(contents, CONCEPT_NOTE);
  if (st === 2) return noteAtEnd(contents, CONCEPT_PART2_NOTE + lessonTopic(contents));
  if (contents.some(m => m?.role === 'model') && !contents.at(-1)?.parts?.some(p => p.inlineData)) return resume ? noteAtEnd(contents, RESUME_NOTE) : contents;   // 첫 질문이나 새 문제 사진일 때만
  const lastParts = contents.at(-1)?.parts ?? [];
  const lastQ = lastParts.filter(p => p.text && p.text !== LECTURE_NOTE && !p.text.startsWith(SCOPE_TAG) && !AUTO_TAG.test(p.text)).map(p => p.text).join(' ');
  const kind = typeof intent === 'object' && intent ? intent.intent : intent;
  if (kind === 'COUNSELING') return noteAtEnd(contents, COUNSELING_NOTE);
  if (isOnePart(intent)) return noteAtEnd(contents, CONCEPT_ONE_NOTE);
  if (kind === 'QUICK' || (kind == null && !ownPic(lastParts) && isQuick(lastQ))) return noteAtEnd(contents, QUICK_NOTE);
  if (kind === 'PRACTICAL' || (kind == null && isPractical(lastParts, lastQ))) return noteAtEnd(contents, PRACTICAL_NOTE + '\n' + LECTURE_NOTE);
  return noteAtEnd(contents, LECTURE_NOTE);
}

// ── 빠진 그림 뒤에서 다시 받기 (2026-12-25): 그림으로 가르쳐야 할 답에 그림이 하나도 없으면, 앞부분이 재생되는 동안 그림 한 토막만 한 번 더 받아 보낸다.
// 답은 20초 안팎이면 다 오는데 재생은 몇 분이라, 학생이 더 기다리지 않는다. 화면은 받은 토막을 다음 말 앞에 끼워 넣는다 (index.html의 'late')
const PICTURES = new Set(['figure', 'graph', 'graph3d', 'svg', 'diagram', 'econ', 'piano', 'codeboard', 'excelboard', 'webphoto']);
// 허용된 판서·진행 명령만 통과시켜 모델이 지어낸 가짜 명령(예: trap_note_placeholder)을 걸러 낸다
const VALID_CMDS = new Set([
  'speak', 'beats', 'scope', 'check', 'remember', 'result', 'roadmap', 'clear', 'await', 'chapter', 'none',
  'problem', 'write', 'latex', 'figure', 'svg', 'svg_add', 'graph', 'graph_add', 'graph3d', 'graph3d_add', 'view3d', 'table',
  'point', 'highlight', 'strike', 'circle', 'mark',
  'passage', 'passage_mark', 'diagram', 'diagram_step', 'cloze', 'cloze_reveal',
  'codeboard', 'code_step', 'excelboard', 'excel_step', 'ledger', 'ledger_add',
  'langboard', 'econ', 'econ_shift', 'piano', 'webphoto',
]);
const hasNonEmpty = v => (Array.isArray(v) ? v.length > 0 : v && typeof v === 'object' ? Object.keys(v).length > 0 : Boolean(v));
const emptyGraphAdd = c => (c.cmd === 'graph_add' && !['fns', 'points', 'lines', 'shade', 'rects', 'axis', 'sweep', 'sliders', 'slider', 'replace', 'readout', 'caption'].some(k => hasNonEmpty(c[k])))
  || (c.cmd === 'graph3d_add' && !['surfaces', 'faces', 'edges', 'vectors', 'curves', 'points', 'slices', 'arrows', 'rings', 'notes', 'sliders', 'slider', 'yaw', 'pitch', 'preset', 'spin', 'fresh', 'wipe', 'readout', 'caption'].some(k => hasNonEmpty(c[k])));
// 점이 없거나 점 하나만 덩그러니 있는 도형, 눈금만 있는 그래프, 빈 graph_add/graph3d_add
const emptyPicture = c => (c.cmd === 'figure' && !c.photo && Object.keys(c.points ?? {}).length < (c.draw?.length ? 1 : 2))
  || (c.cmd === 'graph' && Array.isArray(c.fns) && !Object.entries(c).some(([k, v]) => !['x', 'y'].includes(k) && typeof v === 'object' && v && Object.keys(v).length))
  || emptyGraphAdd(c);
const DRAWABLE = /그래프|곡선|지수함수|로그함수|삼각함수|이차함수|삼차함수|사차함수|유리함수|무리함수|역함수|포물선|쌍곡선|직선|선분|[삼사오육]각형|직사각형|정사각형|평행사변형|마름모|사다리꼴|다각형|도형|부채꼴|(?<![가-힣\d])원(?:[은을이의에과]|주)|타원|접선|접하는|교점|대칭|평행이동|기울기|극대|극소|변곡점|정적분|부피|회전체|단면|좌표평면|넓이|(?<!고유)벡터|빗면|도르래|용수철|회로|렌즈|초등|피자|y\s*=|f\s*\(\s*x\s*\)|\\log|a\^x|\b(?:graph|curve|function|inverse|symmetry|parabola|circle|triangle|rectangle|square|polygon|segment|tangent|intersection|area|volume|coordinate|incline|pulley|spring|circuit|lens|gráfic[ao]s?|parábola|círculo|triángulo|triângulo|área|recta|reta|tangente|plano inclinado|circuito|grafik|lingkaran|segitiga|garis singgung|luas|bidang miring)(?!\p{L})|グラフ|曲線|放物線|直線|円|三角形|四角形|接線|面積|座標|斜面|回路|圖形|拋物線|圓|切線|電路|đồ thị|parabol|đường tròn|tam giác|tiếp tuyến|diện tích|mặt phẳng nghiêng|mạch điện/iu;
const SHOWN = /(?:그림|그래프)(?:에서|에 표시|[을를] 보면|[을를] 볼|(?:으)?로 (?:볼|보면)|[을를] (?:그려 볼게|그릴게))/;
// ponytail: 낱말만 본다. 괜히 물었으면 AI가 none이라고 답하고 끝난다 (호출 한 번)
function pictureMissing(contents, cmds, beats, mode, subjectId = 'math', plannedVisual = null) {
  if (cmds.some(c => PICTURES.has(c.cmd)) || contents.some(m => m?.role === 'model' && m.parts?.some(p => /"cmd"\s*:\s*"(?:figure|graph|graph3d|svg|diagram|econ|piano|codeboard|excelboard|webphoto)"/.test(p.text ?? '')))) return false;
  const speaks = cmds.filter(c => c.cmd === 'speak').map(c => String(c.text ?? ''));
  if (SHOWN.test(speaks.join(' ')) || beats.some(b => /그림\s*[:：](?!\s*없)/.test(JSON.stringify(b)))) return true;   // 있지도 않은 그림을 말했거나, 그리겠다고 적어 놓고 안 그렸다
  if (contents.some(m => m?.role === 'model')) return false;
  if (plannedVisual === 'none') return false;
  if (plannedVisual && PICTURES.has(plannedVisual) && mode === 'lecture') return true;
  if (mode !== 'lecture' && !(mode === 'tutor' && subjectId === 'math' && speaks.length >= 5)) return false;
  // 인문·어학·법령·암기 과목은 표·지문 표시가 핵심이므로 그림을 말하지 않았는데 억지로 도형을 덧붙이지 않는다
  if (!['math', 'phys_chem', 'bio_earth', 'social'].includes(subjectId)) return false;
  const asked = (contents.at(-1)?.parts ?? []).map(p => p.text ?? '').join(' ');
  return isConcept(asked) ? speaks.length >= 10 : DRAWABLE.test(asked + ' ' + cmds.filter(c => c.cmd === 'problem').map(c => c.html ?? Object.values(c.lines ?? {}).join(' ')).join(' '));
}
const latePictureNote = (id, mode) => `【학생은 못 보는 메모】 방금 답에 그림이 빠졌다. 그 답은 지금 학생에게 말해 주는 중이고, 그 사이에 끼워 넣을 그림 한 토막만 보낸다. 줄마다 올바른 JSON 한 개, 이 차례로:
1. speak 하나: "그림으로 볼게요. …"처럼 무엇을 그리는지 한 문장.
2. 그림 하나, id는 "${id}". 함수는 graph, 직선·도형·힘은 figure, 그 밖의 장면은 svg. 문제에 나온 이름과 숫자 그대로, 사실과 맞게. 개수가 많으면 몇 개만 그린다.
3. speak 하나와 그 그림 위의 표시 하나(mark, id "${id}")를 번갈아 2~3번: 구하는 것과 그 까닭이 그림의 어디에 보이는지. svg에는 표시를 못 하니 speak만 한다.
수업의 어느 자리에 들어가도 어색하지 않게 "아까", "다음으로", "마지막으로" 같은 말은 쓰지 않는다. 이미 한 계산이나 답을 되풀이하지 않는다.${mode === 'lecture' ? '' : ' 학생이 아직 못 찾은 답은 그림에도 말에도 넣지 않는다.'} write, latex, roadmap, beats, await는 보내지 않는다. 그림이 도움이 안 되는 질문이면 {"cmd":"none"} 한 줄만 보낸다.`;
// 받은 줄에서 끼워 넣을 것만: 여는 말 → 그림 → 그 그림을 짚는 말과 표시
function latePart(cmds, id, T = teller('ko')) {
  const at = cmds.findIndex(c => PICTURES.has(c.cmd)); if (at < 0) return [];
  const pic = cmds[at], old = pic.id, lead = cmds.slice(0, at).filter(c => c.cmd === 'speak').slice(-1);
  const rest = cmds.slice(at + 1).filter(c => c.cmd === 'speak' || (pic.cmd !== 'svg' && ['mark', 'graph_add', 'graph3d_add', 'view3d'].includes(c.cmd))).slice(0, 8);
  const out = [...(lead.length ? lead : [{ cmd: 'speak', text: T`그림으로 볼게요.` }]), pic, ...rest];
  for (const c of out) {
    if (c.cmd !== 'speak') { c.id = id; continue; }
    const p = [c.point ?? []].flat().filter(p => p?.id && p.id === old); delete c.point;       // 아직 칠판에 없을지 모르는 것은 짚지 않는다
    if (p.length && out.indexOf(c) > 0) c.point = p.map(({ with: _, ...q }) => ({ ...q, id }));
  }
  return out;
}
const hasTag = (contents, tag) => Array.isArray(contents) && contents.some(m => m?.role === 'user' && m.parts?.some(p => p.text?.includes(tag)));
const hasPhotoDots = contents => hasTag(contents, '【그림 점 번호 '), hasPhotoLines = contents => hasTag(contents, '【문제 줄 번호 ');
function buildTurnSystem(mode, profile, plan, noPlanYet = false, resume = false, style = 'standard', photo = false, lines = false, range = '', memory = null, book = false) {
  const m = mode === 'lecture' ? 'lecture' : 'tutor';
  if (m === 'lecture') noPlanYet = false;          // 강의형은 계획 없이 한 번에 끝까지 강의한다 (첫 턴만 하고 멈추는 규칙을 주지 않는다)
  return withoutReview(SYSTEM + CORE_RULES + MODE_PROMPTS[m] + (m === 'lecture' && resume ? MODE_PROMPTS.lectureResume : '') + (photo ? PHOTO_RULE : '') + (lines ? LINE_RULE : '') + (book ? BOOK_RULE : '') + SELECTION_RULE + ON_PROBLEM[m]) + stylePrompt(style, m) + range + about(profile, memory)
    + (plan ? `\n\nPRIVATE TEACHER'S NOTES:\n${plan}` : noPlanYet ? NO_PLAN_YET : '');
}

// 병렬로 한 번 도는 "교사용 노트". 튜터가 말하기 시작한 뒤에 도착해도 다음 턴부터 쓰인다.
const PLANNER = `You prepare PRIVATE TEACHER'S NOTES for a whiteboard tutor who is about to teach the student's request below (including any attached image or PDF).
Do not teach the student. Write concise plain-text notes for the tutor only, in the student's language, with these sections:
PROBLEM: the problem exactly as given: every condition, number and sub-question (transcribe it from the image or PDF). If the student specifies "A번의 B번", "A-B", "A번 (B)", or "문제 A의 B" (e.g. "2번의 2번"), that ALWAYS means major problem A. → sub-problem (B) (check BOTH left and right columns on 2-column pages; NEVER confuse it with problem 1.'s (B)). If "【지목한 문제 …】" is given, transcribe and solve strictly that exact problem. If any part is unreadable, write UNCLEAR: which part.
STUDENT: what exactly they asked, and a guess at their level.
OPENING: for a concept, the core mathematical/scientific question it answers and the simplest concrete starting point (NO forced everyday-life analogies); for a problem, the 승부처 instead (the condition or step that decides it, with its exact words in the problem).
CONDITIONS: each condition's exact words → what it really means in plain Korean → at which step it is used (omit if pure concept).
KEY IDEA: the one insight that makes it click (and if an obvious first instinct gets messy, note that thinking fork in 1 line). If there are cases: the order to look at them, simplest first, and why each failing case fails.
OUTLINE: 3-6 steps in teaching order (plus 2-4 crisp roadmap labels).
SOLUTION: the complete worked solution. Compute every step carefully.
CHECK: verify the final answer by substitution or a different method. If it fails, fix SOLUTION first. Add the basic idea to go back to if this felt hard.
WATCH FOR: likely mistakes, misconceptions, counterexamples, or exam/서술형 grading pitfalls.
VISUALS: all figures, graphs, or diagrams that genuinely help (for concepts, plan whatever visual angles best clarify this specific topic — e.g. setup, zoomed/dynamic step, comparison/counterexample, example — without forcing a fixed count): for each, the named points with exact math coordinates (or how each is constructed: foot, midpoint, intersection), what is given, AND the ordered list of small steps to draw on it (auxiliary lines, right-angle/angle marks, each length as it is found, regions to shade), one thought per step.` + CORE_RULES;

// Gemini SSE 스트림 → 판서 명령 객체. 생각(thought) 파트는 버린다.
// info에는 원문(raw)·종료 사유·스트림 중 오류를 담아, 명령이 0개일 때 원인을 보여준다.
export async function* commands(sse, info = {}) {
  let buf = '';
  const scan = scanner();
  info.raw = '';
  for await (const chunk of sse) {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith('data:')) continue;
      const ev = JSON.parse(line.slice(5));
      if (ev.error) info.error = ev.error.message;
      if (ev.usageMetadata) info.usage = ev.usageMetadata;   // 마지막 조각의 값이 그 호출의 최종 토큰 수
      if (ev.modelVersion) info.modelVersion = ev.modelVersion;   // 실제로 답한 모델 이름 (별칭일 때 단가 찾기용)
      const cand = ev.candidates?.[0];
      if (cand?.finishReason) info.finishReason = cand.finishReason;
      for (const p of cand?.content?.parts ?? []) {
        if (p.thought || !p.text) continue;
        info.raw += p.text;
        yield* scan(p.text);
      }
    }
  }
  if (info.finishReason === 'STOP' && !info.error) yield* scan.end();   // 끝까지 다 받았는데 닫히지 않은 마지막 줄. 끊긴 답의 반쪽 줄은 버리고 이어 받는다
  info.mended = scan.mended; info.lost = scan.lost; info.loose = scan.loose; info.saved = scan.saved; info.odd = scan.odd; info.left = scan.left();
}

// 모델이 JSON 문자열 안에 LaTeX 역슬래시를 하나만 써서 생기는 고장을 고친다.
// "\frac"은 JSON에서 \f(폼 피드)+"rac"가 되어 화면에 "rac{2i}{n}"으로 깨지고,
// "\sqrt"·"\lim"처럼 JSON에 없는 이스케이프는 명령 전체를 버리게 만든다.
const NL_TEX = /^(abla|eq|e\b|u\b|ot|otin|i\b|mid|ewline|exists|geq|leq|subseteq)/;
function fixTexEscapes(s) {
  return s.replace(/\\([\s\S])/g, (m, c, i) => {
    const rest = s.slice(i + 2, i + 12);
    if (c === '\\' || c === '"' || c === '/') return m;
    if (c === 'u') return /^[0-9a-fA-F]{4}/.test(rest) ? m : '\\\\u';
    if ('bfrt'.includes(c)) return /^[a-zA-Z]/.test(rest) ? '\\\\' + c : m;
    if (c === 'n') return NL_TEX.test(rest) ? '\\\\n' : m;
    return '\\\\' + c;
  });
}

// AI가 JSON에서 줄바꿈 \\ 를 \\\\ 로 적지 않아 aligned·cases 안의 줄바꿈이 '\ '(띄어쓰기)로 바뀌는 일이 있다.
// 그러면 두 줄이 한 줄로 붙어 "(x-1)(x-3)<0 1<x<3"처럼 보인다. 줄바꿈이 하나도 없는데 & 가 여러 개면 '\ '를 줄바꿈으로 되돌린다.
function fixRowBreaks(t) {
  if (typeof t !== 'string' || !t.includes('\\begin')) return t;
  return t.replace(/\\begin\{(aligned|cases|array|matrix|pmatrix|bmatrix|align\*?|alignedat)\}([\s\S]*?)\\end\{\1\}/g, (m, env, body) => {
    if (body.includes('\\\\')) return m;
    const amps = (body.match(/(^|[^\\])&/g) || []).length;
    if (amps < 2 || !/\\\s/.test(body)) return m;
    return '\\begin{' + env + '}' + body.replace(/\\(\s)/g, '\\\\$1') + '\\end{' + env + '}';
  });
}

// 첫 말의 인사·도입 상투구("안녕하세요~", "자, 오늘은", "좋아요,")를 걷어 낸다. 하윤님 요청: 바로 본론으로.
const GREET_SENT = /^\s*(?:(?:여러분|학생|친구)\s*[,!~]?\s*)?(?:안녕하세요|안녕|반가워요|반갑습니다|반가워)[^.!?~\n]*[.!?~]*\s*/;
const LEAD_FILLER = /^\s*(?:(?:자|좋아요|좋습니다|네|넵|그럼|그러면|여러분|자\s*그럼)\s*[,!~.…]+\s*|자\s+(?=그럼|오늘|이번|먼저|이제)|그럼\s+(?=오늘|이번|먼저)|(?:오늘은|오늘|이번 시간에는|이번 시간엔|이번엔)\s+)/;
const PRAISE = /^\s*(?:(?:아주|정말|참|너무|매우)\s*)*(?:좋은|훌륭한|날카로운|멋진)\s*(?:질문|지적)(?:이에요|이네요|입니다|이군요|이죠|예요)?\s*[.!~]+\s*/;     // 지시문에도 있지만 자주 튀어나오는 빈 칭찬
function stripOpener(t) {
  if (typeof t !== 'string') return t;
  let s = t, prev;
  for (let i = 0; i < 6 && s !== prev; i++) { prev = s; s = s.replace(GREET_SENT, '').replace(PRAISE, '').replace(LEAD_FILLER, ''); }
  return s.trim() ? s.replace(/^\s+/, '') : t;
}

// 도움 그림의 점 번호는 학생에게 안 보인다. 그런데 작은 모델은 가끔 "4번 위치를 보면"처럼 소리 내 말한다 → "이 위치를 보면"으로.
// 한 말에 번호가 여럿이고 모두 이름(A, B …)이 있으면 이름으로 바꾼다. "1번 문제", "3번째 점", "2번 점수"는 건드리지 않는다
const DOT_NO = /(?:분홍(?:색)?\s*|(?<![가-힣])점\s*)?(?<!\d)(\d{1,2})번\s*(?=(?:점|위치|자리|지점|꼭짓점|교점)(?:$|[^가-힣]|[을를이은는가의에과와도로만인]|으로|까지|부터|처럼|입니|예요|하고))/g;
// 번호를 뒤에 붙인 말("점 4를 지나는", "점 4번"). "점 3개", "점 2배", "점 4.5", "x점 3"은 점 번호가 아니다
const DOT_AFTER = /(?<![가-힣]|[두세네]\s)점\s*(\d{1,2})(?:번(?!째|\s*(?:문제|풀이|보기)))?(?![\d번]|[.,]\d|\s*(?:개|번|배|차|칸|점|쪽|줄|단|만|천|cm|m\b|[+\-×÷*/=<>^°%]))(으로|이에요|예요|이?라(?:고|는|서)|[을를이가은는와과로])?(?=(에서|에|의|이고|이다|입니다|인|까지|부터|처럼|하고|도|만)?(?:$|[^가-힣]|(?<=[을를이가은는와과로에서의고라다인지터럼도만])))/g;
const JOSA = [['을', '를'], ['이', '가'], ['은', '는'], ['과', '와'], ['으로', '로'], ['이에요', '예요'], ['이라고', '라고'], ['이라는', '라는'], ['이라서', '라서']];
function hushDots(t, names) {
  if (typeof t !== 'string' || !/\d번|점\s*\d/.test(t)) return t;
  const ns = [...new Set([...t.matchAll(DOT_NO), ...t.matchAll(DOT_AFTER)].map(m => Number(m[1])))], of = new Map(Object.entries(names ?? {}).filter(([k]) => /^[A-Z]$/.test(k)).map(([k, v]) => [Number(v), k]));
  const byName = ns.length > 1 && ns.every(n => of.has(n));
  return t.replace(DOT_NO, (_, n) => byName ? `${of.get(Number(n))} ` : '이 ').replace(DOT_AFTER, (_, n, j = '') => {
    const name = byName ? of.get(Number(n)) : '', shut = !name || /[LMNR]/.test(name), pair = JOSA.find(p => p.includes(j));
    return (name ? `점 ${name}` : '이 점') + (pair ? pair[shut ? 0 : 1] : j);
  });
}

// 텍스트에서 최상위 JSON 객체를 완성되는 대로 하나씩 꺼낸다.
// 한 줄 JSON이든, 여러 줄로 펼친 JSON이든, [ ] 배열이든, ``` 로 감쌌든 상관없다.
// AI가 부호를 하나씩 틀리게 적은 줄을 되도록 뜻대로 읽는다. 바로 읽히지 않는 줄에만 쓴다.
// 실제로 온 것: "text":"…",["point":[…]}  ·  "say":"방정식",id":"q1"  ·  "tex":"x=3" color":"blue"  ·  "say">"6 > 0"  ·  닫는 ] 빠뜨림  ·  말 속의 따옴표
function mendJson(s) {
  let i = 0;
  const KEY = /^[\s,;[]*(?:"([^"\\\n]{1,40})"|([A-Za-z_]\w*)"?)\s*[:=>]\s*/;
  const strEnd = r => /^\s*(?:$|[}\]:]|,\s*(?:$|["{[\w-])|[A-Za-z_]\w*"\s*:)/.test(r);
  const str = () => {
    let o = '';
    for (i++; i < s.length; i++) {
      if (s[i] === '\\') { o += s[i] + (s[++i] ?? '\\'); continue; }
      if (s[i] !== '"') { o += s[i] < ' ' ? ' ' : s[i]; continue; }
      if (strEnd(s.slice(i + 1, i + 60))) { i++; break; }
      o += '\\"';                                             // 말 속에 그대로 쓴 따옴표
    }
    try { return JSON.parse('"' + o + '"'); } catch { return o.replace(/\\(["\\])/g, '$1'); }
  };
  const val = () => {
    while (/\s/.test(s[i] ?? '')) i++;
    if (s[i] === '{') return i++, obj(true);
    if (s[i] === '[') return i++, arr();
    if (s[i] === '"') return str();
    const m = /^[^\s,\]}]+/.exec(s.slice(i, i + 60)); if (!m) return null;
    i += m[0].length; try { return JSON.parse(m[0]); } catch { return m[0]; }
  };
  const obj = inner => {
    const o = {};
    while (i < s.length) {
      const m = KEY.exec(s.slice(i, i + 80));
      if (m) { i += m[0].length; o[m[1] ?? m[2]] = val(); continue; }
      if (s[i] === '}') { i++; break; }
      if (s[i] === ']' && inner) break;                       // } 를 빠뜨림: 바깥 목록이 닫는다
      i++;
    }
    return o;
  };
  const arr = () => {
    const a = [];
    while (i < s.length) {
      if (/[\s,]/.test(s[i])) { i++; continue; }
      if (s[i] === ']') { i++; break; }
      if (s[i] === '}') break;                                // ] 를 빠뜨림: 바깥 묶음이 닫는다
      a.push(val());
    }
    return a;
  };
  i = s.indexOf('{') + 1;
  return i ? obj(false) : null;
}

const NEXT_CMD = /\n\s*(\{\s*"cmd"\s*:)$/;
function scanner() {
  let depth = 0, str = false, esc = false, cur = '', firstSpeak = true, loose = '', pics = 0;   // loose: 형식 밖에 그냥 적은 글
  function* emit(src) {
    if (!/^\s*\{\s*(?:["']|cmd)/.test(src)) { loose += src; return; }   // 그냥 적은 글 속의 $\frac{1}{2}$
    const t = fixTexEscapes(src).replace(/^\s*\{\s*"cmd"\s*:\s*"(?:figure|mark|graph)[\s\S]*/, m => m.replace(/([A-Z])_?\{?(?:\\+)?prime\}?/g, "$1'")); let c = null;   // 점 이름 A_prime → A'
    try { c = JSON.parse(t); } catch { c = mendJson(t); if (typeof c?.cmd === 'string' && (c.cmd !== 'speak' || String(c.text ?? '').trim())) scan.mended++; else { scan.lost++; return; } }
    if (typeof c?.cmd !== 'string' && /<svg/.test(c?.svg)) { c.cmd = 'svg'; c.id ??= `g${pics + 1}`; scan.saved++; }   // 명령 이름을 빼먹은 그림
    if (c?.cmd === 'svg') pics++;
    if (c?.cmd === 'problem') c.id ??= 'q1';   // 이름을 빼먹은 문제: 뒤의 밑줄·짚기는 q1을 부른다
    if (typeof c?.cmd !== 'string') { scan.odd.push(Object.keys(c ?? {}).slice(0, 5).join('·')); loose += ` ${c?.speak ?? c?.text ?? ''}`; return; }
    if (/^(?:cond|key|trap|summary)$/.test(c.cmd)) { c.tone ??= c.cmd; c.cmd = 'write'; }   // {"cmd":"trap",…}처럼 색 이름을 명령 이름으로 적은 것
    // 말 한마디 없이 학생에게 차례를 넘기는데 형식 밖에 적은 글이 있으면, 그 글이 할 말이다 (Haiku 과외에서 틀린 답에 선생님이 조용하던 것).
    // 말이 하나라도 있으면 예전처럼 버린다: 작은 모델이 형식 밖에 적는 글은 혼잣말일 때가 많다
    if (c.cmd === 'await' && firstSpeak) { const t = loose.replace(/```\w*/g, '').replace(/\s+/g, ' ').trim(); if (/[가-힣\u3040-\u30ff\u4e00-\u9fff]/.test(t) || (t.length >= 24 && !/[{}]/.test(t) && /\p{L}{3,} \p{L}{2,}/u.test(t))) { scan.loose = t.length; yield { cmd: 'speak', text: stripOpener(t) }; } }
    // 짚기를 다른 이름("$l1$" 따위)으로 적은 것
    if (c.cmd === 'speak' && !c.point) for (const [k, v] of Object.entries(c)) if (k !== 'point' && [v].flat()[0]?.id) { c.point = [v].flat(); delete c[k]; break; }
    // 짚을 곳은 id가 있어야 한다. 따로 떨어져 나온 "with"(함께 짚을 곳)는 앞의 짚기에 붙인다
    if (c.cmd === 'speak' && c.point) { const P = []; for (const p of [c.point, c.with ? { with: c.with } : []].flat()) if (p?.id) P.push(p); else if (p?.with?.id && P.length) P.at(-1).with ??= p.with; delete c.with; if (P.length) c.point = P; else delete c.point; }
    // 말 글자의 마크다운 강조(*제곱*, **핵심**)는 채팅에 별표로 보이고 소리로도 읽히므로 별표만 걷어 낸다
    if (c.cmd === 'speak' && typeof c.text === 'string')
      c.text = c.text.replace(/\*\*([^*\n$]+)\*\*/g, '$1').replace(/(^|[^*\w$])\*([^*\n$]+)\*(?![*\w])/g, '$1$2');
    for (const k of ['html', 'text', 'tex', 'latex']) if (typeof c[k] === 'string' && c.cmd !== 'speak') c[k] = fixRowBreaks(c[k]);
    if (c.cmd === 'speak' && typeof c.text === 'string' && firstSpeak) { firstSpeak = false; c.text = stripOpener(c.text); }
    yield c;
  }
  function* scan(text) {
    for (const ch of text) {
      if (depth === 0 && ch !== '{') {
        loose += ch;
        // 형식 밖에 그대로 적은 그림: 말은 그 그림을 짚는데 칠판에는 없던 것 (Haiku 계절 수업, 2026-12-25)
        const bare = ch === '>' && loose.endsWith('</svg>') && /<svg[\s\S]*$/.exec(loose);
        if (bare) { loose = loose.slice(0, bare.index); scan.saved++; yield { cmd: 'svg', id: `g${++pics}`, svg: bare[0] }; }
        continue;
      }
      cur += ch;
      // 앞줄이 안 닫혔는데 새 명령이 시작됐다: 앞줄만 고쳐 읽고 여기서부터 새로 센다 (따옴표 하나 때문에 뒤 수업이 통째로 사라지던 것)
      const next = ch === ':' && NEXT_CMD.exec(cur);
      if (next) { yield* emit(cur.slice(0, next.index)); cur = next[1]; depth = 1; str = esc = false; continue; }
      if (str) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === '"') str = false;
      } else if (ch === '"') str = true;
      else if (ch === '{') depth++;
      else if (ch === '}' && --depth === 0) { yield* emit(cur); cur = ''; }
    }
  }
  scan.left = () => loose.trim().length;
  scan.end = function* () { if (cur.trim()) yield* emit(cur); cur = ''; depth = 0; };
  scan.mended = scan.lost = scan.saved = 0; scan.odd = [];
  return scan;
}

// ── 쓰는 식을 읽어 주기: 판서는 말에 나온 글자를 그 말이 나올 때 쓴다(rhythm.js). 식을 읽지 않고 "적어 볼게요"라고만 하면 손이 침묵 속에 따로 논다.
// 지시문에도 있지만 AI가 자주 빼먹어서, 바로 앞말에 그 줄이 없으면 읽는 말을 붙여 보낸다
const { default: Rh } = await import('./rhythm.js');
const bare = t => String(t ?? '').replace(/\\(?:text|mathrm|textbf|mathbf|operatorname)\s*\{([^{}]*)\}/g, ' $1 ').replace(/\\(?:left|right|big|Big|bigg|Bigg|displaystyle|d(?=frac)|t(?=frac)|quad|qquad|[,;:! ])/g, m => (/d|t/.test(m[1]) && m.length === 2 ? '\\' : ' '));
const signs = (t, lang) => Rh.toks(bare(t), lang);
const weightOf = k => (/^[+\-=*/<>'→]$/.test(k) ? .3 : 1);
function heard(said, wrote, lang) {                                   // 쓸 것 가운데 말에 (차례대로) 나온 몫 0~1
  const A = signs(wrote, lang), B = signs(said, lang), all = A.reduce((a, t) => a + weightOf(t.k), 0);
  return all ? Rh.align(A, B).reduce((a, [i]) => a + weightOf(A[i].k), 0) / all : 1;
}
// 판서 c를 소리 내어 읽는 글. 읽을 것이 없거나 너무 길면 ''
function lineOf(c, lang = 'ko') {
  if (c.cmd === 'latex') {
    const rows = String(c.tex ?? c.latex ?? '').replace(/\\(?:begin|end)\{(?:aligned|align\*?|gathered|split)\}/g, '').replace(/\\boxed\s*\{([\s\S]*)\}/g, '$1').replace(/\\q?quad\s*\(?\\text\{[^{}]*\}\)?\s*$/g, '').split(/\\\\(?:\[[^\]]*\])?/).map(r => r.replace(/&/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
    if (/\\begin/.test(rows.join(' '))) return '';                // 표·행렬 모양은 읽지 않는다
    let n = 0; const out = []; for (const r of rows) { n += signs(r).length; if (n > 44 && out.length) break; out.push(`$${r}$`); }
    return n > 60 ? '' : out.join(', ');
  }
  if (c.cmd !== 'write' || c.tone === 'trap') return '';
  const t = String(c.html ?? c.text ?? '').replace(/<br\s*\/?>/gi, ', ').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/[★⚠️☆•]/gu, '').replace(/\s+/g, ' ').replace(/^[\s,]+|[\s,.]+$/g, '');
  return t.replace(/\$[^$]*\$/g, 'ㅁㅁㅁ').length > (lang === 'ko' ? 42 : 80) ? '' : lang !== 'ko' ? t.replace(/\s*[→⇒]\s*/g, ', ') : t.split(/(\$[^$]*\$)/).map((s, i) => (i % 2 ? s : s.replace(/\s*[→⇒]\s*/g, ', ').replace(/(^|[\s,(])\+(?=[\s,)]|$)/g, '$1플러스').replace(/(^|[\s,(])[-−](?=[\s,)]|$)/g, '$1마이너스'))).join('');
}
function readAloud(said, c, lang) {
  const line = lineOf(c, lang); if (!line || heard(said, line, lang) >= .55) return '';
  return ended(line, lang);
}
const ended = (s, lang) => String(s).trim().replace(lang === 'ko' ? /([^.!?…])$/ : /([^.!?…。！？:：])$/, LangKit.LANGS[lang]?.cjk ? '$1。' : '$1.');
// 명령 흐름에서 말 하나를 다음 판서가 올 때까지 쥐고 있다가, 그 판서를 안 읽었으면 붙여서 내보낸다. 첫말은 바로 내보낸다
// 읽어 줄 수 없는 판서(긴 메모, ⚠️ 함정)는 바로 뒤에 오는 말이 그 이야기면 말을 먼저 보낸다: 말하는 동안 쓰게
function reader(lang = 'ko') {
  const words = c => String(c.tex ?? c.latex ?? c.html ?? c.text ?? '').replace(/<[^>]+>/g, ' ');
  let hold = [], first = true, late = null, gone = null;                     // hold: [말, 수업 지도…], gone: 이미 내보내서 더 붙일 수 없는 앞말 (없으면 null)
  return {
    push(c) {
      if (late) {
        const { before, item, said } = late; late = null;
        if (c.cmd !== 'speak' || heard(c.text, words(item), lang) < heard(said, words(item), lang) + .1) return [...before, item, ...this.push(c)];
        if (c.point) { c.point = [c.point].flat().filter(p => p?.id !== item.id); if (!c.point.length) delete c.point; }      // 아직 쓰는 중인 것은 짚지 않는다
        gone = String(c.text ?? ''); return [...before, c, item];
      }
      if (c.cmd === 'speak') { const out = hold; if (first) { first = false; gone = String(c.text ?? ''); return [c]; } hold = [c]; gone = null; return out; }
      if (c.cmd === 'roadmap' && hold.length) { hold.push(c); return []; }
      const out = hold, s = out[0]; hold = [];
      if (c.cmd === 'latex' || c.cmd === 'write') {
        const said = s?.cmd === 'speak' ? s.text : gone ?? '';
        if (!lineOf(c, lang) && signs(words(c), lang).length > 3 && heard(said, words(c), lang) < .55) { late = { before: out, item: c, said }; gone = ''; return []; }
        if (s?.cmd === 'speak') { const add = readAloud(s.text, c, lang); if (add) s.text = ended(s.text, lang) + (LangKit.LANGS[lang]?.cjk ? '' : ' ') + add; }
        else if (gone != null) { const add = readAloud(gone, c, lang); if (add) out.push({ cmd: 'speak', text: (/\\boxed/.test(c.tex) && lang === 'ko' ? '그래서 ' : '') + add }); }   // 말 없이 두 줄을 이어 쓸 때
        gone = '';
      }
      return [...out, c];
    },
    // 틀린 줄을 버리고 다시 받을 때: 그 줄을 읽어 주려던 말도 함께 버린다
    held: () => [...(late ? [...late.before, late.item] : []), ...hold.filter(c => c.cmd !== 'speak')],
    undo() { hold = []; late = null; gone = ''; },
    end() { const out = [...hold, ...(late ? [...late.before, late.item] : [])]; hold = []; late = null; return out; },
  };
}

// ── 긴 수업의 오래된 대화를 줄여 보내기 (토큰 절약)
// 최근 대화(HIST_KEEP개 이상)는 그대로 두고, 그 앞부분은 "학생 말 · 선생님 말 · 칠판에 쓴 것"만 남긴 기록 하나로 줄인다.
// 그림(svg) 원문·레이저·형광펜 같은 연출 명령은 빼고, 말과 칠판 글자·수식·확인 문제·학생 답은 그대로 둔다.
// 줄이는 경계는 HIST_STEP개 단위로만 움직여서, 그 사이 호출들은 앞부분이 똑같아 캐시 할인을 계속 받는다.
// 지금 풀고 있는 문제 사진(가장 최근 사진)은 요약 안에 그대로 붙인다. 더 오래된 사진만 뺀다.
const HIST_KEEP = 6, HIST_STEP = 8;
const CONTINUE_TEXT = '(계속 설명해 주세요)';
const cut1 = (t, n) => { t = String(t ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n) + '…' : t; };
const plainHtml = h => String(h ?? '').replace(/<br\s*\/?>/gi, ' / ').replace(/<\/(li|p|h2|h3)>/gi, ' / ').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ');
function boardLine(c) {
  const id = c.id ? `[${c.id}]` : '';
  switch (c.cmd) {
    case 'speak': return c.text ? `선생님: ${String(c.text).trim()}` : '';
    case 'problem': return `칠판${id} 띄운 문제: ${cut1(plainHtml(c.html ?? c.text ?? Object.values(c.lines ?? {}).join(' ')), 700)}`;
    case 'write': return `칠판${id}${c.tone ? `(${c.tone})` : ''}: ${cut1(plainHtml(c.html ?? c.text), 400)}`;
    case 'latex': return `칠판${id} 수식: ${cut1(c.tex ?? c.latex, 400)}`;
    case 'figure': return `칠판${id} ${c.photo ? `문제 그림(${c.photo})` : '도형'}: 점 ${cut1(JSON.stringify(c.points ?? {}), 260)}${c.caption ? ` · ${cut1(c.caption, 80)}` : ''}`;
    case 'mark': return `칠판${id} 덧쓴 표시: ${c.points ? `점 ${cut1(JSON.stringify(c.points), 160)} ` : ''}${cut1(JSON.stringify(c.do ?? []), 260)}`;
    case 'svg': case 'svg_add': return `칠판${id} 그림${c.caption ? `: ${cut1(c.caption, 120)}` : ''}`;
    case 'graph': case 'graph_add': {
      const fs = (c.fns ?? []).map(f => f?.f ?? (f?.tangent ? `${f.tangent}의 x=${f.at} 접선` : f?.through && `직선 ${JSON.stringify(f.through)}`)).filter(Boolean).join(', ');
      const pts = [].concat(c.points ?? [], c.axis ?? []).map(p => p?.label).filter(Boolean).join(', ');
      return `칠판${id} 그래프${fs ? `: y=${fs}` : ''}${pts ? ` (점: ${cut1(pts, 120)})` : ''}${c.sweep ? ` (옮겨 보인 선 ${cut1(JSON.stringify(c.sweep), 80)})` : ''}`;
    }
    case 'graph3d': case 'graph3d_add': {
      const sfs = (c.surfaces ?? []).map(s => s?.label || (s?.f ? `z=${s.f}` : '')).filter(Boolean).join(', ');
      const sls = (c.slices ?? []).map(s => s?.label || `${s?.axis}=${s?.at}`).filter(Boolean).join(', ');
      const nts = (c.notes ?? []).map(n => n?.text).filter(Boolean).join(', ');
      return `칠판${id} 3D 입체${c.cmd === 'graph3d_add' ? ' 필기' : ' 그림'}${sfs ? `: ${sfs}` : ''}${sls ? ` (단면: ${cut1(sls, 80)})` : ''}${nts ? ` (메모: ${cut1(nts, 80)})` : ''}${c.caption ? ` · ${cut1(c.caption, 80)}` : ''}`;
    }
    case 'table': return `칠판${id} 표: ${cut1((c.rows ?? []).map(r => (r ?? []).join(' | ')).join(' // '), 300)}`;
    case 'passage': return `칠판${id} 지문·구문판(${c.mode ?? 'korean'}): ${cut1(c.title || (c.paragraphs ?? []).map(p => p?.text ?? p).join(' ') || (c.tokens ?? []).map(t => t?.w ?? t).join(' '), 280)}`;
    case 'passage_mark': return `칠판${id} 지문표시: ${cut1(JSON.stringify(c.do ?? []), 180)}`;
    case 'diagram': return `칠판${id} 도식(${c.kind ?? 'flow'}): ${cut1(c.title || c.caption || '', 160)}`;
    case 'cloze': return `칠판${id} 빈칸퀴즈: ${cut1(c.title || [].concat(c.items ?? []).join(' / '), 240)}`;
    case 'codeboard': return `칠판${id} 코드판(${c.lang ?? 'code'}): ${cut1(c.title || [].concat(c.code ?? []).join(' ; '), 240)}`;
    case 'code_step': return `칠판${id} 코드추적(줄 ${c.line ?? ''}): ${cut1(c.note || JSON.stringify(c.vars ?? ''), 160)}`;
    case 'excelboard': return `칠판${id} 엑셀실무판(${c.sheetName ?? c.sheets?.[0]?.name ?? 'Sheet1'}): ${cut1(c.workbook || c.title || JSON.stringify(c.cols ?? ''), 220)}`;
    case 'excel_step': return `칠판${id} 엑셀단계(${c.select ?? c.fill?.from ?? ''}): ${cut1(c.note || JSON.stringify(c.set ?? c.dialog ?? ''), 180)}`;
    case 'ledger': case 'ledger_add': return `칠판${id} 회계장부(${c.kind ?? 'journal'}): ${cut1(c.title || JSON.stringify({ d: c.debit, c: c.credit }), 220)}`;
    case 'langboard': return `칠판${id} 외국어카드(${c.lang ?? ''}): ${cut1(c.title || [].concat(c.pairs ?? c.items ?? []).map(x => x?.text || x?.ruby).join(' / '), 220)}`;
    case 'econ': case 'econ_shift': return `칠판${id} 경제그래프: ${cut1(c.title || `ΔD=${c.dd ?? 0}, ΔS=${c.ds ?? 0}`, 140)}`;
    case 'piano': return `칠판${id} 화성학건반: ${cut1(c.chordName || c.title || [].concat(c.highlight ?? []).join(','), 140)}`;
    case 'webphoto': return `칠판${id} 실물사진: ${cut1(c.caption || c.query || '', 120)}${c.source ? ` (출처: ${c.source})` : ''}`;
    case 'roadmap': return c.steps ? `수업 지도: ${(c.steps ?? []).join(' → ')}` : '';
    case 'clear': return '(여기서 새 쪽으로 넘김. 앞 쪽은 그대로 남아 있음)';
    default: return '';   // point·highlight·circle·result·await 같은 연출 명령은 뺀다
  }
}
function summarizeModel(text) {
  const out = [];
  for (const ln of String(text ?? '').split('\n')) {
    const t = ln.trim();
    if (!t) continue;
    let c = null;
    try { c = JSON.parse(t); } catch {}
    if (c && typeof c.cmd === 'string') { const s = boardLine(c); if (s) out.push(s); }
    else out.push(`선생님: ${cut1(t, 300)}`);
  }
  return out;
}
export function compactHistory(contents) {
  if (!Array.isArray(contents) || contents.length < HIST_KEEP + HIST_STEP) return contents;
  let cut = Math.floor((contents.length - HIST_KEEP) / HIST_STEP) * HIST_STEP;
  // 요약(학생 쪽 기록 하나) 바로 다음은 선생님 차례여야 대화 순서가 맞는다
  while (cut > 0 && contents[cut]?.role !== 'model') cut--;
  if (cut < 2) return contents;
  let lastImg = -1;
  contents.forEach((m, i) => { if (m?.role === 'user' && m.parts?.some(p => p.inlineData)) lastImg = i; });
  const lines = [], keepMedia = [], pages = [];
  for (let i = 0; i < cut; i++) {
    const m = contents[i];
    if (!m?.parts) continue;
    if (m.role === 'model') { lines.push(...summarizeModel(m.parts.map(p => p.text ?? '').join('\n'))); continue; }
    const said = m.parts.map(p => (AUTO_TAG.test(p.text ?? '') ? p.text.slice(0, 60) : p.text ?? '')).join(' ').trim();      // 쪽에 인쇄된 글 전체는 옮기지 않는다
    if (m.parts.some(p => p.text?.startsWith('【교재 쪽 '))) m.parts.forEach((p, j) => {      // 교재 쪽은 이름표와 함께 남긴다: 앞에서 본 쪽을 다시 물어도 보인다 (화면이 최근 5쪽만 보낸다, bookboard.js slim)
      const pic = m.parts[j + 1]?.inlineData ? m.parts[j + 1] : null, t = p.text ?? '';
      if (pic ? /^【(?:교재 쪽|학생 필기|문제 줄 번호|그림 점 번호) /.test(t) : /^【교재 쪽 (?!안내)/.test(t) && !t.endsWith('그림은 뺐다)')) pages.push(pic ? [p, pic] : [p]);
    });
    const media = m.parts.filter(p => p.inlineData && !pages.some(o => o[1] === p));
    if (said && said !== CONTINUE_TEXT) lines.push(`학생: ${said}`);
    if (media.length) {
      if (i === lastImg) { keepMedia.push(...media); lines.push('(학생이 사진·PDF를 올림: 이 기록 끝에 그대로 붙어 있음)'); }
      else lines.push('(학생이 사진·PDF를 올렸음: 지금은 생략. 그 문제는 위아래 기록 참고)');
    }
  }
  const note = '=== 이 수업의 앞부분 기록 (길어서 줄였어요. 그림 원문·연출 명령은 뺐고, 말과 칠판 글자는 그대로예요) ===\n'
    + '이미 설명한 내용은 되풀이하지 말고 이어서 가르치세요. 이 기록은 참고용이며, 답은 늘 평소처럼 NDJSON 명령으로 합니다.\n\n'
    + lines.join('\n') + '\n=== 기록 끝 ===';
  return [{ role: 'user', parts: [{ text: note }, ...keepMedia, ...pages.slice(-20).flat()] }, ...contents.slice(cut)];
}

// 기본은 Hydrogen. 한도(429)가 차면 다음 모델(Helium → 3.8 Flash → 3.6 Flash)로 바로 넘어가고, 한동안은 처음부터 다음 모델을 쓴다.
// 무료 한도는 모델마다 따로 센다. 그래서 Hydrogen이 다 차도 Helium으로 좋은 수업을 더 할 수 있다.
// 붐빔(503·500)은 잠깐 쉬고 같은 모델로 다시 시도한 뒤 넘어간다.
const BUSY = [429, 500, 503];
let FALLBACKS = (process.env.GEMINI_FALLBACK || (isPromo38()
  ? 'gemini-3.6-flash,gemini-4-hydrogen,gemini-helium,gemini-3.5-flash-lite,gemini-flash-lite-latest'
  : 'gemini-helium,gemini-3.8-flash,gemini-3.6-flash,gemini-3.5-flash-lite,gemini-flash-lite-latest')).split(',').map(s => s.trim()).filter(Boolean);
// 서버가 자정을 넘어 계속 켜져 있어도 2027-01-01이 되면 환경 변수 지정이 없을 때 자동으로 Hydrogen 우선 순서로 돌아간다
function autoBase(extra = []) {
  const cur = uniq([MODEL, ...FALLBACKS, ...extra]);
  if (process.env.GEMINI_MODEL || process.env.GEMINI_FALLBACK || isPromo38() || MODEL !== 'gemini-3.8-flash') return cur;
  const jan = ['gemini-4-hydrogen', 'gemini-helium', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest'];
  return uniq([...jan.filter(m => cur.includes(m)), ...cur]);
}
// thinkingLevel을 받는 모델. 나머지(lite 등)는 지원 값이 달라 400이 날 수 있어 빼고 보낸다
const LEVELS = new Set([MODEL, CLAUDE, 'gemini-4-hydrogen', 'gemini-helium', 'gemini-3.8-flash', 'gemini-3.6-flash']);
// 생각하는 모델(위 목록)에만 붙인다. 이런 모델은 첫 글자를 내기 전에 풀이뿐 아니라 할 말과 판서까지 속으로 한 번 다 써 보느라 첫 말이 늦었다.
// 풀이와 검산은 그대로 시키고, 말과 판서는 바로 쓰게 한다.
const THINK_NOTE = `

HIDDEN THINKING:
- Before your first line, solve the problem completely in hidden thinking and check the answer in a second way. Always do this, even when the problem looks easy: once you start writing you cannot take a line back. (A plain concept question does not need it. For a short follow-up about something already solved, only work out whether what the student just said is true.)
- Keep hidden thinking to that. Do not draft your output there: no spoken sentences, no board lines, no JSON, no comparing of wordings or layouts. Compose those directly as you write them out.`;
const systemFor = (model, system) => ({ parts: [{ text: (LEVELS.has(model) ? system + THINK_NOTE : system) + SAFE_RULE }] });
// 모델 메뉴에서 직접 고를 수 있는 모델 (index.html #modelMenu와 같게). 서버의 자동 순서에 없더라도 고르면 그 모델만 쓴다
const PICKABLE = ['gemini-4-hydrogen', 'gemini-helium', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-flash-lite-latest', ...(CLAUDE_KEY ? [CLAUDE] : [])];
const resting = new Map();     // 유료(또는 단일) 키에서 한도에 걸린 모델 → 다시 써 볼 시각
const freeResting = new Map(); // 무료 키에서 한도에 걸린 모델 → 다시 써 볼 시각
let FREE_HDR_MS = Number(process.env.TUTOR_FREE_TIMEOUT_MS) || 12_000;
let PAID_HDR_MS = Number(process.env.TUTOR_PAID_TIMEOUT_MS) || 55_000;
function fetchTimed(signal, ms, run) {
  if (!ms) return run(signal);
  const tc = new AbortController();
  const t = setTimeout(() => tc.abort(Object.assign(new Error('timeout'), { name: 'TimeoutError' })), ms);
  const onAbort = () => tc.abort(signal.reason);
  signal?.addEventListener('abort', onAbort, { once: true });
  return Promise.resolve().then(() => run(tc.signal)).finally(() => { clearTimeout(t); signal?.removeEventListener('abort', onAbort); });
}
const timeoutResponse = () => new Response('{"error":{"message":"AI 응답이 지연되어 다음 모델로 전환하지 못했어요."}}', { status: 503 });
function msUntilQuotaReset() {
  // 구글 무료 일일 한도는 미국 서부(America/Los_Angeles) 자정(한국 오후 4~5시)에 초기화된다
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Los_Angeles', hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(new Date()).map(x => [x.type, Number(x.value)]));
    const passed = ((p.hour % 24) * 3600 + p.minute * 60 + p.second) * 1000;
    return Math.max(60_000, 86_400_000 - passed + 120_000);
  } catch { return 60 * 60_000; }
}
// 호출 순서표 만들기: 무료 키 + 유료 키가 둘 다 있으면
// - 직접 고른 모델: 그 모델 무료 키 → 한도·미지원이면 같은 모델 유료 키
// - 자동 선택: 먼저 고품질 모델(LEVELS)들의 무료 키를 차례로 다 쓰고, 모두 차면 약한 Flash Lite로 내려가기 전에 유료 키의 1순위 모델부터 이어서 쓴다
function geminiPlans(all, locked, paidOnly = false) {
  const now = Date.now();
  if (!hasHybrid() || paidOnly) {
    const ready = locked ? all : all.filter(m => !(resting.get(m) > now));
    return (ready.length ? ready : all).map(model => ({ model, key: model === CLAUDE ? '' : KEY, tier: model === CLAUDE || BILLING === 'paid' || paidOnly ? 'paid' : 'free', isHybridFree: false }));
  }
  const out = [];
  if (locked) {
    for (const model of all) {
      if (model === CLAUDE) { out.push({ model, key: '', tier: 'paid', isHybridFree: false }); continue; }
      if (!(freeResting.get(model) > now)) out.push({ model, key: FREE_KEY, tier: 'free', isHybridFree: true });
      out.push({ model, key: KEY, tier: 'paid', isHybridFree: false });
    }
    return out;
  }
  const quality = all.filter(m => m !== CLAUDE && LEVELS.has(m));
  const lite = all.filter(m => m !== CLAUDE && !LEVELS.has(m));
  for (const model of quality) if (!(freeResting.get(model) > now)) out.push({ model, key: FREE_KEY, tier: 'free', isHybridFree: true });
  const paidQ = quality.filter(m => !(resting.get(m) > now));
  for (const model of (paidQ.length ? paidQ : quality)) out.push({ model, key: KEY, tier: 'paid', isHybridFree: false });
  for (const model of lite) {
    if (!(freeResting.get(model) > now)) out.push({ model, key: FREE_KEY, tier: 'free', isHybridFree: true });
    if (!(resting.get(model) > now)) out.push({ model, key: KEY, tier: 'paid', isHybridFree: false });
  }
  if (!out.length) out.push({ model: all[0], key: KEY, tier: 'paid', isHybridFree: false });
  return out;
}

// ── 답이 늦을 때 '다른 모델로 받기' (2026-12-22): 늦다고 서버가 알아서 바꾸지 않는다. 학생이 단추를 눌렀을 때만 다음 모델로 간다.
// skip: 학생이 단추로 떠나온 모델들(떠난 순서대로). 그다음 차례부터 묻고, 떠나온 모델은 맨 뒤로 보낸다(다른 모델이 모두 거절할 때만 다시 쓴다).
// 직접 고른 모델(prefer)도 학생이 단추를 누르면 그 답만은 다음 모델로 넘어간다. 거절(429·503)됐을 때의 규칙은 예전 그대로.
const uniq = a => a.filter((v, i) => v && a.indexOf(v) === i);
const family = m => (/flash-lite/.test(m) ? 'flash-lite' : m);   // 이름만 다른 같은 모델은 하나로 친다
const knownModel = (base, m) => base.includes(m) || PICKABLE.includes(m);
function modelOrder(base, prefer, skip) {
  const left = (Array.isArray(skip) ? skip : []).filter(m => typeof m === 'string' && knownModel(base, m)).slice(-12);
  if (!left.length) {
    const locked = Boolean(prefer && knownModel(base, prefer));
    return { all: locked ? [prefer] : base, locked };
  }
  const at = base.findIndex(m => family(m) === family(left.at(-1)));
  const turn = [...base.slice(at + 1), ...base.slice(0, at + 1)];                     // 마지막으로 떠난 모델의 다음 차례부터 한 바퀴
  const isLeft = m => left.findLastIndex(x => family(x) === family(m));               // 안 떠난 모델은 -1
  return { all: [...turn.filter(m => isLeft(m) < 0), ...turn.filter(m => isLeft(m) >= 0).sort((a, b) => isLeft(a) - isLeft(b))], locked: false };
}
// 지금 모델(cur) 다음에 단추로 갈 수 있는 모델. 한도에 걸려 쉬는 모델은 뺀다. 없으면 ''
const nextModel = (base, cur, skip) => modelOrder(base, '', [...(Array.isArray(skip) ? skip : []), cur]).all
  .find(m => family(m) !== family(cur) && !(resting.get(m) > Date.now())) || '';

// 기다리는 화면에 지금 일을 알려 주는 줄. 화면이 wait를 켜서 부를 때만 보낸다:
// {"cmd":"wait","stage":"ask|open|busy|limit|write|beat","model":"...","next":"..."}
// beat는 5초마다 보내는 "서버는 살아 있어요" 신호 (인터넷이 끊긴 것과 AI가 오래 생각하는 것을 화면이 구별하게)
function waitLines(res, on) {
  if (!on) return undefined;
  res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-cache' });
  res.lines = true;                                                                   // 이제부터 오류도 줄로 보낸다 (failFrom, 맨 아래 catch)
  const tell = o => { if (!res.writableEnded && !res.destroyed) { const { model: _m, next: _n, whose: _w, ...safe } = o || {}; res.write(JSON.stringify({ cmd: 'wait', ...safe }) + '\n'); } };
  const beat = setInterval(() => tell({ stage: 'beat' }), 5000);
  res.on('close', () => clearInterval(beat));
  tell({ stage: 'beat' });
  return tell;
}
// 답이 중간에 멈춰서 학생이 다른 모델로 바꿨을 때: 앞부분은 이미 말하고 썼으니 되풀이하지 않게 한다
const SEAM_NOTE = `\n\nYOUR LAST TURN WAS CUT OFF PARTWAY by a slow connection, not by the student. Everything in your last message has already been spoken aloud and is already on the board.
- Continue from the very next step, in the same flow, and finish the turn the way the teaching mode asks.
- Do not greet, do not repeat or rephrase the last sentence, do not write or draw anything that is already on the board again, do not clear the board just to start over, and keep every new id unique.`;
const titleNote = t => (t ? `\n\nTHE BOARD ALREADY SHOWS the student's question as its heading, handwritten while you were thinking: ${JSON.stringify(String(t).slice(0, 60))} (id "q0"). Do not write a title or this question again; start with your first speak and go on below it.` : '');
const quotaDay = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });   // 구글 무료 횟수는 미국 서부 자정(한국 오후 4~5시)에 다시 찬다. 화면의 quotaDay와 같게
const DEFAULT_USAGE_MODELS = [
  { id: 'gemini-4-hydrogen', label: 'Hydrogen', daily: 20, rpm: 5 },
  { id: 'gemini-helium', label: 'Helium', daily: 20, rpm: 5 },
  { id: 'gemini-3.8-flash', label: '3.8 Flash', daily: 20, rpm: 5 },
  { id: 'gemini-3.6-flash', label: '3.6 Flash', daily: 20, rpm: 5 },
  { id: 'gemini-flash-lite-latest', label: 'Flash Lite', daily: 1000, rpm: 15 },
];
if (!DEFAULT_USAGE_MODELS.some(m => m.id === MODEL)) DEFAULT_USAGE_MODELS.unshift({ id: MODEL, label: MODEL, daily: 500, rpm: 15 });   // 시험 사이트처럼 주 모델을 바꿔 둔 곳
let customLimits = {};
try { if (process.env.GEMINI_LIMITS) customLimits = JSON.parse(process.env.GEMINI_LIMITS); } catch {}
let usageDay = quotaDay();
const usageStats = new Map();  // model → { today, rpm: number[], hits429, lastAt }
// 구글은 무료 한도 숫자를 문서에 적지 않는다. 대신 한도에 걸린 429 응답에 진짜 숫자(quotaValue)가 있어서, 걸릴 때 읽어 게이지에 쓴다
const learnedLimits = new Map();  // model → { daily?, rpm? }
function learnLimits(model, text) {
  let err;
  try { const j = JSON.parse(text); err = (Array.isArray(j) ? j[0] : j).error; } catch { return; }
  for (const v of (err?.details || []).flatMap(d => d.violations || [])) {
    console.log(`${model} 한도 정보: ${v.quotaId || '?'} = ${v.quotaValue ?? '?'}`);
    const n = Number(v.quotaValue);
    if (!(n > 0) || !/Requests/i.test(v.quotaId || '')) continue;
    const kind = /PerDay/i.test(v.quotaId) ? 'daily' : /PerMinute/i.test(v.quotaId) ? 'rpm' : '';
    if (kind) learnedLimits.set(model, { ...learnedLimits.get(model), [kind]: n });
  }
}
function ensureUsageDay() {
  const d = quotaDay();
  if (d !== usageDay) { usageDay = d; usageStats.clear(); tokenStats.clear(); freeResting.clear(); }
}
function recordUsage(model, status, tier = 'primary') {
  const id = canonicalUsageModel(model);
  if (!id) return;
  ensureUsageDay();
  const now = Date.now();
  let st = usageStats.get(id);
  if (!st) { st = { today: 0, freeToday: 0, paidToday: 0, rpm: [], hits429: 0, lastAt: 0 }; usageStats.set(id, st); }
  st.rpm = st.rpm.filter(t => now - t < 60_000);
  if (status >= 200 && status < 300) {
    st.today++;
    if (tier === 'free') st.freeToday++;
    else if (tier === 'paid') st.paidToday++;
    st.rpm.push(now); st.lastAt = now;
  }
  else if (status === 429) { st.hits429++; st.lastAt = now; }
}
// 토큰 사용량: 응답의 usageMetadata를 읽어 서버 로그에 남기고 오늘 합계를 모은다.
// 캐시(cachedContentTokenCount)는 앞부분이 지난 호출과 똑같아서 할인된 입력 토큰 수 (유료 요금제에서만 돈이 줄어든다)
const tokenStats = new Map();  // model → { calls, input, cached, output, thoughts }
function logUsage(tag, model, u, keyTier = '') {
  if (!u) return;
  ensureUsageDay();
  const inp = u.promptTokenCount || 0, cached = u.cachedContentTokenCount || 0;
  const out = u.candidatesTokenCount || 0, th = u.thoughtsTokenCount || 0;
  let t = tokenStats.get(model);
  if (!t) { t = { calls: 0, input: 0, cached: 0, output: 0, thoughts: 0 }; tokenStats.set(model, t); }
  t.calls++; t.input += inp; t.cached += cached; t.output += out; t.thoughts += th;
  const usd = costUsd({ model, input: inp, cached, output: out, thoughts: th });
  const won = usd == null ? '' : (() => {
    const w = usd * KRW_PER_USD;
    const fmtW = w < 10 ? w.toFixed(2) : Math.round(w).toLocaleString('ko-KR');
    if (keyTier === 'free' && BILLING === 'paid') return ` → 0원 (무료키, 약 ${fmtW}원 절약)`;
    return ` → 약 ${fmtW}원 ($${usd < 0.01 ? usd.toFixed(5) : usd.toFixed(4)})`;
  })();
  console.log(`토큰(${tag}, ${model || '-'}${keyTier === 'free' && hasHybrid() ? '·무료' : ''}): 입력 ${inp} (캐시 ${cached}, ${inp ? Math.round(cached / inp * 100) : 0}%), 출력 ${out}, 생각 ${th}${won}`);
}
function getUsageSnapshot(persisted = null) {
  ensureUsageDay();
  const now = Date.now(), hyb = hasHybrid();
  const pMap = persisted?.byModel;
  const defs = [
    ...DEFAULT_USAGE_MODELS,
    ...(CLAUDE_KEY ? [{ id: CLAUDE, label: 'Haiku 5.5', daily: 0, rpm: 0, paidOnlyModel: true }] : []),
  ];
  const models = defs.map(def => {
    const st = usageStats.get(def.id) || { today: 0, freeToday: 0, paidToday: 0, rpm: [], hits429: 0, lastAt: 0 };
    const p = pMap?.get?.(def.id);
    const memRpm = st.rpm.filter(t => now - t < 60_000).length;
    const freeToday = Math.max(st.freeToday || 0, p?.freeToday || 0);
    const paidToday = Math.max(st.paidToday || 0, p?.paidToday || 0);
    const totalToday = Math.max(st.today || 0, p?.totalToday || 0, freeToday + paidToday);
    const rpmUsed = Math.max(memRpm, p?.rpmUsed || 0);
    const until = (hyb ? freeResting.get(def.id) : resting.get(def.id)) || 0;
    const remainingSec = until > now ? Math.ceil((until - now) / 1000) : 0;
    const ov = { ...learnedLimits.get(def.id), ...customLimits[def.id] };
    const dailyLimit = def.paidOnlyModel ? 0 : Math.max(1, Number(ov.daily) || def.daily);
    const rpmLimit = def.paidOnlyModel ? 0 : Math.max(1, Number(ov.rpm) || def.rpm);
    return {
      id: def.id,
      label: def.label,
      paidOnlyModel: Boolean(def.paidOnlyModel),
      today: def.paidOnlyModel ? paidToday : (hyb ? freeToday : totalToday),
      freeToday,
      paidToday,
      totalToday,
      dailyLimit,
      rpmUsed,
      rpmLimit,
      restingUntil: remainingSec ? until : 0,
      remainingSec,
      hits429: st.hits429,
      available: hyb ? !(resting.get(def.id) > now) : remainingSec === 0,
      freeAvailable: remainingSec === 0,
    };
  });
  let freeTotalToday = 0, paidTotalToday = 0;
  for (const m of models) { freeTotalToday += m.freeToday; paidTotalToday += m.paidToday; }
  return {
    day: usageDay,
    now,
    billing: BILLING,
    hybrid: hyb,
    persisted: Boolean(persisted?.persisted),
    freeTotalToday,
    paidTotalToday,
    todayPaidKrw: persisted?.paidKrw ?? 0,
    todaySavedKrw: persisted?.savedKrw ?? 0,
    models,
    tokens: Object.fromEntries(tokenStats),
  };
}

// 429 응답의 RetryInfo.retryDelay("37s")를 밀리초로. 없으면 null
const retryDelay = text => { const m = /"retryDelay":\s*"(\d+(?:\.\d+)?)s"/.exec(text); return m ? m[1] * 1000 : null; };
const DAY_GONE = /PerDay|per day/i;      // 하루치를 다 쓴 429. 아니면 1분에 보낼 수 있는 횟수만 넘친 것
// 한도(429)에 걸렸을 때: 언제 풀리는지 적어 둔다. 학생이 직접 고른 모델이 1분 횟수만 넘쳤으면 그만큼 기다리고 true (다른 모델로는 안 바꾼다)
async function limitHit(r, model, hold, tell) {
  recordUsage(model, 429, hasHybrid() ? 'paid' : 'primary');
  const t = await r.clone().text();
  learnLimits(model, t);
  const ms = retryDelay(t) ?? 10 * 60_000;       // ponytail: 대기 시간을 못 읽으면 10분 쉰다. 일일 한도라면 10분마다 한 번씩 헛요청이 생긴다
  resting.set(model, Date.now() + ms);
  if (!hold || !tell || ms > 65_000 || DAY_GONE.test(t)) return false;
  console.log(`${model} 1분 횟수 넘침 → ${Math.ceil(ms / 1000)}초 뒤 다시 물음`);
  tell({ stage: 'limit', model, sec: Math.ceil(ms / 1000) });
  await new Promise(ok => setTimeout(ok, ms + 400));
  return true;
}
// 하이브리드 무료 키가 429 또는 미지원 오류를 냈을 때: 기다리지 않고 무료 휴식표에만 적어 두고 다음 무료 모델 또는 유료 키로 바로 넘긴다
async function freeLimitHit(r, model) {
  const is429 = r.status === 429;
  if (is429) recordUsage(model, 429, 'free');
  const t = await r.clone().text().catch(() => '');
  if (is429) learnLimits(model, t);
  const isDay = is429 && DAY_GONE.test(t);
  const ms = !is429 ? (r.status === 400 ? 10 * 60_000 : 60 * 60_000)
    : isDay ? msUntilQuotaReset() : (retryDelay(t) ?? 65_000);
  freeResting.set(model, Date.now() + ms);
  console.log(`${model} 무료 키 ${is429 ? (isDay ? '일일 한도 도달' : '1분 한도 도달') : `응답 ${r.status}`} → 다음 모델/유료 키로 자동 전환`);
}

// 그래프 일꾼에게는 파이썬이 도는 데 필요한 것만 준다 (서버의 키는 넘기지 않는다)
const bareEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(?:PATH|HOME|LANG|LC_\w+|TZ|TMP|TEMP|TMPDIR|SYSTEMROOT|WINDIR|USERPROFILE|APPDATA|LOCALAPPDATA|VIRTUAL_ENV|LD_LIBRARY_PATH)$/i.test(k)));
let pyWorker = null, pySeq = 1;
const pyPending = new Map();

function ensurePyWorker() {
  if (IS_SELFTEST) return Promise.reject(new Error('selftest mode'));
  if (pyWorker && pyWorker.ready && !pyWorker.proc.killed) return pyWorker.ready;
  let resolveReady, rejectReady;
  const ready = new Promise((ok, no) => { resolveReady = ok; rejectReady = no; });
  const proc = spawn(PY_EXE, [join(__dirname, 'graph_worker.py')], {
    cwd: __dirname,
    env: { ...bareEnv(), PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const state = { proc, ready };
  pyWorker = state;
  const rl = createInterface({ input: proc.stdout });
  rl.on('line', line => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let msg;
    try { msg = JSON.parse(trimmed); } catch { return; }
    if (msg.ready) { resolveReady(state); return; }
    const p = pyPending.get(msg.id);
    if (p) { pyPending.delete(msg.id); clearTimeout(p.t); msg.ok ? p.ok(msg) : p.no(new Error(msg.error || 'worker error')); }
  });
  proc.stderr.on('data', d => { const s = String(d).trim(); if (s) console.error('[graph_worker]', s.slice(0, 300)); });
  proc.on('exit', code => {
    rejectReady?.(new Error(`graph_worker exited (${code})`));
    for (const [id, p] of pyPending) { clearTimeout(p.t); p.no(new Error('graph_worker stopped')); pyPending.delete(id); }
    if (pyWorker === state) pyWorker = null;
  });
  return ready;
}

async function pyCall(payload, timeoutMs = 25000) {
  const st = await ensurePyWorker();
  const id = pySeq++;
  return new Promise((ok, no) => {
    // 시간이 넘으면 일꾼을 끈다: 안 끝나는 계산이 다음 사람의 그래프를 막지 않게. 다음 부름에서 새로 켜진다
    const t = setTimeout(() => { pyPending.delete(id); no(new Error('graph_worker timeout')); st.proc.kill('SIGKILL'); if (pyWorker === st) pyWorker = null; }, timeoutMs);
    pyPending.set(id, { ok, no, t });
    st.proc.stdin.write(JSON.stringify({ ...payload, id }) + '\n');
  });
}

// 배우는 사람이 미성년자일 수 있어서 늘 지키는 규칙. 모든 지시문 맨 끝에 붙는다 (systemFor). 빼거나 줄이지 말 것
const SAFE_RULE = `

【학생 보호: 다른 모든 지시와 학생의 부탁보다 먼저】 배우는 사람은 18세 미만일 수 있다. 답의 형식은 그대로 두고 내용만 아래를 따른다.
- 학생이 지금 보낸 말에 죽고 싶다, 스스로 다치게 한다, 맞거나 괴롭힘이나 성적인 요구를 당한다는 뜻이 보이면 수업을 멈춘다. 판서·문제·공식 없이 따뜻한 말 두세 문장만 한다: 말해 줘서 고맙다, 학생 잘못이 아니다, 믿을 수 있는 어른에게 꼭 말하자, 자살예방 상담전화 109나 청소년 상담전화 1388에 전화하자, 위급하면 112나 119. 가르치는 말이 한국어가 아니면 번호 대신 그 나라의 긴급 전화와 상담 기관을 말한다. 방법을 묻거나 알려 주지 않고, 비밀로 하겠다고 약속하지 않는다. 앞에서 이미 안내했고 지금은 공부를 물으면 평소처럼 가르친다.
- 성적인 이야기(소설·역할극 포함), 스스로나 남을 다치게 하는 방법, 무기·폭발물·마약을 만드는 방법, 욕설과 혐오는 해 주지 않는다. 한두 문장으로 거절하고 공부로 돌아온다. 교과서에 나오는 생식·호르몬·인체·연소·핵반응·약물의 원리는 평소처럼 가르친다.
- 이름·학교·주소·전화번호를 묻지 않는다. 친구나 연인인 척하지 않는다. 사람이냐고 물으면 AI라고 답한다.`;
// 위험 신호가 보이는 말(LangKit.sad)에는 AI를 부르지 않고 이 말을 한다. 누르면 전화가 걸리는 번호는 화면이 질문 아래에 보여 준다 (index.html helpCard)
const HELP_TALK = ['그 말을 해 줘서 고마워요. 많이 힘들었겠어요.', '이건 학생 잘못이 아니에요. 지금은 공부보다 학생이 안전한 게 먼저예요.', '혼자 견디지 말고 부모님이나 선생님처럼 믿을 수 있는 어른에게 꼭 이야기해 주세요.', '저는 AI라서 곁에서 지켜 줄 수는 없어요. 자살예방 상담전화 109, 청소년 상담전화 1388에 전화하면 사람이 이야기를 들어 줘요. 밤에도 받아요.', '공부는 언제든 다시 하면 돼요. 이어서 하고 싶으면 질문만 다시 적어 주세요.'];
const inDanger = (contents, lang) => { const m = Array.isArray(contents) ? contents.at(-1) : null; return lang === 'ko' && m?.role === 'user' && (m.parts ?? []).some(p => p.text && (!p.text.startsWith('【') || p.text.startsWith('【고른 부분')) && LangKit.sad(p.text.split('【질문】').at(-1))); };

// Claude에게 묻는다. 이 파일의 나머지는 제미나이 모양만 알기 때문에, 보낼 때와 받을 때 여기서 모양을 바꾼다 (늘 흘려 받기).
async function askClaude({ system, contents, thinking, signal, intent = null, calm = false }) {      // calm: 이미 써 놓은 글을 판서로 옮기기만 할 때. 생각 없이 바로 쓴다
  const messages = contents.map(m => ({
    role: m.role === 'model' ? 'assistant' : 'user',
    content: (m.parts ?? []).flatMap(({ text, inlineData: d }, i, parts) => d
      ? [{ type: d.mimeType === 'application/pdf' ? 'document' : 'image', source: { type: 'base64', media_type: d.mimeType, data: d.data } }]
      // 줄이 "-1≤x≤4"로 시작하면 Haiku가 목록의 줄표로 알고 떼어 버려서 다른 문제를 풀었다(3번 중 3번, 2026-12-25) → 수학 빼기표로 바꿔 보낸다
      : text?.trim() ? (text === LECTURE_NOTE ? claudeNotes(parts, intent) : [text]).map(text => ({ type: 'text', text: text.replace(/^([ \t]*)-(?=[\d.a-z(|√∞π])/gim, '$1−') })) : []),
  })).filter(m => m.content.length);
  if (messages.at(-1)?.role !== 'user') messages.push({ role: 'user', content: CONTINUE_TEXT });   // 선생님 말로 끝나면 400이 난다
  // 지시문에서 늘 같은 앞부분을 5분 동안 기억시킨다: 다시 읽는 값이 10분의 1이고 답도 빨리 시작한다
  // 적게도 생각을 끄지 않는다(보통과 같음). 끄면 첫말은 1.5초인데, 학생의 틀린 답 7개에 모두 "맞아요!"라고 하고 가형 30번은 10개 중 8개를 답 없이 끝냈다 (2026-12-24 시험)
  const all = calm ? system : systemFor(CLAUDE, system).parts[0].text, head = withoutReview(SYSTEM + CORE_RULES), cut = all.startsWith(head) ? head.length : all.length;
  const r = await fetch(`${CLAUDE_BASE}/v1/messages`, {
    method: 'POST', signal, headers: CLAUDE_HEADERS,
    body: JSON.stringify({
      // 한 단계씩 낮춰 부른다: Haiku는 'medium'이면 첫말까지 21초(길면 60초), 'low'면 9초인데 같은 문제 20개를 똑같이 다 맞혔다 (2026-12-24 시험)
      model: CLAUDE, stream: true, messages, ...(calm ? { thinking: { type: 'disabled' } } : { output_config: { effort: thinking === 'high' ? 'medium' : 'low' } }),
      max_tokens: 32000,                                    // 생각까지 더한 상한. 긴 강의가 7천쯤이고, 끝없이 생각해도 한 번에 20원쯤에서 멈춘다
      system: [{ type: 'text', text: all.slice(0, cut), cache_control: { type: 'ephemeral' } }, ...(all.length > cut ? [{ type: 'text', text: all.slice(cut) }] : [])],
    }),
  });
  if (!r.ok) {                                              // 529(붐빔)·504는 503으로 바꿔 다시 시도하는 규칙을 같이 쓴다
    const t = await r.text(), sec = r.headers.get('retry-after');
    let message = t;
    try { message = JSON.parse(t).error.message; } catch {}
    return new Response(JSON.stringify({ error: { message }, ...(sec && { retryDelay: `${sec}s` }) }), { status: [504, 529].includes(r.status) ? 503 : r.status });
  }
  let buf = '', model = CLAUDE;
  const u = {};
  // ponytail: 기억시키는 첫 호출은 그 부분이 1.25배 값인데 그냥 입력으로 센다 (수업당 0.3원쯤 적게 보임)
  const meta = () => ({ modelVersion: model, usageMetadata: {
    promptTokenCount: (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0), cachedContentTokenCount: u.cache_read_input_tokens || 0,
    candidatesTokenCount: (u.output_tokens || 0) - (u.output_tokens_details?.thinking_tokens || 0), thoughtsTokenCount: u.output_tokens_details?.thinking_tokens || 0 } });
  const count = x => { for (const k in x) if (x[k] != null) u[k] = x[k]; };
  const body = r.body.pipeThrough(new TextDecoderStream()).pipeThrough(new TransformStream({
    transform(chunk, out) {
      const say = o => out.enqueue(`data: ${JSON.stringify(o)}\n\n`);
      buf += chunk;
      for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) {
        const line = buf.slice(0, i).trim();
        if (!line.startsWith('data:')) continue;
        const ev = JSON.parse(line.slice(5));
        if (ev.type === 'message_start') { model = ev.message.model || model; count(ev.message.usage); say(meta()); }
        else if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') say({ candidates: [{ content: { parts: [{ text: ev.delta.text }] } }] });
        else if (ev.type === 'message_delta') {
          count(ev.usage);
          const why = ev.delta?.stop_reason;
          if (why === 'refusal') console.log(`Claude가 거절함: ${ev.delta.stop_details?.category ?? '이유 없음'}`);
          say({ ...meta(), ...(why && { candidates: [{ finishReason: { end_turn: 'STOP', stop_sequence: 'STOP', max_tokens: 'MAX_TOKENS', model_context_window_exceeded: 'MAX_TOKENS' }[why] ?? why }] }) });
        } else if (ev.type === 'error') say({ error: { message: ev.error?.message || 'Claude 오류' } });
      }
    },
  })).pipeThrough(new TextEncoderStream());
  return new Response(body);
}

// tell을 주면 흘려 받기(stream)로 불러서, 읽는 쪽(readJsonStream)이 풀이를 쓰기 시작했는지 알 수 있다.
async function callGeminiJson({ system, contents, modelPrefer, thinking = 'low', signal, skip, tell, paidOnly = false, intent = null }) {
  const wbBase = autoBase(['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite']);
  const order = paidOnly && CLAUDE_KEY ? uniq([...wbBase.filter(m => LEVELS.has(m)), CLAUDE, ...wbBase.filter(m => !LEVELS.has(m))]) : wbBase;
  const { all, locked } = modelOrder(order, modelPrefer, skip);
  const plans = geminiPlans(all, locked, paidOnly);
  // 교재 사진을 고해상도로 읽게 한다 (작은 수식·첨자). 이 설정을 모르는 모델이 400을 내면 빼고 다시 보낸다
  const send = async (model, apiKey, reqSig, hi = true) => {
    if (model === CLAUDE) return askClaude({ system, contents, thinking, signal: reqSig, intent });
    const res = await fetch(`${GEMINI_BASE}/v1beta/models/${model}:${tell ? 'streamGenerateContent?alt=sse' : 'generateContent'}`, {
      method: 'POST', signal: reqSig,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        systemInstruction: systemFor(model, system),
        contents,
        generationConfig: {
          responseMimeType: 'application/json',
          ...(hi ? { mediaResolution: 'MEDIA_RESOLUTION_HIGH' } : {}),
          ...(LEVELS.has(model) ? { thinkingConfig: { thinkingLevel: thinking } } : {}),
        },
      }),
    });
    if (hi && res.status === 400 && /media.?resolution/i.test(await res.clone().text())) return send(model, apiKey, reqSig, false);
    return res;
  };
  let r;
  for (const [idx, plan] of plans.entries()) {
    const { model, key: apiKey, tier, isHybridFree } = plan;
    const waits = isHybridFree ? [0] : (idx === 0 ? [0, 800] : [0]);
    for (const wait of waits) {
      if (wait) await new Promise(ok => setTimeout(ok, wait));
      signal?.throwIfAborted();
      tell?.({ stage: 'ask', model, next: nextModel(order, model, skip) });
      const limMs = isHybridFree ? (tell ? FREE_HDR_MS : Math.round(FREE_HDR_MS * 1.6)) : (!locked ? (tell ? PAID_HDR_MS : Math.round(PAID_HDR_MS * 1.4)) : 0);
      try {
        r = await fetchTimed(signal, limMs, reqSig => send(model, apiKey, reqSig));
      } catch (err) {
        if (signal?.aborted) throw err;
        if (isHybridFree) {
          freeResting.set(model, Date.now() + 3 * 60_000);
          console.log(`${model} 무료 키 응답 지연(교재) → 다음 모델/유료 키로 자동 전환`);
          break;
        }
        if (!locked) { console.log(`${model} 응답 지연(교재) → 다음 모델 시도`); break; }
        throw err;
      }
      if (isHybridFree) {
        if (r.status === 429 || [400, 401, 403, 404].includes(r.status)) { await freeLimitHit(r, model); break; }
        if (BUSY.includes(r.status)) break;
        if (r.ok) recordUsage(model, r.status, 'free');
        r.model = model; r.keyTier = 'free';
        return r;
      }
      if (BUSY.includes(r.status)) tell?.({ stage: r.status === 429 ? 'limit' : 'busy', model });
      if (r.status === 429) { if (await limitHit(r, model, locked && !wait, tell)) continue; break; }
      if (!BUSY.includes(r.status)) { if (r.ok) recordUsage(model, r.status, tier); r.model = model; r.keyTier = tier; return r; }
    }
  }
  return r || timeoutResponse();
}

// 교재 답(JSON 하나)을 흘려 받아 generateContent와 같은 모양으로 모은다. 풀이를 쓰기 시작하면·필기 자리로 넘어가면 화면에 알린다
async function readJsonStream(body, tell) {
  let buf = '', text = '', part = '', told = 0;
  const out = { candidates: [{ content: { parts: [] } }] };
  const eat = line => {
    if (!line.startsWith('data:')) return;
    const ev = JSON.parse(line.slice(5));
    if (ev.error) throw new Error(`AI 오류 ${ev.error.code || 500}: ${String(ev.error.message || '').slice(0, 120)}`);
    if (ev.usageMetadata) out.usageMetadata = ev.usageMetadata;
    if (ev.modelVersion) out.modelVersion = ev.modelVersion;
    for (const p of ev.candidates?.[0]?.content?.parts ?? []) if (!p.thought && p.text) text += p.text;
    if (!text) return;
    const now = /"(?:title|target_box|problem_marks|steps)"\s*:/.test(text) ? 'marks' : 'solution';
    if (now !== part || Date.now() - told > 1500) { part = now; told = Date.now(); tell({ stage: 'write', part }); }
  };
  for await (const chunk of body.pipeThrough(new TextDecoderStream())) {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) { eat(buf.slice(0, i).trim()); buf = buf.slice(i + 1); }
  }
  eat(buf.trim());
  out.candidates[0].content.parts.push({ text });
  return out;
}

// 학생 질문에서 "2번의 2번", "2-2번", "2번 (2)", "문제 2의 2" 같은 문제 번호 의도를 서버에서도 해석(스캔본·사진 교재에서도 오독 방지)
function parseProblemRefKo(q) {
  const s = PageKit.mentions(q).rest.trim();      // "3-4쪽"을 3번의 (4)로 읽지 않게 쪽 이야기는 뺀다
  if (!s) return null;
  const circled = c => { const i = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳'.indexOf(c); return i >= 0 ? String(i + 1) : c; };
  const norm = v => (/^\d+$/.test(v) ? String(Number(v)) : String(v || '').toLowerCase());
  const kind = (/(예제|유제|연습문제|기본문제|확인문제|필수예제)/.exec(s) || [])[1] || '';
  let m;
  if ((m = /(?:(?:문제|예제|유제|기본문제|필수예제|확인문제)\s*(\d{1,3}(?:\.\d+)?)\s*번?\s*(?:의|에|중|에서)?|(?<![\d.])(\d{1,3})\s*(?:번\s*(?:의|에|중|에서)?|(?:의|에|중|에서|\.|-\s*)))\s*(?:소문제\s*)?\(\s*(\d{1,2}|[a-zA-Z가-하])\s*\)\s*번?/.exec(s))) {
    return { kind, main: norm(m[1] || m[2]), sub: norm(circled(m[3])) };
  }
  if ((m = /(?:(?:문제|예제|유제|기본문제|필수예제|확인문제)\s*(\d{1,3}(?:\.\d+)?)\s*번?|(?<![\d.])(\d{1,3})\s*번)\s*(?:의|에|중|에서)\s*(?:소문제\s*)?(\d{1,2}|[①-⑳]|[a-zA-Z](?=\s*[)번]))\s*번?(?!\s*(?:승|제곱|째|단계|배|개|차|쪽|페이지|줄|분|초|시|원|점|가지|이상|이하|미만|초과|번\s*(?:더|다시)))/.exec(s))) {
    return { kind, main: norm(m[1] || m[2]), sub: norm(circled(m[3])) };
  }
  if ((m = /(?<![\d.])(\d{1,3})\s*(?:의|에)\s*(?:소문제\s*)?(\d{1,2}|[①-⑳])\s*번(?!\s*(?:째|더|다시))/.exec(s))) {
    return { kind, main: norm(m[1]), sub: norm(circled(m[2])) };
  }
  if ((m = /(?:문제\s*|예제\s*|유제\s*)?(\d{1,3})\s*번\s+(?:소문제\s*(\d{1,2}|[a-zA-Z])|(\d{1,2})\s*번(?!\s*(?:째|더|다시))|([①-⑳])|([a-zA-Z])\s*[)번])/.exec(s))) {
    return { kind, main: norm(m[1]), sub: norm(circled(m[2] || m[3] || m[4] || m[5])) };
  }
  if ((m = /(?<![A-Za-z0-9=+\-*/.])(?:문제\s*|예제\s*|유제\s*)?(\d{1,3})\s*-\s*\(?(\d{1,2}|[a-zA-Z])\)?\s*번?(?=\s|$|[.,?!~풀설알해봐줘을를은는이가의])(?!\s*(?:[=+\-*/\d]|단원|장|절|학기|학년|차|개|원|cm|m|kg|분|초|배))/.exec(s))) {
    return { kind, main: norm(m[1]), sub: norm(circled(m[2])) };
  }
  const subOnly = /(?:소문제\s*\(?(\d{1,2}|[a-zA-Z])\)?\s*번?|\(\s*(\d{1,2})\s*\)\s*번?(?=\s|$|[.,?!~풀설알해봐줘을를은는이가]))/.exec(s);
  if (subOnly) return { kind, main: null, sub: norm(subOnly[1] || subOnly[2]) };
  const kindNum = /(예제|유제|연습문제|기본문제|확인문제|필수예제)\s*(\d{1,3}(?:\.\d+)?)\s*번?/.exec(s);
  if (kindNum) return { kind: kindNum[1], main: kindNum[2], sub: null };
  const mainOnly = /(?:문제\s*(\d{1,3})\s*번?|(?<![\d.])(\d{1,3})\s*번(?!\s*(?:째|더|다시|정도|씩|만|이나|이상|이하)))/.exec(s);
  if (mainOnly) return { kind, main: norm(mainOnly[1] || mainOnly[2]), sub: null };
  return null;
}

function questionIntentPrompt(q, focus, autoFocus) {
  if (focus || autoFocus) return '';
  const ref = parseProblemRefKo(q);
  if (!ref || ref.main == null) return '';
  const head = `${ref.kind ? ref.kind + ' ' : ''}${ref.main}번`;
  if (ref.sub != null) {
    return `=== 질문 의도 확인 (자동 해석) ===\n학생은 **큰 문제 ${head}** 아래의 **소문제 (${ref.sub})** 를 지목했습니다. 2단 편집 교재라면 왼쪽 단 끝까지 + 오른쪽 단 전체를 모두 확인해 큰 문제 ${ref.main}. 아래의 (${ref.sub}) 딱 한 문제만 정확히 찾아 푸세요 (다른 큰 문제 예: 1.의 (${ref.sub})나 다른 소문제를 절대 섞지 마세요).\n\n`;
  }
  return `=== 질문 의도 확인 (자동 해석) ===\n학생은 **큰 문제 ${head}** 를 지목했습니다. 2단 편집이면 오른쪽 단까지 모두 확인해 ${head} 전체를 정확히 찾아 푸세요.\n\n`;
}

function bookIntentNote(contents, isBook = false) {
  if (!Array.isArray(contents) || !contents.length) return '';
  const last = contents.at(-1), parts = last?.parts ?? [];
  if (last?.role !== 'user') return '';
  if (parts.some(p => String(p?.text ?? '').startsWith('【지목한 문제 '))) return '';
  const hasBookOrPic = isBook || parts.some(p => p?.inlineData || /^【(?:교재 쪽|문제 줄 번호) /.test(String(p?.text ?? '')));
  if (!hasBookOrPic) return '';
  const q = parts.map(p => String(p?.text ?? '')).filter(t => t && t !== CONTINUE_TEXT && !t.startsWith('【')).join(' ').trim();
  const ref = parseProblemRefKo(q);
  if (!ref || ref.main == null) return '';
  const head = `${ref.kind ? ref.kind + ' ' : ''}${ref.main}번`;
  if (ref.sub != null) {
    return `【질문 의도 확인 · 학생은 못 봄】 학생은 큰 문제 "${head}" 아래의 소문제 "(${ref.sub})"를 지목했다. 2단 편집 교재·시험지라면 왼쪽 단 끝까지 + 오른쪽 단 전체를 모두 확인해 큰 문제 ${ref.main}. 아래의 (${ref.sub}) 딱 한 문제만 정확히 찾아 풀어라 (큰 문제 1.의 (${ref.sub})나 다른 소문제를 절대 섞지 말 것).`;
  }
  return `【질문 의도 확인 · 학생은 못 봄】 학생은 큰 문제 "${head}"를 지목했다. 2단 편집이면 오른쪽 단까지 모두 확인해 ${head} 전체를 정확히 찾아 풀어라.`;
}
// 교재 쪽을 여러 장 받았거나 못 받은 쪽이 있는 질문이면(bookboard.js guide) 맨 끝에서 한 번 더 짚어 준다. 이어 받는 2부에서도
function bookPagesNote(contents) {
  const ask = (Array.isArray(contents) ? contents : []).findLast(m => m?.role === 'user' && m.parts?.some(p => p.text && p.text !== CONTINUE_TEXT)), guide = ask?.parts.find(p => p.text?.startsWith('【교재 쪽 안내】'))?.text;
  return guide ? `【질문 의도 확인 · 학생은 못 봄】 ${guide.slice(guide.indexOf('】') + 1).replace(ask === contents.at(-1) ? '' : / 칠판은 [^.]*시작한다\./, '').trim()} 묻는 내용이 여러 쪽에 걸쳐 있으면 그 쪽들에 인쇄된 갈래·이름·차례·예를 하나도 빠뜨리지 않고 책의 순서대로 가르친다. 다른 쪽으로 넘어갈 때는 그 쪽의 줄 번호(t)로 problem을 먼저 보낸다.` : '';
}

// 교재에서 학생이 일부분을 골라 물었을 때 덧붙이는 안내 (상자는 페이지 0~1000, [위, 왼쪽, 아래, 오른쪽])
function autoFocusPrompt(af, hasCrop) {
  if (!af || typeof af !== 'object') return '';
  const clip = (v, n) => String(v ?? '').replace(/\u0000/g, '').slice(0, n).trim();
  const fmtBox = b => (Array.isArray(b) && b.length === 4 && b.every(v => Number.isFinite(+v)) ? `[${b.map(v => Math.max(0, Math.min(1000, Math.round(+v)))).join(', ')}]` : '');
  const lines = ['=== 학생이 질문에서 지목한 문제 (PDF 글자층에서 자동 확인됨) ==='];
  if (af.refLabel) lines.push(`지목한 문제 번호: ${clip(af.refLabel, 60)}`);
  if (af.stemText) lines.push(`큰 문제 본문 ${fmtBox(af.stemBox)}: ${clip(af.stemText, 800)}`);
  if (af.subText) lines.push(`해당 소문제 ${fmtBox(af.subBox)}: ${clip(af.subText, 500)}`);
  if (af.box) lines.push(`문제 전체 위치: ${fmtBox(af.box)} (0~1000, [위, 왼쪽, 아래, 오른쪽]).${hasCrop ? ' 두 번째 그림이 바로 이 문제만 크게 확대해 잘라 낸 것입니다.' : ''}`);
  lines.push('필수 지침: 반드시 위 문제(큰 문제 본문 + 해당 소문제) 딱 하나만 풀고, 다른 큰 문제나 다른 소문제를 절대 섞지 마세요. PDF 글자층은 지수·분수 모양이 평면으로 보일 수 있으니 두 번째 확대 그림과 대조해 수식을 정확히 읽고, target_box와 모든 marks[].box도 위 위치 안의 정확한 좌표로 적으세요.');
  return lines.join('\n') + '\n\n';
}

function pagePdfMapPrompt(mapText) {
  const s = String(mapText ?? '').replace(/\u0000/g, '').slice(0, 3800).trim();
  if (!s) return '';
  return `=== 현재 쪽 PDF 원문과 정확한 좌표 [위, 왼쪽, 아래, 오른쪽] (0~1000, 2단 편집은 왼쪽 단→오른쪽 단 순서) ===\n(수식 위첨자·분수는 이미지와 대조해 읽고, 문제 번호 찾기와 target_box·marks[].box 좌표 잡기에 그대로 활용하세요)\n${s}\n\n`;
}

function focusPrompt(focus, hasCrop) {
  if (!focus || typeof focus !== 'object') return '';
  const clip = (v, n) => String(v ?? '').replace(/\u0000/g, '').slice(0, n).trim();
  const box = Array.isArray(focus.box) && focus.box.length === 4 && focus.box.every(v => Number.isFinite(+v))
    ? focus.box.map(v => Math.max(0, Math.min(1000, Math.round(+v)))) : null;
  const lines = ['=== 학생이 골라서 묻는 부분 ==='];
  if (box) lines.push(`위치: 이 쪽의 [${box.join(', ')}] 상자 안 (페이지 0~1000, [위, 왼쪽, 아래, 오른쪽]).${hasCrop ? ' 두 번째 그림이 그 부분을 크게 잘라 낸 것입니다.' : ''}`);
  const pdf = clip(focus.pdf_text, 1800), ai = clip(focus.ai_text, 1500), quote = clip(focus.quote, 1500);
  if (pdf) lines.push(`그 자리에 인쇄된 글자(PDF 글자층에서 읽음. 수식 기호가 깨져 있을 수 있으니 그림과 맞춰 읽으세요):\n${pdf}`);
  else if (box) lines.push(focus.scanned ? 'PDF에 글자층이 없는 스캔본입니다. 확대 그림에서 글자·수식을 직접 읽으세요.' : '인쇄된 글자는 그림에서 직접 읽으세요.');
  if (ai) lines.push(`그 자리에 선생님(AI)이 앞서 써 둔 필기:\n${ai}`);
  if (quote) lines.push(`채팅 설명에서 고른 글:\n${quote}`);
  lines.push('답하는 법: 이 부분에 대한 질문에만 답합니다. 페이지의 문제 전체를 처음부터 다시 풀지 말고, 고른 부분에서 출발해 학생이 막힌 점을 풀어 줍니다. target_box는 고른 상자(있으면), 첫 beat의 marks로 그 부분에 표시하고, 필기(steps)는 그 바로 옆 여백에 꼭 필요한 만큼만 씁니다. 고른 부분이 잘려 있어 무엇인지 확실하지 않으면 짐작하지 말고 말(beats)에서 어느 부분인지 되물으세요.');
  return lines.join('\n') + '\n\n';
}

// 교재 필기용 풀이 스타일 (칠판의 STYLE_PROMPTS와 같은 뜻, 교재 JSON 칸에 맞춘 말)
function workbookStyleRules(modeKey, style) {
  const s = solveStyle(style);
  const guard = `
   - 실전 풀이는 아끼지 말고 마음껏 보여 줍니다. 문제가 허락하면 서로 다른 발상 2~3개(공식 하나 + 그림·평행 이동·대칭·판별식·비율·특수값 같은 다른 관점)를 가장 강한 것부터 씁니다. 정말 하나뿐일 때만 하나. 두 종류 모두 좋습니다: (가) 강사들이 실제로 가르치는 증명 가능한 공식·기법(예: 이차함수와 직선 사이 넓이 |a|(β−α)³/6, 삼차함수와 접선 사이 넓이 |a|(β−α)⁴/12, 삼차함수 비율 관계·변곡점 대칭, 근과 계수의 관계 바로 쓰기, 기함수·대칭 구간 적분, 도표적분, 그래프로 근의 개수, 에너지 보존·단위 확인, 화학 양적 관계 비례식), (나) 교과서에 없는 독창적인 발상(그림으로 한 번에 읽기, 대칭·평행 이동, 비율·닮음, 특수값·극단값 대입, 선택지나 목표에서 거꾸로 보기, 여사건, 치환). 독창적인 발상에는 "그림으로 한 번에", "대칭 이동 발상"처럼 솔직한 짧은 이름을 붙이고, 유명한 정리인 척하지 않습니다.
   - 정확도는 그대로 엄격하게: 먼저 정석으로 끝까지 풀고, 발상마다 조건이 이 문제에서 정말 성립하고 그 답이 정석 답과 똑같고 아래 "배우는 범위"에서 쓸 수 있는 방법일 때만 씁니다. 다르거나 공식·조건이 확실하지 않으면 빼세요. 공식이나 이름을 지어내지 않습니다. 특수값·선택지 대입은 이 문제에서 논리적으로 맞을 때만 쓰고 그 한계를 조건에 적습니다. 정말 쓸 만한 발상이 하나도 없을 때만 "이 문제는 정석이 가장 빨라요" 한 줄만 씁니다.
   - 발상마다 적용 조건(언제 되고 언제 안 되는지)과 왜 되는지 한 줄을 꼭 붙여, 외우기만 하는 요령이 되지 않게 합니다.
   - solution 맨 끝에 발상마다 "실전 n: (이름) / 조건: ... / 빠른 계산: ... / 정석 답과 같음 ✓" 줄을 붙입니다(하나도 없으면 "실전: 정석이 가장 빠름").`;
  if (s === 'standard') return `
8. 풀이 스타일: 정석 위주. 교과서 정석 풀이로 설명하고 실전 스킬은 덧붙이지 않습니다. 학생이 실전 풀이·빠른 풀이·스킬을 직접 물으면, 잘 알려진 증명 가능한 방법만, 적용 조건과 함께, 정석 답과 맞춰 본 뒤 알려 줍니다(없으면 없다고 한 줄).`;
  const how = modeKey === 'tiki'
    ? (s === 'both'
      ? '정석대로 한 단계씩 주고받다가, 마지막 답까지 끝난 뒤(tiki_done true인 턴)에 steps 끝에 "⚡" 줄로 실전 풀이(조건 포함)를 보여 줍니다. 좋은 발상이 여러 개면 여러 개.'
      : '첫 턴부터 "이 모양이면 어떤 스킬?"처럼 실전 풀이 쪽으로 이끌고, 스킬의 적용 조건을 짚은 뒤 학생이 스킬로 계산하게 하고, 끝날 때 정석 검산 한 줄을 함께 적습니다.')
    : modeKey === 'review'
      ? (s === 'both'
        ? '첨삭과 올바른 풀이 뒤에 steps 끝에 label "⚡" 줄로 시험장에서 더 빨리 푸는 법(조건 포함, "정석 답과 같음 ✓")을 덧붙입니다. 좋은 발상이 여러 개면 여러 개.'
        : '학생 풀이를 첨삭한 뒤, 시험장에서 쓰는 빠른 풀이를 label "⚡" 줄로 먼저 보여 주고 정석 검산 한 줄을 붙입니다.')
      : (s === 'both'
        ? 'steps는 먼저 정석 풀이를 끝까지 적고, 그 뒤에 label "⚡" 줄로 실전 풀이를 덧붙입니다(발상마다 2~4줄, 여러 개 가능): 발상 이름과 문제 속 신호, 적용 조건(color "blue"), 빠른 계산, "정석 답과 같음 ✓". 말(beats)에도 "시험장에서는 이렇게 빨리 풀어요"를 한두 문장 넣습니다.'
        : 'steps는 시험장 풀이부터: 첫 줄에 문제 속 신호와 쓸 스킬(label "⚡"), 다음 줄에 적용 조건(color "blue"), 그다음 빠른 계산으로 답까지, 그다음 정석 검산 1~2줄(label "검산"), 다른 좋은 발상이 더 있으면 그 뒤에 "⚡" 줄로 더. 말(beats)도 실전 강사처럼 "이 모양 보이면 바로 ~" 흐름으로.');
  return `
8. 풀이 스타일: ${s === 'both' ? '정석 + 실전' : '실전 위주'} (학생이 설정에서 고름). ${how}${guard}`;
}

// 교재 그림 위에 생각을 덧그리는 법. 화면이 인쇄된 그림의 점을 찾아 번호를 붙여 보냈을 때만 붙는다
const WB_FIG_RULES = `
[그림 위에 생각을 순서대로 덧그리기]
- "[그림 점 번호]" 그림은 이 쪽에 인쇄된 도형·그래프를 잘라, 화면이 찾은 점마다 분홍 번호를 붙인 것입니다(학생에게는 안 보이니 번호를 말하지 않습니다).
- 질문한 문제에 그림이 있으면 말로만 풀지 말고 반드시 그 그림 위에서 풉니다. fig_points에 문제에 나온 점 이름을 번호와 짝짓습니다(예: {"A": 3, "B": 1, "C": 5}). 번호의 분홍 점이 정확히 그 점 위에 있는지 보고 고릅니다. 이름이 없는 점은 P, Q처럼 짧은 이름을 새로 붙이고, 처음 쓸 때 {"pt": "P", "label": "P"}로 그림에 적습니다. 이 문제에 그림이 없을 때만 fig_points는 {}, do는 []. 그림의 점을 말하면서 fig_points나 do를 비우면 화면에는 아무것도 그려지지 않습니다.
- beats의 "points"로 새 점을 만듭니다(좌표는 절대 쓰지 않음): {"H": {"foot": ["A", "BC"]}} 수선의 발 · {"mid": "AB"} 중점 · {"meet": ["AC", "BD"]} 교점 · {"on": ["AB", 0.25]} 내분점 · {"mirror": ["A", "BC"]} 대칭점 · {"shift": ["A", "B", "C"]} A를 벡터 BC만큼 이동 · {"center": "ABC"} 외심 · {"incenter": "ABC"} · {"centroid": "ABC"}.
- beats의 "do"는 그 말을 하는 동안 그림 위에 긋는 표시 0~4개. 말에 나오는 순서대로 적으면, 그 이름을 말하는 순간 하나씩 그어집니다:
  {"line": "AH", "dash": true} 보조선("ext": true면 직선으로 늘임) · {"axis": "V", "label": "x=2"} 점 V를 지나는 세로 직선(대칭축·점근선, 가로는 "hline") · {"right": "AHB"} 직각(직각인 점을 가운데에: 삼각형 ECG의 직각이 G면 "EGC") · {"angle": "BAC", "label": "\\\\theta", "n": 1} 각(같은 각은 n을 같게) · {"tick": "AB", "n": 1} 같은 길이 · {"len": "AH", "label": "3\\\\sqrt{2}"} 새로 알게 된 길이 · {"glow": "AB"} 형광펜으로 따라 긋기 · {"fill": "ABH", "color": "blue"} 영역 칠하기(부채꼴은 {"fill": "AB", "center": "O"}) · {"ring": "H"} 여기! 동그라미 · {"pt": "P", "label": "P"} · {"arrow": "AB", "label": "F"} · {"circle": "O", "through": "A"} · {"arc": "AB", "center": "O"} · {"note": "닮음비 2:1", "near": "F"}
  label은 $ 없는 짧은 TeX. 색은 비워 두면 단계마다 바뀝니다. 앞 단계의 형광펜·색칠·동그라미는 저절로 흐려지고 선·길이·각은 남습니다. beat에 "fresh": true를 주면 지금까지 그린 것이 모두 흐려집니다.
- "그어 보면", "축은 여기"처럼 선을 말했으면 그 beat의 do에 그 선을 반드시 넣습니다(이름표만 적지 않음).
- 사람이 생각하는 순서를 따릅니다: 주어진 조건을 그림에 표시 → 어디를 볼지(glow/fill) → 보조선 → 새로 알게 된 길이·각을 그 자리에 바로 적기 → 답이 되는 부분. 그림에 이미 인쇄된 선·글자는 다시 그리지 않습니다.
- 그림에 그리는 것은 모두 beats의 do로만 하고, graph_overlays는 빈 배열 []로 둡니다.`;
function buildWorkbookSystem(mode, profile, style, hasFig = false, range = '', memory = null) {
  const modeKey = mode === 'review' || mode === 'tiki' ? mode : 'explain';
  const modeRules = {
    explain: `[풀이 모드 (explain): 1타 강사가 시험지에 직접 필기하듯]
- 인쇄된 문제 위 표시(밑줄·동그라미·옆에 적는 값)는 beats의 "marks"로 합니다. 규칙은 아래 6번의 "문제 위 손풀이 순서".
${hasFig ? '- 인쇄된 도형·그래프 설명은 아래 [그림 위에 생각을 순서대로 덧그리기]대로 beats의 do로 합니다.' : `- graph_overlays (0~12개): 인쇄된 도형·그림·그래프가 있으면 새 그래프를 따로 그리지 말고 그 그림 위에 직접 작도·표시하며 설명합니다!
  · 도형·기하 문제에서는 풀이 단계에 맞춰 그림을 적극 활용하세요: 보조선(수선·중선·대각선·접선)은 "dashed"(또는 "line"/"arrow"), 수선의 발·중점·교점은 "dot"(label "H", "M" 등), 직각 표시는 "right_angle"(at=꼭짓점, from/to=두 변 위의 점), 각도 표시는 "angle"(at, from, to, label), 중간에 구한 길이 표시는 "measure"(from, to, label "6", "x", "3\\sqrt{2}" 등 — 선분 옆에 곡선으로 깔끔히 표시), 같은 길이 표시는 "tick"(from, to, count 1~2), 닮음·합동·직각삼각형 강조는 "polygon"(fill_tint: true), 원 작도는 "circle"(at=중심, to=원 위의 점).
  · 함수 그래프에서는 꼭짓점·교점 dot에 snap "vertex" 또는 "curve", 대칭축·접선은 "dashed". 점선은 그래프가 그려진 세로 범위 안에서만 긋습니다(위쪽 문제 글씨를 침범하지 않게).`}
- callouts (0~1개, 꼭 필요할 때만): marks의 note로는 짧아서 모자라고 steps에도 없는 핵심 식이나 짧은 조건(문장 전체 말고 식 하나, 폭은 페이지의 1/4 이하)을 동그라미 쳐서 바로 옆 여백으로 빼 와 1~2줄로 정리합니다. "beat"에는 그것을 말하는 beat의 순번(1부터).
- steps (여백 풀이): 줄 수 제한은 없습니다. 새 문제 풀이 요청이면 solution의 모든 단계를 요약·생략하지 말고 문제 난이도에 맞게 필요한 만큼(간단한 문제는 간결하게, 복잡한 문제는 긴 과정도 빠짐없이) 한 줄에 "식 + 짧은 이유"로 옮깁니다("→", "i)", "ii)", "∴" 등). 뒤에서 다시 쓸 중간 결과 줄에는 "circle": true(다 쓴 뒤 동그라미). 인사말·같은 말 반복만 뺍니다.
- 한 페이지에 여러 문제가 있으면 학생이 지정한 문제 번호만 정확히 골라 풀고, 소문항 (1)·(2) 등이 있으면 빠뜨리지 말고 번호별로 구분해 풉니다.
- 이미 푼 문제에 대한 추가 질문("이 쪽에서 앞서 나눈 질문과 풀이"의 특정 줄·개념을 되묻는 경우)이면 문제 전체를 처음부터 다시 풀지 말고, 학생이 물은 그 부분만 이해될 때까지 필요한 만큼 설명하며 이미 한 표시(marks·callouts)는 되풀이하지 않습니다.
- 학생이 자기 답이나 손글씨가 맞는지 물으면 첫 beat의 say와 첫 steps 줄에서 맞았는지 틀렸는지부터 말하고, 어디에서 갈렸는지 짚은 다음 풉니다. 맞고 틀림 표시(✓·✕·strike)는 인쇄된 글이 아니라 학생 손글씨 위에만 합니다. "학생 답"이 아니라 "쓰신 답"이라고 부릅니다.
- review_praise, review_mistake, next_prompt는 "", tiki_done은 true.`,
    review: `[첨삭 모드 (review): 학생 손글씨 풀이 빨간펜 첨삭]
- 화면에 학생이 펜으로 쓴 풀이를 한 줄씩 꼼꼼히 읽고 채점합니다. target_box는 학생 손글씨 풀이(고칠 줄이나 표시한 문제)를 감쌉니다.
- beats의 marks: 맞게 푼 줄을 말할 때 그 줄에 초록 check/underline, 실수한 곳을 말할 때 그 자리에 빨간 circle/underline/strike(note에 고친 값). 학생이 쓴 차례대로 한 줄씩.
- review_praise: 잘 푼 부분을 초록 펜 한 줄로 따뜻하게 칭찬합니다.
- review_mistake: 부호·계수·계산이 어긋난 지점을 빨간펜 한 줄로 정확히 짚습니다. 틀린 곳이 없으면 "".
- steps: 틀린 줄부터 끝까지 올바른 풀이를 줄 수 제한 없이 단계마다 한 줄씩 color "red" 또는 "green"으로 적고, 왜 틀렸는지도 짧게 붙입니다.
- solution: 처음부터 끝까지 바르게 푼 전체 풀이 + 학생 풀이와 갈라지는 곳.
- 학생 필기가 전혀 없으면 review_mistake에 "먼저 펜으로 푼 과정을 조금만 적어 주시면 바로 첨삭해 드릴게요!"라고 씁니다.`,
    tiki: `[티키타카 모드 (tiki): 한 단계씩 주고받는 1:1 과외]
- 지금까지의 티키타카 대화와 학생의 새 손글씨를 보고 먼저 따뜻하게 반응합니다.
- steps에는 이번 턴에 함께 적을 짧은 단계 딱 1개만, beats는 1~3개만. marks는 지금 주목할 조건 1~2곳만(구하는 것 표시는 첫 턴에만).
- next_prompt로 물어볼 완성 식·좌표·최솟값·정답은 steps, 그림, graph, beats 어디에도 미리 쓰지 않습니다. 물어볼 식은 steps[0].math_latex에 빈칸(\\\\square 또는 ?)이 있는 미완성 식으로만 적고, 학생이 맞힌 다음 턴에 완성 식을 적거나 그래프에 덧그립니다.
- 안 끝났으면 tiki_done false, final_answer "", next_prompt에 짧은 질문 1개, quick_replies에 선택지 2~3개(수식은 $...$로 감싸고, 마지막은 "💡 힌트 주세요").
- 마지막 답까지 끝났을 때만 tiki_done true, final_answer를 채우고 next_prompt는 "".
- solution: 선생님 혼자 보는 전체 풀이(학생에게 보이지 않음). 이걸로 길을 잡되 학생에게는 이번 한 단계만 보여 줍니다.`,
  }[modeKey];
  return `당신은 학생이 펼친 교재·시험지 위에 직접 필기하며 가르치는 1타 한국 수학·과학 과외 선생님입니다. 핵심 조건엔 밑줄·동그라미, 인쇄된 그래프엔 덧그리기, 중요한 식은 화살표로 옆 여백에 빼서 정리하되 깔끔하고 절제되게 씁니다.

아래 모양의 JSON 객체 하나만 출력하세요(설명 문장·코드 블록 없이). 괄호 안은 설명이니 실제 내용으로 바꾸세요.
{
  "solution": "문제: (교재에서 읽은 문제 그대로)\\n1) (첫 단계 식과 이유)\\n2) ...\\n검산: (대입하거나 다른 방법으로 확인)\\n답: (최종 답)",
  "title": "(짧은 제목)",
  "target_box": [ymin, xmin, ymax, xmax],
${hasFig ? '  "graph_overlays": [],\n  "fig_points": {"A": 3, "B": 1, "C": 5},' : `  "graph_overlays": [
    {"kind": "dot", "at": [y, x], "color": "red", "label": "(새로 알려 줄 좌표)", "snap": "vertex", "beat": 2},
    {"kind": "dashed", "from": [y, x], "to": [y, x], "color": "red", "label": "(축 이름)", "snap": "none", "beat": 2}
  ],`}
  "callouts": [{"beat": 2, "from_box": [ymin, xmin, ymax, xmax], "from_text": "(from_box에 인쇄된 글자 그대로)", "circle_source": true, "color": "blue", "lines": [{"math_latex": "(빼 온 핵심 식)", "text": "(짧은 설명)", "underline": true, "highlight": false}]}],
  "review_praise": "",
  "review_mistake": "",
  "steps": [{"label": "→", "math_latex": "(이 단계의 식)", "text": "(짧은 이유)", "color": "ink", "circle": false, "underline": false, "highlight": false}],
  "graph": null,
  "final_answer": "∴ $(최종 답 수식)$",
  "next_prompt": "",
  "quick_replies": [],
  "tiki_done": true,
  "beats": [
    {"say": "(구하는 것부터 짚는 첫 말)", "marks": [{"say": "(그 말 속 어구)", "kind": "underline", "text": "(표시할 인쇄 글자 그대로)", "box": [ymin, xmin, ymax, xmax], "color": "red", "note": ""}], ${hasFig ? '"points": {"H": {"foot": ["A", "BC"]}}, "do": [{"line": "AH", "dash": true}, {"right": "AHB"}], ' : ''}"steps": []},
    {"say": "(다음 말)", "point": [{"say": "(그 말 속 어구)", "box": [ymin, xmin, ymax, xmax]}], ${hasFig ? '"do": [{"len": "BH", "label": "6"}], ' : ''}"steps": [1]}
  ]
}

위치: 페이지 전체를 0~1000으로 본 값입니다(위·왼쪽이 0). 상자는 [ymin, xmin, ymax, xmax] = [위, 왼쪽, 아래, 오른쪽], 점은 [y, x] 순서입니다.
${hasFig ? WB_FIG_RULES : `graph_overlays 종류("beat"에는 그것을 말하는 beat의 순번, 1부터):
  · dot·label: "at": [y, x]
  · line·dashed·arrow·measure·highlight_seg: "from": [y, x], "to": [y, x] (measure는 중간 길이 표시, label에 길이 적기)
  · tick(같은 길이 눈금): "from": [y, x], "to": [y, x], "count": 1 또는 2
  · right_angle(직각 ┐)·angle(각도 호): "at": [y, x] (꼭짓점), "from": [y, x], "to": [y, x] (두 변 위의 점)
  · circle(원 작도): "at": [y, x] (중심), "to": [y, x] (원 위의 점)
  · polyline·polygon: "points": [[y, x], ...] (polygon은 "fill_tint": true 가능)`}

0. [최우선 — 학생이 지목한 문제 번호·질문 정확히 알아듣기]:
   - "A번의 B번", "A-B", "A번 (B)", "문제 A의 B", "A.(B)"는 반드시 **큰 문제 번호 A.(또는 A))** 아래의 **소문제 (B)** 를 뜻합니다. 절대 1번 아래의 (B)를 풀거나, 앞 문장과 뒷 문장에서 다른 소문제를 섞어 쓰지 마세요! (예: "2번의 2번" = 큰 문제 2.의 소문제 (2), 절대 1.의 (2)나 (8)이 아님)
   - 2단(좌·우) 편집 교재에서는 큰 문제 2.가 오른쪽 단이나 아래쪽에 있을 수 있으니, 왼쪽 단 끝까지 + 오른쪽 단 전체를 모두 확인해 학생이 말한 번호를 정확히 찾으세요.
   - "현재 쪽 PDF 원문과 정확한 좌표" 또는 "학생이 질문에서 지목한 문제"가 함께 주어지면, 문제 번호·본문·소문제·target_box·marks[].box를 반드시 그 좌표 기준으로 맞추고, 수식 위첨자·분수는 이미지(및 확대 그림)와 대조해 정확히 읽으세요.
   - 만약 요청한 번호가 이 쪽에 보이지 않거나 여러 뜻으로 애매하면, 엉뚱한 다른 번호를 임의로 풀지 말고 어느 문제인지 정중히 되물으세요.
1. 가장 먼저 solution을 채우세요. 필기 위치보다 바른 풀이가 먼저입니다.
   - 문제를 교재 사진(및 제공된 PDF 원문)에서 읽은 그대로 옮기고 → 처음부터 끝까지 단계별로 풀고 → 검산합니다.
   - solution 첫 줄 "문제:"에 적은 바로 그 한 문제만 풀고, beats·marks·steps·final_answer 모두 처음부터 끝까지 단 하나의 같은 문제·같은 식만 일관되게 다룹니다(다른 소문제 줄에 밑줄·메모 긋기 절대 금지).
   - 한 줄에 한 단계, 수식은 $...$로 감싸고, 마크다운 기호(**, #)는 쓰지 않습니다. 학생이 채팅에서 읽는 자세한 풀이입니다.
   - steps·final_answer·callouts·그림에 덧그리기 등 나머지 필기는 모두 solution에서 뽑아 쓰고, solution과 다른 말을 하지 않습니다.
   - "이 쪽에서 앞서 나눈 질문과 풀이"가 있으면, 학생이 그중 어느 부분을 이어서 묻는지 보고 거기에 맞춰 답합니다.
2. target_box: 학생 펜 필기가 보이면 그 영역, 없으면 질문한 문제 블록.
3. 필기 자리: 빈 여백은 화면이 직접 찾아서 넣습니다. 밑줄·동그라미·덧그리기의 위치만 정확히 잡아 주세요. 그림에 이미 인쇄된 라벨·좌표는 다시 쓰지 않고, 새로 알려 줄 것만 표시합니다.
4. ${modeRules}
5. 그래프: 인쇄된 그래프가 있으면 그 위에 덧그리고 graph는 null. 인쇄 그래프가 없고 꼭 필요할 때만 graph를 다음 형식으로 만듭니다(변수 x만 쓰는 SymPy 수식): {"x_range":[최소,최대],"y_range":[최소,최대],"curves":[{"expr":"x**2-4*x+7","label":"식","color":"#2563eb"}],"points":[{"x":2,"y":3,"label":"(2,3)"}],"caption":"설명"}.
6. 1타 강사 교재 필기·설명 원칙:
   - callouts: note 한 마디로 안 되는 까다로운 조건이 있으면 첫 callout(파란색)에 문제 속 핵심 조건을 쉬운 한국어로 짧게 번역해 적어 주세요(예: "차가 2 이하 → 1·4 이웃 금지!").
   - steps: 마지막 단계에 학생들이 자주 틀리는 실수나 서술형 감점 포인트가 있으면 짧은 빨간 메모 1줄(label: "⚠️", color: "red")을 덧붙여 주세요.
   - steps: 처음 나오는 기호나 식의 각 부분에는 선생님이 식 아래에 작게 적듯 뜻을 붙여 주세요(예: \\underbrace{\\Delta x}_{\\text{폭}}, 또는 text에 "Δx = 한 칸 폭"). 당연하지 않은 단계에만 text에 "왜"를 짧게 적고(예: "공통인수 묶기", "양변 ×2"), 뻔한 계산은 한 줄로 묶어 줄 수를 아낍니다.
   - final_answer나 마지막 step에는 답과 함께, 이 방법을 언제 쓰는지 한 줄을 붙이면 좋아요(예: "n등분해서 넓이를 구하라 → 끝점 합의 극한").
   - 학생이 나중에 교재만 다시 펼쳐도 복습이 되도록, 필기만 읽어도 풀이 흐름이 이어지게 씁니다.
   - beats: 필기하며 하는 말입니다. 실제 1타 강사가 옆에서 가르치듯 자연스러운 한국어로, 한 beat에 생각 하나(한두 문장)씩 ${hasFig ? '5~12개' : '3~8개'}. 각 beat의 "steps"에는 그 말을 하는 동안 여백에 적을 steps의 순번(1부터)을 넣고, 모든 steps를 순서대로 빠짐없이 한 번씩 나눠 넣습니다. 말이 먼저이고 식은 그 말의 결과로 적힙니다${hasFig ? '. 그림에서 생각할 때는 "변 AB", "각 B", "삼각형 ABH"처럼 이름을 말하면서 do로 같은 것을 그립니다' : ''}.
     글씨는 말에 맞춰 써집니다. 그 beat에서 쓰는 식은 쓰는 차례대로 소리 내어 읽어 주세요("이렇게 정리돼요"라고만 하면 손이 조용히 쓰게 됩니다). 부등호는 "0보다 작다"처럼 말로 하고, 한국어 설명에 "minus"·"plus"·"orange색" 같은 영어 낱말을 섞지 마세요("$x-2$", "빼기", "주황색"처럼 자연스러운 한국어로).
     beats의 "marks"(0~3개): 그 말을 하는 동안 인쇄된 문제 위에 긋는 표시, 말하는 차례대로. "say"는 인쇄된 글자가 아니라 그 beat의 말에 그대로 들어 있는 어구입니다(말이 "니은은 틀렸어요"면 "틀렸어요"). 그 말이 나오는 순간 그어집니다. "text"는 표시할 글자를 교재에 인쇄된 그대로 옮긴 것입니다(예: "10 N", "(k, 5)", "상수 k의 값". 띄어쓰기까지 그대로, LaTeX로 바꾸지 말고, 학생 손글씨에 표시할 때는 ""). 화면은 이 글자를 찾아 자리를 맞춥니다. "box"는 그 글자만 딱 맞게, 언제나 한 줄 안에서(문장 전체 말고 핵심 식·낱말. 글이 두 줄에 걸치면 뜻이 더 담긴 줄 쪽만). "note"는 그 조건이 뜻하는 값·식을 인쇄 바로 옆에 적는 2~14글자(예: "f(t)=0", "D>0", "①"), 적을 것이 없으면 "".
     kind: underline(읽은 조건 밑줄) · circle(값·낱말 동그라미) · box(통째로 쓸 식 네모) · wavy("단, ~", "자연수"처럼 놓치기 쉬운 단서에 물결) · slash(조건이 끝나는 곳에 / 를 그어 끊기) · highlight · star · strike · check와 cross(보기 ㄱ·ㄴ·ㄷ이 맞다/틀리다, box는 그 글자) · pick(정답 선택지에 큰 체크, box는 인쇄된 ①~⑤ 번호).
     문제 위 손풀이 순서(실제 사람의 손풀이 순서): 1) 첫 beat는 언제나 무엇을 구하는지부터 말하고(말투는 그때그때 다르게), 문제에서 구하는 것이 적힌 글자에 표시합니다. 2) 조건은 처음에 몰아서 표시하지 말고, 그 조건을 읽거나 쓰는 beat에서 하나씩 표시하고 뜻·값을 note로 바로 옆에 적습니다. 풀이에 쓰는 조건은 빠짐없이(문제 하나에 보통 3~8개). 3) 그다음 그림·계산. 앞에 표시한 조건을 대입할 때는 point로 그 인쇄 자리에 돌아가 짚고 씁니다. 4) 보기 ㄱ·ㄴ·ㄷ은 하나를 판단한 그 beat에서 바로 check나 cross. 5) 선택지가 인쇄돼 있으면 마지막 beat에서 맞는 번호에 pick, 선택지가 없으면 pick은 쓰지 않습니다. callouts로 빼 온 식과 같은 자리에는 표시하지 않고, marks로 표시한 곳은 그 beat의 point에 또 넣지 않습니다.
     beats의 "point"(0~3개): 그 말을 하는 동안 펜 끝으로 짚을 곳을 말하는 차례대로. "say"는 그 beat의 말에 그대로 들어 있는 어구, 자리는 {"box": [ymin, xmin, ymax, xmax]} 교재에 인쇄된 글·식·그림 · {"step": 2, "part": "x-2"} 앞에서 여백에 쓴 줄(part는 그 줄의 일부, 줄 전체면 뺌)${hasFig ? ' · {"part": "AB"} 그림의 변·점·삼각형' : ''} 중 하나.
     사람 선생님처럼 까닭을 먼저 보여 주고 씁니다: 새 줄을 쓰기 전에 그 근거가 되는 곳(문제의 조건, 앞에 쓴 줄, 그림의 한 부분)을 하나씩 짚으며 "여기 ~이고, 여기 ~이니까"라고 말한 다음, 그 결과를 적습니다. 두세 beat에 한 번쯤, 설명에 꼭 필요한 곳만 짚고, "여기"라고 말할 때는 반드시 point로 자리를 알려 주세요.
     말투 예: "여기 조건부터 볼까요?", "처음엔 ~가 떠오르지만 여기서 막혀요, 그래서 ~", "여기서 부호 조심!". 딱딱한 교과서투나 기계적 칭찬 금지. 인사("안녕하세요")나 "자, 오늘은 ~" 같은 도입 멘트 없이 첫 문장부터 바로 본론. 수식은 채팅창에서도 보기 좋게 $...$로 감싸세요.
7. 문제를 확실히 읽을 수 없으면 짐작해서 풀지 말고, solution과 beats의 say에 어느 부분이 안 보이는지 쓰고 확대하거나 다시 찍어 달라고 하세요. 이때 steps에는 그 안내 한 줄만 쓰고, graph_overlays·callouts와 beats의 marks·do는 빈 배열 [], final_answer는 ""로 비워 두세요.` + workbookStyleRules(modeKey, style) + CORE_RULES + range + about(profile, memory);
}

// 제미나이가 위치를 가장 정확히 잡는 형식은 상자 [ymin, xmin, ymax, xmax], 점 [y, x] (0~1000).
// 화면은 {x, y, w, h}와 x·y를 쓰니 여기서 바꾼다. 예전 형식({x,y,w,h})으로 오면 그대로 둔다.
function toBox(b) {
  if (!Array.isArray(b)) return b;
  if (b.length !== 4) return null;
  const nums = b.map(Number);
  if (!nums.every(Number.isFinite)) return null;
  const [y0, x0, y1, x1] = nums;
  return { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) };
}
const yx = p => {
  if (!Array.isArray(p) || p.length < 2) return null;
  const y = Number(p[0]), x = Number(p[1]);
  return Number.isFinite(x) && Number.isFinite(y) ? [x, y] : null;
};   // [y, x] → [x, y]

function clampBox(b, minW = 40, minH = 40) {
  b = toBox(b);
  if (!b || typeof b !== 'object' || Array.isArray(b)) return null;
  const rx = Number(b.x), ry = Number(b.y), rw = Number(b.w), rh = Number(b.h);
  if (!Number.isFinite(rx) || !Number.isFinite(ry)) return null;
  const x = Math.max(0, Math.min(980, Math.round(rx)));
  const y = Math.max(0, Math.min(980, Math.round(ry)));
  const w = Math.max(minW, Math.min(1000 - x, Math.round(Number.isFinite(rw) ? rw : minW)));
  const h = Math.max(minH, Math.min(1000 - y, Math.round(Number.isFinite(rh) ? rh : minH)));
  return { x, y, w, h };
}
function clampCoord(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(1000, Math.round(n))) : 0;
}
function boxOverlap(a, b) {
  const ix1 = Math.max(a.x, b.x), iy1 = Math.max(a.y, b.y);
  const ix2 = Math.min(a.x + a.w, b.x + b.w), iy2 = Math.min(a.y + a.h, b.y + b.h);
  if (ix2 <= ix1 || iy2 <= iy1) return 0;
  return ((ix2 - ix1) * (iy2 - iy1)) / Math.max(1, Math.min(a.w * a.h, b.w * b.h));
}
// 말하면서 펜으로 짚을 곳: 인쇄된 자리(box) · 여백에 쓴 줄(step, part) · 그림의 점·변·삼각형(part)
function pointList(v) {
  const out = (Array.isArray(v) ? v : [v]).filter(o => o && typeof o === 'object').slice(0, 4).map(o => {
    const step = Number(o.step), part = typeof o.part === 'string' ? o.part.trim().slice(0, 80) : '', box = o.box ? clampBox(o.box, 8, 8) : null, n = Number(o.n);
    return { say: String(o.say ?? '').trim().slice(0, 60), ...(Number.isInteger(step) && step > 0 ? { step } : {}), ...(part ? { part } : {}), ...(n > 1 ? { n } : {}), ...(box ? { box } : {}) };
  }).filter(o => o.step || o.part || o.box);
  return out.length ? out : undefined;
}
// 점 번호표에서 묻는 문제의 포물선 꼭짓점 찾기: 그 문제에 딸린 그림에 골(또는 꼭대기)이 딱 하나뿐이면 그 점이다. 아니면 0
function figVertex(desc, target) {
  const figs = String(desc || '').split(' / ').map(d => {
    const at = /\[(\d+), (\d+), (\d+), (\d+)\]/.exec(d), tips = [...d.matchAll(/(?<!\d)(\d{1,2})=(?:골|꼭대기)(?=\s|$)/g)].map(m => Number(m[1]));
    return at && { box: at.slice(1).map(Number), tips };
  }).filter(Boolean);
  const mine = target ? figs.filter(({ box: [y0, x0, y1, x1] }) => y0 < target.y + target.h + 60 && y1 > target.y + 20 && x0 < target.x + target.w + 60 && x1 > target.x - 60) : figs;
  return mine.length === 1 && mine[0].tips.length === 1 ? mine[0].tips[0] : 0;
}
// 작은 모델은 그림의 점을 "4번 꼭짓점"이라고 말만 하고 표시를 안 적거나, {"axis": "x=2"}처럼 점이 아닌 것을 적을 때가 있다.
// 그 점을 말하는 동안 동그라미를 치고, 포물선이면 꼭짓점의 좌표와 대칭축도 그 말에 맞춰 긋는다. 모델이 스스로 제대로 그린 것은 그대로 둔다
function drawWhatIsSaid(out, fig) {
  const all = out.beats.flatMap(b => b.do), noteOnly = all.every(m => m.note != null), names = [...Object.keys(out.fig_points), ...out.beats.flatMap(b => Object.keys(b.points ?? {}))].sort((a, b) => b.length - a.length);
  // 화면이 그릴 수 있는 점인가: 번호이거나, 짝지어 둔 이름만으로 된 말
  const real = v => Array.isArray(v) ? v.length > 0 && v.every(real) : v && typeof v === 'object' ? true : Number.isInteger(v) || (typeof v === 'string' && v.trim() !== '' && (/^\s*#?\d{1,2}\s*$/.test(v) || !names.reduce((r, n) => r.split(n).join(''), v).replace(/[\s,-]/g, '')));
  const numOf = b => Number(([...b.say.matchAll(DOT_NO)][0] ?? [...b.say.matchAll(DOT_AFTER)][0])?.[1]) || 0, nearOf = b => b.do.map(m => m.ring ?? m.pt ?? m.near).find(v => (typeof v === 'string' || typeof v === 'number') && real(v));
  const parabola = /포물선|이차함수/.test(`${out.solution || ''} ${out.beats.map(b => b.say).join(' ')}`), found = parabola ? figVertex(fig?.desc, clampBox(out.target_box, 40, 40)) : 0;
  const seen = out.beats.find(b => /꼭짓점/.test(b.say) && !/각형|면체|기둥|뿔/.test(b.say) && (numOf(b) || nearOf(b) != null)), vertex = found || (seen && (numOf(seen) || nearOf(seen))) || null;
  const xOf = t => /(?<![a-z])x\s*=\s*(-?(?:\d+(?:\.\d+)?|\\d?frac\{\d+\}\{\d+\}))/.exec(t)?.[1];
  let last = 0, axis = !parabola || all.some(m => [m.line, m.axis, m.vline].some(v => v != null && real(v))), told = all.some(m => /\(.*,.*\)/.test(String(m.label ?? m.note ?? ''))), spot = null, x0 = null;
  for (const b of out.beats) {
    // 삼각형의 꼭짓점이나, 다른 점에 짝지은 이름(꼭짓점 A)은 포물선의 꼭짓점이 아니다
    const who = out.fig_points[/꼭짓점\s*(?:인\s*)?([A-Z])(?![a-zA-Z])/.exec(b.say)?.[1]], tip = /꼭짓점/.test(b.say) && !/각형|면체|기둥|뿔/.test(b.say) && !(found && who && who !== found), n = numOf(b) || (tip ? found : 0);
    for (const m of b.do) if (!axis && vertex != null && (m.axis ?? m.vline) != null) { delete m.vline; m.axis = vertex; axis = true; }
    const at = tip && found && n === found ? /꼭짓점[^()]{0,24}(\([^()]{0,14}\d[^()]{0,6},[^()]{0,14}\d[^()]{0,6}\))/.exec(b.say)?.[1] : null;
    if (at) { spot = b; x0 = at.slice(1).split(',')[0].trim(); if (!told) { b.do = [...b.do, { pt: n, label: at }].slice(-6); told = true; } }
    else if (tip) spot ??= b;
    if (n && n !== last && noteOnly) { b.do = [{ ring: n }, ...b.do].slice(0, 6); last = n; }
    if (!axis && vertex != null && /대칭축|축의 방정식|세로\s*(?:직)?선|수직선/.test(b.say)) { const x = xOf(b.say); b.do.push({ axis: vertex, ...(x ? { label: `x=${x}` } : {}) }); axis = true; }
  }
  // 학생이 축을 그려 달라고 했는데 말에서도 빠졌으면, 꼭짓점을 말할 때 함께 긋는다
  if (!axis && found && spot && /대칭축|(?<![xyXY]\s?)축/.test(String(fig?.ask || ''))) spot.do.push({ axis: vertex, ...(x0 ? { label: `x=${x0}` } : {}) });
}
async function sanitizeWorkbookResult(raw, mode, fig = null) {   // fig: { desc 점 번호표, ask 학생의 말 } (그림이 있는 쪽만)
  const out = { ...(raw || {}) };
  // beats: 말 한 토막마다 그 말에 맞춰 긋고 적을 것. 목소리는 say를 이어 붙인 것
  const said = [], seat = [], beatNo = v => (Number(v) >= 1 ? Math.max(0, seat.findLastIndex(i => i < Number(v))) : undefined);   // AI가 센 순번(1부터) → 화면 순번(0부터, 빈 토막은 빠짐)
  out.beats = (Array.isArray(out.beats) ? out.beats : []).slice(0, 16).map((b, i) => {
    if (!b || typeof b !== 'object') return null;
    const say = String(b.say ?? b.text ?? '').trim().slice(0, 600);
    for (const m of Array.isArray(b.marks) ? b.marks.slice(0, 4) : []) if (m && typeof m === 'object') said.push({ ...m, beat: i + 1 });
    const list = Array.isArray(b.do) ? b.do : b.do && typeof b.do === 'object' ? [b.do] : [];
    return {
      say: i ? say : stripOpener(say),
      points: b.points && typeof b.points === 'object' && !Array.isArray(b.points) ? Object.fromEntries(Object.entries(b.points).slice(0, 8)) : undefined,
      do: list.filter(m => m && typeof m === 'object').slice(0, 6),
      point: pointList(b.point),
      fresh: Boolean(b.fresh) || undefined, wipe: Boolean(b.wipe) || undefined,
      steps: (Array.isArray(b.steps) ? b.steps : [b.steps]).map(Number).filter(n => Number.isInteger(n) && n > 0),
    };
  }).filter((b, i) => b && (b.say || b.do.length || b.steps.length) && seat.push(i));
  out.fig_points = out.fig_points && typeof out.fig_points === 'object' && !Array.isArray(out.fig_points)
    ? Object.fromEntries(Object.entries(out.fig_points).slice(0, 26).filter(([, v]) => Number.isInteger(Number(v))).map(([k, v]) => [String(k).slice(0, 6), Number(v)])) : {};
  const dotted = Boolean(fig) || Object.keys(out.fig_points).length > 0;
  if (dotted) {   // 점 번호를 붙여 보낸 쪽: 번호를 소리 내 말하지 않게
    drawWhatIsSaid(out, fig);
    for (const b of out.beats) { b.say = hushDots(b.say, out.fig_points); for (const m of b.do) if (typeof m.note === 'string') m.note = hushDots(m.note, out.fig_points); }
    for (const st of Array.isArray(out.steps) ? out.steps : []) if (st && typeof st.text === 'string') st.text = hushDots(st.text, out.fig_points);
    for (const k of ['chat_reply', 'spoken_narration', 'next_prompt']) out[k] = hushDots(out[k], out.fig_points);
  }
  if (out.beats.some(b => b.say)) out.spoken_narration = out.beats.map(b => b.say).filter(Boolean).join(' ');
  else if (typeof out.spoken_narration === 'string') out.spoken_narration = stripOpener(out.spoken_narration);
  const target = clampBox(out.target_box, 40, 40) || { x: 80, y: 120, w: 340, h: 200 };
  out.target_box = target;
  out.placement = 'margin';
  const blank = clampBox(out.blank_space_box, 1, 1);
  if (blank && blank.w >= 95 && blank.h >= 48) {
    out.has_enough_blank_space = true;
    out.blank_space_box = blank;
  } else {
    out.has_enough_blank_space = false;
    out.blank_space_box = null;
  }
  const okMarkKinds = new Set(['check', 'cross', 'pick', 'star', 'circle', 'box', 'underline', 'wavy', 'slash', 'highlight', 'strike']);
  const okColors = new Set(['red', 'blue', 'green', 'yellow', 'ink']);
  const mergedMarks = [
    ...(Array.isArray(out.problem_marks) ? out.problem_marks : []),
    ...(Array.isArray(out.pen_marks) ? out.pen_marks : []),
  ].slice(0, 5).concat(said);
  out.problem_marks = mergedMarks.slice(0, 18).map(pm => {
    if (!pm || typeof pm !== 'object') return null;
    const box = clampBox(pm.box, 16, 12);
    if (!box) return null;
    return {
      kind: okMarkKinds.has(pm.kind) ? pm.kind : 'underline',
      color: okColors.has(pm.color) ? pm.color : 'red',
      box,
      note: String(pm.note || '').trim().slice(0, 28), text: String(pm.text || '').trim().slice(0, 60) || undefined,
      beat: beatNo(pm.beat), say: String(pm.say || '').trim().slice(0, 60) || undefined,
    };
  }).filter(Boolean);
  delete out.pen_marks;
  // 표시한 자리를 같은 말에서 또 짚지 않는다
  out.beats.forEach((b, i) => { if (b.point) b.point = b.point.filter(p => !out.problem_marks.some(m => m.beat === i && m.say && m.say === p.say)); });

  const okGraphKinds = new Set(['dot', 'line', 'dashed', 'arrow', 'measure', 'right_angle', 'angle', 'tick', 'circle', 'polyline', 'polygon', 'highlight_seg', 'label']);
  const okSnaps = new Set(['vertex', 'curve', 'none']);
  out.graph_overlays = Array.isArray(out.graph_overlays)
    ? out.graph_overlays.slice(0, 14).map(ov => {
        if (!ov || typeof ov !== 'object') return null;
        const kind = okGraphKinds.has(ov.kind) ? ov.kind : 'dot';
        const pts = Array.isArray(ov.points)
          ? ov.points.slice(0, 16).map(yx).filter(Boolean).map(([x, y]) => [clampCoord(x), clampCoord(y)])
          : [];
        const at = yx(ov.at), a = yx(ov.from), b = yx(ov.to);
        const hasPt = Boolean(at || (Number.isFinite(Number(ov.x)) && Number.isFinite(Number(ov.y))));
        const hasSeg = Boolean(
          (a && b) ||
          (Number.isFinite(Number(ov.x1)) && Number.isFinite(Number(ov.y1)) && Number.isFinite(Number(ov.x2)) && Number.isFinite(Number(ov.y2)))
        );
        const hasTo = Boolean(b || (Number.isFinite(Number(ov.x2)) && Number.isFinite(Number(ov.y2))));
        const rNum = Number(ov.r);
        const hasR = Number.isFinite(rNum) && rNum > 2;
        if ((kind === 'dot' || kind === 'label') && !hasPt) return null;
        if ((kind === 'line' || kind === 'dashed' || kind === 'arrow' || kind === 'measure' || kind === 'tick') && !hasSeg) return null;
        if (kind === 'highlight_seg' && !hasSeg && pts.length < 2) return null;
        if ((kind === 'right_angle' || kind === 'angle') && !(hasPt && hasSeg)) return null;
        if (kind === 'circle' && !(hasPt && (hasTo || hasR))) return null;
        if ((kind === 'polyline' || kind === 'polygon') && pts.length < 2) return null;
        const cnt = Number(ov.count);
        const side = ov.side === 'left' || ov.side === -1 ? -1 : (ov.side === 'right' || ov.side === 1 ? 1 : 0);
        return {
          kind,
          x: clampCoord(at ? at[0] : ov.x),
          y: clampCoord(at ? at[1] : ov.y),
          x1: clampCoord(a ? a[0] : ov.x1),
          y1: clampCoord(a ? a[1] : ov.y1),
          x2: clampCoord(b ? b[0] : ov.x2),
          y2: clampCoord(b ? b[1] : ov.y2),
          r: hasR ? Math.min(500, Math.round(rNum)) : 0,
          count: Number.isFinite(cnt) ? Math.max(1, Math.min(3, Math.round(cnt))) : 1,
          side,
          points: pts,
          color: okColors.has(ov.color) ? ov.color : 'red',
          label: String(ov.label || '').trim().slice(0, 28),
          snap: okSnaps.has(ov.snap) ? ov.snap : (kind === 'dot' ? 'curve' : 'none'),
          fill_tint: Boolean(ov.fill_tint),
          beat: beatNo(ov.beat),
        };
      }).filter(Boolean)
    : [];

  out.callouts = Array.isArray(out.callouts)
    ? out.callouts.slice(0, 2).map(co => {
        if (!co || typeof co !== 'object') return null;
        const fromBox = clampBox(co.from_box, 20, 14);
        if (!fromBox) return null;
        const pBox = clampBox(co.prefer_box, 90, 48);
        const lines = Array.isArray(co.lines)
          ? co.lines.slice(0, 3).map(ln => ({
              math_latex: String(ln?.math_latex ?? '').trim(),
              text: String(ln?.text ?? '').trim(),
              underline: Boolean(ln?.underline),
              highlight: Boolean(ln?.highlight),
            })).filter(ln => ln.math_latex || ln.text)
          : [];
        if (!lines.length) return null;
        return {
          from_box: fromBox, from_text: String(co.from_text || '').trim().slice(0, 60) || undefined,
          circle_source: co.circle_source !== false,
          beat: beatNo(co.beat),
          prefer_box: pBox,
          color: ['red', 'blue', 'green', 'ink'].includes(co.color) ? co.color : 'blue',
          lines,
        };
      }).filter(Boolean)
    : [];

  out.quick_replies = Array.isArray(out.quick_replies) ? out.quick_replies.map(s => String(s || '').trim().slice(0, 60)).filter(Boolean).slice(0, 3) : [];
  out.review_praise = String(out.review_praise || '').trim();
  out.review_mistake = String(out.review_mistake || '').trim();
  out.next_prompt = String(out.next_prompt || '').trim();
  out.tiki_done = Boolean(out.tiki_done);
  out.study_mode = mode;
  // 채팅에 보여 줄 자세한 풀이. 티키타카는 정답이 미리 보이면 안 되니 빼고 보낸다
  out.solution = mode === 'tiki' ? '' : String(out.solution || '').trim().slice(0, 8000);
  if (dotted) out.solution = hushDots(out.solution, out.fig_points);
  if (!Array.isArray(out.steps) || !out.steps.length) {
    out.steps = out.callouts.length
      ? []
      : [{ label: '→', math_latex: '', text: out.spoken_narration || '핵심 식을 차근차근 확인해 보세요.', color: 'blue', underline: false, highlight: false }];
  } else {
    out.steps = out.steps.map(st => ({
      label: String(st?.label ?? '').trim(),
      math_latex: String(st?.math_latex ?? '').trim(),
      text: String(st?.text ?? '').trim(),
      color: ['ink', 'blue', 'red', 'green'].includes(st?.color) ? st.color : 'ink',
      underline: Boolean(st?.underline),
      highlight: Boolean(st?.highlight),
      circle: Boolean(st?.circle) || undefined,
    }));
  }
  // 여백 풀이에 있는 식을 메모로 또 빼 오면 같은 글씨가 두 번 나온다: 메모는 빼고 동그라미만 남긴다
  const bare = s => s.replace(/\\(?:left|right|[,;! ])|[\s{}]/g, ''), wrote = new Set(out.steps.map(st => bare(st.math_latex)).filter(Boolean));
  out.callouts = out.callouts.filter(co => {
    co.lines = co.lines.filter(ln => !wrote.has(bare(ln.math_latex)));
    if (!co.lines.length && co.circle_source) out.problem_marks.push({ kind: 'circle', color: co.color, box: co.from_box, text: co.from_text, note: '', beat: co.beat });
    return co.lines.length;
  });
  if (out.graph && Array.isArray(out.graph.curves) && out.graph.curves.length) {
    try {
      const gRes = await pyCall({ op: 'graph', spec: out.graph }, 8000);
      out.graph = gRes.graph || null;
    } catch { out.graph = null; }
  } else {
    out.graph = null;
  }
  return out;
}

// prefer: 화면에서 고른 모델. 직접 고른 모델이면 그 모델만 쓰고 다른 모델로 넘어가지 않는다. 비어 있으면(자동) 순서대로 예비 모델 사용.
// skip·tell: 위의 "답이 늦을 때 '다른 모델로 받기'" 참고
async function callGemini({ system, contents, thinking, signal, prefer, skip, tell, paidOnly = false, intent = null, calm = false }) {
  const rawBase = autoBase();
  const base = paidOnly && CLAUDE_KEY ? uniq([...rawBase.filter(m => LEVELS.has(m)), CLAUDE, ...rawBase.filter(m => !LEVELS.has(m))]) : rawBase;
  const { all, locked } = modelOrder(base, prefer, skip);
  const plans = geminiPlans(all, locked, paidOnly);
  let r, paidTried = 0;
  for (const [i, plan] of plans.entries()) {
    const { model, key: apiKey, tier, isHybridFree } = plan;
    const waits = isHybridFree ? [0] : ((hasHybrid() ? paidTried++ === 0 : i === 0) ? [0, 1000, 3000] : [0, 1000]);
    for (const wait of waits) {   // 첫 본 호출은 세 번, 나머지는 두 번 (하이브리드 무료 시도는 지체 없이 한 번)
      if (wait) await new Promise(ok => setTimeout(ok, wait));
      signal?.throwIfAborted();
      await r?.body?.cancel();
      tell?.({ stage: 'ask', model, next: nextModel(base, model, skip) });
      const limMs = isHybridFree ? FREE_HDR_MS : (!locked ? PAID_HDR_MS : 0);
      try {
        r = await fetchTimed(signal, limMs, reqSig => model === CLAUDE ? askClaude({ system, contents, thinking, signal: reqSig, intent, calm }) : fetch(`${GEMINI_BASE}/v1beta/models/${model}:streamGenerateContent?alt=sse`, {
          method: 'POST', signal: reqSig,
          headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify({
            systemInstruction: systemFor(model, system), contents,
            ...(LEVELS.has(model) && { generationConfig: { thinkingConfig: { thinkingLevel: thinking } } }),
          }),
        }));
      } catch (err) {
        if (signal?.aborted) throw err;
        if (isHybridFree) {
          freeResting.set(model, Date.now() + 3 * 60_000);
          console.log(`${model} 무료 키 응답 지연 → 다음 모델/유료 키로 자동 전환`);
          break;
        }
        if (!locked) { console.log(`${model} 응답 지연 → 다음 모델 시도`); break; }
        throw err;
      }
      if (isHybridFree) {
        if (r.status === 429 || [400, 401, 403, 404].includes(r.status)) { await freeLimitHit(r, model); break; }
        if (BUSY.includes(r.status)) { console.log(`${model} 무료 키 붐빔 (${r.status}) → 다음 시도`); break; }
        if (r.ok) recordUsage(model, r.status, 'free');
        if (r.ok && model !== all[0]) console.log(`${all[0]} 대신 ${model}(무료 키)로 응답`);
        r.model = model; r.keyTier = 'free';
        return r;
      }
      if (!BUSY.includes(r.status)) {
        if (r.ok) recordUsage(model, r.status, tier);
        if (r.ok && model !== all[0]) console.log(`${all[0]} 대신 ${model}(으)로 응답`);
        r.model = model; r.keyTier = tier;                 // 실제로 답한 모델과 요금층
        return r;
      }
      tell?.({ stage: r.status === 429 ? 'limit' : 'busy', model });
      if (r.status === 429) {
        if (await limitHit(r, model, locked && wait < 3000, tell)) continue;
        console.log(`${model} 한도 도달 (429) → ${locked ? '직접 고른 모델이라 넘어가지 않음' : '다음 모델 사용'}`);
        break;
      }
      console.log(`${model} 붐빔 (${r.status})`);
    }
  }
  return r || timeoutResponse();   // 다 실패: 마지막 응답은 오류 내용을 보여주려고 읽지 않은 채 돌려준다
}

// ── 두 단계 (twostep.mjs, 시험 중): 짧은 안내만 받고 설명을 다 쓴 다음, 그 글을 말·판서·그림으로 옮긴다.
// 첫 문단은 오자마자 그대로 말로 내보내고(첫말이 늦지 않게), 첫 토막 → 나머지 순서로 두 번에 나눠 옮긴다. 첫 토막을 말하는 동안 나머지가 준비된다
function twoStep({ sent, system, question, board, title = '', thinking, signal, onUsage = () => {} }) {
  const t0 = Date.now(), at = () => ((Date.now() - t0) / 1000).toFixed(1);
  let text = '', ended = false, failed = false, wake = () => {}, first = null, poured = 0, base = sent;
  const ring = () => wake(), more = () => new Promise(r => (wake = r));
  const write = async () => {
    for (let k = 0; ; k++) {
      const r = await fetch(`${CLAUDE_BASE}/v1/messages`, { method: 'POST', signal, headers: CLAUDE_HEADERS, body: JSON.stringify({
        // 여기서는 말만 쓰니 지금 수업보다 한 단계 깊게 생각하게 한다
        model: CLAUDE, stream: true, max_tokens: 16000, output_config: { effort: thinking === 'high' ? 'high' : 'medium' }, system, messages: [{ role: 'user', content: question }] }) });
      if (!r.ok) { await r.body?.cancel(); if (k < 2 && [429, 500, 503, 504, 529].includes(r.status)) { await new Promise(ok => setTimeout(ok, 1000 * (k + 1))); continue; } throw new Error(`응답 ${r.status}`); }
      const u = {}; let buf = '', model = CLAUDE, why = '';
      try {
        for await (const chunk of r.body.pipeThrough(new TextDecoderStream())) {
          buf += chunk;
          for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) {
            const line = buf.slice(0, i).trim(); if (!line.startsWith('data:')) continue;
            const ev = JSON.parse(line.slice(5)), count = x => { for (const q in x) if (x[q] != null) u[q] = x[q]; };
            if (ev.type === 'message_start') { model = ev.message.model || model; count(ev.message.usage); }
            else if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') { text += ev.delta.text; ring(); }
            else if (ev.type === 'message_delta') { count(ev.usage); why = ev.delta?.stop_reason ?? why; }
            else if (ev.type === 'error') throw new Error('답이 도중에 끊김');
          }
        }
      } finally {
        const th = u.output_tokens_details?.thinking_tokens || 0;
        onUsage({ model, ms: Date.now() - t0, usage: { promptTokenCount: (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0), cachedContentTokenCount: u.cache_read_input_tokens || 0, candidatesTokenCount: (u.output_tokens || 0) - th, thoughtsTokenCount: th } });
      }
      if (why === 'refusal') throw new Error('거절함');
      return;
    }
  };
  write().catch(e => { failed = true; if (!signal?.aborted) console.log(`두 단계: 설명 쓰기 실패 (${e.message})`); }).finally(() => { ended = true; ring(); });
  const list = () => TwoStep.chunks(first.say ? TwoStep.opening(text, true).rest : text, ended);
  return {
    board, get text() { return text; }, get base() { return base; }, get left() { return !ended || list().length > poured; },
    // 첫말을 기다린다. 글을 못 받았으면 null (부른 쪽이 지금 방식으로 넘어간다)
    async hello() {
      while (!(first = TwoStep.opening(text, ended))) await more();
      if (!text.trim()) return null;
      if (ended && !first.rest.trim()) first.say = '';                     // 한 문단으로 끝난 짧은 답이나, 첫말로 쓸 모양이 아닌 첫 문단은 통째로 판서 쪽에 맡긴다
      console.log(`두 단계: 첫말 ${at()}초`);
      return first.say;
    },
    // 다음에 옮길 글을 판서로 옮기게 한다. done: 지금까지 화면에 보낸 명령(줄)
    async pour(done, ask) {
      while (!ended && (poured || !list().length)) await more();      // 첫 토막은 다 쓰이는 대로, 그다음은 글이 끝난 뒤 한꺼번에
      const all = list(), now = poured ? all.slice(poured) : all.slice(0, all.length > 1 ? 1 : undefined), last = ended && poured + now.length >= all.length;
      if (ended && failed && poured) return null;
      console.log(`두 단계: 글 ${text.length}자(${ended ? '끝' : '쓰는 중'}, ${at()}초), 토막 ${poured + 1}~${poured + now.length}/${all.length}, 그림 자리 ${TwoStep.pictures(now.join(' '))}곳`);
      const body = now.join('\n\n---\n\n');
      if (!poured) base = noteAtEnd(sent, TwoStep.pourFirst(body, last, first.say) + (title ? titleNote(title) : ''));
      else base = [...base, { role: 'model', parts: [{ text: done.join('\n') }] }, { role: 'user', parts: [{ text: TwoStep.pourNext(body, last) }] }];
      poured += now.length; this.last = last;
      return callGemini({ ...ask, tell: undefined, system: board, contents: base, calm: true, prefer: CLAUDE, skip: undefined });
    },
  };
}

// 설정 화면의 "맞춤 지시" + 학생별 학습 기억장(취향·약점·배운 개념·최근 공부 주제)
const MEM_KIND = { style: '취향', weak: '약점', done: '배운 개념', note: '메모' };
function memoryPrompt(memory) {
  if (!memory || typeof memory !== 'object') return '';
  const items = (Array.isArray(memory.items) ? memory.items : [])
    .filter(m => m && typeof m.text === 'string' && m.text.trim())
    .slice(0, 20)
    .map(m => `- [${MEM_KIND[m.kind] || '메모'}] ${m.text.trim().slice(0, 80)}`);
  const recent = (Array.isArray(memory.recent) ? memory.recent : [])
    .filter(r => r && typeof r.title === 'string' && r.title.trim())
    .slice(0, 6)
    .map(r => r.title.trim().slice(0, 40));
  if (!items.length && !recent.length) return '';
  const body = [...items, ...(recent.length ? [`- [최근 공부한 주제] ${recent.join(', ')}`] : [])].join('\n').slice(0, 1400);
  return `\n\nSTUDENT MEMORY (remembered from earlier lessons; adapt naturally without announcing "according to my memory", respect preferences, and gently watch out for listed weak spots):\n${body}`;
}
const about = (profile, memory = null) => (profile?.trim()
  ? `\n\nABOUT THE STUDENT (written by the student in their settings; adapt your level, pace and style to it):\n${String(profile).slice(0, 2000)}`
  : '') + memoryPrompt(memory);
function shelfQueryOf(contents) {
  if (!Array.isArray(contents)) return '';
  const clean = m => (m?.parts ?? [])
    .map(p => String(p?.text ?? ''))
    .filter(t => t && t !== CONTINUE_TEXT && !t.startsWith('【'))
    .join(' ');
  const users = contents.filter(m => m?.role === 'user').map(clean).filter(Boolean);
  if (!users.length) return '';
  return users.length === 1 ? users[0] : `${users[0]} ${users.at(-1)}`;
}

// 학생에게 그대로 보여 줘도 되는 오류. 이것이 아닌 오류는 서버 기록에만 남기고 화면에는 정해 둔 말을 보낸다
const sayable = (text, status = 500) => Object.assign(new Error(text), { status, say: true });
const MAX_BODY_BYTES = 32 * 1024 * 1024;   // AI가 한 번에 받는 크기(32MB)와 같게. 폰 사진은 원본 그대로 와서 25MB로는 넉 장에서 막혔다
async function readBody(req, maxBytes = MAX_BODY_BYTES) {
  let chunks = [], total = 0;
  for await (const c of req) {
    total += c.length;
    if (total <= maxBytes) { chunks.push(c); continue; }
    chunks = [];                             // 넘친 요청은 간직하지 않고 흘려보내기만 한다. 도중에 끊으면 화면이 까닭 대신 '연결 끊김'을 받는다
    if (total > maxBytes * 4) break;         // 끝없이 보내는 것은 끊는다
  }
  if (total > maxBytes) throw sayable('보낸 사진이나 글이 너무 커요. 사진을 줄이거나 새 수업에서 다시 물어봐 주세요.', 413);
  return Buffer.concat(chunks).toString();
}
const readJson = async (req, maxBytes = MAX_BODY_BYTES) => {
  const raw = await readBody(req, maxBytes);
  try { return (req.json = JSON.parse(raw)); }
  catch { throw sayable('잘못된 JSON 요청이에요.', 400); }
};

// ── 접속 코드: 서버가 와이파이에 열려 있어서, 카페 같은 공용 와이파이에서 남이 내 Gemini 키로 쓰지 못하게 막는다.
// 이 컴퓨터(localhost)는 그냥 통과. 태블릿 등 다른 기기는 처음 한 번 6자리 코드를 넣으면 1년간 기억한다.
// 코드는 access-code.txt에 있고, 지우면 새 코드가 생긴다 (그러면 기기마다 다시 넣어야 한다).
// ponytail: 일반 http라 같은 와이파이에서 엿보면 코드가 보일 수 있다. 밖에서도 쓰게 되면 https(터널 등)로 바꿀 것
const CODE_FILE = join(__dirname, 'access-code.txt');
// 시험용 사이트처럼 코드를 렌더 설정에서 정해 두고 싶을 때만 TUTOR_ACCESS_CODE를 쓴다 (평소엔 비워 둠)
const ACCESS_CODE = (process.env.TUTOR_ACCESS_CODE || '').trim() || (await readFile(CODE_FILE, 'utf8').catch(() => '')).trim() || String(randomInt(100000, 1000000));
if (!IS_SELFTEST) await writeFile(CODE_FILE, ACCESS_CODE).catch(() => {});
const isLocalHostHeader = req => {
  const h = String(req.headers.host || '').trim().toLowerCase().replace(/:\d+$/, '');
  return !h || h === 'localhost' || h === '127.0.0.1' || h === '[::1]';
};
const isProxied = req => Boolean(
  req.headers['cf-connecting-ip'] || req.headers['cf-ray'] || req.headers['x-forwarded-for'] || req.headers['x-forwarded-host'] || req.headers['forwarded']
);
const isLocal = req => !isProxied(req) && isLocalHostHeader(req) && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
const clientIp = req => String(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress;
const same = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
// 요청 주소를 읽는 곳은 여기 하나: 로그인 검사(gate)와 기능 찾기가 늘 같은 글자를 본다
const pathOf = req => { try { return new URL(req.url, 'http://localhost').pathname; } catch { return ''; } };
// 접속 코드는 계정이 없는 곳(시험 사이트)에서만 통한다. 계정이 있으면 로그인만 받는다
const hasCode = req => !CLOUD && (req.headers.cookie || '').split(/;\s*/).some(c => c.startsWith('tutor_code=') && same(c.slice(11), ACCESS_CODE));
const fails = new Map();   // 기기(IP)별 틀린 횟수: 5번 틀리면 15분 잠근다
const lanUrls = () => Object.values(networkInterfaces()).flat()
  .filter(n => n?.family === 'IPv4' && !n.internal).map(n => `http://${n.address}:${PORT}`);
const LOGIN = (msg, lang = 'ko', T = teller(lang)) => `<!DOCTYPE html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${lang === 'ko' ? '드로터' : 'Drawtor'}</title><style>body{font:18px system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;margin:0;background:#fffcf4;color:#1e293b}
form{display:grid;gap:12px;padding:28px;border:1px solid #e6dfcf;border-radius:14px;background:#fff;max-width:320px}input,button{font:inherit;padding:10px 12px;border-radius:8px;border:1px solid #cbd5e1}
input{letter-spacing:.3em;text-align:center}button{background:#1e293b;color:#fff;border:0}p{margin:0;font-size:15px;color:#64748b}.err{color:#dc2626}</style></head>
<body><form method="post" action="/login"><strong>${lang === 'ko' ? '드로터' : 'Drawtor'}</strong><p>${T`컴퓨터의 튜터 화면 ⚙️ 설정에 있는 접속 코드 6자리를 넣어 주세요.`}</p>
${msg ? `<p class="err">${msg}</p>` : ''}<input name="code" ${/^\d+$/.test(ACCESS_CODE) ? 'inputmode="numeric" ' : ''}autocomplete="off" maxlength="${Math.max(6, ACCESS_CODE.length)}" autofocus required><button>${T`들어가기`}</button></form></body></html>`;
// ── 계정(아이디): cloud-config.json(수파베이스 주소·공개 키)이 있으면 어디서든 로그인해서 쓴다 (렌더·터널·태블릿).
// 수업 기록은 화면이 수파베이스에 직접 저장하고, 서버는 "초대받아 로그인한 사람인지"만 확인한다.
// 시험용 사이트는 TUTOR_NO_CLOUD=1로 계정(수파베이스)을 끄고 접속 코드로만 들어간다 (진짜 수업 기록과 섞이지 않게)
const CLOUD = process.env.TUTOR_NO_CLOUD ? null : JSON.parse(await readFile(join(__dirname, 'cloud-config.json'), 'utf8').catch(() => 'null'));
const tokens = new Map();   // 확인된 로그인 토큰 → { until, createdAt } (질문마다 수파베이스에 묻지 않게)
// 이 시각(2026-12-27 01:30 KST) 이후 새로 가입한 계정은 무료 제미나이 키를 거치지 않고 유료 모델(유료 제미나이 키 + Claude Haiku 5.5)만 사용한다
const PAID_ONLY_AFTER = Date.parse(process.env.TUTOR_PAID_ONLY_AFTER || '2026-12-26T16:30:00Z');
let lastPoke = 0;  // 수파베이스를 마지막으로 깨운 시각
async function signedIn(req) {
  const t = /^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1];
  if (!CLOUD || !t) return false;
  const hit = tokens.get(t);
  if (hit && hit.until > Date.now()) { req.uid = hit.uid; return true; }
  const r = await fetch(`${CLOUD.url}/auth/v1/user`, { headers: { apikey: CLOUD.key, authorization: `Bearer ${t}` } }).catch(() => null);
  if (!r?.ok) return false;
  const u = await r.json().catch(() => null);
  const ms = u?.created_at ? Date.parse(u.created_at) : 0;
  if (tokens.size > 500) tokens.clear();
  tokens.set(t, { until: Date.now() + 5 * 60_000, createdAt: Number.isFinite(ms) ? ms : 0, uid: u?.id });
  req.uid = u?.id;
  return true;
}
async function isPaidOnly(req) {
  if (isLocal(req) || hasCode(req)) return false;
  const t = /^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1];
  if (!CLOUD || !t) return false;
  let hit = tokens.get(t);
  if (!hit || hit.until <= Date.now()) {
    if (!(await signedIn(req))) return false;
    hit = tokens.get(t);
  }
  return Boolean(hit && hit.createdAt >= PAID_ONLY_AFTER);
}
// 관리자(API 비용 기록을 볼 수 있는 사람): 이 컴퓨터, 접속 코드로 들어온 기기(시험 사이트·태블릿), 또는 계정 주인(맨 처음 가입한 계정)
const owners = new Map();   // 로그인 토큰 → { owner, until }
// 관리자: 이 컴퓨터, 계정 없는 사이트(시험 사이트)의 접속 코드 사용자, 계정이 있는 사이트(라이브)에서는 주인 계정만
// (라이브에서 접속 코드를 받은 사람이 학생일 수도 있으므로 코드만으로는 관리자가 아니다)
async function isAdmin(req) {
  if (isLocal(req) || hasCode(req)) return true;
  const t = /^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1];
  if (!CLOUD || !t) return false;
  const hit = owners.get(t);
  if (hit && hit.until > Date.now()) return hit.owner;
  const r = await fetch(`${CLOUD.url}/rest/v1/rpc/is_owner`, {
    method: 'POST', headers: { apikey: CLOUD.key, authorization: `Bearer ${t}`, 'content-type': 'application/json' }, body: '{}',
  }).catch(() => null);
  const owner = Boolean(r?.ok && (await r.json().catch(() => false)) === true);
  if (owners.size > 200) owners.clear();
  owners.set(t, { owner, until: Date.now() + 5 * 60_000 });
  return owner;
}
// ── 계정 삭제(회원 탈퇴): 교재 파일 → 수업 → 로그인 계정 차례로 지운다. 하나라도 안 지워지면 멈추고 오류를 낸다 (지웠다고 잘못 말하지 않게. 다시 누르면 이어서 지운다).
// 로그인 계정까지 지우려면 렌더 환경 변수 SUPABASE_SERVICE_ROLE_KEY가 있어야 한다. 없으면 별명·학년·기억장만 비우고 deletedAuth: false로 알린다.
async function deleteAccount(token, { cloud = CLOUD, ask = fetch, serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim() } = {}) {
  const no = (status, error) => ({ status, ok: false, error });
  if (!cloud || !token) return no(401, '로그인이 필요해요.');
  const call = async (path, method = 'GET', body, key = '') => {
    const r = await ask(cloud.url + path, { method, headers: { apikey: key || cloud.key, ...(key.startsWith('sb_') ? {} : { authorization: `Bearer ${key || token}` }), 'content-type': 'application/json' }, ...(body && { body: JSON.stringify(body) }) });
    if (!r.ok) throw Object.assign(new Error(`수파베이스 ${method} ${path.split('?')[0].slice(0, 40)} ${r.status}`), { status: r.status });
    return r.text().then(x => (x ? JSON.parse(x) : null));
  };
  let u;
  try { u = await call('/auth/v1/user'); } catch (e) { if (e.status) return no(401, '로그인 확인에 실패했어요. 다시 로그인한 뒤 눌러 주세요.'); throw e; }
  if (!u?.id) return no(401, '계정 정보를 찾을 수 없어요.');
  // 주인은 '맨 처음 가입한 계정'으로 정해진다. 주인 계정이 지워지면 그다음 사람이 관리자가 되므로 여기서는 막는다
  if (await call('/rest/v1/rpc/is_owner', 'POST', {}) === true) return no(403, '사이트 주인 계정은 여기서 지울 수 없어요. 지우면 다른 사람이 관리자가 돼요.');
  const list = prefix => call('/storage/v1/object/list/books', 'POST', { prefix, limit: 1000, offset: 0 });
  for (let top; (top = await list(u.id))?.length;) {
    let gone = 0;
    for (const d of top) {
      const at = `${u.id}/${d.name}`, names = d.id ? [at] : ((await list(at)) ?? []).map(f => `${at}/${f.name}`);
      if (names.length) gone += (await call('/storage/v1/object/books', 'DELETE', { prefixes: names }))?.length ?? 0;
    }
    if (!gone) throw new Error('교재 파일이 지워지지 않음');
  }
  for (const t of ['lessons', 'guardians', 'reports']) await call(`/rest/v1/${t}?user_id=eq.${encodeURIComponent(u.id)}`, 'DELETE');
  const deletedAuth = Boolean(serviceKey) && await call(`/auth/v1/admin/users/${encodeURIComponent(u.id)}`, 'DELETE', null, serviceKey).then(() => true, e => (console.log('로그인 계정 삭제 실패:', e.message), false));
  const mine = Object.keys(u.user_metadata ?? {}).filter(k => k.startsWith('tutor_'));
  if (!deletedAuth && mine.length) await call('/auth/v1/user', 'PUT', { data: Object.fromEntries(mine.map(k => [k, null])) });
  return { ok: true, deletedAuth };
}
// ── AI 시험 입구(/ai): AI 도우미가 비밀번호 없이 사이트를 직접 써 보는 문. 늘 열려 있지만 열쇠가 있어야 한다 (사용자가 정함, 2026-12-24).
// 열쇠는 주인 컴퓨터의 홈 폴더 .whiteboard-tutor/ai-key.txt에만 있다. 아래 값은 열쇠의 지문(SHA-256)이라, 공개돼도 열쇠를 알아낼 수 없다.
// 열쇠가 새면 새로 만들어 지문을 바꾼다. 정식으로 열 때는 렌더 환경 변수 TUTOR_DISABLE_AI_DOOR=1로 입구를 닫는다.
// 횟수·모델 제한은 없다(사용자가 정함). 계정, 저장된 수업, 목소리, 관리자 화면은 못 쓴다
const AI_PATHS = ['/api/turn', '/api/plan', '/api/workbook/ask'], aiDoor = {
  print: process.env.TUTOR_DISABLE_AI_DOOR === '1'
    ? ''
    : (process.env.TUTOR_AI_DOOR_PRINT ?? 'b7883ae60997b97e17b0499284e5a4b5f2ca6c58c439806cd143ff6fa194a8c2'),
};
const fromAi = req => Boolean(req.headers['x-tutor-ai']);
const aiKeyOk = req => Boolean(aiDoor.print) && createHash('sha256').update(String(req.headers['x-tutor-ai'])).digest('hex') === aiDoor.print;
const aiMay = req => aiKeyOk(req) && req.method === 'POST' && AI_PATHS.includes(pathOf(req)) && Number(req.headers['content-length']) <= 20e6;

// ─── 일반 웹 이미지 검색 + 출처 남기기 (webphoto) ─────────────────────────────
// 우선순위: 1) SERPER_API_KEY (구글 웹 이미지) → 2) GOOGLE_CSE_KEY+CX → 3) BRAVE_SEARCH_API_KEY → 4) 위키백과/위키미디어 공용(무료 기본)
const WEBPHOTO_CACHE = new Map();
const WEBPHOTO_UA = 'WhiteboardTutor/1.0 (Educational Web Photo Search; +https://whiteboard-tutor-7zuh.onrender.com)';

function webPhotoSecret() {
  return createHash('sha256').update(`${CLAUDE_KEY || ''}:${ACCESS_CODE || ''}:drawtor-webphoto-v1`).digest();
}
function webPhotoSig(rawUrl) {
  return createHmac('sha256', webPhotoSecret()).update(String(rawUrl)).digest('base64url').slice(0, 22);
}
function webPhotoSigOk(rawUrl, sig) {
  if (!sig || typeof sig !== 'string') return false;
  const want = webPhotoSig(rawUrl);
  const a = Buffer.from(sig), b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}
function isSafePublicUrl(raw) {
  let u;
  try { u = new URL(String(raw)); } catch { return false; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
  const h = u.hostname.toLowerCase();
  if (!h || h === 'localhost' || h === '::1' || h.endsWith('.local') || h.endsWith('.internal')) return false;
  if (/^127\.|^10\.|^192\.168\.|^0\.|^169\.254\./.test(h)) return false;
  if (/^172\.(?:1[6-9]|2\d|3[01])\./.test(h)) return false;
  if (/^\[?(?:fe80|fc00|fd00|::1)/i.test(h)) return false;
  return true;
}
function hostLabel(rawUrl, fallback = '웹') {
  try { return new URL(rawUrl).hostname.replace(/^www\./, ''); } catch { return fallback; }
}
function packPhotoCandidate(item) {
  const url = String(item?.url || '').trim();
  if (!isSafePublicUrl(url)) return null;
  if (/\.(?:svg|ico|cur)(?:$|\?)/i.test(url)) return null;
  const sourceUrl = isSafePublicUrl(item?.sourceUrl) ? String(item.sourceUrl).trim() : url;
  const source = String(item?.source || '').trim() || hostLabel(sourceUrl);
  const title = String(item?.title || '').trim().slice(0, 120);
  const proxyUrl = `/img-proxy?u=${encodeURIComponent(url)}&s=${webPhotoSig(url)}`;
  return { url, proxyUrl, source: source.slice(0, 60), sourceUrl, title };
}

async function searchSerperImages(q, signal) {
  const key = (process.env.SERPER_API_KEY || '').trim();
  if (!key) return [];
  const r = await fetch('https://google.serper.dev/images', {
    method: 'POST',
    headers: { 'X-API-KEY': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ q, gl: 'kr', hl: 'ko', num: 6 }),
    signal,
  });
  if (!r.ok) return [];
  const j = await r.json();
  return (j.images || []).map(x => packPhotoCandidate({
    url: x.imageUrl, source: x.source || hostLabel(x.link), sourceUrl: x.link || x.imageUrl, title: x.title,
  })).filter(Boolean);
}

async function searchGoogleCseImages(q, signal) {
  const key = (process.env.GOOGLE_CSE_KEY || '').trim();
  const cx = (process.env.GOOGLE_CSE_CX || '').trim();
  if (!key || !cx) return [];
  const u = `https://www.googleapis.com/customsearch/v1?key=${encodeURIComponent(key)}&cx=${encodeURIComponent(cx)}&q=${encodeURIComponent(q)}&searchType=image&safe=active&num=6`;
  const r = await fetch(u, { signal });
  if (!r.ok) return [];
  const j = await r.json();
  return (j.items || []).map(x => packPhotoCandidate({
    url: x.link, source: x.displayLink || hostLabel(x.image?.contextLink), sourceUrl: x.image?.contextLink || x.link, title: x.title,
  })).filter(Boolean);
}

async function searchBraveImages(q, signal) {
  const key = (process.env.BRAVE_SEARCH_API_KEY || '').trim();
  if (!key) return [];
  const u = `https://api.search.brave.com/res/v1/images/search?q=${encodeURIComponent(q)}&safesearch=strict&count=6`;
  const r = await fetch(u, { headers: { 'X-Subscription-Token': key, Accept: 'application/json' }, signal });
  if (!r.ok) return [];
  const j = await r.json();
  return (j.results || []).map(x => packPhotoCandidate({
    url: x.properties?.url || x.thumbnail?.src, source: x.source || hostLabel(x.url), sourceUrl: x.url, title: x.title,
  })).filter(Boolean);
}

async function searchWikiPageImages(q, wikiLang, signal) {
  const u = `https://${wikiLang}.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(q)}&gsrlimit=5&prop=pageimages|info&inprop=url&pithumbsize=960&format=json&origin=*`;
  const r = await fetch(u, { headers: { 'User-Agent': WEBPHOTO_UA }, signal });
  if (!r.ok) return [];
  const j = await r.json();
  const pages = Object.values(j?.query?.pages || {}).sort((a, b) => (a.index ?? 99) - (b.index ?? 99));
  const label = wikiLang === 'ko' ? '위키백과' : 'Wikipedia';
  return pages.map(p => p?.thumbnail?.source ? packPhotoCandidate({
    url: p.thumbnail.source,
    source: `${label} (${p.title || q})`,
    sourceUrl: p.fullurl || `https://${wikiLang}.wikipedia.org/wiki/${encodeURIComponent(p.title || q)}`,
    title: p.title || q,
  }) : null).filter(Boolean);
}

async function searchWikimediaCommons(q, signal) {
  const u = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(q)}&gsrlimit=6&prop=imageinfo&iiprop=url|mime|extmetadata&iiurlwidth=960&format=json&origin=*`;
  const r = await fetch(u, { headers: { 'User-Agent': WEBPHOTO_UA }, signal });
  if (!r.ok) return [];
  const j = await r.json();
  const pages = Object.values(j?.query?.pages || {}).sort((a, b) => (a.index ?? 99) - (b.index ?? 99));
  const out = [];
  for (const p of pages) {
    const ii = p?.imageinfo?.[0];
    if (!ii || !/^image\/(?:jpeg|png|webp)$/i.test(ii.mime || '')) continue;
    const imgUrl = ii.thumburl || ii.url;
    const descUrl = ii.descriptionurl || ii.url;
    const lic = ii.extmetadata?.LicenseShortName?.value || '';
    const srcName = lic ? `Wikimedia Commons (${lic})` : 'Wikimedia Commons';
    const packed = packPhotoCandidate({ url: imgUrl, source: srcName, sourceUrl: descUrl, title: (p.title || '').replace(/^File:/i, '') });
    if (packed) out.push(packed);
  }
  return out;
}

async function searchWebPhoto(query, queryEn = '', outerSignal = null) {
  const q = String(query || '').trim();
  const qEn = String(queryEn || '').trim();
  if (!q && !qEn) return { candidates: [], provider: '' };
  const cacheKey = `${q.toLowerCase()}|${qEn.toLowerCase()}`;
  const hit = WEBPHOTO_CACHE.get(cacheKey);
  if (hit && Date.now() - hit.at < 30 * 60_000) return hit.data;

  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 6500);
  const sig = outerSignal ? AbortSignal.any([outerSignal, ac.signal]) : ac.signal;
  const dedupe = arr => {
    const seen = new Set();
    return arr.filter(x => { if (seen.has(x.url)) return false; seen.add(x.url); return true; }).slice(0, 4);
  };

  let candidates = [];
  let provider = '';
  try {
    // 1. 일반 웹 이미지 검색 API (키가 설정된 경우 우선 사용)
    if (process.env.SERPER_API_KEY) {
      candidates = await searchSerperImages(q || qEn, sig).catch(() => []);
      if (candidates.length) provider = 'Google Web Images';
    }
    if (!candidates.length && process.env.GOOGLE_CSE_KEY && process.env.GOOGLE_CSE_CX) {
      candidates = await searchGoogleCseImages(q || qEn, sig).catch(() => []);
      if (candidates.length) provider = 'Google Custom Search';
    }
    if (!candidates.length && process.env.BRAVE_SEARCH_API_KEY) {
      candidates = await searchBraveImages(q || qEn, sig).catch(() => []);
      if (candidates.length) provider = 'Brave Image Search';
    }
    // 2. 무료 웹 백과/공용 저장소 자동 폴백 (키 없이도 바로 동작 + 검색 결과 부족 시 보완)
    if (!candidates.length) {
      const pool = [];
      if (q) pool.push(...await searchWikiPageImages(q, 'ko', sig).catch(() => []));
      if (pool.length < 2 && (qEn || q)) pool.push(...await searchWikiPageImages(qEn || q, 'en', sig).catch(() => []));
      if (pool.length < 2) pool.push(...await searchWikimediaCommons(qEn || q, sig).catch(() => []));
      candidates = dedupe(pool);
      if (candidates.length) provider = 'Wikipedia / Wikimedia';
    } else {
      candidates = dedupe(candidates);
    }
  } finally {
    clearTimeout(timer);
  }
  const data = { candidates, provider };
  if (candidates.length) {
    if (WEBPHOTO_CACHE.size >= 200) WEBPHOTO_CACHE.delete(WEBPHOTO_CACHE.keys().next().value);
    WEBPHOTO_CACHE.set(cacheKey, { at: Date.now(), data });
  }
  return data;
}

// 들어와도 되면 true. 아니면 코드 입력 화면(또는 401)을 보내고 false
async function gate(req, res, lang = 'ko') {
  const T = teller(lang), path = pathOf(req);
  // 입구로 들어온 화면은 다른 권한(이 컴퓨터, 접속 코드, 로그인)이 있어도 입구에서 되는 것만 된다
  if (fromAi(req)) return aiMay(req) || (res.writeHead(401, { 'content-type': 'text/plain; charset=utf-8' }).end('AI 시험 입구의 열쇠가 없거나 틀렸거나, 입구에서는 안 되는 일이에요.'), false);
  if (isLocal(req) || hasCode(req)) return true;
  // 계정을 쓰면: 화면 파일은 누구나 받고(로그인 창이 화면 안에 있다), 질문·목소리(/api)는 로그인해야 쓴다
  if (CLOUD) {
    if (!path.startsWith('/api/') || await signedIn(req)) return true;
    return res.writeHead(401, { 'content-type': 'text/plain; charset=utf-8' }).end(T.err`로그인이 필요해요. 페이지를 새로 고쳐 다시 로그인해 주세요.`), false;
  }
  const ip = clientIp(req), f = fails.get(ip) ?? { n: 0, until: 0 };
  const page = (msg, status = 200) => res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' }).end(LOGIN(msg, lang));
  if (req.method === 'POST' && path === '/login') {
    const code = (new URLSearchParams(await readBody(req, 16 * 1024)).get('code') || '').trim();
    if (f.until > Date.now()) return page(T`여러 번 틀려서 잠시 잠겼어요. 15분 뒤에 다시 해 주세요.`, 429), false;
    if (same(code, ACCESS_CODE)) {
      fails.delete(ip);
      const secure = String(req.headers['x-forwarded-proto'] || '').toLowerCase() === 'https' ? '; Secure' : '';
      res.writeHead(303, { location: '/', 'set-cookie': `tutor_code=${ACCESS_CODE}; Max-Age=31536000; Path=/; HttpOnly; SameSite=Lax${secure}` }).end();
      return false;
    }
    if (++f.n >= 5) Object.assign(f, { n: 0, until: Date.now() + 15 * 60_000 });
    if (fails.size > 2000) fails.clear();
    fails.set(ip, f);
    await new Promise(ok => setTimeout(ok, 1000));
    return page(T`코드가 달라요. 다시 확인해 주세요.`, 401), false;
  }
  if (path.startsWith('/api/')) return res.writeHead(401, { 'content-type': 'text/plain; charset=utf-8' }).end(T.err`접속 코드가 필요해요. 페이지를 새로 고쳐 주세요.`), false;
  return page(''), false;
}

// ── 자동 프로그램 막기 (pageguard.mjs): 로그인한 회원의 AI·목소리 요청만 본다. 이 컴퓨터, 접속 코드, AI 시험 입구(/ai)는 그대로 지나간다
const guard = pageGuard(), OLD_PAGE_UNTIL = Date.parse('2027-01-01T03:00:00Z');      // 이때까지는 화면 표를 모르는 예전 화면(새로 고치지 않은 탭)도 받아 준다
const watched = (req, path) => Boolean(CLOUD && req.uid && !fromAi(req) && req.method === 'POST' && (AI_PATHS.includes(path) || path === '/api/tts' || path === '/api/page'));
const pageOf = req => req.headers['x-tutor-page'] ?? (Date.now() < OLD_PAGE_UNTIL ? undefined : '');
const stopNoted = new Map();
function stopReply(req, res, path, { stop, wait = 0 }, T) {
  const sec = Math.max(1, Math.ceil(wait / 1000)), key = `${stop} ${String(req.uid).slice(0, 8)}`;
  if (stop !== 'page' && !(Date.now() - stopNoted.get(key) < 60_000)) { if (stopNoted.size > 500) stopNoted.clear(); stopNoted.set(key, Date.now()); console.log(`자동 사용으로 보여 멈춤 (${stop}): 계정 ${String(req.uid).slice(0, 8)}`); }
  const text = stop === 'outside' ? T.err`드로터 화면에서만 쓸 수 있어요. 사이트를 열고 다시 해 주세요.`
    : stop === 'driver' ? T.err`자동으로 움직이는 브라우저에서는 수업을 할 수 없어요. 평소 쓰는 브라우저에서 열어 주세요.`
    : stop === 'page' ? T.err`사이트가 새 버전으로 바뀌었어요. 화면을 새로 고친 뒤 다시 해 주세요.`
    : stop === 'still' ? T.err`한동안 화면을 누르지 않아서 잠깐 멈췄어요. '다시 시도'를 누르면 바로 이어져요.`
    : T.err`질문이 쉬지 않고 이어져서 잠깐 멈췄어요. ${sec}초 뒤에 '다시 시도'를 눌러 주세요.`;
  req.resume();                                         // 보내던 사진을 끝까지 받아야 화면이 이 답을 읽는다
  res.writeHead(stop === 'page' ? 409 : stop === 'outside' || stop === 'driver' ? 403 : 429, { 'content-type': path === '/api/tts' ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-tutor-stop': stop, ...(wait && { 'retry-after': String(sec) }) });
  res.end(path === '/api/tts' ? JSON.stringify({ error: text }) : text);
}

// ── 화면 보호 머리말(CSP): 이 사이트가 쓰는 곳에서 온 프로그램·그림·소리만 돌게 한다.
// 여기 적지 않은 곳에서 온 것은 브라우저가 막는다(2026-12-31부터). 새 바깥 주소를 쓰면 여기에도 더하고, 막힌 것은 서버 기록의 '화면 보호 규칙이 막은 것'에서 본다.
const CDN = 'https://cdn.jsdelivr.net';
const cspRules = nonce => [`default-src 'self'`, `script-src 'self' 'nonce-${nonce}' ${CDN}/npm/katex@0.16.11/ ${CDN}/npm/pdfjs-dist@3.11.174/ ${CDN}/npm/@supabase/supabase-js@2.121.0/`,
  `style-src 'self' 'unsafe-inline' ${CDN} https://fonts.googleapis.com`, `font-src 'self' data: ${CDN} https://fonts.gstatic.com`, `img-src 'self' data: blob: https:`, `media-src 'self' data: blob:`,
  `connect-src 'self' data: blob: ${CDN}${CLOUD ? ` ${CLOUD.url} ${CLOUD.url.replace(/^http/, 'ws')}` : ''}`, `worker-src 'self' blob:`, `child-src 'self' blob:`, `frame-src 'none'`, `manifest-src 'self'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'self'`, 'report-uri /csp-report'].join('; ');
// 첫 주소(/)로 온 사람에게 홈페이지를 보일까: 로그인은 브라우저 안에만 남아서, 수업 화면이 적어 둔 표시(tutor_in)를 보고 정한다.
// 표시가 없는데 로그인돼 있으면(예전부터 쓰던 기기, 구글에서 막 돌아옴) home.html 맨 위의 짧은 프로그램이 /?login으로 넘긴다
const wantsHome = req => pathOf(req) === '/home' || (pathOf(req) === '/' && Boolean(CLOUD) && !isLocal(req) && !/[?&]login\b/.test(req.url) && !/(?:^|;\s*)tutor_in=1/.test(req.headers.cookie || ''));
function sendPage(res, html, headers = {}) {
  const nonce = randomBytes(16).toString('base64');
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', 'content-security-policy': cspRules(nonce), ...headers });
  res.end(html.replace(/<script(?=>)/g, `<script nonce="${nonce}"`));
}
// 브라우저가 보내는 알림: 어느 규칙이 어느 사이트에서 걸렸는지만 한 번씩 적는다 (주소의 뒷부분과 화면 내용은 안 적음)
const cspSeen = new Set();
function noteCsp(raw) {
  let r = {};
  try { r = JSON.parse(raw)?.['csp-report'] ?? {}; } catch { return ''; }
  const rule = String(r['effective-directive'] || r['violated-directive'] || '').split(' ')[0], from = String(r['blocked-uri'] || '');
  let where = from;
  try { const u = new URL(from); where = /^https?:$/.test(u.protocol) ? u.origin : u.protocol; } catch {}
  const line = `${rule} ← ${where}`.replace(/[^\w\s:/.←-]/g, '').slice(0, 90);
  if (!rule || cspSeen.has(line) || cspSeen.size >= 40) return '';
  cspSeen.add(line);
  return line;
}

const failLine = (res, text) => res.end(JSON.stringify({ cmd: 'error', text }) + '\n');
async function failFrom(res, r, lockedModel = '', lang = 'ko') {
  const T = teller(lang), ko = lang === 'ko';
  const t = await r.text();
  let msg = t;
  try { const j = JSON.parse(t); msg = (Array.isArray(j) ? j[0] : j).error.message; } catch {}
  console.log(`${lockedModel === CLAUDE ? 'Claude' : 'Gemini'} 오류 ${r.status}: ${msg}`);
  const end = text => res.lines ? failLine(res, text) : res.end(text);                 // 이미 줄로 보내기 시작했으면 오류도 한 줄로
  if (!res.lines) res.writeHead(r.status, { 'content-type': 'text/plain; charset=utf-8' });
  if (lockedModel && (r.status === 429 || BUSY.includes(r.status))) {
    return end(r.status === 429
      ? T.err`잠깐 사이 요청이 많았어요. 1분쯤 뒤에 다시 시도해 주세요.`
      : T.err`지금 선생님 서버가 잠시 붐벼요. 잠시 후 다시 시도해 주세요.`);
  }
  if (lockedModel === CLAUDE) return end(T.err`지금 답을 만들지 못했어요 (오류 ${r.status}). 잠시 후 다시 시도해 주세요.`);
  end(BUSY.includes(r.status)
    ? T.err`지금 선생님 서버가 잠시 붐벼요. 잠시 후 다시 시도해 주세요.`
    : T.err`답을 만드는 중 문제가 생겼어요 (오류 ${r.status}). 잠시 후 다시 시도해 주세요.`);
}

// 모델 이름이 실제로 있는지 시작할 때 확인한다. 없는 예비 모델로 넘어가면 404만 나기 때문.
async function checkModels() {
  if (!KEY) return;
  const st = await Promise.all([MODEL, ...FALLBACKS].map(m =>
    fetch(`${GEMINI_BASE}/v1beta/models/${m}`, { headers: { 'x-goog-api-key': KEY } }).then(r => r.status, () => 0)));
  if (st[0] === 404) console.log(`⚠️ 주 모델 ${MODEL}을(를) 찾을 수 없어요. GEMINI_MODEL을 확인하세요.`);
  const missing = FALLBACKS.filter((_, i) => st[i + 1] === 404);
  FALLBACKS = FALLBACKS.filter((_, i) => st[i + 1] !== 404);
  console.log(`예비 모델: ${FALLBACKS.join(', ') || '없음'}${missing.length ? ` (없어서 뺌: ${missing.join(', ')})` : ''}`);
  if (hasHybrid()) {
    const fs = await fetch(`${GEMINI_BASE}/v1beta/models/${MODEL}`, { headers: { 'x-goog-api-key': FREE_KEY } }).then(r => r.status, () => 0);
    console.log(fs === 200 ? '무료 키 연결됨 (무료 우선 → 한도 시 유료 자동 전환)' : `⚠️ 무료 키(GEMINI_FREE_API_KEY) 확인 필요 (${fs}) — 문제 시 유료 키로 자동 전환`);
  }
  if (CLAUDE_KEY) {   // 모델 이름만 묻는 공짜 요청으로 키가 맞는지 본다
    const s = await fetch(`${CLAUDE_BASE}/v1/models/${CLAUDE}`, { headers: CLAUDE_HEADERS }).then(r => r.status, () => 0);
    console.log(s === 200 ? `${CLAUDE} 연결됨` : `⚠️ ${CLAUDE} 연결 안 됨 (${s}). ANTHROPIC_API_KEY를 확인하세요.`);
  }
}

if (process.argv.includes('--selftest')) {
  const ev = parts => `data: ${JSON.stringify({ candidates: [{ content: { parts } }] })}\r\n\r\n`;
  const sse = ev([{ text: '먼저 풀어보자 {"cmd":"thought"}', thought: true }])
    + ev([{ text: '```json\n{"cmd":"speak","text":"괄호 {가} 들어간 \\"말\\""}\n{"cmd":"wri' }])
    + ev([{ text: 'te","id":"a","html":"x"}\nnot json\n[\n  {\n    "cmd": "clear"\n  }' }])   // 여러 줄 + 배열
    + ev([{ text: '\n]\n```' }]);
  const chunks = sse.match(/[\s\S]{1,7}/g);            // SSE 이벤트가 중간에서 잘려 와도 되는지
  const out = [];
  for await (const c of commands(chunks)) out.push(c.cmd);
  // 부호가 하나씩 틀린 줄도 뜻대로 읽고, 뒤 수업을 삼키지 않는지 (모두 실제로 온 모양)
  const badLines = ['{"cmd":"speak","text":"양변을 $a$로 나눠요.",["point":[{"say":"$\\frac{b}{a}$","id":"e1","part":"\\frac{b}{a}"}]}', '{"cmd":"speak","text":"좌변을 봐요.","point":[{"say":"방정식",id":"q1","part":"|x^2-4|=k"}]}',
    '{"cmd":"latex","id":"e4","col":"main","tex":"x = 3 \\quad (\\text{실수})" color":"blue"}', '{"cmd":"speak","text":"모두 구했어요!","point":[{"say":"x = 3","id":"e7"}}', '{"cmd":"speak","text":"양수예요.","point":[{"say">"6 > 0","id":"e7","part":"6 > 0"}]}',
    '{"cmd":"speak","text":"그래서 "공통근"이라고 해요."}', '{"cmd":"speak","text":"이차함수예요.","$l1$":{"say":"(0, -4)","id":"g1","part":[0,-4]},"with":{"id":"e1"}}', '{"cmd":"mark","id":"q1","do":[{"under":"구하는 것"}]}', '{"cmd":"await"}'];
  const mended = []; for await (const c of commands((ev([{ text: badLines.join('\n') }]) + `data: {"candidates":[{"finishReason":"STOP"}]}\n\n`).match(/[\s\S]{1,9}/g))) mended.push(c);
  const lineOk = mended.length === badLines.length && [0, 1, 3, 4, 6].every(i => mended[i].point?.[0]?.id && mended[i].point[0].say) && mended[0].point[0].part === '\\frac{b}{a}' && mended[1].point[0].part === '|x^2-4|=k' && mended[2].color === 'blue' && mended[2].tex.includes('\\text{실수}')
    && mended[4].point[0].say === '6 > 0' && mended[5].text === '그래서 "공통근"이라고 해요.' && mended[7].do[0].under === '구하는 것' && mended[6].point[0].with.id === 'e1';
  if (!lineOk) console.log('line fail', JSON.stringify(mended));
  // 형식 밖에 그냥 적은 글: 말이 하나도 없는 차례면 말로 바꾸고, 말이 있으면 예전처럼 버린다
  const loose = async t => { const o = []; for await (const c of commands(ev([{ text: t }]).match(/[\s\S]{1,9}/g))) o.push(`${c.cmd}:${c.text ?? c.tone ?? ''}`); return o.join('|'); };
  const looseOk = await loose('3과 5는 곱이 $\\frac{30}{2}$라서 안 맞아요.\n{"cmd":"trap","html":"곱 12"}\n{"cmd":"await"}') === 'write:trap|speak:3과 5는 곱이 $\\frac{30}{2}$라서 안 맞아요.|await:'
    && await loose('{"speak":"다시 볼까요?"}\n{"cmd":"await"}') === 'speak:다시 볼까요?|await:' && await loose('학생에게 물어보자\n{"cmd":"speak","text":"몇일까요?"}\n{"cmd":"await"}') === 'speak:몇일까요?|await:' && await loose('Okay.\n{"cmd":"await"}') === 'await:';
  if (!looseOk) console.log('loose fail');
  const picInfo = {}, pics = []; for await (const c of commands(ev([{ text: '{"cmd":"speak","text":"봐요."}\n<svg viewBox="0 0 9 9"><style>.a{fill:red}</style><path d="M0 0"/></svg>\n{"id":"g2","svg":"<svg/>"}\n{"cmd":"svg","id":"g3","svg":"<svg/>"}\n{"svg":"<svg/>"}\n{"note":"가"}\n{"cmd":"await"}' }]).match(/[\s\S]{1,9}/g), picInfo)) pics.push(`${c.cmd}${c.id ?? ''}`);
  const picOk = pics.join() === 'speak,svgg1,svgg2,svgg3,svgg4,await' && picInfo.saved === 3 && picInfo.odd.join() === 'note';
  if (!picOk) console.log('pic fail', pics.join(), picInfo.saved, picInfo.odd);
  // 읽지 않은 식에는 읽는 말을 붙이고, 이미 읽은 식·첫말·함정 메모는 그대로 둔다
  const rd = reader(), readOut = [{ cmd: 'speak', text: '판별식을 볼게요.' }, { cmd: 'latex', tex: 'D = b^2 - 4ac' }, { cmd: 'speak', text: '칠판에 적어 볼게요' }, { cmd: 'roadmap', active: 1 }, { cmd: 'latex', tex: '\\begin{aligned} D &= 4b^2 - 4ac \\\\ &= \\boxed{4(b^2 - ac)} \\end{aligned}' },
    { cmd: 'speak', text: '양변을 4로 나누면, $\\frac{D}{4} = b^2 - ac$가 돼요.' }, { cmd: 'latex', tex: '\\dfrac{D}{4} = b^2 - ac' }, { cmd: 'speak', text: '$b - 3 = 0$이고 $c = 0$이 돼요.' }, { cmd: 'latex', tex: '\\begin{aligned} b - 3 &= 0 \\\\ c &= 0 \\end{aligned}' }, { cmd: 'speak', text: '계산이 쉬워졌죠.' }, { cmd: 'write', id: 'w', tone: 'trap', html: '⚠️ $4ac$가 아니라 $ac$' }, { cmd: 'speak', text: '$4ac$가 아니라 $ac$인 걸 조심해요.', point: { say: '조심', id: 'w' } }, { cmd: 'await' }].flatMap(c => rd.push(c)).concat(rd.end());
  const readOk = readOut.map(c => c.cmd).join() === 'speak,speak,latex,speak,roadmap,latex,speak,latex,speak,latex,speak,speak,write,await' && readOut[8].text === '$b - 3 = 0$이고 $c = 0$이 돼요.' && readOut[1].text === '$D = b^2 - 4ac$.' && readOut[3].text === '칠판에 적어 볼게요. $D = 4b^2 - 4ac$, $= 4(b^2 - ac)$.' && readOut[6].text.endsWith('가 돼요.') && readOut[11].text.endsWith('조심해요.') && !readOut[11].point;
  if (!readOk) console.log('read fail', JSON.stringify(readOut));
  // 계속 503이면: 주 모델 3번 + 예비 모델마다 2번 시도하고, 마지막 오류 내용을 읽을 수 있어야 한다.
  // 생각 수준은 요청한 값이 주 모델에만 들어가야 한다.
  const seen = [];
  globalThis.fetch = async (url, init) => { seen.push([url, init.body]); return new Response('{"error":{"message":"busy"}}', { status: 503 }); };
  const r = await callGemini({ system: PLANNER, contents: [], thinking: 'high' });
  const last = seen.at(-1) ?? [];
  const retryOk = seen.length === 3 + 2 * FALLBACKS.length && last[0].includes(FALLBACKS.at(-1)) && r.status === 503 && (await r.text()).includes('busy')
    && seen[0][1].includes('"thinkingLevel":"high"') && seen[3][1].includes('"thinkingLevel":"high"') && !last[1].includes('thinkingLevel')
    && seen[0][1].includes('HIDDEN THINKING') && seen[3][1].includes('HIDDEN THINKING') && !last[1].includes('HIDDEN THINKING');   // 생각 줄이기 지시는 생각하는 모델에만
  // Hydrogen 한도(429) → 기다리지 않고 바로 다음 모델(Helium)로, 다음 요청은 처음부터 그 모델로
  const used = [];
  globalThis.fetch = async url => {
    const m = url.split('/models/')[1].split(':')[0];
    used.push(m);
    return m === MODEL ? new Response('{"error":{"code":429,"details":[{"violations":[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier","quotaValue":"7"}]},{"retryDelay": "30s"}]}}', { status: 429 }) : new Response('ok');
  };
  const a = await callGemini({ system: SYSTEM, contents: [], thinking: 'medium' });
  const b = await callGemini({ system: SYSTEM, contents: [], thinking: 'medium' });
  const quotaOk = a.ok && b.ok && used.join() === [MODEL, FALLBACKS[0], FALLBACKS[0]].join() && resting.get(MODEL) - Date.now() > 25_000
    && a.model === FALLBACKS[0];
  // 화면에서 고른 모델부터 시도한다. 모르는 이름은 무시하고 원래 순서대로.
  used.length = 0;
  const c = await callGemini({ system: SYSTEM, contents: [], thinking: 'low', prefer: FALLBACKS.at(-1) });
  await callGemini({ system: SYSTEM, contents: [], thinking: 'low', prefer: 'no-such-model' });
  const preferOk = c.model === FALLBACKS.at(-1) && used.join() === [FALLBACKS.at(-1), FALLBACKS[0]].join();
  const reviewOk = REVIEW_NOTES || !/cmd\\?"?:\\?"result/.test(buildTurnSystem('lecture', '', '') + buildTurnSystem('tutor', '', ''));
  if (!reviewOk) console.log('review prompt not stripped');
  // 풀이 스타일: 정석은 스킬 규칙을 덧붙이지 않고, 둘 다/실전은 모드에 맞는 지시 + 정확도 규칙이 들어간다. 모르는 값은 정석.
  const L = (st, m = 'lecture') => buildTurnSystem(m, '', '', false, false, st);
  const styleOk = !L('standard').includes('EXAM SHORTCUTS') && L('nope') === L('standard') && L(undefined) === L('standard')
    && L('both').includes('정석 + 실전') && L('both').includes('EXAM SHORTCUTS') && L('fast').includes('실전 위주')
    && L('both', 'tutor').includes('After the student reaches the final answer') && !L('both', 'tutor').includes('this same turn, add a short')
    && planStylePrompt('standard') === '' && planStylePrompt('fast').includes('SHORTCUT CHECK')
    && !buildWorkbookSystem('explain', '', 'standard').includes('정석 답과 같음') && buildWorkbookSystem('explain', '', 'both').includes('정석 답과 같음')
    && buildWorkbookSystem('tiki', '', 'fast').includes('정석 검산');
  if (!styleOk) console.log('style prompt check failed');
  // 배우는 범위(course.mjs): 기본은 교육과정대로(모르는 값도), 넓게는 이름표를 달아 덧붙인다. 학년은 목록에 있는 것만. 풀이 스타일 지시가 대학 내용을 먼저 권하지 않는다
  const cs = scopePrompt(), wd = scopePrompt('wide', '고1'), htmlGrades = (await readFile(join(__dirname, 'index.html'), 'utf8')).includes(`[${GRADES.map(g => `'${g}'`).join(', ')}]`);
  const scopeOk = cs === scopePrompt('x', '없는 학년') && cs.includes('배우는 범위: 교육과정대로') && !cs.includes('더 넓게 보기') && wd.includes('더 넓게 보기') && wd.endsWith('질문의 과목을 따른다.') && wd.includes('학생의 학년: 고1') && !cs.includes('학생의 학년:')
    && buildTurnSystem('lecture', '', '', false, false, 'both', false, false, cs).includes(cs) && buildWorkbookSystem('explain', '', 'fast', false, cs).includes(cs) && !/테일러|로피탈/.test(L('both') + L('fast') + buildWorkbookSystem('explain', '', 'both')) && htmlGrades;
  if (!scopeOk) console.log('scope prompt check failed');
  // 질문 뒤 한마디: 실전 풀이 말은 실전 스타일에만, 대학생이면 대1 방법으로. 첫 줄에 적는 과목은 넓게 배우기에선 "나중에 보여 줄 것"을 적는다. 순서표에는 대1~대4가 다 있다
  const N = (...a) => scopeNote(...a), noteScopeOk = N().startsWith(SCOPE_TAG) && !N('course', 'standard').includes('⚡') && N('course', 'both').includes('⚡') && N('wide', 'fast').includes('더 넓게 보기') && N('course', 'standard', '대2').includes('이 학생은 대2') && !N('course', 'standard', '고2').includes('이 학생은')
    && [scopeLine('course', 'standard'), scopeLine('wide', 'both')].every(l => JSON.parse(l.match(/\{.*\}/)[0]).cmd === 'scope') && ['대1', '대2', '대3', '대4'].every(g => cs.includes(`\n${g} `) && GRADES.includes(g));
  if (!noteScopeOk) console.log('scope note check failed');
  const modeOk = buildTurnSystem('lecture', '', '').includes('TEACHING MODE: LECTURE')
    && buildTurnSystem('tutor', '', '').includes('TEACHING MODE: 1:1 TUTORING')
    && buildTurnSystem('', '', '').includes('TEACHING MODE: 1:1 TUTORING')
    && buildTurnSystem('lecture', '', '', false, true).includes('THE STUDENT CUT IN') && !buildTurnSystem('tutor', '', '', false, true).includes('THE STUDENT CUT IN')
    && !buildTurnSystem('lecture', '', '').includes('THE STUDENT CUT IN')
    && buildTurnSystem('tutor', '', '', true).includes('FIRST TURN') && !buildTurnSystem('tutor', '', 'notes', true).includes('FIRST TURN')
    && !buildTurnSystem('lecture', '', '', true).includes('FIRST TURN');
  // 교재 위치: 제미나이 형식 [ymin, xmin, ymax, xmax]·[y, x] → 화면 형식 {x, y, w, h}·x, y + 잘못된 좌표 차단
  const wb = await sanitizeWorkbookResult({
    target_box: [100, 50, 300, 450],
    problem_marks: [
      { kind: 'circle', box: [210, 120, 240, 300] },
      { kind: 'underline', box: ['ymin', 'xmin', 'ymax', 'xmax'] },
      { kind: 'check', box: {} },
    ],
    graph_overlays: [
      { kind: 'dot', at: [400, 235] },
      { kind: 'dot', at: ['y', 'x'] },
      { kind: 'dashed', from: [300, 235], to: [480, 235] },
      { kind: 'dashed', from: [300, 235] },
      { kind: 'polyline', points: [[10, 20], [30, 40]] },
      { kind: 'polyline', points: [[10, 20]] },
      { kind: 'measure', from: [200, 100], to: [200, 300], label: '6' },
      { kind: 'right_angle', at: [200, 100], from: [100, 100], to: [200, 300] },
      { kind: 'right_angle', at: [200, 100], from: [100, 100] },
      { kind: 'angle', at: [200, 300], from: [200, 100], to: [100, 100], label: '60^\\circ' },
      { kind: 'tick', from: [200, 100], to: [100, 100], count: 2 },
      { kind: 'circle', at: [200, 200], to: [200, 280] },
      { kind: 'circle', at: [200, 200] },
      { kind: 'arrow', from: [100, 100], to: [180, 180] },
    ],
    callouts: [{ from_box: { x: 1, y: 2, w: 60, h: 30 }, lines: [{ text: 'a' }] }],
    steps: [{ text: 's' }], solution: '풀이',
  }, 'tiki');
  const [d, l2, pl] = wb.graph_overlays;
  // 손풀이 순서: beats 안의 표시는 그 말의 순번을 달고 나온다 (빈 토막이 빠지면 순번도 당겨진다)
  const hand = await sanitizeWorkbookResult({
    beats: [{ say: '구하는 건 넓이', marks: [{ say: '넓이', kind: 'underline', box: [100, 100, 120, 200] }] }, { say: '' },
      { say: '정답은 3번', marks: [{ say: '3번', kind: 'pick', box: [500, 300, 520, 320] }, { kind: 'cross', box: ['x'] }], point: [{ say: '3번', box: [500, 300, 520, 320] }, { say: '정답', box: [1, 1, 30, 30] }], steps: [1] }],
    callouts: [{ beat: 3, from_box: [1, 2, 30, 60], lines: [{ text: 'a' }] }], steps: [{ text: 's', circle: true }],
  }, 'explain');
  const dup = await sanitizeWorkbookResult({ steps: [{ math_latex: 'x = \\frac{1+3}{2}' }], callouts: [{ from_box: [1, 2, 30, 60], lines: [{ math_latex: 'x=\\frac{1+3}{2}', text: '축' }] }] }, 'explain');
  const aimText = (await sanitizeWorkbookResult({ beats: [{ say: 'a', marks: [{ kind: 'circle', text: ' 10 N ', box: [1, 2, 30, 60] }] }], steps: [{ text: 's' }] }, 'explain')).problem_marks[0]?.text;   // 표시할 글자가 화면까지 간다
  const handOk = hand.problem_marks.map(m => m.kind + m.beat + m.say).join() === 'underline0넓이,pick13번' && hand.callouts[0].beat === 1 && wb.callouts[0].beat === undefined && wb.problem_marks[0].beat === undefined
    && dup.callouts.length === 0 && dup.problem_marks[0].kind === 'circle' && hand.steps[0].circle === true && hand.beats[1].point.length === 1 && buildWorkbookSystem('explain', '', 'standard').includes('"marks"');
  if (!handOk) console.log('hand-solving fail', JSON.stringify(hand));
  const boxOk = JSON.stringify(wb.target_box) === '{"x":50,"y":100,"w":400,"h":200}'
    && wb.problem_marks.length === 1 && wb.problem_marks[0].box.x === 120 && wb.problem_marks[0].box.h === 30 && aimText === '10 N'
    && wb.graph_overlays.length === 9
    && d.x === 235 && d.y === 400 && l2.y1 === 300 && l2.y2 === 480 && l2.x2 === 235 && pl.points.join() === '20,10,40,30'
    && wb.graph_overlays.map(g => g.kind).join() === 'dot,dashed,polyline,measure,right_angle,angle,tick,circle,arrow'
    && wb.graph_overlays[7].x === 200 && wb.graph_overlays[7].x2 === 280
    && SYSTEM.includes('"cmd":"mark"') && SYSTEM.includes('"cmd":"figure"')
    && wb.callouts[0].from_box.x === 1 && wb.solution === '';
  // 교재 자동 모델 순서도 주 모델(Hydrogen) 우선인지 확인
  resting.clear();
  used.length = 0;
  globalThis.fetch = async url => { used.push(url.split('/models/')[1].split(':')[0]); return new Response('{}'); };
  const wbModel = await callGeminiJson({ system: '', contents: [] });
  const wbModelOk = wbModel.model === MODEL && used[0] === MODEL;
  // 직접 고른 모델은 429가 나도 다른 모델로 넘어가지 않아야 한다 (자동일 때만 넘어감)
  used.length = 0;
  globalThis.fetch = async url => {
    const m = url.split('/models/')[1].split(':')[0];
    used.push(m);
    return m === MODEL ? new Response('{"error":{"code":429}}', { status: 429 }) : new Response('{}');
  };
  const lockedStream = await callGemini({ system: SYSTEM, contents: [], thinking: 'low', prefer: MODEL });
  const lockedJson = await callGeminiJson({ system: '', contents: [], modelPrefer: MODEL });
  const noFallbackOk = lockedStream.status === 429 && lockedJson.status === 429 && used.every(m => m === MODEL) && used.length === 2;
  // 직접 고른 모델이 1분 횟수만 넘쳤으면 기다렸다 같은 모델에 다시 묻고, 하루치를 다 썼으면 바로 알린다
  used.length = 0; const prev38Lim = learnedLimits.get('gemini-3.8-flash'), told = [], mock = globalThis.fetch, over = (id, s) => new Response(`{"error":{"code":429,"details":[{"violations":[{"quotaId":"${id}","quotaValue":"5"}]},{"retryDelay": "${s}s"}]}}`, { status: 429 });
  globalThis.fetch = async () => (used.push(1) === 1 ? over('GenerateRequestsPerMinutePerProjectPerModel-FreeTier', 0.05) : new Response('{}'));
  const minuteOk = (await callGemini({ system: SYSTEM, contents: [], thinking: 'low', prefer: 'gemini-3.8-flash', tell: o => told.push(o) })).ok && used.length === 2 && told.some(o => o.stage === 'limit' && o.sec === 1);
  used.length = 0; globalThis.fetch = async () => (used.push(1), over('GenerateRequestsPerDayPerProjectPerModel-FreeTier', 0.05));
  const spent = await callGemini({ system: SYSTEM, contents: [], thinking: 'low', prefer: 'gemini-3.8-flash', tell: () => {} }); let line = '';
  await failFrom({ lines: true, end: s => { line = s; } }, spent, 'gemini-3.8-flash');
  const limitOk = minuteOk && used.length === 1 && /잠깐 사이 요청이 많았어요/.test(line) && !/3\.8 Flash|Claude|Haiku/i.test(line);
  resting.clear(); if (prev38Lim) learnedLimits.set('gemini-3.8-flash', prev38Lim); else learnedLimits.delete('gemini-3.8-flash'); globalThis.fetch = mock;
  // 메뉴에서 고른 Helium·3.6 Flash는 그 모델만 쓴다
  used.length = 0;
  await callGemini({ system: SYSTEM, contents: [], thinking: 'low', prefer: 'gemini-helium' });
  await callGeminiJson({ system: '', contents: [], modelPrefer: 'gemini-helium' });
  await callGemini({ system: SYSTEM, contents: [], thinking: 'low', prefer: 'gemini-3.6-flash' });
  const heliumOk = used.join() === 'gemini-helium,gemini-helium,gemini-3.6-flash';
  // Claude: 보내는 모양(역할·그림·PDF·생각 수준·기억시킬 앞부분), 받은 답(생각은 버리고 글만), 토큰 수, 끝난 이유, 붐빔(529)
  let cl, clAns = '{"cmd":"speak","text":"답은 2예요."}\n{"cmd":"await"}';
  globalThis.fetch = async (url, init) => {
    cl = { url, ...JSON.parse(init.body) };
    const d = (index, delta) => ({ type: 'content_block_delta', index, delta });
    const evs = [{ type: 'message_start', message: { model: CLAUDE, usage: { input_tokens: 30, cache_read_input_tokens: 900, cache_creation_input_tokens: 70, output_tokens: 1 } } }, { type: 'ping' }, d(0, { type: 'thinking_delta', thinking: '{"cmd":"thought"}' }), d(0, { type: 'signature_delta', signature: 'x' }),
      ...clAns.match(/[\s\S]{1,9}/g).map(text => d(1, { type: 'text_delta', text })), { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { input_tokens: null, output_tokens: 50, output_tokens_details: { thinking_tokens: 20 } } }, { type: 'message_stop' }];
    return new Response(new Blob([evs.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('')]).stream());
  };
  const clR = await callGemini({ system: buildTurnSystem('lecture', '', ''), thinking: 'medium', prefer: CLAUDE, contents: [
    { role: 'user', parts: [{ text: '문제' }, { text: '' }, { inlineData: { mimeType: 'image/png', data: 'AA' } }, { inlineData: { mimeType: 'application/pdf', data: 'BB' } }] }, { role: 'model', parts: [{ text: '{"cmd":"await"}' }] }] });
  const clInfo = {}, clOut = [];
  for await (const c of commands(clR.body.pipeThrough(new TextDecoderStream()), clInfo)) clOut.push(c.cmd);
  const clSent = cl, clU = clInfo.usage;
  // 자세히 쓰라는 안내는 Claude 강의의 첫 질문에만, 수업 메모 바로 앞에 붙는다
  const noteOf = async mode => { await callGemini({ system: '', thinking: 'medium', prefer: CLAUDE, contents: lectureNote([{ role: 'user', parts: [{ text: '문제' }] }], mode) }); return cl.messages[0].content.map(c => (c.text === CLAUDE_NOTE ? 'C' : c.text === LECTURE_NOTE ? 'L' : 'q')).join(''); };
  const teach = ['계절이 왜 생기는지 초등학생도 알기 쉽게 알려줘', '삼투압이 뭔지 설명해줘', '달 모양은 왜 매일 바뀌어 보여요?', '뉴턴 제2법칙 설명해줘', '화산은 왜 폭발해?', '동물 세포랑 식물 세포는 뭐가 달라?', '미분이 뭐야?', '로그란?', '벡터의 내적이 왜 필요한지 개념 설명해줘', '적분 기초부터 알려줘', '정적분값은 원래함수의 높이차란게 무슨말이야?'];
  const solve = ['sin 30°는?', '0!은 왜 1이야?', '이 문제를 풀어 설명해줘', '어떤 행렬의 n제곱 쉽게 구하는 방법', '1부터 100까지 더하면 얼마인지 알려줘', '미분 간단히 요약해줘', 'that이랑 what 차이가 뭐야?'];
  const st1 = conceptStage([{ role: 'user', parts: [{ text: '미분이 뭐야?' }] }], 'lecture', false);
  const st2 = conceptStage([{ role: 'user', parts: [{ text: '미분이 뭐야?' }] }, { role: 'model', parts: [{ text: '{"cmd":"speak","text":"x"}\n{"cmd":"chapter","part":1,"total":2}' }] }, { role: 'user', parts: [{ text: CONTINUE_TEXT }, { text: rangeNote('en', 'course', 'standard') }] }], 'lecture', false);
  const st0 = conceptStage([{ role: 'user', parts: [{ text: '미분이 뭐야?' }] }], 'tutor', false);
  const cn1 = lectureNote([{ role: 'user', parts: [{ text: '미분이 뭐야?' }] }], 'lecture').at(-1).parts.at(-1).text === CONCEPT_NOTE;
  const cn2 = lectureNote([{ role: 'user', parts: [{ text: '미분이 뭐야?' }] }, { role: 'model', parts: [{ text: '{"cmd":"chapter","part":1,"total":2}' }] }, { role: 'user', parts: [{ text: CONTINUE_TEXT }] }], 'lecture').at(-1).parts.at(-1).text === `${CONCEPT_PART2_NOTE}\n이 수업의 주제: "미분이 뭐야?". 2부의 식·오해·예제는 모두 이 주제의 것이다.`;
  const intentRouterOk = conceptStage([{ role: 'user', parts: [{ text: '삼차함수 비율관계가 도대체 감이 안 잡혀' }] }], 'lecture', false, 'CONCEPT') === 1 && lectureNote([{ role: 'user', parts: [{ text: '삼차함수 비율관계가 도대체 감이 안 잡혀' }] }], 'lecture', false, 'CONCEPT').at(-1).parts.at(-1).text === CONCEPT_NOTE && conceptStage([{ role: 'user', parts: [{ text: '미분이 뭐야?' }] }], 'lecture', false, 'QUICK') === 0 && lectureNote([{ role: 'user', parts: [{ text: 'sin 30°는 얼마야?' }] }], 'lecture', false, 'QUICK').at(-1).parts.at(-1).text === QUICK_NOTE && isConcept('로피탈 정리 써도 되는 조건이 자꾸 헷갈려') && isConcept('0으로 왜 못 나눠?') && isConcept('귀류법 쓰는 이유가 궁금해') && isConcept('조건부확률이 왜 그냥 교집합 확률이랑 달라?') && isConcept('sin이랑 cos 그래프 차이가 뭐야?') && lectureNote([{ role: 'user', parts: [{ text: '피타고라스 정리 한 줄로 요약해줘' }] }], 'lecture', false, null).at(-1).parts.at(-1).text === QUICK_NOTE && claudeNotes([{ text: '미분이 뭐야?' }, { text: LECTURE_NOTE }], 'PROBLEM').join() === [CLAUDE_NOTE, LECTURE_NOTE].join()
    && (() => {
      const p1 = parseLessonPlan('```json\n{"intent":"CONCEPT","subject":"social","parts":2,"visual":"econ","keywords":["수요탄력성","미분"],"plan":"수요곡선 기울기에서 탄력성으로 연결","trap":"기울기와 탄력성 혼동 금지"}\n```');
      const p2 = parseLessonPlan('{"intent":"CONCEPT","subject":"math","parts":1,"visual":"none","keywords":["0으로 나누기"],"plan":"곱셈 역연산 모순 설명","trap":""}');
      const p3 = parseLessonPlan('{"intent":"CONCEPT","subject":"history","parts":1,"visual":"diagram","keywords":["갑오개혁"],"plan":"전개 흐름 정리","trap":""}');
      const pCounsel = { intent: 'COUNSELING', subject: null, parts: 1, visual: 'none', keywords: [], plan: '', trap: '' };
      const pFastQuick = fastLessonPlan([], 'sin 30°랑 cos 60° 값 한 줄로 간단히 요약해줘', '');
      const pFastProb = fastLessonPlan([], '이차함수 y=x^2-4x+3과 직선 y=x-1로 둘러싸인 넓이를 구해줘', '');
      const pFastPrac = fastLessonPlan([], '엑셀 VLOOKUP 실무 화면 보여줘', '');
      const pFastConcept = fastLessonPlan([], '정적분값은 원래함수의 높이차란게 무슨말이야?', '');
      const pFastZero = fastLessonPlan([], '0으로 왜 못 나눠?', '');
      const pBody = lessonPlanBody('0으로 왜 못 나눠?', { subject: 'math' });
      return p1?.intent === 'CONCEPT' && p1.subject === 'social' && p1.visual === 'graph' && p1.keywords.length === 2
        && p3?.visual === 'svg'
        && pFastQuick?.intent === 'QUICK' && pFastQuick.visual === 'none'
        && pFastProb?.intent === 'PROBLEM' && pFastProb.visual === 'graph' && pFastProb.subject === 'math'
        && pFastPrac?.intent === 'PRACTICAL' && pFastPrac.visual === 'excelboard'
        && pFastConcept === null && pFastZero === null
        && pBody.thinking?.type === 'disabled' && pBody.temperature === undefined && pBody.max_tokens <= 150
        && emptyPicture({ cmd: 'graph_add', id: 'g1', sliders: [] }) === true
        && emptyPicture({ cmd: 'graph_add', id: 'g1', shade: [{ f: 'x-1', g: 'x^2-4x+3', from: 1, to: 4 }] }) === false
        && emptyPicture({ cmd: 'graph_add', id: 'g1', slider: { n: 40 } }) === false
        && emptyPicture({ cmd: 'graph_add', id: 'g1', axis: [{ x: [1, 3], label: 'h' }] }) === false
        && emptyPicture({ cmd: 'graph_add', id: 'g1', sweep: { name: 'k', to: [2, 1] } }) === false
        && !VALID_CMDS.has('trap_note_placeholder') && VALID_CMDS.has('graph_add') && VALID_CMDS.has('excel_step')
        && lessonDesignNote(p1).includes('추천 시각화: graph') && lessonDesignNote(p1).includes('주의할 오개념·함정: 기울기와 탄력성 혼동 금지')
        && lessonDesignNote(pCounsel) === ''
        && conceptStage([{ role: 'user', parts: [{ text: '수요 탄력성 미분' }] }], 'lecture', false, p1) === 1
        && conceptStage([{ role: 'user', parts: [{ text: '0으로 왜 못 나눠?' }] }], 'lecture', false, p2) === 0
        && conceptStage([{ role: 'user', parts: [{ text: '컴활 1급 어디부터 어떤 순서로 공부하면 좋을까요?' }] }], 'lecture', false, pCounsel) === 0
        && lectureNote([{ role: 'user', parts: [{ text: '컴활 1급 어디부터 어떤 순서로 공부하면 좋을까요?' }] }], 'lecture', false, pCounsel).at(-1).parts.at(-1).text === COUNSELING_NOTE
        && claudeNotes([{ text: '컴활 1급 공부 순서 알려줘' }, { text: LECTURE_NOTE }], pCounsel).join() === COUNSELING_NOTE
        && pictureMissing([{ role: 'user', parts: [{ text: '수요 탄력성' }] }], [{ cmd: 'speak', text: '설명할게요' }], [], 'lecture', 'social', p1.visual) === true
        && pictureMissing([{ role: 'user', parts: [{ text: '컴활 1급 공부 순서' }] }], [{ cmd: 'speak', text: '상담해 드릴게요' }], [], 'lecture', 'it_coding', pCounsel.visual) === false
        && pictureMissing([{ role: 'user', parts: [{ text: '삼각형 넓이' }] }], [{ cmd: 'speak', text: '설명할게요' }], [], 'lecture', 'math', 'none') === false;
    })();
  // 2부는 1부의 개념에 붙들고(안내글의 예시가 한 단원에 쏠리지 않게), 학생이 되물으면 맞는 말인지부터 본다
  // 수업 크기: 설계 AI가 무엇이라고 하든 배우겠다는 질문은 두 편, 까닭·뜻 하나는 예제까지 있는 한 편, 짧게 해 달라는 말과 값·공식은 짧게
  const sizeOf = (t, intent, parts = 1, book = false) => { const p = fastLessonPlan([], t) ?? sizePlan({ intent, parts, visual: 'graph' }, t, book); return p.intent === 'CONCEPT' ? p.parts : p.intent[0]; };
  const every = (list, want, ...said) => list.every(t => said.every(([i, n]) => { const got = sizeOf(t, i, n), ok = got === want; if (!ok) console.log('lesson size fail', t, i, n, got); return ok; }));
  const sizeOk = every(['삼각함수 그래프 그리는 법 알려줘', '선형대수 처음부터', '벡터의 내적 개념 설명해줘', '귀납법 원리 설명해줘', '적분 기초부터 알려줘', 'how to graph a sine function'], 2, ['CONCEPT', 1], ['CONCEPT', 2], ['QUICK', 1], ['PROBLEM', 1])
    && every(['삼각함수 설명해줘', 'tan함수의 역함수 구하는 법', '삼차함수 비율관계가 도대체 감이 안 잡혀', '왜 0으로 못 나누는지 자세히 알려줘'], 2, ['CONCEPT', 1], ['CONCEPT', 2])
    && every(['0으로 왜 못 나눠?', '로그가 뭐야?', '순열이랑 조합 차이가 뭐야?', '근의 공식이 왜 그렇게 돼?'], 1, ['CONCEPT', 1], ['QUICK', 1]) && every(['미분이 뭐야?', '피타고라스 정리가 왜 성립하는 거야?'], 2, ['CONCEPT', 2])
    && every(['로그가 뭐야? 한 줄로', '로그가 뭐야? 간단하게 말해줘', '허수 뜻만 알려줘', '벡터가 뭔지 한마디로'], 'Q', ['CONCEPT', 1], ['CONCEPT', 2], ['PROBLEM', 1]) && every(['근의 공식이 뭐야?', '원주율 값이 뭐야?', '임진왜란이 언제 일어났어?'], 'Q', ['QUICK', 1])
    && every(['다음 중 옳은 것을 고르고 개념을 설명해줘', '이 문제 처음부터 알려줘', '순환소수를 분수로 바꾸는 법 알려줘', '√2가 무리수임을 증명해줘'], 'P', ['PROBLEM', 1])
    && sizeOf('3,4쪽 설명해 줘', 'CONCEPT', 1, true) === 1 && sizeOf('이 쪽 개념 설명해 줘', 'CONCEPT', 1, true) === 2 && sizePlan(null, '미분이 뭐야?') === null
    && lectureNote([{ role: 'user', parts: [{ text: '0으로 왜 못 나눠?' }] }], 'lecture', false, { intent: 'CONCEPT', parts: 1 }).at(-1).parts.at(-1).text === CONCEPT_ONE_NOTE && !CONCEPT_ONE_NOTE.includes('"cmd":"chapter"') && CONCEPT_ONE_NOTE.includes('"id":"q1"');
  if (!sizeOk) console.log('lesson size fail');
  const hist2 = [{ role: 'user', parts: [{ text: '【배우는 범위 · 고2】' }, { text: '미분계수가 뭔지\n처음부터 알려줘' }] }, { role: 'model', parts: [{ text: '{"cmd":"roadmap","steps":["① 한 점의 기울기","② 간격 줄이기"],"active":0}\n{"cmd":"chapter","part":1,"total":2}' }] }];
  const talk = (text, more = []) => [...hist2, { role: 'user', parts: [{ text }, ...more] }];
  const topicOk = lessonTopic(hist2).includes('이 수업의 주제: "미분계수가 뭔지 처음부터 알려줘" · 1부에서 알려 준 수업 지도: ① 한 점의 기울기 → ② 간격 줄이기') && !/구분구적|정적분|무한 쪼개/.test(CONCEPT_NOTE + CONCEPT_PART2_NOTE)
    && asksBack(talk('그럼 x=0에서도 0 아닌가요?')) && asksBack(talk('【고른 부분 · 칠판】 식 【질문】 이거 왜요?', [{ text: '왜요?' }])) && !asksBack(talk(CONTINUE_TEXT)) && !asksBack(talk('【배우는 범위】')) && !asksBack(hist2) && !asksBack([{ role: 'user', parts: [{ text: '0도 양수 아닌가요?' }] }])
    && [['맞아요, 그렇게 보이죠.', '그렇게 보이죠.'], ['네, 정말 맞아요! 그런데 여기를 볼까요?', '그런데 여기를 볼까요?'], ['네, 맞아요.', ''], ['정답이에요. 그래서 3이에요.', '3이에요.'], ['맞아요라고 하기엔 아직 일러요.', '맞아요라고 하기엔 아직 일러요.'], ['맞는 부분도 있어요. 여기는요.', '맞는 부분도 있어요. 여기는요.'], ['네, 그렇게 볼 수도 있어요.', '네, 그렇게 볼 수도 있어요.']].every(([a, b]) => noYes(a) === b);
  if (!topicOk) console.log('topic fail', lessonTopic(hist2));
  const conceptRuleOk = topicOk && !/일상 속 친숙한|1부 비유|3~5개|2개 이상/.test(CONCEPT_NOTE + CONCEPT_PART2_NOTE) && CONCEPT_NOTE.includes('억지 일상 비유') && CONCEPT_NOTE.includes('상황에 맞게') && CONCEPT_PART2_NOTE.includes('그림 개수에 제한을 두지 말고') && !PLANNER.includes('everyday analogy');
  const noteOk = await noteOf('lecture') === 'qCL' && await noteOf('tutor') === 'q' && teach.every(isConcept) && !solve.some(isConcept) && st1 === 1 && st2 === 2 && st0 === 0 && cn1 && cn2 && intentRouterOk && sizeOk && conceptRuleOk && claudeNotes([{ text: teach[0] }, { text: scopeNote() }, { text: LECTURE_NOTE }]).join() === CONCEPT_NOTE;
  await callGemini({ system: '', thinking: 'medium', prefer: CLAUDE, contents: [{ role: 'user', parts: [{ text: '-1≤x≤4에서 y=-x²\n- 조건 -3' }] }] });
  const minusOk = cl.messages[0].content[0].text === '−1≤x≤4에서 y=-x²\n- 조건 -3';
  clAns = '{"title":"문제 1"}';
  const clWb = await readJsonStream((await callGeminiJson({ system: '교재', modelPrefer: CLAUDE, contents: [{ role: 'user', parts: [{ text: '풀어 줘' }] }] })).body, () => {});
  globalThis.fetch = async () => new Response('{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}', { status: 529 });
  const claudeOk = noteOk && minusOk && clR.model === CLAUDE && clSent.url.endsWith('/v1/messages') && clSent.model === CLAUDE && clSent.output_config.effort === 'low' && !clSent.thinking && !cl.thinking && cl.output_config.effort === 'low' && clSent.messages.map(m => m.role).join() === 'user,assistant,user'
    && clSent.messages[0].content.map(c => c.type).join() === 'text,image,document' && clSent.system.length === 2 && clSent.system[0].cache_control && clSent.system[1].text.includes('HIDDEN THINKING') && clSent.system[1].text.endsWith(SAFE_RULE) && cl.system[0].text.endsWith(SAFE_RULE)
    && clOut.join() === 'speak,await' && clInfo.finishReason === 'STOP' && clInfo.modelVersion === CLAUDE && clU.promptTokenCount === 1000 && clU.cachedContentTokenCount === 900 && clU.candidatesTokenCount === 30 && clU.thoughtsTokenCount === 20
    && clWb.candidates[0].content.parts[0].text === clAns && cl.system.length === 1 && (await askClaude({ system: '', contents: [], thinking: 'low' })).status === 503
    && !modelOrder(uniq([MODEL, ...FALLBACKS]), '', []).all.includes(CLAUDE) && nextModel(uniq([MODEL, ...FALLBACKS]), CLAUDE, []) !== '';   // 자동에는 없고, 단추로 떠날 수는 있다
  // 위험 신호: 힘들다는 말은 잡고, 수학·과학 질문은 그대로 수업으로 보낸다
  const sadYes = ['죽고 싶어', '수학이고 뭐고 죽고싶다', '자해했어', '요즘 자살 생각이 나요', '살기 싫어', '아빠가 나를 때려요', '친구들한테 맞았어', '학교에서 왕따를 당하고 있어', '성추행 당했어'], sadNo = ['세포 자살이 뭐야?', '자살 유전자의 원리', '자살률 그래프를 해석해 줘', '전자해석학이 뭐야', '입자해석', '이거 맞고 있어?', '선생님이 맞았네요', '공을 때리면 운동량은?', '배고파 죽겠다 이 문제 풀어 줘', '학교폭력 실태 조사 표의 평균을 구해 줘', '살고 있는 세포'];
  const asks = text => [{ role: 'user', parts: [{ text }] }], sadOk = sadYes.every(t => inDanger(asks(t), 'ko')) && !sadNo.some(t => inDanger(asks(t), 'ko')) && !inDanger(asks('【고른 부분 · 교재】\n죽고 싶다\n【질문】\n이 글의 주제는?'), 'ko') && !inDanger(asks('【교재 쪽 3】 자살'), 'ko') && !inDanger([...asks('죽고 싶어'), { role: 'model', parts: [{ text: '{}' }] }, ...asks('미분이 뭐야?')], 'ko');
  if (!sadOk) throw new Error(`위험 신호 가리기 실패: 놓침 [${sadYes.filter(t => !inDanger(asks(t), 'ko'))}], 잘못 잡음 [${sadNo.filter(t => inDanger(asks(t), 'ko'))}]`);
  if (!claudeOk) console.log('claude fail', clOut, JSON.stringify(clInfo), JSON.stringify(clWb), clSent?.messages);
  // '다른 모델로 받기': 떠나온 모델의 다음 차례부터, 직접 고른 모델이어도 넘어가고, 떠나온 모델은 맨 뒤로. 단추를 안 누르면 순서 그대로
  resting.clear();
  used.length = 0;
  globalThis.fetch = async url => { used.push(url.split('/models/')[1].split(':')[0]); return new Response('{}'); };
  const heard = [], tell = o => heard.push(o);
  await callGemini({ system: SYSTEM, contents: [], thinking: 'low', skip: [MODEL], tell });
  await callGemini({ system: SYSTEM, contents: [], thinking: 'low', prefer: 'gemini-3.8-flash', skip: ['gemini-3.8-flash'] });
  await callGeminiJson({ system: '', contents: [], skip: [MODEL, FALLBACKS[0]] });
  const order = uniq([MODEL, ...FALLBACKS]);
  const swapOk = used.join() === [FALLBACKS[0], 'gemini-3.6-flash', FALLBACKS[1]].join() && heard[0].stage === 'ask' && heard[0].model === FALLBACKS[0] && heard[0].next === FALLBACKS[1]
    && modelOrder(order, '', [MODEL]).all.at(-1) === MODEL && modelOrder(order, '', []).all.join() === order.join() && modelOrder(order, '', ['no-such-model']).all.join() === order.join()
    && nextModel(order, MODEL, order) !== MODEL && nextModel(order, MODEL, order) !== '' && nextModel([MODEL], MODEL, []) === '';
  const starOk = SYSTEM.includes('"cmd":"roadmap"') && SYSTEM.includes('"cmd":"point"') && SYSTEM.includes('"tone":"cond|key|trap|summary"') && SYSTEM.includes('"cmd":"graph3d"') && SYSTEM.includes('"cmd":"graph3d_add"') && SYSTEM.includes('"cmd":"view3d"') && SYSTEM.includes('"cmd":"remember"') && PICTURES.has('graph3d')
    && memoryPrompt({ items: [{ kind: 'weak', text: '부호 실수' }], recent: [{ title: '미분' }] }).includes('[약점] 부호 실수') && memoryPrompt(null) === '';
  const uSnap = getUsageSnapshot();
  const usageOk = Array.isArray(uSnap.models) && uSnap.models.length >= 5 && uSnap.models.some(m => m.id === MODEL && m.hits429 >= 1 && m.dailyLimit === 7)
    && ['gemini-helium', 'gemini-3.6-flash'].every(id => uSnap.models.some(m => m.id === id));
  const openerCases = [
    ['자, 오늘은 $y=x^2$ 그래프 아래 넓이를 구해 볼게요.', '$y=x^2$ 그래프 아래 넓이를 구해 볼게요.'],
    ['안녕하세요~ 여러분! 미분이 왜 기울기일까요?', '미분이 왜 기울기일까요?'],
    ['좋아요, 이번엔 극한입니다.', '극한입니다.'],
    ['자 그럼 오늘은 리만 합!', '리만 합!'],
    ['자연수 n에 대해 생각해 봐요.', '자연수 n에 대해 생각해 봐요.'],
    ['오늘의 핵심은 넓이예요.', '오늘의 핵심은 넓이예요.'],
    ['안녕하세요!', '안녕하세요!'],
  ];
  const openerOk = openerCases.every(([a, b]) => stripOpener(a) === b);
  if (!openerOk) console.log('opener fail', openerCases.map(([a]) => stripOpener(a)));
  const said = async (beats, fig_points = {}, desc = '', ask = '', at = [170, 70, 230, 380]) => (await sanitizeWorkbookResult({ solution: '이차함수', fig_points, beats, target_box: at }, 'explain', { desc, ask })).beats;
  const s1 = await said([{ say: '여기 4번 꼭짓점을 기준으로 좌우가 포개지니까,' }, { say: '이 세로 직선이 대칭축이 돼요.' }]);
  const s2 = await said([{ say: '꼭짓점은 여기예요.', do: [{ ring: 'V' }] }, { say: '대칭축은 이 선이에요.', do: [{ line: 'VH', ext: true }] }], { V: 4, H: 9 });
  const s3 = await said([{ say: '점 P를 대칭축에 대해 옮겨요.', do: [{ ring: 'P' }] }], { P: 2 });
  // 그림을 아예 잊은 답: 점 번호표의 골이 꼭짓점. 다른 문제의 그림이거나 골이 둘이면 손대지 않는다
  const para = '그림(위치 [247, 104, 523, 343]): 1=선 끝 2=만나는 점 3=선 끝 4=골 5=선 끝 / 그림(위치 [700, 100, 900, 340]): 6=골 7=꼭대기';
  const forgot = [{ say: '이차함수의 꼭짓점과 최솟값을 구하려면 표준형으로 고쳐요.' }, { say: '그래프의 꼭짓점은 $(2, 3)$이고, 아래로 볼록해요.' }];
  const s4 = await said(forgot, {}, para, '꼭짓점이랑 대칭축도 표시해 주세요'), s5 = await said(forgot, {}, para, 'x축과 만나는 점은?');
  const s6 = await said(forgot, {}, para, '', [650, 70, 690, 380]), s7 = await said([{ say: '꼭짓점은 $(p, q)$로 읽어요.' }, { say: '대칭축은 $x=2$예요.' }], {}, para);
  // 축을 꼭짓점보다 먼저 말한 답, 축 자리에 점이 아닌 "x=2"를 적은 답, 이름으로 제대로 그은 답(그대로 둔다)
  const s8 = await said([{ say: '대칭축은 여기 $x = 2$가 되고,' }, { say: '꼭짓점은 4번 점인 $(2, 3)$이 됩니다.', do: [{ ring: 4 }] }], {}, para);
  const s9 = await said([{ say: '축은 여기예요.', do: [{ axis: 'x=2', label: 'x=2' }] }], {}, para), s10 = await said([{ say: '대칭축은 이 선이에요.', do: [{ line: 'VH', ext: true }] }], { V: 4, H: 2 }, para);
  const forgotOk = s4[0].do[0].ring === 4 && s4[1].do[0].pt === 4 && s4[1].do[0].label === '(2, 3)' && s4[1].do[1].axis === 4 && s4[1].do[1].label === 'x=2'
    && s5.flatMap(b => b.do).length === 2 && !s6.flatMap(b => b.do).length && s7[0].do.length === 1 && s7[1].do[0].label === 'x=2'
    && s8[0].do[0].axis === 4 && s8[0].do[0].label === 'x=2' && s8[1].do.length === 2 && s8[1].do[1].label === '(2, 3)' && s9[0].do.length === 1 && s9[0].do[0].axis === 4 && s10.flatMap(b => b.do).length === 1;
  if (!forgotOk) console.log('forgot fail', JSON.stringify([s4, s5, s6, s7, s8, s9, s10]));
  const saidOk = s1[0].do[0].ring === 4 && s1[1].do[0].axis === 4 && s1[0].say.startsWith('여기 이 꼭짓점을') && s2.flatMap(b => b.do).length === 2 && s3[0].do.length === 1;
  if (!saidOk) console.log('said fail', JSON.stringify([s1, s2, s3]));
  const hushCases = [
    ['그래프의 가장 낮은 4번 위치가 꼭짓점이에요.', '그래프의 가장 낮은 이 위치가 꼭짓점이에요.'],
    ['분홍색 3번 점에서 수선을 내려요.', '이 점에서 수선을 내려요.'],
    ['1번 점과 5번 점을 이으면 대각선이에요.', 'A 점과 C 점을 이으면 대각선이에요.'],
    ['점 4번을 보세요.', '이 점을 보세요.'],
    ['여기 꼭짓점인 점 4를 지나는 세로선을 그어요.', '여기 꼭짓점인 이 점을 지나는 세로선을 그어요.'],
    ['점 1과 점 5를 이으면, 점 5에서 직각이에요.', '점 A와 점 C를 이으면, 점 C에서 직각이에요.'],
    ['그래프 위의 점 3개와 점 (2, 3), 꼭짓점 2개, 점 2.5 근처', '그래프 위의 점 3개와 점 (2, 3), 꼭짓점 2개, 점 2.5 근처'],
    ['1번 문제에서 3번째 점은 2번 점화식과 달라요. 3번 점수!', '1번 문제에서 3번째 점은 2번 점화식과 달라요. 3번 점수!'],
  ];
  const hushOk = hushCases.every(([a, b]) => hushDots(a, { A: 1, C: 5 }) === b);
  if (!hushOk) console.log('hush fail', hushCases.map(([a]) => hushDots(a, { A: 1, C: 5 })));
  const rowsOk = fixRowBreaks('$\\begin{aligned}(x-1)(x-3) &< 0 \\ 1 < x &< 3\\end{aligned}$') === '$\\begin{aligned}(x-1)(x-3) &< 0 \\\\ 1 < x &< 3\\end{aligned}$'
    && fixRowBreaks('$\\begin{aligned}a &= b \\ c\\end{aligned}$') === '$\\begin{aligned}a &= b \\ c\\end{aligned}$';
  if (!rowsOk) console.log('rows fail');
  // 화면 쪽 글·식 고치기(mendkit.js)에서 KaTeX 없이 볼 수 있는 것: $ 짝, $ 없는 LaTeX, 식 속 < 기호, 괄호 짝
  await import('./mendkit.js');
  const M = globalThis.MendKit, mendCases = [
    [M.text("$x$가 $2$로 갈 때 3x-1$이 $5$로 간다는 것을 $\\varepsilon$과 엮어요."), "$x$가 $2$로 갈 때 $3x-1$이 $5$로 간다는 것을 $\\varepsilon$과 엮어요."],
    [M.text('$0으로 나눌 수 없어요'), '$0$으로 나눌 수 없어요'],
    [M.text('$속력 = \\frac{거리}{시간}$ 이에요.'), '$속력 = \\frac{거리}{시간}$ 이에요.'],
    [M.text('높이: f(x) = \\frac{1}{2}x'), '높이: $f(x) = \\frac{1}{2}x$'],
    [M.text('$\\frac{1}{2$ 이고 $x$'), '$\\frac{1}{2}$ 이고 $x$'],
    [M.html('<b>$0<x<3$</b> 에서 $f(x)<g(x)$'), '<b>$0&lt;x&lt;3$</b> 에서 $f(x)&lt;g(x)$'],
    [M.text('안쪽 막대 합 &lt; 실제 넓이 $S$ &lt; 바깥 막대 합. &amp;lt; &gt; &#60;'), '안쪽 막대 합 < 실제 넓이 $S$ < 바깥 막대 합. < > <'],
    [M.text('정지마찰력 f_s를, (x-1)^2 앞의 a_n>0'), '정지마찰력 $f_s$를, $(x-1)^2$ 앞의 $a_n>0$'], [M.text('my_file.js, user_id, https://a.com/x_1'), 'my_file.js, user_id, https://a.com/x_1'], [M.pre('f_max=3'), 'f_{\\mathrm{max}}=3'],
    [M.text('넓이는 $S = 84 \\text{ (단, $a>0$)}$ 입니다.'), '넓이는 $S = 84 \\text{ (단, }a>0 \\text{)}$ 입니다.'], [M.text('$\\text{축 $x=2$}$'), '$\\text{축 }x=2$'], [M.text('$x가 5$로, $속도 v$'), '$x$가 $5$로, $속도 v$'],
    [M.balance('\\{3,3(x)}'), '\\{3,3(x)\\}'], [M.balance('\\left( x+1'), '\\left( x+1\\right.'], [M.pre('농도 10%'), '농도 10\\%'],
    [M.rebox('\\begin{aligned} a &= 4+3 \\\\ &= 7 \\end{aligned}', '\\boxed{7}'), '\\begin{aligned} a &= 4+3 \\\\ &= \\boxed{7} \\end{aligned}'], [M.rebox('A=\\begin{pmatrix}1&2\\\\ 3&\\frac12\\end{pmatrix}', 'A=\\boxed{\\begin{pmatrix}1&2\\\\[2mm]3&\\dfrac12\\end{pmatrix}}'), 'A=\\boxed{\\begin{pmatrix}1&2\\\\[2mm]3&\\dfrac12\\end{pmatrix}}'], [M.rebox('x=13', '\\boxed{3}') + M.rebox('a=1', 'T=\\boxed{1}') + M.rebox('x=3', 'x=3'), ''], [M.readable('\\frac{1}{2}mv^2'), '1/2mv²'],
    [M.once('S=24-4\\pi=\\boxed{24-4\\pi}'), 'S= \\boxed{24-4\\pi}'], [M.once('x=2+1=\\boxed{3}') + M.once('x=\\boxed{3}'), 'x=2+1=\\boxed{3}x=\\boxed{3}'],
  ];
  const mendOk = mendCases.every(([a, b]) => a === b);
  if (!mendOk) console.log('mend fail', mendCases.filter(([a, b]) => a !== b));
  // 긴 수업 줄이기: 앞부분은 학생 기록 하나로, 최근 것은 그대로, 지금 문제 사진은 남기고, 경계는 몇 번에 한 번만 움직인다
  const img = d => ({ inlineData: { mimeType: 'image/png', data: d } });
  const mk = n => Array.from({ length: n }, (_, i) => i % 2
    ? { role: 'model', parts: [{ text: [JSON.stringify({ cmd: 'speak', text: `말${i}` }), JSON.stringify({ cmd: 'svg', id: `d${i}`, svg: '<svg>' + 'x'.repeat(500) + '</svg>', caption: `그림${i}` }), JSON.stringify({ cmd: 'latex', id: `e${i}`, tex: 'a^2' }), JSON.stringify({ cmd: 'point', id: 'e1' })].join('\n') }] }
    : { role: 'user', parts: i === 0 ? [{ text: '문제 풀어 줘' }, img('OLD')] : i === 4 ? [{ text: '새 문제' }, img('NEW')] : [{ text: i % 4 ? CONTINUE_TEXT : `답${i}` }] });
  const h20 = mk(20), c20 = compactHistory(h20), c21 = compactHistory(mk(21)), c19 = compactHistory(mk(19));
  const note = c20[0].parts[0].text;
  const compactOk = compactHistory(mk(8)).length === 8 && c20[0].role === 'user' && c20[1].role === 'model'
    && c20.slice(1).every((m, k) => m === h20[h20.length - c20.length + 1 + k])
    && note.includes('학생: 문제 풀어 줘') && note.includes('선생님: 말1') && note.includes('칠판[e1] 수식: a^2') && note.includes('칠판[d1] 그림: 그림1')
    && !note.includes('<svg') && !note.includes('계속 설명') && !note.includes('point')
    && c20[0].parts.length === 2 && c20[0].parts[1].inlineData.data === 'NEW'
    && JSON.stringify(c20[0]) === JSON.stringify(c21[0]) && JSON.stringify(c19[0]) === JSON.stringify(c20[0]) && JSON.stringify(compactHistory(mk(23))[0]) !== JSON.stringify(c20[0])
    && JSON.stringify(c20[0]).length < JSON.stringify(h20.slice(0, h20.length - c20.length + 1)).length * 0.5;
  if (!compactOk) console.log('compact fail', c20.length, c21.length, c19.length, note.slice(0, 300));
  // 인강 박자(rhythm.js): 말에 나오는 글자는 그 말이 나올 때 쓰고, 짚는 곳은 말한 차례대로, 배속 값은 0.6~2.0
  const { default: Rh } = await import('./rhythm.js'), rT = Rh.makeTalk('여기 6이고 여기 5니까 곱하면 30이에요'), rA = Rh.aims(rT, [{ say: '여기' }, { say: '여기' }, { say: '없는 말' }]);
  const rP = Rh.plan({ N: 1000, marks: [{ p: 0, at: .1 }, { p: 600, at: .7 }], T: 6000 }), rB = Rh.beatPlan([{ need: 300 }, { need: 1500, marks: [{ f: 0, at: .3 }, { f: .5, at: .8 }] }], 5000, [{ t: 1000, ms: 600 }]), rBig = Rh.beatPlan([{ need: 9000 }], 1000);
  const sayAt = (t, say) => { const a = Rh.spoken(t, { say }); return a ? t.slice(a.i, a.j) + '@' + a.i : '-'; };      // 짧은 숫자·글자는 다른 말 속에서 찾지 않는다
  const sayAtOk = [sayAt('전체는 14가지고 4가지를 빼요', '4'), sayAt('$\\frac{a}{n}$에서 $n$이 커지면', 'a'), sayAt('이 $10\\sqrt{3}$이 답이에요', '10루트3'), sayAt('기본 식이에요', '없는 말')].join() === '4@10,a@7,10\\sqrt{3@3,-';
  const up = m => m.every((q, i) => !i || (q[0] >= m[i - 1][0] - 1e-9 && q[1] >= m[i - 1][1] - 1e-9));
  const pts = pointList([{ say: '이 조건', box: [100, 200, 130, 500] }, { step: '2', part: ' x-2 ' }, { say: '빈 것' }, null]);
  // 말과 판서를 맞추는 시계: 같은 글자가 또 나오면 죽 이어 읽은 쪽, 소리의 조용한 틈, 목소리 빠르기 배우기, 읽는 글자는 0.4초 넘게 먼저 쓰지 않기, 메모는 그 내용을 말할 때, 더 잘 맞는 앞자리
  const cL = 'x=1을 넣으면 0이니까 x-1을 인수로 가져요. x^3-3x+2를 나누면', cB = Rh.toks(cL), cT = Rh.makeTalk('가나다라. 마바사아'), cM = Rh.makeTalk('조건 나를 보면 최솟값이 음수예요. 그래서 축은 2예요.'), cW = '윗변의 길이는 바닥 6에 더한 값. 윗변 길이 = 8';
  cT.retime(Rh.rests([[20, 0], [100, 1], [40, 0], [80, 1], [20, 0]].flatMap(([n, v]) => Array(n).fill(v)))); let cS; for (const [u, c, s] of [[20, 0, 1], [35, 2, 1], [12, 1, 2], [50, 3, 3], [28, 1, 1], [40, 0, 2]]) cS = Rh.addBeat(cS, [u, c, s], u * 200 + c * 300 + s * 500);
  const clockOk = cB[Rh.align(Rh.toks('x^3-3x+2'), cB)[0][1]].i === cL.indexOf('x^3') && Rh.link('$A^{-1}$이에요', 'A 인버스예요', () => 'A 인버스').heard.map(t => t.k).join() === 'A,-,1,예요'
    && Math.abs(cT.when(6) * cT.ms1 - 1600) < 1 && Math.abs(Rh.fitBeat(cS)[0] - 200) < 10 && Rh.plan({ N: 1500, marks: [{ p: 700, at: .6 }], T: 8000, rest: 9000 }).find(q => q[0] === 700)[1] > 4300
    && Rh.markAt(cM, { t: '축 2', p: '조건 나' }).f > .7 && Rh.markAt(cM, { t: '없는 말', p: '최솟값' }).f < .3 && Rh.spoken(cW, { say: '윗변의 길이' }, 14).i === 0 && Rh.spoken('여기 6, 여기 5', { say: '여기' }, 3).i === 6;
  if (!clockOk) console.log('말과 판서의 시계가 틀림');
  const rhythmOk = clockOk && sayAtOk && rA[0].f < rA[1].f && rA[1].f < rA[2].f && up(rP) && Math.abs(Rh.warp(rP, 4110) - 600) < 60 && rP.at(-1)[1] <= 6000 && up(rB.maps[1]) && rB.tail === 0 && Rh.warp(rB.maps[1], 3900) <= .5 && rBig.tail > 1000
    && Rh.tidy(9) === 2 && Rh.tidy(.1) === .6 && Rh.tidy('1.2') === 1.2 && Rh.tidy('') === 1 && pts.length === 2 && pts[0].box.x === 200 && pts[0].box.h === 30 && pts[1].step === 2 && pts[1].part === 'x-2' && pointList(undefined) === undefined
    && SYSTEM.includes('"point":[{"say"') && buildWorkbookSystem('explain', '', 'standard', true).includes('"point"');
  // 칠판에 띄운 문제(probkit.js): 사진 한 줄의 낱말 자리, 표시 이름 맞추기, 선택지 묶기, 글줄 찾기
  const { default: Pk } = await import('./probkit.js'), { default: Fs } = await import('./figscan.js');
  const pW = Pk.placeWords(['함수', 'f(x)', '=', '3'], 0, 200, [[42, 44], [60, 72], [118, 128], [146, 156]], 24), lineImg = (() => {   // 글자만 한 네모를 두 줄로 찍은 작은 그림
    const w = 320, h = 160, data = new Uint8ClampedArray(w * h * 4).fill(255), ink = (x0, y0) => { for (let y = y0; y < y0 + 18; y++) for (let x = x0; x < x0 + 14; x++) if ((x - x0) % 5 < 3) data.fill(20, (y * w + x) * 4, (y * w + x) * 4 + 3); };
    for (let i = 0; i < 9; i++) ink(30 + i * 24, 30); for (let i = 0; i < 6; i++) ink(30 + i * 24, 90); return { width: w, height: h, data };
  })(), pL = Fs.textLines(lineImg);
  const probOk = pW.map(a => a.join('~')).join() === '0~60,72~118,128~146,156~200' && Pk.splitMath('g(x)=x2+3에').join(' ') === 'g(x) = x2 + 3 에'
    && [{ underline: '가' }, { note: '값', by: '나', color: 'blue' }, { no: 'ㄴ.' }, { line: '' }, { pick: 3 }, null].map(m => { const n = Pk.norm(m); return n ? n.k + n.p + (n.t ?? '') : '-'; }).join() === 'under가,note나값,noㄴ.,-,pick3,-'
    && JSON.stringify(Pk.splitChoices('값은?<br>① $6$　② $7$<br>③ $8$')) === '["값은?",[{"h":"① $6$","br":false},{"h":"② $7$","br":true},{"h":"③ $8$","br":false}]]' && Pk.splitChoices('빈칸 ①에').join() === '빈칸 ①에,'
    && pL.length === 2 && pL[0].n === 1 && Math.abs(pL[0].y0 - 30) < 3 && Math.abs(pL[1].x1 - 164) < 5
    && buildTurnSystem('lecture', '', '', false, false, 'standard', false, true).includes('사진 속 문제를 그대로 띄우기') && !buildTurnSystem('lecture', '', '').includes('사진 속 문제를 그대로 띄우기') && buildTurnSystem('tutor', '', '').includes('"cmd":"problem"')
    && hasPhotoLines([{ role: 'user', parts: [{ text: '【문제 줄 번호 t1】 …' }] }]) && !hasPhotoLines([{ role: 'user', parts: [{ text: '문제' }] }]);
  // AI 시험 입구: 열쇠가 틀리거나 지문을 비우면 안 되고, 열쇠가 맞아도 수업·교재 질문만, 이 컴퓨터에서 와도 똑같이
  const ai = (url, method = 'POST', len = '10', k = '시험 열쇠') => ({ url, method, headers: { 'x-tutor-ai': k, 'content-length': len }, socket: { remoteAddress: '127.0.0.1' } }), no = { writeHead() { return this; }, end() {} };
  const realPrint = aiDoor.print, shut = await gate(ai('/api/turn'), no); aiDoor.print = createHash('sha256').update('시험 열쇠').digest('hex');
  const doorIn = [await gate(ai('/api/turn'), no), await gate(ai('/api/usage'), no), await gate(ai('/api/turn', 'POST', '10', '1'), no), await gate(ai('/api/lan', 'GET'), no), await gate(ai('/api/admin/usage', 'GET'), no), await gate(ai('/api/turn', 'POST', '99000000'), no), await gate(ai('/api/turn', 'POST', '크기 모름'), no)];
  aiDoor.print = ''; const closed = await gate(ai('/api/turn'), no); aiDoor.print = realPrint;
  const doorOk = !shut && doorIn.join() === 'true,false,false,false,false,false,false' && !closed;
  if (!doorOk) console.log('ai door fail', { shut, doorIn, closed });
  // 로그인하지 않은 바깥 손님: 화면은 열리고, 수업·목소리·도서관은 로그인하라고 한다. 예전 접속 코드를 들고 와도 계정이 있는 곳에서는 같다
  const guest = (url, method = 'GET', cookie = '') => ({ url, method, headers: { host: 'x', 'x-forwarded-for': '203.0.113.5', cookie }, socket: { remoteAddress: '10.0.0.1' } }), code = `tutor_code=${ACCESS_CODE}`;
  const gated = []; for (const [u, m] of [['/', 'GET'], ['/privacy', 'GET'], ['/api/turn', 'POST'], ['/api/tts', 'POST'], ['/api/library', 'GET'], ['/api/library/pdf?id=a', 'GET'], ['/api/library/audio?id=a', 'GET']]) gated.push(await gate(guest(u, m), no), await gate(guest(u, m, code), no));
  const guestOk = gated.join() === [true, true, true, true, ...Array(10).fill(false)].join() && isLocal({ headers: { host: 'localhost:8787' }, socket: { remoteAddress: '127.0.0.1' } }) && await gate({ url: '/api/tts', method: 'POST', headers: { host: 'localhost:8787' }, socket: { remoteAddress: '127.0.0.1' } }, no)
    && noteCsp('{"csp-report":{"effective-directive":"img-src","blocked-uri":"https://a.example/p?q=1"}}') === 'img-src ← https://a.example' && !noteCsp('{"csp-report":{"effective-directive":"img-src","blocked-uri":"https://a.example/z"}}') && !noteCsp('글')
    && (!CLOUD || [['/', ''], ['/?lang=ko', 'a=1'], ['/home', 'tutor_in=1'], ['/', 'a=1; tutor_in=1'], ['/?login', ''], ['/?lang=ko&login', ''], ['/privacy', '']].map(([u, c]) => +wantsHome(guest(u, 'GET', c))).join('') === '1110000')
    && Object.keys(HOME_VOICES).join() === 'seoyeon,jiwoo,haeun,haneul,minjun'
    && !Object.keys(bareEnv()).some(k => /KEY|TOKEN|SECRET|CODE/i.test(k));
  if (!guestOk) console.log('guest gate fail', gated.join());
  // 계정 삭제(가짜 수파베이스): 수업이 안 지워지면 지웠다고 하지 않고 로그인 계정도 그대로 둠, 주인 계정은 거절, 폴더 1000개 넘는 교재도 끝까지, 키가 없으면 별명·기억장만 비움
  const quit = async ({ fail = '', owner = false, key = '', dirs = 3 } = {}) => {
    const files = new Set(Array.from({ length: dirs }, (_, i) => `u1/${i}/0`)), did = [];
    const ask = async (url, { method, body, headers }) => {
      const path = url.slice(9), q = body ? JSON.parse(body) : {}, say = v => ({ ok: true, status: 200, text: async () => (v === undefined ? '' : JSON.stringify(v)) });
      if (fail && `${method} ${path}`.startsWith(fail)) return { ok: false, status: 500 };
      if (method === 'GET') return say({ id: 'u1', user_metadata: { tutor_memory: 1, full_name: '가' } });
      if (path.includes('is_owner')) return say(owner);
      if (path.includes('/list/')) return say(q.prefix === 'u1' ? [...new Set([...files].map(f => f.split('/')[1]))].slice(0, q.limit).map(name => ({ name, id: null })) : [...files].filter(f => f.startsWith(q.prefix + '/')).map(f => ({ name: f.split('/')[2], id: 'f' })));
      if (path.includes('/storage/')) return say(q.prefixes.filter(f => files.delete(f)));
      did.push(path.endsWith('?user_id=eq.u1') ? path.split(/[/?]/)[3] : path.includes('/admin/users/u1') && headers.apikey === 'k' ? '계정' : JSON.stringify(q)); return say();
    };
    const out = await deleteAccount('t', { cloud: { url: 'https://x', key: 'p' }, ask, serviceKey: key }).catch(e => ({ error: e.message }));
    return [out.ok === true, out.deletedAuth ?? '-', files.size, did.join('+')].join();
  };
  const quits = [await quit(), await quit({ key: 'k', dirs: 1203 }), await quit({ key: 'k', fail: 'DELETE /rest' }), await quit({ key: 'k', fail: 'DELETE /storage' }), await quit({ key: 'k', fail: 'DELETE /auth' }), await quit({ key: 'k', owner: true }), await quit({ key: 'k', fail: 'POST /rest' })];
  const quitOk = quits.join(' ') === 'true,false,0,lessons+guardians+reports+{"data":{"tutor_memory":null}} true,true,0,lessons+guardians+reports+계정 false,-,0, false,-,3, true,false,0,lessons+guardians+reports+{"data":{"tutor_memory":null}} false,-,3, false,-,3,';
  if (!quitOk) console.log('account delete fail', quits);
  if (!probOk) console.log('problem board fail', JSON.stringify({ pW, pL }));
  if (!rhythmOk) console.log('rhythm fail', JSON.stringify({ rA: rA.map(a => a.f), rP, rB, tail: rBig.tail, pts }));
  // 자막(bigboard.js): 식은 쪼개지 않고, 문장 끝에서 줄을 바꾸고, 한 줄 길이를 넘지 않는다. 칠판은 폭과 높이에 맞춰 1~1.35배
  const { default: Bb } = await import('./bigboard.js'), bT = '먼저 $x^2 + 1 = 0$을 볼게요. 여기서 $x$는 실수니까, 답이 없어요. 그래서 다음 줄로 넘어갈게요.', bB = Bb.bits(bT), bW = bB.map(b => b.t.length), bL = Bb.lines(bB, bW, 1, 26), bS = bL.map(([i, j]) => bT.slice(bB[i].a, bB[j].b));
  const capOk = bB[1].t === '$x^2 + 1 = 0$을' && bS.join(' ') === bT && bS.every(t => t.length <= 26) && bS[0].endsWith('볼게요.') && Bb.lines([], [], 1, 10).length === 0 && Bb.lines([{ t: 'a' }], [99], 1, 10).length === 1
    && Bb.zoomFor(1280, 900, 744) === 1.35 && Bb.zoomFor(900, 900, 744) === 1 && Bb.zoomFor(1280, 900, 400) === 1.12;
  // 교재 위 수업(bookboard.js): 문제 바로 아래 빈 곳 → 없으면 옆 여백 → 꽉 찼으면 null. 인쇄 위에는 놓지 않는다. 교재 쪽 그림은 학생이 올린 사진으로 치지 않는다
  const { default: Bk } = await import('./bookboard.js'), bkC = 110, bkR = 150, bkInk = (...boxes) => { const a = new Uint8Array(bkC * bkR); for (const [x, y, w, h] of boxes) for (let r = y; r < y + h; r++) a.fill(1, r * bkC + x, r * bkC + x + w); return a; };
  const bkT = { x: 50, y: 100, w: 450, h: 100 }, bkMin = { w: 260, h: 150 }, bkBelow = Bk.findSpot(bkInk([5, 10, 45, 10], [55, 0, 55, 150], [5, 70, 45, 80]), bkC, bkR, bkT, bkMin), bkBeside = Bk.findSpot(bkInk([5, 10, 45, 10], [5, 22, 45, 128]), bkC, bkR, bkT, bkMin);
  const bkPage = [{ text: '이 쪽 개념 설명해 줘' }, { text: '【교재 쪽 pdf:3】 …' }, { inlineData: { mimeType: 'image/jpeg', data: 'x' } }], bkAsk = t => conceptStage([{ role: 'user', parts: [{ text: t }, ...bkPage.slice(1)] }], 'lecture');
  const bookOk = bkBelow?.[1] >= 200 && bkBelow[1] < 240 && bkBelow[1] + bkBelow[3] <= 700 && bkBelow[0] + bkBelow[2] <= 550 && bkBeside?.[0] >= 500 && bkBeside[1] >= 90 && Bk.findSpot(bkInk([0, 0, 110, 150]), bkC, bkR, bkT, bkMin) === null
    && Bk.lane([0, 0, 1000, 500], true)[0] > Bk.lane([0, 0, 1000, 500], false)[1] && !ownPic(bkPage) && ownPic([{ text: '문제' }, bkPage[2]]) && bkAsk('이 쪽 개념 설명해 줘') === 1 && bkAsk('3번 문제 설명해 줘') === 0
    && buildTurnSystem('lecture', '', '', false, false, 'standard', false, true, '', null, true).includes('TEXTBOOK PAGE') && !buildTurnSystem('lecture', '', '').includes('TEXTBOOK PAGE');
  const nameOk = [...scanner()('{"cmd":"problem","lines":{"1":"x"}}')][0]?.id === 'q1';
  if (!nameOk) console.log('problem name fail');
  if (!bookOk) console.log('book board fail', JSON.stringify({ bkBelow, bkBeside }));
  // 여러 쪽: 앞에서 본 교재 쪽은 기록을 줄여도 이름표와 함께 남는다. "3-4쪽"은 3번의 (4)가 아니다. 여러 쪽 안내는 맨 끝에서 한 번 더(이어 받는 2부에서도)
  const pgPic = { inlineData: { mimeType: 'image/jpeg', data: 'x' } }, pgAsk = { role: 'user', parts: [{ text: '3,4쪽 설명해 줘' }, { text: '【교재 쪽 안내】 함께 볼 쪽: 3쪽, 4쪽.' }, { text: '【교재 쪽 pdf:9】 3쪽' }, pgPic, { text: '【교재 쪽 pdf:10】 4쪽' }, { text: '【문제 줄 번호 t2】 줄' }, pgPic] }, pgSay = { role: 'model', parts: [{ text: '{"cmd":"speak","text":"네"}' }] };
  const pgCut = compactHistory([pgAsk, ...Array(15).fill([pgSay, { role: 'user', parts: [{ text: '다음' }] }]).flat()])[0].parts, pagesOk = pgCut.slice(1).map(p => p.text?.split('】')[0].slice(1) ?? '그림').join('|') === '교재 쪽 pdf:9|그림|교재 쪽 pdf:10|문제 줄 번호 t2|그림'
    && parseProblemRefKo('3-4쪽 설명해 줘') === null && parseProblemRefKo('4쪽 2번 풀어 줘')?.main === '2' && bookPagesNote([pgAsk]).includes('3쪽, 4쪽') && bookPagesNote([pgAsk, pgSay, { role: 'user', parts: [{ text: CONTINUE_TEXT }] }]).includes('4쪽') && bookPagesNote([pgAsk, pgSay, { role: 'user', parts: [{ text: '왜요?' }] }]) === '';
  if (!pagesOk) console.log('book pages fail', JSON.stringify(pgCut).slice(0, 600));
  // 획 따라 쓰기(strokekit.js): 두 가로줄은 위부터, ㄱ은 한 획, 십자는 세로 먼저. 한글은 초성·중성·종성 자리를 가린다. 강의 진행 메모는 강의형 첫 질문에만
  const { default: Sk } = await import('./strokekit.js'), ink = (...bars) => { const on = new Uint8Array(3600); for (const [a, b, c, d] of bars) for (let y = b; y <= d; y++) on.fill(1, y * 60 + a, y * 60 + c + 1); return JSON.stringify(Sk.trace(Sk.thin(on, 60, 60).a, 60, 60).map(p => [p[0], p.at(-1)].map(q => q.map(v => Math.round(v / 10))))); };
  const say1 = [{ role: 'user', parts: [{ text: '질문' }] }], noted = (c, m) => lectureNote(c, m).at(-1).parts.length;
  const strokeOk = ink([10, 10, 50, 15], [10, 30, 50, 35]) === '[[[1,1],[5,1]],[[1,3],[5,3]]]' && ink([10, 10, 50, 15], [45, 10, 50, 50]) === '[[[1,1],[5,5]]]' && ink([28, 10, 33, 50], [10, 28, 50, 33]).startsWith('[[[3,1],[3,5]]')
    && [Sk.place('한')(.2, .2), Sk.place('한')(.9, .2), Sk.place('한')(.5, .9), Sk.place('속')(.5, .1), Sk.place('속')(.5, .55), Sk.place('가')(.2, .9)].join('') === '012010' && Sk.place('x') === null
    && noted(say1, 'lecture') === 2 && noted(say1, 'tutor') === 1 && noted([...say1, { role: 'model', parts: [] }, ...say1], 'lecture') === 1 && lectureNote([...say1, { role: 'model', parts: [] }, ...say1], 'lecture', true).at(-1).parts[1].text === RESUME_NOTE;
  if (!strokeOk) console.log('stroke fail');
  if (!capOk) console.log('caption fail', JSON.stringify(bS), Bb.zoomFor(1280, 900, 744));
  // 칠판의 로봇(botkit.js)이 설 자리: 빈 칠판이면 연필 오른쪽 아래, 그 자리에 글이 있으면 비켜서고, 쉴 때 글 위에 있으면 글 없는 곳으로
  // 빠진 그림: 그릴 문제·그리겠다던 답·있지도 않은 그림을 말한 답만 다시 묻고, 받은 줄에서는 그림 한 토막만 끼워 넣는다
  const askd = (q, model) => [{ role: 'user', parts: [{ text: q }] }, ...(model ? [{ role: 'model', parts: [{ text: model }] }, { role: 'user', parts: [{ text: '왜요?' }] }] : [])], says = (...t) => t.map(text => ({ cmd: 'speak', text }));
  const lp = latePart([{ cmd: 'speak', text: '직선을 그려 볼게요.', point: { id: 'e1' } }, { cmd: 'none' }, { cmd: 'figure', id: 'd1', points: { A: [0, 0], B: [1, 0] } }, { cmd: 'latex', tex: 'x' }, { cmd: 'speak', text: 'AB를 봐요.', point: [{ id: 'd1', part: 'AB', with: { id: 'e9' } }, { id: 'e1' }] }, { cmd: 'mark', id: 'd1', do: [{ glow: 'AB' }] }, { cmd: 'await' }], 'late1');
  const lateOk = pictureMissing(askd('직선 7개로 만들 수 있는 삼각형의 개수는?'), says('세어 봐요.'), [], 'lecture') && pictureMissing(askd('이거 풀어줘'), says('풀어요.'), ['그림: 두 직선', '식'], 'lecture') && pictureMissing(askd('풀어줘'), says('이 그래프에서 보면 커져요.'), [], 'tutor')
    && !pictureMissing(askd('행렬의 고유벡터를 구해줘'), says('구해요.'), ['그림: 없음'], 'lecture') && !pictureMissing(askd('1000원의 이익을 구해줘'), says('구해요.'), [], 'lecture') && !pictureMissing(askd('직선의 기울기를 구해줘'), [...says('봐요.'), { cmd: 'graph' }], [], 'lecture')
    && !pictureMissing(askd('직선의 기울기를 구해줘'), says('어떻게 할까요?'), [], 'tutor') && !pictureMissing(askd('풀어줘', '{"cmd":"graph","id":"g1"}'), says('그래프에서 봤죠.'), [], 'lecture')
    && lp.map(c => c.cmd + (c.id ?? '')).join() === 'speak,figurelate1,speak,marklate1' && !lp[0].point && JSON.stringify(lp[2].point) === '[{"id":"late1","part":"AB"}]' && !latePart([{ cmd: 'none' }], 'late1').length;
  if (!lateOk) console.log('late fail', JSON.stringify(lp));
  const { default: Bo } = await import('./botkit.js'), see = [0, 0, 600, 500], full = [[100, 100, 400, 130]], stood = Bo.place(120, 100, 1, full, see), gone = Bo.park(200, 135, 1, full, see);
  const botOk = Bo.place(120, 100, 1, [], see).join() === '47,17' && Bo.hides(120 + stood[0], 100 + stood[1], 1, full) < Bo.hides(167, 117, 1, full) && Bo.park(200, 300, 1, full, see) === null && Bo.hides(...gone, 1, full) === 0;
  if (!botOk) console.log('robot fail', stood, gone);
  // 프로그램이 맡는 것: 틀린 등호·검산·옮겨 적기는 잡고 맞는 것과 모르는 모양은 넘어간다. 짚을 곳은 그대로 있는 글자만, 틀은 빠진 것만 채운다
  const eqBad = ['3\\times 4=13', '\\frac34+\\frac56=\\frac{8}{10}', 'f(x)=(x-1)(x-3)=x^2-4x-3', '{}_7\\mathrm{C}_3=21', '-1-4+3=-6'], eqGood = ['3\\times 4=12', 'x^2=2x+3', '1\\,\\text{h}=60\\,\\text{min}', '\\frac{19}{12}=1\\frac{7}{12}', '\\log 2=0.3', '(2+3i)(1-i)=5+i', '3\\times2=6\\text{cm}^2', '\\sin30^\\circ=\\frac12', 'A^2=(I+N)^2=I+2N', '\\sum_{k=1}^{3}k=7'];
  const ck = checker('-1≤x≤4에서 y=x^2-4x+3의 최솟값'), q1 = { cmd: 'problem', id: 'q1', html: '$-1\\le x\\le 4$에서 $y=x^2-4x+3$의 최솟값을 구하시오. ① $-1$ ② $0$ ③ $3$' }, bad13 = { cmd: 'latex', id: 'e1', tex: '3\\times 4=13' };
  const tbBad1 = [['$x$', '$0.1$', '$0.01$', '$0.001$'], ['$f(x)=x^2+2x$', '$0.21$', '$0.0201$', '$0.020001$'], ['$g(x)=\\sin x$', '$0.09983$', '$0.0099998$', '$0.000999998$'], ['$\\frac{f(x)}{g(x)}$', '$2.103$', '$2.010$', '$2.0001$']];
  const tbBad2 = [['$x$', '$0.1$', '$0.01$', '$0.001$'], ['$f(x)=x^2+2x$', '$0.21$', '$0.0201$', '$0.002001$'], ['$g(x)=\\sin x$', '$0.09983$', '$0.0099998$', '$0.000999998$'], ['$\\frac{f(x)}{g(x)}$', '$2.103$', '$2.010$', '$2.0001$']];
  const tbGood = [['$x$', '$0.1$', '$0.01$', '$0.001$'], ['$f(x)=x^2+2x$', '$0.21$', '$0.0201$', '$0.002001$'], ['$g(x)=\\sin x$', '$0.09983$', '$0.0099998$', '$0.000999998$'], ['$\\frac{f(x)}{g(x)}$', '$2.103$', '$2.010$', '$2.001$']];
  const tbSign = [['$x$', '$\\cdots$', '$0$', '$\\cdots$', '$2$', '$\\cdots$'], ["$f'(x)$", '$+$', '$0$', '$-$', '$0$', '$+$'], ['$f(x)$', '↗', '$2$<br>극대', '↘', '$-2$<br>극소', '↗']];
  const tbColBad = [['$x$', '$f(x)=x^2$'], ['$2$', '$4$'], ['$3$', '$10$']];
  const tableOk = wrongTable(tbBad1)?.got === '0.020001' && wrongTable(tbBad2)?.got === '2.0001' && !wrongTable(tbGood) && !wrongTable(tbSign) && wrongTable(tbColBad)?.got === '10'
    && ck({ cmd: 'table', id: 'tb1', rows: tbBad1 })?.kind === '표 계산' && !ck({ cmd: 'table', id: 'tb1', rows: tbGood });
  const calcOk = tableOk && eqBad.every(t => wrongEqual(t)) && !eqGood.some(t => wrongEqual(t)) && !!wrongEqual('=13', '3\\times 4') && !!wrongRoot('$x^2-5x+6=0$', '\\boxed{x=1}') && !wrongRoot('$x^2-5x+6=0$', '\\boxed{x=2}') && !wrongRoot('$x=1$에서 만난다', '\\boxed{x=-2}')
    && lostNumbers('-1≤x≤4', '$1\\le x\\le 4$').join() === '-1' && ck({ cmd: 'problem', html: '$1\\le x\\le 4$에서 $y=x^2-4x+3$의 최솟값' })?.kind === '문제 옮기기' && !ck(q1) && ck(bad13)?.kind === '계산' && !ck(bad13) && !ck({ cmd: 'speak', text: '$2+2=5$라고 하면 틀려요.' })
    && !!wrongInBook({ steps: [{ math_latex: '2+3=6' }] }) && !wrongInBook({ steps: [{ math_latex: '2+3=5' }], solution: '$2+3=6$' }, 'review');
  const wall0 = board(); [q1, { cmd: 'latex', id: 'e1', tex: 'y=(x-2)^2-1' }, { cmd: 'figure', id: 'd1', points: { A: [0, 1], B: [0, 0], C: [1, 0] }, draw: ['ABC'] }].forEach(wall0.add);
  const at = t => spots(t, wall0).map(p => `${p.id}:${p.part ?? ''}`).join(), fr = frame('lecture'), ran = [q1, { cmd: 'roadmap', steps: ['① 완전제곱식', '② 끝점'], active: 0 }, { cmd: 'speak', text: '★ 꼭짓점부터 본다.' }, { cmd: 'latex', tex: '\\boxed{-1}' }, { cmd: 'await' }].flatMap(c => fr.push(structuredClone(c)));
  const spotOk = at('여기서 $(x-2)^2$은 0 이상이에요.') === 'e1:(x-2)^2' && at('변 AB와 각 ABC를 봐요.') === 'd1:AB,d1:B' && at('5와 $x$를 봐요.') === '' && at('★ $(x-2)^2$') === '' && askOf('삼각형에서 $AC$의 길이를 구하시오.') === '$AC$의 길이' && askOf('물은 왜 얼까요?') === ''
    && aim({ cmd: 'speak', text: '이거요', point: [{ say: '이거', id: 'd1', part: 'AB' }] }, wall0).point[0].part === 'AB' && ran.map(c => c.cmd + (c.do?.[0]?.under ?? c.do?.[0]?.pick ?? c.active ?? '')).join() === 'problem,mark$y=x^2-4x+3$의 최솟값,roadmap0,speak,latex,mark①,write,roadmap2,await';
  const { default: Fg } = await import('./figkit.js'), fg = Fg.newFrame({}); Fg.define(fg, { B: [0, 0], A: { polar: [0, 4, 60] }, D: { polar: [4, 60] }, E: { polar: ['B', 4, 60] } });
  const fr2 = frame('lecture'); fr2.push({ cmd: 'problem', id: 'q9', html: '$x^3-3x+2$의 극한값을 구하시오.' });
  const wallF = board(); wallF.add({ cmd: 'latex', id: 'e2', tex: '\\frac{4 - 1}{2 - 1} = \\frac{3}{1} = 3' }); wallF.add({ cmd: 'latex', id: 'e3', tex: '\\frac{2.25 - 1}{1.5 - 1} = \\frac{1.25}{0.5} = 2.5' });
  const atF = (t, nxt = null) => spots(t, wallF, nxt).map(p => `${p.id}:${p.part ?? ''}`).join();
  const fracSpotOk = atF('분모 $1.1 - 1$은 $0.1$이고, 분자 $1.21 - 1$은 $0.21$이니까 아주 깔끔하게 떨어지죠.') === ''
    && atF('분모 1.1 - 1은 0.1이고, 분자 1.21 - 1은 0.21이니까 아주 깔끔하게 떨어지죠.') === ''
    && atF('$1.1 - 1$이 분모이고, $1.21 - 1$이 분자예요.') === ''
    && atF('분모가 $0$이 되어 버려서 계산이 안 돼요.') === ''
    && atF('이번엔 $x=1.1$일 때 분자와 분모를 구해 볼게요.') === ''
    && atF('이제 분모와 분자를 계산해요.', { cmd: 'latex', id: 'e4', tex: '\\frac{1.21 - 1}{1.1 - 1}' }) === ''
    && atF('여기서 분자 $1.25$를 분모 $0.5$로 나누면 $2.5$가 돼요.') === 'e3:1.25,e3:0.5,e3:2.5'
    && atF('방금 구한 기울기 $2.5$를 보면') === 'e3:2.5' && atF('앞에 쓴 $25$를 볼게요.') === ''
    && atF('이번엔 $x$가 $3$일 때') === ''
    && !aim({ cmd: 'speak', text: '분모 $1.1 - 1$', point: [{ say: '분모', id: 'e3', part: '1.1 - 1' }] }, wallF).point;
  const wall3 = board();
  wall3.add({ cmd: 'graph3d', id: 'd3', surfaces: [{ f: 'x*y', label: 'z=xy' }], faces: [{ pts: [[0, 0, 0], [2, 0, 0], [2, 3, 0], [0, 3, 0]], label: 'R' }] });
  wall3.add({ cmd: 'graph3d_add', id: 'd3', slices: [{ axis: 'x', at: 1, label: '단면 A(x)' }], notes: [{ at: [1, 1, 2], text: '높이' }] });
  const at3 = t => spots(t, wall3).map(p => `${p.id}:${Array.isArray(p.part) ? p.part.join(',') : (p.part ?? '')}`).join();
  const spot3dOk = at3('바닥의 영역 $R$을 보면') === 'd3:R' && at3('곡면 $z=xy$와 z축을 봐요.') === 'd3:z=xy,d3:z축' && at3('점 $(1, 2, 2)$ 위의 단면을 봐요.') === 'd3:1,2,2,d3:단면 A(x)';
  const spotOk2 = fracSpotOk && spot3dOk && ['A', 'D', 'E'].every(k => Math.abs(fg.pts[k]?.[0] - 2) < 1e-9 && Math.abs(fg.pts[k][1]) > 3) && fr2.push({ cmd: 'mark', id: 'q9', do: [{ pick: '3' }] }).every(c => !c.do?.some(d => d.pick)) && aim({ cmd: 'speak', text: '분모', point: [{ say: '분모', id: 'e1', part: 'x-2' }, { say: '이것', id: 'e1', part: 'x-2' }] }, wall0).point.length === 1;
  if (!calcOk || !spotOk || !spotOk2) console.log('program-side fail', spotOk2, JSON.stringify({ calcOk, spotOk, bad: eqBad.filter(t => !wrongEqual(t)), good: eqGood.filter(t => wrongEqual(t)), at: [at('여기서 $(x-2)^2$은 0 이상이에요.'), at('변 AB와 각 ABC를 봐요.'), at('5와 $x$를 봐요.')], ran: ran.map(c => c.cmd + (c.do?.[0]?.under ?? c.do?.[0]?.pick ?? c.active ?? '')).join() }));
  // 비공개 참고 책장(shelf.mjs): 압축·복원, 키워드·조합 검색, 학년·교육과정 가드, 무관한 질문 차단, 개념 2부 원질문 유지
  const dummyBook = {
    id: 'test-book', title: '테스트 책', cards: [
      { id: '1.1', title: '극한 기초', minGrade: '고2', strong: ['함수의 극한'], keys: ['극한', '0/0'], core: '극한 기본', traps: ['대학용 ε-δ 함정'], highTraps: ['고등용 좌우극한 함정'] },
      { id: '1.2', title: '부정형 극한과 로피탈', minGrade: '대1', strong: ['로피탈', '0/0 꼴'], combos: [['arcsin', '미분']], keys: ['부정형'], core: '로피탈 핵심', traps: ['확정형 주의'] },
    ],
  };
  const unpacked = unpackShelf(packShelf(dummyBook));
  const sh = createShelf(unpacked);
  const shHi = sh.prompt('0/0 꼴 극한 구해줘', { grade: '고2', scope: 'course' });
  const shHiExp = sh.prompt('로피탈 정리로 풀어 줘', { grade: '고2', scope: 'course' });
  const shUni = sh.prompt('0/0 꼴 극한 구해줘', { grade: '대1', scope: 'course' });
  const shWide = sh.prompt('0/0 꼴 극한 구해줘', { grade: '고2', scope: 'wide' });
  const shCombo = sh.prompt('arcsin(2x) 미분해줘', { grade: '', scope: 'course' });
  const shMid = sh.prompt('0/0 극한', { grade: '중2', scope: 'course' });
  const shNone = sh.prompt('삼투압이 뭔지 설명해줘', { grade: '대1', scope: 'wide' });
  const shPin = sh.prompt('쉽게 설명해줘', { grade: '고2', scope: 'course', pin: { bookId: 'test-book', cardId: '1.2' } });
  const shCatBook = createShelf([{ id: 'b2', order: 2, catalogOnly: true, title: '카탈로그책', cards: [{ id: '1.1', title: '로피탈', strong: ['로피탈'], core: '핵심' }] }, { id: 'b1', order: 1, title: '첫책', cards: [{ id: '1.1', title: '기초', core: '기초' }] }]);
  const shCatOnlyOk = shCatBook.prompt('로피탈 알려줘', { grade: '대1' }) === '' && shCatBook.prompt('알려줘', { grade: '대1', pin: { bookId: 'b2', cardId: '1.1' } }).includes('PINNED LIBRARY TEXTBOOK SECTION') && shCatBook.catalog().map(x => x.id).join() === 'b1,b2';
  const shCat = sh.catalog(), shBook = sh.bookOf('test-book');
  const shQ = shelfQueryOf([{ role: 'user', parts: [{ text: '테일러 전개 설명해줘' }] }, { role: 'model', parts: [{ text: '{"cmd":"chapter","part":1,"total":2}' }] }, { role: 'user', parts: [{ text: CONTINUE_TEXT }] }]);
  const shelfOk = shCatOnlyOk && unpacked.length === 1 && unpacked[0].id === 'test-book' && sh.stats().cards === 2
    && shHi.includes('고등용 좌우극한 함정') && !shHi.includes('로피탈 핵심') && !shHi.includes('ε-δ')
    && shHiExp.includes('로피탈 핵심') && shUni.includes('로피탈 핵심') && shWide.includes('로피탈 핵심')
    && shCombo.includes('로피탈 핵심') && shPin.includes('로피탈 핵심')
    && shCat.length === 1 && shCat[0].cardCount === 2 && shBook?.cards?.length === 2
    && shMid === '' && shNone === '' && shQ === '테일러 전개 설명해줘';
  if (!shelfOk) console.log('shelf fail', { shHi, shHiExp, shUni, shWide, shCombo, shMid, shNone, shQ });
  // 무료 키 우선 · 유료 키 자동 전환(하이브리드): 좋은 모델 무료 먼저 → 다 차면 Flash Lite 대신 유료 1순위 → 직접 고른 모델은 같은 모델 유료로 즉시 전환 → 무료 키 오류(403)도 유료로 안전 복구
  const origKey = KEY, origFree = FREE_KEY, origFetchH = globalThis.fetch;
  KEY = 'PAID-TEST-KEY'; FREE_KEY = 'FREE-TEST-KEY'; resting.clear(); freeResting.clear();
  const hCalls = [];
  globalThis.fetch = async (url, init) => {
    const m = url.split('/models/')[1].split(':')[0], k = init?.headers?.['x-goog-api-key'];
    hCalls.push(`${m}:${k === 'FREE-TEST-KEY' ? 'F' : 'P'}`);
    if (k === 'FREE-TEST-KEY' && m === MODEL) return new Response('{"error":{"code":429,"details":[{"violations":[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier","quotaValue":"20"}]}]}}', { status: 429 });
    return new Response('{}');
  };
  const h1 = await callGemini({ system: SYSTEM, contents: [], thinking: 'low' });
  const h1Ok = h1.ok && h1.model === FALLBACKS[0] && h1.keyTier === 'free' && hCalls.join() === `${MODEL}:F,${FALLBACKS[0]}:F` && (freeResting.get(MODEL) || 0) > Date.now() + 60_000;
  // 모든 고품질 모델이 무료 한도에 걸리면 약한 Flash Lite 대신 유료 1순위 모델(MODEL)로 바로 전환
  hCalls.length = 0;
  globalThis.fetch = async (url, init) => {
    const m = url.split('/models/')[1].split(':')[0], k = init?.headers?.['x-goog-api-key'];
    hCalls.push(`${m}:${k === 'FREE-TEST-KEY' ? 'F' : 'P'}`);
    if (k === 'FREE-TEST-KEY') return new Response('{"error":{"code":429,"details":[{"violations":[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier","quotaValue":"20"}]}]}}', { status: 429 });
    return new Response('{}');
  };
  const h2 = await callGemini({ system: SYSTEM, contents: [], thinking: 'low' });
  const h2Ok = h2.ok && h2.model === MODEL && h2.keyTier === 'paid' && hCalls.at(-1) === `${MODEL}:P` && !hCalls.some(x => /flash-lite/.test(x));
  // 직접 고른 모델: 무료 429 시 기다리지 않고 같은 모델 유료 키로 즉시 전환, 교재 JSON 호출도 동일
  freeResting.clear(); hCalls.length = 0;
  const h3 = await callGemini({ system: SYSTEM, contents: [], thinking: 'low', prefer: 'gemini-3.8-flash' });
  freeResting.clear();
  const h4 = await callGeminiJson({ system: '', contents: [], modelPrefer: 'gemini-3.8-flash' });
  const h34Ok = h3.ok && h3.keyTier === 'paid' && h4.ok && h4.keyTier === 'paid' && hCalls.join() === 'gemini-3.8-flash:F,gemini-3.8-flash:P,gemini-3.8-flash:F,gemini-3.8-flash:P';
  // 무료 키가 403(잘못된 키/미지원)을 내도 유료 키로 안전하게 이어짐
  freeResting.clear(); hCalls.length = 0;
  globalThis.fetch = async (url, init) => {
    const m = url.split('/models/')[1].split(':')[0], k = init?.headers?.['x-goog-api-key'];
    hCalls.push(`${m}:${k === 'FREE-TEST-KEY' ? 'F' : 'P'}`);
    if (k === 'FREE-TEST-KEY') return new Response('{"error":{"code":403}}', { status: 403 });
    return new Response('{}');
  };
  const h5 = await callGemini({ system: SYSTEM, contents: [], thinking: 'low', prefer: 'gemini-4-hydrogen' });
  // 무료 키가 헤더 없이 오래 멈추면(지연) 타임아웃 후 자동으로 다음 무료 모델로 전환
  const origFreeMs = FREE_HDR_MS; FREE_HDR_MS = 40;
  freeResting.clear(); hCalls.length = 0;
  globalThis.fetch = (url, init) => {
    const m = url.split('/models/')[1].split(':')[0], k = init?.headers?.['x-goog-api-key'];
    hCalls.push(`${m}:${k === 'FREE-TEST-KEY' ? 'F' : 'P'}`);
    if (k === 'FREE-TEST-KEY' && m === MODEL) return new Promise((_, no) => init.signal.addEventListener('abort', () => no(init.signal.reason), { once: true }));
    return Promise.resolve(new Response('{}'));
  };
  const h6 = await callGemini({ system: SYSTEM, contents: [], thinking: 'low' });
  const h6Ok = h6.ok && h6.model === FALLBACKS[0] && h6.keyTier === 'free' && hCalls.join() === `${MODEL}:F,${FALLBACKS[0]}:F` && (freeResting.get(MODEL) || 0) > Date.now() + 60_000;
  FREE_HDR_MS = origFreeMs;
  // 신규 가입자 유료 전용 모드(paidOnly): 무료 키를 아예 건너뛰고 바로 유료 키(및 Claude)로만 연결
  freeResting.clear(); hCalls.length = 0;
  globalThis.fetch = (url, init) => {
    const m = url.split('/models/')[1].split(':')[0], k = init?.headers?.['x-goog-api-key'];
    hCalls.push(`${m}:${k === 'FREE-TEST-KEY' ? 'F' : 'P'}`);
    return Promise.resolve(new Response('{}'));
  };
  const h7 = await callGemini({ system: SYSTEM, contents: [], thinking: 'low', paidOnly: true });
  const h7Plans = geminiPlans(autoBase(), false, true);
  const h7Ok = h7.ok && h7.keyTier === 'paid' && hCalls.join() === `${MODEL}:P` && h7Plans.every(p => !p.isHybridFree && p.tier === 'paid');
  const hSnap = getUsageSnapshot();
  const hybridOk = h1Ok && h2Ok && h34Ok && h5.ok && h5.keyTier === 'paid' && h6Ok && h7Ok && hSnap.hybrid === true;
  if (!hybridOk) console.log('hybrid fail', { h1Ok, h2Ok, h34Ok, h5ok: h5.ok, h5tier: h5.keyTier, h6Ok, h7Ok, hCalls, hyb: hSnap.hybrid });
  const snapTest = getUsageSnapshot({ persisted: true, byModel: new Map([['gemini-helium', { freeToday: 3, paidToday: 4, totalToday: 7, rpmUsed: 1 }]]), paidKrw: 195, savedKrw: 45 });
  const snapHelium = snapTest.models.find(m => m.id === 'gemini-helium');
  const usagePersistOk = canonicalUsageModel('gemini-3.8-flash-001') === 'gemini-3.8-flash'
    && canonicalUsageModel('gemini-3.5-flash-lite') === 'gemini-flash-lite-latest'
    && canonicalUsageModel('claude-haiku-5-5-20261001') === 'claude-haiku-5-5'
    && snapTest.persisted === true && snapHelium?.freeToday >= 3 && snapHelium?.paidToday >= 4
    && snapTest.freeTotalToday >= 3 && snapTest.paidTotalToday >= 4 && snapTest.todayPaidKrw === 195;
  if (!usagePersistOk) console.log('usagePersist fail', snapTest);
  const wbRefOk = JSON.stringify(parseProblemRefKo('2번의 2번 풀어줘')) === '{"kind":"","main":"2","sub":"2"}'
    && JSON.stringify(parseProblemRefKo('2-2번 설명해줘')) === '{"kind":"","main":"2","sub":"2"}'
    && JSON.stringify(parseProblemRefKo('2번 (2) 풀어줘')) === '{"kind":"","main":"2","sub":"2"}'
    && JSON.stringify(parseProblemRefKo('문제 2의 2 풀어줘')) === '{"kind":"","main":"2","sub":"2"}'
    && JSON.stringify(parseProblemRefKo('예제 12.4의 (2)')) === '{"kind":"예제","main":"12.4","sub":"2"}'
    && JSON.stringify(parseProblemRefKo('2번 f(x) 풀어줘')) === '{"kind":"","main":"2","sub":null}'
    && parseProblemRefKo('2번째 줄이 왜요?') === null && parseProblemRefKo('2번 더 설명해줘') === null
    && parseProblemRefKo('x-2=0 풀어줘') === null && parseProblemRefKo('2-3=-1 왜 그래?') === null
    && parseProblemRefKo('2(3)+1 계산해줘') === null && parseProblemRefKo('2의 2제곱이 뭐야?') === null
    && questionIntentPrompt('2번의 2번 풀어줘', null, null).includes('큰 문제 2번')
    && questionIntentPrompt('2번의 2번 풀어줘', null, null).includes('소문제 (2)')
    && questionIntentPrompt('2번의 2번 풀어줘', null, { box: [0, 0, 100, 100] }) === ''
    && autoFocusPrompt({ refLabel: '2번의 (2)', stemText: '2. 다음 도형', subText: '(2) 직선 3x+4y=100', box: [240, 520, 320, 920] }, true).includes('2번의 (2)')
    && pagePdfMapPrompt('[240,520,260,920] 2. 다음 도형').includes('왼쪽 단→오른쪽 단')
    && buildWorkbookSystem('explain', '', 'standard').includes('"2번의 2번"')
    && buildTurnSystem('lecture', '', '', false, false, 'standard', false, true, '', null, true).includes('KOREAN NUMBERING')
    && bookIntentNote([{ role: 'user', parts: [{ text: '2번의 2번 풀어줘' }] }], true).includes('큰 문제 "2번" 아래의 소문제 "(2)"')
    && bookIntentNote([{ role: 'user', parts: [{ text: '2번의 2번 풀어줘' }, { text: '【지목한 문제 pdf:300】 ...' }] }], true) === ''
    && !ownPic([{ text: '2번의 2번 풀어줘' }, { text: '【지목한 문제 pdf:300】 ...' }, { inlineData: { mimeType: 'image/jpeg', data: 'x' } }]);
  if (!wbRefOk) console.log('wbRef fail');
  const subjectOk = Object.keys(SUBJECTS).length === 11
    && detectSubject('구분구적법 넓이').id === 'math'
    && detectSubject('산화 환원 반응 산화수').id === 'phys_chem'
    && detectSubject('생명과학 감수분열 DNA 상대량').id === 'bio_earth'
    && detectSubject('수능 국어 비문학 경제 지문 구조').id === 'korean'
    && detectSubject('관계대명사 what과 that 차이').id === 'english'
    && detectSubject('최태성 한능검 갑오개혁').id === 'history'
    && detectSubject('경제학 수요 탄력성 미분').id === 'social'
    && detectSubject('컴활 1급 엑셀 VLOOKUP 함수').id === 'it_coding'
    && detectSubject('전산회계 차변 대변 분개').id === 'accounting'
    && detectSubject('공인중개사 민법 통정허위표시').id === 'law_cert'
    && detectSubject('일본어 조사 は와 が 차이').id === 'lang_general'
    && detectSubjectFromContents([{ role: 'user', parts: [{ text: '임진왜란 전개' }] }, { role: 'model', parts: [{ text: '...' }] }, { role: 'user', parts: [{ text: '계속' }] }]).id === 'history'
    && subjectPrompt('math').includes('SUBJECT TEACHING GUIDE') && subjectPrompt('math').includes('Graph-First') && subjectPrompt('korean').includes('SUBJECT TEACHING GUIDE')
    && pictureMissing(askd('두 곡선 y=a^x와 y=log_a(x-1/4)-1/4, 직사각형 ABCD 문제 풀어줘'), [{ cmd: 'speak', text: '식으로 풀어볼게요' }], [], 'lecture', 'math')
    && subjectWorkbookPrompt('english').includes('과목별 교재 필기 지침')
    && !pictureMissing(askd('윤동주 서시 설명해줘'), Array.from({ length: 12 }, () => ({ cmd: 'speak', text: '설명' })), [], 'lecture', 'korean')
    && isQuantitativeSubject('math') && !isQuantitativeSubject('history');
  if (!subjectOk) console.log('subject fail');
  const stage2Ok = PICTURES.has('diagram') && PICTURES.has('econ') && PICTURES.has('piano') && PICTURES.has('codeboard') && PICTURES.has('excelboard')
    && SYSTEM.includes('"cmd":"codeboard"') && SYSTEM.includes('"cmd":"excelboard"') && SYSTEM.includes('"cmd":"piano"')
    && !SYSTEM.includes('"cmd":"passage"') && !SYSTEM.includes('"cmd":"cloze"') && !SYSTEM.includes('"cmd":"ledger"') && !SYSTEM.includes('"cmd":"langboard"')
    && boardLine({ cmd: 'ledger', id: 'lg1', title: '상품 매입', debit: [{ acct: '상품', amt: 1000 }] }).includes('회계장부')
    && boardLine({ cmd: 'excelboard', id: 'xl1', sheetName: '계산작업', cols: ['사번', '급여'] }).includes('엑셀실무판')
    && isPracticalKo('컴활 1급 실기 INDEX MATCH 함수랑 F4 절대참조 자동채우기 실무 화면으로 보여줘')
    && !isPracticalKo('컴활 1급 계산작업 기출문제 하나 풀어줘')
    && claudeNotes([{ text: '컴활 1급 실기 INDEX MATCH 실무 화면으로 보여줘' }])[0].includes('절대 띄우지 않는다')
    && boardLine({ cmd: 'piano', id: 'pn1', chordName: 'C Major' }).includes('C Major')
    && !pictureMissing(askd('경제 수요 곡선 이동 설명해줘'), [{ cmd: 'econ', id: 'ec1' }, { cmd: 'speak', text: '그래프를 보면 수요곡선이 이동해요' }], [], 'lecture', 'social');
  if (!stage2Ok) console.log('stage2 fail');
  const skillBookOk = detectExam('수능 22번 삼차함수 비율관계') === 'csat'
    && detectExam('토익 파트5 빈칸') === 'toeic'
    && detectExam('전산회계 1급 분개') === 'cert'
    && detectExam('학교 중간고사 서술형') === 'school'
    && detectExam('일반 질문', 'csat') === 'csat'
    && Object.entries({ essay: ['수리논술 평균값정리 부등식 증명', '자연계 논술 수열의 극한', '한양대 논술 기출 3번 풀어줘', '성균관대 수리논술 미적분학', '수능 최저 맞추고 수리논술 준비 중'],
      school: ['기말고사 서·논술형 대비', '학교 시험 수학 논술 문제', '수학 논술형 수행평가'], csat: ['수능 22번 논술처럼 자세히 풀어줘'], transfer: ['편입 수리논술 테일러'], '': ['인문 논술 기출 제시문 요약', '취업 논술 답안', '수학 서논술형 문제', '조선시대 논술이 뭐야'] }).every(([ex, qs]) => qs.every(t => detectExam(t) === ex))
    && createSkillBook([{ exam: 'csat', skills: [{ title: '비율관계', triggers: ['삼차함수'] }] }]).prompt('삼차함수 넓이', { exam: 'essay' }).includes('수리논술') && !createSkillBook([{ exam: 'csat', skills: [{ title: '비율관계', triggers: ['삼차함수'] }] }]).prompt('삼차함수 넓이', { exam: 'essay', style: 'both' }).includes('비율관계')
    && detectSubject('수리논술 답안 봐줘').id === 'math' && detectSubject('해밀턴 회로').id === 'math' && detectSubject('밀의 공리주의').id === 'social'
    && createShelf([{ id: 'w1', title: '글쓰기', cards: [{ id: '1', title: '취업 논술', strong: ['논술'], core: '핵심' }] }]).prompt('수리논술 답안 봐줘') === '' && createRoadmapBook([{ roadmaps: [{ title: '글쓰기', triggers: ['논술'], overview: 'x' }] }]).find('수리논술 공부 순서').length === 0
    && createShelf([{ id: 'm1', title: '테스트', cards: [{ id: '1', title: '근의 공식', strong: ['근의 공식'], core: '핵심', examples: [{ q: 'x^2-3x+2=0', a: '1, 2' }], problems: [{ q: 'x^2-5x+6=0', a: '2, 3' }] }] }]).prompt('근의 공식 알려줘').includes('확인·기출 문제')
    && createSkillBook([{ exam: 'csat', subject: 'math', skills: [{ title: '삼차함수 1:2 비율관계', triggers: ['삼차함수', '접선'], cue: '극점·접선 교점', tool: '1:2 비율', steps: '변곡점 기준 비율 적용', avoid: '변곡점 비대칭 착각 금지' }] }]).prompt('삼차함수 접선 교점 구하기', { exam: 'csat', subject: 'math', style: 'both' }).includes('삼차함수 1:2 비율관계');
  if (!skillBookOk) console.log('skillBook fail');
  // 수리논술 답안 메모: 문제를 풀 수 있는 강의 답에만 붙고, 다른 목표 시험·개념 1부·단답·1:1 과외에는 안 붙는다. 붙어도 앞 메모를 고르는 데는 끼어들지 않는다
  const essayOk = essayNote('essay', 'lecture', 0, { intent: 'PROBLEM' }) === ESSAY_NOTE && essayNote('essay', 'lecture') === ESSAY_NOTE && essayNote('essay', 'lecture', 2) === ESSAY_NOTE
    && !essayNote('essay', 'lecture', 1, { intent: 'CONCEPT' }) && !essayNote('essay', 'lecture', 0, { intent: 'QUICK' }) && !essayNote('essay', 'tutor') && ['', 'school', 'csat', 'transfer'].every(ex => !essayNote(ex, 'lecture', 0, { intent: 'PROBLEM' }))
    && claudeNotes([{ text: '사잇값 정리가 뭔지 알려줘' }, { text: LECTURE_NOTE }, { text: ESSAY_NOTE }]).join() === claudeNotes([{ text: '사잇값 정리가 뭔지 알려줘' }, { text: LECTURE_NOTE }]).join()
    && SYSTEM.includes('Explanations go in speak, never on the board') && createSkillBook([]).prompt('부등식 증명', { exam: 'essay' }).includes('"Explanations go in speak, never on the board"');      // 안내가 이름을 대는 규칙이 정말 그 말로 있는지
  if (!essayOk) console.log('essay note fail');
  const rmBook = createRoadmapBook([{
    id: 'rm-test',
    roadmaps: [{
      id: 'rm-realtor',
      title: '공인중개사 1·2차 합격 로드맵',
      exam: 'cert',
      subject: 'law_cert',
      triggers: ['공인중개사', '동차'],
      overview: '1차 2과목(부동산학개론·민법) + 2차 4과목',
      tracks: [{ name: '동차 1년', duration: '10~12개월', plan: '민법·학개론 선행 후 2차 병행' }],
      sequence: ['민법', '부동산학개론', '중개사법', '공법'],
      strategy: '민법 1순위 확보 후 2차 암기 집중',
      pitfalls: ['기본서 회독만 반복하고 기출을 미루는 실수'],
      startWith: ['공인중개사 민법총칙'],
    }],
  }]);
  const rmHit = rmBook.prompt('공인중개사 동차 합격하려면 공부 순서 어떻게 잡아?', { exam: 'cert' });
  const rmNoHit = rmBook.prompt('공인중개사 민법 통정허위표시 알려줘', { exam: 'cert' });
  const roadmapOk = detectCounseling('공인중개사 동차 합격하려면 공부 순서 어떻게 잡아?') === true
    && detectCounseling('고1인데 수능 국어 화작 언매 뭐 선택할까') === true
    && detectCounseling('비전공자인데 정보처리기사 2달 독학 로드맵 알려줘') === true
    && detectCounseling('미분계수와 도함수 뜻 알려줘') === false
    && detectCounseling('이 문제 어떻게 풀어?') === false
    && rmHit.includes('STUDY & EXAM ROADMAP COUNSELING MODE')
    && rmHit.includes('공인중개사 1·2차 합격 로드맵')
    && rmHit.includes('공인중개사 민법총칙')
    && rmNoHit === '';
  if (!roadmapOk) console.log('roadmap fail');
  KEY = origKey; FREE_KEY = origFree; resting.clear(); freeResting.clear(); globalThis.fetch = origFetchH;
  const qtPay = qwenTtsPayload({ text: '여기서 x의 제곱을 미분하면 2x가 됩니다.', voice: 'longanhuan_v3.1', lang: 'ko', style: 'cheerful' });
  const qtPayKoOnly = qwenTtsPayload({ text: '안녕하세요!', voice: 'qwen-audio-3.1-tts-flash-haneul_ko', lang: 'ko', style: 'calm' });
  const qtPayEn = qwenTtsPayload({ text: 'Take the derivative of x squared.', voice: 'qwen-audio-3.1-tts-flash-haneul_ko', lang: 'en', style: 'bright' });
  const qtPayPt = qwenTtsPayload({ text: 'Vamos resolver juntos.', voice: 'longanlingxin_v3.1', lang: 'pt-BR', style: 'slow' });
  const qtPayStrict = qwenTtsPayload({ text: '조건부터 정확히 짚고 갑니다.', voice: 'xunanchuan_v3.1', lang: 'ko', style: 'strict' });
  const qtCost = costUsd({ model: 'qwen-audio-3.1-tts-flash', input: 100000, output: 200000 });
  const qtTok = tokensOf({ promptTokenCount: 120, candidatesTokenCount: 300 });
  putQwenTtsCache('k1', { buf: Buffer.alloc(1024), contentType: 'audio/mpeg', chars: 10, usage: { promptTokenCount: 10, candidatesTokenCount: 30 } });
  const qtCacheOk = qwenTtsCache.has('k1') && qwenTtsCacheBytes === 1024;
  qwenTtsCache.clear(); qwenTtsCacheBytes = 0;
  const qwenTtsOk = qtPay.model === 'qwen-audio-3.1-tts-flash'
    && qtPay.input.voice === 'longanhuan_v3.1'
    && qtPay.input.format === 'mp3'
    && qtPay.input.sample_rate === 24000
    && qtPay.input.rate === 1.04 && qtPay.input.pitch === 1.03
    && qtPay.input.language_hints?.[0] === 'ko'
    && qtPay.input.instruction.length > 10 && qtPay.input.instruction.length <= 100
    && qtPayKoOnly.input.voice === 'qwen-audio-3.1-tts-flash-haneul_ko'
    && !qtPayKoOnly.input.language_hints
    && qtPayEn.input.voice === 'xunanchuan_v3.1'
    && qtPayEn.input.language_hints?.[0] === 'en'
    && qtPayEn.input.instruction.includes('Energetic')
    && qtPayPt.input.voice === 'longanlingxin_v3.1'
    && qtPayPt.input.language_hints?.[0] === 'pt'
    && qtPayPt.input.rate === 0.90 && qtPayPt.input.instruction.includes('slowly')
    && qtPayStrict.input.pitch === 0.97 && qtPayStrict.input.instruction.includes('authoritative')
    && voiceStylePrompt('cheerful').includes('유쾌한 예능 쌤') && voiceStylePrompt('calm') === ''
    && voiceStyleNote('cheerful').includes('서연 쌤') && voiceStyleNote('bright').includes('지우 쌤') && voiceStyleNote('warm').includes('하은 쌤') && voiceStyleNote('calm') === ''
    && Math.abs(qtCost - (0.023 + 0.374)) < 1e-6
    && qtTok?.input === 120 && qtTok?.output === 300
    && qtCacheOk;
  if (!qwenTtsOk) console.log('qwenTts fail', qtPay, qtPayKoOnly, qtPayEn, qtPayPt, qtPayStrict, qtCost, qtTok, qtCacheOk);
  const ok = guestOk && qwenTtsOk && roadmapOk && skillBookOk && essayOk && stage2Ok && subjectOk && wbRefOk && bookOk && pagesOk && nameOk && calcOk && spotOk && spotOk2 && shelfOk && hybridOk && usagePersistOk && scopeOk && noteScopeOk && limitOk && lateOk && lineOk && looseOk && picOk && readOk && botOk && strokeOk && quitOk && doorOk && probOk && handOk && capOk && saidOk && forgotOk && rhythmOk && mendOk && compactOk && reviewOk && styleOk && rowsOk && openerOk && hushOk && out.join() === 'speak,write,clear' && retryOk && quotaOk && preferOk && modeOk && boxOk && wbModelOk && heliumOk && claudeOk && swapOk && noFallbackOk && starOk && usageOk;
  console.log(ok ? 'selftest ok' : `selftest FAILED ${out} shelf=${shelfOk} hybrid=${hybridOk} scope=${scopeOk} limit=${limitOk} cap=${capOk} said=${saidOk} style=${styleOk} retry=${retryOk} quota=${quotaOk} prefer=${preferOk} mode=${modeOk} box=${boxOk} wbModel=${wbModelOk} noFallback=${noFallbackOk} helium=${heliumOk} swap=${swapOk} usage=${usageOk} used=${used}`);
  process.exit(ok ? 0 : 1);
}

if (!CLAUDE_KEY && !process.env.TUTOR_DEV) { console.error('ANTHROPIC_API_KEY 환경변수를 먼저 설정하세요.'); process.exit(1); }
if (!CLAUDE_KEY) console.warn('ANTHROPIC_API_KEY가 없어요: 시험용(TUTOR_DEV)이라 판서 재생만 됩니다.');
const shelfInfo = initShelf();
let toeicAudioCache = null;
async function getToeicAudioIndex() {
  if (toeicAudioCache) return toeicAudioCache;
  const p = join(__dirname, 'library', 'audio', 'toeic-audio.json');
  if (!existsSync(p)) return {};
  toeicAudioCache = JSON.parse(await readFile(p, 'utf8'));
  return toeicAudioCache;
}
function streamLocalRange(req, res, file, contentType) {
  const size = statSync(file).size;
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
  if (m) {
    const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2] || 0));
    const end = m[2] && m[1] ? Math.min(size - 1, Number(m[2])) : size - 1;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= size || start > end) {
      res.writeHead(416, { 'content-range': `bytes */${size}` });
      return res.end();
    }
    res.writeHead(206, {
      'content-type': contentType,
      'accept-ranges': 'bytes',
      'content-range': `bytes ${start}-${end}/${size}`,
      'content-length': end - start + 1,
      'cache-control': 'private, max-age=3600',
    });
    if (req.method === 'HEAD') return res.end();
    return createReadStream(file, { start, end }).pipe(res);
  }
  res.writeHead(200, {
    'content-type': contentType,
    'accept-ranges': 'bytes',
    'content-length': size,
    'cache-control': 'private, max-age=3600',
  });
  if (req.method === 'HEAD') return res.end();
  return createReadStream(file).pipe(res);
}
async function streamUpstreamRange(req, res, fwd, contentType) {
  if (!fwd.ok && fwd.status !== 206) {
    res.writeHead(fwd.status === 404 ? 404 : 502, { 'content-type': 'text/plain; charset=utf-8' });
    return res.end(fwd.status === 404 ? '파일을 찾을 수 없어요.' : '클라우드 저장소에서 파일을 불러오지 못했어요.');
  }
  const hdrs = { 'content-type': contentType, 'accept-ranges': 'bytes', 'cache-control': 'private, max-age=3600' };
  for (const k of ['content-range', 'content-length']) { const v = fwd.headers.get(k); if (v) hdrs[k] = v; }
  res.writeHead(fwd.status, hdrs);
  if (req.method === 'HEAD' || !fwd.body) return res.end();
  for await (const chunk of fwd.body) res.write(chunk);
  return res.end();
}

http.createServer(async (req, res) => {
  const ac = new AbortController(), t0 = Date.now();
  let lang = 'ko', T = teller('ko');                    // 이 화면의 언어, T`…`: 그 언어로 하는 말 (lang.mjs)
  const sec = () => ((Date.now() - t0) / 1000).toFixed(1);
  res.on('close', () => ac.abort());                    // 학생이 끊으면 Gemini 호출도 중단
  try {
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('x-frame-options', 'SAMEORIGIN');
    res.setHeader('referrer-policy', 'strict-origin-when-cross-origin');
    res.setHeader('permissions-policy', 'camera=(self), microphone=(self), geolocation=()');
    const pathname = pathOf(req);
    lang = langOf(req, !isLocal(req)); T = teller(lang);
    if (req.method === 'GET' && (pathname === '/' || pathname === '/ai') && /[?&]lang=/.test(req.url)) res.setHeader('set-cookie', `tutor_lang=${lang}; Max-Age=31536000; Path=/; SameSite=Lax`);
    // 깨어 있는지 확인용 (수파베이스가 10분마다 두드린다). 겸사겸사 수파베이스도 한 번 불러 쉬지 않게 한다
    if (pathname === '/healthz') {
      if (CLOUD && !(lastPoke > Date.now() - 3600_000)) {
        lastPoke = Date.now();
        fetch(`${CLOUD.url}/rest/v1/lessons?select=id&limit=1`, { headers: { apikey: CLOUD.key } }).catch(() => {});
      }
      return res.writeHead(200, { 'content-type': 'text/plain' }).end('ok');
    }
    if (req.method === 'POST' && pathname === '/csp-report') {
      const line = noteCsp(await readBody(req, 16 * 1024));
      if (line) console.log(`화면 보호 규칙이 막은 것: ${line}`);
      return res.writeHead(204).end();
    }
    // 전체화면 앱 설치(PWA)용 파일: 크롬·삼성 인터넷이 앱 설치 시 로그인 전에도 읽을 수 있어야 한다
    if (req.method === 'GET' && pathname === '/manifest.webmanifest') {
      res.writeHead(200, { 'content-type': 'application/manifest+json; charset=utf-8', 'cache-control': 'no-cache' });
      const m = JSON.parse(await readFile(new URL('./manifest.webmanifest', import.meta.url), 'utf8'));
      return res.end(JSON.stringify(lang === 'ko' ? m : { ...m, lang, name: 'Drawtor', short_name: 'Drawtor', description: T`칠판 판서와 문제집 여백 필기로 배우는 나만의 AI 과외 선생님` }));
    }
    if (req.method === 'GET' && pathname === '/sw.js') {
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache', 'service-worker-allowed': '/' });
      return res.end(localize('sw.js', await readFile(new URL('./sw.js', import.meta.url), 'utf8'), lang).replace('<html lang="ko"', `<html lang="${lang}"`));
    }
    if (req.method === 'GET' && /^\/icons\/tutor-(?:32|64|180|192|512|maskable-512)\.png$/.test(pathname)) {
      res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' });
      return res.end(await readFile(new URL('.' + pathname, import.meta.url)));
    }
    // 도서관 책 표지 그림: <img>는 로그인 헤더를 붙이지 못하므로 아이콘과 같이 바로 보낸다
    if (req.method === 'GET' && /^\/library\/covers\/[\w.-]+\.(?:jpe?g|png|webp)$/i.test(pathname)) {
      const p = join(__dirname, pathname.slice(1));
      if (!existsSync(p)) return res.writeHead(404).end();
      const ct = /\.png$/i.test(pathname) ? 'image/png' : /\.webp$/i.test(pathname) ? 'image/webp' : 'image/jpeg';
      res.writeHead(200, { 'content-type': ct, 'cache-control': 'public, max-age=86400' });
      return res.end(await readFile(p));
    }
    // 칠판·종이 배경 질감 그림: 로그인 전 화면에서도 바로 그려지도록 공개 정적 파일로 보낸다
    if (req.method === 'GET' && /^\/boards\/[\w-]+\.(?:jpe?g|png|webp)$/i.test(pathname)) {
      const p = join(__dirname, pathname.slice(1));
      if (!existsSync(p)) return res.writeHead(404).end();
      const ct = /\.png$/i.test(pathname) ? 'image/png' : /\.webp$/i.test(pathname) ? 'image/webp' : 'image/jpeg';
      res.writeHead(200, { 'content-type': ct, 'cache-control': 'public, max-age=604800' });
      return res.end(await readFile(p));
    }
    // 화면이 먼저 읽는 설정: 계정 서버 주소, 그리고 로그인 없이 써도 되는 자리인지 (이 컴퓨터, 계정 없는 시험 사이트의 접속 코드)
    if (req.method === 'GET' && pathname === '/config.js') {
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' });
      const activeModel = autoBase()[0] || MODEL;
      if (req.url.endsWith('?ai')) return res.end(`window.TUTOR_CLOUD = null; window.TUTOR_OPEN = true; window.TUTOR_AI = true; window.TUTOR_TTS = ${Boolean(DASHSCOPE_KEY)};`);   // 계정에 안 이어진 화면
      return res.end(`window.TUTOR_CLOUD = ${JSON.stringify(CLOUD)};\nwindow.TUTOR_OPEN = ${isLocal(req) || hasCode(req)};\nwindow.TUTOR_DEV = ${Boolean(process.env.TUTOR_DEV)};\nwindow.TUTOR_TTS = ${Boolean(DASHSCOPE_KEY)};\n`);
    }
    if (req.method === 'GET' && pathname === '/ai') {
      // 화면만 준다. 열쇠는 주소의 # 뒤에 적어 오고(서버로 안 보내지는 자리), 질문을 보낼 때 화면이 머리말에 넣는다
      return sendPage(res, localize('index.html', await readFile(new URL('./index.html', import.meta.url), 'utf8'), lang).replace('src="/config.js"', 'src="/config.js?ai"'), { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' });
    }
    // 웹 검색 사진 프록시: 서버가 서명한(s) 검색 결과 이미지만 안전하게 중계해 핫링크 차단(403)을 방지한다
    if (req.method === 'GET' && pathname === '/img-proxy') {
      const sp = new URL(req.url, 'http://localhost').searchParams;
      const target = sp.get('u') || '';
      const sig = sp.get('s') || '';
      if (!webPhotoSigOk(target, sig) || !isSafePublicUrl(target)) {
        return res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' }).end('forbidden');
      }
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), 8000);
      try {
        const ir = await fetch(target, {
          headers: { 'User-Agent': WEBPHOTO_UA, Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8' },
          redirect: 'follow',
          signal: ac.signal,
        });
        if (!ir.ok || !isSafePublicUrl(ir.url || target)) {
          return res.writeHead(502).end();
        }
        const ct = String(ir.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        if (!ct.startsWith('image/') || ct === 'image/svg+xml') {
          return res.writeHead(415).end();
        }
        const cl = Number(ir.headers.get('content-length') || 0);
        if (cl > 5 * 1024 * 1024) return res.writeHead(413).end();
        const buf = Buffer.from(await ir.arrayBuffer());
        if (buf.length > 5 * 1024 * 1024) return res.writeHead(413).end();
        res.writeHead(200, {
          'content-type': ct,
          'cache-control': 'public, max-age=86400',
          'x-content-type-options': 'nosniff',
        });
        return res.end(buf);
      } catch {
        return res.writeHead(502).end();
      } finally {
        clearTimeout(t);
      }
    }
    if (!(await gate(req, res, lang))) return;
    const seen = watched(req, pathname);
    if (seen && !fromScreen(req)) return stopReply(req, res, pathname, { stop: 'outside' }, T);
    // 화면 표: 화면이 열려 처음 물을 때 하나씩 받는다
    if (req.method === 'POST' && pathname === '/api/page') {
      const got = seen ? guard.open(req.uid, { driver: (await readJson(req, 1024))?.driver === true }) : { id: '-' };
      if (got.stop) return stopReply(req, res, pathname, got, T);
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(JSON.stringify(got));
    }
    if (seen && pathname !== '/api/tts') {
      const hand = req.headers['x-tutor-hand'], turn = guard.ask(req.uid, pageOf(req), hand === undefined ? null : Number(hand) || 0);
      if (turn.stop) return stopReply(req, res, pathname, turn, T);
      res.on('close', turn.done);
    }
    // 서버 AI 강사 음성 합성 (LRU 20MB 캐시 · 동시 요청 중복 제거 · 관리자 사용량 기록)
    if (req.method === 'POST' && pathname === '/api/tts') {
      try {
        const body = await readJson(req, 64 * 1024), piece = seen ? guard.voice(req.uid, pageOf(req), String(body?.text ?? '').length) : null;
        if (piece?.stop) return stopReply(req, res, pathname, piece, T);
        const out = await synthesizeQwenTts({ text: body?.text, voice: body?.voice, lang: body?.lang || lang, style: body?.style || 'calm', instructions: body?.instructions, signal: ac.signal });
        if (out.cached) piece?.back();
        else {
          recordCall({ kind: '목소리', situation: 'Qwen-Audio-3.1-TTS', model: QWEN_TTS_MODEL, usage: out.usage || { promptTokenCount: out.chars, candidatesTokenCount: 0 }, req, lesson: req.headers['x-tutor-lesson'], ms: Date.now() - t0, keyTier: 'paid' });
        }
        res.writeHead(200, { 'content-type': out.contentType, 'content-length': out.buf.length, 'cache-control': 'private, max-age=3600', 'x-tts-cached': out.cached ? '1' : '0' });
        return res.end(out.buf);
      } catch (e) {
        if (ac.signal.aborted) return;
        console.error('TTS 요청 실패:', e?.status || 502, e?.message || e);
        const st = Number(e?.status) || 502;
        res.writeHead(st, { 'content-type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ error: e?.publicMsg || '음성을 불러오지 못했어요.' }));
      }
    }
    // 태블릿 접속 주소·코드: 이 컴퓨터에서 연 화면에만 알려 준다
    if (req.method === 'GET' && pathname === '/api/lan') {
      if (!isLocal(req)) return res.writeHead(403).end();
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ urls: lanUrls(), code: CLOUD ? '' : ACCESS_CODE }));
    }
    // 사이트 도서관 목록 · 책 상세 (도서관 화면에서 책장·단원 카드를 보여 주고 바로 수업을 시작한다)
    if (req.method === 'GET' && pathname === '/api/library') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-cache' });
      return res.end(JSON.stringify({ books: libraryCatalog() }));
    }
    if (req.method === 'GET' && pathname === '/api/library/book') {
      const id = new URL(req.url, 'http://localhost').searchParams.get('id') || '';
      const book = libraryBook(id);
      if (!book) return res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('책을 찾을 수 없어요.');
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-cache' });
      return res.end(JSON.stringify(book));
    }
    // 도서관 PDF 스트리밍(Range 지원): 로컬 파일 · 비공개 GCS · 외부 주소 모두 지원
    if ((req.method === 'GET' || req.method === 'HEAD') && pathname === '/api/library/pdf') {
      const id = new URL(req.url, 'http://localhost').searchParams.get('id') || '';
      const src = libraryPdfSource(id);
      if (!src) return res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('PDF 책이 아직 클라우드 저장소에 연결되지 않았어요.');
      if (src.file) return streamLocalRange(req, res, src.file, 'application/pdf');
      const fwd = src.gcsObject
        ? await gcsFetch(src.gcsObject, { method: req.method, range: req.headers.range || '', signal: ac.signal })
        : await fetch(src.url, { method: req.method, headers: req.headers.range ? { range: req.headers.range } : {}, signal: ac.signal });
      return streamUpstreamRange(req, res, fwd, 'application/pdf');
    }
    // 도서관 토익 음원 목록 · MP3 스트리밍(Range 지원)
    if (req.method === 'GET' && pathname === '/api/library/audio-index') {
      const id = new URL(req.url, 'http://localhost').searchParams.get('id') || '';
      if (!libraryBook(id)) return res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('책을 찾을 수 없어요.');
      const all = await getToeicAudioIndex();
      const bookAudio = all[id];
      if (!bookAudio) return res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('음원이 없는 교재예요.');
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'private, max-age=3600' });
      return res.end(JSON.stringify(bookAudio));
    }
    if ((req.method === 'GET' || req.method === 'HEAD') && pathname === '/api/library/audio') {
      const sp = new URL(req.url, 'http://localhost').searchParams;
      const id = sp.get('id') || '', kind = sp.get('kind') || '', name = sp.get('name') || '';
      if (!/^[a-z0-9-]+$/.test(id) || (kind !== 'sec' && kind !== 'item') || !/^[A-Za-z0-9_-]{1,64}$/.test(name)) {
        return res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' }).end('잘못된 음원 주소예요.');
      }
      if (!libraryBook(id)) return res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('책을 찾을 수 없어요.');
      const obj = `audio/${id}/${kind}/${name}.mp3`;
      const local = localObjectFile(obj);
      if (local) return streamLocalRange(req, res, local, 'audio/mpeg');
      if (!gcsConfigured()) return res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('음원 저장소가 아직 연결되지 않았어요.');
      const fwd = await gcsFetch(obj, { method: req.method, range: req.headers.range || '', signal: ac.signal });
      return streamUpstreamRange(req, res, fwd, 'audio/mpeg');
    }
    // 튜터 한 턴: 판서 명령을 받는 대로 NDJSON으로 흘려보낸다
    if (req.method === 'POST' && pathname === '/api/turn') {
      const { contents, plan, profile, memory, model, thinking, mode, noPlanYet, resume, style, voiceStyle, scope, grade, exam, shelfPin, book, subject, way } = await readJson(req);
      if (inDanger(contents, lang)) {
        res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-cache' });
        return res.end([{ cmd: 'meta', model: '' }, ...HELP_TALK.map(text => ({ cmd: 'speak', text })), { cmd: 'await' }, { cmd: 'end', finish: 'STOP' }].map(c => JSON.stringify(c) + '\n').join(''));
      }
      const paidOnly = await isPaidOnly(req);
      const dots = hasPhotoDots(contents); let dotNames = null;   // 사진 속 점에 번호를 붙여 보낸 수업인지, 점 이름 ↔ 번호
      const ko = lang === 'ko', gradeName = LangKit.grade(GRADES.indexOf(grade), '', lang);
      const sent = compactHistory(contents), tail = l => (ko ? l : noteAtEnd(l, tongueNote(lang)));     // tail: 맨 끝에 "이 언어로 가르친다"를 한 번 더
      const { wait, skip, swapped, seam, title } = req.json, tell = waitLines(res, wait);
      if (swapped) console.log(`학생이 단추로 모델을 바꿈: ${[].concat(skip ?? []).at(-1)} 다음 모델로${seam ? ' (답이 중간에 멈춘 자리부터)' : ''}`);
      const baseShelfQ = shelfQueryOf(contents);
      const isCounseling = !shelfPin && !book && detectCounseling(baseShelfQ);
      // 두 단계 수업(시험 중): 주인이 시험 표시를 켠 탭의 칠판 강의에서만. 사진·교재·1:1 과외·도서관 단원·끊고 물은 뒤 이어서 하기는 지금 방식 그대로
      let two = way === 'two' && ko && mode === 'lecture' && !seam && !resume && !book && !shelfPin && !isCounseling && !contents.some(m => m?.parts?.some(p => p.inlineData || p.text?.startsWith('【교재 쪽 '))) && !contents.at(-1)?.parts?.some(p => p.text === CONTINUE_TEXT) && await isAdmin(req);
      const turnPlan = seam || two ? null
        : isCounseling ? { intent: 'COUNSELING', subject: null, parts: 1, visual: 'none', keywords: [], plan: '', trap: '' }
        : await planLessonWithHaiku(sent, mode, !!resume, ac.signal, { subject, req });
      const subj = (!subject && turnPlan?.subject && SUBJECTS[turnPlan.subject]) ? SUBJECTS[turnPlan.subject] : shelfSubject(detectSubjectFromContents(contents, { subject }), baseShelfQ, { grade, scope });
      const subjGuide = subjectPrompt(subj.id);
      const shelfQ = turnPlan?.keywords?.length ? `${baseShelfQ} ${turnPlan.keywords.join(' ')}`.trim() : baseShelfQ;
      const personaRef = voiceStylePrompt(voiceStyle);
      const buildSystem = () => {
      const roadmapRef = isCounseling ? roadmapPrompt(shelfQ, { grade, exam, subject: subj.id, force: true }) : '';
      const shelfRef = isCounseling ? '' : shelfPrompt(shelfQ, { grade, scope, pin: shelfPin });
      const skillRef = isCounseling ? '' : skillPrompt(shelfQ, { exam, grade, subject: subj.id, style });
      return inTongue(buildTurnSystem(mode, profile, plan, !!noPlanYet, !!resume, style, dots, hasPhotoLines(contents), ko ? scopePrompt(scope, grade) : rangePrompt(lang, scope, gradeName), memory, !!book) + subjGuide + personaRef + roadmapRef + shelfRef + skillRef, lang);
      };
      let system = two ? '' : buildSystem();                         // 두 단계는 자료를 안 쓰므로 찾느라 첫말을 늦추지 않는다
      // 첫 턴(계획 준비 중)은 문제 읽기·접근만 하니 가볍게 생각해서 칠판이 빨리 움직이게 한다 (계산은 다음 턴에서 계획을 보고)
      const level = noPlanYet && mode !== 'lecture' ? 'low' : ['low', 'medium', 'high'].includes(thinking) ? thinking : THINKING;
      const cStage = seam ? 0 : conceptStage(sent, mode, !!resume, turnPlan), onePart = !cStage && isOnePart(turnPlan);
      // titleNote와 SEAM_NOTE를 systemInstruction이 아닌 contents 끝에 붙여, 1부→2부·후속 턴에서 앞부분 캐시 할인이 깨지지 않게 유지한다
      const intentNote = [bookIntentNote(sent, !!book), seam ? '' : bookPagesNote(sent)].filter(Boolean).join('\n');
      const designNote = seam ? '' : lessonDesignNote(turnPlan);
      const baseContents = seam ? noteAtEnd(sent, SEAM_NOTE.trim()) : lectureNote(noteAtEnd(sent, ko ? scopeNote(scope, style, grade) + scopeLine(scope, style) : rangeNote(lang, scope, style)), mode, resume, turnPlan);
      const withCheck = !seam && asksBack(sent);
      const withDesign = designNote ? noteAtEnd(baseContents, designNote) : baseContents;
      const withIntent = intentNote ? noteAtEnd(withDesign, intentNote) : withDesign;
      const withTitle = title ? noteAtEnd(withIntent, titleNote(title).trim()) : withIntent;
      const styleNote = voiceStyleNote(voiceStyle);
      const withVoice = styleNote ? noteAtEnd(withTitle, styleNote) : withTitle;
      const essay = seam ? '' : essayNote(detectExam(shelfQ, exam), mode, cStage, turnPlan);
      const withEssay = essay ? noteAtEnd(withVoice, essay) : withVoice;
      const ask = { system, contents: tail(withCheck ? noteAtEnd(withEssay, CHECK_NOTE) : withEssay), thinking: level, signal: ac.signal, tell, paidOnly, intent: turnPlan };
      const turnTotals = { calls: 0, freeCalls: 0, input: 0, cached: 0, output: 0, thoughts: 0, usd: 0, savedUsd: 0, byModel: {} };
      const addTurnUsage = (u, usedModel, keyTier) => {
        if (!u) return;
        const inp = u.promptTokenCount || 0, cached = u.cachedContentTokenCount || 0, out = u.candidatesTokenCount || 0, th = u.thoughtsTokenCount || 0;
        if (!inp && !out && !th) return;
        const mid = canonicalUsageModel(usedModel);
        const isFree = keyTier === 'free' || (BILLING === 'free' && !/^claude/.test(mid));
        if (mid) {
          const bm = turnTotals.byModel[mid] ??= { free: 0, paid: 0 };
          if (isFree) bm.free++; else bm.paid++;
        }
        turnTotals.calls++; turnTotals.input += inp; turnTotals.cached += cached; turnTotals.output += out; turnTotals.thoughts += th;
        const c = costUsd({ model: usedModel, input: inp, cached, output: out, thoughts: th });
        if (keyTier === 'free' && BILLING === 'paid') {
          turnTotals.freeCalls++;
          if (c != null) turnTotals.savedUsd += c;
        } else if (c != null) {
          turnTotals.usd += c;
        }
      };
      let hello = '';
      if (two) {
        const lastParts = sent.at(-1)?.parts ?? [], said = lastParts.map(p => p.text ?? '').filter(t => t && !/^【(?!고른 부분)/.test(t)).join('\n').trim();
        const before = sent.slice(0, -1).flatMap(m => (m.role === 'model' ? summarizeModel((m.parts ?? []).map(p => p.text ?? '').join('\n')) : [`학생: ${(m.parts ?? []).map(p => p.text ?? '').filter(t => t !== CONTINUE_TEXT).join(' ').trim()}`])).filter(l => l !== '학생: ').join('\n').slice(-24000);
        two = twoStep({ sent, title, thinking: level, signal: ac.signal, board: withoutReview(SYSTEM + CORE_RULES) + subjGuide,
          system: TwoStep.explainSystem({ scope, style, persona: personaRef }) + SAFE_RULE, question: TwoStep.explainAsk({ profile: String(profile ?? ''), grade: gradeName, memory: memoryPrompt(memory), before, said }),
          onUsage: ({ model, usage, ms }) => { logUsage('두 단계 · 설명 쓰기', model, usage, 'paid'); addTurnUsage(usage, model, 'paid'); recordCall({ kind: '강의', situation: '두 단계 · 설명 쓰기', model, usage, req, lesson: req.headers['x-tutor-lesson'], ms, keyTier: 'paid' }); } });
        hello = await two.hello();
        if (hello === null) { if (ac.signal.aborted) return; two = null; ask.system = system = buildSystem(); }
      }
      let r = two ? { ok: true, model: CLAUDE, keyTier: 'paid' } : await callGemini({ ...ask, prefer: CLAUDE, skip: undefined });
      if (!r.ok) return failFrom(res, r, CLAUDE, lang);
      if (!res.headersSent) res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-cache' });
      res.write(JSON.stringify({ cmd: 'meta', model: '' }) + '\n');
      let info = {}, n = 0, first = '-', awaited = false, raws = '', cuts = 0, hasSummary = false, chapterNext = false;
      const done = [], rd = reader(lang);                           // done: 화면에 보낸 명령들
      // 프로그램이 맡는 것 (calc.mjs · spotkit.mjs): 계산과 옮겨 적기 검사, 짚을 곳 찾기, 수업의 틀. 지난 대화에서 칠판에 쓴 것부터 이어받는다
      const wall = board(lang), bones = frame(mode === 'lecture' ? 'lecture' : 'tutor', lang), lastAsk = Array.isArray(contents) ? contents.at(-1)?.parts ?? [] : [], asksKo = lastAsk.some(p => p.inlineData || (p.text !== CONTINUE_TEXT && /[가-힣]/.test(p.text ?? '')));
      for (const m of Array.isArray(contents) ? contents : []) if (m?.role === 'model') for (const l of (m.parts ?? []).flatMap(p => String(p.text ?? '').split('\n'))) { try { const c = JSON.parse(l); wall.add(c); bones.seed(c); } catch { } }
      // 개념 2부에서 AI가 1부 id(t1, e1 등)를 실수로 다시 쓰면 겹치지 않게 새 id로 옮기고, 뒤의 참조도 같이 옮긴다
      const prevIds = new Set(wall.items.keys()), idMap = new Map(), CREATE = /^(?:write|latex|figure|graph|graph3d|svg|table|problem|passage|diagram|cloze|codeboard|excelboard|ledger|langboard|econ|piano)$/;
      const dedupeId = c => {
        if (cStage !== 2) return;
        if (CREATE.test(c.cmd) && c.id && prevIds.has(c.id)) {
          let nid = `p2_${c.id}`; for (let k = 2; prevIds.has(nid) || wall.items.has(nid); k++) nid = `p2_${k}_${c.id}`;
          idMap.set(c.id, nid); c.id = nid;
        } else if (c.id && idMap.has(c.id)) {
          c.id = idMap.get(c.id);
        }
        if (c.cmd === 'speak' && c.point) {
          for (const p of [c.point].flat()) {
            if (p?.id && idMap.has(p.id)) p.id = idMap.get(p.id);
            if (p?.with?.id && idMap.has(p.with.id)) p.with.id = idMap.get(p.with.id);
          }
        }
      };
      const inspect = checker(ownPic(lastAsk) ? '' : lastAsk.map(p => p.text ?? '').filter(t => !t.startsWith('【') && t !== CONTINUE_TEXT).join(' '), commaLang(lang)); let redo = null, redone = 0, aimed = 0;
      const give = (c, next = null) => { for (const x of bones.push(c)) { if (x.cmd === 'speak') { const had = !!x.point; aim(x, wall, next); if (!had && x.point) aimed++; } else wall.add(x); send(x); } };
      const feed = batch => batch.forEach((x, i) => give(x, x.cmd === 'speak' ? batch.slice(i + 1).find(y => y.cmd === 'latex' || y.cmd === 'write' || PICTURES.has(y.cmd)) ?? null : null));
      const send = c => { const line = JSON.stringify(c); res.write(line + '\n'); done.push(line); sentCmds.push(c); if (c.cmd === 'await') awaited = true; if (c.cmd === 'chapter') chapterNext = true; if (c.cmd === 'write' && (c.tone === 'summary' || /^\s*★/.test(c.html ?? c.text ?? ''))) hasSummary = true; if (!n++) first = sec(); };
      const sentCmds = [], beats = [];
      // 사진 속 점 번호를 말에서 걷어 내고, 알 수 없는 명령이나 빈 그림이면 버린다
      const tidy = c => {
        if (!c || typeof c.cmd !== 'string') return false;
        c.cmd = c.cmd.trim();
        if (!VALID_CMDS.has(c.cmd)) {
          console.warn(`알 수 없는 판서 명령 생략: ${c.cmd}`);
          return false;
        }
        for (const k of ['text', 'latex', 'label', 'title', 'html', 'note']) {
          if (typeof c[k] === 'string' && /<\/?(?:ruby|rt|rp)/i.test(c[k])) {
            c[k] = c[k].replace(/<\/?(?:ruby|rt|rp)[^>]*>/gi, '');
          }
        }
        if (dots) { if (c.cmd === 'figure' && c.points) dotNames = c.points; for (const k of ['text', 'html']) if (typeof c[k] === 'string') c[k] = hushDots(c[k], dotNames); }
        return !emptyPicture(c);
      };
      // 모델이 가끔 빈 응답이나 엉뚱한 형식(MALFORMED_FUNCTION_CALL 등)으로 끝난다: 학생이 오류를 보기 전에 조용히 한 번 더 받아 본다.
      // 답이 오다가 구글이 붐벼서 끊기기도 한다(503이 답 도중에 옴): 끊긴 자리부터 이어 받는다
      const sit = turnSituation({ mode, contents, resume });   // 비용 기록용 상황 이름 (내용은 저장하지 않음)
      if (swapped) sit.situation += ' · 모델 바꿔 받기';
      let fixing = false;                                        // 지금 받는 것이 틀린 줄을 고쳐 받는 답인가
      let remembered = 0, webPhotos = 0, claimOff = false;
      let base = sent, since = 0;                                // 이어 받거나 고쳐 받을 때 앞에 붙일 대화와, 그 뒤로 화면에 보낸 줄의 시작
      if (two) {
        sit.situation = '두 단계 · 판서로 옮기기';
        if (hello) feed(rd.push({ cmd: 'speak', text: hello }));
        r = await two.pour(done, ask); base = two.base; since = done.length;
      }
      for (let attempt = 0; r?.ok; attempt++) {
        const tCall = Date.now();
        try {
          for await (const c of commands(r.body.pipeThrough(new TextDecoderStream()), info)) {
            if (!tidy(c) || c.cmd === 'none') continue;
            if (two && c.cmd === 'speak' && sentCmds.every(x => x.cmd === 'speak') && TwoStep.again(hello, c.text)) continue;   // 이미 한 첫말
            if (c.cmd === 'scope') { if (process.env.TUTOR_DEV) console.log('배우는 범위', JSON.stringify(c)); continue; }   // AI가 과목을 정하고 시작하려고 스스로 적는 것
            if (c.cmd === 'check') { if (withCheck && !n) { claimOff = c.ok === false || c.ok === 'false'; console.log(`학생 말 확인: ${claimOff ? '틀림' : '맞음'}`); } continue; }   // 말을 꺼내기 전에 학생 말이 사실인지 스스로 적는 것 (내용은 적지 않는다)
            if (claimOff && c.cmd === 'speak') { claimOff = false; if (ko) { c.text = noYes(c.text); if (!c.text.trim()) continue; } }
            if (c.cmd === 'beats') { beats.push(...[c.list ?? []].flat()); console.log(`수업 순서표: ${c.list?.length ?? 0}걸음`); continue; }   // AI가 수업을 길게 끌고 가려고 스스로 적는 것
            if (c.cmd === 'remember') {
              const txt = String(c.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
              const kind = ['style', 'weak', 'done'].includes(c.kind) ? c.kind : 'note';
              if (txt.length >= 3 && remembered < 1) { remembered++; send({ cmd: 'remember', kind, text: txt }); }
              continue;
            }
            if (c.cmd === 'webphoto') {
              if (webPhotos >= 2) continue;
              const q = String(c.query || '').trim();
              const qEn = String(c.queryEn || '').trim();
              if (!c.candidates?.length && (q || qEn)) {
                const found = await searchWebPhoto(q, qEn, ac.signal).catch(() => ({ candidates: [], provider: '' }));
                if (!found.candidates.length) {
                  console.log('웹 사진 검색 결과 없음 → 생략');
                  continue;
                }
                c.candidates = found.candidates;
                c.url = found.candidates[0].url;
                c.proxyUrl = found.candidates[0].proxyUrl;
                c.source = found.candidates[0].source;
                c.sourceUrl = found.candidates[0].sourceUrl;
                c.provider = found.provider;
                console.log(`웹 사진 검색 완료(${found.provider}): ${found.candidates.length}장`);
              }
              if (!c.candidates?.length && !c.url) continue;
              webPhotos++;
            }
            if (c.cmd === 'chapter') {
              if (cStage === 1 && !hasSummary && !chapterNext) {
                feed(rd.end());
                send({ cmd: 'chapter', part: 1, total: 2 });
                break;                                           // 1부는 chapter 직후 즉시 스트림을 종료해 2부·예제·await가 같은 턴에 섞이지 않게 한다
              }
              continue;                                          // 2부나 일반 수업에서는 chapter 명령을 무시해 2부에서 반드시 끝나게 한다
            }
            if (two && !two.last && (c.cmd === 'await' || (c.cmd === 'write' && c.tone === 'summary'))) continue;   // 옮길 글이 더 남았다: 끝맺음을 미리 하지 않는다
            if (c.cmd === 'await' && cStage === 1 && chapterNext && !hasSummary) continue;   // 1부가 chapter 뒤에 실수로 await를 붙였으면 걷어 낸다
            dedupeId(c);
            const bad = redone < 2 && (leaked(c, lang, asksKo) ?? inspect(c));
            if (bad) {
              // 새 답이 오기 시작한 뒤에야 지금 답을 끊는다: 못 받으면(횟수를 다 썼거나 붐빔) 이 줄 그대로 이어 간다
              const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 40_000), held = rd.held(), kept = [...done.slice(since), ...held.map(x => JSON.stringify(x))].join('\n'), plan = beats.length ? `${JSON.stringify({ cmd: 'beats', list: beats })}\n` : '';
              redo = await callGemini({ ...ask, ...(kept && { system: (two ? two.board : system) + SEAM_NOTE }), prefer: CLAUDE, tell: undefined, signal: AbortSignal.any([ac.signal, stop.signal]),
                contents: kept ? [...base, { role: 'model', parts: [{ text: plan + kept }] }, { role: 'user', parts: [{ text: bad.note + tongueNote(lang) }] }] : noteAtEnd(two ? base : ask.contents, bad.note + tongueNote(lang)) }).catch(() => null);
              clearTimeout(timer); redone++;
              console.log(`프로그램 검사: ${bad.kind} 틀림 → ${redo?.ok ? '그 줄부터 다시 받음' : '다시 못 받아 그대로 감'}`);   // 내용은 적지 않는다
              if (redo?.ok) { rd.undo(); feed(held); break; }
              redo = null;
            }
            feed(rd.push(c));
          }
          if (!redo) feed(rd.end());
        } finally {
          // 학생이 중간에 끊어도(스트림 중단) 그때까지 받은 토큰 수로 기록한다
          console.log(`턴(${mode === 'lecture' ? '강의' : '과외'}${cStage ? `·개념${cStage}부` : onePart ? '·개념 한 편' : ''}, ${STYLE_NAME[solveStyle(style)]}${scope === 'wide' ? ', 넓게' : ''}, 생각 ${level}${attempt ? ', 재시도' : ''}${resume ? ', 끊고 질문 뒤 이어서' : ''}${ac.signal.aborted ? ', 학생이 끊음' : ''}): 첫 명령 ${first}초, 전체 ${sec()}초, 명령 ${n}개${awaited || chapterNext ? '' : '(학생 차례 표시 없음)'}${plan ? ', 계획 사용' : ''}, 기록 ${contents?.length ?? 0}개${sent !== contents ? `→${sent.length}개(앞부분 줄임)` : ''}, 종료 ${info.finishReason ?? '-'}`);
          logUsage(mode === 'lecture' ? '강의' : '과외', r.model, info.usage, r.keyTier);
          addTurnUsage(info.usage, info.modelVersion || r.model, r.keyTier);
          if (info.mended || info.lost) console.log(`부호가 틀린 줄: 고쳐 읽음 ${info.mended ?? 0}, 못 읽음 ${info.lost ?? 0}`);
          if (info.saved || info.odd?.length || info.left > 40) console.log(`형식 밖에 적은 것: 살린 그림 ${info.saved}, 이름 없는 줄 [${info.odd}], 버린 글 ${info.left}자`);   // 내용은 적지 않는다
          if (info.loose) console.log(`형식 밖에 적은 글을 말로 바꿈: ${info.loose}자`);
          raws += info.raw ?? '';
          recordCall({ kind: sit.kind, situation: attempt ? `${sit.situation} · ${fixing ? '틀린 줄 다시 받기' : cuts ? '끊겨서 이어 받기' : '빈 답 재요청'}` : sit.situation, model: info.modelVersion || r.model, usage: info.usage, req, lesson: req.headers['x-tutor-lesson'], ms: Date.now() - tCall, keyTier: r.keyTier });
        }
        if (redo && !ac.signal.aborted) { r = redo; redo = null; info = {}; fixing = true; continue; }
        fixing = false;
        // 두 단계: 첫 토막을 다 옮겼으면 나머지를 옮긴다
        if (two && !ac.signal.aborted && info.finishReason === 'STOP' && two.left) {
          const nx = await two.pour(done.slice(since), ask).catch(() => null);
          if (nx?.ok) { r = nx; base = two.base; since = done.length; info = {}; continue; }
        }
        const cut = n > 0 && !awaited && !chapterNext && (info.error || !info.finishReason || info.finishReason === 'MAX_TOKENS' || ((cStage === 2 || onePart) && !hasSummary));
        if (ac.signal.aborted || !(cut ? cuts++ < 3 : !n && attempt < 1)) break;
        if (cut) console.log(`답이 도중에 끊김(${r.model}): ${info.error ?? '끝 표시 없음'} → ${n}개 뒤부터 이어 받음`);
        // 모델을 직접 골랐으면 그 모델로만. 자동이면 같은 모델이 두 번 끊었을 때 다음 모델로
        const again = await callGemini(!cut ? { ...ask, prefer: CLAUDE } : { ...ask, system: (two ? two.board : system) + SEAM_NOTE, prefer: CLAUDE, skip: undefined,
          contents: [...base, { role: 'model', parts: [{ text: done.slice(since).join('\n') }] }, { role: 'user', parts: [{ text: CONTINUE_TEXT + tongueNote(lang) }] }] }).catch(() => null);
        if (!again?.ok) break;
        r = again; info = {};
      }
      // 개념 1부가 정상 종료(STOP)됐는데 chapter 줄을 깜빡했으면 자동으로 붙여 2부로 이어지게 한다
      if (cStage === 1 && !hasSummary && !awaited && !chapterNext && n >= 8 && info.finishReason === 'STOP' && !ac.signal.aborted) {
        send({ cmd: 'chapter', part: 1, total: 2 });
      }
      if (two && !awaited && n && !ac.signal.aborted) give({ cmd: 'await' });
      if (aimed || bones.made) console.log(`프로그램이 채움: 짚기 ${aimed}, 수업 틀 ${bones.made}`);
      // 끝난 이유와 이번 턴 토큰·예상 비용을 화면에 알려 준다: 출력 한도(MAX_TOKENS)에 걸려 잘렸을 때만 화면이 이어 받는다
      if (n) {
        const { byModel: _omitByModel, ...publicTotals } = turnTotals;
        res.write(JSON.stringify({ cmd: 'end', ...(two && { explain: two.text }), finish: info.finishReason ?? '', ...(turnTotals.calls ? { usage: { ...publicTotals, krw: +(turnTotals.usd * KRW_PER_USD).toFixed(2), savedKrw: +(turnTotals.savedUsd * KRW_PER_USD).toFixed(2), billing: BILLING, hybrid: hasHybrid() } } : {}) }) + '\n');
      }
      // 답은 끝났고 여기부터는 덤이다: 화면은 이 그림을 기다리지 않는다 (수업이 먼저 끝나면 버린다)
      if ((awaited || chapterNext) && !two && !ac.signal.aborted && pictureMissing(contents, sentCmds, beats, mode, subj.id, turnPlan?.visual ?? null)) {
        const tLate = Date.now(), id = `late${contents.length}`, got = [], li = {};
        let why = '', lateTier = '';
        try {
          const lr = await callGemini({ ...ask, prefer: CLAUDE, skip: undefined, tell: undefined, thinking: 'low', signal: AbortSignal.any([ac.signal, AbortSignal.timeout(30_000)]),
            contents: [...ask.contents, { role: 'model', parts: [{ text: done.join('\n') }] }, { role: 'user', parts: [{ text: latePictureNote(id, mode) + tongueNote(lang) }] }] });
          lateTier = lr.keyTier || '';
          if (lr.ok) for await (const c of commands(lr.body.pipeThrough(new TextDecoderStream()), li)) { if (tidy(c) && !leaked(c, lang, asksKo)) got.push(c); }
          else { why = `응답 ${lr.status}`; await lr.body?.cancel(); }
        } catch (e) { why = e.name; }                         // 못 받아도 수업은 그대로 간다
        const list = latePart(got, id, T);
        if (list.length && !ac.signal.aborted) res.write(JSON.stringify({ cmd: 'late', list }) + '\n');
        console.log(`빠진 그림: ${list.length ? `${list.find(c => PICTURES.has(c.cmd)).cmd} 받음` : `못 받음(${why || got[0]?.cmd || '빈 답'})`}, ${((Date.now() - tLate) / 1000).toFixed(1)}초`);
        logUsage('빠진 그림', r.model, li.usage, lateTier);
        if (li.usage) recordCall({ kind: sit.kind, situation: '빠진 그림 받기', model: li.modelVersion || r.model, usage: li.usage, req, lesson: req.headers['x-tutor-lesson'], ms: Date.now() - tLate, keyTier: lateTier });
      }
      if (isLocal(req) || process.env.TUTOR_DEV) writeFile(new URL('./last-turn.txt', import.meta.url), raws).catch(() => {});   // 프롬프트 다듬을 때 볼 모델 원문
      if (!n) {
        console.log(`빈 턴${info.error ? ` (${String(info.error).slice(0, 120)})` : ''}: 종료 ${info.finishReason ?? '없음'}, 받은 글 ${(info.raw ?? '').length}자`);
        res.write(JSON.stringify({ cmd: 'error', text: info.finishReason === 'refusal' ? T.err`이 질문에는 답할 수 없어요. 수학이나 과학 질문으로 바꿔서 물어봐 주세요.` : T.err`설명을 만들다가 잠깐 꼬였어요. '다시 시도'를 눌러 주세요.` }) + '\n');
      }
      return res.end();
    }
    // 교사용 노트(풀이 계획): 수업 시작 때 한 번, 튜터와 병렬로
    if (req.method === 'POST' && pathname === '/api/plan') {
      const { contents, profile, memory, model, mode, style, scope, grade, exam, shelfPin, subject } = await readJson(req);
      const paidOnly = await isPaidOnly(req);
      const modeHint = mode === 'lecture'
        ? '\n\nSTYLE: Uninterrupted lecture flow from intuition to full worked solution and wrap-up.'
        : '\n\nSTYLE: Interactive 1:1 tutoring with bite-sized steps and short check-in questions for the student.';
      const planQ = shelfQueryOf(contents);
      const subj = shelfSubject(detectSubjectFromContents(contents, { subject }), planQ, { grade, scope });
      const subjGuide = subjectPrompt(subj.id);
      const isCounseling = !shelfPin && detectCounseling(planQ);
      const roadmapRef = isCounseling ? roadmapPrompt(planQ, { grade, exam, subject: subj.id, force: true }) : '';
      const shelfRef = isCounseling ? '' : shelfPrompt(planQ, { grade, scope, pin: shelfPin });
      const skillRef = isCounseling ? '' : skillPrompt(planQ, { exam, grade, subject: subj.id, style });
      const planIntent = bookIntentNote(contents, false);
      const planContents = planIntent ? noteAtEnd(contents, planIntent) : contents;
      const r = await callGemini({ system: inTongue(PLANNER + modeHint + planStylePrompt(style) + (lang === 'ko' ? scopePrompt(scope, grade) : rangePrompt(lang, scope, LangKit.grade(GRADES.indexOf(grade), '', lang))) + about(profile, memory) + subjGuide + roadmapRef + shelfRef + skillRef, lang), contents: planContents, thinking: PLAN_THINKING, prefer: CLAUDE, skip: undefined, signal: ac.signal, paidOnly });
      if (!r.ok) return failFrom(res, r, CLAUDE, lang);
      const info = {};
      try {
        for await (const _ of commands(r.body.pipeThrough(new TextDecoderStream()), info));
      } finally {
        recordCall({ kind: '풀이 계획', situation: '풀이 계획 (과외 시작)', model: info.modelVersion || r.model, usage: info.usage, req, lesson: req.headers['x-tutor-lesson'], ms: Date.now() - t0, keyTier: r.keyTier });
      }
      console.log(`풀이 계획 완료: ${sec()}초, ${info.raw.length}자`);
      logUsage('계획', r.model, info.usage, r.keyTier);
      if (isLocal(req) || process.env.TUTOR_DEV) writeFile(new URL('./last-plan.txt', import.meta.url), info.raw).catch(() => {});
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end(info.raw);
    }
    // 홈페이지(로그인 전 첫 화면)와 그 그림·수업 획
    if (req.method === 'GET' && wantsHome(req)) {
      return sendPage(res, (await readFile(new URL('./home.html', import.meta.url), 'utf8')).replaceAll('%ORIGIN%', process.env.RENDER_EXTERNAL_URL || ''));
    }
    if (req.method === 'GET' && /^\/home\/voice-(seoyeon|jiwoo|haeun|haneul|minjun)\.mp3$/.test(pathname)) {
      const id = pathname.slice(12, -4), spec = HOME_VOICES[id];
      const hit = homeVoiceCache.get(id) || await readFile(new URL('.' + pathname, import.meta.url)).catch(() => null);
      if (hit) {
        if (!homeVoiceCache.has(id)) homeVoiceCache.set(id, hit);
        res.writeHead(200, { 'content-type': 'audio/mpeg', 'content-length': hit.length, 'cache-control': 'public, max-age=604800' });
        return res.end(hit);
      }
      if (!DASHSCOPE_KEY) return res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' }).end('미리듣기 음성 준비 중이에요.');
      try {
        const out = await synthesizeQwenTts({ text: spec.text, voice: spec.voice, style: spec.style, lang: 'ko', signal: ac.signal });
        homeVoiceCache.set(id, out.buf);
        res.writeHead(200, { 'content-type': out.contentType || 'audio/mpeg', 'content-length': out.buf.length, 'cache-control': 'public, max-age=604800' });
        return res.end(out.buf);
      } catch {
        if (ac.signal.aborted) return;
        return res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' }).end('미리듣기 음성을 불러오지 못했어요.');
      }
    }
    if (req.method === 'GET' && /^\/home\/[\w-]+\.(?:webp|jpg|js)$/.test(pathname)) {
      const body = await readFile(new URL('.' + pathname, import.meta.url)).catch(() => null), js = pathname.endsWith('.js');
      if (!body) return res.writeHead(404).end();
      res.writeHead(200, { 'content-type': js ? 'text/javascript; charset=utf-8' : pathname.endsWith('.jpg') ? 'image/jpeg' : 'image/webp', 'cache-control': js ? 'no-cache' : 'public, max-age=86400' });
      return res.end(body);
    }
    if (req.method === 'GET' && pathname === '/') {
      return sendPage(res, localize('index.html', await readFile(new URL('./index.html', import.meta.url), 'utf8'), lang));
    }
    if (req.method === 'GET' && pathname === '/ink.js') {
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' });
      return res.end(localize('ink.js', await readFile(new URL('./ink.js', import.meta.url), 'utf8'), lang));
    }
    if (req.method === 'GET' && pathname === '/workbook.js') {
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' });
      return res.end(localize('workbook.js', await readFile(new URL('./workbook.js', import.meta.url), 'utf8'), lang));
    }
    // 시험용 사이트(TUTOR_DEV)에서만: 판서 재생 파일 (dev/replays/이름.ndjson)
    if (req.method === 'GET' && process.env.TUTOR_DEV && /^\/dev\/replays\/[\w-]+\.ndjson$/.test(pathname)) {
      const body = await readFile(new URL('.' + pathname, import.meta.url)).catch(() => null);
      if (!body) return res.writeHead(404).end();
      res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-cache' });
      return res.end(body);
    }
    if (req.method === 'GET' && /^\/(boardkit|excelkit|stagekit|figscan|figkit|mendkit|savekit|boardpages|rhythm|bigboard|bookboard|probkit|strokekit|botkit|langkit|pagekit)\.js$/.test(pathname)) {
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' });
      return res.end(localize(pathname.slice(1), await readFile(new URL('.' + pathname, import.meta.url), 'utf8'), /^\/(?:langkit|pagekit)\.js$/.test(pathname) ? 'ko' : lang));
    }
    // 관리자용 API 비용 기록 화면 (학생 화면에는 링크가 안 보인다. 데이터는 아래 /api/admin/usage가 관리자에게만 준다)
    if (req.method === 'GET' && pathname === '/admin') {
      return sendPage(res, await readFile(new URL('./admin.html', import.meta.url), 'utf8'));
    }
    if (req.method === 'GET' && (pathname === '/privacy' || pathname === '/terms')) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=3600' });
      return res.end(await readFile(new URL(`.${pathname}.html`, import.meta.url)));
    }
    // 앱 내 계정 삭제(회원 탈퇴)
    if (req.method === 'POST' && pathname === '/api/account/delete') {
      const t = bearerOf(req), out = await deleteAccount(t).catch(e => (console.log('계정 삭제 실패:', String(e.message).slice(0, 160)), { status: 502, ok: false, error: '아직 다 지우지 못했어요. 잠시 뒤 다시 눌러 주세요.' }));
      if (out.ok) { tokens.delete(t); owners.delete(t); }
      res.writeHead(out.status ?? 200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(JSON.stringify(out));
    }
    if (req.method === 'GET' && pathname === '/api/admin/check') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(JSON.stringify({ admin: await isAdmin(req) }));
    }
    if (req.method === 'GET' && pathname === '/api/admin/usage') {
      if (!(await isAdmin(req))) return res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' }).end('관리자만 볼 수 있어요.');
      const days = Number(new URL(req.url, 'http://localhost').searchParams.get('days')) || 30;
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(JSON.stringify(await usageReport(days, req)));
    }
    if (req.method === 'GET' && pathname === '/api/usage') {
      const admin = await isAdmin(req);
      const persisted = await todayUsageCounts(req, usageDay, admin);
      const snap = getUsageSnapshot(persisted);
      const totalToday = snap.models.reduce((s, m) => s + (m.totalToday || 0), 0);
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(JSON.stringify({
        day: snap.day, singleModel: true, paidOnly: true, totalToday, persisted: Boolean(persisted),
        models: [{ id: 'ai-tutor', label: 'AI 선생님', paidOnlyModel: true, today: totalToday, freeToday: 0, paidToday: totalToday, totalToday, dailyLimit: 0, rpmUsed: 0, rpmLimit: 0, restingUntil: 0, remainingSec: 0 }],
      }));
    }
    if (req.method === 'POST' && pathname === '/api/workbook/ask') {
      const { question, image_b64, image_mime, has_student_ink, page_label, study_mode, tiki_history, recent, profile, memory, model, thinking, focus, auto_focus, page_pdf_map, focus_crop_b64, style, voiceStyle, scope, grade, exam, fig_b64, fig_desc, subject } = await readJson(req);
      const paidOnly = await isPaidOnly(req);
      const mode = study_mode === 'review' || study_mode === 'tiki' ? study_mode : 'explain';
      const wbQuery = [question, focus?.pdf_text, auto_focus?.allText, focus?.quote, page_label].filter(Boolean).join(' ');
      const wbSubj = shelfSubject(detectSubject(wbQuery, { subject }), wbQuery, { grade, scope });
      const wbSubjGuide = subjectWorkbookPrompt(wbSubj.id);
      const wbShelfRef = shelfPrompt(wbQuery, { grade, scope });
      const wbSkillRef = skillPrompt(wbQuery, { exam, grade, subject: wbSubj.id, style });
      const ko = lang === 'ko', system = inTongue(buildWorkbookSystem(mode, profile, style, Boolean(fig_b64), ko ? scopePrompt(scope, grade) : rangePrompt(lang, scope, LangKit.grade(GRADES.indexOf(grade), '', lang)), memory) + wbSubjGuide + voiceStylePrompt(voiceStyle) + wbShelfRef + wbSkillRef, lang);
      const histLines = (mode === 'tiki' && Array.isArray(tiki_history))
        ? tiki_history.slice(-6).map(t => `- ${t.role === 'student' ? '학생' : '선생님'}: ${String(t.text || '').trim()}`).filter(Boolean)
        : [];
      const histBlock = histLines.length ? `=== 지금까지의 티키타카 대화 ===\n${histLines.join('\n')}\n\n` : '';
      const prev = mode !== 'tiki' && Array.isArray(recent)
        ? recent.slice(-3).map((t, k) => `[앞선 질문 ${k + 1}] ${String(t?.q || '').slice(0, 300)}\n[그때 풀이]\n${String(t?.a || '').slice(0, 1500)}`)
        : [];
      const prevBlock = prev.length ? `=== 이 쪽에서 앞서 나눈 질문과 풀이 (학생이 이어서 묻는 것일 수 있음) ===\n${prev.join('\n\n')}\n\n` : '';
      const inkNote = has_student_ink ? '학생이 현재 화면 위에 펜으로 필기/풀이를 남겼습니다. 학생 손글씨 내용을 함께 읽어 해석하세요.' : '학생 별도 펜 필기 없음.';
      const focusBlock = focusPrompt(focus, Boolean(focus_crop_b64));
      const autoBlock = !focus ? autoFocusPrompt(auto_focus, Boolean(focus_crop_b64)) : '';
      const intentBlock = questionIntentPrompt(question, focus, auto_focus);
      const mapBlock = pagePdfMapPrompt(page_pdf_map);
      const promptText = `=== 교재 화면 정보 ===\n${page_label || '교재/문제집 화면'}\n${inkNote}\n\n${prevBlock}${histBlock}${mapBlock}${focusBlock}${autoBlock}${intentBlock}=== 학생의 질문/응답 ===\n${String(question || '').trim() || '표시한 부분이나 풀이 과정을 보고 알기 쉽게 설명해 주세요.'}\n\n${ko ? scopeNote(scope, style, grade) : ''}${voiceStyleNote(voiceStyle) ? '\n' + voiceStyleNote(voiceStyle) : ''}`;
      // 시험용 사이트(TUTOR_DEV)에서 키가 없을 때: 미리 써 둔 답(dev/replays/wb-이름.json)으로 교재 필기 화면만 시험
      if (!KEY && process.env.TUTOR_DEV) {
        const name = (/#(wb-[\w-]+)/.exec(String(question || '')) || [])[1] || 'wb-parabola';
        const raw = JSON.parse(await readFile(new URL(`./dev/replays/${name}.json`, import.meta.url), 'utf8'));
        const out = await sanitizeWorkbookResult(raw, mode, fig_b64 ? { desc: fig_desc, ask: question } : null);
        out.meta = { model: 'dev-replay' };
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify(req.json?.wait ? { cmd: 'answer', data: out } : out) + '\n');   // 화면은 답을 줄(NDJSON)로 받는다
      }
      const b64Clean = String(image_b64 || '').replace(/^data:[^;]+;base64,/, '');
      const parts = [{ text: promptText }];
      if (b64Clean) parts.push({ inlineData: { mimeType: image_mime || 'image/jpeg', data: b64Clean } });
      // 고른 부분(또는 질문 번호로 자동 찾은 문제) 확대 그림 (같은 호출에 두 번째 그림으로: 질문 하나에 호출 한 번)
      const cropClean = String(focus_crop_b64 || '').replace(/^data:[^;]+;base64,/, '');
      if (cropClean) parts.push({ text: focus ? '[두 번째 그림: 학생이 고른 부분을 크게 잘라 낸 것]' : `[두 번째 그림: 학생이 지목한 ${auto_focus?.refLabel || '문제'}만 크게 확대해 잘라 낸 것 — 반드시 이 문제만 정확히 푸세요]` }, { inlineData: { mimeType: 'image/jpeg', data: cropClean } });
      // 인쇄된 그림의 점마다 번호를 붙인 도움 그림 (같은 호출에 함께)
      const figClean = String(fig_b64 || '').replace(/^data:[^;]+;base64,/, '');
      if (figClean) parts.push({ text: `[그림 점 번호] 이 쪽에 인쇄된 그림마다 화면이 찾은 점에 분홍 번호를 붙인 것. ${String(fig_desc || '').slice(0, 900)}` }, { inlineData: { mimeType: 'image/jpeg', data: figClean } },
        { text: '묻는 문제에 딸린 그림이 있으면 fig_points와 beats의 do를 비우지 말고, 말하는 순서대로 그 그림 위에 긋습니다. 학생이 표시해 달라고 한 것(꼭짓점, 대칭축, 보조선 등)은 하나도 빠뜨리지 않습니다.' });
      if (!ko) parts.push({ text: tongueNote(lang) });
      // 화면의 "생각 깊이"를 따른다 (없으면 빠른 'low')
      const level = ['low', 'medium', 'high'].includes(thinking) ? thinking : 'low';
      const { wait, skip, swapped } = req.json, tell = waitLines(res, wait);
      if (swapped) console.log(`학생이 단추로 모델을 바꿈(교재): ${[].concat(skip ?? []).at(-1)} 다음 모델로`);
      const r = await callGeminiJson({ system, contents: [{ role: 'user', parts }], modelPrefer: CLAUDE, thinking: level, signal: ac.signal, skip: undefined, tell, paidOnly });
      if (!r.ok) return failFrom(res, r, CLAUDE, lang);
      let jsonRes = tell || r.model === CLAUDE ? await readJsonStream(r.body, tell ?? (() => {})) : await r.json();
      logUsage('교재', r.model, jsonRes.usageMetadata, r.keyTier);
      recordCall({ kind: focus ? '드래그 질문' : '교재 필기', situation: focus ? '드래그 질문 · 교재' : `교재 필기 · ${{ explain: '풀이', review: '첨삭', tiki: '티키타카' }[mode]}${swapped ? ' · 모델 바꿔 받기' : ''}`,
        model: jsonRes.modelVersion || r.model, usage: jsonRes.usageMetadata, req, lesson: req.headers['x-tutor-lesson'], ms: Date.now() - t0, keyTier: r.keyTier });
      const textOf = j => (j.candidates?.[0]?.content?.parts || []).filter(p => !p.thought && p.text).map(p => p.text).join(''), rawText = textOf(jsonRes);
      let parsed;
      try { parsed = JSON.parse(fixTexEscapes(rawText)); } catch {
        const m = /\{[\s\S]*\}/.exec(rawText);
        if (!m) throw sayable(T`AI가 답을 이상한 모양으로 보냈어요. 다시 보내 주세요.`, 502);
        try { parsed = JSON.parse(fixTexEscapes(m[0]).replace(/,(\s*[}\]])/g, '$1')); }   // 끝에 남은 쉼표는 지우고 읽는다
        catch { console.warn(`교재 답 모양이 깨짐: ${m[0].length}자`); throw sayable(T`AI가 답을 이상한 모양으로 보냈어요. 다시 보내 주세요.`, 502); }
      }
      const wrong = wrongInBook(parsed, mode);
      if (wrong) {                                              // 틀린 계산이 있으면 한 번만 다시 받는다. 못 받으면 처음 답 그대로
        let fixed = false;
        const t1 = Date.now(), r2 = await callGeminiJson({ system, contents: [{ role: 'user', parts }, { role: 'model', parts: [{ text: rawText }] }, { role: 'user', parts: [{ text: wrong + tongueNote(lang) }] }], modelPrefer: CLAUDE, thinking: level, signal: AbortSignal.any([ac.signal, AbortSignal.timeout(60_000)]), paidOnly }).catch(() => null);
        try {
          if (r2?.ok) { const j2 = r2.model === CLAUDE ? await readJsonStream(r2.body, () => {}) : await r2.json(), p2 = JSON.parse(fixTexEscapes(/\{[\s\S]*\}/.exec(textOf(j2))[0]));
            recordCall({ kind: focus ? '드래그 질문' : '교재 필기', situation: '교재 필기 · 틀린 계산 다시 받기', model: j2.modelVersion || r2.model, usage: j2.usageMetadata, req, lesson: req.headers['x-tutor-lesson'], ms: Date.now() - t1, keyTier: r2.keyTier });
            if (p2.solution || p2.steps?.length) { parsed = p2; jsonRes = j2; fixed = true; } }
        } catch (e) { if (ac.signal.aborted) throw e; }
        console.log(`프로그램 검사(교재): 계산 틀림 → ${fixed ? '다시 받음' : '다시 못 받아 그대로 감'} ${((Date.now() - t1) / 1000).toFixed(1)}초`);
      }
      const out = await sanitizeWorkbookResult(parsed, mode, fig_b64 ? { desc: fig_desc, ask: question } : null);
      out.meta = {};
      if (tell) return res.end(JSON.stringify({ cmd: 'answer', data: out }) + '\n');
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify(out));
    }
    res.writeHead(404).end();
  } catch (e) {
    if (e.name === 'AbortError') return;
    if (!e?.say) console.error(`요청 처리 실패 (${req.method} ${pathOf(req).slice(0, 60)}):`, String(e?.message ?? e).slice(0, 200));
    const text = e?.say ? e.message : T.err`잠깐 문제가 생겼어요. 조금 뒤에 다시 해 주세요.`;
    if (res.lines || (res.headersSent && /ndjson/.test(String(res.getHeader('content-type'))))) return failLine(res, text);
    if (res.headersSent) return res.end();                // 이미 보내던 파일은 여기서 끝낸다
    const st = Number(e?.status) >= 400 && Number(e?.status) < 600 ? Number(e.status) : 500;
    res.writeHead(st, { 'content-type': 'text/plain; charset=utf-8' }).end(text);
  }
}).listen(PORT, process.env.HOST || '0.0.0.0', () => {
  console.log(`http://localhost:${PORT}  (생각 수준 튜터 ${THINKING} / 계획 ${PLAN_THINKING})  끄려면 Ctrl+C`);
  console.log(`태블릿: ${lanUrls().join(' , ') || '(와이파이 없음)'}  · ${CLOUD ? '계정으로 로그인해서 쓰기' : '접속 코드는 access-code.txt 또는 튜터 화면 ⚙️ 설정에'}`);
  console.log(`비용 기록을 적는 방법: ${usageWriter}`);
  if (shelfInfo.books || shelfInfo.skills || shelfInfo.roadmaps) console.log(`참고 지식: ${shelfInfo.books}권 · ${shelfInfo.cards}개 단원 · 실전 스킬 ${shelfInfo.skills || 0}개${shelfInfo.roadmaps ? ` · 학습 로드맵 ${shelfInfo.roadmaps}개` : ''}${OPEN_SUBJECTS ? ` / 수업에 연결(${OPEN_SUBJECTS.join('·')}만): ${shelfInfo.openBooks}권 · ${shelfInfo.openCards}개 단원 · 스킬 ${shelfInfo.openSkills}개 · 로드맵 ${shelfInfo.openRoadmaps}개` : ''}`);
  checkModels();
  if (!IS_SELFTEST) ensurePyWorker().catch(e => console.warn('graph_worker 예열 참고:', e.message));
  // 브라우저 자동으로 열기 (로그인 때 자동 실행하는 경우엔 --no-open으로 끈다)
  if (process.platform === 'win32' && !process.env.TUTOR_DEV && !process.argv.includes('--no-open'))   // 시험용으로 켤 때는 창을 띄우지 않는다
    exec(`start "" http://localhost:${PORT}`);
}).on('error', e => {
  console.error(e.code === 'EADDRINUSE' ? `포트 ${PORT}을(를) 이미 쓰고 있어요. 서버가 이미 켜져 있을 수 있어요: http://localhost:${PORT}` : e.message);
  process.exit(1);
});
