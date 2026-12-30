// ── 상황별 API 사용 기록: 호출마다 "어떤 상황에서, 어느 모델로, 토큰을 얼마나" 썼는지 남긴다.
// 남기는 것: 시각, 사이트 이름, 상황 이름, 모델, 수업 번호(시작 시각 숫자), 입력·캐시·출력·생각 토큰, 걸린 시간.
// 남기지 않는 것: 학생 질문 내용, 그림, 수업 제목, API 키. (숫자와 상황 이름만)
// 저장: 계정(수파베이스)을 쓰는 곳(라이브 사이트)에서는 로그인한 사람의 요청을 api_usage 표에 남긴다 (읽기는 주인 계정만). 그래서 서버를 다시 켜도 남는다.
//       서버 열쇠(SUPABASE_SERVICE_ROLE_KEY)가 있으면 서버가 직접 적고 by_server 칸에 표시한다. 없으면 그 회원의 로그인 표시로 적는다.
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
let serverKeyOk = true;   // 열쇠가 틀렸거나 표가 아직 준비되지 않았으면 false: 회원 로그인 표시로 돌아가 기록이 끊기지 않게
const SERVER_KEY = CLOUD ? (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim() : '';
export const usageWriter = !CLOUD ? '파일' : SERVER_KEY ? '서버 열쇠' : '회원 로그인 표시';
const ON_RENDER = Boolean(process.env.RENDER || process.env.RENDER_SERVICE_NAME);

const pending = [];      // 아직 수파베이스에 못 보낸 기록 ({ row, token, tries })
let inFlight = [];       // 지금 수파베이스로 보내는 중인 기록 (flush 도중 조회 시 누락 방지)
const recent = [];       // 이 서버가 켜진 뒤의 기록 (파일·수파베이스를 못 읽을 때 대신 보여 줌)
let lastError = '', flushing = null, flushTimer = null;
const todayCache = new Map();   // `${dayStr}|${scope}` → { at, data }

const int = v => Math.max(0, Math.round(Number(v) || 0));
const lessonId = v => (/^\d{6,20}$/.test(String(v ?? '')) ? String(v) : null);
export const bearerOf = req => /^Bearer (.+)$/.exec(req?.headers?.authorization || '')?.[1] || '';
export const laQuotaDay = (d = new Date()) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });

// 구글이 응답에 돌려주는 실제 모델 버전(gemini-3.8-flash-001, gemini-3.5-flash-lite 등)을 사용량 카드의 기준 모델 ID로 정규화한다
export function canonicalUsageModel(model) {
  const m = String(model || '').replace(/^models\//, '').trim();
  if (!m) return '';
  if (/^gemini-3\.8-flash-tts\b/.test(m)) return 'gemini-3.8-flash-tts';
  if (/^gemini-4-hydrogen\b/.test(m)) return 'gemini-4-hydrogen';
  if (/^gemini-helium\b/.test(m)) return 'gemini-helium';
  if (/^gemini-3\.8-flash\b/.test(m)) return 'gemini-3.8-flash';
  if (/^gemini-3\.6-flash\b/.test(m)) return 'gemini-3.6-flash';
  if (/flash-lite/.test(m)) return 'gemini-flash-lite-latest';
  if (/^claude-haiku\b/.test(m)) return 'claude-haiku-5-5';
  if (/^qwen-audio-3\.1-tts-flash\b/.test(m)) return 'qwen-audio-3.1-tts-flash';
  if (/^qwen-audio-3\.1-tts-plus\b/.test(m)) return 'qwen-audio-3.1-tts-plus';
  if (/^qwen3-tts-instruct-flash\b/.test(m)) return 'qwen3-tts-instruct-flash';
  if (/^qwen3-tts-flash\b/.test(m)) return 'qwen3-tts-flash';
  return m;
}

const rowSig = r => `${r.at}|${r.model}|${r.input}|${r.output}|${r.thoughts}|${r.situation}`;
function dedupeRows(list) {
  const seen = new Set(), out = [];
  for (const r of list) {
    const k = rowSig(r);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(r);
  }
  return out;
}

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
  todayCache.clear();
  if (token) {
    pending.push({ row, token, uid: req?.uid || '', tries: 0 });
    if (pending.length > 5000) pending.splice(0, pending.length - 5000);
    if (pending.length >= 20) flush();
    else { clearTimeout(flushTimer); flushTimer = setTimeout(flush, 2000); flushTimer.unref?.(); }
  } else if (!ON_RENDER) {
    mkdir(dirname(FILE), { recursive: true }).then(() => appendFile(FILE, JSON.stringify(row) + '\n')).catch(() => {});
  }
}

