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
    const h = await text('index.html'), f = new Function('MendKit', h.slice(h.indexOf('const VAR_KO'), h.indexOf('// ── 이 기기에서 만드는 AI 목소리')) + '; return mathToKoreanSpeech;')({ text: t => t });
    return Object.entries({ '$\\frac{4}{\\sin 45^\\circ} = 2R$이에요.': '사인 45도 분의 4는 2 R이에요.', '$D > 0$이면 $\\frac{a}{2R}$이 돼요.': '디가 0보다 크면 2 R 분의 에이가 돼요.', '$2 < x \\le 5$이고 $R = 2, \\quad b = 1$.': '엑스가 2보다 크고 5보다 작거나 같고 R은 2, 비는 1.',
      '$\\sum_{k=1}^{n} a_k$': '시그마 케이는 1부터 엔까지 에이 케이', '$x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}$': '엑스는 2 에이 분의 마이너스 비 플러스 마이너스 루트 비 제곱 빼기 4 에이 씨' }).filter(([t, w]) => f(t) !== w).map(([t, w]) => `${t} → ${f(t)} (바라는 것: ${w})`).join('\n');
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
