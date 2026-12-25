// AI가 쓴 계산을 프로그램이 검사한다: "=" 양쪽에 숫자를 넣어 같은지, 답을 문제의 식에 넣으면 맞는지, 학생이 준 숫자가 문제 카드에 그대로 있는지.
// 원칙: 읽지 못하는 모양이면 아무 말도 하지 않는다 (맞는 것을 틀렸다고 하면 수업이 괜히 끊긴다)
const FN = { sin: Math.sin, cos: Math.cos, tan: Math.tan, sec: v => 1 / Math.cos(v), csc: v => 1 / Math.sin(v), cot: v => 1 / Math.tan(v), sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, ln: Math.log, log: Math.log10, exp: Math.exp };
const GREEK = /^(?:alpha|beta|gamma|delta|epsilon|varepsilon|theta|lambda|mu|nu|rho|sigma|tau|phi|varphi|omega|Omega|Delta)$/;
const no = why => { throw new Error(why); };
const fact = n => (Number.isInteger(n) && n >= 0 && n < 171 ? Array.from({ length: n }, (_, i) => i + 1).reduce((a, b) => a * b, 1) : NaN);

// 앞에 {가 있는 자리 i에서 짝이 맞는 }까지: [속, 다음 자리]
function group(s, i) {
  while (s[i] === ' ') i++;
  if (s[i] !== '{') { const m = /^(?:\\[a-zA-Z]+|.)/.exec(s.slice(i)); return m ? [m[0], i + m[0].length] : no('끝'); }
  let d = 0; for (let j = i; j < s.length; j++) { if (s[j] === '\\') { j++; continue; } if (s[j] === '{') d++; else if (s[j] === '}' && !--d) return [s.slice(i + 1, j), j + 1]; }
  return no('중괄호');
}
// \이름{속}을 속만 남기거나 다른 글로 바꾼다
function unwrap(s, name, to = x => x) {
  const re = new RegExp(`\\\\(?:${name})(?![a-zA-Z])\\s*`);
  for (let n = 0, m; n < 40 && (m = re.exec(s)); n++) { const [x, j] = group(s, m.index + m[0].length); s = s.slice(0, m.index) + to(x) + s.slice(j); }
  return s;
}
const JOIN = /또는|그리고|이고|이면|이므로|따라서|때|에서|\bor\b|\band\b/;
function tidy(tex) {
  let s = String(tex ?? '').replace(/\\(?:left|right|[bB]igg?[lr]?|displaystyle|limits|nolimits|,|;|!|:|quad|qquad|enspace|thinspace)(?![a-zA-Z])/g, m => (/quad/.test(m) ? ' ; ' : ' ')).replace(/\\ |~|&/g, ' ')
    .replace(/\\[dt]frac/g, '\\frac').replace(/\\(?:cdot|times|ast)(?![a-zA-Z])|[×·]/g, '*').replace(/\\div(?![a-zA-Z])|÷/g, '/').replace(/[−–]/g, '-').replace(/\{,\}/g, '').replace(/(\d),(?=\d{3}(?!\d))/g, '$1')
    .replace(/\^\s*\{?\s*\\circ\s*\}?|°/g, ' @ ').replace(/\\%/g, ' % ').replace(/\\[lr]?vert(?![a-zA-Z])/g, '|').replace(/[πΠ]/g, '\\pi ').replace(/√/g, '\\sqrt ');
  s = s.replace(/²/g, '^2').replace(/³/g, '^3');
  s = unwrap(s, 'boxed|mathbf|boldsymbol|underline'); s = s.replace(/\\(?:textcolor|color)\s*\{[^{}]*\}/g, '');
  // 조합·순열: {}_7\mathrm{C}_3
  s = s.replace(/(?:\{\s*\})?_\s*(?:\{([^{}]+)\}|(\w))\s*(?:\\(?:mathrm|text|rm)\s*\{?\s*([CPH])\s*\}?|([CPH]))\s*_\s*(?:\{([^{}]+)\}|(\w))/g, (m, a, b, k, k2, c, d) => ` \\${{ C: 'nCr', P: 'nPr', H: 'nHr' }[k ?? k2]}{${a ?? b}}{${c ?? d}} `);
  s = s.replace(/\\binom/g, '\\nCr');
  return unwrap(s, 'text|textbf|mathrm|operatorname|rm', x => (JOIN.test(x) ? ' ; ' : /^\s*(?:sin|cos|tan|ln|log)\s*$/.test(x) ? `\\${x.trim()} ` : ` "${x.replace(/"/g, '').trim()}" `));
}