// 새 방식 열쇠(sb_secret_…)는 apikey 자리에만 넣는다. 옛 방식(긴 JWT)은 두 곳에 다 넣는다
const serverAuth = () => ({ apikey: SERVER_KEY, ...(SERVER_KEY.startsWith('sb_') ? {} : { authorization: `Bearer ${SERVER_KEY}` }) });
const toDb = r => ({ at: r.at, site: r.site, kind: r.kind, situation: r.situation, model: r.model, lesson: r.lesson,
  input_tokens: r.input, cached_tokens: r.cached, output_tokens: r.output, thought_tokens: r.thoughts, ms: r.ms });
const fromDb = x => ({ at: x.at, site: x.site, kind: x.kind, situation: x.situation, model: x.model, lesson: x.lesson,
  input: x.input_tokens, cached: x.cached_tokens, output: x.output_tokens, thoughts: x.thought_tokens, ms: x.ms });

// 모아 둔 기록을 계정별로 묶어 한 번에 보낸다. 실패하면 다음에 다시 (세 번까지: 로그인 표시는 한 시간쯤 지나면 만료된다)
export async function flush() {
  if (!CLOUD) return;
  if (flushing) return flushing;
  if (!pending.length) return;
  clearTimeout(flushTimer); flushTimer = null;
  const batch = pending.splice(0, pending.length);
  inFlight = batch;
  flushing = (async () => {
    try {
      const groups = new Map();      // 서버 열쇠로 적을 것은 한 묶음, 나머지는 회원마다 한 묶음
      for (const p of batch) { const k = SERVER_KEY && serverKeyOk && p.uid ? '' : p.token; (groups.get(k) || groups.set(k, []).get(k)).push(p); }
      for (const [token, items] of groups) {
        try {
          const r = await fetch(`${CLOUD.url}/rest/v1/api_usage`, {
            method: 'POST',
            headers: { ...(token ? { apikey: CLOUD.key, authorization: `Bearer ${token}` } : serverAuth()), 'content-type': 'application/json', prefer: 'return=minimal' },
            body: JSON.stringify(items.map(p => (token ? toDb(p.row) : { ...toDb(p.row), user_id: p.uid, by_server: true }))),
            signal: AbortSignal.timeout(8000),
          });
          if (!r.ok) {
            const why = `수파베이스 ${r.status} ${(await r.text()).slice(0, 80)}`;
            if (!token && r.status >= 400 && r.status < 500) { serverKeyOk = false; for (const p of items) p.tries--; console.log('비용 기록: 서버 열쇠로 못 적어서 회원 로그인 표시로 적음'); }
            throw new Error(why);
          }
          lastError = '';
        } catch (e) {
          lastError = String(e.message || e).slice(0, 140);
          console.log('API 사용 기록 보내기 실패:', lastError);
          for (const p of items) if (++p.tries < 3) pending.push(p);
        }
      }
    } finally {
      inFlight = [];
      flushing = null;
      todayCache.clear();
    }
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

const isFreeRow = r => (BILLING === 'free' ? !/^(?:claude|qwen)/.test(r.model || '') : /\s*\[무료\]$/.test(r.situation || ''));

// 설정 → 사용량용: 구글 일일 한도 기준일(미국 서부 자정~현재)의 실제 호출 수를 수파베이스(또는 로컬 파일)에서 복원한다.
// 렌더 재배포·절전 복귀 직후에도 0으로 초기화되지 않고 PC·태블릿 합산 실제 횟수가 그대로 반영된다.
export async function todayUsageCounts(req, dayStr = laQuotaDay(), canReadCloud = false) {
  if (CLOUD && (pending.length || flushing)) {
    await Promise.race([flush(), new Promise(ok => setTimeout(ok, 2500))]).catch(() => {});
  }
  const token = CLOUD && canReadCloud ? bearerOf(req) : '';
  const cacheKey = `${dayStr}|${token ? token.slice(-16) : ON_RENDER ? 'mem' : 'file'}`;
  const hit = todayCache.get(cacheKey);
  if (hit && Date.now() - hit.at < 12_000) return hit.data;

  // LA 자정은 UTC 기준 07:00(PDT) 또는 08:00(PST)이므로 06:00Z부터 넉넉히 읽어 LA 날짜로 정확히 거른다
  const baseMs = Date.parse(`${dayStr}T00:00:00Z`);
  const since = new Date((Number.isFinite(baseMs) ? baseMs : Date.now() - 86400_000) + 6 * 3600_000);
  const strip = ({ cloud, ...r }) => r;
  let rows = [], persisted = false;
  if (token) {
    try {
      rows = await readRemote(since, token);
      rows.push(...inFlight.map(p => p.row), ...pending.map(p => p.row), ...recent.filter(r => !r.cloud).map(strip));
      persisted = true;
    } catch {
      rows = recent.map(strip);
    }
  } else if (!ON_RENDER) {
    rows = [...await readFileRows(since), ...recent.filter(r => r.cloud).map(strip)];
    persisted = true;
  } else {
    rows = recent.map(strip);
  }
  const dayRows = dedupeRows(rows).filter(r => r?.at && laQuotaDay(r.at) === dayStr);
  const byModel = new Map();
  const now = Date.now();
  let paidUsd = 0, savedUsd = 0;
  for (const r of dayRows) {
    const free = isFreeRow(r);
    const estUsd = costUsd(r);
    if (estUsd != null) {
      if (free && BILLING === 'paid') savedUsd += estUsd;
      else if (BILLING === 'paid' || /^claude/.test(r.model || '')) paidUsd += estUsd;
    }
    const id = canonicalUsageModel(r.model);
    if (!id || id === 'gemini-3.8-flash-tts') continue;   // 음성 호출은 채팅 모델 횟수 게이지와 섞지 않는다
    let m = byModel.get(id);
    if (!m) byModel.set(id, m = { freeToday: 0, paidToday: 0, totalToday: 0, rpmUsed: 0 });
    m.totalToday++;
    if (free) m.freeToday++; else m.paidToday++;
    const ts = Date.parse(r.at);
    if (Number.isFinite(ts) && now - ts < 60_000) m.rpmUsed++;
  }
  const data = {
    persisted,
    byModel,
    paidUsd,
    savedUsd,
    paidKrw: +(paidUsd * KRW_PER_USD).toFixed(2),
    savedKrw: +(savedUsd * KRW_PER_USD).toFixed(2),
  };
  if (todayCache.size > 32) todayCache.clear();
  todayCache.set(cacheKey, { at: now, data });
  return data;
}

export async function usageReport(days = 30, req) {
  if (CLOUD && (pending.length || flushing)) {
    await Promise.race([flush(), new Promise(ok => setTimeout(ok, 2500))]).catch(() => {});
  }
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
      // 아직 못 보낸 것(보내는 중 포함), 로그인 없이 쓴(계정으로 안 보낸) 기록도 중복 없이 함께
      rows.push(...inFlight.map(p => p.row).filter(inRange), ...pending.map(p => p.row).filter(inRange), ...unsent);
      rows = dedupeRows(rows);
      source = 'cloud';
    } catch (e) {
      rows = dedupeRows(local);
      source = 'memory';
      warn = `계정 저장소를 읽지 못해서 이 서버에 남은 기록만 보여요 (${String(e.message || e).slice(0, 80)})`;
    }
  } else {
    rows = dedupeRows(local);
    source = ON_RENDER ? 'memory' : 'file';
    if (ON_RENDER) warn = CLOUD
      ? '로그인하지 않고 열어서 이 서버가 켜진 뒤의 기록만 보여요. 튜터 화면에서 주인 계정으로 로그인한 뒤 열면 저장된 기록 전체가 보여요.'
      : '이 사이트는 계정 없이 접속 코드로만 쓰는 시험 사이트라, 서버가 켜져 있는 동안의 기록만 보여요 (서버가 다시 켜지면 지워져요).';
  }
  rows = rows.map(r => {
    const estUsd = costUsd(r);
    const free = isFreeRow(r);
    const usd = free && BILLING === 'paid' ? 0 : estUsd;
    return { ...r, free, estUsd, usd, priced: estUsd != null };
  });
  rows.sort((a, b) => (a.at < b.at ? 1 : -1));
  return {
    site: SITE, source, warn, billing: BILLING, hybrid: HYBRID, krwPerUsd: KRW_PER_USD, days, pendingCount: pending.length + inFlight.length, lastError,
    unpricedModels: [...new Set(rows.filter(r => !r.priced).map(r => r.model))],
    rows,
  };
}
