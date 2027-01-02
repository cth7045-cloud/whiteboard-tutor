// 나라 말마다 다른 것을 한곳에: 언어 목록, 식을 소리 내어 읽는 말, 학년 이름, 말 속의 낱말 찾기 (2026-12-25)
// 화면 글의 번역은 lang/코드.json, AI에게 하는 말은 lang.mjs. 한국어(ko)의 식 읽기는 예전 그대로 index.html의 mathToKoreanSpeech가 맡는다.
// 화면에서는 전역 LangKit, 서버와 셀프테스트에서는 import로 쓴다. 지금 언어는 서버가 <html lang="…">에 적어 보낸다
(function (root, make) { const api = make(root); if (typeof module === 'object' && module.exports) module.exports = api; else root.LangKit = api; })(typeof self !== 'undefined' ? self : globalThis, function (root) {
  'use strict';
  // tag: 목소리·마이크에 주는 이름, vk: F1·M1(Supertonic)이 읽을 수 있는 언어(없으면 못 읽음), cjk: 띄어쓰기 없이 쓰는 말,
  // per: 낱말 속 글자 하나를 말하는 시간(한글 한 글자 = 1), hand: 손글씨 글꼴 [이름, 구글 글꼴 주소, 굵기] (없으면 HAND)
  const LANGS = {
    ko: { name: '한국어', en: 'Korean', tag: 'ko-KR', vk: 'ko' },
    en: { name: 'English', en: 'English', tag: 'en-US', vk: 'en', per: .42 },
    ja: { name: '日本語', en: 'Japanese', tag: 'ja-JP', vk: 'ja', cjk: true, hand: ['Klee One', 'Klee+One:wght@600', 600] },
    'zh-TW': { name: '繁體中文', en: 'Traditional Chinese (as used in Taiwan)', tag: 'zh-TW', cjk: true, hand: ['LXGW WenKai TC', 'LXGW+WenKai+TC:wght@700', 700] },
    vi: { name: 'Tiếng Việt', en: 'Vietnamese', tag: 'vi-VN', vk: 'vi', per: .44 },
    id: { name: 'Bahasa Indonesia', en: 'Indonesian', tag: 'id-ID', vk: 'id', per: .4 },
    es: { name: 'Español', en: 'Spanish (neutral Latin American)', tag: 'es-MX', vk: 'es', per: .38 },
    'pt-BR': { name: 'Português (Brasil)', en: 'Brazilian Portuguese', tag: 'pt-BR', vk: 'pt', per: .4 },
  };
  const HAND = ['Patrick Hand', 'Patrick+Hand', 400], font = lang => (lang === 'ko' ? ['Nanum Pen Script', 'Nanum+Pen+Script', 400] : LANGS[lang]?.hand ?? HAND);
  const now = LANGS[root.document?.documentElement.lang] ? root.document.documentElement.lang : 'ko', L = LANGS[now];

  // 학년: 저장하는 값은 늘 초1~대4(16개)이고 보이는 이름만 다르다
  const span = (a, b, f) => Array.from({ length: b - a + 1 }, (_, i) => f(a + i));
  const ZH = ['', '一', '二', '三', '四', '五', '六'];
  const GRADES = {
    en: [...span(1, 12, n => `Grade ${n}`), ...span(1, 4, n => `University year ${n}`)],
    ja: [...span(1, 6, n => `小${n}`), ...span(1, 3, n => `中${n}`), ...span(1, 3, n => `高${n}`), ...span(1, 4, n => `大学${n}年`)],
    'zh-TW': [...span(1, 6, n => `小${ZH[n]}`), ...span(1, 3, n => `國${ZH[n]}`), ...span(1, 3, n => `高${ZH[n]}`), ...span(1, 4, n => `大${ZH[n]}`)],
    vi: [...span(1, 12, n => `Lớp ${n}`), ...span(1, 4, n => `Đại học năm ${n}`)],
    id: [...span(1, 12, n => `Kelas ${n}`), ...span(1, 4, n => `Kuliah tahun ke-${n}`)],
    es: [...span(1, 6, n => `Primaria ${n}`), ...span(1, 3, n => `Secundaria ${n}`), ...span(1, 3, n => `Bachillerato ${n}`), ...span(1, 4, n => `Universidad, año ${n}`)],
    'pt-BR': [...span(1, 9, n => `${n}º ano`), ...span(1, 3, n => `Ensino Médio ${n}ª série`), ...span(1, 4, n => `Faculdade, ${n}º ano`)],
  };
  const grade = (i, ko, lang = now) => GRADES[lang]?.[i] ?? ko;

  // ── 식 읽기. 함수는 (읽은 조각들) → 말. of: f(x)의 "f of x"
  const EN = {
    plus: 'plus', minus: 'minus', neg: 'negative', times: 'times', div: 'divided by', eq: 'equals', ne: 'is not equal to', lt: 'is less than', gt: 'is greater than', le: 'is less than or equal to', ge: 'is greater than or equal to', approx: 'is approximately', pm: 'plus or minus',
    frac: (a, b) => `${a} over ${b}`, half: 'one half', sqrt: a => `the square root of ${a}`, cbrt: a => `the cube root of ${a}`, nroot: (n, a) => `the ${n}th root of ${a}`, sq: 'squared', cube: 'cubed', pow: n => `to the power of ${n}`, prime: 'prime', deg: 'degrees', fact: 'factorial', pct: 'percent',
    abs: a => `the absolute value of ${a}`, sum: (a, b) => `the sum from ${a} to ${b} of`, sum0: 'the sum of', prod: (a, b) => `the product from ${a} to ${b} of`, int: (a, b) => `the integral from ${a} to ${b} of`, int0: 'the integral of', lim: (x, a) => `the limit as ${x} approaches ${a} of`, to: 'to', inf: 'infinity', so: 'therefore', why: 'because', imp: 'so', iff: 'if and only if',
    isin: 'in', angle: 'angle', tri: 'triangle', perp: 'is perpendicular to', par: 'is parallel to', cap: 'intersection', cup: 'union', sim: 'is similar to', cong: 'is congruent to', comb: (n, r) => `${n} choose ${r}`, perm: (n, r) => `permutations of ${n} taken ${r}`, vec: a => `vector ${a}`, mat: 'matrix', logb: b => `log base ${b} of`, of: 'of',
    fn: { sin: 'sine', cos: 'cosine', tan: 'tangent', log: 'log', ln: 'natural log' }, letter: { a: 'A' }, greek: {},
  };
  const SAY = {
    en: EN,
    ja: { plus: 'プラス', minus: 'マイナス', neg: 'マイナス', times: 'かける', div: 'わる', eq: 'イコール', ne: 'ノットイコール', lt: '小なり', gt: '大なり', le: '小なりイコール', ge: '大なりイコール', approx: 'およそ', pm: 'プラスマイナス',
      frac: (a, b) => `${b}分の${a}`, half: '2分の1', sqrt: a => `ルート${a}`, cbrt: a => `3乗根${a}`, nroot: (n, a) => `${n}乗根${a}`, sq: 'の2乗', cube: 'の3乗', pow: n => `の${n}乗`, prime: 'ダッシュ', deg: '度', fact: 'の階乗', pct: 'パーセント',
      abs: a => `${a}の絶対値`, sum: (a, b) => `${a}から${b}までのシグマ、`, sum0: 'シグマ', prod: (a, b) => `${a}から${b}までの積、`, int: (a, b) => `${a}から${b}までの積分、`, int0: 'インテグラル', lim: (x, a) => `${x}が${a}に近づくときの極限、`, to: 'から', inf: '無限大', so: 'よって', why: 'なぜなら', imp: 'ならば', iff: '同値',
      isin: 'は次に属する、', angle: '角', tri: '三角形', perp: '垂直', par: '平行', cap: 'かつ', cup: 'または', sim: '相似', cong: '合同', comb: (n, r) => `${n}C${r}`, perm: (n, r) => `${n}P${r}`, vec: a => `ベクトル${a}`, mat: '行列', logb: b => `底が${b}のログ`, of: '',
      fn: { sin: 'サイン', cos: 'コサイン', tan: 'タンジェント', log: 'ログ', ln: '自然対数' }, greek: { pi: 'パイ', theta: 'シータ', alpha: 'アルファ', beta: 'ベータ', gamma: 'ガンマ', delta: 'デルタ', lambda: 'ラムダ', epsilon: 'イプシロン', mu: 'ミュー', sigma: 'シグマ', omega: 'オメガ', phi: 'ファイ', rho: 'ロー' } },
    'zh-TW': { plus: '加', minus: '減', neg: '負', times: '乘以', div: '除以', eq: '等於', ne: '不等於', lt: '小於', gt: '大於', le: '小於等於', ge: '大於等於', approx: '約等於', pm: '正負',
      frac: (a, b) => `${b}分之${a}`, half: '二分之一', sqrt: a => `根號${a}`, cbrt: a => `三次根號${a}`, nroot: (n, a) => `${n}次根號${a}`, sq: '平方', cube: '三次方', pow: n => `的${n}次方`, prime: 'prime', deg: '度', fact: '階乘', pct: 'percent',
      abs: a => `${a}的絕對值`, sum: (a, b) => `從${a}到${b}的總和，`, sum0: '總和', prod: (a, b) => `從${a}到${b}的連乘積，`, int: (a, b) => `從${a}到${b}的積分，`, int0: '積分', lim: (x, a) => `當${x}趨近於${a}時的極限，`, to: '到', inf: '無限大', so: '所以', why: '因為', imp: '則', iff: '若且唯若',
      isin: '屬於', angle: '角', tri: '三角形', perp: '垂直於', par: '平行於', cap: '交集', cup: '聯集', sim: '相似於', cong: '全等於', comb: (n, r) => `C ${n} 取 ${r}`, perm: (n, r) => `P ${n} 取 ${r}`, vec: a => `向量${a}`, mat: '矩陣', logb: b => `以${b}為底的 log`, of: '',
      fn: { sin: 'sine', cos: 'cosine', tan: 'tangent', log: 'log', ln: '自然對數' }, greek: {} },
    vi: { plus: 'cộng', minus: 'trừ', neg: 'âm', times: 'nhân', div: 'chia', eq: 'bằng', ne: 'khác', lt: 'nhỏ hơn', gt: 'lớn hơn', le: 'nhỏ hơn hoặc bằng', ge: 'lớn hơn hoặc bằng', approx: 'xấp xỉ', pm: 'cộng trừ',
      frac: (a, b) => `${a} trên ${b}`, half: 'một phần hai', sqrt: a => `căn bậc hai của ${a}`, cbrt: a => `căn bậc ba của ${a}`, nroot: (n, a) => `căn bậc ${n} của ${a}`, sq: 'bình phương', cube: 'mũ ba', pow: n => `mũ ${n}`, prime: 'phẩy', deg: 'độ', fact: 'giai thừa', pct: 'phần trăm',
      abs: a => `giá trị tuyệt đối của ${a}`, sum: (a, b) => `tổng từ ${a} đến ${b} của`, sum0: 'tổng', prod: (a, b) => `tích từ ${a} đến ${b} của`, int: (a, b) => `tích phân từ ${a} đến ${b} của`, int0: 'nguyên hàm của', lim: (x, a) => `giới hạn khi ${x} tiến tới ${a} của`, to: 'đến', inf: 'vô cùng', so: 'suy ra', why: 'vì', imp: 'suy ra', iff: 'khi và chỉ khi',
      isin: 'thuộc', angle: 'góc', tri: 'tam giác', perp: 'vuông góc với', par: 'song song với', cap: 'giao', cup: 'hợp', sim: 'đồng dạng với', cong: 'bằng', comb: (n, r) => `tổ hợp chập ${r} của ${n}`, perm: (n, r) => `chỉnh hợp chập ${r} của ${n}`, vec: a => `vectơ ${a}`, mat: 'ma trận', logb: b => `lô-ga-rít cơ số ${b} của`, of: '',
      dec: ',', fn: { sin: 'sin', cos: 'cos', tan: 'tang', tg: 'tang', log: 'lô-ga-rít', ln: 'lô-ga-rít tự nhiên của' }, greek: { alpha: 'an-pha', beta: 'bê-ta', theta: 'tê-ta', gamma: 'gam-ma', delta: 'đen-ta', lambda: 'lam-đa', sigma: 'xích-ma', omega: 'ô-mê-ga' } },
    id: { plus: 'tambah', minus: 'kurang', neg: 'negatif', times: 'kali', div: 'dibagi', eq: 'sama dengan', ne: 'tidak sama dengan', lt: 'kurang dari', gt: 'lebih dari', le: 'kurang dari atau sama dengan', ge: 'lebih dari atau sama dengan', approx: 'kira-kira', pm: 'plus minus',
      frac: (a, b) => `${a} per ${b}`, half: 'setengah', sqrt: a => `akar ${a}`, cbrt: a => `akar pangkat tiga dari ${a}`, nroot: (n, a) => `akar pangkat ${n} dari ${a}`, sq: 'kuadrat', cube: 'pangkat tiga', pow: n => `pangkat ${n}`, prime: 'aksen', deg: 'derajat', fact: 'faktorial', pct: 'persen',
      abs: a => `nilai mutlak ${a}`, sum: (a, b) => `jumlah dari ${a} sampai ${b},`, sum0: 'jumlah', prod: (a, b) => `hasil kali dari ${a} sampai ${b},`, int: (a, b) => `integral dari ${a} sampai ${b},`, int0: 'integral', lim: (x, a) => `limit ${x} mendekati ${a} dari`, to: 'ke', inf: 'tak hingga', so: 'jadi', why: 'karena', imp: 'maka', iff: 'jika dan hanya jika',
      isin: 'anggota', angle: 'sudut', tri: 'segitiga', perp: 'tegak lurus', par: 'sejajar', cap: 'irisan', cup: 'gabungan', sim: 'sebangun dengan', cong: 'kongruen dengan', comb: (n, r) => `kombinasi ${r} dari ${n}`, perm: (n, r) => `permutasi ${r} dari ${n}`, vec: a => `vektor ${a}`, mat: 'matriks', logb: b => `log basis ${b} dari`, of: '',
      dec: ',', fn: { sin: 'sinus', cos: 'kosinus', tan: 'tangen', log: 'log', ln: 'logaritma natural' }, greek: { theta: 'teta', alpha: 'alfa', gamma: 'gama', phi: 'fi', mu: 'miu' } },
    es: { plus: 'más', minus: 'menos', neg: 'menos', times: 'por', div: 'entre', eq: 'es igual a', ne: 'es distinto de', lt: 'es menor que', gt: 'es mayor que', le: 'es menor o igual que', ge: 'es mayor o igual que', approx: 'es aproximadamente', pm: 'más menos',
      frac: (a, b) => `${a} sobre ${b}`, half: 'un medio', sqrt: a => `raíz cuadrada de ${a}`, cbrt: a => `raíz cúbica de ${a}`, nroot: (n, a) => `raíz de índice ${n} de ${a}`, sq: 'al cuadrado', cube: 'al cubo', pow: n => `elevado a ${n}`, prime: 'prima', deg: 'grados', fact: 'factorial', pct: 'por ciento',
      abs: a => `el valor absoluto de ${a}`, sum: (a, b) => `la suma desde ${a} hasta ${b} de`, sum0: 'la suma de', prod: (a, b) => `el producto desde ${a} hasta ${b} de`, int: (a, b) => `la integral desde ${a} hasta ${b} de`, int0: 'la integral de', lim: (x, a) => `el límite cuando ${x} tiende a ${a} de`, to: 'a', inf: 'infinito', so: 'por lo tanto', why: 'porque', imp: 'entonces', iff: 'si y solo si',
      isin: 'pertenece a', angle: 'ángulo', tri: 'triángulo', perp: 'es perpendicular a', par: 'es paralelo a', cap: 'intersección', cup: 'unión', sim: 'es semejante a', cong: 'es congruente con', comb: (n, r) => `combinaciones de ${n} en ${r}`, perm: (n, r) => `permutaciones de ${n} en ${r}`, vec: a => `vector ${a}`, mat: 'matriz', logb: b => `logaritmo en base ${b} de`, of: 'de',
      fn: { sin: 'seno de', sen: 'seno de', cos: 'coseno de', tan: 'tangente de', tg: 'tangente de', log: 'logaritmo de', ln: 'logaritmo natural de' }, letter: { y: 'ye' }, greek: { alpha: 'alfa', phi: 'fi', rho: 'ro', epsilon: 'épsilon' } },
    'pt-BR': { plus: 'mais', minus: 'menos', neg: 'menos', times: 'vezes', div: 'dividido por', eq: 'é igual a', ne: 'é diferente de', lt: 'é menor que', gt: 'é maior que', le: 'é menor ou igual a', ge: 'é maior ou igual a', approx: 'é aproximadamente', pm: 'mais ou menos',
      frac: (a, b) => `${a} sobre ${b}`, half: 'um meio', sqrt: a => `raiz quadrada de ${a}`, cbrt: a => `raiz cúbica de ${a}`, nroot: (n, a) => `raiz de índice ${n} de ${a}`, sq: 'ao quadrado', cube: 'ao cubo', pow: n => `elevado a ${n}`, prime: 'linha', deg: 'graus', fact: 'fatorial', pct: 'por cento',
      abs: a => `o módulo de ${a}`, sum: (a, b) => `a soma de ${a} até ${b} de`, sum0: 'a soma de', prod: (a, b) => `o produto de ${a} até ${b} de`, int: (a, b) => `a integral de ${a} até ${b} de`, int0: 'a integral de', lim: (x, a) => `o limite quando ${x} tende a ${a} de`, to: 'a', inf: 'infinito', so: 'portanto', why: 'porque', imp: 'então', iff: 'se e somente se',
      isin: 'pertence a', angle: 'ângulo', tri: 'triângulo', perp: 'é perpendicular a', par: 'é paralelo a', cap: 'interseção', cup: 'união', sim: 'é semelhante a', cong: 'é congruente a', comb: (n, r) => `combinação de ${n}, ${r} a ${r}`, perm: (n, r) => `arranjo de ${n}, ${r} a ${r}`, vec: a => `vetor ${a}`, mat: 'matriz', logb: b => `logaritmo na base ${b} de`, of: 'de',
      dec: ',', fn: { sin: 'seno de', sen: 'seno de', cos: 'cosseno de', tan: 'tangente de', tg: 'tangente de', log: 'logaritmo de', ln: 'logaritmo natural de' }, greek: { theta: 'teta', alpha: 'alfa', gamma: 'gama', phi: 'fi', rho: 'rô', mu: 'mi', omega: 'ômega', epsilon: 'épsilon' } },
  };
  const REL = { '=': 'eq', '≠': 'ne', '<': 'lt', '>': 'gt', '≤': 'le', '≥': 'ge', '≈': 'approx', '→': 'to', '∴': 'so', '∵': 'why', '⇒': 'imp', '⇔': 'iff', '∈': 'isin', '⊥': 'perp', '∩': 'cap', '∪': 'cup', '∽': 'sim', '≡': 'cong', '×': 'times', '·': 'times', '*': 'times', '÷': 'div', '±': 'pm', '∞': 'inf', '∠': 'angle', '△': 'tri', '%': 'pct' };
  const CMD = { eq: '=', ne: '≠', neq: '≠', lt: '<', gt: '>', le: '≤', leq: '≤', leqslant: '≤', ge: '≥', geq: '≥', geqslant: '≥', approx: '≈', to: '→', rightarrow: '→', therefore: '∴', because: '∵', Rightarrow: '⇒', implies: '⇒', iff: '⇔', Leftrightarrow: '⇔', in: '∈', perp: '⊥', parallel: 'par', cap: '∩', cup: '∪', sim: '∽', cong: '≡', equiv: '≡', times: '×', cdot: '·', div: '÷', pm: '±', mp: '±', infty: '∞', angle: '∠', triangle: '△', '%': '%' };
  const GREEK = { π: 'pi', θ: 'theta', α: 'alpha', β: 'beta', γ: 'gamma', δ: 'delta', Δ: 'delta', λ: 'lambda', ε: 'epsilon', μ: 'mu', σ: 'sigma', ω: 'omega', φ: 'phi', ρ: 'rho' }, NAMES = new Set(Object.values(GREEK));

  // LaTeX 한 토막 → 그 나라 말
  function mathWords(tex, W) {
    const s = String(tex ?? '').replace(/\{,\}/g, ',').replace(/\\operatorname\s*\{(sen|tg)\}/g, '\\$1 ').replace(/(?:\{\s*\})?_\s*\{?(\w+)\}?\s*\\(?:mathrm|text|rm)\s*\{?\s*([CP])\s*\}?\s*_\s*\{?(\w+)\}?/g, (_, n, k, r) => (k === 'C' ? '\\combx' : '\\permx') + `{${n}}{${r}}`)
      .replace(/\\left\s*\||\\right\s*\||\\[lr]?vert(?![a-zA-Z])/g, '|').replace(/\|([^|]+)\|/g, '\\absx{$1}').replace(/²/g, '^2').replace(/³/g, '^3').replace(/°/g, '^\\circ ').replace(/[−–]/g, '-').replace(/√\s*(\d+|[a-z])/g, '\\sqrt{$1}').replace(/[‘’′]/g, "'");
    let i = 0;
    const ws = () => { while (/[\s~&]/.test(s[i] ?? '')) i++; };
    const raw = () => {                                              // 다음 한 묶음을 글 그대로
      ws(); if (s[i] !== '{') { const m = /^(?:\\[a-zA-Z]+|\\.|[\s\S])/.exec(s.slice(i)); i += m ? m[0].length : 0; return m ? m[0] : ''; }
      let d = 0; for (let j = i; j < s.length; j++) { if (s[j] === '\\') { j++; continue; } if (s[j] === '{') d++; else if (s[j] === '}' && !--d) { const x = s.slice(i + 1, j); i = j + 1; return x; } }
      const x = s.slice(i + 1); i = s.length; return x;
    };
    const say = x => mathWords(x, W), out = [];
    const bounds = () => { let a = null, b = null; for (;;) { ws(); if (s[i] === '_') { i++; a = raw(); } else if (s[i] === '^') { i++; b = raw(); } else if (/^\\(?:no)?limits/.test(s.slice(i))) i += /^\\(?:no)?limits/.exec(s.slice(i))[0].length; else return [a, b]; } };
    let was = 'op';                                                 // 바로 앞이 기호(op)인가 수·글자(val)인가: 빼기와 음수, 곱하기를 가른다
    const put = (w, k) => { if (w) out.push(w); was = k; };
    while (i < s.length) {
      ws(); const c = s[i]; if (c == null) break;
      if (c === '\\') {
        const m = /^\\([a-zA-Z]+)|^\\([\s\S])/.exec(s.slice(i)); if (!m) { i++; continue; } i += m[0].length; const n = m[1] ?? m[2];
        if (/^[dt]?frac$|^cfrac$/.test(n)) { const a = raw(), b = raw(); put(a.trim() === '1' && b.trim() === '2' ? W.half : W.frac(say(a), say(b)), 'val'); }
        else if (n === 'sqrt') { ws(); let k = ''; if (s[i] === '[') { const e = s.indexOf(']', i); k = s.slice(i + 1, e); i = e + 1; } const a = say(raw()); put(!k ? W.sqrt(a) : k.trim() === '3' ? W.cbrt(a) : W.nroot(say(k), a), 'val'); }
        else if (n === 'absx') put(W.abs(say(raw())), 'val');
        else if (n === 'combx' || n === 'permx') { const a = say(raw()), b = say(raw()); put(W[n === 'combx' ? 'comb' : 'perm'](a, b), 'val'); }
        else if (n === 'binom') { const a = say(raw()), b = say(raw()); put(W.comb(a, b), 'val'); }
        else if (/^(?:text|textbf|textit|mathrm|mathbf|mathit|operatorname|rm|bf|mathsf)$/.test(n)) { const x = raw().trim(); put(W.fn[x] ?? x.replace(/[$\\{}]/g, ' ').replace(/\^\s*2/g, '²').trim(), 'val'); }
        else if (W.fn[n]) { ws(); if (n === 'log' && s[i] === '_') { i++; put(W.logb(say(raw())), 'op'); } else { let p = ''; if (s[i] === '^') { i++; p = raw().trim(); } const [, f, of] = /^(.*?)( de| của)?$/.exec(W.fn[n]); put(p ? `${f} ${p === '2' ? W.sq : W.pow(say(p))}${of ?? ''}` : W.fn[n], 'op'); } }
        else if (n === 'sum' || n === 'prod' || n === 'int' || n === 'oint') { const [a, b] = bounds(), f = n === 'oint' ? 'int' : n; put(a && b ? W[f](say(a).replace(/ (?:es|é) igual /, ' igual '), say(b)) : W[f + '0'] ?? W.sum0, 'op'); }
        else if (n === 'lim') { const [a] = bounds(), [x, t] = String(a ?? '').split(/\\(?:to|rightarrow)(?![a-zA-Z])|→/); put(t != null ? W.lim(say(x), say(t)) : 'lim', 'op'); }
        else if (/^(?:vec|overrightarrow)$/.test(n)) put(W.vec(say(raw())), 'val');
        else if (/^(?:boxed|underline|overline|bar|hat|widehat|dot|boldsymbol|mathbb|phantom)$/.test(n)) put(say(raw()), 'val');
        else if (n === 'textcolor') { raw(); put(say(raw()), 'val'); } else if (n === 'color') raw();
        else if (/^(?:under|over)brace$/.test(n)) { put(say(raw()), 'val'); bounds(); }
        else if (/^(?:under|over)set$|^stackrel$/.test(n)) { raw(); put(say(raw()), 'val'); }
        else if (n === 'begin') {
          const env = raw(), e = s.indexOf(`\\end{${env}}`, i), body = s.slice(i, e < 0 ? s.length : e).replace(/^\s*\{[lcr|\s]*\}/, ''); i = e < 0 ? s.length : e + env.length + 6;
          const rows = body.split(/\\\\(?:\[[^\]]*\])?/).filter(r => r.trim()), mat = /matrix|array/.test(env);
          put((mat ? W.mat + ' ' : '') + rows.map(r => (mat ? r.split('&').map(say).join(' ') : say(r.replace(/&/g, ' ')))).join(', '), 'val');
        } else if (n === 'circ') put(W.deg, 'val');
        else if (n === 'prime') put(W.prime, 'val');
        else if (/^(?:q?quad)$|^\\$/.test(n)) put(',', 'op');
        else if (/^[lc]?dots$/.test(n)) put('…', 'val');
        else if (CMD[n]) { const k = REL[CMD[n]] ?? CMD[n]; put(W[k], k === 'inf' ? 'val' : 'op'); }
        else if (NAMES.has(n.replace(/^var/, '').toLowerCase())) { const g = n.replace(/^var/, '').toLowerCase(); put(W.greek[g] ?? g, 'val'); }
        continue;                                                   // 모르는 명령은 읽지 않는다 (\left, \, …)
      }
      if (c === '^') { i++; const p = raw().trim(); put(/^\\circ$/.test(p) ? W.deg : /^(?:\\prime\s*)+$/.test(p) ? W.prime : p === '2' ? W.sq : p === '3' ? W.cube : W.pow(say(p)), 'val'); continue; }
      if (c === '_') { i++; put(say(raw()), 'val'); continue; }
      if (c === '{') { put(say(raw()), 'val'); continue; }
      if (c === '-') { i++; put(was === 'val' ? W.minus : W.neg, 'op'); continue; }
      if (c === '+') { i++; put(was === 'val' ? W.plus : '', 'op'); continue; }
      if (c === "'") { while (s[i] === "'") i++; put(W.prime, 'val'); continue; }
      if (c === '!') { i++; put(W.fact, 'val'); continue; }
      if (c === '/') { i++; put(W.div, 'op'); continue; }
      if (c === '(') { const f = /(?:^|[^a-zA-Z\\])[fghFGPV](?:'|_\{?\w\}?)*\s*$/.test(s.slice(0, i)); i++; put(f ? W.of : was === 'val' ? W.times : '', 'op'); continue; }
      if (c === ')' || c === ']') { i++; was = 'val'; continue; }
      if (c === ',' || c === ':' || c === ';') { i++; put(',', 'op'); continue; }
      if (REL[c]) { i++; put(W[REL[c]], 'op'); continue; }
      if (W.dec) { const n = /^\d+(?:[.,]\d+)*/.exec(s.slice(i)); if (n) { i += n[0].length; put(n[0].replace(/^(\d+)\.(?!\d{3}$)(\d+)$/, '$1,$2'), 'val'); continue; } }      // 소수점이 쉼표인 말
      const num = /^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?/.exec(s.slice(i)); if (num) { i += num[0].length; put(num[0].replace(/,/g, ''), 'val'); continue; }
      if (GREEK[c]) { i++; put(W.greek[GREEK[c]] ?? GREEK[c], 'val'); continue; }
      if (/\p{L}/u.test(c)) { const w = /^[^\x00-\x7f][\p{L}\p{M}]*|^[a-zA-Z]/u.exec(s.slice(i))[0]; i += w.length; put(W.letter?.[w] ?? w, 'val'); continue; }
      i++;
    }
    return out.join(' ').replace(/\s+([,，、])/g, '$1').replace(/\s+/g, ' ').trim();
  }
  // 말 한 문장: $식$은 읽는 말로 바꾸고, 식 밖의 기호도 읽을 수 있게
  function speech(text, lang = now) {
    const W = SAY[lang]; if (!W) return String(text ?? '');
    return String(text ?? '').replace(/\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$|\\\[([\s\S]+?)\\\]|\\\((.+?)\\\)/g, (_, a, b, c, d) => ` ${mathWords(a ?? b ?? c ?? d, W)} `)
      .replace(/[≠≤≥≈×÷±∴∵∞√]/g, c => ` ${c === '√' ? W.sqrt('') : W[REL[c]]} `).replace(/→|⇒/g, ', ').replace(/²/g, ` ${W.sq} `).replace(/³/g, ` ${W.cube} `).replace(/[πθ]/g, c => ` ${W.greek[GREEK[c]] ?? GREEK[c]} `)
      .replace(/[$\\{}★⚡]/g, ' ').replace(/\s+/g, ' ').replace(/ (?=[.,!?:;。、，？！](?:\s|$|[^\x00-\x7f]))/g, '').trim();
  }

  // ── 말과 판서 맞추기에 쓰는 낱말 (rhythm.js · spotkit.mjs)
  const CJ = '\\u3040-\\u30ff\\u3400-\\u9fff', word1 = lang => { const W = SAY[lang], o = {}; if (!W) return o; for (const [k, v] of Object.entries({ plus: '+', minus: '-', times: '*', eq: '=', sq: '2', cube: '3', inf: '∞', pct: '%' })) if (typeof W[k] === 'string' && !/\s/.test(W[k])) o[W[k]] = v; return o; };
  // "x축", "the x-axis" → [자리, 'x축'] (그래프에서 축을 부르는 이름은 늘 'x축'이다)
  function axis(text) {
    const m = /\$?([xy])\$?\s*축|\$?\b([xy])\$?[\s-]*(?:axis|軸)|(?:trục|sumbu|eje|eixo)[\s-]+(?:de(?: las| los)?\s+|d[oa]s\s+)?\$?([xy])\b|(trục hoành|(?:eje|eixo) (?:de las|das) abscis|橫軸|横軸)|(trục tung|(?:eje|eixo) (?:de las|das) ordenad|縱軸|縦軸)/i.exec(String(text ?? ''));
    return m ? [m.index, `${m[4] ? 'x' : m[5] ? 'y' : (m[1] ?? m[2] ?? m[3]).toLowerCase()}축`] : null;
  }
  // 그림 이름표에서 말로 찾아볼 낱말
  const labels = (t, lang = now) => (lang === 'ko' ? String(t ?? '').match(/[가-힣]{2,}/g) : LANGS[lang]?.cjk ? String(t ?? '').match(new RegExp(`[${CJ}]{2,}`, 'g')) : String(t ?? '').match(/[\p{L}\p{M}]{4,}/gu)) ?? [];
  // 카드를 통째로 가리키는 말
  const THIS = /^(?:here|this|that|these|the|ここ|この|その|こちら|上の|這|那|上面|ở đây|đây|này|di sini|ini|itu|aquí|este|esta|ese|esa|aqui|esse|essa)(?![a-z])|figure|picture|graph|equation|formula|table|problem|図|グラフ|式|表|問題|圖|公式|題目|hình|đồ thị|công thức|bảng|bài toán|gambar|grafik|rumus|persamaan|tabel|soal|figura|gráfic|gráfico|fórmula|ecuación|equação|tabla|tabela|problema/i;

  // "this equation", "この図"처럼 카드를 통째로 가리키는 말 → 정규식 결과 + kind('eq' · 'pic')
  const EQ = /\b(?:this|that) (?:equation|expression|formula)|この式|這個?(?:式子|公式|方程式)|(?:công thức|phương trình|biểu thức) này|(?:persamaan|rumus) ini|\best[ae] (?:ecuación|fórmula|expresión)|\b(?:ess|est)[ae] (?:equação|fórmula|expressão)/i;
  const PIC = /\b(?:this|that) (?:graph|figure|picture|diagram)|この(?:グラフ|図)|這(?:個|張)?(?:圖形?|圖表)|(?:đồ thị|hình) này|(?:grafik|gambar) ini|\best[ae] (?:gráfic[ao]|figura|dibujo)|\b(?:ess|est)[ae] (?:gráfico|figura|desenho)/i;
  const thing = t => { for (const [kind, re] of [['eq', EQ], ['pic', PIC]]) { const m = re.exec(String(t ?? '')); if (m) return Object.assign(m, { kind }); } return null; };

  // 풀어 달라는 말, 설명해 달라는 말, 무엇인지 모를 첫마디 (제목 정하기 · 개념 수업인지 가리기). 한국어는 쓰는 자리마다 따로 본다
  const SOLVE = /\b(?:solve|find|calculate|compute|evaluate|prove|how many|how much|resuelve|halla|calcula|encuentra|demuestra|cuántos?|cuántas?|resolva|calcule|encontre|determine|prove|quantos?|quantas?|selesaikan|hitung|tentukan|carilah|buktikan|berapa)(?!\p{L})|解い|解き|求め|計算|証明|いくつ|求出|求解|解出|證明|多少|幾個|(?:giải|tính|tìm|chứng minh|bao nhiêu)(?!\p{L}| thích)/iu;
  const WHY = /\b(?:explain|what (?:is|are)|why|how (?:do|does|is|are)|teach|understand|difference|concept|explica|explícame|qué (?:es|son)|por qu[eé]|cómo|diferencia|entender|concepto|explique|o que|porqu[eê]|como|diferença|conceito|jelaskan|apa itu|mengapa|kenapa|bagaimana|perbedaan|konsep)(?!\p{L})|説明|教えて|とは|なぜ|どうして|違い|仕組み|解釋|說明|是什麼|什麼是|為什麼|怎麼|差別|概念|(?:giải thích|là gì|tại sao|vì sao|như thế nào|khác nhau|khái niệm)(?!\p{L})/iu;
  const VAGUE = /^(?:please|this|that|these|it|hi|hello|ok|yes|no|これ|この|それ|こんにちは|はい|這|那|你好|好|này|cái này|xin chào|ini|itu|halo|ya|est[eao]|es[eao]|hola|sí|isso|isto|ess[ea]|olá|sim|oi)(?!\p{L})/iu;

  // 위험 신호: 죽고 싶다, 스스로 다치게 한다, 맞거나 괴롭힘을 당한다는 말. 화면은 상담 전화를, 서버는 AI 대신 정해 둔 말을 보낸다 (server.mjs HELP_TALK)
  // ponytail: 낱말로만 찾으니 돌려 말한 것은 놓친다. 그때는 AI가 SAFE_RULE대로 답한다
  const SAD = /죽고\s*싶|죽어\s*버리고|(?:^|[^가-힣])(?:자살|자해)|목숨을?\s*끊|살기\s*(?:가\s*)?싫|살고\s*싶지\s*않|(?:성폭행|성추행|성폭력|학교\s*폭력|학폭|폭행|학대|왕따|따돌림|괴롭힘)(?:을|를)?\s*(?:(?:계속|자꾸|매일)\s*)?당(?:하|했|한|해|함)|(?:아빠|엄마|부모님|선생님|삼촌|오빠|형|언니|누나|친구|애)(?:들)?(?:(?:가|이)\s*(?:(?:나를|저를|날|절|자꾸|계속|매일|맨날)\s*)*(?:때려|때리|때렸)|(?:한테|에게)\s*(?:(?:자꾸|계속|매일|맨날)\s*)*맞(?:았|고|아))|suicid|kill myself|self.?harm/i;
  const sad = t => SAD.test(String(t ?? '').replace(/세포\s*자살|자살\s*(?:률|율|자|골|예방|유전자|세포|효소|기질|억제)|suicide (?:gene|inhibit|rate)/gi, ''));

  return { LANGS, now, lang: L, sad, thing, font, hand: `"${font(now)[0]}"`, SOLVE, WHY, VAGUE, grade, GRADES, speech, mathWords: (t, lang = now) => (SAY[lang] ? mathWords(t, SAY[lang]) : ''), word1, axis, labels, THIS, CJ, SAY };
});
