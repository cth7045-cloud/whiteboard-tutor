// ── 상황별 API 사용 기록: 호출마다 "어떤 상황에서, 어느 모델로, 토큰을 얼마나" 썼는지 남긴다.
// 남기는 것: 시각, 사이트 이름, 상황 이름, 모델, 수업 번호(시작 시각 숫자), 입력·캐시·출력·생각 토큰, 걸린 시간.
// 남기지 않는 것: 학생 질문 내용, 그림, 수업 제목, API 키. (숫자와 상황 이름만)
// 저장: 서버를 다시 켜도 남도록, 렌더 환경 변수 USAGE_LOG_KEY가 있으면 수파베이스(api_usage 표)에 모아서 보낸다.
//       키가 없으면(이 컴퓨터 등) data/api-usage.jsonl 파일에 남긴다. 렌더 무료 서버의 파일은 다시 켜면 지워진다.
// 기록은 답을 다 보낸 뒤 모아서 20초마다 한 번에 보내므로 수업 속도나 AI 호출 수에는 영향이 없다.
import { readFile, appendFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { costUsd, priceFor, BILLING, KRW_PER_USD } from './api-prices.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const FILE = join(__dirname, 'data', 'api-usage.jsonl');
const KEY = (process.env.USAGE_LOG_KEY || '').trim();
// 시험 사이트처럼 계정(수파베이스)을 끈 곳(TUTOR_NO_CLOUD)도 기록은 같은 수파베이스에 남긴다 (사이트 이름으로 구분)
const CLOUD = JSON.parse(await readFile(join(__dirname, 'cloud-config.json'), 'utf8').catch(() => 'null'));
const REMOTE = Boolean(KEY && CLOUD?.url && CLOUD?.key);
export const SITE = (process.env.TUTOR_SITE || process.env.RENDER_SERVICE_NAME || 'pc').slice(0, 40);
const ON_RENDER = Boolean(process.env.RENDER || process.env.RENDER_SERVICE_NAME);

const pending = [];      // 아직 수파베이스에 못 보낸 기록
const recent = [];       // 이 서버가 켜진 뒤의 기록 (파일·수파베이스를 못 읽을 때 대신 보여 줌)
let lastError = '', flushing = null;

const int = v => Math.max(0, Math.round(Number(v) || 0));
const lessonId = v => (/^\d{6,20}$/.test(String(v ?? '')) ? String(v) : null);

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

// 호출 하나 기록. situation: 화면에 보일 상황 이름, kind: 크게 묶는 이름
export function recordCall({ kind, situation, model, usage, lesson, ms }) {
  const t = tokensOf(usage);
  if (!t) return;
  const row = { at: new Date().toISOString(), site: SITE, kind: String(kind || '').slice(0, 40), situation: String(situation || kind || '').slice(0, 80),
    model: String(model || '').replace(/^models\//, '').slice(0, 80), lesson: lessonId(lesson), ...t, ms: ms == null ? null : int(ms) };
  recent.push(row);
  if (recent.length > 5000) recent.splice(0, recent.length - 5000);
  if (REMOTE) {
    pending.push(row);
    if (pending.length > 5000) pending.splice(0, pending.length - 5000);
    if (pending.length >= 50) flush();
  }
  if (!REMOTE || !ON_RENDER) mkdir(dirname(FILE), { recursive: true }).then(() => appendFile(FILE, JSON.stringify(row) + '\n')).catch(() => {});
}

export async function flush() {
  if (!REMOTE || !pending.length) return;
  if (flushing) return flushing;
  const batch = pending.splice(0, 500);
  flushing = (async () => {
    try {
      const r = await fetch(`${CLOUD.url}/rest/v1/rpc/api_usage_log`, {
        method: 'POST',
        headers: { apikey: CLOUD.key, authorization: `Bearer ${CLOUD.key}`, 'content-type': 'application/json' },
        body: JSON.stringify({ p_key: KEY, p_rows: batch }),
        signal: AbortSignal.timeout(8000),
      });
      if (!r.ok) throw new Error(`수파베이스 ${r.status}`);
      lastError = '';
    } catch (e) {
      pending.unshift(...batch);        // 다음에 다시 보낸다
      lastError = String(e.message || e).slice(0, 120);
      console.log('API 사용 기록 보내기 실패 (다음에 다시):', lastError);
    } finally { flushing = null; }
  })();
  return flushing;
}
if (REMOTE) {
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
  if (text === CONTINUE_TEXT) return { kind: k, situation: `${k} · 자동 이어 받기` };
  if (text.startsWith('방금 배운 내용으로')) return { kind: k, situation: `${k} · 확인 문제` };
  if (text.startsWith('내가 칠판에 펜으로 직접 푼 풀이')) return { kind: k, situation: `${k} · 내 풀이 첨삭` };
  if (resume) return { kind: '강의', situation: '강의 · 끊고 질문' };
  if (!hadModel || media) return { kind: k, situation: k === '강의' ? '강의 · 새 문제 본문' : '과외 · 첫 설명' };
  return { kind: k, situation: k === '강의' ? '강의 · 끝난 뒤 추가 질문' : '과외 · 학생 답에 이어서' };
}

// ── 관리자 화면용: 기록 읽기
async function readRemote(since) {
  const r = await fetch(`${CLOUD.url}/rest/v1/rpc/api_usage_read`, {
    method: 'POST',
    headers: { apikey: CLOUD.key, authorization: `Bearer ${CLOUD.key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ p_key: KEY, p_since: since.toISOString() }),
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error(`수파베이스 ${r.status}`);
  return (await r.json()).map(x => ({ at: x.at, site: x.site, kind: x.kind, situation: x.situation, model: x.model, lesson: x.lesson,
    input: x.input_tokens, cached: x.cached_tokens, output: x.output_tokens, thoughts: x.thought_tokens, ms: x.ms }));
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

export async function usageReport(days = 30) {
  const since = new Date(Date.now() - Math.max(1, Math.min(365, days)) * 86400_000);
  let rows, source, warn = '';
  if (REMOTE) {
    try {
      rows = await readRemote(since);
      const seen = new Set(rows.map(r => r.at + r.situation + r.input));
      rows.push(...pending.filter(r => !seen.has(r.at + r.situation + r.input)));   // 아직 못 보낸 것도 함께
      source = 'cloud';
    } catch (e) {
      rows = recent.filter(r => new Date(r.at) >= since);
      source = 'memory';
      warn = `저장소를 읽지 못해서 이 서버가 켜진 뒤의 기록만 보여요 (${String(e.message || e).slice(0, 80)})`;
    }
  } else if (ON_RENDER) {
    rows = recent.filter(r => new Date(r.at) >= since);
    source = 'memory';
    warn = '기록 저장소 키(USAGE_LOG_KEY)가 없어서, 서버가 다시 켜지면 기록이 지워져요.';
  } else {
    rows = await readFileRows(since);
    source = 'file';
  }
  rows = rows.map(r => {
    const usd = costUsd(r);
    return { ...r, usd, priced: usd != null };
  });
  rows.sort((a, b) => (a.at < b.at ? 1 : -1));
  return {
    site: SITE, source, warn, billing: BILLING, krwPerUsd: KRW_PER_USD, days, pendingCount: pending.length, lastError,
    unpricedModels: [...new Set(rows.filter(r => !r.priced).map(r => r.model))],
    rows,
  };
}

export const usageLogInfo = () => ({ remote: REMOTE, site: SITE, priced: m => Boolean(priceFor(m)) });
