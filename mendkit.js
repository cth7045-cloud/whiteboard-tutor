// 깨져 보이는 식·글·그림 고치기 (mendkit)
// 원칙: 조각 하나가 잘못됐다고 줄 전체를 망치지 않는다. 멀쩡한 식은 건드리지 않고, 틀린 자리만 고쳐서 그린다.
//  1. 식(TeX): KaTeX가 못 읽는 글자·명령·짝을 고쳐 다시 그린다. 끝내 안 되는 조각만 읽기 좋은 글자로 둔다.
//  2. 글 속의 $: 하나 빠지거나 남아도 뒤쪽 짝이 전부 어긋나지 않게 자리를 다시 찾는다.
//  3. 그림(SVG): 다른 겹에 있는 화살촉을 찾아 주고, 문법이 틀려도 그림이 통째로 사라지지 않게 하고, 겹친 이름표를 비킨다.
(function (root) {
  'use strict';

  // ── 1. 식 ────────────────────────────────────────────────────────────────
  // KaTeX(0.16.11)는 식에서는 읽는 글자도 \text{…} 안에서는 못 읽는 것이 있다. "(수직·나란)"의 · 하나, "(분모 ≠ 0)"의 ≠ 하나로 줄 전체가 코드로 나왔다
  const DUAL = { '·': '\\cdot', '≠': '\\neq', '∉': '\\notin', '∌': '\\not\\ni', '∑': '\\sum', '∏': '\\prod', '∐': '\\coprod', '∫': '\\int', '∬': '\\iint', '∭': '\\iiint', '∮': '\\oint', '∯': '\\oiint', '∰': '\\oiiint',
    '⋂': '\\bigcap', '⋃': '\\bigcup', '⋀': '\\bigwedge', '⋁': '\\bigvee', '⨁': '\\bigoplus', '⨂': '\\bigotimes', '⨀': '\\bigodot', '⟂': '\\perp', '⋮': '\\vdots', '≔': '\\coloneqq', '≕': '\\eqqcolon', '∷': '::', '≟': '\\stackrel{?}{=}', '≝': '\\stackrel{\\mathrm{def}}{=}',
    '‼': '!!', 'ℒ': '\\mathscr{L}', 'ℱ': '\\mathscr{F}', 'ℋ': '\\mathscr{H}', 'ℬ': '\\mathscr{B}', 'ℰ': '\\mathscr{E}', 'ℳ': '\\mathscr{M}', 'ℐ': '\\mathscr{I}', 'ℛ': '\\mathscr{R}', '⟦': '[\\![', '⟧': ']\\!]' };
  const MACROS = {
    '\\overarc': '\\overgroup{#1}', '\\wideparen': '\\overgroup{#1}', '\\overparen': '\\overgroup{#1}', '\\arc': '\\overgroup{#1}',
    '\\circled': '\\textcircled{#1}', '\\degreeCelsius': '^\\circ\\mathrm{C}', '\\celsius': '^\\circ\\mathrm{C}', '\\textcelsius': '{}^\\circ\\mathrm{C}', '\\ohm': '\\Omega', '\\micro': '\\mu',
    '\\SI': '#1\\,\\mathrm{#2}', '\\qty': '#1\\,\\mathrm{#2}', '\\si': '\\mathrm{#1}', '\\unit': '\\mathrm{#1}', '\\num': '#1',
    '\\abs': '\\left|#1\\right|', '\\norm': '\\left\\|#1\\right\\|', '\\dv': '\\frac{d#1}{d#2}', '\\pdv': '\\frac{\\partial #1}{\\partial #2}', '\\dd': '\\mathrm{d}#1',
    '\\sen': '\\operatorname{sen}', '\\sgn': '\\operatorname{sgn}', '\\lcm': '\\operatorname{lcm}', '\\arccot': '\\operatorname{arccot}', '\\sech': '\\operatorname{sech}', '\\csch': '\\operatorname{csch}', '\\rank': '\\operatorname{rank}', '\\Var': '\\operatorname{Var}',
    '\\mathds': '\\mathbb{#1}', '\\mathbbm': '\\mathbb{#1}', '\\cancelto': '\\cancel{#2}^{#1}', '\\parallelogram': '\\text{▱}', '\\qed': '\\square', '\\hfill': '\\quad', '\\hfil': '\\quad', '\\nCr': '{}_{#1}\\mathrm{C}_{#2}', '\\nPr': '{}_{#1}\\mathrm{P}_{#2}',
    '\\smallskip': '', '\\medskip': '', '\\bigskip': '', '\\noindent': '', '\\centering': '', '\\newpage': '', '\\par': '\\quad ',
  };
  for (const [c, m] of Object.entries(DUAL)) MACROS[c] = `\\TextOrMath{$${m}$}{${m}}`;

  const JUNK = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff\ufffd]/g;   // 눈에 안 보이는 글자
  const HAN = '가-힣ㄱ-ㅎㅏ-ㅣ\u3040-\u30ff\u3400-\u9fff';     // 식이 아니라 글인 글자 (한글, 가나, 한자)
  const COLORARG = /\\(?:textcolor|color|colorbox|cellcolor)\s*\{[^{}]*\}|\\fcolorbox\s*\{[^{}]*\}\s*\{[^{}]*\}/;
  const KEEP = new RegExp(COLORARG.source + '|\\\\[\\s\\S]|[%#]', 'g');
  // 그리기 전에 늘 하는 손질: %는 TeX에서 '여기부터 줄 끝까지 무시'라서 "10% = …"가 "10"만 남는다. 학생에게 보일 식의 %·#는 늘 글자다
  const WORDSUB = /_(max|min|net|tot|total|avg|ave|end|ext|eff|rel|air)(?![a-zA-Z])/g;   // v_max → 첫 글자만 아래첨자가 되지 않게 낱말 통째로
  const pre = t => String(t ?? '').replace(JUNK, '').replace(/\u00a0/g, ' ').replace(KEEP, m => (m === '%' ? '\\%' : m === '#' ? '\\#' : m)).replace(WORDSUB, '_{\\mathrm{$1}}');

  // \text{…} 묶음마다 속을 fn으로 바꾼다
  const TEXTCMD = /\\(?:text(?:bf|it|rm|sf|tt|normal|up|md)?|mbox|hbox|emph)(?![a-zA-Z])\s*\{/g;
  function groupEnd(t, i) {   // t[i]가 '{'일 때 짝 '}'의 자리 (없으면 -1)
    let d = 0;
    for (; i < t.length; i++) { if (t[i] === '\\') { i++; continue; } if (t[i] === '{') d++; else if (t[i] === '}' && !--d) return i; }
    return -1;
  }
  function eachText(t, fn) {
    let out = '', at = 0; TEXTCMD.lastIndex = 0;
    for (let m; (m = TEXTCMD.exec(t));) {
      const a = m.index + m[0].length, b = groupEnd(t, a - 1); if (b < 0) break;
      out += t.slice(at, a) + fn(t.slice(a, b)); at = b; TEXTCMD.lastIndex = b;
    }
    return out + t.slice(at);
  }
  // 글 묶음 안에 식이 그대로 들어간 것("\text{가속도 a_1}", "\text{양변 \times 2}")은 그 부분만 식으로 감싼다
  const TEXTFINE = /^\\(?:text\w*|mbox|hbox|emph|quad|qquad|space|enspace|thinspace|LaTeX|TeX|ldots|dots|textellipsis|S|P|pounds|copyright)$/;
  const INTEXT = /\\[a-zA-Z]+(?:\s*\{(?:[^{}]|\{[^{}]*\})*\})*(?:[_^](?:\{[^{}]*\}|\\[a-zA-Z]+|[^\s{}]))*|[A-Za-z0-9)\]]*(?:[_^](?:\{[^{}]*\}|\\[a-zA-Z]+|[^\s{}_^]))+|\\[\s\S]|[&_^]/g;
  const mendText = t => eachText(t, s => (s.split('$').length % 2 ? s : s.replace(/\$/g, '')).split(/(\$[^$]*\$)/).map((p, i) => (i % 2 ? p : p.replace(INTEXT, m =>
    /^\\[^a-zA-Z]/.test(m) ? m : TEXTFINE.test(/^\\[a-zA-Z]+/.exec(m)?.[0] || '') ? m : m === '&' ? '\\&' : m === '_' ? '\\_' : m === '^' ? '' : `$${m}$`))).join(''));

  // 괄호 짝 { } · \{ \} · \left \right · \begin \end 를 맞춘다. 여는 짝이 없으면 버리고, 닫는 짝이 없으면 그 묶음이 끝나는 곳에서 닫는다
  function balance(t) {
    const st = []; let out = '';
    const shut = e => (e.k === 'lit' ? (e.sys ? '' : '\\}') : e.k === 'left' ? '\\right.' : e.k === 'env' ? `\\end{${e.n}}` : '}');
    const unwind = j => { while (st.length > j) out += shut(st.pop()); };
    const last = (k, stop = '') => { for (let j = st.length - 1; j >= 0; j--) { if (st[j].k === k) return j; if (stop.includes(st[j].k)) return -1; } return -1; };
    for (let i = 0; i < t.length;) {
      const ch = t[i];
      if (ch === '\\') {
        const rest = t.slice(i), n = /^\\([a-zA-Z]+|[\s\S]?)/.exec(rest)[1];
        const env = /^\\(begin|end)\s*\{([^{}]*)\}/.exec(rest);
        if (env) {
          i += env[0].length;
          if (env[1] === 'begin') { st.push({ k: 'env', n: env[2] }); out += env[0]; continue; }
          const j = last('env'); if (j < 0) continue;
          unwind(j + 1); out += shut(st.pop()); continue;
        }
        if (n === 'left' || n === 'right') {
          const m = /^\\(?:left|right)\s*(\\[a-zA-Z]+|\\[\s\S]|[^\s\\{}])?/.exec(rest), d = m[1]; i += m[0].length;
          if (!d) continue;
          if (n === 'left') { st.push({ k: 'left' }); out += m[0]; continue; }
          const j = last('left', 'grp env'); if (j < 0) { out += d === '.' ? '' : d; continue; }
          unwind(j + 1); st.pop(); out += m[0]; continue;
        }
        if (n === '\\') while (st.at(-1)?.k === 'left') out += shut(st.pop());
        if (n === '{') st.push({ k: 'lit', sys: /^\\\{\s*\\begin/.test(rest) });
        else if (n === '}' && st.at(-1)?.k === 'lit') st.pop();
        out += '\\' + n; i += 1 + n.length; continue;
      }
      if (ch === '&') while (st.at(-1)?.k === 'left') out += shut(st.pop());
      if (ch === '{') st.push({ k: 'grp' });
      else if (ch === '}') {
        i++;
        if (st.at(-1)?.k === 'lit') { st.pop(); out += '\\}'; continue; }   // 집합 괄호 \{ 를 } 로 닫은 것
        const j = last('grp'); if (j < 0) continue;
        unwind(j + 1); st.pop(); out += '}'; continue;
      }
      out += ch; i++;
    }
    unwind(0);
    return out;
  }

  // 모르는 환경 이름 → 아는 것으로. 칸 표시(&)만 있고 환경이 없으면 aligned로 감싼다
  const ENV = { eqnarray: 'aligned', align: 'aligned', split: 'aligned', alignat: 'aligned', flalign: 'aligned', multline: 'gathered', gather: 'gathered', tabular: 'array', tabularx: 'array', numcases: 'cases', dcases: 'dcases' };
  const DROPENV = /\\(?:begin|end)\s*\{(?:equation|displaymath|math|center|itemize|enumerate|document|minipage|figure|table|proof|theorem)\*?\}(?:\[[^\]]*\])?/g;
  const KNOWNENV = /^(?:aligned|alignedat|gathered|cases|dcases|rcases|drcases|array|darray|subarray|smallmatrix|[pbvBV]?matrix\*?|CD)$/;
  function mendEnv(t) {
    t = t.replace(DROPENV, '').replace(/\\displaylines\s*\{/g, '\\begin{gathered}{').replace(/\\(?:label|ref|eqref|cite|vspace\*?|hspace\*)\s*\{[^{}]*\}/g, '').replace(/\\item\b/g, '\\\\ \\cdot\\ ');
    t = t.replace(/\\(begin|end)\s*\{([^{}]*)\}/g, (m, be, n) => { const k = ENV[n.replace(/\*$/, '')]; return KNOWNENV.test(n) ? m : k ? `\\${be}{${k}}` : ''; });
    if (/&\s*(=|\\[lg]eq?|<|>)\s*&/.test(t)) t = t.replace(/&\s*(=|\\[lg]eq?|<|>)\s*&/g, '&$1 ');
    if (!/\\begin/.test(t) && topSplit(t, /^&/).length > 1) t = `\\begin{aligned}${t}\\end{aligned}`;
    return t;
  }
  // 묶음({}, \left…\right, 환경) 밖에서 re에 맞는 자리마다 나눈다 → [{ t: 조각, sep: 그 앞의 구분 글자 }]
  function topSplit(t, re) {
    const out = []; let d = 0, at = 0, sep = '';
    for (let i = 0; i < t.length;) {
      const rest = t.slice(i);
      if (d === 0) { const m = re.exec(rest); if (m && m.index === 0 && m[0]) { out.push({ t: t.slice(at, i), sep }); sep = m[0]; i += m[0].length; at = i; continue; } }
      const c = /^\\([a-zA-Z]+|[\s\S]?)/.exec(rest);
      if (c) { if (/^(left|begin)$/.test(c[1]) || c[1] === '{') d++; else if (/^(right|end)$/.test(c[1]) || c[1] === '}') d--; i += c[0].length; if (/^(left|right)$/.test(c[1])) { const q = /^\s*(\\[a-zA-Z]+|\\[\s\S]|[\s\S])/.exec(t.slice(i)); if (q) i += q[0].length; } continue; }
      if (t[i] === '{') d++; else if (t[i] === '}') d--;
      i++;
    }
    out.push({ t: t.slice(at), sep });
    return out;
  }

  let R0 = null, S0 = null;   // KaTeX 원래 함수
  const withMacros = o => ({ strict: false, ...o, macros: { ...MACROS, ...(o?.macros || {}) } });
  const errOf = (t, o) => { try { S0(t, { ...withMacros(o), throwOnError: true }); return null; } catch (e) { return e; } };
  // 오류가 말해 주는 그 자리만 고친다. 고칠 게 없으면 null
  function fixOne(t, e) {
    const msg = String(e.rawMessage || e.message || ''), p = Number.isFinite(e.position) ? e.position : -1, len = Math.max(1, e.length || 1);
    const cut = (a, b, s = '') => t.slice(0, a) + s + t.slice(b);
    let m;
    if ((m = /Undefined control sequence: \\([a-zA-Z@]+)/.exec(msg))) return t.replace(new RegExp(`\\\\${m[1]}(?![a-zA-Z])`, 'g'), () => `\\mathrm{${m[1].replace(/@/g, '')}}`);
    if (/Double (super|sub)script/.test(msg) && p >= 0) return cut(p, p, '{}');
    if (/(No such environment|used only in display mode|valid only within)/.test(msg)) { const u = t.replace(/\\(?:begin|end)\s*\{[^{}]*\}/g, ''); return u === t ? null : u; }
    if (/end of input in a macro argument|Expected group/.test(msg)) { const at = p >= 0 && p < t.length && /Expected group/.test(msg) ? p + (/^[\^_]/.test(t.slice(p)) ? 1 : 0) : t.length; return at >= t.length || /Expected group after/.test(msg) ? cut(at, at, '{}') : cut(at, at, '{}'); }
    if (/Limit controls must follow/.test(msg)) return t.replace(/\\(?:no)?limits(?![a-zA-Z])/g, '');
    if (p < 0 || p >= t.length) return null;
    const cmd = /^\\(?:[a-zA-Z]+|[\s\S])/.exec(t.slice(p));
    return cut(p, p + (cmd ? cmd[0].length : len));   // 그 밖에는 걸린 글자 하나만 뺀다
  }
  // 고쳐서 그릴 수 있는 식을 돌려준다. 끝내 안 되면 null
  function mend(tex, o = {}) {
    let t = pre(tex);
    if (/(^|[^\\])\$/.test(t.replace(/\\(?:text\w*|mbox)\s*\{(?:[^{}]|\{[^{}]*\})*\}/g, ''))) t = splitMath(fixDollars(t)).map(s => (s.m ? s.t : s.t.trim() ? `\\text{${s.t}}` : s.t)).join('');   // 식 하나 자리에 "$x=1$ 이고 $y=2$"를 보낸 것
    if (!errOf(t, o)) return t;
    for (const f of [mendText, balance, mendEnv, balance]) { t = f(t); if (!errOf(t, o)) return t; }
    for (let i = 0; i < 30; i++) {
      const e = errOf(t, o); if (!e) return t.trim() ? t : null;
      const u = fixOne(t, e); if (u == null || u === t) return null;
      t = u;
    }
    return null;
  }
  // 줄·조각으로 나눠 되는 조각은 식으로, 안 되는 조각만 글자로
  function pieces(tex, o) {
    const body = pre(tex).replace(/\\(?:begin|end)\s*\{[^{}]*\}(?:\{[lcr|]*\})?/g, ' '), rows = [];
    for (const r of topSplit(balance(body), /^\\\\(?:\[[^\]]*\])?/)) {
      const row = r.t.replace(/(^|[^\\])&/g, '$1 ').trim(); if (!row) continue;
      const whole = mend(row, o); if (whole) { rows.push([{ m: whole }]); continue; }
      rows.push(topSplit(row, /^(?:\\q?quad(?![a-zA-Z])|\\[,;]|=|,)/).filter(x => (x.sep + x.t).trim()).map(x => { const s = (/^(=|,)/.test(x.sep) ? x.sep : '') + x.t, g = mend(s, o); return g ? { m: g } : { p: readable(s) }; }));
    }
    return rows;
  }
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // KaTeX의 render·renderToString을 감싼다: 화면의 모든 식(칠판·채팅·표·지도·교재)이 이 길을 지난다
  function install() {
    const K = root.katex; if (!K || K.__mend) return !!K;
    R0 = K.render.bind(K); S0 = K.renderToString.bind(K);
    const lax = o => o?.throwOnError === false;
    K.render = (tex, node, o = {}) => {
      const opt = withMacros(o), t = pre(tex);
      try { return R0(t, node, { ...opt, throwOnError: true }); } catch (e) { if (!lax(o)) throw e; }
      const good = mend(tex, o);
      if (good != null) return R0(good, node, { ...opt, throwOnError: false });
      node.textContent = '';
      const D = node.ownerDocument, rows = pieces(tex, o);
      rows.forEach((row, i) => {
        const line = D.createElement(o.displayMode ? 'div' : 'span'); line.className = 'mend-row';
        row.forEach(x => { const s = D.createElement('span'); if (x.m) R0(x.m, s, { ...opt, displayMode: false, throwOnError: false }); else s.textContent = x.p + ' '; line.append(s, ' '); });
        node.append(line); if (!o.displayMode && i < rows.length - 1) node.append(' ');
      });
    };
    K.renderToString = (tex, o = {}) => {
      const opt = withMacros(o);
      try { return S0(pre(tex), { ...opt, throwOnError: true }); } catch (e) { if (!lax(o)) throw e; }
      const good = mend(tex, o);
      if (good != null) return S0(good, { ...opt, throwOnError: false });
      return pieces(tex, o).map(row => `<span class="mend-row">${row.map(x => (x.m ? S0(x.m, { ...opt, displayMode: false, throwOnError: false }) : `<span>${esc(x.p)}</span>`)).join(' ')}</span>`).join(o.displayMode ? '<br>' : ' ');
    };
    K.__mend = true;
    return true;
  }

  // 식을 글자로 읽기 좋게: 그림 속 이름표, 레이저 이름표처럼 KaTeX를 쓸 수 없는 자리와 마지막 대비책
  const SYM = { alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'θ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
    Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω', times: '×', cdot: '·', div: '÷', pm: '±', mp: '∓', le: '≤', leq: '≤', leqslant: '≤', ge: '≥', geq: '≥', geqslant: '≥', ne: '≠', neq: '≠', approx: '≈', equiv: '≡', sim: '∼', cong: '≅', propto: '∝',
    infty: '∞', to: '→', rightarrow: '→', longrightarrow: '→', leftarrow: '←', Rightarrow: '⇒', implies: '⇒', Longrightarrow: '⇒', Leftrightarrow: '⇔', iff: '⇔', leftrightarrow: '↔', uparrow: '↑', downarrow: '↓', therefore: '∴', because: '∵', sum: 'Σ', prod: 'Π', int: '∫', partial: '∂', nabla: '∇', angle: '∠', triangle: '△', perp: '⊥', parallel: '∥',
    in: '∈', notin: '∉', subset: '⊂', subseteq: '⊆', supset: '⊃', cup: '∪', cap: '∩', emptyset: '∅', varnothing: '∅', forall: '∀', exists: '∃', cdots: '⋯', ldots: '…', dots: '…', vdots: '⋮', circ: '°', degree: '°', prime: '′', square: '□', bigstar: '★', star: '⋆', bullet: '•', quad: ' ', qquad: '  ', ell: 'ℓ', hbar: 'ℏ', Re: 'Re', Im: 'Im', mid: '|', vert: '|', Vert: '‖', langle: '⟨', rangle: '⟩', lbrace: '{', rbrace: '}' };
  const UP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '-': '⁻', '−': '⁻', '+': '⁺', '(': '⁽', ')': '⁾', n: 'ⁿ', x: 'ˣ', i: 'ⁱ', k: 'ᵏ', t: 'ᵗ', a: 'ᵃ', b: 'ᵇ', m: 'ᵐ', '°': '°', '′': '′' };
  const DN = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', '-': '₋', '+': '₊', n: 'ₙ', i: 'ᵢ', k: 'ₖ', x: 'ₓ', a: 'ₐ', e: 'ₑ', s: 'ₛ', t: 'ₜ', m: 'ₘ', r: 'ᵣ', p: 'ₚ', o: 'ₒ', j: 'ⱼ', h: 'ₕ', l: 'ₗ', u: 'ᵤ', v: 'ᵥ' };
  // x², Aⁿ, CO₂처럼 작은 글자로 바로 쓴 것은 손글씨 글꼴에 없어서 다른 글꼴로 굵게 튀어 보인다 → 보통 글자를 작게 쓰도록 put(글자, 아래인가)로 바꾼다. $…$ 안은 그대로 (2026-12-25)
  const TINY = /\$[^$]*\$|[²³¹⁰ⁱ⁴-⁾ⁿˣᵏᵐᵗᵃᵇ]+|[₀-₎ₐ-ₜᵢⱼᵣᵤᵥ]+/g;
  const tiny = (s, put = (t, low) => (low ? `<sub>${t}</sub>` : `<sup>${t}</sup>`)) => String(s ?? '').replace(TINY, m => (m[0] === '$' ? m : put(m.normalize('NFKC').replace(/−/g, '-'), /[₀-ₜᵢⱼᵣᵤᵥ]/.test(m))));
  // rich: 위·아래 첨자 글자가 흔한 글꼴에 없는 것(ₛ, ᵏ)은 표시(\u0004 아래 · \u0006 위 … \u0005)를 남겨 그림에서 작은 글자로 쓴다
  const PLAINUP = /^[0-9+\-−n°′()]*$/, PLAINDN = /^[0-9+\-]*$/;
  function readable(tex, rich = false) {
    const small = (s, T, sign) => (rich && !(sign === '_' ? PLAINDN : PLAINUP).test(s) ? `${sign === '_' ? '\u0004' : '\u0006'}${s}\u0005` : [...s].every(c => T[c]) ? [...s].map(c => T[c]).join('') : s.length === 1 || sign === '_' ? s : `^(${s})`);
    let t = pre(tex).replace(/\$/g, '').replace(/\\\\/g, ' ').replace(/\\(?:begin|end)\s*\{[^{}]*\}(?:\{[lcr|]*\})?/g, ' ').replace(/\\(?:left|right|big+|Big+|displaystyle|limits|nolimits)(?![a-zA-Z])\s*\.?/g, '').replace(/\\([{}%#&_$])/g, (m, c) => ({ '{': '\u0001', '}': '\u0002' }[c] || (c === '_' ? '\u0003' : c)));
    t = t.replace(/\\(?:operatorname|mathrm|mathbf|mathbb|mathcal|text\w*|mbox|boxed|bm|boldsymbol|mathit|ce|pu|overline|underline|widehat|hat|tilde|cancel|bar)\*?(?![a-zA-Z])\s*(?=\{)/g, '').replace(/\\(?:vec|overrightarrow)\s*\{([^{}]*)\}/g, '$1\u20d7');
    t = t.replace(/\\([a-zA-Z]+)/g, (m, n) => (n in SYM ? SYM[n] : /^(frac|dfrac|tfrac|cfrac|sqrt|binom)$/.test(n) ? m : ` ${n} `)).replace(/\\[,;:! ]/g, ' ');
    for (let i = 0; i < 8 && /[{}]/.test(t); i++) {
      t = t.replace(/\\[dtc]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, (m, a, b) => `${/[+\-− ]/.test(a.trim()) ? `(${a})` : a}/${/[+\-−*· ]/.test(b.trim()) || b.length > 2 ? `(${b})` : b}`)
        .replace(/\\sqrt\s*(?:\[([^\]]*)\])?\s*\{([^{}]*)\}/g, (m, n, a) => `${n ? small(n, UP) : ''}√${a.length > 1 ? `(${a})` : a}`).replace(/\\binom\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '($1 $2)')
        .replace(/\^\s*\{([^{}]*)\}/g, (m, a) => small(a.trim(), UP, '^')).replace(/_\s*\{([^{}]*)\}/g, (m, a) => small(a.trim(), DN, '_')).replace(/(^|[^a-zA-Z^_}\]])\{([^{}]*)\}/g, '$1$2');
    }
    return t.replace(/\^([0-9a-zA-Z°′α-ω])/g, (m, a) => (UP[a] || rich ? small(a, UP, '^') : m)).replace(/_([0-9a-zα-ω]|[A-Z](?=$|[^a-z]))/g, (m, a) => (rich || DN[a] ? small(a, DN, '_') : a)).replace(/_(?=[A-Z가-힣α-ω])/g, '').replace(/\\/g, '').replace(/[{}]/g, '').replace(/&/g, ' ')
      .replace(/\u0001/g, '{').replace(/\u0002/g, '}').replace(/\u0003/g, '_').replace(/[ \t]{2,}/g, ' ').replace(/ (?=[⁰¹²³⁴-⁹⁻ⁿ₀-₉ₙ),])/g, '').replace(/([(=+\-−]) (?=[a-z])/g, '$1').trim();
  }

  // ── 2. 글 속의 식 ($…$) ────────────────────────────────────────────────────
  const hanRe = new RegExp(`[${HAN}]`), CMD = /\\[a-zA-Z]+/g;
  const mathy = s => /[A-Za-z0-9\\∞π]/.test(s);
  // 짝이 맞는 { } 안의 한글(\frac{거리}{시간})은 식의 일부로 본다 → 길이는 그대로 두고 x로 가린다
  function masked(s) {
    let out = '';
    for (let i = 0; i < s.length; i++) {
      const e = s[i] === '{' && s[i - 1] !== '\\' ? groupEnd(s, i) : -1;
      if (e > 0) { out += s.slice(i, e + 1).replace(new RegExp(`[${HAN}]`, 'g'), 'x'); i = e; } else out += s[i];
    }
    return out;
  }
  const lead = s => s.slice(0, new RegExp(`^[^${HAN}]*`).exec(masked(s))[0].replace(/[\s,.:;!?·~]+$/, '').length);        // 앞쪽의 식처럼 보이는 부분
  const tail = s => s.slice(s.length - new RegExp(`[^${HAN}]*$`).exec(masked(s))[0].replace(/^[\s,.:;!?·~)\]]+/, '').length);
  const costText = s => 6 * (s.match(CMD) || []).length + 2 * (s.match(/[A-Za-z0-9)}]\s?[\^_][A-Za-z0-9{\\]/g) || []).length;
  function costMath(s) {
    if (!mathy(s)) return /[=<>+\-|(){}\[\]°′'%]/.test(s) ? 3 : 8;
    const u = s.replace(/\\(?:text\w*|mbox|mathrm|operatorname|ce|pu)\s*\{(?:[^{}]|\{[^{}]*\})*\}/g, ''), v = u.replace(/\{[^{}]*\}/g, '');
    const h = (v.match(new RegExp(`[${HAN}]`, 'g')) || []).length, gaps = (v.match(new RegExp(`[${HAN}][,.!?]?(?=\\s+[^\\s]*[${HAN}])`, 'g')) || []).length;
    return h + 4 * gaps + 3 * (v.match(new RegExp(`[${HAN}][.!?](?:\\s|$)`, 'g')) || []).length + ((u.match(new RegExp(`[${HAN}]`, 'g')) || []).length - h) * .2 + (/^\s*,|,\s*$/.test(s) ? 2 : 0);
  }
  // AI가 $ 하나를 빠뜨리거나 더 쓰면 그 뒤의 식과 글이 전부 뒤바뀐다("x가2로갈때…").
  // 어디에 $가 빠졌는지(글과 식의 경계), 어느 $가 남는지를 값이 가장 싼 쪽으로 고른다. 멀쩡한 줄은 그대로 나온다
  function fixLine(line) {
    const tk = [...line.matchAll(/(?<!\\)\$\$?/g)]; if (!tk.length) return line;
    const seg = []; let at = 0; for (const m of tk) { seg.push(line.slice(at, m.index)); at = m.index + m[0].length; } seg.push(line.slice(at));
    const INS = 3.5, DEL = 4;
    let best = [{ c: 0, o: [] }, null];                       // [글 상태, 식 상태]: 지금까지 드는 값과 나눈 조각들
    const put = (arr, s, x) => { if (!arr[s] || x.c < arr[s].c) arr[s] = x; };
    seg.forEach((g, i) => {
      const end = [null, null];                                  // 이 조각이 끝났을 때
      if (best[0]) {
        const b = best[0]; put(end, 0, { c: b.c + costText(g), o: [...b.o, [0, g]] });
        const q = tail(g), a = g.slice(0, g.length - q.length); if (mathy(q)) put(end, 1, { c: b.c + INS + costText(a) + costMath(q), o: [...b.o, [0, a], [1, q]] });
      }
      if (best[1]) {
        const b = best[1]; put(end, 1, { c: b.c + costMath(g), o: [...b.o, [1, g]] });
        const a = lead(g), q = g.slice(a.length); if (mathy(a)) put(end, 0, { c: b.c + INS + costMath(a) + costText(q), o: [...b.o, [1, a], [0, q]] });
      }
      if (i === seg.length - 1) { best = end; return; }
      const nx = [null, null], two = tk[i][0].length === 2;
      for (const s of [0, 1]) if (end[s]) {
        put(nx, 1 - s, { c: end[s].c, o: [...end[s].o, [2]] });
        put(nx, s, { c: end[s].c + (two ? 0 : DEL), o: two ? [...end[s].o, [2], [2]] : end[s].o });   // "$a$$b$"처럼 붙은 두 식의 경계이거나, 남는 $
      }
      best = nx;
    });
    if (!best[0]) return line.replace(/(?<!\\)\$/g, '');
    // 조각을 다시 잇는다: 같은 종류가 이어지면 합치고, 식은 $…$로
    let out = '', k = 0, buf = '';
    const flush = () => { if (k === 1 && buf.trim()) out += `$${buf.trim()}$`; else out += buf; buf = ''; };
    for (const [t, s] of best[0].o) { if (t === 2) { flush(); k = 2; continue; } if (t !== k) { flush(); k = t; } buf += s; }
    flush();
    return out;
  }
  // 식 속 글에 $가 또 든 것("$S=84 \\text{ (단, $a>0$)}$")은 안쪽 $가 바깥 식을 끊어 뒤에 } 가 글자로 남는다 → \\text{ (단, }a>0\\text{)} 처럼 풀어 쓴다
  function flatText(t) {
    if (!t.includes('$')) return t;
    let out = '', at = 0, m; TEXTCMD.lastIndex = 0;
    while ((m = TEXTCMD.exec(t))) {
      const e = groupEnd(t, m.index + m[0].length - 1), p = e > 0 ? t.slice(m.index + m[0].length, e).split(/(?<!\\)\$/) : []; if (p.length < 2) continue;
      let g = p.length % 2 ? p.map((x, i) => (i % 2 ? x.trim() + ' ' : x ? m[0] + x + '}' : '')).join('') : m[0] + p.join('') + '}';   // 짝이 안 맞는 $는 버린다
      if (/^\s*[_^]/.test(t.slice(e + 1))) g = `{${g}}`;
      out += t.slice(at, m.index) + g; at = TEXTCMD.lastIndex = e + 1;
    }
    TEXTCMD.lastIndex = 0;
    return out + t.slice(at);
  }
  const clean2 = s => flatText(s).replace(/\\\(([\s\S]*?)\\\)/g, (m, a) => `$${a.trim()}$`).replace(/\\\[([\s\S]*?)\\\]/g, (m, a) => `$$${a.trim()}$$`);
  // 앞에서부터 차례로 훑어 글과 식으로 나눈다 (KaTeX auto-render와 같은 방식) → [{ m: 0 글 | 1 $…$ | 2 $$…$$, t }]
  function splitMath(t) {
    const out = []; let i = 0, at = 0;
    while (i < t.length) {
      if (t[i] === '\\') { i += 2; continue; }
      if (t[i] !== '$') { i++; continue; }
      const d = t[i + 1] === '$' ? '$$' : '$'; let j = i + d.length;
      while (j < t.length && !t.startsWith(d, j)) j += t[j] === '\\' ? 2 : 1;
      if (j >= t.length) break;
      if (i > at) out.push({ m: 0, t: t.slice(at, i) });
      out.push({ m: d.length, t: t.slice(i + d.length, j) }); i = at = j + d.length;
    }
    if (at < t.length) out.push({ m: 0, t: t.slice(at) });
    return out;
  }
  function fixDollars(t) {
    t = clean2(String(t ?? ''));
    if (!t.includes('$')) return t;
    // 온전한 $$…$$ (안에 한글 문장이 없는 것)은 그대로 두고, 나머지를 줄마다 맞춘다
    return t.split(/((?<![\\$])\$\$(?!\$)[^$]+\$\$(?!\$))/).map((p, i) => (i % 2 && costMath(p.slice(2, -2)) < 12 ? p : p.split('\n').map(fixLine).join('\n'))).join('');
  }
  // $ 없이 쓴 LaTeX("높이: f(x_k) = \left(\frac{1}{2}k\right)^2")를 $로 감싼다. 괄호 { } 안의 한글(\frac{거리}{시간})에서는 끊지 않는다
  function wrapRun(s) {
    let out = '', at = 0;
    for (;;) {
      CMD.lastIndex = at; const m = CMD.exec(s); if (!m) break;
      let a = m.index; while (a > at && !new RegExp(`[${HAN}\\n$]`).test(s[a - 1])) a--;
      a += /^[\s:,.·•;~]*(?:(?:\(?\d{1,2}\)|[①-⑳⓪]|[-*•▶★※])\s+)?/.exec(s.slice(a))[0].length; if (a > m.index) a = m.index;
      let b = m.index;
      while (b < s.length) {
        if (s[b] === '\\') { b += 2; continue; }
        if (s[b] === '{') { const e = groupEnd(s, b); if (e > 0) { b = e + 1; continue; } }
        if (new RegExp(`[${HAN}\\n$]`).test(s[b])) break;
        b++;
      }
      b = Math.min(b, s.length);
      const run = s.slice(a, b), core = run.replace(/[\s,.;:·~]+$/, '');
      out += s.slice(at, a) + `$${core}$` + run.slice(core.length); at = b;
    }
    CMD.lastIndex = 0;
    return out + s.slice(at);
  }
  const ENVRE = /\\begin\{([a-zA-Z]+\*?)\}[\s\S]*?\\end\{\1\}/g;
  const onText = (t, f) => splitMath(t).map(s => (s.m ? '$'.repeat(s.m) + s.t + '$'.repeat(s.m) : f(s.t))).join('');
  // $ 없이 쓴 짧은 식: "정지마찰력 f_s를", "(x-1)^2 앞의", "y=x^2+1에서" → 식으로 (my_file.js·주소·낱말은 그대로)
  const SUBRE = /(?:[A-Za-z]_(?:\{[^{}]{1,10}\}|max|min|net|tot|avg|end|[A-Za-z0-9])|(?:[A-Za-z]|\d{1,4}|\))\^(?:\{[^{}]{1,10}\}|-?\d{1,3}|-?[A-Za-z]))(?![A-Za-z0-9])/;
  const wrapSub = s => s.replace(/(?<![\w\\\/.@:&#])[-(]{0,2}[A-Za-z0-9](?:[\w+\-=()^{}*|'≤≥]|[<>](?=[\d=-]))*(?![\w@\/\\]|[.:]\w)/g, m => {
    if (!/[_^]/.test(m) || !SUBRE.test(m)) return m;
    let core = m.replace(/[-+=*|(]+$/, ''); while (core.endsWith(')') && !evenParens(core)) core = core.slice(0, -1);
    const lead = evenParens(core) ? '' : (/^[-(]+/.exec(core) || [''])[0], body = core.slice(lead.length);
    if (!evenParens(body) || !evenBraces(body) || !SUBRE.test(body)) return m;
    if ((body.replace(/_(?:max|min|net|tot|avg|end)(?![A-Za-z])/g, '').match(/[A-Za-z]{4,}|__/g) || []).length) return m;
    return `${lead}$${body.replace(/([_^])(-\w+|\d{2,})/g, '$1{$2}').replace(/(?<![A-Za-z\\])(log|ln|sin|cos|tan)(?=[_^(])/g, '\\$1')}$${m.slice(core.length)}`;
  });
  const wrapBare = t => onText(onText(onText(String(t ?? ''), s => s.replace(ENVRE, m => `$$${m}$$`)), wrapRun), wrapSub);
  // 식 하나의 { } 짝이 안 맞으면 auto-render가 끝을 못 찾아 그 뒤 글까지 전부 코드로 남긴다 → 미리 맞춘다
  const evenBraces = s => { let d = 0; for (let i = 0; i < s.length; i++) { if (s[i] === '\\') i++; else if (s[i] === '{') d++; else if (s[i] === '}' && --d < 0) return false; } return d === 0; };
  const sealed = t => splitMath(t).map(s => (s.m ? '$'.repeat(s.m) + (evenBraces(s.t) ? s.t : balance(s.t)) + '$'.repeat(s.m) : s.t)).join('');
  // "$x가 5$로"처럼 조사까지 식 안에 넣은 것: 조사는 글로 뺀다 → "$x$가 $5$로"
  const JOSA = /(?<=[A-Za-z0-9}')\]])(?:은|는|이|가|을|를|와|과|의|에서|에|으로|로|도|이고|이면)(?=\s+[-(\\A-Za-z0-9])/g;
  const outJosa = t => splitMath(t).map(s => {
    if (!s.m) return s.t; const q = '$'.repeat(s.m); if (s.m > 1 || !hanRe.test(s.t) || s.t.includes('\\begin')) return q + s.t + q;
    return q + s.t.replace(JOSA, (m, at) => (evenBraces(s.t.slice(0, at)) ? `$${m}$` : m)).replace(/\$\s+(?=[-(\\A-Za-z0-9])/g, ' $') + q;
  }).join('');
  // 영어처럼 로마 글자로 쓰는 말은 낱말과 식의 글자가 같아서, 위의 고치기가 글까지 식으로 본다
  // → 낱말을 잠깐 한글 표(ㅉ으로 시작하는 두 글자)로 가려 놓고 고친 뒤 되돌린다. 한국어·일본어·중국어 화면에서는 하지 않는다
  const LATIN = root.LangKit && root.LangKit.now !== 'ko' && !root.LangKit.lang.cjk, V0 = 0xc9dc, VN = 580;
  const WORDRE = /(?<![\\\p{L}\p{M}_^])(?<!\\(?:begin|end|operatorname|mathrm|(?:text)?color(?:box)?)\*?\s*\{)[\p{L}\p{M}]{2,}(?:['’][\p{L}\p{M}]+)*/gu;
  const MATHY = /^(?:a?(?:sin|cos|tan)h?|arc\w+|sen|tg|cot|sec|csc|log|ln|lim|max|min|det|exp|gcd|lcm|mod|dim|ker|[A-Z]+|abc|xyz|ab[xy]|[ab]xy|[\u0370-\u03ff]+)$/, SHORT = /^(?:is|of|to|in|so|we|if|it|at|on|an|as|be|by|do|me|my|no|or|up|us|go|de|la|el|en|es|un|su|se|lo|al|si|di|ke|da|em|um|os|ao|na|ou|te|tu|ya)$/i;
  const isWord = w => (/[^\x00-\x7f]/.test(w) && !/^[\u0370-\u03ff]+$/.test(w)) || (w.length > 2 ? !MATHY.test(w) && /[aeiouy]/i.test(w) : SHORT.test(w));
  function veiled(t, f) {
    if (!LATIN) return f(t);
    const W = [], s = t.replace(WORDRE, w => (isWord(w) ? String.fromCharCode(V0 + (W.push(w) - 1) % VN, V0 + Math.floor((W.length - 1) / VN)) + '쯯'.repeat(Math.max(0, Math.ceil(w.length / 2) - 2)) : w));
    return f(s).replace(/([\uc9dc-\ucc1f])([\uc9dc-\ucc1f])쯯*/g, (m, a, b) => W[a.charCodeAt(0) - V0 + (b.charCodeAt(0) - V0) * VN] ?? m);
  }
  const ENT = { lt: '<', gt: '>', amp: '&', nbsp: ' ', quot: '"', apos: "'", '#39': "'", times: '×', middot: '·', deg: '°', le: '≤', ge: '≥', ne: '≠', minus: '−', plusmn: '±', divide: '÷', approx: '≈', infin: '∞', rarr: '→', larr: '←', harr: '↔', sup2: '²', sup3: '³' };
  const unentOnce = s => String(s ?? '').replace(/&([a-zA-Z]+|#\d+|#x[0-9a-fA-F]+);/g, (m, n) => {
    const k = n.toLowerCase();
    if (k in ENT) return ENT[k];
    if (n[0] === '#') { const cp = k[1] === 'x' ? parseInt(n.slice(2), 16) : parseInt(n.slice(1), 10); return cp >= 32 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m; }
    return m;
  });
  const unent = s => { const a = unentOnce(s); return /&[a-z#]/i.test(a) ? unentOnce(a) : a; };
  const text = t => veiled(unent(String(t ?? '').replace(JUNK, '')), s => sealed(wrapBare(outJosa(fixDollars(s)))));

  // 칠판 글(HTML): 태그가 아닌 < 는 글자다. "$a<b$"의 "<b"가 태그로 읽혀 식 뒤쪽이 통째로 사라지던 것
  const TAG = /<\/?(?:b|i|u|em|strong|br|hr|ul|ol|li|h[1-6]|p|span|sub|sup|div|font|small|big|mark|code|pre|table|thead|tbody|tr|td|th|a|img|center|s|del|ins|blockquote|svg|script|style)(?:\s+[a-zA-Z-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>$]+))?)*\s*\/?>/gi;
  function html(h) {
    h = clean2(String(h ?? '').replace(JUNK, ''));
    // 식 안에 태그를 섞어 쓴 것($x<sub>2</sub>$)은 식 문법으로
    h = h.replace(/\$[^$]+\$/g, m => (!hanRe.test(m) && /<\/?(?:sub|sup|b|i|em|strong|br|span)\b/i.test(m) ? m.replace(/<sub>(.*?)<\/sub>/gi, '_{$1}').replace(/<sup>(.*?)<\/sup>/gi, '^{$1}').replace(TAG, x => (/^<br/i.test(x) ? ' \\\\ ' : '')) : m));
    let out = '', at = 0; TAG.lastIndex = 0;
    const part = s => (s ? esc(text(unent(s)).replace(/\(\s*\$([^$\n]+)\$\s*\)/g, (m, a) => (evenParens(a) ? `$(${a})$` : m))).replace(/&quot;/g, '"') : '');   // ($a>0$) → $(a>0)$: '(' 만 줄 끝에 남지 않게
    for (const m of h.matchAll(TAG)) { out += part(h.slice(at, m.index)) + m[0]; at = m.index + m[0].length; }
    return out + part(h.slice(at));
  }
  const evenParens = s => { let d = 0; for (const c of s) { if (c === '(') d++; else if (c === ')' && --d < 0) return false; } return !d; };

  // ── 3. 그림(SVG) ──────────────────────────────────────────────────────────
  // 칠판 그림은 안전하게 <img>로 넣고, 덧그린 겹도 저마다 <img>다. 그래서 한 겹의 url(#화살촉)은 다른 겹에 있는 <marker>를 못 찾고,
  // XML 문법이 조금만 틀려도("θ < 90°", 안 닫은 태그) 그림이 통째로 안 나온다 → 넣기 전에 여기서 고친다
  const NS = 'http://www.w3.org/2000/svg';
  function parseSvg(raw, vb) {
    let s = String(raw ?? '').replace(JUNK, '').replace(/^\s*```\w*|```\s*$/g, '').replace(/<\?xml[\s\S]*?\?>|<!DOCTYPE[^>]*>/gi, '').trim();
    const i = s.search(/<svg\b/i); s = i >= 0 ? s.slice(i) : `<svg xmlns='${NS}'${vb ? ` viewBox='${vb}'` : ''}>${s}</svg>`;
    s = s.replace(/^<svg(?![^>]*\sxmlns\s*=)/i, `<svg xmlns='${NS}'`);
    const P = new root.DOMParser(), d = P.parseFromString(s, 'image/svg+xml');
    if (/^svg$/i.test(d.documentElement?.nodeName) && !d.getElementsByTagName('parsererror').length) return d.documentElement;
    return P.parseFromString(s, 'text/html').querySelector('svg');   // HTML 방식은 틀린 문법도 눈감아 준다
  }
  const mk = (o, tag, at = {}) => { const n = o.ownerDocument.createElementNS(NS, tag); for (const k in at) n.setAttribute(k, at[k]); return n; };
  const styleOf = (n, k) => { for (; n && n.getAttribute; n = n.parentNode) { const m = new RegExp(`(?:^|;)\\s*${k}\\s*:\\s*([^;]+)`).exec(n.getAttribute('style') || ''), v = m ? m[1].trim() : n.getAttribute(k); if (v && v !== 'inherit') return v; } return ''; };
  const defsOf = el => { let d = [...el.children].find(n => n.nodeName === 'defs'); if (!d) { d = mk(el, 'defs'); el.insertBefore(d, el.firstChild); } return d; };
  const byId = (el, id) => [...el.querySelectorAll('[id]')].find(n => n.getAttribute('id') === id);
  const REF = /url\(\s*['"]?#([^'")]+)['"]?\s*\)/g, INKC = '#1f2a44';
  function mendRefs(el, others) {
    for (let round = 0; round < 3; round++) for (const n of [...el.querySelectorAll('*')]) for (const a of [...n.attributes]) {
      const ids = [...a.value.matchAll(REF)].map(m => m[1]); if (/^(xlink:)?href$/.test(a.name) && a.value[0] === '#') ids.push(a.value.slice(1));
      for (const id of ids) if (!byId(el, id)) for (const o of others) { const f = byId(o, id); if (f) { defsOf(el).append(el.ownerDocument.importNode(f, true)); break; } }
    }
    // 화살촉: 끝내 못 찾으면 그 선의 색으로 새로 만든다. 선 색을 따라가는 촉(context-stroke)은 옛 브라우저에서 까맣거나 안 보여서 색을 박아 준다
    const own = (n, k, col, start) => {
      const id = `mk-${start ? 's' : 'e'}-${col.replace(/[^a-z0-9]/gi, '')}`;
      if (!byId(el, id)) { const m = mk(el, 'marker', { id, viewBox: '0 0 10 10', refX: start ? 1.6 : 8.4, refY: 5, markerWidth: 5.4, markerHeight: 5.4, orient: 'auto' }); m.append(mk(el, 'path', { d: start ? 'M10 0.6L0 5L10 9.4Z' : 'M0 0.6L10 5L0 9.4Z', fill: col, stroke: 'none' })); defsOf(el).append(m); }
      if (n.getAttribute('style')) n.setAttribute('style', n.getAttribute('style').replace(new RegExp(`${k}\\s*:[^;]*;?`), ''));
      n.setAttribute(k, `url(#${id})`);
    };
    for (const n of el.querySelectorAll('line, path, polyline, polygon')) for (const k of ['marker-start', 'marker-mid', 'marker-end']) {
      const v = n.getAttribute(k) || new RegExp(`${k}\\s*:\\s*([^;]+)`).exec(n.getAttribute('style') || '')?.[1]; if (!v || v === 'none') continue;
      const id = [...v.matchAll(REF)][0]?.[1], f = id && byId(el, id), col = styleOf(n, 'stroke') || INKC;
      if (!f || !f.childNodes.length) { own(n, k, col, k === 'marker-start'); continue; }
      if (/context-(stroke|fill)/.test(f.outerHTML)) {
        const nid = `${id}-${col.replace(/[^a-z0-9]/gi, '')}`;
        if (!byId(el, nid)) { const c = f.cloneNode(true); c.setAttribute('id', nid); for (const x of [c, ...c.querySelectorAll('*')]) for (const a of [...x.attributes]) if (/context-/.test(a.value)) x.setAttribute(a.name, a.value.replace(/context-(stroke|fill)/g, col)); f.after(c); }
        n.setAttribute(k, `url(#${nid})`);
      }
    }
    for (const n of el.querySelectorAll('*')) for (const k of ['fill', 'stroke', 'filter', 'clip-path', 'mask']) {   // 없는 무늬·그림자를 가리키면 도형이 까맣게 되거나 사라진다
      const id = [...(n.getAttribute(k) || '').matchAll(REF)][0]?.[1]; if (id && !byId(el, id)) k === 'fill' ? n.setAttribute(k, 'none') : k === 'stroke' ? n.setAttribute(k, INKC) : n.removeAttribute(k);
    }
    if (el.querySelector('[class]') && !el.querySelector('style')) for (const o of others) for (const s of o.querySelectorAll('style')) defsOf(el).append(el.ownerDocument.importNode(s, true));
  }

  // 글자 폭 어림 (글꼴을 재지 않고): 글자 크기 1일 때
  const WIDE = c => (/[\u0300-\u036f\u20d0-\u20ff]/.test(c) ? 0 : /[가-힣ㄱ-ㅣ①-⑳\u3040-\u30ff\u3400-\u9fff]/.test(c) ? .96 : /[⁰¹²³⁴-⁾ⁿ₀-₎ₐ-ₜˣᵏᵃᵇᵐᵗ]/.test(c) ? .36 : /[ilj.,:;'′|!]/.test(c) ? .28 : /[\s()[\]tfr\-·°]/.test(c) ? .34 : /[A-Zmw×=+<>≤≥≠−→⇒%]/.test(c) ? .66 : .52);
  const wide = (s, fs = 1) => [...String(s)].reduce((a, c) => a + WIDE(c), 0) * fs;
  // transform을 곱해 간다 [a b c d e f]
  const mul = (p, q) => [p[0] * q[0] + p[2] * q[1], p[1] * q[0] + p[3] * q[1], p[0] * q[2] + p[2] * q[3], p[1] * q[2] + p[3] * q[3], p[0] * q[4] + p[2] * q[5] + p[4], p[1] * q[4] + p[3] * q[5] + p[5]];
  function ctm(n, top) {
    let m = [1, 0, 0, 1, 0, 0];
    for (; n && n !== top && n.getAttribute; n = n.parentNode) {
      let t = [1, 0, 0, 1, 0, 0];
      for (const [, f, a] of (n.getAttribute('transform') || '').matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
        const v = a.trim().split(/[\s,]+/).map(Number), r = (v[0] || 0) * Math.PI / 180;
        t = mul(t, f === 'translate' ? [1, 0, 0, 1, v[0] || 0, v[1] || 0] : f === 'scale' ? [v[0], 0, 0, v[1] ?? v[0], 0, 0] : f === 'matrix' && v.length === 6 ? v
          : f === 'rotate' ? mul(mul([1, 0, 0, 1, v[1] || 0, v[2] || 0], [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]), [1, 0, 0, 1, -(v[1] || 0), -(v[2] || 0)]) : f === 'skewX' ? [1, 0, Math.tan(r), 1, 0, 0] : f === 'skewY' ? [1, Math.tan(r), 0, 1, 0, 0] : [1, 0, 0, 1, 0, 0]);
      }
      m = mul(t, m);
    }
    return m;
  }
  const at = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const num = (n, k, d = 0) => { const v = parseFloat(n.getAttribute(k)); return Number.isFinite(v) ? v : d; };
  // 선·도형의 테두리를 점들로 (이름표가 선에 깔리는지 보려고)
  function outline(n) {
    const t = n.nodeName.toLowerCase(), P = [];
    const ell = (cx, cy, rx, ry, a0 = 0, a1 = Math.PI * 2) => { const k = Math.max(8, Math.ceil(Math.abs(a1 - a0) * Math.max(rx, ry) / 3)); for (let i = 0; i <= k; i++) { const a = a0 + (a1 - a0) * i / k; P.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]); } };
    if (t === 'line') return [[[num(n, 'x1'), num(n, 'y1')], [num(n, 'x2'), num(n, 'y2')]]];
    if (t === 'rect') { const x = num(n, 'x'), y = num(n, 'y'), w = num(n, 'width'), h = num(n, 'height'); return [[[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]]; }
    if (t === 'circle') { ell(num(n, 'cx'), num(n, 'cy'), num(n, 'r'), num(n, 'r')); return [P]; }
    if (t === 'ellipse') { ell(num(n, 'cx'), num(n, 'cy'), num(n, 'rx'), num(n, 'ry')); return [P]; }
    if (t === 'polyline' || t === 'polygon') { const v = (n.getAttribute('points') || '').match(/-?\d*\.?\d+(?:e-?\d+)?/gi)?.map(Number) || []; for (let i = 0; i + 1 < v.length; i += 2) P.push([v[i], v[i + 1]]); if (t === 'polygon' && P.length) P.push(P[0]); return [P]; }
    if (t !== 'path') return [];
    const tk = (n.getAttribute('d') || '').match(/[a-z]|-?\d*\.?\d+(?:e-?\d+)?/gi) || [], out = []; let i = 0, c = '', x = 0, y = 0, sx = 0, sy = 0, cur = [], px = 0, py = 0;
    const g = () => parseFloat(tk[i++]);
    for (let guard = 0; i < tk.length && guard < 4000; guard++) {
      if (/[a-z]/i.test(tk[i])) c = tk[i++]; else if (!c) break;
      const r = c >= 'a', ox = r ? x : 0, oy = r ? y : 0, C = c.toUpperCase();
      if (C === 'Z') { cur.push([sx, sy]); x = sx; y = sy; c = ''; continue; }
      if (C === 'M') { if (cur.length > 1) out.push(cur); x = sx = ox + g(); y = sy = oy + g(); cur = [[x, y]]; c = r ? 'l' : 'L'; }
      else if (C === 'L' || C === 'T') { x = ox + g(); y = oy + g(); cur.push([x, y]); }
      else if (C === 'H') { x = ox + g(); cur.push([x, y]); } else if (C === 'V') { y = oy + g(); cur.push([x, y]); }
      else if (C === 'C' || C === 'S' || C === 'Q') {
        const q = C === 'Q', a = C === 'S' ? [2 * x - px, 2 * y - py] : [ox + g(), oy + g()], b = q ? a : [ox + g(), oy + g()], e = [ox + g(), oy + g()];
        for (let k = 1; k <= 12; k++) { const u = k / 12, v = 1 - u; cur.push(q ? [v * v * x + 2 * v * u * a[0] + u * u * e[0], v * v * y + 2 * v * u * a[1] + u * u * e[1]] : [v ** 3 * x + 3 * v * v * u * a[0] + 3 * v * u * u * b[0] + u ** 3 * e[0], v ** 3 * y + 3 * v * v * u * a[1] + 3 * v * u * u * b[1] + u ** 3 * e[1]]); }
        [px, py] = b; [x, y] = e;
      } else if (C === 'A') {
        let rx = Math.abs(g()), ry = Math.abs(g()); g(); const big = g(), sw = g(), ex = ox + g(), ey = oy + g(), dx = (x - ex) / 2, dy = (y - ey) / 2;
        if (rx && ry && (dx || dy)) {
          const L = dx * dx / rx / rx + dy * dy / ry / ry; if (L > 1) { rx *= Math.sqrt(L); ry *= Math.sqrt(L); }
          const k = (big === sw ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * dy * dy - ry * ry * dx * dx) / (rx * rx * dy * dy + ry * ry * dx * dx))), u = k * rx * dy / ry, v = -k * ry * dx / rx, a0 = Math.atan2((dy - v) / ry, (dx - u) / rx);
          let d = Math.atan2((-dy - v) / ry, (-dx - u) / rx) - a0; if (sw && d < 0) d += 2 * Math.PI; if (!sw && d > 0) d -= 2 * Math.PI;
          const keep = P.length; ell(u + (x + ex) / 2, v + (y + ey) / 2, rx, ry, a0, a0 + d); cur.push(...P.slice(keep));
        }
        x = ex; y = ey; cur.push([x, y]);
      } else break;
      if (!/[CS]/.test(C)) { px = x; py = y; }
      if (!Number.isFinite(x + y)) break;
    }
    if (cur.length > 1) out.push(cur);
    return out;
  }
  const hidden = n => !!n.closest?.('defs, marker, clipPath, mask, pattern, symbol');
  function inkOf(el) {   // 선이 지나가는 점들 (3칸 간격)
    const pts = [];
    for (const n of el.querySelectorAll('line, rect, circle, ellipse, polyline, polygon, path')) {
      if (hidden(n) || !styleOf(n, 'stroke') || styleOf(n, 'stroke') === 'none' || parseFloat(styleOf(n, 'opacity') || 1) * parseFloat(styleOf(n, 'stroke-opacity') || 1) < .3) continue;
      const m = ctm(n, el);
      for (const pl of outline(n)) for (let i = 0; i + 1 < pl.length; i++) {
        const a = at(m, ...pl[i]), b = at(m, ...pl[i + 1]), k = Math.min(400, Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3)));
        for (let q = 0; q < k; q++) pts.push([a[0] + (b[0] - a[0]) * q / k, a[1] + (b[1] - a[1]) * q / k]);
      }
    }
    return pts;
  }
  function labelsOf(el) {
    const out = [];
    for (const n of el.querySelectorAll('text')) {
      if (hidden(n) || !n.textContent.trim()) continue;
      const m = ctm(n, el), fs = parseFloat(styleOf(n, 'font-size')) || 16, spans = [...n.querySelectorAll('tspan')], multi = spans.some((s, i) => i && (s.hasAttribute('x') || Math.abs(num(s, 'dy')) > fs * .8));
      const lines = multi ? spans.map(s => s.textContent) : [n.textContent.trim()], w = Math.max(...lines.map(s => wide(s, fs))) * (/bold|[6-9]00/.test(styleOf(n, 'font-weight')) ? 1.06 : 1), h = fs * (1.02 + (lines.length - 1) * 1.2);
      const src = n.hasAttribute('x') || !spans[0]?.hasAttribute('x') ? n : spans[0], x = num(src, 'x') + num(n, 'dx'), y = num(src, 'y') + num(n, 'dy'), an = styleOf(n, 'text-anchor'), base = styleOf(n, 'dominant-baseline') || styleOf(n, 'alignment-baseline');
      const x0 = an === 'middle' ? x - w / 2 : an === 'end' ? x - w : x, y0 = /middle|central/.test(base) ? y - fs * .55 : /hanging|before/.test(base) ? y : y - fs * .8;
      const c = [at(m, x0, y0), at(m, x0 + w, y0), at(m, x0, y0 + h), at(m, x0 + w, y0 + h)], X = c.map(p => p[0]), Y = c.map(p => p[1]);
      out.push({ n, m, fs: fs * Math.hypot(m[0], m[1]), x: Math.min(...X), y: Math.min(...Y), w: Math.max(...X) - Math.min(...X), h: Math.max(...Y) - Math.min(...Y), turned: Math.abs(m[1]) > .01 });
    }
    return out;
  }
  const lap = (a, b, x = a.x, y = a.y) => Math.max(0, Math.min(x + a.w, b.x + b.w) - Math.max(x, b.x)) * Math.max(0, Math.min(y + a.h, b.y + b.h) - Math.max(y, b.y));
  const DIRS = [...Array(12)].map((_, i) => [Math.cos(i * Math.PI / 6), Math.sin(i * Math.PI / 6)]);
  // 이름표끼리 겹치거나 선에 깔리면 가까운 빈자리로 조금 비킨다. 이미 괜찮으면 손대지 않는다
  function spread(el, others) {
    const L = labelsOf(el), fixed = others.flatMap(labelsOf), ink = [el, ...others].flatMap(inkOf), vb = (el.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number), paper = '#fffcf4';
    if (!L.length || L.length > 60) return;
    L.forEach((a, i) => {
      const near = [...fixed, ...L.filter((_, j) => j !== i)], big = a.fs * 2.2;
      const pts = ink.filter(p => p[0] > a.x - big && p[0] < a.x + a.w + big && p[1] > a.y - big && p[1] < a.y + a.h + big);
      const hits = (x, y) => { let k = 0; for (const p of pts) if (p[0] > x + 1 && p[0] < x + a.w - 1 && p[1] > y + a.h * .14 && p[1] < y + a.h * .9) k++; return k; };
      const cost = (x, y) => { let s = Math.min(24, hits(x, y)) * 1.1; for (const b of near) s += 90 * lap(a, b, x, y) / Math.min(a.w * a.h, b.w * b.h);
        if (vb.length === 4) s += 60 * (Math.max(0, vb[0] - x) + Math.max(0, x + a.w - vb[0] - vb[2])) / a.w + 60 * (Math.max(0, vb[1] - y) + Math.max(0, y + a.h - vb[1] - vb[3])) / a.h; return s; };
      const c0 = cost(a.x, a.y); let best = { c: c0, x: a.x, y: a.y };
      if (c0 > 4.5 && !a.turned) for (const r of [.35, .6, .9, 1.25, 1.7]) for (const [dx, dy] of DIRS) { const x = a.x + dx * r * a.fs * (Math.abs(dx) > .8 ? 1.25 : 1), y = a.y + dy * r * a.fs, c = cost(x, y) + r * 3.2; if (c < best.c - .01) best = { c, x, y }; }
      if (best.c < c0 * .7 && (best.x !== a.x || best.y !== a.y)) {
        const k = 1 / (a.m[0] * a.m[3] - a.m[1] * a.m[2] || 1), ux = best.x - a.x, uy = best.y - a.y, dx = (a.m[3] * ux - a.m[2] * uy) * k, dy = (a.m[0] * uy - a.m[1] * ux) * k;
        a.n.setAttribute('transform', `${a.n.getAttribute('transform') || ''} translate(${dx.toFixed(1)} ${dy.toFixed(1)})`.trim()); a.x = best.x; a.y = best.y;
      }
      const fill = styleOf(a.n, 'fill') || '#000', light = /^#?(fff|fffc|ffffff|fefefe|f[0-9a-f]f[0-9a-f]f[0-9a-f])/i.test(fill) || fill === 'white';
      if (hits(a.x, a.y) && !light && !a.n.getAttribute('stroke')) for (const [k, v] of [['stroke', paper], ['stroke-width', (a.fs * .2).toFixed(1)], ['stroke-linejoin', 'round'], ['paint-order', 'stroke'], ['stroke-dasharray', 'none']]) a.n.setAttribute(k, v);   // 그래도 선에 걸치면 종이색 테두리로 글자가 읽히게
    });
  }
  // 그림 속 글자의 "f_s", "$\\theta$"를 읽히게: 첨자는 작은 글자(tspan)로
  function writeRich(t, fs) {
    const s = (/^\s/.test(t.data) ? ' ' : '') + tiny(readable(t.data, true), (x, low) => `${low ? '\u0004' : '\u0006'}${x}\u0005`) + (/\s$/.test(t.data) ? ' ' : ''), P = t.parentNode, D = t.ownerDocument; let back = 0;
    for (const x of s.split(/([\u0004\u0006][^\u0005]*\u0005)/)) {
      if (!x) continue;
      const sub = x[0] === '\u0004', sup = x[0] === '\u0006', up = sub ? fs * .22 : sup ? -fs * .38 : 0;
      if (!up && !back) { P.insertBefore(D.createTextNode(x), t); continue; }
      const q = D.createElementNS(NS, 'tspan'); q.setAttribute('dy', (up - back).toFixed(1)); if (up) { q.setAttribute('font-size', (fs * .7).toFixed(1)); q.setAttribute('data-s', sub ? '_' : '^'); } q.textContent = up ? x.slice(1, -1) : x; back = up; P.insertBefore(q, t);
    }
    t.remove();
  }
  // raw: AI가 준 SVG(또는 조각), vb: 바탕 그림의 viewBox, others: 같은 그림의 다른 겹들(원문). 돌려주는 값: 고친 SVG 글 (못 고치면 '')
  function svg(raw, { vb = '', others = [], layer = false } = {}) {
    const el = parseSvg(raw, vb || '0 0 360 260'); if (!el) return '';
    const mates = others.map(o => { try { return parseSvg(o, vb); } catch { return null; } }).filter(Boolean);
    const w = parseFloat(el.getAttribute('width')), h = parseFloat(el.getAttribute('height'));
    if (layer && vb) el.setAttribute('viewBox', vb);                         // 덧그림은 바탕 그림과 같은 좌표여야 제자리에 온다
    else if (!el.getAttribute('viewBox')) el.setAttribute('viewBox', w > 0 && h > 0 ? `0 0 ${w} ${h}` : vb || '0 0 360 260');
    if (layer) { el.removeAttribute('width'); el.removeAttribute('height'); }
    for (const n of el.querySelectorAll('text')) { const W = n.ownerDocument.createTreeWalker(n, 4); const ts = []; for (let t; (t = W.nextNode());) if (/\\[a-zA-Z]|\$|[_^²³¹⁰⁴-⁾ⁿˣ₀-₎ₐ-ₜ]/.test(t.data)) ts.push(t); ts.forEach(t => writeRich(t, parseFloat(styleOf(n, 'font-size')) || 16)); }
    try { mendRefs(el, mates); } catch (e) { console.warn('그림의 화살촉을 못 고쳤어요', e); }
    if (!el.hasAttribute('data-mend')) { try { spread(el, mates); } catch (e) { console.warn('이름표 자리를 못 고쳤어요', e); } }
    el.setAttribute('data-mend', '1');
    return new root.XMLSerializer().serializeToString(el);
  }

  const bare = t => String(t).replace(/\\\\(?:\[[^\]]*\])?/g, '⏎').replace(/\\(?:boxed|left|right|displaystyle|q?quad|(?:begin|end)\s*\{aligned\})(?![a-zA-Z])|\\[,;:! ]|[\s&]/g, '').replace(/\\[dt]frac/g, '\\frac'), loose = t => bare(t).replace(/[{}]|\.$/g, '');
  // 한 줄 안에서 같은 답을 상자로 또 쓴 것: "=24-4π=\boxed{24-4π}" → "=\boxed{24-4π}"
  function once(tex) {
    const at = tex.search(/\\boxed\s*\{/), a = tex.indexOf('{', at), b = at < 0 ? -1 : groupEnd(tex, a), left = b < 0 ? null : /^([\s\S]*=)([^=]+)=\s*$/.exec(tex.slice(0, at));
    return left && bare(left[2]) === bare(tex.slice(a + 1, b)) ? left[1] + ' ' + tex.slice(at) : tex;
  }
  // 방금 쓴 식의 답을 상자에 넣어 바로 아래에 또 쓰려 할 때: 앞줄에 상자만 두른 식을 돌려준다. 같은 답이 아니면 ''
  // ponytail: 글자가 같은지만 본다. 항의 차례만 바꿔 다시 쓴 답(1+3ⁿ → 3ⁿ+1)은 못 알아본다
  function rebox(prev, tex) {
    const at = tex.search(/\\boxed\s*\{/), a = tex.indexOf('{', at), b = at < 0 ? -1 : groupEnd(tex, a);
    if (b < 0 || !prev || loose(tex.slice(b + 1))) return '';
    const left = loose(tex.slice(0, at)), ans = bare(tex.slice(a + 1, b));
    if (loose(prev) === loose(tex)) return /\\boxed/.test(prev) ? prev : tex;
    if (/\\boxed/.test(prev) || !loose(prev).startsWith(left)) return '';
    const [, body, tail = ''] = /^([\s\S]*?)(\s*\\end\s*\{aligned\}\s*)?$/.exec(prev);
    for (let i = body.lastIndexOf('='); i > 0; i = body.lastIndexOf('=', i - 1)) if (bare(body.slice(i + 1)) === ans) return `${body.slice(0, i + 1)} \\boxed{${body.slice(i + 1).trim()}}${tail}`;
    return '';
  }

  // KaTeX를 다 읽으면 바로 감싼다 (index.html에 onload를 적지 않는 까닭: 화면 보호 머리말이 태그에 적은 프로그램을 막는다)
  root.document?.querySelector?.('script[src*="/katex.min.js"]')?.addEventListener?.('load', () => install());
  root.MendKit = { tiny, rich: writeRich, MACROS, install, rebox, once, mend, pre, balance, mendText, topSplit, readable, fixDollars, wrapBare, splitMath, text, html, svg, wide };
})(typeof window !== 'undefined' ? window : globalThis);
