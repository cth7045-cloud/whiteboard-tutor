// 칠판 도구 모음: 정확한 함수 그래프(graph · graph_add), 증감표·표(table), 긴 수식 맞추기(fitBoard).
// AI는 좌표를 눈대중으로 그리지 않고 "식"만 주고, 점은 여기서 직접 계산해 매끈하게 그린다.
// 그림은 <svg>를 직접 만들어 칠판에 넣으므로 수업 저장(innerHTML)·다시 열기에 그대로 남는다.
(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';

  // ── 1. 수식 읽기: "x^3-3x^2+2", "2sin(x)", "\frac{1}{x}", "e^{-x^2}" → 계산 함수 ─────────────
  const FUNCS = {
    sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan,
    arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan,
    sec: v => 1 / Math.cos(v), csc: v => 1 / Math.sin(v), cot: v => 1 / Math.tan(v),
    sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
    exp: Math.exp, ln: Math.log, log: Math.log10, sqrt: Math.sqrt, abs: Math.abs,
    floor: Math.floor, ceil: Math.ceil, sgn: Math.sign, sign: Math.sign,
  };
  const CONSTS = { pi: Math.PI, e: Math.E };
  const NAMES = [...Object.keys(FUNCS), ...Object.keys(CONSTS)].sort((a, b) => b.length - a.length);

  // 그래프 이름표·설명은 손글씨 글자로 쓰므로 "y=x^2", "$x^{3}$"처럼 날것으로 보이지 않게 위첨자·기호로 바꾼다
  const SUP = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '-': '⁻', '+': '⁺', 'n': 'ⁿ', 'x': 'ˣ' };
  const toSup = t => [...t].every(ch => SUP[ch]) ? [...t].map(ch => SUP[ch]).join('') : null;
  function prettyLabel(s) {
    let t = String(s ?? '').replace(/\$/g, '');
    t = t.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '$1/$2').replace(/\\sqrt\{([^{}]+)\}/g, '√($1)')
      .replace(/\\(cdot|times)\b/g, m => (m === '\\times' ? '×' : '·')).replace(/\\pi\b/g, 'π').replace(/\\infty\b/g, '∞')
      .replace(/\\(le|leq)\b/g, '≤').replace(/\\(ge|geq)\b/g, '≥').replace(/\\ne\b/g, '≠').replace(/\\Delta\b\s*/g, 'Δ')
      .replace(/\\(sin|cos|tan|ln|log|exp)\b/g, '$1').replace(/\\left|\\right/g, '');
    t = t.replace(/\*\*/g, '^').replace(/\^\{([^{}]+)\}|\^(\d+|n|x)/g, (m, a1, a2) => toSup(a1 ?? a2) ?? m);
    t = t.replace(/(\d)\s*\*\s*(?=[a-z(])/gi, '$1').replace(/\s*\*\s*/g, '·');
    const SUB = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', n: 'ₙ', i: 'ᵢ', k: 'ₖ', '+': '₊', '-': '₋' };
    t = t.replace(/_\{([0-9nik+\-]+)\}|_([0-9]+|[nik])/g, (m, a, b) => [...(a ?? b)].map(ch => SUB[ch] ?? ch).join(''));
    return /\\[a-zA-Z{}]|[{}]|[\^_]./.test(t) && window.MendKit ? window.MendKit.readable(t) : t;   // 그래도 남은 LaTeX가 코드로 보이지 않게
  }

  function latexToPlain(s) {
    let t = String(s ?? '');
    t = t.replace(/^\s*(?:y|f\s*\(\s*x\s*\)|g\s*\(\s*x\s*\)|h\s*\(\s*x\s*\))\s*=\s*/i, '');   // "y = …" 앞부분 떼기
    t = t.replace(/\\left|\\right|\\displaystyle|\\,|\\;|\\!|\\quad/g, ' ');
    for (let i = 0; i < 6 && /\\[dt]?frac/.test(t); i++)
      t = t.replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '(($1)/($2))');
    t = t.replace(/\\sqrt\s*\[([^\]]+)\]\s*\{([^{}]*)\}/g, '(($2)^(1/($1)))');
    t = t.replace(/\\sqrt\s*\{([^{}]*)\}/g, 'sqrt($1)');
    t = t.replace(/\\(cdot|times)/g, '*').replace(/\\div/g, '/').replace(/\\pi/g, 'pi');
    t = t.replace(/\\(arcsin|arccos|arctan|sinh|cosh|tanh|sin|cos|tan|sec|csc|cot|ln|log|exp)/g, '$1');
    t = t.replace(/\\mathrm\{e\}/g, 'e').replace(/\\operatorname\{([a-z]+)\}/g, '$1');
    t = t.replace(/[{]/g, '(').replace(/[}]/g, ')');
    t = t.replace(/\*\*/g, '^').replace(/[−–]/g, '-').replace(/[×·]/g, '*').replace(/÷/g, '/').replace(/π/g, 'pi');
    t = t.replace(/√\s*\(/g, 'sqrt(').replace(/√\s*([a-z0-9.]+)/gi, 'sqrt($1)');
    t = t.replace(/²/g, '^2').replace(/³/g, '^3');
    return t;
  }

  function tokenize(src, params = []) {
    const s = latexToPlain(src), out = [], pset = new Set((params || []).map(p => String(p).toLowerCase()));
    const pnames = [...pset].sort((a, b) => b.length - a.length);
    let i = 0;
    while (i < s.length) {
      const ch = s[i];
      if (/\s/.test(ch)) { i++; continue; }
      if (/[0-9.]/.test(ch)) {
        const m = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(s.slice(i));
        if (!m) throw new Error('숫자를 읽지 못함');
        out.push({ t: 'num', v: parseFloat(m[0]) }); i += m[0].length; continue;
      }
      if (/[a-z]/i.test(ch)) {
        const rest = s.slice(i).toLowerCase();
        const name = NAMES.find(n => rest.startsWith(n) && !(n === 'e' && /^exp/.test(rest)) && !(n.length === 1 && pset.has(n)));
        if (name) { out.push({ t: FUNCS[name] ? 'fn' : 'num', v: FUNCS[name] ? name : CONSTS[name] }); i += name.length; continue; }
        const pn = pnames.find(p => rest.startsWith(p));
        if (pn) { out.push({ t: 'var', v: pn }); i += pn.length; continue; }
        if (rest[0] === 'x' || rest[0] === 't') { out.push({ t: 'x' }); i++; continue; }
        throw new Error(`모르는 글자: ${ch}`);
      }
      if ('+-*/^(),|'.includes(ch)) { out.push({ t: ch }); i++; continue; }
      if (ch === '[') { out.push({ t: '(' }); i++; continue; }
      if (ch === ']') { out.push({ t: ')' }); i++; continue; }
      throw new Error(`모르는 기호: ${ch}`);
    }
    return out;
  }

  function parseExpr(src, params = []) {
    const tk = tokenize(src, params);
    let p = 0;
    const peek = () => tk[p], eat = t => (tk[p]?.t === t ? tk[p++] : null);
    const startsAtom = k => k && (k.t === 'num' || k.t === 'x' || k.t === 'var' || k.t === 'fn' || k.t === '(');
    function expr() {
      let a = term();
      for (;;) {
        if (eat('+')) { const l = a, r = term(); a = (x, env) => l(x, env) + r(x, env); }
        else if (eat('-')) { const l = a, r = term(); a = (x, env) => l(x, env) - r(x, env); }
        else return a;
      }
    }
    function term() {
      let a = unary();
      for (;;) {
        if (eat('*')) { const l = a, r = unary(); a = (x, env) => l(x, env) * r(x, env); }
        else if (eat('/')) { const l = a, r = unary(); a = (x, env) => l(x, env) / r(x, env); }
        else if (startsAtom(peek())) { const l = a, r = power(); a = (x, env) => l(x, env) * r(x, env); }   // 2x, 3(x+1), x sin x, ax
        else return a;
      }
    }
    function unary() {
      if (eat('-')) { const a = unary(); return (x, env) => -a(x, env); }
      if (eat('+')) return unary();
      return power();
    }
    function power() {
      const b = atom();
      if (eat('^')) {
        const e = unary();
        return (x, env) => {
          const bv = b(x, env), ev = e(x, env);
          // 음수의 1/3제곱 같은 홀수 거듭제곱근은 실수로 계산 (x^(1/3) 그래프가 왼쪽에서도 보이게)
          if (bv < 0 && !Number.isInteger(ev)) {
            const q = 1 / ev, n = Math.round(q);
            if (Math.abs(q - n) < 1e-9 && n % 2) return -Math.pow(-bv, ev);
          }
          return Math.pow(bv, ev);
        };
      }
      return b;
    }
    function atom() {
      const k = tk[p++];
      if (!k) throw new Error('식이 끝남');
      if (k.t === 'num') { const v = k.v; return () => v; }
      if (k.t === 'x') return x => x;
      if (k.t === 'var') { const nm = k.v; return (_, env) => +(env?.[nm] ?? 0); }
      if (k.t === '(') { const a = expr(); if (!eat(')')) throw new Error('괄호'); return a; }
      if (k.t === '|') { const a = expr(); if (!eat('|')) throw new Error('절댓값'); return (x, env) => Math.abs(a(x, env)); }
      if (k.t === 'fn') {
        const f = FUNCS[k.v];
        // sin^2 x → (sin x)^2
        if (peek()?.t === '^') { eat('^'); const e = unary(), arg = power(); return (x, env) => Math.pow(f(arg(x, env)), e(x, env)); }
        const arg = peek()?.t === '(' ? atom() : power();
        return (x, env) => f(arg(x, env));
      }
      throw new Error('식을 읽지 못함');
    }
    const f = expr();
    if (p < tk.length) throw new Error('식 뒷부분을 읽지 못함');
    return f;
  }

  // 매개변수(슬라이더) 값 계산과 이름표 속 {식} 치환
  const envKeys = env => (env ? Object.keys(env) : []);
  const hasX = v => typeof v === 'string' && /(?:^|[^a-zA-Z])x(?![a-zA-Z])/.test(latexToPlain(v));
  // 보조선(lines)에 사선 점근선({ y: "x" }, { f: "2x-1" }, { eq: "y=x" })을 넣어도 점선 직선으로 매끈하게 그려 준다
  const lineAsFn = ln => {
    if (!ln || typeof ln !== 'object') return null;
    const expr = ln.f ?? ln.eq ?? (hasX(ln.y) ? ln.y : null);
    if (!expr || !String(expr).trim()) return null;
    return { f: String(expr), color: ln.color || 'orange', dash: ln.dash === true, label: ln.label, asymptotes: false };
  };
  function evalVal(v, env) {
    if (typeof v === 'number') return v;
    if (v == null || v === '') return NaN;
    const s = String(v).trim();
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(s)) return +s;
    if (hasX(s)) return NaN;
    try { return parseExpr(s, envKeys(env))(0, env || {}); } catch { return NaN; }
  }
  function evalLabel(str, env) {
    const t = String(str ?? ''), keys = envKeys(env);
    if (!keys.length || !t.includes('{')) return t;
    const hasKey = new RegExp(`(?:^|[^a-zA-Z])(?:${keys.join('|')})(?![a-zA-Z])`, 'i');
    return t.replace(/(?<!\\[a-zA-Z]+)\{([^{}]+)\}/g, (m, ex) => {
      if (!hasKey.test(ex)) return m;
      const v = evalVal(ex, env);
      return Number.isFinite(v) ? fmt(v) : m;
    });
  }
  function normSliders(list, forbid = ['x']) {
    const out = [], seen = new Set(forbid.map(s => s.toLowerCase()));
    for (const raw of [].concat(list || [])) {
      if (!raw || typeof raw !== 'object') continue;
      const name = String(raw.name ?? raw.id ?? '').trim().toLowerCase();
      if (!/^[a-z]{1,2}$/.test(name) || seen.has(name) || FUNCS[name]) continue;
      let min = num(raw.min, -3), max = num(raw.max, 3);
      if (!(max > min)) { min = -3; max = 3; }
      const rawStep = num(raw.step, 0), step = rawStep > 0 && rawStep <= (max - min) ? rawStep : +((max - min) / 40).toPrecision(2);
      const val = Math.min(max, Math.max(min, num(raw.value ?? raw.val ?? raw.init, (min + max) / 2)));
      seen.add(name);
      out.push({ name, min, max, step, value: val, label: String(raw.label || raw.name || name).slice(0, 20) });
      if (out.length >= 3) break;
    }
    return out;
  }
  const envOf = sliders => Object.fromEntries((sliders || []).map(s => [s.name, s.value]));

  // ── 2. 그래프 ────────────────────────────────────────────────────────────────────────
  const CHALK = 'var(--chalk, #b45309)';   // 노란 분필: 밝은 칠판에서는 진한 호박색 (index.html --chalk)
  const PALETTE = { blue: '#1f4fd1', red: '#dc2626', green: '#15803d', orange: '#ea580c', purple: '#7c3aed', black: '#1f2937', gray: '#6b7280', pink: '#db2777' };
  const DARK_HEX = { '#1f4fd1': '#7dd3fc', '#dc2626': '#fda4af', '#15803d': '#86efac', '#ea580c': '#fdba74', '#d9650b': '#fdba74', '#7c3aed': '#d8b4fe', '#1f2937': '#f8fafc', '#1f2a44': '#f8fafc', '#6b7280': '#cbd5e1', '#db2777': '#f9a8d4' };
  const color = (c, i = 0) => (/^#[0-9a-f]{3,8}$/i.test(c || '') ? c : PALETTE[c] || ['#1f4fd1', '#dc2626', '#15803d', '#7c3aed'][i % 4]);
  const isDarkBoard = () => typeof document !== 'undefined' && Boolean(document.getElementById('boardPane')?.classList.contains('board-dark'));
  const color3D = (c, i = 0, dk = false) => { const b = color(c, i); return dk ? (DARK_HEX[b.toLowerCase()] || b) : b; };
  const W = 400, H0 = 300, PAD = { l: 26, r: 18, t: 16, b: 26 };   // 그래프 판: 폭은 늘 400, 높이는 그래프마다 다르다(data-spec의 h). h가 없는 옛 칠판은 300
  const fitW = s => Math.sqrt(1.47 * (W + 16) / (boxH(s) + 12)).toFixed(3);   // 화면 높이에 맞춰 폭을 정하는 배수(index.html의 --gw): 옛 판(400×300)이면 1.4, 정사각이면 1.22. 어떤 모양이든 글씨 크기가 비슷하게
  const boxH = s => (s?.h > 0 ? s.h : H0);
  const num = (v, d) => (Number.isFinite(+v) ? +v : d);
  const fmt = v => {
    const r = Math.round(v * 1000) / 1000;
    return String(r).replace('-', '−');
  };
  function niceStep(span, want = 7) {
    const raw = span / want, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    for (const m of [1, 2, 5, 10]) if (raw <= m * mag) return m * mag;
    return 10 * mag;
  }
  // π 단위 눈금 (삼각함수 그래프)
  function piTicks(a, b) {
    const span = b - a, unit = span > 4 * Math.PI ? Math.PI : Math.PI / 2;
    const out = [];
    for (let k = Math.ceil(a / unit); k * unit <= b + 1e-9; k++) {
      if (!k) continue;
      const half = unit < 3;      // π/2 단위
      const n = half ? k : 2 * k;  // 반π 개수
      let lbl;
      if (n % 2 === 0) { const m = n / 2; lbl = m === 1 ? 'π' : m === -1 ? '−π' : `${fmt(m)}π`; }
      else lbl = n === 1 ? 'π/2' : n === -1 ? '−π/2' : `${fmt(n)}π/2`;
      out.push({ v: k * unit, lbl });
    }
    return out;
  }

  function el(tag, attrs = {}, text) {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, v);
    if (text != null) n.textContent = text;
    return n;
  }

  // 두 점을 지나는 직선·접선은 AI가 식을 셈하지 않고 점만 준다 (어림한 식은 점을 비껴 갔다). 슬라이더 매개변수도 지원
  function lineFn(g, env = {}) {
    if (!g || typeof g !== 'object') return g;
    const T = g.through, num4 = v => +v.toPrecision(10), keys = envKeys(env);
    try {
      let m, p;
      if (Array.isArray(T) && T.length > 1) {
        const x0 = evalVal(T[0][0], env), y0 = evalVal(T[0][1], env), x1 = evalVal(T[1][0], env), y1 = evalVal(T[1][1], env);
        if (Number.isFinite(x0) && Number.isFinite(y0) && Number.isFinite(x1) && Number.isFinite(y1) && Math.abs(x1 - x0) > 1e-9) { p = [x0, y0]; m = (y1 - y0) / (x1 - x0); }
      } else if (g.tangent && g.at != null) {
        const f = parseExpr(g.tangent, keys), a = evalVal(g.at, env), h = 1e-4;
        if (Number.isFinite(a)) { p = [a, f(a, env)]; m = (f(a + h, env) - f(a - h, env)) / (2 * h); }
      }
      if (Number.isFinite(m) && p?.every(Number.isFinite)) return { ...g, f: `(${num4(m)})*(x-(${num4(p[0])}))+(${num4(p[1])})` };
    } catch { /* 아래로 */ }
    return g;
  }

  // 1:1로 그려도 되는가. 눈금을 따로 두는 것은 셋뿐이다: 두 축의 단위가 다른 그래프(시간–속도), 가느다란 기둥이 될 만큼 치솟는 그래프, 오르내림이 글자 하나보다 작은 그래프(정규분포)
  function unitOf(label) {   // "v (m/s)" → "m/s", "거리(km)" → "km". "f(x)", "y=f(x+1)", "θ (rad)"는 단위가 아니다
    const m = /(.?)[(（\[]\s*([^)）\]]{1,12}?)\s*[)）\]]/.exec(String(label ?? ''));
    return m && (m[2].length > 1 || !/[A-Za-z]/.test(m[1])) && !/^(?:rad|라디안|[\da-cx-zntθX+\-−=^ ]+)$/.test(m[2]) ? m[2] : '';
  }
  function trueScale(c, tall, ys, perY) {
    if (unitOf(c.xlabel) !== unitOf(c.ylabel) || tall > 4) return false;
    let lo = Math.min(...ys), hi = Math.max(...ys); if (hi - lo < 1e-9) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
    const rise = (hi - lo) * perY;
    return !(rise > 0 && rise < 26);
  }

  // 이 사양에서 꼭 보여야 하는 y값: 점, 선분의 끝, 가로선, 색칠·막대의 양 끝, 접선·할선이 지나는 점, 정의역의 끝
  function heights(c, env = {}) {
    const keys = envKeys(env), out = [], at = (f, ...xs) => { try { const g = parseExpr(f, keys); for (const x of xs) out.push(g(evalVal(x, env), env)); } catch { /* 못 읽는 식 */ } };
    for (const p of [].concat(c.points || [])) if (p) out.push(evalVal(p.y, env));
    for (const l of [].concat(c.lines || [])) { if (Array.isArray(l?.from) && Array.isArray(l?.to)) out.push(evalVal(l.from[1], env), evalVal(l.to[1], env)); else if (l?.y != null) out.push(evalVal(l.y, env)); }
    if (c.sweep && !c.sweep.line) out.push(...[].concat(c.sweep.to ?? []).map(v => evalVal(v, env)));
    for (const r of [].concat(c.shade || [], c.rects || [])) if (r) { at(r.f || '0', r.from, r.to); if (r.g) at(r.g, r.from, r.to); }
    for (const g of [].concat(c.fns || [])) { if (Array.isArray(g?.through)) for (const q of g.through) out.push(evalVal(q?.[1], env)); if (g?.tangent && g.at != null) at(g.tangent, g.at); if (Array.isArray(g?.domain) && g.f) at(g.f, ...g.domain); }
    return out.filter(Number.isFinite);
  }

  // 사용자의 그래프 사양을 정리 (범위가 없으면 함수 값으로 자동. 슬라이더가 있으면 양끝 값까지 담아 축이 흔들리지 않게)
  function normSpec(c, env = {}, sliders = []) {
    const keys = envKeys(env);
    const oblique = [].concat(c.lines || []).map(lineAsFn).filter(Boolean);
    const fns = [...(Array.isArray(c.fns) ? c.fns : c.f ? [{ f: c.f, label: c.label }] : []), ...oblique]
      .map(g => (typeof g === 'string' ? { f: g } : lineFn(g, env))).filter(g => g && g.f).slice(0, 8);
    let [x0, x1] = Array.isArray(c.x) ? c.x.map(Number) : [-5, 5];
    if (!(x1 > x0)) [x0, x1] = [-5, 5];
    const comp = fns.map(g => { try { return parseExpr(g.f, keys); } catch { return null; } });
    const sampleEnvs = [env];
    if (sliders.length) { const s0 = sliders[0]; sampleEnvs.push({ ...env, [s0.name]: s0.min }, { ...env, [s0.name]: s0.max }); }
    let y0, y1, fit = null;
    if (Array.isArray(c.y) && +c.y[1] > +c.y[0]) [y0, y1] = c.y.map(Number);
    else {
      const ys = [];
      for (const se of sampleEnvs) {
        comp.forEach(f => { if (f) for (let i = 0; i <= 140; i++) { const v = f(x0 + (x1 - x0) * i / 140, se); if (Number.isFinite(v)) ys.push(v); } });
        (c.points || []).forEach(pt => { const py = evalVal(pt?.y, se); if (Number.isFinite(py)) ys.push(py); });
      }
      ys.sort((a, b) => a - b);
      fit = cut => {   // cut: 양 끝에서 버리는 비율
        const lo = ys[Math.floor(ys.length * cut)], hi = ys[Math.ceil(ys.length * (1 - cut)) - 1];
        const m = Math.max(0.5, (hi - lo) * 0.12);
        let a = Math.min(lo - m, 0 < hi ? Math.min(0, lo - m) : lo - m), b = Math.max(hi + m, 0 > lo ? Math.max(0, hi + m) : hi + m);
        // 원점이 조금만 벗어나면 축이 보이게 넓힌다
        if (a > 0 && a < (b - a) * 0.4) a = -(b - a) * 0.06;
        if (b < 0 && -b < (b - a) * 0.4) b = (b - a) * 0.06;
        return [a, b];
      };
      if (ys.length) [y0, y1] = fit(0.03); else { [y0, y1] = [-5, 5]; fit = null; }
    }
    // AI가 적은 범위 밖에 점을 찍으면 상자 밖(제목 위)에 그려졌다: 가까우면 범위를 넓혀 담고, 너무 멀면 그 점은 안 그린다
    const wide = (a, b, vs) => { const s = b - a, far = vs.filter(v => Number.isFinite(v) && v > a - s * 1.5 && v < b + s * 1.5), lo = Math.min(a, ...far), hi = Math.max(b, ...far); return [lo < a ? lo - s * .08 : a, hi > b ? hi + s * .12 : b]; };
    const spots = sampleEnvs.flatMap(se => [].concat(c.points || []).filter(Boolean).map(p => [evalVal(p.x, se), evalVal(p.y, se)])
      .concat([].concat(c.lines || []).flatMap(l => (Array.isArray(l?.from) && Array.isArray(l?.to) ? [[evalVal(l.from[0], se), evalVal(l.from[1], se)], [evalVal(l.to[0], se), evalVal(l.to[1], se)]] : []))));
    [x0, x1] = wide(x0, x1, spots.map(p => p[0])); [y0, y1] = wide(y0, y1, spots.map(p => p[1]));
    // 실제 비율(1:1): 수학 그래프 도구처럼 x 한 칸과 y 한 칸의 길이를 같게 그린다. 눈금을 늘이지 않고 상자 높이를 범위에 맞추며,
    // 상자가 너무 납작하거나 길쭉해지면 모자란 쪽 범위를 넓힌다. equal:true(늘 1:1) / equal:false(늘 눈금 따로).
    const PW = W - PAD.l - PAD.r, LOW = 160, TALL = PW;
    // y를 안 적은 그래프가 양 끝에서 치솟으면(삼차함수) 그래프 도구처럼 끝은 판 밖으로 나가게 두고 가운데를 1:1로 보인다. 점·색칠·선이 있는 곳은 자르지 않고, 나중에 판 밖에 점이 오면 refit이 다시 넓힌다
    let full = null;
    if (fit && c.equal !== false && !sliders.length && y1 - y0 > 2.5 * (x1 - x0)) {
      const must = spots.map(p => p[1]).concat(heights(c, env)), size = q => (q[1] - q[0]) / (x1 - x0);
      const cuts = [.05, .08, .11, .14, .17, .2].map(cut => wide(...fit(cut), must)).filter(([a, b]) => !must.some(v => v > y0 && v < y1 && (v < a || v > b)));
      const pick = cuts.find(q => size(q) <= 2.5) || (size([y0, y1]) > 4 ? cuts.filter(q => size(q) <= 4).at(-1) : null);
      if (pick) { full = [y0, y1]; [y0, y1] = pick; }
    }
    const tall = PW * (y1 - y0) / (x1 - x0), ph = Math.min(TALL, Math.max(LOW, tall));   // tall: 1:1일 때 그림의 높이
    const grow = (a, b, k) => { const more = (b - a) * (k - 1), low = a >= 0 ? 0 : b <= 0 ? more : more / 2; return [a - low, b + more - low]; };   // 0에서 시작하는 축은 음수 쪽으로 넓히지 않는다
    const seen = spots.map(p => p[1]); for (const f of comp) if (f) for (let i = 0; i <= 140; i++) seen.push(f(x0 + (x1 - x0) * i / 140, env));
    if (c.equal === true || (c.equal !== false && trueScale(c, tall / TALL, seen.filter(Number.isFinite).map(v => Math.min(y1, Math.max(y0, v))), PW / (x1 - x0)))) {
      const ask = [x0, x1];   // AI가 고른 x 범위: from·to를 안 적은 색칠은 여기까지만
      if (tall > TALL) [x0, x1] = grow(x0, x1, tall / TALL); else if (tall < LOW) [y0, y1] = grow(y0, y1, LOW / tall);
      return { fns, comp, x0, x1, y0, y1, h: Math.round((ph + PAD.t + PAD.b) * 10) / 10, same: true, ...(tall > TALL ? { ask } : {}), ...(full ? { full } : {}) };
    }
    if (full) [y0, y1] = full;
    return { fns, comp, x0, x1, y0, y1, h: H0 };
  }

  function renderGraph(c) {
    const sliders = normSliders(c.sliders), env = envOf(sliders);
    const s = normSpec(c, env, sliders), H = s.h;
    const sx = x => PAD.l + (x - s.x0) / (s.x1 - s.x0) * (W - PAD.l - PAD.r);
    const sy = y => H - PAD.b - (y - s.y0) / (s.y1 - s.y0) * (H - PAD.t - PAD.b);
    const svg = el('svg', { viewBox: `0 -12 ${W + 16} ${H + 12}`, class: 'bk-graph', 'data-spec': JSON.stringify({ x0: s.x0, x1: s.x1, y0: s.y0, y1: s.y1, h: s.h, ask: s.ask }), style: `--gw:${fitW(s)}` });
    const defs = el('defs');
    const cid = 'clip-' + Math.random().toString(36).slice(2, 8);
    const cp = el('clipPath', { id: cid });
    cp.append(el('rect', { x: PAD.l - 4, y: PAD.t - 4, width: W - PAD.l - PAD.r + 8, height: H - PAD.t - PAD.b + 8 }));
    const mk = el('marker', { id: cid + '-ar', viewBox: '0 0 10 10', refX: 8, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' });
    mk.append(el('path', { d: 'M1 1 9 5 1 9', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
    defs.append(cp, mk);
    svg.append(defs);
    svg.dataset.clip = cid;

    // 축: 원점이 범위 밖이면 가장자리에 붙인다
    const ax = sy(Math.min(Math.max(0, s.y0), s.y1)), ay = sx(Math.min(Math.max(0, s.x0), s.x1));
    const axes = el('g', { class: 'bk-axes' });
    axes.append(el('path', { class: 'bk-draw', d: `M${PAD.l - 8} ${ax}H${W - 6}`, 'marker-end': `url(#${cid}-ar)`, pathLength: 1 }));
    axes.append(el('path', { class: 'bk-draw', d: `M${ay} ${H - PAD.b + 8}V${6}`, 'marker-end': `url(#${cid}-ar)`, pathLength: 1 }));
    const xl = String(c.xlabel || 'x'), wideX = xl.length > 2;   // "t (s)"처럼 길면 판 밖으로 나가므로 화살표 위에 오른쪽을 맞춰 쓴다
    axes.append(el('text', { class: 'bk-ax-lbl bk-fade', x: wideX ? W + 12 : W - 1, y: wideX ? ax - 10 : ax + 5, 'text-anchor': wideX ? 'end' : null }, xl));   // 화살표 끝 오른쪽: 곡선과 안 겹친다
    axes.append(el('text', { class: 'bk-ax-lbl bk-fade', x: ay + 8, y: 4 }, c.ylabel || 'y'));   // 화살표 끝 위쪽 여백
    const tickLbls = el('g', { class: 'bk-ticks-lbl bk-fade' });
    if (s.x0 <= 0 && s.x1 >= 0 && s.y0 <= 0 && s.y1 >= 0) tickLbls.append(el('text', { class: 'bk-tick', x: ay - 5, y: ax + 15, 'text-anchor': 'end' }, 'O'));
    // 눈금: 너무 촘촘하지 않게, 정수 위주. 분할 직사각형(rects)이 2~8등분이면 막대 경계에 x축 눈금을 맞춘다
    const usePi = c.ticks === 'pi' || (c.ticks !== 'num' && s.fns.some(g => /sin|cos|tan/.test(g.f)) && s.x1 - s.x0 >= 3);
    const rectStep = (() => {
      const rcs = [].concat(c.rects || []);
      if (rcs.length !== 1) return 0;
      const a = evalVal(rcs[0].from, env), b = evalVal(rcs[0].to, env), rn = evalVal(rcs[0].n, env);
      if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(rn) || rn < 2 || rn > 8) return 0;
      const d = (b - a) / Math.round(rn);
      if (d <= 0 || (s.x1 - s.x0) / d > 9) return 0;
      const m = Math.round(d * 1000) / 1000;
      return Math.abs(d - m) < 1e-6 && [1, 2, 2.5, 4, 5].some(k => Math.abs((m * 1000) % k) < 1e-6) ? d : 0;
    })();
    const xt = usePi ? piTicks(s.x0, s.x1) : (() => {
      const st = rectStep || niceStep(s.x1 - s.x0, s.same ? 9 : 7), out = [];
      for (let v = Math.ceil(s.x0 / st) * st; v <= s.x1 + 1e-9; v += st) if (Math.abs(v) > st / 2) out.push({ v, lbl: fmt(v) });
      return out;
    })();
    let yst = niceStep(s.y1 - s.y0, s.same ? Math.max(3, 9 * (H - PAD.t - PAD.b) / (W - PAD.l - PAD.r)) : 6); const yt = [];
    if (s.same && usePi && yst > 1 && sy(0) - sy(1) >= 22) yst = 1;   // 사인·코사인은 1과 −1이 보여야 한다
    for (let v = Math.ceil(s.y0 / yst) * yst; v <= s.y1 + 1e-9; v += yst) if (Math.abs(v) > yst / 2) yt.push({ v, lbl: fmt(v) });
    const ticks = el('g', { class: 'bk-ticks bk-fade' });
    xt.forEach(t => {
      const X = sx(t.v);
      if (X < PAD.l + 4 || X > W - PAD.r - 2) return;
      ticks.append(el('path', { d: `M${X} ${ax - 3.5}V${ax + 3.5}`, class: 'bk-tickmark', 'data-t': 'x' }));
      tickLbls.append(el('text', { class: 'bk-tick', 'data-t': 'x', x: X, y: Math.min(H - 4, ax + 17), 'text-anchor': 'middle' }, t.lbl));
    });
    yt.forEach(t => {
      const Y = sy(t.v);
      if (Y < PAD.t + 6 || Y > H - PAD.b - 2) return;
      ticks.append(el('path', { d: `M${ay - 3.5} ${Y}H${ay + 3.5}`, class: 'bk-tickmark', 'data-t': 'y' }));
      tickLbls.append(el('text', { class: 'bk-tick', 'data-t': 'y', x: ay - 7, y: Y + 5, 'text-anchor': 'end' }, t.lbl));
    });
    svg.append(axes, ticks, tickLbls);
    svg._map = { sx, sy, s };
    svg._baseSpec = c;
    svg._adds = [];
    if (sliders.length) svg._inter = { base: c, sliders, env, adds: [] };
    addLayer(svg, c, true, env);
    return svg;
  }

  // 꺾은선에서 위아래 띠(lo~hi) 안에 있는 토막들만
  function cutBand(q, lo, hi) {
    const out = []; let cur = [];
    const end = () => { if (cur.length > 1) out.push(cur); cur = []; };
    for (let i = 1; i < q.length; i++) {
      const [ax, ay] = q[i - 1], [bx, by] = q[i], dy = by - ay, ts = dy ? [(lo - ay) / dy, (hi - ay) / dy].sort((m, n) => m - n) : ay >= lo && ay <= hi ? [0, 1] : [1, 0], t0 = Math.max(0, ts[0]), t1 = Math.min(1, ts[1]);
      if (!(t0 < t1)) { end(); continue; }
      if (t0 > 0) end();
      if (!cur.length) cur.push([ax + (bx - ax) * t0, ay + dy * t0]);
      cur.push([ax + (bx - ax) * t1, ay + dy * t1]);
      if (t1 < 1) end();
    }
    end(); return out;
  }

  // 끝을 자른 그래프(normSpec의 full)에 나중에 온 점·색칠이 판 밖이면, 처음 범위로 다시 그려서 그 점을 잃지 않는다. 그림 위에 따로 표시한 것이 있으면 어긋나므로 그대로 둔다
  function refit(svg, c) {
    const s = svg._map?.s; if (!s?.full || svg._inter || !svg._baseSpec || svg.hasAttribute('data-fig')) return;
    const [lo, hi] = s.full, d = hi - lo, far = heights(c).filter(v => (v < s.y0 || v > s.y1) && v > lo - d / 2 && v < hi + d / 2); if (!far.length) return;
    const nu = renderGraph({ ...svg._baseSpec, y: [Math.min(lo, ...far.map(v => v - d * .06)), Math.max(hi, ...far.map(v => v + d * .06))] }), adds = svg._adds || [];
    for (const k of ['viewBox', 'data-spec', 'data-clip', 'style']) svg.setAttribute(k, nu.getAttribute(k));
    svg.replaceChildren(...nu.childNodes); svg._map = nu._map; svg._regions = nu._regions; delete svg._fig;
    for (const a of adds) addLayer(svg, a, false, {});
  }

  // 같은 그래프 위에 덧그리기 (함수·점·점선·넓이). 수학 좌표 그대로 받는다. 슬라이더 환경(env) 지원
  function addLayer(svg, c, first = false, envOverride = null) {
    if (!first && !envOverride) refit(svg, c);
    const spec = svg._map?.s || JSON.parse(svg.dataset.spec || '{}'), H = boxH(spec);
    const env = envOverride ?? svg._inter?.env ?? {};
    const keys = envKeys(env);
    if (!first && !envOverride) {
      (svg._adds ??= []).push(c);
      if (svg._inter) {
        svg._inter.adds.push(c);
        const wrap = svg.closest('.bk-graph-item');
        if (wrap) wrap.dataset.bkInter = JSON.stringify({ base: svg._inter.base, adds: svg._inter.adds, env: svg._inter.env });
      }
    }
    if (first) svg._regions = { shades: [], rects: [] };
    else svg._regions ??= { shades: [], rects: [] };
    const sx = x => PAD.l + (x - spec.x0) / (spec.x1 - spec.x0) * (W - PAD.l - PAD.r);
    const sy = y => H - PAD.b - (y - spec.y0) / (spec.y1 - spec.y0) * (H - PAD.t - PAD.b);
    const ayPos = sx(Math.min(Math.max(0, spec.x0), spec.x1));
    const cid = svg.dataset.clip;
    const g = el('g', { class: 'bk-layer' + (first ? '' : ' bk-added') });
    const yr = spec.y1 - spec.y0;
    // 그린 곡선의 식을 적어 둔다: 값 읽기·증가감소 화살표·옮기는 선이 저장한 칠판에서도 곡선을 안다 (curvesOf)
    const drawn = (Array.isArray(c.fns) ? c.fns : c.f ? [c.f] : []).map(q => (typeof q === 'string' ? { f: q } : q)).filter(q => q?.f && !q.through && !q.tangent).map(q => ({ f: String(q.f), ...(Array.isArray(q.domain) ? { domain: q.domain } : {}) }));
    if (drawn.length) svg.dataset.fns = JSON.stringify([...new Map([...JSON.parse(svg.dataset.fns || '[]'), ...drawn].map(q => [JSON.stringify(q), q])).values()]);
    const want = [];   // 이번에 쓸 이름표들 { txt, col, cls, cands: [[x, y, 정렬, 기본 벌점]…] }: 선을 다 그은 뒤 한꺼번에 자리를 잡는다

    // 넓이 칠하기: f와 g(기본 x축) 사이, from~to
    for (const sh of [].concat(c.shade || [])) {
      try {
        const f = parseExpr(sh.f || '0', keys), h = parseExpr(sh.g || '0', keys);
        const fa = evalVal(sh.from, env), fb = evalVal(sh.to, env);
        const a = Number.isFinite(fa) ? fa : (spec.ask?.[0] ?? spec.x0), b = Number.isFinite(fb) ? fb : (spec.ask?.[1] ?? spec.x1), n = 120, top = [], bot = [], topPts = [], botPts = [];
        for (let i = 0; i <= n; i++) {
          const x = a + (b - a) * i / n, fv = f(x, env), hv = h(x, env);
          if (!Number.isFinite(fv) || !Number.isFinite(hv)) continue;
          const tx = sx(x), ty = sy(fv), by = sy(hv);
          top.push(`${tx.toFixed(1)} ${ty.toFixed(1)}`); bot.unshift(`${tx.toFixed(1)} ${by.toFixed(1)}`);
          topPts.push([tx, ty]); botPts.unshift([tx, by]);
        }
        if (top.length > 1) {
          const sp = el('path', { class: 'bk-shade bk-fade', d: `M${top.join('L')}L${bot.join('L')}Z`, fill: color(sh.color || 'blue'), 'clip-path': `url(#${cid})` });
          sp._poly = [...topPts, ...botPts];
          g.append(sp);
          svg._regions.shades.push({ label: String(sh.label || ''), color: String(sh.color || 'blue'), poly: sp._poly });
        }
        if (sh.label) {
          // 이름표는 칠한 영역의 '넓은 속'에: 높이와 양끝까지 거리가 함께 큰 곳
          let xm = (a + b) / 2, best = -1;
          for (let i = 1; i < 40; i++) { const x = a + (b - a) * i / 40, ht = Math.abs(f(x, env) - h(x, env)), sc = ht / yr * Math.min(x - a, b - x) / Math.max(1e-6, Math.abs(b - a));
            if (Number.isFinite(sc) && sc > best) { best = sc; xm = x; } }
          const ym = h(xm, env) + (f(xm, env) - h(xm, env)) * 0.4;
          if (Number.isFinite(ym)) {
            const cands = [[sx(xm), sy(ym) + 5, 'middle', 0]];
            for (const fx of [xm, xm + (b - xm) * .35, xm - (xm - a) * .35, xm + (b - xm) * .6]) for (const r of [.25, .55, .75]) { const y = h(fx, env) + (f(fx, env) - h(fx, env)) * r; if (Number.isFinite(y)) cands.push([sx(fx), sy(y) + 5, 'middle', 2 + cands.length * .4]); }
            want.push({ txt: prettyLabel(evalLabel(sh.label, env)).slice(0, 24), col: color(sh.color || 'blue'), cls: 'bk-plabel', cands, order: 3 });
          }
        }
      } catch { /* 식이 틀리면 그 칠하기만 건너뛴다 */ }
    }

    // 리만 합 직사각형: 같은 방식(right/left/mid)의 막대를 더 잘게 새로 그리면 이전 막대만 교체하고,
    // 다른 방식(예: 주황 바깥쪽 위에 초록 안쪽 덧그리기)은 기존 막대를 은은하게 남겨 오차 차이가 한눈에 보이게 겹친다
    const rectList = [].concat(c.rects || []);
    if (rectList.length) {
      if (c.replace) {
        svg.querySelectorAll('.bk-rect').forEach(n => n.remove());
        svg._regions.rects = [];
      } else {
        const newRules = new Set(rectList.map(rc => (rc.rule === 'left' || rc.rule === 'mid' ? rc.rule : 'right')));
        svg.querySelectorAll('.bk-rect').forEach(n => {
          const oldRule = n.dataset.rule || 'right';
          if (newRules.has(oldRule)) n.remove();
          else if (n.classList.contains('bk-shade')) n.style.opacity = '0.12';
        });
        svg._regions.rects = svg._regions.rects.filter(b => !newRules.has(b.rule));
      }
    }
    for (const rc of rectList) {
      try {
        const f = parseExpr(rc.f || '0', keys);
        const fa = evalVal(rc.from, env), fb = evalVal(rc.to, env), fn = evalVal(rc.n, env);
        const a = Number.isFinite(fa) ? fa : (spec.ask?.[0] ?? spec.x0), b = Number.isFinite(fb) ? fb : (spec.ask?.[1] ?? spec.x1), n = Math.max(1, Math.min(40, Math.round(Number.isFinite(fn) ? fn : 4)));
        const rule = rc.rule === 'left' || rc.rule === 'mid' ? rc.rule : 'right', dx = (b - a) / n, col = color(rc.color || 'orange');
        const batch = { rule, color: String(rc.color || 'orange'), label: String(rc.label || ''), a, b, n, bars: [] };
        for (let i = 0; i < n; i++) {
          const xl = a + i * dx, xr = xl + dx, xs = rule === 'left' ? xl : rule === 'mid' ? xl + dx / 2 : xr, hv = f(xs, env);
          if (!Number.isFinite(hv)) continue;
          const xL = sx(xl), xR = sx(xr), y0 = sy(0), yH = sy(hv);
          const d = `M${xL.toFixed(1)} ${y0.toFixed(1)}V${yH.toFixed(1)}H${xR.toFixed(1)}V${y0.toFixed(1)}`;
          const rp = el('path', { class: 'bk-shade bk-fade bk-rect', 'data-rule': rule, d: d + 'Z', fill: col, 'clip-path': `url(#${cid})` });
          rp._poly = [[xL, y0], [xL, yH], [xR, yH], [xR, y0]];
          g.append(rp);
          g.append(el('path', { class: 'bk-draw bk-guide bk-rect', 'data-rule': rule, d, stroke: col, pathLength: 1, 'clip-path': `url(#${cid})` }));
          // 곡선 위로 삐져나온 오차 영역(overhangPoly)과 곡선 아래 빈틈(undergapPoly)의 정확한 다각형을 저장해 전체 영역 밝히기에 쓴다
          const samples = [];
          for (let j = 0; j <= 8; j++) {
            const xj = xl + (xr - xl) * j / 8, yj = f(xj, env);
            if (Number.isFinite(yj)) samples.push([xj, yj]);
          }
          let overhangPoly = null, undergapPoly = null;
          if (samples.length >= 2) {
            const minY = Math.min(...samples.map(p => p[1])), maxY = Math.max(...samples.map(p => p[1]));
            if (hv - minY > 1e-4) {
              overhangPoly = [[xL, yH], [xR, yH], ...samples.slice().reverse().map(([xj, yj]) => [sx(xj), sy(Math.min(hv, yj))])];
            }
            if (maxY - hv > 1e-4) {
              undergapPoly = [...samples.map(([xj, yj]) => [sx(xj), sy(Math.max(hv, yj))]), [xR, yH], [xL, yH]];
            }
          }
          batch.bars.push({ i, xl, xr, h: hv, poly: rp._poly, overhangPoly, undergapPoly });
        }
        if (batch.bars.length) svg._regions.rects.push(batch);
        if (rc.label) {
          // 이름표 자리 후보: 막대마다 위쪽, 키 큰 막대는 속 아래쪽, y축 화살표와 겹치지 않는 오른쪽 위 여백
          const cands = [];
          for (let k = 0; k < n; k++) {
            const i = (Math.floor(n / 2) + (k % 2 ? -1 : 1) * Math.ceil(k / 2) + n) % n;
            const xm = a + (i + 0.5) * dx, xs = rule === 'left' ? a + i * dx : rule === 'mid' ? xm : a + (i + 1) * dx, hv = f(xs, env);
            if (!Number.isFinite(hv)) continue;
            cands.push([sx(xm), Math.max(PAD.t + 14, sy(Math.max(0, hv)) - 8), 'middle', k * 2]);
            if (sy(0) - sy(Math.max(0, hv)) > 34) cands.push([sx(xm), sy(0) - 8, 'middle', 8 + k * 2]);
          }
          const safeX = Math.max(PAD.l + 18, ayPos + 20);
          cands.push([safeX, PAD.t + 34, 'start', 14], [safeX, PAD.t + 58, 'start', 16]);
          want.push({ txt: prettyLabel(evalLabel(rc.label, env)).slice(0, 24), col, cls: 'bk-plabel bk-rect', cands, order: 4 });
        }
      } catch { /* 식이 틀리면 그 막대만 건너뛴다 */ }
    }

    // 점선 보조선: x=c 세로선, y=c 가로선, 두 점 잇기 (사선 점근선 y=x 등은 아래 곡선으로 자동 연결)
    const obliqueLines = [];
    for (const ln of [].concat(c.lines || [])) {
      const asFn = lineAsFn(ln);
      if (asFn) { obliqueLines.push(asFn); continue; }
      let d = '', lx0, ly0, lx1, ly1;
      const vx = evalVal(ln.x, env), vy = evalVal(ln.y, env);
      if (Number.isFinite(vx) && ln.from == null) { d = `M${sx(vx)} ${sy(spec.y0)}V${sy(spec.y1)}`; [lx0, ly0, lx1, ly1] = [sx(vx), PAD.t, sx(vx), H - PAD.b]; }
      else if (Number.isFinite(vy) && ln.from == null) { d = `M${sx(spec.x0)} ${sy(vy)}H${sx(spec.x1)}`; [lx0, ly0, lx1, ly1] = [PAD.l, sy(vy), W - PAD.r, sy(vy)]; }
      else if (Array.isArray(ln.from) && Array.isArray(ln.to)) {
        const fx = evalVal(ln.from[0], env), fy = evalVal(ln.from[1], env), tx = evalVal(ln.to[0], env), ty = evalVal(ln.to[1], env);
        if (Number.isFinite(fx) && Number.isFinite(fy) && Number.isFinite(tx) && Number.isFinite(ty)) {
          d = `M${sx(fx)} ${sy(fy)}L${sx(tx)} ${sy(ty)}`; [lx0, ly0, lx1, ly1] = [sx(fx), sy(fy), sx(tx), sy(ty)];
        }
      }
      if (!d || d.includes('NaN')) continue;
      g.append(el('path', { class: 'bk-draw bk-guide', d, stroke: color(ln.color || 'gray'), 'stroke-dasharray': ln.dash === false ? null : '5 5', pathLength: ln.dash === false ? 1 : null, 'clip-path': `url(#${cid})` }));
      if (ln.label) {
        // 이름표 자리 후보: 선을 따라가며 위아래(세로선이면 양옆)
        const cands = [], steep = Math.abs(ly1 - ly0) > Math.abs(lx1 - lx0), up = steep && ly1 > ly0;
        for (const [i, k] of [.97, .86, .74, .6, .45, .3, .16, .04].entries()) {
          const t = up ? 1 - k : k, X = lx0 + (lx1 - lx0) * t, Y = ly0 + (ly1 - ly0) * t;
          if (steep) cands.push([X + 6, Y + 6, 'start', i * 1.5], [X - 6, Y + 6, 'end', i * 1.5 + 1]);
          else cands.push([X, Y - 7, k > .8 ? 'end' : k < .1 ? 'start' : 'middle', i * 1.5], [X, Y + 19, k > .8 ? 'end' : k < .1 ? 'start' : 'middle', i * 1.5 + 1]);
        }
        want.push({ txt: prettyLabel(evalLabel(ln.label, env)).slice(0, 24), col: color(ln.color || 'gray'), cls: 'bk-plabel', cands, order: 1 });
      }
    }

    // 함수 곡선: 촘촘히 계산해서 끊기는 곳(점근선)은 나눠 그린다
    const fnLabels = [];
    [...(Array.isArray(c.fns) ? c.fns : c.f ? [{ f: c.f, label: c.label }] : []), ...obliqueLines].slice(0, 8).forEach((fn, i) => {
      fn = typeof fn === 'string' ? { f: fn } : lineFn(fn, env);
      let f;
      try { f = parseExpr(fn.f, keys); } catch { return; }
      const d0 = Array.isArray(fn.domain) ? evalVal(fn.domain[0], env) : NaN, d1 = Array.isArray(fn.domain) ? evalVal(fn.domain[1], env) : NaN;
      const a = Number.isFinite(d0) ? Math.max(spec.x0, d0) : spec.x0;
      const b = Number.isFinite(d1) ? Math.min(spec.x1, d1) : spec.x1;
      const n = envOverride ? 260 : 480, asym = [];
      let segs = [], cur = [], prev = null, last = null, lastX = null, was = null;
      const out = v => v > spec.y1 || v < spec.y0, mid = spec.y0 + yr / 2;
      // √처럼 값이 끝나는 자리를 찾아 곡선 끝을 거기까지 잇는다 (반원이 x축에 닿게)
      const edge = (inn, off) => { for (let i = 0; i < 40; i++) { const m = (inn + off) / 2; if (Number.isFinite(f(m, env))) inn = m; else off = m; } const v = f(inn, env); return out(v) ? null : [sx(inn), sy(v)]; };
      for (let k = 0; k <= n; k++) {
        const x = a + (b - a) * k / n, y = f(x, env), has = Number.isFinite(y), end = was != null && was !== has ? edge(has ? x : x - (b - a) / n, has ? x - (b - a) / n : x) : null;
        was = has; if (end) cur.push(end);
        const bad = !Number.isFinite(y) || Math.abs(y - mid) > yr * 6;
        const jump = !bad && prev != null && Math.abs(y - prev) > yr * 1.2;
        // 위로 솟았다가 아래에서 다시 나오면(tan, 1/x) 그 사이가 점근선: 선생님처럼 점선으로 그어 준다
        if (!bad && last != null && (jump || prev == null) && x - lastX < (b - a) / 20 && out(y) && out(last) && Math.sign(y - mid) !== Math.sign(last - mid)) {
          const xa = (x + lastX) / 2, xr = Math.abs(xa) < (b - a) * 1e-3 ? 0 : xa, pi = Math.round(xr / (Math.PI / 2)) * (Math.PI / 2);
          asym.push(Math.abs(xr - pi) < (b - a) / n * 1.5 ? pi : xr);   // π/2 같은 자리는 정확히 맞춘다
        }
        if (!bad) { last = y; lastX = x; }
        if (bad || jump) { if (cur.length > 1) segs.push(cur); cur = []; }
        if (!bad) cur.push([sx(x), sy(y)]);
        prev = bad ? null : y;
      }
      if (cur.length > 1) segs.push(cur);
      segs = segs.flatMap(q => cutBand(q, PAD.t - 4, H - PAD.b + 4));   // 판 밖으로 나간 부분은 긋지 않는다: 연필이 칠판 밖까지 따라 나가지 않게
      const col = color(fn.color, i + (first ? 0 : 1));
      if (fn.asymptotes !== false) for (const xa of asym.slice(0, 8)) if (!(xa === 0 && spec.y0 <= 0 && spec.y1 >= 0))   // x=0이면 y축이 곧 점근선
        g.append(el('path', { class: 'bk-draw bk-guide', d: `M${sx(xa).toFixed(1)} ${sy(spec.y0)}V${sy(spec.y1)}`, stroke: col, 'stroke-dasharray': '3 5', opacity: .55 }));
      const dashes = seg => { const n = seg.reduce((a, q, i) => a + (i ? Math.hypot(q[0] - seg[i - 1][0], q[1] - seg[i - 1][1]) : 0), 0) || 1; return `${(7 / n).toFixed(4)} ${(6 / n).toFixed(4)}`; };      // pathLength가 1이라 점선도 길이에 대한 비율로 (픽셀로 적으면 실선이 된다)
      segs.forEach(seg => g.append(el('path', {
        class: 'bk-draw bk-curve', d: 'M' + seg.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L'),
        stroke: col, pathLength: 1, 'clip-path': `url(#${cid})`, 'stroke-dasharray': fn.dash ? dashes(seg) : null,
      })));
      if (fn.label) fnLabels.push({ segs, col, txt: prettyLabel(evalLabel(fn.label, env)).slice(0, 30) });
    });
    // 곡선 이름표: 자기 곡선을 따라가며 네 귀퉁이가 후보. 오른쪽 끝 가까이를 조금 더 좋아한다
    for (const L of fnLabels) {
      const vis = L.segs.flat().filter(p => p[1] > PAD.t + 4 && p[1] < H - PAD.b - 4 && p[0] > PAD.l + 4 && p[0] < W - PAD.r - 4), cands = [];
      for (let j = vis.length - 1; j >= 0; j -= Math.max(1, Math.floor(vis.length / 16)))
        for (const [dx, dy, anc] of [[-7, -9, 'end'], [8, -9, 'start'], [8, 21, 'start'], [-7, 21, 'end']]) cands.push([vis[j][0] + dx, vis[j][1] + dy, anc, (1 - j / vis.length) * 14]);
      if (cands.length) want.push({ txt: L.txt, col: L.col, cls: 'bk-flabel', cands, order: 2 });
    }

    // 점: 점 + 이름표. 이름표는 곡선·다른 이름표와 덜 겹치는 쪽에 둔다
    const feet = el('g', { class: 'bk-feet' }), dots = []; g.append(feet);
    for (const pt of [].concat(c.points || []).slice(0, 12)) {
      const px = evalVal(pt.x, env), py = evalVal(pt.y, env), X = sx(px), Y = sy(py);
      if (!Number.isFinite(X) || !Number.isFinite(Y) || X < PAD.l - 6 || X > W - PAD.r + 6 || Y < PAD.t - 6 || Y > H - PAD.b + 6) continue;   // 범위 밖의 점은 상자 밖에 찍지 않는다
      const col = color(pt.color || 'red');
      const lbl = pt.label ? evalLabel(pt.label, env) : '';
      dots.push({ X, Y, px, py, x: pt.x, lbl, guide: pt.guide });
      g.append(el('circle', { class: 'bk-pop', 'data-n': /^\$?([A-Z]['′]?\d?)(?![a-zA-Z])/.exec(lbl)?.[1] || null, cx: X, cy: Y, r: pt.open ? 4.2 : 4.6, fill: pt.open ? '#fff' : col, stroke: col, 'stroke-width': 2 }));
      if (lbl) {
        const cands = [[9, -10, 'start', 0], [-9, -10, 'end', .6], [9, 21, 'start', 1.2], [-9, 21, 'end', 1.8], [0, -13, 'middle', 2], [0, 24, 'middle', 2.4], [11, 6, 'start', 2.4], [-11, 6, 'end', 3],
          [14, -26, 'start', 7], [-14, -26, 'end', 7.5], [14, 38, 'start', 8], [-14, 38, 'end', 8.5], [26, -12, 'start', 8], [-26, -12, 'end', 8.5], [26, 22, 'start', 9], [-26, 22, 'end', 9.5]].map(([dx, dy, anc, p]) => [X + dx, Y + dy, anc, p]);
        want.push({ txt: prettyLabel(lbl).slice(0, 26), col, cls: 'bk-plabel', cands, order: 0 });
      }
    }
    if (c.sweep && typeof c.sweep === 'object') sweepLine(svg, g, c.sweep, want, { spec, env, sx, sy, cid });
    const tkLbl = svg.querySelector('.bk-ticks-lbl');
    if (tkLbl) svg.insertBefore(g, tkLbl); else svg.append(g);
    standFeet(svg, feet, c, dots, want, { spec, env, sx, sy, first });
    placeLabels(svg, g, want);
    return g;
  }

  // 이 그래프에 그려져 있는 곡선들 → [{ f: 계산하는 함수(x), a, b: 정의역 }]. 첫째가 주인공 곡선
  function curvesOf(svg, only = null) {
    const env = svg._inter?.env ?? {}, keys = envKeys(env); let list = []; try { list = only ? [{ f: String(only) }] : JSON.parse(svg.dataset.fns || '[]'); } catch { /* 옛 칠판 */ }
    return list.flatMap(q => { try { const f = parseExpr(q.f, keys), [a, b] = (q.domain ?? []).map(v => evalVal(v, env)); return [{ f: x => f(x, env), a: Number.isFinite(a) ? a : -Infinity, b: Number.isFinite(b) ? b : Infinity }]; } catch { return []; } });
  }
  // 값 읽기: {"x":4} → x축에서 곡선까지 올라가 y축으로 가는 길. 손이 이 길을 따라가고, 읽은 값에 동그라미를 친다 (rhythm.js reach)
  function readPath(svg, part) {
    const { sx, sy, s } = svg._map ?? {}, x = evalVal(part.x, svg._inter?.env ?? {}); if (!sx || !(x >= s.x0 && x <= s.x1)) return null;
    const y = curvesOf(svg, part.f).filter(q => x >= q.a && x <= q.b).map(q => q.f(x)).find(v => v >= s.y0 && v <= s.y1); if (y == null) return null;
    const ax = sy(Math.min(Math.max(0, s.y0), s.y1)), ay = sx(Math.min(Math.max(0, s.x0), s.x1)), X = sx(x), Y = sy(y);
    const name = [...svg.querySelectorAll('.bk-tick[data-t="y"]:not(.bk-off), .bk-feet ~ .bk-plabel, .bk-feet > .bk-plabel')].map(boxOfText).find(b => Math.abs(b.y + b.h / 2 - Y) < 13 && Math.abs(b.x + b.w / 2 - ay) < b.w / 2 + 16);
    return { kind: 'path', walk: true, pts: [...(Math.abs(Y - ax) > 4 ? [[X, ax]] : []), [X, Y], ...(Math.abs(X - ay) > 4 ? [[ay, Y]] : [])], ring: name ? [name.x + name.w / 2, name.y + name.h / 2, name.w / 2 + 8, name.h / 2 + 5] : [ay, Y, 11, 11] };
  }

  // ── 선을 옮겨 보이기 ─────────────────────────────────────────────────────────────
  // sweep: { name: "k", to: [3, 2, 0.8], f?, line?: "x+k" }. 선이 멈출 때마다 만나는 점을 찍고 개수를 센다. 지나온 자리는 점선으로 남고, 다음 sweep은 지금 자리에서 이어 움직인다.
  // 만나는 점: 부호가 바뀌는 자리와 닿기만 하는 자리(접점). 소수로 적은 k가 조금 어긋나도(tol) 접점은 한 점으로 본다
  function crossings(h, a, b, tol, n = 800) {
    const dx = (b - a) / n, v = Array.from({ length: n + 1 }, (_, i) => h(a + dx * i)); let out = [];
    for (let i = 0; i <= n; i++) if (v[i] === 0) out.push(a + dx * i);
    for (let i = 1; i <= n; i++) if (v[i - 1] * v[i] < 0) {
      let p = a + dx * (i - 1), q = p + dx; for (let j = 0; j < 50; j++) { const m = (p + q) / 2; if (h(p) * h(m) <= 0) q = m; else p = m; }
      if (Math.abs(h(p)) < tol) out.push(p);      // 점근선을 건너뛴 것은 만난 것이 아니다
    }
    for (let i = 1; i < n; i++) if ((v[i] - v[i - 1]) * (v[i + 1] - v[i]) <= 0 && Math.abs(v[i]) < tol * 40) {
      let p = a + dx * (i - 1), q = p + 2 * dx; const top = v[i] >= v[i - 1] && v[i] >= v[i + 1] ? 1 : -1;
      for (let j = 0; j < 60; j++) { const m1 = p + (q - p) / 3, m2 = q - (q - p) / 3; if (top * h(m1) < top * h(m2)) p = m1; else q = m2; }
      const x = (p + q) / 2; if (!(Math.abs(h(x)) <= tol)) continue;
      out = out.filter(r => ![.1, .3, .5, .7, .9, 1].every(t => Math.abs(h(x + (r - x) * t)) <= tol)); out.push(x);
    }
    return out.sort((p, q) => p - q).filter((x, i, l) => !i || x - l[i - 1] > dx * .6);
  }
  function sweepLine(svg, g, c, want, { spec, env, sx, sy, cid }) {
    const name = /^[a-zA-Zα-ω]$/.test(c.name || '') ? c.name : 'k', keys = envKeys(env), H = boxH(spec), yr = spec.y1 - spec.y0, xr = spec.x1 - spec.x0;
    const stops = [].concat(c.to ?? c.y ?? []).map(v => ({ k: evalVal(v, env), txt: typeof v === 'string' ? prettyLabel(v) : fmt(v) })).filter(q => Number.isFinite(q.k));
    let line; try { line = parseExpr(c.line || name, [...keys, name]); } catch { return; }
    const at = (x, k) => line(x, { ...env, [name]: k }), cv = curvesOf(svg, c.f)[0];
    const roots = k => { if (!cv) return []; const q = crossings(x => cv.f(x) - at(x, k), Math.max(spec.x0, cv.a), Math.min(spec.x1, cv.b), yr * .004); return q.length > 9 ? [] : q; };
    // 화면 밖에서도 만나면 개수를 세지 않는다
    const count = k => { if (!cv || c.count === false) return null; const n = roots(k).length, all = crossings(x => cv.f(x) - at(x, k), Math.max(spec.x0 - 6 * xr, cv.a), Math.min(spec.x1 + 6 * xr, cv.b), yr * .004, 10400).length; return n === all && roots(k).every(x => { const y = at(x, k); return y >= spec.y0 && y <= spec.y1; }) ? n : null; };
    const path = k => cutBand(Array.from({ length: 41 }, (_, i) => { const x = spec.x0 + xr * i / 40; return [sx(x), sy(at(x, k))]; }), PAD.t - 2, H - PAD.b + 2).map(q => 'M' + q.map(p => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('L')).join('');
    for (let i = stops.length; i--;) if (!path(stops[i].k)) stops.splice(i, 1);      // 판 밖으로 나간 선은 그리지 않는다
    stops.splice(5); if (!stops.length) return;
    const col = color(c.color || 'pink'), box = el('g', { class: 'bk-sweeps' }), ghost = p => { p.setAttribute('stroke-dasharray', '2 8'); p.setAttribute('opacity', .6); p.removeAttribute('data-now'); };
    const was = svg.querySelector(`.bk-sweep[data-now="${name}"]`), from = was ? +was.dataset.k : null; if (was) ghost(was); svg.querySelectorAll(`.bk-sweep-dot[data-sw="${name}"]`).forEach(n => n.remove());
    g.append(box);
    const dots = k => roots(k).map(x => [sx(x), sy(at(x, k))]).filter(p => p[1] > PAD.t - 6 && p[1] < H - PAD.b + 6);
    const dot = ([X, Y]) => el('circle', { class: 'bk-pop bk-sweep-dot', 'data-sw': name, cx: X.toFixed(1), cy: Y.toFixed(1), r: 5.4, fill: CHALK, stroke: CHALK, 'stroke-width': 1 });
    const sayN = { 1: '한', 2: '두', 3: '세', 4: '네', 5: '다섯' }, ko = (globalThis.LangKit?.now ?? 'ko') === 'ko', wide = (svg.closest('.item')?.clientWidth ?? 0) >= 470;
    let room = 0;
    stops.forEach((q, i) => {
      q.n = count(q.k); q.path = el('path', { class: 'bk-draw bk-guide bk-sweep', d: path(q.k), stroke: col, 'data-k': q.k, 'data-now': name }); if (i < stops.length - 1) ghost(q.path); box.append(q.path);
      const txt = `${name}=${q.txt}${q.n == null ? '' : ` → ${q.n}${ko ? '개' : ''}`}`, y = k => sy(at(k, q.k)), cands = [], vis = Array.from({ length: 81 }, (_, j) => { const x = spec.x0 + xr * j / 80; return [sx(x), y(x)]; }).filter(p => p[1] > PAD.t && p[1] < H - PAD.b), A = vis[0], Z = vis.at(-1);
      // 넓은 칠판은 그래프 바로 옆 빈 줄에, 좁으면 선 위 빈자리에. 비스듬한 선은 보이는 토막의 끝 옆에
      if (A && Math.abs(Z[1] - A[1]) > Math.abs(Z[0] - A[0]) * .35) for (const t of [.96, .04, .86, .14, .74, .26, .6, .4]) { const [X, Y] = vis[Math.round(t * (vis.length - 1))], r = Math.abs(t - .5) < .3 ? 6 : 0; cands.push([X + 9, Y + 12, 'start', r], [X - 9, Y - 2, 'end', r + 1]); }
      else if (wide) { cands.push([W - PAD.r + 12, Math.min(H - PAD.b, Math.max(PAD.t, y(spec.x1))) + 8, 'start', 0]); room = Math.max(room, penW(txt) + 6); }
      else for (const t of [.98, .02, .86, .14, .72, .28, .6, .4]) for (const d of [-7, 19]) cands.push([sx(spec.x0 + xr * t), y(spec.x0 + xr * t) + d, t > .5 ? 'end' : 'start', t === .98 || t === .02 ? (d > 0 ? 3 : 0) : 6]);
      q.keys = [`${name}=${q.txt}`, ...['가', '이', '는', '은', '를', '을'].map(j => name + j + q.txt), ...(q.n ? [`${q.n}개`, `${sayN[q.n]}개`, `${sayN[q.n]}점`, `${sayN[q.n]}번`] : q.n === 0 ? ['0개', '없', '안만나'] : []), ...['일', '이', '으로', '로', '까지', '에서'].map(j => q.txt + j)];
      want.push({ txt, col, cls: 'bk-plabel bk-sweep-lbl', cands, order: 1.5 + i / 10, after: q.path });
    });
    const last = stops.at(-1); box.append(...dots(last.k).map(dot));
    // 어느 쪽으로 옮겼는지: 곡선이 없는 자리에 노란 화살표
    const ks = [...(from == null ? [] : [from]), ...stops.map(q => q.k)]; let s = ks.length - 1; while (s > 0 && (s === ks.length - 1 || (ks[s] - ks[s - 1]) * (ks.at(-1) - ks[s]) > 0)) s--;
    const inside = t => [ks[s], last.k].every(k => { const y = sy(at(spec.x0 + xr * t, k)); return y > PAD.t && y < H - PAD.b; }), spot = [.9, .84, .78, .7, .12, .2, .62, .32, .5, .26, .38, .44, .56, .66, .74].filter(inside);
    const free = t => { const x = spec.x0 + xr * t, a = sy(at(x, ks[s])), b = sy(at(x, last.k)), f = cv ? sy(cv.f(x)) : NaN; return !(f > Math.min(a, b) - 16 && f < Math.max(a, b) + 16) && Math.abs(sx(x) - sx(0)) > 14; }, t = spot.find(free) ?? spot[0] ?? .9, X = sx(spec.x0 + xr * t), hold = k => [X, sy(at(spec.x0 + xr * t, k))];
    let arrow = null; const a = hold(ks[s])[1], b = hold(last.k)[1], D = Math.sign(b - a);
    if (spot.length && Math.abs(b - a) > 34) { const y0 = a + D * 6, y1 = b - D * 8; arrow = el('path', { class: 'bk-draw bk-guide bk-sweep-arr', d: `M${X.toFixed(1)} ${y0.toFixed(1)}V${y1.toFixed(1)}M${(X - 7).toFixed(1)} ${(y1 - D * 9).toFixed(1)}L${X.toFixed(1)} ${y1.toFixed(1)}L${(X + 7).toFixed(1)} ${(y1 - D * 9).toFixed(1)}`, stroke: CHALK }); box.append(arrow); }
    if (room) { const vb = svg.getAttribute('viewBox').split(' ').map(Number), w = Math.ceil(W - PAD.r + 12 + room); if (w > vb[2]) { const gw = parseFloat(svg.style.getPropertyValue('--gw')) || 1; svg.style.setProperty('--gw', (gw * w / vb[2]).toFixed(3)); svg.classList.add('bk-wide'); vb[2] = w; svg.setAttribute('viewBox', vb.join(' ')); } }
    box._sweep = { from, stops, path, dots, dot, hold, arrow, col };
  }
  // 선이 실제로 옮겨 가는 모습: 처음 자리에 긋고 → 로봇이 선을 잡고 → 다음 자리로. 개수를 말할 때 그 자리에 가 있도록 먼저 움직이기 시작한다
  async function playSweep(svg, box, { pace = 1, pencil, visit, ink, pen, talk: T, alive }) {
    const S = box._sweep; if (!S) return;
    const at = T && !T.done ? globalThis.FigKit?.cues(S.stops.map(q => ({ key: q.keys.map(k => k.replace(/\s/g, '')) })), T.text, T) : null, now = () => performance.now(), nap = ms => new Promise(r => setTimeout(r, ms));
    const till = async i => { while (at && alive() && !T.done && now() < T.t0 + at[i] * T.ms) await nap(60); };
    const live = el('path', { stroke: S.col, 'stroke-width': 4, fill: 'none', pathLength: 1 }), spots = el('g'), m = () => svg.getScreenCTM(), hand = k => { const q = m(), [x, y] = S.hold(k); return [q.a * x + q.e, q.d * y + q.f]; };
    const put = k => { live.setAttribute('d', S.path(k)); spots.replaceChildren(...S.dots(k).map(S.dot)); }, vis = (n, v) => { if (n) n.style.visibility = v ? 'visible' : ''; }, lbl = q => q.path.nextElementSibling?.matches('.bk-sweep-lbl') ? q.path.nextElementSibling : null;
    const show = async (q, i) => { spots.style.opacity = ''; for (const n of spots.children) n.animate([{ transform: 'scale(.2)', transformBox: 'fill-box', transformOrigin: 'center' }, { transform: 'scale(1)', transformBox: 'fill-box', transformOrigin: 'center' }], { duration: 260 }); const t = lbl(q); if (!t || !alive()) return; pen?.done(); vis(t, 1); if (ink) await ink(t, Math.min(2400, t.textContent.length * 240) * pace); };
    box.style.visibility = 'hidden'; box.append(live, spots); live.style.visibility = spots.style.visibility = 'visible';
    try {
      let k = S.from ?? S.stops[0].k; put(k);
      if (S.from == null) {
        spots.style.opacity = '0'; live.style.strokeDasharray = '1'; const ms = 900 * pace, a = live.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: ms, easing: 'ease-out', fill: 'forwards' }); pencil?.(live, a, ms); await a.finished.catch(() => {}); a.cancel(); live.style.strokeDasharray = '';
        if (alive()) await till(0); if (alive()) await show(S.stops[0], 0);
      }
      for (let i = S.from == null ? 1 : 0; i < S.stops.length && alive(); i++) {
        const q = S.stops[i], a = k, [, y0] = S.hold(a), [, y1] = S.hold(q.k), ms = Math.max(700, Math.min(2200, Math.abs(y1 - y0) * 16)) * pace;
        while (at && alive() && !T.done && now() < T.t0 + at[i] * T.ms - ms - 350) await nap(60);
        await pen?.hop(...hand(a)); if (!alive()) break; if (i) vis(S.stops[i - 1].path, 1);
        for (let t0 = now(), u = 0; u < 1 && alive();) { await new Promise(requestAnimationFrame); u = Math.min(1, (now() - t0) / ms); k = a + (q.k - a) * (u * u * (3 - 2 * u)); put(k); pen?.move(...hand(k)); }
        put(k = q.k); if (alive()) await show(q, i);
      }
    } finally { pen?.done(); live.remove(); spots.remove(); box.style.visibility = ''; for (const n of box.children) n.style.visibility = ''; }
    if (S.arrow && alive()) { const a = S.arrow.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300 }); await a.finished.catch(() => {}); }
  }

  // ── 축에 내린 선과 축 아래 이름 ───────────────────────────────────────────────────────
  // 선생님 판서처럼: 점에서 x축까지 실선으로 내려 긋고, 축 아래에 이름(a, a+h)을, 두 이름 사이에 간격(╰ h ╯)을 쓴다.
  // 곡선 위의 점과 할선의 양 끝은 AI가 시키지 않아도 내려 긋고(guide:false면 안 긋는다), 이름과 간격은 axis로 받되 점 이름표 "(a, f(a))"에서도 알아낸다.
  const letterName = t => { const s = String(t).replace(/π|^e$|\d+(?=[a-zα-ω(])/g, ''); return /[a-zA-Zα-ωΔ]/.test(s) && !/\d/.test(s); };   // a, a+h, x₁, f(a) (1+h, 2는 아니다)
  function coordNames(label) {   // "극대 (a, f(a))" → ["a", "f(a)"]
    const s = prettyLabel(label);
    for (let i = s.indexOf('('); i >= 0; i = s.indexOf('(', i + 1)) {
      let d = 0, j = i; const cut = [];
      for (; j < s.length; j++) { if (s[j] === '(') d++; else if (s[j] === ')' && !--d) break; else if (s[j] === ',' && d === 1) cut.push(j); }
      if (j < s.length && cut.length === 1) return [s.slice(i + 1, cut[0]).trim(), s.slice(cut[0] + 1, j).trim()];
    }
    return [];
  }
  function standFeet(svg, feet, c, dots, want, { spec, env, sx, sy, first }) {
    const keys = envKeys(env), H = boxH(spec), ax = sy(Math.min(Math.max(0, spec.y0), spec.y1)), ay = sx(Math.min(Math.max(0, spec.x0), spec.x1)), all = q => [...svg.querySelectorAll(q)];
    if (first) all('.bk-off').forEach(n => n.classList.remove('bk-off'));
    const say = v => prettyLabel(evalLabel(v, env)).slice(0, 14), inX = X => X >= PAD.l - 6 && X <= W - PAD.r + 6;
    const given = [].concat(c.axis || []).filter(q => q && typeof q === 'object' && q.label != null), ends = q => (Array.isArray(q.x) ? q.x : q.from != null && q.to != null ? [q.from, q.to] : null);
    const moves = x => typeof x === 'string' && keys.some(k => x.includes(k));   // 슬라이더를 따라 움직이는 자리(1+h)
    const xs = given.filter(q => !ends(q) && q.x != null).map(q => ({ X: sx(evalVal(q.x, env)), txt: say(q.label), col: q.color, mv: moves(q.x) })).filter(q => inX(q.X));
    const ys = given.filter(q => !ends(q) && q.x == null && !Array.isArray(q.y)).map(q => ({ Y: sy(evalVal(q.y, env)), txt: say(q.label), col: q.color })).filter(q => q.Y > PAD.t - 6 && q.Y < H - PAD.b + 6);
    const names = () => all('.bk-foot').map(t => ({ t, X: +t.dataset.ax, up: t.dataset.up === '1', n: t.dataset.n, b: boxOfText(t) })).sort((a, b) => a.X - b.X);
    const off = (axis, hit) => all(`[data-t="${axis}"]`).forEach(n => { if (hit(n)) n.classList.add('bk-off'); });   // 이름이 눈금 숫자를 대신한다
    const meets = (n, B) => { if (n.tagName !== 'text') return false; const b = boxOfText(n); return b.x < B.x + B.w + 2 && b.x + b.w > B.x - 2 && b.y < B.y + B.h && b.y + b.h > B.y; };
    const line = (d, cls, more = {}) => { const p = el('path', { class: 'bk-draw bk-guide ' + cls, d, stroke: '#6b7280', pathLength: 1, ...more }); feet.append(p); return p; };
    const put = (X, txt, up, col, auto, mv = false) => {   // 축 아래(점이 축 밑에 있으면 축 위)에 이름
      const has = names(), same = has.find(q => Math.abs(q.X - X) < 3 && (q.n === txt || !mv && !q.t.dataset.mv)), abc = letterName(txt);
      if (!txt || same && (auto || same.n === txt) || auto && !abc && has.some(q => letterName(q.n))) return;
      same?.t.remove();
      const w = penW(txt); let x = Math.min(W + 8 - w / 2, Math.max(w / 2 + 2, X));
      for (const q of has) if (q !== same && q.up === up) { const gap = (q.b.w + w) / 2 + 5, mid = q.b.x + q.b.w / 2; if (Math.abs(x - mid) < gap) x = X < q.X ? mid - gap : mid + gap; }
      const t = el('text', { class: 'bk-plabel bk-foot bk-fade', x: x.toFixed(1), y: (up ? ax - 8 : ax + 21).toFixed(1), 'text-anchor': 'middle', fill: color(col || (/\+[hkΔδ]/.test(txt) ? 'pink' : 'black')), 'data-ax': X.toFixed(1), 'data-up': up ? 1 : 0, 'data-n': txt, 'data-mv': mv ? 1 : null }, txt);
      feet.append(t); dress(t); const B = boxOfText(t); off('x', n => abc || meets(n, B) || n.tagName === 'text' && Math.abs(n.getAttribute('x') - X) < 1.5);
    };
    const putY = (Y, txt, col, right, after) => { const abc = letterName(txt); off('y', n => abc || n.tagName === 'text' && Math.abs(+n.getAttribute('y') - 5 - Y) < 12);
      want.push({ txt, col: color(col || 'black'), cls: 'bk-plabel', order: -1, after, cands: right ? [[ay - 7, Y + 7, 'end', 0], [ay + 7, Y - 6, 'start', 4]] : [[ay + 7, Y + 7, 'start', 0], [ay - 7, Y + 7, 'end', 3]] }); };
    // 곡선 위의 점인가: 이 그래프에 그린 함수(직선 through·접선 빼고)에 대 본다
    const curves = curvesOf(svg), onCurve = d => curves.some(q => Math.abs(sy(q.f(d.px)) - d.Y) < 1.5);
    const few = dots.length + all('.bk-drop').length <= 4;   // 점이 많은 그림은 선으로 덮지 않는다
    for (const g of [].concat(c.fns || [])) if (Array.isArray(g?.through) && g.through.length > 1) {   // 할선: 양 끝이 모두 곡선 위
      const q = g.through.slice(0, 2).map(p => { const px = evalVal(p?.[0], env), py = evalVal(p?.[1], env); return { X: sx(px), Y: sy(py), px, py, x: p?.[0], lbl: '' }; });
      if (q.every(d => inX(d.X) && d.Y > PAD.t - 6 && d.Y < H - PAD.b + 6 && onCurve(d))) for (const d of q) if (!dots.some(o => Math.abs(o.X - d.X) < 1.5 && Math.abs(o.Y - d.Y) < 1.5)) dots.push(d);
    }
    for (const d of dots) {
      const name = xs.find(q => Math.abs(q.X - d.X) < 3), high = ys.find(q => Math.abs(q.Y - d.Y) < 3);
      if (Math.abs(d.X - ay) < 3 || Math.abs(d.Y - ax) < 8 || !(d.guide ?? (name || few && onCurve(d)))) continue;
      const up = d.Y > ax, [lx, ly] = coordNames(d.lbl), v = lx ? evalVal(lx, env) : NaN, tick = all('.bk-tick[data-t="x"]').find(t => Math.abs(+t.getAttribute('x') - d.X) < 1);
      if (!all('.bk-drop').some(p => Math.abs(p.dataset.ax - d.X) < 1.5 && (p.dataset.y > ax) === up && Math.abs(p.dataset.y - ax) > Math.abs(d.Y - ax) - 1)) line(`M${d.X.toFixed(1)} ${d.Y.toFixed(1)}V${ax.toFixed(1)}`, 'bk-drop', { 'data-ax': d.X.toFixed(1), 'data-y': d.Y.toFixed(1) });
      if (name) { name.done = true; put(d.X, name.txt, up, name.col, false, name.mv); }
      else put(d.X, moves(d.x) && d.x.length < 9 ? prettyLabel(d.x) : lx && (Number.isFinite(v) ? Math.abs(v - d.px) < (spec.x1 - spec.x0) * .005 : letterName(lx)) ? lx : tick?.textContent ?? (Math.abs(d.px * 100 - Math.round(d.px * 100)) < 1e-6 ? fmt(d.px) : ''), up, null, true, moves(d.x));
      if (d.guide || high || letterName(ly ?? '')) {
        const p = line(`M${d.X.toFixed(1)} ${d.Y.toFixed(1)}H${ay.toFixed(1)}`, '', { pathLength: null, 'stroke-dasharray': '2 5' }), n = high?.txt ?? (letterName(ly ?? '') ? ly : '');
        if (high) high.done = true;
        if (n) putY(d.Y, n, high?.col, d.X > ay, p);
      }
    }
    for (const q of xs) if (!q.done) {   // 점 없이 이름만: 축에 짧은 금을 긋고 쓴다
      const drop = all('.bk-drop').find(p => Math.abs(p.dataset.ax - q.X) < 3);
      if (!drop) line(`M${q.X.toFixed(1)} ${(ax - 5).toFixed(1)}V${(ax + 5).toFixed(1)}`, '');
      put(q.X, q.txt, Boolean(drop) && drop.dataset.y > ax, q.col, false, q.mv);
    }
    for (const q of ys) if (!q.done) putY(q.Y, q.txt, q.col, true);
    // 간격: 두 이름 사이에 ╰ h ╯. 사이가 좁으면 이름 아랫줄에
    const N = names(), spans = given.filter(ends).map(q => ({ at: ends(q).map(v => sx(evalVal(v, env))).sort((a, b) => a - b), txt: say(q.label), col: q.color }));
    for (const a of N) for (const b of N) if (b.X > a.X && b.n.startsWith(a.n + '+') && /^[hkΔδ][a-z]?$/.test(b.n.slice(a.n.length + 1))) spans.push({ at: [a.X, b.X], txt: b.n.slice(a.n.length + 1) });   // a와 a+h → h
    for (const { at: [a, b], txt, col } of spans) {
      if (!txt || !(b - a > 12) || !inX(a) || !inX(b) || all('.bk-span').some(n => Math.abs(n.dataset.a - a) < 2 && Math.abs(n.dataset.b - b) < 2)) continue;
      const L = N.find(q => Math.abs(q.X - a) < 3), R = N.find(q => Math.abs(q.X - b) < 3), up = Boolean(L || R) && [L, R].every(q => !q || q.up), D = up ? -1 : 1, w = penW(txt), pink = color(col || 'pink');
      const s = Math.max(a + 3, L && L.up === up ? L.b.x + L.b.w + 3 : 0), e = Math.min(b - 3, R && R.up === up ? R.b.x - 3 : W), one = e - s >= w + 26 && !N.some(q => q !== L && q !== R && q.up === up && q.b.x < e && q.b.x + q.b.w > s);
      const arc = (x, r, y0, y1) => [0, 1, 2, 3, 4].map(i => `${(x + r * (1 - Math.cos(i * Math.PI / 8))).toFixed(1)} ${(y0 + (y1 - y0) * Math.sin(i * Math.PI / 8)).toFixed(1)}`), more = { stroke: pink, 'data-a': a.toFixed(1), 'data-b': b.toFixed(1) };
      const m = one ? (s + e) / 2 : (a + b) / 2, y0 = ax + D * (one ? 5 : 28), y1 = ax + D * (one ? 15 : 36), ty = one ? y1 + 7 : up ? y1 - 7 : y1 + 19;
      if (one) line('M' + arc(s, 9, y0, y1).join('L') + `L${(m - w / 2 - 4).toFixed(1)} ${y1.toFixed(1)}`, 'bk-span', more);
      else line('M' + [...arc(a, 6, y0, y1), ...arc(b, -6, y0, y1).reverse()].join('L'), 'bk-span', more);
      const t = el('text', { class: 'bk-plabel bk-fade bk-gap', x: m.toFixed(1), y: ty.toFixed(1), 'text-anchor': 'middle', fill: pink }, txt); feet.append(t); dress(t);
      if (one) { line(`M${(m + w / 2 + 4).toFixed(1)} ${y1.toFixed(1)}L` + arc(e, -9, y0, y1).reverse().join('L'), 'bk-span', more); off('x', n => meets(n, { x: s, y: Math.min(y0, y1) - 2, w: e - s, h: 16 })); }
      const need = ax + 60 + 12, vb = svg.getAttribute('viewBox').split(' ').map(Number); if (!up && (!one || svg._inter) && need > vb[3]) svg.setAttribute('viewBox', `${vb[0]} ${vb[1]} ${vb[2]} ${Math.ceil(need)}`);   // 아랫줄이 들어갈 자리. 움직이는 그래프는 처음부터 잡아 둔다
    }
  }

  // ── 이름표 자리: 그래프 위 글자는 모두 한 규칙으로 놓는다 ─────────────────────────────────
  // 후보 자리마다 다른 이름표 · 눈금 숫자 · 점 · 곡선 · 점선과 겹치는 만큼 벌점을 매겨 가장 싼 자리에 쓴다.
  // 나중에 덧그린 선이 앞서 쓴 이름표를 가리면, 그 이름표도 후보(data-c) 가운데 빈자리로 옮긴다.
  let ruler = null;
  const LBL = 24, TICK = 15, AXIS = 18;     // 그래프 글자 크기: index.html의 .bk-plabel·.bk-tick·.bk-ax-lbl과 같게. 컴퓨터 옆 칸에서는 그래프가 0.7배로 줄어 20·12는 읽기 어려웠다
  function penW(s, fs = LBL) {   // 손글씨 글꼴의 폭: 글꼴이 와 있으면 재고, 없으면 글꼴에서 뽑아 둔 평균으로
    try {
      const face = globalThis.LangKit?.hand ?? '"Nanum Pen Script"'; if (document.fonts?.check?.('20px ' + face)) { ruler ??= document.createElement('canvas').getContext('2d'); if (ruler) { ruler.font = `${fs}px ${face}, "HandSym", cursive`; const w = ruler.measureText(s).width; if (w > 0) return w; } }
    } catch { /* 표로 어림 */ }
    return [...String(s)].reduce((a, c) => a + (/[\u3040-\u30ff\u3400-\u9fff]/.test(c) ? 1 : /[가-힣①-⑳★□]/.test(c) ? .6 : /[mwMW]/.test(c) ? .61 : /[ (),.:'′|ijl]/.test(c) ? .27 : /[A-Z=+−\-<>×÷≤≥≠→∞√]/.test(c) ? .45 : /[α-ωΑ-Ω²³√]/.test(c) ? .55 : .37), 0) * fs;
  }
  const boxAt = (x, y, anc, w, fs = LBL) => ({ x: anc === 'end' ? x - w : anc === 'middle' ? x - w / 2 : x, y: y - fs * .74, w, h: fs * .94 });
  function boxOfText(t) { const fs = t.classList.contains('bk-tick') ? TICK : t.classList.contains('bk-ax-lbl') ? AXIS : LBL; return boxAt(+t.getAttribute('x'), +t.getAttribute('y'), t.getAttribute('text-anchor'), fs === LBL ? penW(t.textContent) : t.textContent.length * fs * .56, fs); }
  function inkPoints(svg) {   // [x, y, 무게]: 곡선은 무겁게, 점선·축은 가볍게
    const out = [];
    for (const p of svg.querySelectorAll('.bk-curve, .bk-guide, .bk-axes path, .fk-s:not(.fk-em)')) {      // 선생님이 덧그은 화살표·선(fk-s)도 비켜 쓴다
      const wt = p.classList.contains('bk-curve') ? 3 : p.classList.contains('bk-guide') ? 2.2 : 1.4, q = []; let x = 0, y = 0;
      for (const [, c, a] of (p.getAttribute('d') || '').matchAll(/([MLHV])([^MLHVZ]*)/g)) { const v = (a.match(/-?\d+(?:\.\d+)?/g) || []).map(Number); if (c === 'H') x = v[0]; else if (c === 'V') y = v[0]; else [x, y] = v; q.push([x, y, c === 'M']); }
      for (let i = 1; i < q.length; i++) { if (q[i][2]) continue; const [ax, ay] = q[i - 1], [bx, by] = q[i], n = Math.min(200, Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 3))); for (let k = 0; k <= n; k++) out.push([ax + (bx - ax) * k / n, ay + (by - ay) * k / n, wt * (n > 1 ? 1 : .6)]); }
    }
    return out;
  }
  // 손글씨 글꼴에 없는 π·θ·α·∞·√ 같은 기호만 크기를 맞춰(bk-sym) 숫자·괄호와 조화롭게 보이게 한다
  const SYM_RE = /([α-ωΑ-Ω∠△□★⊥∥→⇒≤≥≠≈≡∽∞∴∵−∓⋯…′√·±×÷]+)/;
  const styleSyms = node => {
    for (const ch of [...node.childNodes]) {
      if (ch.nodeType === 3) {
        if (!SYM_RE.test(ch.data)) continue;
        for (const part of ch.data.split(SYM_RE)) {
          if (!part) continue;
          if (SYM_RE.test(part)) { const sp = el('tspan', { class: 'bk-sym' }, part); node.insertBefore(sp, ch); }
          else node.insertBefore(document.createTextNode(part), ch);
        }
        ch.remove();
      } else if (ch.nodeType === 1 && !ch.classList.contains('bk-sym')) styleSyms(ch);
    }
  };
  const dress = t => { window.MendKit?.rich?.(t.firstChild, LBL); styleSyms(t); };
  function placeLabels(svg, g, want) {
    const ink = inkPoints(svg), H = boxH(svg._map?.s || JSON.parse(svg.dataset.spec || '{}')), R = v => Math.round(v * 10) / 10;
    const solid = [...svg.querySelectorAll('.bk-ax-lbl')].map(t => ({ ...boxOfText(t), wt: 160 }))
      .concat([...svg.querySelectorAll('.bk-tick:not(.bk-off)')].map(t => ({ ...boxOfText(t), wt: 60 })), [...svg.querySelectorAll('circle.bk-pop')].map(c => ({ x: +c.getAttribute('cx') - 5, y: +c.getAttribute('cy') - 5, w: 10, h: 10, wt: 90 })));
    // y축 화살촉·x축 화살촉 부근에 이름표가 덮이지 않도록 보호 영역 추가
    if (svg._map?.s) {
      const sp = svg._map.s, ayTip = svg._map.sx(Math.min(Math.max(0, sp.x0), sp.x1)), axTip = svg._map.sy(Math.min(Math.max(0, sp.y0), sp.y1));
      solid.push({ x: ayTip - 14, y: -12, w: 40, h: 44, wt: 260 }, { x: W - 26, y: axTip - 14, w: 32, h: 28, wt: 200 });
    }
    const texts = [...svg.querySelectorAll('.bk-layer text')].filter(t => !t.classList.contains('bk-tick') && !t.classList.contains('bk-ax-lbl')).map(t => ({ t, b: boxOfText(t) }));
    // figkit이 이 그래프 위에 따로 쓴 글자(길이·각·메모)도 피한다
    for (const b of svg._fig?.boxes || []) if (!texts.some(q => Math.abs(q.b.x - b[0]) < 6 && Math.abs(q.b.y - b[1]) < 6)) solid.push({ x: b[0], y: b[1], w: b[2], h: b[3], wt: 200 });
    const over = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
    const cost = (B, me) => {
      let c = 0;
      c += 900 * (Math.max(0, 1 - B.x) + Math.max(0, B.x + B.w - W - 14)) / B.w + 900 * (Math.max(0, 2 - B.y) + Math.max(0, B.y + B.h - H + 1)) / B.h;
      for (const q of texts) if (q.t !== me) { const o = over(B, q.b); if (o) c += 60 + 420 * o / Math.min(B.w * B.h, q.b.w * q.b.h); }
      for (const q of solid) { const o = over(B, q); if (o) c += q.wt * (.15 + o / Math.min(B.w * B.h, q.w * q.h)); }
      let k = 0; for (const p of ink) if (p[0] > B.x - 1 && p[0] < B.x + B.w + 1 && p[1] > B.y + 1 && p[1] < B.y + B.h - 1) k += p[2];
      return c + Math.min(90, k * 1.6);
    };
    const pick = (cands, w, me) => { let best = null; for (const [x, y, anc, p] of cands) { const c = cost(boxAt(x, y, anc, w), me) + p; if (!best || c < best.c) best = { c, x, y, anc }; } return best; };
    for (const L of want.sort((a, b) => a.order - b.order)) {
      const w = penW(L.txt), b = pick(L.cands, w); if (!b) continue;
      const t = el('text', { class: L.cls + ' bk-fade', x: R(b.x), y: R(b.y), 'text-anchor': b.anc, fill: L.col, 'data-c': JSON.stringify(L.cands.slice(0, 48).map(q => [R(q[0]), R(q[1]), q[2][0], R(q[3])])) }, L.txt);
      if (L.after) L.after.after(t); else g.append(t); dress(t); texts.push({ t, b: boxAt(b.x, b.y, b.anc, w) });
    }
    // 새로 그은 선에 가려진 옛 이름표를 옮긴다
    const ANC = { s: 'start', m: 'middle', e: 'end' };
    for (const q of texts) {
      if (g.contains(q.t) || !q.t.dataset?.c) continue;
      const now = cost(q.b, q.t); if (now < 14) continue;
      let cands; try { cands = JSON.parse(q.t.dataset.c).map(v => [v[0], v[1], ANC[v[2]], v[3]]); } catch { continue; }
      const w = penW(q.t.textContent), b = pick(cands, w, q.t);
      if (b && b.c < now * .6) { q.t.setAttribute('x', R(b.x)); q.t.setAttribute('y', R(b.y)); q.t.setAttribute('text-anchor', b.anc); q.b = boxAt(b.x, b.y, b.anc, w); }
    }
  }

  // 2D 영역 칠하기(덧칠): 색연필로 지그재그로 칠하는 경로를 만들어 로봇 연필이 직접 칠하게 한다
  let maskUid = 0;
  function polyFromPathD(d) {
    const pts = []; let x = 0, y = 0;
    for (const [, cmd, args] of String(d || '').matchAll(/([MLHV])([^MLHVZ]*)/g)) {
      const v = (args.match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
      if (cmd === 'H' && v.length) { x = v[0]; pts.push([x, y]); }
      else if (cmd === 'V' && v.length) { y = v[0]; pts.push([x, y]); }
      else if (v.length >= 2) { x = v[0]; y = v[1]; pts.push([x, y]); }
    }
    return pts;
  }
  function shadeBrush(pts, small = false) {
    if (!Array.isArray(pts) || pts.length < 3) return null;
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const p of pts) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    const span = Math.max(x1 - x0, y1 - y0);
    if (span < 4) return null;
    const wd = Math.max(small ? 8 : 11, Math.min(small ? 15 : 20, span / 8));
    const ux = 0.92, uy = -0.39, vx = 0.39, vy = 0.92;
    const pr = pts.map(p => [p[0] * ux + p[1] * uy, p[0] * vx + p[1] * vy]);
    const v0 = Math.min(...pr.map(p => p[1])), v1 = Math.max(...pr.map(p => p[1]));
    const g = []; let flip = false;
    for (let v = v0 + wd * 0.28; v < v1 + wd * 0.35; v += wd * 0.68) {
      const xs = [], vv = Math.min(v, v1 - 0.01);
      for (let i = 0; i < pr.length; i++) {
        const a = pr[i], b = pr[(i + 1) % pr.length];
        if ((a[1] <= vv) !== (b[1] <= vv)) xs.push(a[0] + (b[0] - a[0]) * (vv - a[1]) / (b[1] - a[1]));
      }
      if (xs.length < 2) continue;
      const lo = Math.min(...xs) - wd * 0.32, hi = Math.max(...xs) + wd * 0.32;
      const e = flip ? [hi, lo] : [lo, hi]; flip = !flip;
      for (const u of e) g.push([u * ux + v * vx, u * uy + v * vy]);
    }
    if (g.length < 2) return null;
    let len = 0;
    for (let i = 1; i < g.length; i++) len += Math.hypot(g[i][0] - g[i - 1][0], g[i][1] - g[i - 1][1]);
    return { d: 'M' + g.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L'), w: wd * 1.3, len };
  }

  // 그리는 모습: 축 → 눈금 → 곡선(펜이 따라감) → 점 → 영역 덧칠(펜이 지그재그로 칠함) → 이름표 순서. pace: 빠르기 배율, 또는 평소 걸리는 시간(ms)을 받아 배율을 정하는 함수
  async function animateGraph(target, { pace = 1, pencil, visit, ink, pen, talk, alive = () => true } = {}) {
    const root = target.closest?.('svg') ? target : target;
    const svg = root.tagName === 'svg' ? root : root.closest?.('svg');
    const sweeps = [...root.querySelectorAll('.bk-sweeps')].filter(n => n._sweep), all = q => [...root.querySelectorAll(q)].filter(n => !n.closest('.bk-sweeps')); sweeps.forEach(n => { n.style.visibility = 'hidden'; });      // 옮기는 선은 맨 뒤에 따로 (playSweep)
    const draws = all('.bk-draw'), fades = all('.bk-fade'), pops = all('.bk-pop');
    const rectShadeCount = fades.filter(n => n.classList.contains('bk-shade') && n.classList.contains('bk-rect')).length;
    const brushes = new Map();
    for (const n of fades) if (n.classList.contains('bk-shade')) {
      const b = shadeBrush(n._poly || polyFromPathD(n.getAttribute('d')), n.classList.contains('bk-rect'));
      if (b) brushes.set(n, b);
    }
    const hide = [], tmpMasks = [];
    draws.forEach(p => { if (!p.getAttribute('stroke-dasharray') || p.getAttribute('pathLength')) { p.style.strokeDasharray = '1'; p.style.strokeDashoffset = '1'; } else { p.style.opacity = '0'; } hide.push(p); });
    fades.forEach(n => { n.style.opacity = '0'; });
    pops.forEach(n => { n.style.opacity = '0'; });
    const inkLen = p => polyFromPathD(p.getAttribute('d')).reduce((a, q, i, l) => a + (i ? Math.hypot(q[0] - l[i - 1][0], q[1] - l[i - 1][1]) : 0), 0);
    const drawMs = p => (p.classList.contains('bk-curve') ? Math.round(2400 * Math.min(1, Math.max(.3, inkLen(p) / 400))) :   // 짧은 토막은 짧게
       p.classList.contains('bk-guide') ? 700 : 900), isText = n => n.tagName === 'text';
    const fadeMs = n => {
      if (n.classList.contains('bk-shade')) {
        if (n.classList.contains('bk-rect')) return Math.max(240, Math.min(540, Math.round(2400 / Math.max(1, rectShadeCount))));
        const b = brushes.get(n);
        return Math.max(950, Math.min(2100, Math.round((b?.len || 380) * 1.65)));
      }
      return isText(n) ? Math.max(350, Math.min(2400, n.textContent.replace(/\s/g, '').length * 280)) : 320;
    };
    if (typeof pace === 'function') pace = pace(sweeps.reduce((a, n) => a + n._sweep.stops.length * 2600, 0) + draws.reduce((a, p) => a + drawMs(p), 0) + pops.reduce((a, n) => a + (isText(n) ? fadeMs(n) : 260), 0) + fades.reduce((a, n) => a + (n.closest('.bk-axes, .bk-ticks, .bk-ticks-lbl') ? 0 : fadeMs(n)), 0));
    const run = async (n, frames, ms) => { await n.animate(frames, { duration: ms * pace, easing: 'ease-in-out', fill: 'forwards' }).finished.catch(() => {}); };
    try {
      const late = n => n.closest('.bk-feet'), stroke = async p => {
        const ms = drawMs(p);
        if (p.style.opacity === '0') return run(p, [{ opacity: 0 }, { opacity: 1 }], ms);
        const anim = p.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: ms * pace, easing: p.classList.contains('bk-curve') ? 'linear' : 'ease-out', fill: 'forwards' });
        pencil?.(p, anim, ms * pace);
        await anim.finished.catch(() => {});
      };
      for (const p of draws) {
        if (!alive()) return;                 // 설명을 멈췄으면 나머지는 바로 다 보이게 (아래 finally)
        if (late(p)) continue;
        await stroke(p);
        if (p.closest('.bk-axes')) fades.filter(n => n.closest('.bk-axes, .bk-ticks, .bk-ticks-lbl')).forEach(n => run(n, [{ opacity: 0 }, { opacity: 1 }], 350));
      }
      // 점은 찍고, 색칠은 로봇 연필이 지그재그로 칠하며, 이름표는 획을 따라 쓴다
      const write = async n => { n.style.opacity = ''; await ink(n, fadeMs(n) * pace); };
      for (const n of pops) if (alive()) { if (ink && isText(n)) { await write(n); continue; } visit?.(n, 260 * pace); await run(n, [{ opacity: 0, transform: 'scale(.2)', transformOrigin: 'center', transformBox: 'fill-box' }, { opacity: 1, transform: 'scale(1)', transformOrigin: 'center', transformBox: 'fill-box' }], 260); }
      for (const n of root.querySelectorAll('.bk-feet > *')) if (alive()) {   // 점을 찍고 → 축까지 내려 긋고 → 그 아래에 이름 → 간격
        if (!isText(n)) await stroke(n); else if (ink) await write(n); else await run(n, [{ opacity: 0 }, { opacity: 1 }], fadeMs(n));
      }
      for (const n of fades) if (alive() && !late(n) && !n.closest('.bk-axes, .bk-ticks, .bk-ticks-lbl')) {
        if (ink && isText(n)) { await write(n); continue; }
        if (n.classList.contains('bk-shade')) {
          const b = brushes.get(n);
          if (svg && b && pencil) {
            const id = 'bk-m' + (++maskUid) + Math.random().toString(36).slice(2, 6);
            const mk = el('mask', { id, maskUnits: 'userSpaceOnUse', x: -40, y: -40, width: W + 80, height: 2 * H0 });
            const q = el('path', { d: b.d, fill: 'none', stroke: '#fff', 'stroke-width': b.w.toFixed(1), 'stroke-linecap': 'round', 'stroke-linejoin': 'round', pathLength: 1 });
            q.style.strokeDasharray = '1'; q.style.strokeDashoffset = '1';
            mk.append(q); svg.append(mk); tmpMasks.push(mk);
            n.style.opacity = ''; n.setAttribute('mask', `url(#${id})`);
            const ms = fadeMs(n) * pace;
            const anim = q.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: Math.max(1, ms), easing: 'linear', fill: 'forwards' });
            pencil(q, anim, ms);
            await anim.finished.catch(() => {});
            n.removeAttribute('mask'); mk.remove();
            continue;
          }
          await run(n, [{ opacity: 0 }, { opacity: .18 }], fadeMs(n));
          continue;
        }
        visit?.(n, fadeMs(n) * pace);
        await run(n, [{ opacity: 0 }, { opacity: 1 }], fadeMs(n));
      }
      for (const n of sweeps) if (alive()) await playSweep(svg, n, { pace, pencil, visit, ink, pen, talk, alive });
    } finally {
      sweeps.forEach(n => { n.style.visibility = ''; });
      // 끝나면(또는 멈추면) 애니메이션 흔적과 임시 마스크를 지워 저장되는 그림이 깨끗하게
      draws.forEach(p => { p.getAnimations().forEach(a => a.cancel()); p.style.strokeDasharray = ''; p.style.strokeDashoffset = ''; p.style.opacity = ''; });
      [...fades, ...pops].forEach(n => { n.getAnimations().forEach(a => a.cancel()); n.style.opacity = ''; n.removeAttribute('mask'); });
      tmpMasks.forEach(m => m.remove());
    }
  }

  // ── 3. 표 (증감표·부호표·값 표) ──────────────────────────────────────────────────────
  const ARROWS = { '↗': 'up', '↘': 'down', '→': 'flat', '↑': 'up', '↓': 'down', '/': 'up', '\\': 'down' };
  // 경우마다 정한 색: 첫 칸이 그래프의 이름표(k=2)와 같으면 그 줄을 그래프와 같은 색으로 쓴다. colors로 직접 정할 수도 있다 (머리글 줄은 빼고 적어도 된다)
  function rowInks(c, rows) {
    const own = [].concat(c.colors ?? []); if (own.length) return rows.map((_, i) => { const n = own[own.length < rows.length ? i - 1 : i]; return PALETTE[n] && n !== 'black' ? PALETTE[n] : null; });
    const bare = s => String(s ?? '').replace(/<[^>]+>|[\s${}\\]/g, '').replace(/−/g, '-'), tone = new Map();
    for (const t of typeof document === 'undefined' ? [] : document.querySelectorAll('#board svg :is(.bk-flabel, .bk-plabel:not(.bk-foot))')) { const f = t.getAttribute('fill') || ''; if (/^#/.test(f) && f !== PALETTE.gray && f !== PALETTE.black) tone.set(bare(t.textContent), f); }
    const ink = rows.map((r, i) => (i && /[=<>≤≥]/.test(r[0] ?? '') && tone.get(bare(r[0]))) || null), got = ink.filter(Boolean);
    return got.length > 1 && new Set(got).size > 1 ? ink : rows.map(() => null);
  }
  function renderTable(c, renderMath) {
    const rows = (Array.isArray(c.rows) ? c.rows : []).filter(Array.isArray).slice(0, 8).map(r => r.slice(0, 12)), inks = rowInks(c, rows), cases = inks.filter(Boolean).length > 1;
    const t = document.createElement('table');
    t.className = 'bk-table' + (c.kind === 'plain' ? ' bk-plain' : '');
    rows.forEach((r, ri) => {
      const tr = document.createElement('tr');
      r.forEach((cell, ci) => {
        const td = document.createElement(ri === 0 || ci === 0 ? 'th' : 'td');
        const raw = String(cell ?? '').trim();
        if (ARROWS[raw] && ci > 0) {
          td.innerHTML = `<span class="bk-arrow bk-${ARROWS[raw]}" aria-label="${raw === '↗' || raw === '↑' ? '증가' : raw === '→' ? '일정' : '감소'}"><svg viewBox="0 0 40 28"><path d="${ARROWS[raw] === 'up' ? 'M6 23 34 5' : ARROWS[raw] === 'down' ? 'M6 5 34 23' : 'M5 14H35'}"/><path d="${ARROWS[raw] === 'up' ? 'M24 4.5 34 5 30 14' : ARROWS[raw] === 'down' ? 'M30 14 34 23 24 23.5' : 'M27 8 35 14 27 20'}"/></svg></span>`;
        } else {
          // 허용: <br>, $수식$, 짧은 글자. 나머지 태그는 글자로
          td.innerHTML = raw.split(/<br\s*\/?>/i).map(part => (window.MendKit ? window.MendKit.text(part) : part).replace(/[&<>]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]))).map(t => window.MendKit?.tiny(t) ?? t).join('<br>');
        }
        if (/극대|극댓값|max|máx|極大|cực đại/i.test(raw)) td.classList.add('bk-max');
        if (/극소|극솟값|min|mín|極小|cực tiểu/i.test(raw)) td.classList.add('bk-min');
        tr.append(td);
      });
      if (inks[ri]) { tr.dataset.ink = inks[ri]; tr.style.color = inks[ri]; }
      if (inks[ri] && cases) { const td = document.createElement('td'); td.className = 'bk-ok'; td.innerHTML = '<span class="bk-arrow"><svg viewBox="0 0 40 28"><path d="M8 15 16 24 33 4"/></svg></span>'; tr.append(td); }      // 정리한 경우마다 ✓
      t.append(tr);
    });
    renderMath?.(t);
    return t;
  }
  async function animateTable(t, { pace = 1, visit, ink, alive = () => true } = {}) {
    const cells = [...t.querySelectorAll('th, td')];
    // 눈에 보이는 글자만 센다 (수식 뒤에 숨은 원문까지 세면 한 칸에 1초 가까이 걸렸다)
    const cost = c => Math.min(1600, 180 + 200 * Math.max(1, (c.textContent || '').trim().length - [...c.querySelectorAll('.katex-mathml')].reduce((a, n) => a + n.textContent.length, 0)));
    if (typeof pace === 'function') pace = pace(300 + cells.reduce((a, c) => a + cost(c), 0));
    t.classList.add('bk-drawing');
    cells.forEach(c => { c.style.opacity = '0'; });
    await t.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300 * pace }).finished.catch(() => {});
    try {
      for (const c of cells) {
        if (!alive()) return;
        if (ink) { c.style.opacity = ''; await ink(c, cost(c) * pace); continue; }   // 연필이 칸마다 옮겨 가며 획을 따라 쓴다
        visit?.(c, cost(c) * pace);
        await c.animate([{ opacity: 0, clipPath: 'inset(0 100% 0 0)' }, { opacity: 1, clipPath: 'inset(0 0 0 0)' }],
          { duration: cost(c) * pace, easing: 'ease-out', fill: 'forwards' }).finished.catch(() => {});
        c.style.opacity = '';
      }
    } finally {
      cells.forEach(c => { c.getAnimations().forEach(a => a.cancel()); c.style.opacity = ''; });
      t.classList.remove('bk-drawing');
    }
  }

  // ── 4. 긴 수식·글자가 칠판 밖으로 잘리지 않게 맞추기 ─────────────────────────────────
  // 긴 등식을 선생님처럼 "=" 앞에서 줄을 바꿔 쓴다:  A = B = C  →  A = B \\ = C (등호끼리 줄 맞춤)
  function splitAtEquals(tex, lhsAlone = false) {
    if (/\\begin\{|\\\\/.test(tex)) return null;          // 이미 여러 줄이면 손대지 않는다
    const parts = []; let depth = 0, lr = 0, last = 0;
    for (let i = 0; i < tex.length; i++) {
      const ch = tex[i];
      if (ch === '\\') {
        if (tex.startsWith('\\left', i) && !/[a-zA-Z]/.test(tex[i + 5] || '')) lr++;
        else if (tex.startsWith('\\right', i) && !/[a-zA-Z]/.test(tex[i + 6] || '')) lr--;
        else if (tex[i + 1] === '{') lr++;                // 집합 기호 \{ … \} 안의 = 는 나누지 않는다
        else if (tex[i + 1] === '}') lr--;
        i++; continue;                                     // \{ \} \= 같은 이스케이프 건너뛰기
      }
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
      else if (ch === '=' && depth === 0 && lr === 0) { parts.push(tex.slice(last, i)); last = i + 1; }
    }
    parts.push(tex.slice(last));
    if (parts.length < 3 || parts.some(x => !x.trim())) return null;   // 등호가 2개 이상일 때만
    if (parts.some(x => /,|\\(?:q?quad|text|Rightarrow|Longrightarrow|implies|iff|Leftrightarrow|therefore)(?![a-zA-Z])/.test(x.replace(/\{[^{}]*\}|\([^()]*\)/g, '')))) return null;   // "x=1, y=2"처럼 식이 여럿이면 등호가 아니라 식 사이에서 끊는다 (breakTex)
    if (lhsAlone)   // 좌변도 길면: 좌변을 한 줄에 쓰고, 그 아래로 = 를 한 칸 들여 줄줄이
      return '\\begin{aligned}&' + parts[0] + '\\\\&\\quad=' + parts.slice(1).join('\\\\&\\quad=') + '\\end{aligned}';
    return '\\begin{aligned}' + parts[0] + '&=' + parts.slice(1).join('\\\\&=') + '\\end{aligned}';
  }

  // ── 긴 식을 줄 바꿔 쓰기 ──
  // 사람은 식이 길면 글씨를 줄이지 않고 줄을 바꾼다: 설명(\\quad 뒤) → 등호·부등호·화살표 → 더하기·빼기 → 곱하기 순으로 끊고, 이어지는 줄은 등호에 맞추거나 조금 들여 쓴다.
  // width(식) = 한 줄로 썼을 때의 폭(px), avail = 쓸 수 있는 폭
  const REL = /^(?::=|=|<|>|\\(?:leq?|geq?|leqslant|geqslant|neq?|approx|equiv|sim|cong|propto|coloneqq)(?![a-zA-Z]))/;
  const ARROW = /^\\(?:Rightarrow|Longrightarrow|implies|iff|Leftrightarrow|Longleftrightarrow|therefore|because|longrightarrow)(?![a-zA-Z])/;   // 다음 식으로 넘어가는 기호: 여기가 가장 자연스러운 줄바꿈
  function bars(tex) {   // 묶음 밖에서 짝이 맞는 절댓값 막대 |…| 의 자리들 (짝이 안 맞거나 f(x)|_{x=1} 같은 막대는 뺀다)
    const at = []; let d = 0;
    for (const m of tex.matchAll(/\\(?:left|right)\s*(?:\\[a-zA-Z]+|\\[\s\S]|[\s\S])?|\\[a-zA-Z]+|\\[\s\S]|[\s\S]/g)) {
      const t = m[0];
      if (/^\\left/.test(t) || /^\\(?:begin|lvert|lVert)$/.test(t) || /^[{([]$/.test(t)) d++; else if (/^\\right(?![a-z])/.test(t) || /^\\(?:end|rvert|rVert)$/.test(t) || /^[})\]]$/.test(t)) d = Math.max(0, d - 1);
      else if (!d && (t === '|' || t === '\\|' || t === '\\vert' || t === '\\Vert') && !(at.length % 2 === 0 && /^\s*_/.test(tex.slice(m.index + t.length)))) at.push(m.index);
    }
    return new Set(at.length % 2 ? [] : at);
  }
  function atoms(tex, deep = false) {   // 묶음 밖에서 끊을 수 있는 자리마다 자른 조각 [{ t, p: 끊는 값(작을수록 먼저), rel, q }]
    const out = [{ t: '', p: 0 }], bar = bars(tex); let d = 0, abs = false;   // abs: |…| 안에서는 끊지 않는다
    const next = (p, o = {}) => { if (out.at(-1).t.trim() || out.length === 1 && o.q) out.push({ t: '', p, ...o }); else Object.assign(out.at(-1), { p: Math.min(p, out.at(-1).p), ...o }); };
    for (let i = 0; i < tex.length;) {
      const rest = tex.slice(i), c = /^\\([a-zA-Z]+|[\s\S]?)/.exec(rest), prev = out.map(a => a.t).join('').trimEnd();
      if (d === 0 && !abs) {
        const q = /^(?:\\q?quad(?![a-zA-Z])\s*|\\[ ;]\s*(?=\\text))+/.exec(rest); if (q) { next(1, { q: true, s: q[0].trim() + ' ' }); i += q[0].length; continue; }
        if (prev && /^\\text\s*\{\s*(?:또는|그리고|이고|또|or|and|または|かつ|或|且|hoặc|và|atau|dan|ou?|[ey])\s*\}/.test(rest)) next(3, { q: true });      // "A = 0 / 또는 B = 0"
        const w = ARROW.exec(rest); if (w) { if (prev) next(1, { q: true }); out.at(-1).t += w[0]; i += w[0].length; continue; }
        const r = REL.exec(rest); if (r) { if (prev && !/(?:[=<>^_(]|\\(?:leq?|geq?|not))$/.test(prev)) next(2, { rel: true, r: true }); out.at(-1).t += r[0]; i += r[0].length; continue; }
        if (/^(?:[+\-−]|\\[pm][mp](?![a-zA-Z]))/.test(rest)) { const bin = prev && !/(?:[=<>+\-−^_(,|]|\\[a-zA-Z]+)$/.test(prev) || /\\(?:right|end\{\w+\}|prime|pi|theta|alpha|beta|gamma|delta|mu|lambda|omega|cdots|ldots|infty)$/.test(prev); if (bin) next(14, { pm: true }); const m = /^(?:[+\-−]|\\[pm][mp])/.exec(rest)[0]; out.at(-1).t += m; i += m.length; continue; }
        if (/^\\(?:times|cdot|div)(?![a-zA-Z])/.test(rest) && prev) next(20);
        if (deep && /^\\text\s*\{/.test(rest) && /\\text\s*\{[^{}]*\s\}$/.test(out.map(a => a.t).join(''))) next(12);
        if (rest[0] === ',') { out.at(-1).t += ','; next(4); i++; continue; }
      }
      if (bar.has(i)) abs = !abs;
      if (c) {
        if (/^(left|begin)$/.test(c[1]) || c[1] === '{') d++; else if (/^(right|end)$/.test(c[1]) || c[1] === '}') d--;
        let m = c[0]; if (/^(left|right)$/.test(c[1])) m += /^\s*(?:\\[a-zA-Z]+|\\[\s\S]|[\s\S])?/.exec(rest.slice(m.length))[0]; if (/^(begin|end)$/.test(c[1])) m += /^\s*(?:\{[^{}]*\})*/.exec(rest.slice(m.length))[0];
        out.at(-1).t += m; i += m.length; continue;
      }
      if (rest[0] === '{' || !deep && /[([]/.test(rest[0])) d++; else if (rest[0] === '}' || !deep && /[)\]]/.test(rest[0])) d = Math.max(0, d - 1);
      out.at(-1).t += rest[0]; i++;
    }
    const A = out.filter(a => a.t.trim());
    // "x=1, y=2"처럼 식이 여럿이면 쉼표·화살표에서 끊고, 둘째 식부터의 등호 앞에서는 되도록 끊지 않는다
    const hasRel = (i, step) => { for (let j = i; j >= 0 && j < A.length; j += step) { if (A[j].rel) return true; if (step > 0 ? j > i && (A[j].q || A[j].p === 4) : A[j].q || A[j].p === 4) return false; } return false; };
    let later = false;
    A.forEach((a, i) => {
      if (i && a.p === 4) { if (hasRel(i, 1) && hasRel(i - 1, -1)) { a.p = .5; a.q = later = true; } }
      else if (i && a.q && hasRel(i, 1)) later = true;
      if (a.rel && later) { a.p = 16; a.rel = false; }
    });
    return A;
  }
  function wrapRow(row, width, avail, em, force = 0) {   // 한 줄 → 여러 줄 ['A &= B', '&\\quad + C', …]
    const a = wrapWith(atoms(row), width, avail, em, force); if (a && a.c < 100) return a.lines;
    const words = row.replace(/\\text\s*\{([^{}$]*)\}/g, (m, x) => (x.trim().split(/\s+/).length < 3 ? m : x.split(/(?<=\s)(?=\S)/).map(y => `\\text{${y}}`).join('')));   // 긴 설명은 낱말 사이에서
    const b = wrapWith(atoms(words, true), width, avail, em, force);                       // 괄호 ( ) 안에서도 끊어 본다
    return (b && (!a || b.c + 15 < a.c) ? b : a)?.lines || null;
  }
  function wrapWith(A, width, avail, em, force) {
    const n = A.length; if (n < 2) return null;
    const w = A.map(a => width(a.t)), sum = (i, j) => { let s = 0; for (let k = i; k < j; k++) s += w[k] + (k > i ? em * (A[k].s ? 1 : .28) : 0); return s; }, r0 = A.findIndex(a => a.rel);
    let best = null;
    for (const mode of ['rel', 'indent']) {
      if (mode === 'rel' && r0 < 1) continue;
      const lhs = mode === 'rel' ? Math.max(force, sum(0, r0)) : 0; if (mode === 'rel' && lhs > avail * .5) continue;
      const D = Array(n + 1).fill(null); D[0] = { c: 0, from: -1 };
      for (let i = 0; i < n; i++) if (D[i]) for (let j = i + 1; j <= n; j++) {
        if (i === 0 && mode === 'rel' && j <= r0) continue;               // 첫 줄에는 등호까지는 쓴다
        const pad = i === 0 ? 0 : mode === 'rel' ? lhs + (A[i].rel ? 0 : em) : em, W = sum(i, j) + pad + (i === 0 && mode === 'rel' ? lhs - sum(0, r0) : 0), over = Math.max(0, W / avail - 1);
        let mid = 0; if (j < n && A[j].pm) for (let k = i + 1; k < j; k++) if (A[k].r && !(i === 0 && k === r0)) mid = 14;   // "… = 2 / - 2(…)"처럼 등호 바로 뒤에서 끊기지 않게
        const c = D[i].c + (i ? 10 + A[i].p : 0) + mid + over * 400 + (j === n && i && sum(i, j) < em * 1.6 ? 6 : 0);
        if (!D[j] || c < D[j].c) D[j] = { c, from: i };
      }
      const cut = []; for (let j = n; j > 0; j = D[j].from) cut.unshift([D[j].from, j]);
      if (cut.length < 2) continue;
      const put = (i, j) => A.slice(i, j).map((a, k) => (k && a.s || '') + a.t).join('');
      const lines = cut.map(([i, j]) => i === 0 ? (mode === 'rel' ? `${put(0, r0)}&${put(r0, j)}` : `&${put(0, j)}`) : `&${mode === 'rel' && A[i].rel ? '' : '\\quad '}${A[i].rel || !/^[+\-−]/.test(A[i].t.trim()) ? '' : '{}'}${put(i, j)}`);
      if (!best || D[n].c + (mode === 'indent' ? 3 : 0) < best.c) best = { c: D[n].c + (mode === 'indent' ? 3 : 0), lines };
    }
    return best;
  }
  function breakTex(tex, width, avail, em = 20) {
    if (/\\tag\b/.test(tex)) return null;
    let t = tex.trim(), box = false;
    const b = /^\\boxed\s*\{([\s\S]*)\}$/.exec(t); if (b && topLevel(b[1])) { t = b[1].trim(); box = true; avail -= em * .8; }
    const env = /^\\begin\{(aligned|align\*?|gathered|split)\}([\s\S]*)\\end\{\1\}$/.exec(t);
    const rows = env && !/\\begin\{\1\}/.test(env[2]) ? (window.MendKit?.topSplit(env[2], /^\\\\(?:\[[^\]]*\])?/).map(r => r.t.trim()).filter(Boolean) || []) : [t];
    const lhs = env ? Math.max(0, ...rows.map(r => r.split(/(?<!\\)&/)).filter(c => c.length === 2 && c[0].trim()).map(c => width(c[0]))) : 0;
    let changed = false;
    const out = rows.flatMap(r => {
      const plain = noAmp(r), own = /^\s*&/.test(r) ? lhs : 0;
      if (width(plain) + own <= avail) return [rows.length > 1 || r.includes('&') ? r : '&' + r];
      const L = wrapRow(plain, width, avail - own, em, own ? 0 : lhs); if (!L) return [r.includes('&') ? r : '&' + r];
      changed = true;
      return own ? L.map((x, i) => (i ? '&\\quad ' + noAmp(x).replace(/^\\quad /, '') : '&' + noAmp(x))) : L;
    });
    if (!changed) return null;
    const multi = `\\begin{aligned}${out.join('\\\\')}\\end{aligned}`;
    return box ? `\\boxed{${multi}}` : multi;
  }
  const noAmp = r => (window.MendKit ? window.MendKit.topSplit(r, /^&/).map(x => x.t).join('') : r);   // 줄 맞춤 표시(&)만 뺀다. cases 같은 안쪽 묶음의 &는 그대로
  const topLevel = s => { let d = 0; for (let i = 0; i < s.length; i++) { if (s[i] === '\\') i++; else if (s[i] === '{') d++; else if (s[i] === '}' && --d < 0) return false; } return d === 0; };

  // 수식이 실제로 차지하는 폭: 글자 덩어리(.base)들의 오른쪽 끝까지 (줄여 쓴 글씨 크기와 상관없이 지금 보이는 폭)
  const zoomed = n => (n.closest?.('#boardFit') ? window.BigBoard?.scale() ?? 1 : 1);   // 말하는 동안 통째로 확대된 칠판: 잰 폭을 원래 크기로 되돌린다
  const rawWidth = n => (n ? n.getBoundingClientRect().width / zoomed(n) : 0);
  function mathWidth(d, k) {
    const z = zoomed(d), x0 = d.getBoundingClientRect().left, off = d.scrollLeft - d.clientLeft;
    let right = 0;
    k.querySelectorAll('.katex-html .base').forEach(b => { right = Math.max(right, (b.getBoundingClientRect().right - x0) / z + off); });
    return Math.ceil(Math.max(right, k.scrollWidth));
  }
  // 식 하나를 host 안에 쓴다: 한 줄로 안 들어가면(7% 넘게 줄여야 하면) 줄을 바꿔 써 보고, 가장 덜 줄어드는 모양을 남긴다. 돌려주는 값: 들어가는 비율(1이면 그대로)
  function writeFit(host, tex, { display = true, avail = 0, minScale = 0.62 } = {}) {
    const put = t => window.katex.render(t, host, { displayMode: display, throwOnError: false });
    const measure = () => { const d = display ? host.querySelector('.katex-display') : null; if (d) return fitDisplay(d, minScale, avail); const k = host.querySelector('.katex'), need = rawWidth(k); return avail > 0 && need > avail + 1 ? avail / need : 1; };
    if (host.dataset.split || !host.querySelector('.katex')) put(tex);
    delete host.dataset.split;
    let best = { r: measure(), t: tex }, now = tex;
    if (best.r >= 0.93) return best.r;
    const rawRoom = display ? host.querySelector('.katex-display')?.clientWidth || 0 : 0;
    const room = display ? (avail > 0 && rawRoom > 0 ? Math.min(rawRoom, avail) : (rawRoom || avail)) : avail;
    const probe = document.createElement('div'); probe.style.cssText = 'position:absolute;visibility:hidden;left:0;top:0;white-space:nowrap;width:max-content';
    host.append(probe);
    const seen = new Map(), width = t => { if (!seen.has(t)) { window.katex.render(`\\displaystyle ${t}`, probe, { displayMode: false, throwOnError: false }); seen.set(t, rawWidth(probe.querySelector('.katex')) || 0); } return seen.get(t); };
    width('x'); const em = parseFloat(getComputedStyle(probe.querySelector('.katex') || probe).fontSize) || 24;
    const tries = [splitAtEquals(tex, false), splitAtEquals(tex, true), room > 0 ? breakTex(tex, width, room, em) : null, room > 0 ? breakTex(tex, width, room * .92, em) : null];
    probe.remove();
    for (const t of tries) {
      if (!t) continue;
      put(t); now = t;
      const r = measure();
      if (r > best.r + .02) best = { r, t };
      if (r >= 0.93) break;     // 거의 안 줄여도 들어가면 이 모양으로
    }
    if (now !== best.t) { put(best.t); measure(); }
    if (best.t !== tex) host.dataset.split = '1';
    return best.r;
  }

  function fitDisplay(d, minScale, maxAvail = 0) {
    const k = d.querySelector(':scope > .katex') || d.querySelector('.katex');
    if (!k) return 1;
    k.style.fontSize = '';
    const rawAvail = d.clientWidth;
    const avail = maxAvail > 0 && rawAvail > 0 ? Math.min(rawAvail, maxAvail) : (rawAvail || maxAvail);
    const need = mathWidth(d, k);
    fitDisplay.last = `${need}/${avail}`;
    if (!(avail > 0 && need > avail + 1)) { d.classList.remove('bk-scroll'); return 1; }
    // 글씨 크기는 지금 실제 크기(px)에 비율을 곱해 정한다 (% 로 주면 KaTeX 기본 1.21em과 섞여 엉뚱해진다)
    const base = parseFloat(getComputedStyle(k).fontSize) || 20;
    let px = Math.max(minScale, avail / need * 0.96) * base;
    for (let i = 0; i < 3; i++) {
      k.style.fontSize = px.toFixed(2) + 'px';
      const w = mathWidth(d, k);
      if (w <= avail + 1 || px <= minScale * base + 0.01) break;
      px = Math.max(minScale * base, px * (avail / w) * 0.96);
    }
    d.classList.toggle('bk-scroll', mathWidth(d, k) > d.clientWidth + 4);
    fitDisplay.last += ` →${(px / base).toFixed(2)}`;
    return avail / need;
  }

  function contentWidth(el) {
    const cs = getComputedStyle(el);
    return el.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
  }

  // ── 4. 긴 수식·글자가 칠판 밖으로 잘리지 않게 맞추기 ─────────────────────────────────
  // 긴 식은 먼저 사람처럼 줄을 바꾸고(writeFit), 더는 끊을 데가 없을 때만 그 줄을 조금 작게(최소 62%),
  // 그래도 넘치면 옆으로 밀어 볼 수 있게 표시한다.
  // 본판(#main)에 쓸 때 아직 옆판(#side)이 비어 있어도, 수업 중 옆판이 생기면 가운데 실선으로 나뉘며 본판 폭이 줄어든다.
  // 2열이 될 수 있는 넓은 화면(>=781px)에서는 미리 2열 기준 본판 폭을 계산해 수식·표가 실선에 잘리지 않게 맞춘다.
  function predictedMainRoom(item) {
    const col = item.closest('#main, .ps-main');
    if (!col) return 0;
    const board = col.parentElement;
    if (!board || board.querySelector('.sk-excelboard')) return 0;
    const side = board.querySelector(':scope > #side, :scope > .ps-side');
    if (!side || side.children.length > 0) return 0;
    const bw = board.clientWidth;
    if (bw < 781) return 0;
    const bcs = getComputedStyle(board);
    const inner = bw - (parseFloat(bcs.paddingLeft) || 0) - (parseFloat(bcs.paddingRight) || 0);
    const gap = parseFloat(bcs.columnGap) || 28;
    const usable = inner - gap;
    if (usable <= 260) return 0;
    const sideW = Math.max(260, usable * (1 / 2.15));
    const mainW = Math.max(220, usable - sideW);
    const ics = getComputedStyle(item);
    return Math.max(180, Math.floor(mainW - (parseFloat(ics.paddingLeft) || 0) - (parseFloat(ics.paddingRight) || 0) - 8));
  }

  function fitBoard(item) {
    if (!item || !item.isConnected) return;
    const cap = predictedMainRoom(item);
    const tex = item.dataset.tex;
    if (tex && window.katex) {
      // 화면 폭이 바뀌면 원래 한 줄 식부터 다시 맞춰 본다
      const r = writeFit(item, tex, { avail: cap });
      if (window.TUTOR_DEV) item.title = `fit ${r.toFixed(2)} [${fitDisplay.last}]`;
      return;
    }
    if (!item.querySelector('table')) item.style.fontSize = '';
    // 글 카드 속 식: $$…$$ 와, 카드보다 긴 $…$ 도 글씨를 줄이기 전에 줄부터 바꿔 본다
    if (window.katex) for (const k of item.querySelectorAll('.katex')) {
      const d = k.parentElement?.classList.contains('katex-display') ? k.parentElement : null, host = (d || k).parentElement;
      if (!host || host === item || host.closest('table') || host.childElementCount !== 1) continue;
      const src = host.dataset.tex || k.querySelector('annotation[encoding="application/x-tex"]')?.textContent; if (!src) continue;
      if (d) { host.dataset.tex = src; writeFit(host, src, { avail: cap }); continue; }
      if (host.dataset.split) { window.katex.render(src, host, { displayMode: false, throwOnError: false }); delete host.dataset.split; }
      const rawRoom = contentWidth(item);
      const room = cap > 0 && rawRoom > 0 ? Math.min(rawRoom, cap) : (rawRoom || cap);
      const wide = rawWidth(host.querySelector('.katex'));
      if (room > 0 && wide > room + 1) { host.dataset.tex = src; writeFit(host, src, { display: false, avail: room }); }
    }
    // 증감표가 칸이 많아 넘치면 표 글씨를 줄인다 (그래도 넘치면 옆으로 밀어 보기)
    const tb = item.querySelector(':scope > table.bk-table');
    if (tb) {
      tb.style.fontSize = ''; tb.classList.remove('bk-tight');
      const rawAvail = contentWidth(item);
      const avail = cap > 0 && rawAvail > 0 ? Math.min(rawAvail, cap) : (rawAvail || cap);
      let s = 0.92;
      const shrink = floor => { for (let i = 0; i < 5 && avail > 0 && tb.scrollWidth > avail + 1 && s > floor; i++) {
        s = Math.max(floor, s * (avail / tb.scrollWidth) * 0.97);   // 테두리처럼 안 줄어드는 부분이 있어 몇 번 나눠 맞춘다
        tb.style.fontSize = (s * 100).toFixed(1) + '%';
      } };
      shrink(0.7);
      // 칸이 아주 많으면 글씨를 더 줄이기 전에 칸 여백부터 좁힌다 (선생님도 칸을 촘촘히 긋는다)
      if (avail > 0 && tb.scrollWidth > avail + 1) { tb.classList.add('bk-tight'); s = 0.92; tb.style.fontSize = ''; shrink(0.6); }
      if (window.TUTOR_DEV) item.title = `tbl ${tb.scrollWidth}/${avail} s${s.toFixed(2)} item${item.clientWidth}/${item.scrollWidth}`;
      return;
    }
    // 글자 카드 안의 짧은 수식이 넘칠 때: 카드 글씨를 살짝 줄인다
    if (!item.querySelector('.katex-display, svg, table, img')) {
      item.style.fontSize = '';
      const avail = item.clientWidth, need = item.scrollWidth;
      // %는 부모 글씨 기준이라 칠판 글씨(최대 30px)가 11px까지 작아지던 문제 → 지금 글씨 크기에 곱한다
      if (avail > 0 && need > avail + 1) item.style.fontSize = (parseFloat(getComputedStyle(item).fontSize) * Math.max(0.72, avail / need)).toFixed(1) + 'px';
    }
  }

  // 판서 카드 속 분수는 손으로 쓰듯 크게: \frac → \dfrac. 지수·첨자 안, 분수 속 분수는 그대로 둔다
  function bigFrac(tex) {
    if (!/\\frac\b/.test(tex)) return tex;
    let out = '', i = 0, depth = 0;
    const script = [];   // 지수/첨자·분수 그룹이 시작된 깊이들
    let pendScript = false, pendFrac = 0;
    while (i < tex.length) {
      const ch = tex[i];
      if (ch === '\\') {
        const m = /^\\([a-zA-Z]+|.)/.exec(tex.slice(i)); const name = m[1];
        if (name === 'frac' && !script.length && !pendScript) { out += '\\dfrac'; pendFrac = 2; i += m[0].length; continue; }
        if (name === 'frac' || name === 'dfrac' || name === 'tfrac') pendFrac = 2;
        out += m[0]; i += m[0].length; continue;
      }
      if (ch === '^' || ch === '_') { pendScript = true; out += ch; i++; continue; }
      if (ch === '{') { depth++; if (pendScript || pendFrac > 0) script.push(depth); if (pendFrac > 0) pendFrac--; pendScript = false; out += ch; i++; continue; }
      if (ch === '}') { if (script.at(-1) === depth) script.pop(); depth--; out += ch; i++; continue; }
      if (pendScript && !/\s/.test(ch)) pendScript = false;
      out += ch; i++;
    }
    return out;
  }

  // ── 2-B. 버튼 없는 직접 조작(2D 슬라이더) & 돌려 보는 3D 입체·곡면 그래프 ───────────────────
  function buildSliderPanel(sliders, env, readout, onUpdate) {
    const box = document.createElement('div');
    box.className = 'bk-ctrl';
    let roEl = null;
    if (readout) {
      roEl = document.createElement('div');
      roEl.className = 'bk-readout';
      roEl.textContent = prettyLabel(evalLabel(readout, env));
      box.append(roEl);
    }
    const inputs = [], vals = [];
    const sync = () => {
      sliders.forEach((s, i) => { inputs[i].value = String(env[s.name]); vals[i].textContent = fmt(env[s.name]); });
      if (roEl) roEl.textContent = prettyLabel(evalLabel(readout, env));
      onUpdate();
    };
    sliders.forEach(s => {
      const row = document.createElement('label'); row.className = 'bk-sl-row';
      const hd = document.createElement('span'); hd.className = 'bk-sl-hd';
      const lb = document.createElement('span'); lb.className = 'bk-sl-lbl'; lb.textContent = prettyLabel(s.label);
      const vl = document.createElement('span'); vl.className = 'bk-sl-val'; vl.textContent = fmt(env[s.name]);
      vl.title = '더블클릭하면 처음 값으로 돌아가요';
      hd.append(lb, vl);
      const inp = document.createElement('input');
      inp.type = 'range'; inp.className = 'bk-sl-rng';
      inp.min = String(s.min); inp.max = String(s.max); inp.step = String(s.step); inp.value = String(env[s.name]);
      inp.addEventListener('pointerdown', e => { e.stopPropagation(); });
      inp.addEventListener('input', e => { e.stopPropagation(); env[s.name] = +inp.value; vl.textContent = fmt(env[s.name]); if (roEl) roEl.textContent = prettyLabel(evalLabel(readout, env)); onUpdate(); });
      // 버튼 없이 값/이름표를 더블클릭(또는 더블탭)하면 처음 값으로 복귀
      const resetOne = e => { e.stopPropagation(); env[s.name] = s.value; sync(); };
      hd.addEventListener('dblclick', resetOne);
      let lastTap = 0;
      hd.addEventListener('pointerup', e => {
        if (e.pointerType === 'mouse') return;
        const now = Date.now();
        if (now - lastTap < 320) { lastTap = 0; resetOne(e); } else lastTap = now;
      });
      row.append(hd, inp); box.append(row);
      inputs.push(inp); vals.push(vl);
    });
    box._sync = sync;
    return box;
  }

  function mountControls(itemEl, c, savedState = null) {
    const sliders = normSliders(c.sliders);
    if (!sliders.length) return;
    const svg = itemEl.querySelector('svg.bk-graph');
    if (!svg) return;
    const env = { ...envOf(sliders), ...(savedState?.env || {}) };
    const adds = Array.isArray(savedState?.adds) ? savedState.adds : (svg._inter?.adds || []);
    svg._inter = { base: c, sliders, env, adds };
    if (!svg._map) {
      const sp = JSON.parse(svg.dataset.spec || '{}');
      if (Number.isFinite(sp.x0)) svg._map = { sx: x => PAD.l + (x - sp.x0) / (sp.x1 - sp.x0) * (W - PAD.l - PAD.r), sy: y => boxH(sp) - PAD.b - (y - sp.y0) / (sp.y1 - sp.y0) * (boxH(sp) - PAD.t - PAD.b), s: sp };
    }
    const redraw = () => {
      svg.querySelectorAll('.bk-layer').forEach(n => n.remove());
      addLayer(svg, c, true, env);
      for (const a of svg._inter.adds) addLayer(svg, a, false, env);
      itemEl.dataset.bkInter = JSON.stringify({ base: c, adds: svg._inter.adds, env });
    };
    itemEl.querySelector(':scope > .bk-ctrl')?.remove();
    const panel = buildSliderPanel(sliders, env, c.readout, redraw); if (svg.style.getPropertyValue('--gw')) panel.style.setProperty('--gw', svg.style.getPropertyValue('--gw'));   // 막대 폭을 그래프와 같게
    const cap = itemEl.querySelector(':scope > .cap');
    if (cap) cap.before(panel); else itemEl.append(panel);
    itemEl.dataset.bkInter = JSON.stringify({ base: c, adds, env });
    if (savedState?.env) redraw();
  }

  // graph_add에서 나중에 슬라이더를 처음 붙일 때(예: 깨끗한 곡선 먼저 그린 뒤 막대 + 등분 슬라이더 도입)
  function attachSliders(itemEl, c) {
    const sliders = normSliders(c?.sliders);
    if (!sliders.length) return;
    const svg = itemEl?.querySelector('svg.bk-graph');
    if (!svg) return;
    const baseSpec = { ...(svg._baseSpec || {}), sliders: c.sliders, ...(c.readout ? { readout: c.readout } : {}) };
    const existingAdds = [...(svg._adds || [])];
    const savedEnv = svg._inter?.env ? { ...svg._inter.env } : null;
    mountControls(itemEl, baseSpec, { adds: existingAdds, ...(savedEnv ? { env: savedEnv } : {}) });
  }

  // 2D 그래프에서 AI가 말하는 영역 전체(삐져나온 오차 전체, 바깥·안쪽 차이 틈 전체, 막대 전체/특정 막대, 색칠 영역 전체)를 정확한 다각형들로 찾아 준다
  function locateGraph(svg, part, say = '') {
    if (!svg?.classList?.contains('bk-graph') || !svg._map) return null;
    const { sx, sy } = svg._map;
    if (part && typeof part === 'object' && !Array.isArray(part) && part.x != null && part.y == null) return readPath(svg, part);
    const regs = svg._regions || { shades: [], rects: [] };
    if (part && typeof part === 'object' && !Array.isArray(part) && Array.isArray(part.rect) && part.rect.length >= 4) {
      const [x0, y0, x1, y1] = part.rect.map(Number);
      if ([x0, y0, x1, y1].every(Number.isFinite)) return { kind: 'area', pts: [[sx(x0), sy(y0)], [sx(x1), sy(y0)], [sx(x1), sy(y1)], [sx(x0), sy(y1)]] };
    }
    const pStr = typeof part === 'string' ? part.trim() : '';
    const sStr = String(say || '').trim();
    const hint = (pStr + ' ' + sStr).trim();
    const allowSemantic = typeof part === 'string' || Array.isArray(part) || (part && typeof part === 'object' && !part.f);
    if (!allowSemantic || !hint) return null;

    const batches = regs.rects || [];
    const pickOuter = () => batches.find(b => /바깥|주황|orange|큰|outer/i.test(b.label + ' ' + b.color)) || batches.find(b => b.rule === 'right') || batches[0];
    const pickInner = () => batches.find(b => /안쪽|초록|green|작은|inner/i.test(b.label + ' ' + b.color)) || batches.find(b => b.rule === 'left') || batches.at(-1);
    const gapPolys = () => {
      if (batches.length < 2) return [];
      const b1 = batches[0], b2 = batches.at(-1);
      if (!b1 || !b2 || b1 === b2 || b1.bars.length !== b2.bars.length) return [];
      const out = [];
      for (let i = 0; i < b1.bars.length; i++) {
        const a = b1.bars[i], c = b2.bars[i];
        const hi = Math.max(a.h, c.h), lo = Math.min(a.h, c.h);
        if (hi - lo > 1e-4) out.push([[sx(a.xl), sy(hi)], [sx(a.xr), sy(hi)], [sx(a.xr), sy(lo)], [sx(a.xl), sy(lo)]]);
      }
      return out;
    };

    // 1) 삐져나온 오차 부분 / 바깥·안쪽 차이 틈 전체
    if (batches.length && /overhang|error|gap|삐져|튀어나|초과|오차|틈|차이|빈틈|넘치|모자라|계단\s*위/i.test(hint)) {
      const gaps = gapPolys();
      if (gaps.length && /틈|차이|사이|gap|빼면|비교/i.test(hint)) return { kind: 'areas', polys: gaps };
      const over = batches.flatMap(b => b.bars.map(x => x.overhangPoly).filter(Boolean));
      const under = batches.flatMap(b => b.bars.map(x => x.undergapPoly).filter(Boolean));
      if (/안쪽|빈틈|모자라|아래/i.test(hint) && under.length) return { kind: 'areas', polys: under };
      if (over.length) return { kind: 'areas', polys: over };
      if (under.length) return { kind: 'areas', polys: under };
      if (gaps.length) return { kind: 'areas', polys: gaps };
    }
    // 2) 직사각형 막대 전체 또는 특정 순번 막대
    if (batches.length && /rects?|막대|직사각형|사각형|바깥|안쪽|오른쪽\s*끝|왼쪽\s*끝/i.test(hint)) {
      const pickBatch = /안쪽|초록|작은|왼쪽\s*끝|left/i.test(hint) ? pickInner()
        : /바깥|주황|큰|오른쪽\s*끝|right/i.test(hint) ? pickOuter() : null;
      const ordMap = [[/첫\s*번|1\s*번|맨\s*앞/, 0], [/두\s*번|2\s*번/, 1], [/세\s*번|3\s*번/, 2], [/네\s*번|4\s*번/, 3], [/다섯\s*번|5\s*번/, 4]];
      const targetBatch = pickBatch || batches.at(-1);
      for (const [re, idx] of ordMap) {
        if (re.test(hint) && targetBatch?.bars[idx]) return { kind: 'area', pts: targetBatch.bars[idx].poly };
      }
      if (/마지막|끝\s*막대/.test(hint) && targetBatch?.bars.length) return { kind: 'area', pts: targetBatch.bars.at(-1).poly };
      if (/k\s*번/.test(hint) && targetBatch?.bars.length) return { kind: 'area', pts: targetBatch.bars[Math.floor(targetBatch.bars.length / 2)].poly };
      const polys = (pickBatch ? pickBatch.bars : batches.flatMap(b => b.bars)).map(b => b.poly).filter(Boolean);
      if (polys.length) return { kind: 'areas', polys };
    }
    // 3) 색칠된 넓이 영역 전체
    if ((regs.shades || []).length && /shade|색칠|넓이|영역|면적|곡선\s*아래/i.test(hint)) {
      const polys = regs.shades.map(s => s.poly).filter(p => p?.length >= 3);
      if (polys.length === 1) return { kind: 'area', pts: polys[0] };
      if (polys.length > 1) return { kind: 'areas', polys };
    }
    return null;
  }

  // AI가 수업 중 2D 그래프 슬라이더를 말에 맞춰 직접 부드럽게 밀어 준다 (예: {"cmd":"graph_add","id":"g1","slider":{"n":40}})
  async function slideGraph(itemEl, c, instant = false, { pace = 1, alive = () => true } = {}) {
    const svg = itemEl?.querySelector('svg.bk-graph');
    const inter = svg?._inter, sl = c?.slider;
    if (!inter || !sl || typeof sl !== 'object') return;
    const targets = {};
    if (typeof sl.name === 'string' && Number.isFinite(+sl.to)) targets[sl.name] = +sl.to;
    else for (const [k, v] of Object.entries(sl)) if (k !== 'ms' && k !== 'duration' && Number.isFinite(+v)) targets[k] = +v;
    const moves = [];
    for (const s of inter.sliders) {
      if (!(s.name in targets)) continue;
      const to = Math.max(s.min, Math.min(s.max, targets[s.name]));
      const from = Number.isFinite(inter.env[s.name]) ? inter.env[s.name] : s.value;
      moves.push({ s, from, to });
    }
    if (!moves.length) return;
    const panel = itemEl.querySelector(':scope > .bk-ctrl');
    const apply = () => {
      if (panel?._sync) panel._sync();
      else {
        svg.querySelectorAll('.bk-layer').forEach(n => n.remove());
        addLayer(svg, inter.base, true, inter.env);
        for (const a of inter.adds) addLayer(svg, a, false, inter.env);
        itemEl.dataset.bkInter = JSON.stringify({ base: inter.base, adds: inter.adds, env: inter.env });
      }
    };
    const rawMs = Math.max(400, Math.min(3200, Number(c.ms ?? sl.ms ?? 1500)));
    const pMult = typeof pace === 'function' ? pace(rawMs) : (Number(pace) || 1);
    const dur = instant ? 0 : Math.round(rawMs * pMult);
    if (dur <= 60) {
      for (const m of moves) inter.env[m.s.name] = m.to;
      apply();
      return;
    }
    const snap = (v, s) => {
      const k = Math.round((v - s.min) / s.step);
      return Math.max(s.min, Math.min(s.max, +(s.min + k * s.step).toFixed(6)));
    };
    const t0 = performance.now();
    await new Promise(resolve => {
      const step = now => {
        if (!alive() || !itemEl.isConnected) {
          for (const m of moves) inter.env[m.s.name] = m.to;
          apply();
          return resolve();
        }
        const u = Math.min(1, (now - t0) / dur);
        const e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
        let changed = false;
        for (const m of moves) {
          const val = u >= 1 ? m.to : snap(m.from + (m.to - m.from) * e, m.s);
          if (val !== inter.env[m.s.name]) { inter.env[m.s.name] = val; changed = true; }
        }
        if (changed || u >= 1) apply();
        if (u < 1) requestAnimationFrame(step);
        else resolve();
      };
      requestAnimationFrame(step);
    });
  }

  // ── 3D 입체·곡면 그래프: 자동 프레이밍 + 마우스·손가락 자유 회전 + AI 실시간 회전·3D 필기(view3d · graph3d_add) ──
  const PRESETS_3D = { iso: { yaw: 35, pitch: 24 }, top: { yaw: -90, pitch: 88 }, front: { yaw: -90, pitch: 2 }, side: { yaw: 0, pitch: 2 } };
  const hexRgb = h => {
    const s = String(h || '#1f4fd1').replace('#', ''), f = s.length === 3 ? s.replace(/./g, c => c + c) : s.padEnd(6, '0');
    return [parseInt(f.slice(0, 2), 16) || 31, parseInt(f.slice(2, 4), 16) || 79, parseInt(f.slice(4, 6), 16) || 209];
  };
  const has3DAnno = cmd => Boolean(cmd && (cmd.wipe || cmd.fresh || ['slices', 'rings', 'arrows', 'notes', 'faces', 'edges', 'vectors', 'curves', 'points'].some(k => Array.isArray(cmd[k]) && cmd[k].length)));
  function norm3DBounds(c, env, layers = []) {
    const keys = ['y', ...envKeys(env)], pts = [];
    const push3 = p => { if (Array.isArray(p) && p.length >= 3) { const a = p.map(v => evalVal(v, env)); if (a.every(Number.isFinite)) pts.push(a); } };
    const all = [c, ...layers];
    for (const src of all) {
      for (const pt of [].concat(src.points || [])) push3(pt?.at ?? [pt?.x, pt?.y, pt?.z]);
      for (const rg of [].concat(src.rings || [])) push3(rg?.at);
      for (const nt of [].concat(src.notes || [])) { push3(nt?.at); push3(nt?.to); }
      for (const e of [].concat(src.edges || [], src.vectors || [], src.arrows || [])) { push3(e?.from); push3(e?.to); }
      for (const fc of [].concat(src.faces || [])) for (const p of [].concat(fc?.pts || [])) push3(p);
    }
    let [x0, x1] = Array.isArray(c.x) && +c.x[1] > +c.x[0] ? c.x.map(Number) : [NaN, NaN];
    let [y0, y1] = Array.isArray(c.y) && +c.y[1] > +c.y[0] ? c.y.map(Number) : [NaN, NaN];
    let [z0, z1] = Array.isArray(c.z) && +c.z[1] > +c.z[0] ? c.z.map(Number) : [NaN, NaN];
    if (!Number.isFinite(x0)) { const xs = pts.map(p => p[0]); [x0, x1] = xs.length ? [Math.min(-1, ...xs) - 0.5, Math.max(1, ...xs) + 0.5] : [-2.5, 2.5]; }
    if (!Number.isFinite(y0)) { const ys = pts.map(p => p[1]); [y0, y1] = ys.length ? [Math.min(-1, ...ys) - 0.5, Math.max(1, ...ys) + 0.5] : [-2.5, 2.5]; }
    // 곡면·곡선·도형의 실제 z 범위를 항상 확인해, AI가 c.z를 너무 좁게 줘서 입체 위아래가 잘리는 일을 막는다
    const zs = pts.map(p => p[2]);
    for (const sf of [].concat(c.surfaces || [])) {
      try {
        const f = parseExpr(sf.f, keys), sx0 = sf.domain?.[0]?.[0] ?? x0, sx1 = sf.domain?.[0]?.[1] ?? x1, sy0 = sf.domain?.[1]?.[0] ?? y0, sy1 = sf.domain?.[1]?.[1] ?? y1;
        for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) {
          const v = f(sx0 + (sx1 - sx0) * i / 10, { ...env, y: sy0 + (sy1 - sy0) * j / 10 });
          if (Number.isFinite(v) && Math.abs(v) < 1e3) zs.push(v);
        }
      } catch {}
    }
    for (const src of all) {
      for (const cv of [].concat(src.curves || [])) {
        try {
          const fz = parseExpr(cv.z ?? '0', ['t', ...envKeys(env)]), [t0, t1] = Array.isArray(cv.t) ? cv.t.map(v => evalVal(v, env)) : [0, 6.283];
          for (let i = 0; i <= 20; i++) { const v = fz(0, { ...env, t: t0 + (t1 - t0) * i / 20 }); if (Number.isFinite(v) && Math.abs(v) < 1e3) zs.push(v); }
        } catch {}
      }
    }
    zs.sort((a, b) => a - b);
    const niceHi = v => { const a = Math.abs(v); if (a < 1e-6) return 0; const mag = Math.pow(10, Math.floor(Math.log10(a))), s = mag / 2; return Math.ceil(v / s - 1e-9) * s; };
    const niceLo = v => { const a = Math.abs(v); if (a < 1e-6) return 0; const mag = Math.pow(10, Math.floor(Math.log10(a))), s = mag / 2; return Math.floor(v / s + 1e-9) * s; };
    if (!Number.isFinite(z0)) {
      if (zs.length) {
        const lo = zs[Math.floor(zs.length * 0.02)], hi = zs[Math.max(0, zs.length - 1)];
        z0 = hi > 0 && lo >= 0 ? 0 : niceLo(lo); z1 = lo < 0 && hi <= 0 ? 0 : niceHi(hi);
      } else [z0, z1] = [-2, 4];
    } else if (zs.length) {
      const lo = zs[0], hi = zs[zs.length - 1];
      if (hi > z1) z1 = niceHi(hi);
      if (lo < z0) z0 = niceLo(lo);
    }
    if (z1 - z0 < 1e-4) { z0 -= 1; z1 += 1; }
    return { x0, x1, y0, y1, z0, z1 };
  }

  function renderGraph3D(c, savedState = null) {
    const sliders = normSliders(c.sliders, ['x', 'y', 'z', 't']);
    const env = { ...envOf(sliders), ...(savedState?.env || {}) };
    const p0 = PRESETS_3D[c.preset] || PRESETS_3D.iso;
    const initYaw = Number.isFinite(+c.yaw) ? +c.yaw : p0.yaw;
    const initPitch = Number.isFinite(+c.pitch) ? +c.pitch : p0.pitch;
    const state = {
      yaw: Number.isFinite(savedState?.yaw) ? savedState.yaw : initYaw,
      pitch: Number.isFinite(savedState?.pitch) ? savedState.pitch : initPitch,
      spin: !!(savedState?.spin ?? c.spin),
      env,
      layers: Array.isArray(savedState?.layers) ? savedState.layers.map(l => ({ ...l, prog: 1 })) : [],
    };
    let bounds = norm3DBounds(c, env, state.layers);
    const wrap = document.createElement('div');
    wrap.className = 'bk-3d-wrap';
    const stage = document.createElement('div');
    stage.className = 'bk-3d-stage';
    const canvas = document.createElement('canvas');
    canvas.className = 'bk-3d';
    canvas.title = '끌어서 회전 · 더블클릭하면 원래 각도로 돌아가요';
    const CW = 620, CH = 420, dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = CW * dpr; canvas.height = CH * dpr;
    stage.append(canvas);
    wrap.append(stage);

    // 어느 각도로 돌려도 3차원 입체·축·필기가 캔버스 안에 여유 있게 들어오도록 고해상도(620×420, scale=122)로 크게 맞춘다
    const cx = CW / 2, cy = CH / 2 + 16, scale = 122;
    const norm = (x, y, z) => {
      const mx = (bounds.x0 + bounds.x1) / 2, my = (bounds.y0 + bounds.y1) / 2, mz = (bounds.z0 + bounds.z1) / 2;
      const rx = Math.max(1e-6, (bounds.x1 - bounds.x0) / 2), ry = Math.max(1e-6, (bounds.y1 - bounds.y0) / 2), rz = Math.max(1e-6, (bounds.z1 - bounds.z0) / 2);
      return [(x - mx) / rx, (y - my) / ry, (z - mz) / rz];
    };

    function project(p, yawDeg, pitchDeg) {
      const yr = yawDeg * Math.PI / 180, pr = pitchDeg * Math.PI / 180;
      const cyw = Math.cos(yr), syw = Math.sin(yr), cpi = Math.cos(pr), spi = Math.sin(pr);
      const [nx, ny, nz] = norm(p[0], p[1], p[2]);
      const u = -nx * syw + ny * cyw;
      const dxy = nx * cyw + ny * syw;
      const v = nz * cpi - dxy * spi;
      const depth = dxy * cpi + nz * spi;
      const persp = 4.6 / (4.6 - depth * 0.36);
      return { X: cx + u * scale * persp, Y: cy - v * scale * persp, depth, persp, n: [nx, ny, nz] };
    }
    const toClient = (X, Y) => {
      const r = canvas.getBoundingClientRect();
      return [r.left + (X / CW) * r.width, r.top + (Y / CH) * r.height];
    };

    const ctx = canvas.getContext('2d');
    const persist = () => {
      const savedLayers = state.layers.map(({ prog, _prog, ...rest }) => rest);
      wrap.dataset.bk3d = JSON.stringify({ spec: c, state: { yaw: +state.yaw.toFixed(1), pitch: +state.pitch.toFixed(1), spin: state.spin, env: state.env, layers: savedLayers } });
    };

    let placedLabels = [], spots3d = [], livePenTip = null;
    let baseAnim = null;   // null이면 완성 상태, 애니메이션 중엔 { axes:[p,p,p], surfs:[p], done:Set, curKey, edge, hatch, p }
    let cancelAnim = null; // 사용자가 직접 캔버스를 끌면 진행 중인 그리기 애니메이션을 즉시 마무리

    function drawLabel(X, Y, text, col = '#1f2937', size = 15, hand = false, alpha = 1, reveal = 1) {
      if (!text || alpha <= 0.02 || reveal <= 0.001) return null;
      const dk = isDarkBoard();
      ctx.save();
      ctx.globalAlpha = alpha;
      const face = globalThis.LangKit?.hand ?? '"Nanum Pen Script"';
      const fs = hand ? size + 8 : size;
      ctx.font = hand ? `400 ${fs}px ${face}, "HandSym", cursive` : `600 ${fs}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
      const tw = ctx.measureText(text).width + 10, th = fs * 1.08;
      let cxL = Math.max(tw / 2 + 6, Math.min(CW - tw / 2 - 6, X));
      let cyL = Math.max(th / 2 + 6, Math.min(CH - th / 2 - 6, Y));
      // 3D 각도가 돌아갈 때 이름표끼리 겹치면 위·아래 빈자리로 살짝 비켜 준다
      const hits = (x, y) => placedLabels.some(b => Math.abs(x - b.x) < (tw + b.w) * 0.48 && Math.abs(y - b.y) < (th + b.h) * 0.46);
      if (hits(cxL, cyL)) {
        for (const dy of [-22, 22, -40, 40, -58, 58]) {
          const ny = Math.max(th / 2 + 6, Math.min(CH - th / 2 - 6, cyL + dy));
          if (!hits(cxL, ny)) { cyL = ny; break; }
        }
      }
      placedLabels.push({ x: cxL, y: cyL, w: tw, h: th });
      if (reveal < 0.999) {
        ctx.beginPath();
        ctx.rect(cxL - tw / 2 - 4, cyL - th / 2 - 6, (tw + 8) * reveal, th + 12);
        ctx.clip();
      }
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = hand ? 5 : 4;
      const paperCol = dk ? (getComputedStyle(document.getElementById('boardPane')).getPropertyValue('--paper').trim() || 'rgba(28,38,34,0.92)') : 'rgba(255,252,244,0.95)';
      ctx.strokeStyle = paperCol;
      ctx.lineJoin = 'round';
      ctx.strokeText(text, cxL, cyL);
      ctx.fillStyle = dk ? (DARK_HEX[String(col).toLowerCase()] || col) : col;
      ctx.fillText(text, cxL, cyL);
      ctx.restore();
      return { x0: cxL - tw / 2, x1: cxL + tw / 2, y: cyL };
    }

    // 다각형 둘레를 0~1 비율만큼 펜으로 긋고 끝점 좌표 돌려주기
    function tracePolyline(pts, p) {
      if (!pts.length || p <= 0) return pts[0] || null;
      let total = 0; const segs = [];
      for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); segs.push(d); total += d; }
      if (total < 1e-4) return pts[0];
      const target = total * Math.min(1, p);
      let acc = 0, tip = pts[0];
      ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 0; i < segs.length; i++) {
        const d = segs[i], a = pts[i], b = pts[i + 1];
        if (acc + d <= target || p >= 0.999) {
          ctx.lineTo(b[0], b[1]); acc += d; tip = b;
        } else {
          const t = d > 1e-4 ? (target - acc) / d : 1;
          tip = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
          ctx.lineTo(tip[0], tip[1]);
          break;
        }
      }
      ctx.stroke();
      return tip;
    }

    // 3D 면·단면 커튼의 지그재그 색칠(덧칠): 다각형 안에 클리핑해 빗금 띠를 왕복하며 칠하고 펜 끝 좌표를 돌려준다
    const H_ANG = -0.42, H_UX = Math.cos(H_ANG), H_UY = Math.sin(H_ANG), H_VX = -H_UY, H_VY = H_UX;
    function fillPolygonHatch(pts, hatchP, cr, cg, cb, alpha) {
      if (pts.length < 3 || hatchP <= 0.001) return null;
      if (hatchP >= 0.999) {
        ctx.save();
        ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.closePath();
        ctx.fillStyle = `rgba(${cr},${cg},${cb},${alpha})`; ctx.fill();
        ctx.restore();
        return null;
      }
      const pr = pts.map(p => [p[0] * H_UX + p[1] * H_UY, p[0] * H_VX + p[1] * H_VY]);
      let uMin = 1e9, uMax = -1e9, vMin = 1e9, vMax = -1e9;
      for (const [u, v] of pr) { uMin = Math.min(uMin, u); uMax = Math.max(uMax, u); vMin = Math.min(vMin, v); vMax = Math.max(vMax, v); }
      const vSpan = vMax - vMin;
      if (vSpan < 3) {
        ctx.save();
        ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.closePath();
        ctx.fillStyle = `rgba(${cr},${cg},${cb},${alpha * hatchP})`; ctx.fill();
        ctx.restore();
        return pts[Math.floor(pts.length / 2)];
      }
      const bands = [], numBands = Math.max(5, Math.min(11, Math.round(vSpan / 18))), step = vSpan / numBands;
      let totalLen = 0;
      for (let k = 0; k < numBands; k++) {
        const vA = vMin + k * step, vB = vA + step, vMid = vA + step * 0.5;
        const us = [];
        for (let i = 0; i < pr.length; i++) {
          const a = pr[i], b = pr[(i + 1) % pr.length];
          if ((a[1] <= vMid) !== (b[1] <= vMid)) us.push(a[0] + (b[0] - a[0]) * (vMid - a[1]) / (b[1] - a[1]));
        }
        const lo = us.length >= 2 ? Math.min(...us) : uMin, hi = us.length >= 2 ? Math.max(...us) : uMax;
        const even = (k % 2) === 0, len = Math.max(6, hi - lo);
        bands.push({ vA, vB, vMid, uStart: even ? lo : hi, uEnd: even ? hi : lo, len });
        totalLen += len;
      }
      let target = hatchP * totalLen, active = bands[bands.length - 1], uCur = active.uEnd;
      for (const b of bands) {
        if (target <= b.len) { uCur = b.uStart + (b.uEnd - b.uStart) * (target / b.len); active = b; break; }
        target -= b.len;
      }
      ctx.save();
      ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.closePath();
      ctx.clip();
      ctx.transform(H_UX, H_UY, H_VX, H_VY, 0, 0);
      ctx.fillStyle = `rgba(${cr},${cg},${cb},${alpha})`;
      if (active.vA > vMin + 0.5) ctx.fillRect(uMin - 24, vMin - 2, uMax - uMin + 48, active.vA - vMin + 2.5);
      const rx = Math.min(active.uStart, uCur), rw = Math.abs(uCur - active.uStart);
      if (rw > 0.2) {
        ctx.fillRect(rx, active.vA - 0.4, rw, step + 1);
        ctx.strokeStyle = `rgba(${cr},${cg},${cb},${Math.min(0.62, alpha + 0.22)})`;
        ctx.lineWidth = Math.max(2, step * 0.22); ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(active.uStart, active.vMid); ctx.lineTo(uCur, active.vMid); ctx.stroke();
      }
      ctx.restore();
      return [uCur * H_UX + active.vMid * H_VX, uCur * H_UY + active.vMid * H_VY];
    }

    function draw(fast = false) {
      placedLabels = [];
      spots3d = [];
      livePenTip = null;
      const { x0, x1, y0, y1, z0, z1 } = bounds;
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, CW, CH);
      const P = pt => project(pt, state.yaw, state.pitch);
      const prims = [];   // { d, draw() } — 깊이순 정렬(화가 알고리즘)
      const keys2 = ['y', ...envKeys(state.env)];
      const compiledSurfs = [].concat(c.surfaces || []).slice(0, 3).map(sf => {
        try { return { sf, f: parseExpr(sf.f, keys2) }; } catch { return null; }
      });

      // 1. xy 바닥 격자 (z=0이 범위 안일 때: x·y축이 그어지면서 함께 드러난다)
      const dk = isDarkBoard();
      const gridAlpha = baseAnim ? Math.min(1, ((baseAnim.axes[0] || 0) + (baseAnim.axes[1] || 0)) * 0.6) : 1;
      if (c.axes !== false && z0 <= 0 && z1 >= 0 && gridAlpha > 0.02) {
        const zf = 0;
        ctx.save();
        ctx.globalAlpha = gridAlpha;
        ctx.strokeStyle = dk ? 'rgba(255,255,255,0.16)' : 'rgba(100,116,139,0.14)'; ctx.lineWidth = 1;
        const steps = 4;
        for (let i = 0; i <= steps; i++) {
          const xi = x0 + (x1 - x0) * i / steps, yi = y0 + (y1 - y0) * i / steps;
          const a = P([xi, y0, zf]), b = P([xi, y1, zf]);
          ctx.beginPath(); ctx.moveTo(a.X, a.Y); ctx.lineTo(b.X, b.Y); ctx.stroke();
          const c1 = P([x0, yi, zf]), c2 = P([x1, yi, zf]);
          ctx.beginPath(); ctx.moveTo(c1.X, c1.Y); ctx.lineTo(c2.X, c2.Y); ctx.stroke();
        }
        ctx.restore();
      }

      // 2. 좌표축 x, y, z + 끝값 눈금
      if (c.axes !== false) {
        const ox = Math.min(Math.max(0, x0), x1), oy = Math.min(Math.max(0, y0), y1), oz = Math.min(Math.max(0, z0), z1);
        const axCol = dk ? '#e2e8f0' : '#475569';
        const axesSpec = [
          { key: 'x', from: [x0, oy, oz], to: [x1, oy, oz], lbl: c.xlabel || 'x', endV: x1, col: axCol },
          { key: 'y', from: [ox, y0, oz], to: [ox, y1, oz], lbl: c.ylabel || 'y', endV: y1, col: axCol },
          { key: 'z', from: [ox, oy, z0], to: [ox, oy, z1], lbl: c.zlabel || 'z', endV: z1, col: axCol },
        ];
        axesSpec.forEach((ax, ai) => {
          const a = P(ax.from), b = P(ax.to);
          spots3d.push({ type: 'axis', key: ax.key, label: ax.lbl, kind: 'path', pts: [[a.X, a.Y], [b.X, b.Y]] });
          const ap = baseAnim ? (baseAnim.axes[ai] ?? 0) : 1;
          if (ap <= 0.001) return;
          const active = Boolean(baseAnim && baseAnim.curKey === `axis:${ai}`);
          const bx = a.X + (b.X - a.X) * ap, by = a.Y + (b.Y - a.Y) * ap;
          if (active) livePenTip = [bx, by];
          prims.push({
            d: (a.depth + b.depth) / 2 - 0.05,
            draw() {
              ctx.save();
              ctx.strokeStyle = ax.col; ctx.lineWidth = 1.7; ctx.lineCap = 'round';
              ctx.beginPath(); ctx.moveTo(a.X, a.Y); ctx.lineTo(bx, by); ctx.stroke();
              if (ap > 0.85) {
                const ang = Math.atan2(b.Y - a.Y, b.X - a.X);
                ctx.fillStyle = ax.col;
                ctx.beginPath(); ctx.moveTo(bx, by);
                ctx.lineTo(bx - 8.5 * Math.cos(ang - 0.42), by - 8.5 * Math.sin(ang - 0.42));
                ctx.lineTo(bx - 8.5 * Math.cos(ang + 0.42), by - 8.5 * Math.sin(ang + 0.42));
                ctx.closePath(); ctx.fill();
              }
              ctx.restore();
              if (ap > 0.9) {
                const ang = Math.atan2(b.Y - a.Y, b.X - a.X);
                drawLabel(b.X + 15 * Math.cos(ang), b.Y + 15 * Math.sin(ang), ax.lbl, dk ? '#f8fafc' : '#334155', 15);
                if (Math.abs(ax.endV) > 1e-4) drawLabel(b.X - 11 * Math.cos(ang) - 10 * Math.sin(ang), b.Y - 11 * Math.sin(ang) + 10 * Math.cos(ang), fmt(ax.endV), dk ? '#cbd5e1' : '#64748b', 12);
              }
            },
          });
        });
      }

      // 2D 볼록 껍질(Andrew monotone chain): 3차원 곡면 전체의 화면 윤곽 영역을 깔끔히 감싼다
      const convexHull2D = pts => {
        if (!pts || pts.length < 3) return pts || [];
        const sorted = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
        const lo = [], hi = [];
        for (const p of sorted) {
          while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop();
          lo.push(p);
        }
        for (let i = sorted.length - 1; i >= 0; i--) {
          const p = sorted[i];
          while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop();
          hi.push(p);
        }
        lo.pop(); hi.pop();
        return lo.concat(hi);
      };

      // 3. 곡면 (surfaces): z = f(x, y) — 로봇이 등고선 띠를 좌우로 그으며 3차원 곡면을 직접 그려 나간다
      const N = fast ? 14 : 18;
      compiledSurfs.forEach((entry, si) => {
        if (!entry) return;
        const { sf, f } = entry;
        const sx0 = sf.domain?.[0]?.[0] ?? x0, sx1 = sf.domain?.[0]?.[1] ?? x1;
        const sy0 = sf.domain?.[1]?.[0] ?? y0, sy1 = sf.domain?.[1]?.[1] ?? y1;
        const [cr, cg, cb] = hexRgb(color3D(sf.color, si, dk)), baseA = num(sf.alpha, 0.52);
        const grid = Array.from({ length: N + 1 }, (_, i) => Array.from({ length: N + 1 }, (_, j) => {
          const x = sx0 + (sx1 - sx0) * i / N, y = sy0 + (sy1 - sy0) * j / N, z = f(x, { ...state.env, y });
          if (!Number.isFinite(z) || z < z0 - (z1 - z0) * 0.4 || z > z1 + (z1 - z0) * 0.4) return null;
          return { p: P([x, y, z]), z };
        }));
        const surfPts = [];
        for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) { const cell = grid[i]?.[j]; if (cell) surfPts.push([cell.p.X, cell.p.Y]); }
        const hull = convexHull2D(surfPts);
        const midCell = grid[Math.floor(N * 0.55)]?.[Math.floor(N * 0.55)] || grid[Math.floor(N / 2)]?.[Math.floor(N / 2)];
        if (hull.length >= 2 || midCell) {
          spots3d.push({
            type: 'surface',
            label: sf.label ? prettyLabel(evalLabel(sf.label, state.env)) : '',
            kind: hull.length >= 3 ? 'area' : (hull.length >= 2 ? 'path' : 'dot'),
            pts: hull.length >= 2 ? hull : [[midCell.p.X, midCell.p.Y]],
          });
        }
        const sp = baseAnim ? (baseAnim.surfs[si] ?? 0) : 1;
        if (sp <= 0.001) return;
        const PASSES = 6, bandRows = N / PASSES;
        const passPos = sp * PASSES, curPass = Math.min(PASSES - 1, Math.floor(passPos)), passFrac = Math.min(1, passPos - curPass);
        const activeSurf = Boolean(baseAnim && baseAnim.curKey === `surf:${si}` && sp < 0.999);
        const fullPass = sp >= 0.999;

        for (let i = 0; i < N; i++) {
          const myPass = Math.min(PASSES - 1, Math.floor(i / bandRows));
          if (!fullPass && myPass > curPass) continue;
          const even = (myPass % 2) === 0;
          for (let j = 0; j < N; j++) {
            if (!fullPass && myPass === curPass) {
              const fracJ = even ? (j + 0.5) / N : (N - 0.5 - j) / N;
              if (fracJ > passFrac) continue;
            }
            const q00 = grid[i][j], q10 = grid[i + 1][j], q11 = grid[i + 1][j + 1], q01 = grid[i][j + 1];
            if (!q00 || !q10 || !q11 || !q01) continue;
            const d = (q00.p.depth + q10.p.depth + q11.p.depth + q01.p.depth) / 4;
            const ux = q10.p.n[0] - q00.p.n[0], uy = q10.p.n[1] - q00.p.n[1], uz = q10.p.n[2] - q00.p.n[2];
            const vx = q01.p.n[0] - q00.p.n[0], vy = q01.p.n[1] - q00.p.n[1], vz = q01.p.n[2] - q00.p.n[2];
            const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, nl = Math.hypot(nx, ny, nz) || 1;
            const lit = 0.72 + 0.36 * Math.abs((nx * 0.35 + ny * 0.25 + nz * 0.9) / nl);
            const ht = Math.max(0, Math.min(1, ((q00.z + q11.z) / 2 - z0) / Math.max(1e-6, z1 - z0)));
            const mix = v => Math.round(Math.min(255, v * lit + ht * 28));
            prims.push({
              d,
              draw() {
                ctx.save();
                ctx.beginPath();
                ctx.moveTo(q00.p.X, q00.p.Y); ctx.lineTo(q10.p.X, q10.p.Y); ctx.lineTo(q11.p.X, q11.p.Y); ctx.lineTo(q01.p.X, q01.p.Y);
                ctx.closePath();
                ctx.fillStyle = `rgba(${mix(cr)},${mix(cg)},${mix(cb)},${baseA})`;
                ctx.fill();
                ctx.strokeStyle = `rgba(${cr},${cg},${cb},0.28)`; ctx.lineWidth = 0.8;
                ctx.stroke();
                ctx.restore();
              },
            });
          }
        }
        // 지금 긋고 있는 곡면 띠의 앞쪽 윤곽선과 로봇 연필 끝 자리
        if (activeSurf) {
          const iMid = Math.min(N, Math.max(0, Math.round((curPass + 0.5) * bandRows)));
          const even = (curPass % 2) === 0;
          const ribPts = [];
          for (let k = 0; k <= N; k++) {
            const j = even ? k : N - k;
            const cell = grid[iMid]?.[j];
            if (cell) ribPts.push([cell.p.X, cell.p.Y]);
          }
          if (ribPts.length >= 2) {
            const idxF = passFrac * (ribPts.length - 1), ia = Math.min(ribPts.length - 2, Math.floor(idxF)), tf = idxF - ia;
            livePenTip = [ribPts[ia][0] + (ribPts[ia + 1][0] - ribPts[ia][0]) * tf, ribPts[ia][1] + (ribPts[ia + 1][1] - ribPts[ia][1]) * tf];
            prims.push({
              d: 4.6,
              draw() {
                ctx.save();
                ctx.strokeStyle = `rgba(${cr},${cg},${cb},0.92)`; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
                tracePolyline(ribPts, passFrac);
                ctx.restore();
              },
            });
          }
        }
        if (sf.label && sp > 0.9) {
          const mid = grid[Math.floor(N * 0.72)]?.[Math.floor(N * 0.72)];
          if (mid) prims.push({ d: mid.p.depth + 0.3, draw: () => drawLabel(mid.p.X, mid.p.Y - 14, prettyLabel(evalLabel(sf.label, state.env)), color3D(sf.color, si, dk), 15) });
        }
      });

      // 기본 도형 + AI가 단계별로 덧그린 3D 필기 층(state.layers)을 한 규칙으로 그린다
      const drawLayerSpec = (src, dim = false, isAnno = false, tracker = null) => {
        const op = dim ? 0.3 : 1;
        const progOf = (kind, idx) => {
          if (!tracker) return { p: src.prog ?? 1, edge: src.prog ?? 1, hatch: src.prog ?? 1, active: false };
          const key = `${kind}:${idx}`;
          if (tracker.done.has(key)) return { p: 1, edge: 1, hatch: 1, active: false };
          if (tracker.curKey === key) return { p: tracker.p, edge: tracker.edge, hatch: tracker.hatch, active: true };
          return { p: 0, edge: 0, hatch: 0, active: false };
        };

        const drawSeg = (s, isVec, idx, kind) => {
          if (!Array.isArray(s?.from) || !Array.isArray(s?.to)) return;
          const a3 = s.from.map(v => evalVal(v, state.env)), b3 = s.to.map(v => evalVal(v, state.env));
          if (!a3.every(Number.isFinite) || !b3.every(Number.isFinite)) return;
          const a = P(a3), b = P(b3), col = color3D(s.color || (isAnno ? 'red' : undefined), idx, dk);
          const lblTxt = s.label ? prettyLabel(evalLabel(s.label, state.env)) : '';
          spots3d.push({ type: isVec ? 'arrow' : 'edge', label: lblTxt, kind: 'path', pts: [[a.X, a.Y], [b.X, b.Y]], anno: isAnno });
          const pr = progOf(kind, idx), prog = pr.p;
          if (prog <= 0.001) return;
          const bx = a.X + (b.X - a.X) * prog, by = a.Y + (b.Y - a.Y) * prog;
          if (pr.active) livePenTip = [bx, by];
          prims.push({
            d: (a.depth + b.depth) / 2 + (isAnno ? 0.45 : 0.08),
            draw() {
              ctx.save();
              ctx.globalAlpha = op;
              ctx.strokeStyle = col; ctx.lineWidth = isVec ? 3.1 : (isAnno ? 2.6 : 2.1);
              ctx.lineCap = 'round';
              if (s.dash) ctx.setLineDash([6, 5]);
              ctx.beginPath(); ctx.moveTo(a.X, a.Y); ctx.lineTo(bx, by); ctx.stroke();
              if (isVec && prog > 0.15) {
                ctx.setLineDash([]);
                const ang = Math.atan2(b.Y - a.Y, b.X - a.X);
                ctx.fillStyle = col;
                ctx.beginPath(); ctx.moveTo(bx, by);
                ctx.lineTo(bx - 12 * Math.cos(ang - 0.38), by - 12 * Math.sin(ang - 0.38));
                ctx.lineTo(bx - 12 * Math.cos(ang + 0.38), by - 12 * Math.sin(ang + 0.38));
                ctx.closePath(); ctx.fill();
              }
              ctx.restore();
              if (lblTxt && prog > 0.65) drawLabel(isVec ? b.X + 14 : (a.X + b.X) / 2 + 10, isVec ? b.Y - 14 : (a.Y + b.Y) / 2 - 12, lblTxt, col, 15, isAnno, op * Math.min(1, (prog - 0.65) / 0.35));
            },
          });
        };

        // 단면 슬라이스 (slices): 테두리를 먼저 펜으로 긋고, 안쪽을 로봇이 지그재그로 덧칠한다
        [].concat(src.slices || []).slice(0, 6).forEach((sl, si) => {
          const ax = String(sl?.axis || 'x').toLowerCase(), atV = evalVal(sl?.at, state.env);
          if (!Number.isFinite(atV)) return;
          const col = color3D(sl.color || 'red', si, dk), [cr, cg, cb] = hexRgb(col), al = num(sl.alpha, 0.36) * op;
          const lblTxt = sl.label ? prettyLabel(evalLabel(sl.label, state.env)) : '';
          const pr = progOf('slice', si);
          if (ax === 'z') {
            const zc = atV;
            const corners = [[x0, y0, zc], [x1, y0, zc], [x1, y1, zc], [x0, y1, zc]].map(P);
            const poly = corners.map(p => [p.X, p.Y]), closed = [...poly, poly[0]];
            spots3d.push({ type: 'slice', label: lblTxt, kind: 'area', pts: poly, anno: isAnno });
            if (pr.edge <= 0.001 && pr.hatch <= 0.001) return;
            const d = corners.reduce((a, b) => a + b.depth, 0) / 4 + 0.35;
            prims.push({
              d,
              draw() {
                const htTip = fillPolygonHatch(poly, pr.hatch, cr, cg, cb, al * 0.78);
                ctx.save(); ctx.globalAlpha = op; ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.setLineDash([6, 4]);
                const edTip = tracePolyline(closed, pr.edge);
                ctx.restore();
                if (pr.active) livePenTip = pr.hatch > 0.001 ? htTip : edTip;
                if (lblTxt && pr.hatch > 0.85) drawLabel(corners[1].X - 10, corners[1].Y - 14, lblTxt, col, 15, true, op);
              },
            });
            return;
          }
          const sIdx = Math.max(0, Math.min(compiledSurfs.length - 1, Number(sl.surface) || 0));
          const entry = compiledSurfs[sIdx] || compiledSurfs.find(Boolean);
          if (!entry) return;
          const { sf, f } = entry;
          const sx0 = sf.domain?.[0]?.[0] ?? x0, sx1 = sf.domain?.[0]?.[1] ?? x1;
          const sy0 = sf.domain?.[1]?.[0] ?? y0, sy1 = sf.domain?.[1]?.[1] ?? y1;
          const M = 28, baseZ = Math.max(z0, Math.min(z1, num(sl.base, 0)));
          const topPts = [], botPts = [];
          for (let i = 0; i <= M; i++) {
            const u = i / M;
            const xv = ax === 'x' ? atV : sx0 + (sx1 - sx0) * u;
            const yv = ax === 'x' ? sy0 + (sy1 - sy0) * u : atV;
            const zv = f(xv, { ...state.env, y: yv });
            if (!Number.isFinite(zv)) continue;
            topPts.push(P([xv, yv, Math.max(z0, Math.min(z1, zv))]));
            botPts.push(P([xv, yv, baseZ]));
          }
          if (topPts.length < 2) return;
          const poly = [...topPts.map(p => [p.X, p.Y]), ...botPts.slice().reverse().map(p => [p.X, p.Y])];
          const outline = [[botPts[0].X, botPts[0].Y], ...topPts.map(p => [p.X, p.Y]), [botPts.at(-1).X, botPts.at(-1).Y]];
          spots3d.push({ type: 'slice', label: lblTxt, kind: poly.length >= 3 ? 'area' : 'path', pts: poly.length >= 3 ? poly : topPts.map(p => [p.X, p.Y]), anno: isAnno });
          if (pr.edge <= 0.001 && pr.hatch <= 0.001) return;
          const d = topPts.reduce((a, b) => a + b.depth, 0) / topPts.length + 0.38;
          prims.push({
            d,
            draw() {
              const htTip = fillPolygonHatch(poly, pr.hatch, cr, cg, cb, al);
              ctx.save(); ctx.globalAlpha = op; ctx.strokeStyle = col; ctx.lineWidth = 2.9; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
              let edTip = null;
              if (pr.edge < 0.999) {
                edTip = tracePolyline(outline, pr.edge);
              } else {
                ctx.beginPath(); topPts.forEach((p, i) => i ? ctx.lineTo(p.X, p.Y) : ctx.moveTo(p.X, p.Y)); ctx.stroke();
                ctx.lineWidth = 1.6; ctx.setLineDash([5, 4]);
                ctx.beginPath();
                ctx.moveTo(botPts[0].X, botPts[0].Y); ctx.lineTo(topPts[0].X, topPts[0].Y);
                ctx.moveTo(botPts.at(-1).X, botPts.at(-1).Y); ctx.lineTo(topPts.at(-1).X, topPts.at(-1).Y);
                ctx.stroke();
              }
              ctx.restore();
              if (pr.active) livePenTip = pr.hatch > 0.001 ? htTip : edTip;
              if (lblTxt && pr.hatch > 0.8) {
                const mid = topPts[Math.floor(topPts.length * 0.55)];
                drawLabel(mid.X + 4, mid.Y - 18, lblTxt, col, 15, true, op * Math.min(1, (pr.hatch - 0.8) / 0.2));
              }
            },
          });
        });

        // 다각형 면·바닥 영역 (faces): 둘레를 펜으로 긋고 안쪽을 지그재그로 덧칠한다
        [].concat(src.faces || []).slice(0, 16).forEach((fc, fi) => {
          const pts = [].concat(fc?.pts || []).map(p => Array.isArray(p) && p.length >= 3 ? p.map(v => evalVal(v, state.env)) : null).filter(p => p && p.every(Number.isFinite));
          if (pts.length < 3) return;
          const ps = pts.map(P), poly = ps.map(p => [p.X, p.Y]), closed = [...poly, poly[0]];
          const d = ps.reduce((a, b) => a + b.depth, 0) / ps.length + (isAnno ? 0.32 : 0);
          const col = color3D(fc.color, fi, dk), [cr, cg, cb] = hexRgb(col), al = num(fc.alpha, 0.24) * op;
          const lblTxt = fc.label ? prettyLabel(evalLabel(fc.label, state.env)) : '';
          spots3d.push({ type: 'face', label: lblTxt, kind: 'area', pts: poly, anno: isAnno });
          const pr = progOf('face', fi);
          if (pr.edge <= 0.001 && pr.hatch <= 0.001) return;
          prims.push({
            d,
            draw() {
              const htTip = fillPolygonHatch(poly, pr.hatch, cr, cg, cb, al);
              ctx.save(); ctx.globalAlpha = op; ctx.strokeStyle = col; ctx.lineWidth = isAnno ? 2.2 : 1.7; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
              const edTip = tracePolyline(closed, pr.edge);
              ctx.restore();
              if (pr.active) livePenTip = pr.hatch > 0.001 ? htTip : edTip;
              if (lblTxt && pr.hatch > 0.78) drawLabel(ps.reduce((a, b) => a + b.X, 0) / ps.length, ps.reduce((a, b) => a + b.Y, 0) / ps.length, lblTxt, col, 15, isAnno, op);
            },
          });
        });

        // 선분·모서리 (edges) & 3D 벡터·화살표 (vectors · arrows)
        [].concat(src.edges || []).slice(0, 32).forEach((s, i) => drawSeg(s, false, i, 'edge'));
        [].concat(src.vectors || [], src.arrows || []).slice(0, 16).forEach((s, i) => drawSeg(s, true, i, 'arrow'));

        // 공간 곡선 (curves): (x(t), y(t), z(t))
        [].concat(src.curves || []).slice(0, 6).forEach((cv, ci) => {
          let fx, fy, fz;
          const ck = ['t', ...envKeys(state.env)];
          try { fx = parseExpr(cv.x ?? '0', ck); fy = parseExpr(cv.y ?? '0', ck); fz = parseExpr(cv.z ?? '0', ck); } catch { return; }
          const [t0, t1] = Array.isArray(cv.t) ? cv.t.map(v => evalVal(v, state.env)) : [0, 6.283];
          const col = color3D(cv.color || 'red', ci, dk), M = 72, allPts = [];
          for (let i = 0; i <= M; i++) {
            const t = t0 + (t1 - t0) * i / M, ev = { ...state.env, t };
            const p = [fx(0, ev), fy(0, ev), fz(0, ev)];
            if (p.every(Number.isFinite)) allPts.push(P(p));
          }
          if (allPts.length < 2) return;
          const lblTxt = cv.label ? prettyLabel(evalLabel(cv.label, state.env)) : '';
          spots3d.push({ type: 'curve', label: lblTxt, kind: 'path', pts: allPts.filter((_, k) => k % 3 === 0 || k === allPts.length - 1).map(p => [p.X, p.Y]), anno: isAnno });
          const pr = progOf('curve', ci), prog = pr.p;
          if (prog <= 0.001) return;
          const upto = Math.max(1, Math.min(allPts.length - 1, Math.round((allPts.length - 1) * prog)));
          const pts = allPts.slice(0, upto + 1);
          if (pr.active) livePenTip = [pts.at(-1).X, pts.at(-1).Y];
          for (let i = 1; i < pts.length; i++) {
            const a = pts[i - 1], b = pts[i];
            prims.push({ d: (a.depth + b.depth) / 2 + (isAnno ? 0.42 : 0.12), draw() { ctx.save(); ctx.globalAlpha = op; ctx.strokeStyle = col; ctx.lineWidth = isAnno ? 3.1 : 2.7; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(a.X, a.Y); ctx.lineTo(b.X, b.Y); ctx.stroke(); ctx.restore(); } });
          }
          if (lblTxt && prog > 0.7) { const q = pts[Math.floor(pts.length * 0.7)]; prims.push({ d: q.depth + 0.5, draw: () => drawLabel(q.X + 12, q.Y - 12, lblTxt, col, 15, isAnno, op) }); }
        });

        // 점 (points) + 바닥 보조선
        [].concat(src.points || []).slice(0, 16).forEach((pt, pi) => {
          const raw = pt?.at ?? [pt?.x, pt?.y, pt?.z];
          if (!Array.isArray(raw) || raw.length < 3) return;
          const p3 = raw.map(v => evalVal(v, state.env));
          if (!p3.every(Number.isFinite)) return;
          const p = P(p3), col = color3D(pt.color || 'red', pi, dk);
          const lblTxt = pt.label ? prettyLabel(evalLabel(pt.label, state.env)) : '';
          spots3d.push({ type: 'point', label: lblTxt, kind: 'dot', pts: [[p.X, p.Y]], anno: isAnno });
          const pr = progOf('point', pi), prog = pr.p;
          if (prog <= 0.001) return;
          if (pr.active) livePenTip = [p.X, p.Y];
          if (pt.guide) {
            const f0 = P([p3[0], p3[1], 0]), fx = P([p3[0], 0, 0]), fy = P([0, p3[1], 0]);
            prims.push({
              d: p.depth - 0.05,
              draw() {
                ctx.save(); ctx.globalAlpha = op * prog; ctx.strokeStyle = '#6b7280'; ctx.lineWidth = 1.25; ctx.setLineDash([5, 4]);
                ctx.beginPath(); ctx.moveTo(p.X, p.Y); ctx.lineTo(f0.X, f0.Y); ctx.lineTo(fx.X, fx.Y); ctx.moveTo(f0.X, f0.Y); ctx.lineTo(fy.X, fy.Y); ctx.stroke();
                ctx.restore();
              },
            });
          }
          prims.push({
            d: p.depth + (isAnno ? 0.52 : 0.22),
            draw() {
              ctx.save(); ctx.globalAlpha = op * Math.min(1, prog * 1.4);
              ctx.beginPath(); ctx.arc(p.X, p.Y, 5.4 * Math.min(1, prog * 1.4), 0, Math.PI * 2);
              ctx.fillStyle = pt.open ? '#fff' : col; ctx.fill();
              ctx.lineWidth = 2.2; ctx.strokeStyle = pt.open ? col : '#fff'; ctx.stroke();
              ctx.restore();
              if (lblTxt && prog > 0.5) drawLabel(p.X + 12, p.Y - 14, lblTxt, col, 15, isAnno, op);
            },
          });
        });

        // 3D 동그라미 강조 (rings)
        [].concat(src.rings || []).slice(0, 8).forEach((rg, ri) => {
          if (!Array.isArray(rg?.at) || rg.at.length < 3) return;
          const p3 = rg.at.map(v => evalVal(v, state.env));
          if (!p3.every(Number.isFinite)) return;
          const p = P(p3), col = color(rg.color || 'red', ri), rr = Math.max(12, Math.min(56, num(rg.r, 20))) * p.persp;
          const lblTxt = rg.label ? prettyLabel(evalLabel(rg.label, state.env)) : '';
          spots3d.push({ type: 'ring', label: lblTxt, kind: 'dot', pts: [[p.X, p.Y]], anno: isAnno });
          const pr = progOf('ring', ri), prog = pr.p;
          if (prog <= 0.001) return;
          prims.push({
            d: p.depth + 0.65,
            draw() {
              const steps = 40, upto = Math.max(2, Math.round(steps * prog));
              ctx.save(); ctx.globalAlpha = op; ctx.strokeStyle = col; ctx.lineWidth = 2.9; ctx.lineCap = 'round';
              ctx.beginPath();
              let ex = p.X, ey = p.Y;
              for (let i = 0; i <= upto; i++) {
                const th = -0.4 + i * (Math.PI * 2.12) / steps, wobble = 1 + 0.06 * Math.sin(i * 1.7);
                ex = p.X + rr * 1.15 * wobble * Math.cos(th); ey = p.Y + rr * 0.85 * wobble * Math.sin(th);
                i ? ctx.lineTo(ex, ey) : ctx.moveTo(ex, ey);
              }
              ctx.stroke(); ctx.restore();
              if (pr.active) livePenTip = [ex, ey];
              if (lblTxt && prog > 0.7) drawLabel(p.X, p.Y - rr - 14, lblTxt, col, 15, true, op * Math.min(1, (prog - 0.7) / 0.3));
            },
          });
        });

        // 3D 손글씨 메모 + 지시 화살표 (notes)
        [].concat(src.notes || []).slice(0, 10).forEach((nt, ni) => {
          if (!Array.isArray(nt?.at) || nt.at.length < 3 || !nt.text) return;
          const a3 = nt.at.map(v => evalVal(v, state.env));
          if (!a3.every(Number.isFinite)) return;
          const a = P(a3), col = color(nt.color || 'red', ni);
          const t3 = Array.isArray(nt.to) && nt.to.length >= 3 ? nt.to.map(v => evalVal(v, state.env)) : null;
          const toP = t3 && t3.every(Number.isFinite) ? P(t3) : null;
          const txt = prettyLabel(evalLabel(nt.text, state.env));
          spots3d.push({ type: 'note', label: txt, kind: 'dot', pts: [toP ? [toP.X, toP.Y] : [a.X, a.Y]], anno: isAnno });
          const pr = progOf('note', ni), prog = pr.p;
          if (prog <= 0.001) return;
          prims.push({
            d: a.depth + 0.72,
            draw() {
              const arrP = toP ? Math.min(1, prog / 0.5) : 1;
              const txtP = toP ? Math.max(0, Math.min(1, (prog - 0.45) / 0.55)) : prog;
              if (toP && arrP > 0.001) {
                const bx = a.X + (toP.X - a.X) * arrP, by = a.Y + (toP.Y - a.Y) * arrP;
                ctx.save(); ctx.globalAlpha = op; ctx.strokeStyle = col; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
                ctx.beginPath(); ctx.moveTo(a.X, a.Y); ctx.lineTo(bx, by); ctx.stroke();
                if (arrP > 0.25) {
                  const ang = Math.atan2(toP.Y - a.Y, toP.X - a.X);
                  ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(bx, by);
                  ctx.lineTo(bx - 10 * Math.cos(ang - 0.42), by - 10 * Math.sin(ang - 0.42));
                  ctx.lineTo(bx - 10 * Math.cos(ang + 0.42), by - 10 * Math.sin(ang + 0.42));
                  ctx.closePath(); ctx.fill();
                }
                ctx.restore();
                if (pr.active && arrP < 0.999) livePenTip = [bx, by];
              }
              if (txtP > 0.001) {
                const box = drawLabel(a.X, a.Y - (toP ? 14 : 0), txt, col, 15, true, op, txtP);
                if (pr.active && (!toP || arrP >= 0.999) && box) livePenTip = [box.x0 + (box.x1 - box.x0) * txtP, box.y + 4];
              }
            },
          });
        });
      };

      drawLayerSpec(c, false, false, baseAnim);
      for (const layer of state.layers) drawLayerSpec(layer, Boolean(layer.dim), true, layer._prog || null);

      prims.sort((a, b) => a.d - b.d);
      for (const q of prims) q.draw();
      ctx.restore();
    }

    // 회전 · 슬라이더 이동 · 로봇 펜 3D 그리기 · 드래그 회전 · 더블클릭 초기화
    let spinRaf = 0, viewRaf = 0, lastSpin = 0, dragging = false, dragMoved = 0, lx = 0, ly = 0, lastTapAt = 0;
    const stopSpin = () => { state.spin = false; if (spinRaf) { cancelAnimationFrame(spinRaf); spinRaf = 0; } };
    const startSpin = () => {
      if (spinRaf) return;
      state.spin = true; lastSpin = 0;
      const loop = t => {
        if (!wrap.isConnected || !state.spin) { spinRaf = 0; return; }
        const dt = Math.min(0.05, (t - (lastSpin || t)) / 1000); lastSpin = t;
        state.yaw = (state.yaw + dt * 28) % 360;
        draw(true);
        spinRaf = requestAnimationFrame(loop);
      };
      spinRaf = requestAnimationFrame(loop);
    };
    const animateTo = (ty, tp, targetSliders = null, instant = false) => {
      if (viewRaf) { cancelAnimationFrame(viewRaf); viewRaf = 0; }
      const y1 = Number.isFinite(ty) ? ty : state.yaw, p1 = Math.max(-89, Math.min(89, Number.isFinite(tp) ? tp : state.pitch));
      const slKeys = targetSliders ? Object.keys(targetSliders).filter(k => k in state.env && Number.isFinite(+targetSliders[k])) : [];
      const slFrom = Object.fromEntries(slKeys.map(k => [k, state.env[k]]));
      if (instant) {
        state.yaw = y1; state.pitch = p1;
        for (const k of slKeys) state.env[k] = +targetSliders[k];
        slPanel?._sync?.(); draw(false); persist(); return Promise.resolve();
      }
      const y0 = state.yaw, p0 = state.pitch, dy = (((y1 - y0) % 360) + 540) % 360 - 180, dp = p1 - p0;
      if (Math.abs(dy) < 0.2 && Math.abs(dp) < 0.2 && !slKeys.length) return Promise.resolve();
      const t0 = performance.now(), dur = 760;
      return new Promise(done => {
        const step = t => {
          if (!wrap.isConnected) { viewRaf = 0; return done(); }
          const u = Math.min(1, (t - t0) / dur), e = u < .5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
          state.yaw = y0 + dy * e; state.pitch = p0 + dp * e;
          for (const k of slKeys) state.env[k] = slFrom[k] + (+targetSliders[k] - slFrom[k]) * e;
          if (slKeys.length) slPanel?._sync?.();
          draw(u < 1);
          if (u < 1) viewRaf = requestAnimationFrame(step);
          else { viewRaf = 0; persist(); done(); }
        };
        viewRaf = requestAnimationFrame(step);
      });
    };

    const nextTick = () => new Promise(r => { const id = setTimeout(r, 120); requestAnimationFrame(() => { clearTimeout(id); r(); }); });
    const runStroke = async (durMs, onStep, pen, alive, isCanceled, ease = 'linear') => {
      onStep(0.005); draw(true);
      if (pen && livePenTip && alive() && !isCanceled()) {
        const [cx0, cy0] = toClient(livePenTip[0], livePenTip[1]);
        await pen.hop(cx0, cy0, Math.min(250, Math.max(90, durMs * 0.4)));
      }
      const t0 = performance.now(), dur = Math.max(40, durMs);
      while (wrap.isConnected && alive() && !isCanceled()) {
        const u = Math.min(1, (performance.now() - t0) / dur);
        const e = ease === 'inout' ? (u < .5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2) : u;
        onStep(e); draw(u < 1);
        if (pen && livePenTip) pen.move(...toClient(livePenTip[0], livePenTip[1]));
        if (u >= 1) break;
        await nextTick();
      }
      onStep(1);
    };

    // 한 층(기본 입체 또는 추가 필기)의 요소들을 차례대로 로봇이 직접 그어 나간다
    const buildLayerTasks = (src, tracker, isBase) => {
      const tasks = [];
      if (isBase && c.axes !== false) {
        [0, 1, 2].forEach(ai => tasks.push({ ms: 340, run: (d, pen, al, cx) => runStroke(d, u => { tracker.curKey = `axis:${ai}`; tracker.axes[ai] = u; }, pen, al, cx, 'inout') }));
      }
      [].concat(src.faces || []).slice(0, 16).forEach((_, fi) => {
        const key = `face:${fi}`;
        tasks.push({ ms: 460, run: (d, pen, al, cx) => runStroke(d, u => { tracker.curKey = key; tracker.edge = u; tracker.hatch = 0; }, pen, al, cx, 'linear') });
        tasks.push({ ms: 720, run: async (d, pen, al, cx) => { await runStroke(d, u => { tracker.curKey = key; tracker.edge = 1; tracker.hatch = u; }, pen, al, cx, 'linear'); tracker.done.add(key); } });
      });
      if (isBase) {
        [].concat(c.surfaces || []).slice(0, 3).forEach((_, si) => {
          tasks.push({ ms: 1950, run: (d, pen, al, cx) => runStroke(d, u => { tracker.curKey = `surf:${si}`; tracker.surfs[si] = u; }, pen, al, cx, 'linear') });
        });
      }
      [].concat(src.slices || []).slice(0, 6).forEach((_, si) => {
        const key = `slice:${si}`;
        tasks.push({ ms: 560, run: (d, pen, al, cx) => runStroke(d, u => { tracker.curKey = key; tracker.edge = u; tracker.hatch = 0; }, pen, al, cx, 'linear') });
        tasks.push({ ms: 760, run: async (d, pen, al, cx) => { await runStroke(d, u => { tracker.curKey = key; tracker.edge = 1; tracker.hatch = u; }, pen, al, cx, 'linear'); tracker.done.add(key); } });
      });
      [].concat(src.edges || []).slice(0, 32).forEach((_, i) => {
        const key = `edge:${i}`;
        tasks.push({ ms: 380, run: async (d, pen, al, cx) => { await runStroke(d, u => { tracker.curKey = key; tracker.p = u; }, pen, al, cx, 'inout'); tracker.done.add(key); } });
      });
      [].concat(src.vectors || [], src.arrows || []).slice(0, 16).forEach((_, i) => {
        const key = `arrow:${i}`;
        tasks.push({ ms: 440, run: async (d, pen, al, cx) => { await runStroke(d, u => { tracker.curKey = key; tracker.p = u; }, pen, al, cx, 'inout'); tracker.done.add(key); } });
      });
      [].concat(src.curves || []).slice(0, 6).forEach((_, ci) => {
        const key = `curve:${ci}`;
        tasks.push({ ms: 720, run: async (d, pen, al, cx) => { await runStroke(d, u => { tracker.curKey = key; tracker.p = u; }, pen, al, cx, 'linear'); tracker.done.add(key); } });
      });
      [].concat(src.points || []).slice(0, 16).forEach((_, pi) => {
        const key = `point:${pi}`;
        tasks.push({ ms: 320, run: async (d, pen, al, cx) => { await runStroke(d, u => { tracker.curKey = key; tracker.p = u; }, pen, al, cx, 'inout'); tracker.done.add(key); } });
      });
      [].concat(src.rings || []).slice(0, 8).forEach((_, ri) => {
        const key = `ring:${ri}`;
        tasks.push({ ms: 540, run: async (d, pen, al, cx) => { await runStroke(d, u => { tracker.curKey = key; tracker.p = u; }, pen, al, cx, 'linear'); tracker.done.add(key); } });
      });
      [].concat(src.notes || []).slice(0, 10).forEach((_, ni) => {
        const key = `note:${ni}`;
        tasks.push({ ms: 620, run: async (d, pen, al, cx) => { await runStroke(d, u => { tracker.curKey = key; tracker.p = u; }, pen, al, cx, 'linear'); tracker.done.add(key); } });
      });
      return tasks;
    };

    const runTasks = async (tasks, opts = {}, onFinish) => {
      cancelAnim?.();
      let canceled = false;
      const myCancel = () => { canceled = true; };
      cancelAnim = myCancel;
      const alive = () => (opts.alive ? opts.alive() : true) && (opts.pen?.alive ? opts.pen.alive() : true);
      const totalMs = tasks.reduce((a, t) => a + t.ms, 0) || 1000;
      const k = typeof opts.pace === 'function' ? (opts.pace.length ? opts.pace(totalMs) : opts.pace()) : (opts.pace || 1);
      try {
        for (const t of tasks) {
          if (!wrap.isConnected || !alive() || canceled) break;
          await t.run(t.ms * k, opts.pen, alive, () => canceled);
        }
      } finally {
        if (cancelAnim === myCancel) cancelAnim = null;
        onFinish();
        opts.pen?.done?.();
        draw(false);
        persist();
      }
    };

    canvas.addEventListener('pointerdown', e => {
      e.stopPropagation(); e.preventDefault();
      stopSpin(); if (viewRaf) { cancelAnimationFrame(viewRaf); viewRaf = 0; }
      dragging = true; dragMoved = 0; lx = e.clientX; ly = e.clientY;
      canvas.setPointerCapture?.(e.pointerId);
    });
    canvas.addEventListener('pointermove', e => {
      if (!dragging) return;
      e.stopPropagation(); e.preventDefault();
      const dx = e.clientX - lx, dy = e.clientY - ly; lx = e.clientX; ly = e.clientY;
      dragMoved += Math.hypot(dx, dy);
      if (dragMoved > 4 && cancelAnim) cancelAnim();
      state.yaw = (state.yaw - dx * 0.65) % 360;
      state.pitch = Math.max(-89, Math.min(89, state.pitch + dy * 0.55));
      draw(true);
    });
    const endDrag = e => {
      if (!dragging) return;
      dragging = false; e.stopPropagation();
      if (dragMoved < 8 && e.pointerType !== 'mouse') {
        const now = Date.now();
        if (now - lastTapAt < 320) { lastTapAt = 0; stopSpin(); animateTo(initYaw, initPitch, null, false); return; }
        lastTapAt = now;
      }
      draw(false); persist();
    };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('dblclick', e => {
      e.stopPropagation(); e.preventDefault();
      stopSpin(); animateTo(initYaw, initPitch, null, false);
    });

    let slPanel = null;
    if (sliders.length || c.readout) {
      slPanel = buildSliderPanel(sliders, state.env, c.readout, () => { draw(false); persist(); });
      wrap.append(slPanel);
    }

    const normKey = s => prettyLabel(String(s ?? '')).replace(/[\s$"'`.,!?~()[\]{}]/g, '').toLowerCase();
    wrap._ctrl3d = {
      async animateBase(opts = {}) {
        const wasSpin = state.spin;
        stopSpin();
        const tracker = { axes: [0, 0, 0], surfs: [].concat(c.surfaces || []).map(() => 0), done: new Set(), curKey: '', edge: 0, hatch: 0, p: 0 };
        baseAnim = tracker;
        const tasks = buildLayerTasks(c, tracker, true);
        await runTasks(tasks, opts, () => { baseAnim = null; });
        if (wasSpin && (opts.alive ? opts.alive() : true)) startSpin();
      },
      async setView(cmd, instant = false, opts = {}) {
        stopSpin();
        const pr = cmd.preset && PRESETS_3D[cmd.preset];
        const ty = Number.isFinite(+cmd.yaw) ? +cmd.yaw : pr ? pr.yaw : state.yaw;
        const tp = Number.isFinite(+cmd.pitch) ? +cmd.pitch : pr ? pr.pitch : state.pitch;
        await animateTo(ty, tp, cmd.slider && typeof cmd.slider === 'object' ? cmd.slider : null, instant);
        if (has3DAnno(cmd)) {
          if (cmd.wipe) state.layers = [];
          else if (cmd.fresh) state.layers.forEach(l => { l.dim = true; });
          const picked = {};
          let hasNew = false;
          for (const k of ['slices', 'rings', 'arrows', 'notes', 'faces', 'edges', 'vectors', 'curves', 'points']) {
            if (Array.isArray(cmd[k]) && cmd[k].length) { picked[k] = cmd[k]; hasNew = true; }
          }
          if (hasNew) {
            const layer = { ...picked, dim: false, prog: instant ? 1 : 0 };
            state.layers.push(layer);
            bounds = norm3DBounds(c, state.env, state.layers);
            if (instant) {
              layer.prog = 1; draw(false); persist();
            } else {
              const tracker = { done: new Set(), curKey: '', edge: 0, hatch: 0, p: 0 };
              layer._prog = tracker;
              const tasks = buildLayerTasks(layer, tracker, false);
              await runTasks(tasks, opts, () => { delete layer._prog; layer.prog = 1; });
            }
          } else {
            draw(false); persist();
          }
        }
        if (cmd.spin === true && !instant) startSpin();
        else if (cmd.spin === false) stopSpin();
        persist();
      },
      // 현재 3D 회전 각도 기준으로 특정 좌표·축·단면·면·곡면·이름표의 정확한 화면(viewport) 좌표를 찾아 로봇이 짚게 한다
      locate(part) {
        if (part == null || !canvas.isConnected) return null;
        const r = canvas.getBoundingClientRect();
        if (!r.width || !r.height) return null;
        if (!spots3d.length) draw(false);
        const P = pt => project(pt, state.yaw, state.pitch);
        const pack = (kind, pts) => ({ kind, pts: pts.map(([X, Y]) => toClient(X, Y)) });
        if (Array.isArray(part) && part.length >= 3 && part.every(v => Number.isFinite(evalVal(v, state.env)))) {
          const p = P(part.map(v => evalVal(v, state.env)));
          return pack('dot', [[p.X, p.Y]]);
        }
        if (typeof part === 'object' && !Array.isArray(part) && Number.isFinite(+part.x) && Number.isFinite(+part.y) && Number.isFinite(+part.z)) {
          const p = P([+part.x, +part.y, +part.z]);
          return pack('dot', [[p.X, p.Y]]);
        }
        const raw = String(part ?? '').trim();
        if (!raw) return null;
        const coord = /^\(?\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)?$/.exec(raw.replace(/[$−]/g, ch => ch === '−' ? '-' : ''));
        if (coord) {
          const p = P([+coord[1], +coord[2], +coord[3]]);
          return pack('dot', [[p.X, p.Y]]);
        }
        const axM = /^([xyz])\s*-?(?:축|axis)$/i.exec(raw.replace(/\$/g, '').trim());
        if (axM) {
          const hit = spots3d.find(s => s.type === 'axis' && s.key === axM[1].toLowerCase());
          if (hit) return pack(hit.kind, hit.pts);
        }
        if (/^원점$/.test(raw)) {
          const p = P([0, 0, 0]);
          return pack('dot', [[p.X, p.Y]]);
        }
        const key = normKey(raw);
        const rev = spots3d.slice().reverse();
        if (key) {
          let hit = rev.find(s => s.label && normKey(s.label) === key);
          if (!hit && key.length >= 2) hit = rev.find(s => s.label && (normKey(s.label).includes(key) || (normKey(s.label).length >= 2 && key.includes(normKey(s.label)))));
          if (!hit && key.length === 1 && /^[a-z]$/.test(key)) hit = rev.find(s => s.type !== 'axis' && s.label && normKey(s.label) === key);
          if (hit) return pack(hit.kind, hit.pts);
        }
        if (/단면|슬라이스|자른\s*면/.test(raw)) { const h = rev.find(s => s.type === 'slice'); if (h) return pack(h.kind, h.pts); }
        if (/밑면|바닥|영역|직사각형|바닥면/.test(raw)) { const h = rev.find(s => s.type === 'face'); if (h) return pack(h.kind, h.pts); }
        if (/곡면|표면|지붕|천장|포물면|안장면/.test(raw)) { const h = rev.find(s => s.type === 'surface'); if (h) return pack(h.kind, h.pts); }
        if (/화살표|벡터|높이/.test(raw)) { const h = rev.find(s => s.type === 'arrow'); if (h) return pack(h.kind, h.pts); }
        if (/곡선|나선|경로/.test(raw)) { const h = rev.find(s => s.type === 'curve'); if (h) return pack(h.kind, h.pts); }
        return null;
      },
      labels() {
        return spots3d.filter(s => s.type !== 'axis' && s.label).map(s => s.label);
      },
      redraw() {
        draw(false);
      },
    };
    draw(false); persist();
    if (state.spin) startSpin();
    return wrap;
  }

  function animateGraph3D(itemEl, opts = {}) {
    const wrap = itemEl?.classList?.contains('bk-3d-wrap') ? itemEl : itemEl?.querySelector?.('.bk-3d-wrap');
    return wrap?._ctrl3d ? wrap._ctrl3d.animateBase(opts) : Promise.resolve();
  }

  function viewGraph3D(itemEl, c, instant = false, opts = {}) {
    const wrap = itemEl?.classList?.contains('bk-3d-wrap') ? itemEl : itemEl?.querySelector?.('.bk-3d-wrap');
    return wrap?._ctrl3d ? wrap._ctrl3d.setView(c, instant, opts) : Promise.resolve();
  }

  function locate3D(itemEl, part) {
    const wrap = itemEl?.classList?.contains('bk-3d-wrap') ? itemEl : itemEl?.querySelector?.('.bk-3d-wrap');
    return wrap?._ctrl3d ? wrap._ctrl3d.locate(part) : null;
  }

  // 저장된 수업을 다시 열거나 앞 쪽을 펼쳤을 때 움직이는 2D 슬라이더·3D 회전 캔버스·임시 마스크를 되살린다
  function heal(root) {
    if (!root) return;
    root.querySelectorAll?.('mask[id^="bk-m"]').forEach(n => n.remove());
    root.querySelectorAll?.('[mask^="url(#bk-m"]').forEach(n => n.removeAttribute('mask'));
    for (const item of root.querySelectorAll('.bk-graph-item[data-bk-inter]')) {
      try {
        const d = JSON.parse(item.dataset.bkInter);
        if (d?.base?.sliders?.length) mountControls(item, d.base, d);
      } catch {}
    }
    for (const old of root.querySelectorAll('.bk-3d-wrap[data-bk3d]')) {
      if (old._ctrl3d) continue;
      try {
        const d = JSON.parse(old.dataset.bk3d);
        if (d?.spec) old.replaceWith(renderGraph3D(d.spec, d.state));
      } catch {}
    }
  }

  function redrawAll3D(root = document) {
    for (const w of root.querySelectorAll?.('.bk-3d-wrap') || []) w._ctrl3d?.redraw?.();
  }

  window.BoardKit = { prettyLabel, bigFrac, parseExpr, normSpec, coordNames, letterName, renderGraph, addLayer, animateGraph, mountControls, attachSliders, slideGraph, locateGraph, curvesOf, crossings, renderGraph3D, animateGraph3D, viewGraph3D, locate3D, redrawAll3D, heal, renderTable, animateTable, fitBoard, splitAtEquals, breakTex };
})();
