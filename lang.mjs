// 여러 나라 말 (2026-12-25). 소스는 한국어 그대로 두고, 서버가 화면 파일을 내보낼 때 따옴표 속 글과 HTML 글만 사전(lang/코드.json)의 말로 바꿔 끼운다.
// 그래서 화면 코드를 고칠 때는 지금처럼 한국어로만 적으면 된다. 사전에 없는 글은 한국어로 남고, `node dev/check.mjs`가 몇 개 빠졌는지 알려 준다.
// 사전의 열쇠는 한국어 글이고, 글 속의 ${…}는 차례대로 {0} {1}…로 적는다. 바꾸면 안 되는 글(AI에게 보내는 말, 저장된 수업과 맞춰 보는 말)은 lang/skip.json에 적는다
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import LK from './langkit.js';
const DIR = dirname(fileURLToPath(import.meta.url)), HAN = /[가-힣]/;

// 자바스크립트에서 따옴표 글의 자리: [{ a, b, q, parts:[[시작, 끝]…] }]  parts는 백틱 글 속의 ${…} 자리
function literals(src) {
  const out = []; let i = 0, prev = '(';
  function run(end) {
    let d = 0;
    while (i < src.length) {
      const c = src[i], two = c + (src[i + 1] ?? '');
      if (end && c === end && !d) return;
      if (two === '//') { while (i < src.length && src[i] !== '\n') i++; continue; }
      if (two === '/*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? src.length : e + 2; continue; }
      if (c === '`') {
        const a = ++i, parts = [], at = out.push(null) - 1;
        while (i < src.length && src[i] !== '`') { if (src[i] === '\\') { i += 2; continue; } if (src[i] === '$' && src[i + 1] === '{') { const s = i; i += 2; prev = '('; run('}'); i++; parts.push([s, i]); continue; } i++; }
        out[at] = { a, b: i++, q: '`', parts }; prev = 'x'; continue;
      }
      if (c === '"' || c === "'") { const a = ++i; while (i < src.length && src[i] !== c && src[i] !== '\n') i += src[i] === '\\' ? 2 : 1; out.push({ a, b: i++, q: c, parts: [] }); prev = 'x'; continue; }
      if (c === '/' && !/[\w$)\]]/.test(prev)) { let cl = false; for (i++; i < src.length && src[i] !== '\n'; i++) { if (src[i] === '\\') i++; else if (src[i] === '[') cl = true; else if (src[i] === ']') cl = false; else if (src[i] === '/' && !cl) break; } i++; while (/[a-z]/.test(src[i] ?? '')) i++; prev = 'x'; continue; }
      if ('{(['.includes(c)) d++; else if ('})]'.includes(c)) d--;
      if (/[\w$]/.test(c)) { const w = /^[\w$]+/.exec(src.slice(i, i + 200))[0]; i += w.length; prev = /^(?:return|typeof|case|in|of|delete|void|throw|new|else|do|await|yield)$/.test(w) ? '(' : 'x'; continue; }
      if (!/\s/.test(c)) prev = c; i++;
    }
  }
  run(''); return out;
}
const ATTR = /\b(?:title|placeholder|aria-label|aria-roledescription|alt|label|content|data-tip|data-label)\s*=\s*(?:"([^"]*)"|'([^']*)')/g, TAG = /<(?:!--[\s\S]*?-->|\/?[a-zA-Z][^<>]*>)/g;
// 글 한 덩어리(HTML일 수도 있다)에서 사람이 읽는 토막의 자리 [[시작, 끝]…]
function bits(raw) {
  const out = []; let p = 0;
  for (const m of raw.matchAll(TAG)) {
    out.push([p, m.index]); p = m.index + m[0].length;
    if (!m[0].startsWith('<!')) for (const t of m[0].matchAll(ATTR)) { const v = t[1] ?? t[2], s = m.index + t.index + t[0].length - 1 - v.length; out.push([s, s + v.length]); }
  }
  out.push([p, raw.length]);
  return out.filter(([a, b]) => HAN.test(raw.slice(a, b)));
}
const ESC = { n: '\n', t: '\t', r: '\r' };
const unesc = s => s.replace(/\\(u\{[0-9a-f]+\}|u[0-9a-f]{4}|x[0-9a-f]{2}|[\s\S])/gi, (_, c) => (c.length > 1 ? String.fromCodePoint(parseInt(c.replace(/[^0-9a-f]|^u|^x/gi, ''), 16)) : c === '\n' ? '' : ESC[c] ?? c));
const esc = (s, q) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(q === '`' ? /`|\$(?=\{)/g : new RegExp(q, 'g'), '\\$&');
const ENT = { nbsp: '\u00a0', amp: '&', lt: '<', gt: '>', quot: '"' }, unent = s => s.replace(/&(nbsp|amp|lt|gt|quot);/g, (_, n) => ENT[n]);
const HOLE = /\u0002(\d+)\u0002/g, tidy = s => s.replace(/[ \t\r\n]+/g, ' ').trim();

// 글 조각마다 fn(열쇠) → 바꿀 글(없으면 그대로)
function swapText(raw, fn, js) {
  let out = '', p = 0;
  for (const [a, b] of bits(raw)) {
    const s = raw.slice(a, b), ids = [], open = js ? unesc(s) : s, key = tidy(unent(open.replace(HOLE, (_, n) => `{${ids.push(n) - 1}}`))), to = fn(key);
    if (to == null) continue;
    const put = (js ? esc(to, js) : to.replace(/&/g, '&amp;').replace(/</g, '&lt;')).replace(/\{(\d+)\}/g, (m, n) => (ids[n] == null ? m : `\u0002${ids[n]}\u0002`));
    out += raw.slice(p, a) + /^\s*/.exec(s)[0] + put + /\s*$/.exec(s)[0]; p = b;
  }
  return out + raw.slice(p);
}
function swapJs(src, fn) {
  const all = literals(src), top = []; let end = -1;
  for (const l of all) if (l.a >= end) { top.push(l); end = l.b; }               // 백틱 글 안의 ${…}는 따로 되풀이한다
  let out = '', p = 0;
  for (const l of top) {
    let raw = '', q = l.a; const holes = [];
    for (const [a, b] of l.parts) { raw += src.slice(q, a) + `\u0002${holes.push('${' + swapJs(src.slice(a + 2, b - 1), fn) + '}') - 1}\u0002`; q = b; }
    raw += src.slice(q, l.b);
    out += src.slice(p, l.a) + (HAN.test(raw) ? swapText(raw, k => fn(k), l.q) : raw).replace(HOLE, (_, n) => holes[n]); p = l.b;
  }
  return out + src.slice(p);
}
// 화면 파일 하나를 통째로 바꾼다. name: 파일 이름
export function swap(name, src, fn) {
  if (/\.m?js$/.test(name)) return swapJs(src, fn);
  const re = /(<style[\s\S]*?<\/style>|<!--[\s\S]*?-->)|(<script(?![^>]*\bsrc=)[^>]*>)([\s\S]*?)(<\/script>)/g; let out = '', p = 0;
  const css = s => s.replace(/(content:\s*')([^'\n]*[가-힣][^'\n]*)(?=')/g, (m, a, t) => a + (fn(t) ?? t).replace(/'/g, '’'));
  for (const m of src.matchAll(re)) { out += swapText(src.slice(p, m.index), fn) + (m[1] ? css(m[1]) : m[2] + swapJs(m[3], fn) + m[4]); p = m.index + m[0].length; }
  return out + swapText(src.slice(p), fn);
}

// ── 사전과 언어 고르기
export const LANGS = LK.LANGS;
const load = f => JSON.parse(readFileSync(join(DIR, 'lang', f), 'utf8'));
export const DICT = Object.fromEntries(readdirSync(join(DIR, 'lang')).filter(f => f !== 'skip.json' && f.endsWith('.json')).map(f => [f.slice(0, -5), load(f)])), SKIP = new Set(load('skip.json'));
const known = v => Object.keys(LANGS).find(k => k.toLowerCase() === String(v ?? '').toLowerCase());
// 주소의 ?lang= → 설정에서 고른 것(쿠키) → 브라우저의 말. 브라우저 목록에 한국어가 하나라도 있으면 한국어다. guess: 브라우저의 말로 짐작해도 되는가
export function langOf(req, guess = false) {
  const q = known(/[?&]lang=([\w-]+)/.exec(req.url ?? '')?.[1]) ?? known(/(?:^|;\s*)tutor_lang=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1]); if (q || !guess) return q ?? 'ko';
  const want = String(req.headers['accept-language'] ?? '').toLowerCase().split(',').map(s => s.trim().split(';')[0]); if (want.some(w => /^ko\b/.test(w))) return 'ko';
  for (const w of want) { const k = known(w) ?? (/^zh\b/.test(w) ? 'zh-TW' : /^pt\b/.test(w) ? 'pt-BR' : /^in\b/.test(w) ? 'id' : known(w.split('-')[0])); if (k) return k; }
  return want.some(w => /^[a-z]{2}/.test(w)) ? 'en' : 'ko';     // 안 넣은 말(독일어 등)이면 영어, 말을 안 밝히면 한국어
}
const pages = new Map();
// 화면 파일 하나를 그 나라 말로. 한국어면 그대로
export function localize(name, src, lang) {
  const D = DICT[lang]; src = String(src); if (!D) return src;
  const key = `${lang} ${name}`, hit = pages.get(key); if (hit?.src === src) return hit.out;
  let out = swap(name, src, k => D[k] ?? null);
  if (name.endsWith('.html')) {
    const [font, url, weight] = LK.font(lang), wrap = LANGS[lang].cjk ? `body *{word-break:${lang === 'ja' ? 'auto-phrase' : 'normal'}!important}` : '';     // 띄어쓰기가 없는 말은 아무 글자에서나 줄을 바꿔야 한다
    out = out.replace('<html lang="ko"', `<html lang="${lang}"`).replace('family=Nanum+Pen+Script', 'family=' + url).replace('<style>', `<style>:root{--hand:"${font}";--hand-w:${weight}}${wrap}`);
  }
  pages.set(key, { src, out }); return out;
}
// 서버가 화면에 보내는 말: say = teller(lang) → say`…${x}…`. 사전의 열쇠는 화면 글과 같은 모양이다
// say.err`…`: 오류 안내. 화면(friendlyErr)이 프로그램의 날것 오류와 가릴 수 있게 앞에 안 보이는 표시를 붙인다 (한국어는 한글로 가린다)
export function teller(lang) {
  const say = (s, ...v) => { const to = DICT[lang]?.[s.map((t, i) => t + (i < v.length ? `{${i}}` : '')).join('')]; return to == null ? String.raw({ raw: s }, ...v) : to.replace(/\{(\d)\}/g, (_, n) => v[n]); };
  say.err = (...a) => (DICT[lang] ? '\u2063' : '') + say(...a); return say;
}

// ── AI에게 하는 말. 지시문과 메모는 한국어로 다듬어 온 것이라 그대로 두고, 가르치는 말만 바꾸라고 덧붙인다. 한국어 수업에는 아무것도 붙지 않는다
// [나라, 교과서 용어와 표기, 예제 이름표, 실전 풀이 이름표, 더 넓게 보기 이름표, 손글씨 한 토막의 길이]
const PLACE = {
  en: ['the United States', 'vertex, slope-intercept form, quadratic formula, completing the square; congruent $\\cong$, similar $\\sim$', 'Example. ', 'Exam shortcut', 'Going further', 'one to four words'],
  ja: ['Japan', '頂点, 平方完成, 因数分解, 判別式 D; ≦ and ≧ as \\leqq, \\geqq; similar ∽, congruent ≡; {}_7\\mathrm{C}_3; polite です・ます spoken style; natural Japanese kanji and kana only', '例題. ', '試験での速い解き方', 'もっと広く見る', '2-10 characters'],
  'zh-TW': ['Taiwan', '頂點, 配方法, 因式分解, 判別式 D, 斜率, 公式解; C^7_3; Traditional characters only (never Simplified), Taiwanese wording', '例題. ', '考試速解', '延伸學習', '2-10 characters'],
  vi: ['Vietnam', 'đỉnh, biệt thức \\Delta, phân tích thành nhân tử, hệ số góc; points and intervals as (1; 3), C_7^3; decimals with a comma, written 3{,}5; address the student as "em"', 'Ví dụ. ', 'Mẹo giải nhanh', 'Mở rộng', 'one to four words'],
  id: ['Indonesia', 'titik puncak, diskriminan D, memfaktorkan, gradien; decimals with a comma, written 3{,}5; address the student as "kamu"', 'Contoh. ', 'Cara cepat ujian', 'Lebih jauh', 'one to four words'],
  es: ['Latin America', 'vértice, discriminante, factorizar, fórmula general, pendiente; \\operatorname{sen} in formulas; address the student as "tú"; words that every Spanish-speaking country understands', 'Ejemplo. ', 'Atajo para el examen', 'Para ir más lejos', 'one to four words'],
  'pt-BR': ['Brazil', 'vértice, discriminante \\Delta, fórmula de Bhaskara, fatorar, coeficiente angular; \\operatorname{sen}, \\operatorname{tg} in formulas; decimals with a comma, written 3{,}5; address the student as "você"', 'Exemplo. ', 'Atalho para a prova', 'Indo além', 'one to four words'],
};
export const commaLang = lang => ['vi', 'id', 'pt-BR'].includes(lang);     // 소수점을 쉼표로 쓰는 말
export function inTongue(system, lang) {
  const P = PLACE[lang]; if (!P) return system; const X = LANGS[lang].en;
  return system.replace(/ 한국어와 수식만 쓰고[^\n]*/, '').replace("- Speak the student's language (default Korean).", '') + `

LANGUAGE OF THIS LESSON: ${X}. This overrides every line above that says or shows Korean. The student cannot read Korean.
- Everything the student hears or sees is natural ${X}, the way a well-liked teacher in ${P[0]} really talks: spoken text, board writing, words inside \\text{…}, labels, captions, notes, table cells, roadmap steps, questions, choices, the ★ line.
- Korean phrases in these instructions and in the 【…】 notes only show the format and the way of teaching. Say the same thing in ${X}; never copy or translate them word by word, and never output a Korean letter. Fixed labels become: "예제. " → "${P[2]}", "⚡ 실전 풀이" → "⚡ ${P[3]}", "더 넓게 보기" → "${P[4]}".
- Use the terms and notation of school textbooks in ${P[0]}: ${P[1]}. No thousands separators inside formulas. JSON numbers and the "f" of graphs always use the decimal point and sin, cos, tan, sqrt.
- Never say where something is on the screen ("on the right", "beside this", "below"): the layout differs on every device. Just name the thing.
- One handwritten item is ${P[5]} (or one formula). Point names and variables stay Latin letters.
- "say", "part", "under", "circle", "match" and "by" copy, letter for letter, words that you really said or that are really on the board or in the problem.
- A problem card keeps the wording and language of the student's own problem. Still teach in ${X}, even if the question or photo is in another language, unless the student asks for a different language.`;
}
// 맨 끝에 한 번 더 (작은 모델은 끝의 말을 가장 잘 따른다)
export const tongueNote = lang => (PLACE[lang] ? `【LANGUAGE】 The notes above are for you only. Speak and write everything in ${LANGS[lang].en} (${LANGS[lang].name}). No Korean letters anywhere.` : '');

