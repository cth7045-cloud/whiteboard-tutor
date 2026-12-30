// 교재 위 수업: 칠판(#boardFit)을 통째로 교재 쪽 위에 얹는다. 로봇·판서·그림·그래프·3D·표시·다시 듣기가 칠판과 같은 코드로 돌아간다.
// - 종이 한 장의 폭을 늘 L칸으로 보고 화면 크기에 맞춰 통째로 줄이고 키운다 (BigBoard.scale()이 이 배율을 준다). 그래서 어느 기기에서나 같은 자리에 적힌다.
// - 카드는 인쇄가 없는 빈 곳을 찾아 문제 가까이부터 적고, 자리가 없으면 쪽 아래에 종이를 이어 붙여 적는다.
// - 문제(problem)와 인쇄된 그림(figure photo)은 새로 그리지 않고 인쇄된 바로 그 자리에 투명하게 겹친다 → 밑줄·동그라미·짚기가 인쇄 위에 놓인다.
// - 판서는 쪽마다 한 장(lesson.sheets['pdf:3']). 지금 쓰는 장만 #board에 있고 나머지는 그 쪽에 그림처럼 붙어 있다. lesson.sheets['']은 비켜 둔 칠판.
// - 질문 하나에 여러 쪽을 함께 볼 수 있다(pick). 설명이 다른 쪽으로 넘어가면 칠판도 그 쪽으로 옮겨 간다(ready → turn). 쪽 번호와 질문 읽기는 pagekit.js
// index.html의 전역($, lesson, gen, wbCtrl, run …)은 부를 때만 쓴다. 이 파일이 index.html 스크립트보다 먼저 읽힌다.
(function (root, make) {
  const api = make(root);
  if (typeof module === 'object' && module.exports) module.exports = api; else root.BookBoard = api;
})(typeof window === 'object' ? window : globalThis, function (root) {
  'use strict';
  const L = 1100, CELL = 10, GAP = 10, EXT = 1e6, TWO = 780;     // TWO: 이보다 넓은 자리는 칠판처럼 본판·옆판 두 줄로

  // ── 1. 빈 곳 찾기 (순수 계산). ink: 칸(CELL×CELL)마다 무언가 있으면 1, C칸 × R칸. T: 문제가 인쇄된 자리 { x, y, w, h }. min: { 적어도 이만한 폭 w, 높이 h, far: 이보다 멀거나 남의 칸이면 싫다 }
  // 가장 큰 빈 네모들을 다 훑어, 넉넉하고 문제에 가까운 것을 고른다. 다른 문제의 풀이 칸으로 보이는 곳은 피한다 → [x, y, w, h] 또는 null
  function findSpot(ink, C, R, T, min) {
    const up = new Int32Array(C + 1), rowInk = (y, a, b) => { for (let x = a; x < b; x++) if (ink[y * C + x]) return true; return false; };
    let best = null;
    const judge = (cx, cy, cw, ch) => {
      let x = cx * CELL + 4, y = cy * CELL + 4, w = cw * CELL - 8, h = ch * CELL - 8, pen = 0;
      if (T) {
        const beside = x >= T.x + T.w - 20 || x + w <= T.x + 20;
        if (beside && y < T.y - 4 && y + h > T.y) { h -= T.y - 4 - y; y = T.y - 4; }            // 문제 옆의 긴 여백은 문제 높이부터 쓴다
        if (!beside && x < T.x && x + w - T.x >= 400) { w -= T.x - x; x = T.x; }                   // 문제와 왼쪽 끝을 맞춘다
        if (w < min.w || h < min.h) return;
        const gy = Math.max(0, y - T.y - T.h, T.y - y - h), gx = Math.max(0, x - T.x - T.w, T.x - x - w);
        pen = gy * .9 + gx * .65;
        if (y + h <= T.y + 10) pen += 500;                                                      // 문제 위
        if (beside && y > T.y + 80) pen += 320;                                                 // 옆 단에서 한참 내려간 곳: 다른 문제 밑
        if (y > T.y + T.h + 24) { let n = 0; const a = Math.max(0, Math.floor(T.x / CELL)), b = Math.min(C, Math.ceil((T.x + T.w) / CELL)); for (let r = Math.ceil((T.y + T.h) / CELL) + 2; r < cy - 1; r++) if (rowInk(r, a, b)) n++; if (n > 2) pen += beside ? 380 : 300; }      // 사이에 다른 글·구분선이 있다 (다른 단원 옆 여백도 피한다)
      } else { if (w < min.w || h < min.h) return; pen = x * .3 + y * .05; }                          // 어느 문제인지 모르면 왼쪽 위부터
      const s = Math.sqrt(Math.min(w, 560) * Math.min(h, 640)) + h * .001 - pen;
      if (pen < (min.far ?? 1e9) && s > 40 && (!best || s > best.s)) best = { s, x, y, w, h };
    };
    for (let y = 0; y < R; y++) {
      const st = [];
      for (let x = 0; x <= C; x++) {
        const h = x < C ? (up[x] = ink[y * C + x] ? 0 : up[x] + 1) : 0; let from = x;
        while (st.length && st.at(-1)[1] >= h) { const [a, t] = st.pop(); if (t > h || x === C) judge(a, y - t + 1, x - a, t); from = a; }
        if (h) st.push([from, h]);
      }
    }
    return best && [best.x, best.y, best.w, best.h].map(Math.round);
  }
  // 한 자리(R) 안에서 본판·옆판의 왼쪽 끝과 폭
  const lane = (R, side) => (R[2] < TWO ? [R[0], R[2]] : side ? [R[0] + R[2] * .58 + 24, R[2] * .42 - 24] : [R[0], R[2] * .58]);
  const pure = { findSpot, lane, L, CELL };
  if (!root.document) return pure;

  // ════ 여기부터 화면 ════
  const doc = root.document, el1 = s => doc.querySelector(s), px = v => parseFloat(v) || 0;
  let key = '', slot = null, H = 0, map = null;
  let focus = null, cut = -1;      // focus: 학생이 감싼 곳 [위, 왼쪽, 아래, 오른쪽] (0~1000), cut: 이 순서까지는 앞 이야기라 새 자리에서 시작한다
  let since = null;                // 앞 답을 다시 듣는 중: 이 순서 뒤에 쓴 카드를 먼저 찾는다
  let home = '', seen = new Set(), came = new Set(), split = false; // home: 새로 쓰는 것이 놓일 쪽 (다른 쪽을 짚고 와도 여기로 돌아온다), seen: 이번 질문에서 쓰거나 짚은 쪽들, came: 그 가운데 이미 들른 쪽 (처음 가는 쪽에서는 새 자리에서 시작한다), split: 돌아가면 새 자리에서 시작한다
  let rp = null;                   // 다시 듣는 중: { m: 그 질문 직전의 모습, key: 듣기 시작한 쪽, now: 처음부터 다시 쓰는 동안의 쪽마다의 판서 (원래 것은 lesson.sheets에 그대로) }
  const sheets = () => rp?.now ?? (lesson.sheets ??= {});
  const pageOf = k => (/^pdf:/.test(k) ? +k.slice(4) : /^img:/.test(k) ? +k.slice(4) + 1 : k ? 1 : 0);
  const slotOf = k => { const p = pageOf(k); return p && wbCtrl?.hasSource() && wbCtrl._pageKeyFor(p) === k ? wbCtrl._pageSlots[p - 1] ?? null : null; };
  const fit = () => el1('#boardFit'), ord = e => px(e.style.order), last = () => Math.max(-1, ...items().map(ord));
  const items = (r = el1('#board')) => [...r.querySelectorAll('.item')].sort((a, b) => ord(a) - ord(b));
  const boxOf = e => ({ x: px(e.style.left), y: px(e.style.top), w: e.offsetWidth, h: e.offsetHeight });
  const spotOf = e => e?.dataset.r?.split(',').map(Number);
  const vpRect = () => el1('#wbViewport').getBoundingClientRect();

  // ── 2. 얹고 내리기
  const ro = new ResizeObserver(() => size()), io = new ResizeObserver(() => { if (key) settle(); });
  function dock() {
    const s = slotOf(key); if (!s) return false;
    slot = s; map = null; const f = fit(); f.style.cssText = ''; f.classList.add('on-book'); s.append(f);
    el1('#wbPane').prepend(el1('#roadmap')); el1('#board').hidden = false; ro.observe(s); grow(); return true;
  }
  function lift() {
    const f = fit(); if (!f?.classList.contains('on-book')) return;
    bare(slot); slot = null; f.classList.remove('on-book'); f.style.cssText = '';
    el1('#boardStage').prepend(f); el1('#board').prepend(el1('#roadmap')); el1('#board').hidden = paneMode !== 'board';
  }
  const bare = s => { if (s) { s.style.marginBottom = ''; s.classList.remove('has-sheet'); } };
  // 판서가 쪽 아래로 넘어간 만큼 종이를 이어 붙인다
  function lay(f, s) {
    const h = L * s.clientHeight / (s.clientWidth || 1), k = s.clientWidth / L, low = items(f).reduce((m, e) => Math.max(m, px(e.style.top) + e.offsetHeight), 0), ext = low > h - 6 ? Math.round(low - h + 140) : 0;
    f.style.width = `${L}px`; f.style.transform = `scale(${k.toFixed(5)})`; f.style.height = `${h + ext}px`; f.style.setProperty('--page', `${h}px`); f.style.setProperty('--ext', `${ext}px`);
    s.classList.add('has-sheet'); s.style.marginBottom = ext ? `${Math.ceil(ext * k)}px` : ''; return h;
  }
  function grow() { if (key && slot) H = lay(fit(), slot); }
  const stills = () => doc.querySelectorAll('.bk-still');
  function size() { grow(); for (const n of stills()) if (n.parentElement) lay(n, n.parentElement); }
  // 지금 쓰지 않는 쪽들의 판서를 그 쪽에 붙여 둔다
  function paint() {
    for (const n of stills()) { if (n.parentElement !== slot) bare(n.parentElement); n.remove(); }
    for (const [k, p] of Object.entries(lesson ? sheets() : {})) {
      const s = k && k !== key ? slotOf(k) : null; if (!s) continue;
      const v = BoardPages.newSheet(); BoardPages.fill(v, p); v.ink.remove(); v.map.remove(); v.fit.classList.add('on-book', 'bk-still'); v.fit.inert = true;
      s.append(v.fit); lay(v.fit, s); ro.observe(s);
    }
  }
  const filled = s => !!(s && (s.main || s.side || s.ann));
  // 쓰는 자리를 옮긴다. k: 'pdf:3' 같은 교재 쪽, ''이면 원래 칠판. 쓰던 것은 그 자리에 간직한다
  function open(k) {
    if (k === key && (!k || slot)) return;
    const S = sheets(), was = snapshot(); since = null; BoardPages.go(BoardPages.NOW, { quick: true });
    if (!key || filled(was)) S[key] = { ...was, main: BoardPages.pack(was.main), side: BoardPages.pack(was.side), ann: was.ann.replace(/ ?\bfk-wait\b/g, '') }; else delete S[key];
    lift(); key = k; if (k && !dock()) key = k = '';
    const s = S[k]; delete S[k]; home = k; seen = new Set([k]); came = new Set([k]);
    lastTex = []; setBoard(s); healBoardTex(); root.BoardKit?.heal?.(el1('#board')); if (!k) refitBoard(0); paint();
  }
  // setBoard가 칠판을 갈아 끼운 뒤 (다시 듣기도 이 길로 온다)
  function after(s) { if (!key) return; cut = s?.cut ?? -1; focus = s?.focus ?? null; map = null; for (const e of items()) io.observe(e); grow(); }
  const tag = () => (key && slot ? { book: key, cut, focus, n: last() } : {});      // snapshot()에 같이 적힌다
  // 다른 수업을 펼치기 직전: 교재에서 내려온다. 펼친 수업은 늘 '칠판은 l.board에, 교재 판서는 쪽마다 l.sheets에'로 풀어 놓는다
  function leave(l) {
    for (const n of stills()) { bare(n.parentElement); n.remove(); }
    lift(); key = home = ''; since = rp = null; const k = l?.board?.book; if (!k) return;
    (l.sheets ??= {})[k] = l.board; l.board = l.sheets[''] ?? null; delete l.sheets[''];
  }
  const close = () => { if (key) open(''); };
  // 다른 교재로 갈아 끼운다: 앞 교재의 판서는 새 교재의 쪽에 맞지 않는다
  function forget() {
    const l = lesson; if (!l) return; if (key) { if (busy) stop(); close(); }
    l.sheets = {}; delete l.shot; delete l.shots; l.bookFrom = l.history.length; for (const m of Object.values(l.marks ?? {})) if (m?.book) { Object.assign(m, { main: '', side: '', ann: '', cut: -1, focus: null }); delete m.also; } paint();
  }
  // 이 쪽에 선생님이 쓴 것 지우기 (메뉴의 'AI 필기 지우기')
  function wipe() { const k = wbCtrl._pageKeyFor(here()); if (k === key) { if (busy) stop(); setBoard(null); } else if (lesson.sheets) delete lesson.sheets[k]; paint(); save(); }

  // ── 3. 그 쪽의 인쇄·학생 필기가 있는 칸
  function inkMap() {
    if (map) return map;
    const C = L / CELL, R = Math.max(1, Math.round(H / CELL)), q = 4, off = doc.createElement('canvas'), a = new Uint8Array(C * R).fill(1); off.width = C * q; off.height = R * q;
    const src = slot.querySelector('img.wb-media-node, .wb-slot-canvas'), ctx = off.getContext('2d', { willReadFrequently: true }), got = { C, R, a };
    if (!(src?.naturalWidth || src?.width)) return got;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, off.width, off.height); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(src, 0, 0, off.width, off.height);
    if (wbCtrl.inkEngine?.hasInk(key)) wbCtrl.inkEngine.renderPageOnto(key, ctx, off.width, off.height);
    const d = ctx.getImageData(0, 0, off.width, off.height).data, tone = new Map(); let bg = 0, most = 0;
    for (let i = 0; i < d.length; i += 28) { const c = (d[i] >> 3) << 10 | (d[i + 1] >> 3) << 5 | d[i + 2] >> 3, n = (tone.get(c) ?? 0) + 1; tone.set(c, n); if (n > most) { most = n; bg = c; } }
    const b = [(bg >> 10) * 8 + 4, (bg >> 5 & 31) * 8 + 4, (bg & 31) * 8 + 4], raw = new Uint8Array(C * R);
    for (let y = 0; y < off.height; y++) for (let x = 0; x < off.width; x++) { const i = (y * off.width + x) * 4; if (Math.abs(d[i] - b[0]) + Math.abs(d[i + 1] - b[1]) + Math.abs(d[i + 2] - b[2]) > 48) raw[(y / q | 0) * C + (x / q | 0)] = 1; }
    for (let y = 0; y < R; y++) for (let x = 0; x < C; x++) a[y * C + x] = +(x < 2 || x > C - 3 || y < 2 || y > R - 3 || raw[y * C + x] || raw[y * C + x - 1] || raw[y * C + x + 1] || raw[(y - 1) * C + x] || raw[(y + 1) * C + x]);
    return map = got;
  }
  const toLogical = () => { const r = slot.getBoundingClientRect(), k = r.width / L; return (x, y) => [(x - r.left) / k, (y - r.top) / k]; };
  function spot(min, me) {
    const { C, R, a } = inkMap(), ink = a.slice(), hide = (x, y, w, h) => { for (let r = Math.max(0, Math.floor(y / CELL)); r < Math.min(R, Math.ceil((y + h) / CELL)); r++) for (let c = Math.max(0, Math.floor(x / CELL)); c < Math.min(C, Math.ceil((x + w) / CELL)); c++) ink[r * C + c] = 1; };
    for (const e of items()) { if (e === me || !e.offsetWidth) continue; const b = boxOf(e), r = spotOf(e); hide(b.x - 8, b.y - 8, b.w + 16, b.h + 16); if (r && r[3] < EXT && ord(e) > cut) hide(...r); }      // 쓰고 있는 자리의 남은 칸도 비워 둔다
    const f = toLogical();                                                                                                                  // 예전 방식으로 여백에 쓴 것
    for (const n of slot.querySelectorAll('#wbMarginLayer > *')) { const q = n.getBoundingClientRect(); if (q.width && q.width < slot.clientWidth * .9) { const [x, y] = f(q.left, q.top), [x1, y1] = f(q.right, q.bottom); hide(x - 6, y - 6, x1 - x + 12, y1 - y + 12); } }
    const bar = el1('#inkBar');                                                                                                             // 오른쪽 위 쪽 번호·펜 도구줄 밑에는 놓지 않는다
    if (bar && !bar.hidden) { const q = bar.getBoundingClientRect(); if (q.width && q.height) { const [x, y] = f(q.left - 8, q.top - 8), [x1, y1] = f(q.right + 8, q.bottom + 8); if (x1 > 0 && x < L && y1 > 0 && y < H) hide(x, y, x1 - x, y1 - y); } }
    return findSpot(ink, C, R, target(), min);
  }
  // 지금 푸는 문제가 인쇄된 자리: 띄운 문제 → 학생이 감싼 곳
  function target() {
    const q = items().findLast(e => e.matches('.prob.on-print') && ord(e) > cut);
    return q ? boxOf(q) : focus ? { x: focus[1] * L / 1000, y: focus[0] * H / 1000, w: (focus[3] - focus[1]) * L / 1000, h: (focus[2] - focus[0]) * H / 1000 } : null;
  }

  // ── 4. 카드 놓기 (index.html placeItem이 부른다)
  // 사진에서 온 카드에 인쇄된 자리를 적어 둔다. 다른 쪽 사진이면 적지 않는다 (보통 카드로 놓인다)
  function pin(e, photos) { if (key) [...e.querySelectorAll('svg.pb-photo, svg.fk-photo')].forEach((s, i) => { const p = photos[i]; if (p?.at && p.book === key) s.dataset.at = p.at.map(v => +v.toFixed(5)).join(); }); }
  function onPrint(e, svgs) {
    const B = svgs.map(s => { const [x, y, w, h] = s.dataset.at.split(',').map(Number); return [x * L, y * H, w * L, h * H]; }), x = Math.min(...B.map(b => b[0])), y = Math.min(...B.map(b => b[1]));
    e.classList.add('on-print'); Object.assign(e.style, { left: `${x}px`, top: `${y}px`, width: `${Math.max(...B.map(b => b[0] + b[2])) - x}px`, height: `${Math.max(...B.map(b => b[1] + b[3])) - y}px` });
    svgs.forEach((s, i) => Object.assign(s.style, { left: `${B[i][0] - x}px`, top: `${B[i][1] - y}px`, width: `${B[i][2]}px`, height: `${B[i][3]}px` }));
  }
  const isPic = e => !!e.querySelector('.bk-graph, .fk-fig, .bk-3d-wrap, .svg-stage, img');
  const picW = e => { const v = e.querySelector('.bk-graph')?.getAttribute('viewBox')?.split(' ').map(Number); return v?.[3] ? Math.min(460, Math.round(380 * v[2] / v[3])) : 460; };   // 정사각에 가까운 그래프가 쪽을 너무 길게 차지하지 않게
  // 자리 R의 맨 아래에 이어 놓는다. 다 들어가면 true
  // 폰처럼 좁거나 쪽을 키워 보는 화면에서는 옆판을 쓰지 않는다 (한 줄로 차분히)
  const wide = () => vpRect().width > 640 && vpRect().width * L / (slot.clientWidth || 1) > 800;
  function put(e, R, side, c) {
    side &&= wide(); c ??= side && R[2] >= TWO ? 's' : 'm';
    const [x, w] = lane(R, side), y = items().filter(n => n !== e && n.dataset.r === R.join() && n.dataset.c === c).reduce((m, n) => Math.max(m, px(n.style.top) + n.offsetHeight + GAP), R[1]);
    e.dataset.r = R.join(); e.dataset.c = c; Object.assign(e.style, { left: `${Math.round(x)}px`, top: `${Math.round(y)}px`, width: isPic(e) ? `${Math.round(Math.min(w, picW(e)))}px` : '', maxWidth: `${Math.round(w)}px` }); e.classList.toggle('slim', w < 380);
    root.BoardKit?.fitBoard(e); return y + e.offsetHeight <= R[1] + R[3] + 4;
  }
  function flow(e, side) {
    const all = items().filter(n => n !== e), from = Math.max(cut, ...all.filter(n => n.matches('.prob.on-print')).map(ord)), mine = all.filter(n => n.dataset.r && ord(n) > from), pic = isPic(e);
    const low = mine.find(n => spotOf(n)[3] >= EXT); if (low) return put(e, spotOf(low), side);             // 이어 붙인 종이로 내려왔으면 거기서 계속
    const now = () => { const n = mine.findLast(q => q.dataset.c !== 'p'); return !!n && put(e, spotOf(n), side); };
    const fresh = far => {
      delete e.dataset.r;
      const widths = pic ? [picW(e) + 20, 380] : [420, 340, 260];
      for (const w of widths) { e.style.width = e.style.maxWidth = `${w}px`; e.classList.toggle('slim', w < 380); root.BoardKit?.fitBoard(e); const r = spot({ w, h: Math.max(pic ? 0 : 150, e.offsetHeight + 8), far }, e); if (r) return pic ? put(e, [r[0], r[1], Math.min(r[2], w + 40), r[3]], false, 'p') : put(e, r, side); }
      return false;
    };
    if (pic ? fresh(260) || now() : now() || fresh()) return;      // 그림은 문제 가까운 넉넉한 여백에 놓고, 없으면 쓰던 자리나 이어 붙인 종이에 크게
    put(e, [30, Math.round(Math.max(H, ...all.map(n => px(n.style.top) + n.offsetHeight)) + 26), L - 60, EXT], side);
  }
  function scrollToEl(e) {
    const vp = el1('#wbViewport'); if (!vp || !e?.isConnected) return;
    const v = vp.getBoundingClientRect(), r = e.getBoundingClientRect(); if (!r.height && !r.width) return;
    const topPad = 56, botPad = 104;
    let dy = 0, dx = 0;
    if (r.bottom > v.bottom - botPad) dy = r.bottom - (v.bottom - botPad);
    else if (r.top < v.top + topPad) dy = r.top - (v.top + topPad);
    if (r.left < v.left + 20) dx = r.left - (v.left + 24);
    else if (r.right > v.right - 20 && r.width < v.width - 40) dx = r.right - (v.right - 24);
    if (Math.abs(dy) > 4 || Math.abs(dx) > 4) vp.scrollBy({ top: dy, left: dx, behavior: 'smooth' });
  }
  function place(e, c, still = false) {
    const same = e.id && items().find(n => n.id === e.id); if (same) same.id = `${e.id}~${ord(same)}`;          // 같은 이름을 또 쓰면 새 것이 이긴다
    const side = c.col === 'side'; e.style.order = last() + 1; el1(side ? '#side' : '#main').append(e);
    const svgs = [...e.querySelectorAll('svg[data-at]')]; svgs.length ? onPrint(e, svgs) : flow(e, side);
    io.observe(e); grow(); if (!still) scrollToEl(e);
  }
  // 슬라이더·설명이 붙어 카드가 길어지면 아래 것들을 그만큼 내린다
  function settle() {
    const lanes = new Map(); for (const e of items()) if (e.dataset.r) { const k = e.dataset.r + e.dataset.c; lanes.set(k, [...(lanes.get(k) ?? []), e]); }
    for (const list of lanes.values()) { let y = -1; for (const e of list) { let t = px(e.style.top); if (t < y) e.style.top = `${t = y}px`; y = t + e.offsetHeight + GAP; } }
    grow();
  }
  // 이름으로 카드 찾기. 앞 답을 다시 듣는 중이면 그 답이 쓴 것을 먼저. 이 쪽에 없으면 다른 쪽에 붙어 있는 것 (그 쪽으로 옮겨 간 뒤에 짚는다: ready)
  const named = (all, id) => all.find(e => e.id === `b-${id}`) ?? all.find(e => e.dataset.id === `b-${id}`) ?? null;
  function find(id) {
    const n = `b-${id}`, all = items(), now = named(all, id) ?? afar(id)?.e ?? null;
    return since == null ? now : all.find(e => ord(e) > since && (e.id === n || e.id.startsWith(`${n}~`))) ?? now;
  }
  // 이번 질문에서 쓴 쪽부터, 없으면 앞 질문들에서 본 쪽을 가까운 것부터. 다시 듣는 중에는 그 답이 쓴 쪽만
  function afar(id) {
    const near = [...seen], ks = rp ? near : [...near, ...Object.values(lesson?.askAt ?? {}).reverse().flatMap(a => (a?.pages ?? [a?.page]).filter(Boolean).map(p => wbCtrl._pageKeyFor(p)))];
    for (const k of new Set(ks)) { const n = k !== key && slotOf(k)?.querySelector(':scope > .bk-still'), e = n ? named(items(n), id) : null; if (e) return { k, e }; }
    return null;
  }

  // ── 4-1. 수업 도중 다른 쪽으로 (BoardPages.ready가 그리기·짚기 직전에 부른다)
  const REF = /^(point|highlight|circle|strike|svg_add|graph_add|graph3d_add|view3d|mark)$/, QUIET = /^(roadmap|result|remember|clear)$/;
  const refers = c => REF.test(c.cmd) || !!root.StageKit?.UPDATES.has(c.cmd);
  // 이 명령이 그려질 쪽: 인쇄된 문제·그림이면 그 쪽, 이미 쓴 것을 가리키면 그것이 있는 쪽, 새로 쓰는 것이면 쓰던 쪽
  function goal(c) {
    if (QUIET.test(c.cmd)) return [key];
    const f = /^(problem|figure)$/.test(c.cmd) && lesson.figs?.[String(c.photo ?? '').split(':')[0]];
    if (f?.book && f.i >= (lesson.bookFrom ?? 0)) { const ys = (f.lines ?? []).filter(o => c.lines?.[o[0]]).map(o => o[2]); return [f.book, (ys.length ? Math.min(...ys) : f.y ?? 0) / (f.s?.[1] || 1)]; }
    if (!refers(c)) return [home || key];
    if (named(items(), c.id)) return [key];
    const far = afar(c.id); return far ? [far.k, far.e] : [key];
  }
  // 알맞은 쪽을 먼저 펼친다. false면 이번 명령은 그리지 않는다. quick: 다시 듣기에서 건너뛰는 중
  async function ready(c, quick = false) {
    const [k, at] = goal(c);
    if (k && k !== key && slotOf(k) && !(await turn(k, at, quick)) && (refers(c) || !slot)) return false;
    if (key === k && /^(problem|figure|mark)$/.test(c.cmd)) home = key;      // 선생님이 짚어 가며 쓰는 쪽을 따라 새 줄도 그 쪽에
    return true;
  }
  // at: 보여 줄 곳. 그 쪽에 붙어 있는 카드, 또는 쪽 높이의 비율
  async function turn(k, at, quick = false) {
    const l = lesson, my = gen, p = pageOf(k), s = slotOf(k), vp = el1('#wbViewport'); if (!s) return false;
    root.Rhythm?.Hand?.drop?.();
    for (let i = 0; i < 40 && wbCtrl.inkEngine?.drawing; i++) await sleep(100);      // 학생이 한 획 긋는 중이면 떼고 나서
    const v = vpRect(), r = s.getBoundingClientRect(), last0 = items([...stills()].find(n => n.parentElement === s) ?? doc.createElement('i')).at(-1);
    const y = at?.getBoundingClientRect ? at.getBoundingClientRect().top : typeof at === 'number' ? r.top + r.height * at : last0 ? last0.getBoundingClientRect().bottom : r.top;
    if (y < v.top + 40 || y > v.bottom - v.height * .35) {
      const to = Math.max(0, vp.scrollTop + y - v.top - v.height * .25), far = quick || Math.abs(to - vp.scrollTop) > v.height * 2.5 || matchMedia('(prefers-reduced-motion: reduce)').matches;
      vp.scrollTo({ top: to, behavior: far ? 'auto' : 'smooth' });
      for (let i = 0; !far && i < 12 && Math.abs(vp.scrollTop - to) > 4; i++) await sleep(70);
    }
    if (!(await drawn(p)) || my !== gen || lesson !== l || !slotOf(k)) return false;
    // 되돌리기('다시 설명'·'수정')를 하면 이 쪽도 이번 질문 전 모습으로 돌아가게 적어 둔다
    const m = l.marks?.[Math.max(-1, ...Object.keys(l.marks ?? {}).map(Number))];
    if (!rp && m?.book && m.book !== k) (m.also ??= {})[k] ??= sheets()[k] ?? { main: '', side: '', ann: '', n: -1 };
    const h = home, been = seen, went = came, first = !went.has(k), map0 = el1('#roadmap'), rm = [map0.innerHTML, map0.hidden];
    open(k); if (key !== k) return false;
    map0.innerHTML = rm[0]; map0.hidden = rm[1];                      // 수업 순서 막대는 쪽이 바뀌어도 그대로
    home = h; seen = been.add(k); came = went.add(k); if (first) { cut = last(); focus = null; } else if (split && k === h) cut = last();
    if (k === h) split = false;
    if (rp && !rp.now) since = (k === rp.m.book ? rp.m.n : rp.m.also?.[k]?.n) ?? null;
    if (p !== wbCtrl._activePageNum) wbCtrl._dockActiveLayer(p);
    return true;
  }
  // 예전 답을 다시 듣는 중: 그 카드가 있는 쪽을 펼치고 준다
  async function revisit(id) { const far = named(items(), id) ? null : afar(id); if (far) await turn(far.k, far.e); return find(id); }
  // 다시 듣기의 시작과 끝. m: 그 질문 직전의 모습(lesson.marks), back: 도중에 그만둬서 원래 판서로 돌아간다
  function replay(m, back = null) {
    if (m) { rp = { m, key, now: null }; seen = new Set([m.book, ...Object.keys(m.also ?? {})]); since = m.n ?? null; return; }
    const r = rp; rp = null; since = null; if (!r?.now) return void (r && paint());
    if (back) swap(r.key); else lesson.sheets = r.now;
    paint();
  }
  // 처음부터 다시 쓴다: 그 질문을 하던 쪽으로 돌아가고, 그 답이 쓴 다른 쪽들도 그 전 모습으로. 그 쪽의 글은 부른 곳이 setBoard로 넣는다
  async function restart() {
    if (!rp) return true;
    const my = gen, m = rp.m, S = { ...lesson.sheets };
    for (const [k, s] of Object.entries(m.also ?? {})) if (filled(s)) S[k] = s; else delete S[k];
    if (rp.key !== m.book) delete S[m.book];
    rp.now = S; since = null; swap(m.book); home = m.book; seen = new Set([m.book, ...Object.keys(m.also ?? {})]); came = new Set([m.book]); paint();
    return (await drawn(pageOf(m.book))) && my === gen;
  }
  // 받아 둔 답을 처음부터 다시 그리려고(index.html redraw): 펼쳐 둔 쪽과 그 답이 쓴 다른 쪽들을 그 질문 직전의 모습으로
  function undo(m) {
    for (const [k, s] of Object.entries(m.also ?? {})) if (k !== key) { if (filled(s)) sheets()[k] = s; else delete sheets()[k]; }
    setBoard(m); home = key; seen = new Set([key]); came = new Set([key]); paint();
  }
  function swap(k) { if (k === key && slot) return; lift(); key = k; if (k && !dock()) key = ''; }

  // ── 5. 다른 파일이 묻는 것
  // 화면에 보이는 종이 (화면 좌표)
  function view() {
    const v = vpRect(), b = el1('#board').getBoundingClientRect(), left = Math.max(v.left, b.left), top = Math.max(v.top, b.top), right = Math.max(left + 1, Math.min(v.right, b.right)), bottom = Math.max(top + 1, Math.min(v.bottom, b.bottom));
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  }
  // 이 쪽에 인쇄된 글줄·그림들 [x0, y0, x1, y1] (종이 좌표): 로봇과 메모가 인쇄를 덜 가리게
  function prints() {
    const G = key ? Object.values(lesson?.figs ?? {}).filter(g => g.book === key && g.s) : [], i = G.at(-1)?.i;
    return G.filter(g => g.i === i).flatMap(g => { const sx = L / g.s[0], sy = H / g.s[1]; return g.lines ? g.lines.map(o => [o[1] * sx, o[2] * sy, o[3] * sx, o[4] * sy]) : [[g.x * sx, g.y * sy, (g.x + g.w) * sx, (g.y + g.h) * sy]]; });
  }
  // 그 쪽에 쓴 카드들 (0~1000): 빨간펜 첨삭이 그 위에 겹쳐 쓰지 않게 (workbook.js)
  function boxes(page) {
    const s = wbCtrl._pageSlots[page - 1], h = s && L * s.clientHeight / (s.clientWidth || 1), f = s?.querySelector(':scope > .on-book');
    return f ? items(f).filter(e => !e.matches('.on-print')).map(boxOf).map(b => ({ x: b.x / L * 1000, y: b.y / h * 1000, w: b.w / L * 1000, h: b.h / h * 1000 })) : [];
  }
  // 되돌리기: i번째 질문부터 쓴 것을 쪽마다 되돌린다. 돌려주는 값: 원래 칠판을 되돌릴 질문 번호 (칠판은 그대로면 null)
  function rewind(l, i) {
    const m = l.marks ?? {}, js = Object.keys(m).map(Number).filter(j => j >= i).sort((a, b) => b - a); l.sheets ??= {};
    for (const j of js) if (m[j].book) { const { also, ...own } = m[j]; for (const [k, s] of Object.entries({ ...also, [own.book]: own })) if (filled(s)) l.sheets[k] = s; else delete l.sheets[k]; }
    return m[i]?.book ? js.filter(j => !m[j].book).at(-1) ?? null : i;
  }
  function invalidate(p) { if (key && (!p || p === pageOf(key))) map = null; }
  async function drawn(page) {      // 그 쪽이 화면에 실제로 그려질 때까지
    if (!el1('#wbViewport').offsetWidth) { doc.body.classList.remove('fresh', 'board-off'); await sleep(120); }      // 칸을 닫아 두고 물었다
    const s = () => wbCtrl._pageSlots[page - 1], done = () => { const n = s()?.querySelector('img.wb-media-node, .wb-slot-canvas'); if (!n) return false; return n.tagName === 'IMG' ? !!(n.complete && n.naturalWidth) : !!(n.width > 0 && n.dataset.renderKey); }; if (!s()) return false;
    const v = vpRect(), r = s().getBoundingClientRect(); if (r.bottom + px(s().style.marginBottom) < v.top + 40 || r.top > v.bottom - 40) await wbCtrl.goToPage(page);
    if (!done()) wbCtrl._syncVisiblePages?.();
    for (let i = 0; i < 50 && !done(); i++) { if (i === 6 || i === 18) wbCtrl._syncVisiblePages?.(); await sleep(100); }
    return !!s();
  }
  // 다시 듣기: 그 쪽을 펼치고 얹는다
  async function show(k) { if (!(await bookReady()) || !slotOf(k) || !(await drawn(pageOf(k)))) return false; open(k); map = null; return key === k; }
  // 지금 보고 있는 쪽. 이어 붙인 종이를 보고 있으면 그 종이가 붙은 쪽
  function here() {
    const v = vpRect(), y = v.top + v.height * .45, f = [...doc.querySelectorAll('.wb-page-slot > .on-book')].find(n => { const r = n.getBoundingClientRect(); return r.top <= y && r.bottom >= y; });
    return f ? +f.parentElement.dataset.page : wbCtrl._findVisibleRange().centerPage;
  }

  // ── 6. 이 질문에 어느 쪽들을 볼까
  // 화면이 세는 쪽(파일의 몇 번째)과 책에 인쇄된 번호는 다를 때가 많다. 학생은 보통 인쇄된 번호로 말한다
  let numDoc = null, numMemo = new Map();
  const isPdf = () => wbCtrl.sourceType === 'pdf' && !!wbCtrl.pdfDoc, total = () => (wbCtrl.sourceType === 'pdf' ? wbCtrl.pdfTotal : wbCtrl.sourceType === 'image' ? wbCtrl.imageUrls.length : 1), within = p => p >= 1 && p <= total();
  const linesOf = p => (isPdf() && within(p) ? wbCtrl._pdfLines(p).catch(() => []) : Promise.resolve([])), soon = (p, ms, or) => Promise.race([p.catch(() => or), sleep(ms).then(() => or)]);
  function numsOf(p) {
    if (numDoc !== wbCtrl.pdfDoc) { numDoc = wbCtrl.pdfDoc; numMemo = new Map(); }
    if (!numMemo.has(p)) numMemo.set(p, linesOf(p).then(PageKit.numbersOn));
    return numMemo.get(p);
  }
  const offNear = async p => PageKit.offsetOf(await Promise.all([p - 2, p - 1, p, p + 1, p + 2].filter(within).map(async page => ({ page, nums: await numsOf(page) }))));
  // 그 쪽에 인쇄된 번호 (모르면 0)
  const printed = p => soon(offNear(p).then(off => (off == null ? 0 : Math.max(0, p - off))), 2500, 0);
  // 책의 n쪽이 파일의 몇 번째 쪽인가 (모르면 0). near: 지금 보는 쪽. 앞머리·부록처럼 번호가 새로 시작하는 책이면 찾아간 곳에서 다시 맞춘다
  function fileOf(n, near) {
    if (!isPdf()) return Promise.resolve(0);
    let guess = 0;      // 책이 천천히 내려오는 중이면 옆 쪽들로 셈한 자리라도 쓴다
    const look = async () => {
      for (const from of new Set([near, n, n + 10, total() >> 1])) {
        let off = await offNear(from), p = n + off; if (off == null) continue;
        for (let i = 0; i < 3 && within(p); i++) { guess = p; const o = await offNear(p); if (o == null || o === off) return p; off = o; p = n + off; }
      }
      for (let p = Math.max(1, near - 8); p <= Math.min(total(), near + 8); p++) if ((await numsOf(p)).some(o => o.n === n && o.w > 2)) return p;      // 한 장에 두 쪽씩 든 스캔본
      return 0;
    };
    return soon(look(), 6000, null).then(p => p ?? guess);
  }
  // 화면에 넉넉히 펴 놓은 쪽들
  function inView() {
    const v = vpRect(), { firstVis, lastVis } = wbCtrl._findVisibleRange(), out = [];
    for (let p = firstVis; p <= lastVis; p++) { const r = wbCtrl._pageSlots[p - 1]?.getBoundingClientRect(), h = r ? Math.min(r.bottom, v.bottom) - Math.max(r.top, v.top) : 0; if (h > v.height * .3 || (r && h > r.height * .5)) out.push(p); }
    return out;
  }
  const locate = (p, q) => (isPdf() && wbCtrl._locateProblemInPdf ? wbCtrl._locateProblemInPdf(p, q).catch(() => null) : null);
  // → { page: 판서를 시작할 쪽, pages: 함께 볼 쪽들, loc: 짚어 물은 문제, more: 한 번에 못 보는 쪽 수, none: 책에서 못 찾은 번호, on: 내용이 이어져서 보태는 쪽 }
  // said: 질문에서 말한 쪽 (PageKit.mentions), base: 지금 보는 쪽, known: 앞에서 보낸 쪽, focus: 골라서 물은 곳
  async function pick(text, said, base, known, focus = null) {
    const view = inView(), want = [], none = []; let more = 0;
    if (said.nums.length) {
      const nums = said.nums.slice(0, PageKit.MAX), file = nums.map(n => (within(n) ? n : 0)), book = await Promise.all(nums.map(n => fileOf(n, base))), open = ps => ps.filter(p => view.includes(p)).length;
      more = said.nums.length - nums.length;
      // 화면에 적힌 쪽 번호(파일의 몇 번째)를 보고 말했을 수도 있다: 그렇게 읽어야 지금 펴 놓은 쪽이면 그 뜻으로
      (book.some(Boolean) && open(file) <= open(book) ? book : file).forEach((p, i) => (p ? want.push(p) : none.push(nums[i])));
    }
    if (said.step) { const from = want.at(-1) ?? base, p = from + said.step; if (within(p)) want.push(p); if (said.here) want.push(base); }
    if (said.both) want.push(...(view.length > 1 ? view.slice(0, 2) : [base, base + 1].filter(within)));
    if (focus?.page) want.push(focus.page);
    let pages = [...new Set(want)].sort((a, b) => a - b), page = focus?.page ?? (!said.nums.length && said.step && known.has(wbCtrl._pageKeyFor(base)) ? want[0] : pages[0]) ?? base, loc = null, on = 0;      // "다음 쪽도": 이 쪽을 이미 배웠으면 다음 쪽에서 시작
    if (pages.length > PageKit.MAX) { more += pages.length - PageKit.MAX; pages = pages.slice(0, PageKit.MAX); }
    if (!pages.length) pages = [base];
    // 짚어 물은 문제가 어느 쪽에 있는지: 말한 쪽들에서, 말하지 않았으면 지금 쪽과 함께 펴 놓은 쪽에서
    if (!focus) for (const p of want.length ? pages : [...new Set([base, ...view])]) if ((loc = await locate(p, said.rest))) { page = p; if (!want.length) pages = [p]; break; }
    // 말하지 않았어도: 두 쪽을 펴 놓았거나, 묻는 이야기가 다음 쪽으로 이어지면 그 쪽도
    if (!said.any && !(focus && !focus.box)) {
      const beside = !focus && !loc && !known.has(wbCtrl._pageKeyFor(page)) ? view.find(p => p !== page) : 0; if (beside) pages.push(beside);
      const next = page + 1; if (within(next) && !pages.includes(next) && isPdf()) { const [a, b] = await Promise.all([linesOf(page), linesOf(next)]); if (PageKit.runsOn(said.rest, a, b, loc?.box ?? focus?.box ?? null)) pages.push(on = next); }
      pages.sort((a, b) => a - b);
    }
    return { page, pages, loc, more, none, on };
  }
  // AI가 이미 받은 쪽: 쪽마다 가장 나중에 보낸 것, 가장 나중 KEEP쪽까지. 그보다 오래된 쪽은 다시 물으면 다시 보낸다
  const KEEP = 5, tagOf = t => String(t ?? '').split('】')[0].split(' ').pop();      // '【교재 쪽 pdf:9】…' → 'pdf:9'
  function sentPages(l) {
    const M = new Map();
    l.history.forEach((m, i) => { if (m.role === 'user' && i >= (l.bookFrom ?? 0)) m.parts.forEach((p, j) => { if (!p.text?.startsWith(PAGE_TAG) || !m.parts[j + 1]?.inlineData) return; const k = tagOf(p.text), s = l.shots?.[k] ?? (l.shot?.key === k ? l.shot : null); M.delete(k); M.set(k, { i, pen: s?.i === i ? s.pen : 0 }); }); });
    return new Map([...M].slice(-KEEP));
  }
  // AI에게 보낼 기록 (index.html request·startPlan). 오래된 쪽 그림은 빼고, 곁들여 보는 쪽은 줄 번호를 붙인 그림이 곧 그 쪽 그림이라 그것만 보낸다
  const LOOK = '바로 다음 그림이 그 쪽이다.', LOOK2 = '그 쪽의 그림은 아래에 줄 번호를 붙여 보낸 것이다.';
  function slim(contents) {
    const l = lesson; if (!l?.history.some(m => m.role === 'user' && m.parts.some(p => p.text?.startsWith(PAGE_TAG)))) return contents;
    const K = sentPages(l);
    return contents.map((m, i) => {
      if (m.role !== 'user' || !m.parts.some(p => p.text?.startsWith(PAGE_TAG))) return m;
      const bookOf = t => (t.startsWith(PAGE_TAG) || t.startsWith(PEN_TAG) ? tagOf(t) : l.figs?.[tagOf(t)]?.book), lined = new Set(m.parts.filter(p => p.text?.startsWith(LINE_TAG)).map(p => bookOf(p.text))), main = l.askAt?.[i]?.page, parts = [];
      for (let j = 0; j < m.parts.length; j++) {
        const p = m.parts[j], pic = m.parts[j + 1]?.inlineData ? m.parts[j + 1] : null, tag = [PAGE_TAG, PEN_TAG, LINE_TAG, DOT_TAG].find(t => p.text?.startsWith(t)), k = tag && pic && bookOf(p.text);
        if (!k) { parts.push(p); continue; }
        j++;
        if (K.get(k)?.i !== i) { if (tag === PAGE_TAG) parts.push({ text: `${p.text.split(LOOK)[0]}(앞에서 본 쪽. 그림은 뺐다)` }); }
        else if (tag === PAGE_TAG && lined.has(k) && main && wbCtrl?._pageKeyFor(main) !== k) parts.push({ text: p.text.replace(LOOK, LOOK2) });
        else parts.push(p, pic);
      }
      return { ...m, parts };
    });
  }

  // ── 7. 교재에서 묻기. sel: 골라서 한 질문 { label, snippet, focus }, 다시 묻기 { label, snippet, saved: { page, pages, from, q, box, quote } }
  async function ask(q, sel = null) {
    interrupt(); flush(); if (paneMode !== 'wb') setPaneMode('wb');
    const l = lesson, my = gen, saved = sel?.saved, text = (q || '').trim() || (sel?.label ? '이 부분 설명해 줘' : '이 문제를 가르쳐 줘.'), said = PageKit.mentions(text), gone = () => my !== gen || lesson !== l;
    const reply = !sel && !said.any && key && l.history.length && text.length <= 14 && !/\d\s*(?:번|-\s*\d|\.\s*\()|\(\d+\)|문제|이거|이것|여기|쪽|풀어|설명|알려/.test(text);      // "3이요" 같은 짧은 대답은 하던 쪽에서 이어 간다
    setBusy(true);
    try {
      const base = sel?.focus?.page || saved?.from || saved?.page || (reply ? pageOf(home || key) : here()), known = sentPages(l), again = saved?.pages?.length && saved.q === text;
      const P = again ? { ...saved, loc: saved.box ? null : await locate(saved.page, said.rest), none: [], more: 0 } : reply ? { page: base, pages: [base], none: [], more: 0 } : await pick(text, said, base, known, sel?.focus ?? (saved?.box ? { page: base, box: saved.box } : null)); if (gone()) return;
      const page = P.page, k = wbCtrl._pageKeyFor(page);
      if (!(await drawn(page)) || gone()) return;
      const got = sel?.focus ?? (saved?.box ? await wbCtrl.focusContextFromBox(saved).catch(() => null) : null); if (gone()) return;
      const autoLoc = !got ? P.loc : null, box = got?.box || autoLoc?.box || null;
      if (page !== wbCtrl._activePageNum) wbCtrl._dockActiveLayer(page);
      open(k); if (key !== k) return showToast('이 쪽을 펼치지 못했어요. 다시 눌러 주세요.');
      map = null; inkMap(); if (box) { focus = box; cut = last(); }
      await near(box); if (gone()) return;
      if (l.history.at(-1)?.role === 'user') add('model', [{ text: JSON.stringify({ cmd: 'speak', text: '(응답 실패)' }) }]);      // 답 없이 끝난 앞 질문과 합쳐지지 않게
      const i = l.history.length, parts = [{ text: sel?.label ? askText(sel.label, sel.snippet, text) : text }], jpg = d => ({ inlineData: { mimeType: 'image/jpeg', data: d.split(',')[1] } }), whole = [0, 0, 1000, 1000];
      if (got?.crop && sel?.label) parts.push(jpg(got.crop));
      const nums = new Map(await Promise.all(P.pages.map(async p => [p, await printed(p)]))), name = p => `${nums.get(p) || p}쪽`; if (gone()) return;
      const was = l.askAt?.[Math.max(-1, ...Object.keys(l.askAt ?? {}).map(Number).filter(j => j < i))]?.page, fresh = [];
      // 쪽 그림은 처음, 새로 필기했을 때, 다른 문제를 짚어 물을 때만 다시 보낸다. 앞에서 보낸 쪽은 AI가 기록에서 본다
      const need = P.pages.map(p => { const pk = wbCtrl._pageKeyFor(p), pen = wbCtrl.inkEngine?.pages.get(pk)?.strokes.length ?? 0, shot = known.get(pk); return { p, pk, pen, shot }; })
        .filter(({ p, pen, shot }) => !(shot && shot.pen === pen && !(p === page && (got?.box || autoLoc?.box || /\d\s*(?:번|-\s*\d|\.\s*\()|\(\d+\)/.test(said.rest)))));
      const seenNow = await Promise.all(need.map(async o => {      // 여러 쪽을 한꺼번에 그린다 (차례로 그리면 쪽 수만큼 기다린다)
        const im = isPdf() ? null : wbCtrl._pageSlots[o.p - 1]?.querySelector('img.wb-media-node'); if (im && !im.naturalWidth) { im.loading = 'eager'; await soon(im.decode(), 4000); }      // 아직 화면에 안 나온 사진 쪽
        const [words, pic, mine] = await Promise.all([wbCtrl._pdfTextIn(o.p, whole), wbCtrl._cropPng(o.p, whole, { long: 1754, clean: true }), o.pen ? wbCtrl._cropPng(o.p, whole, { long: 1400 }) : '']);
        return { ...o, words, pic, mine };
      })); if (gone()) return;
      for (const { p, pk, pen, words, pic, mine } of seenNow) {
        if (pic) { fresh.push({ text: `${PAGE_TAG}${pk}】 학생이 펴 놓은 교재의 ${name(p)}${nums.get(p) && nums.get(p) !== p ? ` (책에 인쇄된 번호. 파일로는 ${p}번째)` : ''}. ${LOOK}${words ? ` 이 쪽에 인쇄된 글(2단이면 왼쪽 단→오른쪽 단 순서):\n${words}` : ''}` }, jpg(pic)); (l.shots ??= {})[pk] = { i, pen }; if (p === page) l.shot = { i, key: pk, pen }; }
        if (mine) fresh.push({ text: `${PEN_TAG}${pk}】 바로 다음 그림은 같은 쪽에 학생이 펜으로 쓴 것까지 보이는 모습` }, jpg(mine));
      }
      const lost = seenNow.filter(o => !o.pic && !o.shot && o.p !== page).map(o => o.p); if (lost.length) { P.pages = P.pages.filter(p => !lost.includes(p)); P.none = [...P.none, ...lost.map(p => nums.get(p) || p)]; }      // 그림으로 만들지 못한 쪽은 보낸 척하지 않는다
      const note = guide(P, name, known, was); if (note) parts.push({ text: note });
      parts.push(...fresh);
      if (autoLoc) {
        const autoCrop = autoLoc.box && !gone() ? await wbCtrl._cropPng(page, autoLoc.box, { long: 1200, clean: true }).catch(() => '') : '';
        if (gone()) return;
        const fTag = typeof FOCUS_TAG === 'string' ? FOCUS_TAG : '【지목한 문제 ';
        const info = [`${fTag}${k}】 학생이 질문에서 지목한 문제는 "${autoLoc.refLabel}"이다.`];
        if (autoLoc.stemText) info.push(`큰 문제 본문: ${autoLoc.stemText}`);
        if (autoLoc.subText) info.push(`해당 소문제: ${autoLoc.subText}`);
        info.push(autoCrop
          ? `바로 다음 그림은 이 문제(${autoLoc.refLabel})만 크게 확대해 잘라 낸 것이다. 반드시 이 한 문제만 풀고, 다른 큰 문제나 다른 소문제(예: 1번 아래 소문제)를 절대 섞지 마라. problem.lines와 mark도 반드시 이 문제의 정확한 줄 번호에만 맞춰라.`
          : `반드시 이 한 문제(${autoLoc.refLabel})만 풀고, 다른 큰 문제나 다른 소문제를 절대 섞지 마라.`);
        parts.push({ text: info.join('\n') });
        if (autoCrop) parts.push(jpg(autoCrop));
      }
      if (P.more) showToast(`한 번에 ${PageKit.MAX}쪽까지 함께 볼 수 있어요. ${name(P.pages[0])}부터 ${name(P.pages.at(-1))}까지 설명하고, 나머지는 이어서 물어봐 주세요.`, 6000);
      else if (P.none.length) showToast(`이 교재에서 ${P.none.join(', ')}쪽을 찾지 못했어요. ${name(page)}을 보고 설명할게요.`, 6000);
      (l.askAt ??= {})[i] = { page, pages: P.pages, from: base, q: text, box: got?.box || null, quote: got?.quote || saved?.quote || '' };
      run(parts); return;
    } catch (e) { console.warn('교재 수업을 시작하지 못함', e); if (!gone()) showToast('교재를 읽다가 문제가 생겼어요. 다시 눌러 주세요.'); }
    finally { if (my === gen) setBusy(false); }
  }
  // 어느 쪽들을 보는 질문인지 AI에게 알리는 말. 한 쪽만 새로 보내는 보통 질문에는 붙이지 않는다
  function guide(P, name, known, was) {
    const k = p => wbCtrl._pageKeyFor(p), old = p => known.has(k(p)), out = [];
    if (P.pages.length > 1 || (old(P.page) && was && was !== P.page)) out.push(`이번 질문에서 함께 볼 쪽: ${P.pages.map(p => `${name(p)}(${k(p)}${old(p) ? ', 앞에서 이미 보냄' : ''})`).join(', ')}. 칠판은 ${name(P.page)} 위에서 시작한다.`);
    if (P.on) out.push(`${name(P.page)}의 내용이 ${name(P.on)}으로 이어져서 함께 보낸다.`);
    if (P.more) out.push(`학생이 말한 쪽이 많아서 한 번에 볼 수 있는 ${P.pages.length}쪽까지만 보냈고 ${P.more}쪽은 못 보냈다. 첫 말에서 어디까지 설명하는지 알리고, 못 본 쪽의 내용은 짐작해서 말하지 않는다.`);
    if (P.none.length) out.push(`학생이 말한 ${P.none.join(', ')}쪽은 이 교재에서 찾지 못해 보내지 못했다. 첫 말에서 그렇게 알리고 어느 쪽인지 되묻는다.`);
    return out.length ? `${PAGE_TAG}안내】 ${out.join(' ')}` : '';
  }
  // 빨간펜 첨삭은 한 번에 한 쪽: 질문에서 쪽을 말했으면 그 쪽으로 간다 (workbook.js ask)
  async function goNamed(q) {
    const said = PageKit.mentions(q); if (!said.nums.length) return;
    const P = await pick(said.rest, { ...said, step: 0, both: false }, here(), new Map());
    if (P.none.length === said.nums.length) return showToast(`이 교재에서 ${P.none.join(', ')}쪽을 찾지 못했어요. 지금 보는 쪽을 첨삭할게요.`, 6000);
    if (P.pages.length > 1) showToast(`첨삭은 한 번에 한 쪽씩 해요. ${(await printed(P.page)) || P.page}쪽부터 볼게요.`, 6000);
    if (P.page !== wbCtrl._activePageNum) await wbCtrl.goToPage(P.page);
  }
  // 폰처럼 좁은 화면에서는 글씨가 읽힐 만큼 쪽을 키운다. 감싼 곳이 있으면 그 자리가 보이게
  async function near(box) {
    const z = slot.clientWidth / L; if (z >= .55) return;
    const r = slot.getBoundingClientRect(), v = vpRect(), x = box ? r.width * box[1] / 1000 : 0, y = box ? r.height * box[0] / 1000 : Math.max(0, v.top - r.top);
    await wbCtrl._zoomAround(wbCtrl.zoom * .66 / z, slot, x / r.width, y / r.height, v.left + 12, box ? v.top + v.height * .2 : Math.max(r.top, v.top));
  }

  return { ...pure, open, show, leave, lift, close, forget, wipe, paint, after, tag, pin, place, view, prints, boxes, rewind, ask, find, invalidate, scrollToEl, ready, revisit, replay, restart, undo, slim, goNamed, printed,
    newPart() { if (home && key !== home) split = true; else cut = last(); }, get on() { return !!key && !!slot; }, get key() { return key; } };
});
