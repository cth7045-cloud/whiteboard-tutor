// 칠판에 문제를 띄우고, 이미 쓴 글·식·문제 위에 선생님처럼 덧쓴다 (밑줄·동그라미·메모·O/X·정답 체크).
// - 문제(problem 명령): 글이면 인쇄된 글씨처럼, 사진이면 그 줄만 잘라서 놓는다. 사진 위에는 AI가 옮겨 적은 글자를 안 보이게 겹쳐 두어
//   글자로 자리를 찾는다(PDF의 글자 층과 같은 방법). AI는 줄 번호와 낱말만 말하고 좌표는 말하지 않는다
// - 표시(mark 명령의 do)는 카드의 data-mk에 글로 적어 두고 그때그때 자리를 재서 그린다 → 화면 폭이 바뀌어도 그 낱말을 따라간다
// - 문제는 칠판이 새 쪽으로 넘어가도 따라간다 (boardpages.js의 turn이 carry를 부른다)
// index.html의 전역($, Rhythm, BoardPages …)은 부를 때만 쓴다. 앞쪽 순수 계산은 server.mjs --selftest에서도 돈다.
(function (root, make) { const api = make(root); if (typeof module === 'object' && module.exports) module.exports = api; else root.ProbKit = api; })(typeof self !== 'undefined' ? self : globalThis, function (root) {
  'use strict';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // ── 1. 사진 속 한 줄을 낱말로 나누기
  // 글자 폭 어림: 한글 1, 숫자·영어 .55, 점·괄호 .35
  const wide = s => [...s].reduce((a, c) => a + (/[가-힣ㄱ-ㅎ①-⑳\u3040-\u30ff\u3400-\u9fff]/.test(c) ? 1 : /[=+−\-<>≤≥×]/.test(c) ? .9 : /[.,()'′|:;]/.test(c) ? .35 : .55), 0);
  // 띄어쓰기로 나누되 $…$ 안은 나누지 않는다
  const splitWords = t => (String(t ?? '').match(/(?:\$[^$]*\$|[^\s$])+/g) ?? []);
  // 인쇄된 식은 = + − 둘레가 떨어져 있고 글자 폭도 한글과 다르니 거기서 한 번 더 나눈다: g(x)=x2+3에 → g(x) = x2 + 3 에. (가)는 괄호째 한 덩어리
  const splitMath = w => w.match(/[=+−\-<>≤≥×]|[(\[]?[가-힣]+[)\]]?[.,?!]*|[^=+−\-<>≤≥×가-힣]+/g) ?? [];
  // words: 그 줄의 낱말(화면에 보이는 글자), x0~x1: 줄의 자리, gaps: 잉크가 없는 틈 [[시작, 끝]…], h: 줄 높이 → 낱말마다 [왼쪽, 오른쪽]
  // 낱말 사이 틈을 n-1개 고른다: 넓은 틈일수록, 글자 폭으로 어림한 자리에 가까울수록 좋다
  function placeWords(words, x0, x1, gaps, h) {
    const n = words.length; if (!n) return [];
    const W = words.map(wide), sp = .38, all = W.reduce((a, b) => a + b, 0) + sp * (n - 1) || 1;
    // 2단 편집 교재에서 같은 줄의 왼쪽·오른쪽 문제가 한 줄로 묶였는데 한쪽 글만 준 경우: 큰 단 틈으로 나눈 구간 중 글자 폭이 자연스러운 칸에 맞춘다
    if (h > 0 && (x1 - x0) / all > h * 1.18) {
      const big = gaps.filter(g => g[0] > x0 && g[1] < x1 && (g[1] - g[0]) >= Math.max(h * 2.8, (x1 - x0) * .12));
      if (big.length) {
        const segs = []; let p = x0;
        for (const g of big) { if (g[0] > p + h) segs.push([p, g[0]]); p = g[1]; }
        if (x1 > p + h) segs.push([p, x1]);
        const fit = segs.map(s => ({ s, r: (s[1] - s[0]) / (all * h) })).filter(q => q.r >= .42 && q.r <= 1.38);
        if (fit.length) { fit.sort((a, b) => Math.abs(a.r - .84) - Math.abs(b.r - .84)); [x0, x1] = fit[0].s; }
      }
    }
    const u = (x1 - x0) / all, want = [];
    for (let i = 0, a = 0; i < n - 1; i++) { a += W[i]; want.push(x0 + (a + sp / 2) * u); a += sp; }
    const G = gaps.filter(g => g[0] > x0 && g[1] < x1), m = G.length, INF = 1e9;
    // D[i][j]: 앞의 i개 경계를 앞의 j개 틈 안에서 고른 가장 작은 값. 틈이 모자라면 어림한 자리를 그대로 쓴다(값 3)
    const D = Array.from({ length: n }, () => new Array(m + 1).fill(INF)), B = Array.from({ length: n }, () => new Array(m + 1).fill(null)); D[0].fill(0);
    for (let i = 1; i < n; i++) for (let j = 0; j <= m; j++) {
      let v = D[i - 1][j] + 3, b = ['guess', j];
      if (j > 0) {
        if (D[i][j - 1] < v) { v = D[i][j - 1]; b = ['skip', j - 1]; }
        const g = G[j - 1], c = D[i - 1][j - 1] + Math.abs((g[0] + g[1]) / 2 - want[i - 1]) / h * .9 - Math.min(1, (g[1] - g[0]) / h) * 1.6; if (c < v) { v = c; b = ['use', j - 1]; }
      }
      D[i][j] = v; B[i][j] = b;
    }
    const cut = []; for (let i = n - 1, j = m; i > 0;) { const [k, p] = B[i][j]; if (k === 'use') cut.unshift(G[j - 1]); else if (k === 'guess') cut.unshift([want[i - 1] - sp * u / 2, want[i - 1] + sp * u / 2]); if (k !== 'skip') i--; j = p; }
    return words.map((_, i) => { const a = i ? cut[i - 1][1] : x0, b = i < n - 1 ? cut[i][0] : x1; return [a, Math.max(a + 1, b)]; });
  }

  // ── 2. 표시의 모양을 하나로: { k: 종류, p: 낱말, n: 몇 번째, c: 색, t: 메모, say }
  const KIND = { link: 'link', used: 'used', slash: 'used', wavy: 'wavy', wave: 'wavy', under: 'under', underline: 'under', line: 'under', circle: 'circle', ring: 'circle', box: 'box', highlight: 'hl', glow: 'hl', hl: 'hl', strike: 'strike', cross: 'strike', ok: 'ok', no: 'no', pick: 'pick', note: 'note' };
  function norm(m) {
    if (!m || typeof m !== 'object') return null;
    const key = Object.keys(KIND).find(k => typeof m[k] === 'string' || typeof m[k] === 'number'); if (!key) return null;
    const v = String(m[key]).trim(), by = m.by ?? m.near ?? m.part, k = KIND[key] === 'under' && /^[(\s]*단(?![가-힣])/.test(v) ? 'wavy' : KIND[key], p = k === 'note' ? String(by ?? '').trim() : v;      // "(단, …"에 밑줄을 그으라고 하면 물결선으로
    if (!v) return null;
    if (k === 'link') return { k, p: '', f: v, t: String(m.label ?? m.note ?? m.text ?? '').trim(), ...(m.color ? { c: String(m.color) } : {}), ...(m.say ? { say: String(m.say) } : {}) };      // 앞의 결론 카드 f에서 이 카드로 화살표
    return { k, p, ...(+m.n > 1 ? { n: +m.n } : {}), ...(m.color ? { c: String(m.color) } : {}), ...(k === 'note' ? { t: v } : {}), ...(m.say ? { say: String(m.say) } : {}) };
  }
  // 선택지: 폭이 좁아 줄이 바뀔 때 ⑤와 그 값이 갈라지지 않게 하나씩 나눠 놓는다 → [앞글, [{ h: 선택지, br: 뒤에서 줄을 바꾸는가 }…]]
  function splitChoices(t) {
    const s = String(t), i = s.search(/(?:<br\s*\/?>|\n)\s*①/i); if (i < 0) return [s, []];
    return [s.slice(0, i), s.slice(i).match(/[①-⑩][^①-⑩]*/g).map(q => ({ h: q.replace(/(?:\s|<br\s*\/?>)+$/i, ''), br: /<br\s*\/?>\s*$|\n\s*$/i.test(q) }))];
  }
  const pure = { splitChoices, wide, splitWords, splitMath, placeWords, norm };
  if (!root.document) return pure;

  // ════ 여기부터 화면 ════
  const doc = root.document, NS = 'http://www.w3.org/2000/svg';
  const sv = (t, a = {}) => { const n = doc.createElementNS(NS, t); for (const k in a) if (a[k] != null) n.setAttribute(k, a[k]); return n; };
  const ink = c => root.FigKit?.INK[c] ?? (/^#[0-9a-f]{3,8}$/i.test(c || '') ? c : '');
  const f1 = v => v.toFixed(1);

  // ── 3. 문제 놓기
  // c: { html } 글 · { photo: 't1', lines: { "3": "그 줄에 인쇄된 글" … } } 사진. sheets: photoFor가 준 것 [{ key, url, w, h, lines: [{ n, x0, y0, x1, y1, gaps }] }]
  function render(el, c, sheets = []) {
    el.classList.add('prob');
    const L = Object.entries(c.lines ?? {}).map(([n, t]) => [+n, String(t ?? '')]).sort((a, b) => a[0] - b[0]);
    const plain = c.html ?? c.text ?? L.map(q => q[1]).join('<br>');
    if (sheets.length) {
      const said = new Map(L);
      for (const s of sheets) {
        const svg = sv('svg', { class: 'pb-photo', viewBox: `0 0 ${f1(s.w)} ${f1(s.h)}` }), hs = s.lines.map(l => l.y1 - l.y0).sort((a, b) => a - b), mid = hs[hs.length >> 1] || 24;
        svg.style.setProperty('--w', `${(s.w / mid).toFixed(2)}em`); svg.style.setProperty('--ar', (s.w / s.h).toFixed(3));      // 인쇄된 글씨가 늘 비슷한 크기로, 긴 문제는 조금 작게
        const im = sv('image', { x: 0, y: 0, width: s.w, height: s.h, preserveAspectRatio: 'none', 'data-photo': s.key }); im.setAttribute('href', s.url); svg.append(im);
        for (const l of s.lines) {
          const words = splitWords(said.get(l.n)).flatMap(w => splitMath(root.Rhythm.seen(w, false))), h = l.y1 - l.y0;
          placeWords(words, l.x0, l.x1, l.gaps, h).forEach(([a, b], i) => { const t = sv('text', { x: f1(a), y: f1(l.y0 + h * .8), 'font-size': f1(h * .82), textLength: f1(b - a), lengthAdjust: 'spacingAndGlyphs' }); t.textContent = words[i]; svg.append(t); });
        }
        el.append(svg);
      }
    } else { const b = doc.createElement('div'); b.className = 'pb-text'; const [head, picks] = splitChoices(plain); writeHtml(b, head); if (picks.length) b.append(doc.createElement('br')); for (const q of picks) { const n = doc.createElement('span'); n.className = 'pb-ch'; writeHtml(n, q.h); b.append(n, q.br ? doc.createElement('br') : ' '); } el.append(b); }
    el.dataset.text = plain.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '');
    const fold = doc.createElement('button'); fold.type = 'button'; fold.className = 'pb-fold'; fold.setAttribute('aria-label', '문제 접기 · 펴기'); el.append(fold);
  }

  // ── 4. 덧쓴 표시 그리기. 좌표는 모두 그 카드 안에서 잰다
  function kOf(el) { const w = el.offsetWidth; return w ? el.getBoundingClientRect().width / w || 1 : 1; }
  function frame(el) { const r = el.getBoundingClientRect(), k = kOf(el); return q => ({ x: (q.left - r.left) / k, y: (q.top - r.top) / k, w: (q.right - q.left) / k, h: (q.bottom - q.top) / k }); }
  function layer(el) {
    let t = el.querySelector(':scope > .tm'); if (t) return t;
    t = doc.createElement('div'); t.className = 'tm'; t.append(sv('svg')); el.append(t); return t;
  }
  const wob = (i, s) => Math.sin(i * 2.3 + s) * .9;       // 자로 그은 듯하지 않게. 다시 그려도 같은 모양
  const under = (x, y, w) => { let d = ''; const n = Math.max(2, Math.round(w / 40)); for (let i = 0; i <= n; i++) d += `${i ? 'L' : 'M'}${f1(x - 1 + (w + 3) * i / n)} ${f1(y + wob(i, x) - i / n)}`; return d; };
  function oval({ x, y, w, h }) {
    const cx = x + w / 2, cy = y + h / 2, rx = Math.max(9, w / 2 + 6), ry = Math.max(9, h / 2 + 2), e = w > h * 2.2 ? .72 : .9; let d = '';
    for (let i = 0; i <= 40; i++) { const t = -.4 + i * (2 * Math.PI + .3) / 40, c = Math.cos(t), s = Math.sin(t), z = 1 + Math.sin(i * 1.45 + cx * .05) * .015 + i * .0007; d += `${i ? 'L' : 'M'}${f1(cx + rx * z * Math.sign(c) * Math.abs(c) ** e)} ${f1(cy + ry * z * Math.sign(s) * Math.abs(s) ** e)}`; }
    return d;
  }
  // 표시 하나의 획들. rows: 그 낱말이 놓인 줄마다의 자리
  function shape(m, rows, lined = false) {      // lined: 이미 밑줄·동그라미가 쳐진 말인가
    const a = rows[0], s = Math.max(11, Math.min(a.h, 26));
    // 다 쓴 조건: 밑줄 끝에 빗금을 그어 지운다
    if (m.k === 'used') { const z = rows.at(-1), x = z.x + z.w + 3, y = z.y + z.h / 2, h = z.h * .66; return [...(lined ? [] : rows.map(r => ({ d: under(r.x, r.y + r.h * .97 + 1, r.w), w: 2.4 }))), { d: `M${f1(x + 5)} ${f1(y - h)}L${f1(x - 4)} ${f1(y + h)}`, w: 3.1 }]; }
    if (m.k === 'wavy') return rows.map(r => { const n = Math.max(8, Math.round(r.w / 2)), y = r.y + r.h * .97 + 3; return { d: 'M' + Array.from({ length: n + 1 }, (_, i) => `${f1(r.x + r.w * i / n)} ${f1(y + Math.sin(r.w * i / n * .62) * 2.5)}`).join('L'), w: 2.3 }; });
    if (m.k === 'hl') return rows.map(r => ({ d: `M${f1(r.x)} ${f1(r.y + r.h / 2)}h${f1(r.w)}`, w: r.h * .86, hl: true }));
    if (m.k === 'strike') return rows.map(r => ({ d: `M${f1(r.x - 2)} ${f1(r.y + r.h * .56)}L${f1(r.x + r.w + 2)} ${f1(r.y + r.h * .44)}`, w: 2.3 }));
    if (m.k === 'ok') return [{ d: oval({ x: a.x + a.w / 2 - s / 2, y: a.y + a.h / 2 - s / 2, w: s, h: s }), w: 2.6 }];
    if (m.k === 'no') { const x = a.x + a.w / 2, y = a.y + a.h / 2, r = s * .62; return [{ d: `M${f1(x - r)} ${f1(y - r)}L${f1(x + r)} ${f1(y + r)}`, w: 2.6 }, { d: `M${f1(x + r)} ${f1(y - r)}L${f1(x - r)} ${f1(y + r)}`, w: 2.6 }]; }
    if (m.k === 'pick') { const x = a.x + a.w / 2, y = a.y + a.h / 2; return [{ d: `M${f1(x - s * .55)} ${f1(y - s * .1)}L${f1(x - s * .05)} ${f1(y + s * .55)}L${f1(x + s * 1.15)} ${f1(y - s * .95)}`, w: 3.2 }]; }
    if (m.k === 'box' && rows.length === 1 && a.w < Math.max(240, a.h * 12)) { const x = a.x - 4, y = a.y - 1, w = a.w + 8, h = a.h + 2; return [{ d: `M${f1(x)} ${f1(y + 1)}L${f1(x + w)} ${f1(y - .5)}L${f1(x + w + 1)} ${f1(y + h)}L${f1(x - 1)} ${f1(y + h + .5)}L${f1(x + .5)} ${f1(y - 2)}`, w: 2 }]; }
    if (m.k === 'circle' && rows.length === 1 && a.w < Math.max(150, a.h * 9)) return [{ d: oval({ ...a, y: a.y + a.h * .06, h: a.h * .88 }), w: 2.2 }];
    return rows.map(r => ({ d: under(r.x, r.y + r.h * .97 + 1, r.w), w: 2.2 }));       // 너무 긴 말은 동그라미·네모 대신 밑줄
  }
  const hit = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  // 메모 자리: 낱말 바로 위·아래 줄 사이, 옆, 그 줄 끝 가운데 글씨를 안 가리는 가장 가까운 곳
  function spot(a, w, h, busy, X1, Y1, side) {      // side: 옆자리 먼저 (인쇄된 문제는 줄 사이가 좁고 상자 선이 있다)
    let best = null;
    const xs = [a.x + a.w / 2 - w / 2, a.x, a.x + a.w - w, a.x + a.w + 6], ys = [a.y - h + a.h * .1, a.y + a.h * .92, a.y + a.h / 2 - h / 2];
    const tail = Math.max(...busy.filter(b => b.y < a.y + a.h && b.y + b.h > a.y).map(b => b.x + b.w), a.x + a.w) + 10; xs.push(tail);
    for (const y of ys) for (const x0 of xs) {
      const x = clamp(x0, 0, Math.max(0, X1 - w)), q = { x, y, w, h }; if (y < -h * .7 || y > Y1) continue;
      const over = busy.reduce((s, b) => s + hit({ x, y: y + h * .12, w, h: h * .76 }, b), 0) / (w * h), far = Math.hypot(x + w / 2 - a.x - a.w / 2, (y + h / 2 - a.y - a.h / 2) * 1.6), v = over * (side ? 3400 : 2400) + far + Math.max(0, -y) * 8 + (side && y !== ys[2] ? 90 : 0);      // 카드 위로 넘치는 자리는 되도록 피한다
      if (!best || v < best.v) best = { ...q, v, over };
    }
    return best;
  }
  // 앞의 결론 → 새 결론: 앞 카드에 밑줄을 긋고, 두 카드의 글씨를 비켜 휘는 화살표로 잇는다. 폭이 모자라면 밑줄과 메모만. 돌려주는 값: { strokes, at: [메모 자리 x, y] }
  function bridge(el, src, at, size) {
    const box = el.closest('#board, .ps-sheet'), R = root.Rhythm, rowsIn = n => { const l = R.leaves(n), q = l.length ? R.rowsOf(l) : []; return (q.length ? q : [n.getBoundingClientRect()]).map(at).filter(r => r.w > 0); };
    const a = rowsIn(src), b = rowsIn(el); if (!a.length || !b.length) return null;
    // 비켜 갈 것: 글줄, 그림은 통째로, 교재에 인쇄된 글. 쓸 수 있는 오른쪽 끝은 보이는 칠판(도구줄 빼고)
    const k = kOf(el), bd = box.getBoundingClientRect(), book = box.id === 'board' && root.BookBoard?.on ? root.BookBoard : null;
    const all = [...box.querySelectorAll('.item')].filter(n => n.offsetWidth).flatMap(n => (n.querySelector('svg.bk-graph, svg.fk-fig, img, table, .bk-3d-stage, .svg-stage') ? [at(n.getBoundingClientRect())] : rowsIn(n)));
    for (const [l, t, r, q] of book?.prints() ?? []) all.push(at({ left: bd.left + l * k, top: bd.top + t * k, right: bd.left + r * k, bottom: bd.top + q * k }));
    const E = at({ left: bd.left, top: bd.top, right: Math.min(bd.right, book?.view().right ?? bd.right), bottom: bd.bottom }); let room = E.x + E.w - (bd.width > 600 ? 58 : 8);
    const A = a.at(-1), B = b[0], ay = A.y + A.h / 2, by = B.y + B.h / 2, aX = Math.max(...a.map(r => r.x + r.w)), bX = Math.max(...b.map(r => r.x + r.w)), [w, h] = size;
    const strokes = [{ d: under(A.x, A.y + A.h + 1, A.w), w: 3 }], over = B.x < A.x + A.w && A.x < B.x + B.w, lo = Math.min(ay, by), hi = Math.max(ay, by); let s, e, c1, c2;
    if (over) {      // 위아래로 놓인 두 줄: 오른쪽 빈자리로 돌아간다
      s = [A.x + A.w + 14, ay]; e = [B.x + B.w + 14, by]; const mid = all.filter(r => r.y + r.h > lo - 4 && r.y < hi + 4), tip = Math.max(s[0], e[0]), next = mid.filter(r => r.x > tip + 14);      // 옆 칸에 있는 것은 넘어가지 않는다
      room = Math.min(room, ...next.map(r => r.x - 4)); const wall = Math.max(...mid.filter(r => !next.includes(r)).map(r => r.x + r.w)) + 12, far = Math.min(room - 6, Math.max(wall, Math.max(aX, bX) + 46));
      if (far < Math.max(s[0], e[0]) + 14 || far < wall - 8) return { strokes, at: null };
      const cx = (far - .125 * (s[0] + e[0])) / .75, lean = Math.min(14, Math.abs(by - ay) * .1) * Math.sign(by - ay); c1 = [cx, ay + lean]; c2 = [cx, by - lean];
    } else { const right = B.x > A.x; s = [right ? A.x + A.w + 12 : A.x - 12, ay]; e = [right ? B.x - 12 : B.x + B.w + 12, by]; const m = (s[0] + e[0]) / 2; c1 = [m, ay]; c2 = [m, by]; }
    const P = t => { const u = 1 - t; return [0, 1].map(i => u * u * u * s[i] + 3 * u * u * t * c1[i] + 3 * u * t * t * c2[i] + t * t * t * e[i]); }, q = Array.from({ length: 31 }, (_, i) => P(i / 30)), z = q[30], y = q[27], g = Math.atan2(z[1] - y[1], z[0] - y[0]), D = l => 'M' + l.map(p => `${f1(p[0])} ${f1(p[1])}`).join('L');
    strokes.push({ d: D(q), w: 3.2 }, { d: D([[z[0] - 13 * Math.cos(g - .5), z[1] - 13 * Math.sin(g - .5)], z, [z[0] - 13 * Math.cos(g + .5), z[1] - 13 * Math.sin(g + .5)]]), w: 3.2 });
    let best = null; if (w) for (const t of [.5, .4, .6, .3, .7]) for (const side of [-1, 1]) {      // 메모: 화살표 안쪽 먼저, 글씨를 안 가리는 곳
      const p = P(t), x = side < 0 ? p[0] - 12 - w : p[0] + 10, r = { x, y: p[1] - h / 2, w, h }; if (x < 0 || x + w > room) continue;
      const v = all.reduce((n, k) => n + hit(r, k), 0) / (w * h) * 900 + q.reduce((n, [X, Y]) => n + (X > x - 3 && X < x + w + 3 && Y > r.y && Y < r.y + h ? 30 : 0), 0) + Math.abs(t - .5) * 30 + (side > 0 ? 6 : 0); if (!best || v < best.v) best = { v, x, y: r.y };
    }
    return { strokes, at: best && best.v < 400 ? [best.x, best.y] : null };
  }
  const HUE = { used: '#15803d', wavy: '#c2410c', link: 'var(--chalk, #b45309)' };
  // 카드에 적어 둔 표시를 모두 다시 그린다. 돌려주는 값: 표시마다의 획·메모 (마지막 것들을 움직여 그릴 때 쓴다)
  function paint(el) {
    el.querySelector(':scope > .tm')?.remove(); el._tmw = el.offsetWidth; sized?.observe(el);
    let list = []; try { list = JSON.parse(el.dataset.mk || '[]'); } catch {}
    if (!list.length || !el.offsetWidth) return [];
    const at = frame(el), host = el.parentElement, room = Math.max(el.offsetWidth, (host && getComputedStyle(host).display !== 'contents' ? host.clientWidth : el.offsetWidth) - el.offsetLeft + (host?.offsetLeft ?? 0));
    const text = root.Rhythm.rowsOf(root.Rhythm.leaves(el)).map(at).map(r => ({ ...r, y: r.y + r.h * .14, h: r.h * .72 })), fold = el.querySelector(':scope > .pb-fold'), busy = [...text, ...(fold?.offsetWidth ? [at(fold.getBoundingClientRect())] : []), ...(el.matches('.on-print') ? root.BookBoard.prints().map(([a, b, c, d]) => ({ x: a - el.offsetLeft, y: b - el.offsetTop, w: c - a, h: d - b })) : [])], deep = el.scrollHeight, out = [], t = layer(el), svg = t.firstChild;
    // 글씨 위에 메모가 앉지 않게 낱말이 아니라 줄 조각으로 본다. 긴 줄의 빈칸도 막지만 자리는 줄 사이에서 찾으니 괜찮다
    for (const m of list) {
      const src = m.k === 'link' && el.closest('#board, .ps-sheet')?.querySelector(['id', 'data-id'].map(k => `[${k}=${JSON.stringify('b-' + m.f)}]`)); if (m.k === 'link' && (src === el || !src && !m.t)) { out.push(null); continue; }
      const L = m.p ? root.Rhythm.findPart(el, m.p, m.n || 1) : root.Rhythm.leaves(el), rows = L ? root.Rhythm.rowsOf(L).map(at).filter(r => r.w > 0) : []; if (!rows.length) { out.push(null); continue; }
      const col = ink(m.c) || HUE[m.k] || ink('red'), draw = s => { const p = sv('path', { d: s.d, pathLength: 1, class: s.hl ? 'hl' : null, stroke: s.hl ? ink(m.c) || ink('yellow') : col }); p.style.strokeWidth = `${f1(s.w)}px`; svg.append(p); return p; };
      if (m.k === 'note' || m.k === 'link') {
        const n = m.t ? doc.createElement('span') : null; if (n) { n.className = 'tm-note'; n.style.color = col; n.dataset.ink = col; writeHtml(n, m.t); t.append(n); }
        const go = src ? bridge(el, src, at, n ? [n.offsetWidth, n.offsetHeight] : [0, 0]) : null, strokes = go?.strokes.map(draw);
        if (!n) { out.push(strokes ? { m, strokes } : null); continue; }
        if (go?.at) { n.style.left = `${f1(go.at[0])}px`; n.style.top = `${f1(go.at[1])}px`; busy.push({ x: go.at[0], y: go.at[1], w: n.offsetWidth, h: n.offsetHeight }); out.push({ m, strokes, note: n }); continue; }
        const a = rows.at(-1), find = () => spot(a, n.offsetWidth, n.offsetHeight, busy, room, deep, el.matches('.on-print')); let q = find();
        if (q?.over > .22) { n.classList.add('small'); q = find() ?? q; }
        n.style.left = `${f1(q.x)}px`; n.style.top = `${f1(q.y)}px`; busy.push({ x: q.x, y: q.y + q.h * .1, w: q.w, h: q.h * .8 }); out.push({ m, strokes, note: n }); continue;
      }
      out.push({ m, strokes: shape(m, rows, list.some(o => o !== m && o.p === m.p && /^(under|circle|box|wavy)$/.test(o.k))).map(draw) });
    }
    return out;
  }
  // 화면 폭이 바뀌면 글이 다시 흐르니 표시도 다시 잰다
  const sized = root.ResizeObserver && new ResizeObserver(list => { for (const { target: n } of list) if (n.isConnected && n.dataset.mk && Math.abs(n._tmw - n.offsetWidth) > 1) paint(n); });
  const len = p => { try { return p.getTotalLength(); } catch { return 60; } };
  // 새 표시를 적고, 그 말이 나올 때 하나씩 손으로 긋는다. T: 지금 말의 시계
  async function mark(el, c, { talk: T = null, my } = {}) {
    const add = [].concat(c.do ?? c.marks ?? []).map(norm).filter(Boolean).slice(0, 6).map(m => ({ ...(c.color ? { c: String(c.color) } : {}), ...m })); if (!add.length) return;
    let old = []; try { old = JSON.parse(el.dataset.mk || '[]'); } catch {}
    const eq = (o, m) => o.k === m.k && o.p === m.p && o.t === m.t && o.f === m.f && (o.n || 1) === (m.n || 1), same = m => old.some(o => eq(o, m));
    const list = [...old, ...add.filter(m => !same(m)).map(({ say, ...m }) => m)], again = add.filter(same);
    el.dataset.mk = JSON.stringify(list);
    const all = paint(el), fresh = add.map(m => all[list.findIndex(o => eq(o, m))] ?? null);
    if (fresh.some((q, i) => !q && !again.includes(add[i]))) console.warn('표시할 자리를 못 찾음', c.id, add.filter((_, i) => !fresh[i]).map(m => m.p));
    const nodes = fresh.flatMap(q => (q ? [...(q.strokes ?? []), ...(q.note ? [q.note] : [])] : [])); nodes.forEach(n => n.classList.add('fk-wait'));
    const R = root.Rhythm, bdk = () => BoardPages.stage(el);
    try {
      let from = 0, last = 0; const when = add.map(m => { const a = T && !T.done ? R.markAt(T, m, from) : null; if (a) from = a.j; return last = a?.f ?? last; });      // 말에 없는 것은 앞의 것에 이어서
      for (const i of [...fresh.keys()].filter(i => fresh[i]).sort((a, b) => when[a] - when[b])) {
        const q = fresh[i]; if (when[i] > 0) await R.until(T, when[i] - 260 / T.ms1, my); if (my !== gen) return;
        const { bd, k } = bdk(), z = pace();
        for (const p of q.strokes ?? []) {
          const m = p.getScreenCTM(), o = p.getPointAtLength(0), f = R.toStage({ bd, k }), a = f(m.a * o.x + m.e, m.d * o.y + m.f); R.lookAt({ bd, k, pts: [a] }, el);
          await R.Hand.hop(bd, ...a, .95, my); if (my !== gen) return; p.classList.remove('fk-wait');
          const an = p.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: clamp(170 + len(p) * 2, 200, 1000) * z, easing: 'ease-in-out' }); penAlong(p, an); await an.finished.catch(() => {});
        }
        if (q.note) {
          const r = q.note.getBoundingClientRect(), f = R.toStage({ bd, k }), y = r.top + r.height * .75, a = f(r.left, y); R.lookAt({ bd, k, pts: [a] }, el);
          await R.Hand.hop(bd, ...a, .85, my); if (my !== gen) return; q.note.classList.remove('fk-wait');
          await inkOn(q.note);
        }
      }
    } finally { nodes.forEach(n => n.classList.remove('fk-wait')); }
  }
  function markInstant(el, c) {
    const add = [].concat(c.do ?? c.marks ?? []).map(norm).filter(Boolean).slice(0, 6).map(m => ({ ...(c.color ? { c: String(c.color) } : {}), ...m }));
    if (!add.length) return;
    let old = []; try { old = JSON.parse(el.dataset.mk || '[]'); } catch {}
    const same = m => old.some(o => o.k === m.k && o.p === m.p && o.t === m.t && o.f === m.f && (o.n || 1) === (m.n || 1));
    const list = [...old, ...add.filter(m => !same(m)).map(({ say, ...m }) => m)];
    el.dataset.mk = JSON.stringify(list);
    paint(el);
  }

  // ── 5. 문제를 늘 보이게: 짧으면 위에 붙여 두고, 길면 접을 수 있게
  const board = () => doc.getElementById('board'), inked = () => !!boardInkEngine?.hasInk(String(lesson.id));
  function sync() {
    if (boardInkEngine?.drawing) return;
    if (root.BookBoard?.on) { board().style.scrollPaddingTop = ''; return; }      // 교재에서는 문제가 인쇄된 자리에 있다
    const b = board(), q = [...b.querySelectorAll('.item.prob')].at(-1); let pad = 0;
    for (const n of b.querySelectorAll('.item.prob')) {
      // 펜으로 덧쓴 쪽에서는 붙여 두지 않는다: 펜 글씨는 칠판에 있어서 문제만 따라 움직이면 어긋난다
      const on = n === q && !inked() && n.offsetHeight > 0 && n.offsetHeight <= b.clientHeight * .36; n.classList.toggle('stick', on); n.style.top = on ? `-${getComputedStyle(b).paddingTop}` : ''; if (on) pad = n.offsetHeight + 8;
      n.classList.toggle('can-fold', !inked() && (n.classList.contains('folded') || n.offsetHeight > 110));
    }
    b.style.scrollPaddingTop = pad ? `${pad}px` : '';
  }
  function setFold(el, v) { if (el.classList.contains('folded') === v) return; el.classList.toggle('folded', v); sync(); }
  const show = el => { if (el?.classList?.contains('folded') && !inked()) { setFold(el, false); paint(el); } };       // 선생님이 짚거나 표시할 때는 펴서
  // 새 쪽에 들고 갈 문제: 아직 풀고 있을 때만 (수업 지도가 다 끝났으면 두고 간다)
  function carry() {
    const q = [...doc.querySelectorAll('#main > .item.prob, #side > .item.prob')].at(-1), rm = doc.getElementById('roadmap');
    if (!q || rm.querySelector('.rm-step') && !rm.querySelector('.rm-step.active')) return null;
    const n = q.cloneNode(true); n.classList.add('carried'); n.classList.remove('stick', 'fk-wait'); n.style.order = 0; n.querySelectorAll('.fk-wait').forEach(x => x.classList.remove('fk-wait')); return n;
  }
  function settle(n) { if (!n) return; if (n.offsetHeight > board().clientHeight * .45) n.classList.add('folded'); paint(n); sync(); }
  doc.addEventListener('click', e => { const b = e.target.closest?.('.pb-fold'); if (b) { const el = b.closest('.item'); setFold(el, !el.classList.contains('folded')); paint(el); } });

  // 카드 크기를 다시 맞출 때마다 표시도 그 자리로 (표시가 카드 폭 계산에 끼어들지 않게 잠깐 뗀다)
  const fit = root.BoardKit.fitBoard;
  root.BoardKit.fitBoard = el => { if (el?.dataset?.mk) el.querySelector(':scope > .tm')?.remove(); fit(el); if (el?.dataset?.mk) paint(el); };

  // 저장한 칠판을 다시 열었을 때
  function repaint() { for (const el of doc.querySelectorAll('#board .item[data-mk]')) paint(el); sync(); }
  // 사진에서 잘라 올 조각들: AI가 고른 줄을 단마다 하나로. 사이에 그림이 끼면 나눈다 (그 그림은 figure로 따로 놓는다)
  function sheetKeys(c, figs) {
    const f = figs?.[c.photo], want = new Set(Object.keys(c.lines ?? {}).map(Number)), out = []; if (!f?.lines) return [];
    const mids = Object.values(figs).filter(g => g.dots && g.i === f.i && g.j === f.j).map(g => g.y + g.h / 2); let last = null;
    for (const l of f.lines) if (want.has(l[0])) { if (!last || last[5] !== l[5] || mids.some(y => y > last[4] && y < l[2])) out.push([l[0], l[0]]); else out.at(-1)[1] = l[0]; last = l; }
    return out.map(([a, b]) => `${c.photo}:${a}-${b}`);
  }
  // 새 문제를 놓기 전에: 따라온 옛 문제는 치운다. 같은 문제가 이미 있으면 그것을 그대로 쓴다(true)
  function replace(el) {
    const key = n => String(n.dataset.text ?? '').replace(/\s/g, '');
    for (const o of board().querySelectorAll('.item.prob')) { if (key(o) === key(el)) { o.id = el.id; return true; } if (o.classList.contains('carried')) o.remove(); }
    return false;
  }
  // 위에 붙어 있는 문제에 학생이 펜으로 썼다: 붙임을 풀면 문제는 제자리(맨 위)로 가니, 방금 쓴 획도 같이 옮기고 그리로 데려간다
  function inkMoved() {
    if (boardInkEngine?.drawing) return;        // 긋는 도중에 칠판이 움직이면 획이 비뚤어진다
    const el = board().querySelector('.item.prob.stick'), st = el && boardInkEngine?.pages.get(String(lesson.id))?.strokes.at(-1); if (!st) return;
    const at = el.offsetTop, h = el.offsetHeight, H = boardInkCssSize()[1]; el.classList.remove('stick'); const dy = (at - el.offsetTop) / H;
    if (dy * H > 2 && st.points.every(p => p.y * H > at - 6 && p.y * H < at + h + 6)) { for (const p of st.points) p.y -= dy; const n = st.snapped; if (n) for (const k of ['cy', 'y1', 'y2']) if (n[k] != null) n[k] -= dy; boardInkEngine.redraw(); board().scrollTo({ top: Math.max(0, el.offsetTop - 12), behavior: 'smooth' }); }
    sync();
  }

  return { ...pure, render, mark, markInstant, paint, sync, show, carry, settle, repaint, sheetKeys, replace, inkMoved };
});
