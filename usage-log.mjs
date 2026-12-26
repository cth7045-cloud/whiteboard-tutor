// ── 상황별 API 사용 기록: 호출마다 "어떤 상황에서, 어느 모델로, 토큰을 얼마나" 썼는지 남긴다.
// 남기는 것: 시각, 사이트 이름, 상황 이름, 모델, 수업 번호(시작 시각 숫자), 입력·캐시·출력·생각 토큰, 걸린 시간.
// 남기지 않는 것: 학생 질문 내용, 그림, 수업 제목, API 키. (숫자와 상황 이름만)
// 저장: 계정(수파베이스)을 쓰는 곳(라이브 사이트)에서는 로그인한 사람의 요청이 자기 계정 이름으로 api_usage 표에 남긴다
//       (따로 비밀 키가 필요 없다. 표는 넣기만 되고, 읽기는 주인 계정만 된다). 그래서 서버를 다시 켜도 남는다.
//       로그인 없이 들어온 요청(이 컴퓨터·접속 코드 시험 사이트)은 data/api-usage.jsonl 파일과 메모리에 남긴다.
//       렌더 무료 서버의 파일은 다시 켜면 지워지므로, 시험 사이트 기록은 서버가 켜져 있는 동안만 남는다.
// 기록은 답을 다 보낸 뒤 모아서 20초마다 한 번에 보내므로 수업 속도나 AI 호출 수에는 영향이 없다.
import { readFile, appendFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { costUsd, BILLING, HYBRID, KRW_PER_USD } from './api-prices.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const FILE = join(__dirname, 'data', 'api-usage.jsonl');
const CLOUD = process.env.TUTOR_NO_CLOUD ? null : JSON.parse(await readFile(join(__dirname, 'cloud-config.json'), 'utf8').catch(() => 'null'));
export const SITE = (process.env.TUTOR_SITE || process.env.RENDER_SERVICE_NAME || 'pc').slice(0, 40);
const ON_RENDER = Boolean(process.env.RENDER || process.env.RENDER_SERVICE_NAME);

const pending = [];      // 아직 수파베이스에 못 보낸 기록 ({ row, token, tries })
const recent = [];       // 이 서버가 켜진 뒤의 기록 (파일·수파베이스를 못 읽을 때 대신 보여 줌)
let lastError = '', flushing = null;

const int = v => Math.max(0, Math.round(Number(v) || 0));
const lessonId = v => (/^\d{6,20}$/.test(String(v ?? '')) ? String(v) : null);
export const bearerOf = req => /^Bearer (.+)$/.exec(req?.headers?.authorization || '')?.[1] || '';

// Gemini 응답의 usageMetadata(또는 목소리 응답의 usage)를 숫자 네 개로
export function tokensOf(u) {
  if (!u) return null;
  const t = {
    input: int(u.promptTokenCount ?? u.total_input_tokens),
    cached: int(u.cachedContentTokenCount ?? u.total_cached_tokens),
    output: int(u.candidatesTokenCount ?? u.total_output_tokens),
    thoughts: int(u.thoughtsTokenCount ?? u.total_thought_tokens),
  };
  return t.input || t.output || t.thoughts ? t : null;
}

// 호출 하나 기록. situation: 화면에 보일 상황 이름, kind: 크게 묶는 이름, req: 로그인 표시(토큰)를 읽을 요청, keyTier: 'free' | 'paid'
export function recordCall({ kind, situation, model, usage, lesson, ms, req, keyTier }) {
  const t = tokensOf(usage);
  if (!t) return;
  let sit = String(situation || kind || '').trim();
  if (keyTier === 'free' && BILLING === 'paid' && !/\[무료\]$/.test(sit)) sit = `${sit.slice(0, 74)} [무료]`;
  const row = { at: new Date().toISOString(), site: SITE, kind: String(kind || '').slice(0, 40), situation: sit.slice(0, 80),
    model: String(model || '').replace(/^models\//, '').slice(0, 80), lesson: lessonId(lesson), ...t, ms: ms == null ? null : Math.min(int(ms), 3600000) };
  const token = CLOUD ? bearerOf(req) : '';
  recent.push(token ? { ...row, cloud: true } : row);
  if (recent.length > 5000) recent.splice(0, recent.length - 5000);
  if (token) {
    pending.push({ row, token, tries: 0 });
    if (pending.length > 5000) pending.splice(0, pending.length - 5000);
    if (pending.length >= 50) flush();
  } else if (!ON_RENDER) {
    mkdir(dirname(FILE), { recursive: true }).then(() => appendFile(FILE, JSON.stringify(row) + '\n')).catch(() => {});
  }
}

const toDb = r => ({ at: r.at, site: r.site, kind: r.kind, situation: r.situation, model: r.model, lesson: r.lesson,
  input_tokens: r.input, cached_tokens: r.cached, output_tokens: r.output, thought_tokens: r.thoughts, ms: r.ms });
const fromDb = x => ({ at: x.at, site: x.site, kind: x.kind, situation: x.situation, model: x.model, lesson: x.lesson,
  input: x.input_tokens, cached: x.cached_tokens, output: x.output_tokens, thoughts: x.thought_tokens, ms: x.ms });

// 모아 둔 기록을 계정별로 묶어 한 번에 보낸다. 실패하면 다음에 다시 (세 번까지: 로그인 표시는 한 시간쯤 지나면 만료된다)
export async function flush() {
  if (!CLOUD || !pending.length) return;
  if (flushing) return flushing;
  const batch = pending.splice(0, pending.length);
  flushing = (async () => {
    const byToken = new Map();
    for (const p of batch) (byToken.get(p.token) || byToken.set(p.token, []).get(p.token)).push(p);
    for (const [token, items] of byToken) {
      try {
        const r = await fetch(`${CLOUD.url}/rest/v1/api_usage`, {
          method: 'POST',
          headers: { apikey: CLOUD.key, authorization: `Bearer ${token}`, 'content-type': 'application/json', prefer: 'return=minimal' },
          body: JSON.stringify(items.map(p => toDb(p.row))),
          signal: AbortSignal.timeout(8000),
        });
        if (!r.ok) throw new Error(`수파베이스 ${r.status} ${(await r.text()).slice(0, 80)}`);
        lastError = '';
      } catch (e) {
        lastError = String(e.message || e).slice(0, 140);
        console.log('API 사용 기록 보내기 실패:', lastError);
        for (const p of items) if (++p.tries < 3) pending.push(p);
      }
    }
    flushing = null;
  })();
  return flushing;
}
if (CLOUD) {
  setInterval(flush, 20_000).unref();
  // 렌더가 서버를 다시 켤 때(SIGTERM) 남은 기록을 보내고 끈다 (최대 4초)
  for (const sig of ['SIGTERM', 'SIGINT']) process.once(sig, async () => {
    await Promise.race([flush(), new Promise(ok => setTimeout(ok, 4000))]);
    process.exit(0);
  });
}

// ── 상황 이름 정하기
const CONTINUE_TEXT = '(계속 설명해 주세요)';
// /api/turn: 수업 방식과 마지막 학생 말을 보고 상황을 고른다 (내용은 저장하지 않고 이름만)
export function turnSituation({ mode, contents, resume }) {
  const list = Array.isArray(contents) ? contents : [];
  const li = list.findLastIndex(m => m?.role === 'user');
  const last = list[li];
  const text = (last?.parts || []).map(p => (typeof p?.text === 'string' ? p.text : '')).join('').trim();
  const media = (last?.parts || []).some(p => p?.inlineData);
  const hadModel = list.slice(0, Math.max(0, li)).some(m => m?.role === 'model');
  const k = mode === 'lecture' ? '강의' : '과외';
  const sel = /^【고른 부분 · ([^】]+)】/.exec(text);
  if (sel) return { kind: '드래그 질문', situation: `드래그 질문 · ${sel[1].split(/\s/)[0].slice(0, 12)}` };
  if (text === CONTINUE_TEXT) {
    const prev = list.slice(0, Math.max(0, li)).findLast(m => m?.role === 'model');
    const isCh = /"cmd"\s*:\s*"chapter"\s*,\s*"part"\s*:\s*1\b/.test((prev?.parts || []).map(p => p?.text || '').join('\n'));
    return { kind: k, situation: isCh ? `${k} · 개념 2부 이어 받기` : `${k} · 자동 이어 받기` };
  }
  if (text.startsWith('방금 배운 내용으로')) return { kind: k, situation: `${k} · 확인 문제` };
  if (text.startsWith('내가 칠판에 펜으로 직접 푼 풀이')) return { kind: k, situation: `${k} · 내 풀이 첨삭` };
  if (resume) return { kind: '강의', situation: '강의 · 끊고 질문' };
  if (!hadModel || media) return { kind: k, situation: k === '강의' ? '강의 · 새 문제 본문' : '과외 · 첫 설명' };
  return { kind: k, situation: k === '강의' ? '강의 · 끝난 뒤 추가 질문' : '과외 · 학생 답에 이어서' };
}

// ── 관리자 화면용: 기록 읽기
// 계정 주인의 로그인 표시로 수파베이스에서 읽는다 (한 번에 1000줄씩)
async function readRemote(since, token) {
  const out = [];
  for (let off = 0; off < 50000; off += 1000) {
    const q = `select=at,site,kind,situation,model,lesson,input_tokens,cached_tokens,output_tokens,thought_tokens,ms&at=gte.${encodeURIComponent(since.toISOString())}&order=at.desc&limit=1000&offset=${off}`;
    const r = await fetch(`${CLOUD.url}/rest/v1/api_usage?${q}`, {
      headers: { apikey: CLOUD.key, authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) throw new Error(`수파베이스 ${r.status}`);
    const page = await r.json();
    out.push(...page.map(fromDb));
    if (page.length < 1000) break;
  }
  return out;
}
async function readFileRows(since) {
  const txt = await readFile(FILE, 'utf8').catch(() => '');
  const out = [];
  for (const line of txt.split('\n')) {
    if (!line) continue;
    try { const r = JSON.parse(line); if (new Date(r.at) >= since) out.push(r); } catch {}
  }
  return out;
}

export async function usageReport(days = 30, req) {
  const since = new Date(Date.now() - Math.max(1, Math.min(365, days)) * 86400_000);
  const token = CLOUD ? bearerOf(req) : '';
  const strip = ({ cloud, ...r }) => r;
  const inRange = r => new Date(r.at) >= since;
  // 이 서버에 남은 기록: 렌더에서는 메모리, 그 밖(이 컴퓨터)에서는 파일 + 계정으로 보낸 것
  const local = ON_RENDER ? recent.filter(inRange).map(strip) : [...await readFileRows(since), ...recent.filter(r => r.cloud && inRange(r)).map(strip)];
  const unsent = ON_RENDER ? recent.filter(r => !r.cloud && inRange(r)).map(strip) : await readFileRows(since);
  let rows = [], source, warn = '';
  if (token) {
    try {
      rows = await readRemote(since, token);
      // 아직 못 보낸 것, 로그인 없이 쓴(계정으로 안 보낸) 기록도 함께
      rows.push(...pending.map(p => p.row).filter(inRange), ...unsent);
      source = 'cloud';
    } catch (e) {
      rows = local;
      source = 'memory';
      warn = `계정 저장소를 읽지 못해서 이 서버에 남은 기록만 보여요 (${String(e.message || e).slice(0, 80)})`;
    }
  } else {
    rows = local;
    source = ON_RENDER ? 'memory' : 'file';
    if (ON_RENDER) warn = CLOUD
      ? '로그인하지 않고 열어서 이 서버가 켜진 뒤의 기록만 보여요. 튜터 화면에서 주인 계정으로 로그인한 뒤 열면 저장된 기록 전체가 보여요.'
      : '이 사이트는 계정 없이 접속 코드로만 쓰는 시험 사이트라, 서버가 켜져 있는 동안의 기록만 보여요 (서버가 다시 켜지면 지워져요).';
  }
  rows = rows.map(r => {
    const estUsd = costUsd(r);
    const free = BILLING === 'free' ? !/^claude/.test(r.model || '') : /\s*\[무료\]$/.test(r.situation || '');
    const usd = free && BILLING === 'paid' ? 0 : estUsd;
    return { ...r, free, estUsd, usd, priced: estUsd != null };
  });
  rows.sort((a, b) => (a.at < b.at ? 1 : -1));
  return {
    site: SITE, source, warn, billing: BILLING, hybrid: HYBRID, krwPerUsd: KRW_PER_USD, days, pendingCount: pending.length, lastError,
    unpricedModels: [...new Set(rows.filter(r => !r.priced).map(r => r.model))],
    rows,
  };
}
