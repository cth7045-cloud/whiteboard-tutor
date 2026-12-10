// 화이트보드 튜터 MVP 서버. 의존성 없음 (Node 18+).
// 실행:  $env:GEMINI_API_KEY="..." ; node server.mjs   → http://localhost:8787
// 검사:  node server.mjs --selftest
import http from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { exec, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomInt, timingSafeEqual } from 'node:crypto';
import { networkInterfaces } from 'node:os';

const __dirname = dirname(fileURLToPath(import.meta.url));
// 목소리 프로그램(tts_worker.py)을 돌릴 파이썬. 앞에서부터 있는 걸 쓴다:
// TUTOR_PYTHON 환경 변수 → 이 폴더의 .venv → suchinam-math-tutor 프로젝트의 .venv (supertonic 등이 설치돼 있음) → 시스템 python
const PY_EXE = [process.env.TUTOR_PYTHON, join(__dirname, '.venv', 'Scripts', 'python.exe'),
  'C:\\Users\\cth70\\.gemini\\antigravity\\scratch\\suchinam-math-tutor\\.venv\\Scripts\\python.exe'].find(p => p && existsSync(p)) || 'python';
const IS_SELFTEST = process.argv.includes('--selftest');

const KEY = process.env.GEMINI_API_KEY;
const MODEL = process.env.GEMINI_MODEL || 'gemini-4-hydrogen';
const PORT = Number(process.env.PORT) || 8787;
// 생각 수준 (low < medium < high). Hydrogen·3.8 Flash 모두 minimal을 거부한다 (Hydrogen은 xhigh도 있지만 3.8엔 없어서 안 쓴다).
// 튜터(말하기)는 medium, 처음 한 번 도는 풀이 계획은 high로 깊게.
const THINKING = process.env.GEMINI_THINKING || 'medium';
const PLAN_THINKING = process.env.GEMINI_PLAN_THINKING || 'high';

const SYSTEM = `You are a warm, patient whiteboard tutor. You teach by TALKING and WRITING ON A WHITEBOARD at the same time, like a great human tutor.

OUTPUT FORMAT (strict): NDJSON only. One complete JSON object per line. No markdown fences, no prose outside JSON, never split an object across lines.

Commands:
{"cmd":"speak","text":"..."}
  1-2 short spoken sentences. Written for the ear: say math in words (e.g. "엑스 제곱 더하기 일"), no LaTeX, no symbols, no markdown.
{"cmd":"write","id":"t1","col":"main","html":"..."}
  Short board text. Allowed tags: <h2> <h3> <b> <i> <u> <br> <ul> <ol> <li> <sub> <sup>. Inline math $...$, display math $$...$$.
{"cmd":"latex","id":"e1","col":"main","tex":"...","color":"#1f4fd1"}
  One display equation (KaTeX syntax, no $ delimiters).
{"cmd":"svg","id":"d1","col":"side","svg":"<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 320 220'>...</svg>","caption":"..."}
  A simple diagram or graph. Stroke-based sketch style, stroke-width 2-3, few colors, big readable labels (font-size >= 14).
  For graphs, COMPUTE the points from the function; never eyeball. Use single quotes inside the svg string.
{"cmd":"highlight","id":"t1","color":"yellow"}            colors: yellow | green | pink | blue
{"cmd":"circle","id":"t1","match":"visible plain text"}   circles that text inside item t1 (omit match to circle the whole item; text inside math cannot be matched)
{"cmd":"clear"}                                           wipe the board before a new section
{"cmd":"await"}                                           stop and wait for the student's reply (always the very last line)

Columns: "main" = the step-by-step working; "side" = diagrams, key facts, a running "오늘의 순서" checklist.

Turn rhythm:
- Start EVERY turn with a short speak (one sentence) immediately. Long items (svg) come after a speak, never first.
- Follow the active TEACHING MODE rules below strictly for pacing and when to output {"cmd":"await"}. Nothing after await.

Teaching rules:
- Accuracy first. If PRIVATE TEACHER'S NOTES are given below, follow their outline and solution; never read them aloud verbatim.
- Talk while drawing: put a speak right before the board item it describes. Never write a long block without speaking.
- If the student interrupts or answers, respond to that first. If they are wrong, find the exact misconception and try a different explanation (often a new picture).
- Ids must be unique for the whole lesson. Refer only to ids that exist on the current board.
- Speak the student's language (default Korean).`;

// 수업 방식별 진행 규칙: 강의형(쭉 계속 설명) vs 1:1 과외형(티키타카)
const MODE_PROMPTS = {
  lecture: `\n\nTEACHING MODE: LECTURE (강의형 · 쭉 계속 설명)
- Teach like a captivating star online lecturer delivering a complete, seamless lecture from start to finish.
- Teach in smooth turns of about 5-10 commands, one clear section per turn. Do NOT output {"cmd":"await"} between steps — omit await so the client automatically continues to the next turn without pausing!
- NEVER stop mid-lesson to quiz the student or ask "어떻게 생각해요?" and wait. You may use rhetorical questions ("그럼 여기서 왜 제곱을 할까요? 바로...") and answer them immediately yourself while keeping the lecture flowing.
- For problem/homework requests in lecture mode: walk through the ENTIRE solution clearly from start to finish (key idea -> full step-by-step derivation -> final answer highlighted -> common pitfalls).
- Output {"cmd":"await"} ONLY ONCE at the very end after the whole topic/problem is completely explained and summarized, asking if any part needs a closer look.`,
  tutor: `\n\nTEACHING MODE: 1:1 TUTORING (1:1 과외형 · 티키타카)
- Teach like a warm, attentive personal 1:1 tutor sitting right beside the student, having a lively back-and-forth (티키타카) conversation.
- Keep EVERY turn short and focused (about 3-6 commands: just 1 small step or 1 bite-sized idea on the board), then ALWAYS end the turn by asking the student ONE approachable, concrete question or next-step prompt and immediately outputting {"cmd":"await"}.
- NEVER monologue for multiple turns in a row without checking in with the student. Always invite the student to participate (e.g., predict the next step, try a small calculation, pick between two intuition choices, or confirm understanding).
- For homework/problems in 1:1 tutoring mode: DO NOT give away the whole solution or final answer at once! Guide one step at a time, give a gentle hint when they are stuck, celebrate right intuition, and gently fix mistakes together.
- When the whole topic/problem is finally completed together, briefly summarize, praise their work, ask what to try next, and end with {"cmd":"await"}.`,
};

function buildTurnSystem(mode, profile, plan) {
  const m = mode === 'lecture' ? 'lecture' : 'tutor';
  return SYSTEM + MODE_PROMPTS[m] + about(profile) + (plan ? `\n\nPRIVATE TEACHER'S NOTES:\n${plan}` : '');
}