// 배우는 범위: 한국 교육과정 표(course.mjs) 대신 그 나라 학교의 차례를 따르게 한다
export function rangePrompt(lang, scope, grade) {
  const P = PLACE[lang], wide = scope === 'wide';
  return `

RANGE OF LEARNING: ${wide ? 'wide' : 'as taught in school'} (the student chose this in the settings; it wins over the solving style)
- Before you start, decide which course of the usual school order in ${P[0]} this question belongs to: the EARLIEST course whose methods solve it completely. University questions follow the order of the standard textbooks (Stewart, Halliday). A correct answer comes first: if earlier methods cannot finish it, move up to the course that can.
- ${wide ? 'First solve' : 'Solve'} it only with what has been learned up to that course. Area under straight lines, maximum of a parabola, tangent to a circle: geometry, completing the square, discriminant, not calculus. High-school limits: factor or rationalize, not L'Hôpital. Elementary school: pictures and counting, no equations with x, no atoms in science.
${wide ? `- Then add ONE short part labelled "${P[4]} · (when it is learned)": a later method that makes it faster or shows why, in easy words, with its condition, giving the same answer. Leave it out for elementary school or when nothing really helps.` : '- Do not use or even name later methods, not in the check either. If a proof needs them, explain with a picture and say in one sentence that the exact proof comes later. If the student names a later method themselves, say when it is learned and use it.'}
- Never say "curriculum" or "range" to the student.${grade ? `\n- The student's grade: ${grade}. Use it only when the question itself does not show its level.` : ''}`;
}
export function rangeNote(lang, scope, style) {
  const P = PLACE[lang], fast = style === 'both' || style === 'fast', wide = scope === 'wide';
  return `【LEVEL · hidden from the student】 Decide the course of this question first and write it as the very first line (the server removes it): {"cmd":"scope","course":"…","use":"methods learned so far that finish it","${wide ? 'later":"what to show at the end' : 'avoid":"later methods that come to mind'}"${fast ? ',"fast":"the shortcut to show"' : ''}}. Then teach as usual, only with the methods in "use"${wide ? `, and at the end add one part labelled "${P[4]}"` : ''}.${fast ? ` After the standard solution also show one labelled "⚡ ${P[3]}" that uses only what has been learned.` : ''}`;
}

// 한국어가 새어 나온 줄이면 다시 시킬 말, 괜찮으면 null. asksKo: 학생이 낸 글에 한국어가 있거나 사진이면 문제 카드의 한국어는 그대로 둔다
export function leaked(c, lang, asksKo = false) {
  if (!DICT[lang] || !c || /^(?:scope|beats)$/.test(c.cmd) || (asksKo && c.cmd === 'problem')) return null;
  const X = LANGS[lang].en;
  return /[가-힣]/.test(JSON.stringify({ ...c, id: '', point: null, match: null })) ? { kind: '다른 나라 말', note: `【LANGUAGE】 The line you were about to send contains Korean. The student cannot read it and has not seen it. Send that line again in ${X} and go on from there to the end, all in ${X}. Do not mention this note.` } : null;
}
