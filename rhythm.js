// 인강 박자: 말과 손(판서·분필로 짚기)을 시계 하나에 맞춘다. 배속도 이 시계 하나만 빨라지고 느려진다.
// - 수업 시간(lessonNow): 1배속으로 흐르는 시계. 기다림·글씨·표시·쉼은 모두 이 시간으로 잰다 → 배속을 바꾸면 하던 동작까지 같이 바뀐다
// - 말의 시계(talk): 지금 문장이 어디까지 왔는지 0~1. AI 목소리는 소리 파일에서, 기기 목소리는 낱말 신호와 그 목소리의 평소 빠르기로 안다
// - 글씨: 말에 나온 글자는 그 말이 나올 때 쓴다(식을 읽으며 쓰는 모습). 말에 없는 글씨는 말이 끝날 무렵 같이 끝나게 한다
// - 짚기: 이미 쓴 식의 일부·표의 칸·그림의 점과 변·교재 줄을 그 말이 나올 때 분필로 짚고 다음 곳으로 옮겨 간다
// index.html의 전역($, gen, live, prefs …)은 부를 때만 쓴다. 이 파일이 먼저 읽힌다. 앞쪽 순수 계산은 server.mjs --selftest에서도 돈다.
(function (root, make) { const api = make(root); if (typeof module === 'object' && module.exports) module.exports = api; else root.Rhythm = api; })(typeof self !== 'undefined' ? self : globalThis, function (root) {
  'use strict';
  const LK = root.LangKit ?? (typeof require === 'function' ? require('./langkit.js') : null), NOW = LK?.now ?? 'ko', CJK = !!LK?.lang?.cjk, LAT = NOW !== 'ko' && !CJK;     // 지금 화면의 언어 (langkit.js). 한국어면 아래의 다른 나라 말 규칙은 쓰지 않는다
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const real = () => (root.performance ?? Date).now();

  // ── 1. 배속과 수업 시간
  const MIN = 0.6, MAX = 2;
  let spd = 1, base = 0, stamp = 0;
  const waits = new Set(), subs = new Set();
  const tidy = v => clamp(Math.round((+v || 1) * 10) / 10, MIN, MAX);
  const lessonNow = () => base + (real() - stamp) * spd;
  function setSpeed(v, quiet = false) {
    const was = spd, now = tidy(v);
    if (now === was) return now;
    base = lessonNow(); stamp = real(); spd = now;
    for (const w of waits) w.arm();
    // 하던 글씨·표시도 바로 새 속도로 (단추·메뉴 같은 화면 모션은 그대로)
    if (root.document) for (const a of root.document.querySelector('#boardPane')?.getAnimations?.({ subtree: true }) ?? [])
      if (!(root.CSSAnimation && a instanceof root.CSSAnimation) && !(root.CSSTransition && a instanceof root.CSSTransition)) try { a.updatePlaybackRate(a.playbackRate * now / was); } catch {}
    if (!quiet) for (const f of subs) f(now, was);
    return now;
  }
  // 수업 시간으로 ms만큼 기다린다. my(그 설명의 번호)를 주면, 멈췄을 때 바로 끝난다(idle)
  function wait(ms, my) {
    return new Promise(ok => {
      if (!(ms > 0) || (my !== undefined && my !== gen)) return ok();
      const end = lessonNow() + ms;
      const w = { my, id: 0, arm() { clearTimeout(w.id); w.id = setTimeout(w.done, Math.max(0, (end - lessonNow()) / spd)); }, done() { clearTimeout(w.id); waits.delete(w); ok(); } };
      waits.add(w); w.arm();
    });
  }

  // ── 2. 말의 길이: 한글 한 글자 = 1. 쉼표·마침표는 쉬는 만큼 더한다
  const PER = 163;   // 글자 하나에 걸리는 시간(ms). 한국어 낭독은 쉼을 빼면 1초에 약 6글자
  const USUAL = { comma: 2, stop: 4 };         // 쉼표에서 쉬는 길이, 문장이 끝나고 다음 문장이 나올 때까지의 길이. 목소리마다 배운 값(learn)이 있으면 그것을 쓴다
  const COMMA = /[，、,;:；：]/, STOP = /[.!?…。？！]/;
  // 숫자는 읽는 글자 수로: 14 → 십사(2), 100 → 백(1)
  const numLen = n => { const [a, b] = n.split('.'), q = a.replace(/^0+(?=\d)/, ''); let k = 0; for (let i = 0; i < q.length; i++) { const p = (q.length - 1 - i) % 4; if (q[i] !== '0') k += (q[i] === '1' && p ? 0 : 1) + (p ? 1 : 0); } return Math.max(1, k) + (q.length > 4 ? 1 : 0) + (b == null ? 0 : 1 + b.length); };
  function weigh(s, M = USUAL) {   // cum[i] = i번째 글자 앞까지의 길이
    s = String(s ?? ''); const word = new Set(); if (NOW !== 'ko') for (const m of s.matchAll(/[\p{L}\p{M}]{2,}/gu)) for (let i = m.index; i < m.index + m[0].length; i++) word.add(i);     // 영어 같은 말의 낱말 속 글자는 짧다
    const cum = new Array(s.length + 1).fill(0), last = s.replace(/[\s.!?…。？！,;:]+$/, '').length, num = new Map(); let units = 0, commas = 0, stops = 0;
    for (const m of s.matchAll(/\d+(?:\.\d+)?/g)) for (let i = 0; i < m[0].length; i++) num.set(m.index + i, numLen(m[0]) * .85 / m[0].length);
    for (let i = 0; i < s.length; i++) {
      const c = s[i], rest = i >= last || num.has(i) ? 0 : COMMA.test(c) ? M.comma : STOP.test(c) && !STOP.test(s[i + 1] ?? '') ? M.stop : 0;
      const w = i >= last ? 0 : rest || (num.get(i) ?? (/[가-힣]/.test(c) ? 1 : /[\u3040-\u30ff]/.test(c) ? .8 : /[\u3400-\u9fff]/.test(c) ? 1.4 : word.has(i) ? LK.lang.per ?? .42 : /[A-Za-z]/.test(c) ? 1.2 : /\s/.test(c) ? .3 : 0));
      if (!rest) units += w; else if (COMMA.test(c)) commas++; else stops++;
      cum[i + 1] = cum[i] + w;
    }
    return { cum, total: Math.max(1, cum[s.length]), units, commas, stops };
  }

  // ── 3. 글자 맞춰 보기: 말과 판서를 같은 기호 목록으로 바꾼다
  const TEXSYM = { times: '*', cdot: '*', div: '/', le: '≤', leq: '≤', leqslant: '≤', ge: '≥', geq: '≥', geqslant: '≥', ne: '≠', neq: '≠', pm: '±', infty: '∞', int: '∫', sum: 'Σ', prod: 'Π', sqrt: '√', to: '→', rightarrow: '→', prime: "'",
    alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', Delta: 'Δ', theta: 'θ', lambda: 'λ', mu: 'μ', pi: 'π', omega: 'ω', varepsilon: 'ε', epsilon: 'ε', phi: 'φ', varphi: 'φ', rho: 'ρ', sigma: 'σ', approx: '≈', angle: '∠', lt: '<', gt: '>' };
  const FN = /^(?:sin|cos|tan|sec|csc|cot|log|ln|lim|exp|max|min)$/;
  const WORD = { 이퀄: '=', 더하기: '+', 더하면: '+', 플러스: '+', 빼기: '-', 빼면: '-', 마이너스: '-', 곱하기: '*', 곱하면: '*', 루트: '√', 제곱: '2', 세제곱: '3', 무한대: '∞', 파이: 'π', 시그마: 'Σ', 인테그랄: '∫', 사인: 'sin', 코사인: 'cos', 탄젠트: 'tan', 로그: 'log', 세타: 'θ' };
  const CH = { '−': '-', '–': '-', '′': "'", '’': "'", '⋅': '*', '·': '*', '×': '*', '÷': '/', '⩽': '≤', '⩾': '≥', '°': '∘', '²': '2', '³': '3', '∑': 'Σ', 'ϵ': 'ε', 'ϕ': 'φ' };
  for (const c of '¹⁰ⁱ⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿˣᵏᵐᵗᵃᵇ₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₒₓₔₕₖₗₘₙₚₛₜᵢⱼᵣᵤᵥ') { const n = c.normalize('NFKC'); CH[c] = CH[n] ?? n; }   // Aⁿ, CO₂: 칠판에는 보통 글자를 작게 쓴다 (MendKit.tiny)
  const flat = s => [...String(s ?? '')].map(c => CH[c] ?? c).join('').replace(/[\s$]/g, '');
  // 글(또는 LaTeX)을 기호로: [{ k: 기호, i, j: 글 속 자리 }]
  // 다른 나라 말의 글: 낱말을 먼저 떼어 낸다. $…$ 밖의 낱말(소문자가 든 세 글자 이상)은 통째로 하나, 한자·가타카나는 한 글자가 하나, 히라가나와 두 글자 낱말은 버린다
  const langRe = {}, ACC = /[^\x00-\x7f]/, SMALL = /^(?:is|of|to|in|so|we|if|it|at|on|an|as|be|by|do|me|my|no|or|up|us|go|de|la|el|en|es|un|su|se|lo|al|si|di|ke|da|em|um|os|ao|na)$/i;
  function wordToks(s, lang, put) {
    const W = LK.word1(lang), R = langRe[lang] ??= new RegExp(`${Object.keys(W).sort((a, b) => b.length - a.length).map(w => (/^[\p{L}\p{M}]+$/u.test(w) && !LK.LANGS[lang].cjk ? `(?<![\\p{L}\\\\])${w}(?!\\p{L})` : w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('|') || '(?!)'}|(?<![\\p{L}\\\\])[\\p{L}\\p{M}]{2,}|[\\u30a1-\\u30ff\\u3400-\\u9fff]`, 'giu');
    const math = [...s.matchAll(MATH)].map(m => [m.index, m.index + m[0].length]);
    return s.replace(R, (t, i) => {
      if (math.some(([a, b]) => i >= a && i < b)) return t; const k = W[t.toLowerCase()];
      if (k) put(k, i, t.length); else if (/^[\u3040-\u309f]+$/.test(t)) ; else if (/[\u3040-\u30ff\u3400-\u9fff]/.test(t)) [...t].forEach((c, q) => /[\u30a1-\u30ff\u3400-\u9fff]/.test(c) && put(c, i + q, 1));
      else if (/^[A-Z]+$/.test(t) || FN.test(t) || /^(?:abc|xyz|ab[xy]|[ab]xy)$/.test(t) || (t.length < 3 && !ACC.test(t) && !SMALL.test(t))) return t; else if (t.length > 2 || ACC.test(t)) put(t.toLowerCase(), i, t.length);
      return ' '.repeat(t.length);
    });
  }
  function toks(s, lang = NOW) {
    s = String(s ?? ''); const out = []; if (lang !== 'ko' && LK) s = wordToks(s, lang, (k, i, n) => out.push({ k, i, j: i + n }));
    const re = /\\(?:begin|end)\s*\{[^{}]*\}|\\([a-zA-Z]+)|\d+(?:\.\d+)?|[가-힣]+|[A-Za-z]|[+\-−–=<>≤≥≠±*×·⋅÷/'′’√∞∫ΣΠ∑∠→≈²³α-ωΑ-Ωϵϕ]/g;
    for (let m; (m = re.exec(s));) {
      const t = m[0]; let k = t; if (!m[1] && t[0] === '\\') continue;      // \begin{aligned}은 글자가 아니다
      if (m[1]) { if (FN.test(m[1])) k = m[1]; else if (TEXSYM[m[1]]) k = TEXSYM[m[1]]; else continue; }
      else if (WORD[t]) k = WORD[t];
      else if (/[가-힣]/.test(t)) { const w = Object.keys(WORD).find(q => q.length > 1 && t.startsWith(q) && t.length <= q.length + 2); if (w) k = WORD[w]; }
      else k = CH[t] ?? t;
      out.push({ k, i: m.index, j: m.index + t.length });
    }
    if (lang !== 'ko') out.sort((a, b) => a.i - b.i);
    // 영어 함수 이름은 글자 하나씩이 아니라 통째로
    for (let i = 0; i + 1 < out.length; i++) for (const n of [3, 2]) { const g = out.slice(i, i + n); if (g.length === n && g.every((x, q) => /^[a-z]$/.test(x.k) && (!q || x.i === g[q - 1].j)) && FN.test(g.map(x => x.k).join(''))) { out.splice(i, n, { k: g.map(x => x.k).join(''), i: g[0].i, j: g[n - 1].j }); break; } }
    return out;
  }
  const HAN = /^[가-힣]+$/;
  function same(a, b) {
    if (a === b) return true;
    if (!HAN.test(a) || !HAN.test(b)) { if (a.length < 4 || b.length < 4 || !/^\p{L}/u.test(a)) return false; let n = 0; while (n < a.length && a[n] === b[n]) n++; return n >= 4 && n >= Math.min(a.length, b.length) - 1; }     // vertex · vertices는 다르고 graph · graphs는 같다
    let n = 0; while (n < a.length && n < b.length && a[n] === b[n]) n++;
    return n >= 2 || (n === 1 && Math.min(a.length, b.length) === 1);
  }
  const heavy = k => (/^[+\-=*/<>'→]$/.test(k) ? .4 : HAN.test(k) ? 1.2 : /^[\u30a1-\u30ff\u3400-\u9fff]$/.test(k) ? .6 : 1);
  // 두 목록에서 차례가 맞는 짝 [판서 번호, 말 번호]. 같은 글자가 말에 여러 번 나오면 죽 이어서 읽은 쪽을 고른다(RUN):
  // "x=1을 넣으면 0이니까 … x³-3x+2를 나누면"에서 x³-3x+2를 앞의 x에 걸어 5초 넘게 먼저 쓰던 문제 (2026-12-25). 멀리 떨어진 글자 하나에도 걸지 않는다(GAP: 건너뛴 말 하나마다)
  const RUN = 1.2, GAP = .1;
  function align(A, B) {
    const n = A.length, m = B.length, Z = () => Array.from({ length: n + 2 }, () => new Float32Array(m + 2)), D = Z(), M = Z(), go = (i, j) => (M[i][j] > 0 ? M[i][j] + RUN : 0); let top = 0, at = [n, m];
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
      if (same(A[i].k, B[j].k)) { M[i][j] = heavy(A[i].k) + Math.max(0, D[i + 1][j + 1], go(i + 1, j + 1)); if (M[i][j] >= top - 1e-3) { top = M[i][j]; at = [i, j]; } }
      D[i][j] = Math.max(M[i][j], D[i + 1][j], D[i][j + 1] - GAP);
    }
    const out = [];
    for (let [i, j] = at; i < n && j < m && D[i][j] > 1e-3;) {
      if (M[i][j] > 0 && M[i][j] >= D[i][j] - 1e-3) for (let on = true; on;) { out.push([i++, j++]); on = go(i, j) > 0 && go(i, j) >= D[i][j] - 1e-3; }
      else if (D[i + 1][j] >= D[i][j + 1] - GAP) i++; else j++;
    }
    return out;
  }
  // 판서의 기호 KT를 말의 기호 S에 맞춘 짝. 등호 앞을 제대로 읽지 않는 말이면 등호 뒤만 맞춘다. 맞는 것이 적으면 빈 목록
  const load = (KT, P) => P.reduce((a, [i]) => a + (/^[+\-=*/<>'→≤≥]$/.test(KT[i].k) ? .3 : 1), 0);
  function pair(KT, S) {
    const rel = KT.findIndex((t, i) => i && /^[=<>≤≥≠≈]$/.test(t.k)); let P = align(KT, S);
    if (rel > 1 && load(KT, P.filter(([i]) => i < rel)) < load(KT, KT.slice(0, rel).map((_, i) => [i])) * .6) P = align(KT.slice(rel + 1), S).map(([i, j]) => [i + rel + 1, j]);
    return load(KT, P) >= Math.min(2, KT.length * .5) ? P : [];
  }

  // ── 4. 화면 글(식은 $…$)의 어느 글자가 언제 말해지는지
  const MATH = /\$\$[\s\S]+?\$\$|\$[^$\n]+?\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)/g;
  const mathUnit = k => (/^\d/.test(k) ? k.length : /^[A-Za-z]$/.test(k) ? 1.7 : k === '=' ? 1 : k.length > 1 ? 2 : 2);
  function timeline(text, speech = s => s) {
    text = String(text ?? ''); const cum = new Array(text.length + 1).fill(0); let acc = 0, at = 0;
    const plain = (s, i0) => { if (!s) return; const w = weigh(s + '가'), said = speech(s), k = /[가-힣]/.test(s) && said ? 1 : said ? weigh(said).total / Math.max(1, w.cum[s.length]) : 1; for (let i = 0; i < s.length; i++) cum[i0 + i + 1] = acc + w.cum[i + 1] * k; acc = cum[i0 + s.length]; };
    const math = (s, i0) => { const T = toks(s), total = weigh(speech(s) + '가').total - 1, sum = T.reduce((a, t) => a + mathUnit(t.k), 0) || 1; let b = acc, q = 0; for (const t of T) { for (let i = q; i <= t.i; i++) cum[i0 + i] = b; const w = mathUnit(t.k) * total / sum; for (let i = t.i + 1; i <= t.j; i++) cum[i0 + i] = b + w * (i - t.i) / (t.j - t.i); b += w; q = t.j + 1; } if (!T.length) b += total; for (let i = q; i <= s.length; i++) cum[i0 + i] = b; acc = b; };
    for (const m of text.matchAll(MATH)) { plain(text.slice(at, m.index), at); math(m[0], m.index); at = m.index + m[0].length; }
    plain(text.slice(at), at);
    const end = text.replace(/[\s.!?…,]+$/, '').length, total = Math.max(1, cum[end]), at_ = i => clamp(cum[clamp(i, 0, text.length)] / total, 0, 1);
    return { at: at_, total, toks: toks(text), on: t => at_(t.i) };
  }
  // 한국어: 화면 글의 글자마다 '읽는 말'의 어느 글자인지 바로 잇는다. 분수는 분모부터, 1≤x≤4는 x부터 읽어서 식 안에서는 차례가 다르다.
  // to[i]: 화면 글 i번째 글자의 읽는 말 자리, heard: 읽는 차례대로 들리는 기호 [{ k, i: 읽는 말 자리 }]. 못 이으면 null (그때는 timeline으로 어림)
  let names = null;
  const nameRe = () => { names ??= { ...Object.fromEntries(Object.entries(typeof VAR_KO === 'undefined' ? {} : VAR_KO).map(([k, v]) => [v, k.toLowerCase()])), 제곱: '2', 세제곱: '3', 인버스: '-1', '더블 프라임': "''", 더하기: '+', 플러스: '+', 빼기: '-', 마이너스: '-', '플러스 마이너스': '±', 이퀄: '=', 곱하기: '*', 나누기: '/', 센티미터: 'm', 밀리미터: 'm', 킬로미터: 'm', 루트: '√', 무한대: '∞', 이상: '≥', 이하: '≤', 프라임: "'", 사인: 'sin', 코사인: 'cos', 탄젠트: 'tan', 로그: 'log', 자연로그: 'ln', 극한: 'lim', 리미트: 'lim', 인테그랄: '∫', 시그마: 'σ', 델타: 'δ', 파이: 'π', 세타: 'θ', 알파: 'α', 베타: 'β', 감마: 'γ', 람다: 'λ', 엡실론: 'ε', 뮤: 'μ', 오메가: 'ω' }; return new RegExp(`${Object.keys(names).sort((a, b) => b.length - a.length).join('|')}|\\d+(?:\\.\\d+)?|[A-Za-z]|(?<=\\S)[는은](?=[ ,]|$)`, 'g'); };
  function link(text, spoken, speech) {
    const to = new Array(text.length + 1).fill(0), heard = [], RE = nameRe(); let at = 0, q = 0;
    const plain = (i, end) => {
      const a = q; for (; i < end; i++) { const c = text[i]; let j = q; if (!/\s/.test(c)) while (j < q + 14 && !(spoken[j] === c && (j <= q + 1 || spoken[j + 1] === text[i + 1]))) j++; if (spoken[j] === c) { to[i] = j; q = j + 1; } else to[i] = q; }
      for (const t of toks(spoken.slice(a, q))) heard.push({ k: t.k, i: a + t.i });
    };
    for (const m of text.matchAll(MATH)) {
      plain(at, m.index); at = m.index + m[0].length;
      const j = /^[은는](?![가-힣])/.exec(text.slice(at))?.[0] ?? '', said = j ? speech(m[0] + j).replace(/[은는]$/, '') : speech(m[0]); if (!said) { to.fill(q, m.index, at); continue; }      // 뒤에 은/는이 오면 '='를 달리 읽으니 함께 읽혀 본다
      let n = said.length, p = -1; for (; n > 0; n -= n > 8 ? 3 : 1) { p = spoken.indexOf(said.slice(0, n), q); if (p >= 0 && p <= q + 6) break; } if (n <= 0) return null;
      let e = p; while (e - p < said.length && spoken[e] === said[e - p]) e++;
      const A = toks(m[0]), has = new Set(A.map(t => t.k)), W = A.filter(t => HAN.test(t.k)).map(t => t.k), B = [...spoken.slice(p, e).matchAll(W.length ? new RegExp(W.sort((a, b) => b.length - a.length).join('|') + '|' + RE.source, 'g') : RE)].map(t => { const k = names[t[0]] ?? (/^[는은]$/.test(t[0]) ? '=' : t[0]); return { k: has.has(k) || !has.has(k.toUpperCase()) ? k : k.toUpperCase(), i: p + t.index }; }).flatMap(t => (/^(?:-1|'')$/.test(t.k) ? [...t.k].map(k => ({ k, i: t.i })) : t));
      for (let i = m.index; i < at; i++) to[i] = p + Math.round((e - p) * (i - m.index) / m[0].length);
      for (const [a, b] of align(A, B)) to.fill(B[b].i, m.index + A[a].i, m.index + A[a].j);
      heard.push(...B); q = e;
    }
    plain(at, text.length); to[text.length] = spoken.length; return { to, heard };
  }
  // 말 속의 어구(say)가 나오는 때. from: 이 자리 뒤에서부터 (같은 "여기"가 두 번 나올 때)
  function phraseAt(text, say, from = 0) {
    const sq = s => { const map = []; let o = ''; for (let i = 0; i < s.length; i++) if (!/[\s$.,!?~'"“”‘’]/.test(s[i])) { map.push(i); o += s[i]; } return { o, map }; };
    const T = sq(String(text ?? '')), S0 = sq(String(say ?? '')).o, low = NOW !== 'ko' && S0.length > 3, S = low ? S0.toLowerCase() : S0; if (!S) return null; if (low) T.o = [...Array(T.o.length)].map((_, i) => { const c = T.o[i].toLowerCase(); return c.length === 1 ? c : T.o[i]; }).join('');     // 이름표 Vertex와 말 속의 vertex
    const f = T.map.findIndex(i => i >= from); if (f < 0) return null;
    // "10루트3"과 $10\sqrt{3}$, "θ"와 \theta는 같은 말. 짧은 글자(n, 4)는 \frac의 a나 14의 4에 걸리지 않게 기호로 먼저 찾는다
    const sign = () => { const A = toks(say), B = A.length ? toks(text).filter(t => t.i >= from) : [], q = B.findIndex((_, j) => A.every((a, k) => B[j + k] && same(a.k, B[j + k].k))); return q < 0 ? null : { i: B[q].i, j: B[q + A.length - 1].j }; };
    const hit = /^[\w.]{1,4}$/.test(S) ? sign() : T.o.includes(S, f) ? null : sign(); if (hit) return hit;
    for (let n = S.length; n >= Math.min(2, S.length); n--) { const j = T.o.indexOf(S.slice(0, n), f); if (j >= 0) return { i: T.map[j], j: T.map[j + n - 1] + 1, whole: n === S.length }; if (n <= S.length * .5) break; }
    return null;
  }

  // from 뒤에서 찾되, 앞에 더 잘 맞는 자리가 있으면 그쪽: "윗변의 길이"를 뒤쪽 식 속의 "윗변 길이"에 걸어 6초 늦게 짚던 것 (2026-12-25)
  const seek = (text, say, from = 0) => { const a = phraseAt(text, say, from), b = from && !a?.whole ? phraseAt(text, say) : null; return !b || (a && !b.whole && a.j - a.i >= (b.j - b.i) * .8) ? a : b; };
  // 짚기 하나가 이 말의 어디에서 나오는지. 없으면 null
  const spoken = (text, p, from = 0) => seek(text, p.say, from) ?? (typeof p.part === 'string' ? phraseAt(text, p.part) : null);

  // 목소리의 박자를 배우는 셈(최소제곱). S: 지금까지 들은 문장들의 합 3×4. 처음에는 흔한 값(BASE)에서 출발해 몇 문장이면 그 목소리에 맞는다.
  // 긴 문장의 길이가 15% 넘게 빗나가면 기기의 말 빠르기 설정이 바뀐 것으로 보고 옛 기억을 많이 덜어 낸다
  const BASE = [PER, PER * 1.8, PER * 2.4], HOLD = [40, 3, 3];
  const addBeat = (S, x, ms) => { const b = fitBeat(S), keep = x[0] >= 10 && Math.abs(Math.log(ms / (x[0] * b[0] + x[1] * b[1] + x[2] * b[2]))) > .15 ? .4 : .97; return [0, 1, 2].map(i => [0, 1, 2, 3].map(j => Math.round(((S?.[i]?.[j] ?? 0) * keep + x[i] * (j < 3 ? x[j] : ms)) * 100) / 100)); };
  function fitBeat(S) {
    const m = [0, 1, 2].map(i => [0, 1, 2, 3].map(j => (+S?.[i]?.[j] || 0) + (j === i ? HOLD[i] : j === 3 ? HOLD[i] * BASE[i] : 0)));
    for (let i = 0; i < 3; i++) for (let r = 0; r < 3; r++) if (r !== i) { const f = m[r][i] / m[i][i]; for (let c = i; c < 4; c++) m[r][c] -= f * m[i][c]; }
    const v = m.map((r, i) => r[3] / r[i]); return [clamp(v[0], 70, 400), clamp(v[1], 0, 1200), clamp(v[2], 0, 2000)];
  }

  // AI 목소리는 소리 파일을 미리 다 갖고 있다: 조용한 틈을 찾아 말의 마침표·쉼표에 걸면 낱말이 나오는 때를 거의 정확히 안다
  // E: 10ms마다의 소리 크기 → { on, off: 말이 시작하고 끝나는 때(ms), gaps: [[언제, 얼마나(ms)]…] }
  function rests(E) {
    const top = [...E].sort((a, b) => b - a)[Math.floor(E.length * .05)] || 0, gaps = []; let on = -1, off = 0, q = -1; if (!(top > 0)) return null;
    E.forEach((e, i) => { if (e < top * .04) { if (q < 0) q = i; return; } if (on < 0) on = i; else if (q >= 0 && i - q >= 12) gaps.push([q * 10, (i - q) * 10]); q = -1; off = i + 1; });
    return { on: on * 10, off: off * 10, gaps };
  }
  // 말의 쉼표·마침표와 조용한 틈을 차례대로 짝지어 [[읽는 말 자리, ms]…]로 (makeTalk retime). 자리가 어림과 많이 다르거나 짧은 틈은 쓰지 않는다
  function knots(s, W, { on, off, gaps }) {
    const end = s.replace(/[\s.!?…。？！,;:]+$/, '').length, P = [...s.slice(0, end).matchAll(/(?:[.!?…,;:]+(?=\s)|[。？！、，]+)\s*/g)].map(m => ({ i: m.index, j: m.index + m[0].length, big: STOP.test(m[0]) })), G = gaps, n = P.length, m = G.length;
    const at = i => on + W.cum[i] / W.total * (off - on), v = (a, b) => G[b][1] * (P[a].big ? 1 : .8) - Math.abs(at(P[a].i) - G[b][0]) * .5, D = Array.from({ length: n + 1 }, () => new Float64Array(m + 1)), out = [[0, on]];
    for (let a = n - 1; a >= 0; a--) for (let b = m - 1; b >= 0; b--) D[a][b] = Math.max(D[a + 1][b], D[a][b + 1], v(a, b) + D[a + 1][b + 1]);
    for (let a = 0, b = 0; a < n && b < m;) if (D[a][b] > D[a + 1][b] + 1e-6 && D[a][b] > D[a][b + 1] + 1e-6) { out.push([P[a].i, G[b][0]], [P[a].j, G[b][0] + G[b][1]]); a++; b++; } else if (D[a + 1][b] >= D[a][b + 1]) a++; else b++;
    out.push([end, off]); return out;
  }

  // ── 5. 말의 시계
  // beat: 이 목소리의 박자 { per: 글자 하나(ms), comma·stop: 쉼표와 문장 끝의 쉼(글자 수로) }
  function makeTalk(text, { speech = s => s, beat = null } = {}) {
    text = String(text ?? '').trim();
    const spoken = speech(text) || text, per = beat?.per ?? PER, W = weigh(spoken, beat ?? USUAL); let fix = f => f;
    const part = i => W.cum[clamp(i, 0, spoken.length)] / W.total, when = i => clamp(fix(part(i)), 0, 1);
    // 화면 글 s의 글자가 언제 말해지는지 (자막처럼 다듬은 글도 같은 시계로)
    const lines = s => { const L = NOW === 'ko' ? link(s, spoken, speech) : null; if (L) return { at: i => when(L.to[clamp(i, 0, s.length)]), toks: L.heard, on: t => when(t.i) }; const g = timeline(s, speech), at = i => fix(g.at(i)); return { at, toks: g.toks, on: t => at(t.i) }; }, tl = lines(text);
    let p = 0, t0 = 0, state = 'wait', src = null, cap = .985;
    const T = {
      text, spoken, W, tl, lines, when, ms1: Math.max(700, W.total * per),   // ms1: 1배속일 때의 길이
      // 소리에서 잰 때(rests)에 맞춘다. 틈과 틈 사이는 글자 수대로 나눈다
      retime(q) { const P = knots(spoken, W, q).map(([i, ms]) => [ms / q.off, part(i)]); T.ms1 = q.off; fix = f => warp(P, f); },
      begin(o = {}) { if (o.ms1) T.ms1 = o.ms1; src = o.src ?? src; if (state !== 'done') { state = 'on'; p = clamp(o.startFrac || 0, 0, .98); t0 = lessonNow(); } return T; },
      // 기기 목소리가 이 글자를 막 말하기 시작했다. sure가 아니면 엉뚱하게 크게 뒤로 가는 신호는 버린다
      // upTo: 이 토막이 끝나는 자리. 다음 토막이 실제로 시작될 때까지 시계는 거기서 기다린다
      mark(i, sure = false, upTo = null) { if (state !== 'on') return; const q = when(i); if (upTo != null) cap = Math.min(.985, when(upTo)); if (!sure && q < T.pos() - .25) return; p = q; t0 = lessonNow(); },
      cut() { if (state === 'on') { p = T.pos(); src = null; cap = .985; t0 = lessonNow(); } },      // 소리가 꺼졌다: 남은 말은 읽을 만한 빠르기로 조용히 흐른다
      end() { state = 'done'; },
      pos() { return state === 'done' ? 1 : state === 'wait' ? 0 : src ? clamp(src() || 0, 0, .995) : Math.min(cap, p + (lessonNow() - t0) / T.ms1); },
      get done() { return state === 'done'; }, get on() { return state === 'on'; },
      left() { return (1 - T.pos()) * T.ms1; },               // 남은 말(수업 시간)
      charAt(f) { let i = 0; while (i < spoken.length && when(i + 1) <= f) i++; return i; },
      // figkit이 쓰는 모양: 지금 속도로 쟀을 때 말이 시작된 시각과 길이
      get ms() { return T.ms1 / spd; }, get t0() { return real() - T.pos() * T.ms1 / spd; },
    };
    return T;
  }
  // 말이 frac(0~1, 또는 그 값을 주는 함수)에 올 때까지 기다린다. 말이 끝나거나 멈추면 바로 끝난다
  async function until(T, frac, my) {
    while (T && !T.done && (my === undefined || my === gen)) { const d = ((typeof frac === 'function' ? frac() : frac) - T.pos()) * T.ms1; if (d <= 4) return; await wait(Math.min(d, 90), my); }
  }

  // ── 6. 글씨 계획
  // N: 평소 손으로 쓸 때 걸리는 시간, marks: [{ p: 글씨 자리(0~N), at: 그 글자를 말하는 때(0~1) }], T: 말 길이, now: 지금(말 시작부터), rest: 이 문장에서 이 뒤에 또 쓸 것들의 시간
  // 돌려주는 값: [[p, t]…] 글씨 자리 p를 t(말 시작부터의 수업 시간)에 쓴다
  // N은 사람이 실제로 쓰는 시간(strokeMs)이다. 말이 짧아도 FAST보다 빨리 쓰지 않는다: 모자란 시간은 말이 끝난 뒤 마저 쓴다
  const FAST = .75;
  function plan({ N, marks = [], T, now = 0, rest = 0, slow = 1.3, minStart = .08 }) {
    const end = Math.max(now + N * FAST, T * .985 - rest * .7), out = [];
    // 가까이 붙은 자리는 하나로, 자리·시각이 거꾸로 가는 것은 버린다
    const M = []; for (const m of marks) { const t = m.at * T - 90; const b = M.at(-1); if (b && (m.p - b.p < 150 || t <= b.t)) continue; M.push({ p: m.p, t }); }
    let t, p = 0;
    if (!M.length) {
      const need = N * slow, s = clamp(T * .985 - rest * .7 - need, T * minStart, T * .3);
      t = Math.max(now, s); out.push([0, t]); out.push([N, t + N * clamp((end - t) / N, FAST, slow)]);
      return out;
    }
    // 읽는 것보다 쓰는 데 오래 걸리는 곳은 조금 먼저 쓰기 시작한다: 뒤가 늦어질 만큼(late)의 절반을 1.2초까지 당긴다. 글씨를 빠르게 하지 않고 어긋남을 앞뒤로 나눈다
    for (let i = M.length - 1, late = 0, next = 0; i >= 0; i--) { const t0 = M[i].t; if (i < M.length - 1) late = Math.max(0, late + (M[i + 1].p - M[i].p) * FAST - (next - t0)); M[i].t = Math.max(now, t0 - Math.min(1200, late / 2)); next = t0; }
    // 처음 읽는 글자에 맞춰 시작한다. 읽지 않는 앞부분이 있으면 그것을 쓸 만큼 먼저
    t = Math.max(now, T * .02, M[0].t - M[0].p * .95);
    out.push([0, t]);
    for (const m of [...M, { p: N, t: null }]) {
      const d = m.p - p; if (d <= 0) { if (m.t != null && m.t > t) { t = m.t; out.push([p, t]); } continue; }
      // 뒤에 남은 글씨까지 말끝에서 0.6초(숨 고르는 사이) 안에 끝나야 하면 조금 서두른다. 읽는 글자는 그 말보다 0.4초 넘게 앞서지 않는다
      const left = N - m.p, goal = m.t == null ? end : Math.min(m.t, Math.max(t + d * FAST, m.t - 400, end + 600 - left * FAST));
      const r = clamp((goal - t) / d, FAST, m.t == null ? slow * .8 : slow * .7);
      t += d * r; p = m.p; out.push([p, t]);
      if (m.t != null && goal - t > 60) { t = goal; out.push([p, t]); }     // 그 말이 나올 때까지 펜을 멈추고 기다린다
    }
    return out;
  }
  // 교재: 말 한 토막(T ms) 동안 그 토막의 표시·줄을 차례로 놓는다.
  // items: [{ need: 평소 걸리는 시간, cue: 시작할 때(0~1) 또는 marks: [{ f: 글씨 자리(0~1), at: 그 말이 나오는 때(0~1) }] }], stops: 짚느라 손을 떼는 때 [{ t, ms }]
  // 돌려주는 값: maps[i] = [[글씨 자리(0~1), 시간]…], tail: 말이 끝난 뒤에도 더 써야 하는 시간
  function beatPlan(items, T, stops = []) {
    let t = 0, rest = items.reduce((a, it) => a + it.need, 0); const maps = [], S = stops.map(s => ({ ...s })).sort((a, b) => a.t - b.t);
    const first = it => (it.cue != null ? it.cue * T : it.marks?.length ? it.marks[0].at * T - 90 - it.marks[0].f * it.need : null);
    for (const [q, it] of items.entries()) {
      rest -= it.need;
      const marks = it.cue != null ? [{ p: 0, at: it.cue }] : (it.marks ?? []).map(m => ({ p: m.f * it.need, at: m.at })), now = t ? t + 70 : 0;
      let m = plan({ N: it.need, marks, T, now, rest, slow: it.cue != null ? 1.25 : 1.3 });
      // 말에 없는 짧은 글씨(①, →)는 바로 뒤 글씨가 제때 시작되게 그 앞에 붙여 쓴다
      const j = marks.length ? -1 : items.findIndex((o, i) => i > q && first(o) != null);
      if (j > 0) { const gap = items.slice(q, j).reduce((a, o) => a + o.need + 70, 0), s = first(items[j]) - gap; if (s < m[0][1]) { const a = Math.max(now, s); m = [[0, a], [it.need, a + it.need * clamp((first(items[j]) - a) / gap, FAST, 1)]]; } }
      // 짚는 동안에는 쓰지 않는다. 뒤는 조금 서둘러 따라잡는다
      const out = [[m[0][0], Math.max(m[0][1], t)]];
      for (let i = 0; i < m.length; i++) {
        let [p0, c] = out.at(-1); const [p1, t1] = m[i], goal = Math.max(t1, c + (p1 - p0) * FAST);
        const s = S.find(s => !s.used && s.t < goal && s.t + s.ms > c);
        if (s) { s.used = true; const k = goal > c ? clamp((s.t - c) / (goal - c), 0, 1) : 0, pm = p0 + (p1 - p0) * k, ta = Math.max(c, s.t); out.push([pm, ta], [pm, ta + s.ms]); [p0, c] = out.at(-1); }
        out.push([p1, Math.max(t1, c + (p1 - p0) * FAST)]);
      }
      maps.push(out.map(([p, x]) => [p / it.need, x])); t = out.at(-1)[1];
    }
    return { maps, tail: Math.max(0, t - T) };
  }
  const warp = (m, t) => { if (t <= m[0][1]) return m[0][0]; for (let i = 1; i < m.length; i++) if (t < m[i][1]) { const [a, x] = m[i - 1], [b, y] = m[i]; return a + (b - a) * (t - x) / Math.max(1e-9, y - x); } return m.at(-1)[0]; };
  // 표시(mark) 하나를 그을 때 { f: 때(0~1), j: 다음 것을 찾기 시작할 자리 }. 메모(t)는 그 내용을 말할 때, 그런 말이 없으면 옆에 둘 자리(p)를 말할 때. 다 없으면 null
  // 자리만 보던 때는 "양수 조건"이라는 메모를 그 말보다 3초 먼저 적었다 (2026-12-25)
  function markAt(T, { say, t, p }, from = 0) {
    const S = T.tl.toks, hit = s => { const a = s && seek(T.text, s, from); return a ? { f: T.tl.at(a.i), j: a.j } : null; };
    if (say || !t) return hit(say || p); const q = pair(toks(t), S).find(([, j]) => !/^[가-힣]$/.test(S[j].k));
    return hit(t) ?? (q ? { f: T.tl.on(S[q[1]]), j: from } : hit(p));
  }
  // 짚기 목록을 그 말이 나오는 때(0~1)로. 같은 말이 두 번 나오면 차례대로 찾는다
  function aims(T, list) {
    let from = 0, last = -1;
    return list.map(p => {
      const at = spoken(T.text, p, from);
      last = at ? T.tl.at(at.i) : last < 0 ? .06 : Math.min(.9, last + .18); if (at) from = at.j;
      return { ...p, f: last };
    });
  }
  // 말이 끝난 뒤의 쉼(수업 시간). 한국어 문장 사이 쉼은 0.5~0.6초쯤. 묻는 말 뒤에는 학생이 생각할 1~2초, 중요한 것을 쓴 뒤에도 조금 더 둔다
  function breathMs(text, wrote = []) {
    const t = String(text ?? '').trim();
    if (wrote.some(c => c.cmd === 'write' && c.tone === 'summary' || /\\boxed/.test(c.tex ?? ''))) return 900;
    return (/[?？]$/.test(t) ? 1300 : 460) + (wrote.some(c => /^(latex|graph|graph3d|table|figure)$/.test(c.cmd)) ? 160 : 0);
  }
  // 아직 안 쓴 명령에 걸릴 시간 어림 (말 하나에 판서가 여럿일 때 나눠 쓰려고)
  function rough(c) {
    const n = s => String(s ?? '').replace(/<[^>]+>|\\[a-zA-Z]+|[{}$\\&]/g, '').length;
    switch (c?.cmd) {
      case 'latex': return 250 + n(c.tex) * 260; case 'write': return 250 + n(c.html) * 300;
      case 'table': return 300 + (c.rows ?? []).flat().length * 500; case 'graph': case 'graph_add': return (c.cmd === 'graph' ? 1500 : 500) + (c.fns ?? []).length * 1100 + [].concat(c.points ?? []).reduce((a, p) => a + (p?.guide ? 1800 : 400), 0) + [].concat(c.axis ?? []).length * 600 + [].concat(c.sweep?.to ?? []).length * 2600;
      case 'graph3d': return 3400; case 'view3d': case 'graph3d_add': return 1800;
      case 'figure': return 1200 + (c.draw ?? []).length * 500; case 'mark': return [].concat(c.do ?? []).length * 600; case 'svg': case 'svg_add': return 1800;
      case 'passage': case 'diagram': case 'cloze': case 'codeboard': case 'excelboard': case 'ledger': case 'langboard': case 'econ': case 'piano': return 900;
      case 'passage_mark': case 'diagram_step': case 'cloze_reveal': case 'code_step': case 'excel_step': case 'ledger_add': case 'econ_shift': return 450;
      case 'highlight': case 'circle': case 'strike': return 800; default: return 0;
    }
  }

  // 사람이 그 글자를 손으로 쓰는 데 걸리는 시간(ms). 강사 네 분을 재니 식의 글자 하나 0.4~0.7초, 손풀이 메모 0.35~0.5초였다 (강사 분석.md 4-2)
  // 영어 같은 말은 낱말 하나에 글자가 두세 배 많고 이어 쓰니 글자마다 짧게, 한자는 획이 많으니 길게
  const inkMs = s => { let t = 0; if (LAT) s = String(s ?? '').replace(/[\p{L}\p{M}]{3,}/gu, w => { t += w.length * 210; return ''; }); for (const c of String(s ?? '')) t += /\s/.test(c) ? 0 : /[\u3400-\u9fff]/.test(c) ? 700 : /[가-힣\u3040-\u30ff]/.test(c) ? 420 : /[A-Za-z0-9α-ωΑ-Ω∫Σ√]/.test(c) ? 340 : 220; return t; };

  const pure = { FAST, inkMs, weigh, toks, same, align, pair, timeline, link, addBeat, fitBeat, rests, knots, phraseAt, spoken, markAt, plan, beatPlan, warp, aims, makeTalk, breathMs, rough, tidy, MIN, MAX, PER };
  if (!root.document) return pure;
  // ════ 여기부터 화면 ════
  const doc = root.document, q$ = s => doc.querySelector(s);
  const speech = t => mathToKoreanSpeech(t);
  const alive = my => my === undefined || my === gen;

  // ── 7. 카드 속 글자와 그 자리
  const SKIP = /[\s\u200b\u2060-\u2064\u00a0]/;
  function leaves(el) {   // 눈에 보이는 글자를 쓴 차례대로 [{ c, n: 글자 마디, i: 몇 번째 }]
    const out = [], w = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode());) {
      if (n.parentElement?.closest('.katex-mathml, style, title, desc, .tm')) continue;
      for (let i = 0; i < n.data.length; i++) if (!SKIP.test(n.data[i])) out.push({ c: CH[n.data[i]] ?? n.data[i], n, i });
    }
    return out;
  }
  // 카드 하나를 쓰는 시간: 글자에 분수 줄·근호 긋는 시간을 더한다
  const strokeMs = el => inkMs(leaves(el).map(l => l.c).join('')) + el.querySelectorAll('.frac-line, .sqrt').length * 300;
  const rg = doc.createRange();
  const boxOf = l => { rg.setStart(l.n, l.i); rg.setEnd(l.n, l.i + 1); return rg.getBoundingClientRect(); };
  // 글자들을 기호로. 다른 마디의 글자끼리는 붙이지 않는다 (10과 그 위 첨자 2가 102가 되지 않게). sin·lim 같은 이름만 글자마다 마디가 나뉘어 있어도 붙인다
  const split = (p, l) => { const op = x => (/[a-z]/.test(x.c) ? x.n.parentElement?.closest('.mop') : null); return p.n !== l.n ? !op(l) || op(l) !== op(p) : l.i !== p.i + 1; };
  function leafToks(L) {
    let s = ''; const at = [];
    L.forEach((l, q) => { const p = L[q - 1]; if (p && split(p, l)) { s += '\u0001'; at.push(-1); } s += l.c; at.push(q); });
    return toks(s).map(t => ({ k: t.k, a: at[t.i], b: at[t.j - 1] }));
  }
  // el의 글자 가운데 말에 나오는 것: { marks: [{ f: 글씨 자리(0~1), at: 말하는 때(0~1) }], next: 다음 줄이 이어서 찾을 말 자리 }
  function cueMarks(el, tl, from = 0) {
    const W = root.StrokeKit?.writer(el), L = leaves(el).map((l, i, A) => ({ ...l, f: W?.N && W.start(l) != null ? W.start(l) / W.N : i / A.length })).sort((a, b) => a.f - b.f), KT = leafToks(L), S = tl.toks.slice(from), P = pair(KT, S);
    return { marks: P.map(([i, j]) => ({ f: L[KT[i].a].f, at: tl.on(S[j]) })), next: P.length ? from + P.at(-1)[1] + 1 : from };
  }
  const seenCache = new Map();
  function seen(part, math) {   // 식 조각(LaTeX)이 화면에 그려졌을 때의 글자들
    const key = (math ? 'm' : 't') + part; if (seenCache.has(key)) return seenCache.get(key);
    const box = doc.createElement('div');
    const tex = t => { const s = doc.createElement('span'); try { katex.render(t, s, { throwOnError: false }); } catch { s.textContent = t; } box.append(s); };
    if (math && root.katex) tex(part);
    else { let at = 0; for (const m of part.matchAll(MATH)) { box.append(part.slice(at, m.index)); if (root.katex) tex(m[0].replace(/^\$+|\$+$|^\\[[(]|\\[\])]$/g, '')); at = m.index + m[0].length; } box.append(part.slice(at).replace(/<[^>]+>/g, '')); }
    const r = byRow(leaves(box)).map(l => l.c).join(''); if (seenCache.size > 300) seenCache.clear(); seenCache.set(key, r); return r;
  }
  // 여러 줄 식(aligned)과 행렬은 화면에 세로 칸부터 들어 있다 → 사람이 읽는 대로 한 줄씩 다시 세운다
  function byRow(L) {
    if (!L.some(l => l.n.parentElement?.closest('.mtable'))) return L;
    const first = new Map(), key = L.map((l, i) => {
      let k = [i];
      for (let s = l.n.parentElement, t; (t = s?.closest('.mtable')); s = t.parentElement) {
        const has = n => n.contains(l.n), c = [...t.children].findIndex(has); if (!first.has(t)) first.set(t, i);
        k = [first.get(t), [...t.children[c].querySelector('.vlist')?.children ?? []].findIndex(has), c, ...k];
      }
      return k;
    });
    return L.map((_, i) => i).sort((a, b) => { const A = key[a], B = key[b], q = A.findIndex((v, n) => v !== B[n]); return q < 0 ? 0 : A[q] - B[q]; }).map(i => L[i]);
  }
  // L의 j번째부터 n글자가 온전한 한 덩어리인지: 35 속의 5, sin 속의 s, x-3 속의 -3(빼기)은 아니다
  function intact(L, j, n) {
    const near = (a, b) => a && b && a.n === b.n && b.i === a.i + 1, a = L[j], z = L[j + n - 1], p = L[j - 1], q = L[j + n];
    for (const re of [/[\d.]/, /[A-Za-z]/]) if (re.test(a.c) && near(p, a) && re.test(p.c) || re.test(z.c) && near(z, q) && re.test(q.c) && (q.c !== '.' || near(q, L[j + n + 1]) && /\d/.test(L[j + n + 1].c))) return false;
    return !(/[-+]/.test(a.c) && p && /[\w)\]'α-ω]/.test(p.c) && /^.[\d.]+$/.test(L.slice(j, j + n).map(l => l.c).join('')));
  }
  // 같은 것이 여러 번 나올 때: 첨자 말고 제 크기의 글자. 숫자는 등호 바로 뒤, 식에서는 뒤쪽(계산해서 나온 값)
  function likely(L, C, f) {
    const num = /^[-+]?[\d.]+$/.test(f), score = j => { const e = L[j].n.parentElement, late = num && e?.closest('.katex-display'); return (e?.closest('.mtight') ? -4 : 0) + (num && L[j - 1]?.c === '=' ? 2 : 0) + (num && L[j - 1]?.c === '-' ? -1 : 0) + (late ? 1 : -1) * j / L.length; };
    return C.reduce((a, b) => (score(b) > score(a) ? b : a));
  }
  // 카드 el에서 part가 쓰인 글자들 (nth: 몇 번째로 나오는 것, 0이면 그럴듯한 것). 못 찾으면 null
  function findPart(el, part, nth = 1, exact = false) {
    part = String(part ?? '').trim(); if (!part) return null;
    const L = byRow(leaves(el)), V = L.map(l => l.c).join(''), forms = [...new Set([...(part.includes('$') ? [] : [seen(part, true), seen('\\displaystyle ' + part, true)]), seen(part, false)])].filter(Boolean);
    for (const f of forms) {
      const all = []; for (let j = V.indexOf(f); j >= 0; j = V.indexOf(f, j + 1)) all.push(j);
      const good = all.filter(j => intact(L, j, f.length)), C = good.length || exact ? good : all; if (!C.length) continue;
      const j = nth ? C[Math.min(nth, C.length) - 1] : likely(L, C, f); return L.slice(j, j + f.length);
    }
    if (exact) return null;
    // 띄어쓰기·괄호가 조금 다르게 적혔을 때: 가장 길게 겹치는 곳 (숫자를 반쪽만 떼어 다른 숫자와 맞추지 않는다)
    let best = null;
    for (const f of forms) for (let i = 0; i < f.length; i++) {
      if (i > 0 && /[\d.]/.test(f[i - 1]) && /[\d.]/.test(f[i])) continue;
      for (let n = f.length - i; n >= Math.max(2, Math.ceil(f.length * .6)) && n > (best?.n ?? 0); n--) {
        if (i + n < f.length && /[\d.]/.test(f[i + n - 1]) && /[\d.]/.test(f[i + n])) continue;
        const sub = f.slice(i, i + n);
        for (let j = V.indexOf(sub); j >= 0; j = V.indexOf(sub, j + 1)) if (intact(L, j, n)) { best = { j, n }; break; }
        if (best?.n === n) break;
      }
    }
    return best ? L.slice(best.j, best.j + best.n) : null;
  }
  // 글자들이 놓인 자리를 줄마다 하나씩, 위에서 아래로. 분수·첨자는 위아래로 나뉘어도 한 덩어리(식의 한 줄인 .base끼리 먼저 묶는다)
  function rowsOf(L) {
    const rows = [], parts = new Map();
    for (const l of L) {
      const b = boxOf(l); if (!b.width) continue; const base = l.n?.parentElement?.closest('.katex-html > .base'), key = base && !base.querySelector('.mtable') ? base : l, o = parts.get(key);
      parts.set(key, o ? { left: Math.min(o.left, b.left), right: Math.max(o.right, b.right), top: Math.min(o.top, b.top), bottom: Math.max(o.bottom, b.bottom) } : { left: b.left, right: b.right, top: b.top, bottom: b.bottom });
    }
    for (const r of parts.values()) { r.height = r.bottom - r.top; const y = r.top + r.height / 2, w = rows.find(o => (y > o.top + 1 && y < o.bottom - 1) || (Math.min(o.bottom, r.bottom) - Math.max(o.top, r.top) > r.height * .5)); if (w) { w.left = Math.min(w.left, r.left); w.right = Math.max(w.right, r.right); w.top = Math.min(w.top, r.top); w.bottom = Math.max(w.bottom, r.bottom); } else rows.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom }); }
    return rows.sort((a, b) => a.top - b.top);
  }
  // 글자들이 놓인 자리. 두 줄에 걸치면 글자가 더 많은 줄만
  function lineBox(L) {
    const rows = [];
    for (const l of L) { const r = boxOf(l); if (!r.width) continue; const y = r.top + r.height / 2, w = rows.find(o => y > o.top - 2 && y < o.bottom + 2); if (w) { w.left = Math.min(w.left, r.left); w.right = Math.max(w.right, r.right); w.top = Math.min(w.top, r.top); w.bottom = Math.max(w.bottom, r.bottom); w.n++; } else rows.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom, n: 1 }); }
    // 분수·첨자는 위아래로 나뉘어도 한 덩어리
    rows.sort((a, b) => b.n - a.n); const m = rows[0]; if (!m) return null;
    for (const o of rows.slice(1)) if (Math.min(o.right, m.right) > Math.max(o.left, m.left) - 14 && Math.max(o.top - m.bottom, m.top - o.bottom) < 10) { m.left = Math.min(m.left, o.left); m.right = Math.max(m.right, o.right); m.top = Math.min(m.top, o.top); m.bottom = Math.max(m.bottom, o.bottom); }
    return m;
  }

  // ── 8. 손: 분필 하나가 칠판 위에 머물며 쓰고, 옮겨 가고, 짚는다
  const NS = 'http://www.w3.org/2000/svg';
  const Hand = (() => {
    let svg = null, home = null, x = 0, y = 0, size = 1, out = true, idle = null, wash = null, tick = 0, held = 0;
    const T = (X, Y, s) => `translate(${X.toFixed(1)}px,${Y.toFixed(1)}px) scale(${s.toFixed(3)})`;
    function hold(bd) {
      idle?.abort(); idle = null;
      if (!svg) { svg = doc.createElementNS(NS, 'svg'); svg.setAttribute('class', 'pencil'); svg.innerHTML = `<g>${PENCIL}</g>`; out = true; }      // 첫 아이는 늘 연필. 로봇(botkit.js)은 그 뒤에 붙는다
      if (home !== bd || !svg.isConnected) { bd.append(svg); if (home !== bd) out = true; home = bd; }
      svg.classList.remove('gone', 'aim', 'smile', 'think'); const g = svg.firstChild; for (const n of [svg, g]) n.getAnimations().forEach(a => a.cancel());
      svg.classList.toggle('alone', !bd.matches('#board, .ps-sheet')); bot?.join();      // 교재의 빨간펜 첨삭에서는 인쇄된 글을 가리지 않게 연필만
      return g;
    }
    // 연필을 든 로봇에게 알려 주는 것: 보이는 칠판(오른쪽 도구줄 빼고)과 이미 쓴 글줄·그림의 자리. pen: 지금 쓰는 카드에서는 연필보다 윗줄만 (띄운 문제 위에 덧쓸 때는 다 넣고)
    const zoom = () => home.getBoundingClientRect().width / (home.offsetWidth || 1) || 1;
    const bot = root.BotKit?.helper?.({ svg: () => svg, pen: () => [x, y, size], out: () => out,
      view() { const v = home.id === 'board' && root.BookBoard?.on ? root.BookBoard.view() : (home.id === 'board' ? home : home.closest('#pastBoard') ?? home).getBoundingClientRect(), f = toStage({ bd: home, k: zoom() }), [a, b] = f(v.left, v.top), [c, d] = f(v.right, v.bottom); return [a + 6, b + 4, c - 56, d - 6]; },
      boxes(pen) {
        const f = toStage({ bd: home, k: zoom() }), out = [], add = (r, w) => { if (r?.width) out.push([...f(r.left, r.top), ...f(r.right ?? r.left + r.width, r.bottom ?? r.top + r.height), w]); };
        for (const el of home.querySelectorAll('.item:not(.fk-wait)')) {
          const r = el.getBoundingClientRect(), [l, t] = f(r.left, r.top), [m, b] = f(r.right, r.bottom); if (!r.width) continue; const mine = pen && !el.matches('.prob') && pen[0] > l - 8 && pen[0] < m + 8 && pen[1] > t - 8 && pen[1] < b + 8;
          const g = el.querySelector('svg.fk-fig, svg.bk-graph, .bk-3d-stage, img, .svg-stage'); if (g && !mine) add(g.matches('svg') ? inkRect(g) : g.getBoundingClientRect(), .4);
          const cap = el.querySelector('.cap'); if (cap) add(cap.getBoundingClientRect(), 1);      // 그림 아래 설명 글씨는 그리는 중에도 가리지 않는다
          for (const o of rowsOf(leaves(el).filter(l => !l.n.parentElement.closest('svg')))) if (!mine || f(o.left, o.top + (o.bottom - o.top) * 1.2)[1] < pen[1]) add({ ...o, width: 1 }, 1);
        }
        if (home.id === 'board' && root.BookBoard?.on) for (const b of root.BookBoard.prints()) out.push([...b, .7]);      // 교재에 인쇄된 글
        const map = home.querySelector('#roadmap:not([hidden])'); if (map) add(map.getBoundingClientRect(), 1);      // 수업 순서 막대도 가리지 않는다
        return out;
      } });
    const set = (X, Y, s = size) => { x = X; y = Y; size = s; if (svg) svg.firstChild.style.transform = T(X, Y, s); };
    // 다음 자리로 옮겨 간다. 멀수록 조금 더 걸린다
    const hopMs = (bd, X, Y) => (out || home !== bd ? 120 : clamp(130 + Math.hypot(X - x, Y - y) * .55, 140, 420));
    async function hop(bd, X, Y, s = size, my, pointing = false, most = 999) {
      const fresh = out || home !== bd, g = hold(bd), solo = !bot || svg.classList.contains('alone');
      const vis = !fresh && bot?.penAt?.(), from = vis ? T(...vis) : T(x, y, size);
      out = false;
      if (pointing && !solo) {
        // 칠판에 로봇이 있을 때: 로봇은 제자리에서 연필을 쥔 채 손을 뻗어 (X, Y) 방향만 가리킨다
        x = X; y = Y; size = s;
        aim();
        if (fresh) await svg.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150 / spd }).finished.catch(() => {});
        else await wait(130, my);
        return;
      }
      g.querySelector('.bob')?.style.removeProperty('rotate');
      const ms = Math.max(0, Math.min(most, hopMs(bd, X, Y)));      // 남은 때가 이미 지났으면 바로 (음수면 그리기가 통째로 멈췄다)
      if (pointing) { aim(); } else { bot?.stand(X, Y, s); svg.classList.add('still'); }
      set(X, Y, s);
      const a = fresh ? svg.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms / spd })
        : g.animate([{ transform: from }, { transform: T((parseFloat(from.slice(10)) + X) / 2, Math.min(+from.split(',')[1].split('px')[0], Y) - Math.min(26, ms * .06), s) }, { transform: T(X, Y, s) }], { duration: ms / spd, easing: 'cubic-bezier(.45,.05,.3,1)' });
      await a.finished.catch(() => {});
    }
    // 아직 아무것도 안 쓴 칠판에도 선생님은 서 있다: 첫 판서를 기다리지 않고 말할 때(또는 생각하는 동안) 나와서 학생을 본다
    function enter(think = false) {
      svg?.classList.toggle('think', think); const bd = doc.getElementById('board'); if (!bot || !busy || (svg && !out) || !bd?.offsetWidth || BoardPages.open()) return;
      hold(bd); out = false;
      const v = root.BookBoard?.on ? root.BookBoard.view() : bd.getBoundingClientRect(), k = zoom(), f = toStage({ bd, k });
      const itemsBottom = [...bd.querySelectorAll('.item')].reduce((m, el) => Math.max(m, el.getBoundingClientRect().bottom), v.top);
      const [X, Y] = f(v.left + v.width * .62, clamp(itemsBottom + 105 * k, v.top + 115 * k, v.bottom - 90 * k));
      set(X, Y, 1); bot.easy(); svg.classList.add('still'); svg.classList.toggle('think', think); svg.classList.remove('draw'); svg.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260 }); rest(700);
    }
    // 잠깐 손을 안 쓰면 물러난다. 수업 중에는 로봇이 칠판에 남아, 글씨가 없는 곳으로 비켜서서 학생을 본다
    function rest(ms = 1500) {
      if (!svg || out) return; idle?.abort(); const me = idle = new AbortController();
      const stay = () => bot && busy && svg && !svg.classList.contains('alone');
      const aside = () => {
        const vis = bot.penAt?.();
        const p = bot.aside(); if (!p) return; const from = vis ? T(...vis) : T(x, y, size), g = svg.firstChild; svg.classList.remove('aim'); svg.classList.add('still'); g.querySelector('.bob')?.style.removeProperty('rotate'); set(...p);
        g.animate([{ transform: from }, { transform: T(...p, size) }], { duration: 420 / spd, easing: 'ease-in-out' }).finished.catch(() => {});
      };
      (async () => {
        for (const t0 = lessonNow(), end = t0 + ms; !me.signal.aborted && lessonNow() < end;) { await wait(Math.min(200, end - lessonNow())); if (!me.signal.aborted && lessonNow() - t0 > 600 && stay() && !svg.classList.contains('aim') && bot.covers()) aside(); }      // 다 쓴 자리가 글씨 위면 바로 비켜선다
        if (me.signal.aborted) return; unwash(); stay() ? aside() : fade();
      })();
    }
    // 수업 끝: 로봇이 한 번 웃고 물러난다
    function bye() { if (!svg || out) return; if (!bot || svg.classList.contains('alone')) return fade(); svg.classList.remove('aim'); svg.classList.add('smile'); rest(1600); }
    function fade() { if (!svg || out) return; out = true; const s = svg; const a = s.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220 }); s.classList.add('gone'); a.finished.then(() => { if (out && s === svg) s.remove(); }, () => {}); }
    function drop() { idle?.abort(); idle = null; tick++; home?.querySelectorAll?.('.hand-wash').forEach(w => { w._stop?.(); w.remove(); }); wash?._stop?.(); wash?.remove(); wash = null; svg?.remove(); svg = null; home = null; out = true; }
    function unwash(fast = false) { const w = wash; wash = null; if (!w) return; const age = lessonNow() - w._t; const done = () => { w._stop?.(); w.remove(); }; const go = () => { const a = w.animate([{ opacity: 1 }, { opacity: 0 }], { duration: fast ? 160 : 280, fill: 'forwards' }); a.finished.then(done, done); }; !fast && age < 550 ? wait(550 - age).then(go) : go(); }
    function spotlightMarkup(t) {
      const { pts, kind } = t, f1 = v => v.toFixed(1);
      if (kind === 'dot') {
        const [X, Y] = pts[0], r = clamp(t.r ?? 16, 12, 26);
        return `<circle class="spot-dot-halo" cx="${f1(X)}" cy="${f1(Y)}" r="${f1(r * 1.32)}"/>`
          + `<circle class="spot-dot-ring" cx="${f1(X)}" cy="${f1(Y)}" r="${f1(r)}"/>`
          + `<circle class="spot-dot-core" cx="${f1(X)}" cy="${f1(Y)}" r="3.4"/>`;
      }
      if (kind === 'line') {
        const x0 = Math.min(pts[0][0], pts[1][0]), x1 = Math.max(pts[0][0], pts[1][0]), cy = (pts[0][1] + pts[1][1]) / 2, h = t.h || 26;
        const padX = 7, padY = Math.max(3, h * .14), w = Math.max(18, x1 - x0 + padX * 2), H = h + padY * 2, rx = Math.min(10, H * .34);
        return `<rect class="spot-line" x="${f1(x0 - padX)}" y="${f1(cy - H / 2)}" width="${f1(w)}" height="${f1(H)}" rx="${f1(rx)}"/>`;
      }
      if (kind === 'area') {
        const D = 'M' + pts.map(p => `${f1(p[0])} ${f1(p[1])}`).join('L') + 'Z';
        return `<path class="spot-area-halo" d="${D}"/><path class="spot-area" d="${D}"/>`;
      }
      if (kind === 'areas') {
        const paths = (t.polys || []).filter(poly => poly.length >= 3).map(poly => 'M' + poly.map(p => `${f1(p[0])} ${f1(p[1])}`).join('L') + 'Z');
        return paths.map(D => `<path class="spot-area-halo" d="${D}"/>`).join('')
          + paths.map(D => `<path class="spot-area" d="${D}"/>`).join('');
      }
      const D = 'M' + pts.map(p => `${f1(p[0])} ${f1(p[1])}`).join('L');
      if (t.walk) {      // 값 읽기: 손이 지나간 데(u)까지만 빛나고, 다 가면 읽은 값에 동그라미
        const u = t.u ?? 1, W = walkTo(pts, u), legs = pts.slice(1).flatMap((b, i) => { const a = pts[i], d = Math.hypot(b[0] - a[0], b[1] - a[1]), x = (b[0] - a[0]) / d, y = (b[1] - a[1]) / d; return (d > 90 ? [.36, .74] : d > 34 ? [.58] : []).map(q => [W.cut[i] + (W.cut[i + 1] - W.cut[i]) * q, a[0] + x * d * q, a[1] + y * d * q, x, y]); });
        const [X, Y, rx, ry] = t.ring, oval = Array.from({ length: 31 }, (_, i) => { const q = -.6 + i * (2 * Math.PI + .5) / 30, z = 1 + Math.sin(i * 1.9) * .025; return `${f1(X + rx * z * Math.cos(q))} ${f1(Y + ry * z * Math.sin(q))}`; }).join('L');
        return `<path class="spot-walk" d="M${W.pts.map(p => `${f1(p[0])} ${f1(p[1])}`).join('L')}"/>`
          + legs.filter(q => q[0] <= u).map(([, x, y, c, s]) => `<path class="spot-step" d="M${f1(x - 8 * c - 6 * s)} ${f1(y - 8 * s + 6 * c)}L${f1(x)} ${f1(y)}L${f1(x - 8 * c + 6 * s)} ${f1(y - 8 * s - 6 * c)}"/>`).join('') + (u >= 1 ? `<path class="spot-step" d="M${oval}"/>` : '');
      }
      return `<path class="spot-path-halo" d="${D}"/><path class="spot-path" d="${D}"/>`;
    }
    // 길의 u(0~1)만큼 간 자리: { pts: 지나온 길, cut: 꺾이는 곳들의 비율 }
    function walkTo(pts, u) {
      const L = [0]; for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      const all = L.at(-1) || 1, at = clamp(u, 0, 1) * all, i = Math.max(1, L.findIndex(v => v >= at - 1e-6)), k = (at - L[i - 1]) / ((L[i] - L[i - 1]) || 1), a = pts[i - 1], b = pts[i] ?? a;
      return { pts: [...pts.slice(0, i), [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]], cut: L.map(v => v / all), all };
    }
    function aimOf(t) {
      const { pts, polys, kind } = t, n = pts?.length || 0;
      if (t.walk && n) return pts[n - 1];
      if (kind === 'dot' && n) return [pts[0][0] + 1, pts[0][1] + 2];
      if (kind === 'line' && n >= 2) return [(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2 + (t.h || 26) * .54 + 3];
      if (kind === 'area' && n) return [pts.reduce((a, p) => a + p[0], 0) / n, pts.reduce((a, p) => a + p[1], 0) / n + 4];
      if (kind === 'areas' && polys?.length) {
        const flatPts = polys.flat();
        if (flatPts.length) return [flatPts.reduce((a, p) => a + p[0], 0) / flatPts.length, flatPts.reduce((a, p) => a + p[1], 0) / flatPts.length + 4];
      }
      return n ? midPoint(pts) : null;
    }
    // 짚은 영역 전체를 형광펜 긋기 없이 밝은 빛으로 환하게 비춘다. 칠판이 움직이거나(1→2단 전환·스크롤·고정 그래프·확대·슬라이더) 사라지기 직전까지 매 프레임 정확히 따라간다
    function paintSpotlight(bd, t) {
      unwash(true);
      const s = doc.createElementNS(NS, 'svg'), g = doc.createElementNS(NS, 'g');
      s.setAttribute('class', 'hand-wash'); s._t = lessonNow();
      g.setAttribute('class', 'spot-glow'); g.innerHTML = spotlightMarkup(t);
      s.append(g); s._draw = u => { t.u = u; if (s.isConnected) g.innerHTML = spotlightMarkup({ ...t, ...(t.retarget?.() ?? {}), u }); };
      bd.append(s); wash = s;
      s.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180 / spd, easing: 'ease-out' });
      const host = t.el, re = t.retarget;
      if (host && re && root.requestAnimationFrame) {
        let raf = 0;
        const snap = () => {
          const er = host.getBoundingClientRect(), br = bd.getBoundingClientRect();
          const sl = host.querySelector?.('.bk-sl-rng')?.value ?? '';
          return `${Math.round(er.left * 2)},${Math.round(er.top * 2)},${Math.round(er.width * 2)},${Math.round(er.height * 2)}|${Math.round(br.left * 2)},${Math.round(br.top * 2)},${Math.round(br.width * 2)}|${Math.round((bd.scrollLeft || 0) * 2)},${Math.round((bd.scrollTop || 0) * 2)}|${sl}`;
        };
        let last = snap();
        const sync = () => {
          raf = 0;
          if (!s.isConnected) return;
          if (!host.isConnected || !bd.contains(host)) { s.remove(); if (wash === s) wash = null; return; }
          const cur = snap();
          if (cur !== last) {
            last = cur;
            const nt = re();
            if (!nt) { s.remove(); if (wash === s) wash = null; return; }
            nt.u = t.u; g.innerHTML = spotlightMarkup(nt);
            if (wash === s && svg?.classList.contains('aim')) {
              const pt = aimOf(nt);
              if (pt) { x = pt[0]; y = pt[1]; }
            }
          }
          raf = root.requestAnimationFrame(sync);
        };
        s._stop = () => { if (raf) { root.cancelAnimationFrame?.(raf); raf = 0; } };
        raf = root.requestAnimationFrame(sync);
      }
      return s;
    }
    function midPoint(pts) {
      if (pts.length === 1) return pts[0];
      let total = 0; const segs = [];
      for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); segs.push(d); total += d; }
      if (!total) return pts[0];
      let acc = 0, half = total / 2;
      for (let i = 0; i < segs.length; i++) {
        if (acc + segs[i] >= half) { const k = segs[i] ? (half - acc) / segs[i] : 0; return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k]; }
        acc += segs[i];
      }
      return pts[pts.length >> 1];
    }
    // t: { bd, k, kind: 'line'|'dot'|'area'|'areas'|'path', pts: [[x, y]…](칠판 좌표), h: 글자 높이 }
    async function touch(t, my) { held++; try { await reach(t, my); } finally { held--; } }
    // 교재: 써지는 글씨 끝을 매 순간 따라간다 (짚는 중이면 놔둔다)
    function trace(bd, X, Y, s = .9) {
      if (held) return; const far = !out && home === bd ? Math.hypot(X - x, Y - y) : 0, [ox, oy] = [x, y], fresh = out || home !== bd;
      hold(bd); out = false; svg.classList.remove('still');
      if (fresh) svg.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120 });
      const k = far > 40 ? .35 : 1; set(k < 1 ? ox + (X - ox) * k : X, k < 1 ? oy + (Y - oy) * k : Y, s);    // 다음 줄로는 미끄러지듯
    }
    const aim = () => svg?.classList.add('still', 'aim');
    // 선을 따라가며 값 읽기: x축에서 곡선까지, 거기서 y축까지 연필이 실제로 따라간다
    async function walk(t, my) {
      const me = ++tick, at = () => t.retarget?.() ?? t, t0 = at(), bd = t0.bd || t.bd; if (!t0.pts?.length) return;
      await hop(bd, ...t0.pts[0], .95, my); if (!alive(my) || me !== tick) return;
      const s = paintSpotlight(bd, { ...t, ...t0, u: 0 }), ms = clamp(Math.min(walkTo(t0.pts, 1).all * 4.5, (t.room ?? 3000) * .65), 700, 2400);
      hold(bd); svg.classList.remove('still', 'aim');
      for (let t1 = lessonNow(), u = 0; u < 1 && alive(my) && me === tick && s.isConnected;) {
        await new Promise(r => (root.requestAnimationFrame ?? setTimeout)(r)); const q = (lessonNow() - t1) / ms; u = q >= 1 ? 1 : q; const pts = at().pts; if (!pts?.length) break; s._draw(u); set(...walkTo(pts, u).pts.at(-1), .95);
      }
      svg?.classList.add('still'); if (alive(my) && me === tick) await wait(600, my);      // 읽은 값에 친 동그라미를 볼 틈
    }
    async function reach(t, my) {
      if (t.walk) return walk(t, my);
      const t0 = t.retarget?.() ?? t, bd = t0.bd || t.bd, s = clamp((t0.h || t.h || 26) / 30, .75, 1.15), me = ++tick;
      const p0 = aimOf(t0); if (!p0) return;
      // 긋는 동작 없이 대상의 핵심 지점을 펜으로 딱 가리키고, 대상 전체를 은은하게 밝힌다
      await hop(bd, p0[0], p0[1], s, my, true); if (!alive(my) || me !== tick) return;
      const t1 = t.retarget?.() ?? t0, p1 = aimOf(t1);
      if (p1 && svg?.classList.contains('aim')) { x = p1[0]; y = p1[1]; }
      paintSpotlight(t1.bd || bd, { ...t, ...t1 });
      if (t.room == null || t.room >= 900) await tap(1);
    }
    async function tap(n) {
      if (bot && svg?.classList.contains('aim') && !svg.classList.contains('alone')) {
        for (let i = 0; i < n; i++) { bot.nudge?.(); await wait(240); }
        return;
      }
      const b = svg?.querySelector('.bob');
      if (b) await b.animate([{ translate: '0 0' }, { translate: '5px 6px', offset: .45 }, { translate: '0 0' }], { duration: 210 / spd, iterations: n, easing: 'ease-in-out' }).finished.catch(() => {});
    }
    return { hold, set, hop, hopMs, enter, rest, fade, drop, unwash, touch, trace, write(draw = false) { svg?.classList.remove('still'); svg?.classList.toggle('draw', draw); }, bye, still() { svg?.classList.add('still'); }, get at() { return [x, y]; }, get out() { return out; }, T };
  })();

  // ── 9. 짚을 곳 찾기: { id, part, n } 식·글의 일부 · { id, cell: [행, 열] } 표 · { id, part: "AB" } 그림의 점·변·삼각형 · part가 없으면 say에 나온 글자, 그것도 없으면 한 줄짜리 식 전체.
  // 어디인지 모르면 null: 엉뚱한 곳을 짚느니 짚지 않는다
  const toStage = ({ bd, k }) => { const b = bd.getBoundingClientRect(), z = k || 1; return (X, Y) => [(X - b.left) / z + (bd.scrollLeft || 0), (Y - b.top) / z + (bd.scrollTop || 0)]; };
  const under = (r, st) => { const f = toStage(st), k = st.k || 1, y = (r.top + r.bottom) / 2, a = f(r.left, y), b = f(r.right, y); return { ...st, kind: 'line', pts: [a, b], h: clamp((r.bottom - r.top) / k, 14, 90) }; };
  function inFigure(svg, part, st, say = '') {
    const g = (svg.classList?.contains('bk-graph') ? root.BoardKit?.locateGraph?.(svg, part, say) : null) || root.FigKit?.locate?.(svg, part);
    if (!g) {     // 점 이름이 아니면 그림 위 글자(길이·각·곡선 이름)에서
      if (typeof part !== 'string') return null; const w = seen(part, !part.includes('$')) || part.replace(/\s/g, ''), all = [...svg.querySelectorAll('.fk-t, text')].map(n => [n, leaves(n).map(l => l.c).join('')]);
      const n = (all.find(([, t]) => t === w) ?? all.find(([, t]) => w.length > 1 && t.includes(w)))?.[0]; return n ? under(n.getBoundingClientRect(), st) : null;
    }
    const m = (g.host || svg).getScreenCTM?.(); if (!m) return null;
    const f = toStage(st), xform = p => f(m.a * p[0] + m.c * p[1] + m.e, m.b * p[0] + m.d * p[1] + m.f);
    if (g.kind === 'areas') return { ...st, kind: 'areas', polys: (g.polys || []).map(poly => poly.map(xform)), h: 26 };
    return { ...st, kind: g.kind, pts: g.pts.map(xform), h: 26, ...(g.walk ? { walk: true, ring: [...xform(g.ring), g.ring[2] * m.a / (st.k || 1), g.ring[3] * m.d / (st.k || 1)] } : {}) };
  }
  // 직접 그린 그림(svg)은 사진처럼 들어 있어서, 그 속의 글자만 같은 자리에 안 보이게 얹어 자리를 잰다
  const sketchWords = stage => [...stage.querySelectorAll('img')].flatMap(im => { const d = new DOMParser().parseFromString(svgSource(im), 'image/svg+xml'); return [...d.querySelectorAll('text')].map(t => ({ t, im, w: flat(t.textContent) })).filter(o => o.w); });
  function inSketch(stage, part, st) {
    const p = String(part ?? ''), all = flat(p) ? sketchWords(stage) : [], hit = w => all.find(o => o.w === w) ?? (w.length > 1 ? all.find(o => o.w.includes(w)) ?? all.find(o => o.w.length > 1 && w.includes(o.w)) : null), o = hit(flat(p)) ?? (all.length ? hit(seen(p, !p.includes('$'))) : null); if (!o) return null;
    const g = doc.createElementNS(NS, 'svg'), t = doc.createElementNS(NS, 'text'); let move = '';
    g.setAttribute('viewBox', o.t.ownerDocument.documentElement.getAttribute('viewBox') || stage.dataset.vb || '0 0 360 260'); g.setAttribute('style', 'position:absolute;inset:0;width:100%;height:100%;opacity:0;pointer-events:none');
    for (let n = o.t; n?.getAttribute; n = n.parentElement) { move = `${n.getAttribute('transform') ?? ''} ${move}`; for (const a of ['x', 'y', 'font-size', 'text-anchor', 'dominant-baseline']) { const v = n.getAttribute(a) ?? n.style?.getPropertyValue?.(a); if (v && !t.hasAttribute(a) && (n === o.t || !/^[xy]$/.test(a))) t.setAttribute(a, v); } }
    const s = o.t.querySelector('tspan'); for (const a of ['x', 'y']) if (!t.hasAttribute(a) && s?.getAttribute(a)) t.setAttribute(a, s.getAttribute(a));
    if (move.trim()) t.setAttribute('transform', move.trim()); t.textContent = o.t.textContent.trim(); g.append(t); stage.append(g);
    const r = t.getBoundingClientRect(); g.remove(); return r.width ? under(r, st) : null;
  }
  function inGraph3D(wrap, part, st) {
    const g = root.BoardKit?.locate3D?.(wrap, part);
    if (!g?.pts?.length) return null;
    const f = toStage(st);
    return { ...st, kind: g.kind, pts: g.pts.map(p => f(p[0], p[1])), h: 26 };
  }
  const THIS = /^(?:여기|이|저|그|위|앞|아까|방금)|그림|그래프|도형|모양|식|표|문제|입체|곡면/;      // 카드를 통째로 가리키는 말
  function liveStage(el, fallback) {
    let st = fallback;
    if (fallback?.bd?.matches?.('#board, .ps-sheet')) {
      const cur = root.BoardPages?.stage?.(el);
      if (cur && cur.bd?.contains?.(el)) st = cur;
    }
    const bd = st?.bd;
    if (!bd) return st;
    const w = bd.offsetWidth, rw = w ? bd.getBoundingClientRect().width : 0;
    const k = w && rw > 0 ? rw / w : (st.k || 1);
    return { ...st, bd, k };
  }
  function resolveTarget(el, p, st) {
    const say = typeof p.say === 'string' ? p.say.trim() : '', angle = /(?:^|[\s직인$])각(?![가-힣]*형)|∠|\\angle/.test(say) && /^[A-Z]{3}$/.test(p.part);
    // "각 B"라며 ABC를 적어 오면 삼각형 전체가 아니라 그 꼭짓점
    const part = angle ? p.part[1] : p.part ?? p.match, svg = el.matches?.('svg') ? el : el.querySelector('svg.fk-fig, svg.bk-graph'), g3d = el.querySelector?.('.bk-3d-wrap'), sketch = el.querySelector?.('.svg-stage');
    if (Array.isArray(p.cell) && el.querySelector('table')) {
      const [r, c] = p.cell.map(Number), rows = [...el.querySelectorAll('tr')], cells = r > 0 && c > 0 ? [rows[r - 1]?.children[c - 1]] : r > 0 ? [...(rows[r - 1]?.children ?? [])] : c > 0 ? rows.map(o => o.children[c - 1]) : [];
      const bs = cells.filter(Boolean).map(n => n.getBoundingClientRect()); if (!bs.length) return null;
      const f = toStage(st), L = Math.min(...bs.map(b => b.left)), R = Math.max(...bs.map(b => b.right)), Y0 = Math.min(...bs.map(b => b.top)), Y1 = Math.max(...bs.map(b => b.bottom));
      if (bs.length > 1 && !(r > 0)) { const X = (L + R) / 2; return { ...st, kind: 'path', pts: [f(X, Y0 + 8), f(X, Y1 - 8)], h: 26 }; }
      return under({ left: L + 6, right: R - 6, top: Y0 + 3, bottom: Y1 - 3 }, st);
    }
    for (const w of [part, say]) {
      if (w == null || w === '' || /^[\p{Extended_Pictographic}\uFE0F★\s]+$/u.test(w)) continue;
      if (el.classList?.contains('sk-item') && root.StageKit?.findSpot) {
        const sr = root.StageKit.findSpot(el, w);
        if (sr) return under(sr, st);
      }
      const t = svg ? inFigure(svg, w, st, say) : g3d ? inGraph3D(g3d, w, st) : sketch ? inSketch(sketch, w, st) : null; if (t) return t;
      const L = !svg && !g3d && !sketch && typeof w === 'string' ? findPart(el, w, +p.n || 0, w !== part) : null, b = L && lineBox(L); if (b) return under(b, st);
    }
    // 카드 전체: 가운데 작은 점 하나로 뭉개지 않고 대상 전체 영역을 깔끔하게 감싸 밝힌다
    const all = svg || g3d || sketch ? [] : leaves(el), pic = !all.length, whole = !say || THIS.test(say) || (NOW !== 'ko' && LK.THIS.test(say));
    if (!whole && (pic || rowsOf(all).length > 1)) return null;
    if (!pic) {
      const rows = rowsOf(all);
      if (rows.length === 1) { const b = lineBox(all); if (b) return under(b, st); }
      if (rows.length > 1) {
        const f = toStage(st), L = Math.min(...rows.map(r => r.left)), R = Math.max(...rows.map(r => r.right)), T = Math.min(...rows.map(r => r.top)), B = Math.max(...rows.map(r => r.bottom));
        return { ...st, kind: 'area', pts: [f(L - 6, T - 4), f(R + 6, T - 4), f(R + 6, B + 4), f(L - 6, B + 4)], h: 26 };
      }
    }
    const r = inkRect(svg) ?? (g3d?.querySelector('canvas') ?? sketch ?? el).getBoundingClientRect(); if (!r.width) return null;
    const f = toStage(st), pad = 6;
    return { ...st, kind: 'area', pts: [f(r.left - pad, r.top - pad), f(r.right + pad, r.top - pad), f(r.right + pad, r.bottom + pad), f(r.left - pad, r.bottom + pad)], h: 26 };
  }
  function target(el, p, st) {
    const res = resolveTarget(el, p, liveStage(el, st));
    if (!res) return null;
    res.el = el;
    res.retarget = () => (el?.isConnected ? resolveTarget(el, p, liveStage(el, st)) : null);
    return res;
  }
  // 그림이 카드 왼쪽에 작게 있어도 빈 곳이 아니라 그려진 부분의 가운데를 짚도록
  function inkRect(svg) {
    const m = svg?.getScreenCTM?.(), o = svg?.getBoundingClientRect(); let b = null; try { b = svg.getBBox(); } catch { } if (!m || !b?.width || !b.height || !o.width) return null;
    const xs = [b.x, b.x + b.width].map(x => m.a * x + m.e), ys = [b.y, b.y + b.height].map(y => m.d * y + m.f), left = Math.max(o.left, xs[0]), right = Math.min(o.right, xs[1]), top = Math.max(o.top, ys[0]), bottom = Math.min(o.bottom, ys[1]);
    return right > left && bottom > top ? { left, top, width: right - left, height: bottom - top } : null;
  }

  // ── 10. 박자 맞추는 사람: 문장 하나와 그 문장에 딸린 판서·짚기를 묶어 진행한다
  let now = null;      // 지금 문장 { talk, rest, fit }
  let spot = null;     // 마지막으로 짚은 곳 { key, t, at }
  const fit = () => now?.fit ?? 1;
  // 그림·그래프·표처럼 통째로 그리는 것: 평소 natural(ms) 걸리는 것을 남은 말 안에 끝내는 배율. 말이 짧으면 말끝을 조금 넘긴다
  function paceFor(natural) {
    const T = now?.talk, hand = +prefs.pace || 1, room = T && !T.done ? T.left() - T.ms1 * .015 - now.rest * .7 : 0, k = hand * (room > 0 ? clamp(room / Math.max(1, natural * hand), FAST, 1.3) : .85);
    if (now) now.penEnd = lessonNow() + natural * k;
    return k / spd;
  }
  const boardItems = () => [...doc.querySelectorAll('#main > .item:not(.fk-wait), #side > .item:not(.fk-wait)')].sort((a, b) => (+b.style.order || 0) - (+a.style.order || 0));
  const isMine = my => alive(my);

  // 글씨 하나의 계획: 말에 나오는 글자의 자리와 때를 찾아 plan()에 넘긴다. W: strokekit.js writer (N: 다 쓰는 시간, start: 그 글자를 쓰기 시작하는 자리)
  function penPlan(el, W) {
    const B = now, T = B?.talk, hand = +prefs.pace || 1, N = W.N;
    if (B) B.penEnd = lessonNow() + N * hand * .85;
    if (!T || T.done || T.pos() >= .97) return [[0, 0], [N, N * hand * .85]];
    const where = l => W.start(l) ?? 0, L = leaves(el).sort((a, b) => where(a) - where(b)), KT = leafToks(L), S = T.tl.toks;     // 쓰는 차례대로 (행렬은 화면에 세로 칸부터 들어 있다)
    const marks = pair(KT, S).map(([i, j]) => ({ p: where(L[KT[i].a]), at: T.tl.on(S[j]) })).filter((o, i, A) => !i || o.p > A[i - 1].p);
    const m = plan({ N: N * hand, marks: marks.map(o => ({ ...o, p: o.p * hand })), T: T.ms1, now: T.pos() * T.ms1, rest: B.rest });
    B.loose = () => T.done || !marks.some(o => Math.abs((o.at - T.pos()) * T.ms1 - 500) < 800);      // 지금부터 1.3초 안에 말에 맞춰 쓸 글자가 없다
    B.penEnd = lessonNow() + m.at(-1)[1] - T.pos() * T.ms1;
    return m.map(([p, t]) => [p / hand, t]);
  }
  class Band {
    constructor(my) { this.my = my; this.talk = null; this.text = ''; this.started = this.done = this.pen = Promise.resolve(); this.penning = false; this.writingId = null; this.penEnd = 0; this.saidAt = this.penAt = lessonNow(); this.pts = []; this.wrote = []; this.rest = 0; this.fit = 1; this.asks = []; this.soon = []; this.held = []; this.loose = null; now = this; }
    // 앞말이 끝나고, 손도 멈추고, 숨까지 고른 뒤. next: 이어서 할 말, later: 그 말에 딸린 명령들. 거의 다 썼으면 강사처럼 마저 쓰면서 말을 잇는다
    async breathe(next, later) {
      this.soon = later ?? []; for (const h of this.held.splice(0)) await this.draw(h); await this.done; for (const p of this.pts) p.late = true;
      const all = Promise.all([...this.pts.map(p => p.job), this.pen]);
      const targetsWriting = Boolean(this.writingId && (
        [].concat(next?.point ?? []).some(p => p?.id === this.writingId)
        || (later ?? []).some(c => (c.cmd === 'mark' || c.cmd === 'point') && c.id === this.writingId)
      ));
      await (next?.text && !targetsWriting ? Promise.race([all, this.nearly(next, later)]) : all); if (!isMine(this.my) || !this.text) return;
      await wait(Math.max(this.saidAt + breathMs(this.text, this.wrote), this.penning ? 0 : this.penAt + 280) - lessonNow(), this.my);
    }
    async nearly({ text, point }, later = []) {
      const T = makeTalk(text, { speech, beat: beatOf(VoiceKit.now()) }), P = [].concat(point ?? []).filter(p => p?.id), pen = later.find(c => /^(latex|write)$/.test(c.cmd)), at = pen && this.cue(pen, T);
      // 앞의 것을 쓰면서 딴 이야기를 하지 않게, 글씨는 0.9초(그림은 이름표를 쓰는 3초)쯤 남았을 때 말을 잇는다. 다음 말이 첫머리부터 짚거나 쓰면 손이 빌 때까지 (2026-12-25)
      // 손만 움직이는 조용한 시간은 3.5초(그림은 5초)까지만: 그 뒤에는 다음 말의 앞쪽 절반 안에 다 쓸 수 있으면 잇는다
      const first = Math.min(...P.map(p => spoken(T.text, p)).map(a => (a ? T.tl.at(a.i) * T.ms1 : 0)), at != null && pen ? at * T.ms1 : 1e9), room = Math.min(T.ms1 * .5, this.drawing ? 3000 : 900, first + 500), long = this.drawing ? 5000 : 3500;
      while (isMine(this.my) && !(this.penning && this.penEnd - lessonNow() <= (lessonNow() - this.saidAt > long ? T.ms1 * .5 : room))) await wait(120, this.my);
    }
    say(c, opts) {
      const text = c.text ?? '', sp = startSpeech(text, this.my, opts);
      now = this; talk = this.talk = sp.talk; this.text = String(text).trim(); this.pts = []; this.wrote = []; this.rest = 0; this.fit = 1; this.free = this.drawing = false; this.due = null;
      this.started = sp.started; this.done = sp.finished.then(() => { this.saidAt = lessonNow(); });
      const list = this.list = [].concat(c.point ?? []).filter(p => p && typeof p === 'object').slice(0, 6);
      sp.started.then(() => { if (!isMine(this.my) || !this.talk) return; Hand.enter(); let from = 0; const said = list.filter(p => spoken(this.talk.text, p)); for (const p of said.length ? said : list.slice(0, 1)) from = this.aim(p, from); if (!list.length && !this.soon.some(c => /^(graph|graph_add|graph3d|graph3d_add|view3d|figure|table|mark|passage|diagram|cloze|codeboard|excelboard|ledger|langboard|econ|piano)$/.test(c.cmd))) this.glance(); const pen = this.soon.find(c => /^(latex|write)$/.test(c.cmd)); if (pen) this.give(pen); });      // 말에 없는 어구는 언제 짚을지 알 수 없다: 그런 것만 있으면 하나를 첫머리에
    }
    // 짚기 하나를 그 말이 나올 때로 잡아 둔다. 돌려주는 값: 다음 어구를 찾기 시작할 자리
    aim(p, from = 0, auto = false) {
      const T = this.talk, at = spoken(T.text, p, from);
      const last = this.pts.at(-1), f = at ? T.tl.at(at.i) : last ? Math.min(.9, last.f + .18) : T.pos();
      const o = { ...p, f, auto, late: false }; o.job = this.go(o); this.pts.push(o); return at ? at.j : from;
    }
    async go(o) {
      const T = this.talk, my = this.my, lead = 330;            // 손이 먼저 움직이기 시작해 그 말과 같이 닿는다
      await until(T, () => o.f - lead / T.ms1, my);
      while (isMine(my) && !o.off && !o.el && !BoardPages.item(o.id) && !T.done && (T.pos() - o.f) * T.ms1 < 2500) await wait(90, my);     // 이 말과 함께 올라오는 문제·그림이면 올라올 때까지
      if (!isMine(my) || o.off || (o.auto && (this.free || this.drawing))) return;
      const job = async quiet => {      // quiet: 글씨를 쓰다가 잠깐 짚는 것. 화면을 넘기거나 굴려야 하면 하지 않는다
        const more = this.pts.some(p => p.f > o.f), said = o.said ?? o.f;
        if (!isMine(my) || (T.pos() - said) * T.ms1 > (o.auto ? 700 : more || T.pos() > .7 ? 1500 : 2500) || (o.auto && (this.free || this.drawing))) return;     // 이미 한참 지나간 말은 짚지 않는다
        const c = { cmd: 'point', id: o.id };
        if (quiet && !doc.getElementById('board').contains(BoardPages.item(o.id))) return;
        if (!o.auto && !quiet && !(await BoardPages.ready(c))) return;
        const el = o.el ?? BoardPages.item(o.id); if (!el || !isMine(my)) return;
        if (!o.auto) root.ProbKit?.show(el);
        const { bd, k } = BoardPages.stage(el), t = target(el, o, { bd, k }); if (!t) return;
        // 방금 짚은 곳에 손이 그대로 있으면 다시 두드리지 않고 머문다
        const key = JSON.stringify([o.id, o.cell ?? o.part ?? o.say, o.with]); if (spot?.key === key && lessonNow() - spot.t < 7000 && !Hand.out && Math.hypot(Hand.at[0] - spot.at[0], Hand.at[1] - spot.at[1]) < 3) return Hand.rest(2600);
        if (!o.auto && lookAt(t, el, quiet) && quiet) return;
        // room: 다음 짚기나 글씨, 문장 끝까지 남은 시간. with: 두 곳을 견줄 때 그동안 둘 사이를 오간다
        const next = this.pts.find(p => p.f > o.f), room = () => Math.min(quiet ? 1200 : 1e9, (Math.min(next?.f ?? 1, this.due == null ? 1 : Math.max(this.due, o.f)) - T.pos()) * T.ms1), w = o.with && typeof o.with === 'object' ? o.with : null, el2 = w && (w.id == null || w.id === o.id ? el : BoardPages.item(w.id)), t2 = el2 && target(el2, w, BoardPages.stage(el2));
        t.room = t2 ? undefined : room(); await Hand.touch(t, my); spot = { key, t: lessonNow(), at: Hand.at };
        for (let i = 0; t2 && i < 4 && isMine(my) && (i ? !this.want && room() > 700 : room() > -400); i++) { await wait(180, my); if (isMine(my)) await Hand.touch(i % 2 ? t : t2, my); }
        Hand.rest(/[?？]\s*$/.test(T.text) ? 9000 : 2600);         // 물어본 뒤에는 그 자리에 손을 둔 채 기다린다
      };
      if (this.penning && this.loose) return new Promise(ok => this.asks.push(quiet => job(quiet).catch(e => console.warn('손동작 실패', e)).then(ok)));
      await this.lock(() => job());
    }
    // 글씨를 쓰는 도중(index.html handwrite가 매 순간 부른다): 기다리는 짚기가 있고 말에 맞춰 쓸 글자가 당장 없으면, 손을 떼어 짚고 쓰던 자리로 돌아온다
    async aside(bd, x, y, s) {
      if (!this.asks.length || !this.loose?.()) return false;
      await this.asks.shift()(true); if (!isMine(this.my)) return true;
      Hand.unwash(); await Hand.hop(bd, x, y, s, this.my); return true;
    }
    // 분필은 하나: 쓰는 동안 짚지 않고, 짚는 동안 쓰지 않는다
    lock(fn) { const p = (this.busy ?? Promise.resolve()).then(fn).catch(e => console.warn('손동작 실패', e)); this.busy = p; return p; }
    // AI가 짚을 곳을 안 적은 말에서만: 말에 나온 식이 칠판에 그대로 있으면 그걸 짚는다 (화면을 움직이지는 않는다). -1 같은 숫자 하나는 다른 뜻으로 쓰인 것이 많아 짚지 않는다
    glance() {
      const T = this.talk, view = root.BookBoard?.on ? root.BookBoard.view() : BoardPages.root()?.getBoundingClientRect(); if (!view || BoardPages.open()) return;
      const items = boardItems().slice(0, 7); let n = 0, lastF = -1;
      for (const m of T.text.matchAll(MATH)) {
        if (n >= 2) break; const tex = m[0].replace(/^\$+|\$+$/g, ''), f = T.tl.at(m.index); if (toks(tex).length < 2 || /^[-+\d.\s]+$/.test(tex) || /^[a-zA-Z](?:'|\\prime|\^\{?\\prime\}?)*\([a-z]\)$/.test(tex.replace(/\s/g, '')) || (f - lastF) * T.ms1 < 1300) continue;
        const name = /^\\?(?:overline\{)?([A-Z]{2,4})\}?$/.exec(tex)?.[1];
        for (const el of items) {
          const svg = name && el.querySelector('svg.fk-fig'), ok = svg ? root.FigKit?.locate?.(svg, name) : !el.querySelector('svg.fk-fig, svg.bk-graph, .svg-stage') && findPart(el, tex, 0, true); if (!ok) continue;
          const r = el.getBoundingClientRect(); if (r.bottom < view.top + 10 || r.top > view.bottom - 10) break;
          const o = { id: el.id.replace(/^b-/, ''), el, part: svg ? name : tex, f, auto: true }; o.job = this.go(o); this.pts.push(o); n++; lastF = f; break;
        }
      }
      if (n) return;
      // 식이 없으면 그림·그래프·3D 입체에 적힌 말(x축, z축, 단면, 밑면, 극대, 꼭짓점)을 짚는다. 이 문장이 그림을 새로 그리면 그만둔다
      const el = items.find(e => { const r = e.getBoundingClientRect(); return e.querySelector('svg.fk-fig, svg.bk-graph, .bk-3d-wrap, .svg-stage') && r.bottom > view.top + 40 && r.top < view.bottom - 40; }); if (!el) return;
      const g3 = el.querySelector('.bk-3d-wrap');
      if (g3) {
        const cleanT = T.text.replace(/\$/g, ' '), hits3 = [];
        const ax3 = /([xyz])\s*축/.exec(cleanT); if (ax3) hits3.push([ax3.index, `${ax3[1]}축`]);
        for (const lbl of g3._ctrl3d?.labels?.() || []) {
          for (const w of LK.labels(lbl)) { const i = cleanT.indexOf(w); if (i >= 0) hits3.push([i, lbl]); }
          if (/^[A-Z]$/.test(lbl.trim())) { const rm = new RegExp(`(?:영역|밑면|바닥|점|면)\\s*${lbl.trim()}(?![A-Za-z])`).exec(cleanT); if (rm) hits3.push([rm.index, lbl.trim()]); }
        }
        const kw = /(단면|슬라이스|밑면|바닥면|곡면|표면)/.exec(cleanT);
        if (kw && root.BoardKit?.locate3D?.(g3, kw[1])) hits3.push([kw.index, kw[1]]);
        const [i3, part3] = hits3.sort((a, b) => a[0] - b[0])[0] ?? [];
        if (part3) { const o = { id: el.id.replace(/^b-/, ''), el, part: part3, f: T.tl.at(i3), auto: true }; o.job = this.go(o); this.pts.push(o); }
        return;
      }
      const gSvg = el.querySelector('svg.bk-graph');
      const ax = gSvg && LK.axis(T.text), hits = ax ? [ax] : [];
      // 2D 그래프에 직사각형·색칠 영역이 있을 때 "삐져나온", "오차", "틈", "바깥 막대", "안쪽 막대", "색칠 영역"을 말하면 해당 영역 전체를 자동 지목
      if (gSvg && gSvg._regions) {
        const regWords = ['삐져나온', '튀어나온', '오차', '차이', '틈', '빈틈', '바깥 막대', '안쪽 막대', '직사각형', '막대', '색칠 영역', '색칠된', '곡선 아래'];
        for (const rw of regWords) {
          const idx = T.text.indexOf(rw);
          if (idx >= 0 && root.BoardKit?.locateGraph?.(gSvg, rw, T.text)) { hits.push([idx, rw]); break; }
        }
      }
      const stage = el.querySelector('.svg-stage'); for (const t of stage ? sketchWords(stage).map(o => o.t) : el.querySelectorAll('.fk-t, text')) for (const w of LK.labels(t.textContent)) { const i = T.text.indexOf(w); if (i >= 0) hits.push([i, w]); }
      const [i, part] = hits.sort((a, b) => a[0] - b[0])[0] ?? []; if (!part) return;
      const o = { id: el.id.replace(/^b-/, ''), el, part, f: T.tl.at(i), auto: true }; o.job = this.go(o); this.pts.push(o);
    }
    // 판서 명령 하나. later: 같은 문장에 딸려 이미 도착한 나머지 명령들, put: 새로 그리는 대신 할 일 (앞 답 다시 재생)
    async draw(c, later = [], put = null) {
      // 말 첫머리부터 읽는 식이면 목소리가 나오기 전에 손부터 그 자리로 간다 (index.html handwrite): 손이 옮겨 가는 0.4초만큼 늘 늦던 것
      const at = /^(latex|write)$/.test(c.cmd) && !this.list?.length && this.talk && !this.talk.on ? this.cue(c) : null;
      if (at == null || at * this.talk.ms1 > 450) await this.started; if (!isMine(this.my)) return;
      if (c.cmd === 'roadmap' || c.cmd === 'result') { this.pen = this.pen.then(() => isMine(this.my) && Promise.resolve(draw(c)).then(() => { if (c.cmd === 'roadmap') Hand.rest(500); })).catch(e => console.warn('draw failed', c, e)); return; }
      await this.pen; if (!isMine(this.my)) return;                  // 손은 하나: 앞에 쓰던 것을 다 쓰고
      const T = this.talk;
      if (c.cmd === 'point') { if (T && !T.done) this.aim(c, 0); else await this.lock(async () => { if (!(await BoardPages.ready(c))) return; const el = BoardPages.item(c.id), st = el && BoardPages.stage(el), t = el && target(el, c, st); if (t) { lookAt(t, el); await Hand.touch(t, this.my); await wait(500, this.my); Hand.rest(); } }); return; }
      if (c.cmd === 'clear') { Hand.drop(); return draw(c); }
      if (/^(graph|graph_add|graph3d|graph3d_add|view3d|figure|table|passage|diagram|cloze|codeboard|excelboard|ledger|langboard|econ|piano)$/.test(c.cmd)) this.drawing = true;       // 표·그림·전용판을 새로 그리는 동안에는 손이 딴 데로 가지 않는다
      if (c.cmd === 'mark') {                                        // 그림에 직접 긋는 문장이면 저절로 짚기는 하지 않고, 곧 그을 곳은 따로 짚지 않는다
        const on = new Set([].concat(c.do ?? []).flatMap(m => Object.values(m ?? {})).filter(v => typeof v === 'string').map(flat));
        this.free = true; for (const p of this.pts) if (p.id === c.id && p.part != null && on.has(flat(p.part))) p.off = true;
        c = this.hold(c, later); if (!c) return;
      }
      const W = c.cmd === 'mark' ? this.whens(c).filter(x => x != null) : [], f = W.length ? Math.min(...W) : this.cue(c), pen = /^(latex|write)$/.test(c.cmd), s = pen ? this.give(c, f) : W.length ? f : (f ?? 0) + .3;      // 짚어서 까닭을 보인 다음에 쓴다
      this.want = true; await Promise.all(this.pts.filter(p => !p.off && (p.id !== c.id || BoardPages.item(p.id)) && p.f <= s).map(p => p.job)); this.want = false; if (!isMine(this.my)) return;
      this.rest = [...later, ...this.held].reduce((a, x) => a + rough(x), 0) * (+prefs.pace || 1);
      this.pen = this.lock(async () => {                             // 다 쓸 때까지 기다리지 않는다. 다음 말을 언제 시작할지는 breathe가 정한다
        if (!isMine(this.my)) return; now = this;
        const need = rough(c) * (+prefs.pace || 1), own = /^(latex|write|mark)$/.test(c.cmd);   // 글씨와 그림 위 표시는 스스로 때를 맞춘다
        if (T && !T.done && !own) {
          const V = T.ms1, s0 = Math.max(f ?? 0, clamp(1 - (need * 1.5 + this.rest * .7) / V, .05, .22));
          await until(T, s0, this.my); if (!isMine(this.my)) return;
          this.fit = clamp((V * .985 - T.pos() * V - this.rest * .7) / Math.max(1, need), FAST, 1.3);
        } else this.fit = T?.done && !own ? .85 : 1;
        Hand.unwash(); this.penning = true; this.writingId = pen && c.id ? c.id : null; if (pen) this.loose = () => false; this.penEnd = lessonNow() + need * this.fit;
        try { await (put ? put() : draw(c)); } catch (e) { console.warn('draw failed', c, e); } finally { this.fit = 1; this.penning = false; this.writingId = null; this.loose = this.due = null; }
        for (const ask of this.asks.splice(0)) await ask();            // 쓰는 동안 틈이 없어 못 짚은 것 (너무 지난 말이면 짚지 않는다)
        this.penAt = lessonNow(); this.wrote.push(c); Hand.rest();
      });
      if (pen) for (const h of this.held.splice(0)) await this.draw(h, later);
    }
    // 표시마다 그을 때(0~1). 말에 없으면 null
    whens(c) {
      const T = this.talk, L = [].concat(c.do ?? []); if (!T || T.done || !root.FigKit) return L.map(() => null);
      const K = root.FigKit.cues(L.map(m => ({ key: root.FigKit.keyOf(m) })), T.text, T); return L.map((m, i) => { const q = root.ProbKit?.norm(m); return (q && markAt(T, q)?.f) ?? (K.sure[i] ? K[i] : null); });
    }
    // 다음에 쓸 식보다 나중에 말하는 표시는 그 식을 다 쓴 뒤로 미룬다: 메모 하나를 기다리느라 식이 몇 초씩 늦지 않게 (2026-12-25). 말에 없는 표시도 식을 늦출 것 같으면 뒤로.
    // 돌려주는 값: 지금 그을 것만 남긴 명령. 그림 위 표시는 앞의 점·선을 이어 쓰니 하나를 미루면 그 뒤도 함께 미룬다
    hold(c, later) {
      const end = later.findIndex(x => x.cmd === 'clear'), n = (end < 0 ? later : later.slice(0, end)).find(x => /^(latex|write)$/.test(x.cmd)), T = this.talk, f = n && T && !T.done ? this.cue(n) : null, L = [].concat(c.do ?? []);
      if (f == null || !L.length) return c;
      const el = BoardPages.item(c.id), fig = !el || !!el.querySelector('svg.fk-fig, svg.bk-graph'), W = this.whens(c); let ms = 0, off = false;
      const wait = L.filter((_, i) => (off = (fig && off) || W[i] > f || (ms += 600) > (f - T.pos()) * T.ms1 + (W[i] == null ? 0 : 500)));
      this.due = f; if (!wait.length) return c;
      this.held.push({ ...c, do: wait }); return wait.length < L.length ? { ...c, do: L.filter(m => !wait.includes(m)) } : null;
    }
    // 손은 하나라 겹치면 읽는 말에 맞춰 쓰는 글씨가 먼저다 (짚느라 글씨가 3~5초 늦던 것, 2026-12-25): 글씨를 시작할 무렵(s)의 짚기는 그 바로 앞으로 당기고,
    // 한참 뒤의 짚기는 쓰다가 틈이 날 때(aside) 한다. 지금 쓰는 것 자체는 짚지 않고, 저절로 짚는 것은 글씨를 늦추지 않는다. 돌려주는 값: 글씨를 시작할 때
    give(c, f = this.cue(c)) {
      const s = this.due = f ?? .15, V = this.talk?.ms1 ?? 1;
      // 식을 첫머리부터 읽어서 먼저 짚을 틈이 없으면 식이 먼저다 (짚기는 쓰다가 틈이 날 때)
      for (const p of this.pts) { const d = (p.f - s) * V, two = p.with ? 2400 : 900; if (p.id === c.id || (p.auto && d > -700)) p.off = true; else if (p.said == null && d < 700 && d > -two) { p.said = p.f; p.f = f != null && s * V < 500 ? s + 1 / V : Math.max(0, s - two / V); } }
      return s;
    }
    // 이 명령을 시작할 때(0~1). 글씨는 처음 읽는 글자에 맞춰, 읽지 않는 앞부분을 쓸 만큼 먼저. 글씨인데 말에 없으면 null
    cue(c, T = this.talk) {
      if (!T || T.done) return 0;
      const at = c.say ? phraseAt(T.text, c.say) : null; if (at) return T.tl.at(at.i);
      if (/^(circle|highlight|strike)$/.test(c.cmd)) { const m = c.match && phraseAt(T.text, c.match); return m ? T.tl.at(m.i) : .12; }
      const src = c.cmd === 'latex' ? `$${c.tex}$` : c.cmd === 'write' ? String(c.html ?? '').replace(/<[^>]+>/g, ' ').trim() : null; if (src == null) return 0;
      const KT = (NOW === 'ko' && link(src, speech(src), speech)?.heard) || toks(src), [a] = pair(KT, T.tl.toks); if (!a) return null;      // 읽는 차례로 (분수는 분모부터)
      return Math.max(0, T.tl.on(T.tl.toks[a[1]]) - rough(c) * a[0] / KT.length / T.ms1);
    }
    async end() { await this.breathe(); Hand.bye(); Hand.unwash(); if (prefs.teachMode !== 'tutor') root.BotKit?.mood?.('cheer', 3000); }
  }
  // 형광펜·줄 긋기: 분필이 el의 왼쪽 끝으로 가서 오른쪽 끝까지 긋는다. ms: 지금 배속으로 잰 시간, start: 긋기 시작할 때 부를 것
  async function sweep(el, ms, start) {
    const my = gen, st = BoardPages.stage(el), r = el.getBoundingClientRect(), f = toStage(st), y = r.top + Math.min(r.height * .62, 60), [ax, ay] = f(r.left + 2, y), [bx] = f(r.right - 4, y);
    if (r.width) await Hand.hop(st.bd, ax, ay, 1, my);
    start(ms); if (!r.width || !alive(my)) return;
    const g = Hand.hold(st.bd); Hand.set(bx, ay, 1);
    await g.animate([{ transform: Hand.T(ax, ay, 1) }, { transform: Hand.T(bx, ay, 1) }], { duration: ms, easing: 'ease-out' }).finished.catch(() => {});
  }
  // 짚는 곳이 화면 밖이면 보이게 굴린다
  function lookAt(t, el, dry = false) {      // dry: 굴리지 않고, 굴려야 보이는지만
    if (el?.classList.contains('stick')) return;       // 위에 붙어 있는 문제는 늘 보인다
    const p0 = t.pts?.[0] ?? t.polys?.[0]?.[0]; if (!p0) return;
    const book = t.bd.id === 'board' && root.BookBoard?.on, sc = t.bd.id === 'board' && !book ? t.bd : t.bd.closest?.('#pastBoard, .wb-viewport'); if (!sc) return;
    const k = t.k || 1, b = t.bd.getBoundingClientRect(), v = sc.getBoundingClientRect(), y = b.top + (p0[1] - (t.bd.scrollTop || 0)) * k, pad = (parseFloat(getComputedStyle(sc).scrollPaddingTop) || 0) * k;
    const z = sc.closest('#boardFit') ? root.BigBoard?.scale() ?? 1 : 1;      // 확대된 칠판은 굴리는 거리도 칠판 좌표로
    if (dry) return y < v.top + pad || y > v.bottom - 20;
    if (book) { const x = b.left + p0[0] * k, dx = x < v.left + 30 ? x - v.left - 90 : x > v.right - 70 ? x - v.right + 170 : 0; if (dx) sc.scrollBy?.({ left: dx, behavior: 'smooth' }); }      // 폰에서 키워 본 쪽은 옆으로도
    const botGuard = book ? 104 : 70, botPush = book ? 168 : 140;
    if (y < v.top + pad + 50) sc.scrollBy?.({ top: (y - v.top - pad - 120) / z, behavior: 'smooth' }); else if (y > v.bottom - botGuard) sc.scrollBy?.({ top: (y - v.bottom + botPush) / z, behavior: 'smooth' });
  }

  // ── 11. 기기 목소리의 평소 빠르기: 문장을 끝까지 읽을 때마다 재서 기억한다 (목소리마다 다르다)
  // 길이 = 글자·a + 쉼표·b + 문장 끝(앞뒤의 조용함)·c 로 보고 a, b, c를 따로 배운다. 하나로 뭉뚱그리면 짧은 말과 긴 말의 시각이 1초 넘게 틀렸다 (2026-12-25)
  let beats = {}; try { beats = JSON.parse(root.localStorage.voiceBeat || '{}') || {}; } catch {}
  const beatKey = v => `${v || 'default'}${NOW === 'ko' ? '' : '·' + NOW}`;
  function beatOf(v, r = spd) { const S = beats[`${beatKey(v)}@${r}`] ?? beats[beatKey(v)], [a, b, c] = fitBeat(S); return { per: a, comma: b / a, stop: c / a + .6 }; }     // 1배속으로 바꿔 잰 박자. .6: 다음 문장을 시작시키는 틈
  function learn(v, { units, commas, stops }, ms, r) {
    ms *= r; const x = ms / (units + commas * 2 + stops * 3); if (units < 3 || x < 60 || x > 420) return;     // 너무 짧거나 길면 목소리가 없었거나 끊긴 것
    for (const k of [beatKey(v), `${beatKey(v)}@${r}`]) beats[k] = addBeat(beats[k], [units, commas, stops], ms);
    try { root.localStorage.voiceBeat = JSON.stringify(beats); } catch {}
  }

  return { ...pure, speed: () => spd, setSpeed, onSpeed: f => subs.add(f), wait, until, lessonNow, makeTalk, strokeMs, split, talkFor: t => makeTalk(t, { speech, beat: beatOf(VoiceKit.now()) }), beatOf, learn, leaves, byRow, findPart, rowsOf, seen, cueMarks, target, lookAt, penPlan, fit, paceFor, sweep, Hand, Band, inFigure, under, toStage, get now() { return now; }, 
    // 멈춤: 기다리던 것을 모두 깨우고 분필을 치운다
    idle() { now = null; for (const w of [...waits]) if (w.my !== undefined && w.my !== gen) w.done(); Hand.drop(); }  };
});
