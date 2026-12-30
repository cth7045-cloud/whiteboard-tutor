// 교재 위 수업: 칠판(#boardFit)을 통째로 교재 쪽 위에 얹는다. 로봇·판서·그림·그래프·3D·표시·다시 듣기가 칠판과 같은 코드로 돌아간다.
// - 종이 한 장의 폭을 늘 L칸으로 보고 화면 크기에 맞춰 통째로 줄이고 키운다 (BigBoard.scale()이 이 배율을 준다). 그래서 어느 기기에서나 같은 자리에 적힌다.
// - 카드는 인쇄가 없는 빈 곳을 찾아 문제 가까이부터 적고, 자리가 없으면 쪽 아래에 종이를 이어 붙여 적는다.
// - 문제(problem)와 인쇄된 그림(figure photo)은 새로 그리지 않고 인쇄된 바로 그 자리에 투명하게 겹친다 → 밑줄·동그라미·짚기가 인쇄 위에 놓인다.
// - 판서는 쪽마다 한 장(lesson.sheets['pdf:3']). 지금 쓰는 장만 #board에 있고 나머지는 그 쪽에 그림처럼 붙어 있다. lesson.sheets['']은 비켜 둔 칠판.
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
    for (const [k, p] of Object.entries(lesson?.sheets ?? {})) {
      const s = k && k !== key ? slotOf(k) : null; if (!s) continue;
      const v = BoardPages.newSheet(); BoardPages.fill(v, p); v.ink.remove(); v.map.remove(); v.fit.classList.add('on-book', 'bk-still'); v.fit.inert = true;
      s.append(v.fit); lay(v.fit, s); ro.observe(s);
    }
  }
  const filled = s => !!(s && (s.main || s.side || s.ann));
  // 쓰는 자리를 옮긴다. k: 'pdf:3' 같은 교재 쪽, ''이면 원래 칠판. 쓰던 것은 그 자리에 간직한다
  function open(k) {
    if (k === key && (!k || slot)) return;
    const l = lesson, was = snapshot(); l.sheets ??= {}; since = null; BoardPages.go(BoardPages.NOW, { quick: true });
    if (!key || filled(was)) l.sheets[key] = { ...was, main: BoardPages.pack(was.main), side: BoardPages.pack(was.side) }; else delete l.sheets[key];
    lift(); key = k; if (k && !dock()) key = k = '';
    const s = l.sheets[k]; delete l.sheets[k];
    lastTex = []; setBoard(s); healBoardTex(); root.BoardKit?.heal?.(el1('#board')); if (!k) refitBoard(0); paint();
  }
  // setBoard가 칠판을 갈아 끼운 뒤 (다시 듣기도 이 길로 온다)
  function after(s) { if (!key) return; cut = s?.cut ?? -1; focus = s?.focus ?? null; map = null; for (const e of items()) io.observe(e); grow(); }
  const tag = () => (key && slot ? { book: key, cut, focus, n: last() } : {});      // snapshot()에 같이 적힌다
  // 다른 수업을 펼치기 직전: 교재에서 내려온다. 펼친 수업은 늘 '칠판은 l.board에, 교재 판서는 쪽마다 l.sheets에'로 풀어 놓는다
  function leave(l) {
    for (const n of stills()) { bare(n.parentElement); n.remove(); }
    lift(); key = ''; since = null; const k = l?.board?.book; if (!k) return;
    (l.sheets ??= {})[k] = l.board; l.board = l.sheets[''] ?? null; delete l.sheets[''];
  }
  const close = () => { if (key) open(''); };
  // 다른 교재로 갈아 끼운다: 앞 교재의 판서는 새 교재의 쪽에 맞지 않는다
  function forget() {
    const l = lesson; if (!l) return; if (key) { if (busy) stop(); close(); }
    l.sheets = {}; delete l.shot; for (const m of Object.values(l.marks ?? {})) if (m?.book) Object.assign(m, { main: '', side: '', ann: '', cut: -1, focus: null }); paint();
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
  // 이름으로 카드 찾기. 앞 답을 다시 듣는 중이면 그 답이 쓴 것을 먼저
  function find(id) {
    const n = `b-${id}`, all = items(), now = all.find(e => e.id === n) ?? all.find(e => e.dataset.id === n) ?? null;
    return since == null ? now : all.find(e => ord(e) > since && (e.id === n || e.id.startsWith(`${n}~`))) ?? now;
  }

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
    for (const j of js) if (m[j].book) { if (filled(m[j])) l.sheets[m[j].book] = m[j]; else delete l.sheets[m[j].book]; }
    return m[i]?.book ? js.filter(j => !m[j].book).at(-1) ?? null : i;
  }
  function invalidate(p) { if (key && (!p || p === pageOf(key))) map = null; }
  async function ready(page) {      // 그 쪽이 화면에 실제로 그려질 때까지
    if (!el1('#wbViewport').offsetWidth) { doc.body.classList.remove('fresh', 'board-off'); await sleep(120); }      // 칸을 닫아 두고 물었다
    const s = () => wbCtrl._pageSlots[page - 1], drawn = () => { const n = s()?.querySelector('img.wb-media-node, .wb-slot-canvas'); if (!n) return false; return n.tagName === 'IMG' ? !!(n.complete && n.naturalWidth) : !!(n.width > 0 && n.dataset.renderKey); }; if (!s()) return false;
    const v = vpRect(), r = s().getBoundingClientRect(); if (r.bottom + px(s().style.marginBottom) < v.top + 40 || r.top > v.bottom - 40) await wbCtrl.goToPage(page);
    if (!drawn()) wbCtrl._syncVisiblePages?.();
    for (let i = 0; i < 50 && !drawn(); i++) { if (i === 6 || i === 18) wbCtrl._syncVisiblePages?.(); await sleep(100); }
    return !!s();
  }
  // 다시 듣기: 그 쪽을 펼치고 얹는다
  async function show(k) { if (!(await bookReady()) || !slotOf(k) || !(await ready(pageOf(k)))) return false; open(k); map = null; return key === k; }
  // 지금 보고 있는 쪽. 이어 붙인 종이를 보고 있으면 그 종이가 붙은 쪽
  function here() {
    const v = vpRect(), y = v.top + v.height * .45, f = [...doc.querySelectorAll('.wb-page-slot > .on-book')].find(n => { const r = n.getBoundingClientRect(); return r.top <= y && r.bottom >= y; });
    return f ? +f.parentElement.dataset.page : wbCtrl._findVisibleRange().centerPage;
  }

  // ── 6. 교재에서 묻기. sel: 골라서 한 질문 { label, snippet, focus }, 다시 묻기 { label, snippet, saved: { page, box, quote } }
  async function ask(q, sel = null) {
    interrupt(); flush(); if (paneMode !== 'wb') setPaneMode('wb');
    const l = lesson, my = gen, saved = sel?.saved, text = (q || '').trim() || (sel?.label ? '이 부분 설명해 줘' : '이 문제를 가르쳐 줘.');
    const reply = !sel && key && l.history.length && text.length <= 14 && !/\d\s*(?:번|-\s*\d|\.\s*\()|\(\d+\)|문제|이거|이것|여기|쪽|풀어|설명|알려/.test(text);      // "3이요" 같은 짧은 대답은 하던 쪽에서 이어 간다
    const page = sel?.focus?.page || saved?.page || (reply ? pageOf(key) : here()), k = wbCtrl._pageKeyFor(page), gone = () => my !== gen || lesson !== l;
    setBusy(true);
    try {
      if (!(await ready(page)) || gone()) return;
      const got = sel?.focus ?? (saved?.box ? await wbCtrl.focusContextFromBox(saved).catch(() => null) : null); if (gone()) return;
      const autoLoc = !got && wbCtrl.sourceType === 'pdf' && wbCtrl.pdfDoc && wbCtrl._locateProblemInPdf
        ? await wbCtrl._locateProblemInPdf(page, text).catch(() => null) : null;
      if (gone()) return;
      const box = got?.box || autoLoc?.box || null;
      if (page !== wbCtrl._activePageNum) wbCtrl._dockActiveLayer(page);
      open(k); if (key !== k) return showToast('이 쪽을 펼치지 못했어요. 다시 눌러 주세요.');
      map = null; inkMap(); if (box) { focus = box; cut = last(); }
      await near(box); if (gone()) return;
      if (l.history.at(-1)?.role === 'user') add('model', [{ text: JSON.stringify({ cmd: 'speak', text: '(응답 실패)' }) }]);      // 답 없이 끝난 앞 질문과 합쳐지지 않게
      const i = l.history.length, parts = [{ text: sel?.label ? askText(sel.label, sel.snippet, text) : text }], jpg = d => ({ inlineData: { mimeType: 'image/jpeg', data: d.split(',')[1] } });
      const pen = wbCtrl.inkEngine?.pages.get(k)?.strokes.length ?? 0, shot = l.shot?.i < i ? l.shot : null;
      if (got?.crop && sel?.label) parts.push(jpg(got.crop));
      // 쪽 그림은 처음, 쪽이 바뀌었을 때, 새로 필기했을 때, 다른 문제를 짚어 물을 때만 다시 보낸다
      if (shot?.key !== k || shot.pen !== pen || got?.box || autoLoc?.box || /\d\s*(?:번|-\s*\d|\.\s*\()|\(\d+\)/.test(text)) {
        const whole = [0, 0, 1000, 1000], words = await wbCtrl._pdfTextIn(page, whole), pic = await wbCtrl._cropPng(page, whole, { long: 1754, clean: true }), mine = pen && !gone() ? await wbCtrl._cropPng(page, whole, { long: 1400 }) : ''; if (gone()) return;
        if (pic) { parts.push({ text: `${PAGE_TAG}${k}】 학생이 펴 놓은 교재 ${page}쪽. 바로 다음 그림이 그 쪽이다.${words ? ` 이 쪽에 인쇄된 글(2단이면 왼쪽 단→오른쪽 단 순서):\n${words}` : ''}` }, jpg(pic)); l.shot = { i, key: k, pen }; }
        if (mine) parts.push({ text: `${PEN_TAG}${k}】 바로 다음 그림은 같은 쪽에 학생이 펜으로 쓴 것까지 보이는 모습` }, jpg(mine));
      }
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
      (l.askAt ??= {})[i] = { page, box: got?.box || null, quote: got?.quote || saved?.quote || '' };
      run(parts); return;
    } catch (e) { console.warn('교재 수업을 시작하지 못함', e); if (!gone()) showToast('교재를 읽다가 문제가 생겼어요. 다시 눌러 주세요.'); }
    finally { if (my === gen) setBusy(false); }
  }
  // 폰처럼 좁은 화면에서는 글씨가 읽힐 만큼 쪽을 키운다. 감싼 곳이 있으면 그 자리가 보이게
  async function near(box) {
    const z = slot.clientWidth / L; if (z >= .55) return;
    const r = slot.getBoundingClientRect(), v = vpRect(), x = box ? r.width * box[1] / 1000 : 0, y = box ? r.height * box[0] / 1000 : Math.max(0, v.top - r.top);
    await wbCtrl._zoomAround(wbCtrl.zoom * .66 / z, slot, x / r.width, y / r.height, v.left + 12, box ? v.top + v.height * .2 : Math.max(r.top, v.top));
  }

  return { ...pure, open, show, leave, lift, close, forget, wipe, paint, after, tag, pin, place, view, prints, boxes, rewind, ask, find, invalidate, scrollToEl,
    replay(n) { since = n ?? null; }, newPart() { cut = last(); }, get on() { return !!key && !!slot; }, get key() { return key; } };
});
