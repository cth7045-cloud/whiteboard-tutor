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
  guard('목소리가 막힐 때 (미리 받기, 다시 받기, 기기 목소리로 넘어가기)', async () => {
    const h = await text('index.html'), src = h.slice(h.indexOf('// ── AI 강사 목소리'), h.indexOf('function splitSpeechChunks')).replace('12_000', '300').replace('45_000', '200').replace(/(\+ |\(|, )1?500\b/g, (_, a) => a + 20);
    const zz = ms => new Promise(r => setTimeout(r, ms)), asked = {}, cache = new Map(), out = []; let live = 0, peak = 0, k = 0, answer;
    const fetch = async (_, { body, signal }) => { const t = JSON.parse(body).text; asked[t] = (asked[t] ?? 0) + 1; peak = Math.max(peak, ++live); await zz(10); live--; if (signal?.aborted) throw Object.assign(new Error(), { name: 'AbortError' }); const s = answer(asked[t]); return { ok: s === 200, status: s, json: async () => ({}), blob: async () => ({}) }; };
    const V = new Function('window', 'prefs', 'mathToKoreanSpeech', 'ttsInflight', 'ttsBlobCache', 'soundRests', 'LangKit', 'fetch', 'URL', 'sleep', 'waitCancelable', 'gen', 'OfflineAudioContext', src + '; return { VoiceKit, aiVoiceOn, aiVoice, prefetchTts };')(
      { TUTOR_TTS: true }, { voice: 'qwen:a', voiceStyle: 'calm' }, t => t, new Map(), cache, new Map(), { now: 'ko' }, fetch, { createObjectURL: () => `u${++k}`, revokeObjectURL() {} }, zz, zz, 1, class { constructor() { throw new Error(); } });
    answer = n => (n > 2 ? 200 : 503);
    V.prefetchTts([...'가나다라마바사']); await zz(400);
    if (cache.size !== 5 || peak > 3) out.push(`앞의 다섯 마디를 셋씩 받아야 함: ${cache.size}개, 한꺼번에 ${peak}`);
    answer = () => 200; V.prefetchTts(['끊은 말']); V.VoiceKit.cancelPrefetch();
    if (!await V.aiVoice('끊은 말', 1)) out.push('끊었던 말을 다시 부르면 새로 받아야 함');
    answer = () => 503;
    if (await V.aiVoice('막힌 말', 1).catch(() => '') || V.aiVoiceOn('가')) out.push('기다려도 안 오면 한동안 기기 목소리여야 함');
    await zz(220); if (V.aiVoiceOn('안 받은 말') || !V.aiVoiceOn('가')) out.push('한동안이 지나면 받아 둔 말부터 돌아와야 함');
    answer = () => 403; await V.aiVoice('안 되는 말', 1).catch(() => {});
    if (asked['안 되는 말'] !== 1) out.push('소용없는 실패는 다시 묻지 않아야 함');
    return out.join('\n');
  }),
  guard('식을 읽는 말', async () => {
    const h = await text('index.html'), f = new Function('MendKit', h.slice(h.indexOf('const VAR_KO'), h.indexOf('// ── AI 강사 목소리')) + '; return mathToKoreanSpeech;')({ text: t => t });
    return Object.entries({ '$\\frac{4}{\\sin 45^\\circ} = 2R$이에요.': '사인 45도 분의 4는 2 R이에요.', '$D > 0$이면 $\\frac{a}{2R}$이 돼요.': '디가 0보다 크면 2 R 분의 에이가 돼요.', '$2 < x \\le 5$이고 $R = 2, \\quad b = 1$.': '엑스가 2보다 크고 5보다 작거나 같고 R은 2, 비는 1.',
      '$\\sum_{k=1}^{n} a_k$': '시그마 케이는 1부터 엔까지 에이 케이', '$x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}$': '엑스는 2 에이 분의 마이너스 비 플러스 마이너스 루트 안에 비 제곱 빼기 4 에이 씨',
      '$\\frac14$이에요.': '4 분의 1이에요.', '$\\frac{x^{2}}{3}$이 돼요.': '3 분의 엑스 제곱이 돼요.', '$\\frac{4}{3}$이 돼요.': '3 분의 4가 돼요.', '$3\\cdot10=30$이에요.': '3 곱하기 10은 30이에요.', '$4(-1)=-4$예요.': '4 곱하기 마이너스 1은 마이너스 4예요.', '${}_7\\mathrm{C}_3$이에요.': '7 씨 3이에요.', '$A^{-1}$이에요.': 'A 인버스예요.',
      '$A=\\begin{pmatrix}3&1\\\\0&2\\end{pmatrix}$로 해 볼게요.': 'A는 행렬 3 1, 0 2로 해 볼게요.', '$\\int_{-1}^{2}(x+2)\\,dx$를 구해요.': '인테그랄 마이너스 1부터 2까지 엑스 더하기 2 디 엑스를 구해요.', '$\\ce{2H2 + O2 -> 2H2O}$예요.': '2H2 더하기 O2 에서 2H2 O예요.',
      // 괄호가 있는 식은 어디까지가 괄호 안인지 들려야 한다. 식 전체를 감싼 괄호와 f(x)는 그냥 읽는다
      '$(x+1)$을 곱해요.': '엑스 더하기 1을 곱해요.', '$2(x+1)-3(x-2)=8$이에요.': '2 괄호 엑스 더하기 1, 빼기 3 괄호 엑스 빼기 2는 8이에요.', '$f(x)=(x-1)^2(x+2)$예요.': '에프 엑스는 괄호 엑스 빼기 1의 제곱 곱하기 괄호 엑스 더하기 2예요.',
      '$\\{2-(x-1)\\}\\times 3$이에요.': '중괄호 2 빼기 괄호 엑스 빼기 1, 곱하기 3이에요.', '$V(X)=E(X^2)-\\{E(X)\\}^2$이에요.': 'V X는 E X 제곱 빼기 E X의 제곱이에요.', '$S_n=\\frac{n\\{2a+(n-1)d\\}}{2}$예요.': 'S 엔은 2 분의 엔 중괄호 2 에이 더하기 괄호 엔 빼기 1 곱하기 디예요.',
      '$\\lim_{h \\to 0} \\frac{f(a+h)-f(a)}{h}$예요.': '극한 에이치가 0으로 갈 때 에이치 분의 에프 괄호 에이 더하기 에이치, 빼기 에프 에이예요.', '$\\frac{\\sqrt{x+1}-1}{x}$이에요.': '엑스 분의 루트 안에 엑스 더하기 1, 빼기 1이에요.', '$|x+1|=2$예요.': '절댓값 안에 엑스 더하기 1은 2예요.',
      '$\\int (x-1)(x+2)\\,dx$예요.': '인테그랄 괄호 엑스 빼기 1 곱하기 괄호 엑스 더하기 2 디 엑스예요.', '$\\int_0^\\pi \\sin x\\,dx=2$예요.': '인테그랄 0부터 파이까지 사인 엑스 디 엑스는 2예요.', '$(1+2$예요.': '1 더하기 2예요.',
      '앞은 $+$, 뒤는 $-$로 바뀌고 골짜기 -1보다 높아요.': '앞은 플러스, 뒤는 마이너스로 바뀌고 골짜기 마이너스 1보다 높아요.', '$\\text{극댓값 } 3 \\ (x=-1),\\quad \\text{극솟값 } -1 \\ (x=1)$.': '극댓값 3, 엑스는 마이너스 1, 극솟값 마이너스 1, 엑스는 1.', '$\\text{이익} = \\text{매출} - 100$': '이익은 매출 빼기 100',
      "$f'(0)=3(0)^2-3=-3 \\neq 0$이에요.": '에프 프라임 0은 3 곱하기 0의 제곱 빼기 3은 마이너스 3, 0이 아니에요.', "그래서 f'(2)=9>0, 증가 중": '그래서 에프 프라임 2는 9, 0보다 크다, 증가 중',
      // 식 뒤에 은/는이 오면 '='까지 '는'으로 읽지 않는다
      '$y=2x+1$은 직선이에요.': '와이 이퀄 2 엑스 더하기 1은 직선이에요.', '$y=2x+1$이 직선이에요.': '와이는 2 엑스 더하기 1이 직선이에요.', '$F=ma$는 운동 방정식이에요.': 'F 이퀄 엠 에이는 운동 방정식이에요.',
      // 괄호 속 부등식, $ 없이 적은 미분, 넓이와 부피의 단위
      '$P(X\\ge 2)=0.3$이에요.': 'P X가 2 이상은 0.3이에요.', '$P(1\\le X<3)$을 구해요.': 'P X가 1 이상 3 미만을 구해요.', "그래서 f'(x)=0이에요.": '그래서 에프 프라임 엑스는 0이에요.', '부피는 12π cm³예요.': '부피는 12파이 세제곱센티미터예요.', '넓이는 $6\\text{ cm}^2$를 넘어요.': '넓이는 6 제곱센티미터를 넘어요.',
      // 부등식 뒤에 붙은 말
      '청소년 상담전화 1388에 전화해요.': '청소년 상담전화 일삼팔팔에 전화해요.', '$x\\neq1$인 동안': '엑스가 1이 아닌 동안', '$x-2>0$이어야 해요.': '엑스 빼기 2가 0보다 커야 해요.', '$x<0$에서는 $k\\ge1$이라서': '엑스가 0보다 작은 범위에서는 케이가 1보다 크거나 같아서', '$x\\le4$ 안에 들어요.': '엑스가 4보다 작거나 같은 범위 안에 들어요.', '$x<0$을 풀면 $x\\to0$이에요.': '엑스가 0보다 작다는 식을 풀면 엑스가 0으로 가요.', '$x>3$이라 두 개': '엑스가 3보다 커서 두 개',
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
  guard('두 단계 수업의 글 나누기 (twostep.mjs)', async () => {
    const T = await import('../twostep.mjs'), j = v => JSON.stringify(v), body = '\n\n[차례: ① 가 → ② 나]\n\n첫 토막은 여기까지예요. 두 직선이 만나는 점이 바로 해예요.\n[그림: 두 직선]\n---\n둘째 토막이에요. 숫자만 모아서 표로 적으면 행렬이 돼요.\n---\n[정리: 한 줄]', t = '**첫말**이에요.' + body, o = T.opening(t, true);
    const bad = [];
    if (T.opening('첫말이') !== null || T.opening('첫말이에요.\n\n본')?.say !== '첫말이에요.' || o.say !== '첫말이에요.') bad.push('첫말');
    if (T.opening('$$x$$\n\n본문', true).say !== '') bad.push('식이 든 첫 문단');
    const c = T.chunks(o.rest, true); if (c.length !== 2 || !c[0].startsWith('[차례') || !c[1].endsWith('[정리: 한 줄]')) bad.push('토막 ' + j(c));
    if (T.chunks('\n아직 쓰는 중', false).length || T.chunks(o.rest.split('---')[0] + '---\n둘', false).length !== 1) bad.push('쓰는 중인 토막');
    if (T.pictures(t) !== 1 || /await"\}를 보낸다/.test(T.pourFirst('글', false)) || !/await"\}를 보낸다/.test(T.pourNext('글', true))) bad.push('안내글');
    const hi = '고등수학은 다 아니까 바로 행렬로 들어갈게요. 기하는 필요할 때 채워요.';
    if (!T.again(hi, hi) || !T.again(hi, '기하는 필요할 때 채워요') || T.again(hi, '연립방정식을 하나 볼게요.') || T.again('', '연립방정식을 하나 볼게요.') || T.again(hi, '자,')) bad.push('되풀이한 첫말');
    return bad.join(' / ');
  }),
  guard('그래프에 하는 표시 (figkit.js)', async () => {
    const K = (await import('../figkit.js')).default, F = K.newFrame({ kind: 'graph', a: [50, 26, -50, 274], range: [0, 6, 0, 5] }), j = v => JSON.stringify(v);
    globalThis.BoardKit = { parseExpr: () => x => 2 * x };
    const area = K.build(F, { fill: { f: '2x', from: 0, to: 2 } })?.find(o => o.em === 'fill');
    return [[K.line(F, '(1,2)-(1,1.3)'), [[1, 2], [1, 1.3]]], [K.line(F, '[1,0] to [0.1,0]'), [[1, 0], [0.1, 0]]], [K.point(F, '$(1/2, −3)$'), [.5, -3]], [K.line(F, '(2,3)에서'), null], [area && [area.q[0], area.q[80], area.q.at(-1)], [[26, 274], [126, 74], [26, 274]]]].filter(([a, b]) => j(a) !== j(b)).map(([a, b]) => `${j(a)} (바라는 것: ${j(b)})`).join('\n');
  }),
  guard('축 아래 이름 (boardkit.js)', async () => {
    // 점 이름표 "(a, f(a))"에서 축 아래·옆에 쓸 이름을 알아내고, 글자 이름일 때만 눈금 숫자를 지운다
    const w = {}; new Function('window', await text('boardkit.js'))(w); const { coordNames: n, letterName: l } = w.BoardKit;
    const bad = [['극대 (a, f(a))', 'a|f(a)'], ['$(a+h, f(a+h))$', 'a+h|f(a+h)'], ['극소 (2, −2)', '2|−2'], ['기울기 2', ''], ['P(X≤1)', ''], ['f(a)', '']].filter(([s, v]) => n(s).join('|') !== v).map(([s]) => `${s} → ${n(s).join('|')}`);
    for (const t of ['a', 'a+h', 'x₁', 't₂', 'f(a)', '2a', 'm−σ', 'α']) if (!l(t)) bad.push(`${t}는 글자 이름`);
    for (const t of ['1', '1+h', 'x=2', 'π/2', '3π/2', 'e', '−2']) if (l(t)) bad.push(`${t}는 숫자 이름`);
    return bad.join(' / ');
  }),
  guard('선생님 판서 7가지 (boardkit·figkit·probkit·spotkit)', async () => {
    const w = {}; new Function('window', await text('boardkit.js'))(w); const { crossings: X, parseExpr } = w.BoardKit, K = (await import('../figkit.js')).default, P = (await import('../probkit.js')).default, { frame } = await import('../spotkit.mjs'), bad = [];
    // 옮기는 선: 만나는 점을 센다. 접할 때는 한 점, 소수로 반올림한 극값도 접한 것으로, 점근선은 만난 것이 아니다
    for (const [f, k, n] of [['x^3-3x', 3, 1], ['x^3-3x', 2, 2], ['x^3-3x', .8, 3], ['x^3-3x', -2, 2], ['x^3-x', .385, 2], ['(x-1)^2', 0, 1], ['x^2', 1, 2], ['x^2', -1, 0], ['abs(x)', 0, 1], ['1/x', 0, 0], ['1/x', 2, 1], ['x^3', 0, 1], ['sin(x)', 1, 2]]) { const g = parseExpr(f), got = X(x => g(x) - k, f === 'sin(x)' ? -5 : -3.1, f === 'sin(x)' ? 5 : 3.1, .03).length; if (got !== n) bad.push(`${f}=${k} → ${got}개 (바른 답 ${n})`); }
    // 증가·감소 화살표: 꺾이는 데서 나눈다
    const F = K.newFrame({ kind: 'graph', a: [50, 200, -30, 150], range: [-3, 3, -4, 4] }); F.curves = [{ f: x => x ** 3 - 3 * x, a: -Infinity, b: Infinity }];
    const t = (m, l = F) => K.norm(l, m).map(q => (q.up ? '/' : '\\') + Math.round((q.trend[0][0] - 200) / 50 * 10) / 10 + '~' + Math.round((q.trend.at(-1)[0] - 200) / 50 * 10) / 10).join(' ');
    for (const [m, v] of [[{ trend: true }, '/-2.2~-1 \\-1~1 /1~2.2'], [{ trend: { from: -1, to: 1 } }, '\\-1~1'], [{ trend: [2, 1] }, '']]) if (t(m) !== v) bad.push(`증가·감소 ${JSON.stringify(m)} → ${t(m)}`);
    if (K.build(F, K.norm(F, { body: [1, 2], label: '1초', v: [3, 4] })[0])?.filter(o => o.k === 's').length !== 1) bad.push('속도 자를 정하기 전에는 물체만');
    const q = m => { const r = P.norm(m); return r && [r.k, r.p, r.f, r.t].filter(Boolean).join('|'); };
    for (const [m, v] of [[{ under: '(단, $k<10$)' }, 'wavy|(단, $k<10$)'], [{ under: '단면의 넓이' }, 'under|단면의 넓이'], [{ used: '서로 다른' }, 'used|서로 다른'], [{ link: 'e2', label: '①을 써서' }, 'link|e2|①을 써서']]) if (q(m) !== v) bad.push(`${JSON.stringify(m)} → ${q(m)}`);
    const go = (html, next) => { const f = frame(), out = []; for (const c of [{ cmd: 'problem', id: 'q1', html }, next]) out.push(...[f.push(c)].flat()); return JSON.stringify(out).split('"wavy"').length - 1; }, sp = { cmd: 'speak', text: '문제를 볼게요.' };
    if (go('정수 $k$의 개수를 구하시오. (단, $k<10$)', sp) !== 1 || go('$a$의 값을 구하시오. (단, $a$는 상수이다.)', sp) !== 0 || go('$k$의 값을 구하시오. (단, $k<10$)', { cmd: 'mark', id: 'q1', do: [{ wavy: '(단, $k<10$)' }] }) !== 1) bad.push('(단, …)에 물결선 한 번');
    return bad.join(' / ');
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
  guard('한 기기를 여럿이 쓸 때 (기억장·별명·학년·소개)', async () => {
    // 가짜 기기에서 로그인·로그아웃을 되풀이해, 앞사람 것이 다음 사람에게 보이거나 섞이지 않고 자기 것은 돌아오는지 본다
    const h = await text('index.html'), cut = (from, to) => h.slice(h.indexOf(from), h.indexOf(to));
    const code = cut('const MEM_KEY =', 'function memoryPayload() {') + cut('const memSet =', 'function renderMemory() {') + cut('function defaultNickOf(', 'function syncProfileToCloud(');
    const open = (kept, cloud, { net = true, yes = false } = {}) => {           // 화면을 한 번 여는 것. kept: 이 기기에 남은 것, cloud: 계정마다 저장된 것
      const localStorage = new Proxy(kept, { get: (o, k) => ({ getItem: k => o[k] ?? null, setItem: (k, v) => { o[k] = String(v); }, removeItem: k => { delete o[k]; } })[k] ?? o[k], set: (o, k, v) => { o[k] = String(v); return true; } });
      const at = {}, asked = [], env = { localStorage, quitting: false, TRIAL: '', console: { warn() {} }, setTimeout: () => 0, clearTimeout() {}, $: s => (at[s] ??= {}), renderAcctCard() {}, renderMemory() {},
        prefs: { nickname: '', grade: '', profile: '', ...JSON.parse(kept.prefs ?? '{}') }, confirm: t => { asked.push(t); return yes; } };
      env.setPref = (k, v) => { env.prefs[k] = v; localStorage.setItem('prefs', JSON.stringify(env.prefs)); };
      env.sb = { auth: { updateUser: async ({ data }) => { if (!net) return { error: new Error('끊김') }; Object.assign(cloud[env.api.who()], structuredClone(data)); return {}; } } };
      env.api = new Function(...Object.keys(env), `let me = null; ${code}
        return { who: () => me.id, user: u => { me = u; }, enterOwn, leaveOwn, askGuestMemory, pushOwn, saveMemory, sendOwn, add: t => { mem.items.unshift({ id: t, kind: 'weak', text: t, at: 1 }); saveMemory(true); }, drop: t => { mem.items = mem.items.filter(x => x.text !== t); saveMemory(true); }, mem: () => mem.items.map(x => x.text).join() };`)(...Object.values(env));
      const user = id => ({ id, email: id + '@x', user_metadata: structuredClone(cloud[id]) }), a = env.api;
      return { ...a, prefs: env.prefs, asked, start: (id, legacy) => { a.user(user(id)); a.enterOwn(user(id), legacy); a.askGuestMemory(user(id)); }, out: async id => { await a.pushOwn(); a.user(null); a.leaveOwn(id); }, now: () => [a.mem(), env.prefs.nickname, env.prefs.grade, env.prefs.profile].join('|') };
    };
    const out = [], is = (name, got, want) => { if (got !== want) out.push(`${name}: ${got} (바른 답: ${want})`); };
    // 나누기 전부터 로그인돼 있던 기기: 기기에만 있던 것도 하나도 안 잃고 계정으로
    const old = { items: [{ id: '1', kind: 'weak', text: '부호 실수' }], recent: [], updated: 5 }, kept = { tutor_memory_v1: JSON.stringify(old), prefs: JSON.stringify({ nickname: '가', grade: '고1', profile: '천천히' }) }, cloud = { A: { tutor_memory: { items: [{ id: '2', kind: 'style', text: '그림 위주' }], updated: 3 } }, B: {} };
    let p = open(kept, cloud); p.start('A', true);
    is('예전 기기', p.now(), '부호 실수,그림 위주|가|고1|천천히'); is('예전 기기에서 묻지 않음', p.asked.length, 0);
    await p.out('A');
    is('로그아웃 뒤', p.now(), '|||'); is('기기에 남은 A 것', Object.keys(kept).filter(k => /memory|own|who|guest/.test(k)).join(), ''); is('A 계정', `${cloud.A.tutor_memory.items.length} ${cloud.A.tutor_nickname} ${cloud.A.tutor_grade} ${cloud.A.tutor_profile}`, '2 가 고1 천천히');
    p.start('B'); is('B가 로그인', p.now(), '|B||'); p.add('분수'); await p.out('B'); is('B 계정', cloud.B.tutor_memory.items.map(x => x.text).join(), '분수');
    p.start('A'); is('A가 다시 로그인', p.now(), '부호 실수,그림 위주|가|고1|천천히');
    p.drop('부호 실수'); await p.pushOwn(); p = open(kept, cloud); p.start('A'); is('지운 것은 다시 안 생김', p.mem(), '그림 위주');
    // 인터넷이 끊긴 채 로그아웃: 다음 사람에게는 안 보이고, 다시 로그인하면 올라감
    await new Promise(r => setTimeout(r, 5)); const off = open(kept, cloud, { net: false }); off.start('A'); off.add('벡터'); await off.out('A'); off.start('B'); is('끊긴 뒤 B', off.mem(), '분수'); await off.out('B');
    p = open(kept, cloud); p.start('A'); is('끊긴 뒤 A', p.mem(), '벡터,그림 위주'); await p.pushOwn(); is('끊긴 것도 올라감', cloud.A.tutor_memory.items.length, 2);
    // 다른 곳에서 로그아웃된 채 열린 기기
    p = open(kept, cloud); p.leaveOwn('A'); is('로그인이 끝난 기기', p.now(), '|||');
    // 로그인 전에 쌓인 것은 물어보고, 아니라고 하면 섞지 않음
    const lab = { tutor_memory_v1: JSON.stringify(old), prefs: JSON.stringify({ nickname: '손님' }) };
    p = open(lab, { C: {} }); p.start('C'); is('남의 것일 수 있을 때', p.asked.length + p.now(), '1|C||'); await p.out('C'); is('쓰던 것이 돌아옴', p.now(), '부호 실수|손님||');
    p = open(lab, { D: {} }, { yes: true }); p.start('D'); is('내 것이라고 하면', p.mem(), '부호 실수');
    return out.join('\n');
  }),
  guard('같은 수업을 두 곳에서 열어도 아무것도 안 사라짐 (savekit.js)', async () => {
    // 가짜 저장소 하나와 창 여럿. 창마다 질문을 더하고, 펜으로 쓰고 지우고, 이름을 바꾸며 뒤죽박죽 저장한다. 끝에 모든 질문과 안 지운 획이 어딘가에 남아 있어야 한다
    const K = (await import('../savekit.js')).default, out = [], is = (name, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) out.push(`${name}: ${JSON.stringify(got)} (바른 답: ${JSON.stringify(want)})`); };
    const copy = v => JSON.parse(JSON.stringify(v)), wait = () => new Promise(r => setImmediate(r)), GO = '(이어서)';
    const say = (role, text) => ({ role, parts: [{ text }] }), pen = (n, W = 800, H = 600) => ({ tool: 'pen', color: '#000', baseWidth: 2, points: Array.from({ length: 5 }, (_, i) => ({ x: (20 + n * 7 + i * 9) / W, y: (30 + n * 11 + i * i * 3) / H, p: .5 })), snapped: null });
    const base = (o = {}) => ({ id: '1', title: '수업', history: [say('user', '가'), say('model', '나')], marks: {}, board: { main: '<p>나</p>', side: '' }, inkStrokes: [pen(0)], inkSize: [800, 600], updated: 1, ...o });
    const world = (first, slow = () => 0) => {
      const rows = new Map(first ? [[first.id, copy(first)]] : []); let ids = 100;
      const st = { rows, get: async id => { for (let i = slow(); i > 0; i--) await wait(); return rows.has(id) ? copy(rows.get(id)) : undefined; },
        put: async (l, rev) => { l = copy(l); for (let i = slow(); i > 0; i--) await wait(); const had = rows.get(l.id); if (rev === undefined ? had : !had || (had.rev ?? null) !== rev) return false; rows.set(l.id, l); return true; } };
      const open = async (id = '1') => {            // 창 하나
        const s = K.saver({ split: l => { l.id = String(++ids); delete l.rev; }, behind: () => {} }), l = s.know(await st.get(id)), w = { l, s, save: () => s.save(l, st) };
        w.pull = async () => { await s.quiet(l); const k = s.at(l), rev = k.rev, t = await st.get(l.id); if (!t || s.busy(l) || k.rev !== rev || !s.stale(l, t.rev)) return; const m = K.merge(k.was, l, t); if (!m) return w.save(); for (const x of Object.keys(l)) delete l[x]; Object.assign(l, copy(m.lesson)); s.met(l, t); if (m.write) await w.save(); };
        return w;
      };
      const all = () => [...rows.values()];
      return { st, rows, open, all, asks: () => all().flatMap(l => l.history.map(m => m.parts[0].text)), inks: () => new Set(all().flatMap(l => [l.inkStrokes, ...(l.pages ?? []).map(p => p.ink)]).flat().filter(Boolean).map(K.strokeSig)) };
    };
    // 옛 창이 새 내용을 덮지 않는다: 펜 글씨만 더했으면 합치고, 화면에는 새 내용을 불러온다
    let w = world(base()), a = await w.open(), b = await w.open();
    a.l.history.push(say('user', '다'), say('model', '라')); a.l.board.main = '<p>나</p><p>라</p>'; await a.save();
    b.l.inkStrokes.push(pen(3)); b.l.title = '새 이름'; b.l.named = true; await b.save();
    is('합친 수업', [w.rows.size, w.rows.get('1').history.length, w.rows.get('1').inkStrokes.length, w.rows.get('1').title, w.rows.get('1').board.main], [1, 4, 2, '새 이름', '<p>나</p><p>라</p>']);
    is('옛 화면', [b.l.history.length, b.s.at(b.l).behind], [2, true]); await b.pull(); is('불러온 뒤', [b.l.history.length, b.l.inkStrokes.length, b.s.at(b.l).behind], [4, 2, false]);
    a.l.inkStrokes = []; await a.save(); is('지운 획은 돌아오지 않고, 남이 쓴 획은 남음', [...w.inks()], [K.strokeSig(pen(3))]);
    // 두 곳에서 서로 다른 질문을 더하면 둘 다 남는다
    w = world(base()); a = await w.open(); b = await w.open();
    a.l.history.push(say('user', '에이')); b.l.history.push(say('user', '비')); await Promise.all([a.save(), b.save()]);
    b.l.history.push(say('model', '비답')); a.l.history.push(say('model', '에이답')); await Promise.all([a.save(), b.save()]);
    is('두 질문', [w.rows.size, ['에이', '에이답', '비', '비답'].every(t => w.asks().includes(t))], [2, true]);
    // 한쪽이 멈춘 답은 끝까지 받은 답의 앞부분: 나누지 않고 긴 쪽으로
    w = world(base({ history: [say('user', '가')] })); a = await w.open(); b = await w.open(); a.l.history.push(say('model', '하나\n둘\n셋')); await a.save(); b.l.history.push(say('model', '하나\n둘')); await b.save(); is('받다 만 답', [w.rows.size, w.rows.get('1').history[1].parts[0].text], [1, '하나\n둘\n셋']);
    // 다른 곳에서 지운 수업: 새로 한 것이 없으면 되살리지 않고, 있으면 남긴다. 창 크기가 달라도 같은 획은 같은 획
    w = world(base()); a = await w.open(); w.rows.clear(); await a.save(); is('지운 수업', w.rows.size, 0); a.l.history.push(say('user', '마')); await a.save(); is('지운 뒤 새로 물음', w.rows.size, 1);
    const big = pen(5), small = pen(5); for (const p of small.points) { p.x *= 800 / 390; p.y *= 600 / 1234; } is('크기가 다른 획', K.strokeSig(big), K.strokeSig(small));
    const mix = K.merge(K.view(base()), { ...base(), inkStrokes: [pen(0, 400, 600), pen(2, 400, 600)], inkSize: [400, 600] }, { ...base(), inkStrokes: [pen(0), pen(1)], rev: 'x' }).lesson; is('다른 폭에서 쓴 획의 자리', mix.inkStrokes.map(s => Math.round(s.points[0].x * mix.inkSize[0])), [20, 27, 34]);
    const dot = pen(6); is('지문이 같은 점 둘', K.merge(K.view(base({ inkStrokes: [dot] })), base({ inkStrokes: [dot, dot] }), base({ inkStrokes: [dot], rev: 'x' })).lesson.inkStrokes.length, 2);
    // 옛 방식으로 저장된 수업(표시 없음)은 그대로 두었다가, 저장할 때 표시가 붙는다
    w = world(base()); a = await w.open(); is('여는 것만으로는 안 바뀜', w.rows.get('1').rev, undefined); a.l.inkStrokes.push(pen(9)); await a.save(); is('저장하면 표시가 붙음', !!w.rows.get('1').rev, true);
    // 뒤죽박죽
    let seed = 7; const rnd = n => (seed = (seed * 48271) % 2147483647) % n;
    for (let round = 0; round < 60; round++) {
      w = world(base({ pages: [{ pid: 1, main: '', side: '', ink: [pen(40)], inkSize: [800, 600] }], pid: 2 }), () => rnd(4)); const wins = [await w.open(), await w.open(), await w.open()], put = new Set(), cut = new Set(), jobs = []; let n = 50;
      for (let k = 0; k < 40; k++) {
        const x = wins[rnd(3)], what = rnd(9);
        if (what < 2) { const q = `${round}-${k}`; x.l.history.push(say('user', q), say('model', '답 ' + q)); put.add(q).add('답 ' + q); }
        else if (what < 5) { const s = pen(++n); (what === 4 && x.l.pages?.[0] ? x.l.pages[0].ink : x.l.inkStrokes).push(s); put.add(K.strokeSig(s)); }
        else if (what === 5 && x.l.inkStrokes.length > 1) cut.add(K.strokeSig(x.l.inkStrokes.splice(rnd(x.l.inkStrokes.length), 1)[0]));
        else if (what === 6) jobs.push(x.pull());
        jobs.push(x.save()); if (rnd(2)) await wait();
      }
      await Promise.all(jobs); for (const x of wins) await x.save();
      const have = new Set([...w.asks(), ...w.inks()]), lost = [...put].filter(v => !have.has(v) && !cut.has(v)); if (lost.length) { out.push(`${round}번째: ${lost.length}개가 사라짐 ${lost.slice(0, 3).join(' / ')}`); break; }
    }
    // 받은 답 이어 붙이기
    const c = t => ({ cmd: 'speak', text: t }), ask = [say('user', '질문')], got = (parts, o = {}) => ({ i: 1, q: K.tag(ask[0]), p: 1, lec: true, parts, ...o }), full = { t: { cmd: 'write', id: 'q0' }, c: [c('하나'), c('둘')], at: 1, end: true, m: 'x' };
    const r = K.best(ask, [null, got([full]), got([{ ...full, c: [c('하나')], end: false }])], GO); is('이어 붙임', [r.add.length, r.add[0].parts[0].text.split('\n').length, r.end, r.fresh.length, r.models], [1, 3, true, 1, { 1: 'x' }]);
    is('이미 기록에 있음', K.best([...ask, r.add[0]], [got([full])], GO), null); is('다른 질문', K.best([say('user', '딴것')], [got([full])], GO), null); is('말이 없는 답', K.best(ask, [got([{ c: [{ cmd: 'write' }] }])], GO), null);
    const two = [{ ...full, end: false, ch: true }, { c: [c('셋')], at: 0, end: false }]; is('2부까지', K.best(ask, [got(two)], GO).add.map(m => m.role), ['model', 'user', 'model']); is('1부는 이미 저장됨', K.best([...ask, r.add[0]], [got(two)], GO).add.map(m => m.parts[0].text), [GO, JSON.stringify(c('셋'))]);
    is('그사이 다른 것을 물음', K.best([...ask, r.add[0], say('user', '새 질문')], [got(two)], GO), null);
    return out.join('\n');
  }),
  guard('다른 나라 말 (lang/*.json)', async () => {
    const { inspectLang } = await import('./lang.mjs'), r = inspectLang(), miss = new Set(Object.values(r.missing).flat());
    if (miss.size) console.log(`· 번역이 없는 글이 ${miss.size}개 있어요. 다른 언어 화면에 한국어로 나와요 → node dev/lang.mjs`);
    return r.bad.join('\n');
  }),
  guard('요청 주소는 한곳에서만 읽음 (server.mjs pathOf)', async () => {
    // 로그인 검사와 기능 찾기가 다른 글자를 보면 검사를 거치지 않는 길이 생긴다
    return (await text('server.mjs')).split('\n').flatMap((l, i) => (/req\.url\s*(?:===|\.startsWith)|AI_PATHS\.includes\(req\.url/.test(l) ? [`server.mjs ${i + 1}줄: req.url 대신 pathname을 쓸 것`] : [])).join('\n');
  }),
  guard('자동 프로그램만 막음 (pageguard.mjs)', async () => {
    // 가짜 시계로 학생과 프로그램을 흉내 낸다. 학생은 한 번도 안 걸려야 하고, 프로그램은 걸려야 한다
    const { pageGuard, fromScreen } = await import('../pageguard.mjs'), out = [];
    let t = 0;
    const fresh = () => (t = 0, pageGuard({ now: () => t })), hit = [], play = evs => { evs.sort((a, b) => a[0] - b[0]); for (const [at, f] of evs) { t = at; f(); } };
    const pupil = (g, evs, { start = 0, hours = 2, gap, speed = 1, says = 6, more = [] }) => {         // gap초마다 묻고, 목소리를 speed배로 듣고, more: 자동으로 이어 받는 때
      let id; evs.push([start, () => { id = g.open('a').id; if (!id) hit.push('화면'); }]);
      for (let s = start + 1000; s < start + hours * 36e5; s += gap * 1000) {
        for (const [d, hand] of [[0, 2], ...more.map(m => [m, 0])]) { let r; evs.push([s + d, () => { r = g.ask('a', id, hand); if (r.stop) hit.push(r.stop); }], [s + d + 9000, () => r.done?.()]); }
        for (let v = 0; v < says; v++) evs.push([s + 6000 + v * 2500 / speed, () => { if (g.voice('a', id, 60).stop) hit.push('목소리'); }]);
      }
    };
    const pupils = (name, list) => { const g = fresh(), evs = []; hit.length = 0; list.forEach(o => pupil(g, evs, o)); play(evs); if (hit.length) out.push(`학생이 걸림: ${name} (${[...new Set(hit)]} ${hit.length}번)`); };
    pupils('1:1 과외에서 빨리 대답', [{ gap: 14, speed: 2, more: [10] }]);
    pupils('강의를 연달아 듣고 건너뛰며 다시 듣기', [{ gap: 90, speed: 3, says: 100, more: [20_000, 50_100] }]);
    pupils('한 계정을 여덟 명이 함께', [...Array(8)].map((_, i) => ({ start: i * 700, gap: 20 + i * 5, speed: 1 + i / 8, more: i % 2 ? [10] : [] })));
    { const g = fresh(), id = g.open('a').id; for (let i = 0; i < 12; i++) { const r = g.ask('a', id, 1); if (r.stop) out.push('학생이 걸림: 끊고 다시 묻기'); t += 700; r.done?.(); t += 1600; } for (let i = 0; i < 30; i++) { t += 3000; if (g.open('a').stop) out.push('학생이 걸림: 새로 고침'); } }
    const robot = (name, want, f) => { const got = f(fresh()); if (!want(got)) out.push(`프로그램이 안 걸림: ${name} (${got})`); };
    robot('답이 끝나자마자 또 묻기', n => n < 40, g => { const id = g.open('a').id; let n = 0; for (; n < 500; n++) { const r = g.ask('a', id, 3); if (r.stop) break; t += 20_000; r.done(); t += 200; } return n; });
    robot('한꺼번에 묻기', n => n < 10, g => { const id = g.open('a').id; return [...Array(200)].filter(() => !g.ask('a', id, 3).stop).length; });
    robot('손을 안 대고 묻기', n => n < 40, g => { const id = g.open('a').id; let n = 0; for (; n < 500; n++) { const r = g.ask('a', id, 0); if (r.stop) return g.ask('a', id, 1).stop ? 999 : n; t += 20_000; r.done(); t += 5000; } return n; });
    robot('남의 화면 표·모르는 표·자동 브라우저', n => n === 3, g => [g.ask('a', g.open('b').id, 1), g.ask('a', '없는 것', 1), g.ask('a', g.open('a', { driver: true }).id, 1)].filter(r => r.stop).length);
    const from = h => fromScreen({ headers: { host: 'x.kr', 'user-agent': 'Mozilla/5.0 (Linux; Android 15; CUBOT) Chrome/143', ...h } });
    if ([from({ 'sec-fetch-site': 'same-origin' }), from({ origin: 'https://x.kr' }), from({}), from({ origin: 'https://y.kr' }), from({ 'sec-fetch-site': 'cross-site', origin: 'https://x.kr' })].join() !== 'true,true,false,false,false') out.push('화면에서 온 요청을 잘못 가림');
    return out.join('\n');
  }),
  guard('PDF와 바깥 프로그램', async () => {
    const out = [];
    for (const f of ['index.html', 'workbook.js']) for (const [, arg] of (await text(f)).matchAll(/pdfjsLib\.getDocument\(([^)]*\)?[^)]*)\)/g)) if (!/isEvalSupported: false|\bopt\b|srcOpt/.test(arg)) out.push(`${f}: getDocument에 isEvalSupported: false가 없음`);
    for (const f of ['index.html', 'workbook.js']) for (const m of (await text(f)).matchAll(/const (?:opt|srcOpt) = \{[^\n]*httpHeaders[^\n]*/g)) if (!m[0].includes('isEvalSupported: false')) out.push(`${f}: PDF 설정에 isEvalSupported: false가 없음`);
    for (const f of ['index.html', 'admin.html']) for (const [tag] of (await text(f)).matchAll(/<script\b[^>]*src="https:[^>]*>|<link\b[^>]*href="https:\/\/cdn\.jsdelivr\.net\/npm\/[^>]*>/g)) if (!/integrity="sha384-/.test(tag) || !/@\d+\.\d+\.\d+\//.test(tag)) out.push(`${f}: 버전이나 파일 지문(integrity)이 없음: ${tag.slice(0, 90)}`);
    // 화면 보호 머리말(server.mjs cspRules)이 막는 것: 태그에 바로 적은 프로그램, 글자를 프로그램으로 돌리기, 규칙에 없는 바깥 주소
    const rules = /const cspRules = [\s\S]*?join\('; '\)/.exec(await text('server.mjs'))[0].replaceAll('${CDN}', 'https://cdn.jsdelivr.net');
    for (const f of files.filter(f => /^(?:index|admin)\.html$|^[\w-]+\.js$/.test(f) && f !== 'sw.js')) (await text(f)).split('\n').forEach((l, i) => {
      if (/<\w[^>]*\son(?:load|click|error|input|change|submit|play|key\w+|mouse\w+|pointer\w+)=\\?["']/.test(l)) out.push(`${f} ${i + 1}줄: 태그에 바로 적은 프로그램(on…=)은 화면 보호 머리말에 막힘`);
      if (/\beval\(|new Function\(|<iframe|createElement\(['"]iframe/.test(l)) out.push(`${f} ${i + 1}줄: eval·new Function·iframe은 화면 보호 머리말에 막힘`);
      for (const [, u] of l.matchAll(/<(?:script|link)\b[^>]*(?:src|href)="(https:\/\/[^"?]+)/g)) if (![...rules.matchAll(/https:\/\/[\w./@-]+/g)].some(([r]) => u.startsWith(r))) out.push(`${f} ${i + 1}줄: ${u}가 화면 보호 규칙(cspRules)에 없음`);
    });
    return out.join('\n');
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
    for (const f of ['admin.html', 'home.html']) for (const [, , body] of (await text(f)).matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) new vm.Script(body, { filename: f + ' 안' });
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
  guard('교재 쪽 찾기 (pagekit.js)', async () => {
    const K = (await import('../pagekit.js')).default, L = (...a) => a.map(([y, text, r = .9]) => ({ y, text, x: .1, r, h: .02 }));
    const said = { '3,4페이지 보면 관점이 네 가지라는데 설명해줘': '3,4', '3~5쪽': '3,4,5', '3쪽에서 2번 문제 풀어줘': '3', '예제 3, 4쪽 설명': '4', '왼쪽 식이 왜 그래?': '', '2p+3p는?': '', '3쪽 분량으로 정리해 줘': '', 'pages 3 and 4': '3,4', '다음 쪽도 설명해줘': '+1', '앞 쪽도 봐 줘': '-1' };
    const say = q => { const m = K.mentions(q); return m.nums.join() || (m.step ? (m.step > 0 ? '+1' : '-1') : ''); };
    // 인쇄된 번호 = 파일의 쪽 - 6. 본문에 나온 숫자에 속지 않는다
    const off = K.offsetOf([[8, ['2']], [9, ['3 | 1장 벡터', '1']], [10, ['4']]].map(([page, t]) => ({ page, nums: K.numbersOn(L(...t.map((x, i) => [i ? .5 : .95, x]))) })));
    const a = L([.1, '1.1 벡터의 뜻'], [.5, '1.2 네 가지 관점'], [.88, '셋째 관점은 다음과 같이']), b = L([.1, '행의 결합으로 본다.']);
    return [...Object.entries(said).filter(([q, w]) => say(q) !== w).map(([q]) => `${q} → ${say(q)}`), ...(off === 6 ? [] : [`인쇄된 번호 ${off}`]), ...(K.runsOn('네 가지 관점 설명해 줘', a, b) && !K.runsOn('네 가지 관점 설명해 줘', a, L([.1, '1.3 다른 절'])) && !K.runsOn('벡터의 뜻이 뭐야?', a, b) ? [] : ['다음 쪽으로 이어지는지'])].join('\n');
  }),
  guard('닫아 둔 과목의 자료가 수업에 안 붙음 (shelf.mjs OPEN_SUBJECTS)', async () => {
    // 진짜 자료를 다 읽어 놓고, 다른 과목 자료가 붙기 쉬운 질문을 던진다. 스위치가 null(모두 열기)이면 섞인 것만 본다
    const S = await import('../shelf.mjs'), O = S.OPEN_SUBJECTS, bad = []; S.initShelf({ env: {}, skipUrl: true });
    const closed = (x, q, what) => { if (O && !O.includes(x.subject) && !x.serves?.some(s => O.includes(s))) bad.push(`${q} → ${what} ${x.title} (${x.subject})`); };
    const ask = (q, grade = '', pin = null) => { for (const h of S.findShelfCards(q, { grade, scope: 'wide', pin })) closed({ title: `${h.book.title} ${h.card.title}`, subject: h.book.subject }, q, '책'); for (const x of S.findSkills(q)) closed(x, q, '스킬'); for (const x of S.findRoadmapCards(q, { grade })) closed(x, q, '로드맵'); };
    for (const [q, g] of [['수열의 극한 처음부터 알려줘', '고3'], ['선형대수 처음부터 알려줘', '대1'], ['라플라스 변환 하는 법', '대2'], ['명제의 역 이 대우', '고1'], ['그래프 읽는 방법 설명해줘'], ['임진왜란 전개 과정', '고1'], ['산화 환원 반응', '고2'], ['공무원 행정법 행정행위 효력'], ['엑셀 VLOOKUP 함수'], ['토익 파트5 품사 자리'],
      ['공인중개사 동차 공부 순서 알려줘'], ['고1 통합과학 공부 방법', '고1'], ['초등 영어 과학 사회 공부 순서', '초3']]) ask(q, g);
    ask('이 단원 설명해 줘', '', { bookId: 'major-04-physics', cardId: S.libraryBook('major-04-physics').cards[0].id });
    // 수학은 그대로 붙어야 한다
    if (!O || O.includes('math')) for (const [q, g] of [['로그가 뭐야?', '고2'], ['피타고라스 정리는 왜 성립해?', '중2'], ['고유값과 대각화', '대1'], ['약분과 통분', '초5']]) if (!S.findShelfCards(q, { grade: g }).some(h => h.book.subject === 'math')) bad.push(`${q}: 수학 책이 안 붙음`);
    // 과목 낱말표에 없는 말은 도서관에서 찾은 단원의 과목을 따른다 (안 그러면 마팅게일 수업에 제2외국어 지침이 붙는다)
    const { detectSubject } = await import('../subjects.mjs'), of = (q, grade) => S.shelfSubject(detectSubject(q), q, { grade }).id;
    for (const [q, g, want] of [['마팅게일이 뭐야', '대4', 'math'], ['경우의 수가 헷갈려', '고1', 'math'], ['로피탈 정리 조건', '대1', 'math'], ['안녕하세요 선생님', '', 'lang_general'], ['임진왜란 전개 과정', '고1', 'history']]) if (of(q, g) !== want) bad.push(`${q}: ${of(q, g)} 과목으로 잡힘`);
    // 스위치가 하는 일: 과목이 안 적힌 책은 제목으로 가리고, 섞인 로드맵은 serves가 있을 때만, 추천 단원도 열린 과목만. null이면 모두 열린다
    const law = { id: 'law', title: '공무원 행정법', cards: [{ id: '1', title: '행정행위', strong: ['행정행위'], core: '가' }] }, cal = { id: 'cal', title: '편입수학 미분학', cards: [{ id: '1', title: '로피탈', strong: ['로피탈'], core: '나' }] };
    const got = open => { const s = S.createShelf([law, cal], { open }), r = S.createRoadmapBook([{ roadmaps: [{ title: '중학 로드맵', subject: 'all', serves: ['math'], triggers: ['중2'], startWith: ['중2 수학 일차함수', '중2 영어 시제'] }, { title: '영과사', subject: 'all', triggers: ['중2'] }] }], { open });
      return [s.find('행정행위').length, s.find('이거', { pin: { bookId: 'law', cardId: '1' } }).length, s.find('로피탈', { scope: 'wide' }).length, r.find('중2 공부 순서').length, r.find('중2 영어', { subject: 'english' }).length, /영어 시제/.test(r.prompt('중2 공부 순서')) ? 1 : 0, S.createSkillBook([{ subject: 'english', skills: [{ title: '품사', triggers: ['빈칸'] }] }], { open }).find('빈칸').length].join(); };
    if (got(['math']) !== '0,0,1,1,0,0,0') bad.push(`수학만 열기: ${got(['math'])}`);
    if (got(null) !== '1,1,1,2,2,1,1') bad.push(`모두 열기: ${got(null)}`);
    return bad.join('\n');
  }),
  guard('수학 질문에 맞는 자료만 붙음 (pickkit.mjs, dev/picks.txt)', async () => {
    // 손으로 정답을 적어 둔 질문 400개쯤. 책을 더하거나 고르는 법을 고쳐서 나빠지면 걸린다. 자세히 보기: node dev/picks.mjs
    const S = await import('../shelf.mjs'), { runPicks } = await import('./picks.mjs'), bad = []; S.initShelf({ env: {}, skipUrl: true });
    if (S.OPEN_SUBJECTS?.join() !== 'math') return '';      // 정답지는 수학만 열어 둔 때의 것
    const r = runPicks(S.findShelfCards);
    if (r.wrong.length > 22) bad.push(`엉뚱한 자료가 붙은 질문 ${r.wrong.length}개 (22개까지): ${r.wrong.slice(0, 5).join(' / ')}`);
    if (r.missed.length > 36) bad.push(`딱 맞는 자료를 놓친 질문 ${r.missed.length}개 (36개까지): ${r.missed.slice(0, 5).join(' / ')}`);
    const cards = (q, grade) => S.findShelfCards(q, { grade }).map(h => h.card.title).join(' ＋ ');
    const skills = (q, grade) => S.findSkills(q, { grade, subject: 'math' }).map(k => k.title).join(' ＋ ');
    const maps = (q, grade) => S.findRoadmapCards(q, { grade, subject: 'math' }).map(m => m.title).join(' ＋ ');
    for (const [pick, q, grade, want, never] of [
      [cards, '복소수가 뭐야', '고1', /복소수/, /(?<!복)소수/], [cards, '삼각함수 그래프', '고2', /삼각함수의 그래프/, /표를/], [cards, '피타고라스 정리 다시 알려줘', '고3', /피타고라스/], [cards, 'x^3-2x 미분해줘', '고2', /도함수|미분/],
      [cards, '편미분 하는 법', '', /편도함수/], [cards, '안녕하세요 선생님', '중2', /^$/], [cards, '왜 그런지 더 쉽게 설명해줘', '고2', /^$/], [cards, '콤팩트성의 뜻', '고1', /^$/],
      [skills, '일차함수 기울기가 무슨 뜻이야?', '중2', /일차함수/, /차함수 h/], [skills, '직각삼각형이 뭐예요', '초3', /^$/], [skills, '이상적분 수렴 판정', '대1', /이상적분/, /여사건/], [skills, '치환적분 방법', '고3', /치환적분/],
      [maps, '수학 어떻게 공부해야 해?', '초2', /초1·2/, /수능/], [maps, '중간고사 수학 공부 계획 짜줘', '중2', /중2/, /수능/], [maps, '수능 수학 로드맵', '고3', /수능 수학/], [maps, '편입수학 공부 순서', '대1', /편입수학/, /수능/],
    ]) { const got = pick(q, grade); if (!want.test(got) || never?.test(got)) bad.push(`${grade} ${q} → ${got || '없음'}`); }
    return bad.join('\n');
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
