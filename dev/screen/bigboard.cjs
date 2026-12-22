// 말할 때 칠판이 커지고 한 줄 자막이 나오는 동작 시험: node bigboard.cjs ["시험 이름 일부"]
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

for (const z of SZ) test(`들어가고 나올 때 끊김 없음 ${z.W}`, async () => {
  const p = await mk({ ...z, turn: () => long(14) }); await p.ask('풀어 줘');
  await p.run(9000, () => p.d.body.classList.contains('bb-move')); ok(p.ev('BigBoard.on'), '커져야 함');
  // 말이 끝나고 나올 때: 바로 앞 모습과 첫 장면이 같아야 한다
  for (const phase of ['out', 'in', 'out2']) {
    if (phase === 'out') await p.run(20000, () => p.d.querySelectorAll('#main .item').length >= 12);
    await p.run(600);
    const it = [...p.d.querySelectorAll('#main .item')].at(-2), a = R(p, it), c0 = R(p, z.W > 900 ? '#chat' : '#log'), on0 = p.ev('BigBoard.on');
    if (on0) p.$('#capChat').click(); else p.$('#bigBtn').click();
    const b = R(p, it); ok(same(a, b, 2), `${phase} 첫 장면`, [a, b]);
    ok(p.ev('BigBoard.on') !== on0, phase + ' 바뀜'); let prev = b, jump = 0; const path = [];
    while (p.d.body.classList.contains('bb-move')) { await p.run(16); const r = R(p, it); path.push(r.map(Math.round).join()); jump = Math.max(jump, Math.abs(r[1] - prev[1]), Math.abs(r[0] - prev[0])); prev = r; }
    ok(jump < 60, `${phase} 끝에서 튐 ${jump.toFixed(0)}`, path.slice(-4)); ok(prev[1] >= 90, '방금 쓴 줄이 화면 안', prev);
    const S = p.$('#boardStage').getBoundingClientRect(); ok(prev[1] + prev[3] <= S.bottom + 4, '방금 쓴 줄이 아래로 안 잘림', [prev, S.bottom]);
  }
  await over(p); ok(await small(p), '끝나면 나와야 함'); ok(p.$('#boardFit').getAttribute('style') === '', '크기 되돌림', p.$('#boardFit').getAttribute('style')); return p;
});
test('문장 사이에 들락날락하지 않음, 자막 줄 순서', async () => {
  const p = await mk({}); await p.ask('풀어 줘'); let flips = 0, was = false; const caps = [];
  await p.run(60000, () => { const on = p.ev('BigBoard.on'); if (on !== was) { flips++; was = on; } const c = p.$('#capTxt').textContent; if (on && c && c !== caps.at(-1)) caps.push(c); return flips === 2; });
  ok(flips === 2, '두 번만 바뀜', flips); ok(caps.length >= 3, '자막 줄 수', caps); return p;
});
for (const [n, f] of [['Esc', p => p.key('Escape')], ['멈춤 단추', p => p.$('#capStop').click()]]) test(`설명 중 ${n}`, async () => {
  const p = await mk({}); await p.ask('풀어 줘'); ok(await big(p), '커짐'); await p.run(1500); f(p); ok(!p.ev('busy'), '멈춤'); ok(await small(p, 1200), '채팅 나옴'); ok(p.$('#capBar').hidden, '자막 줄 없음'); await p.run(3000); ok(!p.ev('BigBoard.on'), '다시 안 들어감'); return p;
});
test('질문하기: 설명은 계속, 이번 설명 동안은 다시 안 들어감, 크게 단추로 다시', async () => {
  const p = await mk({ turn: () => long(8) }); await p.ask('풀어 줘'); await big(p); p.$('#capChat').click(); ok(await small(p), '나옴'); ok(p.ev('busy'), '설명 계속'); ok(p.d.activeElement === p.$('#msg'), '입력창에 커서');
  await p.run(9000); ok(!p.ev('BigBoard.on'), '다음 문장에도 그대로'); ok(p.state().can, '크게 단추 보임'); p.$('#msg').blur(); p.$('#bigBtn').click(); ok(await big(p), '크게'); ok(p.$('#capTxt').textContent, '자막 바로'); ok(!p.state().can, '크게 단추 숨김'); await over(p); ok(await small(p), '끝나면 나옴'); ok(!p.state().can, '크게 단추 없음'); return p;
});
test('글을 쓰던 중이면 안 들어감, 보내면 새 설명에서 들어감', async () => {
  const p = await mk({ turn: () => long(8) }); await p.ask('풀어 줘'); await p.flushy(); p.type(p.$('#msg'), '근데'); await p.run(4000); ok(!p.ev('BigBoard.on'), '쓰는 중엔 그대로'); await p.ask('근데 왜요?'); ok(await big(p), '새 답에서 커짐', p.state()); p.type(p.$('#msg'), '아'); ok(await small(p), '커진 중에 치면 나옴'); return p;
});
test('짧은 답 연달아 (과외)', async () => {
  const p = await mk({ prefs: { teachMode: 'tutor' }, plan: '답 2,3', turn: (b, n) => [M, [300, say(n === 1 ? '이 식에서 무엇부터 할까요?' : '맞아요! 그다음은요?')], [30, tex('q' + n, 'x^2=4')], [20, { cmd: 'await' }], [10, null]] });
  for (let i = 0; i < 3; i++) { await p.ask('답 ' + i); ok(await big(p, 6000), i + ' 커짐', p.state()); await over(p); ok(await small(p), i + ' 나옴'); } return p;
});
test('AI 목소리', async () => {
  const p = await mk({ prefs: { mute: false } }); await p.ask('풀어 줘'); await p.run(900); ok(!p.ev('BigBoard.on'), '소리 나기 전엔 그대로'); ok(await big(p, 5000), '커짐'); const c = []; await p.run(60000, () => { const x = p.$('#capTxt').textContent; if (x && x !== c.at(-1)) c.push(x); return !p.ev('busy'); }); ok(c.length >= 3, '자막', c); ok(await small(p), '나옴'); return p;
});
test('기기 목소리 + 도중에 소리 끄기', async () => {
  const p = await mk({ prefs: { mute: false }, tts: 'no' }); await p.ask('풀어 줘'); ok(await big(p, 6000), '커짐'); ok(p.S.utter.length > 0, '말함'); await p.run(1500); p.$('#capMute').click(); ok(p.ev('prefs.mute'), '끔'); await p.run(800); ok(p.ev('BigBoard.on'), '계속 커져 있음'); await over(p); ok(await small(p), '나옴'); return p;
});
test('다시 재생 (마지막 답, 예전 답)', async () => {
  const p = await mk({ turn: (b, n) => (n === 1 ? base : long(3)) }); await p.ask('풀어 줘'); await over(p); await p.run(1000); await p.ask('더'); await over(p); await p.run(1000);
  const B = [...p.d.querySelectorAll('.act.replay')]; ok(B.length === 2, '단추 둘', B.length); for (const b of B.reverse()) { b.click(); ok(await big(p, 6000), '재생 때 커짐', p.state()); ok(p.$('#capTxt').textContent, '자막'); await over(p); ok(await small(p), '끝나면 나옴'); await p.run(500); } B[0].click(); await big(p, 6000); p.key('Escape'); ok(await small(p), '재생 중 멈춤'); return p;
});
test('쪽 넘기기(새 쪽)와 앞 쪽 보기', async () => {
  const p = await mk({ turn: () => [...long(4).slice(0, -2), [10, { cmd: 'clear' }], [10, say('이제 새 쪽에서 해 볼게요.')], [10, tex('n1', 'y=1')], [10, say('여기까지예요. 잘 따라왔어요.')], [10, { cmd: 'await' }], [10, null]] });
  await p.ask('풀어 줘'); await p.run(60000, () => !p.$('#pageBar').hidden); await p.run(1200); ok(p.ev('BigBoard.on'), '커져 있음'); ok(p.d.querySelectorAll('#main .item').length <= 1, '새 쪽'); p.$('#pgPrev').click(); await p.run(900); ok(!p.$('#pastBoard').hidden, '앞 쪽 보기'); ok(p.ev('BigBoard.on'), '그대로 큼'); await over(p); ok(await small(p), '나옴'); ok(!p.$('#pastBoard').hidden, '보던 쪽 그대로'); return p;
});
test('손이 칠판에 닿아 있으면 미룸', async () => {
  const p = await mk({}); await p.ask('풀어 줘'); await p.run(300); const b = p.$('#board'); p.ptr('pointerdown', b, 700, 300); await p.run(3500); ok(!p.ev('BigBoard.on'), '누르는 동안 그대로', p.state()); p.ptr('pointerup', b, 700, 320); await p.run(200); ok(!p.ev('BigBoard.on'), '떼자마자는 아님'); ok(await big(p), '떼고 나면 커짐');
  p.ptr('pointerdown', b, 700, 300); await over(p); await p.run(1500); ok(p.ev('BigBoard.on'), '긋는 동안은 안 줄어듦'); p.ptr('pointerup', b, 700, 320); ok(await small(p), '떼면 나옴'); return p;
});
test('다음 답이 늦을 때', async () => {
  const p = await mk({ turn: (b, n) => (n === 1 ? [M, [100, say('첫 말이에요. 잠깐만요.')], [10, tex('w', '1')], [90000, null]] : base) }); await p.ask('풀어 줘'); await big(p); await p.run(12000); const s = p.state(); ok(s.on, '기다릴 때도 큰 채', s); ok(p.$('#capTxt').className === 'wait', '기다림 안내', [s.cap, p.$('#capTxt').className]); await p.run(70000, () => !p.ev('BigBoard.on')); ok(!p.ev('BigBoard.on'), '오래 걸리면 채팅 나옴'); const go = p.$('.w-go'); ok(go && !go.closest('[hidden]'), '단추 보임'); return p;
});
test('다른 수업으로 바꾸기', async () => {
  const p = await mk({}); await p.ask('풀어 줘'); await big(p); await p.run(500); p.$('#newBtn')?.click() ?? p.ev('show(blank())'); await p.run(300); ok(!p.ev('BigBoard.on') && !p.d.body.classList.contains('bb-on'), '바로 보통 모습', p.state()); await p.run(3000); ok(!p.ev('BigBoard.on'), '그대로'); return p;
});
test('창 크기·방향 바뀜', async () => {
  const p = await mk({}); await p.ask('풀어 줘'); await big(p); p.w.innerWidth = 820; p.w.innerHeight = 1180; p.w.dispatchEvent(new p.w.Event('resize')); await p.run(400); let s = p.state(); ok(s.fit.startsWith('0,102,820'), '세로 태블릿으로', s); p.w.innerWidth = 1180; p.w.innerHeight = 820; p.w.dispatchEvent(new p.w.Event('resize')); await p.run(400); s = p.state(); ok(s.k > 1.2, '가로로', s); await over(p); ok(await small(p), '나옴'); return p;
});
test('움직임 줄이기', async () => { const p = await mk({ reduced: true }); await p.ask('풀어 줘'); let mv = false; await p.run(30000, () => { mv ||= p.d.body.classList.contains('bb-move'); return p.ev('BigBoard.on'); }); ok(p.ev('BigBoard.on'), '커짐'); await over(p); await small(p); ok(!mv, '미끄러짐 없음'); return p; });
test('설정에서 끔', async () => { const p = await mk({ prefs: { bigBoard: false } }); ok(!p.$('#bigOn').checked, '체크 꺼짐'); await p.ask('풀어 줘'); await p.run(5000); ok(!p.ev('BigBoard.on') && !p.state().can, '예전 그대로'); p.$('#bigOn').checked = true; p.$('#bigOn').dispatchEvent(new p.w.Event('change')); ok(await big(p), '켜면 바로'); p.$('#bigOn').checked = false; p.$('#bigOn').dispatchEvent(new p.w.Event('change')); await p.run(1500); ok(!p.ev('BigBoard.on'), '끄면 바로 나옴', p.state()); return p; });
test('움직이는 도중에 뒤집기', async () => { const p = await mk({ turn: () => long(6) }); await p.ask('풀어 줘'); await p.run(9000, () => p.d.body.classList.contains('bb-move')); await p.run(150); const it = p.$('#main .item') ?? p.$('#board'), a = R(p, it), c = R(p, '#chat'); p.$('#capChat').click(); ok(same(a, R(p, it), 2), '칠판 이어짐', [a, R(p, it)]); ok(same(c, R(p, '#chat'), 2), '채팅 이어짐', [c, R(p, '#chat')]); ok(await small(p), '나옴'); return p; });
test('배속 메뉴', async () => { const p = await mk({ turn: () => long(6) }); await p.ask('풀어 줘'); await big(p); p.$('#capSpeed').click(); ok(!p.$('#speedMenu').hidden && p.$('#capBar').contains(p.$('#speedMenu')), '자막 줄에 열림'); const o = [...p.$('#speedMenu').querySelectorAll('button')].at(-1); o?.click(); await p.run(300); ok(p.ev('Rhythm.speed()') !== 1, '빨라짐', p.ev('Rhythm.speed()')); await p.run(500); p.key('Escape'); await over(p); await small(p); ok(p.$('#f').contains(p.$('#speedMenu')), '메뉴 제자리'); p.$('#speedBtn')?.click(); ok(!p.$('#speedMenu').hidden, '채팅에서도 열림'); return p; });
test('확대된 칠판에 펜으로 그으면 그 자리에', async () => {
  const p = await mk({ turn: () => long(8) }); await p.ask('풀어 줘'); await big(p); await p.run(1000); p.ev('applyPenTool("fountain")'); const c = p.$('#boardInk'), pts = [[400, 300], [430, 320], [470, 350], [520, 380]];
  p.ptr('pointerdown', c, ...pts[0], { pointerType: 'pen' }); for (const q of pts.slice(1)) { p.ptr('pointermove', c, ...q, { pointerType: 'pen' }); await p.run(16); } p.ptr('pointerup', c, ...pts.at(-1), { pointerType: 'pen' }); await p.run(300);
  const st = p.ev('boardInkEngine.pages.get(boardInkEngine.pageKey)?.strokes'); ok(st?.length === 1, '획 하나', st?.length); if (!st?.length) return p;
  const where = () => { const r = c.getBoundingClientRect(), s = p.ev('boardInkEngine.pages.get(boardInkEngine.pageKey).strokes')[0].points; return [s[0], s.at(-1)].map(q => [r.left + q.x * r.width, r.top + q.y * r.height]); };
  const it = p.$('#main .item'), rel = () => { const r = it.getBoundingClientRect(), k = p.ev('BigBoard.scale()'); return where().map(q => [(q[0] - r.left) / k, (q[1] - r.top) / k]); };
  const w = where(); ok(near(w[0][0], 400, 3) && near(w[0][1], 300, 3) && near(w[1][0], 520, 3) && near(w[1][1], 380, 3), '그은 자리', w); const a = rel(); await over(p); await small(p); await p.run(500); const b = rel(); ok(a.every((q, i) => near(q[0], b[i][0], 1) && near(q[1], b[i][1], 1)), '글씨와 안 어긋남', [a, b]); return p;
});
test('손글씨 연필 자리', async () => {
  const p = await mk({ turn: () => long(6) }); await p.ask('풀어 줘'); await big(p); let bad = 0, n = 0; await p.run(9000, () => { const g = p.d.querySelector('#boardFit .hw-hand, #boardFit .rh-hand, #boardFit [class*=hand], #boardFit [class*=ghost], #boardFit [class*=pencil]'); if (g) n++; return false; }); console.log('   연필 보인 장면', n); return p;
});
(async () => {
  const [part, parts] = (process.env.PART || '0/1').split('/').map(Number);      // run.cjs가 나눠서 동시에 돌릴 때
  for (const [i, [name, f]] of T.entries()) { if ((only && !name.includes(only)) || i % parts !== part) continue; const n = fails, t = Date.now(); let p; try { p = await f(); } catch (e) { fails++; console.log('   ✗ 오류', e.stack.split('\n').slice(0, 4).join(' | ')); }
    if (p?.S.errs.length) { fails++; console.log('   ✗ 화면 오류', p.S.errs.length, p.S.errs[0].slice(0, 500)); } const L = p?.S.log.filter(x => !/favicon/.test(x)) ?? []; if (L.length) console.log('   · 기록', [...new Set(L)].slice(0, 3).map(x => x.slice(0, 260)));
    console.log(fails === n ? '✓' : '✗', name, `${((Date.now() - t) / 1000).toFixed(0)}s`); }
  console.log(fails ? `실패 ${fails}` : '모두 통과'); process.exit(fails ? 1 : 0);
})();
