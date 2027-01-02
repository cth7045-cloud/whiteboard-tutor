// 그림 위에 생각을 덧그리는 도구: 도형 그림(figure)과, 그 위에 한 단계씩 얹는 표시(mark).
// AI는 좌표 대신 점 이름("A에서 BC에 내린 수선의 발 H", "선분 AH", "각 BAC")만 말하고, 자리는 여기서 계산한다.
// 그래서 보조선·직각·각·길이·색칠이 꼭짓점에 정확히 붙는다. 바탕은 네 가지를 같은 방식으로 다룬다:
//   figure(AI가 시작한 도형) · graph(boardkit 함수 그래프) · photo(학생이 올린 사진 속 그림) · page(교재 쪽 위)
// 상태(점 이름표·자리)는 svg의 data-fig에 적어 두므로, 저장한 수업을 다시 열어도 이어서 덧그릴 수 있다.
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make(root); else root.FigKit = make(root);
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg', W = 400;
  const INK = { red: '#dc2626', blue: '#1f4fd1', green: '#15803d', orange: '#d9650b', purple: '#7c3aed', pink: '#db2777', gray: '#6b7280', yellow: '#facc15', chalk: 'var(--chalk, #b45309)', black: 'currentColor', ink: 'currentColor' };
  const colorOf = (c, d) => INK[c] || (/^#[0-9a-f]{3,8}$/i.test(c || '') ? c : INK[d] || INK.red);
  const r1 = v => Math.round(v * 10) / 10, num = v => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')) && Number.isFinite(+v);
  const hyp = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  function el(tag, attrs = {}, text) {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, v);
    if (text != null) n.textContent = text;
    return n;
  }

  // ── 1. 짧은 수식 이름표 (3\sqrt{2}, \frac{a}{2}, 60^\circ, \theta): 손글씨로 쌓아 그린다 ───────────────
  const SYM = { theta: 'θ', alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', Delta: 'Δ', pi: 'π', phi: 'φ', varphi: 'φ', psi: 'ψ', omega: 'ω', lambda: 'λ', mu: 'μ', rho: 'ρ', sigma: 'σ', circ: '°', degree: '°', times: '×', cdot: '·', div: '÷', pm: '±', mp: '∓', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', to: '→', rightarrow: '→', Rightarrow: '⇒', therefore: '∴', perp: '⊥', parallel: '∥', angle: '∠', triangle: '△', infty: '∞', approx: '≈', equiv: '≡', sim: '∽', cong: '≡', ldots: '…', cdots: '⋯', prime: '′', quad: ' ', sin: 'sin', cos: 'cos', tan: 'tan', log: 'log', ln: 'ln', square: '□', star: '★' };
  const WID = { ' ': .24, '.': .2, ',': .23, '(': .3, ')': .28, '+': .43, '-': .37, '−': .4, '=': .4, '/': .32, '1': .22, '°': .32, '×': .4, '·': .24, '√': .5, '′': .2, '|': .22, ':': .3, 'I': .22, 'i': .24, 'l': .22, 'm': .62, 'w': .57, 'M': .61, 'W': .65, 't': .4 };
  let ruler = null;
  function wide(s, size) {
    // 손글씨 글꼴이 실제로 와 있으면 그 폭을 재고, 없으면 표로 어림한다
    try {
      const face = globalThis.LangKit?.hand ?? '"Nanum Pen Script"';
      if (typeof document !== 'undefined' && document.fonts?.check?.('20px ' + face)) {
        ruler ??= document.createElement('canvas').getContext('2d');
        if (ruler) { ruler.font = `${size}px ${face}, cursive`; const w = ruler.measureText(s).width; if (w > 0) return w; }
      }
    } catch { /* 어림으로 */ }
    let w = 0; for (const ch of s) w += WID[ch] ?? (/[\u3040-\u30ff\u3400-\u9fff]/.test(ch) ? 1 : /[가-힣]/.test(ch) ? .62 : /[α-ωΑ-Ω∠△⊥→⇒≤≥≠≈∞∴□★]/.test(ch) ? .62 : .4);
    return w * size;
  }
  function readTex(src) {
    if (root.MendKit?.tiny) src = root.MendKit.tiny(String(src ?? '').replace(/\$/g, ''), (t, low) => `${low ? '_' : '^'}{${t}}`);
    const s = String(src ?? '').replace(/\$/g, '').replace(/->/g, '→').replace(/\\left|\\right|\\displaystyle|\\!/g, '').replace(/\\[,;: ]/g, ' ').replace(/\\d?frac(\d)(\d)/g, '\\frac{$1}{$2}').replace(/\\t?d?frac/g, '\\frac').trim();
    let i = 0;
    const group = () => { while (s[i] === ' ') i++; if (s[i] === '{') { i++; const g = seq('}'); i++; return g; } return atom(); };
    function atom() {
      const ch = s[i];
      if (ch === '\\') {
        const m = /^\\([a-zA-Z]+|.)/.exec(s.slice(i)); if (!m) { i++; return { t: '' }; }
        i += m[0].length; const n = m[1];
        if (n === 'frac') return { f: [group(), group()] };
        if (n === 'sqrt') { let idx = null; if (s[i] === '[') { const e = s.indexOf(']', i); idx = s.slice(i + 1, e); i = e + 1; } return { r: group(), idx }; }
        if (n === 'overline' || n === 'bar') return { o: group() };
        if (n === 'vec' || n === 'overrightarrow') return { o: group(), v: true };
        if (/^(text|mathrm|mathbf|operatorname|rm|mathit)$/.test(n)) return group();
        if (n === 'ce' || n === 'pu') return group();
        return { t: SYM[n] ?? (n.length === 1 ? n : n) };
      }
      i++; return { t: ch === '-' ? '−' : ch === '*' ? '·' : ch };
    }
    function seq(end) {
      const out = [];
      while (i < s.length && s[i] !== end) {
        if (s[i] === '^' || s[i] === '_') {
          const up = s[i] === '^'; i++; const word = /^(?:max|min|net|tot|total|avg|end|ext|eff|rel)(?![a-zA-Z])/.exec(s.slice(i));   // f_max: 낱말 통째로 아래첨자
          if (word) i += word[0].length; const g = word ? { t: word[0] } : group();
          if (up && g.t === '°') { out.push(g); continue; }
          if (up && Array.isArray(g.q) && g.q.length === 1 && g.q[0].t === '°') { out.push(g.q[0]); continue; }
          out.push(up ? { up: g } : { dn: g }); continue;
        }
        if (s[i] === '{') { out.push(group()); continue; }
        if (s[i] === '}') { i++; continue; }
        const a = atom(), last = out.at(-1);
        if (a.t != null && last?.t != null) last.t += a.t; else out.push(a);
      }
      return { q: out };
    }
    return seq('');
  }
  // 상자 하나: 폭 w, 기준선 위 a, 아래 d, 그릴 것 g
  const ALIEN = /([α-ωΑ-Ω∠△□★⊥∥→⇒≤≥≠≈≡∽∞∴∵−∓⋯…′√·]+)/;
  function layTex(n, z) {
    if (n.t === 'I') { const zz = z * .72, w = zz * .4; return { w, a: z * .6, d: z * .1, g: [{ s: 'I', x: 0, y: 0, z: zz, alien: true }] }; }   // 손글씨 I는 숫자 1과 똑같이 보인다
    if (n.t != null && ALIEN.test(n.t)) { // 손글씨 글꼴에 없는 기호는 다른 글꼴이 대신 그리므로 크기를 맞춘다
      const R = { w: 0, a: z * .62, d: z * .16, g: [] };
      for (const s of n.t.split(ALIEN)) { if (!s) continue; const q = ALIEN.test(s), zz = q ? z * .72 : z, w = q ? (s === '·' ? zz * .3 : [...s].length * zz * .64) : wide(s, z); if (s.trim()) R.g.push({ s, x: R.w, y: 0, z: zz, alien: q }); R.w += w; }
      return R;
    }
    if (n.t != null) return { w: wide(n.t, z), a: z * .62, d: z * .16, g: n.t.trim() ? [{ s: n.t, x: 0, y: 0, z }] : [] };
    if (n.q) {
      const R = { w: 0, a: z * .5, d: z * .1, g: [] };
      for (const c of n.q) {
        const small = c.up || c.dn, b = layTex(small || c, small ? z * .7 : z), dy = c.up ? -z * .34 : c.dn ? z * .2 : 0;
        for (const g of b.g) R.g.push(shift(g, R.w, dy));
        R.a = Math.max(R.a, b.a - dy); R.d = Math.max(R.d, b.d + dy); R.w += b.w + (small ? z * .03 : 0);
      }
      return R;
    }
    if (n.f) {
      const p = layTex(n.f[0], z * .86), q = layTex(n.f[1], z * .86), w = Math.max(p.w, q.w) + z * .22, m = -z * .24;
      return { w: w + z * .08, a: p.a + p.d + z * .1 - m, d: q.a + q.d + z * .12 + m, g: [...p.g.map(g => shift(g, (w - p.w) / 2, m - p.d - z * .08)), { p: `M${r1(z * .03)} ${r1(m)}L${r1(w)} ${r1(m - z * .015)}`, x: 0, y: 0 }, ...q.g.map(g => shift(g, (w - q.w) / 2, m + q.a + z * .1))] };
    }
    if (n.r) {
      const b = layTex(n.r, z), x = z * .4, top = -b.a - z * .08;
      const g = [{ p: `M0 ${r1(-z * .2)}L${r1(z * .1)} ${r1(-z * .27)}L${r1(z * .22)} ${r1(b.d * .6)}L${r1(z * .36)} ${r1(top)}L${r1(x + b.w + z * .08)} ${r1(top)}`, x: 0, y: 0 }, ...b.g.map(q => shift(q, x, 0))];
      if (n.idx) g.push({ s: n.idx, x: 0, y: -z * .42, z: z * .5 });
      return { w: x + b.w + z * .12, a: -top + z * .04, d: b.d, g };
    }
    if (n.o) {
      const b = layTex(n.o, z), y = -b.a - z * .02;
      return { w: b.w, a: b.a + z * .12, d: b.d, g: [...b.g, { p: `M${r1(z * .02)} ${r1(y)}H${r1(b.w - z * .02)}${n.v ? `M${r1(b.w - z * .16)} ${r1(y - z * .09)}L${r1(b.w - z * .02)} ${r1(y)}L${r1(b.w - z * .16)} ${r1(y + z * .09)}` : ''}`, x: 0, y: 0 }] };
    }
    return { w: 0, a: 0, d: 0, g: [] };
  }
  const shift = (g, x, y) => ({ ...g, x: g.x + x, y: g.y + y });
  const label = (tex, z) => { const b = layTex(readTex(String(tex).slice(0, 60)), z); return { ...b, h: b.a + b.d }; };

  // ── 2. 바탕(frame): 좌표 → 그림판 자리, 점 이름표, 이미 그려진 곳 ───────────────────────────────
  const CELL = 5;
  function newFrame(o) {
    return { kind: 'figure', w: W, h: 300, a: [1, 0, 1, 0], pts: {}, seen: [], boxes: [], n: 0, k: 1, ink: new Set(), ...o };
  }
  const px = (F, p) => [F.a[1] + F.a[0] * p[0], F.a[3] + F.a[2] * p[1]];
  const un = (F, q) => [(q[0] - F.a[1]) / F.a[0], (q[1] - F.a[3]) / F.a[2]];
  const cellKey = (x, y) => (Math.floor(y / CELL) + 200) * 1000 + Math.floor(x / CELL) + 200;   // 그림 밖(음수)도 된다
  function stain(F, pts) { for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[i + 1] || a, n = Math.max(1, Math.ceil(hyp(a, b) / 3)); for (let k = 0; k <= n; k++) F.ink.add(cellKey(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n)); } }
  function inkIn(F, x, y, w, h) {
    const page = F.inkAt ? F.inkAt(x, y, w, h) : 0;   // 교재에 인쇄된 것 + 여기서 그은 것
    let n = 0, t = 0; for (let yy = y; yy < y + h; yy += CELL) for (let xx = x; xx < x + w; xx += CELL) { t++; if (F.ink.has(cellKey(xx, yy))) n++; }
    return Math.max(page, t ? n / t : 0);
  }
  function saveFrame(svg, F) {
    const { inkAt, ink, pencil, curves, ...rest } = F;
    rest.pts = Object.fromEntries(Object.entries(F.pts).map(([k, p]) => [k, [+p[0].toFixed(4), +p[1].toFixed(4)]]));
    rest.boxes = F.boxes.map(b => b.map(r1)); rest.ink = [...ink].map(v => v.toString(36)).join(' ');
    svg.setAttribute('data-fig', JSON.stringify(rest));
  }
  function loadFrame(svg) {
    if (svg._fig) return svg._fig;
    let F = null;
    try { const j = JSON.parse(svg.getAttribute('data-fig') || 'null'); if (j) { F = newFrame(j); F.ink = new Set(String(j.ink || '').split(' ').filter(Boolean).map(v => parseInt(v, 36))); } } catch { /* 옛 저장본 */ }
    if (!F && svg.classList?.contains('bk-graph')) F = graphFrame(svg);
    if (F) svg._fig = F;
    return F;
  }
  // boardkit 함수 그래프: 수학 좌표 그대로 쓴다 (그림판 400×h, 여백 l26 r18 t16 b26. h가 없는 옛 칠판은 300)
  function graphFrame(svg) {
    let s; try { s = JSON.parse(svg.getAttribute('data-spec') || 'null'); } catch { return null; }
    if (!s || !(s.x1 > s.x0) || !(s.y1 > s.y0)) return null;
    const kx = (400 - 44) / (s.x1 - s.x0), h = s.h > 0 ? s.h : 300, ky = (h - 42) / (s.y1 - s.y0);
    const F = newFrame({ kind: 'graph', w: 400, h, a: [kx, 26 - s.x0 * kx, -ky, h - 26 + s.y0 * ky], range: [s.x0, s.x1, s.y0, s.y1] });
    F.pts.O = [0, 0]; F.seen.push('O'); F.nl = 0;
    return F;
  }
  // boardkit이 그은 선(M·L·H·V) → 꺾은선들
  function trace(p) {
    const out = []; let x = 0, y = 0;
    for (const [, c, a] of (p.getAttribute('d') || '').matchAll(/([MLHV])([^MLHVZ]*)/g)) { const v = (a.match(/-?\d+(\.\d+)?/g) || []).map(Number); if (c === 'H') x = v[0]; else if (c === 'V') y = v[0]; else [x, y] = v; if (c === 'M' || !out.length) out.push([]); out.at(-1).push([x, y]); }
    return out;
  }
  // "y=5" 옆에, "l2" 옆에: 점 이름이 아니면 그래프에 적힌 이름표의 자리
  const bare = s => String(s ?? '').normalize('NFKC').replace(/[\s${}\\^_]/g, '').replace(/−/g, '-');
  const word = (F, v) => { const b = typeof v === 'string' && F.words?.find(q => q[0] === bare(v))?.[1]; return b ? [[b[0] + b[2] / 2, b[1] + b[3] / 2]] : null; };
  // 그래프에 새로 얹힌 곡선·점(graph_add)까지 그때그때 읽어 들인다
  function readGraph(F, svg) {
    const layers = svg.querySelectorAll('.bk-layer').length; if (F.nl === layers + 1) return; F.nl = layers + 1;
    svg.querySelectorAll('.bk-curve, .bk-guide, .bk-axes path').forEach(p => trace(p).forEach(q => stain(F, q)));
    svg.querySelectorAll('.bk-axes text, .bk-ticks-lbl text:not(.bk-off), .bk-layer text').forEach(t => { const x = +t.getAttribute('x'), y = +t.getAttribute('y'), w = wide(t.textContent, /tick/.test(t.getAttribute('class') || '') ? 15 : 20) + 4, an = t.getAttribute('text-anchor'); F.boxes.push([an === 'end' ? x - w : an === 'middle' ? x - w / 2 : x, y - 14, w, 18]); if (!t.closest('.bk-ticks-lbl')) (F.words ??= []).push([bare(t.textContent), F.boxes.at(-1)]); });
    svg.querySelectorAll('circle[data-n]').forEach(t => { const n = clean(t.getAttribute('data-n')); if (!n) return; F.pts[n] ??= un(F, [+t.getAttribute('cx'), +t.getAttribute('cy')]); if (!F.seen.includes(n)) F.seen.push(n); });
  }

  // ── 3. 점 찾기: 이름, 좌표, 만드는 법 ───────────────────────────────────────────────
  const clean = s => String(s).replace(/\\(?:overline|overrightarrow|vec|angle|triangle|mathrm|text|widehat|arc)\b/g, '').replace(/[∠△□{}$\s\\,·\-]/g, '').replace(/′|’/g, "'");
  function names(F, s) {
    const c = clean(s); if (!c) return null;
    if (F.pts[c]) return [c];
    const known = Object.keys(F.pts).sort((a, b) => b.length - a.length), out = [];
    for (let i = 0; i < c.length;) {
      const k = known.find(n => c.startsWith(n, i) && !(/^[A-Za-zΑ-ω]$/.test(n) && /['\d_]/.test(c[i + 1] || '') && known.includes((/^.[_\d']+/.exec(c.slice(i)) || [''])[0])));
      if (k) { out.push(k); i += k.length; continue; }
      const m = /^[A-Za-zΑ-ω]_?\d*'*/.exec(c.slice(i)); if (!m) return null;
      out.push(m[0]); i += m[0].length;
    }
    return out;
  }
  // 그래프에서는 "(2, 7)"·"[1, 0]"처럼 글로 적은 좌표도 좌표로, "(1,2)-(1,1.3)"·"[1,0] to [0.1,0]"은 두 점으로
  function xy(F, v) {
    if (F.kind !== 'graph' || typeof v !== 'string') return v;
    const t = v.replace(/\$/g, '').replace(/−/g, '-').trim();
    const s = /^[(\[]/.test(t) ? t : `(${t})`;
    const P = /[(\[]\s*(-?[\d.]+(?:\/\d+)?)\s*,\s*(-?[\d.]+(?:\/\d+)?)\s*[)\]]/g;
    const all = [...s.matchAll(P)];
    const rest = s.replace(P, '').replace(/\bto\b/gi, '').replace(/->/g, '');
    if (!all.length || /[^\s\-–~→,;]/.test(rest)) return v;
    const q = all.map(m => m.slice(1, 3).map(x => x.split('/').map(Number).reduce((a, b) => a / b)));
    return q.length > 1 ? q : q[0];
  }
  const isXY = v => Array.isArray(v) && v.length === 2 && num(v[0]) && num(v[1]);
  function point(F, v, depth = 0) {
    if (v == null || depth > 6) return null; v = xy(F, v);
    if (isXY(v)) return F.kind === 'photo' || F.kind === 'page' ? (F.snap ? F.snap([+v[1], +v[0]]) : null) : [+v[0], +v[1]];   // 사진에서는 [y, x] 0~1000
    if (typeof v === 'number') return F.dots?.[v] ? F.dots[v] : null;
    if (typeof v === 'string') {
      const c = clean(v); if (F.pts[c]) return F.pts[c];
      if (/^#?\d+$/.test(c) && F.dots) return F.dots[+c.replace('#', '')] || null;
      const n = names(F, v); return n?.length === 1 ? F.pts[n[0]] || null : null;
    }
    if (typeof v !== 'object') return null;
    const P = q => point(F, q, depth + 1), L = q => { const l = line(F, q, depth + 1); return l && l.length >= 2 ? [l[0], l[l.length - 1]] : null; };
    const up = F.a[2] < 0 ? 1 : -1;
    if (v.dot != null) return P(+v.dot) || (v.at ? P(v.at) : null);
    if (v.at != null) return P(v.at);
    if (v.f != null && num(v.x)) { try { const y = root.BoardKit.parseExpr(v.f)(+v.x); return Number.isFinite(y) ? [+v.x, y] : null; } catch { return null; } }
    if (v.foot != null && !Array.isArray(v.foot)) return P({ foot: [v.foot, v.to ?? v.on ?? v.line ?? v.base] });
    if (Array.isArray(v.foot) && v.foot.length === 3) return P({ foot: [v.foot[0], [v.foot[1], v.foot[2]]] });
    if (Array.isArray(v.meet) && v.meet.length === 4) return P({ meet: [[v.meet[0], v.meet[1]], [v.meet[2], v.meet[3]]] });
    if (v.intersect ?? v.intersection ?? v.cross) return P({ meet: v.intersect ?? v.intersection ?? v.cross });
    if (v.midpoint) return P({ mid: v.midpoint });
    if (num(v.x) && num(v.y)) return P([+v.x, +v.y]);
    if (v.mid) { const l = L(v.mid); return l && [(l[0][0] + l[1][0]) / 2, (l[0][1] + l[1][1]) / 2]; }
    if (v.on) { const q = Array.isArray(v.on) && num(v.on[v.on.length - 1]) ? v.on : null, l = L(q ? (q.length > 2 ? q.slice(0, -1) : q[0]) : v.on), t = q ? +q[q.length - 1] : num(v.t) ? +v.t : num(v.ratio) ? +v.ratio : .5; return l && [l[0][0] + (l[1][0] - l[0][0]) * t, l[0][1] + (l[1][1] - l[0][1]) * t]; }
    if (v.foot) { const p = P(v.foot[0]), l = L(v.foot[1]); if (!p || !l) return null; const dx = l[1][0] - l[0][0], dy = l[1][1] - l[0][1], q = dx * dx + dy * dy; if (!q) return null; const t = ((p[0] - l[0][0]) * dx + (p[1] - l[0][1]) * dy) / q; return [l[0][0] + dx * t, l[0][1] + dy * t]; }
    if (v.meet) { const a = L(v.meet[0]), b = L(v.meet[1]); if (!a || !b) return null; const x1 = a[1][0] - a[0][0], y1 = a[1][1] - a[0][1], x2 = b[1][0] - b[0][0], y2 = b[1][1] - b[0][1], d = x1 * y2 - y1 * x2; if (Math.abs(d) < 1e-9 * (Math.hypot(x1, y1) * Math.hypot(x2, y2) + 1e-9)) return null; const t = ((b[0][0] - a[0][0]) * y2 - (b[0][1] - a[0][1]) * x2) / d; return [a[0][0] + x1 * t, a[0][1] + y1 * t]; }
    if (v.mirror) { const f = P({ foot: v.mirror }), p = P(v.mirror[0]); return f && p && [2 * f[0] - p[0], 2 * f[1] - p[1]]; }
    if (v.shift) { // ["A","B","C"]: A를 벡터 BC만큼. ["P",[0,-3]] · ["P",0,-3] · ["P","BC"]로도 쓴다 (사진 위에서는 [ ]가 자리라서 뺀다)
      const w = Array.isArray(v.shift) ? v.shift : [v.shift, v.by ?? v.vector], p = P(w[0]), z = w.length > 2 && typeof w[1] === 'string' && !num(w[1]) && clean(w[1]) === clean(w[0]) ? [w[0], ...w.slice(2)] : w, d = isXY(z[1]) && z.length === 2 ? z[1] : z.length === 3 && num(z[1]) && num(z[2]) ? [z[1], z[2]] : null;   // ["P","P",[0,-4]]: P에서 (0,-4)만큼
      if (d) return p && !F.dots && F.kind !== 'page' ? [p[0] + +d[0], p[1] + up * d[1]] : null;
      const l = z.length === 2 ? L(z[1]) : [P(z[1]), P(z[2])];
      return p && l && l[0] && l[1] ? [p[0] + l[1][0] - l[0][0], p[1] + l[1][1] - l[0][1]] : null;
    }
    // 힘 화살표의 끝: ["P","AC",3]: P에서 AC에 수직으로 3 (위쪽, side:"down"이면 아래쪽) · A→C 방향으로 3 (음수면 반대쪽). 사진 위에서는 길이의 뜻이 없어 뺀다
    if (v.perp || v.along) {
      const w = v.perp || v.along, p = Array.isArray(w) && P(w[0]), l = p && L(w[1]), r = Array.isArray(w) ? +(w[2] ?? v.r) : NaN; if (!l || !Number.isFinite(r) || F.dots || F.kind === 'page') return null;
      const D = hyp(l[0], l[1]); if (!D) return null; let x = (l[1][0] - l[0][0]) / D, y = (l[1][1] - l[0][1]) / D;
      if (v.perp) { [x, y] = [-y, x]; if ((y * up || x) < 0) { x = -x; y = -y; } if (v.side === 'down' || v.side === 'below') { x = -x; y = -y; } }
      return [p[0] + x * r, p[1] + y * r];
    }
    if (v.polar) { // [거리, 각]이나 [0, 거리, 각]으로 적어 오면 원점에서 잰다 (AI가 자주 이렇게 적어 꼭짓점이 사라졌다)
      const w = [].concat(v.polar), o = !F.dots && F.kind !== 'page' && w.every(num) && (w.length === 2 || (w.length === 3 && +w[0] === 0)), c = o ? [0, 0] : P(w[0]), [r, a] = w.slice(-2).map(Number), t = a * Math.PI / 180; return c && Number.isFinite(r + t) ? [c[0] + r * Math.cos(t), c[1] + up * r * Math.sin(t)] : null; }
    if (v.dist) { // 두 점에서의 거리로 정해지는 점: ["B",10,"C",10]
      const a = P(v.dist[0]), ra = +v.dist[1], b = P(v.dist[2]), rb = +v.dist[3]; if (!a || !b || !(ra > 0) || !(rb > 0)) return null;
      const D = hyp(a, b); if (!D || D > ra + rb + 1e-9 || D < Math.abs(ra - rb) - 1e-9) return null;
      const t = (ra * ra - rb * rb + D * D) / (2 * D), hh = Math.sqrt(Math.max(0, ra * ra - t * t)), ux = (b[0] - a[0]) / D, uy = (b[1] - a[1]) / D, m = [a[0] + ux * t, a[1] + uy * t];
      const c1 = [m[0] - uy * hh, m[1] + ux * hh], c2 = [m[0] + uy * hh, m[1] - ux * hh], hi = (c1[1] - c2[1]) * up >= 0 ? c1 : c2;
      return v.side === 'down' || v.side === 'below' ? (hi === c1 ? c2 : c1) : hi;
    }
    if (v.touch) { // 바깥 점 P에서 원(O, r)에 그은 접선의 접점
      const p = P(v.touch[0]), o = P(v.touch[1]), r = radius(F, o, v.touch[2]); if (!p || !o || !(r > 0)) return null; const d = hyp(p, o); if (d <= r) return null;
      const a0 = Math.atan2(p[1] - o[1], p[0] - o[0]), da = Math.acos(r / d), q = [1, -1].map(s => [o[0] + r * Math.cos(a0 + s * da), o[1] + r * Math.sin(a0 + s * da)]);
      const hi = (q[0][1] - q[1][1]) * up >= 0 ? 0 : 1; return q[v.side === 'down' || v.side === 'below' ? 1 - hi : hi];
    }
    if (v.center || v.incenter || v.centroid) {
      const l = line(F, v.center || v.incenter || v.centroid, depth + 1); if (!l || l.length < 3) return null; const [a, b, c] = l;
      if (v.centroid) return [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3];
      if (v.incenter) { const A = hyp(b, c), B = hyp(a, c), C = hyp(a, b), s = A + B + C; return [(A * a[0] + B * b[0] + C * c[0]) / s, (A * a[1] + B * b[1] + C * c[1]) / s]; }
      const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1])); if (!d) return null; const q = p => p[0] * p[0] + p[1] * p[1];
      return [(q(a) * (b[1] - c[1]) + q(b) * (c[1] - a[1]) + q(c) * (a[1] - b[1])) / d, (q(a) * (c[0] - b[0]) + q(b) * (a[0] - c[0]) + q(c) * (b[0] - a[0])) / d];
    }
    return null;
  }
  // "ABC", ["A","B"], [[0,0],"B"] → 점들 (하나라도 모르면 null: 엉뚱한 자리에 긋느니 안 긋는다)
  function line(F, v, depth = 0) {
    if (v == null) return null; v = xy(F, v);
    if (typeof v === 'string' && F.dots && /^\s*#?\d+\s*$/.test(v)) { const p = point(F, v, depth); return p ? [p] : null; }   // 이름 대신 점 번호로 적었을 때
    if (typeof v === 'string') { const ax = F.kind === 'graph' && /^([xy])\s*-?(축|axis)?$/.exec(v.trim()); if (ax) return [[0, 0], ax[1] === 'x' ? [1, 0] : [0, 1]]; const n = names(F, v); if (!n) return null; const p = n.map(k => F.pts[k]); return p.every(Boolean) ? p : null; }
    if (isXY(v) && !(F.dots && num(v[0]) && F.dots[+v[0]] && F.dots[+v[1]])) { const p = point(F, v, depth); return p ? [p] : null; }
    if (Array.isArray(v)) { const p = v.map(q => point(F, q, depth)); return p.length && p.every(Boolean) ? p : null; }
    const p = point(F, v, depth); return p ? [p] : null;
  }
  function radius(F, o, v) { if (!o) return NaN; if (num(v) && !(F.dots && typeof v === 'string')) return +v; const p = point(F, v); return p ? hyp(o, p) : NaN; }
  function define(F, points) {
    const fresh = [];
    if (!points || typeof points !== 'object') return fresh;
    let left = Object.entries(Array.isArray(points) ? Object.fromEntries(points.filter(p => p?.name).map(p => [p.name, p.at ?? p.dot ?? [p.x, p.y]])) : points);
    // 서로 기대는 점(H는 A·B·C로 정해짐)은 정해진 것부터 차례로
    for (let round = 0; round < 6 && left.length; round++) left = left.filter(([k, v]) => { const p = point(F, v); if (!p || !p.every(Number.isFinite)) return true; const n = clean(k); if (n) { F.pts[n] = p; if (!isXY(v) || round) fresh.push(n); } return false; });
    return fresh;
  }

  // 지금 보이는 범위. 새 점이 그림 밖에 생기면(벡터의 합, 연장선의 교점) 판을 그만큼 넓힌다
  const view = F => F.v || (F.v = F.kind === 'graph' ? [0, -10, 414, (F.h || 300) - 2] : [0, 0, F.w, F.h]);
  function widen(F, pts) {
    if (F.kind === 'graph' || F.kind === 'page') return null;
    const V = view(F), old = [...V], m = 24 * F.k, lim = Math.max(F.w, F.h);
    for (const [x, y] of pts) { if (!(Math.abs(x) < lim * 2.2 && Math.abs(y) < lim * 2.2)) continue; V[0] = Math.min(V[0], x - m); V[1] = Math.min(V[1], y - m); V[2] = Math.max(V[2], x + m); V[3] = Math.max(V[3], y + m); }
    return V.some((v, i) => Math.abs(v - old[i]) > .5) ? [old, [...V]] : null;
  }
  const vbox = v => [v[0], v[1], v[2] - v[0], v[3] - v[1]].map(r1).join(' ');

  // AI가 조금 다르게 적어도 알아듣게: 다른 이름(dashed, right_angle, segment…)과 여러 개 묶음(["AB","AC"])을 풀어 준다
  const KINDS = ['trend', 'body', 'block', 'line', 'poly', 'arrow', 'len', 'angle', 'right', 'tick', 'fill', 'glow', 'circle', 'arc', 'ring', 'pt', 'note'];
  const ALIAS = { ball: 'body', moving: 'body', change: 'trend', box: 'block', object: 'block', seg: 'line', segment: 'line', aux: 'line', dashed: 'line', polygon: 'poly', triangle: 'poly', vector: 'arrow', force: 'arrow', length: 'len', measure: 'len', right_angle: 'right', rightAngle: 'right', perp: 'right', perpendicular: 'right', ticks: 'tick', equal: 'tick', shade: 'fill', region: 'fill', area: 'fill', color_fill: 'fill', highlight: 'glow', trace: 'glow', point: 'pt', dot: 'pt', mark_point: 'pt', focus: 'ring', encircle: 'ring', text: 'note', memo: 'note', label_text: 'note' };
  function norm(F, raw) {
    if (typeof raw === 'string') { const n = names(F, raw); return n ? [n.length > 2 ? { poly: raw } : n.length === 1 ? { pt: raw } : { line: raw }] : []; }
    if (!raw || typeof raw !== 'object') return [];
    let m = { ...raw };
    const ty = m.type ?? m.kind ?? m.mark;
    if (/^(axis|vline|hline)$/.test(ty) && m[ty] == null) m[ty] = m.at ?? m.through ?? m.on ?? m.points ?? m.name;
    if (typeof ty === 'string') { const k = KINDS.includes(ty) ? ty : ALIAS[ty]; if (k && m[k] == null) { m[k] = (k === 'block' ? m.at : null) ?? m.points ?? m.of ?? m.on ?? m.at ?? m.name ?? m.seg ?? m.value; if (/dash/.test(ty)) m.dash = true; } delete m.type; delete m.kind; delete m.mark; }
    for (const [a, k] of Object.entries(ALIAS)) if (m[a] != null && m[k] == null && typeof m[a] !== 'boolean') { m[k] = m[a]; if (a === 'dashed') m.dash = true; delete m[a]; }
    // 대칭축·점근선: 점 하나만 주면 그 점을 지나는 세로선(가로는 hline)
    for (const [a, run] of [['axis', 'v'], ['vline', 'v'], ['hline', 'h']]) if (m[a] != null && typeof m[a] !== 'boolean' && m.line == null) { m.line = m[a]; m.run = m.dir === 'h' ? 'h' : run; m.ext = true; m.dash ??= true; delete m[a]; }
    if (F.kind === 'graph' && m.line != null) { const t = /^\s*(?:([xy])\s*=)?\s*(-?[\d.]+)\s*$/.exec(String(m.line).replace(/\$/g, '').replace(/−/g, '-')), run = t?.[1] ? (t[1] === 'x' ? 'v' : 'h') : m.run; if (t && run) { m.line = run === 'h' ? [0, +t[2]] : [+t[2], 0]; m.run = run; m.ext = true; } }   // 대칭축 2, 선 x=2
    if (m.dashed != null || m.style === 'dashed') m.dash ??= true;
    if (m.extend != null) m.ext ??= m.extend;
    if (m.count != null) m.n ??= m.count;
    if (m.text != null) m.label ??= m.text;
    if (m.value != null) m.label ??= m.value;
    const k = KINDS.find(q => m[q] != null); if (!k) return [];
    if (k === 'trend') return trends(F, m);
    if (k === 'circle' && typeof m.circle === 'object' && !Array.isArray(m.circle) && m.circle.center != null) m = { ...m, ...m.circle, circle: m.circle.center, center: undefined };
    if (k === 'note') m.near ??= m.by ?? m.at ?? m.on ?? m.point ?? m.of;
    // ["AB","AC"]처럼 이름이 둘 이상인 말이 여럿이면 하나씩 따로
    const v = m[k];
    if (Array.isArray(v) && v.length && v.every(q => typeof q === 'string') && v.some(q => (names(F, q)?.length || 0) > 1)) return v.map((q, i) => ({ ...m, [k]: q, label: Array.isArray(m.label) ? m.label[i] : i ? undefined : m.label }));
    if (typeof v === 'string' && /[,，]/.test(v)) { const w = v.split(/[,，]\s*/).filter(Boolean); if (w.length > 1 && w.every(q => (names(F, q)?.length || 0) > 1)) return w.map((q, i) => ({ ...m, [k]: q, label: i ? undefined : m.label })); }
    return [m];
  }

  // 증가·감소 화살표: {"trend":{"f","from","to"}}. 어디서 방향이 바뀌는지, 커지는지 작아지는지는 식으로 계산해서 구간마다 하나씩 나눈다 (f를 안 적으면 첫 곡선, 구간을 안 적으면 보이는 데 모두)
  function trends(F, m) {
    if (F.kind !== 'graph') return [];
    const t = m.trend, o = Array.isArray(t) ? { from: t[0], to: t[1] } : typeof t === 'object' ? t : typeof t === 'string' && /[x\d]/.test(t) ? { f: t } : {}, [x0, x1, y0, y1] = F.range;
    let q = F.curves?.[0]; if (o.f) try { const g = root.BoardKit.parseExpr(String(o.f)); q = { f: x => g(x), a: -Infinity, b: Infinity }; } catch { /* 못 읽는 식이면 첫 곡선 */ }
    if (!q) return [];
    const a = Math.max(x0, q.a, num(o.from) ? +o.from : -Infinity), b = Math.min(x1, q.b, num(o.to) ? +o.to : Infinity), n = 400, out = []; if (!(b > a)) return [];
    let cur = null; const end = () => { if (cur && cur.pts.length > 3) out.push(cur); cur = null; };
    for (let i = 0; i <= n; i++) {
      const x = a + (b - a) * i / n, y = q.f(x); if (!(y >= y0 && y <= y1)) { end(); continue; }
      const last = cur?.pts.at(-1), d = last ? y - last[1] : 0, s = Math.abs(d) < (y1 - y0) * 1e-5 ? 0 : Math.sign(d);
      if (last && (Math.abs(d) > (y1 - y0) * .6 || (s && cur.s && s !== cur.s))) { const keep = Math.abs(d) > (y1 - y0) * .6 ? [] : [last]; end(); cur = { s: 0, pts: keep }; }
      cur ??= { s: 0, pts: [] }; if (s && !(cur.s)) cur.s = s; cur.pts.push([x, y]);
    }
    end();
    const P = out.filter(z => z.s).map(z => ({ ...z, px: z.pts.map(p => px(F, p)) })).filter(z => z.px.reduce((l, p, i) => l + (i ? hyp(p, z.px[i - 1]) : 0), 0) > 40).slice(0, 6), ko = (root.LangKit?.now ?? 'ko') === 'ko';
    return P.map(z => ({ ...m, trend: z.px, up: z.s > 0, label: P.length === 1 && m.label != null ? m.label : ko ? (z.s > 0 ? '증가' : '감소') : '', say: P.length === 1 ? m.say : undefined }));
  }
  // ── 4. 이름표 자리: 선·다른 글씨와 덜 겹치는 쪽 ────────────────────────────────────────────
  function settle(F, cands, b) {
    const m = 3 * F.k; let best = null;
    cands.forEach(([x, y, pen = 0], i) => { const q = rate(F, x - b.w / 2, y - b.h / 2, b, m, pen + i * .4); if (!best || q.s < best.s) best = q; });
    F.boxes.push([best.x, best.y, b.w, b.h]);
    // 나중에 그은 선이 이 글씨를 가로지르면 비켜설 다른 자리들
    best.alt = cands.map((c, i) => [c[0] - b.w / 2, c[1] - b.h / 2, (c[2] || 0) + i * .4]).sort((p, q) => p[2] - q[2]).slice(0, 16);
    return best;
  }
  // 이 자리에 쓰면 선에 얼마나 가리나. 긴 글씨는 토막 하나만 깔려도 읽기 어려우므로 가장 심한 토막도 본다
  function smudge(F, x, y, b) {
    const all = inkIn(F, x, y, b.w, b.h), n = Math.min(5, Math.round(b.w / b.h * 1.3)); if (n < 3 || !all) return all;
    let hi = 0; for (let i = 0; i < n; i++) hi = Math.max(hi, inkIn(F, x + b.w * i / n, y, b.w / n, b.h));
    return Math.max(all, hi * .7);
  }
  // 한 자리의 점수(작을수록 좋다). 밖으로 나가는 자리는 안으로 밀어 넣은 뒤 겹침을 따진다
  function rate(F, X0, Y0, b, m, pen, own = -1) {
    const V = view(F), x = Math.max(V[0] + 1, Math.min(V[2] - b.w - 1, X0)), y = Math.max(V[1] + 1, Math.min(V[3] - b.h - 1, Y0));
    let s = pen + 2.2 * (Math.abs(x - X0) + Math.abs(y - Y0)) + smudge(F, x, y, b) * 120;
    F.boxes.forEach((q, i) => { if (i !== own && x < q[0] + q[2] + m && x + b.w + m > q[0] && y < q[1] + q[3] + 1 && y + b.h + 1 > q[1]) s += 45; });
    return { s, x, y };
  }
  // 새로 그은 선이 앞서 쓴 이름표를 가로지르면, 더 나은 자리가 있을 때 그리로 옮긴다: [글씨, 새 x, 새 y]들
  function dodge(F, svg, prims, off) {
    const T = { ink: new Set() }, out = [];
    for (const p of prims) if (p.k === 's' && !p.under && p.em !== 'ring') { const z = (p.d.match(/-?\d+(\.\d+)?/g) || []).map(Number), w = []; for (let j = 0; j + 1 < z.length; j += 2) w.push([z[j], z[j + 1]]); stain(T, w); }
    if (T.ink.size) for (const n of svg.querySelectorAll('.fk-t[data-alt]')) {
      if (n.getAttribute('opacity') === '0' || off.includes(n)) continue;
      const [x, y, w, h] = n.getAttribute('data-box').split(' ').map(Number); if (inkIn(T, x + 1, y + h * .12, w - 2, h * .76) < .05) continue;
      const i = F.boxes.findIndex(z => Math.abs(z[0] - x) + Math.abs(z[1] - y) + Math.abs(z[2] - w) < .4); if (i < 0) continue;
      const b = { w, h }, m = 3 * F.k, now = rate(F, x, y, b, m, 0, i); let best = null;
      for (const c of n.getAttribute('data-alt').split(' ')) { const [cx, cy, pen] = c.split(',').map(Number), q = rate(F, cx, cy, b, m, pen, i); if (!best || q.s < best.s) best = q; }
      if (!best || best.s > now.s - 6) continue;
      F.boxes[i] = [best.x, best.y, w, h]; n.setAttribute('data-box', F.boxes[i].map(r1).join(' '));
      out.push([n, best.x - x, best.y - y]);
    }
    return out;
  }
  // 그래프에 곡선·점선을 더 그을 때(graph_add): 그 선이 앞서 쓴 메모를 가로지르면 메모를 먼저 비켜 놓는다
  function makeWay(svg, layer, ms = 0) {
    const F = svg.querySelector('.fk-t[data-alt]') && loadFrame(svg); if (!F || F.kind !== 'graph') return;
    readGraph(F, svg);
    const lines = [...layer.querySelectorAll('.bk-curve, .bk-guide')].flatMap(trace).map(q => ({ k: 's', d: 'M' + q.map(p => p.join(' ')).join('L') }));
    for (const q of dodge(F, svg, lines, [])) nudge(...q, ms);
    saveFrame(svg, F);
  }
  function nudge(n, dx, dy, ms = 0) {
    const t = (/translate\(([-\d.]+) ([-\d.]+)\)/.exec(n.getAttribute('transform')) || [0, 0, 0]).map(Number); n.setAttribute('transform', `translate(${r1(t[1] + dx)} ${r1(t[2] + dy)})`);
    if (ms && typeof n.animate === 'function') n.animate([{ translate: `${r1(-dx)}px ${r1(-dy)}px` }, { translate: '0 0' }], { duration: ms, easing: 'ease-in-out' });
  }
  const around = (p, r, bias) => { const a = []; for (let i = 0; i < 12; i++) { const t = i * Math.PI / 6; let pen = 0; if (bias) { pen = 7 * (1 - (Math.cos(t) * bias[0] + Math.sin(t) * bias[1])); } a.push([p[0] + r * Math.cos(t), p[1] + r * Math.sin(t) * .92, pen]); } return a; };

  // 직선으로 늘인다: 칠판은 그림판 끝까지, 교재 쪽에서는 그 그림 언저리까지만 (다른 문제를 가로지르지 않게)
  function reach(F, q) {
    const [a, b] = q, dx = b[0] - a[0], dy = b[1] - a[1], V0 = view(F), pad = F.clip ? 0 : 8 * F.k, V = F.clip || V0;
    const cut = s => { let t = 1e9; if (dx * s > 1e-6) t = Math.min(t, (V[2] - pad - a[0]) / (dx * s)); if (dx * s < -1e-6) t = Math.min(t, (V[0] + pad - a[0]) / (dx * s)); if (dy * s > 1e-6) t = Math.min(t, (V[3] - pad - a[1]) / (dy * s)); if (dy * s < -1e-6) t = Math.min(t, (V[1] + pad - a[1]) / (dy * s)); return t; };
    const t1 = Math.max(1, cut(1)), t0 = Math.max(0, cut(-1));
    return Number.isFinite(t0 + t1) ? [[a[0] - dx * t0, a[1] - dy * t0], [a[0] + dx * t1, a[1] + dy * t1]] : q;
  }
  // 점 하나 + 늘인 선: 방향을 알면(axis·hline, 또는 이름표가 x=…·y=…) 세로·가로 직선으로 본다
  const upright = (m, q) => { if (q?.length !== 1 || !m.ext) return q; const t = String(m.label ?? '').replace(/[\s$]/g, ''), run = m.run || (/(^|[^A-Za-z])x=/.test(t) ? 'v' : /(^|[^A-Za-z])y=/.test(t) ? 'h' : ''), [x, y] = q[0]; return run ? [q[0], run === 'h' ? [x + 10, y] : [x, y + 10]] : q; };
  // 앞으로 그을 선을 미리 안다면(교재는 답이 한꺼번에 온다) 그 자리를 찜해, 이름표가 나중에 선에 깔리지 않게 한다
  function foresee(F, steps) {
    const G = { ...F, pts: { ...F.pts }, seen: [...F.seen], boxes: [...F.boxes], ink: new Set() };
    for (const c of steps || []) try {
      define(G, c.points);
      for (const raw of [].concat(c.do || [])) for (const m of norm(G, raw)) { let q = upright(m, line(G, m.line ?? m.poly ?? m.arrow)?.map(p => px(G, p))); if (!q || q.length < 2) continue; if (m.ext && q.length === 2) q = reach(G, q); stain(G, q); }
    } catch { /* 미리 보기일 뿐이니 넘어간다 */ }
    for (const i of G.ink) F.ink.add(i);
  }

  // 이 글씨가 어느 변·각에 붙은 것인지 (같은 자리에 다시 쓰면 앞 글씨를 지우고 쓰려고)
  const onLen = (a, b) => { const [p, q] = a[0] < b[0] - 1 || (Math.abs(a[0] - b[0]) <= 1 && a[1] <= b[1]) ? [a, b] : [b, a]; return 'L ' + [...p, ...q].map(r1).join(' '); };
  const onAng = (o, a, b) => { const t = [a, b].map(p => Math.round(Math.atan2(p[1] - o[1], p[0] - o[0]) * 180 / Math.PI)).sort((x, y) => x - y); return 'A ' + [...o.map(r1), ...t].join(' '); };
  const sameOn = (x, y) => { const a = String(x).split(' '), b = String(y).split(' '); return a[0] === b[0] && a.length === b.length && a.every((v, i) => !i || Math.abs(v - b[i]) <= 4); };

  // ── 5. 표시 하나 → 그릴 획들 ───────────────────────────────────────────────────────
  // 획 k: s(선) · a(색칠) · d(점) · t(글씨)
  function build(F, m, base = false) {
    const c0 = base ? 'ink' : m.color || F.turn || 'red', col = colorOf(m.color || c0), k = F.k, out = [], w = (base ? 2.3 : 2.6) * k, Z = (F.kind === 'graph' ? 24 : base ? 29 : 30) * k;
    const P = v => { const p = point(F, v); return p && px(F, p); }, L = v => line(F, v)?.map(p => px(F, p));
    const d = q => 'M' + q.map(p => r1(p[0]) + ' ' + r1(p[1])).join('L');
    const stroke = (q, o = {}) => { stain(F, o.trail || q); let len = o.len; if (len == null) { len = 0; for (let i = 1; i < q.length; i++) len += hyp(q[i], q[i - 1]); } out.push({ k: 's', d: o.d || d(q), c: o.c || col, w: o.w || w, dash: o.dash, o: o.o, len, em: o.em, under: o.under }); };
    const text = (tex, cands, o = {}) => { const b = label(tex, o.z || Z), at = settle(F, cands(b), b); out.push({ k: 't', b, x: at.x, y: at.y, c: o.c || col, on: o.on, alt: at.alt }); };
    const mass = () => { const v = Object.values(F.pts).map(p => px(F, p)); return v.length ? [v.reduce((s, p) => s + p[0], 0) / v.length, v.reduce((s, p) => s + p[1], 0) / v.length] : [F.w / 2, F.h / 2]; };
    // 점 이름표: 그림 바깥쪽을 좋아한다
    const tag = (name, p) => { if (F.seen.includes(name) || name.startsWith('_')) return; F.seen.push(name); const g = mass(), dx = p[0] - g[0], dy = p[1] - g[1], q = Math.hypot(dx, dy) || 1; text(name.replace(/_?(\d+)$/, '_{$1}'), b => { const r = 7 * k + Math.max(b.w, b.h * .8) * .62, bias = [dx / q, dy / q]; return [...around(p, r, bias), ...around(p, r * 1.5, bias).map(c => [c[0], c[1], c[2] + 7]), ...around(p, r * 2, bias).map(c => [c[0], c[1], c[2] + 15])]; }); };
    // 변 옆 자리: 그림 안쪽보다 바깥쪽 먼저
    const beside = (a, b, gap, t = .5) => { const g = mass(), D = hyp(a, b) || 1, nx = -(b[1] - a[1]) / D, ny = (b[0] - a[0]) / D, mx = a[0] + (b[0] - a[0]) * t, my = a[1] + (b[1] - a[1]) * t; let s = (mx - g[0]) * nx + (my - g[1]) * ny >= 0 ? 1 : -1; const want = { up: [0, -1], above: [0, -1], down: [0, 1], below: [0, 1], left: [-1, 0], right: [1, 0] }[m.side]; if (want) s = nx * want[0] + ny * want[1] >= 0 ? 1 : -1; return { nx: nx * s, ny: ny * s, mx, my, D, hard: !!want }; };
    const sideText = (tex, a, b, gap = 4 * k, o) => { const s = beside(a, b); text(tex, bx => { const r = gap + Math.abs(s.nx) * bx.w / 2 + Math.abs(s.ny) * bx.h / 2, c = []; for (const [t, pen] of [[0, 0], [-.12, 3], [.12, 3], [-.24, 7], [.24, 7]]) for (const f of [1, -1]) for (const g of [0, 16 * k]) c.push([s.mx + (b[0] - a[0]) * t + s.nx * (r + g) * f, s.my + (b[1] - a[1]) * t + s.ny * (r + g) * f, pen + (g ? 14 : 0) + (f < 0 ? (s.hard ? 90 : 9) : 0)]); return o?.more ? c.concat(o.more(bx)) : c; }, o); };

    // 그래프 곡선 f의 한 구간. clip: 그래프 밖은 가장자리에 붙인다(색칠할 때)
    const curve = (o, f, clip) => { let fn; try { fn = root.BoardKit.parseExpr(String(f)); } catch { return null; } if (F.kind !== 'graph') return null; const [x0, x1, y0, y1] = F.range, a = num(o.from) ? +o.from : x0, b = num(o.to) ? +o.to : x1, q = []; for (let i = 0; i <= 80; i++) { const x = a + (b - a) * i / 80, y = fn(x); if (Number.isFinite(y) && (clip || (y >= y0 - 1e-6 && y <= y1 + 1e-6))) q.push(px(F, [x, clip ? Math.max(y0, Math.min(y1, y)) : y])); } return q; };
    const tip = (a, b, c, o = {}) => { const t = Math.atan2(b[1] - a[1], b[0] - a[0]), h = o.h || 12 * k; stroke([[b[0] - h * Math.cos(t - .5), b[1] - h * Math.sin(t - .5)], b, [b[0] - h * Math.cos(t + .5), b[1] - h * Math.sin(t + .5)]], { w: o.w || w * 1.2, c }); };
    // 변화 화살표: 곡선 옆을 나란히 따라간다. 빈 쪽으로 비켜서 긋고, 끝에 증가·감소를 쓴다
    if (m.trend != null) {
      const g = m.trend, L = [0]; if (!Array.isArray(g) || g.length < 4) return null; for (let i = 1; i < g.length; i++) L.push(L[i - 1] + hyp(g[i], g[i - 1]));
      const all = L.at(-1), full = Math.min(all * .62, 130 * k), at = s => { let i = L.findIndex(v => v >= s); i = Math.max(1, i < 0 ? L.length - 1 : i); const f = (s - L[i - 1]) / ((L[i] - L[i - 1]) || 1); return [g[i - 1][0] + (g[i][0] - g[i - 1][0]) * f, g[i - 1][1] + (g[i][1] - g[i - 1][1]) * f]; };
      const run = (side, mid, len) => Array.from({ length: 17 }, (_, i) => { const s = mid + len * (i / 16 - .5), p = at(s), a = at(Math.max(0, s - 5)), b = at(Math.min(all, s + 5)), D = hyp(a, b) || 1; return [p[0] + (b[1] - a[1]) / D * side * 16 * k, p[1] - (b[0] - a[0]) / D * side * 16 * k]; });
      const V = view(F), cost = q => q.reduce((s, p) => s + inkIn(F, p[0] - 5, p[1] - 5, 10, 10) + (p[0] < V[0] + 4 || p[0] > V[2] - 4 || p[1] < V[1] + 4 || p[1] > V[3] - 4 ? 3 : 0) + (F.boxes.some(z => p[0] > z[0] - 3 && p[0] < z[0] + z[2] + 3 && p[1] > z[1] - 2 && p[1] < z[1] + z[3] + 2) ? 3 : 0), 0);
      let best = null; for (const z of [1, .7]) for (const f of [.5, .4, .6, .3, .7]) for (const side of [-1, 1]) { const len = full * z, mid = Math.max(len / 2, Math.min(all - len / 2, all * f)), q = run(side, mid, len), c = cost(q) + Math.abs(f - .5) + (1 - z) * 4; if (!best || c < best.c) best = { c, q, side }; }
      const q = best.q, c = m.color ? col : colorOf(m.up ? 'orange' : 'blue'); stroke(q, { c, w: w * 1.3 }); tip(q[13], q[16], c, { w: w * 1.3 });
      if (m.label) text(m.label, b => [8, 5, 11, 3, 14].flatMap((i, j) => { const a = q[i - 1], z = q[i + 1], D = hyp(a, z) || 1, nx = (z[1] - a[1]) / D * best.side, ny = -(z[0] - a[0]) / D * best.side, r = 6 * k + Math.abs(nx) * b.w / 2 + Math.abs(ny) * b.h / 2; return [0, 14, 28].map(v => [q[i][0] + nx * (r + v * k), q[i][1] + ny * (r + v * k), v * .45 + j * 2]); }), { c });
      return out;
    }
    // 움직이는 물체: 같은 물체를 때마다 다른 색(흰 → 분홍 → 노랑)으로 겹쳐 그리고, 속도는 같은 자로 잰 가로·세로 화살표로
    if (m.body != null) {
      const p = P(m.body); if (!p) return null;
      const i = F.bodies = (F.bodies || 0) + 1, c = m.color ? col : colorOf(['ink', 'pink', 'chalk'][(i - 1) % 3]), R = 13 * k, o = []; for (let j = 0; j <= 32; j++) { const t = -1.2 + j * 2 * Math.PI / 32; o.push([p[0] + R * Math.cos(t), p[1] + R * Math.sin(t)]); }
      out.push({ k: 'a', d: d(o) + 'Z', c, o: .2, q: o, small: true }); stroke(o, { c, w: w * 1.1 });
      const v = (Array.isArray(m.v) ? m.v : []).map(Number), z = F.vs || 0, ends = [];
      for (const [vx, vy] of [[v[0], 0], [0, v[1]]]) { const dx = vx * z, dy = -vy * z; if (!(Math.hypot(dx, dy) > 3)) continue; const D = Math.hypot(dx, dy), ux = dx / D, uy = dy / D, a = [p[0] + ux * R, p[1] + uy * R], b = [p[0] + ux * (R + D), p[1] + uy * (R + D)]; stroke([a, b], { c, w: w * 1.3 }); tip(a, b, c, { w: w * 1.3, h: Math.min(11 * k, D * .6) }); ends.push([ux, uy]); }
      if (m.label != null && m.label !== '') text(m.label, b => around(p, R + 5 * k + Math.max(b.w * .55, b.h * .6), [-.25, -1]).map(q => [q[0], q[1], q[2] + (ends.some(([x, y]) => ((q[0] - p[0]) * x + (q[1] - p[1]) * y) / hyp(q, p) > .8) ? 30 : 0)]), { c });
      return out;
    }
    // 선분·꺾은선·다각형
    const seg = m.line ?? m.poly ?? m.seg;
    if (seg != null) {
      let q = upright(m, L(seg)); if (!q || q.length < 2) return null;
      if (m.poly != null && q.length > 2) q = [...q, q[0]];
      if (m.ext && q.length === 2) q = reach(F, q);
      stroke(q, { dash: m.dash ? `${7 * k} ${5.5 * k}` : null });
      if (m.label != null && m.label !== '') { const n = q.length === 2 ? 0 : (q.length >> 1) - 1; sideText(m.label, q[n], q[n + 1], undefined, { on: onLen(q[n], q[n + 1]) }); }
    }
    // 물체: 선(빗면·바닥) 위에 얹힌 상자. {"block":"P","on":"OB"}: P에서 OB에 닿아 있고 위쪽에 놓인다
    else if (m.block != null) {
      const p = P(m.block), l = L(m.on); if (!p || !l || l.length < 2) return null; const D = hyp(l[0], l[1]); if (!D) return null;
      const s = num(m.size) && +m.size > 0 ? Math.max(14 * k, Math.min(90 * k, +m.size * Math.abs(F.a[0]))) : 38 * k, h = s * .7; let tx = (l[1][0] - l[0][0]) / D, ty = (l[1][1] - l[0][1]) / D, nx = ty, ny = -tx; if (ny > 0 || (!ny && nx < 0)) { nx = -nx; ny = -ny; }
      const c = (u, v) => [p[0] + tx * u * s / 2 + nx * v * h, p[1] + ty * u * s / 2 + ny * v * h], q = [c(-1, 0), c(-1, 1), c(1, 1), c(1, 0)];
      out.push({ k: 'a', d: d(q) + 'Z', c: col, o: .1, q, small: true }); stroke([...q, q[0]]);
      if (m.label != null && m.label !== '') text(m.label, () => { const g = c(0, .5); return [[...g, 0], ...around(g, 40 * k, [nx, ny]).map(z => [z[0], z[1], z[2] + 8])]; });
    }
    // 화살표 (힘·벡터·이동)
    else if (m.arrow != null) {
      const q = L(m.arrow); if (!q || q.length < 2 || hyp(q[0], q[q.length - 1]) < 1) return null; const a = q[0], b = q[q.length - 1], t = Math.atan2(b[1] - a[1], b[0] - a[0]), h = Math.min(12 * k, hyp(a, b) * .4);
      stroke([a, b], { w: w * 1.1, dash: m.dash ? `${7 * k} ${5.5 * k}` : null }); stroke([[b[0] - h * Math.cos(t - .45), b[1] - h * Math.sin(t - .45)], b, [b[0] - h * Math.cos(t + .45), b[1] - h * Math.sin(t + .45)]], { w: w * 1.1 });
      if (m.label != null && m.label !== '') { if (m.at === 'tip' || hyp(a, b) < 44 * k) text(m.label, bx => around(b, 6 * k + Math.max(bx.w, bx.h) * .6, [Math.cos(t), Math.sin(t)]), { on: 'V' + onLen(a, b).slice(1) }); else sideText(m.label, a, b, 5 * k, { on: 'V' + onLen(a, b).slice(1), more: bx => around(b, 5 * k + Math.max(bx.w * .56, bx.h * .6), [Math.cos(t), Math.sin(t)]).map(z => [z[0], z[1], z[2] + 12]) }); }   // 옆이 붐비면 화살촉 곁에
    }
    // 길이 표시: 옆으로 살짝 휜 점선 호 + 가운데 길이
    else if (m.len != null) {
      const q = L(m.len); if (!q || q.length < 2) return null; const a = q[0], b = q[q.length - 1];
      if (m.arc === false || base) { if (m.label == null) return null; sideText(m.label, a, b, undefined, { on: onLen(a, b) }); }
      else if (m.inGap && m.label != null) { const b0 = label(m.label, Z), at = { x: m.inGap[0] - b0.w / 2, y: m.inGap[1] - b0.h / 2 }; F.boxes.push([at.x, at.y, b0.w, b0.h]); out.push({ k: 't', b: b0, x: at.x, y: at.y, c: col, on: onLen(a, b) }); }   // 호는 그대로 두고 숫자만 고쳐 쓴다
      else {
        const s = beside(a, b), D = s.D; if (D < 6) return null;
        // 빈 쪽으로 휜다 (글자·선이 덜 있는 쪽)
        const lab = m.label != null && m.label !== '' ? label(m.label, Z) : null, sag = Math.max(10 * k, Math.min(24 * k, D * .15)), need = lab ? Math.abs(s.nx) * lab.w / 2 + Math.abs(s.ny) * lab.h / 2 : 0;
        const V = view(F), cost = f => { const x0 = s.mx + s.nx * f * sag, y0 = s.my + s.ny * f * sag; const x = s.mx + s.nx * f * (sag + need), y = s.my + s.ny * f * (sag + need), bw = lab ? lab.w : 20, bh = lab ? lab.h : 14; let c = inkIn(F, x - bw / 2, y - bh / 2, bw, bh) * 90; if (x - bw / 2 < V[0] + 1 || y - bh / 2 < V[1] + 1 || x + bw / 2 > V[2] - 1 || y + bh / 2 > V[3] - 1) c += 80; for (const z of F.boxes) if (x - bw / 2 < z[0] + z[2] && x + bw / 2 > z[0] && y - bh / 2 < z[1] + z[3] && y + bh / 2 > z[1]) c += 45; for (const t of [-.3, -.2, .2, .3]) { const u = x0 + (b[0] - a[0]) * t, v = y0 + (b[1] - a[1]) * t; for (const z of F.boxes) if (u > z[0] && u < z[0] + z[2] && v > z[1] && v < z[1] + z[3]) c += 14; } return c; };
        const f = s.hard || cost(1) <= cost(-1) + 6 ? 1 : -1, nx = s.nx * f, ny = s.ny * f, o = 3.5 * k, tx = (b[0] - a[0]) / D, ty = (b[1] - a[1]) / D;
        const p0 = [a[0] + nx * o + tx * 2 * k, a[1] + ny * o + ty * 2 * k], p1 = [b[0] + nx * o - tx * 2 * k, b[1] + ny * o - ty * 2 * k], c = [s.mx + nx * (o + sag * 1.7), s.my + ny * (o + sag * 1.7)];
        const curve = (t0, t1) => { const r = []; for (let i = 0; i <= 14; i++) { const t = t0 + (t1 - t0) * i / 14, u = 1 - t; r.push([u * u * p0[0] + 2 * u * t * c[0] + t * t * p1[0], u * u * p0[1] + 2 * u * t * c[1] + t * t * p1[1]]); } return r; };
        if (lab) {
          const half = Math.min(.42, (Math.abs(tx) * lab.w + Math.abs(ty) * lab.h) / 2 / D + .035), big = half > .4;
          // 숫자는 호 가운데, 거기에 다른 글자·선이 있으면 호를 따라 옆으로
          let tm = .5, tc = 1e9; for (const t of big ? [.5] : [.5, .42, .58, .34, .66, .26, .74]) { if (t - half < .04 || t + half > .96) continue; const q = curve(t, t)[0], x = q[0] - lab.w / 2, y = q[1] - lab.h / 2; let c = inkIn(F, x, y, lab.w, lab.h) * 90 + Math.abs(t - .5) * 26; for (const z of F.boxes) if (x < z[0] + z[2] && x + lab.w > z[0] && y < z[1] + z[3] && y + lab.h > z[1]) c += 45; if (c < tc) { tc = c; tm = t; } }
          const ap = curve(tm, tm)[0];
          const at = { x: ap[0] + (big ? nx * need : 0) - lab.w / 2, y: ap[1] + (big ? ny * need : 0) - lab.h / 2 };
          at.x = Math.max(V[0] + 1, Math.min(V[2] - lab.w - 1, at.x)); at.y = Math.max(V[1] + 1, Math.min(V[3] - lab.h - 1, at.y));
          const o1 = { w: 1.7 * k, dash: `${4.5 * k} ${3.5 * k}` };
          if (big) stroke(curve(0, 1), o1); else { stroke(curve(0, tm - half), o1); stroke(curve(tm + half, 1), o1); }
          F.boxes.push([at.x, at.y, lab.w, lab.h]); out.push({ k: 't', b: lab, x: at.x, y: at.y, c: col, on: onLen(a, b) });
        } else stroke(curve(0, 1), { w: 1.7 * k, dash: `${4.5 * k} ${3.5 * k}` });
      }
    }
    // 각: 꼭짓점은 가운데 글자
    else if (m.angle != null || m.right != null) {
      const q = L(m.angle ?? m.right); if (!q || q.length !== 3) return null; const [a, o, b] = q, da = hyp(a, o), db = hyp(b, o); if (da < 3 || db < 3) return null;
      const ua = [(a[0] - o[0]) / da, (a[1] - o[1]) / da], ub = [(b[0] - o[0]) / db, (b[1] - o[1]) / db];
      if (m.right != null) { const z = Math.min(12 * k, da * .4, db * .4); stroke([[o[0] + ua[0] * z, o[1] + ua[1] * z], [o[0] + (ua[0] + ub[0]) * z, o[1] + (ua[1] + ub[1]) * z], [o[0] + ub[0] * z, o[1] + ub[1] * z]], { w: 2.1 * k }); }
      else {
        const t0 = Math.atan2(ua[1], ua[0]); let dt = Math.atan2(ub[1], ub[0]) - t0; while (dt > Math.PI) dt -= 2 * Math.PI; while (dt < -Math.PI) dt += 2 * Math.PI; if (m.big) dt -= Math.sign(dt) * 2 * Math.PI;
        const n = Math.max(1, Math.min(3, +m.n || 1)), R = Math.max(15 * k, Math.min(30 * k, Math.min(da, db) * .34)) * (Math.abs(dt) < .5 ? 1.35 : 1);
        const arc = r => { const g = []; for (let i = 0; i <= 18; i++) { const t = t0 + dt * i / 18; g.push([o[0] + r * Math.cos(t), o[1] + r * Math.sin(t)]); } return g; };
        if (m.fill !== false) out.push({ k: 'a', d: d([o, ...arc(R)]) + 'Z', c: col, o: .16, q: [o, ...arc(R)], small: true });
        for (let i = 0; i < n; i++) stroke(arc(R - i * 4 * k), { w: 2.1 * k });
        if (m.label != null && m.label !== '') text(m.label, bx => { const c = []; for (const f of [.5, .36, .64]) { const t = t0 + dt * f; for (const g of [3, 10]) { const r = R + g * k + Math.abs(Math.cos(t)) * bx.w / 2 + Math.abs(Math.sin(t)) * bx.h / 2; c.push([o[0] + r * Math.cos(t), o[1] + r * Math.sin(t), (f === .5 ? 0 : 3) + g * .3]); } } return c; }, { on: onAng(o, a, b) });
      }
    }
    // 같은 길이 눈금
    else if (m.tick != null) {
      const q = L(m.tick); if (!q || q.length !== 2) return null; const D = hyp(q[0], q[1]); if (D < 6) return null; const tx = (q[1][0] - q[0][0]) / D, ty = (q[1][1] - q[0][1]) / D, n = Math.max(1, Math.min(3, +m.n || 1)), mx = (q[0][0] + q[1][0]) / 2, my = (q[0][1] + q[1][1]) / 2;
      for (let i = 0; i < n; i++) { const s = (i - (n - 1) / 2) * 5 * k, x = mx + tx * s, y = my + ty * s, z = 6.5 * k; stroke([[x - ty * z, y + tx * z], [x + ty * z, y - tx * z]], { w: 2.2 * k }); }
    }
    // 색칠: 색연필로 칠하듯. center가 있으면 부채꼴
    else if (m.fill != null) {
      const up = m.fill.f != null && curve(m.fill, m.fill.f, true), low = up && curve(m.fill, m.fill.g ?? 0, true);      // { f, from, to }: 곡선과 x축(g가 있으면 g) 사이
      let q = low ? [...up, ...low.reverse()] : L(m.fill); if (!q) return null;
      if (m.center != null) { const o = P(m.center); if (!o || q.length < 2) return null; q = [o, ...arcPts(o, q[0], q[1], m.big)]; }
      if (q.length < 3) return null;
      out.push({ k: 'a', d: d(q) + 'Z', c: col, o: m.color === 'yellow' ? .34 : .2, q, em: 'fill' });
      if (m.label != null && m.label !== '') { const g = [q.reduce((s, p) => s + p[0], 0) / q.length, q.reduce((s, p) => s + p[1], 0) / q.length]; text(m.label, () => [[...g, 0], ...around(g, 14 * k).map(p => [p[0], p[1], 6])]); }
    }
    // 형광펜: 이미 있는 선을 따라 굵고 연하게
    else if (m.glow != null) {
      let q;
      if (m.glow && typeof m.glow === 'object' && !Array.isArray(m.glow) && m.glow.f) { // 그래프 곡선의 한 구간
        q = curve(m.glow, m.glow.f);
      } else { q = L(m.glow); if (q && m.center != null) { const o = P(m.center); if (!o || q.length < 2) return null; q = arcPts(o, q[0], q[1], m.big); } else if (q?.length > 2 && m.closed !== false) q = [...q, q[0]]; }
      if (!q || q.length < 2) return null;
      stroke(q, { c: colorOf(m.color || 'yellow'), w: 11 * k, o: m.color && m.color !== 'yellow' ? .3 : .5, em: 'glow', under: true });
    }
    // 원·호
    else if (m.circle != null) {
      const o = P(m.circle), O = point(F, m.circle), r0 = radius(F, O, m.r ?? m.through); if (!o || !(r0 > 0)) return null; const rx = r0 * Math.abs(F.a[0]), ry = r0 * Math.abs(F.a[2]);
      const g = []; for (let i = 0; i <= 72; i++) { const t = -Math.PI / 2 + i * Math.PI / 36; g.push([o[0] + rx * Math.cos(t), o[1] + ry * Math.sin(t)]); }
      stroke(g, { dash: m.dash ? `${7 * k} ${5.5 * k}` : null });
    } else if (m.arc != null && m.arc !== false && m.arc !== true) {
      const q = L(m.arc), o = P(m.center); if (!q || q.length < 2 || !o) return null; stroke(arcPts(o, q[0], q[1], m.big), { dash: m.dash ? `${7 * k} ${5.5 * k}` : null, w: w * 1.15 });
      if (m.label != null && m.label !== '') { const g = arcPts(o, q[0], q[1], m.big), e = g[g.length >> 1], D = hyp(e, o) || 1; text(m.label, bx => around(e, 5 * k + Math.max(bx.w, bx.h) * .6, [(e[0] - o[0]) / D, (e[1] - o[1]) / D])); }
    }
    // 동그라미 치기 (여기!)
    else if (m.ring != null) {
      const q = L(m.ring); if (!q) return null; const x0 = Math.min(...q.map(p => p[0])), x1 = Math.max(...q.map(p => p[0])), y0 = Math.min(...q.map(p => p[1])), y1 = Math.max(...q.map(p => p[1])), rx = Math.max(17 * k, (x1 - x0) / 2 + 13 * k), ry = Math.max(16 * k, (y1 - y0) / 2 + 12 * k), g = [];
      for (let i = 0; i <= 44; i++) { const t = -2 + i * (2 * Math.PI + .5) / 44, z = 1 + .03 * Math.sin(t * 2 + 1); g.push([(x0 + x1) / 2 + rx * z * Math.cos(t), (y0 + y1) / 2 + ry * z * Math.sin(t)]); }
      stroke(g, { em: 'ring', w: 2.4 * k });
    }
    // 점
    else if (m.pt != null) {
      const list = typeof m.pt === 'string' ? names(F, m.pt) : null, ps = list ? list.map(n => [n, F.pts[n]]) : [[null, point(F, m.pt)]]; if (!ps.length || ps.some(p => !p[1])) return null;
      for (const [n, p] of ps) { const q = px(F, p); stain(F, [q]); out.push({ k: 'd', x: q[0], y: q[1], r: 4 * k, c: col, open: !!m.open }); if (m.label != null && m.label !== '') { const g = mass(), D = hyp(q, g) || 1; if (n && !F.seen.includes(n)) F.seen.push(n); text(m.label, b => { const u = [(q[0] - g[0]) / D, (q[1] - g[1]) / D], X = b.w / 2 + 5 * k, Y = b.h / 2 + 8 * k; return [...[[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([i, j]) => [q[0] + i * X, q[1] + j * Y, 5 * (1 - (i * u[0] + j * u[1]) * .7)]), ...around(q, 7 * k + Math.max(b.w, b.h) * .56, u).map(c => [c[0], c[1], c[2] + 3])]; }); } else if (n) tag(n, q); }
    }
    // 짧은 메모 (점이나 변 옆에)
    else if (m.note != null) {
      const q = m.near != null ? L(m.near) ?? word(F, m.near) : null; if (!q) return null;
      if (q.length === 2) sideText(m.note, q[0], q[1], 6 * k); else { const g = mass(), o = q.length === 1 ? q[0] : [q.reduce((s, p) => s + p[0], 0) / q.length, q.reduce((s, p) => s + p[1], 0) / q.length], D = hyp(o, g) || 1; text(m.note, b => q.length > 2 ? [[...o, 0], ...[16, 40, 70, 100].flatMap((r, i) => around(o, r * k).map(c => [c[0], c[1], 3 + i * 5]))] : [1, 1.7].flatMap((f, i) => around(o, (9 * k + Math.max(b.w * .55, b.h * .6)) * f, [(o[0] - g[0]) / D, (o[1] - g[1]) / D]).map(c => [c[0], c[1], c[2] + i * 9]))); }
    } else return null;
    // 새로 만든 점(수선의 발·중점)을 처음 쓰면 이름을 붙여 준다
    if (!base && !m.glow && !m.ring && m.pt == null) for (const n of F.fresh || []) if (!F.seen.includes(n) && !HELPER.test(n) && uses(F, m, n)) { const q = px(F, F.pts[n]); if (tipOf(F, m, n) && m.label != null && m.label !== '') continue; if (!tipOf(F, m, n)) out.push({ k: 'd', x: q[0], y: q[1], r: 3.6 * k, c: col }); tag(n, q); }
    return out;
  }
  // 화살표 끝을 잡으려고 만든 점(N_end, tip1, _p)은 이름을 쓰지 않는다. 화살촉 위에는 점을 찍지 않는다
  const HELPER = /^_|_(?:end|tip|to|head|start|from|top|bot|aux|tmp|help)\d*$|^(?:end|tip|head|start|aux|tmp|help)\d*$/i;
  const tipOf = (F, m, n) => { const v = m.arrow, l = typeof v === 'string' ? names(F, v) : Array.isArray(v) ? v : null; return !!l && l.at(-1) === n; };
  const uses = (F, m, n) => { const v = m.line ?? m.poly ?? m.seg ?? m.arrow ?? m.len ?? m.angle ?? m.right ?? m.tick ?? m.fill ?? m.circle ?? m.arc ?? m.near; const l = typeof v === 'string' ? names(F, v) : Array.isArray(v) ? v : []; return !!l?.includes(n) || m.through === n || m.center === n; };
  function arcPts(o, a, b, big) {
    const r = hyp(o, a), t0 = Math.atan2(a[1] - o[1], a[0] - o[0]); let dt = Math.atan2(b[1] - o[1], b[0] - o[0]) - t0; while (dt > Math.PI) dt -= 2 * Math.PI; while (dt <= -Math.PI) dt += 2 * Math.PI; if (big) dt -= (Math.sign(dt) || 1) * 2 * Math.PI;
    const g = []; for (let i = 0; i <= 40; i++) { const t = t0 + dt * i / 40; g.push([o[0] + r * Math.cos(t), o[1] + r * Math.sin(t)]); } return g;
  }

  // ── 6. 획 → SVG ──────────────────────────────────────────────────────────────
  // 색칠은 색연필처럼 지그재그로 칠해 나간다 (그 길이 연필이 지나는 길)
  function brush(q, k, small) {
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const p of q) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    const wd = Math.max(small ? 8 : 11, Math.min(small ? 16 : 21, Math.max(x1 - x0, y1 - y0) / 8)) * k, g = []; let flip = false;
    // 왼쪽 위에서 오른쪽 아래로, 비스듬한 줄마다 그림 안쪽 구간만
    const ux = .92, uy = -.39, vx = .39, vy = .92, pr = q.map(p => [p[0] * ux + p[1] * uy, p[0] * vx + p[1] * vy]); let v0 = Math.min(...pr.map(p => p[1])), v1 = Math.max(...pr.map(p => p[1]));
    for (let v = v0 + wd * .28; v < v1 + wd * .35; v += wd * .68) {
      const xs = []; for (let i = 0; i < pr.length; i++) { const a = pr[i], b = pr[(i + 1) % pr.length], vv = Math.min(v, v1 - .01); if ((a[1] <= vv) !== (b[1] <= vv)) xs.push(a[0] + (b[0] - a[0]) * (vv - a[1]) / (b[1] - a[1])); }
      if (xs.length < 2) continue; const lo = Math.min(...xs) - wd * .3, hi = Math.max(...xs) + wd * .3, e = flip ? [hi, lo] : [lo, hi]; flip = !flip;
      for (const u of e) g.push([u * ux + v * vx, u * uy + v * vy]);
    }
    return g.length > 1 ? { d: 'M' + g.map(p => r1(p[0]) + ' ' + r1(p[1])).join('L'), w: wd * 1.28, len: g.reduce((s, p, i) => s + (i ? hyp(p, g[i - 1]) : 0), 0) } : null;
  }
  let uid = 0;
  function paint(F, host, prims, cls) {
    const g = el('g', { class: cls }), steps = [];
    for (const p of prims) {
      if (p.k === 's') {
        const n = el('path', { class: 'fk-s' + (p.em ? ' fk-em fk-' + p.em : ''), d: p.d, fill: 'none', stroke: p.c, 'stroke-width': r1(p.w), 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'stroke-dasharray': p.dash, 'stroke-opacity': p.o });
        if (p.under) g.insertBefore(n, g.firstChild); else g.append(n);
        steps.push({ n, k: 's', len: p.len / F.k, dash: p.dash });
      } else if (p.k === 'a') {
        const n = el('path', { class: 'fk-a' + (p.em ? ' fk-em fk-' + p.em : ''), d: p.d, fill: p.c, 'fill-opacity': p.o, stroke: 'none' });
        g.insertBefore(n, g.firstChild); steps.push({ n, k: 'a', b: brush(p.q, F.k, p.small), small: p.small });
      } else if (p.k === 'd') {
        const n = el('circle', { class: 'fk-d', cx: r1(p.x), cy: r1(p.y), r: r1(p.r), fill: p.open ? 'var(--paper, #fff)' : p.c, stroke: p.c, 'stroke-width': r1(1.8 * F.k) }); g.append(n); steps.push({ n, k: 'd' });
      } else if (p.k === 't') {
        const n = el('g', { class: 'fk-t', transform: `translate(${r1(p.x)} ${r1(p.y + p.b.a)})`, fill: p.c, stroke: 'none', 'data-on': p.on, 'data-box': p.on || p.alt ? [p.x, p.y, p.b.w, p.b.h].map(r1).join(' ') : null, 'data-alt': p.alt?.length > 1 && F.kind !== 'page' ? p.alt.map(a => a.map(Math.round).join(',')).join(' ') : null });
        for (const q of p.b.g) {
          if (q.s != null) n.append(el('text', { x: r1(q.x), y: r1(q.y), 'font-size': r1(q.z), class: q.alien ? 'fk-sym' : null }, q.s));
          else n.append(el('path', { d: q.p, transform: `translate(${r1(q.x)} ${r1(q.y)})`, fill: 'none', stroke: p.c, 'stroke-width': r1(1.5 * F.k), 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
        }
        n._box = p; g.append(n); steps.push({ n, k: 't', w: p.b.w / F.k });
      }
    }
    host.append(g);
    return { g, steps };
  }

  // ── 7. 바탕 그림 만들기 ──────────────────────────────────────────────────────────
  // c: { points, draw:[ "ABC"(다각형) · "AD"(선분) · {circle,r|through} · {len,label} · {angle…} … ], photo }
  function render(c, opt = {}) {
    const F = newFrame({});
    let photo = opt.photo || null, layers = [];
    if (photo) {
      const s = W / photo.w; F.kind = 'photo'; F.h = Math.round(photo.h * s); F.k = Math.max(.8, Math.min(1.15, F.h / 300 + .25)); F.img = photo.key;
      F.dots = { '': 0 }; delete F.dots['']; for (const d of photo.dots) F.dots[d.n] = [d.x * s, d.y * s];
      F.snap = p => snapDot(F, [p[0] / 1000 * F.w, p[1] / 1000 * F.h]);
      for (const i of photo.ink || []) F.ink.add(i);
      const before = new Set(Object.keys(F.pts)); define(F, c.points); F.fresh = [];
      // 사진에 이미 인쇄된 이름은 다시 쓰지 않는다. 계산해서 만든 점만 새로 이름을 붙인다
      for (const [k, v] of Object.entries(c.points || {})) { const n = clean(k); if (!F.pts[n] || before.has(n)) continue; const made = v && typeof v === 'object' && !isXY(v) && v.dot == null && v.at == null; if (made) F.fresh.push(n); else F.seen.push(n); }
    } else {
      // 먼저 1:1로 놓고 크기를 잰다
      F.a = [1, 0, -1, 0]; define(F, c.points);
      const ps = Object.values(F.pts).map(p => [...p]); if (!ps.length) return null;
      for (const m of [].concat(c.draw || [])) if (m && typeof m === 'object' && m.circle != null) { const o = point(F, m.circle), r = radius(F, o, m.r ?? m.through); if (o && r > 0) ps.push([o[0] - r, o[1] - r], [o[0] + r, o[1] + r]); }
      const x0 = Math.min(...ps.map(p => p[0])), x1 = Math.max(...ps.map(p => p[0])), y0 = Math.min(...ps.map(p => p[1])), y1 = Math.max(...ps.map(p => p[1])), M = 38;
      const s = Math.min((W - 2 * M) / Math.max(1e-6, x1 - x0), 270 / Math.max(1e-6, y1 - y0)); if (!Number.isFinite(s)) return null;
      F.h = Math.round((y1 - y0) * s + 2 * M); F.a = [s, W / 2 - (x0 + x1) / 2 * s, -s, M + y1 * s];
      // 바닥 선 하나에 상자만 얹은 그림: 상자가 위로 나갈 만큼 자리를 더 둔다
      const up = Math.max(0, ...[].concat(c.draw || []).flatMap(m => norm(F, m)).map(m => { const p = m.block != null && point(F, m.block), z = num(m.size) && +m.size > 0 ? Math.max(14, Math.min(90, +m.size * s)) : 38; return p ? z + 6 - px(F, p)[1] : 0; }));
      if (up > 0) { F.h += Math.round(up); F.a[3] += Math.round(up); }
    }
    const svg = el('svg', { viewBox: `0 0 ${F.w} ${F.h}`, class: 'fk-fig' + (photo ? ' fk-photo' : ''), role: 'img', 'aria-label': c.caption || (photo ? '문제 그림' : '그림') });
    if (photo) { const im = el('image', { x: 0, y: 0, width: F.w, height: F.h, preserveAspectRatio: 'none', 'data-photo': photo.key }); im.setAttribute('href', photo.url); svg.append(im); }
    const prims = [], bad = [];
    if (!photo || c.draw) for (const raw of [].concat(c.draw || [])) {
      const ms = norm(F, raw); if (!ms.length) bad.push(raw);
      for (const m of ms) { const p = build(F, m, !photo); if (p) prims.push(...p); else bad.push(m); }
    }
    if (!photo) { // 점 이름: 선을 다 그은 뒤, 겹치지 않는 바깥쪽에
      const hide = new Set([].concat(c.hide || []).map(clean)), used = [];
      for (const n of Object.keys(F.pts)) { if (hide.has(n) || HELPER.test(n) || F.seen.includes(n)) continue; const q = px(F, F.pts[n]); const lone = !F.ink.has(cellKey(q[0], q[1])); const p = lone ? build(F, { pt: n }, true) : null; if (p) prims.push(...p); else used.push(n); }
      for (const n of used) { const p = build(F, { pt: n }, true); if (p) prims.push(...p.filter(x => x.k === 't')); }
    }
    const L0 = paint(F, svg, prims, 'fk-base'); svg._fig = F; saveFrame(svg, F);
    return { svg, steps: L0.steps, bad };
  }
  function snapDot(F, p) { // 사진: 가장 가까운 찾은 점으로. 너무 멀면 없는 셈 친다 (빗나간 표시는 없느니만 못하다)
    let b = null, bd = F.w * .05; for (const q of Object.values(F.dots || {})) { const d = hyp(p, q); if (d < bd) { bd = d; b = q; } } return b;
  }

  // 같은 변·각에 길이나 각을 다시 쓰면(x → 5) 사람처럼 앞에 쓴 것을 지우고 그 자리에 쓴다. 지울 것들을 돌려준다
  function rewrite(F, svg, m) {
    if (m.label == null || m.label === '') return [];
    const v = m.len ?? m.arrow ?? m.angle ?? (m.line != null ? m.line : null), q = v != null && line(F, v)?.map(p => px(F, p)); if (!q || q.length < 2) return [];
    const on = m.angle != null ? (q.length === 3 ? onAng(q[1], q[0], q[2]) : '') : m.arrow != null ? 'V' + onLen(q[0], q[q.length - 1]).slice(1) : q.length === 2 ? onLen(q[0], q[1]) : '', off = [], k = F.k;
    for (const n of on ? svg.querySelectorAll('.fk-t[data-on]') : []) {
      if (n.getAttribute('opacity') === '0' || !sameOn(n.getAttribute('data-on'), on)) continue;
      const base = !!n.closest('.fk-base'), b = (n.getAttribute('data-box') || '').split(' ').map(Number), nb = label(m.label, 30 * k);
      if (base && n.textContent !== nb.g.map(g => g.s || '').join('')) continue;   // 처음 그림에 적힌 조건은 남긴다. 똑같은 말을 또 쓸 때만 고쳐 쓴다
      off.push(n);
      const i = F.boxes.findIndex(z => z.every((w, j) => Math.abs(w - b[j]) < .3)); if (i >= 0) F.boxes[i] = [-1e4, -1e4, 0, 0];
      if (m.angle != null) m.fill = false;
      const arcs = m.len != null && !base ? [...n.parentNode.querySelectorAll('.fk-s')] : []; if (!arcs.length) continue;
      // 호 가운데 빈틈이 새 글씨와 비슷하면 글씨만 바꾸고, 아니면 호까지 다시 그린다
      const D = hyp(q[0], q[1]) || 1, along = (w, h) => Math.abs((q[1][0] - q[0][0]) / D) * w + Math.abs((q[1][1] - q[0][1]) / D) * h, d = along(nb.w, nb.h) - along(b[2], b[3]);
      if (d > -26 * k && d < 7 * k) m.inGap = [b[0] + b[2] / 2, b[1] + b[3] / 2];
      else for (const a of arcs) { off.push(a); const z = (a.getAttribute('d').match(/-?\d+(\.\d+)?/g) || []).map(Number), T = { ink: new Set() }, w = []; for (let j = 0; j + 1 < z.length; j += 2) w.push([z[j], z[j + 1]]); stain(T, w); for (const c of T.ink) F.ink.delete(c); }
    }
    return off;
  }

  // ── 8. 한 단계 덧그리기 ─────────────────────────────────────────────────────────
  // c: { points?, do:[…], fresh?, wipe? }. 앞 단계의 강조(형광펜·동그라미·색칠)는 물러나고, 선·길이·각은 남는다
  function mark(svg, c, opt = {}) {
    const F = loadFrame(svg); if (!F) return null;
    if (F.kind === 'graph') readGraph(F, svg);
    if (opt.inkAt) F.inkAt = opt.inkAt;
    if (c.wipe) { svg.querySelectorAll('.fk-mark').forEach(n => n.remove()); const base = svg.querySelector('.fk-base'); base?.querySelectorAll('.fk-t[opacity="0"]').forEach(n => { n.removeAttribute('opacity'); const b = n.getAttribute('data-box')?.split(' ').map(Number), i = F.boxes.findIndex(z => z[0] === -1e4); if (b && i >= 0) F.boxes[i] = b; }); F.boxes = F.boxes.slice(0, F.nb ?? F.boxes.length); F.seen = F.seen.slice(0, F.ns ?? F.seen.length); if (base) F.n = 0; }
    if (F.nb == null) { F.nb = F.boxes.length; F.ns = F.seen.length; }
    const old = [];
    svg.querySelectorAll('.fk-mark .fk-em').forEach(n => { if (!n.getAttribute('opacity')) old.push([n, /fk-ring/.test(n.getAttribute('class')) ? .22 : .42]); });
    F.fresh = [...new Set([...(F.fresh || []), ...define(F, c.points)])];
    F.turn = c.color && INK[c.color] ? c.color : F.turn || 'red';   // 색은 뜻이 있을 때만 바뀐다: AI가 정한 색을 다음 단계도 이어 쓴다
    F.curves = F.kind === 'graph' ? root.BoardKit?.curvesOf?.(svg) : null;
    const items = [], bad = [];
    const list = [].concat(c.do ?? c.marks ?? c.draw ?? []).flatMap(m => { const n = norm(F, m); if (!n.length && m) bad.push(m); return n; }).slice(0, 14);
    // 힘 화살표를 하나씩 얹을 때는 fresh가 와도 앞의 힘을 흐리지 않는다: 힘 그림은 모든 힘이 함께 보여야 한다
    if (c.fresh && !list.some(m => m.arrow != null && m.label != null && m.label !== '')) svg.querySelectorAll('.fk-mark').forEach(g => { if (g.getAttribute('opacity') !== '0.25') old.push([g, .25]); });
    const out = Object.values(F.pts).map(p => px(F, p));
    // 속도 화살표의 자: 처음 나온 속도들 가운데 가장 큰 성분이 알맞은 길이가 되게 정하고, 나중에 그리는 물체도 같은 자를 쓴다
    const V = list.filter(m => m.body != null).flatMap(m => (Array.isArray(m.v) ? m.v : []).map(v => Math.abs(+v) || 0)), top = Math.max(0, ...V); if (top && !F.vs) F.vs = (list.filter(m => m.body != null).length > 1 ? 62 : 40) * F.k / top;
    for (const m of list) if (m.body != null) { const p = point(F, m.body); if (!p) continue; const q = px(F, p), R = 16 * F.k, z = F.vs || 0, [vx, vy] = (Array.isArray(m.v) ? m.v : [0, 0]).map(v => +v || 0); out.push([q[0] - R, q[1] - R], [q[0] + R, q[1] + R], [q[0] + vx * z + Math.sign(vx) * R, q[1]], [q[0], q[1] - vy * z - Math.sign(vy) * R]); }
    for (const m of list) if (m.circle != null) { const o = point(F, m.circle), r = radius(F, o, m.r ?? m.through); if (o && r > 0) out.push(px(F, [o[0] - r, o[1] - r]), px(F, [o[0] + r, o[1] + r])); }
    const wide = svg.hasAttribute('data-at') ? null : widen(F, out); if (wide) svg.setAttribute('viewBox', vbox(wide[1]));
    // 이번 단계에 그을 선·직각 자리를 미리 찜해 두어 이름표가 그 위에 앉지 않게 한다
    for (const m of list) { const q = line(F, m.line ?? m.right ?? m.poly ?? m.arrow)?.map(p => px(F, p)); if (!q || q.length < 2) continue; if (m.right != null && q.length === 3) { const o = q[1], u = i => { const D = hyp(q[i], o) || 1; return [(q[i][0] - o[0]) / D * 12 * F.k, (q[i][1] - o[1]) / D * 12 * F.k]; }, a = u(0), b = u(2); for (const f of [.4, 1]) stain(F, [[o[0] + a[0] * f, o[1] + a[1] * f], [o[0] + (a[0] + b[0]) * f, o[1] + (a[1] + b[1]) * f], [o[0] + b[0] * f, o[1] + b[1] * f]]); } else stain(F, q); }
    for (const m of list) {
      const off = rewrite(F, svg, m), p = build(F, m); if (!p || !p.length) { bad.push(m); continue; }
      for (const n of off) old.push([n, 0, items.length]);   // 세 번째 값: 몇 번째 표시를 쓰기 직전에 지울지
      const move = F.kind === 'page' ? [] : dodge(F, svg, p, off), L = paint(F, svg, p, 'fk-mark'); items.push({ ...L, m, key: keyOf(m), move });
    }
    if (items.length) F.n++;
    saveFrame(svg, F);
    return { items, old, bad, svg, wide };
  }
  const UP = ['증가', '커지', '커져', '커집', '올라', '늘어', 'increas', 'rise', '増', '增', '上'], DOWN = ['감소', '작아', '내려', '줄어', '낮아', 'decreas', 'fall', '減', '减', '下'];
  const keyOf = m => { const v = m.body ?? m.line ?? m.poly ?? m.seg ?? m.arrow ?? m.len ?? m.angle ?? m.right ?? m.tick ?? m.fill ?? m.glow ?? m.circle ?? m.arc ?? m.ring ?? m.pt ?? m.near; const k = []; if (m.say) k.push(clean(m.say)); else if (m.trend != null) k.push(...(m.up === false ? [] : UP), ...(m.up === true ? [] : DOWN)); if (typeof v === 'string') { const c = clean(v); k.push(c); if (c.length === 2) k.push(c[1] + c[0]); if (c.length === 3 && (m.angle != null || m.right != null)) k.push(c[2] + c[1] + c[0], '각' + c[1]); } for (const t of [m.label, m.note]) if (t != null) k.push(clean(t)); if (m.right != null) k.push('직각', '수직', '90'); if (m.tick != null) k.push('같은', '같으', '같습', '같아'); if (m.line != null) k.push('수선', '보조선', '점선', '대각선'); if (Array.isArray(v) && v.length === 2 && v.every(num)) k.push(clean(`(${v})`)); return k.filter(s => s && s.length > (/[가-힣0-9]/.test(s) ? 0 : 1) || /^[A-Z]$/.test(s)); };

  // 말 속 어디쯤에서 그을지: 그 이름이 나오는 자리(0~1). 안 나오면 앞뒤 사이를 고르게 나눈다
  // T: 말의 시계(rhythm.js makeTalk), end: 말에 없는 것도 이때까지는. sure[i]: 정말로 말에 나온다
  function cues(items, text, T = root.Rhythm?.talkFor?.(text), end = .82) {
    const s = T?.text ?? String(text || ''), t = clean(s).toLowerCase(), n = items.length, at = new Array(n).fill(null); let from = 0;
    const when = q => { let i = 0; while (i < s.length && clean(s.slice(0, i + 1)).length <= q) i++; return T ? T.tl.at(i) : i / s.length; };
    if (t) items.forEach((it, i) => { let best = -1; for (const k of it.key) { const j = t.indexOf(k.toLowerCase(), from); if (j >= 0 && (best < 0 || j < best)) best = j; } if (best >= 0) { at[i] = when(best); from = best + 1; } });
    const sure = at.map(v => v != null);
    for (let i = 0; i < n; i++) if (at[i] == null) { const p = i ? at[i - 1] : 0; let j = i; while (j < n && at[j] == null) j++; const q = j < n ? at[j] : Math.max(p, end); for (let z = i; z < j; z++) at[z] = i === 0 && j === n && n === 1 ? .05 : p + (q - p) * (z - i + (i ? 1 : 0)) / (j - i + (i ? 1 : .0001)); }
    return Object.assign(at.map(v => Math.max(0, Math.min(.9, v))), { sure });
  }

  // ── 9. 그리는 모습: 한 획씩, 연필이 따라간다 ─────────────────────────────────────────────
  const naps = ms => new Promise(r => setTimeout(r, ms));
  function costs(s) { return s.k === 's' ? Math.max(350, Math.min(1900, 200 + s.len * 4.5)) : s.k === 'a' ? (s.small ? 420 : Math.max(850, Math.min(2200, (s.b?.len || 240) * 1.65))) : s.k === 'd' ? 220 : Math.max(350, Math.min(2400, 100 + s.w * 28)); }
  const WAIT = 'fk-wait';
  const showNow = n => { n.classList.remove(WAIT); };
  function hideAll(items) { for (const it of items) for (const s of it.steps) s.n.classList.add(WAIT); }
  async function drawStep(F, svg, s, ms, o) {
    const n = s.n, A = (t, f, e = 'ease-in-out') => t.animate(f, { duration: Math.max(1, ms), easing: e, fill: 'forwards' });
    showNow(n);
    if (typeof n.animate !== 'function') return;
    if (s.k === 't' && o.ink) return o.ink(n, Math.max(1, ms));     // 이름·길이는 연필이 획을 따라 쓴다
    let an, tmp = [];
    try {
      if (s.k === 's' && !s.dash) { n.setAttribute('pathLength', 1); n.style.strokeDasharray = '1'; an = A(n, [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }]); o.pencil?.(n, an, ms); }
      else if (s.k === 's' || s.k === 'a') { // 점선·색칠은 가리개(mask)를 따라 드러낸다
        const id = 'fk-m' + (++uid) + Math.random().toString(36).slice(2, 6), k = el('mask', { id, maskUnits: 'userSpaceOnUse', x: view(F)[0] - 60, y: view(F)[1] - 60, width: F.v[2] - F.v[0] + 120, height: F.v[3] - F.v[1] + 120 });
        const q = el('path', { d: s.k === 'a' ? s.b?.d || n.getAttribute('d') : n.getAttribute('d'), fill: 'none', stroke: '#fff', 'stroke-width': s.k === 'a' ? s.b?.w || 30 : 12 * F.k, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', pathLength: 1 }); q.style.strokeDasharray = '1';
        k.append(q); svg.append(k); tmp.push(k); n.setAttribute('mask', `url(#${id})`); an = A(q, [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], 'linear'); o.pencil?.(q, an, ms);
      } else if (s.k === 'd') { o.visit?.(n, ms); n.style.transformBox = 'fill-box'; n.style.transformOrigin = 'center'; an = A(n, [{ transform: 'scale(.1)', opacity: 0 }, { transform: 'scale(1.35)', opacity: 1, offset: .7 }, { transform: 'scale(1)', opacity: 1 }], 'ease-out'); }
      else { n.style.transformBox = 'fill-box'; an = n.animate([{ clipPath: 'inset(-10% 100% -10% -4%)' }, { clipPath: 'inset(-10% -4% -10% -4%)' }], { duration: Math.max(1, ms), easing: 'linear', fill: 'forwards' }); }
      await an.finished.catch(() => {});
    } finally {
      an?.cancel(); n.removeAttribute('mask'); if (s.k === 's' && !s.dash) { n.removeAttribute('pathLength'); n.style.strokeDasharray = ''; }
      n.style.transformBox = n.style.transformOrigin = ''; tmp.forEach(t => t.remove()); if (!n.getAttribute('style')) n.removeAttribute('style');
    }
  }
  // o: { pace, pencil, talk(지금 하는 말의 시계 { text, t0, ms }), alive() }
  async function play(res, o = {}) {
    const F = loadFrame(res.svg), items = res.items || [{ steps: res.steps, key: [] }], base = items.map(it => it.steps.reduce((s, q) => s + costs(q), 0)), all = base.reduce((a, b) => a + b, 0) + 90 * items.length;
    const pace = (typeof o.pace === 'function' ? o.pace(all) : o.pace) || 1, alive = o.alive || (() => true);
    hideAll(items);
    if (res.wide && typeof requestAnimationFrame === 'function') { const [a, b] = res.wide, t0 = Date.now(), T = 380 * pace; await new Promise(ok => { const f = () => { const t = alive() ? Math.min(1, (Date.now() - t0) / T) : 1, e = t * t * (3 - 2 * t); res.svg.setAttribute('viewBox', vbox(a.map((v, i) => v + (b[i] - v) * e))); t < 1 ? requestAnimationFrame(f) : ok(); }; f(); setTimeout(() => { res.svg.setAttribute('viewBox', vbox(b)); ok(); }, T + 400); }); }
    const dim = (i, ms) => { for (const [n, v, at] of res.old || []) if (at === i && n.getAttribute('opacity') !== String(v)) { n.setAttribute('opacity', v); if (typeof n.animate === 'function') n.animate([{ opacity: 1 }, { opacity: v }], { duration: ms * pace }); } };
    const aside = (i, ms) => { for (const q of (items[i].move || []).splice(0)) nudge(...q, ms); };
    dim(undefined, 450);
    try {
      const need = base.map(v => v * pace), sum = need.reduce((a, b) => a + b, 0) + 90 * items.length;
      const now = () => (typeof performance !== 'undefined' ? performance : Date).now(), T = o.talk, endAt = () => (T ? T.t0 + T.ms : 0), left = endAt() - now(), sync = !!T && !T.done && left > 700;   // T.t0·T.ms는 배속을 바꾸면 같이 바뀌므로 그때그때 읽는다
      const at = sync ? cues(items, T.text, T, o.end) : null, sp = sync && sum > left ? Math.max(.75, left / sum) : 1;   // 말보다 그릴 게 많으면 조금 빨리 그린다
      const idle = async (ms, more = null) => { for (const t1 = now() + ms; alive();) { const w = Math.max(t1 - now(), more ? more() : 0); if (w <= 0 || (more && T.done)) break; await naps(Math.min(w, 90)); } };
      for (let i = 0; i < items.length; i++) {
        // 그 이름이 말에 나오는 때보다 살짝 먼저 긋기 시작한다. 뒤에 남은 것까지 말 안에 끝나야 하면 더 일찍 시작한다
        if (sync) { const rest = need.slice(i).reduce((a, b) => a + b, 0) * sp, w = () => Math.min(T.t0 + at[i] * T.ms - 180, endAt() - rest) - now(); await idle(i ? 70 * sp : 0, w); }
        else if (i) await idle(90 * pace);
        dim(i, 220);   // 다시 쓰는 자리는 앞 글씨를 지우고 쓴다
        aside(i, 260 * pace);
        for (const s of items[i].steps) { if (!alive()) { showNow(s.n); continue; } await drawStep(F, res.svg, s, costs(s) * pace * sp, o); }
      }
    } finally { items.forEach((it, i) => { dim(i, 1); aside(i, 0); for (const s of it.steps) showNow(s.n); }); }
  }
  function applyInstant(res) {
    if (!res) return;
    for (const [n, v] of res.old || []) n.setAttribute('opacity', v);
    for (const it of res.items || []) {
      for (const q of (it.move || []).splice(0)) nudge(...q, 0);
      for (const s of it.steps || []) showNow(s.n);
    }
  }

  // 짚을 곳: "AB"(변) · "H"(점) · "ABH"(삼각형) · "x축" · {f, from, to}(곡선의 한 구간) · [x, y] → 그림 좌표의 점들. 없으면 null
  function locate(host, part) {
    const F = loadFrame(host); if (!F || part == null) return null; part = xy(F, part);
    if (F.kind === 'graph') {
      readGraph(F, host);
      const ax = typeof part === 'string' && /^([xy])\s*-?(축|axis)$/.exec(part.trim()), [x0, x1, y0, y1] = F.range || [];
      if (ax && num(x0)) return { kind: 'path', pts: (ax[1] === 'x' ? [[x0, 0], [x1, 0]] : [[0, y0], [0, y1]]).map(p => px(F, p)) };
      if (typeof part === 'object' && part.f) {
        const f = (() => { try { return root.BoardKit?.parseExpr(part.f); } catch { return null; } })(); if (!f) return null;
        const a = num(part.from) ? +part.from : x0, b = num(part.to) ? +part.to : x1, q = []; for (let i = 0; i <= 24; i++) { const x = a + (b - a) * i / 24, y = f(x); if (Number.isFinite(y) && y >= y0 && y <= y1) q.push(px(F, [x, y])); }
        return q.length > 1 ? { kind: 'path', pts: q } : null;
      }
      if (typeof part === 'object' && !Array.isArray(part) && num(part.x) && num(part.y)) part = [+part.x, +part.y];
    }
    if (typeof part === 'string' && !names(F, part)?.every(n => F.pts[n])) return null;
    const q = line(F, part)?.map(p => px(F, p)); if (!q?.length || q.some(p => !p.every(Number.isFinite))) return null;
    return { kind: q.length === 1 ? 'dot' : q.length === 2 ? 'path' : 'area', pts: q };
  }

  // 저장된 칠판을 다시 열 때: 그리다 만 흔적(숨김·가리개)을 치운다
  function heal(box) {
    box?.querySelectorAll?.('.' + WAIT).forEach(showNow);
    box?.querySelectorAll?.('mask[id^="fk-m"]').forEach(n => n.remove());
    box?.querySelectorAll?.('[mask^="url(#fk-m"]').forEach(n => n.removeAttribute('mask'));
  }

  return { heal, cellKey, render, mark, makeWay, foresee, play, applyInstant, locate, norm, build, paint, newFrame, loadFrame, saveFrame, define, point, line, px, un, label, cues, keyOf, costs, clean, names, snapDot, drawStep, CELL, W, INK };
});