// 글 → 계산 함수. 돌려주는 것: { f(env), vars, dec(소수가 들었나), units }
function read(src, mixed = false) {
  const s = src, vars = new Set(), units = []; let i = 0, dec = -1;
  const ws = () => { while (/\s/.test(s[i] ?? '')) i++; }, at = re => { ws(); re.lastIndex = i; return re.exec(s); }, eat = re => { const m = at(re); if (m) i += m[0].length; return m; };
  const inner = x => { const r = read(x, mixed); r.vars.forEach(v => vars.add(v)); dec = Math.max(dec, r.dec); units.push(...r.units); return r.f; };
  const arg = () => { const [x, j] = group(s, i); i = j; return inner(x); };
  function expr() {
    let a = term();
    for (;;) { const l = a; if (eat(/\+/y)) { const r = term(); a = e => l(e) + r(e); } else if (eat(/-/y)) { const r = term(); a = e => l(e) - r(e); } else return a; }
  }
  const START = /[0-9.a-zA-Z(\[{]|\\(?!pm|mp|to|le|ge|ne|in\b)[a-zA-Z]/y;
  function term() {
    let a = sign();
    for (;;) {
      const l = a;
      if (eat(/\*/y)) { const r = sign(); a = e => l(e) * r(e); } else if (eat(/\//y)) { const r = sign(); a = e => l(e) / r(e); }
      else if (at(START)) { const r = power(); a = e => l(e) * r(e); } else return a;
    }
  }
  function sign() { if (eat(/-/y)) { const a = sign(); return e => -a(e); } if (eat(/\+/y)) return sign(); return power(); }
  function power() {
    let a = atom();
    for (;;) {
      const l = a, u = eat(/"([^"]*)"/y);
      if (u) { units.push(u[1] + (eat(/\^\s*\{?-?\d\}?/y)?.[0] ?? '').replace(/[{} ]/g, '')); continue; }   // 단위 (cm^2의 지수까지)
      if (eat(/@/y)) a = e => l(e) * Math.PI / 180;
      else if (eat(/%/y)) { if (mixed) continue; a = e => l(e) / 100; }
      else if (eat(/!/y)) a = e => fact(l(e));
      else if (eat(/\^/y)) { ws(); const r = arg(); a = e => { const b = l(e), n = r(e); return b < 0 && !Number.isInteger(n) ? NaN : b ** n; }; }
      else return a;
    }
  }
  function func(name) {
    let g = FN[name], pw = null;
    for (;;) { if (name === 'log' && eat(/_/y)) { ws(); const b = arg(); g = (v, e) => Math.log(v) / Math.log(b(e)); } else if (eat(/\^/y)) { ws(); pw = arg(); } else break; }
    let a;
    if (at(/[({]/y)) a = power();
    else { if (eat(/-/y)) no('부호'); a = power(); while (at(/[0-9a-zA-Z]|\\(?:pi|frac|sqrt|alpha|beta|theta|omega)(?![a-zA-Z])/y)) { const l = a, r = power(); a = e => l(e) * r(e); } }
    return e => { const v = g(a(e), e), n = pw?.(e); return pw ? (n > 0 ? v ** n : NaN) : v; };
  }
  function atom() {
    let m;
    if ((m = eat(/\d+(?:\.\d+)?|\.\d+/y))) {
      const v = +m[0]; if (m[0].includes('.')) dec = Math.max(dec, m[0].split('.')[1].length);
      if (/[\d.]/.test(s[i] ?? '')) no('숫자');
      const f = mixed && /^\d+$/.test(m[0]) && /^\s*\\frac\s*\{?\d+\}?\s*\{?\d+\}?/.exec(s.slice(i)); if (f) { const r = atom(); return e => v + r(e); }   // 대분수
      return () => v;
    }
    if (eat(/\(/y)) { const a = expr(); eat(/\)/y) ?? no('괄호'); return a; }
    if (eat(/\[/y)) { const a = expr(); eat(/\]/y) ?? no('괄호'); return a; }
    if (eat(/\|/y)) { const a = expr(); eat(/\|/y) ?? no('절댓값'); return e => Math.abs(a(e)); }
    if (at(/\{/y)) return arg();
    if ((m = eat(/\\([a-zA-Z]+)/y))) {
      const c = m[1];
      if (c === 'frac') { ws(); const a = arg(); ws(); const b = arg(); return e => a(e) / b(e); }
      if (c === 'sqrt') { const k = eat(/\[([^\]]+)\]/y), n = k ? inner(k[1]) : () => 2; ws(); const a = arg(); return e => { const v = a(e), q = n(e); return v < 0 && q % 2 ? -((-v) ** (1 / q)) : v ** (1 / q); }; }
      if (/^n[CPH]r$/.test(c)) { const a = arg(), b = arg(); return e => { let n = a(e); const r = b(e); if (c === 'nHr') n += r - 1; return r > n ? 0 : fact(n) / fact(n - r) / (c === 'nPr' ? 1 : fact(r)); }; }
      if (c === 'pi') return () => Math.PI;
      if (FN[c]) return func(c);
      if (/^(?:overline|angle|triangle)$/.test(c)) { ws(); const [x, j] = c === 'overline' ? group(s, i) : (n => (n ? [n[0], i + n[0].length] : no('이름')))(/^[A-Z]+/.exec(s.slice(i))); if (!/^[A-Z' ]+$/.test(x)) no('줄 친 것'); i = j; return name(`${c}${x}`); }
      if (GREEK.test(c)) return name(c);
      return no(c);
    }
    if ((m = eat(/[a-zA-Z]/y))) {
      const c = m[0];
      if (c === 'e' && !/^\s*_/.test(s.slice(i))) return () => Math.E;
      if (c === 'i' || c === 'd') no('허수·미분');                  // i²=-1, dx는 보통 글자처럼 셈하면 안 된다
      if (/[fghFGHPQVE]/.test(c) && /^\s*(?:_\s*(?:\w|\{[^{}]*\}))?\s*\(/.test(s.slice(i))) no('함수 이름');
      return name(c);
    }
    return no('모름');
  }
  function name(c) {
    if (/^\s*'/.test(s.slice(i))) no('프라임');
    if (eat(/_/y)) { ws(); const [x, j] = group(s, i); i = j; c += `_${x.replace(/[\s"]/g, '')}`; }
    vars.add(c); return e => e[c];
  }
  if (/^\s*e\s*$/.test(s)) no('이심률일 수도');
  const f = expr(); ws(); if (i < s.length) no('뒤에 남음');
  return { f, vars, dec, units };
}

// 식 하나를 "서로 같다"고 이은 것들로 나눈다: [{ sides:[글…], near:[≈인가…] }]
function chains(tex) {
  const s = tidy(tex), out = []; let cur = { sides: [''], near: [] }, d = 0, q = false;
  const flush = () => { out.push(cur); cur = { sides: [''], near: [] }; };
  for (let i = 0; i < s.length; i++) {
    const ch = s[i], rest = s.slice(i);
    if (ch === '"') q = !q;
    if (!q && !d) {
      const eq = /^(?:=|\\approx(?![a-zA-Z])|\\fallingdotseq|\\simeq|\\doteq|[≒≈])/.exec(rest);
      if (eq) { cur.sides.push(''); cur.near.push(eq[0] !== '='); i += eq[0].length - 1; continue; }
      const cut = /^(?:[;,<>≤≥≠→⇒∴∵]|\\(?:leq?|geq?|neq?|lt|gt|leqq|geqq|leqslant|geqslant|to|rightarrow|Rightarrow|Longrightarrow|longrightarrow|implies|iff|Leftrightarrow|leftrightarrow|therefore|because|mid|in|equiv|propto|sim|pm|mp|ldots|cdots|dots)(?![a-zA-Z]))/.exec(rest);
      if (cut) { if (/^\\(?:pm|mp|[lc]?dots|equiv|sim|propto)/.test(cut[0])) { cur.sides[cur.sides.length - 1] += cut[0]; } else flush(); i += cut[0].length - 1; continue; }
    }
    if (ch === '\\') { const m = /^\\(?:[a-zA-Z]+|.)/.exec(rest)[0]; cur.sides[cur.sides.length - 1] += m; i += m.length - 1; continue; }
    if (!q) { if ('{(['.includes(ch)) d++; else if ('})]'.includes(ch)) d = Math.max(0, d - 1); }
    cur.sides[cur.sides.length - 1] += ch;
  }
  flush(); return out;
}
const val = t => { try { const a = read(t), b = /\d\s*\\frac|%/.test(t) ? read(t, true) : null; return { ...a, alt: b?.f, round: /\\(?!frac)[a-z]/i.test(t) }; } catch { return null; } };
const PTS = [.73, 1.37, 2.19, .41, 1.83, 2.71, .97, 1.61].map((v, i) => v + i * .013);
const env = (vars, k) => Object.fromEntries([...vars].map((v, i) => [v, PTS[(i * 3 + k * 5) % 8] + k * .1]));
const far = (a, b, tol) => Math.abs(a - b) > tol * Math.max(Math.abs(a), Math.abs(b), 1e-12);
const plain = v => !v.round && v.dec < 0;
// 두 쪽이 다르면 [왼쪽 값, 오른쪽 값], 같거나 모르겠으면 null
function differ(L, R, near) {
  if (!L || !R) return null;
  if (L.units.length && R.units.length && L.units.join() !== R.units.join()) return null;   // 1시간 = 60분
  const n = L.vars.size, dec = Math.max(L.dec, R.dec);
  if (L.vars.has('I') || L.vars.has('E')) return null;            // 행렬 식: 수처럼 셈하면 안 된다
  if (n !== R.vars.size || [...L.vars].some(v => !R.vars.has(v))) return null;
  const bad = (f, g, e) => { const a = f(e), b = g(e); if (!Number.isFinite(a) || !Number.isFinite(b)) return null; return near ? far(a, b, .05) : !n && L.round !== R.round && (plain(L) || plain(R)) && Number.isInteger(L.round ? b : a) && !Number.isInteger(+(L.round ? a : b).toFixed(9)) ? far(a, b, .03) : dec >= 0 ? far(a, b, .01) && Math.abs(a - b) > .51 * 10 ** -Math.max(R.dec, 0) : Math.abs(a - b) > 1e-7 && far(a, b, 1e-8); };
  for (const f of [L.f, L.alt]) for (const g of [R.f, R.alt]) {
    if (!f || !g) continue;
    if ([0, 1, 2].slice(0, n ? 3 : 1).some(k => bad(f, g, env(L.vars, k)) !== true)) return null;
  }
  return n ? ['', ''] : [L.f({}), R.f({})];
}
const show = v => (typeof v === 'number' ? String(+v.toPrecision(8)) : v);
const rowsOf = tex => String(tex ?? '').replace(/\\(?:begin|end)\{(?:aligned|align\*?|gathered|split)\}/g, '').split(/\\\\(?:\[[^\]]*\])?/);
// 식 한 덩어리에서 틀린 등호: { left, right, a, b } 또는 null. prev: 바로 앞 줄 식 ("= 12"처럼 이어 쓴 줄 때문에)
export function wrongEqual(tex, prev = '') {
  if (/\\begin|\\(?:cancel|sum|int|lim|prod|overset|stackrel|bmod|pmod)(?![a-zA-Z])/.test(rowsOf(tex).join(' '))) return null;
  let tail = prev ? chains(rowsOf(prev).at(-1)).at(-1)?.sides.at(-1) ?? rowsOf(prev).at(-1) : '';
  for (const row of rowsOf(tex)) {
    let cs; try { cs = chains(row); } catch { tail = ''; continue; }
    for (const c of cs) {
      if (c.sides.length < 2) continue;
      let joined = false;
      if (!c.sides[0].trim()) { if (c !== cs[0] || !tail) continue; c.sides[0] = tail; joined = true; }
      const V = c.sides.map(val);
      for (let i = 0; i + 1 < V.length; i++) {
        if (V[i]?.vars.size && V.length < 3 && !joined) continue;        // 글자가 든 식 두 쪽뿐이면 항등식인지 방정식인지 모른다
        const d = differ(V[i], V[i + 1], c.near[i]);
        if (d) return { left: c.sides[i].trim(), right: c.sides[i + 1].trim(), a: show(d[0]), b: show(d[1]) };
      }
    }
    tail = cs.at(-1)?.sides.at(-1) ?? '';
  }
  return null;
}

// 문제 카드의 글: 태그를 떼고 $식$만 모은다
const mathIn = html => [...String(html ?? '').matchAll(/\$\$?([^$]+)\$\$?/g)].map(m => m[1]);
// 답(\boxed{x=3})을 문제에 나온 식에 넣어 본다. 안 맞으면 { eq, put }, 맞거나 모르겠으면 null
export function wrongRoot(card, tex) {
  if (!/\\boxed/.test(tex ?? '')) return null;
  const got = {};
  try {
    for (const row of rowsOf(tex)) for (const c of chains(row)) {
      const v = /^\s*([a-zA-Z])\s*$/.exec(c.sides[0])?.[1]; if (!v || c.sides.length < 2 || c.near.some(Boolean)) continue;
      const r = val(c.sides.at(-1)); if (!r || r.vars.size || !Number.isFinite(r.f({}))) return null;
      (got[v] ??= []).push(r.f({}));
    }
  } catch { return null; }
  const names = Object.keys(got); if (!names.length || (names.length > 1 && names.some(v => got[v].length > 1))) return null;
  for (const eq of mathIn(card)) for (const row of rowsOf(eq)) {
    let cs; try { cs = chains(row); } catch { continue; }
    for (const c of cs) {
      if (c.sides.length !== 2 || c.near[0]) continue;
      const [L, R] = c.sides.map(val); if (!L || !R || c.sides.some(s => /^\s*[a-zA-Z]\s*$/.test(s))) continue;      // "x=1에서" 같은 조건은 식이 아니다
      const vars = new Set([...L.vars, ...R.vars]); if (!vars.size || [...vars].some(v => !got[v])) continue;
      for (let k = 0; k < Math.max(...[...vars].map(v => got[v].length)); k++) {
        const e = Object.fromEntries([...vars].map(v => [v, got[v][k] ?? got[v][0]])), a = L.f(e), b = R.f(e);
        if (Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) > .02 * Math.max(1, Math.abs(a), Math.abs(b))) return { eq: row.trim(), put: Object.entries(e).map(([v, x]) => `${v}=${show(x)}`).join(', '), a: show(a), b: show(b) };
      }
    }
  }
  return null;
}

// 글에 나온 수: ["3", "-1", …]. 빼기표는 앞에 셈할 것이 없을 때만 그 수의 부호로 본다
const SUPS = '⁰¹²³⁴⁵⁶⁷⁸⁹', SUBS = '₀₁₂₃₄₅₆₇₈₉';
function numbers(t) {
  const s = String(t ?? '').replace(/<\/?(?:br|b|i|u|p|em|strong|span|div|h\d|[uo]l|li|su[bp]|t[rdh]|table)\b[^<>]*>/gi, ' ').replace(/\\[dt]?frac\s*(\d)\s*(\d)/g, ' $1 $2').replace(/\\[dt]?frac\s*\{/g, ' ').replace(/[⁰¹²³⁴-⁹]/g, c => `^${SUPS.indexOf(c)}`).replace(/[₀-₉]/g, c => `_${SUBS.indexOf(c)}`).replace(/[−–]/g, '-').replace(/\{,\}/g, '').replace(/(\d),(?=\d{3}(?!\d))/g, '$1')
    .replace(/\\(?:left|right|,|;|!|:|quad|displaystyle|[dt]?frac|le(?:q|qslant)?|ge(?:q|qslant)?|lt|gt|ne)(?![a-zA-Z])/g, m => (/^\\(?:le(?!ft)|ge|lt|gt|ne)/.test(m) ? '=' : ' '));
  return [...s.matchAll(/(-\s*)?(\d+(?:\.\d+)?)/g)].map(m => {
    const before = s.slice(0, m.index).replace(/[\s${]+$/, '').slice(-1);
    return (m[1] && !/[\w)\]}|가-힣'%°]/.test(before) ? '-' : '') + String(+m[2]);
  });
}
// 학생이 글로 쓴 문제의 수 가운데 문제 카드에서 사라지거나 부호가 바뀐 것들. 옮겨 적은 카드가 아닌 것 같으면 []
export function lostNumbers(asked, card) {
  const word = n => { const w = { 1: '한|하나|일', 2: '두|둘|이', 3: '세|셋|삼', 4: '네|넷|사', 5: '다섯|오', 6: '여섯|육', 7: '일곱|칠', 8: '여덟|팔', 9: '아홉|구', 10: '열|십' }[n]; return w && new RegExp(w).test(card); };
  const mine = numbers(String(asked ?? '').replace(/_\s*(?:\d+|\{[^{}]*\})|[₀-₉]/g, ' ').replace(/(?:[초중고대]|초등학교|중학교|고등학교|대학교?)\s*\d(?!\d)(?:학년)?|\d+\s*(?:번|학년|가지|단계|등급|줄|문제|분 안)|[①-⑤]|\(\d\)/g, ' ')), its = numbers(card);
  const bare = its.map(n => n.replace('-', '')), kept = mine.filter(n => bare.includes(n.replace('-', '')));
  if (!mine.length || /^\s*(?:<[^>]+>\s*)*예제/.test(card ?? '') || kept.length * 2 < mine.length) return [];
  return [...new Set(mine.filter(n => (!bare.includes(n.replace('-', '')) && !word(n)) || (n[0] === '-' && !its.includes(n))))];
}

// 수치 대입 표(table)의 계산 실수 검사: x=0.1, 0.01, 0.001에 f(x)=x^2+2x 등을 넣었을 때 소수점 자릿수·산술 오타를 잡아낸다.
// 증감표(↗/↘/+/-)나 설명 문장 표는 건드리지 않는다. 행 방향(1행이 x값)과 열 방향(1열이 x값) 모두 지원.
const stripCell = s => String(s ?? '').replace(/<[^>]+>/g, ' ').replace(/\$/g, '').replace(/^\s*(?:\\approx|≈|≒|=)\s*/, '').trim();
function parseCellNum(cell) {
  const s = stripCell(cell);
  if (!s || /[가-힣↗↘↑↓∞]|\\(?:infty|cdots|ldots|dots|text)/.test(s)) return null;
  const r = val(tidy(s));
  if (!r || r.vars.size) return null;
  const v = r.f({});
  if (!Number.isFinite(v)) return null;
  return { v, dec: r.dec, raw: s };
}
function checkNumericGrid(rows) {
  if (!Array.isArray(rows) || rows.length < 2 || !Array.isArray(rows[0]) || rows[0].length < 3) return null;
  const vMatch = /^\s*(\\[a-zA-Z]+|[a-zA-Z])\s*$/.exec(stripCell(rows[0][0]));
  if (!vMatch) return null;
  const varRaw = vMatch[1], varName = varRaw.startsWith('\\') ? varRaw.slice(1) : varRaw;
  if (varRaw.startsWith('\\') && !GREEK.test(varName)) return null;
  const xs = rows[0].slice(1).map(parseCellNum);
  if (xs.filter(Boolean).length < 2) return null;

  const fnVals = new Map();
  const subFns = expr => expr.replace(/([a-zA-Z])\s*\(\s*[a-zA-Z\\]+\s*\)/g, (m, fn) => (fnVals.has(fn) ? `u_${fn}` : m));
  const checkVal = (got, truth, xVal, hasTrig, fnExpr, envBase) => {
    const scale = Math.max(1, Math.abs(truth), Math.abs(got.v));
    const tol = got.dec >= 0 ? Math.max(2.5 * 10 ** -got.dec, 1e-6 * scale) : 0.51;
    if (Math.abs(got.v - truth) <= tol) return true;
    // 삼각함수 표에서 도(°) 기호 없이 30, 45, 60처럼 적었을 때의 오탐 방지
    if (hasTrig && Math.abs(xVal) >= 5 && fnExpr) {
      const degTruth = fnExpr.f({ ...envBase, [varName]: xVal * Math.PI / 180 });
      if (Number.isFinite(degTruth) && Math.abs(got.v - degTruth) <= tol) return true;
    }
    return false;
  };

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!Array.isArray(row) || row.length < 2) continue;
    const hdr = stripCell(row[0]);
    if (!hdr || /[가-힣]/.test(hdr)) continue;
    let fnName = '', exprStr = hdr;
    const def = /^([a-zA-Z])\s*(?:\(\s*[^()]+\s*\))?\s*=\s*(.+)$/.exec(hdr);
    if (def) { fnName = def[1]; exprStr = def[2].trim(); }
    const replaced = subFns(exprStr);
    const parsed = val(tidy(replaced));
    if (!parsed) continue;
    const allowedVars = new Set([varName, ...[...fnVals.keys()].map(k => `u_${k}`)]);
    if ([...parsed.vars].some(v => !allowedVars.has(v))) continue;
    const hasTrig = /\\(?:sin|cos|tan|sec|csc|cot)(?![a-zA-Z])/.test(tidy(replaced));

    const computed = [];
    for (let j = 0; j < xs.length; j++) {
      if (!xs[j]) { computed.push(null); continue; }
      const e = { [varName]: xs[j].v };
      let missing = false;
      for (const [k, arr] of fnVals) {
        if (parsed.vars.has(`u_${k}`)) {
          if (arr[j] == null) { missing = true; break; }
          e[`u_${k}`] = arr[j];
        }
      }
      if (missing) { computed.push(null); continue; }
      const truth = parsed.f(e);
      if (!Number.isFinite(truth)) { computed.push(null); continue; }
      computed.push(truth);
      const got = parseCellNum(row[j + 1]);
      if (!got) continue;
      if (!checkVal(got, truth, xs[j].v, hasTrig, parsed, e)) {
        return { label: hdr, at: `${varRaw}=${xs[j].raw}`, got: got.raw, want: show(truth) };
      }
    }
    if (fnName && computed.some(v => v != null)) fnVals.set(fnName, computed);
  }
  return null;
}
export function wrongTable(rows) {
  if (!Array.isArray(rows) || rows.length < 2) return null;
  const direct = checkNumericGrid(rows);
  if (direct) return direct;
  // 열 방향 표(1열이 x값, 1행이 함수 이름)도 검사
  const cols = rows[0]?.length || 0;
  if (cols >= 2 && rows.length >= 3 && rows.every(r => Array.isArray(r) && r.length === cols)) {
    const tr = Array.from({ length: cols }, (_, c) => rows.map(r => r[c]));
    return checkNumericGrid(tr);
  }
  return null;
}

// 수업 한 번을 지켜보는 검사관: 보내기 전에 명령을 하나씩 넣으면, 틀렸을 때만 { kind, note }(AI에게 다시 시킬 말)를 준다.
// 같은 것을 다시 보내오면 두 번째는 받아들인다: 일부러 보인 틀린 예이거나 이쪽이 잘못 읽은 것일 수 있다
export function checker(asked = '', comma = false) {     // comma: 소수점을 쉼표로 쓰는 말(3{,}5)
  const told = new Set(), ONPURPOSE = /틀[가-힣]|잘못|실수|오해|함정|안 [돼되]|아니|착각|모순|말이 안|≠|[✗✕❌⚠]|\b(?:mistakes?|wrong(?:ly)?|incorrect(?:ly)?|trap|not|errors?|erro|errad[oa]|equivocad[oa]|incorrect[oa]|falso|trampa|armadilha|cuidado|salah|keliru|bukan|jebakan)\b|間違|誤|ミス|注意|ではな|ではあり|錯|陷阱|不是|不等|(?<!\p{L})(?:sai|nhầm|lỗi|bẫy|không phải|não)(?!\p{L})/iu;
  let card = '', prev = '', before = '';
  const HID = '방금 보내려던 줄과 그 줄을 읽던 말은 학생이 보지도 듣지도 못했으니, "다시 계산하면" 같은 말 없이 바른 줄부터 자연스럽게 이어서 끝까지 한다. 이 메모 이야기는 하지 않는다.';
  const once = (kind, key, note) => (told.has(kind + key) ? null : (told.add(kind + key), { kind, note: `【학생은 못 보는 메모】 ${note} ${HID}` }));
  const dot = c => (comma ? JSON.parse(JSON.stringify(c).replace(/(\d)(?:\{,\}|,)(?=\d)/g, '$1.')) : c);
  return raw => {
    const c = /^(?:latex|speak|write|table)$/.test(raw?.cmd) ? dot(raw) : raw, text = String(c.text ?? c.html ?? Object.values(c.lines ?? {}).join(' ')); let r = null;
    if (c.cmd === 'problem') {
      const lost = lostNumbers(asked, text);
      if (lost.length) r = once('문제 옮기기', lost.join(), `학생이 낸 문제에 있는 ${lost.join(', ')}이(가) 방금 옮겨 적은 문제에서 빠지거나 바뀌었다. 학생의 글: ${JSON.stringify(asked.slice(0, 600))} 숫자와 부호를 하나도 빠뜨리지 말고 problem부터 다시 보내고, 풀이도 그 문제로 한다.`);
    } else if (c.cmd === 'table' && !ONPURPOSE.test(before)) {
      const badT = wrongTable(c.rows);
      if (badT) r = once('표 계산', `${badT.label}@${badT.at}`, `방금 보내려던 표(table)의 계산에 오타가 있다: ${badT.label}에서 ${badT.at}일 때 ${badT.got}(으)로 적었지만 실제 값은 ${badT.want}이다. 표 안의 모든 칸을 소수점 자릿수까지 정확히 다시 계산해 표부터 보내고 자연스럽게 이어서 끝까지 한다.`);
    } else if (['latex', 'speak', 'write'].includes(c.cmd) && !ONPURPOSE.test(`${text} ${c.tone === 'trap' ? '함정' : ''}`) && !(c.cmd === 'latex' && ONPURPOSE.test(before))) {
      const tex = c.cmd === 'latex' ? c.tex ?? c.latex : null, bad = tex != null ? wrongEqual(tex, prev) : mathIn(text).map(t => wrongEqual(t)).find(Boolean);
      if (bad) r = once('계산', `${bad.left}=${bad.right}`, `방금 보내려던 줄에 틀린 계산이 있다: ${bad.left} = ${bad.right}${bad.a !== '' ? ` (왼쪽은 ${bad.a}, 오른쪽은 ${bad.b})` : ' (전개하거나 묶은 것이 서로 다르다)'}. 바르게 계산해서 쓴다. 이미 칠판에 쓴 줄이나 이미 한 말까지 틀렸을 때만 학생에게 솔직하게 고쳐 준다. 네 계산이 맞다면 그대로 다시 보낸다.`);
      const root = !r && tex != null && wrongRoot(card, tex);
      if (root) r = once('검산', root.put, `답 ${root.put}을(를) 문제의 식 ${root.eq}에 넣으면 왼쪽은 ${root.a}, 오른쪽은 ${root.b}로 맞지 않는다. 앞에서 어느 줄이 틀렸는지 찾아 "넣어 보니 안 맞네요"처럼 학생에게 솔직하게 말하고, 그 줄부터 바르게 고쳐서 답까지 간다. 네 답이 맞다면 그대로 다시 보낸다.`);
    }
    if (r) return r;
    if (c.cmd === 'problem') card = text; else if (c.cmd === 'latex') prev = c.tex ?? c.latex ?? ''; else if (c.cmd === 'speak') before = text;
    return null;
  };
}

// 교재 위 필기 답(JSON 하나) 속의 틀린 계산: 다시 시킬 말, 없으면 ''. 첨삭은 학생이 틀리게 쓴 식을 옮겨 적으니 새로 쓰는 풀이 줄만 본다
export function wrongInBook(p, mode = 'explain') {
  const look = checker(), lines = (Array.isArray(p?.steps) ? p.steps : []).map(s => ({ cmd: 'latex', tex: String(s?.math_latex ?? '').replace(/^\$+|\$+$/g, ''), tone: /⚠|함정|실수/.test(`${s?.label}${s?.text}`) ? 'trap' : '' }));
  if (mode !== 'review') lines.push(...String(p?.solution ?? '').split('\n').map(text => ({ cmd: 'write', text })), ...(Array.isArray(p?.beats) ? p.beats : []).map(b => ({ cmd: 'speak', text: String(b?.say ?? '') })));
  for (const l of lines) { const r = look(l); if (r) return r.note.replace(/ 방금 보내려던 줄과.*$/s, ' 이 메모 이야기는 하지 말고, 같은 모양의 JSON 객체 하나로 답 전체를 다시 보낸다.'); }
  return '';
}
