// 사라지지 않는 칠판: 선생님이 칠판을 비울 때(clear) 지우지 않고 새 쪽으로 넘기고, 앞 쪽은 판서·펜 글씨·수업 지도까지 그대로 간직한다.
// - 지금 쪽(선생님이 쓰는 쪽)은 예전 그대로 #board · lesson.board · lesson.inkStrokes. 앞 쪽들은 lesson.pages에 쓴 순서대로 넣는다.
//   (예전 수업은 '한 쪽짜리'로 그대로 열리고, 예전 코드로 되돌려도 마지막 쪽은 열린다)
// - 앞 쪽은 #pastBoard에 펼쳐 #board 위를 덮는다. 지금 쪽은 그 밑에서 계속 써진다.
// - 수식은 원래 TeX만 남기고 접어서 저장한다(한 쪽 수만 자 → 수천 자). 펼칠 때 똑같이 다시 그린다.
// index.html의 전역($, lesson, gen, boardInkEngine …)은 부를 때만 쓴다. 이 파일이 index.html 스크립트보다 먼저 읽힌다.
(function () {
  'use strict';
  const NOW = -1;                 // '지금 쪽'
  let at = NOW;                   // 보고 있는 쪽: lesson.pages의 번호, 또는 NOW
  let byHand = false;             // 학생이 직접 넘겨 보는 중 → 선생님이 새로 써도 화면을 끌고 가지 않는다
  let target = NOW;               // 이번 명령이 그려질 쪽
  let askNext = null, askPid = null;   // 앞 쪽을 골라서 물은 질문: 그 답을 하는 동안 그 쪽의 카드를 먼저 찾는다
  let view = null, pastInk = null, scale = 1, kept = false, dirty = false, flipSeq = 0;
  let rp = null;                  // 다시 재생 중인 쪽 { k, key, n }
  const undoKeep = new WeakMap(); // 쪽 → 되돌리기 기록 (이 창에서만)
  const pagesOf = l => l?.pages ?? [];
  const liveKey = () => String(lesson.id);
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const limit = (p, ms) => Promise.race([Promise.resolve(p).catch(() => {}), sleep(ms)]);

  // ── 저장할 때 접고, 펼칠 때 다시 그리기
  const texMemo = new Map();
  function texHtml(t, d) {
    const key = (d ? 'D' : 'i') + t;
    if (!texMemo.has(key)) {
      const box = document.createElement('div');
      katex.render(t, box, { displayMode: d, throwOnError: false });
      if (texMemo.size > 500) texMemo.clear();
      texMemo.set(key, box.querySelector('.katex')?.outerHTML ?? '');
    }
    return texMemo.get(key);
  }
  function pack(html) {
    html = String(html ?? '');
    if (!window.katex || !html.includes('class="katex')) return html;
    const t = document.createElement('template');
    t.innerHTML = html;
    for (const k of t.content.querySelectorAll('.katex')) {
      const tex = k.querySelector('annotation[encoding="application/x-tex"]')?.textContent;
      if (tex == null) continue;
      const d = !!k.parentElement?.classList.contains('katex-display'), st = k.getAttribute('style');
      k.removeAttribute('style');
      let same = false;
      try { same = k.outerHTML === texHtml(tex, d); } catch {}   // 다시 그려도 똑같을 때만 접는다
      if (!same) { if (st) k.setAttribute('style', st); continue; }
      const i = document.createElement('i');
      i.className = 'tx'; i.dataset.t = tex;
      if (d) i.dataset.d = '1';
      if (st) i.dataset.s = st;
      k.replaceWith(i);
    }
    return t.innerHTML;
  }
  function unpack(root) {
    for (const i of root.querySelectorAll('i.tx')) {
      const t = document.createElement('template');
      try { t.innerHTML = texHtml(i.dataset.t, i.dataset.d === '1'); } catch {}
      const k = t.content.firstElementChild;
      if (!k) { i.textContent = i.dataset.t; continue; }
      if (i.dataset.s) k.setAttribute('style', i.dataset.s);
      i.replaceWith(k);
    }
  }
  const htmlOf = el => el.innerHTML.replace(/ fk-wait\b/g, '').replace(/ href="blob:[^"]*"/g, '');

  // 쪽 하나를 펼칠 판 (앞 쪽 보기 · 넘기는 모습 · 인쇄가 같이 쓴다). 모양은 index.html의 #board와 같은 규칙
  function newSheet() {
    const el = (tag, cls) => { const n = document.createElement(tag); n.className = cls; return n; };
    const ann = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    ann.setAttribute('class', 'ps-ann');
    const s = { fit: el('div', 'ps-fit'), sheet: el('div', 'ps-sheet'), map: el('div', 'ps-map'), main: el('div', 'col ps-main'), side: el('div', 'col ps-side'), ann, ink: el('canvas', 'ps-ink') };
    s.sheet.append(s.map, s.main, s.side, s.ann, s.ink);
    s.fit.append(s.sheet);
    return s;
  }
  function fill(s, p) {
    s.map.innerHTML = p.roadmap ?? ''; s.map.hidden = p.roadmapHidden ?? !s.map.innerHTML.trim();
    s.main.innerHTML = p.main ?? ''; s.side.innerHTML = p.side ?? ''; s.ann.innerHTML = p.ann ?? '';
    unpack(s.sheet);
    window.FigKit?.heal(s.sheet);
    window.BoardKit?.heal?.(s.sheet);
    window.StageKit?.hydrate?.(s.sheet);
    setPin(s.side, p.sideTop);
    fillPhotos(s.sheet);
  }
  // 펜 글씨·동그라미가 있는 쪽은 쓴 자리가 어긋나지 않게 쓸 때의 폭 그대로 놓고 통째로 줄인다. 없으면 지금 화면 폭에 맞춰 다시 흐른다
  const fixedLook = p => !!(p.w?.[1] && (p.ink?.length || p.ann));
  const fitItems = root => root.querySelectorAll('.item').forEach(n => window.BoardKit?.fitBoard(n));

  // 획 좌표는 '펜 캔버스 크기에 대한 비율'이라, 캔버스 크기가 다르면 자리를 다시 계산한다
  function rescaled(list, sx, sy) {
    const out = boardInkEngine._cloneStrokes(list ?? []);
    if (sx === 1 && sy === 1) return out;
    for (const s of out) {
      for (const p of s.points) { p.x *= sx; p.y *= sy; }
      const n = s.snapped;
      if (n?.kind === 'ellipse') { n.cx *= sx; n.cy *= sy; n.rx *= sx; n.ry *= sy; }
      if (n?.kind === 'line') { n.x1 *= sx; n.x2 *= sx; n.y1 *= sy; n.y2 *= sy; }
    }
    return out;
  }

  // ── 옆판(그림·공식)을 본판 식 옆에 붙여 두기. 옆판이 화면보다 길면 지금 쓰거나 짚는 카드가 보이는 자리에 붙는다
  const onBook = () => !!window.BookBoard?.on;      // 칠판이 교재 쪽 위에 얹혀 있다: 쪽 넘기기·옆판은 bookboard.js가 맡는다
  const twoCols = side => !onBook() && !!side.firstElementChild && getComputedStyle(side).display !== 'contents';
  function setPin(side, v) {      // 붙박기: 옆판에 펜 글씨나 동그라미가 생기면 글씨와 그림이 떨어지지 않게 그 자리에 세운다
    side.classList.toggle('pinned', v != null);
    if (v != null) { side.dataset.pin = v; side.style.setProperty('--pin', `${v}px`); }
    else { delete side.dataset.pin; side.style.removeProperty('--pin'); }
  }
  const pinOf = side => (side.dataset.pin != null ? +side.dataset.pin : null);
  function pinSide() {
    const s = $('#side');
    if (pinOf(s) == null && twoCols(s)) setPin(s, Math.max(0, Math.round(s.offsetTop - $('#main').offsetTop)));
  }
  function showSide(el, board = $('#board'), side = $('#side')) {
    if (!twoCols(side)) return;
    const room = board.clientHeight - side.offsetHeight - 24;
    let t = 6;
    if (room < 6) {
      const old = parseFloat(side.style.getPropertyValue('--side-top')), cur = Number.isFinite(old) ? old : 6;
      const top = el?.offsetTop ?? 0, hi = 6 - top, lo = board.clientHeight - 24 - top - (el?.offsetHeight ?? 0);
      t = Math.min(6, Math.max(room, el ? (lo > hi ? Math.max(hi, Math.min(lo, cur)) : hi) : cur));
    }
    side.style.setProperty('--side-top', `${Math.round(t)}px`);
  }
  function inkMoved() {           // 지금 쪽에 획이 생겼다: 옆판 위에 썼으면 붙박는다
    const s = $('#side');
    if (rp || pinOf(s) != null || !twoCols(s)) return;
    const st = boardInkEngine?.pages.get(liveKey())?.strokes.at(-1), W = boardInkCssSize()[0], x0 = s.offsetLeft - 6;
    if (st && (st.points.some(p => p.x * W > x0) || (st.snapped?.cx ?? 0) * W > x0)) pinSide();
  }

  // ── 기록 속 명령 번호: 같은 이름(id)이 여러 쪽에 있어도 어느 쪽 것인지 가리려고, 쪽마다 어디까지였는지(upto) 적어 둔다
  const isCmd = ln => /^\s*\{.*"cmd"\s*:/.test(ln);
  function eachCmd(fn, msgs = Infinity) {
    let n = 0;
    (lesson?.history ?? []).forEach((m, i) => {
      if (i < msgs && m.role === 'model') for (const p of m.parts ?? []) for (const ln of String(p.text ?? '').split('\n')) if (isCmd(ln)) fn(ln, n++);
    });
    if (msgs === Infinity) for (const ln of cur) if (isCmd(ln)) fn(ln, n++);
    return n;
  }
  const countCmds = msgs => eachCmd(() => {}, msgs);
  const pageAtCmd = n => { if (onBook()) return NOW; const k = pagesOf(lesson).findIndex(p => p.upto != null && n < p.upto); return k < 0 ? NOW : k; };
  const DEFINES = new Set(['problem', 'write', 'latex', 'figure', 'svg', 'graph', 'graph3d', 'table', 'passage', 'diagram', 'cloze', 'codeboard', 'excelboard', 'ledger', 'langboard', 'econ', 'piano']);
  // 그 쪽의 카드 id → 처음 그릴 때 받은 명령 + adds: 나중에(다른 쪽에 가서도) 덧그린 명령
  function cmdMap(k = at) {
    const ps = pagesOf(lesson), m = new Map(), p = k === NOW ? null : ps[k], again = new Set();
    const before = onBook() ? 0 : (k === NOW ? ps : ps.slice(0, k)).map(q => q.upto).filter(v => v != null).at(-1) ?? 0;
    const lo = p && p.upto == null ? Infinity : before, hi = p?.upto ?? Infinity;
    eachCmd((ln, n) => {
      if (n < lo) return;
      try {
        const o = JSON.parse(ln), id = String(o?.id ?? '');
        if (!id) return;
        if (DEFINES.has(o.cmd)) { if (n < hi) m.set(id, { ...o, adds: [] }); else again.add(id); }
        else if (/^(graph_add|graph3d_add|mark|view3d|passage_mark|diagram_step|cloze_reveal|code_step|excel_step|ledger_add|econ_shift)$/.test(o.cmd) && !again.has(id)) m.get(id)?.adds.push(o);
      } catch {}
    });
    return m;
  }

  // ── 새 쪽으로 넘기기 (clear)
  function titleOf(main, side, map) {
    const all = [...main.querySelectorAll('.item'), ...side.querySelectorAll('.item')], el = main.querySelector('h2, h3') || all.find(n => !n.classList.contains('prob') && n.textContent.trim()) || all.find(n => n.textContent.trim());   // 따라온 문제보다 그 쪽에서 쓴 것
    const pretty = s => fallbackPrettyMath(String(s).replace(/\$/g, '').replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '$1/$2')).replace(/\\(displaystyle|left|right|quad|[,;! ])/g, ' ').replace(/\\text\{([^}]*)\}/g, '$1')
      .replace(/\\([a-zA-Z]+)/g, '$1').replace(/[{}\\]/g, '').replace(/\s+/g, ' ').trim();
    let t = el ? pretty(TutorMathText(el).split('\n').find(x => x.trim()) ?? '') : '';
    if (!t) t = pretty((map.querySelector('.rm-step.active') ?? [...map.querySelectorAll('.rm-step')].at(-1))?.dataset.raw ?? '');
    return t.length > 34 ? t.slice(0, 33) + '…' : t;
  }
  const lastW = [0, 0];
  function widths() {             // 칠판이 가려져 있으면(교재 탭 등) 마지막으로 잰 폭
    const a = $('#boardFit').clientWidth, b = $('#board').clientWidth;
    if (a && b) { lastW[0] = a; lastW[1] = b; }
    return lastW[1] ? [...lastW] : undefined;
  }
  function livePage() {
    const s = snapshot(), eng = boardInkEngine;
    return { pid: lesson.pid ?? 1, t: titleOf($('#main'), $('#side'), $('#roadmap')), main: s.main, side: s.side, ann: s.ann, roadmap: s.roadmap, roadmapHidden: s.roadmapHidden,
      ...(s.sideTop != null ? { sideTop: s.sideTop } : {}),
      ink: eng ? eng._cloneStrokes(eng.pages.get(liveKey())?.strokes ?? []) : [], inkSize: boardInkCssSize(), w: widths(), upto: countCmds() };
  }
  const packed = p => ({ ...p, main: pack(p.main), side: pack(p.side) });
  function keepLive() {
    const l = lesson, p = packed(livePage()), rec = boardInkEngine?.pages.get(liveKey());
    if (rec) undoKeep.set(p, { undo: rec.undoStack, redo: rec.redoStack });
    (l.pages ??= []).push(p);
    l.pid = Math.max(...l.pages.map(q => q.pid)) + 1;
  }
  // 넘어가는 종이: 지금 판서를 그대로 떠서 왼쪽으로 넘긴다 (밑에는 빈 새 쪽)
  function ghost() {
    const b = $('#board'), W = b.clientWidth, H = b.clientHeight;
    if (!W || !H || at !== NOW || calm() || document.hidden) return null;
    const g = document.createElement('div'), s = newSheet(), y = b.scrollTop, c = $('#boardInk');
    g.className = 'pg-ghost';
    s.sheet.style.width = `${W}px`; s.sheet.style.marginTop = `${-y}px`;
    s.map.innerHTML = $('#roadmap').innerHTML; s.map.hidden = $('#roadmap').hidden;
    setPin(s.side, pinOf($('#side')));
    s.side.style.setProperty('--side-top', $('#side').style.getPropertyValue('--side-top') || '6px');
    if (c.width && boardInkEngine?.hasInk()) {
      const k = c.width / (c.clientWidth || W);
      s.ink.width = Math.round(W * k); s.ink.height = Math.round(H * k);
      Object.assign(s.ink.style, { top: `${y}px`, width: `${W}px`, height: `${H}px` });
      try { s.ink.getContext('2d').drawImage(c, 0, y * k, W * k, H * k, 0, 0, W * k, H * k); } catch {}
    } else s.ink.remove();
    s.main.append(...$('#main').childNodes); s.side.append(...$('#side').childNodes); s.ann.append(...$('#ann').childNodes);
    g.append(s.fit);
    $('#boardFit').append(g);
    return g;
  }
  function wipe(stay = null) {       // stay: 아직 풀고 있는 문제는 새 쪽에도 붙어 있다 (probkit.js carry)
    const map = $('#roadmap'), side = $('#side');
    $('#main').replaceChildren(...(stay ? [stay] : [])); side.replaceChildren(); $('#ann').replaceChildren();
    setPin(side, null); side.style.removeProperty('--side-top');
    // 아직 끝나지 않은 수업 지도는 새 쪽에도 이어서 보인다. 다 끝난 지도는 앞 쪽에만 남는다
    if (!map.querySelector('.rm-step.active')) { map.replaceChildren(); map.hidden = true; }
    $('#board').scrollTop = 0;
  }
  async function turn() {
    if (!byHand) await go(NOW);
    const my = gen, b = $('#board'), eng = boardInkEngine;
    const blank = !b.querySelector('.item:not(.carried)') && (rp || !eng?.hasInk(liveKey())), stay = window.ProbKit?.carry() ?? null;
    if (blank) { wipe(stay); window.ProbKit?.settle(stay); return; }                                                    // 아무것도 안 쓴 쪽은 남기지 않는다
    if (!rp) for (let i = 0; i < 40 && eng?.drawing; i++) await sleep(100);           // 학생이 한 획 긋는 중이면 떼고 나서 넘긴다
    if (my !== gen) return;
    if (!rp) keepLive();
    const g = ghost();
    wipe(stay);
    if (rp) replayNext();
    else if (eng) { eng.pages.delete(liveKey()); eng.setPage(liveKey()); }             // 새 쪽은 빈 펜 글씨로 시작 (여기서 저장도 된다)
    window.ProbKit?.settle(stay);
    resizeBoardInk(); sync();
    if (g) {
      await limit(g.animate([{ transform: 'none' }, { transform: 'translateX(-104%)' }], { duration: 420, easing: 'cubic-bezier(.45,.05,.25,1)', fill: 'forwards' }).finished, 900);
      g.remove();
    }
    if (my === gen) await sleep((g ? 200 : 500) * pace());
  }
  function turnInstant() {
    window.Rhythm?.Hand?.drop?.();
    const b = $('#board'), stay = window.ProbKit?.carry() ?? null;
    const blank = !b.querySelector('.item:not(.carried)');
    if (blank) { wipe(stay); window.ProbKit?.settle(stay); return; }
    wipe(stay);
    if (rp) replayNext();
    window.ProbKit?.settle(stay);
  }

  // 받아 둔 답을 한꺼번에 다시 그릴 때: turn과 똑같이 앞 쪽을 간직하되 움직임 없이 넘긴다. upto: 기록에서 이 쪽이 끝난 명령 번호. 쪽이 넘어갔으면 true
  function turnKeep(upto) {
    window.Rhythm?.Hand?.drop?.();
    resizeBoardInk();
    const eng = boardInkEngine, blank = !$('#board').querySelector('.item:not(.carried)') && !eng?.hasInk(liveKey()), stay = window.ProbKit?.carry() ?? null;
    if (!blank) { keepLive(); lesson.pages.at(-1).upto = upto; }
    wipe(stay);
    if (!blank && eng) { eng.pages.delete(liveKey()); eng.setPage(liveKey()); }
    window.ProbKit?.settle(stay);
    resizeBoardInk(); sync();
    return !blank;
  }

  // ── 앞 쪽 펼쳐 보기
  function ensureView() {
    if (view) return view;
    const v = $('#pastBoard');
    view = newSheet();
    view.box = document.createElement('div'); view.box.className = 'ps-box';
    view.box.append(view.fit); v.append(view.box);
    if (window.StudyInk) {
      pastInk = new StudyInk.StudyInkEngine(view.ink, { onInkChange: () => { syncInkUi(); save(); }, onAutoToolChange: t => applyPenTool(t), onSwipe: step });
      // 펜은 하나다: 도구·색·굵기는 지금 쪽 펜과 늘 같다
      for (const k of ['tool', 'lastDrawTool', 'lastEraserTool', 'penColor', 'hlColor', 'sizePreset', 'toolWidths'])
        Object.defineProperty(pastInk, k, { get: () => boardInkEngine[k], set: x => { boardInkEngine[k] = x; } });
      pastInk.updateCursor();
    }
    new ResizeObserver(() => { if (at !== NOW) sizeInk(); }).observe(view.sheet);       // 글꼴·사진이 늦게 와서 길이가 바뀔 때
    let w = 0;
    new ResizeObserver(() => { const x = v.clientWidth; if (at !== NOW && x && Math.abs(x - w) > 2) { w = x; place(); } }).observe(v);
    return view;
  }
  const canvasSize = () => [+view.ink.dataset.cw || view.ink.width, +view.ink.dataset.ch || view.ink.height];
  function sizeInk() {
    const c = view.ink, s = view.sheet, w = Math.max(320, s.offsetWidth), h = Math.max(320, s.offsetHeight);
    if (!s.offsetWidth) return;
    const ds = Math.max(1, (window.StudyInk?.inkCanvasScale?.(w * scale, h * scale) ?? 1) * scale), [ow, oh] = canvasSize(), pw = Math.round(w * ds), ph = Math.round(h * ds);
    if (view.box.dataset.k) view.box.style.height = `${Math.ceil(s.offsetHeight * scale)}px`;
    if (ow === w && oh === h && c.width === pw && c.height === ph) return;
    if (ow !== w || oh !== h) pastInk?.rescale(ow / w, oh / h);
    c.width = pw; c.height = ph; c.dataset.cw = w; c.dataset.ch = h;
    c.style.width = `${w}px`; c.style.height = `${h}px`;
    pastInk?.redraw();
  }
  function place() {
    const p = pagesOf(lesson)[at], v = $('#pastBoard'), W = v.clientWidth;
    if (!p || !W) return;
    kept = fixedLook(p) && Math.abs(p.w[1] - W) > 4;
    scale = kept ? Math.max(0.5, Math.min(1.25, W / p.w[1])) : 1;
    view.fit.style.cssText = kept ? `width:${p.w[0]}px;transform:scale(${scale.toFixed(4)})` : '';
    view.sheet.style.width = kept ? `${p.w[1]}px` : '';
    view.sheet.style.minHeight = `${Math.floor(v.clientHeight / scale)}px`;
    view.box.style.cssText = kept ? `width:${Math.ceil(p.w[1] * scale)}px` : '';
    if (kept) view.box.dataset.k = '1'; else delete view.box.dataset.k;
    if (!kept) fitItems(view.sheet);
    showSide(null, v, view.side);
    sizeInk();
  }
  function openPage(k) {
    const p = pagesOf(lesson)[k], v = $('#pastBoard');
    ensureView();
    v.querySelectorAll('.ask-mark, .hand-wash, .pencil').forEach(n => n.remove());
    fill(view, p);
    dirty = false;
    v.hidden = false; v.scrollTop = 0; v.scrollLeft = 0;
    if (pastInk) {
      pastInk.cancelActiveStroke(); pastInk.stopPan();
      const u = undoKeep.get(p);
      // 저장할 때의 캔버스 크기로 맞춰 두면, 아래 sizeInk가 지금 크기에 맞춰 제자리로 옮긴다
      const [cw, ch] = p.inkSize ?? [1, 1];
      Object.assign(view.ink, { width: Math.max(1, cw), height: Math.max(1, ch) });
      view.ink.dataset.cw = cw; view.ink.dataset.ch = ch;
      pastInk.pages.clear();
      pastInk.pageKey = String(p.pid);
      pastInk.pages.set(pastInk.pageKey, { strokes: pastInk._cloneStrokes(p.ink ?? []), undoStack: u?.undo ?? [], redoStack: u?.redo ?? [] });
    }
    place();
    pastInk?.redraw();     // 크기가 저장할 때와 똑같으면 sizeInk가 그냥 돌아가 펜 글씨가 안 그려졌다 (화면 배율 1인 PC)
    document.fonts?.ready.then(() => { if (at === k && !kept) { fitItems(view.sheet); sizeInk(); } });
  }
  // 보던 앞 쪽에 새로 쓴 것(펜 글씨, 선생님이 덧그린 표시)을 그 쪽에 적어 둔다
  function flush(l = lesson) {
    if (rp && rp.k !== NOW) {
      const p = pagesOf(l)[rp.k], st = boardInkEngine?.pages.get(rp.key)?.strokes;
      if (p && st && st.length !== rp.n) { p.ink = boardInkEngine._cloneStrokes(st); p.inkSize = boardInkCssSize(); p.w = widths(); rp.n = st.length; }
    }
    const p = at === NOW || !view ? null : pagesOf(l)[at];
    if (!p) return;
    const rec = pastInk?.pages.get(String(p.pid));
    if (rec && (rec.strokes.length || p.ink?.length)) {
      if (rec.strokes.length && !kept) p.w = [$('#boardFit').clientWidth || p.w?.[0], $('#pastBoard').clientWidth || p.w?.[1]];
      p.ink = pastInk._cloneStrokes(rec.strokes); p.inkSize = canvasSize();
      undoKeep.set(p, { undo: rec.undoStack, redo: rec.redoStack });
    }
    if (dirty) { p.main = pack(htmlOf(view.main)); p.side = pack(htmlOf(view.side)); p.ann = view.ann.innerHTML; }
  }
  const total = () => pagesOf(lesson).length + 1;
  const base = () => (rp && rp.k !== NOW ? rp.k : total() - 1);    // 밑에 깔린 #board가 보여 주는 쪽
  const shownAt = () => (at === NOW ? base() : at);
  async function go(k, { hand = false, quick = false } = {}) {
    const n = pagesOf(lesson).length, from = shownAt();
    if (k !== NOW && (k >= n || k < 0)) k = NOW;
    if (hand) byHand = k !== NOW;
    if (k === at) return sync();
    flush();
    if ($('#askLayer')) endAskRegion();
    hideAskPop();
    const v = $('#pastBoard'), seq = ++flipSeq;
    at = k;
    v.getAnimations().forEach(a => a.cancel());
    const dir = shownAt() >= from ? 1 : -1, still = quick || calm() || !$('#boardPane').clientWidth;
    if (k === NOW) byHand = false; else openPage(k);
    v.classList.toggle('leaving', k === NOW);
    sync(); syncInkUi();
    if (!still) {
      const far = `translateX(${dir * 26}%)`, away = `translateX(${-dir * 30}%)`;
      const a = k === NOW ? v.animate([{ transform: 'none', opacity: 1 }, { transform: away, opacity: 0 }], { duration: 200, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' })
        : v.animate([{ transform: far, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 220, easing: 'cubic-bezier(.2,.8,.3,1)' });
      await limit(a.finished, 500);
      if (seq === flipSeq) a.cancel();
    }
    if (seq === flipSeq && at === NOW) close();
  }
  function close() {
    const v = $('#pastBoard');
    v.hidden = true; v.classList.remove('leaving');
    if (view) for (const n of [view.map, view.main, view.side, view.ann]) n.replaceChildren();
  }
  function step(d) {
    const t = shownAt() + d;
    if (t < 0 || t >= total()) return false;
    go(t === base() ? NOW : t, { hand: true });
    return true;
  }
  function reset() {              // 다른 수업을 펼치거나 칠판을 되돌릴 때 (저장은 부르는 쪽이 이미 했다)
    flipSeq++; at = NOW; byHand = false; dirty = false; askPid = askNext = null; rp = null; target = NOW;
    $('#pastBoard')?.getAnimations?.().forEach(a => a.cancel());
    close(); sync();
  }

  // ── 선생님(AI) 명령: 알맞은 쪽을 먼저 펼친다
  const REF = new Set(['point', 'highlight', 'circle', 'strike', 'svg_add', 'graph_add', 'graph3d_add', 'view3d', 'mark']);
  const QUIET = new Set(['roadmap', 'result']);
  const idAttr = id => `id="b-${String(id).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`;
  const holds = (p, id) => (p.main + p.side).includes(idAttr(id));
  function locate(id) {
    const ps = pagesOf(lesson), a = askPid == null ? -1 : ps.findIndex(p => p.pid === askPid);
    if (a >= 0 && holds(ps[a], id)) return a;
    if (find($('#board'), id)) return NOW;
    for (let k = ps.length - 1; k >= 0; k--) if (holds(ps[k], id)) return k;
    return null;
  }
  const find = (root, id) => root?.querySelector(['id', 'data-id'].map(k => `[${k}=${JSON.stringify('b-' + id)}]`)) ?? null;   // data-id: 같은 답을 또 쓰려다 상자만 두른 줄의 둘째 이름
  function item(id) {             // 이번 명령이 가리키는 카드
    if (onBook()) return BookBoard.find(id);
    const past = at !== NOW && view ? find(view.sheet, id) : null;
    return target !== NOW ? past ?? find($('#board'), id) : find($('#board'), id) ?? past;
  }
  // 앞 쪽을 고치기 전 모습을 이번 질문 자리에 적어 둔다 → '다시 설명'·'수정'으로 되돌리면 앞 쪽도 되돌아간다
  function remember(p) {
    const i = Math.max(-1, ...Object.keys(lesson.marks ?? {}).map(Number)), m = lesson.marks?.[i];
    if (m) (m.was ??= {})[p.pid] ??= { main: p.main, side: p.side, ann: p.ann };
  }
  // 그리기 직전에 부른다. false면 이번 명령은 그리지 않는다
  async function ready(c) {
    if (onBook()) { target = NOW; return BookBoard.ready(c); }      // 다른 교재 쪽에 쓸 차례면 그 쪽을 먼저 펼친다
    if (REF.has(c.cmd)) {
      const k = locate(c.id);
      if (k == null || k === NOW) {
        if (k === NOW && !byHand) await go(NOW);
        target = NOW;
        const el = find($('#side'), c.id);
        if (el) showSide(el);
        return true;
      }
      if (rp && c.cmd !== 'point' && c.cmd !== 'highlight') { await go(k); return false; }   // 다시 재생: 앞 쪽 그림에는 표시가 이미 다 있다
      if (c.cmd !== 'point' && !rp) remember(pagesOf(lesson)[k]);
      await go(k);
      target = k;
      if (at === k && c.cmd !== 'point') dirty = true;
      return at === k;
    }
    target = NOW;
    if (!QUIET.has(c.cmd) && !byHand) await go(NOW);
    return true;
  }
  // 예전 답을 다시 재생할 때: 기록의 n번째 명령이 쓰인 쪽을 펼치고 그 카드를 준다
  async function revisit(id, n) {
    if (onBook()) return BookBoard.revisit(id);
    const k = pageAtCmd(n);
    await go(k);
    target = k;
    return item(id);
  }
  // 기록의 n번째 명령이 쓴 카드가 지금 쪽에 있으면 준다 (쪽을 넘기지는 않는다)
  const mine = (id, n) => (id && onBook() ? BookBoard.find(id) : id && at === NOW && pageAtCmd(n) === NOW ? find($('#board'), id) : null);
  // 카드가 놓인 판: 연필·레이저·동그라미 자리를 잴 때 쓴다. k: 화면에 보이는 비율(앞 쪽을 줄여 보여 주는 비율 × 말하는 동안 칠판을 키운 배율), kept: 줄여 보여 주는 앞 쪽
  function stage(el) {
    const z = window.BigBoard?.scale() ?? 1;
    return view && at !== NOW && view.sheet.contains(el) ? { bd: view.sheet, ann: view.ann, k: scale * z, kept: scale !== 1 } : { bd: $('#board'), ann: $('#ann'), k: z, kept: false };
  }

  // ── 다시 재생: 그 답을 시작할 때의 쪽부터 다시 넘긴다. 간직한 쪽들은 건드리지 않는다
  function replayInk() {
    const eng = boardInkEngine, p = rp.k === NOW ? null : pagesOf(lesson)[rp.k];
    if (!eng) return;
    rp.key = p ? 'r' + p.pid : liveKey();
    if (p) {
      const [cw, ch] = boardInkCssSize(), [w, h] = p.inkSize ?? [cw, ch];
      eng.pages.set(rp.key, { strokes: rescaled(p.ink, w / cw, h / ch), undoStack: [], redoStack: [] });
      rp.n = p.ink?.length ?? 0;
    }
    eng.setPage(rp.key);
  }
  function replayFrom(m) {
    if (rp) flush();
    byHand = false;
    go(NOW, { quick: true });
    const k = pagesOf(lesson).findIndex(p => p.pid === (m?.pid ?? 1));
    rp = { k: k < 0 ? NOW : k, key: '', n: 0 };
    replayInk(); sync();
  }
  function replayNext() {
    flush();
    rp.k = rp.k === NOW || rp.k + 1 >= pagesOf(lesson).length ? NOW : rp.k + 1;
    replayInk();
  }
  function replayEnd() {
    if (!rp) return;
    flush(); rp = null;
    const eng = boardInkEngine;
    if (eng) { eng.setPage(liveKey()); for (const k of [...eng.pages.keys()]) if (k !== liveKey()) eng.pages.delete(k); }
    sync();
  }

  // ── 되돌리기(수정·다시 설명): i번째 질문을 하던 쪽으로. 그 뒤에 넘긴 쪽은 없애되, 학생이 펜으로 쓴 쪽은 남긴다
  function rewind(l, i) {
    const marks = l.marks ?? {};
    for (const j of Object.keys(marks).map(Number).filter(j => j >= i).sort((a, b) => b - a))
      for (const [pid, was] of Object.entries(marks[j]?.was ?? {})) { const p = pagesOf(l).find(q => q.pid === +pid); if (p) Object.assign(p, was); }
    const ps = pagesOf(l), k = ps.findIndex(p => p.pid === (marks[i]?.pid ?? 1));
    if (k < 0) return;
    const b = l.board ?? {}, back = ps[k];
    const live = l.inkStrokes?.length ? packed({ pid: l.pid, t: titleOf($('#main'), $('#side'), $('#roadmap')), main: b.main ?? '', side: b.side ?? '', ann: b.ann ?? '', roadmap: b.roadmap, roadmapHidden: b.roadmapHidden, ink: l.inkStrokes, inkSize: l.inkSize, w: widths() }) : null;
    l.pages = [...ps.slice(0, k), ...[...ps.slice(k + 1), live].filter(p => p?.ink?.length).map(p => ({ ...p, upto: null }))];
    l.inkStrokes = back.ink ?? []; l.inkSize = back.inkSize; l.pid = back.pid;
  }

  // ── 쪽 번호 · 넘기기 단추 (두 쪽부터 보인다)
  function sync() {
    const bar = $('#pageBar');
    if (!bar) return;
    const n = total(), i = shownAt();
    bar.hidden = n < 2;
    document.body.classList.toggle('many-pages', n > 1);
    $('#pgCur').textContent = i + 1; $('#pgAll').textContent = n;
    $('#pgNum').setAttribute('aria-label', `${n}쪽 중 ${i + 1}쪽. 누르면 쪽 목록`);
    $('#pgPrev').disabled = i <= 0; $('#pgNext').disabled = i >= n - 1;
    const back = $('#pgNow');
    back.hidden = at === NOW || (busy && !byHand);
    back.textContent = busy ? '선생님 따라가기' : '지금 쪽으로';
    if (!$('#pageMenu').hidden) renderMenu();
  }
  function renderMenu() {
    const i = shownAt(), names = [...pagesOf(lesson).map(p => p.t), titleOf($('#main'), $('#side'), $('#roadmap'))];
    $('#pageMenu').replaceChildren(...names.map((t, k) => {
      const b = document.createElement('button'), no = document.createElement('b'), tx = document.createElement('span');
      b.type = 'button'; b.className = 'pm-item pg-item' + (k === i ? ' on' : '');
      no.textContent = `${k + 1}쪽`; tx.textContent = t || (k === names.length - 1 ? '빈 쪽' : '판서');
      b.append(no, tx);
      if (k === names.length - 1) { const s = document.createElement('small'); s.textContent = '지금'; b.append(s); }
      b.onclick = () => { closeMenus(); go(k === base() ? NOW : k, { hand: true }); };
      return b;
    }));
  }

  // ── 인쇄 · PDF: 모든 쪽을 한 쪽씩. 화면에서 보던 배치 그대로 종이 폭에 맞춰 줄이고, 긴 쪽은 줄 사이에서 나눈다
  const PAPER_W = 700, PAPER_H = 930;
  function cutAt(spans, end, room) {
    const out = [];
    for (let y = 0; y < end - 2;) {
      let to = y + room;
      if (to >= end) to = end;
      else {
        const spots = spans.flatMap(([a, b]) => [a - 3, b + 3]).filter(v => v > y + room * 0.35 && v <= to).sort((a, b) => b - a);
        to = spots.find(v => !spans.some(([a, b]) => a < v && b > v)) ?? to;
      }
      out.push([y, to]);
      y = to;
    }
    return out;
  }
  function drawInk(ctx, strokes, w, h, k) {
    const eng = boardInkEngine;
    for (const hl of [true, false]) {
      ctx.save();
      if (hl) ctx.globalCompositeOperation = 'multiply';
      for (const s of strokes) if ((s.tool === 'highlighter') === hl) eng._drawStroke(ctx, s, w * k, h * k, k);
      ctx.restore();
    }
  }
  function buildPrint() {
    clearPrint(); flush();
    const live = livePage(), all = [...pagesOf(lesson), ...(live.main || live.side || live.ink.length ? [live] : [])];
    if (!all.length) return false;
    const box = document.createElement('div');
    box.id = 'printSheets';
    document.body.append(box);
    all.forEach((p, i) => {
      const [pw, w] = p.w && (fixedLook(p) || p.w[1] >= 781) ? p.w : [PAPER_W, PAPER_W];
      const s = newSheet(), k = Math.min(1.2, PAPER_W / w);
      s.fit.style.width = `${pw}px`; s.sheet.style.width = `${w}px`;
      box.append(s.fit);
      fill(s, p); s.ink.remove();
      if (!fixedLook(p)) fitItems(s.sheet);
      const top = s.sheet.getBoundingClientRect().top, ink = p.ink ?? [], [iw, ih] = p.inkSize ?? [w, 1];
      const spans = [...s.sheet.querySelectorAll('.item, .ps-map:not([hidden])')].map(n => { const r = n.getBoundingClientRect(); return [r.top - top, r.bottom - top]; }).filter(([a, b]) => b > a);
      for (const st of ink) {
        const n = st.snapped, ys = n?.kind === 'ellipse' ? [n.cy - n.ry, n.cy + n.ry] : n?.kind === 'line' ? [n.y1, n.y2] : st.points.map(q => q.y);
        spans.push([Math.min(...ys) * ih - 4, Math.max(...ys) * ih + 4]);
      }
      const end = Math.max(40, ...spans.map(q => q[1])) + 14;
      s.fit.remove();
      cutAt(spans, end, PAPER_H / k).forEach(([y0, y1], j) => {
        const pg = document.createElement('section'), hd = document.createElement('header'), win = document.createElement('div'), body = s.fit.cloneNode(true);
        pg.className = 'pr-page'; win.className = 'pr-win';
        const a = document.createElement('span'), b = document.createElement('span');
        a.textContent = showTitle(lesson); b.textContent = `드로터 AI가 만든 자료 · ${i + 1} / ${all.length}쪽${j ? ' (이어서)' : ''}`;
        hd.append(a, b);
        Object.assign(win.style, { width: `${Math.ceil(w * k)}px`, height: `${Math.ceil((y1 - y0) * k)}px` });
        Object.assign(body.style, { position: 'absolute', left: '0', top: `${-y0 * k}px`, transform: `scale(${k.toFixed(4)})`, transformOrigin: '0 0' });
        win.append(body);
        if (ink.length && boardInkEngine) {
          const c = document.createElement('canvas'), q = 2;
          c.width = Math.ceil(iw * k * q); c.height = Math.ceil((y1 - y0) * k * q);
          Object.assign(c.style, { width: `${iw * k}px`, height: `${(y1 - y0) * k}px` });
          const ctx = c.getContext('2d');
          ctx.translate(0, -y0 * k * q);
          drawInk(ctx, ink, iw, ih, k * q);
          win.append(c);
        }
        pg.append(hd, win);
        box.append(pg);
      });
    });
    document.body.classList.add('pr-on');
    return true;
  }
  function clearPrint() { $('#printSheets')?.remove(); document.body.classList.remove('pr-on'); }
  let printing = false;
  async function print() {
    if (paneMode !== 'board') return window.print();
    printing = true;
    try {
      // 문제 사진 그림과 글꼴이 다 온 뒤에 만든다 (빈칸으로 찍히지 않게)
      const l = lesson, keys = new Set([...JSON.stringify([pagesOf(l).map(p => [p.main, p.side]), snapshot()]).matchAll(/data-photo=\\"([^"\\]+)\\"/g)].map(m => m[1]));
      const got = await Promise.all([...keys].map(k => photoFor(k, l)));
      await limit(document.fonts?.ready, 3000);
      if (buildPrint()) await limit(Promise.all([...document.querySelectorAll('#printSheets img')].map(n => n.decode()).concat(got.filter(Boolean).map(p => { const im = new Image(); im.src = p.url; return im.decode(); }))), 3000);
      window.print();
    } finally { printing = false; }
  }
  addEventListener('beforeprint', () => { if (!printing && !$('#printSheets') && paneMode === 'board' && !document.body.classList.contains('fresh')) buildPrint(); });
  addEventListener('afterprint', () => setTimeout(clearPrint, 300));

  // ── 단추 · 화살표 키
  function bind() {
    $('#pgPrev').onclick = () => step(-1);
    $('#pgNext').onclick = () => step(1);
    $('#pgNow').onclick = () => go(NOW, { hand: true });
    $('#pgNum').onclick = () => { renderMenu(); toggleMenu($('#pgNum'), $('#pageMenu')); };
    document.addEventListener('keydown', e => {
      if (e.ctrlKey || e.metaKey) {
        if (e.key?.toLowerCase() === 'p' && !e.shiftKey && paneMode === 'board' && $('#boardPane').clientWidth) { e.preventDefault(); print(); }
        return;
      }
      if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.altKey || e.shiftKey || paneMode !== 'board' || total() < 2) return;
      if (document.body.classList.contains('replaying')) return;
      if (document.querySelector('dialog[open]') || e.target.closest?.('input, textarea, select, [contenteditable], [role=separator], .xl-win')) return;
      if (step(e.key === 'ArrowLeft' ? -1 : 1)) e.preventDefault();
    });
    sync();
  }

  window.BoardPages = {
    NOW, bind, newSheet, fill, turn, turnInstant, turnKeep, rescaled, ready, item, stage, go, step, reset, flush, sync, rewind, revisit, mine, countCmds, pageAtCmd, cmdMap, pack, unpack, livePage, print, buildPrint, clearPrint,
    replayFrom, replayEnd, replayDone: () => !rp || rp.k === NOW,
    pinSide, showSide, inkMoved, setPin: v => setPin($('#side'), v), pinned: () => pinOf($('#side')),
    begin() { byHand = false; askPid = askNext; askNext = null; },          // 새 질문: 다시 선생님을 따라간다
    asked(pid) { askNext = pid ?? null; },
    open: () => at !== NOW,
    root: () => (at === NOW ? $('#board') : $('#pastBoard')),
    ink: () => (at === NOW ? null : pastInk),
    inkCanvas: () => (at === NOW ? $('#boardInk') : view.ink),
    inkSize: () => (at === NOW ? boardInkCssSize() : canvasSize()),
    label: () => (at === NOW ? '칠판' : `칠판 ${at + 1}쪽`),
    pid: () => (at === NOW ? null : pagesOf(lesson)[at]?.pid),
  };
})();