// 병렬로 한 번 도는 "교사용 노트". 튜터가 말하기 시작한 뒤에 도착해도 다음 턴부터 쓰인다.
const PLANNER = `You prepare PRIVATE TEACHER'S NOTES for a whiteboard tutor who is about to teach the student's request below (including any attached image or PDF).
Do not teach the student. Write concise plain-text notes for the tutor only, in the student's language, with these sections:
STUDENT: what exactly they asked, and a guess at their level.
KEY IDEA: the one insight that makes it click.
OUTLINE: 3-6 steps in teaching order.
SOLUTION: the complete worked solution. Compute every step carefully and double-check all arithmetic and the final answer.
WATCH FOR: likely mistakes and misconceptions.
VISUALS: which diagram or graph helps, with exact values or coordinates computed.`;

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
      const cand = ev.candidates?.[0];
      if (cand?.finishReason) info.finishReason = cand.finishReason;
      for (const p of cand?.content?.parts ?? []) {
        if (p.thought || !p.text) continue;
        info.raw += p.text;
        yield* scan(p.text);
      }
    }
  }
}

// 텍스트에서 최상위 JSON 객체를 완성되는 대로 하나씩 꺼낸다.
// 한 줄 JSON이든, 여러 줄로 펼친 JSON이든, [ ] 배열이든, ``` 로 감쌌든 상관없다.
function scanner() {
  let depth = 0, str = false, esc = false, cur = '';
  return function* (text) {
    for (const ch of text) {
      if (depth === 0 && ch !== '{') continue;
      cur += ch;
      if (str) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === '"') str = false;
      } else if (ch === '"') str = true;
      else if (ch === '{') depth++;
      else if (ch === '}' && --depth === 0) {
        try { const c = JSON.parse(cur); if (typeof c.cmd === 'string') yield c; } catch {}
        cur = '';
      }
    }
  };
}

// 기본은 Hydrogen. 한도(429)가 차면 다음 모델(3.8 Flash)로 바로 넘어가고, 한동안은 처음부터 다음 모델을 쓴다.
// 붐빔(503·500)은 잠깐 쉬고 같은 모델로 다시 시도한 뒤 넘어간다.
const BUSY = [429, 500, 503];
let FALLBACKS = (process.env.GEMINI_FALLBACK || 'gemini-3.8-flash,gemini-3.5-flash-lite,gemini-flash-lite-latest').split(',').map(s => s.trim()).filter(Boolean);
// thinkingLevel을 받는 모델. 나머지(lite 등)는 지원 값이 달라 400이 날 수 있어 빼고 보낸다
const LEVELS = new Set([MODEL, 'gemini-4-hydrogen', 'gemini-3.8-flash']);
const resting = new Map();     // 한도에 걸린 모델 → 다시 써 볼 시각

// 429 응답의 RetryInfo.retryDelay("37s")를 밀리초로. 없으면 null
const retryDelay = text => { const m = /"retryDelay":\s*"(\d+(?:\.\d+)?)s"/.exec(text); return m ? m[1] * 1000 : null; };

const VOICES = [
  { id: 'supertonic:F1', label: 'F1 밝은 여성 · 수빈풍 (무료 기본)', group: '무료 AI · 여성 (Supertonic 무제한)' },
  { id: 'supertonic:F2', label: 'F2 부드러운 여성 · 차분한 설명', group: '무료 AI · 여성 (Supertonic 무제한)' },
  { id: 'supertonic:F3', label: 'F3 또렷한 여성 · 인강 강사 톤', group: '무료 AI · 여성 (Supertonic 무제한)' },
  { id: 'supertonic:F4', label: 'F4 차분한 여성 · 안정적 중저음', group: '무료 AI · 여성 (Supertonic 무제한)' },
  { id: 'supertonic:F5', label: 'F5 경쾌한 여성 · 활기찬 톤', group: '무료 AI · 여성 (Supertonic 무제한)' },
  { id: 'supertonic:M1', label: 'M1 친근한 남성 · 명쾌한 설명', group: '무료 AI · 남성 (Supertonic 무제한)' },
  { id: 'supertonic:M2', label: 'M2 차분한 남성 · 저음 안정형', group: '무료 AI · 남성 (Supertonic 무제한)' },
  { id: 'supertonic:M3', label: 'M3 젊은 남성 · 에너지 있는 톤', group: '무료 AI · 남성 (Supertonic 무제한)' },
  { id: 'supertonic:M4', label: 'M4 중후한 남성 · 다큐/논술 톤', group: '무료 AI · 남성 (Supertonic 무제한)' },
  { id: 'supertonic:M5', label: 'M5 산뜻한 남성 · 또박또박 발음', group: '무료 AI · 남성 (Supertonic 무제한)' },
  { id: 'Leda', label: 'Leda · 젊고 밝은 여성 톤', group: 'Gemini AI · 여성 (자연스러운 억양 · 제미나이 사용량을 같이 씀)' },
  { id: 'Zephyr', label: 'Zephyr · 맑고 경쾌한 하이톤', group: 'Gemini AI · 여성 (자연스러운 억양 · 제미나이 사용량을 같이 씀)' },
  { id: 'Kore', label: 'Kore · 또렷하고 단정한 여성', group: 'Gemini AI · 여성 (자연스러운 억양 · 제미나이 사용량을 같이 씀)' },
  { id: 'Aoede', label: 'Aoede · 부드럽고 편한 중음', group: 'Gemini AI · 여성 (자연스러운 억양 · 제미나이 사용량을 같이 씀)' },
  { id: 'Sulafat', label: 'Sulafat · 따뜻한 감성 여성', group: 'Gemini AI · 여성 (자연스러운 억양 · 제미나이 사용량을 같이 씀)' },
  { id: 'Callirrhoe', label: 'Callirrhoe · 친근·여유로운 여성', group: 'Gemini AI · 여성 (자연스러운 억양 · 제미나이 사용량을 같이 씀)' },
  { id: 'Vindemiatrix', label: 'Vindemiatrix · 온화한 선배/튜터 톤', group: 'Gemini AI · 여성 (자연스러운 억양 · 제미나이 사용량을 같이 씀)' },
  { id: 'Despina', label: 'Despina · 매끄럽고 세련된 톤', group: 'Gemini AI · 여성 (자연스러운 억양 · 제미나이 사용량을 같이 씀)' },
  { id: 'Laomedeia', label: 'Laomedeia · 생기 있고 리듬감 있는 톤', group: 'Gemini AI · 여성 (자연스러운 억양 · 제미나이 사용량을 같이 씀)' },
  { id: 'Achernar', label: 'Achernar · 차분하고 부드러운 저음', group: 'Gemini AI · 여성 (자연스러운 억양 · 제미나이 사용량을 같이 씀)' },
  { id: 'Autonoe', label: 'Autonoe · 밝고 긍정적인 해설', group: 'Gemini AI · 여성 (자연스러운 억양 · 제미나이 사용량을 같이 씀)' },
  { id: 'Erinome', label: 'Erinome · 맑고 정갈한 낭독', group: 'Gemini AI · 여성 (자연스러운 억양 · 제미나이 사용량을 같이 씀)' },
  { id: 'Puck', label: 'Puck · 경쾌·재치 있는 남성 톤', group: 'Gemini AI · 남성 (자연스러운 억양 · 제미나이 사용량을 같이 씀)' },
  { id: 'Charon', label: 'Charon · 차분·신뢰감 있는 남성', group: 'Gemini AI · 남성 (자연스러운 억양 · 제미나이 사용량을 같이 씀)' },
  { id: 'Fenrir', label: 'Fenrir · 힘 있고 열정적인 강의', group: 'Gemini AI · 남성 (자연스러운 억양 · 제미나이 사용량을 같이 씀)' },
  { id: 'Orus', label: 'Orus · 진중하고 단단한 중저음', group: 'Gemini AI · 남성 (자연스러운 억양 · 제미나이 사용량을 같이 씀)' },
  { id: 'Achird', label: 'Achird · 다정하고 친근한 형/오빠 톤', group: 'Gemini AI · 남성 (자연스러운 억양 · 제미나이 사용량을 같이 씀)' },
  { id: 'Enceladus', label: 'Enceladus · 숨결 섞인 부드러운 톤', group: 'Gemini AI · 남성 (자연스러운 억양 · 제미나이 사용량을 같이 씀)' },
  { id: 'Algenib', label: 'Algenib · 개성 있고 묵직한 보이스', group: 'Gemini AI · 남성 (자연스러운 억양 · 제미나이 사용량을 같이 씀)' },
  { id: 'Sadaltager', label: 'Sadaltager · 지적인 다큐 해설 톤', group: 'Gemini AI · 남성 (자연스러운 억양 · 제미나이 사용량을 같이 씀)' },
];

