// 화면 흉내: 진짜 index.html과 모든 js를 jsdom에서 돌리고, 배치·애니메이션·시간·AI·목소리는 가짜로 만든다.
// 진짜 브라우저가 아니라서 모양·글꼴·부드러움은 못 본다. 쓰는 법은 dev/README.md.
let JSDOM, VirtualConsole;
try { ({ JSDOM, VirtualConsole } = require('jsdom')); } catch { console.error('시험 꾸러미가 없어요. dev/screen 폴더에서 npm install 을 한 번 해 주세요 (하기 전에 사용자에게 물어볼 것).'); process.exit(2); }
const fs = require('fs'), path = require('path');
const ROOT = process.env.SRC || path.join(__dirname, '..', '..');     // 다른 폴더의 사이트를 시험할 때만 SRC로 바꾼다
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const nm = f => fs.readFileSync(path.join(__dirname, 'node_modules', f), 'utf8');
const tick = () => new Promise(r => setImmediate(r));

function page({ W = 1280, H = 800, touch = false, reduced = false, prefs = {}, turn, plan, wb, tts = 'ok', speech = true, idb, hash = '' } = {}) {   // hash: '#replay=cubic'처럼 시험용 주소로 열기
  let html = read('index.html');
  html = html.replace(/<link[^>]+https:\/\/[^>]+>/g, '').replace(/<script[^>]+src="https:[^>]*><\/script>/g, '');
  const inline = { 'config.js': `window.TUTOR_CLOUD=null;window.TUTOR_OPEN=true;window.TUTOR_DEV=${Boolean(hash)};` };
  html = html.replace(/<script src="\/([\w.]+)"><\/script>/g, (_, f) => `<script>${(inline[f] ?? read(f)).replace(/<\/script/g, '<\\/script')}</script>`);
  html = html.replace('<head>', `<head><script>window.__boot()</script>`);
  const S = { t: 1e6, base: Date.now(), timers: new Map(), id: 1, raf: new Map(), anims: new Set(), obs: new Set(), log: [], errs: [], calls: [], utter: [] };
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => { if (!/Not implemented|Could not parse CSS/.test(e.message)) S.errs.push(e.detail?.stack || e.message); });
  for (const k of ['error', 'warn']) vc.on(k, (...a) => S.log.push([k, ...a.map(x => x?.stack || String(x))].join(' ')));
  const dom = new JSDOM(html, { url: 'http://localhost/' + hash, runScripts: 'dangerously', pretendToBeVisual: false, virtualConsole: vc, beforeParse(w) { boot(w); } });
  const w = dom.window, d = w.document;

  function boot(w) {
    w.__boot = () => {};
    w.localStorage.prefs = JSON.stringify({ mute: true, theme: 'light', ...prefs });
    const { indexedDB } = idb || new (require('fake-indexeddb').IDBFactory)() && { indexedDB: new (require('fake-indexeddb').IDBFactory)() }; w.indexedDB = indexedDB; S.idb = { indexedDB };
    // 시간
    w.performance.now = () => S.t; w.Date.now = () => S.base + S.t;
    w.setTimeout = (f, ms = 0, ...a) => { const id = S.id++; S.timers.set(id, { at: S.t + Math.max(0, +ms || 0), f: () => f(...a) }); return id; };
    w.setInterval = (f, ms = 0, ...a) => { const id = S.id++; S.timers.set(id, { at: S.t + Math.max(1, ms), every: Math.max(1, ms), f: () => f(...a) }); return id; };
    w.clearTimeout = w.clearInterval = id => S.timers.delete(id);
    w.requestAnimationFrame = f => { const id = S.id++; S.raf.set(id, f); return id; }; w.cancelAnimationFrame = id => S.raf.delete(id);
    w.requestIdleCallback = f => w.setTimeout(() => f({ timeRemaining: () => 10, didTimeout: false }), 1); w.cancelIdleCallback = w.clearTimeout;
    Object.assign(w, { innerWidth: W, innerHeight: H, devicePixelRatio: 1 }); w.TextDecoderStream = TextDecoderStream; w.TextEncoder = TextEncoder; w.TextDecoder = TextDecoder; w.structuredClone = structuredClone;
    w.matchMedia = q => { const m = /max-width:\s*(\d+)px/.exec(q), n = /min-width:\s*(\d+)px/.exec(q); let r = false;
      if (m) r = w.innerWidth <= +m[1]; else if (n) r = w.innerWidth >= +n[1]; else if (/reduced-motion/.test(q)) r = reduced; else if (/hover: none|coarse/.test(q)) r = touch; else if (/hover: hover|pointer: fine/.test(q)) r = !touch;
      return { matches: r, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }; };
    w.scrollTo = () => {}; w.visualViewport = undefined; Object.defineProperty(w.document, 'hidden', { configurable: true, get: () => false }); Object.defineProperty(w.document, 'visibilityState', { configurable: true, get: () => 'visible' });
    // 가짜 서버
    w.AbortController = AbortController; w.AbortSignal = AbortSignal;
    w.fetch = async (url, o = {}) => {
      const u = String(url), body = typeof o.body === 'string' ? JSON.parse(o.body) : null; S.calls.push({ u, body, at: S.t });
      const stream = (lines) => new Response(new ReadableStream({ start(c) {
        const enc = new TextEncoder(); let dead = false; o.signal?.addEventListener('abort', () => { if (dead) return; dead = true; const e = new Error('aborted'); e.name = 'AbortError'; try { c.error(e); } catch {} });
        let at = 0; for (const [ms, l] of lines) { at += ms; w.setTimeout(() => { if (dead) return; if (l === null) { dead = true; c.close(); } else c.enqueue(enc.encode(JSON.stringify(l) + '\n')); }, at); } } }), { status: 200 });
      if (u.startsWith('/dev/replays/')) return new Response(read(u.slice(1)), { status: 200 });
      if (u === '/api/turn') return stream(turn(body, S.calls.filter(c => c.u === '/api/turn').length));
      if (u.startsWith('/api/workbook') && wb) return stream(wb(body, S.calls.filter(c => c.u.startsWith('/api/workbook')).length));
      if (u === '/api/plan') return new Response(JSON.stringify({ plan: plan ?? '' }), { status: 200, headers: { 'content-type': 'application/json' } });
      if (u === '/api/tts') { if (tts !== 'ok') return new Response('x', { status: 500 }); await new Promise(r => w.setTimeout(r, 400)); return new Response(new Blob([body.text]), { status: 200 }); }
      return new Response('{}', { status: 404 });
    };
    let bi = 0; w.URL.createObjectURL = b => `blob:${++bi}#${b?.size ?? 0}`; w.URL.revokeObjectURL = () => {};
    // 목소리
    w.Audio = function () { const el = { src: '', volume: 1, playbackRate: 1, paused: true, currentTime: 0, get duration() { return Math.max(1.2, (+el.src.split('#')[1] || 60) / 3 / 6.5); },
      play() { el.paused = false; el.currentTime = 0; const go = () => { if (el.paused) return; el.currentTime += .016 * el.playbackRate; if (el.currentTime >= el.duration) { el.paused = true; el.onended?.(); return; } w.setTimeout(go, 16); }; w.setTimeout(go, 16); return new Promise(r => w.setTimeout(r, 60)); },
      pause() { if (el.paused) return; el.paused = true; el.onpause?.(); }, load() {}, addEventListener() {}, removeEventListener() {}, setAttribute() {}, removeAttribute() {} }; return el; };
    w.SpeechSynthesisUtterance = function (t) { this.text = t; };
    if (speech) w.speechSynthesis = { paused: false, speaking: false, cur: null, getVoices: () => [], addEventListener() {}, resume() {}, pause() {},
      speak(u) { S.utter.push(u.text); const me = this; me.cur = u; me.speaking = true; w.setTimeout(() => { if (me.cur !== u) return; u.onstart?.({}); let i = 0; const go = () => { if (me.cur !== u) return; i += 2; if (i >= u.text.length) { me.cur = null; me.speaking = false; u.onend?.({}); return; } if (u.text[i - 1] === ' ' || u.text[i - 2] === ' ') u.onboundary?.({ name: 'word', charIndex: i }); w.setTimeout(go, 280 / (u.rate || 1)); }; go(); }, 120); },
      cancel() { const u = this.cur; this.cur = null; this.speaking = false; if (u) w.setTimeout(() => u.onerror?.({}), 1); } };
    layout(w);
  }

  function layout(w) {
    const E = w.Element.prototype, HE = w.HTMLElement.prototype, st = new WeakMap(), q = s => w.document.querySelector(s);
    const px = (v, d) => { const n = parseFloat(v); return Number.isFinite(n) ? n : d; }, has = c => w.document.body?.classList.contains(c);
    const cssv = (n, d) => px(w.document.body.style.getPropertyValue(n), d);
    const Wd = () => w.innerWidth, Hd = () => w.innerHeight, sm = () => Wd() <= 900, ph = () => Wd() <= 640;
    const est = t => [...t].reduce((a, c) => a + (/[가-힣]/.test(c) ? 15.5 : /[\s.,]/.test(c) ? 5 : 9), 0);
    const txt = n => { let s = ''; const go = x => { if (x.nodeType === 3) s += x.data; else if (!x.classList?.contains('katex-mathml')) x.childNodes.forEach(go); }; go(n); return s; };
    const shown = n => { for (let x = n; x && x.nodeType === 1; x = x.parentElement) { if (x.hidden || x.classList.contains('hidden')) return false; if (x.id === 'boardStage' && has('wb-on')) return false; if (x.id === 'wbPane' && !has('wb-on')) return false; if (x.id === 'chat' && 0) return false; } return n.isConnected; };
    const capH = () => (ph() ? 94 : 56), chatW = () => Math.min(420, Math.max(320, Wd() * .3)), navW = () => (sm() || has('nav-off') ? 0 : 260);
    const HEAD = () => 52, FORM = () => 110, INKBAR = 50;
    const itemH = n => Math.max(56, Math.ceil(est(txt(n)) / 700) * 56);
    // 변환 전 자리 { x, y, w, h } 부모 기준이 아니라 화면 기준이 아니라 '가장 가까운 자리 부모' 기준
    function box(n) {
      const P = n.parentElement;
      if (n === w.document.documentElement || n === w.document.body || n.id === 'app') return { p: null, x: 0, y: 0, w: Wd(), h: Hd() };
      const app = q('#app');
      switch (n.id) {
        case 'nav': return { p: app, x: sm() ? -260 : 0, y: 0, w: sm() ? 260 : navW(), h: Hd() };
        case 'chat': return sm() ? { p: app, x: 0, y: 0, w: 0, h: 0 } : { p: app, x: navW(), y: 0, w: chatW(), h: Hd() };
        case 'boardPane': { if (sm()) { const h0 = Math.round(Hd() * (has('wb-on') ? (ph() ? .72 : .7) : ph() ? .56 : .48)); return { p: app, x: 0, y: HEAD(), w: Wd(), h: has('bb-on') ? cssv('--bbH', h0) : h0 }; }
          const x = navW() + chatW() - (has('bb-on') ? cssv('--bbX', 0) : 0); return { p: app, x, y: 0, w: Wd() - x, h: Hd() }; }
        case 'log': { if (sm()) { const o = box(q('#boardPane')), h0 = has('bb-on') ? o.h - cssv('--bbY', 0) : o.h; return { p: app, x: 0, y: HEAD() + h0, w: Wd(), h: Hd() - HEAD() - h0 - FORM() }; } return { p: q('#chat'), x: 0, y: HEAD(), w: chatW(), h: Hd() - HEAD() - FORM() }; }
        case 'f': return sm() ? { p: app, x: 0, y: Hd() - FORM(), w: Wd(), h: FORM() } : { p: q('#chat'), x: 0, y: Hd() - FORM(), w: chatW(), h: FORM() };
        case 'inkBar': return { p: q('#boardPane'), x: 0, y: 0, w: box(q('#boardPane')).w, h: INKBAR };
        case 'boardStage': case 'wbPane': { const o = box(q('#boardPane')); return { p: q('#boardPane'), x: 0, y: INKBAR, w: o.w, h: o.h - INKBAR - (has('bb-on') && !has('bb-move') ? cssv('--capH', 56) : 0) }; }
        case 'boardFit': { const o = box(q('#boardStage')); return { p: q('#boardStage'), x: 0, y: 0, w: px(n.style.width, o.w), h: px(n.style.height, o.h) }; }
        case 'board': case 'pastBoard': { const o = box(q('#boardFit')); return { p: q('#boardFit'), x: 0, y: 0, w: o.w, h: o.h }; }
        case 'wbViewport': { const o = box(q('#wbPane')), p = px(q('#wbPane').style.paddingInline, 0); return { p: q('#wbPane'), x: p, y: 0, w: o.w - 2 * p, h: o.h }; }
        case 'wbStageWrap': { const o = box(q('#wbViewport')); return { p: q('#wbViewport'), x: 0, y: 0, w: o.w, h: Math.max(o.h, o.w * 1.3), scroll: true }; }
        case 'capBar': { const o = box(q('#boardPane')); return { p: q('#boardPane'), x: 0, y: o.h - capH(), w: o.w, h: capH() }; }
        case 'capLine': { const o = box(q('#capBar')); return { p: q('#capBar'), x: ph() ? 10 : Math.max(180, (o.w - 612) / 2), y: 6, w: ph() ? o.w - 20 : Math.min(612, o.w - 24 - 28 - 2 * 0 - 260), h: 44 }; }
        case 'capTxt': return { p: q('#capLine'), x: 0, y: 8, w: est(txt(n)) * px(n.style.fontSize, 1), h: 24 };
        case 'pageBar': { const o = box(q('#boardPane')); return { p: q('#boardPane'), x: o.w / 2 - 70, y: o.h - 46 - (sm() ? 18 : 10) - (has('bb-on') ? cssv('--capH', 56) - (sm() ? 8 : 0) : 0), w: 140, h: 46 }; }
        case 'boardInk': return { p: P, x: 0, y: 0, w: px(n.style.width, 300), h: px(n.style.height, 150), scroll: true };
        case 'main': case 'side': { const o = box(P); return { p: P, x: 26, y: 18, w: o.w - 52, h: [...n.children].reduce((a, c) => a + itemH(c) + 14, 0), scroll: true }; }
      }
      if (P?.id === 'capProbe') return { p: q('#capLine'), x: 0, y: 0, w: est(txt(n)), h: 22 };
      if (n.classList.contains('item') && P) { let y = 0; for (const s of P.children) { if (s === n) break; y += itemH(s) + 14; } return { p: P, x: 0, y, w: box(P).w, h: itemH(n) }; }
      if (n.classList.contains('hw-ghost') || n.classList.contains('ghost')) return { p: P, x: 0, y: 0, w: 100, h: 40 };
      if (n.classList.contains('wb-page-slot') || n.classList.contains('wb-page')) { const o = box(P); return { p: P, x: 0, y: 0, w: px(n.style.width, o.w), h: px(n.style.height, o.w * 1.3) }; }
      if (!P) return { p: null, x: 0, y: 0, w: 0, h: 0 };
      const o = box(P), inText = n.closest?.('.item');
      return { p: P, x: 0, y: 0, w: inText ? Math.min(o.w, Math.max(4, est(txt(n)))) : px(n.style?.width, o.w), h: inText ? Math.min(o.h, 40) : px(n.style?.height, Math.min(o.h, 40)), scroll: n.parentElement === q('#board') };
    }
    const anim = n => [...S.anims].filter(a => a.el === n && !a.dead).at(-1);
    const parse = t => { let s = 1, x = 0, y = 0; if (!t || t === 'none') return [1, 0, 0]; for (const m of t.matchAll(/(translateY|translate|scale|matrix|rotate)\(([^)]*)\)/g)) { const v = m[2].split(',').map(parseFloat); if (m[1] === 'translate') { x += v[0] * s; y += (v[1] || 0) * s; } else if (m[1] === 'translateY') y += v[0] * s; else if (m[1] === 'scale') s *= v[0]; } return [s, x, y]; };
    function trans(n) { const a = anim(n); let T = parse(n.style?.transform); if (a?.frames?.length === 2 && ('transform' in a.frames[0])) { const f = parse(a.frames[0].transform), g = parse(a.frames[1].transform), p = a.p(); T = f.map((v, i) => v + (g[i] - v) * p); } return T; }
    function at(n) {            // 화면에 보이는 자리
      if (!shown(n)) return { left: 0, top: 0, width: 0, height: 0 };
      const b = box(n); let X = 0, Y = 0, k = 1; if (b.p) { const r = at(b.p); X = r.left; Y = r.top; k = r.k; }
      if (b.p && (b.scroll || b.p.id === 'log')) { X -= b.p.scrollLeft * k; Y -= b.p.scrollTop * k; }
      const [s, x, y] = trans(n); X += (b.x + x) * k; Y += (b.y + y) * k; k *= s; return { left: X, top: Y, width: b.w * k, height: b.h * k, k };
    }
    w.__at = at; w.__trans = trans;
    const mk = r => ({ x: r.left, y: r.top, left: r.left, top: r.top, width: r.width, height: r.height, right: r.left + r.width, bottom: r.top + r.height, toJSON() { return this; } });
    E.getBoundingClientRect = function () { return mk(at(this)); }; E.getClientRects = function () { return [this.getBoundingClientRect()]; };
    w.Range.prototype.getBoundingClientRect = function () { return this.startContainer.parentElement?.getBoundingClientRect() ?? mk({ left: 0, top: 0, width: 0, height: 0 }); }; w.Range.prototype.getClientRects = function () { return [this.getBoundingClientRect()]; };
    const def = (o, k, get, set) => Object.defineProperty(o, k, { configurable: true, get, ...(set && { set }) });
    for (const k of ['offsetWidth', 'clientWidth']) def(k[0] === 'o' ? HE : E, k, function () { return shown(this) ? Math.round(box(this).w) : 0; });
    for (const k of ['offsetHeight', 'clientHeight']) def(k[0] === 'o' ? HE : E, k, function () { return shown(this) ? Math.round(box(this).h - (k[0] === 'c' && this.id === 'boardPane' && sm() ? 1 : 0)) : 0; });
    def(HE, 'offsetLeft', function () { return box(this).x; }); def(HE, 'offsetTop', function () { return box(this).y; }); def(HE, 'offsetParent', function () { return shown(this) ? box(this).p : null; });
    const inner = n => { if (n.id === 'board') { const m = q('#main'), s = q('#side'); return Math.max(box(n).h, 36 + Math.max(box(m).h, box(s).h) + 0, px(q('#boardInk').style.height, 0)); } if (n.id === 'pastBoard') return Math.max(box(n).h, 900); if (n.id === 'wbViewport') return box(q('#wbStageWrap')).h; if (n.id === 'log') return Math.max(box(n).h, [...n.children].reduce((a, c) => a + 30 + est(txt(c)) / 300 * 22, 0)); return box(n).h; };
    def(E, 'scrollHeight', function () { return shown(this) ? Math.round(inner(this)) : 0; }); def(E, 'scrollWidth', function () { return shown(this) ? Math.round(box(this).w) : 0; });
    def(E, 'scrollTop', function () { const v = st.get(this) ?? 0; return Math.min(v, Math.max(0, this.scrollHeight - this.clientHeight)); }, function (v) { const nv = Math.max(0, Math.min(+v || 0, this.scrollHeight - this.clientHeight)); if (nv !== (st.get(this) ?? 0)) { st.set(this, nv); const me = this; w.setTimeout(() => me.dispatchEvent(new w.Event('scroll')), 0); } });
    def(E, 'scrollLeft', () => 0, () => {});
    E.scrollTo = function (a, b) { this.scrollTop = typeof a === 'object' ? a.top ?? this.scrollTop : b; }; E.scrollBy = function (a, b) { this.scrollTop += typeof a === 'object' ? a.top ?? 0 : b; }; E.scroll = E.scrollTo;
    E.scrollIntoView = function () { const sc = this.closest('#board') ?? this.closest('#pastBoard') ?? this.closest('#log'); if (!sc || sc === this) return; const a = sc.getBoundingClientRect(), r = this.getBoundingClientRect(), k = a.height / sc.clientHeight || 1; if (r.bottom > a.bottom) sc.scrollTop += (r.bottom - a.bottom) / k + (has('many-pages') ? 60 : 0); else if (r.top < a.top) sc.scrollTop -= (a.top - r.top) / k; };
    E.setPointerCapture = E.releasePointerCapture = () => {}; E.hasPointerCapture = () => false;
    w.document.elementFromPoint = () => null; w.document.elementsFromPoint = () => []; w.document.caretRangeFromPoint = () => null;
    w.CSS = { escape: s => String(s).replace(/[^\w가-힣-]/g, c => '\\' + c), supports: () => true };
    const gcs = w.getComputedStyle.bind(w), EM = { capLine: 17, capBar: 17 };
    w.getComputedStyle = (n, p) => { const c = gcs(n); return new Proxy(c, { get(o, k) {
      if (k === 'transform') { const [s, x, y] = trans(n); return s === 1 && !x && !y ? 'none' : `matrix(${s}, 0, 0, ${s}, ${x}, ${y})`; }
      if (k === 'opacity') { const a = anim(n); if (a?.frames?.length === 2 && 'opacity' in a.frames[0]) return String(+a.frames[0].opacity + (+a.frames[1].opacity - a.frames[0].opacity) * a.p()); return '1'; }
      if (k === 'fontSize') return ph() ? '16px' : `${EM[n.id] ?? 16}px`; if (k === 'lineHeight') return '24px'; if (k === 'borderBottomWidth') return n.id === 'boardPane' && sm() ? '1px' : '0px'; if (k === 'paddingBottom') return '0px';
      const v = o[k]; return typeof v === 'function' ? v.bind(o) : v; } }); };
    // 움직임
    E.animate = function (frames, opt) {
      if (Array.isArray(frames)) frames = frames.map(f => ({ ...f })); const o = typeof opt === 'number' ? { duration: opt } : { ...opt };
      const a = { el: this, frames: Array.isArray(frames) ? frames : [], o, t0: S.t, dur: (o.delay || 0) + (o.duration || 0) * (o.iterations === Infinity ? 1e9 : o.iterations || 1), dead: false, over: false, playbackRate: 1, effect: { getComputedTiming: () => ({ progress: a.p(), duration: o.duration }), getTiming: () => o, getKeyframes: () => a.frames },
        p() { return a.over ? 1 : Math.max(0, Math.min(1, (S.t - a.t0 - (o.delay || 0)) / (o.duration || 1))); }, get currentTime() { return S.t - a.t0; }, set currentTime(v) { a.t0 = S.t - v; }, get playState() { return a.dead ? 'idle' : a.over ? 'finished' : 'running'; },
        finish() { if (a.over || a.dead) return; a.over = true; if (!/both|forwards/.test(o.fill || '')) a.dead = true, S.anims.delete(a); a.ok(a); a.onfinish?.({}); }, cancel() { if (a.dead) return; a.dead = true; S.anims.delete(a); if (!a.over) a.no(Object.assign(new Error('cancel'), { name: 'AbortError' })); }, play() {}, pause() {}, reverse() {}, updatePlaybackRate(v) { a.playbackRate = v; }, addEventListener(k, f) { if (k === 'finish') a.finished.then(f, () => {}); }, commitStyles() {}, persist() {} };
      a.finished = new Promise((ok, no) => { a.ok = ok; a.no = no; }); a.finished.catch(() => {}); S.anims.add(a); return a; };
    E.getAnimations = function (o) { return [...S.anims].filter(a => a.el === this || (o?.subtree && this.contains(a.el))); }; w.document.getAnimations = () => [...S.anims];
    w.ResizeObserver = class { constructor(f) { this.f = f; this.m = new Map(); S.obs.add(this); } observe(n) { this.m.set(n, ''); } unobserve(n) { this.m.delete(n); } disconnect() { this.m.clear(); } };
    w.IntersectionObserver = class { constructor(f) { this.f = f; } observe(n) { w.setTimeout(() => this.f([{ target: n, isIntersecting: true, intersectionRatio: 1 }], this), 0); } unobserve() {} disconnect() {} };
    w.HTMLCanvasElement.prototype.getContext = function () { const me = this; return this.__c ??= new Proxy({ canvas: me }, { get: (o, k) => k in o ? o[k] : k === 'measureText' ? t => ({ width: est(t), actualBoundingBoxAscent: 10, actualBoundingBoxDescent: 4 }) : k === 'getImageData' ? (x, y, a, b) => ({ data: new Uint8ClampedArray(a * b * 4).fill(255), width: a, height: b }) : k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => {}, set: (o, k, v) => (o[k] = v, true) }); };
    w.HTMLImageElement.prototype.decode = () => Promise.resolve();
    w.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,AAAA'; w.HTMLCanvasElement.prototype.toBlob = f => f(new w.Blob(['x']));
    const G = w.SVGElement.prototype; G.getBBox = function () { return { x: 0, y: 0, width: 100, height: 30 }; }; G.getTotalLength = () => 100; G.getPointAtLength = l => ({ x: l, y: 0 }); G.getScreenCTM = function () { const r = this.getBoundingClientRect(); return { a: 1, b: 0, c: 0, d: 1, e: r.left, f: r.top, inverse() { return this; } }; }; G.getCTM = G.getScreenCTM; G.createSVGPoint = () => ({ x: 0, y: 0, matrixTransform() { return this; } });
    const D = w.HTMLDialogElement?.prototype; if (D) { D.showModal = D.show = function () { this.open = true; }; D.close = function () { this.open = false; this.dispatchEvent(new w.Event('close')); }; }
    w.document.fonts = { ready: Promise.resolve(), load: () => Promise.resolve([]), check: () => true, addEventListener() {} };
    w.PointerEvent = class extends w.MouseEvent { constructor(t, o = {}) { super(t, o); this.pointerId = o.pointerId ?? 1; this.pointerType = o.pointerType ?? 'mouse'; this.pressure = o.pressure ?? .5; this.isPrimary = true; } getCoalescedEvents() { return []; } };
  }
  function sizes() { for (const o of S.obs) { const e = []; for (const [n, was] of o.m) { const s = `${n.clientWidth}x${n.clientHeight}`; if (s !== was) { o.m.set(n, s); e.push({ target: n, contentRect: { width: n.clientWidth, height: n.clientHeight } }); } } if (e.length) try { o.f(e, o); } catch (x) { S.errs.push('RO ' + x.stack); } } }
  async function flushy(n = 6) { for (let i = 0; i < n; i++) await tick(); }
  // 시간을 ms만큼 흘린다. until이 참이 되면 멈춘다
  async function run(ms, until) {
    const end = S.t + ms;
    while (S.t < end) {
      await flushy(3); if (until?.()) return true;
      const next = Math.min(end, S.t + 16, ...[...S.timers.values()].map(t => Math.max(S.t, t.at)));
      S.t = Math.max(next, S.t + .5);
      for (const [id, t] of [...S.timers].sort((a, b) => a[1].at - b[1].at)) if (t.at <= S.t && S.timers.has(id)) { if (t.every) t.at = S.t + t.every; else S.timers.delete(id); try { t.f(); } catch (e) { S.errs.push('timer ' + (e.stack || e)); } }
      const rf = [...S.raf.values()]; S.raf.clear(); for (const f of rf) try { f(S.t); } catch (e) { S.errs.push('raf ' + (e.stack || e)); }
      for (const a of [...S.anims]) if (!a.over && !a.dead && S.t - a.t0 >= a.dur) a.finish();
      sizes();
    }
    await flushy(3); return !!until?.();
  }
  const $ = s => d.querySelector(s), ev = x => w.eval(x);
  w.eval(nm('katex/dist/katex.min.js')); w.eval(nm('katex/dist/contrib/auto-render.min.js')); w.eval('window.MendKit?.install()');
  const state = () => { const p = $('#boardPane').getBoundingClientRect(), f = $('#boardFit').getBoundingClientRect(), c = $(W <= 900 ? '#log' : '#chat').getBoundingClientRect(); return { t: Math.round(S.t - 1e6), on: w.eval('BigBoard.on'), cls: [...d.body.classList].filter(x => /^bb/.test(x)).join(' '), pane: [p.left, p.top, p.width, p.height].map(Math.round).join(','), fit: [f.left, f.top, f.width, f.height].map(Math.round).join(',') , k: +ev('BigBoard.scale()').toFixed(3), chat: [c.left, c.top].map(Math.round).join(','), bar: $('#capBar').hidden ? '-' : 'O', cap: $('#capTxt').textContent.replace(/\s+/g, ' ').slice(0, 70), busy: ev('busy'), top: Math.round($('#board').scrollTop), can: getCan() }; };
  const getCan = () => d.body.classList.contains('bb-can');
  const type = (el, v) => { el.value = v; el.dispatchEvent(new w.Event('input', { bubbles: true })); };
  const ask = async v => { type($('#msg'), v); $('#f').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })); await flushy(); };
  const key = (k, o = {}) => (o.on ?? d.body).dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }));
  const ptr = (t, el, x, y, o = {}) => el.dispatchEvent(new w.PointerEvent(t, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: t === 'pointerup' ? 0 : 1, ...o }));
  return { w, d, $, S, run, ev, state, ask, type, key, ptr, flushy, dom };
}
module.exports = { page };
