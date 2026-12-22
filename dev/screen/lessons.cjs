// 교재·저장된 판서·다시 재생·폰 폭 시험: node lessons.cjs ["시험 이름 일부"]
const { page } = require('./page.cjs');
const say = t => ({ cmd: 'speak', text: t }), tex = (id, t) => ({ cmd: 'latex', id, tex: t }), wr = (id, h) => ({ cmd: 'write', id, html: h });
const M = [200, { cmd: 'meta', model: 'gemini-helium' }];
const base = [M, [600, say('먼저 $x^2-5x+6=0$을 볼게요. 두 수를 곱해서 6, 더해서 5가 되는 걸 찾으면 돼요.')], [30, tex('e1', 'x^2-5x+6=0')], [30, say('그러면 $(x-2)(x-3)=0$으로 묶을 수 있죠.')], [30, tex('e2', '(x-2)(x-3)=0')], [30, say('그래서 답은 2와 3이에요.')], [30, tex('e3', 'x=2,\\ 3')], [30, { cmd: 'await' }], [30, null]];
const long = n => [M, ...Array.from({ length: n }, (_, i) => [[30, say(`${i + 1}번째 줄은 $x_{${i}}+${i}=${i * 2}$이라고 쓸 수 있어요.`)], [10, tex('L' + i, `x_{${i}}+${i}=${i * 2}`)]]).flat(), [10, { cmd: 'await' }], [10, null]];
let fails = 0; const only = process.argv[2];
const T = [], test = (name, f) => T.push([name, f]);
const ok = (c, m, x) => { if (!c) { fails++; console.log('   ✗', m, x !== undefined ? JSON.stringify(x) : ''); } };
const near = (a, b, e = 1.5) => Math.abs(a - b) <= e;
const R = (p, s) => { const r = (typeof s === 'string' ? p.$(s) : s).getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; };
const same = (a, b, e) => a.every((v, i) => near(v, b[i], e));
const big = (p, ms = 4000) => p.run(ms, () => p.ev('BigBoard.on') && !p.d.body.classList.contains('bb-move'));
const small = (p, ms = 4000) => p.run(ms, () => !p.ev('BigBoard.on') && !p.d.body.classList.contains('bb-on'));
const over = p => p.run(120000, () => !p.ev('busy'));
const SZ = [{ W: 1280, H: 800 }, { W: 820, H: 1180, touch: true }, { W: 390, H: 844, touch: true }];
const mk = async o => { const p = page({ turn: () => base, ...o }); await p.run(400); return p; };


