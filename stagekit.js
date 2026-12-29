// 드로터(Drawtor) Stage 2 — 전 과목 전용 인터랙티브 칠판 위젯 7종
// 1. passage + passage_mark   : 국어·영어·법령 지문/구문/선지 통합 분석판
// 2. diagram + diagram_step   : 자동 연표·국력곡선·피라미드·문지방 절차도·도미노판
// 3. cloze   + cloze_reveal   : 암기 가림막 & 즉석 빈칸 퀴즈
// 4. codeboard + code_step    : 코드 추적 · C 메모리 격자 · 양방향 인덱스 · 엑셀 열번호판
// 5. ledger  + ledger_add     : 회계 분개장 & 홈그라운드 T계정판 (대차합계 자동 검산)
// 6. langboard                : 일본어 후리가나·조사 강조 / 중국어 5단 성조도·오독 교정 / 0원 원어 발음
// 7. econ + econ_shift / piano: 경제 곡선 이동 슬라이더 & Web Audio 소리 나는 화성학 건반
// 주의: dev/check.mjs가 모든 JS를 하나의 vm.Script로 묶어 검사하므로 최상위 let/const 금지(IIFE 내부 전용).
(function (root) {
  'use strict';

  const CMDS = new Set(['passage', 'diagram', 'cloze', 'codeboard', 'excelboard', 'ledger', 'langboard', 'econ', 'piano', 'webphoto']);
  const UPDATES = new Set(['passage_mark', 'diagram_step', 'cloze_reveal', 'code_step', 'excel_step', 'ledger_add', 'econ_shift']);
  const NS = 'http://www.w3.org/2000/svg';

  const esc = s => String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
  const fmtMoney = v => {
    const n = Number(String(v ?? '').replace(/[,원\s]/g, ''));
    return Number.isFinite(n) ? n.toLocaleString('ko-KR') : String(v ?? '');
  };
  const parseMoney = v => {
    const n = Number(String(v ?? '').replace(/[,원\s]/g, ''));
    return Number.isFinite(n) ? n : 0;
  };
  const h = (tag, cls, html) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (html != null) el.innerHTML = html;
    return el;
  };
  const svgEl = (tag, attrs = {}, text = null) => {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, String(v));
    if (text != null) el.textContent = String(text);
    return el;
  };
  const CIRCLED = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'];
  const circledNum = n => {
    const k = Number(n);
    return Number.isInteger(k) && k >= 1 && k <= CIRCLED.length ? CIRCLED[k - 1] : String(n ?? '');
  };

  const COLOR_TONE = {
    red: 'red', crimson: 'red', danger: 'red',
    blue: 'blue', navy: 'blue', cyan: 'blue',
    green: 'green', teal: 'green',
    orange: 'orange', amber: 'orange',
    purple: 'purple', violet: 'purple',
    yellow: 'yellow', gold: 'yellow',
    pink: 'pink',
    gray: 'gray', neutral: 'gray',
  };
  const toneOf = c => COLOR_TONE[String(c || '').toLowerCase()] || 'blue';

  function saveState(card, data) {
    try { card.dataset.skState = JSON.stringify(data); } catch {}
    card._skData = data;
  }
  function loadState(card) {
    if (card._skData) return card._skData;
    try {
      const raw = card.dataset.skState;
      if (raw) return (card._skData = JSON.parse(raw));
    } catch {}
    return null;
  }
  function cardShell(cmd, c) {
    const card = h('div', `sk-card sk-${cmd}`);
    card.dataset.skCmd = cmd;
    if (c.title) {
      const hd = h('div', 'sk-head');
      const badgeText = {
        passage: c.mode === 'english' ? '구문·독해 분석' : c.mode === 'law' ? '선지·조문 분석' : '지문 분석',
        diagram: { curve: '흐름 곡선', pyramid: '위계 도식', gate: '절차 관문', domino: '연쇄 도미노', flow: '단계 흐름' }[c.kind] || '구조 도식',
        cloze: '암기 빈칸 퀴즈',
        codeboard: { python: 'Python 추적', c: 'C · 메모리 추적', sql: 'SQL 추적', excel: '엑셀 함수판', js: 'JS 추적' }[String(c.lang || '').toLowerCase()] || '코드 추적판',
        ledger: c.kind === 'taccount' ? 'T계정' : '회계 분개장',
        langboard: { ja: '일본어 카드', zh: '중국어 성조·발음', en: '영어 표현·발음' }[String(c.lang || '').toLowerCase()] || '원어 카드',
        econ: '경제 곡선 시뮬레이터',
        piano: '화성학 건반',
      }[cmd] || '';
      if (badgeText) hd.append(h('span', 'sk-badge', esc(badgeText)));
      hd.append(h('div', 'sk-title', esc(c.title)));
      card.append(hd);
    }
    return card;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 1. 지문·구문·선지 통합 분석판 (passage + passage_mark)
  // ═══════════════════════════════════════════════════════════════════════════
  function decorateText(raw, marks = []) {
    let html = esc(raw);
    for (const m of marks) {
      const needle = String(m.text || '').trim();
      if (!needle) continue;
      const escNeedle = esc(needle);
      const idx = html.indexOf(escNeedle);
      if (idx < 0) continue;
      const t = String(m.type || 'hl').toLowerCase();
      const col = toneOf(m.color || (t === 'warn' || t === 'strike' ? 'red' : t === 'box' ? 'blue' : 'yellow'));
      const note = m.note ? `<sup class="sk-inline-note sk-c-${col}">${esc(m.note)}</sup>` : '';
      const ref = m.ref ? `<span class="sk-ref-pill">${esc(m.ref)}</span>` : '';
      const prefix = t === 'warn' ? '<span class="sk-tri">△</span>' : '';
      const rep = `<span class="sk-mk sk-mk-${t} sk-c-${col}" data-sk-spot="${esc(needle)}">${prefix}${escNeedle}${note}${ref}</span>`;
      html = html.slice(0, idx) + rep + html.slice(idx + escNeedle.length);
    }
    return html;
  }

  function renderEnglishTokens(tokens) {
    const row = h('div', 'sk-en-line');
    for (const tk of tokens) {
      if (typeof tk === 'string') {
        row.append(h('span', 'sk-tok', `<span class="sk-tok-w">${esc(tk)}</span>`));
        continue;
      }
      if (tk.slash) row.append(h('span', 'sk-slash', '/'));
      const wrap = h('span', 'sk-tok');
      if (tk.role) wrap.classList.add('sk-role-' + String(tk.role).toLowerCase());
      if (tk.mod) wrap.classList.add('sk-tok-mod');
      if (tk.strike) wrap.classList.add('sk-tok-strike');
      if (tk.group) wrap.classList.add('sk-grp-' + toneOf(tk.group));
      const word = String(tk.w ?? tk.text ?? '');
      wrap.dataset.skSpot = word;
      if (tk.top) wrap.append(h('span', 'sk-tok-top', esc(tk.top)));
      else wrap.append(h('span', 'sk-tok-top sk-empty', '\u00a0'));
      const wSpan = h('span', 'sk-tok-w', tk.mod ? `(${esc(word)})` : esc(word));
      wrap.append(wSpan);
      if (tk.bot) wrap.append(h('span', 'sk-tok-bot', esc(tk.bot)));
      row.append(wrap);
      if (tk.slashAfter) row.append(h('span', 'sk-slash', '/'));
    }
    return row;
  }

  function paintPassage(card, data) {
    card.querySelectorAll(':scope > .sk-body').forEach(n => n.remove());
    const body = h('div', 'sk-body sk-psg-body');
    const marks = Array.isArray(data.marks) ? data.marks : [];
    const textMarks = marks.filter(m => m && m.type !== 'ox' && m.text);

    // 1) English token lines / cohesion chunks
    if (Array.isArray(data.tokens) && data.tokens.length) {
      body.append(renderEnglishTokens(data.tokens));
    }
    if (Array.isArray(data.lines) && data.lines.length) {
      for (const ln of data.lines) {
        const box = h('div', 'sk-en-block');
        if (ln.label) box.append(h('span', 'sk-en-lbl', esc(ln.label)));
        if (Array.isArray(ln.tokens)) box.append(renderEnglishTokens(ln.tokens));
        else if (ln.text) box.append(h('div', 'sk-en-plain', decorateText(ln.text, textMarks)));
        body.append(box);
      }
    }
    if (Array.isArray(data.chunks) && data.chunks.length) {
      const chWrap = h('div', 'sk-chunks');
      for (const ch of data.chunks) {
        if (ch.slash) chWrap.append(h('span', 'sk-chunk-cut', '/'));
        const sp = h('span', `sk-chunk sk-grp-${toneOf(ch.color || 'gray')}`, decorateText(ch.text || '', textMarks));
        if (ch.label) sp.prepend(h('b', 'sk-chunk-tag', esc(ch.label)));
        sp.dataset.skSpot = ch.label || String(ch.text || '').slice(0, 20);
        chWrap.append(sp);
      }
      body.append(chWrap);
    }

    // 2) Korean / Law paragraphs
    const paras = Array.isArray(data.paragraphs)
      ? data.paragraphs
      : data.text ? [{ num: 1, text: data.text }] : [];
    if (paras.length) {
      const pList = h('div', 'sk-paras');
      paras.forEach((p, idx) => {
        const obj = typeof p === 'string' ? { num: idx + 1, text: p } : p;
        const row = h('div', 'sk-para');
        const pno = obj.num != null ? circledNum(obj.num) : circledNum(idx + 1);
        row.dataset.skSpot = pno;
        row.append(h('span', 'sk-pnum', esc(pno)));
        const txt = h('div', 'sk-ptext', decorateText(obj.text || '', textMarks));
        if (obj.tag) txt.prepend(h('span', 'sk-ptag', esc(obj.tag)));
        row.append(txt);
        pList.append(row);
      });
      body.append(pList);
    }

    // 3) Choices (Law / Korean / English MC choices with O/X stamps & trap overwrite)
    if (Array.isArray(data.choices) && data.choices.length) {
      const cList = h('div', 'sk-choices');
      const oxMarks = marks.filter(m => m && m.type === 'ox');
      data.choices.forEach((ch, idx) => {
        const obj = typeof ch === 'string' ? { no: circledNum(idx + 1), text: ch } : { ...ch };
        const no = obj.no ? String(obj.no) : circledNum(idx + 1);
        // merge latest ox mark targeting this choice
        for (const om of oxMarks) {
          const targetNo = String(om.no ?? '');
          if (targetNo === no || targetNo === String(idx + 1) || circledNum(targetNo) === no) {
            if (om.ox) obj.ox = om.ox;
            if (om.trap) obj.trap = om.trap;
            if (om.fix) obj.fix = om.fix;
            if (om.ref) obj.ref = om.ref;
            if (om.pick != null) obj.pick = om.pick;
          }
        }
        const row = h('div', 'sk-choice');
        row.dataset.skSpot = no;
        if (obj.pick) row.classList.add('sk-pick');
        if (obj.ox === 'O' || obj.ox === 'o') row.classList.add('sk-ox-o');
        if (obj.ox === 'X' || obj.ox === 'x') row.classList.add('sk-ox-x');

        let textHtml = esc(obj.text || '');
        if (obj.trap) {
          const et = esc(obj.trap);
          const pos = textHtml.indexOf(et);
          if (pos >= 0) {
            const fixHtml = obj.fix ? `<span class="sk-fix-over">${esc(obj.fix)}</span>` : '';
            const rep = `<span class="sk-trap-wrap" data-sk-spot="${esc(obj.trap)}">${fixHtml}<del class="sk-trap-del">${et}</del></span>`;
            textHtml = textHtml.slice(0, pos) + rep + textHtml.slice(pos + et.length);
          } else if (obj.fix) {
            textHtml += ` <span class="sk-fix-inline">→ ${esc(obj.fix)}</span>`;
          }
        }
        row.append(h('span', 'sk-cno', esc(no)));
        const cTxt = h('div', 'sk-ctext', textHtml);
        if (obj.ref) cTxt.append(h('span', 'sk-ref-pill', esc(obj.ref)));
        row.append(cTxt);
        if (obj.ox) {
          const stamp = h('span', `sk-ox-stamp ${String(obj.ox).toUpperCase() === 'O' ? 'is-o' : 'is-x'}`, esc(String(obj.ox).toUpperCase()));
          row.append(stamp);
        }
        cList.append(row);
      });
      body.append(cList);
    }

    card.append(body);
  }

  function renderPassage(c) {
    const card = cardShell('passage', c);
    const data = {
      mode: c.mode || 'korean',
      title: c.title || '',
      paragraphs: c.paragraphs || null,
      text: c.text || '',
      tokens: c.tokens || null,
      lines: c.lines || null,
      chunks: c.chunks || null,
      choices: c.choices || null,
      marks: Array.isArray(c.marks) ? [...c.marks] : [],
    };
    saveState(card, data);
    paintPassage(card, data);
    return card;
  }

  function updatePassage(card, c) {
    const data = loadState(card);
    if (!data) return;
    const list = [].concat(c.do || c.marks || []);
    for (const m of list) if (m && typeof m === 'object') data.marks.push(m);
    if (c.ox || c.no) data.marks.push({ type: 'ox', no: c.no, ox: c.ox, trap: c.trap, fix: c.fix, ref: c.ref, pick: c.pick });
    saveState(card, data);
    paintPassage(card, data);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 2. 자동 연표·국력곡선·피라미드·문지방 절차도·도미노판 (diagram + diagram_step)
  // ═══════════════════════════════════════════════════════════════════════════
  function buildCurveSvg(data) {
    const pts = (Array.isArray(data.axis) && data.axis.length ? data.axis : [
      { c: '4c', cap: '한성', y: 80, label: '전성기' },
      { c: '5c', cap: '웅진', y: 35, label: '위기', crisis: '고구려 남하' },
      { c: '6c', cap: '사비', y: 72, label: '중흥' },
    ]).slice(0, 8);
    const W = 560, H = 264, padL = 46, padR = 36, topY = 58, botY = 192;
    const svg = svgEl('svg', { class: 'sk-svg sk-diag-curve', viewBox: `0 0 ${W} ${H}` });
    const n = pts.length;
    const xs = pts.map((_, i) => n === 1 ? W / 2 : padL + (W - padL - padR) * (i / (n - 1)));
    const ys = pts.map(p => botY - ((Math.max(10, Math.min(98, num(p.y, 55))) - 10) / 88) * (botY - topY));

    // Horizontal subtle guide lines
    for (let g = 0; g < 3; g++) {
      const gy = topY + g * ((botY - topY) / 2);
      svg.append(svgEl('line', { x1: padL - 12, y1: gy, x2: W - padR + 12, y2: gy, class: 'sk-grid-ln' }));
    }
    // Smooth Catmull-Rom-like cubic path
    let d = `M ${xs[0].toFixed(1)} ${ys[0].toFixed(1)}`;
    for (let i = 0; i < n - 1; i++) {
      const mx = (xs[i] + xs[i + 1]) / 2;
      d += ` C ${mx.toFixed(1)} ${ys[i].toFixed(1)}, ${mx.toFixed(1)} ${ys[i + 1].toFixed(1)}, ${xs[i + 1].toFixed(1)} ${ys[i + 1].toFixed(1)}`;
    }
    const areaD = `${d} L ${xs[n - 1].toFixed(1)} ${botY} L ${xs[0].toFixed(1)} ${botY} Z`;
    svg.append(svgEl('path', { d: areaD, class: 'sk-curve-area' }));
    svg.append(svgEl('path', { d, class: 'sk-curve-line' }));

    // X-axis base bar
    svg.append(svgEl('line', { x1: padL - 18, y1: botY, x2: W - padR + 18, y2: botY, class: 'sk-axis-ln' }));

    pts.forEach((p, i) => {
      const x = xs[i], y = ys[i];
      const active = data.active === i || data.active === p.label || data.active === p.c;
      const g = svgEl('g', { class: `sk-diag-node${active ? ' is-active' : ''}`, 'data-sk-spot': p.label || p.c || String(i + 1) });

      // Vertical drop tick
      g.append(svgEl('line', { x1: x, y1: y, x2: x, y2: botY, class: 'sk-drop-ln' }));
      // Red external crisis arrow coming down from top
      if (p.crisis) {
        const ay1 = Math.max(16, y - 42), ay2 = y - 10;
        g.append(svgEl('line', { x1: x, y1: ay1, x2: x, y2: ay2, class: 'sk-crisis-ln' }));
        g.append(svgEl('polygon', { points: `${x - 5},${ay2 - 4} ${x + 5},${ay2 - 4} ${x},${ay2 + 3}`, class: 'sk-crisis-head' }));
        g.append(svgEl('text', { x, y: Math.max(13, ay1 - 3), 'text-anchor': 'middle', class: 'sk-crisis-txt' }, p.crisis));
      }
      // Node dot
      g.append(svgEl('circle', { cx: x, cy: y, r: active ? 7 : 5.5, class: 'sk-node-dot' }));
      // Event label (avoid colliding with dot or crisis arrow)
      if (p.label) {
        const ly = p.crisis ? Math.min(botY - (p.sub ? 22 : 10), y + 20) : Math.max(16, y - (p.sub ? 27 : 13));
        g.append(svgEl('text', { x, y: ly, 'text-anchor': 'middle', class: 'sk-node-lbl' }, p.label));
        if (p.sub) g.append(svgEl('text', { x, y: ly + 13, 'text-anchor': 'middle', class: 'sk-node-sub' }, p.sub));
      }
      // 2-row X-axis: Century + Capital
      if (p.c) g.append(svgEl('text', { x, y: botY + 20, 'text-anchor': 'middle', class: 'sk-ax-c' }, p.c));
      if (p.cap) {
        const capRect = svgEl('rect', { x: x - 28, y: botY + 28, width: 56, height: 22, rx: 11, class: 'sk-cap-pill' });
        g.append(capRect);
        g.append(svgEl('text', { x, y: botY + 43, 'text-anchor': 'middle', class: 'sk-ax-cap' }, p.cap));
      }
      svg.append(g);
    });
    return svg;
  }

  function buildPyramidSvg(data) {
    const tiers = (Array.isArray(data.tiers) && data.tiers.length ? data.tiers : [
      { label: '헌법', right: '국민투표', color: 'red' },
      { label: '법률', right: '국회', color: 'orange' },
      { label: '명령', right: '행정부', color: 'blue' },
      { label: '자치법규', right: '지자체', color: 'green' },
    ]).slice(0, 6);
    const hasRight = tiers.some(t => t.right);
    const W = hasRight ? 540 : 420;
    const n = tiers.length, rowH = 44, gap = 5, topPad = 14;
    const H = topPad * 2 + n * rowH + (n - 1) * gap;
    const cx = hasRight ? 185 : W / 2;
    const topW = 90, botW = 310;
    const svg = svgEl('svg', { class: 'sk-svg sk-diag-pyramid', viewBox: `0 0 ${W} ${H}` });
    const palette = ['red', 'orange', 'blue', 'green', 'purple', 'gray'];

    tiers.forEach((t, i) => {
      const y1 = topPad + i * (rowH + gap), y2 = y1 + rowH;
      const w1 = topW + (botW - topW) * (i / n);
      const w2 = topW + (botW - topW) * ((i + 1) / n);
      const col = toneOf(t.color || palette[i % palette.length]);
      const active = data.active === i || data.active === t.label;
      const g = svgEl('g', { class: `sk-pyr-tier sk-tone-${col}${active ? ' is-active' : ''}`, 'data-sk-spot': t.label });
      const pts = `${(cx - w1 / 2).toFixed(1)},${y1} ${(cx + w1 / 2).toFixed(1)},${y1} ${(cx + w2 / 2).toFixed(1)},${y2} ${(cx - w2 / 2).toFixed(1)},${y2}`;
      g.append(svgEl('polygon', { points: pts, class: 'sk-pyr-poly' }));
      const cy = (y1 + y2) / 2;
      const mainTxt = t.ratio ? `${t.ratio} · ${t.label}` : t.label;
      g.append(svgEl('text', { x: cx, y: t.sub ? cy - 2 : cy + 5, 'text-anchor': 'middle', class: 'sk-pyr-lbl' }, mainTxt));
      if (t.sub) g.append(svgEl('text', { x: cx, y: cy + 14, 'text-anchor': 'middle', class: 'sk-pyr-sub' }, t.sub));
      if (t.right) {
        const rx = cx + (w1 + w2) / 4 + 6;
        const bx = 372;
        g.append(svgEl('line', { x1: rx, y1: cy, x2: bx - 8, y2: cy, class: 'sk-pyr-link' }));
        g.append(svgEl('rect', { x: bx - 4, y: cy - 15, width: W - bx - 6, height: 30, rx: 9, class: 'sk-pyr-rbox' }));
        g.append(svgEl('text', { x: bx + (W - bx - 10) / 2, y: cy + 5, 'text-anchor': 'middle', class: 'sk-pyr-rtxt' }, t.right));
      }
      svg.append(g);
    });
    return svg;
  }

  function buildGateSvg(data) {
    const before = [].concat(data.before || ['처분']).slice(0, 3);
    const gate = typeof data.gate === 'object' && data.gate ? data.gate : { label: String(data.gate || '관문 조건') };
    const pass = typeof data.pass === 'object' && data.pass ? data.pass : { label: String(data.pass || '통과') };
    const reject = typeof data.reject === 'object' && data.reject ? data.reject : { label: String(data.reject || '탈락') };
    const W = 580, H = 224;
    const svg = svgEl('svg', { class: 'sk-svg sk-diag-gate', viewBox: `0 0 ${W} ${H}` });
    const midY = 104;

    // Left chain: before nodes
    const leftArea = 190, bw = before.length === 1 ? 116 : Math.floor((leftArea - (before.length - 1) * 18) / before.length);
    let curX = 16;
    before.forEach((b, i) => {
      const lbl = typeof b === 'string' ? b : b.label;
      const sub = typeof b === 'object' ? b.sub : '';
      const active = data.active === i || data.active === lbl;
      const g = svgEl('g', { class: `sk-gate-node${active ? ' is-active' : ''}`, 'data-sk-spot': lbl });
      g.append(svgEl('rect', { x: curX, y: midY - 26, width: bw, height: 52, rx: 11, class: 'sk-flow-box' }));
      g.append(svgEl('text', { x: curX + bw / 2, y: sub ? midY - 2 : midY + 5, 'text-anchor': 'middle', class: 'sk-flow-txt' }, lbl));
      if (sub) g.append(svgEl('text', { x: curX + bw / 2, y: midY + 15, 'text-anchor': 'middle', class: 'sk-flow-sub' }, sub));
      svg.append(g);
      // arrow to next
      const ax1 = curX + bw + 2, ax2 = i < before.length - 1 ? curX + bw + 16 : 226;
      svg.append(svgEl('line', { x1: ax1, y1: midY, x2: ax2 - 4, y2: midY, class: 'sk-arr-ln' }));
      svg.append(svgEl('polygon', { points: `${ax2 - 8},${midY - 4} ${ax2 - 8},${midY + 4} ${ax2},${midY}`, class: 'sk-arr-head' }));
      curX += bw + 18;
    });

    // Center diamond/rounded Gate
    const gx = 294, gw = 128, gh = 78;
    const gActive = data.active === 'gate' || data.active === gate.label;
    const gNode = svgEl('g', { class: `sk-gate-filter${gActive ? ' is-active' : ''}`, 'data-sk-spot': gate.label });
    gNode.append(svgEl('rect', { x: gx - gw / 2, y: midY - gh / 2, width: gw, height: gh, rx: 16, class: 'sk-gate-box' }));
    gNode.append(svgEl('text', { x: gx, y: gate.sub ? midY - 4 : midY + 5, 'text-anchor': 'middle', class: 'sk-gate-lbl' }, gate.label));
    if (gate.sub) gNode.append(svgEl('text', { x: gx, y: midY + 17, 'text-anchor': 'middle', class: 'sk-gate-sub' }, gate.sub));
    svg.append(gNode);

    // Upper-right PASS branch
    const px = 424, py = 54, pw = 140, ph = 58;
    svg.append(svgEl('path', { d: `M ${gx + gw / 2} ${midY - 12} C ${gx + gw / 2 + 26} ${midY - 12}, ${px - 26} ${py}, ${px - 5} ${py}`, class: 'sk-pass-ln' }));
    svg.append(svgEl('polygon', { points: `${px - 9},${py - 4} ${px - 9},${py + 4} ${px},${py}`, class: 'sk-pass-head' }));
    svg.append(svgEl('text', { x: (gx + gw / 2 + px) / 2, y: py - 8, 'text-anchor': 'middle', class: 'sk-branch-tag is-pass' }, '통과 ✓'));
    const pActive = data.active === 'pass' || data.active === pass.label;
    const pNode = svgEl('g', { class: `sk-gate-pass${pActive ? ' is-active' : ''}`, 'data-sk-spot': pass.label });
    pNode.append(svgEl('rect', { x: px, y: py - ph / 2, width: pw, height: ph, rx: 12, class: 'sk-pass-box' }));
    pNode.append(svgEl('text', { x: px + pw / 2, y: pass.outcomes?.length || pass.sub ? py - 4 : py + 5, 'text-anchor': 'middle', class: 'sk-pass-txt' }, pass.label));
    const pSub = Array.isArray(pass.outcomes) ? pass.outcomes.join(' · ') : (pass.sub || '');
    if (pSub) pNode.append(svgEl('text', { x: px + pw / 2, y: py + 16, 'text-anchor': 'middle', class: 'sk-pass-sub' }, pSub));
    svg.append(pNode);

    // Lower-right REJECT branch
    const ry = 166, rh = 56;
    svg.append(svgEl('path', { d: `M ${gx + gw / 2} ${midY + 14} C ${gx + gw / 2 + 26} ${midY + 14}, ${px - 26} ${ry}, ${px - 5} ${ry}`, class: 'sk-rej-ln' }));
    svg.append(svgEl('polygon', { points: `${px - 9},${ry - 4} ${px - 9},${ry + 4} ${px},${ry}`, class: 'sk-rej-head' }));
    svg.append(svgEl('text', { x: (gx + gw / 2 + px) / 2, y: ry + 20, 'text-anchor': 'middle', class: 'sk-branch-tag is-rej' }, '탈락 ✕'));
    const rActive = data.active === 'reject' || data.active === reject.label;
    const rNode = svgEl('g', { class: `sk-gate-rej${rActive ? ' is-active' : ''}`, 'data-sk-spot': reject.label });
    rNode.append(svgEl('rect', { x: px, y: ry - rh / 2, width: pw, height: rh, rx: 12, class: 'sk-rej-box' }));
    rNode.append(svgEl('text', { x: px + pw / 2, y: reject.sub ? ry - 4 : ry + 5, 'text-anchor': 'middle', class: 'sk-rej-txt' }, reject.label));
    if (reject.sub) rNode.append(svgEl('text', { x: px + pw / 2, y: ry + 16, 'text-anchor': 'middle', class: 'sk-rej-sub' }, reject.sub));
    svg.append(rNode);

    return svg;
  }

  function buildDominoSvg(data) {
    const blocks = (Array.isArray(data.blocks) && data.blocks.length ? data.blocks : [
      { n: 1, label: '유전·환경' },
      { n: 2, label: '개인 결함' },
      { n: 3, label: '불안전 행동·상태' },
      { n: 4, label: '사고' },
      { n: 5, label: '재해' },
    ]).slice(0, 6);
    const pop = data.pop != null ? Number(data.pop) : null;
    const W = 560, H = 258;
    const svg = svgEl('svg', { class: 'sk-svg sk-diag-domino', viewBox: `0 0 ${W} ${H}` });
    const n = blocks.length, bw = 82, bh = 100, gap = 22;
    const startX = (W - (n * bw + (n - 1) * gap)) / 2;
    const baseY = 136;

    // Ground line
    svg.append(svgEl('line', { x1: 24, y1: baseY + bh + 6, x2: W - 24, y2: baseY + bh + 6, class: 'sk-axis-ln' }));

    blocks.forEach((b, i) => {
      const idx = b.n ?? (i + 1);
      const isPop = pop === idx;
      const afterPop = pop != null && idx > pop;
      const beforePop = pop != null && idx < pop;
      const x = startX + i * (bw + gap);
      const y = isPop ? 24 : baseY;
      const tilt = beforePop ? `rotate(9 ${x + bw / 2} ${y + bh})` : '';
      const g = svgEl('g', { class: `sk-dom-tile${isPop ? ' is-pop' : afterPop ? ' is-safe' : ''}`, transform: tilt || null, 'data-sk-spot': b.label });

      if (isPop) {
        // Dashed ghost outline at original floor spot cleanly BELOW popped tile
        svg.append(svgEl('rect', { x, y: baseY, width: bw, height: bh, rx: 10, class: 'sk-dom-ghost' }));
        svg.append(svgEl('text', { x: x + bw / 2, y: baseY + bh / 2 + 4, 'text-anchor': 'middle', class: 'sk-dom-cut-txt' }, '연쇄 차단!'));
      }
      g.append(svgEl('rect', { x, y, width: bw, height: bh, rx: 10, class: 'sk-dom-rect' }));
      g.append(svgEl('text', { x: x + bw / 2, y: y + 22, 'text-anchor': 'middle', class: 'sk-dom-num' }, `${idx}단계`));
      // Wrap label into 2 lines if > 5 chars
      const lbl = String(b.label || '');
      if (lbl.length > 5) {
        const mid = Math.ceil(lbl.length / 2);
        g.append(svgEl('text', { x: x + bw / 2, y: y + 52, 'text-anchor': 'middle', class: 'sk-dom-lbl' }, lbl.slice(0, mid)));
        g.append(svgEl('text', { x: x + bw / 2, y: y + 70, 'text-anchor': 'middle', class: 'sk-dom-lbl' }, lbl.slice(mid)));
      } else {
        g.append(svgEl('text', { x: x + bw / 2, y: y + 60, 'text-anchor': 'middle', class: 'sk-dom-lbl' }, lbl));
      }
      if (isPop) {
        g.append(svgEl('text', { x: x + bw / 2, y: y - 8, 'text-anchor': 'middle', class: 'sk-dom-pop-badge' }, '↑ 핵심 제거'));
      } else if (afterPop) {
        g.append(svgEl('text', { x: x + bw / 2, y: y + bh - 11, 'text-anchor': 'middle', class: 'sk-dom-safe-lbl' }, '예방 ✓'));
      }
      svg.append(g);
      if (i < n - 1 && !isPop && !(pop != null && idx === pop - 1)) {
        const ax = x + bw + 4, ay = baseY + bh / 2;
        svg.append(svgEl('text', { x: ax + gap / 2 - 4, y: ay + 5, 'text-anchor': 'middle', class: 'sk-dom-arr' }, '→'));
      }
    });
    return svg;
  }

  function buildFlowHtml(data) {
    const wrap = h('div', 'sk-flow-wrap');
    const row = h('div', 'sk-flow-row');
    const steps = Array.isArray(data.steps) ? data.steps : [];
    steps.forEach((st, i) => {
      const obj = typeof st === 'string' ? { label: st } : st;
      if (i > 0) row.append(h('div', 'sk-flow-arrow', '→'));
      const active = data.active === i || data.active === obj.label;
      const box = h('div', `sk-flow-card sk-tone-${toneOf(obj.color || 'blue')}${active ? ' is-active' : ''}`);
      box.dataset.skSpot = obj.label || String(i + 1);
      if (obj.badge) box.append(h('div', 'sk-flow-badge', esc(obj.badge)));
      box.append(h('div', 'sk-flow-title', esc(obj.label || '')));
      if (obj.value) box.append(h('div', 'sk-flow-val', esc(obj.value)));
      if (obj.sub) box.append(h('div', 'sk-flow-subtxt', esc(obj.sub)));
      row.append(box);
    });
    wrap.append(row);
    if (data.summary) wrap.append(h('div', 'sk-flow-sum', esc(data.summary)));
    return wrap;
  }

  function paintDiagram(card, data) {
    card.querySelectorAll(':scope > .sk-body').forEach(n => n.remove());
    const body = h('div', 'sk-body sk-diag-body');
    const kind = String(data.kind || 'flow').toLowerCase();
    if (kind === 'curve') body.append(buildCurveSvg(data));
    else if (kind === 'pyramid') body.append(buildPyramidSvg(data));
    else if (kind === 'gate') body.append(buildGateSvg(data));
    else if (kind === 'domino') body.append(buildDominoSvg(data));
    else body.append(buildFlowHtml(data));
    card.append(body);
  }

  function renderDiagram(c) {
    const card = cardShell('diagram', c);
    const data = {
      kind: c.kind || 'flow',
      title: c.title || '',
      axis: c.axis || null,
      tiers: c.tiers || null,
      before: c.before || null,
      gate: c.gate || null,
      pass: c.pass || null,
      reject: c.reject || null,
      blocks: c.blocks || null,
      pop: c.pop ?? null,
      steps: c.steps || null,
      summary: c.summary || '',
      active: c.active ?? null,
    };
    saveState(card, data);
    paintDiagram(card, data);
    return card;
  }

  function updateDiagram(card, c) {
    const data = loadState(card);
    if (!data) return;
    if (c.active !== undefined) data.active = c.active;
    if (c.pop !== undefined) data.pop = c.pop;
    if (c.summary) data.summary = c.summary;
    if (Array.isArray(c.steps)) data.steps = [...(data.steps || []), ...c.steps];
    saveState(card, data);
    paintDiagram(card, data);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 3. 암기 가림막 & 즉석 빈칸 퀴즈 (cloze + cloze_reveal)
  // ═══════════════════════════════════════════════════════════════════════════
  function parseClozeItems(rawItems) {
    let idx = 0;
    const list = [];
    for (const raw of [].concat(rawItems || [])) {
      const obj = typeof raw === 'string' ? { text: raw } : { ...raw };
      const segs = [];
      const text = String(obj.text || '');
      let last = 0;
      const re = /\{\{([^}]+)\}\}/g;
      for (let m; (m = re.exec(text));) {
        if (m.index > last) segs.push({ t: 'txt', v: text.slice(last, m.index) });
        const [ans, hint] = m[1].split('|').map(s => s.trim());
        segs.push({ t: 'blank', idx: idx++, ans, hint: hint || '' });
        last = m.index + m[0].length;
      }
      if (last < text.length) segs.push({ t: 'txt', v: text.slice(last) });
      list.push({ label: obj.label || '', segs });
    }
    return { list, total: idx };
  }

  function syncClozeCounter(card) {
    const blanks = [...card.querySelectorAll('.sk-blank')];
    const open = blanks.filter(b => b.classList.contains('is-open')).length;
    const cnt = card.querySelector('.sk-cloze-cnt');
    if (cnt) cnt.textContent = `${open} / ${blanks.length} 확인`;
    const btn = card.querySelector('.sk-cloze-all');
    if (btn) btn.textContent = open === blanks.length && blanks.length > 0 ? '전체 가리기' : '전체 보기';
  }

  function paintCloze(card, data) {
    card.querySelectorAll(':scope > .sk-body').forEach(n => n.remove());
    const body = h('div', 'sk-body sk-cloze-body');
    const bar = h('div', 'sk-cloze-bar');
    bar.append(h('span', 'sk-cloze-cnt', '0 / 0 확인'));
    const allBtn = h('button', 'sk-btn sk-cloze-all', '전체 보기');
    allBtn.type = 'button';
    bar.append(allBtn);
    body.append(bar);

    const parsed = parseClozeItems(data.items);
    const revealed = new Set(Array.isArray(data.revealed) ? data.revealed : []);
    const list = h('div', 'sk-cloze-list');

    parsed.list.forEach(item => {
      const row = h('div', 'sk-cloze-row');
      if (item.label) row.append(h('span', 'sk-cloze-lbl', esc(item.label)));
      const line = h('div', 'sk-cloze-line');
      for (const seg of item.segs) {
        if (seg.t === 'txt') {
          line.append(document.createTextNode(seg.v));
        } else {
          const isOpen = data.allOpen || revealed.has(seg.idx);
          const b = h('button', `sk-blank${isOpen ? ' is-open' : ''}`);
          b.type = 'button';
          b.dataset.idx = String(seg.idx);
          b.dataset.ans = seg.ans;
          b.dataset.skSpot = seg.ans;
          b.title = isOpen ? '클릭해서 다시 가리기' : '클릭해서 정답 보기';
          b.append(
            h('span', 'sk-blank-ans', esc(seg.ans)),
            h('span', 'sk-blank-mask', esc(seg.hint ? `? (${seg.hint})` : '?'))
          );
          line.append(b);
        }
      }
      row.append(line);
      list.append(row);
    });
    body.append(list);
    card.append(body);
    syncClozeCounter(card);
  }

  function bindCloze(card) {
    if (card._skBoundCloze) return;
    card._skBoundCloze = true;
    card.addEventListener('click', e => {
      const blank = e.target.closest('.sk-blank');
      if (blank) {
        blank.classList.toggle('is-open');
        const data = loadState(card);
        if (data) {
          const openIds = [...card.querySelectorAll('.sk-blank.is-open')].map(n => Number(n.dataset.idx));
          data.revealed = openIds;
          data.allOpen = openIds.length === card.querySelectorAll('.sk-blank').length;
          saveState(card, data);
        }
        syncClozeCounter(card);
        return;
      }
      const allBtn = e.target.closest('.sk-cloze-all');
      if (allBtn) {
        const blanks = [...card.querySelectorAll('.sk-blank')];
        const openAll = blanks.some(b => !b.classList.contains('is-open'));
        blanks.forEach(b => b.classList.toggle('is-open', openAll));
        const data = loadState(card);
        if (data) {
          data.allOpen = openAll;
          data.revealed = openAll ? blanks.map(b => Number(b.dataset.idx)) : [];
          saveState(card, data);
        }
        syncClozeCounter(card);
      }
    });
  }

  function renderCloze(c) {
    const card = cardShell('cloze', c);
    const data = {
      title: c.title || '',
      items: Array.isArray(c.items) ? c.items : c.text ? [c.text] : [],
      revealed: Array.isArray(c.revealed) ? c.revealed : [],
      allOpen: c.revealed === true,
    };
    saveState(card, data);
    paintCloze(card, data);
    bindCloze(card);
    return card;
  }

  function updateCloze(card, c) {
    const data = loadState(card);
    if (!data) return;
    const blanks = [...card.querySelectorAll('.sk-blank')];
    const openSet = new Set(Array.isArray(data.revealed) ? data.revealed : []);
    if (c.all === true) {
      blanks.forEach(b => { b.classList.add('is-open', 'sk-pop-in'); openSet.add(Number(b.dataset.idx)); });
      data.allOpen = true;
    } else if (c.all === false) {
      blanks.forEach(b => b.classList.remove('is-open'));
      openSet.clear();
      data.allOpen = false;
    } else {
      const targets = [].concat(c.indices ?? (c.index != null ? [c.index] : []));
      for (const t of targets) {
        const idx = Number(t);
        const btn = blanks.find(b => Number(b.dataset.idx) === idx);
        if (btn) { btn.classList.add('is-open', 'sk-pop-in'); openSet.add(idx); }
      }
      if (c.answer) {
        const q = String(c.answer).trim();
        blanks.forEach(b => {
          if (b.dataset.ans === q || b.dataset.ans.includes(q)) {
            b.classList.add('is-open', 'sk-pop-in');
            openSet.add(Number(b.dataset.idx));
          }
        });
      }
    }
    data.revealed = [...openSet];
    saveState(card, data);
    syncClozeCounter(card);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 4. 코드 추적 & 메모리·양방향 인덱스·엑셀 전용판 (codeboard + code_step)
  // ═══════════════════════════════════════════════════════════════════════════
  function paintCodeStep(card, data, idx) {
    const steps = data.steps || [];
    const curIdx = Math.max(0, Math.min(Math.max(0, steps.length - 1), idx));
    data.curStep = curIdx;
    const st = steps[curIdx] || {};

    card.querySelectorAll(':scope > .sk-body').forEach(n => n.remove());
    const body = h('div', 'sk-body sk-code-body');

    // Step scrubber header when > 1 step
    if (steps.length > 1 || st.note) {
      const bar = h('div', 'sk-code-bar');
      if (st.note) bar.append(h('div', 'sk-code-note', esc(st.note)));
      if (steps.length > 1) {
        const nav = h('div', 'sk-code-nav');
        const prev = h('button', 'sk-btn', '◀'); prev.type = 'button'; prev.dataset.dir = '-1'; prev.disabled = curIdx <= 0;
        const cnt = h('span', 'sk-code-step-cnt', `${curIdx + 1} / ${steps.length}`);
        const next = h('button', 'sk-btn', '▶'); next.type = 'button'; next.dataset.dir = '1'; next.disabled = curIdx >= steps.length - 1;
        nav.append(prev, cnt, next);
        bar.append(nav);
      }
      body.append(bar);
    }

    const split = h('div', 'sk-code-split');

    // Left: Code lines
    const codeLines = Array.isArray(data.code) ? data.code : String(data.code || '').split('\n');
    const hasCode = codeLines.some(l => String(l).trim());
    if (hasCode) {
      const pre = h('div', 'sk-code-pane');
      const activeLine = Number(st.line ?? data.line ?? 0);
      codeLines.forEach((ln, i) => {
        const lnNo = i + 1;
        const row = h('div', `sk-code-ln${activeLine === lnNo ? ' is-active' : ''}`);
        row.dataset.skSpot = `line ${lnNo}`;
        row.dataset.line = String(lnNo);
        row.append(h('span', 'sk-lno', String(lnNo)), h('code', 'sk-ltxt', esc(ln) || ' '));
        pre.append(row);
      });
      split.append(pre);
    }

    // Right: State panel (vars, memory, index, excel, output)
    const statePane = h('div', 'sk-state-pane');
    let hasRight = false;

    // 4a. Variable trace table
    const vars = st.vars ?? data.vars;
    if (vars && (Array.isArray(vars) ? vars.length : Object.keys(vars).length)) {
      hasRight = true;
      const box = h('div', 'sk-st-box');
      box.append(h('div', 'sk-st-lbl', '변수 상태'));
      const tbl = h('table', 'sk-mini-tbl');
      const rows = Array.isArray(vars)
        ? vars
        : Object.entries(vars).map(([name, value]) => ({ name, value }));
      for (const v of rows) {
        const tr = h('tr', v.changed ? 'is-changed' : '');
        tr.dataset.skSpot = String(v.name ?? '');
        const _vv = v.value !== undefined ? v.value : v.val; tr.append(h('th', '', esc(v.name ?? '')), h('td', '', esc(typeof _vv === 'object' && _vv !== null ? JSON.stringify(_vv) : String(_vv ?? ''))));
        tbl.append(tr);
      }
      box.append(tbl);
      statePane.append(box);
    }

    // 4b. C Memory byte grid with pointer flags & garbage warning
    const mem = st.memory ?? data.memory;
    if (Array.isArray(mem) && mem.length) {
      hasRight = true;
      const box = h('div', 'sk-st-box');
      box.append(h('div', 'sk-st-lbl', '메모리 격자 (주소 · 바이트)'));
      const grid = h('div', 'sk-mem-grid');
      for (const cell of mem) {
        const cEl = h('div', `sk-mem-cell${cell.garbage ? ' is-garbage' : ''}${cell.active ? ' is-active' : ''}`);
        cEl.dataset.skSpot = String(cell.label || cell.addr || '');
        if (cell.ptr) cEl.append(h('span', 'sk-ptr-flag', `${esc(cell.ptr)} ↓`));
        cEl.append(h('span', 'sk-mem-addr', esc(cell.addr ?? '')));
        cEl.append(h('span', 'sk-mem-val', cell.garbage ? '쓰레기값!' : esc(cell.val ?? '')));
        const meta = [cell.label, cell.bytes ? `${cell.bytes}B` : ''].filter(Boolean).join(' · ');
        if (meta) cEl.append(h('span', 'sk-mem-meta', esc(meta)));
        grid.append(cEl);
      }
      box.append(grid);
      statePane.append(box);
    }

    // 4c. Python 3-row bidirectional index matrix
    const idxMat = st.index ?? data.index;
    if (idxMat && Array.isArray(idxMat.values) && idxMat.values.length) {
      hasRight = true;
      const box = h('div', 'sk-st-box');
      box.append(h('div', 'sk-st-lbl', `${esc(idxMat.label || '시퀀스')} 양방향 인덱스`));
      const tbl = h('table', 'sk-idx-tbl');
      const n = idxMat.values.length;
      const activeSet = new Set([].concat(idxMat.active ?? []).map(Number));
      const rVal = h('tr'), rPos = h('tr'), rNeg = h('tr');
      rVal.append(h('th', '', '값'));
      rPos.append(h('th', '', '양수'));
      rNeg.append(h('th', '', '음수'));
      idxMat.values.forEach((v, i) => {
        const neg = i - n;
        const on = activeSet.has(i) || activeSet.has(neg);
        const cls = on ? 'is-hi' : '';
        const tdV = h('td', cls, esc(v)); tdV.dataset.skSpot = `${i}`;
        rVal.append(tdV);
        rPos.append(h('td', `${cls} sk-idx-pos`, String(i)));
        rNeg.append(h('td', `${cls} sk-idx-neg`, String(neg)));
      });
      tbl.append(rVal, rPos, rNeg);
      box.append(tbl);
      statePane.append(box);
    }

    // 4d. Excel 1-indexed column header table
    const ex = st.excel ?? data.excel;
    if (ex && Array.isArray(ex.cols) && ex.cols.length) {
      hasRight = true;
      const box = h('div', 'sk-st-box');
      if (ex.formula) box.append(h('div', 'sk-xl-fx', `fx  ${esc(ex.formula)}`));
      const tbl = h('table', 'sk-xl-tbl');
      const keyC = Number(ex.keyCol || 0), retC = Number(ex.retCol || 0), matchR = Number(ex.matchRow || 0);
      // 1-indexed column number banner row
      const trNum = h('tr', 'sk-xl-nums');
      ex.cols.forEach((_, ci) => {
        const cno = ci + 1;
        const cls = cno === keyC ? 'is-key' : cno === retC ? 'is-ret' : '';
        const lbl = cno === keyC ? `${cno}열 (기준)` : cno === retC ? `${cno}열 (반환)` : `${cno}열`;
        const th = h('th', cls, lbl); th.dataset.skSpot = `${cno}열`;
        trNum.append(th);
      });
      tbl.append(trNum);
      const trHd = h('tr', 'sk-xl-hd');
      ex.cols.forEach((colName, ci) => {
        const cno = ci + 1;
        const cls = cno === keyC ? 'is-key' : cno === retC ? 'is-ret' : '';
        trHd.append(h('th', cls, esc(colName)));
      });
      tbl.append(trHd);
      for (const [ri, r] of (ex.rows || []).entries()) {
        const isMatch = matchR === ri + 1;
        const tr = h('tr', isMatch ? 'is-match' : '');
        (r || []).forEach((cell, ci) => {
          const cno = ci + 1;
          const cls = cno === keyC ? 'is-key' : cno === retC ? 'is-ret' : '';
          const td = h('td', cls, esc(cell));
          if (isMatch && cno === retC) td.classList.add('is-hit');
          tr.append(td);
        });
        tbl.append(tr);
      }
      box.append(tbl);
      statePane.append(box);
    }

    // 4e. Console output
    const out = st.output ?? data.output;
    if (out != null && (Array.isArray(out) ? out.length : String(out).length)) {
      hasRight = true;
      const box = h('div', 'sk-st-box sk-out-box');
      box.append(h('div', 'sk-st-lbl', '실행 출력'));
      const lines = Array.isArray(out) ? out : String(out).split('\n');
      box.append(h('pre', 'sk-out-pre', esc(lines.join('\n'))));
      statePane.append(box);
    }

    if (hasRight) split.append(statePane);
    if (!hasCode) split.classList.add('is-single');
    body.append(split);
    card.append(body);
  }

  function bindCodeboard(card) {
    if (card._skBoundCode) return;
    card._skBoundCode = true;
    card.addEventListener('click', e => {
      const btn = e.target.closest('.sk-code-nav button[data-dir]');
      if (!btn) return;
      const data = loadState(card);
      if (!data) return;
      paintCodeStep(card, data, (data.curStep || 0) + Number(btn.dataset.dir));
      saveState(card, data);
    });
  }

  function renderCodeboard(c) {
    const card = cardShell('codeboard', c);
    const initSteps = Array.isArray(c.steps) && c.steps.length
      ? c.steps
      : [{ line: c.line ?? 0, note: c.note || '', vars: c.vars, memory: c.memory, index: c.index, excel: c.excel, output: c.output }];
    const data = {
      lang: c.lang || 'python',
      title: c.title || '',
      code: c.code || [],
      steps: initSteps,
      curStep: 0,
    };
    saveState(card, data);
    paintCodeStep(card, data, 0);
    bindCodeboard(card);
    return card;
  }

  function updateCodeboard(card, c) {
    const data = loadState(card);
    if (!data) return;
    const prev = (data.steps || []).at(-1) || {};
    const nextStep = {
      line: c.line ?? prev.line ?? 0,
      note: c.note ?? '',
      vars: c.vars !== undefined ? c.vars : prev.vars,
      memory: c.memory !== undefined ? c.memory : prev.memory,
      index: c.index !== undefined ? c.index : prev.index,
      excel: c.excel !== undefined ? c.excel : prev.excel,
      output: c.output !== undefined ? c.output : prev.output,
    };
    data.steps.push(nextStep);
    const idx = data.steps.length - 1;
    paintCodeStep(card, data, idx);
    saveState(card, data);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 5. 회계 분개장 & 홈그라운드 T계정판 (ledger + ledger_add)
  // ═══════════════════════════════════════════════════════════════════════════
  function normEntries(c) {
    const debit = [], credit = [];
    for (const d of [].concat(c.debit || [])) if (d) debit.push(d);
    for (const cr of [].concat(c.credit || [])) if (cr) credit.push(cr);
    for (const e of [].concat(c.entries || [])) {
      if (!e) continue;
      const side = String(e.side || '').toLowerCase();
      if (side === 'credit' || side === '대변' || side === '대') credit.push(e);
      else debit.push(e);
    }
    return { debit, credit };
  }

  function paintLedger(card, data) {
    card.querySelectorAll(':scope > .sk-body').forEach(n => n.remove());
    const body = h('div', 'sk-body sk-ledger-body');

    if (data.kind === 'taccount') {
      const homeLeft = String(data.home || 'left').toLowerCase() !== 'right';
      const top = h('div', 'sk-t-top');
      top.append(h('div', 'sk-t-acct', esc(data.account || data.title || '계정')));
      top.append(h('span', `sk-t-home ${homeLeft ? 'is-left' : 'is-right'}`,
        homeLeft ? '홈그라운드: 차변(좌) = 증가(+)' : '홈그라운드: 대변(우) = 증가(+)'));
      body.append(top);

      const grid = h('div', 'sk-t-grid');
      const mkCol = (items, isLeft) => {
        const isHome = isLeft === homeLeft;
        const col = h('div', `sk-t-col ${isHome ? 'is-home' : 'is-away'}`);
        col.append(h('div', 'sk-t-col-hd', `${isLeft ? '차변 (좌)' : '대변 (우)'} ${isHome ? '증가 +' : '감소 −'}`));
        for (const it of items) {
          const r = h('div', 'sk-t-row');
          r.dataset.skSpot = String(it.acct || it.label || '');
          r.append(h('span', 'sk-t-lbl', esc(it.acct || it.label || '')), h('span', 'sk-t-amt', fmtMoney(it.amt)));
          col.append(r);
        }
        return col;
      };
      grid.append(mkCol(data.debit, true), mkCol(data.credit, false));
      body.append(grid);
      if (data.balance) body.append(h('div', 'sk-t-bal', esc(data.balance)));
    } else {
      // Journal table (Debit left | Credit right + auto sum verification)
      const tbl = h('table', 'sk-j-tbl');
      tbl.innerHTML = '<thead><tr><th class="sk-j-d">차변 (좌 · Debit)</th><th class="sk-j-c">대변 (우 · Credit)</th></tr></thead>';
      const tb = document.createElement('tbody');
      const rows = Math.max(data.debit.length, data.credit.length, 1);
      for (let i = 0; i < rows; i++) {
        const d = data.debit[i], cr = data.credit[i];
        const tr = document.createElement('tr');
        const tdD = h('td', 'sk-j-d');
        if (d) {
          tdD.dataset.skSpot = String(d.acct || '');
          tdD.innerHTML = `<div class="sk-j-cell"><span class="sk-j-acct">(차) ${esc(d.acct || '')}${d.tag ? `<em class="sk-j-tag">${esc(d.tag)}</em>` : ''}</span><span class="sk-j-amt">${fmtMoney(d.amt)}</span></div>`;
        }
        const tdC = h('td', 'sk-j-c');
        if (cr) {
          tdC.dataset.skSpot = String(cr.acct || '');
          tdC.innerHTML = `<div class="sk-j-cell"><span class="sk-j-acct">(대) ${esc(cr.acct || '')}${cr.tag ? `<em class="sk-j-tag">${esc(cr.tag)}</em>` : ''}</span><span class="sk-j-amt">${fmtMoney(cr.amt)}</span></div>`;
        }
        tr.append(tdD, tdC);
        tb.append(tr);
      }
      tbl.append(tb);
      body.append(tbl);

      const sumD = data.debit.reduce((a, x) => a + parseMoney(x.amt), 0);
      const sumC = data.credit.reduce((a, x) => a + parseMoney(x.amt), 0);
      const balanced = sumD === sumC && sumD > 0;
      const foot = h('div', `sk-j-foot ${balanced ? 'is-ok' : sumD || sumC ? 'is-diff' : ''}`);
      foot.append(
        h('span', '', `차변 합계 ${sumD.toLocaleString('ko-KR')}`),
        h('span', 'sk-j-eq', balanced ? '= 일치 ✓' : sumD || sumC ? '≠ 불일치!' : ''),
        h('span', '', `대변 합계 ${sumC.toLocaleString('ko-KR')}`)
      );
      if (data.tx) foot.append(h('span', 'sk-tx-badge', esc(data.tx)));
      body.append(foot);
    }
    card.append(body);
  }

  function renderLedger(c) {
    const card = cardShell('ledger', c);
    const { debit, credit } = normEntries(c);
    const data = {
      kind: c.kind === 'taccount' ? 'taccount' : 'journal',
      title: c.title || '',
      account: c.account || '',
      home: c.home || 'left',
      tx: c.tx || '',
      balance: c.balance || '',
      debit,
      credit,
    };
    saveState(card, data);
    paintLedger(card, data);
    return card;
  }

  function updateLedger(card, c) {
    const data = loadState(card);
    if (!data) return;
    const { debit, credit } = normEntries(c);
    data.debit.push(...debit);
    data.credit.push(...credit);
    if (c.tx) data.tx = c.tx;
    if (c.balance) data.balance = c.balance;
    saveState(card, data);
    paintLedger(card, data);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 6. 외국어 예문·성조·원어 발음 카드 (langboard — Web Speech API 0원)
  // ═══════════════════════════════════════════════════════════════════════════
  function formatRubyAndFocus(raw, focus) {
    // Convert "漢字(ふりがな)" into <ruby>漢字<rt>ふりがな</rt></ruby>
    let out = '';
    const re = /([\u3400-\u9fff々]+)\(([\u3040-\u30ff]+)\)/g;
    let last = 0;
    const wrapFocus = str => {
      let s = esc(str);
      if (focus) {
        const ef = esc(focus);
        const i = s.indexOf(ef);
        if (i >= 0) s = s.slice(0, i) + `<span class="sk-lg-focus" data-sk-spot="${ef}">${ef}</span>` + s.slice(i + ef.length);
      }
      return s;
    };
    for (let m; (m = re.exec(raw));) {
      if (m.index > last) out += wrapFocus(raw.slice(last, m.index));
      out += `<ruby>${esc(m[1])}<rt>${esc(m[2])}</rt></ruby>`;
      last = m.index + m[0].length;
    }
    if (last < raw.length) out += wrapFocus(raw.slice(last));
    return out;
  }

  function buildToneSvg(activeTones) {
    const on = new Set([].concat(activeTones === true ? [1, 2, 3, 4] : activeTones || []).map(Number));
    const W = 520, H = 138;
    const svg = svgEl('svg', { class: 'sk-svg sk-tone-svg', viewBox: `0 0 ${W} ${H}` });
    const top = 26, bot = 104, step = (bot - top) / 4;
    const yOf = lvl => bot - (lvl - 1) * step;

    // 5-level horizontal pitch grid (1~5)
    for (let lvl = 1; lvl <= 5; lvl++) {
      const y = yOf(lvl);
      svg.append(svgEl('line', { x1: 30, y1: y, x2: W - 12, y2: y, class: 'sk-tone-grid' }));
      svg.append(svgEl('text', { x: 18, y: y + 4, 'text-anchor': 'middle', class: 'sk-tone-lvl' }, String(lvl)));
    }
    const defs = [
      { n: 1, name: '1성 (5→5)', sub: '높고 평평', d: (x) => `M ${x} ${yOf(5)} L ${x + 76} ${yOf(5)}`, col: 'blue' },
      { n: 2, name: '2성 (3→5)', sub: '응? ↗', d: (x) => `M ${x} ${yOf(3)} Q ${x + 42} ${yOf(3.8)} ${x + 76} ${yOf(5)}`, col: 'green' },
      { n: 3, name: '3성 (2→1→4)', sub: '내려갔다 ↗', d: (x) => `M ${x} ${yOf(2)} Q ${x + 32} ${yOf(0.8)} ${x + 76} ${yOf(4)}`, col: 'orange' },
      { n: 4, name: '4성 (5→1)', sub: '짧고 강하게 ↘', d: (x) => `M ${x} ${yOf(5)} L ${x + 76} ${yOf(1)}`, col: 'red' },
    ];
    defs.forEach((t, i) => {
      const x = 48 + i * 116;
      const isAct = on.size === 0 || on.has(t.n);
      const g = svgEl('g', { class: `sk-tone-g sk-tone-${t.col}${isAct ? ' is-on' : ' is-dim'}`, 'data-sk-spot': `${t.n}성` });
      g.append(svgEl('path', { d: t.d(x), class: 'sk-tone-path' }));
      g.append(svgEl('text', { x: x + 38, y: 16, 'text-anchor': 'middle', class: 'sk-tone-name' }, t.name));
      g.append(svgEl('text', { x: x + 38, y: 126, 'text-anchor': 'middle', class: 'sk-tone-sub' }, t.sub));
      svg.append(g);
    });
    return svg;
  }

  function speakNative(text, langCode, rate, btn) {
    if (!text || !root.speechSynthesis) return;
    const bcp = { ja: 'ja-JP', zh: 'zh-CN', en: 'en-US', ko: 'ko-KR' }[String(langCode || '').toLowerCase()] || langCode || 'en-US';
    try {
      root.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = bcp;
      u.rate = rate;
      const voices = root.speechSynthesis.getVoices?.() || [];
      const prefix = bcp.slice(0, 2).toLowerCase();
      const pick = voices.find(v => v.lang?.toLowerCase().startsWith(bcp.toLowerCase()))
        || voices.find(v => v.lang?.toLowerCase().startsWith(prefix));
      if (pick) u.voice = pick;
      btn?.classList.add('is-speaking');
      u.onend = u.onerror = () => btn?.classList.remove('is-speaking');
      root.speechSynthesis.speak(u);
    } catch {
      btn?.classList.remove('is-speaking');
    }
  }

  function paintLangboard(card, data) {
    card.querySelectorAll(':scope > .sk-body').forEach(n => n.remove());
    const body = h('div', 'sk-body sk-lang-body');

    // Optional Chinese 5-level tone chart
    if (data.tones) {
      body.append(buildToneSvg(data.tones));
    }

    // Optional English-misreading strikethrough corrections
    if (Array.isArray(data.corrections) && data.corrections.length) {
      const box = h('div', 'sk-corr-list');
      for (const cr of data.corrections) {
        const chip = h('div', 'sk-corr-chip');
        chip.dataset.skSpot = String(cr.wrong || cr.right || '');
        chip.innerHTML = `<del class="sk-corr-no">${esc(cr.wrong || '')}</del><span class="sk-corr-arr">→</span><strong class="sk-corr-ok">${esc(cr.right || '')}</strong>${cr.example ? `<span class="sk-corr-ex">${esc(cr.example)}</span>` : ''}`;
        box.append(chip);
      }
      body.append(box);
    }

    // Sentence / contrast pairs with Web Speech native audio buttons
    const items = [].concat(data.pairs || data.items || []);
    if (items.length) {
      const list = h('div', 'sk-lg-list');
      for (const it of items) {
        const row = h('div', 'sk-lg-item');
        const lang = it.lang || data.lang || 'ja';
        const rawSrc = String(it.ruby || it.text || '');
        const speakText = String(it.speak || it.text || rawSrc.replace(/\([\u3040-\u30ff]+\)/g, '')).trim();
        row.dataset.skSpot = it.focus || it.tag || speakText.slice(0, 16);

        const main = h('div', 'sk-lg-main');
        const line = h('div', 'sk-lg-orig', formatRubyAndFocus(rawSrc, it.focus));
        if (it.tag) line.append(h('span', 'sk-lg-tag', esc(it.tag)));
        main.append(line);
        if (it.pinyin || it.pron) {
          main.append(h('div', 'sk-lg-pron', [it.pinyin, it.pron].filter(Boolean).map(esc).join('  ·  ')));
        }
        if (it.ko) main.append(h('div', 'sk-lg-ko', esc(it.ko)));
        row.append(main);

        if (speakText) {
          const ctrls = h('div', 'sk-lg-audio');
          const b1 = h('button', 'sk-audio-btn', '🔊 듣기');
          b1.type = 'button'; b1.dataset.say = speakText; b1.dataset.lang = lang; b1.dataset.rate = '1';
          const b2 = h('button', 'sk-audio-btn is-slow', '🐢 0.7×');
          b2.type = 'button'; b2.dataset.say = speakText; b2.dataset.lang = lang; b2.dataset.rate = '0.7';
          ctrls.append(b1, b2);
          row.append(ctrls);
        }
        list.append(row);
      }
      body.append(list);
    }

    card.append(body);
  }

  function bindLangboard(card) {
    if (card._skBoundLang) return;
    card._skBoundLang = true;
    card.addEventListener('click', e => {
      const btn = e.target.closest('.sk-audio-btn');
      if (!btn) return;
      speakNative(btn.dataset.say, btn.dataset.lang, Number(btn.dataset.rate) || 1, btn);
    });
  }

  function renderLangboard(c) {
    const card = cardShell('langboard', c);
    const data = {
      lang: c.lang || 'ja',
      title: c.title || '',
      tones: c.tones || false,
      corrections: c.corrections || null,
      pairs: c.pairs || null,
      items: c.items || null,
    };
    saveState(card, data);
    paintLangboard(card, data);
    bindLangboard(card);
    return card;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 7A. 경제 곡선 이동 시뮬레이터 (econ + econ_shift)
  // ═══════════════════════════════════════════════════════════════════════════
  function paintEcon(card, data) {
    const a = num(data.demand?.a, 10), b = Math.max(0.2, num(data.demand?.b, 1));
    const c0 = num(data.supply?.c, 1), d = Math.max(0.2, num(data.supply?.d, 1));
    const dd = num(data.dd, 0), ds = num(data.ds, 0);
    const showPrice = data.price != null && data.price !== '';
    const Pfix = showPrice ? num(data.price, 5.5) : null;
    const showTr = !!data.tr;

    // Equilibrium: a - b(Q - dd) = c0 + d(Q - ds)  =>  Q* = (a - c0 + b*dd + d*ds) / (b + d)
    const q0 = (a - c0) / (b + d), p0 = a - b * q0;
    const q1 = (a - c0 + b * dd + d * ds) / (b + d), p1 = a - b * (q1 - dd);

    const Qmax = Math.max(12, Math.ceil(Math.max(a / b, q1 + 4, q0 + 4)));
    const Pmax = Math.max(12, Math.ceil(Math.max(a + 2, p1 + 3, p0 + 3)));

    const W = 470, H = 296, padL = 62, padR = 28, padT = 26, padB = 42;
    const xOf = q => padL + (Math.max(0, Math.min(Qmax, q)) / Qmax) * (W - padL - padR);
    const yOf = p => H - padB - (Math.max(0, Math.min(Pmax, p)) / Pmax) * (H - padT - padB);

    const svgWrap = card.querySelector('.sk-econ-stage');
    if (!svgWrap) return;
    svgWrap.replaceChildren();
    const svg = svgEl('svg', { class: 'sk-svg sk-econ-svg', viewBox: `0 0 ${W} ${H}` });

    // Axes (P vertical, Q horizontal)
    svg.append(svgEl('line', { x1: padL, y1: padT - 4, x2: padL, y2: H - padB, class: 'sk-axis-ln' }));
    svg.append(svgEl('line', { x1: padL, y1: H - padB, x2: W - padR + 6, y2: H - padB, class: 'sk-axis-ln' }));
    svg.append(svgEl('text', { x: padL - 6, y: padT - 10, 'text-anchor': 'start', class: 'sk-econ-ax' }, 'P (가격)'));
    svg.append(svgEl('text', { x: W - padR + 4, y: H - padB + 26, 'text-anchor': 'end', class: 'sk-econ-ax' }, 'Q (수량)'));
    svg.append(svgEl('text', { x: padL - 10, y: H - padB + 16, 'text-anchor': 'end', class: 'sk-econ-ax-o' }, '0'));

    // Helper: clip linear P = m*Q + k to [0..Qmax] x [0..Pmax]
    const clipLine = (m, k) => {
      const pts = [];
      const add = (q, p) => { if (q >= -1e-4 && q <= Qmax + 1e-4 && p >= -1e-4 && p <= Pmax + 1e-4) pts.push([Math.max(0, Math.min(Qmax, q)), Math.max(0, Math.min(Pmax, p))]); };
      add(0, k);
      add(Qmax, m * Qmax + k);
      if (Math.abs(m) > 1e-6) {
        add(-k / m, 0);
        add((Pmax - k) / m, Pmax);
      }
      pts.sort((u, v) => u[0] - v[0]);
      // dedupe endpoints
      const uniq = [];
      for (const p of pts) if (!uniq.length || Math.hypot(p[0] - uniq.at(-1)[0], p[1] - uniq.at(-1)[1]) > 0.05) uniq.push(p);
      return uniq.length >= 2 ? [uniq[0], uniq.at(-1)] : null;
    };

    // Optional Total Revenue (TR) gain vs loss shaded rectangles (comparing p0 vs Pfix on Demand)
    if (showTr && Pfix != null) {
      const qAtP = Math.max(0, (a - Pfix) / b + dd);
      const qBase = Math.max(0, q0);
      if (Pfix < p0 && qAtP > qBase) {
        // Price dropped: Loss (top-left) vs Gain (bottom-right)
        svg.append(svgEl('rect', { x: xOf(0), y: yOf(p0), width: Math.max(0, xOf(qBase) - xOf(0)), height: Math.max(0, yOf(Pfix) - yOf(p0)), class: 'sk-tr-loss', 'data-sk-spot': '손실' }));
        svg.append(svgEl('rect', { x: xOf(qBase), y: yOf(Pfix), width: Math.max(0, xOf(qAtP) - xOf(qBase)), height: Math.max(0, yOf(0) - yOf(Pfix)), class: 'sk-tr-gain', 'data-sk-spot': '이득' }));
      } else if (Pfix > p0 && qAtP < qBase) {
        svg.append(svgEl('rect', { x: xOf(0), y: yOf(Pfix), width: Math.max(0, xOf(qAtP) - xOf(0)), height: Math.max(0, yOf(p0) - yOf(Pfix)), class: 'sk-tr-gain', 'data-sk-spot': '이득' }));
        svg.append(svgEl('rect', { x: xOf(qAtP), y: yOf(p0), width: Math.max(0, xOf(qBase) - xOf(qAtP)), height: Math.max(0, yOf(0) - yOf(p0)), class: 'sk-tr-loss', 'data-sk-spot': '손실' }));
      }
    }

    // Ghost baseline D0, S0 when shifted
    const d0Seg = clipLine(-b, a), s0Seg = clipLine(d, c0);
    if (Math.abs(dd) > 0.05 && d0Seg) {
      svg.append(svgEl('line', { x1: xOf(d0Seg[0][0]), y1: yOf(d0Seg[0][1]), x2: xOf(d0Seg[1][0]), y2: yOf(d0Seg[1][1]), class: 'sk-econ-ghost is-d' }));
      svg.append(svgEl('text', { x: xOf(d0Seg[1][0]) - 4, y: yOf(d0Seg[1][1]) - 6, class: 'sk-econ-lbl is-ghost' }, 'D₀'));
    }
    if (Math.abs(ds) > 0.05 && s0Seg) {
      svg.append(svgEl('line', { x1: xOf(s0Seg[0][0]), y1: yOf(s0Seg[0][1]), x2: xOf(s0Seg[1][0]), y2: yOf(s0Seg[1][1]), class: 'sk-econ-ghost is-s' }));
      svg.append(svgEl('text', { x: xOf(s0Seg[1][0]) - 18, y: yOf(s0Seg[1][1]) + 14, class: 'sk-econ-lbl is-ghost' }, 'S₀'));
    }

    // Active Demand D and Supply S
    const d1Seg = clipLine(-b, a + b * dd), s1Seg = clipLine(d, c0 - d * ds);
    if (d1Seg) {
      svg.append(svgEl('line', { x1: xOf(d1Seg[0][0]), y1: yOf(d1Seg[0][1]), x2: xOf(d1Seg[1][0]), y2: yOf(d1Seg[1][1]), class: 'sk-econ-curve is-d', 'data-sk-spot': '수요곡선' }));
      svg.append(svgEl('text', { x: Math.min(W - 22, xOf(d1Seg[1][0]) + 4), y: Math.max(padT + 14, yOf(d1Seg[1][1]) - 4), class: 'sk-econ-lbl is-d' }, Math.abs(dd) > 0.05 ? 'D₁' : (data.demand?.label || 'D')));
    }
    if (s1Seg) {
      svg.append(svgEl('line', { x1: xOf(s1Seg[0][0]), y1: yOf(s1Seg[0][1]), x2: xOf(s1Seg[1][0]), y2: yOf(s1Seg[1][1]), class: 'sk-econ-curve is-s', 'data-sk-spot': '공급곡선' }));
      svg.append(svgEl('text', { x: Math.min(W - 22, xOf(s1Seg[1][0]) + 4), y: Math.max(padT + 14, yOf(s1Seg[1][1]) + 4), class: 'sk-econ-lbl is-s' }, Math.abs(ds) > 0.05 ? 'S₁' : (data.supply?.label || 'S')));
    }

    // P → Q reverse dashed 'ㄷ' trace for equilibrium E1
    if (q1 > 0 && p1 > 0 && q1 < Qmax && p1 < Pmax) {
      const ex = xOf(q1), ey = yOf(p1);
      svg.append(svgEl('line', { x1: padL, y1: ey, x2: ex, y2: ey, class: 'sk-econ-dash' }));
      svg.append(svgEl('line', { x1: ex, y1: ey, x2: ex, y2: H - padB, class: 'sk-econ-dash' }));
      svg.append(svgEl('circle', { cx: ex, cy: ey, r: 6, class: 'sk-econ-eq', 'data-sk-spot': '균형점' }));
      svg.append(svgEl('text', { x: padL - 7, y: ey + 4, 'text-anchor': 'end', class: 'sk-econ-tick' }, `P* ${p1.toFixed(1)}`));
      svg.append(svgEl('text', { x: ex, y: H - padB + 16, 'text-anchor': 'middle', class: 'sk-econ-tick' }, `Q* ${q1.toFixed(1)}`));
      svg.append(svgEl('text', { x: ex + 9, y: ey - 8, class: 'sk-econ-elbl' }, Math.abs(dd) > 0.05 || Math.abs(ds) > 0.05 ? 'E₁' : 'E'));
    }

    // Fixed Price line → Excess Demand / Excess Supply bracket & bubble
    let excessText = '';
    if (showPrice && Pfix != null && Pfix > 0 && Pfix < Pmax) {
      const py = yOf(Pfix);
      const qd = Math.max(0, Math.min(Qmax, (a - Pfix) / b + dd));
      const qs = Math.max(0, Math.min(Qmax, (Pfix - c0) / d + ds));
      svg.append(svgEl('line', { x1: padL, y1: py, x2: W - padR, y2: py, class: 'sk-econ-pline', 'data-sk-spot': '가격선' }));
      svg.append(svgEl('text', { x: padL - 7, y: py + 4, 'text-anchor': 'end', class: 'sk-econ-plbl' }, `P=${Pfix.toFixed(1)}`));
      svg.append(svgEl('line', { x1: xOf(qd), y1: py, x2: xOf(qd), y2: H - padB, class: 'sk-econ-subdash is-d' }));
      svg.append(svgEl('line', { x1: xOf(qs), y1: py, x2: xOf(qs), y2: H - padB, class: 'sk-econ-subdash is-s' }));
      if (Math.abs(qd - qs) > 0.25) {
        const isExcessD = qd > qs;
        const x1 = xOf(Math.min(qd, qs)), x2 = xOf(Math.max(qd, qs));
        svg.append(svgEl('line', { x1, y1: py, x2, y2: py, class: `sk-econ-gap ${isExcessD ? 'is-ed' : 'is-es'}` }));
        const call = isExcessD ? `초과수요 (${(qd - qs).toFixed(1)}) "더 줄게 팔아!"` : `초과공급 (${(qs - qd).toFixed(1)}) "싸게 넘길게 사 가!"`;
        excessText = call;
        const bx = Math.max(padL + 90, Math.min(W - padR - 90, (x1 + x2) / 2));
        const by = isExcessD ? Math.min(H - padB - 14, py + 24) : Math.max(padT + 14, py - 14);
        svg.append(svgEl('text', { x: bx, y: by, 'text-anchor': 'middle', class: `sk-econ-call ${isExcessD ? 'is-ed' : 'is-es'}`, 'data-sk-spot': isExcessD ? '초과수요' : '초과공급' }, call));
      }
    }

    svgWrap.append(svg);

    // Live readout chips
    const read = card.querySelector('.sk-econ-readout');
    if (read) {
      const dp = p1 - p0, dq = q1 - q0;
      const arrow = v => (v > 0.05 ? '↑' : v < -0.05 ? '↓' : '—');
      const bits = [
        `<span class="sk-ec-chip">균형가격 <b>P* = ${p1.toFixed(1)}</b> ${arrow(dp)}</span>`,
        `<span class="sk-ec-chip">균형거래량 <b>Q* = ${q1.toFixed(1)}</b> ${arrow(dq)}</span>`,
      ];
      if (showTr && Pfix != null) {
        const qAtP = Math.max(0, (a - Pfix) / b + dd);
        const tr0 = p0 * q0, tr1 = Pfix * qAtP;
        bits.push(`<span class="sk-ec-chip is-tr">총수입 TR: ${tr0.toFixed(1)} → <b>${tr1.toFixed(1)}</b> (${tr1 >= tr0 ? '+' : ''}${(tr1 - tr0).toFixed(1)})</span>`);
      } else if (excessText) {
        bits.push(`<span class="sk-ec-chip is-warn">${esc(excessText)}</span>`);
      }
      read.innerHTML = bits.join('');
    }
  }

  function buildEconControls(card, data) {
    const ctrl = h('div', 'sk-econ-ctrl');
    const mkSlider = (key, label, min, max, step, val) => {
      const row = h('label', 'sk-ec-sl');
      const hd = h('div', 'sk-ec-sl-hd', `<span>${esc(label)}</span><output class="sk-ec-val">${Number(val).toFixed(1)}</output>`);
      const rng = document.createElement('input');
      rng.type = 'range'; rng.className = 'sk-ec-rng';
      rng.dataset.key = key; rng.min = String(min); rng.max = String(max); rng.step = String(step); rng.value = String(val);
      row.append(hd, rng);
      return row;
    };
    ctrl.append(
      mkSlider('dd', '수요 이동 (ΔD · 좌← / →우)', -3, 3, 0.5, num(data.dd, 0)),
      mkSlider('ds', '공급 이동 (ΔS · 좌← / →우)', -3, 3, 0.5, num(data.ds, 0))
    );
    if (data.price != null || data.tr) {
      ctrl.append(mkSlider('price', '시장 가격선 (P)', 1, 9.5, 0.5, num(data.price, 5.5)));
    }
    const reset = h('button', 'sk-btn sk-econ-reset', '처음 균형으로');
    reset.type = 'button';
    ctrl.append(reset);
    return ctrl;
  }

  function bindEcon(card) {
    if (card._skBoundEcon) return;
    card._skBoundEcon = true;
    card.addEventListener('input', e => {
      const rng = e.target.closest('.sk-ec-rng');
      if (!rng) return;
      const data = loadState(card);
      if (!data) return;
      const v = Number(rng.value);
      data[rng.dataset.key] = v;
      const out = rng.closest('.sk-ec-sl')?.querySelector('.sk-ec-val');
      if (out) out.textContent = v.toFixed(1);
      saveState(card, data);
      paintEcon(card, data);
    });
    card.addEventListener('click', e => {
      if (!e.target.closest('.sk-econ-reset')) return;
      const data = loadState(card);
      if (!data) return;
      data.dd = 0; data.ds = 0;
      if (data.initPrice != null) data.price = data.initPrice;
      card.querySelectorAll('.sk-ec-rng').forEach(rng => {
        const v = num(data[rng.dataset.key], 0);
        rng.value = String(v);
        const out = rng.closest('.sk-ec-sl')?.querySelector('.sk-ec-val');
        if (out) out.textContent = v.toFixed(1);
      });
      saveState(card, data);
      paintEcon(card, data);
    });
  }

  function renderEcon(c) {
    const card = cardShell('econ', c);
    const data = {
      title: c.title || '',
      demand: c.demand || { a: 10, b: 1, label: 'D' },
      supply: c.supply || { c: 1, d: 1, label: 'S' },
      dd: num(c.dd ?? c.demand?.shift, 0),
      ds: num(c.ds ?? c.supply?.shift, 0),
      price: c.price != null ? num(c.price, 5.5) : (c.tr ? 4 : null),
      initPrice: c.price != null ? num(c.price, 5.5) : (c.tr ? 4 : null),
      tr: !!c.tr,
    };
    saveState(card, data);
    const body = h('div', 'sk-body sk-econ-body');
    body.append(h('div', 'sk-econ-stage'), h('div', 'sk-econ-readout'), buildEconControls(card, data));
    card.append(body);
    paintEcon(card, data);
    bindEcon(card);
    return card;
  }

  function updateEcon(card, c) {
    const data = loadState(card);
    if (!data) return;
    if (c.dd !== undefined) data.dd = num(c.dd, data.dd);
    if (c.ds !== undefined) data.ds = num(c.ds, data.ds);
    if (c.price !== undefined) data.price = num(c.price, data.price);
    if (c.tr !== undefined) data.tr = !!c.tr;
    card.querySelectorAll('.sk-ec-rng').forEach(rng => {
      const v = num(data[rng.dataset.key], 0);
      rng.value = String(v);
      const out = rng.closest('.sk-ec-sl')?.querySelector('.sk-ec-val');
      if (out) out.textContent = v.toFixed(1);
    });
    saveState(card, data);
    paintEcon(card, data);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 7B. 화성학 소리 나는 건반 (piano — Web Audio API 0원!)
  // ═══════════════════════════════════════════════════════════════════════════
  const KO_TO_NOTE = { 도: 'C', 레: 'D', 미: 'E', 파: 'F', 솔: 'G', 라: 'A', 시: 'B' };
  const FLAT_TO_SHARP = { Db: 'C#', Eb: 'D#', Gb: 'F#', Ab: 'G#', Bb: 'A#' };
  const NOTE_SEMI = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
  const WHITE_NAMES = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
  const WHITE_KO = { C: '도', D: '레', E: '미', F: '파', G: '솔', A: '라', B: '시' };

  function normNote(raw, defOct = 4) {
    let s = String(raw || '').trim();
    if (!s) return '';
    if (KO_TO_NOTE[s[0]]) {
      const rest = s.slice(1).replace(/♯/g, '#').replace(/♭/g, 'b');
      s = KO_TO_NOTE[s[0]] + rest;
    }
    const m = /^([A-Ga-g])([#b♯♭]?)(\d?)$/.exec(s);
    if (!m) return '';
    let base = m[1].toUpperCase() + (m[2] === '♯' ? '#' : m[2] === '♭' ? 'b' : m[2]);
    if (FLAT_TO_SHARP[base]) base = FLAT_TO_SHARP[base];
    const oct = m[3] ? Number(m[3]) : defOct;
    return `${base}${oct}`;
  }

  function noteFreq(noteId) {
    const m = /^([A-G]#?)(\d)$/.exec(noteId);
    if (!m) return 440;
    const midi = (Number(m[2]) + 1) * 12 + (NOTE_SEMI[m[1]] ?? 0);
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  let audioCtx = null;
  function playTone(noteId, delaySec = 0, durSec = 0.85) {
    const AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return;
    try {
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const t0 = audioCtx.currentTime + delaySec;
      const freq = noteFreq(noteId);
      const gain = audioCtx.createGain();
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.24, t0 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.08, t0 + 0.25);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durSec);
      gain.connect(audioCtx.destination);

      // Warm electric-piano dual harmonic voice (fundamental + gentle 2nd harmonic)
      const o1 = audioCtx.createOscillator(), o2 = audioCtx.createOscillator(), g2 = audioCtx.createGain();
      o1.type = 'triangle'; o1.frequency.setValueAtTime(freq, t0);
      o2.type = 'sine'; o2.frequency.setValueAtTime(freq * 2, t0);
      g2.gain.setValueAtTime(0.22, t0);
      o1.connect(gain);
      o2.connect(g2); g2.connect(gain);
      o1.start(t0); o2.start(t0);
      o1.stop(t0 + durSec + 0.03); o2.stop(t0 + durSec + 0.03);
    } catch {}
  }

  function paintPiano(card, data) {
    card.querySelectorAll(':scope > .sk-body').forEach(n => n.remove());
    const body = h('div', 'sk-body sk-piano-body');

    const oct0 = Number(data.startOctave) || 4;
    const hiNotes = [].concat(data.highlight || []).map(n => normNote(n, oct0)).filter(Boolean);
    const hiSet = new Set(hiNotes);
    const fingers = {};
    for (const [k, v] of Object.entries(data.fingers || {})) {
      const nk = normNote(k, oct0);
      if (nk) fingers[nk] = String(v);
    }

    // Header bar with chord name + interactive sound buttons
    const bar = h('div', 'sk-piano-bar');
    const info = h('div', 'sk-piano-info');
    if (data.chordName) info.append(h('strong', 'sk-chord-name', esc(data.chordName)));
    if (Array.isArray(data.intervals) && data.intervals.length) {
      for (const iv of data.intervals) info.append(h('span', 'sk-iv-pill', esc(iv)));
    }
    bar.append(info);
    if (hiNotes.length) {
      const acts = h('div', 'sk-piano-acts');
      const bChord = h('button', 'sk-btn sk-p-chord', '♪ 화음 듣기'); bChord.type = 'button';
      const bArp = h('button', 'sk-btn sk-p-arp', '♬ 차례로 듣기'); bArp.type = 'button';
      acts.append(bChord, bArp);
      bar.append(acts);
    }
    body.append(bar);

    // 2-octave SVG keyboard (14 white keys)
    const kw = 36, kh = 146, bkw = 22, bkh = 80, padX = 10, topY = 26;
    const W = padX * 2 + 14 * kw, H = topY + kh + 26;
    const svg = svgEl('svg', { class: 'sk-svg sk-piano-svg', viewBox: `0 0 ${W} ${H}` });

    // Natural half-step markers (E-F 미-파, B-C 시-도)
    const showHalf = data.halfSteps !== false;
    const whiteKeys = [];
    for (let o = 0; o < 2; o++) {
      const oct = oct0 + o;
      for (let wi = 0; wi < 7; wi++) {
        const name = WHITE_NAMES[wi], id = `${name}${oct}`;
        const x = padX + (o * 7 + wi) * kw;
        whiteKeys.push({ id, name, oct, x });
      }
    }

    // Subtle architectural fallboard rail resting directly on the board
    svg.append(svgEl('rect', { x: padX - 2, y: topY - 4, width: 14 * kw + 3, height: 5.5, rx: 2.5, class: 'sk-piano-rail' }));

    // Draw white keys first
    whiteKeys.forEach(k => {
      const on = hiSet.has(k.id);
      const g = svgEl('g', { class: `sk-key sk-key-w${on ? ' is-hi' : ''}`, 'data-note': k.id, 'data-sk-spot': `${WHITE_KO[k.name]}(${k.id})` });
      g.append(svgEl('rect', { x: k.x, y: topY, width: kw - 1, height: kh, rx: 4, class: 'sk-kw-rect' }));
      g.append(svgEl('text', { x: k.x + kw / 2, y: topY + kh - 24, 'text-anchor': 'middle', class: 'sk-kw-ko' }, WHITE_KO[k.name]));
      g.append(svgEl('text', { x: k.x + kw / 2, y: topY + kh - 8, 'text-anchor': 'middle', class: 'sk-kw-en' }, k.id));
      if (fingers[k.id]) {
        g.append(svgEl('circle', { cx: k.x + kw / 2, cy: topY + kh - 48, r: 9.5, class: 'sk-finger-dot' }));
        g.append(svgEl('text', { x: k.x + kw / 2, y: topY + kh - 44.5, 'text-anchor': 'middle', class: 'sk-finger-num' }, fingers[k.id]));
      }
      svg.append(g);
    });

    // Draw black keys on top
    const HAS_SHARP = new Set(['C', 'D', 'F', 'G', 'A']);
    whiteKeys.forEach(k => {
      if (!HAS_SHARP.has(k.name)) return;
      const id = `${k.name}#${k.oct}`;
      const on = hiSet.has(id);
      const bx = k.x + kw - bkw / 2 - 0.5;
      const g = svgEl('g', { class: `sk-key sk-key-b${on ? ' is-hi' : ''}`, 'data-note': id, 'data-sk-spot': id });
      g.append(svgEl('rect', { x: bx, y: topY, width: bkw, height: bkh, rx: 3, class: 'sk-kb-rect' }));
      g.append(svgEl('line', { x1: bx + 4, y1: topY + 3.5, x2: bx + bkw - 4, y2: topY + 3.5, class: 'sk-kb-sheen' }));
      if (fingers[id]) {
        g.append(svgEl('circle', { cx: bx + bkw / 2, cy: topY + bkh - 16, r: 8.5, class: 'sk-finger-dot' }));
        g.append(svgEl('text', { x: bx + bkw / 2, y: topY + bkh - 12.5, 'text-anchor': 'middle', class: 'sk-finger-num' }, fingers[id]));
      }
      svg.append(g);
    });

    // Natural half-step brackets (미-파, 시-도) above keyboard
    if (showHalf) {
      whiteKeys.forEach((k, idx) => {
        if ((k.name === 'E' || k.name === 'B') && idx < whiteKeys.length - 1) {
          const xMid = k.x + kw;
          const lbl = k.name === 'E' ? '미-파 반음!' : '시-도 반음!';
          const g = svgEl('g', { class: 'sk-half-mark', 'data-sk-spot': k.name === 'E' ? '미-파' : '시-도' });
          g.append(svgEl('path', { d: `M ${xMid - 12} ${topY - 3} L ${xMid - 12} ${topY - 9} L ${xMid + 12} ${topY - 9} L ${xMid + 12} ${topY - 3}`, class: 'sk-half-br' }));
          g.append(svgEl('text', { x: xMid, y: topY - 12, 'text-anchor': 'middle', class: 'sk-half-lbl' }, lbl));
          svg.append(g);
        }
      });
    }

    body.append(svg);
    body.append(h('div', 'sk-piano-hint', '건반을 직접 누르면 실제 소리가 나요'));
    card.append(body);
  }

  function flashKey(card, noteId, ms = 360) {
    const k = card.querySelector(`.sk-key[data-note="${CSS.escape(noteId)}"]`);
    if (!k) return;
    k.classList.add('is-pressed');
    setTimeout(() => k.classList.remove('is-pressed'), ms);
  }

  function bindPiano(card) {
    if (card._skBoundPiano) return;
    card._skBoundPiano = true;
    card.addEventListener('pointerdown', e => {
      const key = e.target.closest('.sk-key[data-note]');
      if (!key) return;
      e.preventDefault();
      const note = key.dataset.note;
      playTone(note, 0, 0.9);
      flashKey(card, note, 340);
    });
    card.addEventListener('click', e => {
      const data = loadState(card);
      if (!data) return;
      const oct0 = Number(data.startOctave) || 4;
      const notes = [].concat(data.highlight || []).map(n => normNote(n, oct0)).filter(Boolean);
      if (!notes.length) return;
      if (e.target.closest('.sk-p-chord')) {
        notes.forEach(n => { playTone(n, 0, 1.25); flashKey(card, n, 600); });
      } else if (e.target.closest('.sk-p-arp')) {
        notes.forEach((n, i) => {
          playTone(n, i * 0.28, 0.95);
          setTimeout(() => flashKey(card, n, 380), i * 280);
        });
      }
    });
  }

  function renderPiano(c) {
    const card = cardShell('piano', c);
    const data = {
      title: c.title || '',
      startOctave: c.startOctave ?? 4,
      highlight: c.highlight || [],
      fingers: c.fingers || {},
      halfSteps: c.halfSteps !== false,
      chordName: c.chordName || '',
      intervals: c.intervals || [],
    };
    saveState(card, data);
    paintPiano(card, data);
    bindPiano(card);
    return card;
  }


  // ═══════════════════════════════════════════════════════════════════════════
  // 9. 실물 웹 사진 + 출처 표기 카드 (webphoto)
  // ═══════════════════════════════════════════════════════════════════════════
  function openPhotoLightbox(src, caption, source, sourceUrl) {
    const prev = document.querySelector('.sk-wp-modal');
    if (prev) prev.remove();
    const modal = document.createElement('div');
    modal.className = 'sk-wp-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    const safeHref = /^https?:\/\//i.test(sourceUrl || '') ? sourceUrl : '';
    modal.innerHTML =
      `<div class="sk-wp-modal-box">` +
        `<button type="button" class="sk-wp-modal-close" aria-label="닫기">✕</button>` +
        `<img class="sk-wp-modal-img" src="${esc(src)}" alt="${esc(caption || '참고 사진')}" referrerpolicy="no-referrer">` +
        `<div class="sk-wp-modal-bar">` +
          `<span class="sk-wp-modal-cap">${esc(caption || '')}</span>` +
          (safeHref
            ? `<a class="sk-wp-modal-src" href="${esc(safeHref)}" target="_blank" rel="noopener noreferrer">출처: ${esc(source || '웹')} ↗</a>`
            : `<span class="sk-wp-modal-src">출처: ${esc(source || '웹')}</span>`) +
        `</div>` +
      `</div>`;
    const close = () => { modal.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    modal.addEventListener('click', e => { if (e.target === modal || e.target.closest('.sk-wp-modal-close')) close(); });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(modal);
  }

  function paintWebphoto(card, data, idx) {
    const list = Array.isArray(data.candidates) && data.candidates.length
      ? data.candidates
      : (data.url ? [{ url: data.url, proxyUrl: data.proxyUrl || '', source: data.source || '웹', sourceUrl: data.sourceUrl || data.url, title: data.caption || '' }] : []);
    if (!list.length) {
      card.style.display = 'none';
      return;
    }
    const curIdx = Math.max(0, Math.min(list.length - 1, idx));
    data.curIdx = curIdx;
    const item = list[curIdx];
    const stage = card.querySelector('.sk-wp-stage');
    const img = card.querySelector('.sk-wp-img');
    const srcEl = card.querySelector('.sk-wp-src-wrap');
    const navEl = card.querySelector('.sk-wp-nav');
    const cntEl = card.querySelector('.sk-wp-cnt');

    if (stage) stage.classList.add('is-loading');
    const safeSourceUrl = /^https?:\/\//i.test(item.sourceUrl || '') ? item.sourceUrl : '';
    const srcLabel = item.source || '웹';
    if (srcEl) {
      srcEl.innerHTML = safeSourceUrl
        ? `<span class="sk-wp-src-lbl">출처</span> <a class="sk-wp-src-link" href="${esc(safeSourceUrl)}" target="_blank" rel="noopener noreferrer">${esc(srcLabel)} ↗</a>`
        : `<span class="sk-wp-src-lbl">출처</span> <span class="sk-wp-src-txt">${esc(srcLabel)}</span>`;
    }
    if (navEl && cntEl) {
      navEl.style.display = list.length > 1 ? 'inline-flex' : 'none';
      cntEl.textContent = `${curIdx + 1} / ${list.length}`;
      const [prevBtn, nextBtn] = navEl.querySelectorAll('button');
      if (prevBtn) prevBtn.disabled = curIdx <= 0;
      if (nextBtn) nextBtn.disabled = curIdx >= list.length - 1;
    }

    if (img) {
      // 1차: 서버 프록시(핫링크 방지 우회), 실패 시 2차: 직접 URL(no-referrer), 실패 시 다음 후보 자동 시도
      const tryUrls = [];
      if (item.proxyUrl) tryUrls.push(item.proxyUrl);
      if (item.url && item.url !== item.proxyUrl) tryUrls.push(item.url);
      let urlStep = 0;
      img.onload = () => {
        if (stage) stage.classList.remove('is-loading');
        img.classList.add('is-ready');
      };
      img.onerror = () => {
        urlStep++;
        if (urlStep < tryUrls.length) {
          img.referrerPolicy = 'no-referrer';
          img.src = tryUrls[urlStep];
        } else {
          // 이 후보는 열 수 없으므로 다음 후보로 자동 넘김; 모두 실패하면 깨진 화면 없이 숨김
          data.failed = data.failed || {};
          data.failed[curIdx] = true;
          const nextOk = list.findIndex((_, i) => !data.failed[i]);
          if (nextOk >= 0) {
            paintWebphoto(card, data, nextOk);
          } else {
            card.style.display = 'none';
          }
        }
      };
      img.classList.remove('is-ready');
      img.alt = data.caption || item.title || '참고 사진';
      img.src = tryUrls[0] || '';
    }
    saveState(card, data);
  }

  function bindWebphoto(card) {
    if (card.dataset.skBound === '1') return;
    card.dataset.skBound = '1';
    card.addEventListener('click', e => {
      const btn = e.target.closest('.sk-wp-nav-btn');
      if (btn) {
        const data = loadState(card);
        if (!data) return;
        const delta = Number(btn.dataset.delta || 0);
        paintWebphoto(card, data, (data.curIdx ?? 0) + delta);
        return;
      }
      if (e.target.closest('.sk-wp-zoom') || e.target.closest('.sk-wp-img')) {
        const data = loadState(card);
        const img = card.querySelector('.sk-wp-img');
        if (!data || !img || !img.src || !img.classList.contains('is-ready')) return;
        const list = data.candidates || [];
        const item = list[data.curIdx ?? 0] || data;
        openPhotoLightbox(img.currentSrc || img.src, data.caption || item.title || '', item.source || '웹', item.sourceUrl || item.url || '');
      }
    });
  }

  function renderWebphoto(c) {
    const candidates = Array.isArray(c.candidates) ? c.candidates : [];
    const data = {
      caption: c.caption || c.title || c.query || '참고 사진',
      query: c.query || '',
      candidates: candidates.length ? candidates : (c.url ? [{ url: c.url, proxyUrl: c.proxyUrl || '', source: c.source || '웹', sourceUrl: c.sourceUrl || c.url, title: c.caption || '' }] : []),
      curIdx: 0,
      failed: {},
    };
    const card = cardShell('webphoto', c);
    card.classList.add('sk-webphoto');
    card.setAttribute('data-sk-spot', data.caption);
    card.innerHTML =
      `<div class="sk-wp-head">` +
        `<span class="sk-wp-badge">📷 실물 사진</span>` +
        `<span class="sk-wp-cap">${esc(data.caption)}</span>` +
        `<button type="button" class="sk-wp-zoom" title="크게 보기">확대</button>` +
      `</div>` +
      `<div class="sk-wp-stage is-loading">` +
        `<img class="sk-wp-img" loading="eager" decoding="async" referrerpolicy="no-referrer" alt="${esc(data.caption)}">` +
      `</div>` +
      `<div class="sk-wp-foot">` +
        `<div class="sk-wp-src-wrap"></div>` +
        `<div class="sk-wp-nav" style="display:none">` +
          `<button type="button" class="sk-wp-nav-btn" data-delta="-1" aria-label="이전 사진">◀</button>` +
          `<span class="sk-wp-cnt">1 / 1</span>` +
          `<button type="button" class="sk-wp-nav-btn" data-delta="1" aria-label="다음 사진">▶</button>` +
        `</div>` +
      `</div>`;
    paintWebphoto(card, data, 0);
    bindWebphoto(card);
    return card;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // Public API: render, update, hydrate, findSpot
  // ═══════════════════════════════════════════════════════════════════════════
  function render(c) {
    switch (c?.cmd) {
      case 'passage': return renderPassage(c);
      case 'diagram': return renderDiagram(c);
      case 'cloze': return renderCloze(c);
      case 'codeboard': return renderCodeboard(c);
      case 'excelboard': return root.ExcelKit?.render(c) ?? null;
      case 'ledger': return renderLedger(c);
      case 'langboard': return renderLangboard(c);
      case 'econ': return renderEcon(c);
      case 'piano': return renderPiano(c);
      case 'webphoto': return renderWebphoto(c);
      default: return null;
    }
  }

  function update(itemEl, c, instant = false, opts = null) {
    const card = itemEl?.querySelector?.('.sk-card') || (itemEl?.classList?.contains('sk-card') ? itemEl : null);
    if (!card) return false;
    switch (c?.cmd) {
      case 'passage_mark': updatePassage(card, c); return true;
      case 'diagram_step': updateDiagram(card, c); return true;
      case 'cloze_reveal': updateCloze(card, c); return true;
      case 'code_step': updateCodeboard(card, c); return true;
      case 'excel_step': return root.ExcelKit?.update(card, c, instant, opts) ?? false;
      case 'ledger_add': updateLedger(card, c); return true;
      case 'econ_shift': updateEcon(card, c); return true;
      default: return false;
    }
  }

  function hydrate(rootEl = document) {
    if (!rootEl?.querySelectorAll) return;
    for (const card of rootEl.querySelectorAll('.sk-card')) {
      const cmd = card.dataset.skCmd;
      if (cmd === 'cloze') bindCloze(card);
      else if (cmd === 'codeboard') bindCodeboard(card);
      else if (cmd === 'excelboard') root.ExcelKit?.hydrate(card);
      else if (cmd === 'langboard') bindLangboard(card);
      else if (cmd === 'econ') bindEcon(card);
      else if (cmd === 'piano') bindPiano(card);
      else if (cmd === 'webphoto') bindWebphoto(card);
    }
  }

  function findSpot(itemEl, part) {
    if (!itemEl || part == null || part === '') return null;
    if (itemEl.querySelector('.sk-excelboard') && root.ExcelKit?.findSpot) {
      const xr = root.ExcelKit.findSpot(itemEl, part);
      if (xr) return xr;
    }
    const raw = String(part).trim();
    if (!raw) return null;
    const flat = raw.replace(/\s+/g, '').toLowerCase();
    // 1) Exact / partial match on [data-sk-spot]
    const spots = [...itemEl.querySelectorAll('[data-sk-spot]')];
    let hit = spots.find(n => (n.dataset.skSpot || '').replace(/\s+/g, '').toLowerCase() === flat);
    if (!hit && flat.length >= 2) {
      hit = spots.find(n => {
        const v = (n.dataset.skSpot || '').replace(/\s+/g, '').toLowerCase();
        return v && (v.includes(flat) || flat.includes(v));
      });
    }
    // 2) Code line match ("3번 줄", "3줄", "line 3", 3)
    if (!hit && itemEl.querySelector('.sk-code-ln')) {
      const m = /^(?:line\s*)?(\d+)(?:\s*(?:번\s*줄|번째\s*줄|줄))?$/i.exec(raw);
      if (m) hit = itemEl.querySelector(`.sk-code-ln[data-line="${m[1]}"]`);
    }
    if (!hit) return null;
    const r = hit.getBoundingClientRect();
    return r.width > 0 && r.height > 0 ? r : null;
  }

  root.StageKit = { CMDS, UPDATES, render, update, hydrate, findSpot, playTone };
})(typeof self !== 'undefined' ? self : globalThis);
