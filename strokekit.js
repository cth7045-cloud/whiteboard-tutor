// 획 따라 쓰기: 글꼴 모양에서 획의 가운데 줄을 찾아, 연필이 그 줄을 따라가고 지나간 자리에만 글씨가 생기게 한다.
// - 글자마다 큰 크기로 한 번 찍어서(glyph) 가운데 줄만 남기고(thin) 사람이 쓰는 차례로 잇는다(trace). 한글은 초성 → 중성 → 종성, 위 → 아래, 왼쪽 → 오른쪽
// - 화면의 글자는 그대로 두고, 아직 안 쓴 곳을 clip-path로 가려 둔다. 그래서 어떤 글꼴·색·크기에서도 다 쓰고 나면 원래 글씨와 똑같다
// - writer(el): 카드·칸·이름표 하나를 쓰는 차례. show(m)이 m(0~N, ms)까지 쓴 모습을 만들고 연필 끝 자리를 돌려준다
// 앞쪽 순수 계산(thin·trace·place)은 server.mjs --selftest에서도 돈다.
(function (root, make) { const api = make(root); if (typeof module === 'object' && module.exports) module.exports = api; else root.StrokeKit = api; })(typeof self !== 'undefined' ? self : globalThis, function (root) {
  'use strict';
  const S = 96;            // 글자를 이 크기(px)로 찍어 놓고 획을 찾는다
  const LINE_GAP = 300;    // 다음 줄로 손을 옮기는 시간(ms)

  // ── 1. 가운데 줄만 남기기 (Zhang-Suen). on: 0/1, 가장자리 한 칸은 비어 있어야 한다. thick: 획의 굵기(px) 어림
  function thin(on, w, h) {
    const a = Uint8Array.from(on), N = [-w, 1 - w, 1, w + 1, w, w - 1, -1, -w - 1]; let turns = 0;
    for (let go = true; go; turns++) {
      go = false;
      for (const odd of [0, 1]) {
        const off = [];
        for (let i = w; i < a.length - w; i++) {
          if (!a[i]) continue;
          const p = N.map(d => a[i + d]); let n = 0, t = 0; for (let k = 0; k < 8; k++) { n += p[k]; if (!p[k] && p[(k + 1) % 8]) t++; }
          if (n < 2 || n > 6 || t !== 1 || (odd ? p[0] && p[6] && (p[2] || p[4]) : p[2] && p[4] && (p[0] || p[6]))) continue;
          off.push(i);
        }
        for (const i of off) a[i] = 0; if (off.length) go = true;
      }
    }
    // 계단처럼 꺾인 자리의 군더더기 점을 없앤다 (갈림길로 잘못 보이지 않게)
    for (let i = w; i < a.length - w; i++) if (a[i]) for (let r = 0; r < 8; r += 2) { const p = q => a[i + N[(r + q) % 8]]; if (p(0) && p(2) && !p(4) && !p(5) && !p(6)) { a[i] = 0; break; } }
    return { a, thick: turns * 2 };
  }

  // ── 2. 한글 음절에서 그 자리(0~1)의 덩어리가 초성(0)·중성(1)·종성(2) 가운데 무엇인지
  function place(ch) {
    const c = String(ch).charCodeAt(0) - 0xAC00; if (!(c >= 0 && c < 11172)) return null;
    const v = Math.floor(c % 588 / 28), end = c % 28 > 0, under = [8, 12, 13, 17, 18].includes(v), side = v < 8 || v === 20, mid = end ? .42 : .55;
    return (x, y) => (end && y > .66 ? 2 : (side ? x > .6 : under ? y > mid : x > .64 || y > mid) ? 1 : 0);
  }

  // ── 3. 가운데 줄을 획으로 잇기. 돌려주는 값: [[[x, y]…]…] 쓰는 차례대로
  // flat: + → 처럼 가로줄부터 긋는 기호
  function trace(a, w, h, where = null, flat = false) {
    const N = [-w, 1 - w, 1, w + 1, w, w - 1, -1, -w - 1], left = new Set(), out = []; a.forEach((v, i) => v && left.add(i));
    if (!left.size) return out;
    const X = i => i % w, Y = i => Math.floor(i / w), near = i => N.map(d => i + d).filter(j => left.has(j));
    let x0 = w, x1 = 0, y0 = h, y1 = 0; for (const i of left) { x0 = Math.min(x0, X(i)); x1 = Math.max(x1, X(i)); y0 = Math.min(y0, Y(i)); y1 = Math.max(y1, Y(i)); }
    const nx = i => (X(i) - x0) / Math.max(1, x1 - x0), ny = i => (Y(i) - y0) / Math.max(1, y1 - y0), score = i => (flat ? nx(i) + .35 * ny(i) : ny(i) + .35 * nx(i));
    const unit = (i, j) => { const dx = X(j) - X(i), dy = Y(j) - Y(i), n = Math.hypot(dx, dy) || 1; return [dx / n, dy / n]; }, dot = (p, q) => p[0] * q[0] + p[1] * q[1];
    // j로 가면 어느 쪽으로 이어지는지 여섯 점쯤 앞을 내다본다
    const ahead = (i, j) => { const seen = new Set([i, j]); let q = j; for (let n = 0; n < 6; n++) { const d = unit(i, q), c = near(q).filter(k => !seen.has(k)); if (!c.length) break; q = c.reduce((b, k) => (dot(unit(q, k), d) > dot(unit(q, b), d) ? k : b)); seen.add(q); } return unit(i, q); };
    const startOf = set => { let best = null, bs = 9; for (const i of set) { if (!left.has(i)) continue; const s = near(i).length <= 1 ? score(i) : score(i) + .25; if (s < bs) { bs = s; best = i; } } return [best, bs]; };
    const parts = [], rest = new Set(left);
    while (rest.size) { const s = rest.values().next().value, g = [s]; rest.delete(s); for (let q = 0; q < g.length; q++) for (const d of N) if (rest.delete(g[q] + d)) g.push(g[q] + d); const m = f => g.reduce((t, i) => t + f(i), 0) / g.length; parts.push({ g, r: where ? where(m(nx), m(ny)) : 0, s: startOf(g)[1] }); }
    parts.sort((p, q) => p.r - q.r || p.s - q.s);
    for (const { g } of parts) for (let first = true; ; first = false) {
      let [i] = startOf(g); if (i == null) break;
      const path = [i]; left.delete(i);
      for (;;) {
        const c = near(i); if (!c.length) break;
        let j;
        if (path.length < 4) j = path.length === 1 ? c.reduce((b, k) => (X(k) - X(b) || Y(b) - Y(k)) < 0 ? k : b) : c.reduce((b, k) => (dot(ahead(i, k), unit(path[0], i)) > dot(ahead(i, b), unit(path[0], i)) ? k : b));
        else {
          const back = unit(path[Math.max(0, path.length - 8)], i), way = new Map(c.map(k => [k, ahead(i, k)])); j = c.reduce((b, k) => (dot(way.get(k), back) > dot(way.get(b), back) ? k : b));
          const turn = dot(way.get(j), back), [dx, dy] = way.get(j);
          if (c.length > 1 && turn < .3) break;                                          // 다른 획의 옆구리에 닿았다: 여기서 손을 뗀다
          if (where && turn < .45 && (dy < -.6 || dx < -.8)) break;                      // 한글은 꺾어서 위나 왼쪽으로 가는 획이 없다 (ㅁ·ㅂ은 나눠 쓴다)
        }
        left.delete(j); path.push(j); i = j;
      }
      if (first || path.length > S * (where ? .07 : .17)) out.push(path.map(q => [X(q), Y(q)]));
    }
    return out;
  }
  const smooth = (p, r = 3) => p.map((_, i) => { const n = Math.min(r, i, p.length - 1 - i); let x = 0, y = 0; for (let k = -n; k <= n; k++) { x += p[i + k][0]; y += p[i + k][1]; } return [x / (2 * n + 1), y / (2 * n + 1)]; });
  const every = (p, k) => p.filter((_, i) => i % k === 0 || i === p.length - 1);

  const pure = { thin, trace, place };
  if (!root.document) return pure;
  // ════ 여기부터 화면 ════
  const doc = root.document, NS = 'http://www.w3.org/2000/svg';

  // ── 4. 글자 하나의 획 (글자 크기를 1로 본 좌표, 원점은 글자 왼쪽 밑줄). 한 번 찾은 글자는 외워 둔다
  const known = new Map(); let cx = null;
  function glyph(face, ch) {
    const key = face + ch; if (known.has(key)) return known.get(key);
    cx ??= doc.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const font = face.replace('@', S + 'px'); cx.font = font; const m = cx.measureText(ch), P = 4;
    const L = Math.ceil(m.actualBoundingBoxLeft) + P, U = Math.ceil(m.actualBoundingBoxAscent) + P, w = Math.max(1, L + Math.ceil(m.actualBoundingBoxRight) + P), h = Math.max(1, U + Math.ceil(m.actualBoundingBoxDescent) + P);
    const g = { asc: m.fontBoundingBoxAscent / S, desc: m.fontBoundingBoxDescent / S, box: [P - L, P - U, w - L - P, h - U - P].map(v => v / S), strokes: [], pen: .1 };
    if (w > 2 * P && h > 2 * P && w * h < 2e5) {
      cx.canvas.width = w; cx.canvas.height = h; cx.font = font; cx.fillStyle = '#000'; cx.fillText(ch, L, U);
      const d = cx.getImageData(0, 0, w, h).data, on = new Uint8Array(w * h); for (let i = 0; i < on.length; i++) on[i] = d[i * 4 + 3] > 110 ? 1 : 0;
      const { a, thick } = thin(on, w, h); g.pen = (thick + 3) * 1.15 / S;
      g.strokes = trace(a, w, h, place(ch), /[+±→⇒≠∈⊂]/.test(ch)).map(p => every(smooth(p), 3).map(([x, y]) => [(x - L) / S, (y - U) / S]));
    }
    if (doc.fonts?.check(font, ch) === false) return g;            // 글꼴이 아직 오는 중: 다른 글꼴로 잰 것이니 외우지 않는다
    if (known.size > 1500) known.clear(); known.set(key, g); return g;
  }

  // ── 5. 카드 하나를 쓰는 차례
  const SKIP = '.katex-mathml, style, title, desc, .tm, .pstrut, .svg-layer, .pb-fold', BAR = '.frac-line, .overline-line, .underline-line, .hline';
  const BLANK = /[\s\u200b\u2060-\u2064\u00a0]/, rg = doc.createRange();
  const long = p => p.reduce((s, q, i) => s + (i ? Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0), 0);
  function writer(el, inkMs = root.Rhythm.inkMs) {
    const vec = el.namespaceURI === NS, items = [], starts = new Map(), faces = new Map(), later = new Set();
    // 화면 좌표 ↔ 카드 좌표(확대하기 전, 카드 왼쪽 위가 0)
    const frame = () => {
      if (vec) { const m = el.getScreenCTM(), b = el.getBBox(), v = m?.inverse(), k = m ? Math.hypot(m.a, m.b) : 1; return { k, w: b.width, h: b.height, in: (x, y) => { const p = new DOMPoint(x, y).matrixTransform(v); return [p.x - b.x, p.y - b.y]; }, out: (x, y) => { const p = new DOMPoint(x + b.x, y + b.y).matrixTransform(m); return [p.x, p.y]; } }; }
      const r = el.getBoundingClientRect(), k = el.offsetWidth ? r.width / el.offsetWidth : 1; return { k, w: r.width / k, h: r.height / k, in: (x, y) => [(x - r.left) / k, (y - r.top) / k], out: (x, y) => [r.left + x * k, r.top + y * k] };
    };
    const F = frame(), rectOf = r => { const [l, t] = F.in(r.left, r.top), [x, y] = F.in(r.right, r.bottom); return [l, t, x, y]; };
    const faceOf = n => { let f = faces.get(n); if (!f) { const c = root.getComputedStyle(n); faces.set(n, f = `${c.fontStyle} ${c.fontWeight} @ ${c.fontFamily}`); } return f; };
    // 글자가 아닌 것: 줄(분수·근호·상자)과 그림. way: 연필이 가는 길, 지나간 길만큼 드러난다
    let host = el;
    const bar = (r, ms, way = null) => { const [l, t, x, y] = r; if (x - l > .5 || y - t > .5) items.push({ host, bar: r, loop: !!way, parts: [{ pts: way ?? [[l, (t + y) / 2], [x, (t + y) / 2]] }], ms }); };
    // 근호: 갈고리(√의 왼쪽)를 긋고 지붕을 얇게 긋는다. 칸을 통째로 열면 안쪽 글씨가 연필보다 먼저 보인다
    const root_ = n => {
      const s = n.querySelector('.hide-tail svg'), a = n.querySelector('.svg-align > .mord'); if (!s || later.has(s)) return; later.add(s); host = s;
      const r = s.getBoundingClientRect(); if (!r.width) return;
      const [l, t, x, y] = rectOf(r), z = parseFloat(root.getComputedStyle(n).fontSize) || 16, m = Math.min(x, l + (parseFloat(a && root.getComputedStyle(a).paddingLeft) || z * .85) - 1), h = y - t, top = t + z * .14 + .5;
      items.push({ host, bar: [l, t - 1.5, m, y + 1.5], hook: true, parts: [{ pts: [[l, t + h * .62], [l + (m - l) * .28, t + h * .55], [l + (m - l) * .52, y - 1], [m, t + 1]] }], ms: 320 });
      bar([m, t - 1.5, x, top], Math.max(160, Math.min(900, (x - m) * 3)));
    };
    const loop = (r, ms, p = 5) => { const [l, t, x, y] = r; bar(r, ms, [[l + p, t + p], [x - p, t + p], [x - p, y - p], [l + p, y - p], [l + p, t + p]]); };
    const line = n => { if (n && !later.has(n)) { later.add(n); host = n; const r = n.getBoundingClientRect(); if (r.width) { const [l, t, x, y] = rectOf(r); bar([l, t - 1.5, x, y + 1.5], n.matches('svg, img') ? Math.max(350, Math.min(4000, (x - l) * 5)) : 300); } } };
    const text = n => {
      for (let i = 0; i < n.data.length; i++) {
        if (BLANK.test(n.data[i]) || /[\uDC00-\uDFFF]/.test(n.data[i])) continue;
        const ch = String.fromCodePoint(n.data.codePointAt(i)); rg.setStart(n, i); rg.setEnd(n, i + ch.length); const r = rg.getBoundingClientRect(); if (!r.width && !r.height) continue;
        const g = glyph(faceOf(n.parentElement), ch), [l, t, , b] = rectOf(r), z = (b - t) / Math.max(.1, g.asc + g.desc), y = t + g.asc * z, [bl, bt, br, bb] = g.box;
        const box = [l + bl * z - 1.5, y + bt * z - 1.5, l + br * z + 1.5, y + bb * z + 1.5];
        items.push({ n, i, box, rad: g.pen * z / 2, ms: inkMs(ch), parts: g.strokes.length ? g.strokes.map(p => ({ pts: p.map(([u, v]) => [l + u * z, y + v * z]) })) : [{ pts: [[box[0], (box[1] + box[3]) / 2], [box[2], (box[1] + box[3]) / 2]] }] });
      }
    };
    const visit = n => {
      if (n.nodeType === 3) return text(n);
      if (n.nodeType !== 1 || (n !== el && n.matches(SKIP))) return;
      if (n.matches(BAR) || n.tagName === 'IMG' || n.tagName.toLowerCase() === 'svg') return line(n);
      host = n; if (n.matches('.fbox')) return loop(rectOf(n.getBoundingClientRect()), 900);
      if (vec && n.tagName === 'path') { const b = rectOf(n.getBoundingClientRect()); return bar(b, 300); }
      if (n.matches('.mfrac')) line(n.querySelector('.frac-line'));                         // 분수: 가로줄 → 분모 → 분자 (읽는 차례)
      if (n.matches('.sqrt')) { const k = [...n.childNodes].filter(c => c.classList?.contains('root')); k.forEach(visit); root_(n); return [...n.childNodes].filter(c => !k.includes(c)).forEach(visit); }   // ∛의 작은 3 → 근호 → 안쪽
      if (n.matches('.op-limits')) { const rows = [...n.querySelectorAll(':scope > .vlist-t > .vlist-r > .vlist > span')], own = r => (r.querySelector('.mop, .op-symbol') ? 0 : 1); return rows.sort((p, q) => own(p) - own(q)).forEach(visit); }   // lim을 쓰고 그 밑을 쓴다
      if (n.tagName === 'LI') { const r = n.getBoundingClientRect(), z = parseFloat(root.getComputedStyle(n).fontSize) * F.k; bar(rectOf({ left: r.left - z * 1.15, right: r.left, top: r.top, bottom: r.top + z * 1.3 }), 200); }
      for (const c of [...n.childNodes]) visit(c);
    };
    visit(el);
    // 여러 줄짜리 식은 칸(열)마다 모여 있다 → 보이는 줄끼리 다시 모은다
    const mid = o => { const b = o.box ?? o.bar; return (b[1] + b[3]) / 2; };
    for (const T of vec ? [] : el.querySelectorAll('.katex .mtable')) {
      const col = [...T.querySelectorAll(':scope > [class*=col-align] > .vlist-t > .vlist-r > .vlist')], ys = []; if (col.length < 2) continue;
      const mine = items.filter(o => T.contains(o.n ?? o.host)); if (!mine.length) continue;
      for (const c of col[0].children) { const r = c.lastElementChild?.getBoundingClientRect(); if (r?.height) ys.push(rectOf(r)); }
      const row = o => { let b = 0, d = 1e9; ys.forEach((q, i) => { const e = Math.abs((q[1] + q[3]) / 2 - mid(o)); if (e < d) { d = e; b = i; } }); return b; }, at = items.indexOf(mine[0]);
      const sorted = mine.map((o, i) => [row(o), i, o]).sort((p, q) => p[0] - q[0] || p[1] - q[1]).map(v => v[2]), set = new Set(mine); items.splice(0, items.length, ...items.slice(0, at), ...sorted, ...items.slice(at).filter(o => !set.has(o)));
    }
    if (!vec && el.classList.contains('tone-summary')) loop([0, 0, F.w, F.h], 1500, 6);     // ★ 정리 카드의 테두리는 다 쓴 뒤에 두른다
    if (!vec && el.classList.contains('tone-key')) bar([0, F.h - 14, F.w, F.h + 4], 400);   // 핵심 줄의 손 밑줄
    // 시간 나누기: 획은 길이대로, 획 사이 허공은 빠르게
    let N = 0, last = null;
    for (const o of items) {
      const b = o.box ?? o.bar, p0 = o.parts[0].pts[0]; if (last && b[1] > last[3] - 4 && b[0] < last[0]) N += LINE_GAP;
      let sum = 0; o.parts.forEach((p, i) => { const q = i ? o.parts[i - 1].pts.at(-1) : null; p.air = q ? Math.hypot(p.pts[0][0] - q[0], p.pts[0][1] - q[1]) * .45 : last ? Math.min(o.rad ? o.rad * 5 : 12, Math.hypot(p0[0] - last.tip[0], p0[1] - last.tip[1]) * .3) : 0; p.len = Math.max(long(p.pts), (o.rad ?? 2)); sum += p.air + p.len; });
      o.s = N; let t = N; for (const p of o.parts) { p.a = t; t += p.air / sum * o.ms; p.s = t; t += p.len / sum * o.ms; p.e = t; } N = o.e = o.s + o.ms;
      last = [...b]; last.tip = o.parts.at(-1).pts.at(-1);
      if (o.n) { let m = starts.get(o.n); if (!m) starts.set(o.n, m = []); m[o.i] = o.s; }
    }
    const f1 = v => Math.round(v * 10) / 10, rect = ([l, t, r, b]) => `M${f1(l)} ${f1(t)}H${f1(r)}V${f1(b)}H${f1(l)}Z`;
    const OCT = Array.from({ length: 8 }, (_, i) => [Math.cos((i + .5) * Math.PI / 4) * 1.08, Math.sin((i + .5) * Math.PI / 4) * 1.08]);
    const blob = (x, y, r) => 'M' + OCT.map(([c, s]) => `${f1(x + c * r)} ${f1(y + s * r)}`).join('L') + 'Z';
    const upTo = (p, k) => { const goal = p.len * k, q = [p.pts[0]]; let s = 0; for (let i = 1; i < p.pts.length; i++) { const [a, b] = [p.pts[i - 1], p.pts[i]], d = Math.hypot(b[0] - a[0], b[1] - a[1]); if (s + d >= goal) { const f = d ? (goal - s) / d : 0; q.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]); break; } q.push(b); s += d; } return q; };
    let at = 0, done = '', made = -1, anim = null;
    // 지금 글자에서 m까지 쓴 만큼의 모양과 연필 끝
    function tip(o, m) {
      let d = '', pos = o.parts[0].pts[0], up = false;
      for (const [i, p] of o.parts.entries()) {
        if (m < p.s) { const from = i ? o.parts[i - 1].pts.at(-1) : at ? items[at - 1].parts.at(-1).pts.at(-1) : p.pts[0], k = p.s > p.a ? Math.max(0, (m - p.a) / (p.s - p.a)) : 1; pos = [from[0] + (p.pts[0][0] - from[0]) * k, from[1] + (p.pts[0][1] - from[1]) * k]; up = true; break; }
        const q = m >= p.e ? p.pts : upTo(p, (m - p.s) / Math.max(1e-6, p.e - p.s)); pos = q.at(-1);
        if (o.loop) for (let j = 1; j < q.length; j++) d += rect([Math.min(q[j - 1][0], q[j][0]) - 9, Math.min(q[j - 1][1], q[j][1]) - 9, Math.max(q[j - 1][0], q[j][0]) + 9, Math.max(q[j - 1][1], q[j][1]) + 9]);
        else if (o.bar) d += rect([o.bar[0], o.bar[1], pos[0], o.bar[3]]);
        else for (const [x, y] of q) d += blob(x, y, o.rad);
      }
      return { d, pos, up };
    }
    // m까지 쓴 모습. 돌려주는 값: { x, y } 연필 끝(카드 좌표), up: 획 사이를 건너는 중
    function show(m) {
      if (!items.length) return null;
      if (at && m < items[at].s) at = 0; while (at < items.length - 1 && m >= items[at].e) at++;
      if (made !== at) { done = items.slice(0, at).map(o => rect(o.box ?? o.bar)).join(''); made = at; }
      const t = tip(items[at], m), k = [{ clipPath: `path("${done}${t.d || 'M0 0Z'}")` }, { clipPath: `path("${done}${t.d || 'M0 0Z'}")` }];
      if (anim) anim.effect.setKeyframes(k); else { anim = el.animate(k, { duration: 1, fill: 'both' }); anim.pause(); }
      return { x: t.pos[0], y: t.pos[1], up: t.up };
    }
    return { el, N, items, width: el.offsetWidth, show, start: l => starts.get(l.n)?.[l.i], out: q => frame().out(q.x, q.y), clear() { anim?.cancel(); anim = null; } };
  }
  // 화면에 막 올린 글씨의 글꼴이 다 온 다음에 잰다 (오래 걸리면 그냥 쓴다)
  const ready = () => (doc.fonts?.status === 'loading' ? Promise.race([doc.fonts.ready, new Promise(ok => setTimeout(ok, 1500))]) : Promise.resolve());
  return { ...pure, glyph, writer, ready };
});
