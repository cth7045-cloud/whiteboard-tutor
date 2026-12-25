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

  function tokenize(src) {
    const s = latexToPlain(src), out = [];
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
        const name = NAMES.find(n => rest.startsWith(n) && !(n === 'e' && /^exp/.test(rest)));
        if (name) { out.push({ t: FUNCS[name] ? 'fn' : 'num', v: FUNCS[name] ? name : CONSTS[name] }); i += name.length; continue; }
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

  function parseExpr(src) {
    const tk = tokenize(src);
    let p = 0;
    const peek = () => tk[p], eat = t => (tk[p]?.t === t ? tk[p++] : null);
    const startsAtom = k => k && (k.t === 'num' || k.t === 'x' || k.t === 'fn' || k.t === '(');
    function expr() {
      let a = term();
      for (;;) {
        if (eat('+')) { const l = a, r = term(); a = x => l(x) + r(x); }
        else if (eat('-')) { const l = a, r = term(); a = x => l(x) - r(x); }
        else return a;
      }
    }
    function term() {
      let a = unary();
      for (;;) {
        if (eat('*')) { const l = a, r = unary(); a = x => l(x) * r(x); }
        else if (eat('/')) { const l = a, r = unary(); a = x => l(x) / r(x); }
        else if (startsAtom(peek())) { const l = a, r = power(); a = x => l(x) * r(x); }   // 2x, 3(x+1), x sin x
        else return a;
      }
    }
    function unary() {
      if (eat('-')) { const a = unary(); return x => -a(x); }
      if (eat('+')) return unary();
      return power();
    }
    function power() {
      const b = atom();
      if (eat('^')) {
        const e = unary();
        return x => {
          const bv = b(x), ev = e(x);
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
      if (k.t === '(') { const a = expr(); if (!eat(')')) throw new Error('괄호'); return a; }
      if (k.t === '|') { const a = expr(); if (!eat('|')) throw new Error('절댓값'); return x => Math.abs(a(x)); }
      if (k.t === 'fn') {
        const f = FUNCS[k.v];
        // sin^2 x → (sin x)^2
        if (peek()?.t === '^') { eat('^'); const e = unary(), arg = power(); return x => Math.pow(f(arg(x)), e(x)); }
        const arg = peek()?.t === '(' ? atom() : power();
        return x => f(arg(x));
      }
      throw new Error('식을 읽지 못함');
    }
    const f = expr();
    if (p < tk.length) throw new Error('식 뒷부분을 읽지 못함');
    return f;
  }

  // ── 2. 그래프 ────────────────────────────────────────────────────────────────────────
  const PALETTE = { blue: '#1f4fd1', red: '#dc2626', green: '#15803d', orange: '#ea580c', purple: '#7c3aed', black: '#1f2937', gray: '#6b7280', pink: '#db2777' };
  const color = (c, i = 0) => (/^#[0-9a-f]{3,8}$/i.test(c || '') ? c : PALETTE[c] || ['#1f4fd1', '#dc2626', '#15803d', '#7c3aed'][i % 4]);
  const W = 400, H = 300, PAD = { l: 26, r: 18, t: 16, b: 26 };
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

  // 두 점을 지나는 직선·접선은 AI가 식을 셈하지 않고 점만 준다 (어림한 식은 점을 비껴 갔다)
  function lineFn(g) {
    if (!g || typeof g !== 'object') return g;
    const T = g.through, num4 = v => +v.toPrecision(10);
    try {
      let m, p;
      if (Array.isArray(T) && T.length > 1 && +T[0][0] !== +T[1][0]) { p = T[0].map(Number); m = (T[1][1] - T[0][1]) / (T[1][0] - T[0][0]); }
      else if (g.tangent && Number.isFinite(+g.at)) { const f = parseExpr(g.tangent), a = +g.at, h = 1e-4; p = [a, f(a)]; m = (f(a + h) - f(a - h)) / (2 * h); }
      if (Number.isFinite(m) && p.every(Number.isFinite)) return { ...g, f: `(${num4(m)})*(x-(${num4(p[0])}))+(${num4(p[1])})` };
    } catch { /* 아래로 */ }
    return g;
  }

  // 사용자의 그래프 사양을 정리 (범위가 없으면 함수 값으로 자동)
  function normSpec(c) {
    const fns = (Array.isArray(c.fns) ? c.fns : c.f ? [{ f: c.f, label: c.label }] : [])
      .map(g => (typeof g === 'string' ? { f: g } : lineFn(g))).filter(g => g && g.f).slice(0, 5);
    let [x0, x1] = Array.isArray(c.x) ? c.x.map(Number) : [-5, 5];
    if (!(x1 > x0)) [x0, x1] = [-5, 5];
    const comp = fns.map(g => { try { return parseExpr(g.f); } catch { return null; } });
    let y0, y1;
    if (Array.isArray(c.y) && +c.y[1] > +c.y[0]) [y0, y1] = c.y.map(Number);
    else {
      const ys = [];
      comp.forEach(f => { if (f) for (let i = 0; i <= 200; i++) { const v = f(x0 + (x1 - x0) * i / 200); if (Number.isFinite(v)) ys.push(v); } });
      (c.points || []).forEach(pt => Number.isFinite(+pt.y) && ys.push(+pt.y));
      ys.sort((a, b) => a - b);
      if (ys.length) {
        const lo = ys[Math.floor(ys.length * 0.03)], hi = ys[Math.ceil(ys.length * 0.97) - 1];
        const m = Math.max(0.5, (hi - lo) * 0.12);
        y0 = Math.min(lo - m, 0 < hi ? Math.min(0, lo - m) : lo - m); y1 = Math.max(hi + m, 0 > lo ? Math.max(0, hi + m) : hi + m);
        // 원점이 조금만 벗어나면 축이 보이게 넓힌다
        if (y0 > 0 && y0 < (y1 - y0) * 0.4) y0 = -(y1 - y0) * 0.06;
        if (y1 < 0 && -y1 < (y1 - y0) * 0.4) y1 = (y1 - y0) * 0.06;
      } else [y0, y1] = [-5, 5];
    }
    // AI가 적은 범위 밖에 점을 찍으면 상자 밖(제목 위)에 그려졌다: 가까우면 범위를 넓혀 담고, 너무 멀면 그 점은 안 그린다
    const wide = (a, b, vs) => { const s = b - a, far = vs.filter(v => Number.isFinite(v) && v > a - s * 1.5 && v < b + s * 1.5), lo = Math.min(a, ...far), hi = Math.max(b, ...far); return [lo < a ? lo - s * .08 : a, hi > b ? hi + s * .12 : b]; };
    const spots = [].concat(c.points || []).filter(Boolean).map(p => [+p.x, +p.y]).concat([].concat(c.lines || []).flatMap(l => (Array.isArray(l?.from) && Array.isArray(l?.to) ? [l.from, l.to] : [])));
    [x0, x1] = wide(x0, x1, spots.map(p => +p[0])); [y0, y1] = wide(y0, y1, spots.map(p => +p[1]));
    return { fns, comp, x0, x1, y0, y1 };
  }

  function renderGraph(c) {
    const s = normSpec(c);
    const sx = x => PAD.l + (x - s.x0) / (s.x1 - s.x0) * (W - PAD.l - PAD.r);
    const sy = y => H - PAD.b - (y - s.y0) / (s.y1 - s.y0) * (H - PAD.t - PAD.b);
    const svg = el('svg', { viewBox: `0 -12 ${W + 16} ${H + 12}`, class: 'bk-graph', 'data-spec': JSON.stringify({ x0: s.x0, x1: s.x1, y0: s.y0, y1: s.y1 }) });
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
    axes.append(el('text', { class: 'bk-ax-lbl bk-fade', x: W - 1, y: ax + 5 }, c.xlabel || 'x'));   // 화살표 끝 오른쪽: 곡선과 안 겹친다
    axes.append(el('text', { class: 'bk-ax-lbl bk-fade', x: ay + 8, y: 4 }, c.ylabel || 'y'));   // 화살표 끝 위쪽 여백
    if (s.x0 <= 0 && s.x1 >= 0 && s.y0 <= 0 && s.y1 >= 0) axes.append(el('text', { class: 'bk-tick bk-fade', x: ay - 5, y: ax + 15, 'text-anchor': 'end' }, 'O'));
    // 눈금: 너무 촘촘하지 않게, 정수 위주. 점 라벨과 같은 값 눈금은 굳이 쓰지 않아도 되지만 학생이 읽기 좋게 남긴다
    const usePi = c.ticks === 'pi' || (c.ticks !== 'num' && s.fns.some(g => /sin|cos|tan/.test(g.f)) && s.x1 - s.x0 >= 3);
    const xt = usePi ? piTicks(s.x0, s.x1) : (() => {
      const st = niceStep(s.x1 - s.x0), out = [];
      for (let v = Math.ceil(s.x0 / st) * st; v <= s.x1 + 1e-9; v += st) if (Math.abs(v) > st / 2) out.push({ v, lbl: fmt(v) });
      return out;
    })();
    const yst = niceStep(s.y1 - s.y0, 6), yt = [];
    for (let v = Math.ceil(s.y0 / yst) * yst; v <= s.y1 + 1e-9; v += yst) if (Math.abs(v) > yst / 2) yt.push({ v, lbl: fmt(v) });
    const ticks = el('g', { class: 'bk-ticks bk-fade' });
    xt.forEach(t => {
      const X = sx(t.v);
      if (X < PAD.l + 4 || X > W - PAD.r - 2) return;
      ticks.append(el('path', { d: `M${X} ${ax - 3.5}V${ax + 3.5}`, class: 'bk-tickmark' }));
      ticks.append(el('text', { class: 'bk-tick', x: X, y: Math.min(H - 4, ax + 17), 'text-anchor': 'middle' }, t.lbl));
    });
    yt.forEach(t => {
      const Y = sy(t.v);
      if (Y < PAD.t + 6 || Y > H - PAD.b - 2) return;
      ticks.append(el('path', { d: `M${ay - 3.5} ${Y}H${ay + 3.5}`, class: 'bk-tickmark' }));
      ticks.append(el('text', { class: 'bk-tick', x: ay - 7, y: Y + 5, 'text-anchor': 'end' }, t.lbl));
    });
    svg.append(axes, ticks);
    svg._map = { sx, sy, s };
    addLayer(svg, c, true);
    return svg;
  }

  // 같은 그래프 위에 덧그리기 (함수·점·점선·넓이). 수학 좌표 그대로 받는다
  function addLayer(svg, c, first = false) {
    const spec = svg._map?.s || JSON.parse(svg.dataset.spec || '{}');
    const sx = x => PAD.l + (x - spec.x0) / (spec.x1 - spec.x0) * (W - PAD.l - PAD.r);
    const sy = y => H - PAD.b - (y - spec.y0) / (spec.y1 - spec.y0) * (H - PAD.t - PAD.b);
    const cid = svg.dataset.clip;
    const g = el('g', { class: 'bk-layer' + (first ? '' : ' bk-added') });
    const yr = spec.y1 - spec.y0;
    const want = [];   // 이번에 쓸 이름표들 { txt, col, cls, cands: [[x, y, 정렬, 기본 벌점]…] }: 선을 다 그은 뒤 한꺼번에 자리를 잡는다

    // 넓이 칠하기: f와 g(기본 x축) 사이, from~to
    for (const sh of [].concat(c.shade || [])) {
      try {
        const f = parseExpr(sh.f || '0'), h = parseExpr(sh.g || '0');
        const a = num(sh.from, spec.x0), b = num(sh.to, spec.x1), n = 120, top = [], bot = [];
        for (let i = 0; i <= n; i++) {
          const x = a + (b - a) * i / n, fv = f(x), hv = h(x);
          if (!Number.isFinite(fv) || !Number.isFinite(hv)) continue;
          top.push(`${sx(x).toFixed(1)} ${sy(fv).toFixed(1)}`); bot.unshift(`${sx(x).toFixed(1)} ${sy(hv).toFixed(1)}`);
        }
        if (top.length > 1) g.append(el('path', { class: 'bk-shade bk-fade', d: `M${top.join('L')}L${bot.join('L')}Z`, fill: color(sh.color || 'blue'), 'clip-path': `url(#${cid})` }));
        if (sh.label) {
          // 이름표는 칠한 영역의 '넓은 속'에: 높이와 양끝까지 거리가 함께 큰 곳
          let xm = (a + b) / 2, best = -1;
          for (let i = 1; i < 40; i++) { const x = a + (b - a) * i / 40, ht = Math.abs(f(x) - h(x)), sc = ht / yr * Math.min(x - a, b - x) / (b - a);
            if (Number.isFinite(sc) && sc > best) { best = sc; xm = x; } }
          const ym = h(xm) + (f(xm) - h(xm)) * 0.4;
          if (Number.isFinite(ym)) {
            const cands = [[sx(xm), sy(ym) + 5, 'middle', 0]];
            for (const fx of [xm, xm + (b - xm) * .35, xm - (xm - a) * .35, xm + (b - xm) * .6]) for (const r of [.25, .55, .75]) { const y = h(fx) + (f(fx) - h(fx)) * r; if (Number.isFinite(y)) cands.push([sx(fx), sy(y) + 5, 'middle', 2 + cands.length * .4]); }
            want.push({ txt: prettyLabel(sh.label).slice(0, 24), col: color(sh.color || 'blue'), cls: 'bk-plabel', cands, order: 3 });
          }
        }
      } catch { /* 식이 틀리면 그 칠하기만 건너뛴다 */ }
    }

    // 리만 합 직사각형: 선생님이 곡선 아래에 막대를 하나씩 그려 넣듯 (넓이·정적분 수업)
    // 더 잘게 나눈 막대를 새로 그리면 예전 막대는 지운다 (선생님이 지우고 다시 그리듯, 겹쳐 쌓지 않게)
    if ([].concat(c.rects || []).length) svg.querySelectorAll('.bk-rect').forEach(n => n.remove());
    for (const rc of [].concat(c.rects || [])) {
      try {
        const f = parseExpr(rc.f || '0');
        const a = num(rc.from, spec.x0), b = num(rc.to, spec.x1), n = Math.max(1, Math.min(40, Math.round(num(rc.n, 4))));
        const rule = rc.rule === 'left' || rc.rule === 'mid' ? rc.rule : 'right', dx = (b - a) / n, col = color(rc.color || 'orange');
        for (let i = 0; i < n; i++) {
          const xl = a + i * dx, xr = xl + dx, xs = rule === 'left' ? xl : rule === 'mid' ? xl + dx / 2 : xr, hv = f(xs);
          if (!Number.isFinite(hv)) continue;
          const d = `M${sx(xl).toFixed(1)} ${sy(0).toFixed(1)}V${sy(hv).toFixed(1)}H${sx(xr).toFixed(1)}V${sy(0).toFixed(1)}`;
          g.append(el('path', { class: 'bk-shade bk-fade bk-rect', d: d + 'Z', fill: col, 'clip-path': `url(#${cid})` }));
          g.append(el('path', { class: 'bk-draw bk-guide bk-rect', d, stroke: col, pathLength: 1, 'clip-path': `url(#${cid})` }));
        }
        if (rc.label) {
          // 이름표 자리 후보: 막대마다 위쪽, 키 큰 막대는 속 아래쪽, 그리고 그래프 왼쪽 위 빈 곳. 곡선을 다 그린 뒤 안 겹치는 곳을 고른다
          const cands = [];
          for (let k = 0; k < n; k++) {
            const i = (Math.floor(n / 2) + (k % 2 ? -1 : 1) * Math.ceil(k / 2) + n) % n;
            const xm = a + (i + 0.5) * dx, xs = rule === 'left' ? a + i * dx : rule === 'mid' ? xm : a + (i + 1) * dx, hv = f(xs);
            if (!Number.isFinite(hv)) continue;
            cands.push([sx(xm), Math.max(PAD.t + 14, sy(Math.max(0, hv)) - 8), 'middle', k * 2]);
            if (sy(0) - sy(Math.max(0, hv)) > 34) cands.push([sx(xm), sy(0) - 8, 'middle', 8 + k * 2]);
          }
          cands.push([PAD.l + 10, PAD.t + 16, 'start', 14], [PAD.l + 10, PAD.t + 38, 'start', 16]);
          want.push({ txt: prettyLabel(rc.label).slice(0, 24), col, cls: 'bk-plabel bk-rect', cands, order: 4 });
        }
      } catch { /* 식이 틀리면 그 막대만 건너뛴다 */ }
    }

    // 점선 보조선: x=c 세로선, y=c 가로선, 두 점 잇기
    for (const ln of [].concat(c.lines || [])) {
      let d = '';
      if (Number.isFinite(+ln.x) && ln.from == null) d = `M${sx(+ln.x)} ${sy(spec.y0)}V${sy(spec.y1)}`;
      else if (Number.isFinite(+ln.y) && ln.from == null) d = `M${sx(spec.x0)} ${sy(+ln.y)}H${sx(spec.x1)}`;
      else if (Array.isArray(ln.from) && Array.isArray(ln.to)) d = `M${sx(+ln.from[0])} ${sy(+ln.from[1])}L${sx(+ln.to[0])} ${sy(+ln.to[1])}`;
      if (!d || d.includes('NaN')) continue;
      g.append(el('path', { class: 'bk-draw bk-guide', d, stroke: color(ln.color || 'gray'), 'stroke-dasharray': ln.dash === false ? null : '5 5', pathLength: ln.dash === false ? 1 : null, 'clip-path': `url(#${cid})` }));
      if (ln.label) {
        // 이름표 자리 후보: 선을 따라가며 위아래(세로선이면 양옆)
        const cands = [], [x0, y0, x1, y1] = Number.isFinite(+ln.x) && ln.from == null ? [sx(+ln.x), PAD.t, sx(+ln.x), H - PAD.b] : Number.isFinite(+ln.y) && ln.from == null ? [PAD.l, sy(+ln.y), W - PAD.r, sy(+ln.y)] : [sx(+ln.from[0]), sy(+ln.from[1]), sx(+ln.to[0]), sy(+ln.to[1])];
        const steep = Math.abs(y1 - y0) > Math.abs(x1 - x0), up = steep && y1 > y0;
        for (const [i, k] of [.97, .86, .74, .6, .45, .3, .16, .04].entries()) {
          const t = up ? 1 - k : k, X = x0 + (x1 - x0) * t, Y = y0 + (y1 - y0) * t;
          if (steep) cands.push([X + 6, Y + 6, 'start', i * 1.5], [X - 6, Y + 6, 'end', i * 1.5 + 1]);
          else cands.push([X, Y - 7, k > .8 ? 'end' : k < .1 ? 'start' : 'middle', i * 1.5], [X, Y + 19, k > .8 ? 'end' : k < .1 ? 'start' : 'middle', i * 1.5 + 1]);
        }
        want.push({ txt: prettyLabel(ln.label).slice(0, 24), col: color(ln.color || 'gray'), cls: 'bk-plabel', cands, order: 1 });
      }
    }

    // 함수 곡선: 촘촘히 계산해서 끊기는 곳(점근선)은 나눠 그린다
    const fnLabels = [];
    (Array.isArray(c.fns) ? c.fns : c.f ? [{ f: c.f, label: c.label }] : []).slice(0, 5).forEach((fn, i) => {
      fn = typeof fn === 'string' ? { f: fn } : lineFn(fn);
      let f;
      try { f = parseExpr(fn.f); } catch { return; }
      const a = Array.isArray(fn.domain) ? Math.max(spec.x0, +fn.domain[0]) : spec.x0;
      const b = Array.isArray(fn.domain) ? Math.min(spec.x1, +fn.domain[1]) : spec.x1;
      const n = 480, segs = [], asym = [];
      let cur = [], prev = null, last = null, lastX = null;
      const out = v => v > spec.y1 || v < spec.y0, mid = spec.y0 + yr / 2;
      for (let k = 0; k <= n; k++) {
        const x = a + (b - a) * k / n, y = f(x);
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
      const col = color(fn.color, i + (first ? 0 : 1));
      if (fn.asymptotes !== false) for (const xa of asym.slice(0, 8)) if (!(xa === 0 && spec.y0 <= 0 && spec.y1 >= 0))   // x=0이면 y축이 곧 점근선
        g.append(el('path', { class: 'bk-draw bk-guide', d: `M${sx(xa).toFixed(1)} ${sy(spec.y0)}V${sy(spec.y1)}`, stroke: col, 'stroke-dasharray': '3 5', opacity: .55 }));
      segs.forEach(seg => g.append(el('path', {
        class: 'bk-draw bk-curve', d: 'M' + seg.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L'),
        stroke: col, pathLength: 1, 'clip-path': `url(#${cid})`, 'stroke-dasharray': fn.dash ? '7 6' : null,
      })));
      if (fn.label) fnLabels.push({ segs, col, txt: prettyLabel(fn.label).slice(0, 30) });
    });
    // 곡선 이름표: 자기 곡선을 따라가며 네 귀퉁이가 후보. 오른쪽 끝 가까이를 조금 더 좋아한다
    for (const L of fnLabels) {
      const vis = L.segs.flat().filter(p => p[1] > PAD.t + 4 && p[1] < H - PAD.b - 4 && p[0] > PAD.l + 4 && p[0] < W - PAD.r - 4), cands = [];
      for (let j = vis.length - 1; j >= 0; j -= Math.max(1, Math.floor(vis.length / 16)))
        for (const [dx, dy, anc] of [[-7, -9, 'end'], [8, -9, 'start'], [8, 21, 'start'], [-7, 21, 'end']]) cands.push([vis[j][0] + dx, vis[j][1] + dy, anc, (1 - j / vis.length) * 14]);
      if (cands.length) want.push({ txt: L.txt, col: L.col, cls: 'bk-flabel', cands, order: 2 });
    }

    // 점: 점 + 이름표. 이름표는 곡선·다른 이름표와 덜 겹치는 쪽에 둔다
    for (const pt of [].concat(c.points || []).slice(0, 12)) {
      const X = sx(+pt.x), Y = sy(+pt.y);
      if (!Number.isFinite(X) || !Number.isFinite(Y) || X < PAD.l - 6 || X > W - PAD.r + 6 || Y < PAD.t - 6 || Y > H - PAD.b + 6) continue;   // 범위 밖의 점은 상자 밖에 찍지 않는다
      const col = color(pt.color || 'red');
      if (pt.guide) {
        g.append(el('path', { class: 'bk-draw bk-guide', d: `M${X} ${Y}V${sy(Math.min(Math.max(0, spec.y0), spec.y1))}`, stroke: '#6b7280', 'stroke-dasharray': '4 4' }));
        g.append(el('path', { class: 'bk-draw bk-guide', d: `M${X} ${Y}H${sx(Math.min(Math.max(0, spec.x0), spec.x1))}`, stroke: '#6b7280', 'stroke-dasharray': '4 4' }));
      }
      g.append(el('circle', { class: 'bk-pop', 'data-n': /^\$?([A-Z]['′]?\d?)(?![a-zA-Z])/.exec(pt.label || '')?.[1] || null, cx: X, cy: Y, r: pt.open ? 4.2 : 4.6, fill: pt.open ? '#fff' : col, stroke: col, 'stroke-width': 2 }));
      if (pt.label) {
        const cands = [[9, -10, 'start', 0], [-9, -10, 'end', .6], [9, 21, 'start', 1.2], [-9, 21, 'end', 1.8], [0, -13, 'middle', 2], [0, 24, 'middle', 2.4], [11, 6, 'start', 2.4], [-11, 6, 'end', 3],
          [14, -26, 'start', 7], [-14, -26, 'end', 7.5], [14, 38, 'start', 8], [-14, 38, 'end', 8.5], [26, -12, 'start', 8], [-26, -12, 'end', 8.5], [26, 22, 'start', 9], [-26, 22, 'end', 9.5]].map(([dx, dy, anc, p]) => [X + dx, Y + dy, anc, p]);
        want.push({ txt: prettyLabel(pt.label).slice(0, 26), col, cls: 'bk-plabel', cands, order: 0 });
      }
    }
    svg.append(g);
    placeLabels(svg, g, want);
    return g;
  }

  // ── 이름표 자리: 그래프 위 글자는 모두 한 규칙으로 놓는다 ─────────────────────────────────
  // 후보 자리마다 다른 이름표 · 눈금 숫자 · 점 · 곡선 · 점선과 겹치는 만큼 벌점을 매겨 가장 싼 자리에 쓴다.
  // 나중에 덧그린 선이 앞서 쓴 이름표를 가리면, 그 이름표도 후보(data-c) 가운데 빈자리로 옮긴다.
  let ruler = null;
  const LBL = 24, TICK = 15, AXIS = 18;     // 그래프 글자 크기: index.html의 .bk-plabel·.bk-tick·.bk-ax-lbl과 같게. 컴퓨터 옆 칸에서는 그래프가 0.7배로 줄어 20·12는 읽기 어려웠다
  function penW(s, fs = LBL) {   // 손글씨 글꼴의 폭: 글꼴이 와 있으면 재고, 없으면 글꼴에서 뽑아 둔 평균으로
    try {
      const face = globalThis.LangKit?.hand ?? '"Nanum Pen Script"'; if (document.fonts?.check?.('20px ' + face)) { ruler ??= document.createElement('canvas').getContext('2d'); if (ruler) { ruler.font = `${fs}px ${face}, cursive`; const w = ruler.measureText(s).width; if (w > 0) return w; } }
    } catch { /* 표로 어림 */ }
    return [...String(s)].reduce((a, c) => a + (/[\u3040-\u30ff\u3400-\u9fff]/.test(c) ? 1 : /[가-힣①-⑳★□]/.test(c) ? .6 : /[mwMW]/.test(c) ? .61 : /[ (),.:'′|ijl]/.test(c) ? .27 : /[A-Z=+−\-<>×÷≤≥≠→∞√]/.test(c) ? .45 : /[α-ωΑ-Ω²³√]/.test(c) ? .55 : .37), 0) * fs;
  }
  const boxAt = (x, y, anc, w, fs = LBL) => ({ x: anc === 'end' ? x - w : anc === 'middle' ? x - w / 2 : x, y: y - fs * .74, w, h: fs * .94 });
  function boxOfText(t) { const fs = t.classList.contains('bk-tick') ? TICK : t.classList.contains('bk-ax-lbl') ? AXIS : LBL; return boxAt(+t.getAttribute('x'), +t.getAttribute('y'), t.getAttribute('text-anchor'), fs === LBL ? penW(t.textContent) : t.textContent.length * fs * .56, fs); }
  function inkPoints(svg) {   // [x, y, 무게]: 곡선은 무겁게, 점선·축은 가볍게
    const out = [];
    for (const p of svg.querySelectorAll('.bk-curve, .bk-guide, .bk-axes path')) {
      const wt = p.classList.contains('bk-curve') ? 3 : p.classList.contains('bk-guide') ? 2.2 : 1.4, q = []; let x = 0, y = 0;
      for (const [, c, a] of (p.getAttribute('d') || '').matchAll(/([MLHV])([^MLHVZ]*)/g)) { const v = (a.match(/-?\d+(?:\.\d+)?/g) || []).map(Number); if (c === 'H') x = v[0]; else if (c === 'V') y = v[0]; else [x, y] = v; q.push([x, y, c === 'M']); }
      for (let i = 1; i < q.length; i++) { if (q[i][2]) continue; const [ax, ay] = q[i - 1], [bx, by] = q[i], n = Math.min(200, Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 3))); for (let k = 0; k <= n; k++) out.push([ax + (bx - ax) * k / n, ay + (by - ay) * k / n, wt * (n > 1 ? 1 : .6)]); }
    }
    return out;
  }
  function placeLabels(svg, g, want) {
    const ink = inkPoints(svg), R = v => Math.round(v * 10) / 10;
    const solid = [...svg.querySelectorAll('.bk-ax-lbl')].map(t => ({ ...boxOfText(t), wt: 160 }))
      .concat([...svg.querySelectorAll('.bk-tick')].map(t => ({ ...boxOfText(t), wt: 60 })), [...svg.querySelectorAll('circle.bk-pop')].map(c => ({ x: +c.getAttribute('cx') - 5, y: +c.getAttribute('cy') - 5, w: 10, h: 10, wt: 90 })));
    const texts = [...svg.querySelectorAll('.bk-layer text')].filter(t => !t.classList.contains('bk-tick') && !t.classList.contains('bk-ax-lbl')).map(t => ({ t, b: boxOfText(t) }));
    // figkit이 이 그래프 위에 따로 쓴 글자(길이·각·메모)도 피한다
    for (const b of svg._fig?.boxes || []) if (!texts.some(q => Math.abs(q.b.x - b[0]) < 6 && Math.abs(q.b.y - b[1]) < 6)) solid.push({ x: b[0], y: b[1], w: b[2], h: b[3], wt: 200 });
    const over = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
    const cost = (B, me) => {
      let c = 0;
      c += 900 * (Math.max(0, 1 - B.x) + Math.max(0, B.x + B.w - W - 14)) / B.w + 900 * (Math.max(0, -10 - B.y) + Math.max(0, B.y + B.h - H + 1)) / B.h;
      for (const q of texts) if (q.t !== me) { const o = over(B, q.b); if (o) c += 60 + 420 * o / Math.min(B.w * B.h, q.b.w * q.b.h); }
      for (const q of solid) { const o = over(B, q); if (o) c += q.wt * (.15 + o / Math.min(B.w * B.h, q.w * q.h)); }
      let k = 0; for (const p of ink) if (p[0] > B.x - 1 && p[0] < B.x + B.w + 1 && p[1] > B.y + 1 && p[1] < B.y + B.h - 1) k += p[2];
      return c + Math.min(90, k * 1.6);
    };
    const pick = (cands, w, me) => { let best = null; for (const [x, y, anc, p] of cands) { const c = cost(boxAt(x, y, anc, w), me) + p; if (!best || c < best.c) best = { c, x, y, anc }; } return best; };
    for (const L of want.sort((a, b) => a.order - b.order)) {
      const w = penW(L.txt), b = pick(L.cands, w); if (!b) continue;
      const t = el('text', { class: L.cls + ' bk-fade', x: R(b.x), y: R(b.y), 'text-anchor': b.anc, fill: L.col, 'data-c': JSON.stringify(L.cands.slice(0, 48).map(q => [R(q[0]), R(q[1]), q[2][0], R(q[3])])) }, L.txt);
      g.append(t); window.MendKit?.rich?.(t.firstChild, LBL); texts.push({ t, b: boxAt(b.x, b.y, b.anc, w) });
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

  // 그리는 모습: 축 → 눈금 → 곡선(펜이 따라감) → 점 → 이름표 순서. pace: 빠르기 배율, 또는 평소 걸리는 시간(ms)을 받아 배율을 정하는 함수
  async function animateGraph(target, { pace = 1, pencil, visit, ink, alive = () => true } = {}) {
    const root = target.closest?.('svg') ? target : target;
    const draws = [...root.querySelectorAll('.bk-draw')], fades = [...root.querySelectorAll('.bk-fade')], pops = [...root.querySelectorAll('.bk-pop')];
    const hide = [];
    draws.forEach(p => { if (!p.getAttribute('stroke-dasharray') || p.getAttribute('pathLength')) { p.style.strokeDasharray = '1'; p.style.strokeDashoffset = '1'; } else { p.style.opacity = '0'; } hide.push(p); });
    fades.forEach(n => { n.style.opacity = '0'; });
    pops.forEach(n => { n.style.opacity = '0'; });
    const drawMs = p => (p.classList.contains('bk-curve') ? 2400 : p.classList.contains('bk-guide') ? 700 : 900), isText = n => n.tagName === 'text', fadeMs = n => (n.classList.contains('bk-shade') ? 600 : isText(n) ? Math.max(350, Math.min(2400, n.textContent.replace(/\s/g, '').length * 280)) : 320);
    if (typeof pace === 'function') pace = pace(draws.reduce((a, p) => a + drawMs(p), 0) + pops.reduce((a, n) => a + (isText(n) ? fadeMs(n) : 260), 0) + fades.reduce((a, n) => a + (n.closest('.bk-axes, .bk-ticks') ? 0 : fadeMs(n)), 0));
    const run = async (n, frames, ms) => { await n.animate(frames, { duration: ms * pace, easing: 'ease-in-out', fill: 'forwards' }).finished.catch(() => {}); };
    try {
      for (const p of draws) {
        if (!alive()) return;                 // 설명을 멈췄으면 나머지는 바로 다 보이게 (아래 finally)
        const isCurve = p.classList.contains('bk-curve');
        const ms = drawMs(p);
        if (p.style.opacity === '0') { await run(p, [{ opacity: 0 }, { opacity: 1 }], ms); continue; }
        const anim = p.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: ms * pace, easing: isCurve ? 'linear' : 'ease-out', fill: 'forwards' });
        pencil?.(p, anim, ms * pace);
        await anim.finished.catch(() => {});
        if (p.closest('.bk-axes')) fades.filter(n => n.closest('.bk-axes') || n.closest('.bk-ticks')).forEach(n => run(n, [{ opacity: 0 }, { opacity: 1 }], 350));
      }
      // 점은 찍고 이름표는 쓴다: 연필(visit)이 그 자리로 옮겨 가며 하나씩
      const write = async n => { n.style.opacity = ''; await ink(n, fadeMs(n) * pace); };
      for (const n of pops) if (alive()) { if (ink && isText(n)) { await write(n); continue; } visit?.(n, 260 * pace); await run(n, [{ opacity: 0, transform: 'scale(.2)', transformOrigin: 'center', transformBox: 'fill-box' }, { opacity: 1, transform: 'scale(1)', transformOrigin: 'center', transformBox: 'fill-box' }], 260); }
      for (const n of fades) if (alive() && !n.closest('.bk-axes, .bk-ticks')) { if (ink && isText(n)) { await write(n); continue; } if (!n.classList.contains('bk-shade')) visit?.(n, fadeMs(n) * pace); await run(n, [{ opacity: 0 }, { opacity: n.classList.contains('bk-shade') ? .18 : 1 }], fadeMs(n)); }   // 칠하기는 연하게 스며들듯
    } finally {
      // 끝나면(또는 멈추면) 애니메이션 흔적을 지워 저장되는 그림이 깨끗하게
      draws.forEach(p => { p.getAnimations().forEach(a => a.cancel()); p.style.strokeDasharray = ''; p.style.strokeDashoffset = ''; p.style.opacity = ''; });
      [...fades, ...pops].forEach(n => { n.getAnimations().forEach(a => a.cancel()); n.style.opacity = ''; });
    }
  }

  // ── 3. 표 (증감표·부호표·값 표) ──────────────────────────────────────────────────────
  const ARROWS = { '↗': 'up', '↘': 'down', '→': 'flat', '↑': 'up', '↓': 'down', '/': 'up', '\\': 'down' };
  function renderTable(c, renderMath) {
    const rows = (Array.isArray(c.rows) ? c.rows : []).filter(Array.isArray).slice(0, 8).map(r => r.slice(0, 12));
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
    const measure = () => { const d = display ? host.querySelector('.katex-display') : null; if (d) return fitDisplay(d, minScale); const k = host.querySelector('.katex'), need = rawWidth(k); return need > avail + 1 ? avail / need : 1; };
    if (host.dataset.split || !host.querySelector('.katex')) put(tex);
    delete host.dataset.split;
    let best = { r: measure(), t: tex }, now = tex;
    if (best.r >= 0.93) return best.r;
    const room = display ? host.querySelector('.katex-display')?.clientWidth || avail : avail;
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

  function fitDisplay(d, minScale) {
    const k = d.querySelector(':scope > .katex') || d.querySelector('.katex');
    if (!k) return 1;
    k.style.fontSize = '';
    const avail = d.clientWidth, need = mathWidth(d, k);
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
  function fitBoard(item) {
    if (!item || !item.isConnected) return;
    const tex = item.dataset.tex;
    if (tex && window.katex) {
      // 화면 폭이 바뀌면 원래 한 줄 식부터 다시 맞춰 본다
      const r = writeFit(item, tex);
      if (window.TUTOR_DEV) item.title = `fit ${r.toFixed(2)} [${fitDisplay.last}]`;
      return;
    }
    if (!item.querySelector('table')) item.style.fontSize = '';
    // 글 카드 속 식: $$…$$ 와, 카드보다 긴 $…$ 도 글씨를 줄이기 전에 줄부터 바꿔 본다
    if (window.katex) for (const k of item.querySelectorAll('.katex')) {
      const d = k.parentElement?.classList.contains('katex-display') ? k.parentElement : null, host = (d || k).parentElement;
      if (!host || host === item || host.closest('table') || host.childElementCount !== 1) continue;
      const src = host.dataset.tex || k.querySelector('annotation[encoding="application/x-tex"]')?.textContent; if (!src) continue;
      if (d) { host.dataset.tex = src; writeFit(host, src); continue; }
      if (host.dataset.split) { window.katex.render(src, host, { displayMode: false, throwOnError: false }); delete host.dataset.split; }
      const room = contentWidth(item), wide = rawWidth(host.querySelector('.katex'));
      if (room > 0 && wide > room + 1) { host.dataset.tex = src; writeFit(host, src, { display: false, avail: room }); }
    }
    // 증감표가 칸이 많아 넘치면 표 글씨를 줄인다 (그래도 넘치면 옆으로 밀어 보기)
    const tb = item.querySelector(':scope > table.bk-table');
    if (tb) {
      tb.style.fontSize = ''; tb.classList.remove('bk-tight');
      const avail = contentWidth(item);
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

  window.BoardKit = { prettyLabel, bigFrac, parseExpr, renderGraph, addLayer, animateGraph, renderTable, animateTable, fitBoard, splitAtEquals, breakTex };
})();