const fs = require('fs'), path = require('path'), replay = f => fs.readFileSync(path.join(__dirname, '..', 'replays', f), 'utf8');
const wbRaw = JSON.parse(replay('wb-point.json'));
const wbAns = { ...wbRaw, spoken_narration: wbRaw.beats.map(b => b.say).join(' '), meta: { model: 'gemini-helium' } };
for (const z of SZ) test(`교재 설명 ${z.W}`, async () => {
  const p = await mk({ ...z, wb: () => [[200, { cmd: 'wait', stage: 'ask', model: 'gemini-helium' }], [1500, { cmd: 'answer', data: wbAns }], [10, null]] });
  p.ev('openWorkbook()'); await p.run(300); p.ev('wbCtrl.loadSampleWorkbook()'); await p.run(600); ok(p.ev('wbCtrl.hasSource()'), '교재 열림');
  const w0 = p.$('#wbViewport').clientWidth, slot = () => p.$('.wb-page-slot'), s0 = R(p, slot()); await p.ask('1번 풀어 줘'); ok(await big(p, 9000), '커짐', p.state());
  const s1 = R(p, slot()), w1 = p.$('#wbViewport').clientWidth; if (z.W > 900) ok(w1 > w0 * 1.05, '쪽이 커짐', [w0, w1, s0, s1]); const c = []; let inside = true;
  await p.run(90000, () => { const x = p.$('#capTxt').textContent; if (x && x !== c.at(-1)) c.push(x); return !p.ev('BigBoard.speaking()'); }); ok(c.length >= 4, '자막 줄', c); ok(!p.ev('busy'), '풀림'); ok(await small(p), '끝나면 나옴'); ok(near(p.$('#wbViewport').clientWidth, w0), '쪽 크기 되돌림', [w0, p.$('#wbViewport').clientWidth]); ok(p.$('#wbPane').style.paddingInline === '', '여백 되돌림'); ok(p.$('#wbStageWrap').getAttribute('style')?.includes('scale') !== true, '변환 없음');
  await p.ask('다시'); await big(p, 9000); await p.run(1500); p.key('Escape'); ok(await small(p), 'Esc로 멈춤'); await p.run(2000); ok(!p.ev('BigBoard.on'), '그대로'); return p;
});
test('교재: 질문하기', async () => { const p = await mk({ wb: () => [[900, { cmd: 'answer', data: wbAns }], [10, null]] }); p.ev('openWorkbook()'); await p.run(300); p.ev('wbCtrl.loadSampleWorkbook()'); await p.run(600); await p.ask('1번'); await big(p, 9000); await p.run(3000); p.$('#capChat').click(); ok(await small(p), '나옴'); ok(p.ev('BigBoard.speaking()'), '계속 말함'); await p.run(5000); ok(!p.ev('BigBoard.on'), '그대로'); p.$('#msg').blur(); p.$('#bigBtn').click(); ok(await big(p), '크게'); await p.run(120000, () => !p.ev('BigBoard.speaking()')); ok(await small(p), '끝'); return p; });
for (const f of ['cubic', 'cubic-ratio', 'incircle', 'point-quad', 'broken'])   // trig에는 말이 없어서 칠판이 커지지 않는 것이 맞다
  test(`저장해 둔 판서 ${f}`, async () => {
  const L = replay(`${f}.ndjson`).split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(c => c.cmd !== 'meta');
  const p = await mk({ turn: () => [M, ...L.map(c => [20, c]), [10, { cmd: 'await' }], [10, null]] }); await p.ask('풀어 줘'); ok(await big(p, 9000), '커짐'); const c = []; let off = 0, hand = 0;
  await p.run(300000, () => { const x = p.$('#capTxt').textContent; if (x && x !== c.at(-1)) c.push(x); if (!p.ev('BigBoard.on') && p.ev('busy')) off++; return !p.ev('busy'); });
  ok(!p.ev('busy'), '끝까지'); ok(off === 0, '중간에 안 나옴', off); ok(await small(p), '나옴'); const wide = c.filter(x => x.length > 90); ok(!wide.length, '너무 긴 줄', wide); console.log('   줄', c.length, p.d.querySelectorAll('#main .item, #side .item').length, '카드'); return p;
});
for (const f of ['cubic', 'trig', 'cubic-ratio', 'incircle', 'point-quad', 'broken']) test(`주소로 판서 재생 #replay=${f}`, async () => {
  const p = page({ hash: '#replay=' + f }); const n = replay(`${f}.ndjson`).split('\n').filter(l => /"cmd":"(write|latex|graph|table|figure|svg)"/.test(l)).length;
  await p.run(200000, () => p.d.body.dataset.replayDone === '1'); ok(p.d.body.dataset.replayDone === '1', '끝까지'); const got = p.d.querySelectorAll('#main .item, #side .item').length; ok(got >= n, '카드가 다 있음', [got, n]); ok(!p.d.querySelector('.katex-error'), '깨진 식 없음'); ok(!p.S.calls.some(c => c.u.startsWith('/api/turn')), 'AI를 부르지 않음'); return p;
});
test('저장된 수업 열어서 다시 재생', async () => {
  const p = await mk({}); await p.ask('풀어 줘'); await over(p); await p.run(2000); const id = p.ev('lesson.id'); p.ev('show(blank())'); await p.run(500); const l = await p.ev(`local.get(${JSON.stringify(id)})`) ?? null; ok(l, '저장됨'); if (!l) return p; delete l.pages; p.w.__l = l; p.ev('show(window.__l)'); await p.run(800); ok(!p.ev('BigBoard.on'), '열 때는 그대로'); ok(p.d.querySelectorAll('#main .item').length === 3, '판서', p.d.querySelectorAll('#main .item').length); p.d.querySelector('.act.replay').click(); ok(await big(p, 6000), '재생'); await over(p); ok(await small(p), '끝'); return p;
});
test('골라서 질문(올가미) 중에는 안 줄어듦', async () => { const p = await mk({}); await p.ask('풀어 줘'); await big(p); const l = p.d.createElement('div'); l.id = 'askLayer'; p.d.body.append(l); await over(p); await p.run(2000); ok(p.ev('BigBoard.on'), '고르는 동안 그대로'); l.remove(); ok(await small(p), '끝나면 나옴'); return p; });
test('앞 답 다시 재생: 다시 쓰는 카드가 보임', async () => {
  const p = await mk({ turn: (b, n) => (n === 1 ? long(5) : long(9).map(x => x[1]?.id ? [x[0], { ...x[1], id: 'z' + x[1].id }] : x)) }); await p.ask('풀어 줘'); await over(p); await p.run(1000); await p.ask('더'); await over(p); await p.run(1500);
  const B = [...p.d.querySelectorAll('.act.replay')]; B[0].click(); ok(await big(p, 6000), '커짐'); let bad = 0, n = 0; await p.run(60000, () => { const v = p.$('#boardStage').getBoundingClientRect(); const it = [...p.d.querySelectorAll('#main .item')], k = it.findIndex(x => x.classList.contains('fk-wait')); if (k > 0) { const r = it[k - 1].getBoundingClientRect(); n++; if (r.top < v.top - 5 || r.bottom > v.bottom + 5) bad++; } return !p.ev('busy'); }); ok(n > 0, '감춘 카드 있음', n); ok(bad < n * .1, '쓰는 카드가 화면 밖', [bad, n]); ok(await small(p), '나옴'); ok(!p.d.querySelector('.fk-wait'), '모두 보임'); return p; });
