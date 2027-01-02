// 수학 질문마다 어떤 참고 자료가 붙는지 재어 본다 (AI를 부르지 않음).
//   node dev/picks.mjs            한 줄 요약과 엉뚱한 자료가 붙은 질문
//   node dev/picks.mjs 고2 질문    그 질문에 붙는 자료
// 정답은 dev/picks.txt에 손으로 적어 둔 것. 책을 더하거나 고르는 법(pickkit.mjs)을 고치면 새 질문을 몇 개 적어 넣고 다시 잰다.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const MAJOR = { ma: '01-calculus', mb: '02-linear-algebra', mc: '03-eng-math', md: '05-set-theory', me: '06-analysis', mf: '07-abstract-algebra', mg: '08-topology', mh: '09-complex-analysis', mi: '10-diff-geometry', mj: '11-prob-stat', mk: '12-number-theory', ml: '13-discrete-math', mm: '14-numerical-analysis', mn: '15-pde', mo: '16-real-functional', mp: '17-stochastic', mq: '18-geometry' };
const TRANSFER = { c: 'calc-1', i: 'int-2', l: 'la-3', v: 'mv-4', e: 'eng-5' };
const bookOf = s => {
  const [a, b, c] = s;
  if (MAJOR[s]) return `major-${MAJOR[s]}`;
  if (s === 'st') return 'note-math-statistics-literacy';
  if (a === 'h') return `hs-0${b}-${c ?? '\\d'}`;
  if (a === 'p' || a === 'n') return `note-${a === 'p' ? 'elem' : 'mid'}-math-${b}-${c}`;
  if (TRANSFER[a] && b) return `transfer-${TRANSFER[a]}-${b}`;
  throw new Error(`모르는 책 줄임말 ${s}`);
};
const unitsOf = spec => {
  let book = '';
  const units = [];
  for (const t of (spec || '').trim().split(/\s+/).filter(Boolean)) {
    if (/^[a-z]+\d*$/.test(t)) book = bookOf(t);
    else units.push(`${book}/${t.replaceAll('.', '\\.').replaceAll('*', '[\\w.]*')}`);
  }
  return units.length ? new RegExp(`^(?:${units.join('|')})$`) : null;
};

export function runPicks(find) {
  const rows = readFileSync(new URL('./picks.txt', import.meta.url), 'utf8').split('\n').filter(l => l && !l.startsWith('#')).map(l => l.split('|').map(s => s.trim()));
  const wrong = [], missed = [];
  let asked = 0;
  for (const [grade, q, , right, near] of rows) {
    const r = unitsOf(right), n = unitsOf(near), got = find(q, { grade }).map(h => ({ id: `${h.book.id}/${h.card.id}`, title: h.card.title }));
    const bad = got.filter(c => !r?.test(c.id) && !n?.test(c.id));
    if (bad.length) wrong.push(`${grade || '학년 없음'} ${q} → ${bad.map(c => `${c.id} ${c.title}`).join(' ＋ ')}`);
    if (r) { asked++; if (!got.some(c => r.test(c.id))) missed.push(`${grade || '학년 없음'} ${q} → ${got.map(c => `${c.id} ${c.title}`).join(' ＋ ') || '없음'}`); }
  }
  return { total: rows.length, asked, wrong, missed };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const S = await import('../shelf.mjs');
  S.initShelf({ env: {}, skipUrl: true });
  const [grade, ...rest] = process.argv.slice(2);
  if (rest.length) {
    const q = rest.join(' ');
    for (const h of S.findShelfCards(q, { grade })) console.log(`개념 ${h.score.toFixed(1)} ${h.book.id}/${h.card.id} ${h.card.title}`);
    for (const k of S.findSkills(q, { grade, subject: 'math' })) console.log(`요령 ${k.title}`);
  } else {
    const r = runPicks(S.findShelfCards);
    console.log(`질문 ${r.total}개 · 엉뚱한 자료가 붙은 질문 ${r.wrong.length} · 딱 맞는 자료가 붙은 질문 ${r.asked - r.missed.length}/${r.asked}`);
    console.log(`\n[엉뚱한 자료]\n${r.wrong.join('\n')}\n\n[딱 맞는 자료가 안 붙음]\n${r.missed.join('\n')}`);
  }
}