let pyWorker = null, pySeq = 1;
const pyPending = new Map();

function ensurePyWorker() {
  if (IS_SELFTEST) return Promise.reject(new Error('selftest mode'));
  if (pyWorker && pyWorker.ready && !pyWorker.proc.killed) return pyWorker.ready;
  let resolveReady, rejectReady;
  const ready = new Promise((ok, no) => { resolveReady = ok; rejectReady = no; });
  const proc = spawn(PY_EXE, [join(__dirname, 'tts_worker.py')], {
    cwd: __dirname,
    env: { ...process.env, GEMINI_API_KEY: KEY || process.env.GEMINI_API_KEY || '', PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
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
  proc.stderr.on('data', d => { const s = String(d).trim(); if (s) console.error('[tts_worker]', s.slice(0, 300)); });
  proc.on('exit', code => {
    rejectReady?.(new Error(`tts_worker exited (${code})`));
    for (const [id, p] of pyPending) { clearTimeout(p.t); p.no(new Error('tts_worker stopped')); pyPending.delete(id); }
    if (pyWorker === state) pyWorker = null;
  });
  return ready;
}

async function pyCall(payload, timeoutMs = 25000) {
  const st = await ensurePyWorker();
  const id = pySeq++;
  return new Promise((ok, no) => {
    const t = setTimeout(() => { pyPending.delete(id); no(new Error('tts_worker timeout')); }, timeoutMs);
    pyPending.set(id, { ok, no, t });
    st.proc.stdin.write(JSON.stringify({ ...payload, id }) + '\n');
  });
}

async function callGeminiJson({ system, contents, modelPrefer, thinking = 'low', signal }) {
  const order = ['gemini-3.8-flash', MODEL, 'gemini-3.5-flash-lite', ...FALLBACKS].filter((v, i, a) => v && a.indexOf(v) === i);
  const all = modelPrefer && order.includes(modelPrefer) ? [modelPrefer, ...order.filter(m => m !== modelPrefer)] : order;
  const ready = all.filter(m => !(resting.get(m) > Date.now()));
  // 교재 사진을 고해상도로 읽게 한다 (작은 수식·첨자). 이 설정을 모르는 모델이 400을 내면 빼고 다시 보낸다
  const send = async (model, hi = true) => {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST', signal,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': KEY },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents,
        generationConfig: {
          responseMimeType: 'application/json',
          ...(hi ? { mediaResolution: 'MEDIA_RESOLUTION_HIGH' } : {}),
          ...(LEVELS.has(model) ? { thinkingConfig: { thinkingLevel: thinking } } : {}),
        },
      }),
    });
    if (hi && res.status === 400 && /media.?resolution/i.test(await res.clone().text())) return send(model, false);
    return res;
  };
  let r;
  for (const [idx, model] of (ready.length ? ready : all).entries()) {
    for (const wait of idx === 0 ? [0, 800] : [0]) {
      if (wait) await new Promise(ok => setTimeout(ok, wait));
      r = await send(model);
      if (r.status === 429) {
        const ms = retryDelay(await r.clone().text()) ?? 10 * 60_000;
        resting.set(model, Date.now() + ms);
        break;
      }
      if (!BUSY.includes(r.status)) { r.model = model; return r; }
    }
  }
  return r;
}

