// 고친 뒤 늘 돌리는 검사: node dev/check.mjs   (설치할 것 없음, AI를 부르지 않음, 10초쯤)
// 문법 · 화면 스크립트끼리 이름 겹침 · JSON · HTML id 겹침 · 셀프테스트 · 공개하면 안 되는 값 · 안내 문서 크기
// 화면 동작까지 보려면 dev/README.md의 '화면 흉내'를 볼 것.
import { execFile } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const text = f => readFile(join(ROOT, f), 'utf8').then(s => s.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n'));
const run = (cmd, args) => new Promise(done => execFile(cmd, args, { cwd: ROOT, maxBuffer: 1e8, encoding: 'utf8' }, (e, out, err) => done({ ok: !e, out: out + err })));
let bad = 0;
const say = (ok, name, why = '') => { if (!ok) bad++; console.log(`${ok ? '✓' : '✗'} ${name}${ok || !why ? '' : '\n    ' + String(why).trim().split('\n').slice(0, 8).join('\n    ')}`); };
const guard = async (name, f) => { try { say(...[await f()].flatMap(r => (r ? [false, name, r] : [true, name]))); } catch (e) { say(false, name, e.message); } };

const git = await run('git', ['-c', 'core.quotepath=false', 'ls-files', '-co', '--exclude-standard']);
const files = git.ok ? git.out.split('\n').map(s => s.trim()).filter(Boolean) : [];
if (!git.ok) say(false, 'git으로 파일 목록 보기', git.out);

await Promise.all([
  guard('식을 읽는 말', async () => {
    const h = await text('index.html'), f = new Function('MendKit', h.slice(h.indexOf('const VAR_KO'), h.indexOf('// ── AI 강사 목소리')) + '; return mathToKoreanSpeech;')({ text: t => t });
    return Object.entries({ '$\\frac{4}{\\sin 45^\\circ} = 2R$이에요.': '사인 45도 분의 4는 2 R이에요.', '$D > 0$이면 $\\frac{a}{2R}$이 돼요.': '디가 0보다 크면 2 R 분의 에이가 돼요.', '$2 < x \\le 5$이고 $R = 2, \\quad b = 1$.': '엑스가 2보다 크고 5보다 작거나 같고 R은 2, 비는 1.',
      '$\\sum_{k=1}^{n} a_k$': '시그마 케이는 1부터 엔까지 에이 케이', '$x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}$': '엑스는 2 에이 분의 마이너스 비 플러스 마이너스 루트 비 제곱 빼기 4 에이 씨',
      '$\\frac14$이에요.': '4 분의 1이에요.', '$\\frac{x^{2}}{3}$이 돼요.': '3 분의 엑스 제곱이 돼요.', '$\\frac{4}{3}$이 돼요.': '3 분의 4가 돼요.', '$3\\cdot10=30$이에요.': '3 곱하기 10은 30이에요.', '$4(-1)=-4$예요.': '4 곱하기 마이너스 1은 마이너스 4예요.', '${}_7\\mathrm{C}_3$이에요.': '7 씨 3이에요.', '$A^{-1}$이에요.': 'A 인버스예요.',
      '$A=\\begin{pmatrix}3&1\\\\0&2\\end{pmatrix}$로 해 볼게요.': 'A는 행렬 3 1, 0 2로 해 볼게요.', '$\\int_{-1}^{2}(x+2)\\,dx$를 구해요.': '인테그랄 마이너스 1부터 2까지 엑스 더하기 2 디 엑스를 구해요.', '$\\ce{2H2 + O2 -> 2H2O}$예요.': '2H2 더하기 O2 에서 2H2 O예요.',
      // 부등식 뒤에 붙은 말
      '$x\\neq1$인 동안': '엑스가 1이 아닌 동안', '$x-2>0$이어야 해요.': '엑스 빼기 2가 0보다 커야 해요.', '$x<0$에서는 $k\\ge1$이라서': '엑스가 0보다 작은 범위에서는 케이가 1보다 크거나 같아서', '$x\\le4$ 안에 들어요.': '엑스가 4보다 작거나 같은 범위 안에 들어요.', '$x<0$을 풀면 $x\\to0$이에요.': '엑스가 0보다 작다는 식을 풀면 엑스가 0으로 가요.', '$x>3$이라 두 개': '엑스가 3보다 커서 두 개',
      // $ 바깥 유니코드 기호 · 확장 LaTeX 명령 · 중첩 극한 · 순서 바뀐 적분 · 한글 가운뎃점 보존
      '높이차 F(b) − F(a)와 θ, ∞를 봐요.': '높이차 F(b) 빼기 F(a)와 세타, 무한대를 봐요.',
      '답은 −3이에요.': '답은 마이너스 3이에요.',
      '1:1 과외 · 주고받기와 3·4는 달라요.': '1:1 과외 · 주고받기와 3 곱하기 4는 달라요.',
      '$\\lim_{x \\to 0^{+}} f(x)$와 $\\int^{b}_{a} f(x)\\,dx$': '극한 엑스가 0 플러스로 갈 때 에프 엑스와 인테그랄 에이부터 비까지 에프 엑스 디 엑스',
      '$\\triangle ABC \\sim \\triangle DEF$이고 $a \\equiv b$예요.': '삼각형 ABC 닮음 삼각형 DEF이고 에이 합동 비예요.',
      '①번 확률은 25%이고 각은 45°예요.': '1번 확률은 25 퍼센트이고 각은 45도예요.',
      // $ 바깥 삼각·로그 함수, 평문 분수(+조사 보정), 선두 = 정리 (날짜·부수·영단어 보존)
      'sin 30°는 1/2이고, cos 60°도 1/2이에요.': '사인 30도는 2분의 1이고, 코사인 60도도 2분의 1이에요.',
      '넓이는 9/2예요. 1/2는 0.5이고 tan 45°는 1, log 10은 1이에요.': '넓이는 2분의 9예요. 2분의 1은 0.5이고 탄젠트 45도는 1, 로그 10은 1이에요.',
      '2026/03/31에 1/2부 수업과 log in을 확인해요.': '2026/03/31에 1/2부 수업과 log in을 확인해요.',
      '적분값은 $F(2)-F(0)$, $= 2^2-0^2 = 4$예요.': '적분값은 F 2 빼기 F 0, 2 제곱 빼기 0 제곱은 4예요.',
      // tan/sin/cos 평문 + 조사·역함수·쌍곡선·미분·영단어 보존
      'tan의 역함수 tan⁻¹ x와 tan 함수, sin, cos, tan의 값': '탄젠트의 역함수 탄젠트 인버스 엑스와 탄젠트 함수, 사인, 코사인, 탄젠트의 값',
      '$tan x$와 $sin x$와 sinh x, log₂ 8, dy/dx, cost': '탄젠트 엑스와 사인 엑스와 하이퍼볼릭 사인 엑스, 로그 2의 8, 디 엑스 분의 디 와이, cost',
      '3π/4, -2π/3, ∛8, ∜16, ∂f/∂x, d²y/dx², ℝ, ℚ, ℂ, ζ, Ω': '4분의 3 파이, 마이너스 3분의 2 파이, 세제곱근 8, 네제곱근 16, 라운드 엑스 분의 라운드 에프, 디 엑스 제곱 분의 디 제곱 와이, 실수, 유리수, 복소수, 제타, 오메가',
      '$0.\\dot{3}$, $\\lvert x\\rvert$, $\\cosec x$, $\\operatorname{rank}(A)$, $\\operatorname{Re}(z)$': '0.3 순환, 절댓값 엑스, 코시컨트 엑스, 랭크 A, 실수부 제트' }).filter(([t, w]) => f(t) !== w).map(([t, w]) => `${t} → ${f(t)} (바라는 것: ${w})`).join('\n');
  }),
  guard('그래프에 하는 표시 (figkit.js)', async () => {
    const K = (await import('../figkit.js')).default, F = K.newFrame({ kind: 'graph', a: [50, 26, -50, 274], range: [0, 6, 0, 5] }), j = v => JSON.stringify(v);
    globalThis.BoardKit = { parseExpr: () => x => 2 * x };
    const area = K.build(F, { fill: { f: '2x', from: 0, to: 2 } })?.find(o => o.em === 'fill');
    return [[K.line(F, '(1,2)-(1,1.3)'), [[1, 2], [1, 1.3]]], [K.line(F, '[1,0] to [0.1,0]'), [[1, 0], [0.1, 0]]], [K.point(F, '$(1/2, −3)$'), [.5, -3]], [K.line(F, '(2,3)에서'), null], [area && [area.q[0], area.q[80], area.q.at(-1)], [[26, 274], [126, 74], [26, 274]]]].filter(([a, b]) => j(a) !== j(b)).map(([a, b]) => `${j(a)} (바라는 것: ${j(b)})`).join('\n');
  }),
  guard('그래프 눈금 비율 (boardkit.js)', async () => {
    // 그래프 도구처럼 x 한 칸 = y 한 칸. 눈금을 따로 두는 것은 단위가 다르거나, 너무 치솟거나, 너무 납작할 때뿐. 0에서 시작하는 축은 음수 쪽으로 넓히지 않는다
    const w = {}; new Function('window', await text('boardkit.js'))(w);
    const at = c => { const s = w.BoardKit.normSpec(c); return [s.x0, s.x1, s.y0, s.y1, s.h, (356 / (s.x1 - s.x0)) / ((s.h - 42) / (s.y1 - s.y0))].map(v => +v.toFixed(2)).join(); };
    return [[{ fns: ['sin(x)'], x: [0, 6.28], y: [-1.5, 1.5] }, '0,6.28,-1.5,1.5,212.1,1'], [{ fns: ['sin(x)'], x: [-6.28, 6.28], y: [-1.5, 1.5] }, '-6.28,6.28,-2.82,2.82,202,1'], [{ fns: ['x^2-5x+6'], x: [0, 5], y: [-1, 6] }, '0,7,-1,6,398,1'],
      [{ fns: ['ln(x)', 'y=x'], x: [-3, 4], y: [-9, 9] }, '-8.5,9.5,-9,9,398,1'], [{ fns: ['1.2x'], x: [0, 10], y: [0, 10] }, '0,10,0,10,398,1'], [{ fns: ['x^3-3x^2+2'], x: [-2, 4] }, '-6.47,8.47,-7.47,7.47,398,1'],
      [{ fns: ['exp(x)'], x: [0, 4.6], y: [0, 100] }, '0,4.6,0,100,300,30'], [{ fns: ['exp(-x^2/2)/sqrt(2pi)'], x: [-4, 4], y: [0, 0.5] }, '-4,4,0,0.5,300,0.09'], [{ fns: ['20-2x'], x: [0, 10], y: [0, 20], xlabel: 't (s)', ylabel: 'v (m/s)' }, '0,10,0,20,300,2.76'],
      [{ fns: ['x'], x: [0, 4], y: [0, 4], equal: false }, '0,4,0,4,300,1.38'], [{ fns: ['sin(x)'], x: [0, 60], y: [-1, 1], equal: true }, '0,60,-13.48,13.48,202,1']]
      .filter(([c, want]) => at(c) !== want).map(([c, want]) => `${JSON.stringify(c.fns)} → ${at(c)} (바른 답: ${want})`).join('\n');
  }),
  guard('다른 나라 말 (lang/*.json)', async () => {
    const { inspectLang } = await import('./lang.mjs'), r = inspectLang(), miss = new Set(Object.values(r.missing).flat());
    if (miss.size) console.log(`· 번역이 없는 글이 ${miss.size}개 있어요. 다른 언어 화면에 한국어로 나와요 → node dev/lang.mjs`);
    return r.bad.join('\n');
  }),
  guard('자바스크립트 문법', async () => {
    const js = files.filter(f => /\.(mjs|cjs|js)$/.test(f)), r = await Promise.all(js.map(async f => [f, await run(process.execPath, ['--check', f])]));
    return r.filter(([, x]) => !x.ok).map(([f, x]) => `${f}: ${x.out.split('\n').find(l => /Error/.test(l)) ?? x.out}`).join('\n');
  }),
  guard('화면 스크립트(index.html) 문법과 이름 겹침', async () => {
    // 브라우저가 읽는 차례 그대로 이어 붙여 본다. 두 파일이 같은 이름을 let·const로 만들면 여기서 걸린다
    const html = await text('index.html'), all = [];
    for (const [, attr, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
      const src = /src="([^"]+)"/.exec(attr)?.[1];
      if (!src) all.push(['index.html 안', body]); else if (/^\/[\w.]+$/.test(src) && src !== '/config.js') all.push([src, await text(src.slice(1))]);
    }
    for (const [name, code] of all) new vm.Script(code, { filename: name });
    new vm.Script(all.map(x => x[1]).join('\n;\n'), { filename: '모두 이어 붙인 것' });
    const admin = await text('admin.html');
    for (const [, , body] of admin.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) new vm.Script(body, { filename: 'admin.html 안' });
  }),
  guard('HTML id 겹침 없음', async () => {
    const seen = new Set(), twice = new Set();
    for (const [, id] of (await text('index.html')).replace(/<script\b[\s\S]*?<\/script>/g, '').matchAll(/\sid="([^"]+)"/g)) seen.has(id) ? twice.add(id) : seen.add(id);
    return [...twice].join(', ');
  }),
  guard('JSON과 판서 재생 파일', async () => {
    const out = [];
    for (const f of files.filter(f => /\.(json|webmanifest|ndjson)$/.test(f))) {
      const s = await text(f);
      try { f.endsWith('.ndjson') ? s.split('\n').filter(l => l.trim()).forEach(l => JSON.parse(l)) : JSON.parse(s); } catch (e) { out.push(`${f}: ${e.message}`); }
    }
    return out.join('\n');
  }),
  guard('서버 셀프테스트', async () => { const r = await run(process.execPath, ['server.mjs', '--selftest']); return r.ok && /selftest ok/.test(r.out) ? '' : r.out.split('\n').slice(-6).join('\n'); }),
  guard('공개 저장소에 올리면 안 되는 것 없음', async () => {
    const out = files.filter(f => /(^|\/)(access-code\.txt|server\.log|last-[\w-]+\.txt|\.env[^/]*|data\/.*)$/.test(f)).map(f => `${f}: 이 컴퓨터에만 있어야 하는 파일`);
    const KEYS = /tutorai_[0-9a-f]{20,}|AIza[\w-]{30,}|AQ\.[\w-]{30,}|sb_secret_[\w-]{10,}|sk-[\w-]{20,}|gh[pousr]_\w{30,}|github_pat_\w{20,}|rnd_\w{20,}|-----BEGIN [A-Z ]*PRIVATE KEY|eyJ[\w-]{20,}\.eyJ[\w-]{20,}\./;
    for (const f of files.filter(f => /\.(mjs|cjs|js|html|md|json|ndjson|py|ps1|txt|yml|yaml|webmanifest)$|Dockerfile$/.test(f) && f !== 'dev/check.mjs')) if (KEYS.test(await text(f).catch(() => ''))) out.push(`${f}: 키처럼 보이는 값이 있음`);
    return out.join('\n');
  }),
  guard('안내 문서 크기', async () => {
    const n = Buffer.byteLength(await text('AGENTS.md')), m = Buffer.byteLength(await text('작업기록.md'));
    if (m > 80_000) console.log(`· 작업기록.md가 ${Math.round(m / 1000)}KB예요. 오래된 기록을 작업기록-보관/으로 옮길 때예요.`);
    return n > 22_000 ? `AGENTS.md가 ${n}바이트. 안티그래비티는 24,000바이트에서 잘라 읽으니 22,000 아래로 줄일 것` : '';
  }),
]);
console.log(bad ? `\n고칠 것 ${bad}가지` : '\n검사 모두 통과');
process.exit(bad ? 1 : 0);
