// 말에 나온 것을 칠판에서 찾아 짚을 곳을 정한다: AI는 말만 하면 되고, 어디를 짚을지는 프로그램이 붙인다.
// 말 속의 식·점 이름·이름표·문제의 어구가 칠판에 "그대로" 있을 때만 짚는다. 애매하면 짚지 않는다
// 식·점 이름은 어느 나라 말에서나 같고, 낱말로 찾는 것만 언어(lang)마다 다르다 (langkit.js)
import LK from './langkit.js';
const { default: Rh } = await import('./rhythm.js');
const PIC = /^(?:figure|graph|graph3d|svg|diagram|econ|piano|excelboard)$/, STAGE = /^(?:passage|diagram|cloze|codeboard|excelboard|ledger|langboard|econ|piano)$/, MATH = /\$\$?([^$]+)\$\$?/g, BIN = /^[+\-=<>≤≥*/]$/;
const plain = h => String(h ?? '').replace(/<br\s*\/?>|<\/(?:p|li|div|h\d)>/gi, ' \n ').replace(/<\/?[a-z][^<>]*>/gi, '').replace(/&nbsp;/g, ' ');
const boxless = t => String(t ?? '').replace(/\\boxed\s*\{([\s\S]*)\}/, '$1');
// 식 조각 A가 식 src 안에 하나의 덩어리로 있는가 (35 속의 5, 2x² 속의 2x, 2x+1 속의 x+1은 아니다)
function within(A, src) {
  const B = Rh.toks(src), sum = A.some(t => /^[+\-=<>≤≥]$/.test(t.k));
  for (let i = 0; i + A.length <= B.length; i++) {
    if (!A.every((t, k) => t.k === B[i + k].k)) continue;
    const p = B[i - 1], n = B[i + A.length], last = B[i + A.length - 1], before = p && src.slice(p.j, B[i].i), after = n && src.slice(last.j, n.i);
    if (p && !BIN.test(p.k) && !/[&\\,({]\s*$|\\\\|\$|\n/.test(before) && (sum || A[0].k === '-' || /^\s*$/.test(before))) continue;
    if (n && (/^\s*\^/.test(src.slice(last.j)) || /^\s*_/.test(src.slice(last.j)) || (!BIN.test(n.k) && sum && /^\s*$/.test(after)))) continue;
    return { all: A.length === B.length };
  }
  return null;
}
// 식에서 부를 만한 조각: 등호의 양쪽, 괄호 묶음, 분자와 분모
const FRAC = /\\[dt]?frac\s*\{((?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*)\}\s*\{((?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*)\}/;
const FRAC_G = new RegExp(FRAC.source, 'g');
const fracs = s => [...String(s ?? '').matchAll(FRAC_G)].map(m => [m[1].trim(), m[2].trim()]);
const texOf = c => c?.cmd === 'latex' ? [boxless(c.tex ?? c.latex)] : c?.cmd === 'write' || c?.cmd === 'problem' ? [...plain(c.html ?? c.text ?? '').matchAll(MATH)].map(m => m[1]) : [];
const FRAC_NAMED = /^\s*(?:(?:인\s*[가-힣\s]{1,10})?(?:가|이|는|은)|(?:인|의|에\s*있는))?\s*(?:\$\s*([^$]+?)\s*\$|(-?\d+(?:\.\d+)?(?:\s*[+\-−×÷*/]\s*-?\d+(?:\.\d+)?)*)|([a-zA-Z](?:\s*[+\-−]\s*[a-zA-Z0-9]+)+)|([a-zA-Z])(?=[가-힣\s,.)]|$))/;
const FRAC_BEFORE = /(?:\$\s*([^$]+?)\s*\$|(?<![\d.\w])(-?\d+(?:\.\d+)?(?:\s*[+\-−×÷*/]\s*-?\d+(?:\.\d+)?)*))\s*(?:이|가|은|는|이라는|라는)\s*$/;
const NEW_STEP = /(?:이번엔|이번에는|다음엔|다음에는|다음으로|새로|만약|예를\s*들어)/, BACK_REF = /(?:이\s*분수|여기|위\s*식|앞의|방금|아까)/;
const sides = s => s.split(/(?<!\\[lg]|[<>])=|\\(?:approx|Rightarrow|to|implies)(?![a-zA-Z])|\\\\|&/).map(x => x.trim()).filter(Boolean);
const pieces = s => [...sides(s), ...(s.match(/\([^()]{3,}\)/g) ?? []).map(x => x.slice(1, -1)), ...(FRAC.exec(s)?.slice(1) ?? [])].filter(x => /[a-zA-Z]/.test(x) && Rh.toks(x).length > 2);
const cjk = lang => !!LK.LANGS[lang]?.cjk, latin = lang => !!lang && lang !== 'ko' && !cjk(lang);

// 칠판에 지금까지 올라간 것들
export function board(lang = 'ko') {
  const items = new Map(); let page = 0;
  return {
    items, lang,
    add(c) {
      if (c.cmd === 'clear') { page++; return; }
      const old = items.get(c.id);
      if (/^(?:mark|graph_add|graph3d_add|view3d|passage_mark|diagram_step|cloze_reveal|code_step|excel_step|ledger_add|econ_shift)$/.test(c.cmd)) {
        if (!old) return;
        for (const k of Object.keys(c.points ?? {})) if (/^[A-Z]'?$/.test(k)) old.names.add(k);
        for (const p of [c.points ?? []].flat()) if (p?.label) old.labels.push(p);
        for (const d of [c.do ?? []].flat()) if (d?.label) old.labels.push({ label: d.label });
        if (c.cmd === 'ledger_add') {
          for (const e of [...[c.debit ?? []].flat(), ...[c.credit ?? []].flat(), ...[c.entries ?? []].flat()]) if (e?.acct) old.labels.push({ label: e.acct });
        }
        if (c.cmd === 'passage_mark') {
          for (const m of [c.do ?? []].flat()) if (m?.text) old.labels.push({ label: m.text });
        }
        if (c.cmd === 'graph_add') {
          for (const f of [c.fns ?? []].flat()) if (f?.label || f?.f) old.labels.push({ ...f, label: f.label ?? `y=${f.f}` });
          for (const x of [...[c.lines ?? []].flat(), ...[c.shade ?? []].flat(), ...[c.rects ?? []].flat()]) if (x?.label) old.labels.push(x);
        }
        if (c.cmd === 'graph3d_add' || c.cmd === 'view3d') {
          if (c.wipe) old.labels = old.baseLabels ? [...old.baseLabels] : old.labels;
          for (const x of [...[c.slices ?? []].flat(), ...[c.faces ?? []].flat(), ...[c.arrows ?? []].flat(), ...[c.vectors ?? []].flat(), ...[c.edges ?? []].flat(), ...[c.curves ?? []].flat(), ...[c.rings ?? []].flat()]) {
            if (x?.label) old.labels.push({ label: x.label });
          }
          for (const nt of [c.notes ?? []].flat()) if (nt?.text) old.labels.push({ label: nt.text });
          if ([c.slices ?? []].flat().length) old.hasSlice = true;
          if ([c.faces ?? []].flat().length) old.hasFace = true;
        }
        return;
      }
      if (!c.id || !(c.cmd === 'latex' || c.cmd === 'write' || c.cmd === 'problem' || PIC.test(c.cmd) || STAGE.test(c.cmd))) return;
      const it = { id: c.id, cmd: c.cmd, page, n: items.size, tex: [], text: '', names: new Set(), labels: [] };
      if (c.cmd === 'latex') it.tex = [boxless(c.tex ?? c.latex)];
      else if (c.cmd === 'write' || c.cmd === 'problem') { it.text = plain(c.html ?? c.text ?? Object.values(c.lines ?? {}).join(' \n ')); it.tex = [...it.text.matchAll(MATH)].map(m => m[1]); }
      else if (STAGE.test(c.cmd)) {
        const lbls = [];
        if (c.title) lbls.push(c.title);
        for (const x of [...[c.axis ?? []].flat(), ...[c.tiers ?? []].flat(), ...[c.blocks ?? []].flat(), ...[c.steps ?? []].flat()]) if (x?.label) lbls.push(x.label);
        for (const x of [...[c.debit ?? []].flat(), ...[c.credit ?? []].flat(), ...[c.entries ?? []].flat()]) if (x?.acct) lbls.push(x.acct);
        for (const x of [...[c.choices ?? []].flat()]) if (x?.no) lbls.push(x.no);
        for (const x of [...[c.pairs ?? []].flat(), ...[c.items ?? []].flat()]) if (typeof x === 'object' && (x?.focus || x?.tag)) lbls.push(x.focus || x.tag);
        if (c.gate?.label) lbls.push(c.gate.label);
        if (c.pass?.label) lbls.push(c.pass.label);
        if (c.reject?.label) lbls.push(c.reject.label);
        if (c.cmd === 'econ') lbls.push('수요곡선', '공급곡선', '균형점', '초과수요', '초과공급');
        if (c.cmd === 'piano') lbls.push('미-파', '시-도');
        it.labels = lbls.filter(Boolean).map(label => ({ label: String(label) }));
      }
      else if (c.cmd === 'figure') { for (const k of Object.keys(c.points ?? {})) if (/^[A-Z]'?$/.test(k)) it.names.add(k); it.labels = [c.draw ?? []].flat().filter(d => d?.label); }
      else if (c.cmd === 'graph') it.labels = [...[c.points ?? []].flat(), ...[c.fns ?? []].flat().map(f => ({ ...f, label: f.label ?? (f.f ? `y=${f.f}` : '') })), ...[c.lines ?? []].flat(), ...[c.shade ?? []].flat(), ...[c.rects ?? []].flat()].filter(p => p?.label);
      else if (c.cmd === 'graph3d') {
        it.labels = [...[c.surfaces ?? []].flat(), ...[c.slices ?? []].flat(), ...[c.points ?? []].flat(), ...[c.vectors ?? []].flat(), ...[c.arrows ?? []].flat(), ...[c.edges ?? []].flat(), ...[c.faces ?? []].flat(), ...[c.curves ?? []].flat(), ...[c.rings ?? []].flat()].filter(p => p?.label);
        for (const nt of [c.notes ?? []].flat()) if (nt?.text) it.labels.push({ label: nt.text });
        it.baseLabels = [...it.labels];
        it.hasSurf = [c.surfaces ?? []].flat().length > 0;
        it.hasFace = [c.faces ?? []].flat().length > 0;
        it.hasSlice = [c.slices ?? []].flat().length > 0;
      }
      else it.labels = [...String(c.svg ?? '').matchAll(/<text[^>]*>([\s\S]*?)<\/text>/g)].map(m => ({ label: m[1].replace(/<[^>]+>/g, '').trim() }));
      items.delete(c.id); items.set(c.id, it);
    },
  };
}

// 문장 하나에서 짚을 곳: [{ say, id, part }] (말하는 차례대로 많아야 셋). next = 이 말에 이어 바로 쓸 판서
export function spots(text, B, next = null) {
  const t = String(text ?? ''); if (/^\s*★/.test(t)) return [];             // 정리 줄은 읽으면서 쓰는 때라 손이 바쁘다
  const all = [...B.items.values()].reverse(), page = all[0]?.page, now = all.filter(i => i.page === page || i.cmd === 'problem'), out = [];
  const nextTex = texOf(next), nextHasFrac = nextTex.some(s => FRAC.test(s));
  const pics = now.filter(i => PIC.test(i.cmd)), fig = pics.find(i => i.cmd === 'figure'), graph = pics.find(i => i.cmd === 'graph'), g3d = pics.find(i => i.cmd === 'graph3d'), used = [];
  const put = (i, say, it, part) => { if (it && !used.some(([a, b]) => i < b && i + say.length > a)) { used.push([i, i + say.length]); out.push({ i, say, id: it.id, ...(part != null && { part }) }); return true; } };
  // 1. $식$
  for (const m of t.matchAll(MATH)) {
    const tex = m[1].trim(), A = Rh.toks(tex), name = /^\\?(?:(?:overline|angle|triangle)\s*\{?\s*)?([A-Z]'?(?:[A-Z]'?){0,3})\}?$/.exec(tex)?.[1];
    if (name && fig && [...name.replace(/'/g, '')].every(ch => fig.names.has(ch))) { if (name.length > 1 || /(?:점|각|꼭짓점)\s*$/.test(t.slice(0, m.index)) || /angle/.test(tex)) { put(m.index, m[0], fig, /angle/.test(tex) && name.length === 3 ? name[1] : name); continue; } }
    const xyz = /^\(?\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)?$/.exec(tex.replace(/−/g, '-').replace(/\\left|\\right/g, ''));
    if (xyz && g3d) { put(m.index, m[0], g3d, [+xyz[1], +xyz[2], +xyz[3]]); continue; }
    if (g3d && /^[A-Z]$/.test(tex) && g3d.labels.some(l => String(l.label).trim() === tex) && /(?:영역|밑면|바닥|직사각형|면|점)\s*$/.test(t.slice(0, m.index))) { put(m.index, m[0], g3d, tex); continue; }
    const xy = /^\(?\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)?$/.exec(tex.replace(/−/g, '-').replace(/\\left|\\right/g, ''));
    if (xy && graph?.labels.some(p => +p.x === +xy[1] && +p.y === +xy[2])) { put(m.index, m[0], graph, [+xy[1], +xy[2]]); continue; }
    if (g3d && g3d.labels.some(l => l.label && String(l.label).replace(/\s/g, '') === tex.replace(/\s/g, ''))) { put(m.index, m[0], g3d, tex); continue; }
    if (A.length < 2 || /^[A-Za-z\s[\]]+$/.test(tex) || /^[-+\d.,\s]+$/.test(tex) || /^[a-zA-Z](?:'|\\prime)*\s*\(\s*[a-z]\s*\)$/.test(tex)) continue;      // 숫자 하나, 글자 하나, f(x)는 여기저기 있어서 짚지 않는다
    const it = now.find(i => i.tex.some(s => within(A, s))); if (it) put(m.index, m[0], it, tex);
  }
  const bare = t.replace(MATH, s => ' '.repeat(s.length)), lines = now.filter(i => i.cmd === 'latex');
  // 방금 나온 값: "답은 16", "$7$" (마지막 두 줄의 끝에 적힌 값일 때만. 소수점과 새 계산 속 숫자는 건드리지 않는다)
  for (const m of t.matchAll(/\$\s*(-?\d+(?:\.\d+)?|\\frac\{\d+\}\{\d+\})\s*\$|(?<![\d.\w^_{$\-−=+*/×÷])(\d+(?:\.\d+)?)(?=[가-힣,.\s?!]|$)/g)) {
    const v = m[1] ?? m[2]; if (/^-?[01]$/.test(v) || (m[2] && /\$[^$]*$/.test(t.slice(0, m.index).replace(MATH, '')))) continue;
    if (m[2] && (/[+\-−×÷*/=]\s*$/.test(t.slice(0, m.index)) || /^\s*[+\-−×÷*/=]/.test(t.slice(m.index + m[0].length)))) continue;
    if (next?.cmd === 'latex' && nextTex.some(s => within(Rh.toks(v), s))) continue;
    const vBefore = /(?:\$\s*([a-zA-Z])\s*\$|(?<![a-zA-Z])([a-zA-Z]))\s*(?:가|는|은|에|이)\s*$/.exec(t.slice(0, m.index)), vVar = vBefore?.[1] ?? vBefore?.[2];
    const it = lines.slice(0, 2).find(i => { const ss = sides(i.tex[0]), e = ss.at(-1); return ss.length > 1 && (!vVar || ss[0]?.replace(/\s/g, '') === vVar) && e?.replace(/\s|\\[,;]|\.$/g, '') === v; });
    if (it && !/^\s*(?:번|개|가지|단계|차|배|분의|제곱|곱하기|더하기|빼기|나누기|부터|보다)/.test(t.slice(m.index + m[0].length))) put(m.index, m[0].trim(), it, v);
  }
  // 말로 읽은 식: "x 빼기 2"
  const H = Rh.toks(bare); if (H.some(k => /^[+\-*]$/.test(k.k))) for (const it of now) for (const pc of it.tex.flatMap(pieces)) {
    const A = Rh.toks(pc), a = H.findIndex((_, i) => A.every((x, k) => x.k === H[i + k]?.k) && !BIN.test(H[i - 1]?.k ?? '') && !BIN.test(H[i + A.length]?.k ?? '')); if (a >= 0) put(H[a].i, bare.slice(H[a].i, H[a + A.length - 1].j), it, pc);
  }
  // "분자", "분모": 뒤에 구체적 식·숫자가 붙으면 그 식이 실제로 들어 있는 분수만 짚고, 없으면 지금 새 분수를 쓰거나 새 계산을 여는 말이 아닐 때만 최근 분수를 짚는다
  for (const m of bare.matchAll(/(?<![가-힣])분([자모])(?!량)/g)) {
    const role = m[1] === '자' ? 0 : 1, nm = FRAC_NAMED.exec(t.slice(m.index + 2, m.index + 45)), bm = !nm && FRAC_BEFORE.exec(t.slice(Math.max(0, m.index - 32), m.index));
    const named = (nm?.[1] ?? nm?.[2] ?? nm?.[3] ?? nm?.[4] ?? bm?.[1] ?? bm?.[2] ?? '').trim();
    if (named) {
      const A = Rh.toks(named); if (!A.length) continue;
      let hit = null;
      for (const it of now) {
        for (const fr of it.tex.flatMap(fracs).reverse()) {
          const part = fr[role], w = within(A, part);
          if (w || (A.length === 1 && /^[a-zA-Z]$/.test(A[0].k) && Rh.toks(part).some(x => x.k === A[0].k))) { hit = { it, part: w?.all === false ? named : part }; break; }
        }
        if (hit) break;
      }
      if (hit) put(m.index, m[0], hit.it, hit.part);
      continue;
    }
    if (nextHasFrac || /(?:새|새로운|다음|바뀐|다른|이번)\s*$/.test(t.slice(0, m.index)) || (NEW_STEP.test(t) && !BACK_REF.test(t))) continue;
    const it = now.find(i => i.tex.some(s => FRAC.test(s))), f = it && fracs(it.tex.findLast(s => FRAC.test(s))).at(-1);
    if (f) put(m.index, m[0], it, f[role]);
  }
  // 2. 그냥 말 속의 점 이름과 그림 이름표
  if (fig) for (const m of bare.matchAll(/(?:(점|각|변|선분|높이|빗변|밑변|삼각형|사각형)\s*)?(?<![A-Za-z])([A-Z]'?(?: ?[A-Z]'?){0,3})(?![A-Za-z'])/g)) {
    const n = m[2].replace(/ /g, ''); if ((n.length < 2 && !m[1]) || ![...n.replace(/'/g, '')].every(ch => fig.names.has(ch))) continue;
    put(m.index, m[0].trim(), fig, m[1] === '각' && n.length === 3 ? n[1] : n);
  }
  const axTarget = graph && (!g3d || graph.n > g3d.n) ? graph : g3d || graph;
  const axZ = g3d && /([z])\s*축/.exec(t.replace(/\$/g, ' '));
  if (axZ) put(axZ.index, axZ[0], g3d, 'z축');
  const ax = axTarget && (/([xy])\s*축/.exec(t.replace(/\$/g, ' ')) ?? LK.axis(t.replace(/\$/g, ' '))); if (ax) put(ax.index, ax[0], axTarget, `${ax[1]}축`);
  for (const p of pics) for (const l of p.labels) for (const w of LK.labels(l.label, B.lang)) { const i = bare.search(new RegExp(`(?<![가-힣]${latin(B.lang) ? '|\\p{L}' : ''})${w}`, latin(B.lang) ? 'iu' : 'u')); if (i >= 0) put(i, w, p, l.x != null && l.y != null && p.cmd === 'graph' ? [+l.x, +l.y] : String(l.label)); }
  if (g3d) {
    for (const l of g3d.labels) {
      const s = String(l.label ?? '').trim();
      if (/^[A-Z]$/.test(s)) {
        const m = new RegExp(`(?:영역|밑면|바닥|직사각형|면|점)\\s*${s}(?![A-Za-z])`).exec(bare);
        if (m) put(m.index, m[0], g3d, s);
      }
    }
    for (const [re, ok, part] of [[/(?<![가-힣])(?:단면|슬라이스)/, g3d.hasSlice, '단면'], [/(?<![가-힣])(?:밑면|바닥면|바닥 영역)/, g3d.hasFace, '밑면'], [/(?<![가-힣])(?:곡면|표면|포물면|안장면)/, g3d.hasSurf, '곡면']]) {
      if (!ok) continue;
      const m = re.exec(bare);
      if (m && !out.some(o => o.id === g3d.id && Math.abs(o.i - (m.index + m[0].length)) <= 8)) put(m.index, m[0], g3d, part);
    }
  }
  // 3. 문제에 적힌 어구: 수가 든 낱말(35가지, 10마리), 여섯 글자가 넘게 같은 말
  for (const q of now.filter(i => i.cmd === 'problem' || i.cmd === 'write')) {
    const src = q.text.replace(MATH, s => ' '.repeat(s.length)), flat = src.replace(/\s+/g, '');
    for (const m of bare.matchAll(/\d[\d,.]*\s?(?:[가-힣]+|%|℃|[a-zA-Z]+(?:\/[a-z]+)?)/g)) {
      const w = m[0].replace(/\s/g, '').replace(/(?:이|가|은|는|을|를|에|에서|의|로|으로|와|과|도|만|면|니까|이니까|이고|이에요|예요|이죠|죠|이라|라|이라는|라는|일|인|이면|부터|까지|보다|씩|짜리)+$/, ''); if (/^[\d,.]+$/.test(w)) continue;
      for (let k = w.length; k > w.match(/^[\d,.]+/)[0].length; k--) if (new RegExp(`(?<![\\d.])${w.slice(0, k).replace(/[.\\/]/g, '\\$&')}`).test(flat)) { put(m.index, m[0].slice(0, k + (m[0].replace(/\s/g, '').length < m[0].length)), q, w.slice(0, k)); break; }
    }
    const W = [...bare.matchAll(/\S+/g)], gap = /\s{3,}/;                    // 식이 있던 자리(빈칸)를 건너뛰지 않는다
    for (let a = 0; a < W.length; a++) for (let b = Math.min(W.length, a + 7); b > a; b--) {
      let s = bare.slice(W[a].index, W[b - 1].index + W[b - 1][0].length); if (gap.test(s)) continue;
      for (let k = 0; k < 3 && !src.includes(s); k++) s = s.replace(/(?:이에요|예요|이고|에서|은|는|이|가|을|를|의|[,.?!])$/, '');      // 토씨는 문제에 없을 때만 하나씩 뗀다
      const f = s.replace(/\s+/g, '');
      if ((/[가-힣]/.test(f) ? f.length >= 8 : latin(B.lang) && f.length >= 14 && b - a > 2) && !/구하시오|구해|입니다|합니다|때문/.test(f) && src.includes(s)) { put(W[a].index, s, q, s); a = b - 1; break; }
    }
  }
  // 4. 가리키는 말만 있을 때: "이 식", "이 그래프" (지금 새 식·새 그림을 쓰는 말이면 앞의 것을 짚지 않는다)
  if (!out.length) {
    const m = /(?:이|위|아까 그|방금 그?)\s?(식|그래프|그림|표)(?=[은는이가을를에의과와도로 ,]|$)/.exec(t);
    if (m && !(m[1] === '식' && next?.cmd === 'latex' && /^이\s?식/.test(m[0])) && !(m[1] !== '식' && next && PIC.test(next.cmd) && /^이\s?/.test(m[0])))
      put(m.index, m[0], m[1] === '식' ? now.find(i => i.cmd === 'latex') : m[1] === '표' ? null : pics[0]);
    const g = B.lang && B.lang !== 'ko' && LK.thing(t);
    if (g && !(g.kind === 'eq' && next?.cmd === 'latex') && !(g.kind !== 'eq' && next && PIC.test(next.cmd))) put(g.index, g[0], g.kind === 'eq' ? now.find(i => i.cmd === 'latex') : pics[0]);
  }
  return out.sort((a, b) => a.i - b.i).slice(0, 3).map(({ i, ...p }) => p);
}

// 말 하나의 짚기를 마무리한다: AI가 적은 것은 두되 엉뚱한 카드를 가리키면 그 글자가 있는 카드로 고치고(어디에도 없으면 버림), 안 적었으면 말에서 찾아 붙인다(많아야 둘)
export function aim(c, B, next = null) {
  const rawOwn = [c.point ?? []].flat().filter(p => p?.id), now = [...B.items.values()].reverse(), own = [];
  for (const p of rawOwn) {
    const it = B.items.get(p.id);
    if (it?.cmd === 'latex' && typeof p.part === 'string' && /[0-9a-zA-Z\\]/.test(p.part) && !/[가-힣]/.test(p.part)) {
      const A = Rh.toks(p.part);
      if (A.length && !it.tex.some(s => within(A, s) || Rh.phraseAt(s, p.part))) {
        const to = now.find(i => i.page === it.page && i.tex.some(s => within(A, s)));
        if (to) p.id = to.id;
        else continue;
      }
    }
    own.push(p);
  }
  const seen = new Set(), P = (rawOwn.length ? own : spots(c.text, B, next)).filter(p => { const k = JSON.stringify([p.id, p.part ?? p.cell ?? p.with ?? p.say]); return !seen.has(k) && seen.add(k); }).slice(0, rawOwn.length ? own.length : 2);   // 한 문장에서 같은 자리는 한 번만
  if (P.length) c.point = P; else delete c.point;
  return c;
}

// 문제에서 묻는 말("AC의 길이", "최댓값과 최솟값"). 못 찾으면 ''
export function askOf(card) {
  const S = plain(card).replace(/\((?:단|[^()]{0,14}(?:자연수|정수|실수|상수|유리수))[^()]*\)/g, ' ').split(/\n|(?<=[.?!])\s+/).map(s => s.trim()).filter(s => /구하|구해|구하여|고르|계산|얼마|몇|무엇|증명|설명|보이|나타내|[?？]|[값수이률합]은$/.test(s)), s = S.at(-1); if (!s) return '';
  const m = /^(.*?)(?:을|를)\s*(?:모두 |각각 |차례대로 |바르게 )*(?:구|고르|고른|계산|증명|설명|나타내|보이|쓰)/.exec(s) ?? /^(.*?)(?:은|는|이|가)?\s*(?:얼마|몇|무엇)/.exec(s) ?? /^(.*?)(?:은|는)\s*[?？]/.exec(s) ?? /^(.*[값수이률합])은$/.exec(s); if (!m) return '';
  const W = m[1].match(/(?:\$[^$]+\$|[^\s$])+(?:(?<=\$)\s+의(?!\S))?/g) ?? []; if (!W.length) return '';
  let out = W.pop();
  for (let n = 0; W.length && n < 3; n++) { const w = W.at(-1); if (/[과와]$/.test(w) || (/의$/.test(w) && !/[과와] /.test(out)) || /^(?:서로|다른|모든|가장|두|세|네)$/.test(w)) out = `${W.pop()} ${out}`; else break; }
  return out.length > 1 && !/(?:란|까요|에서|하면|라고|[다]음)$/.test(out) && s.includes(out) ? out : '';
}
const CHOICE = /([①②③④⑤])\s*([^①②③④⑤\n]+)/g, bareTex = s => String(s ?? '').replace(/\\(?:boxed|text|mathrm|left|right|displaystyle|,|;|!|quad)(?![a-zA-Z])|\\[dt](?=frac)|[\s{}$.]/g, m => (/^\\[dt]$/.test(m) ? '\\' : ''));

// 수업의 틀: AI가 빼먹은 뼈대만 채운다. 문제를 띄우면 묻는 말에 빨간 밑줄, 답이 나오면 보기에 체크, 지도 넘기기, ★ 줄 쓰기.
// 순서를 바꾸거나 AI가 한 것을 지우지는 않는다. push(c)는 내보낼 명령들
export function frame(mode = 'lecture', lang = 'ko') {
  let card = null, ask = '', steps = [], at = 0, star = false, picked = false, last = null, made = 0;
  const words = s => (cjk(lang) ? String(s).match(/[\u4e00-\u9fff]{2}|[\u30a0-\u30ff]{3,}/g) ?? [] : latin(lang) ? String(s).toLowerCase().match(/[\p{L}\p{M}]{4,}/gu) ?? [] : null) ?? [...String(s).matchAll(/[가-힣]{2,}/g)].map(m => m[0].replace(/(?:하기|으로|에서|까지|부터|[은는을를의로과와도])$/, '')).filter(w => w.length > 1);
  const said = (text, step) => { const w = words(step); if (latin(lang)) text = String(text).toLowerCase(); return w.length > 0 && w.filter(x => text.includes(x)).length >= Math.max(1, Math.ceil(w.length * .5)); };
  const cardText = () => plain(last?.html ?? Object.values(last?.lines ?? {}).join('\n'));
  return {
    get made() { return made; },
    // 지난 대화에서 하던 데까지를 이어받는다 (끊고 질문한 뒤 이어서 하는 강의)
    seed(c) { if (c.cmd === 'roadmap') { if (c.steps?.length) steps = c.steps; at = +c.active || at; } if (c.cmd === 'problem') last = c; },
    push(c) {
      const out = [];
      if (card) {                                                    // 문제 카드 바로 다음 것이 왔다
        const q = card; card = null;
        if (ask) {
          const own = c.cmd === 'mark' && c.id === q.id ? [c.do ?? []].flat() : null, hit = own?.some(d => { const a = bareTex(d?.under ?? d?.circle), b = bareTex(ask); return a && (a.includes(b) || b.includes(a)); });
          if (!hit) { made++; if (own) c.do = [{ under: ask, color: 'red' }, ...own]; else out.push({ cmd: 'mark', id: q.id, do: [{ under: ask, color: 'red' }] }); }
        }
        // "(단, k<10)"처럼 놓치기 쉬운 단서에는 물결선. 상수·자연로그의 밑 같은 뻔한 말은 빼고
        const but = plain(q.html ?? Object.values(q.lines ?? {}).join('\n')).match(/[(（]\s*단\s*[,，](?:[^()（）\n]|\([^()\n]*\)){2,60}[)）]/)?.[0];
        if (but && !/상수|자연로그|밑|원점|단위/.test(but)) { const m = out.at(-1)?.cmd === 'mark' ? out.at(-1) : c.cmd === 'mark' && c.id === q.id ? c : null, all = [m?.do ?? []].flat(); if (!all.some(d => /단\s*[,，]/.test(String(Object.values(d ?? {})[0])))) { made++; if (m) m.do = [...all, { wavy: but }]; else out.push({ cmd: 'mark', id: q.id, do: [{ wavy: but }] }); } }
      }
      // 보기가 없는 문제에 붙인 "정답 보기 체크"는 뺀다: 답이 3이면 식 속의 3에 체크가 그려진다 (사진 문제는 글을 모르니 그대로)
      if (c.cmd === 'mark' && last && c.id === last.id && cardText().trim() && !/[①-⑤㉠-㉤]|\([1-5]\)|(?:^|\s)[1-5][.)]/.test(cardText())) {
        const list = [c.do ?? []].flat(), keep = list.filter(d => d?.pick == null); if (keep.length < list.length) { made++; if (!keep.length) return out; c.do = keep; }
      }
      if (c.cmd === 'problem') { card = c; ask = askOf(c.html ?? Object.values(c.lines ?? {}).join('\n')); last = c; picked = false; }
      else if (c.cmd === 'roadmap') { if (c.steps?.length) { steps = c.steps; at = +c.active || 0; } else { const was = at; c.active = at = Math.max(at, +c.active || 0); if (at === was && made) return out; } }
      else if (c.cmd === 'speak') {
        // AI가 지도를 안 넘기면: 다음 걸음의 이름을 말하기 시작할 때 한 칸 넘긴다
        if (steps[at + 1] && at + 1 < steps.length && said(c.text, steps[at + 1]) && !said(c.text, steps[at])) { made++; out.push({ cmd: 'roadmap', active: ++at }); }
      } else if (c.cmd === 'mark' && [c.do ?? []].flat().some(d => d?.pick)) picked = true;
      else if (c.cmd === 'write' && (c.tone === 'summary' || /★/.test(c.html ?? c.text ?? ''))) star = true;
      if (c.cmd === 'latex' && last && !picked && mode === 'lecture') {
        const v = bareTex(/\\boxed\s*\{((?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*)\}/.exec(c.tex ?? '')?.[1]).split('=').at(-1), all = [...cardText().matchAll(CHOICE)], hit = v ? all.filter(m => bareTex(m[2]).split('=').at(-1) === v) : [];
        if (all.length > 2 && hit.length === 1) { picked = true; made++; return [...out, c, { cmd: 'mark', id: last.id, do: [{ pick: hit[0][1] }] }]; }
      }
      if (c.cmd === 'await' && mode === 'lecture') {
        const s = this.tail; if (!star && /^\s*★/.test(s ?? '')) { made++; out.push({ cmd: 'write', id: 'sum-auto', col: 'main', tone: 'summary', html: s.trim() }); }
        if (steps.length && at < steps.length) { made++; out.push({ cmd: 'roadmap', active: steps.length }); at = steps.length; }
      }
      if (c.cmd === 'speak') this.tail = c.text;
      return [...out, c];
    },
  };
}