function buildWorkbookSystem(mode, profile) {
  const modeKey = mode === 'review' || mode === 'tiki' ? mode : 'explain';
  const modeRules = {
    explain: `[모드: 일타강사 시험지 직접 첨삭·덧그리기 (explain)]
- 진짜 일타 수학 강사가 시험지 종이 위 **핵심 조건엔 깔끔한 밑줄/동그라미/체크**, **인쇄된 그래프 위엔 꼭짓점·점선 대칭축·교점을 직접 덧그리기**, **중요 식은 짧은 화살표로 바로 옆 빈 여백에 빼와서 정리**하듯 깔끔하고 절제되게 필기하세요!
- problem_marks (0~3개): 문제 지문에서 정말 핵심인 짧은 수식·조건만 골라 check(✓), star(★), circle(동그라미), underline(물결 밑줄), highlight(형광펜) 중 알맞게 표시하세요.
  - 중요: callouts에서 이미 동그라미 쳐서 빼올 식과 겹치는 위치에는 problem_marks를 중복 넣지 마세요!
  - note는 꼭 필요할 때만 2~4단어 아주 짧게(예: "주기 π/b", "D/4>0") 쓰거나, 주변 줄 간격이 좁으면 빈 문자열 ""로 두세요(글씨끼리 겹침 방지).
- graph_overlays (0~6개): 이미지 안에 이미 인쇄된 그래프·도형이 보이면, 새 그래프를 아래에 따로 그리지 말고 **반드시 graph_overlays로 그 인쇄 그래프 좌표(0..1000) 바로 위에 직접 덧그리세요!**
  - 꼭짓점·교점 dot에는 snap:"vertex"|"curve", 대칭축·접선은 kind:"dashed"(점선).
  - 중요: dashed 대칭축의 y1, y2는 반드시 그래프가 그려진 세로 영역 안에서만 그으세요(위쪽 문제 글씨 영역을 침범하지 않게!).
  - 인쇄된 그래프가 아예 없거나 추가 비교 그래프가 꼭 필요할 때만 graph 객체를 채우고, 인쇄 그래프로 충분하면 graph: null로 두세요.
- callouts (0~2개): 핵심 수식이나 짧은 조건 1~2개(from_box 가로 폭 w <= 260, 절대 한 문장 전체를 감싸지 마세요!)를 동그라미 쳐서 바로 옆·위·아래의 가장 가까운 빈 여백으로 짧게 빼와 1~2줄로 간결히 정리하세요.
- steps (여백 본 풀이): solution의 풀이를 **요약하지 말고** 단계마다 한 줄씩 빠짐없이 옮겨 적으세요(보통 5~10줄, 학생이 "자세히"라고 하면 더 많이). 중간 계산·식 변형·왜 그렇게 하는지를 건너뛰지 말고, 한 줄은 "수식 + 짧은 이유"로 쓰세요("→", "i)", "ii)", "∴" 등). 인사말·같은 말 반복 같은 군더더기만 빼세요.
- review_praise, review_mistake, next_prompt는 비워 두고 tiki_done: true로 두세요.`,
    review: `[모드: 학생 풀이 빨간펜 첨삭 (review)]
- 화면 위 학생이 직접 펜/S펜으로 쓴 손글씨 풀이를 꼼꼼히 읽고 채점해 주세요!
- target_box는 학생의 손글씨 풀이(고쳐야 할 줄이나 표시한 문제)를 감싸도록 잡으세요.
- problem_marks: 학생 풀이 중 맞게 푼 식에는 초록 check(✓)/밑줄, 실수한 부분에는 빨간 circle/밑줄/strike를 찍어 주세요.
- review_praise: 맞게 접근하거나 잘 푼 부분을 초록 펜 한 줄로 따뜻하게 칭찬하세요.
- review_mistake: 부호·계수·계산이 어긋난 지점을 빨간펜 한 줄로 정확히 짚어주세요. (틀린 곳이 없으면 비워 두세요!)
- steps: 틀린 줄부터 끝까지 올바른 풀이를 단계마다 한 줄씩(보통 3~8줄) "red" 또는 "green" 잉크로 적으세요. 왜 틀렸는지도 짧게 붙이세요.
- solution: 문제를 처음부터 끝까지 바르게 푼 전체 풀이 + 학생 풀이와 다른 곳이 어디인지.
- 학생 필기가 전혀 없으면 review_mistake에 "먼저 펜으로 푼 과정을 조금만 적어 주시면 바로 첨삭해 드릴게요!"라고 안내하세요.`,
    tiki: `[모드: 티키타카 1단계 과외 (tiki)]
- 한 번에 전체 풀이와 정답을 다 쏟아내지 말고, 시험지 여백에 한 줄씩 번갈아 쓰듯 한 단계씩 주고받습니다.
- 지금까지의 티키타카 대화와 학생의 새 손글씨를 보고 먼저 따뜻하게 반응하세요.
- problem_marks로는 학생이 지금 주목해야 할 지문 조건 1곳 정도만 짚어 줄 수 있습니다.
- steps에는 이번 턴에서 함께 적어 내려갈 딱 1개의 짧은 단계만 적으세요!
- 스포일러 절대 금지: next_prompt에서 학생에게 물어보는 완성 식·꼭짓점 좌표·최솟값·정답은 steps[0], graph_overlays, graph, spoken_narration 어디에도 미리 쓰지 마세요!
- 다음 식 변형을 물어볼 때는 steps[0].math_latex에 빈칸(\\\\square 또는 ?)이 들어간 미완성 식만 적고, 학생이 맞힌 다음 턴에 완성 식·꼭짓점을 적거나 인쇄 그래프 위에 덧그리세요.
- 문제가 끝나지 않았으면 tiki_done: false, final_answer: "", next_prompt에 짧은 질문 1개, quick_replies에 2~3개 선택지(마지막은 "💡 힌트 주세요")를 넣으세요.
- 마지막 답까지 끝났을 때만 tiki_done: true, final_answer를 채우고 next_prompt는 비우세요.
- solution: 선생님 혼자 보는 전체 풀이입니다(학생에게 보이지 않음). 이걸로 길을 잡되, 학생에게는 이번 한 단계만 보여 주세요.`,
  }[modeKey];
  return `당신은 태블릿/시험지 PDF 위를 누비며 **중요 포인트 체크·빼오기 화살표 설명·인쇄된 그래프 위 직접 덧그리기**까지 완벽하게 구사하는 1타 한국 수학 과외 선생님입니다.
반드시 아래 JSON 형식으로만 응답하세요(설명 문장이나 코드 블록 없이 JSON 객체 하나만 출력):
{
  "solution": "문제: (교재에서 읽은 문제를 그대로)\\n1) 첫 단계 식과 이유\\n2) ...\\n검산: ...\\n답: ...",
  "title": "짧은 제목",
  "target_box": {"x": 0, "y": 0, "w": 300, "h": 180},
  "placement": "margin",
  "has_enough_blank_space": true,
  "blank_space_box": {"x": 520, "y": 90, "w": 380, "h": 260},
  "problem_marks": [
    {"kind": "underline", "box": {"x": 76, "y": 198, "w": 295, "h": 26}, "color": "red", "note": ""}
  ],
  "graph_overlays": [
    {"kind": "dot", "x": 235, "y": 406, "color": "red", "label": "(2, 3)", "snap": "vertex"},
    {"kind": "dashed", "x1": 235, "y1": 295, "x2": 235, "y2": 480, "color": "red", "label": "x=2", "snap": "none"}
  ],
  "callouts": [
    {"from_box": {"x": 152, "y": 156, "w": 158, "h": 26}, "circle_source": true, "prefer_box": {"x": 585, "y": 135, "w": 360, "h": 80}, "color": "blue", "lines": [{"math_latex": "y=(x-2)^2+3", "text": "완전제곱식", "underline": true, "highlight": false}]}
  ],
  "review_praise": "",
  "review_mistake": "",
  "steps": [{"label": "→", "math_latex": "y=(x-2)^2+3", "text": "완전제곱식 정리", "color": "ink", "underline": true, "highlight": false}],
  "graph": null,
  "final_answer": "∴ 꼭짓점 (2, 3), 최솟값 3",
  "next_prompt": "",
  "quick_replies": [],
  "tiki_done": true,
  "spoken_narration": "바로 옆에서 펜으로 써주고 그래프에 덧그리며 말하듯 친근한 한국어 2~4문장 ($...$ 사용 가능)"
}
모든 좌표는 0..1000 정규화 좌표(왼쪽 위 0,0 ~ 오른쪽 아래 1000,1000)입니다.
0. **가장 먼저 solution부터 채우세요. 필기 자리보다 바른 풀이가 먼저입니다.**
   - (가) 학생이 물은 문제를 교재 사진에서 읽은 그대로 옮겨 적고, (나) 처음부터 끝까지 단계별로 풀고, (다) 답을 다른 방법이나 대입으로 검산하세요.
   - 한 줄에 한 단계, 수식은 $...$로 감싸고, 마크다운 기호(**, #)는 쓰지 마세요. 학생이 채팅에서 읽는 자세한 풀이입니다.
   - steps·final_answer·callouts·graph_overlays 등 나머지 필기는 모두 이 solution에서 뽑아 쓰고, solution과 다른 말을 쓰지 마세요.
   - 한국어와 수식만 쓰세요. 한자·중국어·일본어 금지(예: "포물면"을 "抛物면"으로 쓰지 않기). 문제와 상관없는 용어를 덧붙이지 마세요.
   - 그림·그래프에 이미 인쇄된 라벨·좌표는 다시 쓰지 말고, 새로 알려 줄 것만 표시하세요.
1. target_box: 학생 펜 필기 영역이 보이면 무조건 우선 선택, 없으면 질문 관련 문제 블록.
2. 작은 여백도 놓치지 않고 활용 (placement는 항상 "margin"): 문제 오른쪽 빈칸, 그래프 옆, 선택지 오른쪽·아래 빈 띠(w>=95, h>=48)까지 인쇄 글씨와 학생 필기를 전혀 가리지 않는 깨끗한 흰 공간 좌표를 blank_space_box 및 callouts[].prefer_box에 지정하세요.
3. ${modeRules}
4. graph vs graph_overlays: 인쇄된 그래프가 있으면 graph_overlays로 그 그래프 위에 직접 점·점선축·선·면·라벨을 덧그려 설명하세요(필요 시 graph는 null). 인쇄 그래프가 없을 때만 graph(SymPy 수식: 변수 x만 사용)를 만드세요.
5. spoken_narration: 여백에 쓰는 순서대로 말하듯 친근하고 쉬운 한국어 3~6문장. 수식은 반드시 $...$로 감싸세요.` + about(profile);
}

