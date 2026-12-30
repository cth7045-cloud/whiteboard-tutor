// ── Gemini API 단가표 (예상 비용 계산용). 값이 바뀌면 이 파일만 고치면 된다.
// 출처: Google 공식 가격 페이지 https://ai.google.dev/gemini-api/docs/pricing (→ aistudio.google.com/docs/pricing),
//       2026-12-12에 확인한 유료(Paid tier) Standard 가격. 단위: 미국 달러 / 토큰 100만 개.
// - input: 입력(글·그림) 토큰, cached: 캐시로 할인된 입력 토큰, output: 출력 토큰 (생각 토큰 포함)
// - until: 이 날짜(UTC)까지 쓰는 값. 다음 줄이 그다음부터의 값 (3.8 Flash는 2027-01-01부터 두 배)
// - 무료 요금제(Free tier)에서는 전부 0원이다. 아래 값은 "유료였다면" 얼마인지 보여 주는 용도.
// - 여기 없는 모델(예: gemini-flash-lite-latest처럼 가리키는 모델이 바뀌는 별칭)은 토큰만 세고 비용은 비워 둔다.
//   답에 실제 모델 이름(modelVersion)이 오면 그 이름으로 찾는다.
export const PRICES = {
  'gemini-4-hydrogen': [{ input: 1.50, cached: 0.075, output: 7.50 }],
  'gemini-helium': [{ input: 1.50, cached: 0.075, output: 7.50 }],   // 2026-12-22 구글 공식 안내(새 모델 소개 쪽)에서 확인
  'gemini-3.8-flash': [
    { until: '2026-12-31', input: 0.75, cached: 0.075, output: 3.75 },
    { input: 1.50, cached: 0.15, output: 7.50 },
  ],
  'gemini-3.6-flash': [   // 3.8 Flash와 같은 값 (2026-12-22 구글 가격 쪽에서 확인)
    { until: '2026-12-31', input: 0.75, cached: 0.075, output: 3.75 },
    { input: 1.50, cached: 0.15, output: 7.50 },
  ],
  'gemini-3.5-flash-lite': [{ input: 0.30, cached: 0.03, output: 2.50 }],
  // Claude (늘 유료). 2026-12-24 공식 문서에서 확인. 입력이 10만 토큰을 넘는 호출은 통째로 다섯 배(long)
  'claude-haiku-5-5': [{ input: 0.10, cached: 0.01, output: 0.50, long: { input: 0.50, cached: 0.05, output: 2.50 } }],
  // 목소리(TTS): 입력은 읽을 글, 출력은 소리 토큰
  'gemini-3.8-flash-tts': [
    { until: '2026-12-31', input: 0.50, output: 9.00 },
    { input: 1.00, output: 18.00 },
  ],
  // Qwen-Audio-3.1-TTS / Qwen3-TTS (Alibaba Cloud Model Studio 싱가포르 국제판)
  'qwen-audio-3.1-tts-flash': [{ input: 0.23, output: 1.87 }],
  'qwen-audio-3.1-tts-plus': [{ input: 30.00, output: 0 }],
  'qwen3-tts-flash': [{ input: 10.00, output: 0 }],
  'qwen3-tts-instruct-flash': [{ input: 11.50, output: 0 }],
};

// 원화 환산용 환율 (대략). 2026-12-25 Google Cloud 실제 청구 기준($10 = 13,436원, 약 1,344원). 바뀌면 여기만 고치기
export const KRW_PER_USD = 1344;

// 이 사이트가 쓰는 Gemini 키의 요금제. 무료면 실제 청구는 0원이다.
// 유료로 바꾸면 렌더 환경 변수 GEMINI_BILLING=paid 를 넣는다 (기록 화면이 "실제 청구 예상"으로 보여 줌)
// GEMINI_FREE_API_KEY와 GEMINI_API_KEY를 둘 다 넣으면 무료 키를 먼저 쓰고, 무료 한도가 찼을 때만 유료 키로 자동 전환된다.
export const BILLING = (process.env.GEMINI_BILLING || 'free').toLowerCase() === 'paid' ? 'paid' : 'free';
export const HYBRID = Boolean(process.env.GEMINI_FREE_API_KEY && process.env.GEMINI_API_KEY && process.env.GEMINI_FREE_API_KEY !== process.env.GEMINI_API_KEY);

// 모델 이름으로 단가 찾기: 정확히 같은 이름 → 이름이 단가표 이름으로 시작하는 것(예: -001 같은 꼬리) 중 가장 긴 것
export function priceFor(model, at = new Date()) {
  const m = String(model || '').replace(/^models\//, '');
  const key = PRICES[m] ? m : Object.keys(PRICES).filter(k => m.startsWith(k + '-') && !m.startsWith(k + '-tts')).sort((a, b) => b.length - a.length)[0];
  if (!key) return null;
  const day = new Date(at).toISOString().slice(0, 10);
  return PRICES[key].find(p => !p.until || day <= p.until) || PRICES[key].at(-1);
}

// 호출 하나의 예상 비용(달러). 단가를 모르면 null
export function costUsd(row) {
  let p = priceFor(row.model, row.at);
  if (!p) return null;
  if (p.long && row.input > 100_000) p = p.long;
  const cached = Math.min(row.cached || 0, row.input || 0);
  const fresh = (row.input || 0) - cached;
  return (fresh * p.input + cached * (p.cached ?? p.input) + ((row.output || 0) + (row.thoughts || 0)) * p.output) / 1e6;
}
