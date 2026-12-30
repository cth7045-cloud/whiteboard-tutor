// 수업을 잃지 않게 저장하기: 화면을 건드리지 않는 계산만 모았다 (쓰는 곳: index.html의 saveNow·openLesson·run, 검사: dev/check.mjs)
// 1) 같은 수업을 두 곳에서 열었을 때: 저장할 때마다 수업에 새 표시(rev)를 붙이고, 내가 연 뒤로 표시가 그대로일 때만 덮어쓴다.
//    달라졌으면 저장된 것과 내 것을 견줘 합친다. 두 곳에서 서로 다른 질문을 더했으면 내 것은 새 수업으로 따로 저장한다. 어느 쪽 것도 버리지 않는다.
// 2) 받은 답: 다 들려주기 전에 창이 닫혀도 남게, 받은 데까지를 따로 적어 둔다(got). 다시 열면 AI를 또 부르지 않고 그것으로 이어 간다.
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make(); else root.SaveKit = make();
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  // ── 견주기: 수업의 각 부분을 짧은 지문으로 바꾼다. 사진이 든 기록은 커서, 한 번 본 조각의 지문은 기억해 둔다
  function hash(s) {
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return `${(b >>> 0).toString(36)}${(a >>> 0).toString(36)}`;
  }
  const seen = new WeakMap();
  function partSig(p) {
    const body = p?.inlineData?.data ?? p?.text ?? '', old = p && seen.get(p);
    if (old && old.n === body.length) return old.h;
    const m = body.length >> 1, h = p?.inlineData ? `f${body.length}.${hash(body.slice(0, 96) + body.slice(m, m + 96) + body.slice(-96))}` : hash(body);
    if (p) seen.set(p, { n: body.length, h });
    return h;
  }
  const msgSig = m => `${m.role}:${m.parts.map(partSig).join()}`;
  const histSig = l => (l.history ?? []).map(msgSig);
  // 펜 한 획의 지문. 획의 좌표는 칠판 크기가 바뀔 때마다 통째로 늘고 줄어서, 늘고 줄어도 그대로인 비율로 가린다
  const ratio = (a, b) => (b ? (a / b).toFixed(6) : '~');
  function strokeSig(s) {
    const p = s.points ?? [], a = p[0] ?? {}, m = p[p.length >> 1] ?? {}, z = p[p.length - 1] ?? {};
    return [s.tool, s.color, s.baseWidth, p.length, s.snapped?.kind ?? '', ratio(m.x, a.x), ratio(m.y, a.y), ratio(z.x, a.x), ratio(z.y, a.y)].join();
  }
  // 칠판 글: 창 크기에 따라 달라지는 꾸밈은 빼고 글자와 카드에 채운 값만
  const plain = html => String(html ?? '').replace(/<[^>]*?\bdata-sk-state="([^"]*)"[^>]*>/g, '$1').replace(/<[^>]*>/g, '').replace(/\s+/g, '');
  const boardSig = l => hash([l.board, ...(l.pages ?? []), ...Object.values(l.sheets ?? {})].map(p => plain(p?.main) + plain(p?.side) + plain(p?.roadmap)).join('|'));
  const pagesSig = l => `${l.pid ?? 1}/${(l.pages ?? []).map(p => p.pid).join()}`;
  const auxSig = l => hash(JSON.stringify([l.plan, l.cut, l.pend, l.got?.i, l.got?.parts?.map(p => p.c.length), l.shelfPin?.id ?? l.shelfPin]));
  const bookSig = l => (l.wb ? [l.wb.type, l.wb.lib?.id ?? ''].join() : '');
  const notesSig = l => hash(JSON.stringify(l.wb?.notes ?? {}));
  // 펜 글씨가 있는 자리들: 칠판은 쪽 번호로, 교재는 교재 쪽 이름으로
  function inkOf(l) {
    const m = new Map([[`b${l.pid ?? 1}`, { list: l.inkStrokes ?? [], size: l.inkSize }]]);
    for (const p of l.pages ?? []) m.set(`b${p.pid}`, { list: p.ink ?? [], size: p.inkSize });
    for (const [k, list] of Object.entries(l.wb?.ink ?? {})) m.set(`w${k}`, { list });
    return m;
  }
  // 어떤 창이 지금 보여 주는 수업의 지문
  function view(l) {
    return { hist: histSig(l), board: boardSig(l), pages: pagesSig(l), aux: auxSig(l), title: `${l.named ? 1 : 0}${l.title}`, pinned: !!l.pinned, book: bookSig(l), notes: notesSig(l),
      ink: Object.fromEntries([...inkOf(l)].filter(([, v]) => v.list.length).map(([k, v]) => [k, v.list.map(strokeSig)])) };
  }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  // ── 합치기
  // 두 기록의 관계: '='(같음), 'a'(a가 b를 품음), 'b', '!'(서로 다른 것을 더함). 도중에 멈춘 답은 끝까지 받은 답의 앞부분이다
  const textOf = m => m.parts.map(p => p.text ?? '').join('\n');
  function relate(a, b) {
    let more = 0;
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      if (msgSig(a[i]) === msgSig(b[i])) continue;
      if (a[i].role !== 'model' || b[i].role !== 'model') return '!';
      const x = textOf(a[i]), y = textOf(b[i]);
      if (x.startsWith(y)) more++; else if (y.startsWith(x)) more--; else return '!';
    }
    if (a.length !== b.length) return a.length > b.length ? 'a' : 'b';
    return more > 0 ? 'a' : more < 0 ? 'b' : '=';
  }
  function minus(list, other) {               // list에서 other에 있는 만큼 뺀 것 (같은 것이 여러 개여도 개수대로)
    const n = new Map();
    for (const x of other) n.set(x, (n.get(x) ?? 0) + 1);
    return list.filter(x => { const k = n.get(x) ?? 0; if (k) n.set(x, k - 1); return !k; });
  }
  function resized(s, from, to) {
    if (!from?.[0] || !to?.[0] || (from[0] === to[0] && from[1] === to[1])) return s;
    const sx = from[0] / to[0], sy = from[1] / to[1], n = s.snapped && { ...s.snapped };
    if (n?.kind === 'ellipse') { n.cx *= sx; n.cy *= sy; n.rx *= sx; n.ry *= sy; }
    if (n?.kind === 'line') { n.x1 *= sx; n.x2 *= sx; n.y1 *= sy; n.y2 *= sy; }
    return { ...s, points: s.points.map(p => ({ ...p, x: p.x * sx, y: p.y * sy })), snapped: n ?? null };
  }
  // 한 자리의 획: 저장된 것에서 내가 지운 것을 빼고 내가 더한 것을 더한다
  function mergeInk(was, mine, theirs, size) {
    const M = mine?.list ?? [], T = theirs?.list ?? [], ms = M.map(strokeSig), ts = T.map(strokeSig), gone = minus(was, ms), add = minus(minus(ms, was), minus(ts, was));
    const take = (list, sigs, want) => { const w = [...want]; return list.filter((s, i) => { const k = w.indexOf(sigs[i]); if (k < 0) return false; w.splice(k, 1); return true; }); };
    return [...take(T, ts, minus(ts, gone)).map(s => resized(s, theirs?.size, size)), ...take(M, ms, add).map(s => resized(s, mine?.size, size))];
  }
  // was: 내가 이 수업을 열었을 때(또는 마지막으로 맞췄을 때)의 지문, mine: 내 것, theirs: 지금 저장돼 있는 것
  // 돌려주는 것: { lesson, write(저장된 것과 달라 써야 함), show(내 화면과 달라 다시 펼쳐야 함) }. 합칠 수 없으면 null (따로 저장할 것)
  function merge(was, mine, theirs) {
    const m = view(mine), t = view(theirs), w = was ?? { hist: null, ink: {} };
    const mNew = !w.hist || !same(m.hist, w.hist), tNew = !w.hist || !same(t.hist, w.hist), rel = mNew && tNew ? relate(mine.history ?? [], theirs.history ?? []) : tNew ? 'b' : mNew ? 'a' : '=';
    if (rel === '!') return null;
    const newer = k => (t[k] !== w[k] && (m[k] === w[k] || !was) ? theirs : mine);         // 저장된 쪽만 바뀌었으면 저장된 것을, 아니면 내 것을
    const side = rel === 'a' ? mine : rel === 'b' ? theirs : t.pages !== w.pages && m.pages === w.pages ? theirs : newer('board');
    const out = { ...side }, put = (from, keys) => { for (const k of keys) if (from[k] === undefined) delete out[k]; else out[k] = from[k]; };
    if (rel === '=') put(newer('aux'), ['plan', 'planAsked', 'cut', 'pend', 'got', 'shelfPin']);
    put(newer('title'), ['title', 'named']); put(newer('pinned'), ['pinned']);
    out.updated = Math.max(mine.updated ?? 0, theirs.updated ?? 0); out.pane = mine.pane ?? theirs.pane;
    // 교재
    const bm = m.book !== w.book, bt = t.book !== w.book, book = m.book === t.book ? side : bt && !bm ? theirs : bm && !bt ? mine : m.book ? mine : theirs;
    if (book.wb) out.wb = { ...book.wb, ink: {} }; else delete out.wb;
    if (out.wb && m.book === t.book) { out.wb.notes = (rel === '=' ? newer('notes') : side).wb.notes; out.wb.page = mine.wb.page; out.wb.mode = mine.wb.mode; }
    // 펜 글씨: 자리마다 합친다. 놓을 자리가 없는데 새로 쓴 것이 있으면 따로 저장한다
    const im = inkOf(mine), it = inkOf(theirs), home = new Map([[`b${out.pid ?? 1}`, null]]);
    out.pages = out.pages?.map(p => ({ ...p })); if (!out.pages) delete out.pages;
    for (const p of out.pages ?? []) home.set(`b${p.pid}`, p);
    for (const k of new Set([...im.keys(), ...it.keys()])) {
      const old = w.ink?.[k] ?? [], a = im.get(k), b = it.get(k);
      if (k[0] === 'w') {
        if (!out.wb || m.book !== t.book) { const other = book === mine ? b : a; if (other && minus(other.list.map(strokeSig), old).length) return null; if (out.wb && (book === mine ? a : b)?.list.length) out.wb.ink[k.slice(1)] = (book === mine ? a : b).list; continue; }
        const list = mergeInk(old, a, b); if (list.length) out.wb.ink[k.slice(1)] = list;
        continue;
      }
      if (!home.has(k)) { if (minus([...(a?.list ?? []), ...(b?.list ?? [])].map(strokeSig), old).length) return null; continue; }
      const p = home.get(k), size = p ? p.inkSize : out.inkSize, list = !a ? b.list : !b ? a.list : mergeInk(old, a, b, size);
      if (p) p.ink = list; else out.inkStrokes = list;
    }
    const o = view(out);
    return { lesson: out, write: !same(o, t), show: !same(o, m) };
  }

  // ── 저장하기. st: { get(id), put(수업, 내가 아는 표시) → 썼으면 true, 표시가 달라졌으면 false }. 표시: undefined = 새 수업, null = 표시가 생기기 전에 저장된 수업
  // split(수업): 합칠 수 없을 때 이 수업의 번호와 이름을 새것으로 바꾼다. behind(수업): 저장된 것에 내 화면에 없는 것이 있다
  const newRev = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  function saver({ split, behind }) {
    const known = new WeakMap(), lines = new WeakMap();
    const at = l => { let k = known.get(l); if (!k) known.set(l, k = { rev: undefined, was: null, behind: false }); return k; };
    const know = l => { if (l) known.set(l, { rev: l.rev ?? null, was: view(l), behind: false }); return l; };       // 저장소에서 막 꺼낸 수업
    async function write(l, st) {
      const k = at(l);
      for (let n = 0; n < 8; n++) {
        if (!k.behind) {
          const rev = newRev(), was = view(l);
          if (await st.put({ ...l, rev }, k.rev)) { k.rev = l.rev = rev; k.was = was; return true; }
        }
        const theirs = await st.get(l.id);
        if (!theirs) {                                      // 다른 곳에서 지운 수업: 새로 한 것이 있을 때만 다시 만든다
          if (k.was && same(k.was, view(l))) return false;
          k.rev = undefined; k.behind = false; continue;
        }
        const m = merge(k.was, l, theirs);
        if (!m) { split(l); Object.assign(k, { rev: undefined, was: null, behind: false }); continue; }
        const rev = m.write ? newRev() : theirs.rev ?? null, was = view(l);
        if (m.write && !(await st.put({ ...m.lesson, rev }, theirs.rev ?? null))) continue;
        Object.assign(k, { rev, was, behind: m.show });
        if (m.show) behind(l); else l.rev = rev;
        return true;
      }
      throw new Error('다른 곳에서 계속 바뀌고 있어요');
    }
    // 같은 수업의 저장은 한 줄로 선다. 기다리는 저장은 하나면 된다 (차례가 오면 그때의 최신 내용을 쓴다)
    function save(l, st) {
      let q = lines.get(l); if (!q) lines.set(l, q = { now: null, next: null });
      const go = () => { const p = q.now = write(l, st).finally(() => { if (q.now === p) q.now = null; }); return p; };
      return q.next ?? (q.now ? q.next = q.now.catch(() => {}).then(() => { q.next = null; return go(); }) : go());
    }
    const busy = l => { const q = lines.get(l); return !!(q?.now || q?.next); };
    const quiet = async l => { while (busy(l)) { const q = lines.get(l); await (q.next ?? q.now).catch(() => {}); } };
    // 저장된 것을 내 화면에 맞춘 뒤. l은 이미 합친 내용이다
    const met = (l, theirs) => { known.set(l, { rev: theirs.rev ?? null, was: view(theirs), behind: false }); };
    return { know, save, busy, quiet, met, at, stale: (l, rev) => { const k = known.get(l); return !!k && k.rev !== undefined && (k.behind || k.rev !== (rev ?? null)); } };
  }

  // ── 받은 답 지키기. got: { i(답이 들어갈 자리), q(질문의 지문), p(듣던 줄), lec, parts: [{ t(칠판 제목 명령), c(받은 명령), at(칠판에 쓴 데까지), end, ch, m }] }
  const tag = m => hash(m?.parts?.find(p => p.text)?.text ?? '');
  const said = p => p.c.some(c => c.cmd === 'speak' && String(c.text ?? '').trim());
  // 기록에 아직 없는 답을 이어 붙일 것으로 바꾼다. 질문이 다르거나 이미 기록에 있으면 null. goOn: 이어서 설명해 달라는 숨은 말
  function refill(history, g, goOn) {
    const n = history?.length ?? 0;
    if (!g?.parts?.length || !(g.i > 0) || n < g.i || tag(history[g.i - 1]) !== g.q) return null;
    const add = [], models = {}, fresh = []; let last = null;
    for (const [k, p] of g.parts.entries()) {
      const at = g.i + 2 * k, ask = history[at - 1];
      if (!Array.isArray(p.c) || !said(p)) break;
      if (k && at - 1 < n && !(ask.role === 'user' && textOf(ask) === goOn)) return null;
      if (at < n) { if (history[at].role !== 'model') return null; last = p; continue; }
      if (k && at - 1 === n + add.length) add.push({ role: 'user', parts: [{ text: goOn }] });
      if (at !== n + add.length) return null;
      add.push({ role: 'model', parts: [{ text: [...(p.t ? [p.t] : []), ...p.c].map(c => JSON.stringify(c)).join('\n') }] });
      if (p.m) models[at] = p.m;
      fresh.push(...p.c.slice(p.at ?? 0)); last = p;
    }
    return add.length ? { add, models, fresh, n: g.parts.reduce((n, p) => n + p.c.length, 0), end: !!last.end, ch: !!last.ch, p: Math.max(0, g.p ?? 0), lec: !!g.lec, u: g.i - 1 } : null;
  }

  // 이 기기에 적어 둔 것과 계정에 저장된 것 가운데 더 많이 받은(같으면 더 들은) 쪽
  const best = (history, list, goOn) => list.map(g => refill(history, g, goOn)).filter(Boolean).sort((a, b) => b.n - a.n || b.p - a.p)[0] ?? null;

  return { view, same, merge, strokeSig, newRev, saver, tag, best };
});