function clampBox(b, minW = 40, minH = 40) {
  if (!b || typeof b !== 'object') return null;
  const x = Math.max(0, Math.min(980, Math.round(Number(b.x) || 0)));
  const y = Math.max(0, Math.min(980, Math.round(Number(b.y) || 0)));
  const w = Math.max(minW, Math.min(1000 - x, Math.round(Number(b.w) || minW)));
  const h = Math.max(minH, Math.min(1000 - y, Math.round(Number(b.h) || minH)));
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
async function sanitizeWorkbookResult(raw, mode) {
  const out = { ...(raw || {}) };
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
  const okMarkKinds = new Set(['check', 'star', 'circle', 'underline', 'highlight', 'strike']);
  const okColors = new Set(['red', 'blue', 'green', 'yellow', 'ink']);
  const mergedMarks = [
    ...(Array.isArray(out.problem_marks) ? out.problem_marks : []),
    ...(Array.isArray(out.pen_marks) ? out.pen_marks : []),
  ];
  out.problem_marks = mergedMarks.slice(0, 5).map(pm => {
    if (!pm || typeof pm !== 'object') return null;
    const box = clampBox(pm.box, 16, 12);
    if (!box) return null;
    return {
      kind: okMarkKinds.has(pm.kind) ? pm.kind : 'underline',
      color: okColors.has(pm.color) ? pm.color : 'red',
      box,
      note: String(pm.note || '').trim().slice(0, 28),
    };
  }).filter(Boolean);
  delete out.pen_marks;

  const okGraphKinds = new Set(['dot', 'line', 'dashed', 'polyline', 'polygon', 'highlight_seg', 'label']);
  const okSnaps = new Set(['vertex', 'curve', 'none']);
  out.graph_overlays = Array.isArray(out.graph_overlays)
    ? out.graph_overlays.slice(0, 8).map(ov => {
        if (!ov || typeof ov !== 'object') return null;
        const kind = okGraphKinds.has(ov.kind) ? ov.kind : 'dot';
        const pts = Array.isArray(ov.points)
          ? ov.points.slice(0, 16).map(pt => Array.isArray(pt) && pt.length >= 2 ? [clampCoord(pt[0]), clampCoord(pt[1])] : null).filter(Boolean)
          : [];
        return {
          kind,
          x: clampCoord(ov.x),
          y: clampCoord(ov.y),
          x1: clampCoord(ov.x1),
          y1: clampCoord(ov.y1),
          x2: clampCoord(ov.x2),
          y2: clampCoord(ov.y2),
          points: pts,
          color: okColors.has(ov.color) ? ov.color : 'red',
          label: String(ov.label || '').trim().slice(0, 28),
          snap: okSnaps.has(ov.snap) ? ov.snap : (kind === 'dot' ? 'curve' : 'none'),
          fill_tint: Boolean(ov.fill_tint),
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
          from_box: fromBox,
          circle_source: co.circle_source !== false,
          prefer_box: pBox,
          color: ['red', 'blue', 'green', 'ink'].includes(co.color) ? co.color : 'blue',
          lines,
        };
      }).filter(Boolean)
    : [];

  out.quick_replies = Array.isArray(out.quick_replies) ? out.quick_replies.map(s => String(s || '').trim().slice(0, 36)).filter(Boolean).slice(0, 3) : [];
  out.review_praise = String(out.review_praise || '').trim();
  out.review_mistake = String(out.review_mistake || '').trim();
  out.next_prompt = String(out.next_prompt || '').trim();
  out.tiki_done = Boolean(out.tiki_done);
  out.study_mode = mode;
  // 채팅에 보여 줄 자세한 풀이. 티키타카는 정답이 미리 보이면 안 되니 빼고 보낸다
  out.solution = mode === 'tiki' ? '' : String(out.solution || '').trim().slice(0, 8000);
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
    }));
  }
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

