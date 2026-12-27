// 다른 나라 말 사전(lang/*.json) 돌보기.   node dev/lang.mjs        사전에 없는 글을 보여 준다
//   node dev/lang.mjs 새글.json   { "한국어 글": { "en": "…", "ja": "…", … } } 를 사전마다 넣는다 (번역하지 않을 글은 { "한국어 글": null } → lang/skip.json)
// 글 속의 {0} {1}은 그대로 두고, 앞뒤 기호도 그대로 둔다
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { DICT, SKIP, langOf, swap } from '../lang.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), read = f => readFileSync(join(ROOT, f), 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
export const FILES = ['index.html', 'workbook.js', 'ink.js', 'boardkit.js', 'figscan.js', 'figkit.js', 'mendkit.js', 'boardpages.js', 'rhythm.js', 'bigboard.js', 'bookboard.js', 'probkit.js', 'strokekit.js', 'voicekit.js', 'botkit.js', 'sw.js'];
const holes = s => (s.match(/\{\d\}/g) ?? []).sort().join();

// 화면과 서버에 있는 한국어 글 모두
export function texts() {
  const all = new Set();
  for (const f of FILES) swap(f, read(f), k => { all.add(k); return null; });
  for (const m of read('server.mjs').matchAll(/\bT(?:\.err)?`([^`]*)`/g)) { let n = 0; all.add(m[1].replace(/\$\{[^}]*\}/g, () => `{${n++}}`)); }
  return new Set([...all].filter(k => /[가-힣]/.test(k) && !k.includes('@keyframes')));
}
// 앞머리가 같아야 하는 글: 화면이 앞머리로 알아본다 (startsWith)
const HEADS = [['방금 배운 내용으로', '방금 배운 내용으로 숫자나'], ['내가 칠판에 펜으로', '내가 칠판에 펜으로 직접'], ['교재', '교재 {0}쪽']];
// 다른 언어의 화면처럼 langkit·mendkit을 켜 본다: 글과 식을 가려내는지, 식을 읽는지, 말의 시계가 낱말을 세는지
function screen(lang) {
  const g = { document: { documentElement: { lang } } }; g.self = g;
  for (const f of ['langkit.js', 'mendkit.js', 'rhythm.js']) { if (f === 'rhythm.js') delete g.document; new Function('self', 'globalThis', 'window', 'module', read(f)).call(g, g, g, g, undefined); }
  return g;
}
function tryLangs() {
  const bad = [], is = (name, a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) bad.push(`${name}: ${JSON.stringify(a)} (바른 것: ${JSON.stringify(b)})`); };
  const es = screen('es'), ja = screen('ja'), en = screen('en'), vi = screen('vi');
  is('es 글과 식', es.MendKit.text('Si a es positivo. Vértice = \\left(-\\frac{b}{2a}\\right).'), 'Si a es positivo. Vértice $= \\left(-\\frac{b}{2a}\\right)$.');
  is('en 글과 식', en.MendKit.text("It's $x=2 and the value x^2 is $4$"), "It's $x=2$ and the value $x^2$ is $4$");
  is('ja 글과 식', ja.MendKit.text('$x=2 のとき、値は$5$です'), '$x=2$ のとき、値は$5$です');
  is('vi 소수', vi.LangKit.speech('$x = 3{,}5$'), 'x bằng 3,5'); is('es 사인', es.LangKit.speech('$\\operatorname{sen}^2 x$'), 'seno al cuadrado de x');
  is('en 축', en.LangKit.axis('crosses the $x$-axis')?.[1], 'x축'); is('vi 축', vi.LangKit.axis('cắt trục tung')?.[1], 'y축');
  is('en 낱말', en.Rhythm.toks('the vertex $x=1$', 'en').map(t => t.k), ['the', 'vertex', 'x', '=', '1']);
  is('ja 말의 길이', ja.Rhythm.weigh('頂点です').total > 3 && en.Rhythm.weigh('vertex').total < 4, true);
  for (const [a, b] of [['ko-KR,ko;q=0.9,en;q=0.8', 'ko'], ['en-US,en;q=0.9,ko;q=0.8', 'ko'], ['ja,en;q=0.8', 'ja'], ['zh-CN', 'zh-TW'], ['pt-PT', 'pt-BR'], ['de', 'en'], ['', 'ko'], ['*', 'ko']]) is('브라우저의 말 ' + a, langOf({ url: '/', headers: { 'accept-language': a } }, true), b);
  return bad;
}
// { bad: 고쳐야 하는 것, missing: { 언어: [빠진 글] }, old: 이제 안 쓰는 글 수 }
export function inspectLang() {
  const all = texts(), bad = tryLangs(), missing = {}; let old = 0;
  for (const [lang, D] of Object.entries(DICT)) {
    missing[lang] = [...all].filter(k => D[k] == null && !SKIP.has(k)); old = Math.max(old, Object.keys(D).filter(k => !all.has(k)).length);
    for (const [k, v] of Object.entries(D)) if (typeof v !== 'string' || (v && holes(k) !== holes(v)) || /[가-힣]/.test(v)) bad.push(`${lang}: "${k.slice(0, 40)}" → "${String(v).slice(0, 40)}"`);
    for (const [a, b] of HEADS) { const k = Object.keys(D).find(x => x.startsWith(b)); if (k && !D[k].startsWith(D[a])) bad.push(`${lang}: "${b}…"의 번역은 "${D[a]}"(으)로 시작해야 한다`); }
    for (const f of FILES) {
      const out = swap(f, read(f), k => D[k] ?? null);
      try { if (f.endsWith('.js')) new vm.Script(out, { filename: f }); else for (const [, , body] of out.matchAll(/<script\b(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/g)) new vm.Script(body, { filename: f }); } catch (e) { bad.push(`${lang} ${f}: ${e.message}`); }
    }
  }
  return { bad, missing, old };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const add = process.argv[2];
  if (add) {
    const N = JSON.parse(readFileSync(add, 'utf8')), save = (f, o) => writeFileSync(join(ROOT, 'lang', f), JSON.stringify(o, null, 1) + '\n');
    for (const [lang, D] of Object.entries(DICT)) { for (const [k, v] of Object.entries(N)) if (v?.[lang] != null) D[k] = v[lang]; save(`${lang}.json`, D); }
    save('skip.json', [...new Set([...SKIP, ...Object.keys(N).filter(k => N[k] === null)])]); console.log(`${Object.keys(N).length}개 넣음`);
  } else { const r = inspectLang(); console.log(JSON.stringify([...new Set(Object.values(r.missing).flat())], null, 1)); if (r.bad.length) console.log('고칠 것:\n' + r.bad.join('\n')); console.log(`이제 안 쓰는 글 ${r.old}개`); }
}