test('뒤로 가기는 채팅부터', async () => { const p = await mk({ turn: () => long(8) }); await p.ask('풀어 줘'); await big(p); p.ev('navBack()'); ok(await small(p), '채팅 나옴'); ok(p.ev('busy'), '설명은 계속'); return p; });
test('탭 키로 채팅에', async () => { const p = await mk({ turn: () => long(8) }); await p.ask('풀어 줘'); await big(p); p.$('#capChat').focus(); await p.run(100); ok(p.ev('BigBoard.on'), '자막 줄 단추 초점은 그대로'); p.$('#more, #msg').focus(); ok(await small(p), '채팅으로 가면 나옴'); return p; });
test('설정 창을 열어 둔 동안', async () => { const p = await mk({ turn: () => long(8) }); await p.ask('풀어 줘'); p.$('#settings').showModal(); await p.run(5000); ok(!p.ev('BigBoard.on'), '안 바뀜'); p.$('#settings').close(); ok(await big(p), '닫으면 커짐'); return p; });
test('긴 식 나누기', async () => { const p = await mk({ W: 390, H: 844, touch: true, turn: () => [M, [20, say('그래서 $\\int_0^1 (x^2-3x+2)\\,dx = \\left[\\frac{x^3}{3}-\\frac{3x^2}{2}+2x\\right]_0^1 = \\frac{1}{3}-\\frac{3}{2}+2=\\frac{5}{6}$이 되는 거죠.')], [20, { cmd: 'await' }], [20, null]] }); await p.ask('적분'); await big(p); const c = []; await p.run(60000, () => { const n = p.$('#capTxt'), x = [...n.querySelectorAll('.katex-html')].map(a => a.textContent).join(' ') + ' | ' + n.style.fontSize; if (x !== c.at(-1)) c.push(x); return !p.ev('busy'); }); console.log('   ', c); ok(c.length >= 2, '나눔', c); return p; });
test('연필과 글씨 자리', async () => {
  const p = await mk({ turn: () => long(5) }); await p.ask('풀어 줘'); await big(p); let bad = 0, n = 0; const at = [];
  await p.run(12000, () => { const g = p.d.querySelector('#boardFit svg.pencil'); if (!g) return false; const r = g.getBoundingClientRect(), S = p.$('#boardStage').getBoundingClientRect(); n++; if (r.left < S.left - 40 || r.left > S.right || r.top < S.top - 60 || r.top > S.bottom) bad++; if (at.length < 4) at.push([r.left, r.top].map(Math.round)); return false; }); ok(n > 0, '연필'); ok(bad === 0, '칠판 밖', [bad, n, at]); return p; });
(async () => {
  const [part, parts] = (process.env.PART || '0/1').split('/').map(Number);      // run.cjs가 나눠서 동시에 돌릴 때
  for (const [i, [name, f]] of T.entries()) { if ((only && !name.includes(only)) || i % parts !== part) continue; const n = fails, t = Date.now(); let p; try { p = await f(); } catch (e) { fails++; console.log('   ✗ 오류', e.stack.split('\n').slice(0, 4).join(' | ')); }
    if (p?.S.errs.length) { fails++; console.log('   ✗ 화면 오류', p.S.errs.length, p.S.errs[0].slice(0, 500)); } const L = p?.S.log.filter(x => !/favicon/.test(x)) ?? []; if (L.length) console.log('   · 기록', [...new Set(L)].slice(0, 3).map(x => x.slice(0, 260)));
    console.log(fails === n ? '✓' : '✗', name, `${((Date.now() - t) / 1000).toFixed(0)}s`); }
  console.log(fails ? `실패 ${fails}` : '모두 통과'); process.exit(fails ? 1 : 0);
})();