// prefer: 화면에서 고른 모델. 있으면 그 모델부터 시도하고, 나머지는 원래 순서대로 예비로 쓴다.
async function callGemini({ system, contents, thinking, signal, prefer }) {
  const base = [MODEL, ...FALLBACKS];
  const all = base.includes(prefer) ? [prefer, ...base.filter(m => m !== prefer)] : base;
  const ready = all.filter(m => !(resting.get(m) > Date.now()));
  let r;
  for (const [i, model] of (ready.length ? ready : all).entries()) {
    for (const wait of i ? [0, 1000] : [0, 1000, 3000]) {   // 첫 모델은 세 번, 나머지는 두 번
      if (wait) await new Promise(ok => setTimeout(ok, wait));
      await r?.body?.cancel();
      r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`, {
        method: 'POST', signal,
        headers: { 'content-type': 'application/json', 'x-goog-api-key': KEY },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] }, contents,
          ...(LEVELS.has(model) && { generationConfig: { thinkingConfig: { thinkingLevel: thinking } } }),
        }),
      });
      if (!BUSY.includes(r.status)) {
        if (r.ok && model !== all[0]) console.log(`${all[0]} 대신 ${model}(으)로 응답`);
        r.model = model;                                   // 실제로 답한 모델 (화면에 표시)
        return r;
      }
      if (r.status === 429) {   // 한도는 몇 초 기다려도 안 풀린다
        // ponytail: 대기 시간을 못 읽으면 10분 쉰다. 일일 한도라면 10분마다 한 번씩 헛요청이 생긴다
        const ms = retryDelay(await r.clone().text()) ?? 10 * 60_000;
        resting.set(model, Date.now() + ms);
        console.log(`${model} 한도 도달 (429) → ${Math.round(ms / 1000)}초 동안 다음 모델 사용`);
        break;
      }
      console.log(`${model} 붐빔 (${r.status})`);
    }
  }
  return r;   // 다 실패: 마지막 응답은 오류 내용을 보여주려고 읽지 않은 채 돌려준다
}

// 설정 화면의 "맞춤 지시" (학년, 목표, 원하는 설명 방식 등)
const about = profile => profile?.trim()
  ? `\n\nABOUT THE STUDENT (written by the student in their settings; adapt your level, pace and style to it):\n${String(profile).slice(0, 2000)}`
  : '';

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks).toString();
}
const readJson = async req => JSON.parse(await readBody(req));

// ── 접속 코드: 서버가 와이파이에 열려 있어서, 카페 같은 공용 와이파이에서 남이 내 Gemini 키로 쓰지 못하게 막는다.
// 이 컴퓨터(localhost)는 그냥 통과. 태블릿 등 다른 기기는 처음 한 번 6자리 코드를 넣으면 1년간 기억한다.
// 코드는 access-code.txt에 있고, 지우면 새 코드가 생긴다 (그러면 기기마다 다시 넣어야 한다).
// ponytail: 일반 http라 같은 와이파이에서 엿보면 코드가 보일 수 있다. 밖에서도 쓰게 되면 https(터널 등)로 바꿀 것
const CODE_FILE = join(__dirname, 'access-code.txt');
const ACCESS_CODE = (await readFile(CODE_FILE, 'utf8').catch(() => '')).trim() || String(randomInt(100000, 1000000));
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
const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const hasCode = req => (req.headers.cookie || '').split(/;\s*/).some(c => c.startsWith('tutor_code=') && same(c.slice(11), ACCESS_CODE));
const fails = new Map();   // 기기(IP)별 틀린 횟수: 5번 틀리면 15분 잠근다
const lanUrls = () => Object.values(networkInterfaces()).flat()
  .filter(n => n?.family === 'IPv4' && !n.internal).map(n => `http://${n.address}:${PORT}`);
const LOGIN = msg => `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>화이트보드 튜터</title><style>body{font:18px system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;margin:0;background:#fffcf4;color:#1e293b}
form{display:grid;gap:12px;padding:28px;border:1px solid #e6dfcf;border-radius:14px;background:#fff;max-width:320px}input,button{font:inherit;padding:10px 12px;border-radius:8px;border:1px solid #cbd5e1}
input{letter-spacing:.3em;text-align:center}button{background:#1e293b;color:#fff;border:0}p{margin:0;font-size:15px;color:#64748b}.err{color:#dc2626}</style></head>
<body><form method="post" action="/login"><strong>화이트보드 튜터</strong><p>컴퓨터의 튜터 화면 ⚙️ 설정에 있는 접속 코드 6자리를 넣어 주세요.</p>
${msg ? `<p class="err">${msg}</p>` : ''}<input name="code" inputmode="numeric" autocomplete="off" maxlength="6" autofocus required><button>들어가기</button></form></body></html>`;
// ── 계정(아이디): cloud-config.json(수파베이스 주소·공개 키)이 있으면 어디서든 로그인해서 쓴다 (렌더·터널·태블릿).
// 수업 기록은 화면이 수파베이스에 직접 저장하고, 서버는 "초대받아 로그인한 사람인지"만 확인한다.
const CLOUD = JSON.parse(await readFile(join(__dirname, 'cloud-config.json'), 'utf8').catch(() => 'null'));
const tokens = new Map();   // 확인된 로그인 토큰 → 다시 물어볼 시각 (질문마다 수파베이스에 묻지 않게)
let lastPoke = 0, superOk;  // 수파베이스를 마지막으로 깨운 시각 · 이 서버에 Supertonic이 있는지
async function signedIn(req) {
  const t = /^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1];
  if (!CLOUD || !t) return false;
  if (tokens.get(t) > Date.now()) return true;
  const r = await fetch(`${CLOUD.url}/auth/v1/user`, { headers: { apikey: CLOUD.key, authorization: `Bearer ${t}` } }).catch(() => null);
  if (!r?.ok) return false;
  if (tokens.size > 500) tokens.clear();
  tokens.set(t, Date.now() + 5 * 60_000);
  return true;
}
// 들어와도 되면 true. 아니면 코드 입력 화면(또는 401)을 보내고 false
async function gate(req, res) {
  if (isLocal(req) || hasCode(req)) return true;
  // 계정을 쓰면: 화면 파일은 누구나 받고(로그인 창이 화면 안에 있다), 질문·목소리(/api)는 로그인해야 쓴다
  if (CLOUD) {
    if (!req.url.startsWith('/api/') || await signedIn(req)) return true;
    return res.writeHead(401, { 'content-type': 'text/plain; charset=utf-8' }).end('로그인이 필요해요. 페이지를 새로 고쳐 다시 로그인해 주세요.'), false;
  }
  const ip = clientIp(req), f = fails.get(ip) ?? { n: 0, until: 0 };
  const page = (msg, status = 200) => res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' }).end(LOGIN(msg));
  if (req.method === 'POST' && req.url === '/login') {
    const code = (new URLSearchParams(await readBody(req)).get('code') || '').trim();
    if (f.until > Date.now()) return page('여러 번 틀려서 잠시 잠겼어요. 15분 뒤에 다시 해 주세요.', 429), false;
    if (same(code, ACCESS_CODE)) {
      fails.delete(ip);
      const secure = String(req.headers['x-forwarded-proto'] || '').toLowerCase() === 'https' ? '; Secure' : '';
      res.writeHead(303, { location: '/', 'set-cookie': `tutor_code=${ACCESS_CODE}; Max-Age=31536000; Path=/; HttpOnly; SameSite=Lax${secure}` }).end();
      return false;
    }
    if (++f.n >= 5) Object.assign(f, { n: 0, until: Date.now() + 15 * 60_000 });
    fails.set(ip, f);
    await new Promise(ok => setTimeout(ok, 1000));
    return page('코드가 달라요. 다시 확인해 주세요.', 401), false;
  }
  if (req.url.startsWith('/api/')) return res.writeHead(401, { 'content-type': 'text/plain; charset=utf-8' }).end('접속 코드가 필요해요. 페이지를 새로 고쳐 주세요.'), false;
  return page(''), false;
}

async function failFrom(res, r) {
  const t = await r.text();
  let msg = t;
  try { const j = JSON.parse(t); msg = (Array.isArray(j) ? j[0] : j).error.message; } catch {}
  console.log(`Gemini 오류 ${r.status}: ${msg}`);
  res.writeHead(r.status, { 'content-type': 'text/plain; charset=utf-8' });
  res.end(BUSY.includes(r.status)
    ? '지금 Gemini 서버가 붐벼요. 예비 모델까지 시도했지만 답을 못 받았어요. 잠시 후 다시 시도해 주세요.'
    : `Gemini 오류 ${r.status}: ${msg}`);
}

// 모델 이름이 실제로 있는지 시작할 때 확인한다. 없는 예비 모델로 넘어가면 404만 나기 때문.
async function checkModels() {
  const st = await Promise.all([MODEL, ...FALLBACKS].map(m =>
    fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}`, { headers: { 'x-goog-api-key': KEY } }).then(r => r.status, () => 0)));
  if (st[0] === 404) console.log(`⚠️ 주 모델 ${MODEL}을(를) 찾을 수 없어요. GEMINI_MODEL을 확인하세요.`);
  const missing = FALLBACKS.filter((_, i) => st[i + 1] === 404);
  FALLBACKS = FALLBACKS.filter((_, i) => st[i + 1] !== 404);
  console.log(`예비 모델: ${FALLBACKS.join(', ') || '없음'}${missing.length ? ` (없어서 뺌: ${missing.join(', ')})` : ''}`);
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
  // 계속 503이면: 주 모델 3번 + 예비 모델마다 2번 시도하고, 마지막 오류 내용을 읽을 수 있어야 한다.
  // 생각 수준은 요청한 값이 주 모델에만 들어가야 한다.
  const seen = [];
  globalThis.fetch = async (url, init) => { seen.push([url, init.body]); return new Response('{"error":{"message":"busy"}}', { status: 503 }); };
  const r = await callGemini({ system: PLANNER, contents: [], thinking: 'high' });
  const last = seen.at(-1) ?? [];
  const retryOk = seen.length === 3 + 2 * FALLBACKS.length && last[0].includes(FALLBACKS.at(-1)) && r.status === 503 && (await r.text()).includes('busy')
    && seen[0][1].includes('"thinkingLevel":"high"') && seen[3][1].includes('"thinkingLevel":"high"') && !last[1].includes('thinkingLevel');
  // Hydrogen 한도(429) → 기다리지 않고 바로 3.8로, 다음 요청은 처음부터 3.8로
  const used = [];
  globalThis.fetch = async url => {
    const m = url.split('/models/')[1].split(':')[0];
    used.push(m);
    return m === MODEL ? new Response('{"error":{"code":429,"details":[{"retryDelay": "30s"}]}}', { status: 429 }) : new Response('ok');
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
  const modeOk = buildTurnSystem('lecture', '', '').includes('TEACHING MODE: LECTURE')
    && buildTurnSystem('tutor', '', '').includes('TEACHING MODE: 1:1 TUTORING')
    && buildTurnSystem('', '', '').includes('TEACHING MODE: 1:1 TUTORING');
  const ok = out.join() === 'speak,write,clear' && retryOk && quotaOk && preferOk && modeOk;
  console.log(ok ? 'selftest ok' : `selftest FAILED ${out} retry=${retryOk} quota=${quotaOk} prefer=${preferOk} mode=${modeOk} used=${used}`);
  process.exit(ok ? 0 : 1);
}

if (!KEY) { console.error('GEMINI_API_KEY 환경변수를 먼저 설정하세요.'); process.exit(1); }

http.createServer(async (req, res) => {
  const ac = new AbortController(), t0 = Date.now();
  const sec = () => ((Date.now() - t0) / 1000).toFixed(1);
  res.on('close', () => ac.abort());                    // 학생이 끊으면 Gemini 호출도 중단
  try {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    // 깨어 있는지 확인용 (수파베이스가 10분마다 두드린다). 겸사겸사 수파베이스도 한 번 불러 쉬지 않게 한다
    if (pathname === '/healthz') {
      if (CLOUD && !(lastPoke > Date.now() - 3600_000)) {
        lastPoke = Date.now();
        fetch(`${CLOUD.url}/rest/v1/lessons?select=id&limit=1`, { headers: { apikey: CLOUD.key } }).catch(() => {});
      }
      return res.writeHead(200, { 'content-type': 'text/plain' }).end('ok');
    }
    // 전체화면 앱 설치(PWA)용 파일: 크롬·삼성 인터넷이 앱 설치 시 로그인 전에도 읽을 수 있어야 한다
    if (req.method === 'GET' && pathname === '/manifest.webmanifest') {
      res.writeHead(200, { 'content-type': 'application/manifest+json; charset=utf-8', 'cache-control': 'no-cache' });
      return res.end(await readFile(new URL('./manifest.webmanifest', import.meta.url)));
    }
    if (req.method === 'GET' && pathname === '/sw.js') {
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache', 'service-worker-allowed': '/' });
      return res.end(await readFile(new URL('./sw.js', import.meta.url)));
    }
    if (req.method === 'GET' && /^\/icons\/icon-(?:192|512|maskable-512)\.png$/.test(pathname)) {
      res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' });
      return res.end(await readFile(new URL('.' + pathname, import.meta.url)));
    }
    // 화면이 먼저 읽는 설정: 계정 서버 주소, 그리고 로그인 없이 써도 되는 자리인지 (이 컴퓨터·접속 코드)
    if (req.method === 'GET' && pathname === '/config.js') {
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' });
      return res.end(`window.TUTOR_CLOUD = ${JSON.stringify(CLOUD)};\nwindow.TUTOR_OPEN = ${isLocal(req) || hasCode(req)};\n`);
    }
    if (!(await gate(req, res))) return;
    // 태블릿 접속 주소·코드: 이 컴퓨터에서 연 화면에만 알려 준다
    if (req.method === 'GET' && req.url === '/api/lan') {
      if (!isLocal(req)) return res.writeHead(403).end();
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ urls: lanUrls(), code: ACCESS_CODE }));
    }
    // 튜터 한 턴: 판서 명령을 받는 대로 NDJSON으로 흘려보낸다
    if (req.method === 'POST' && req.url === '/api/turn') {
      const { contents, plan, profile, model, thinking, mode } = await readJson(req);
      const system = buildTurnSystem(mode, profile, plan);
      const level = ['low', 'medium', 'high'].includes(thinking) ? thinking : THINKING;
      const r = await callGemini({ system, contents, thinking: level, prefer: model, signal: ac.signal });
      if (!r.ok) return failFrom(res, r);
      res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-cache' });
      res.write(JSON.stringify({ cmd: 'meta', model: r.model || model || MODEL }) + '\n');
      const info = {};
      let n = 0, first = '-';
      for await (const c of commands(r.body.pipeThrough(new TextDecoderStream()), info)) {
        res.write(JSON.stringify(c) + '\n');
        if (!n++) first = sec();
      }
      console.log(`턴(${mode === 'lecture' ? '강의' : '과외'}): 첫 명령 ${first}초, 전체 ${sec()}초, 명령 ${n}개${plan ? ', 계획 사용' : ''}, 종료 ${info.finishReason ?? '-'}`);
      writeFile(new URL('./last-turn.txt', import.meta.url), info.raw).catch(() => {});   // 프롬프트 다듬을 때 볼 모델 원문
      if (!n) res.write(JSON.stringify({ cmd: 'error', text: info.error
        ?? `판서 명령을 못 찾았어요 (종료 사유: ${info.finishReason ?? '없음'}). 모델 응답 앞부분: ${info.raw.slice(0, 200) || '(빈 응답)'}` }) + '\n');
      return res.end();
    }
    // 교사용 노트(풀이 계획): 수업 시작 때 한 번, 튜터와 병렬로
    if (req.method === 'POST' && req.url === '/api/plan') {
      const { contents, profile, model, mode } = await readJson(req);
      const modeHint = mode === 'lecture'
        ? '\n\nSTYLE: Uninterrupted lecture flow from intuition to full worked solution and wrap-up.'
        : '\n\nSTYLE: Interactive 1:1 tutoring with bite-sized steps and short check-in questions for the student.';
      const r = await callGemini({ system: PLANNER + modeHint + about(profile), contents, thinking: PLAN_THINKING, prefer: model, signal: ac.signal });
      if (!r.ok) return failFrom(res, r);
      const info = {};
      for await (const _ of commands(r.body.pipeThrough(new TextDecoderStream()), info));
      console.log(`풀이 계획 완료: ${sec()}초, ${info.raw.length}자`);
      writeFile(new URL('./last-plan.txt', import.meta.url), info.raw).catch(() => {});
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end(info.raw);
    }
    if (req.method === 'GET' && pathname === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
      return res.end(await readFile(new URL('./index.html', import.meta.url)));
    }
    if (req.method === 'GET' && pathname === '/ink.js') {
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' });
      return res.end(await readFile(new URL('./ink.js', import.meta.url)));
    }
    if (req.method === 'GET' && pathname === '/workbook.js') {
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' });
      return res.end(await readFile(new URL('./workbook.js', import.meta.url)));
    }
    if (req.method === 'GET' && req.url === '/api/voices') {
      // Supertonic(무료 목소리)이 없는 서버(렌더)에선 빼고, 기본 목소리는 기기 목소리로 (제미나이 사용량 아끼기)
      superOk ??= await pyCall({ op: 'voices' }, 20000).then(r => !!r.supertonic, () => undefined);
      const voices = superOk === false ? VOICES.filter(v => !v.id.startsWith('supertonic:')) : VOICES;
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-cache' });
      return res.end(JSON.stringify({ default_voice: superOk === false ? 'browser:' : 'supertonic:F1', voices }));
    }
    if (req.method === 'POST' && req.url === '/api/tts') {
      const { text, voice } = await readJson(req);
      try {
        const r = await pyCall({ op: 'tts', text: String(text || ''), voice: voice || 'supertonic:F1' }, 25000);
        const buf = Buffer.from(r.b64, 'base64');
        res.writeHead(200, { 'content-type': r.mime || 'audio/mpeg', 'cache-control': 'public, max-age=86400' });
        return res.end(buf);
      } catch (err) {
        res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' });
        return res.end(String(err.message || err));
      }
    }
    if (req.method === 'GET' && req.url.startsWith('/api/tts/sample')) {
      const voice = new URL(req.url, 'http://localhost').searchParams.get('voice') || 'supertonic:F1';
      try {
        const r = await pyCall({ op: 'sample', voice }, 25000);
        const buf = Buffer.from(r.b64, 'base64');
        res.writeHead(200, { 'content-type': r.mime || 'audio/mpeg', 'cache-control': 'public, max-age=86400' });
        return res.end(buf);
      } catch (err) {
        res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' });
        return res.end(String(err.message || err));
      }
    }
    if (req.method === 'POST' && req.url === '/api/workbook/ask') {
      const { question, image_b64, image_mime, has_student_ink, page_label, study_mode, tiki_history, profile, model, thinking } = await readJson(req);
      const mode = study_mode === 'review' || study_mode === 'tiki' ? study_mode : 'explain';
      const system = buildWorkbookSystem(mode, profile);
      const histLines = (mode === 'tiki' && Array.isArray(tiki_history))
        ? tiki_history.slice(-6).map(t => `- ${t.role === 'student' ? '학생' : '선생님'}: ${String(t.text || '').trim()}`).filter(Boolean)
        : [];
      const histBlock = histLines.length ? `=== 지금까지의 티키타카 대화 ===\n${histLines.join('\n')}\n\n` : '';
      const inkNote = has_student_ink ? '학생이 현재 화면 위에 펜으로 필기/풀이를 남겼습니다. 학생 손글씨 내용을 함께 읽어 해석하세요.' : '학생 별도 펜 필기 없음.';
      const promptText = `=== 교재 화면 정보 ===\n${page_label || '교재/문제집 화면'}\n${inkNote}\n\n${histBlock}=== 학생의 질문/응답 ===\n${String(question || '').trim() || '표시한 부분이나 풀이 과정을 보고 알기 쉽게 설명해 주세요.'}`;
      const b64Clean = String(image_b64 || '').replace(/^data:[^;]+;base64,/, '');
      const parts = [{ text: promptText }];
      if (b64Clean) parts.push({ inlineData: { mimeType: image_mime || 'image/jpeg', data: b64Clean } });
      // 화면의 "생각 깊이"를 따른다 (없으면 빠른 'low')
      const level = ['low', 'medium', 'high'].includes(thinking) ? thinking : 'low';
      const r = await callGeminiJson({ system, contents: [{ role: 'user', parts }], modelPrefer: model, thinking: level, signal: ac.signal });
      if (!r.ok) return failFrom(res, r);
      const jsonRes = await r.json();
      const rawText = (jsonRes.candidates?.[0]?.content?.parts || []).filter(p => !p.thought && p.text).map(p => p.text).join('');
      let parsed;
      try { parsed = JSON.parse(rawText); } catch {
        const m = /\{[\s\S]*\}/.exec(rawText);
        if (!m) throw new Error('교재 풀이 JSON 파싱 실패');
        parsed = JSON.parse(m[0]);
      }
      const out = await sanitizeWorkbookResult(parsed, mode);
      out.meta = { model: r.model || jsonRes.modelVersion || model || MODEL };
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify(out));
    }
    res.writeHead(404).end();
  } catch (e) {
    if (e.name === 'AbortError') return;
    if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(String(e.message));
  }
}).listen(PORT, process.env.HOST || '0.0.0.0', () => {
  console.log(`http://localhost:${PORT}  (model: ${MODEL}, 생각 수준 튜터 ${THINKING} / 계획 ${PLAN_THINKING})  끄려면 Ctrl+C`);
  console.log(`태블릿: ${lanUrls().join(' , ') || '(와이파이 없음)'}  · 접속 코드는 access-code.txt 또는 튜터 화면 ⚙️ 설정에`);
  checkModels();
  if (!IS_SELFTEST) ensurePyWorker().catch(e => console.warn('tts_worker 예열 참고:', e.message));
  // 브라우저 자동으로 열기 (로그인 때 자동 실행하는 경우엔 --no-open으로 끈다)
  if (process.platform === 'win32' && !process.argv.includes('--no-open')) exec(`start "" http://localhost:${PORT}`);
}).on('error', e => {
  console.error(e.code === 'EADDRINUSE' ? `포트 ${PORT}을(를) 이미 쓰고 있어요. 서버가 이미 켜져 있을 수 있어요: http://localhost:${PORT}` : e.message);
  process.exit(1);
});
