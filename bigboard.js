// 말할 때 칠판 크게: 선생님(AI)이 말하는 동안 채팅은 미끄러져 들어가고 칠판이 그 자리까지 커진다. 칠판 아래에는 하는 말이 자막으로 한 줄씩 나온다.
// 말(과 판서)이 다 끝나면 채팅이 다시 미끄러져 나온다. 소리를 꺼도 똑같다 — 자막은 소리가 아니라 말의 시계(rhythm.js talk)를 따라간다.
// - 채팅은 제자리에 그대로 두고 칠판 칸(#boardPane)이 여백을 음수로 해서 그 위를 덮는다 → 채팅의 스크롤·줄 바꿈·입력하던 글이 흔들리지 않는다
// - 판서는 다시 배치하지 않는다. #boardFit(칠판 한 장)을 통째로 확대한다 → 펜 글씨·동그라미·쓰던 글씨·그림 위 표시가 서로 어긋날 수 없다.
//   그래서 화면 좌표를 칠판 좌표로 바꿀 때는 늘 배율로 나눌 것: BoardPages.stage(el).k 또는 BigBoard.scale()
// - 폰·태블릿 세로(900px 이하)는 칠판 폭이 이미 화면 폭이라 높이만 커진다
// - 교재는 칸이 넓어지면 workbook.js가 쪽을 새 폭에 맞춘다(창 크기가 바뀔 때와 같은 길)
// index.html의 전역($, prefs, gen, busy …)은 부를 때만 쓴다. 이 파일이 index.html 스크립트보다 먼저 읽힌다.
(function (root, make) { const api = make(root); if (typeof module === 'object' && module.exports) module.exports = api; else root.BigBoard = api; })(typeof self !== 'undefined' ? self : globalThis, function (root) {
  'use strict';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // ── 1. 자막 나누기 (화면 없이도 도는 순수 계산. server.mjs --selftest에서도 돈다)
  const MATH = /\$\$[\s\S]+?\$\$|\$[^$\n]+?\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)/g;
  const CJK = !!root.LangKit?.lang.cjk, SEP = CJK ? '' : ' ';
  function bitsCjk({ a, t }) {
    const out = []; let at = 0; const seg = new Intl.Segmenter(root.LangKit.lang.tag, { granularity: 'word' });
    const plain = (i, j) => { for (const s of seg.segment(t.slice(i, j))) (/^[\s、。，．！？：；」』）)]+$/.test(s.segment) && out.length ? (out.at(-1).t += s.segment, out.at(-1).b += s.segment.length) : out.push({ a: a + i + s.index, b: a + i + s.index + s.segment.length, t: s.segment })); };
    for (const m of t.matchAll(MATH)) { plain(at, m.index); at = m.index + m[0].length; out.push({ a: a + m.index, b: a + at, t: m[0] }); }
    plain(at, t.length); return out;
  }
  // 글을 띄어쓰기로 나눈 조각 [{ a, b, t }]. 식($…$)은 쪼개지 않고, 식에 붙은 조사("$x$는")도 식과 한 조각
  function bits(text) {
    text = String(text ?? ''); const cut = new Array(text.length).fill(false), out = [];
    let at = 0; const plain = (i, j) => { for (let q = i; q < j; q++) if (/\s/.test(text[q])) cut[q] = true; };
    for (const m of text.matchAll(MATH)) { plain(at, m.index); at = m.index + m[0].length; }
    plain(at, text.length);
    for (let i = 0; i < text.length;) { if (cut[i]) { i++; continue; } let j = i; while (j < text.length && !cut[j]) j++; out.push({ a: i, b: j, t: text.slice(i, j) }); i = j; }
    return CJK ? out.flatMap(bitsCjk) : out;
  }
  // 한 줄에 다 안 들어가는 긴 식은 = 앞에서 나눈다: $A=B=C$는 → $A$ · $=B$ · $=C$는. 괄호·분수 속의 =는 건드리지 않는다(MendKit.topSplit)
  const REL = /^(?:[=<>]|\\(?:leq?|geq?|leqslant|geqslant|neq?|approx|Rightarrow|iff|Leftrightarrow)(?![a-zA-Z]))/;
  function split(p) {
    const m = /^([^$]*)(\$\$?)([^$]+)\2([^$]*)$/.exec(p.t), S = m && root.MendKit ? root.MendKit.topSplit(m[3], REL) : []; if (S.length < 2) return [p];
    let at = p.a + m[1].length + m[2].length; const out = [];
    S.forEach((x, i) => { const s = `${x.sep ?? ''}${x.t}`; if (s.trim()) out.push({ a: i ? at : p.a, b: p.b, t: `${i ? '' : m[1]}$${s}$${i === S.length - 1 ? m[4] : ''}` }); at += s.length; });
    return out;
  }
  const stopOf = t => (/[.!?。？！…]["'”’)\]]*$/.test(t) && !/^\d+[.)]$/.test(t) ? 2 : /[,;:]$/.test(t) ? 1 : 0);
  // 조각을 한 줄에 max까지 담는다. w: 조각 폭들, gap: 띄어쓰기 폭. 문장·쉼표 뒤에서 끊는 것을 좋아하고(한 줄에 되도록 한 문장), 한 낱말만 덜렁 남는 줄을 싫어한다. 돌려주는 값: 줄마다 [첫 조각, 끝 조각]
  function lines(B, w, gap, max) {
    const n = B.length, best = new Array(n + 1).fill(Infinity), from = new Array(n + 1).fill(0); best[0] = 0;
    for (let j = 1; j <= n; j++) {
      let sum = 0, inner = 0;
      for (let i = j; i >= 1; i--) {
        sum += w[i - 1] + (i < j ? gap : 0); if (i < j && stopOf(B[i - 1].t) === 2) inner++;
        if (sum > max && i < j) break;
        const fill = Math.min(1, sum / max), end = stopOf(B[j - 1].t), start = i === 1 ? 2 : stopOf(B[i - 2].t);
        const c = best[i - 1] + .3 + (1 - fill) ** 2 * .5 + (j === n ? 0 : [.45, .12, 0][end]) + inner * .7 + (fill < .3 && !(start === 2 && (end === 2 || j === n)) ? .5 : 0);
        if (c < best[j] - 1e-9) { best[j] = c; from[j] = i - 1; }
      }
    }
    const out = []; for (let j = n; j > 0; j = from[j]) out.unshift([from[j], j - 1]);
    return out;
  }
  // 커지는 배율: 폭이 허락하는 만큼, 다만 글씨가 커져 몇 줄 안 보이게 되지는 않게 칠판 높이도 본다
  const MAX = 1.35, BOOK_MAX = 1.2;
  const zoomFor = (wide, open, high) => clamp(Math.min(wide / Math.max(1, open), clamp(high / 470, 1.12, MAX)), 1, MAX);

  const pure = { bits, lines, stopOf, zoomFor, MAX };
  if (!root.document) return pure;
  // ════ 여기부터 화면 ════
  const doc = root.document, el = s => doc.querySelector(s), B = () => doc.body;
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const small = () => matchMedia('(max-width: 900px)').matches;
  const touch = () => matchMedia('(hover: none), (pointer: coarse)').matches;
  const MS = 360, EASE = 'cubic-bezier(.32,.72,0,1)';
  const DEFAULT_ON = true;    // 급히 끌 일이 생기면 false: 설정에서 켠 사람에게만 보인다

  let on = false;        // 칠판이 커져 있다
  let held = false;      // 학생이 채팅을 꺼냈다(또는 글을 쓰고 있다): 이 설명이 끝날 때까지 다시 넣지 않는다
  let now = null;        // 지금 설명 { T: 말의 시계, my: 설명 번호, began: 소리가 나기 시작했는지 }
  let tid = 0, handAt = 0, popAt = 0;
  const reads = new Set(), hands = new Map();     // reads: 교재 설명을 읽는 중 (교재는 busy가 먼저 풀린다) · hands: 칠판에 닿아 있는 손가락·펜
  let anims = [], settle = null;                   // 하는 중인 움직임과, 끝났을 때의 모습으로 맞추는 일

  const has = c => B().classList.contains(c);
  const enabled = () => prefs.bigBoard ?? DEFAULT_ON;
  const calling = () => !![...doc.querySelectorAll('#log .msg.user')].at(-1)?.querySelector('.help');      // 상담 전화번호를 보여 주는 중이면 채팅을 가리지 않는다
  const usable = () => enabled() && !calling() && !has('fresh') && !has('board-off') && (paneMode === 'board' || !!wbCtrl?.hasSource());
  const speaking = () => !!(typeof replayState !== 'undefined' && replayState && (replayState.paused || replayState.seeking)) || (!!now && now.my === gen && (busy || reads.size > 0 || !now.T.done));
  const composing = () => !!(el('#msg').value.trim() || files.length || askCtx || doc.querySelector('.msg.editing'));
  const windows = () => openDialogs().length > 0 || menusOpen() || navOn();       // 창·메뉴를 열어 둔 학생의 화면은 바꾸지 않는다
  // 칠판에서 무언가 하는 중(펜으로 긋기, 끌어서 옮기기, 골라서 질문)이면 손을 뗄 때까지 미룬다
  function handsOn() {
    const t = performance.now(); for (const [id, at] of hands) if (t - at > 20000) hands.delete(id);      // 떼는 신호를 놓쳐도 갇히지 않게
    popAt = el('#askPop') ? popAt || t : 0;
    return hands.size > 0 || t < handAt || !!el('#askLayer') || (!!popAt && t - popAt < 8000);
  }

  // ── 2. 칠판 한 장의 자리와 크기
  // 지금 화면에 보이는 배율. 커지는 도중에 재도 맞게 실제 크기로 잰다
  function scale() {
    const f = el('#boardFit'), w = f?.offsetWidth; if (!w || (!on && !settle && !root.BookBoard?.on)) return 1;      // 교재 쪽 위에 얹힌 칠판은 늘 배율이 있다
    const r = f.getBoundingClientRect().width / w; return !(r > 0) || Math.abs(r - 1) < .004 ? 1 : r;
  }
  const rect = n => n?.getBoundingClientRect() ?? null;
  const px = v => parseFloat(v) || 0;
  // 채팅이 나와 있을 때의 칸 크기 (클래스를 잠깐 떼고 잰다)
  function openSize() {
    const c = B().classList, was = ['bb-on', 'bb-move'].filter(x => c.contains(x)); c.remove(...was);
    const p = el('#boardPane'), r = rect(p), bar = rect(el('#pageBar')), o = { w: r.width, h: r.height - px(getComputedStyle(p).borderBottomWidth), top: r.top, all: r.height, bar }; c.add(...was);
    return o;
  }
  // 커졌을 때의 칸 크기를 CSS 변수로 (모양은 index.html의 body.bb-on 규칙)
  const repH = () => { const r = el('#repBar'); return r && !r.hidden ? r.offsetHeight : 0; };
  function vars() {
    const o = openSize(), app = el('#app'), end = rect(app).bottom - px(getComputedStyle(app).paddingBottom), st = B().style;
    const h = Math.max(o.all, end - o.top);
    st.setProperty('--bbX', small() ? '0px' : `${rect(el('#chat')).width}px`);
    st.setProperty('--bbH', `${h}px`); st.setProperty('--bbY', `${h - o.all}px`);
    st.setProperty('--capH', `${el('#capBar').offsetHeight}px`);
    st.setProperty('--repH', `${repH()}px`);
    return o;
  }
  // 커진 모습: 칠판 한 장의 폭 L·높이 H(칠판 좌표), 배율 z, 왼쪽 여백 e, 교재 양옆 여백 pad
  function big(o) {
    const p = el('#boardPane'), W = p.clientWidth, H = p.clientHeight - el('#capBar').offsetHeight - repH();
    if (small()) return { L: W, H, z: 1, e: 0, pad: 0 };
    const L = Math.min(W, o.w), z = zoomFor(W, L, H);
    return { L, H: H / z, z, e: Math.max(0, (W - L * z) / 2), pad: Math.max(0, (W - o.w * Math.min(z, BOOK_MAX)) / 2) };
  }
  const paper = g => { B().style.setProperty('--bbZ', g.z); B().style.setProperty('--bbE', `${g.e}px`); };       // 칠판 양옆 빈 종이의 점무늬
  function put(g) {               // g가 없으면 채팅이 나와 있는 보통 모습
    const f = el('#boardFit').style;
    if (g) paper(g);
    if (paneMode === 'board' && !root.BookBoard?.on) { f.width = g ? `${g.L}px` : ''; f.height = g ? `${g.H}px` : ''; f.transform = g && (g.z !== 1 || g.e) ? `translate(${g.e}px,0) scale(${g.z})` : ''; }
    el('#wbPane').style.paddingInline = g?.pad ? `${g.pad}px` : '';
  }
  function after() {              // 크기가 정해진 뒤에 맞출 것들
    const s = el('#boardStage'); s.scrollTop = s.scrollLeft = 0;                 // 카드로 화면을 굴리다가 바깥 칸까지 밀린 것을 되돌린다
    if (paneMode === 'board') { BoardPages.showSide(null); resizeBoardInk(); } else wbCtrl?._schedulePdfDetail?.(0);
  }
  function relay() { if (on && !settle) { put(big(vars())); after(); line.fit(); } }   // 커져 있는 동안 창 크기·방향이 바뀌었다

  // ── 3. 넣고 꺼내는 움직임. 자리는 한 번에 바꾸고, 바뀌기 전 모습에서 바뀐 모습까지 transform으로만 움직인다 (판서가 무거워도 끊기지 않게)
  const slides = () => (small() ? [el('#log'), el('#f')] : [el('#chat')]);
  const awayOf = () => (small() ? [0, rect(el('#app')).bottom - rect(el('#boardPane')).top - openSize().all + 24] : [-(rect(el('#chat')).width + 24), 0]);
  const shiftOf = n => { const m = getComputedStyle(n).transform, v = /matrix\(([^)]+)\)/.exec(m)?.[1].split(',').map(Number); return v ? [v[4], v[5]] : [0, 0]; };
  const to2 = ([x, y]) => `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
  function fly(n, from, to, duration = MS) { const a = n.animate([from, to], { duration, easing: EASE, fill: 'both' }); anims.push(a); return a; }
  function finish() {             // 하던 움직임을 끝난 모습으로 바로 맞춘다
    const f = settle; settle = null; for (const a of anims) try { a.cancel(); } catch {} anims = [];
    B().classList.remove('bb-move'); f?.();
  }
  // 보이는 카드 가운데 맨 아래 것의 아래 끝(칠판 좌표): 보이는 높이가 줄어도 방금 쓴 줄은 화면에 남게
  function lowest(sc) {
    const top = rect(sc).top, z = scale(), end = sc.scrollTop + sc.clientHeight + 6; let y = 0;
    // 앞 답을 다시 재생하는 중이면(감춰 둔 카드 fk-wait), 이제 다시 쓸 카드와 그 위에 이미 쓴 것까지만 본다
    const L = [...sc.querySelectorAll('.item')].map(n => ({ r: rect(n), hid: n.classList.contains('fk-wait') })), next = Math.min(...L.filter(q => q.hid).map(q => q.r.top));
    for (const { r, hid } of L) { const b = (r.bottom - top) / z + sc.scrollTop; if (r.height && b <= end && b > y && (hid ? r.top === next : r.top < next)) y = b; }
    return y;
  }
  function move(to, quick = false) {
    if (to === on) return;
    const fit = el('#boardFit'), bar = el('#capBar'), pageBar = el('#pageBar'), board = paneMode === 'board', sc = board ? BoardPages.root() : null, S = slides();
    // ① 바뀌기 전 모습
    const z0 = scale(), f0 = rect(fit), top0 = sc?.scrollTop ?? 0, low = sc ? lowest(sc) : 0, H0 = fit.offsetHeight, b0 = rect(pageBar), page = board ? null : wbCtrl?.mediaStageEl, p0 = rect(page), cap0 = on ? px(getComputedStyle(bar).opacity) : 0;
    const away = awayOf(), slid = S.map(n => (settle ? shiftOf(n) : on ? away : [0, 0]));
    finish(); hideAskPop();
    on = to;
    // ② 자리를 바꾼다. 꺼낼 때도 다 움직일 때까지는 넓은 칸 그대로 둔다: 채팅은 그 위로 미끄러져 온다
    bar.hidden = false; B().classList.add('bb-on'); B().classList.remove('bb-can');
    const o = vars(), g = big(o), goal = to ? g : { L: g.L, H: o.h, z: 1, e: small() ? 0 : rect(el('#chat')).width };
    paper(g);
    const done = more => {
      if (on) { put(big(vars())); line.fit(); } else { closeSpeed(); B().classList.remove('bb-on'); bar.hidden = true; put(null); if (!board) wbCtrl?.refit?.(); }
      if (sc && more > 0) sc.scrollTop += more;
      after();
      if (!on && !board && small()) [...doc.querySelectorAll('#wbViewport .wb-ink-flow')].at(-1)?.scrollIntoView({ block: 'nearest' });
    };
    if (board) { fit.style.width = `${g.L}px`; fit.style.height = `${Math.max(H0, goal.H)}px`; }                                     // 움직이는 동안은 긴 쪽 높이로 두어 아래가 비지 않게
    else if (to) { put(g); wbCtrl?.refit?.(); }
    const top1 = sc?.scrollTop ?? 0, more = sc ? Math.max(0, Math.min(low + 24 - goal.H, sc.scrollHeight - goal.H) - top1) : 0;      // 다 움직인 뒤 더 내릴 만큼
    if (quick || calm() || doc.hidden || !f0.width && !p0?.width) return done(more);

    // ③ 앞 모습에서 이어지게 움직인다
    B().classList.add('bb-move');
    settle = () => done(more);
    const st = rect(el('#boardStage')), plan = [];
    if (board) plan.push(fly(fit, { transform: `${to2([f0.left - st.left, f0.top - st.top + (top1 - top0) * z0])} scale(${z0})` }, { transform: `${to2([goal.e, -more * goal.z])} scale(${goal.z})` }));
    else if (p0?.width && !small()) {
      const wrap = el('#wbStageWrap'), vp = el('#wbViewport'), v = rect(vp), w = rect(wrap); wrap.style.transformOrigin = '0 0';
      if (to) { const p1 = rect(page), q = p0.width / p1.width; plan.push(fly(wrap, { transform: `${to2([p0.left - w.left - (p1.left - w.left) * q, p0.top - w.top - (p1.top - w.top) * q])} scale(${q})` }, { transform: 'none' })); }
      else { const q = o.w / Math.max(1, vp.clientWidth), cx = rect(el('#boardPane')).left + goal.e + o.w / 2, mid = v.left + v.width / 2; plan.push(fly(wrap, { transform: 'none' }, { transform: `${to2([cx - w.left - (mid - w.left) * q, (v.top - w.top) * (1 - q)])} scale(${q})` })); }
    }
    S.forEach((n, i) => plan.push(fly(n, { transform: to2(slid[i]) }, { transform: to ? to2(away) : 'translate(0px,0px)' })));
    plan.push(fly(bar, { opacity: cap0, transform: cap0 ? 'none' : 'translateY(12px)' }, { opacity: to ? 1 : 0, transform: to ? 'none' : 'translateY(12px)' }, to ? MS : 220));
    if (b0?.width) { const b1 = rect(pageBar); fly(pageBar, { transform: to2([b0.left - b1.left, b0.top - b1.top]) }, { transform: to ? 'translate(0px,0px)' : to2([o.bar.left - b1.left, o.bar.top - b1.top]) }); }
    const mine = settle, end = () => { if (settle === mine) finish(); };
    Promise.all(plan.map(a => a.finished)).then(end, () => {});
    root.setTimeout(end, MS + 400);                                                                                                  // 화면이 가려져 움직임이 멈춰도 끝은 맞춘다
  }

  // ── 4. 자막: 지금 하는 말의 글(채팅에 적히는 것과 같은 글)을 한 줄 길이로 나눠, 그 말이 나올 때 한 줄씩 바꿔 보여 준다
  const line = (() => {
    let seq = 0, waiting = false;
    const ALL = [['$$', '$$'], ['$', '$'], ['\\[', '\\]'], ['\\(', '\\)']].map(([left, right]) => ({ left, right, display: false }));
    // 자막에서 $...$ 없이 평문으로 들어온 수학 기호(tan⁻¹ x, -π/2 < y < π/2, x², √2, ℝ, θ 등)도 LaTeX(KaTeX)로 렌더링
    const CAP_GREEK = { α: '\\alpha', β: '\\beta', γ: '\\gamma', Γ: '\\Gamma', δ: '\\delta', Δ: '\\Delta', ε: '\\varepsilon', ζ: '\\zeta', η: '\\eta', θ: '\\theta', Θ: '\\Theta', κ: '\\kappa', λ: '\\lambda', Λ: '\\Lambda', μ: '\\mu', ν: '\\nu', ξ: '\\xi', Ξ: '\\Xi', π: '\\pi', Π: '\\Pi', ρ: '\\rho', σ: '\\sigma', Σ: '\\Sigma', τ: '\\tau', φ: '\\varphi', Φ: '\\Phi', χ: '\\chi', ψ: '\\psi', Ψ: '\\Psi', ω: '\\omega', Ω: '\\Omega' };
    const CAP_BB = { ℝ: '\\mathbb{R}', ℤ: '\\mathbb{Z}', ℕ: '\\mathbb{N}', ℚ: '\\mathbb{Q}', ℂ: '\\mathbb{C}' };
    const CAP_SYM = { '∞': '\\infty', '≤': '\\le', '≥': '\\ge', '≠': '\\ne', '≈': '\\approx', '≡': '\\equiv', '≅': '\\cong', '±': '\\pm', '∓': '\\mp', '×': '\\times', '÷': '\\div', '⊥': '\\perp', '∥': '\\parallel', '∈': '\\in', '∉': '\\notin', '⊂': '\\subset', '⊆': '\\subseteq', '∪': '\\cup', '∩': '\\cap', '∅': '\\emptyset', '∀': '\\forall', '∃': '\\exists', '∴': '\\therefore', '∵': '\\because', '⇒': '\\Rightarrow', '⇔': '\\Leftrightarrow', '→': '\\to' };
    const CAP_SUP = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁻': '-', '⁺': '+', 'ⁿ': 'n', 'ˣ': 'x' };
    const CAP_SUB = { '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9' };
    const toSupTex = s => [...s].map(c => CAP_SUP[c] ?? c).join('');
    const toSubTex = s => [...s].map(c => CAP_SUB[c] ?? c).join('');
    function capLatexPlain(seg) {
      let s = seg;
      // 1) 미분·편미분 분수: d²y/dx², dy/dx, ∂f/∂x
      s = s.replace(/(?<![a-zA-Z])d²([a-zA-Z])\s*\/\s*d([a-zA-Z])²(?![a-zA-Z])/g, (_, a, b) => `$\\frac{d^2 ${a}}{d ${b}^2}$`);
      s = s.replace(/(?<![a-zA-Z])d([a-zA-Z])\s*\/\s*d([a-zA-Z])(?![a-zA-Z])/g, (_, a, b) => `$\\frac{d${a}}{d${b}}$`);
      s = s.replace(/∂([a-zA-Z])\s*\/\s*∂([a-zA-Z])(?![a-zA-Z])/g, (_, a, b) => `$\\frac{\\partial ${a}}{\\partial ${b}}$`);
      // 2) 파이 분수 부등식(-π/2 < y < π/2) 및 단독 파이 분수(3π/4, -π/2)
      s = s.replace(/(?:([-−])\s*)?([1-9]\d{0,2})?\s*π\s*\/\s*([1-9]\d{0,2})/g, (_, neg, c, d) => `$${neg ? '-' : ''}\\frac{${c || ''}\\pi}{${d}}$`);
      // 3) 삼각·역삼각·쌍곡선·로그 함수 (tan⁻¹ x, sin² x, tan x, log₂ 8, ln x 등; log in·영단어·중첩 $ 제외)
      s = s.replace(/(?<![a-zA-Z\\$])(arcsin|arccos|arctan|sinh|cosh|tanh|sin|cos|tan|sec|csc|cot|ln|lim)(?![a-zA-Z])([⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺ⁿˣ]+|\^\{[^}]+\}|\^-?\d+)?(?:\s*([a-zA-Z](?![a-zA-Z])|[πθ]|\d+°|\([^)$]{1,12}\)))?/g, (_, fn, sup, arg) => {
        const sp = sup ? (sup.startsWith('^') ? sup : `^{${toSupTex(sup)}}`) : '';
        const ag = arg ? ' ' + arg.replace(/([⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺ⁿˣ]+)/g, m => `^{${toSupTex(m)}}`).replace(/π/g, '\\pi').replace(/θ/g, '\\theta').replace(/°/g, '^\\circ') : '';
        return `$\\${fn}${sp}${ag}$`;
      });
      s = s.replace(/(?<![a-zA-Z\\$])log(?![a-zA-Z])(?!\s+(?:in|out)\b)([₀-₉]+)?(?:\s*([a-zA-Z](?![a-zA-Z])|\d+|\([^)$]{1,12}\)))?/g, (_, sub, arg) => {
        const sb = sub ? `_{${toSubTex(sub)}}` : '';
        const ag = arg ? ' ' + arg.replace(/([⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺ⁿˣ]+)/g, m => `^{${toSupTex(m)}}`) : '';
        return `$\\log${sb}${ag}$`;
      });
      // 4) 거듭제곱·거듭제곱근 (x², A⁻¹, ∛8, ∜16, √2, √(x+1))
      s = s.replace(/(?<![a-zA-Z\\$])([a-zA-Z0-9)])([⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺ⁿˣ]+)/g, (_, b, sup) => `$${b}^{${toSupTex(sup)}}$`);
      s = s.replace(/∛\s*(?:\(([^)]+)\)|([a-zA-Z0-9]+))/g, (_, a, b) => `$\\sqrt[3]{${a || b}}$`);
      s = s.replace(/∜\s*(?:\(([^)]+)\)|([a-zA-Z0-9]+))/g, (_, a, b) => `$\\sqrt[4]{${a || b}}$`);
      s = s.replace(/√\s*(?:\(([^)]+)\)|([a-zA-Z0-9]+))/g, (_, a, b) => `$\\sqrt{${a || b}}$`);
      // 5) 수체계·그리스문자·수학기호 유니코드
      s = s.replace(/[ℝℤℕℚℂ]/g, c => `$${CAP_BB[c]}$`);
      s = s.replace(/[αβγΓδΔεζηθΘκλΛμνξΞπΠρσΣτφΦχψΨωΩ]/g, c => `$${CAP_GREEK[c]}$`);
      s = s.replace(/[∞≤≥≠≈≡≅±∓×÷⊥∥∈∉⊂⊆∪∩∅∀∃∴∵⇒⇔→]/g, c => `$${CAP_SYM[c]}$`);
      // 6) 인접한 $...$ 구간이 비교·연산 기호(<, >, =, +, -)와 단일 변수로 이어지면 하나의 $...$로 합쳐 간격을 자연스럽게
      for (let i = 0; i < 3; i++) {
        s = s.replace(/\$([^$\n]+)\$(\s*(?:[<>]=?|[=+-])\s*(?:[xyztn]\s*(?:[<>]=?|[=+-])\s*)?)\$([^$\n]+)\$/g, (_, a, mid, b) => `$${a}${mid.replace(/<=/g, '\\le ').replace(/>=/g, '\\ge ')}${b}$`);
      }
      s = s.replace(/\$([^$\n]+)\$(\s*(?:[<>]=?|=)\s*-?\d+(?:\.\d+)?)/g, (_, a, tail) => `$${a}${tail.replace(/<=/g, '\\le ').replace(/>=/g, '\\ge ')}$`);
      return s;
    }
    function capLatex(text) {
      if (!text) return '';
      let out = '', at = 0;
      for (const m of text.matchAll(MATH)) {
        if (m.index > at) out += capLatexPlain(text.slice(at, m.index));
        out += m[0];
        at = m.index + m[0].length;
      }
      if (at < text.length) out += capLatexPlain(text.slice(at));
      return out;
    }
    function cut(text) {
      const probe = el('#capProbe'), box = el('#capLine'), fs = px(getComputedStyle(box).fontSize) || 17, max = Math.min(box.clientWidth || 600, fs * 32) - 4;
      const draw = L => {
        for (const p of L) { p.n = doc.createElement('span'); p.n.textContent = p.t; if (/[$\\]/.test(p.t)) { try { root.renderMathInElement(p.n, { delimiters: ALL, throwOnError: false }); } catch { p.n.textContent = fallbackPrettyMath(p.t); } } }
        probe.replaceChildren(...L.map(p => p.n)); for (const p of L) p.w = rect(p.n).width || p.t.length * fs * .9; probe.replaceChildren(); return L;
      };
      const P = draw(bits(text)).flatMap(p => { const q = p.w > max ? split(p) : [p]; return q.length > 1 ? draw(q) : q; });
      return lines(P, P.map(p => p.w), CJK ? 0 : fs * .28, max).map(([i, j]) => ({ a: P[i].a, nodes: P.slice(i, j + 1).flatMap((p, q) => (q && SEP ? [SEP, p.n] : [p.n])) }));
    }
    function put(nodes, cls = '') {
      const t = el('#capTxt'); t.className = cls; t.replaceChildren(...nodes); fit();
      if (!calm()) t.animate([{ opacity: 0, translate: '0 3px' }, { opacity: 1, translate: '0 0' }], { duration: 160, easing: 'ease-out' });
    }
    function fit() {              // 아주 긴 식 하나처럼 끊을 데가 없는 줄만 글씨를 줄인다
      const t = el('#capTxt'), box = el('#capLine'); t.style.fontSize = '';
      const k = Math.min(1, (box.clientWidth || 1e9) / Math.max(1, t.offsetWidth), 40 / Math.max(1, t.offsetHeight)); if (k < 1) t.style.fontSize = `${Math.max(.6, k * .98).toFixed(3)}em`;
    }
    async function follow() {
      const { T, my } = now, me = ++seq; waiting = false;
      const text = capLatex(MendKit.text(T.text)), L = cut(text), tl = text === T.text ? T.tl : T.lines(text), at = L.map(l => tl.at(l.a) - 110 / T.ms1);
      for (let i = 0; i < L.length;) {
        const p = T.pos(); while (i + 1 < L.length && (T.done || at[i + 1] <= p)) i++;
        put(L[i].nodes); if (++i >= L.length || T.done) return;
        await root.Rhythm.until(T, at[i], my); if (me !== seq || my !== gen || !on) return;
      }
    }
    // 말과 말 사이에 다음 답을 기다리는 동안
    function wait(v) {
      const s = [v.say, v.sec >= 3 ? `${v.sec}초` : ''].filter(Boolean).join(' · ');
      if (waiting && el('#capTxt').textContent === s) return; const first = !waiting; seq++; waiting = true;
      if (first) put([s], 'wait'); else { el('#capTxt').textContent = s; fit(); }
    }
    function showText(raw) {
      seq++; waiting = false;
      const text = capLatex(MendKit.text(String(raw || '').trim()));
      if (!text) return el('#capTxt').replaceChildren();
      const L = cut(text);
      if (L.length) put(L[0].nodes);
      else put([text]);
    }
    return { follow, wait, fit, showText, clear() { seq++; waiting = false; el('#capTxt').replaceChildren(); } };
  })();

  // ── 5. 언제 넣고 언제 꺼내나
  function check() {
    clearTimeout(tid);
    const hold = !!(typeof replayState !== 'undefined' && replayState && (replayState.paused || replayState.seeking));
    const talk = speaking();
    if (on && !enabled()) move(false);                          // 말하는 도중 설정에서 껐다
    if (talk && (now?.began || hold)) {
      if (!on && composing()) held = true;                      // 글을 쓰고 있던 학생에게서 입력창을 빼앗지 않는다
      if (!on && !held && usable() && !windows() && !handsOn()) enter();
    } else if (!talk && !(on && handsOn())) { if (on) move(false); now = null; held = false; }
    B().classList.toggle('bb-can', !!((now?.began || hold) && talk && !on && usable()));
    if (now || on || hold) tid = root.setTimeout(check, 300);
  }
  function enter() {
    if (touch() && doc.activeElement === el('#msg')) el('#msg').blur();             // 폰: 자판이 칠판을 가리지 않게
    line.clear(); move(true); if (now?.began) line.follow();
  }
  // 새 말이 시작된다 (index.html startSpeech가 부른다). 소리가 실제로 나기 시작할 때 채팅을 넣고 자막을 띄운다
  function speak(sp, my) {
    const T = sp.talk, me = now = { T, my, began: !!now?.began && now.my === my };
    sp.started.then(() => { if (now !== me || my !== gen) return; me.began = true; if (on) line.follow(); check(); });
    sp.finished.then(() => { if (now === me) soon(); });
  }
  const soon = () => { clearTimeout(tid); tid = root.setTimeout(check, 160); };     // 끝난 직후 바로 다음 것이 이어지면 들락날락하지 않게 조금 두었다 본다
  // 다음 답을 기다리는 안내(index.html drawWait). 학생이 누를 단추가 나올 만큼 오래 걸리면 채팅을 꺼내 보여 준다
  function wait(v) {
    if (!on || !now) return;
    if (v.why && !handsOn()) { now.began = false; move(false); return; }
    line.wait(v);
  }
  // 학생이 채팅을 꺼낸다. 설명은 멈추지 않는다
  function openChat(focus = false) { if (!on) return; held = true; move(false); if (focus) el('#msg').focus({ preventScroll: true }); check(); }
  function closeSpeed() { const m = el('#speedMenu'); if (m && el('#capBar').contains(m)) { m.hidden = true; el('#capSpeed').classList.remove('on'); el('#f').append(m); } }
  function reading() { const t = {}; reads.add(t); return () => { if (reads.delete(t)) soon(); }; }
  function reset() { if (on) move(false, true); finish(); now = null; held = false; check(); }          // 다른 수업으로 바뀐다: 움직임 없이 바로

  function bind() {
    el('#capChat').onclick = () => openChat(true);
    el('#capMute').onclick = () => setMute(!prefs.mute);
    el('#capStop').onclick = () => (busy ? stop() : interrupt());
    el('#capSpeed').onclick = () => openSpeed(el('#capSpeed'));
    el('#bigBtn').onclick = () => { held = false; if (speaking() && usable()) enter(); check(); };
    // 칠판에 가려진 입력창에 글을 치기 시작하거나 탭 키로 채팅에 들어가면 채팅이 나온다
    el('#msg').addEventListener('input', () => { if (on && el('#msg').value) openChat(); });
    el('#msg').addEventListener('compositionstart', () => openChat());
    el('#chat').addEventListener('focusin', () => { if (on) openChat(); });
    const board = t => t?.closest?.('#boardStage, #wbViewport');
    el('#boardPane').addEventListener('pointerdown', e => { if (board(e.target)) hands.set(e.pointerId, performance.now()); }, true);
    for (const t of ['pointerup', 'pointercancel']) root.addEventListener(t, e => { if (hands.delete(e.pointerId)) handAt = performance.now() + (e.pointerType === 'pen' ? 1500 : 600); }, true);
    // 확대된 칠판 양옆 빈 종이에서 굴려도 판서가 움직이게
    el('#boardStage').addEventListener('wheel', e => { handAt = Math.max(handAt, performance.now() + 500); if (e.target === el('#boardStage') && !e.ctrlKey) BoardPages.root().scrollTop += e.deltaY / scale(); }, { passive: true });
    new ResizeObserver(relay).observe(el('#boardPane'));
    if (el('#repBar')) new ResizeObserver(() => {
      B().style.setProperty('--repH', `${repH()}px`);
      relay();
    }).observe(el('#repBar'));
  }

  return { ...pure, bind, speak, wait, check, soon, reading, openChat, reset, scale, relay, speaking, enabled, setCaption: t => line.showText(t), get on() { return on; } };
});
