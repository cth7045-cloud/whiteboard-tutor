// 교재의 쪽 찾기 (순수 계산): 질문에서 말한 쪽 · 책에 인쇄된 쪽 번호 · 다음 쪽으로 이어지는 내용.
// 화면(bookboard.js, workbook.js)과 서버(server.mjs)가 같이 쓴다. 화면 글이 아니라 낱말을 알아보는 코드라서 번역하지 않고 그대로 보낸다 (server.mjs).
// 글줄은 workbook.js _pdfLines의 모양: { x, r, y, h, text } (쪽 전체를 0~1로 본 값, 읽는 차례대로)
(function (root, make) {
  const api = make();
  if (typeof module === 'object' && module.exports) module.exports = api; else root.PageKit = api;
})(typeof window === 'object' ? window : globalThis, function () {
  'use strict';
  const MAX = 4;      // 질문 하나에 함께 보내는 쪽

  // ── 1. 질문에서 말한 쪽
  const N = '\\d{1,4}', UNIT = '(?:쪽|페이지|ページ|頁|页|[pP](?![A-Za-z0-9^_(\'’])(?!\\s*[-+*/=<>^]\\s*\\w))';
  const TO = '\\s*(?:~|〜|～|∼|–|—|-|から|부터|에서|\\bto\\b|\\ba\\b|đến|\\bsampai\\b)\\s*', AND = '\\s*(?:,|、|，|·|ㆍ|&|と|와|과|및|이랑|랑|하고|그리고|\\band\\b|\\by\\b|\\be\\b|và|\\bdan\\b)\\s*';
  const RUN = new RegExp(`(?<!\\d)(?<!\\d\\.)${N}(?:\\s*${UNIT})?(?:(?:${TO}|${AND})(?:제\\s*)?${N}(?:\\s*${UNIT})?)*`, 'g');
  const HEAD = /(?:\bpages?|\bpp?\.|\bpáginas?|\bpaginas?|\bpágs?\.?|\btrang|\bhalaman|\bhal\.|第)\s*$|\bp\.?\s*$/i;
  const NOT_AFTER = /^\s*(?:짜리|분량|정도|이내|만큼|이상|이하|미만|씩|(?:으로|로)\s*(?:요약|정리|줄))/, NOT_BEFORE = /(?:총|모두|전체|앞으로)\s*$/, OTHER = /(?:예제|유제|문제|정리|정의|그림|표|공식|식|단원|보기|제)\s*$/;
  const NEXT = /(?:그\s*)?다음\s*(?:쪽|페이지)|뒷\s*(?:장|페이지|쪽(?=도|까지))|\bnext page|\bpágina siguiente|\bsiguiente página|\bpróxima página|次の?(?:ページ|頁)|下一?[頁页]|\btrang (?:sau|tiếp theo|kế tiếp)|\bhalaman (?:berikutnya|selanjutnya)/i;
  const PREV = /(?:이전|바로\s*앞)\s*(?:쪽|페이지)|앞\s*(?:페이지|장(?![가-힣])|쪽(?=도|까지|\s*(?:설명|봐|보여)))|\bprevious page|\bpágina anterior|前の?(?:ページ|頁)|上一?[頁页]|\btrang trước|\bhalaman sebelumnya/i;
  const BOTH = /두\s*(?:쪽|페이지)|양(?:쪽)?\s*페이지|펼친\s*(?:쪽|면)|\bboth pages|\bthese two pages|\bambas páginas|両(?:ページ|頁)/i, HERE = /(?:이|여기|지금|현재)\s*(?:쪽|페이지)?\s*(?:이랑|랑|하고|와|과|부터|and|,)/, ALSO = /^\s*(?:도|까지|이랑|랑|하고|와|과|함께|같이|as well|too|también|também|も)/;
  // → { nums: 말한 번호들, step: 다음 쪽 1 · 앞 쪽 -1 · 없으면 0, here: 지금 쪽도 함께, both: 펴 놓은 두 쪽, any, rest: 쪽 이야기를 뺀 질문 }
  function mentions(q) {
    const s = String(q ?? ''), nums = [], cut = [];
    for (const m of s.matchAll(RUN)) {
      const at = m.index, before = s.slice(0, at), head = HEAD.exec(before), items = [...m[0].matchAll(new RegExp(`(${TO}|${AND})?(?:제\\s*)?(${N})(\\s*${UNIT})?`, 'g'))].map(o => ({ to: !!o[1] && new RegExp(`^${TO}$`).test(o[1]), n: +o[2], unit: !!o[3], end: o.index + o[0].length }));
      if (head && /p\.?\s*$/i.test(head[0]) && !/p\s*\./i.test(head[0]) && !/pages?\s*$/i.test(head[0]) && String(items[0].n).length < 2) continue;      // "p3"은 점이나 변수 이름일 때가 많다
      const last = head ? items.length - 1 : items.findLastIndex(o => o.unit); if (last < 0) continue;
      let list = items.slice(0, last + 1);
      if (!head) { if (NOT_AFTER.test(s.slice(at + list.at(-1).end)) || NOT_BEFORE.test(before)) continue; while (list.length > 1 && !list[0].unit && OTHER.test(before)) list = list.slice(1); }      // "예제 3, 4쪽"의 3은 예제 번호
      if (/[pP]\s*$/.test(m[0].slice(0, list.at(-1).end)) && /[=+]|계산|간단히/.test(s)) continue;      // 2p+3p 같은 식
      list.forEach((o, i) => { const a = list[i - 1]?.n; if (o.to && a != null && o.n > a && o.n - a < 300) for (let v = a + 1; v < o.n; v++) nums.push(v); nums.push(o.n); });
      const from = head ? head.index : at + (items.length > 1 && list[0] !== items[0] ? items[items.indexOf(list[0]) - 1].end : 0); cut.push([from, at + list.at(-1).end]);
    }
    const nx = NEXT.exec(s), pv = PREV.exec(s), hit = nx ?? pv, step = nx ? 1 : pv ? -1 : 0, both = BOTH.test(s);
    if (hit) cut.push([hit.index, hit.index + hit[0].length]);
    let rest = s; for (const [a, b] of cut.sort((x, y) => y[0] - x[0])) rest = `${rest.slice(0, a)} ${rest.slice(b)}`;
    const here = !!hit && (HERE.test(s) || ALSO.test(s.slice(hit.index + hit[0].length))), out = [...new Set(nums)].filter(n => n > 0);
    return { nums: out, step, here, both, any: !!(out.length || step || both), rest: rest.replace(/\s+/g, ' ').trim() };
  }

  // ── 2. 책에 인쇄된 쪽 번호. 머리말·꼬리말에서 번호로 보이는 것을 모으고, 옆 쪽들과 견줘 "파일의 몇 번째 쪽 − 인쇄된 번호"가 늘 같은 것을 고른다
  function numbersOn(lines) {
    const out = new Map(), add = (n, w) => { if (n > 0) out.set(n, Math.max(w, out.get(n) ?? 0)); };
    for (const s of lines ?? []) {
      if (s.y > .1 && s.y < .88) continue;
      const t = String(s.text ?? '').trim(), m = /^[-–—·•\s|<([]*(?:p\.?\s*)?(\d{1,4})(?:\s*쪽)?[-–—·•\s|>)\]]*$/i.exec(t); if (m) { add(+m[1], 3); continue; }
      const a = /^(\d{1,4})(?:\s*[|｜│·•]\s*|\s+)(?=\D)/.exec(t), b = /(?<=\D)(?:\s*[|｜│·•]\s*|\s+)(\d{1,4})$/.exec(t); if (a) add(+a[1], 1); if (b) add(+b[1], 1);
    }
    return [...out].map(([n, w]) => ({ n, w }));
  }
  // pages: [{ page, nums }] → 파일 쪽 − 인쇄된 번호. 두 쪽 넘게 같은 말을 해야 믿는다 (한 쪽만 볼 수 있으면 그 쪽에 번호만 따로 있을 때)
  function offsetOf(pages) {
    const V = new Map(), seen = pages.filter(p => p.nums.length);
    for (const { page, nums } of seen) for (const { n, w } of nums) { const o = V.get(page - n) ?? { w: 0, k: 0 }; o.w += w; o.k++; V.set(page - n, o); }
    const best = [...V].filter(([, o]) => o.k >= 2 || (seen.length === 1 && o.w >= 3)).sort((a, b) => b[1].k - a[1].k || b[1].w - a[1].w)[0];
    return best ? best[0] : null;
  }

  // ── 3. 이 쪽의 이야기가 다음 쪽으로 넘어가는가
  const HEADING = /^(?:제\s*\d+\s*[장절]|\d+(?:\.\d+)+\.?\s+(?=[가-힣A-Za-z])|§\s*\d|(?:chapter|section)\s+\d)/i, NEW = /^(?:\d{1,3}\s*[.)](?!\d)|(?:예제|유제|문제|기본문제|필수예제|확인문제|연습문제)\s*\d)/;
  const isHead = s => HEADING.test(s.text) && s.text.length < 60 && !/=/.test(s.text);
  const body = lines => (lines ?? []).filter(s => s.y > .07 && s.y < .92 && s.text && !/^[-–—\s|]*\d{1,4}[-–—\s|]*$/.test(s.text));
  // 마지막 줄이 말을 맺지 않고 끝났다 ("다음과 같다:"도 다음 쪽에 이어진다)
  function cutOff(lines) {
    const B = body(lines), l = B.at(-1); if (!l || l.text.length < 6) return false;
    return !/[.?!。？！□■∎]["'”’)\]]?\s*$/.test(l.text) && (/[:：]\s*$/.test(l.text) || l.r > Math.max(...B.map(s => s.r)) - .12);
  }
  const STOP = /^(?:설명|자세히|알려|가르쳐|뭐|무엇|어떤|어떻게|이거|이것|여기|저거|부분|개념|이해|내용|문제|풀이|풀어|쪽|페이지|이유|의미|차이|방법|정리|예시|그림|수업|강의|교재|책|처음|다시|천천히|쉽게|간단히|관해|대해|보면|이라|하는데|the|what|how|why|explain|please|this|page|about|and|que|cómo|como|una?|la|el|de)/i;
  const words = q => String(q ?? '').split(/[^가-힣A-Za-z0-9]+/).map(w => w.replace(/(?:이라는|라는|이라|에서|에게|으로|까지|부터|이랑|이란|처럼|보다|은|는|이|가|을|를|의|에|와|과|로|도|만|랑|란)$/, '')).filter(w => w.length > 1 && !/^\d+$/.test(w) && !STOP.test(w));
  // box: 짚어 물은 문제가 인쇄된 자리 [위, 왼쪽, 아래, 오른쪽] (0~1000). 그 문제가 쪽 맨 아래에서 끝나고 다음 쪽이 새 문제로 시작하지 않으면 이어진다
  function runsOn(q, lines, next, box = null) {
    const B = body(lines), X = body(next), first = X[0]; if (!B.length || !first) return false;
    const fresh = X.slice(0, 2).some(isHead);
    if (box) return box[2] / 1000 >= Math.max(...B.map(s => s.y)) - .012 && !fresh && !NEW.test(first.text);
    if (fresh || /문제|풀어|풀이|\d\s*번|\(\d+\)/.test(q)) return false;
    const flat = t => t.replace(/\s+/g, '').toLowerCase(), W = words(q).map(flat), heads = B.filter(isHead), hit = s => W.some(w => flat(s.text).includes(w)), cut = cutOff(lines);
    if (!W.length) return cut;                                             // "여기 설명해 줘"
const score = o => W.filter(w => flat(o.text).includes(w)).length, best = Math.max(0, ...heads.map(score));
    if (best && score(heads.at(-1)) === best) return true;                   // 이 쪽에서 시작한 마지막 절을 물었고, 다음 쪽이 새 절로 시작하지 않는다
    return cut && B.some(s => s.y > .7 && hit(s));                          // 쪽 끝에 나오는 이야기를 물었는데 말이 끊겨 있다
  }

  return { MAX, mentions, numbersOn, offsetOf, runsOn, cutOff };
});
