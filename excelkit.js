// 드로터(Drawtor) — 한국어 Microsoft Excel 2021 (Fluent UI) 실무 시뮬레이터 & 실시간 수식 계산 엔진
// - 실제 MS Excel 2021 한국어 UI 99% 재현 (Fluent SVG 벡터 아이콘 · 검색창 포함 타이틀바 · 2줄 컴팩트 리본 8종 · 오목 수식 입력줄 · 오버레이 선택 박스/채우기 핸들 · 시트 탭/스크롤바 · Office 2021 밝은 회색 상태 표시줄/보기 전환/확대 축소)
// - 셀 직접 키보드 타자(한글 IME 조합 완벽 지원) · 방향키/Shift+방향키/Enter/Tab/F2/Esc/Delete · 수식 F4($) 토글 · Ctrl+Shift+Enter 배열수식 · 수식 입력 중 셀 클릭·드래그 참조 삽입 · 마우스 범위 드래그 & 채우기 핸들 드래그 · Ctrl+C/V($ 상대이동) · Ctrl+Z/Y 실행 취소
// - 55+ 컴활 1·2급 핵심 함수 실시간 계산 (VLOOKUP/HLOOKUP/INDEX/MATCH/XLOOKUP, SUMIFS/COUNTIFS/AVERAGEIFS, DSUM~DMIN, RANK, 날짜·텍스트, CSE 배열수식)
// 주의: dev/check.mjs가 모든 화면 JS를 하나의 vm.Script로 검사하므로 최상위 let/const 금지(IIFE 내부 전용).
(function (root) {
  'use strict';

  const REF_COLORS = ['#0070c0', '#c00000', '#7030a0', '#008000', '#e36c09', '#008299'];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const h = (tag, cls, html) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (html != null) el.innerHTML = html;
    return el;
  };

  // ═══════════════════════════════════════════════════════════════════════════
  // 1. 셀 좌표 · 범위 파싱 · 절대/상대 참조 이동 ($A$1 / A1 / $A1 / A$1) · F4 순환
  // ═══════════════════════════════════════════════════════════════════════════
  function colToIdx(letters) {
    let n = 0;
    const s = String(letters || '').toUpperCase();
    for (let i = 0; i < s.length; i++) n = n * 26 + (s.charCodeAt(i) - 64);
    return n - 1;
  }
  function idxToCol(idx) {
    let n = idx + 1, out = '';
    while (n > 0) {
      const r = (n - 1) % 26;
      out = String.fromCharCode(65 + r) + out;
      n = Math.floor((n - 1) / 26);
    }
    return out || 'A';
  }
  function parseRef(str) {
    const m = /^(?:(?:'([^']+)'|([가-힣A-Za-z0-9_\-\s]+))!)?(\$?)([A-Za-z]{1,3})(\$?)(\d+)$/.exec(String(str || '').trim());
    if (!m) return null;
    const sheet = (m[1] || m[2] || '').trim() || null;
    const colAbs = m[3] === '$';
    const col = colToIdx(m[4]);
    const rowAbs = m[5] === '$';
    const row = parseInt(m[6], 10) - 1;
    if (col < 0 || row < 0) return null;
    return { sheet, col, row, colAbs, rowAbs, addr: `${idxToCol(col)}${row + 1}` };
  }
  function parseRange(str) {
    const raw = String(str || '').trim();
    const parts = raw.split(':');
    const a = parseRef(parts[0]);
    if (!a) return null;
    if (parts.length === 1) return { sheet: a.sheet, r1: a.row, c1: a.col, r2: a.row, c2: a.col, raw };
    const b = parseRef(parts[1]);
    if (!b) return null;
    return {
      sheet: a.sheet || b.sheet,
      r1: Math.min(a.row, b.row),
      c1: Math.min(a.col, b.col),
      r2: Math.max(a.row, b.row),
      c2: Math.max(a.col, b.col),
      raw,
    };
  }
  function rangeToStr(r1, c1, r2, c2) {
    const a = `${idxToCol(Math.min(c1, c2))}${Math.min(r1, r2) + 1}`;
    const b = `${idxToCol(Math.max(c1, c2))}${Math.max(r1, r2) + 1}`;
    return a === b ? a : `${a}:${b}`;
  }
  function shiftFormula(formula, dRow, dCol) {
    const src = String(formula || '');
    if (!src.startsWith('=') && !src.startsWith('{=')) return src;
    let out = '', i = 0;
    while (i < src.length) {
      if (src[i] === '"') {
        let j = i + 1;
        while (j < src.length) {
          if (src[j] === '"' && src[j + 1] === '"') { j += 2; continue; }
          if (src[j] === '"') { j++; break; }
          j++;
        }
        out += src.slice(i, j);
        i = j;
        continue;
      }
      const rest = src.slice(i);
      const m = /^(?:(?:'[^']+'|[가-힣A-Za-z0-9_\-]+)!)?(\$?)([A-Za-z]{1,3})(\$?)(\d+)(?![A-Za-z0-9_(])/.exec(rest);
      if (m && (i === 0 || !/[A-Za-z0-9_가-힣]/.test(src[i - 1]))) {
        const prefix = m[0].includes('!') ? m[0].slice(0, m[0].indexOf('!') + 1) : '';
        const cAbs = m[1] === '$', cIdx = colToIdx(m[2]);
        const rAbs = m[3] === '$', rIdx = parseInt(m[4], 10) - 1;
        const nc = Math.max(0, cAbs ? cIdx : cIdx + dCol);
        const nr = Math.max(0, rAbs ? rIdx : rIdx + dRow);
        out += `${prefix}${cAbs ? '$' : ''}${idxToCol(nc)}${rAbs ? '$' : ''}${nr + 1}`;
        i += m[0].length;
        continue;
      }
      out += src[i++];
    }
    return out;
  }

  // 실제 엑셀 F4 키: 커서 위치의 셀/범위 참조를 A1 -> $A$1 -> A$1 -> $A1 -> A1 순환 토글
  function cycleAbsRef(formula, caret) {
    const src = String(formula || '');
    const refs = extractRefs(src);
    if (!refs.length) return { value: src, caret };
    const hit = refs.find(r => caret >= r.start && caret <= r.end);
    if (!hit) return { value: src, caret };
    const toggleSingle = (tok) => {
      const m = /^((?:(?:'[^']+'|[가-힣A-Za-z0-9_\-]+)!)?)(\$?)([A-Za-z]{1,3})(\$?)(\d+)$/.exec(tok);
      if (!m) return tok;
      const [, pre, cA, col, rA, row] = m;
      const c = cA === '$', r = rA === '$';
      // Excel order: A1 -> $A$1 -> A$1 -> $A1 -> A1
      if (!c && !r) return `${pre}$${col}$${row}`;
      if (c && r) return `${pre}${col}$${row}`;
      if (!c && r) return `${pre}$${col}${row}`;
      return `${pre}${col}${row}`;
    };
    const nextTok = hit.token.split(':').map(toggleSingle).join(':');
    const nextVal = src.slice(0, hit.start) + nextTok + src.slice(hit.end);
    return { value: nextVal, caret: hit.start + nextTok.length };
  }

  function extractRefs(formula) {
    const src = String(formula || '');
    if (!src.startsWith('=') && !src.startsWith('{=')) return [];
    const found = [], seen = new Map();
    let i = 0;
    while (i < src.length) {
      if (src[i] === '"') {
        i++;
        while (i < src.length && src[i] !== '"') { if (src[i] === '"' && src[i + 1] === '"') i++; i++; }
        i++;
        continue;
      }
      const rest = src.slice(i);
      const m = /^(?:(?:'[^']+'|[가-힣A-Za-z0-9_\-]+)!)?\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?(?![A-Za-z0-9_(])/.exec(rest);
      if (m && (i === 0 || !/[A-Za-z0-9_가-힣]/.test(src[i - 1]))) {
        const token = m[0];
        const rg = parseRange(token);
        if (rg) {
          const key = `${rg.sheet || ''}!${rg.r1},${rg.c1}:${rg.r2},${rg.c2}`;
          let colorIdx = seen.get(key);
          if (colorIdx === undefined) {
            colorIdx = seen.size % REF_COLORS.length;
            seen.set(key, colorIdx);
          }
          found.push({ token, start: i, end: i + token.length, range: rg, color: REF_COLORS[colorIdx], key });
        }
        i += token.length;
        continue;
      }
      i++;
    }
    return found;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 2. 실시간 엑셀 수식 계산 엔진 (55+ 컴활 핵심 함수 + 배열수식 + D함수)
  // ═══════════════════════════════════════════════════════════════════════════
  function XlError(code) { this.isXlErr = true; this.code = code; }
  const isErr = v => !!(v && typeof v === 'object' && v.isXlErr);
  const isArr = v => !!(v && typeof v === 'object' && v.isXlArr);
  const mkArr = (rows) => ({ isXlArr: true, rows });
  const toScalar = v => {
    if (isErr(v)) return v;
    if (isArr(v)) return v.rows[0]?.[0] ?? '';
    return v;
  };
  const toNum = v => {
    const s = toScalar(v);
    if (isErr(s)) return s;
    if (typeof s === 'number') return Number.isFinite(s) ? s : new XlError('#NUM!');
    if (typeof s === 'boolean') return s ? 1 : 0;
    if (s === null || s === undefined || s === '') return 0;
    const cleaned = String(s).replace(/[,원\s₩￦]/g, '');
    if (cleaned.endsWith('%')) {
      const n = Number(cleaned.slice(0, -1));
      return Number.isFinite(n) ? n / 100 : new XlError('#VALUE!');
    }
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : new XlError('#VALUE!');
  };
  const toBool = v => {
    const s = toScalar(v);
    if (isErr(s)) return s;
    if (typeof s === 'boolean') return s;
    if (typeof s === 'number') return s !== 0;
    const u = String(s || '').trim().toUpperCase();
    if (u === 'TRUE') return true;
    if (u === 'FALSE' || u === '') return false;
    return new XlError('#VALUE!');
  };
  const toStr = v => {
    const s = toScalar(v);
    if (isErr(s)) return s;
    if (s === null || s === undefined) return '';
    if (typeof s === 'boolean') return s ? 'TRUE' : 'FALSE';
    return String(s);
  };
  const flattenVals = (args) => {
    const out = [];
    for (const a of args) {
      if (isArr(a)) { for (const r of a.rows) for (const c of r) out.push(c); }
      else out.push(a);
    }
    return out;
  };
  const parseDateVal = v => {
    const s = toScalar(v);
    if (s instanceof Date && !isNaN(s)) return s;
    if (typeof s === 'number' && s > 10000 && s < 90000) {
      return new Date(Date.UTC(1899, 11, 30) + Math.round(s) * 86400000);
    }
    const str = String(s || '').trim();
    const m = /^(\d{4})[-/.년\s]+(\d{1,2})[-/.월\s]+(\d{1,2})/.exec(str);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
    const d = new Date(str);
    return isNaN(d) ? null : d;
  };
  const fmtDateIso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const dateToSerial = d => Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(1899, 11, 30)) / 86400000);

  function wildcardMatch(text, pattern) {
    const escRe = String(pattern).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
    return new RegExp(`^${escRe}$`, 'i').test(String(text));
  }
  function matchCriteria(val, crit) {
    if (isErr(val) || isErr(crit)) return false;
    const rawC = toScalar(crit);
    if (typeof rawC === 'number') {
      const n = toNum(val);
      return !isErr(n) && val !== '' && n === rawC;
    }
    const cs = String(rawC ?? '');
    const m = /^(<=|>=|<>|=|<|>)(.*)$/.exec(cs);
    if (m) {
      const op = m[1], rhs = m[2];
      const rhsNum = rhs !== '' && Number.isFinite(Number(rhs.replace(/,/g, ''))) ? Number(rhs.replace(/,/g, '')) : null;
      const lhsNum = val !== '' && val !== null && typeof val !== 'boolean' ? toNum(val) : null;
      if (rhsNum !== null && lhsNum !== null && !isErr(lhsNum)) {
        if (op === '=') return lhsNum === rhsNum;
        if (op === '<>') return lhsNum !== rhsNum;
        if (op === '<') return lhsNum < rhsNum;
        if (op === '<=') return lhsNum <= rhsNum;
        if (op === '>') return lhsNum > rhsNum;
        if (op === '>=') return lhsNum >= rhsNum;
      }
      const ls = String(val ?? '').toLowerCase(), rs = rhs.toLowerCase();
      if (op === '=') return /[*?]/.test(rhs) ? wildcardMatch(val ?? '', rhs) : ls === rs;
      if (op === '<>') return /[*?]/.test(rhs) ? !wildcardMatch(val ?? '', rhs) : ls !== rs;
      if (op === '<') return ls < rs;
      if (op === '<=') return ls <= rs;
      if (op === '>') return ls > rs;
      if (op === '>=') return ls >= rs;
    }
    if (/[*?]/.test(cs)) return wildcardMatch(val ?? '', cs);
    const cNum = cs !== '' && Number.isFinite(Number(cs.replace(/,/g, ''))) ? Number(cs.replace(/,/g, '')) : null;
    if (cNum !== null && val !== '' && val !== null) {
      const vn = toNum(val);
      if (!isErr(vn)) return vn === cNum;
    }
    return String(val ?? '').toLowerCase() === cs.toLowerCase();
  }

  function formatNum(val, fmt) {
    if (val === null || val === undefined || val === '') return '';
    if (isErr(val)) return val.code;
    if (typeof val === 'boolean') return val ? 'TRUE' : 'FALSE';
    if (!fmt || fmt === '일반' || fmt === 'General') {
      if (typeof val === 'number') {
        if (!Number.isFinite(val)) return '#NUM!';
        const rounded = Math.round(val * 1e10) / 1e10;
        return String(rounded);
      }
      return String(val);
    }
    const f = String(fmt).trim();
    const sections = f.split(';');
    if (typeof val === 'string' && !Number.isFinite(Number(val.replace(/,/g, '')))) {
      if (sections[3]) return sections[3].replace(/@/g, val).replace(/"([^"]*)"/g, '$1').replace(/\[[^\]]+\]/g, '');
      return val;
    }
    const n = typeof val === 'number' ? val : Number(String(val).replace(/,/g, ''));
    if (!Number.isFinite(n)) return String(val);
    if (/yyyy|yy|mm|dd|aaa/i.test(f) && !/[#0]/.test(f)) {
      const d = parseDateVal(val);
      if (d) {
        const wKo = ['일', '월', '화', '수', '목', '금', '토'][d.getDay()];
        return f
          .replace(/yyyy/gi, String(d.getFullYear()))
          .replace(/yy/gi, String(d.getFullYear()).slice(-2))
          .replace(/mm/gi, String(d.getMonth() + 1).padStart(2, '0'))
          .replace(/dd/gi, String(d.getDate()).padStart(2, '0'))
          .replace(/aaaa/gi, wKo + '요일')
          .replace(/aaa/gi, wKo);
      }
    }
    let sec = sections[0];
    if (n < 0 && sections[1]) sec = sections[1];
    else if (n === 0 && sections[2]) sec = sections[2];
    sec = sec.replace(/\[[^\]]+\]/g, '');
    const isPct = sec.includes('%');
    const numVal = isPct ? n * 100 : (n < 0 && sections[1] ? Math.abs(n) : n);
    const decMatch = /\.([0#]+)/.exec(sec);
    const dec = decMatch ? decMatch[1].length : 0;
    const useComma = sec.includes(',');
    const absStr = useComma
      ? numVal.toLocaleString('ko-KR', { minimumFractionDigits: dec, maximumFractionDigits: dec })
      : numVal.toFixed(dec);
    const stripped = sec.replace(/"([^"]*)"/g, '$1');
    const prefix = /^[^#0.,?]+/.exec(stripped)?.[0] || '';
    const suffix = /[^#0.,?]+$/.exec(stripped)?.[0] || '';
    if (n === 0 && sections[2] && !/[#0]/.test(sections[2])) return stripped.trim();
    return `${prefix}${absStr}${suffix}`;
  }

  function tokenize(expr) {
    const toks = [];
    let i = 0;
    while (i < expr.length) {
      const ch = expr[i];
      if (/\s/.test(ch)) { i++; continue; }
      if (ch === '"') {
        let s = ''; i++;
        while (i < expr.length) {
          if (expr[i] === '"' && expr[i + 1] === '"') { s += '"'; i += 2; continue; }
          if (expr[i] === '"') { i++; break; }
          s += expr[i++];
        }
        toks.push({ t: 'str', v: s });
        continue;
      }
      const two = expr.slice(i, i + 2);
      if (two === '<=' || two === '>=' || two === '<>') { toks.push({ t: 'op', v: two }); i += 2; continue; }
      if ('+-*/^&=<>(),%'.includes(ch)) { toks.push({ t: ch === '(' || ch === ')' || ch === ',' ? ch : 'op', v: ch }); i++; continue; }
      const nm = /^\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(expr.slice(i));
      if (nm) { toks.push({ t: 'num', v: Number(nm[0]) }); i += nm[0].length; continue; }
      const rm = /^(?:(?:'[^']+'|[가-힣A-Za-z0-9_\-]+)!)?\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?(?![A-Za-z0-9_(])/.exec(expr.slice(i));
      if (rm) { toks.push({ t: 'ref', v: rm[0] }); i += rm[0].length; continue; }
      const idm = /^[A-Za-z_][A-Za-z0-9_.]*/.exec(expr.slice(i));
      if (idm) { toks.push({ t: 'id', v: idm[0] }); i += idm[0].length; continue; }
      i++;
    }
    return toks;
  }

  function applyBinary(op, lv, rv) {
    if (isErr(lv)) return lv;
    if (isErr(rv)) return rv;
    if (isArr(lv) || isArr(rv)) {
      const aR = isArr(lv) ? lv.rows : [[lv]];
      const bR = isArr(rv) ? rv.rows : [[rv]];
      const R = Math.max(aR.length, bR.length);
      const C = Math.max(aR[0]?.length || 1, bR[0]?.length || 1);
      const out = [];
      for (let r = 0; r < R; r++) {
        const row = [];
        for (let c = 0; c < C; c++) {
          const av = aR[r % aR.length][c % aR[0].length];
          const bv = bR[r % bR.length][c % bR[0].length];
          row.push(applyBinary(op, av, bv));
        }
        out.push(row);
      }
      return mkArr(out);
    }
    if (op === '&') {
      const a = toStr(lv), b = toStr(rv);
      return isErr(a) ? a : isErr(b) ? b : a + b;
    }
    if (op === '=' || op === '<>' || op === '<' || op === '<=' || op === '>' || op === '>=') {
      let cmp;
      if (typeof lv === 'number' && typeof rv === 'number') cmp = lv - rv;
      else if (typeof lv === 'boolean' && typeof rv === 'boolean') cmp = (lv ? 1 : 0) - (rv ? 1 : 0);
      else {
        const ln = lv !== '' && typeof lv !== 'boolean' ? Number(String(lv).replace(/,/g, '')) : NaN;
        const rn = rv !== '' && typeof rv !== 'boolean' ? Number(String(rv).replace(/,/g, '')) : NaN;
        if (Number.isFinite(ln) && Number.isFinite(rn) && lv !== '' && rv !== '') cmp = ln - rn;
        else {
          const ls = String(lv ?? '').toLowerCase(), rs = String(rv ?? '').toLowerCase();
          cmp = ls < rs ? -1 : ls > rs ? 1 : 0;
        }
      }
      if (op === '=') return cmp === 0;
      if (op === '<>') return cmp !== 0;
      if (op === '<') return cmp < 0;
      if (op === '<=') return cmp <= 0;
      if (op === '>') return cmp > 0;
      return cmp >= 0;
    }
    const a = toNum(lv), b = toNum(rv);
    if (isErr(a)) return a;
    if (isErr(b)) return b;
    if (op === '+') return a + b;
    if (op === '-') return a - b;
    if (op === '*') return a * b;
    if (op === '/') return b === 0 ? new XlError('#DIV/0!') : a / b;
    if (op === '^') return Math.pow(a, b);
    return new XlError('#VALUE!');
  }

  function evalDatabaseFn(kind, args) {
    if (args.length < 3 || !isArr(args[0]) || !isArr(args[2])) return new XlError('#VALUE!');
    const db = args[0].rows, fieldArg = toScalar(args[1]), crit = args[2].rows;
    if (!db.length || crit.length < 2) return new XlError('#VALUE!');
    const headers = db[0].map(x => String(x ?? '').trim());
    let fCol = -1;
    if (typeof fieldArg === 'number') fCol = Math.floor(fieldArg) - 1;
    else fCol = headers.findIndex(hd => hd.toLowerCase() === String(fieldArg ?? '').trim().toLowerCase());
    if (fCol < 0 || fCol >= headers.length) return new XlError('#VALUE!');
    const cHeaders = crit[0].map(x => String(x ?? '').trim());
    const matched = [];
    for (let r = 1; r < db.length; r++) {
      let rowOk = false;
      for (let cr = 1; cr < crit.length; cr++) {
        let andOk = true, hasAny = false;
        for (let cc = 0; cc < cHeaders.length; cc++) {
          const cv = crit[cr]?.[cc];
          if (cv === '' || cv === null || cv === undefined) continue;
          hasAny = true;
          const dbCol = headers.findIndex(hd => hd.toLowerCase() === cHeaders[cc].toLowerCase());
          if (dbCol < 0 || !matchCriteria(db[r][dbCol], cv)) { andOk = false; break; }
        }
        if (hasAny && andOk) { rowOk = true; break; }
        if (!hasAny) { rowOk = true; break; }
      }
      if (rowOk) matched.push(db[r][fCol]);
    }
    const nums = matched.filter(v => v !== '' && v !== null && typeof v !== 'boolean' && Number.isFinite(Number(String(v).replace(/,/g, '')))).map(v => Number(String(v).replace(/,/g, '')));
    if (kind === 'DSUM') return nums.reduce((a, b) => a + b, 0);
    if (kind === 'DAVERAGE') return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : new XlError('#DIV/0!');
    if (kind === 'DCOUNT') return nums.length;
    if (kind === 'DCOUNTA') return matched.filter(v => v !== '' && v !== null && v !== undefined).length;
    if (kind === 'DMAX') return nums.length ? Math.max(...nums) : 0;
    if (kind === 'DMIN') return nums.length ? Math.min(...nums) : 0;
    if (kind === 'DGET') return matched.length === 1 ? matched[0] : matched.length === 0 ? new XlError('#VALUE!') : new XlError('#NUM!');
    return new XlError('#NAME?');
  }

  function callFn(name, rawArgs, ctx) {
    const fn = name.toUpperCase();
    if (fn === 'IF') {
      const cond = rawArgs[0]();
      if (isErr(cond)) return cond;
      if (isArr(cond)) {
        const tVal = rawArgs[1] ? rawArgs[1]() : true;
        const fVal = rawArgs[2] ? rawArgs[2]() : false;
        const tR = isArr(tVal) ? tVal.rows : [[tVal]];
        const fR = isArr(fVal) ? fVal.rows : [[fVal]];
        return mkArr(cond.rows.map((row, ri) => row.map((cv, ci) => {
          const b = toBool(cv);
          if (isErr(b)) return b;
          return b ? tR[ri % tR.length][ci % tR[0].length] : fR[ri % fR.length][ci % fR[0].length];
        })));
      }
      const b = toBool(cond);
      if (isErr(b)) return b;
      return b ? (rawArgs[1] ? rawArgs[1]() : true) : (rawArgs[2] ? rawArgs[2]() : false);
    }
    if (fn === 'IFERROR') {
      const v = rawArgs[0] ? rawArgs[0]() : new XlError('#VALUE!');
      return isErr(v) ? (rawArgs[1] ? rawArgs[1]() : '') : v;
    }
    if (fn === 'IFS') {
      for (let i = 0; i + 1 < rawArgs.length; i += 2) {
        const b = toBool(rawArgs[i]());
        if (isErr(b)) return b;
        if (b) return rawArgs[i + 1]();
      }
      return new XlError('#N/A');
    }
    if (fn === 'ISERROR') return isErr(rawArgs[0]?.());
    if (fn === 'ISNA') { const v = rawArgs[0]?.(); return isErr(v) && v.code === '#N/A'; }
    if (fn === 'ROW') {
      if (!rawArgs.length) return (ctx.curRow ?? 0) + 1;
      const meta = rawArgs[0].refMeta;
      return meta ? meta.r1 + 1 : (ctx.curRow ?? 0) + 1;
    }
    if (fn === 'COLUMN') {
      if (!rawArgs.length) return (ctx.curCol ?? 0) + 1;
      const meta = rawArgs[0].refMeta;
      return meta ? meta.c1 + 1 : (ctx.curCol ?? 0) + 1;
    }

    const args = rawArgs.map(f => f());
    if (/^(DSUM|DAVERAGE|DCOUNT|DCOUNTA|DMAX|DMIN|DGET)$/.test(fn)) return evalDatabaseFn(fn, args);

    const numList = (arr) => {
      const out = [];
      for (const x of flattenVals(arr)) {
        if (isErr(x)) return x;
        if (typeof x === 'number' && Number.isFinite(x)) out.push(x);
      }
      return out;
    };
    if (fn === 'SUM') { const ns = numList(args); return isErr(ns) ? ns : ns.reduce((a, b) => a + b, 0); }
    if (fn === 'AVERAGE') { const ns = numList(args); if (isErr(ns)) return ns; return ns.length ? ns.reduce((a, b) => a + b, 0) / ns.length : new XlError('#DIV/0!'); }
    if (fn === 'COUNT') { const ns = numList(args); return isErr(ns) ? ns : ns.length; }
    if (fn === 'COUNTA') return flattenVals(args).filter(v => v !== '' && v !== null && v !== undefined).length;
    if (fn === 'COUNTBLANK') return flattenVals(args).filter(v => v === '' || v === null || v === undefined).length;
    if (fn === 'MAX') { const ns = numList(args); return isErr(ns) ? ns : (ns.length ? Math.max(...ns) : 0); }
    if (fn === 'MIN') { const ns = numList(args); return isErr(ns) ? ns : (ns.length ? Math.min(...ns) : 0); }
    if (fn === 'LARGE' || fn === 'SMALL') {
      const ns = numList([args[0]]), k = toNum(args[1]);
      if (isErr(ns)) return ns; if (isErr(k)) return k;
      const sorted = [...ns].sort((a, b) => fn === 'LARGE' ? b - a : a - b);
      const idx = Math.floor(k) - 1;
      return idx >= 0 && idx < sorted.length ? sorted[idx] : new XlError('#NUM!');
    }
    if (fn === 'MEDIAN') {
      const ns = numList(args); if (isErr(ns)) return ns;
      if (!ns.length) return new XlError('#NUM!');
      ns.sort((a, b) => a - b);
      const m = Math.floor(ns.length / 2);
      return ns.length % 2 ? ns[m] : (ns[m - 1] + ns[m]) / 2;
    }
    if (fn === 'PRODUCT') { const ns = numList(args); return isErr(ns) ? ns : (ns.length ? ns.reduce((a, b) => a * b, 1) : 0); }
    if (fn === 'SUMPRODUCT') {
      const flat = args.map(a => flattenVals([a]).map(v => typeof v === 'boolean' ? (v ? 1 : 0) : (typeof v === 'number' ? v : 0)));
      const len = flat[0]?.length || 0;
      let sum = 0;
      for (let i = 0; i < len; i++) { let p = 1; for (const f of flat) p *= (f[i] ?? 0); sum += p; }
      return sum;
    }
    if (fn === 'COUNTIF') { const vals = flattenVals([args[0]]), crit = args[1]; return vals.filter(v => matchCriteria(v, crit)).length; }
    if (fn === 'SUMIF' || fn === 'AVERAGEIF') {
      const cVals = flattenVals([args[0]]), crit = args[1];
      const sVals = args[2] ? flattenVals([args[2]]) : cVals;
      let sum = 0, cnt = 0;
      for (let i = 0; i < cVals.length; i++) {
        if (matchCriteria(cVals[i], crit)) {
          const n = toNum(sVals[i]);
          if (!isErr(n)) { sum += n; cnt++; }
        }
      }
      return fn === 'SUMIF' ? sum : (cnt ? sum / cnt : new XlError('#DIV/0!'));
    }
    if (fn === 'COUNTIFS') {
      const pairs = [];
      for (let i = 0; i + 1 < args.length; i += 2) pairs.push([flattenVals([args[i]]), args[i + 1]]);
      const len = pairs[0]?.[0]?.length || 0;
      let cnt = 0;
      for (let k = 0; k < len; k++) if (pairs.every(([arr, c]) => matchCriteria(arr[k], c))) cnt++;
      return cnt;
    }
    if (fn === 'SUMIFS' || fn === 'AVERAGEIFS' || fn === 'MAXIFS' || fn === 'MINIFS') {
      const target = flattenVals([args[0]]);
      const pairs = [];
      for (let i = 1; i + 1 < args.length; i += 2) pairs.push([flattenVals([args[i]]), args[i + 1]]);
      const matched = [];
      for (let k = 0; k < target.length; k++) {
        if (pairs.every(([arr, c]) => matchCriteria(arr[k], c))) {
          const n = toNum(target[k]);
          if (!isErr(n)) matched.push(n);
        }
      }
      if (fn === 'SUMIFS') return matched.reduce((a, b) => a + b, 0);
      if (fn === 'AVERAGEIFS') return matched.length ? matched.reduce((a, b) => a + b, 0) / matched.length : new XlError('#DIV/0!');
      if (fn === 'MAXIFS') return matched.length ? Math.max(...matched) : 0;
      return matched.length ? Math.min(...matched) : 0;
    }
    if (fn === 'RANK' || fn === 'RANK.EQ' || fn === 'RANK.AVG') {
      const val = toNum(args[0]), ns = numList([args[1]]), asc = args[2] ? toNum(args[2]) !== 0 : false;
      if (isErr(val) || isErr(ns)) return isErr(val) ? val : ns;
      const sorted = [...ns].sort((a, b) => asc ? a - b : b - a);
      const first = sorted.indexOf(val);
      if (first < 0) return new XlError('#N/A');
      if (fn !== 'RANK.AVG') return first + 1;
      return (first + sorted.lastIndexOf(val)) / 2 + 1;
    }
    if (fn === 'VLOOKUP') {
      const key = toScalar(args[0]), tbl = isArr(args[1]) ? args[1].rows : [[args[1]]];
      const colIdx = toNum(args[2]), approx = args[3] === undefined ? true : toBool(args[3]);
      if (isErr(colIdx)) return colIdx;
      const ci = Math.floor(colIdx) - 1;
      if (ci < 0 || ci >= (tbl[0]?.length || 0)) return new XlError('#REF!');
      if (!approx) {
        for (const r of tbl) if (matchCriteria(r[0], key)) return r[ci] ?? '';
        return new XlError('#N/A');
      }
      const kn = toNum(key);
      let best = -1;
      for (let ri = 0; ri < tbl.length; ri++) {
        const rn = toNum(tbl[ri][0]);
        if (!isErr(kn) && !isErr(rn)) { if (rn <= kn) best = ri; else break; }
        else if (String(tbl[ri][0] ?? '').toLowerCase() <= String(key ?? '').toLowerCase()) best = ri;
      }
      return best >= 0 ? (tbl[best][ci] ?? '') : new XlError('#N/A');
    }
    if (fn === 'HLOOKUP') {
      const key = toScalar(args[0]), tbl = isArr(args[1]) ? args[1].rows : [[args[1]]];
      const rowIdx = toNum(args[2]), approx = args[3] === undefined ? true : toBool(args[3]);
      if (isErr(rowIdx)) return rowIdx;
      const ri = Math.floor(rowIdx) - 1;
      if (ri < 0 || ri >= tbl.length) return new XlError('#REF!');
      const top = tbl[0] || [];
      if (!approx) {
        for (let ci = 0; ci < top.length; ci++) if (matchCriteria(top[ci], key)) return tbl[ri][ci] ?? '';
        return new XlError('#N/A');
      }
      const kn = toNum(key);
      let best = -1;
      for (let ci = 0; ci < top.length; ci++) {
        const cn = toNum(top[ci]);
        if (!isErr(kn) && !isErr(cn)) { if (cn <= kn) best = ci; else break; }
        else if (String(top[ci] ?? '').toLowerCase() <= String(key ?? '').toLowerCase()) best = ci;
      }
      return best >= 0 ? (tbl[ri][best] ?? '') : new XlError('#N/A');
    }
    if (fn === 'MATCH') {
      const key = toScalar(args[0]), list = flattenVals([args[1]]);
      const type = args[2] === undefined ? 1 : toNum(args[2]);
      if (isErr(type)) return type;
      if (type === 0) {
        for (let i = 0; i < list.length; i++) if (matchCriteria(list[i], key)) return i + 1;
        return new XlError('#N/A');
      }
      const kn = toNum(key);
      let best = -1;
      for (let i = 0; i < list.length; i++) {
        const vn = toNum(list[i]);
        if (type > 0) { if (!isErr(kn) && !isErr(vn) && vn <= kn) best = i; else if (!isErr(kn) && !isErr(vn)) break; }
        else { if (!isErr(kn) && !isErr(vn) && vn >= kn) best = i; else if (!isErr(kn) && !isErr(vn)) break; }
      }
      return best >= 0 ? best + 1 : new XlError('#N/A');
    }
    if (fn === 'INDEX') {
      const tbl = isArr(args[0]) ? args[0].rows : [[args[0]]];
      const rIdx = toNum(args[1]), cIdx = args[2] !== undefined ? toNum(args[2]) : 1;
      if (isErr(rIdx) || isErr(cIdx)) return isErr(rIdx) ? rIdx : cIdx;
      const r = Math.floor(rIdx), c = Math.floor(cIdx);
      if (tbl.length === 1 && args[2] === undefined) return r >= 1 && r <= tbl[0].length ? tbl[0][r - 1] : new XlError('#REF!');
      if (r < 1 || r > tbl.length || c < 1 || c > (tbl[0]?.length || 0)) return new XlError('#REF!');
      return tbl[r - 1][c - 1] ?? '';
    }
    if (fn === 'XLOOKUP') {
      const key = toScalar(args[0]), lArr = flattenVals([args[1]]), rArr = flattenVals([args[2]]);
      const notFound = args[3] !== undefined ? toScalar(args[3]) : new XlError('#N/A');
      for (let i = 0; i < lArr.length; i++) if (matchCriteria(lArr[i], key)) return rArr[i] ?? '';
      return notFound;
    }
    if (fn === 'CHOOSE') {
      const idx = toNum(args[0]);
      if (isErr(idx)) return idx;
      const k = Math.floor(idx);
      return k >= 1 && k < args.length ? toScalar(args[k]) : new XlError('#VALUE!');
    }
    if (fn === 'ROWS') return isArr(args[0]) ? args[0].rows.length : 1;
    if (fn === 'COLUMNS') return isArr(args[0]) ? (args[0].rows[0]?.length || 1) : 1;
    if (fn === 'AND') { for (const v of flattenVals(args)) { const b = toBool(v); if (isErr(b)) return b; if (!b) return false; } return true; }
    if (fn === 'OR') { for (const v of flattenVals(args)) { const b = toBool(v); if (isErr(b)) return b; if (b) return true; } return false; }
    if (fn === 'NOT') { const b = toBool(args[0]); return isErr(b) ? b : !b; }
    if (fn === 'ISBLANK') { const v = toScalar(args[0]); return v === '' || v === null || v === undefined; }
    if (fn === 'ISNUMBER') return typeof toScalar(args[0]) === 'number';
    if (fn === 'ISTEXT') return typeof toScalar(args[0]) === 'string';
    if (fn === 'ROUND' || fn === 'ROUNDUP' || fn === 'ROUNDDOWN') {
      const n = toNum(args[0]), d = toNum(args[1] ?? 0);
      if (isErr(n) || isErr(d)) return isErr(n) ? n : d;
      const f = Math.pow(10, Math.trunc(d));
      if (fn === 'ROUND') return Math.round(n * f) / f;
      if (fn === 'ROUNDUP') return (n >= 0 ? Math.ceil(n * f) : Math.floor(n * f)) / f;
      return Math.trunc(n * f) / f;
    }
    if (fn === 'INT') { const n = toNum(args[0]); return isErr(n) ? n : Math.floor(n); }
    if (fn === 'TRUNC') { const n = toNum(args[0]), d = toNum(args[1] ?? 0); if (isErr(n) || isErr(d)) return new XlError('#VALUE!'); const f = Math.pow(10, Math.trunc(d)); return Math.trunc(n * f) / f; }
    if (fn === 'ABS') { const n = toNum(args[0]); return isErr(n) ? n : Math.abs(n); }
    if (fn === 'MOD') { const a = toNum(args[0]), b = toNum(args[1]); if (isErr(a) || isErr(b)) return new XlError('#VALUE!'); return b === 0 ? new XlError('#DIV/0!') : a - b * Math.floor(a / b); }
    if (fn === 'QUOTIENT') { const a = toNum(args[0]), b = toNum(args[1]); if (isErr(a) || isErr(b)) return new XlError('#VALUE!'); return b === 0 ? new XlError('#DIV/0!') : Math.trunc(a / b); }
    if (fn === 'POWER') { const a = toNum(args[0]), b = toNum(args[1]); return isErr(a) || isErr(b) ? new XlError('#VALUE!') : Math.pow(a, b); }
    if (fn === 'SQRT') { const a = toNum(args[0]); return isErr(a) ? a : (a < 0 ? new XlError('#NUM!') : Math.sqrt(a)); }
    if (fn === 'LEFT') { const s = toStr(args[0]), n = toNum(args[1] ?? 1); return isErr(s) || isErr(n) ? new XlError('#VALUE!') : s.slice(0, Math.max(0, Math.floor(n))); }
    if (fn === 'RIGHT') { const s = toStr(args[0]), n = toNum(args[1] ?? 1); return isErr(s) || isErr(n) ? new XlError('#VALUE!') : (n <= 0 ? '' : s.slice(-Math.floor(n))); }
    if (fn === 'MID') { const s = toStr(args[0]), st = toNum(args[1]), n = toNum(args[2]); return isErr(s) || isErr(st) || isErr(n) ? new XlError('#VALUE!') : s.slice(Math.max(0, Math.floor(st) - 1), Math.max(0, Math.floor(st) - 1) + Math.max(0, Math.floor(n))); }
    if (fn === 'LEN') { const s = toStr(args[0]); return isErr(s) ? s : s.length; }
    if (fn === 'FIND' || fn === 'SEARCH') {
      const needle = toStr(args[0]), hay = toStr(args[1]), st = toNum(args[2] ?? 1);
      if (isErr(needle) || isErr(hay) || isErr(st)) return new XlError('#VALUE!');
      const idx = fn === 'FIND' ? hay.indexOf(needle, Math.max(0, st - 1)) : hay.toLowerCase().indexOf(needle.toLowerCase(), Math.max(0, st - 1));
      return idx >= 0 ? idx + 1 : new XlError('#VALUE!');
    }
    if (fn === 'REPLACE') { const s = toStr(args[0]), st = toNum(args[1]), n = toNum(args[2]), nw = toStr(args[3]); return isErr(s) || isErr(st) || isErr(n) || isErr(nw) ? new XlError('#VALUE!') : s.slice(0, st - 1) + nw + s.slice(st - 1 + n); }
    if (fn === 'SUBSTITUTE') {
      const s = toStr(args[0]), o = toStr(args[1]), nw = toStr(args[2]);
      if (isErr(s) || isErr(o) || isErr(nw)) return new XlError('#VALUE!');
      if (args[3] !== undefined) { const nth = Math.floor(toNum(args[3])); let cnt = 0; return s.replace(new RegExp(o.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), m => (++cnt === nth ? nw : m)); }
      return s.split(o).join(nw);
    }
    if (fn === 'UPPER') return toStr(args[0]).toUpperCase();
    if (fn === 'LOWER') return toStr(args[0]).toLowerCase();
    if (fn === 'PROPER') return toStr(args[0]).replace(/\b\w/g, c => c.toUpperCase());
    if (fn === 'TRIM') return toStr(args[0]).trim().replace(/\s+/g, ' ');
    if (fn === 'REPT') { const s = toStr(args[0]), n = toNum(args[1]); return isErr(n) ? n : s.repeat(Math.max(0, Math.floor(n))); }
    if (fn === 'CONCAT' || fn === 'CONCATENATE') return flattenVals(args).map(v => toStr(v)).join('');
    if (fn === 'VALUE') return toNum(args[0]);
    if (fn === 'TEXT') return formatNum(toScalar(args[0]), toStr(args[1]));
    if (fn === 'DATE') { const y = toNum(args[0]), m = toNum(args[1]), d = toNum(args[2]); return isErr(y) || isErr(m) || isErr(d) ? new XlError('#VALUE!') : fmtDateIso(new Date(y, m - 1, d)); }
    if (fn === 'TODAY') return fmtDateIso(new Date());
    if (fn === 'YEAR') { const d = parseDateVal(args[0]); return d ? d.getFullYear() : new XlError('#VALUE!'); }
    if (fn === 'MONTH') { const d = parseDateVal(args[0]); return d ? d.getMonth() + 1 : new XlError('#VALUE!'); }
    if (fn === 'DAY') { const d = parseDateVal(args[0]); return d ? d.getDate() : new XlError('#VALUE!'); }
    if (fn === 'WEEKDAY') {
      const d = parseDateVal(args[0]), tp = args[1] !== undefined ? toNum(args[1]) : 1;
      if (!d || isErr(tp)) return new XlError('#VALUE!');
      const dow = d.getDay();
      if (tp === 1) return dow + 1;
      if (tp === 2) return dow === 0 ? 7 : dow;
      if (tp === 3) return dow === 0 ? 6 : dow - 1;
      return dow + 1;
    }
    if (fn === 'DATEDIF') {
      const d1 = parseDateVal(args[0]), d2 = parseDateVal(args[1]), u = toStr(args[2]).toUpperCase();
      if (!d1 || !d2) return new XlError('#VALUE!');
      if (u === 'D') return dateToSerial(d2) - dateToSerial(d1);
      if (u === 'Y') { let y = d2.getFullYear() - d1.getFullYear(); if (d2.getMonth() < d1.getMonth() || (d2.getMonth() === d1.getMonth() && d2.getDate() < d1.getDate())) y--; return y; }
      if (u === 'M') return (d2.getFullYear() - d1.getFullYear()) * 12 + (d2.getMonth() - d1.getMonth()) - (d2.getDate() < d1.getDate() ? 1 : 0);
      return new XlError('#NUM!');
    }
    if (fn === 'EDATE' || fn === 'EOMONTH') {
      const d = parseDateVal(args[0]), m = toNum(args[1]);
      if (!d || isErr(m)) return new XlError('#VALUE!');
      const res = fn === 'EDATE' ? new Date(d.getFullYear(), d.getMonth() + Math.trunc(m), d.getDate()) : new Date(d.getFullYear(), d.getMonth() + Math.trunc(m) + 1, 0);
      return fmtDateIso(res);
    }
    if (fn === 'PMT') {
      const r = toNum(args[0]), n = toNum(args[1]), pv = toNum(args[2]), fv = toNum(args[3] ?? 0), tp = toNum(args[4] ?? 0);
      if (isErr(r) || isErr(n) || isErr(pv)) return new XlError('#VALUE!');
      if (r === 0) return -(pv + fv) / n;
      const pvif = Math.pow(1 + r, n);
      return -(r * (pv * pvif + fv)) / ((pvif - 1) * (1 + r * tp));
    }
    return new XlError('#NAME?');
  }

  function evalFormula(formula, getCellVal, ctx = {}) {
    let src = String(formula || '').trim();
    if (src.startsWith('{=') && src.endsWith('}')) src = src.slice(1, -1);
    if (!src.startsWith('=')) {
      if (src === '') return '';
      const cleaned = src.replace(/,/g, '');
      if (/^-?\d+(?:\.\d+)?$/.test(cleaned)) return Number(cleaned);
      if (/^-?\d+(?:\.\d+)?%$/.test(cleaned)) return Number(cleaned.slice(0, -1)) / 100;
      if (src.toUpperCase() === 'TRUE') return true;
      if (src.toUpperCase() === 'FALSE') return false;
      return src;
    }
    const toks = tokenize(src.slice(1));
    let pos = 0;
    const peek = () => toks[pos];
    const next = () => toks[pos++];

    function parseCmp() {
      let left = parseConcat();
      while (peek()?.t === 'op' && ['=', '<>', '<', '<=', '>', '>='].includes(peek().v)) left = applyBinary(next().v, left, parseConcat());
      return left;
    }
    function parseConcat() {
      let left = parseAdd();
      while (peek()?.t === 'op' && peek().v === '&') { next(); left = applyBinary('&', left, parseAdd()); }
      return left;
    }
    function parseAdd() {
      let left = parseMul();
      while (peek()?.t === 'op' && (peek().v === '+' || peek().v === '-')) left = applyBinary(next().v, left, parseMul());
      return left;
    }
    function parseMul() {
      let left = parsePow();
      while (peek()?.t === 'op' && (peek().v === '*' || peek().v === '/')) left = applyBinary(next().v, left, parsePow());
      return left;
    }
    function parsePow() {
      let left = parseUnary();
      while (peek()?.t === 'op' && peek().v === '^') { next(); left = applyBinary('^', left, parseUnary()); }
      return left;
    }
    function parseUnary() {
      if (peek()?.t === 'op' && peek().v === '-') { next(); return applyBinary('*', -1, parseUnary()); }
      if (peek()?.t === 'op' && peek().v === '+') { next(); return parseUnary(); }
      let v = parsePrimary();
      while (peek()?.t === 'op' && peek().v === '%') { next(); v = applyBinary('/', v, 100); }
      return v;
    }
    function parsePrimary() {
      const tk = peek();
      if (!tk) return '';
      if (tk.t === 'num') { next(); return tk.v; }
      if (tk.t === 'str') { next(); return tk.v; }
      if (tk.t === '(') { next(); const v = parseCmp(); if (peek()?.t === ')') next(); return v; }
      if (tk.t === 'ref') {
        next();
        const rg = parseRange(tk.v);
        if (!rg) return new XlError('#REF!');
        if (rg.r1 === rg.r2 && rg.c1 === rg.c2) return getCellVal(rg.sheet, rg.r1, rg.c1);
        const rows = [];
        for (let r = rg.r1; r <= rg.r2; r++) {
          const row = [];
          for (let c = rg.c1; c <= rg.c2; c++) row.push(getCellVal(rg.sheet, r, c));
          rows.push(row);
        }
        return mkArr(rows);
      }
      if (tk.t === 'id') {
        next();
        const u = tk.v.toUpperCase();
        if (peek()?.t === '(') {
          next();
          const argThunks = [];
          if (peek()?.t !== ')') {
            while (pos < toks.length) {
              const startPos = pos;
              let depth = 0, endPos = pos;
              while (endPos < toks.length) {
                const tt = toks[endPos].t;
                if (tt === '(') depth++;
                else if (tt === ')') { if (depth === 0) break; depth--; }
                else if (tt === ',' && depth === 0) break;
                endPos++;
              }
              const sliceStart = startPos, sliceEnd = endPos;
              const thunk = () => {
                const saved = pos;
                pos = sliceStart;
                const val = sliceStart === sliceEnd ? '' : parseCmp();
                pos = saved;
                return val;
              };
              if (sliceEnd - sliceStart === 1 && toks[sliceStart].t === 'ref') thunk.refMeta = parseRange(toks[sliceStart].v);
              argThunks.push(thunk);
              pos = endPos;
              if (peek()?.t === ',') { next(); continue; }
              break;
            }
          }
          if (peek()?.t === ')') next();
          return callFn(u, argThunks, ctx);
        }
        if (u === 'TRUE') return true;
        if (u === 'FALSE') return false;
        return new XlError('#NAME?');
      }
      next();
      return new XlError('#VALUE!');
    }
    try { return toScalar(parseCmp()); } catch { return new XlError('#VALUE!'); }
  }

  function recalcWorkbook(wb) {
    const sheets = wb.sheets || [];
    const byName = new Map(sheets.map(s => [s.name, s]));
    const active = sheets[wb.activeSheet || 0] || sheets[0];
    const cache = new Map(), visiting = new Set();

    function getVal(sheetName, r, c) {
      const sh = sheetName ? (byName.get(sheetName) || active) : active;
      if (!sh) return '';
      const key = `${sh.name}!${r},${c}`;
      if (cache.has(key)) return cache.get(key);
      if (visiting.has(key)) return new XlError('#REF!');
      const raw = sh.cells?.[`${idxToCol(c)}${r + 1}`];
      const cell = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : { v: raw };
      const rawVal = cell.f != null ? cell.f : cell.v;
      if (rawVal === undefined || rawVal === null || rawVal === '') { cache.set(key, ''); return ''; }
      const sVal = String(rawVal);
      if (sVal.startsWith('=') || sVal.startsWith('{=')) {
        visiting.add(key);
        const computed = evalFormula(sVal, getVal, { curRow: r, curCol: c });
        visiting.delete(key);
        cache.set(key, computed);
        return computed;
      }
      const parsed = evalFormula(sVal, getVal, { curRow: r, curCol: c });
      cache.set(key, parsed);
      return parsed;
    }

    const result = new Map();
    for (const sh of sheets) {
      const shMap = new Map();
      for (const addr of Object.keys(sh.cells || {})) {
        const ref = parseRef(addr);
        if (ref) shMap.set(ref.addr, getVal(sh.name, ref.row, ref.col));
      }
      result.set(sh.name, shMap);
    }
    return result;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 3. Office 2021 Fluent 벡터 SVG 아이콘 라이브러리 (이모지 0% · 실제 엑셀 아이콘 재현)
  // ═══════════════════════════════════════════════════════════════════════════
  const svgIco = (body, sz = 16, vb = 16) =>
    `<svg class="xl-svg" width="${sz}" height="${sz}" viewBox="0 0 ${vb} ${vb}" fill="none" aria-hidden="true">${body}</svg>`;

  const IC = {
    excelApp: svgIco('<rect x="1.5" y="2" width="13" height="12" rx="1.8" fill="#185c37"/><rect x="6" y="2" width="8.5" height="6" rx="1" fill="#21a366"/><rect x="6" y="8" width="8.5" height="6" rx="1" fill="#107c41"/><rect x="1" y="4.2" width="7.6" height="7.6" rx="1.2" fill="#107c41" stroke="#fff" stroke-width=".7"/><path d="M3.2 6.2L6.4 9.8M6.4 6.2L3.2 9.8" stroke="#fff" stroke-width="1.4" stroke-linecap="round"/>', 16),
    save: svgIco('<path d="M3 2.5h8.2L13.5 4.8V13a.8.8 0 0 1-.8.8H3.3a.8.8 0 0 1-.8-.8V3.3a.8.8 0 0 1 .5-.8Z" stroke="currentColor" stroke-width="1.2"/><path d="M5 2.5v3.2h5.2V2.5M5 13.8V9.2h6v4.6" stroke="currentColor" stroke-width="1.1"/>', 14),
    undo: svgIco('<path d="M5.5 4.5 2.5 7.2l3 2.8" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/><path d="M3 7.2h6.2a3.3 3.3 0 0 1 0 6.6H7" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>', 14),
    redo: svgIco('<path d="M10.5 4.5 13.5 7.2l-3 2.8" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/><path d="M13 7.2H6.8a3.3 3.3 0 0 0 0 6.6H9" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>', 14),
    search: svgIco('<circle cx="7" cy="7" r="4.5" stroke="currentColor" stroke-width="1.3"/><path d="m10.5 10.5 3 3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>', 13),
    winMin: svgIco('<path d="M3 8h10" stroke="currentColor" stroke-width="1.15"/>', 11),
    winMax: svgIco('<rect x="3.2" y="3.2" width="9.6" height="9.6" stroke="currentColor" stroke-width="1.15"/>', 11),
    winClose: svgIco('<path d="m3.5 3.5 9 9m0-9-9 9" stroke="currentColor" stroke-width="1.2"/>', 11),
    paste: svgIco('<rect x="4" y="3.5" width="13" height="16.5" rx="1.6" fill="#f3d9a4" stroke="#8a6d3b" stroke-width="1.1"/><rect x="7.5" y="2" width="6" height="2.8" rx=".9" fill="#d8a35d" stroke="#8a6d3b" stroke-width="1"/><rect x="8.5" y="8" width="10.5" height="13" rx="1.2" fill="#fff" stroke="#484644" stroke-width="1.1"/><path d="M11 11.5h5.5M11 14.5h5.5M11 17.5h3.5" stroke="#0078d4" stroke-width="1.15" stroke-linecap="round"/>', 24, 24),
    cut: svgIco('<circle cx="4.5" cy="12" r="2" stroke="#484644" stroke-width="1.15"/><circle cx="4.5" cy="4" r="2" stroke="#484644" stroke-width="1.15"/><path d="M6.2 5.2 13.5 11.5M6.2 10.8 13.5 4.5" stroke="#484644" stroke-width="1.15" stroke-linecap="round"/>', 14),
    copy: svgIco('<rect x="5" y="4.5" width="8" height="9.5" rx="1" fill="#fff" stroke="#484644" stroke-width="1.15"/><path d="M3 11.5V3a1 1 0 0 1 1-1h6.5" stroke="#484644" stroke-width="1.15" stroke-linecap="round"/><path d="M7 7.5h4M7 10h4" stroke="#0078d4" stroke-width="1" stroke-linecap="round"/>', 14),
    painter: svgIco('<path d="M3 6.5h10v2.8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6.5Z" fill="#fce100" stroke="#8a6d3b" stroke-width="1"/><path d="M8 10.3V14" stroke="#484644" stroke-width="1.5" stroke-linecap="round"/><path d="M3.5 6.5V3.2h9v3.3" stroke="#8a6d3b" stroke-width="1"/>', 14),
    border: svgIco('<rect x="2.5" y="2.5" width="11" height="11" stroke="#a19f9d" stroke-width="1" stroke-dasharray="1.5 1.2"/><path d="M8 2.5v11M2.5 8h11" stroke="#a19f9d" stroke-width="1" stroke-dasharray="1.5 1.2"/><path d="M2.5 13.5h11" stroke="#323130" stroke-width="1.7"/>', 14),
    fillColor: svgIco('<path d="M6.8 2.8 11.5 7.5 7 12 2.3 7.3l4.5-4.5Z" fill="#e1dfdd" stroke="#484644" stroke-width="1.1"/><path d="M12.5 9.2c0 .9-.8 1.6-1.2 1.6s-1.2-.7-1.2-1.6c0-.8 1.2-2.2 1.2-2.2s1.2 1.4 1.2 2.2Z" fill="#ca5010"/><rect x="2" y="13" width="12" height="2.2" rx=".5" fill="#fff200" stroke="#c8c6c4" stroke-width=".4"/>', 15),
    fontColor: svgIco('<text x="8" y="11" text-anchor="middle" font-size="10.5" font-weight="700" fill="#201f1e" font-family="Malgun Gothic, sans-serif">가</text><rect x="2" y="13" width="12" height="2.2" rx=".5" fill="#c00000"/>', 15),
    alignTop: svgIco('<path d="M2.5 3.5h11M2.5 6.5h7.5M2.5 9.5h11" stroke="#484644" stroke-width="1.15" stroke-linecap="round"/>', 13),
    alignMid: svgIco('<path d="M2.5 5h11M2.5 8h7.5M2.5 11h11" stroke="#484644" stroke-width="1.15" stroke-linecap="round"/>', 13),
    alignBot: svgIco('<path d="M2.5 6.5h11M2.5 9.5h7.5M2.5 12.5h11" stroke="#484644" stroke-width="1.15" stroke-linecap="round"/>', 13),
    alignL: svgIco('<path d="M2.5 4h11M2.5 7.5h7.5M2.5 11h10" stroke="#484644" stroke-width="1.2" stroke-linecap="round"/>', 13),
    alignC: svgIco('<path d="M2.5 4h11M4.2 7.5h7.6M3 11h10" stroke="#484644" stroke-width="1.2" stroke-linecap="round"/>', 13),
    alignR: svgIco('<path d="M2.5 4h11M6 7.5h7.5M3.5 11h10" stroke="#484644" stroke-width="1.2" stroke-linecap="round"/>', 13),
    wrap: svgIco('<path d="M2.5 4h11M2.5 8h8.5a2 2 0 0 1 0 4H8.5m0 0 1.8-1.6M8.5 12l1.8 1.6" stroke="#0078d4" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round"/>', 14),
    merge: svgIco('<rect x="2" y="3.5" width="12" height="9" rx=".8" fill="#fff" stroke="#484644" stroke-width="1"/><path d="M4.5 8h7M6.5 6 4.5 8l2 2M9.5 6l2 2-2 2" stroke="#0078d4" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/>', 14),
    condFmt: svgIco('<rect x="3" y="3" width="18" height="18" rx="1.5" fill="#fff" stroke="#605e5c" stroke-width="1.2"/><rect x="5" y="5.5" width="7" height="3" fill="#e81123" opacity=".8"/><rect x="5" y="10.5" width="13" height="3" fill="#107c41" opacity=".85"/><rect x="5" y="15.5" width="10" height="3" fill="#0078d4" opacity=".8"/>', 22, 24),
    tblFmt: svgIco('<rect x="3" y="3.5" width="18" height="17" rx="1.5" fill="#fff" stroke="#605e5c" stroke-width="1.2"/><rect x="3.6" y="4" width="16.8" height="4.5" fill="#0078d4"/><path d="M3 12.5h18M3 16.5h18M9.5 8.5v12M15 8.5v12" stroke="#a19f9d" stroke-width="1"/>', 22, 24),
    autoSum: svgIco('<path d="M12.5 3.5H4.2l4.4 4.5-4.4 4.5h8.3" stroke="#107c41" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>', 14),
    fillDown: svgIco('<rect x="2.5" y="2.5" width="11" height="11" rx="1" fill="#fff" stroke="#605e5c" stroke-width="1"/><path d="M8 5v6M5.5 8.5 8 11l2.5-2.5" stroke="#0078d4" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>', 14),
    sortFilter: svgIco('<path d="M4.5 4h15l-6 7.2v6.3l-3-1.8v-4.5L4.5 4Z" fill="#e1dfdd" stroke="#484644" stroke-width="1.2" stroke-linejoin="round"/><path d="M17.5 13v7m0 0-2-2m2 2 2-2" stroke="#0078d4" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>', 22, 24),
    find: svgIco('<circle cx="10.5" cy="10.5" r="5.5" stroke="#0078d4" stroke-width="1.6"/><path d="m14.8 14.8 4.7 4.7" stroke="#484644" stroke-width="1.8" stroke-linecap="round"/>', 22, 24),
    pivot: svgIco('<rect x="3" y="3" width="18" height="18" rx="1.5" fill="#fff" stroke="#484644" stroke-width="1.2"/><rect x="3.5" y="3.5" width="17" height="4.5" fill="#107c41"/><rect x="3.5" y="8" width="5" height="12.5" fill="#dff6dd"/><path d="M12 11.5h5v5m0-5-5.5 5.5" stroke="#0078d4" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>', 22, 24),
    chartBar: svgIco('<path d="M3 20h18M4 20V4" stroke="#605e5c" stroke-width="1.3"/><rect x="6.5" y="11" width="3" height="9" fill="#0078d4"/><rect x="11" y="6" width="3" height="14" fill="#107c41"/><rect x="15.5" y="9" width="3" height="11" fill="#ca5010"/>', 22, 24),
    chartLine: svgIco('<path d="M3 13h10M3 13V3" stroke="#605e5c" stroke-width="1.1"/><path d="m4 10.5 3-4 2.5 2 3.5-4.5" stroke="#0078d4" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>', 15),
    chartPie: svgIco('<circle cx="8" cy="8" r="5.5" fill="#0078d4" opacity=".25" stroke="#0078d4" stroke-width="1.2"/><path d="M8 2.5A5.5 5.5 0 0 1 13.5 8H8V2.5Z" fill="#107c41"/>', 15),
    fxBig: svgIco('<text x="12" y="17.5" text-anchor="middle" font-size="15.5" font-style="italic" font-weight="700" fill="#107c41" font-family="Georgia, Times New Roman, serif">fx</text>', 22, 24),
    filter: svgIco('<path d="M3.5 4.5h17l-6.5 7.5v6.5l-4-2V12L3.5 4.5Z" fill="#fff" stroke="#484644" stroke-width="1.3" stroke-linejoin="round"/>', 22, 24),
    filterAdv: svgIco('<path d="M2 3h10l-3.8 4.4v4.6l-2.4-1.3V7.4L2 3Z" fill="#dff6dd" stroke="#107c41" stroke-width="1.15" stroke-linejoin="round"/><path d="M12.5 9.5v4M10.5 11.5h4" stroke="#0078d4" stroke-width="1.4" stroke-linecap="round"/>', 15),
    validate: svgIco('<rect x="3" y="4" width="18" height="16" rx="1.5" fill="#fff" stroke="#605e5c" stroke-width="1.2"/><path d="m6.5 9.5 2 2 4-4" stroke="#107c41" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><circle cx="16.5" cy="15.5" r="3.5" fill="#d13438"/><path d="M14.8 15.5h3.4" stroke="#fff" stroke-width="1.3"/>', 22, 24),
    subtotal: svgIco('<rect x="3" y="3.5" width="18" height="17" rx="1.5" fill="#fff" stroke="#605e5c" stroke-width="1.2"/><path d="M3 9h18M3 15h18" stroke="#a19f9d" stroke-width="1"/><rect x="3.5" y="15.5" width="17" height="4.5" fill="#dff6dd"/><text x="12" y="13.5" text-anchor="middle" font-size="7.5" font-weight="700" fill="#107c41">Σ</text>', 22, 24),
    whatIf: svgIco('<circle cx="12" cy="12" r="8.5" fill="#fff" stroke="#0078d4" stroke-width="1.5"/><text x="12" y="16" text-anchor="middle" font-size="12" font-weight="700" fill="#0078d4">?</text>', 22, 24),
    lock: svgIco('<rect x="5.5" y="10.5" width="13" height="9.5" rx="1.5" fill="#f3d9a4" stroke="#8a6d3b" stroke-width="1.2"/><path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3" stroke="#605e5c" stroke-width="1.5"/>', 22, 24),
    freeze: svgIco('<rect x="3" y="3.5" width="18" height="17" rx="1.5" fill="#fff" stroke="#605e5c" stroke-width="1.2"/><rect x="3.5" y="4" width="17" height="5" fill="#cfe4fa"/><path d="M3 9h18M9 4v16" stroke="#0078d4" stroke-width="1.3"/>', 22, 24),
    vba: svgIco('<rect x="3" y="4" width="18" height="16" rx="1.5" fill="#fff" stroke="#484644" stroke-width="1.2"/><rect x="3.5" y="4.5" width="17" height="3.5" fill="#0078d4"/><text x="12" y="16.5" text-anchor="middle" font-size="9" font-weight="700" fill="#201f1e" font-family="Consolas, monospace">VB</text>', 22, 24),
    macro: svgIco('<rect x="3.5" y="4.5" width="17" height="15" rx="1.5" fill="#fff" stroke="#484644" stroke-width="1.2"/><polygon points="10,8.5 16.5,12 10,15.5" fill="#107c41"/>', 22, 24),
    recDot: svgIco('<circle cx="12" cy="12" r="7.5" fill="#fff" stroke="#605e5c" stroke-width="1.2"/><circle cx="12" cy="12" r="4.5" fill="#c00000"/>', 22, 24),
    pageSet: svgIco('<rect x="4.5" y="3" width="15" height="18" rx="1.2" fill="#fff" stroke="#484644" stroke-width="1.2"/><rect x="7" y="6" width="10" height="12" stroke="#0078d4" stroke-width="1" stroke-dasharray="2 1.2"/>', 22, 24),
    nameMgr: svgIco('<rect x="3" y="4.5" width="18" height="15" rx="1.5" fill="#fff" stroke="#484644" stroke-width="1.2"/><rect x="5" y="7" width="5.5" height="3" fill="#0078d4"/><path d="M12.5 8.5h6M5 13h13.5M5 16.2h9" stroke="#605e5c" stroke-width="1.2" stroke-linecap="round"/>', 22, 24),
    viewNorm: svgIco('<rect x="2" y="2.5" width="12" height="11" rx=".8" stroke="currentColor" stroke-width="1.1"/><path d="M2 6h12M2 9.5h12M6 2.5v11M10 2.5v11" stroke="currentColor" stroke-width=".9"/>', 13),
    viewPage: svgIco('<rect x="2" y="2.5" width="5" height="11" rx=".6" stroke="currentColor" stroke-width="1.1"/><rect x="9" y="2.5" width="5" height="11" rx=".6" stroke="currentColor" stroke-width="1.1"/>', 13),
    viewBreak: svgIco('<rect x="2" y="2.5" width="12" height="11" rx=".8" stroke="currentColor" stroke-width="1.1"/><path d="M8 2.5v11M2 8h12" stroke="#0078d4" stroke-width="1.2" stroke-dasharray="2 1"/>', 13),
    macroMini: svgIco('<rect x="2" y="2.5" width="11" height="10" rx="1" stroke="currentColor" stroke-width="1.1"/><circle cx="11.5" cy="11.5" r="2.5" fill="#107c41"/>', 12),
    launcher: svgIco('<path d="M2 2h6v6M2 2l5.5 5.5M5 7.5h2.5V5" stroke="#605e5c" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"/>', 9, 10),
    chevD: svgIco('<path d="m4 6 4 4 4-4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>', 10),
    chevL: svgIco('<path d="m10 4-4 4 4 4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>', 11),
    chevR: svgIco('<path d="m6 4 4 4-4 4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>', 11),
    plusCircle: svgIco('<circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.15"/><path d="M8 5v6M5 8h6" stroke="currentColor" stroke-width="1.25" stroke-linecap="round"/>', 14),
  };

  // ═══════════════════════════════════════════════════════════════════════════
  // 4. 한국어 MS Excel 2021 리본 메뉴 (실제 2줄 컴팩트 그룹 + 클릭 작동 도구!)
  // ═══════════════════════════════════════════════════════════════════════════
  const RIBBON_TABS = ['홈', '삽입', '페이지 레이아웃', '수식', '데이터', '검토', '보기', '개발 도구'];

  function renderRibbonHtml(tab, activeClickBtn, activeCell) {
    const hit = (id, lbl) => {
      if (!activeClickBtn) return false;
      const a = String(activeClickBtn);
      return a === id || (lbl && a === lbl) || a.includes(id) || id.includes(a);
    };
    const cls = (base, id, lbl, activeOn = false) =>
      `${base}${hit(id, lbl) ? ' is-click' : ''}${activeOn ? ' is-on' : ''}`;
    const mkBig = (id, icon, lbl, act = '') =>
      `<button type="button" class="${cls('xl-rb-big', id, lbl)}" data-xl-cmd="${esc(act || id)}" data-sk-spot="${esc(lbl || id)}"><span class="xl-rb-ic">${icon}</span><span class="xl-rb-tx">${esc(lbl || id)}</span></button>`;
    const mkMini = (id, icon, lbl, act = '', on = false) =>
      `<button type="button" class="${cls('xl-rb-mini', id, lbl, on)}" title="${esc(lbl || id)}" data-xl-cmd="${esc(act || id)}" data-sk-spot="${esc(lbl || id)}">${icon}${lbl ? `<span class="xl-rb-mlbl">${esc(lbl)}</span>` : ''}</button>`;
    const mkGrp = (name, inner, launch = false) =>
      `<div class="xl-rgrp"><div class="xl-rgrp-body">${inner}</div><div class="xl-rgrp-foot"><span>${esc(name)}</span>${launch ? `<span class="xl-launch" title="${esc(name)} 대화상자">${IC.launcher}</span>` : ''}</div></div>`;

    const cBold = !!(activeCell?.bold || activeCell?.header);
    const cItalic = !!activeCell?.italic;
    const cUnder = !!activeCell?.underline;
    const cAlign = activeCell?.align || '';
    const cFmt = activeCell?.fmt || '일반';
    const fmtLabel = cFmt === '일반' ? '일반' : cFmt.includes('%') ? '백분율' : cFmt.includes('₩') || cFmt.includes('원') ? '통화' : cFmt.includes(',') ? '숫자' : '사용자 지정';

    if (tab === '홈') {
      const gClip = mkGrp('클립보드',
        `${mkBig('붙여넣기', IC.paste, '붙여넣기', 'paste')}` +
        `<div class="xl-rb-col">` +
          `${mkMini('잘라내기', IC.cut, '잘라내기', 'cut')}` +
          `${mkMini('복사', IC.copy, '복사', 'copy')}` +
          `${mkMini('서식 복사', IC.painter, '서식 복사', 'fmt_copy')}` +
        `</div>`, true);

      const gFont = mkGrp('글꼴',
        `<div class="xl-rb-stack">` +
          `<div class="xl-rb-row">` +
            `<span class="xl-rcombo xl-rc-font">맑은 고딕 ${IC.chevD}</span>` +
            `<span class="xl-rcombo xl-rc-sz">11 ${IC.chevD}</span>` +
            `<button type="button" class="xl-rb-icbtn" title="글꼴 크기 크게" data-xl-cmd="noop"><b>가</b><span class="xl-up">▲</span></button>` +
            `<button type="button" class="xl-rb-icbtn" title="글꼴 크기 작게" data-xl-cmd="noop"><span style="font-size:9.5px;font-weight:700">가</span><span class="xl-dn">▼</span></button>` +
          `</div>` +
          `<div class="xl-rb-row">` +
            `<button type="button" class="${cls('xl-rb-icbtn', '굵게', '굵게', cBold)}" title="굵게 (Ctrl+B)" data-xl-cmd="bold" data-sk-spot="굵게"><b>가</b></button>` +
            `<button type="button" class="${cls('xl-rb-icbtn', '기울임꼴', '기울임꼴', cItalic)}" title="기울임꼴 (Ctrl+I)" data-xl-cmd="italic" data-sk-spot="기울임꼴"><i style="font-style:italic">가</i></button>` +
            `<button type="button" class="${cls('xl-rb-icbtn', '밑줄', '밑줄', cUnder)}" title="밑줄 (Ctrl+U)" data-xl-cmd="underline" data-sk-spot="밑줄"><u style="text-decoration:underline">가</u></button>` +
            `<span class="xl-rb-sep"></span>` +
            `<button type="button" class="${cls('xl-rb-icbtn', '테두리', '테두리')}" title="모든 테두리" data-xl-cmd="border" data-sk-spot="테두리">${IC.border}</button>` +
            `<button type="button" class="${cls('xl-rb-icbtn', '채우기', '채우기 색')}" title="채우기 색 (노랑 토글)" data-xl-cmd="fill_bg" data-sk-spot="채우기">${IC.fillColor}</button>` +
            `<button type="button" class="${cls('xl-rb-icbtn', '글꼴 색', '글꼴 색')}" title="글꼴 색 (빨강 토글)" data-xl-cmd="font_color" data-sk-spot="글꼴 색">${IC.fontColor}</button>` +
          `</div>` +
        `</div>`, true);

      const gAlign = mkGrp('맞춤',
        `<div class="xl-rb-stack">` +
          `<div class="xl-rb-row">` +
            `<button type="button" class="xl-rb-icbtn" title="위쪽 맞춤" data-xl-cmd="noop">${IC.alignTop}</button>` +
            `<button type="button" class="xl-rb-icbtn is-on" title="가운데 맞춤" data-xl-cmd="noop">${IC.alignMid}</button>` +
            `<button type="button" class="xl-rb-icbtn" title="아래쪽 맞춤" data-xl-cmd="noop">${IC.alignBot}</button>` +
            `<span class="xl-rb-sep"></span>` +
            `${mkMini('텍스트 줄 바꿈', IC.wrap, '줄 바꿈', 'noop')}` +
          `</div>` +
          `<div class="xl-rb-row">` +
            `<button type="button" class="${cls('xl-rb-icbtn', '왼쪽 맞춤', '왼쪽 맞춤', cAlign === 'left')}" title="왼쪽 맞춤" data-xl-cmd="align_left">${IC.alignL}</button>` +
            `<button type="button" class="${cls('xl-rb-icbtn', '가운데 맞춤', '가운데 맞춤', cAlign === 'center')}" title="가운데 맞춤" data-xl-cmd="align_center" data-sk-spot="가운데 맞춤">${IC.alignC}</button>` +
            `<button type="button" class="${cls('xl-rb-icbtn', '오른쪽 맞춤', '오른쪽 맞춤', cAlign === 'right')}" title="오른쪽 맞춤" data-xl-cmd="align_right">${IC.alignR}</button>` +
            `<span class="xl-rb-sep"></span>` +
            `${mkMini('병합하고 가운데 맞춤', IC.merge, '병합', 'align_center')}` +
          `</div>` +
        `</div>`, true);

      const gNum = mkGrp('표시 형식',
        `<div class="xl-rb-stack">` +
          `<div class="xl-rb-row">` +
            `<button type="button" class="${cls('xl-rcombo xl-rc-num', '셀 서식', '표시 형식')}" data-xl-cmd="dlg_format_cells" data-sk-spot="셀 서식"><span>${esc(fmtLabel)}</span> ${IC.chevD}</button>` +
          `</div>` +
          `<div class="xl-rb-row">` +
            `<button type="button" class="${cls('xl-rb-icbtn', '회계', '통화', cFmt.includes('₩') || cFmt.includes('원'))}" title="통화 (₩)" data-xl-cmd="fmt_won"><b>₩</b></button>` +
            `<button type="button" class="${cls('xl-rb-icbtn', '백분율', '백분율', cFmt.includes('%'))}" title="백분율 (%)" data-xl-cmd="fmt_pct"><b>%</b></button>` +
            `<button type="button" class="${cls('xl-rb-icbtn', '쉼표 스타일', '쉼표 스타일', cFmt === '#,##0')}" title="쉼표 스타일 (,)" data-xl-cmd="fmt_comma" data-sk-spot="쉼표 스타일"><b>,</b></button>` +
            `<span class="xl-rb-sep"></span>` +
            `<button type="button" class="xl-rb-icbtn" title="자릿수 늘림" data-xl-cmd="fmt_dec_up" style="font-size:9.5px;font-weight:700">.00</button>` +
            `<button type="button" class="xl-rb-icbtn" title="자릿수 줄임" data-xl-cmd="fmt_dec_dn" style="font-size:9.5px;font-weight:700">.0</button>` +
          `</div>` +
        `</div>`, true);

      const gStyle = mkGrp('스타일',
        `${mkBig('조건부 서식', IC.condFmt, '조건부 서식', 'dlg_cond_format')}` +
        `${mkBig('표 서식', IC.tblFmt, '표 서식', 'noop')}`, false);

      const gEdit = mkGrp('편집',
        `<div class="xl-rb-col">` +
          `${mkMini('자동 합계', IC.autoSum, '자동 합계', 'autosum')}` +
          `${mkMini('채우기', IC.fillDown, '채우기', 'fill_down')}` +
          `${mkMini('지우기', IC.cut, '지우기', 'clear')}` +
        `</div>` +
        `${mkBig('정렬 및 필터', IC.sortFilter, '정렬·필터', 'dlg_advanced_filter')}` +
        `${mkBig('찾기 및 선택', IC.find, '찾기', 'noop')}`, false);

      return gClip + gFont + gAlign + gNum + gStyle + gEdit;
    }

    if (tab === '삽입') {
      return mkGrp('표', mkBig('피벗 테이블', IC.pivot, '피벗 테이블', 'toggle_pivot') + mkBig('표', IC.tblFmt, '표', 'noop'))
        + mkGrp('차트', mkBig('추천 차트', IC.chartBar, '추천 차트', 'noop')
          + `<div class="xl-rb-col">${mkMini('세로 막대형', IC.chartBar, '막대형', 'noop')}${mkMini('꺾은선형', IC.chartLine, '꺾은선형', 'noop')}${mkMini('원형', IC.chartPie, '원형', 'noop')}</div>`, true)
        + mkGrp('텍스트', mkBig('머리글/바닥글', IC.pageSet, '머리글', 'noop'));
    }
    if (tab === '페이지 레이아웃') {
      return mkGrp('페이지 설정', mkBig('여백', IC.pageSet, '여백', 'noop') + mkBig('용지 방향', IC.pageSet, '용지 방향', 'noop') + mkBig('인쇄 영역', IC.tblFmt, '인쇄 영역', 'noop'), true)
        + mkGrp('크기 조정', `<div class="xl-rb-stack"><div class="xl-rb-row"><span class="xl-rcombo xl-rc-num">너비: 자동 ${IC.chevD}</span></div><div class="xl-rb-row"><span class="xl-rcombo xl-rc-num">배율: 100% ${IC.chevD}</span></div></div>`, true);
    }
    if (tab === '수식') {
      return mkGrp('함수 라이브러리', mkBig('함수 삽입', IC.fxBig, '함수 삽입', 'insert_fx') + mkBig('자동 합계', IC.autoSum, '자동 합계', 'autosum')
          + `<div class="xl-rb-col">${mkMini('논리', IC.autoSum, '논리', 'insert_if')}${mkMini('텍스트', IC.fontColor, '텍스트', 'insert_text')}${mkMini('찾기/참조 영역', IC.find, '찾기/참조', 'insert_vlookup')}</div>`)
        + mkGrp('정의된 이름', mkBig('이름 관리자', IC.nameMgr, '이름 관리자', 'noop'))
        + mkGrp('수식 분석', mkBig('수식 표시', IC.fxBig, '수식 표시', 'toggle_formulas'));
    }
    if (tab === '데이터') {
      return mkGrp('정렬 및 필터', mkBig('정렬', IC.sortFilter, '정렬', 'noop') + mkBig('필터', IC.filter, '필터', 'noop')
          + `<div class="xl-rb-col">${mkMini('고급', IC.filterAdv, '고급 필터', 'dlg_advanced_filter')}${mkMini('지우기', IC.cut, '지우기', 'noop')}</div>`)
        + mkGrp('데이터 도구', mkBig('데이터 유효성 검사', IC.validate, '유효성 검사', 'dlg_validation') + mkBig('통합', IC.tblFmt, '통합', 'noop'))
        + mkGrp('예측', mkBig('가상 분석', IC.whatIf, '가상 분석', 'dlg_goal_seek'))
        + mkGrp('개요', mkBig('부분합', IC.subtotal, '부분합', 'dlg_subtotal'));
    }
    if (tab === '검토') {
      return mkGrp('보호', mkBig('시트 보호', IC.lock, '시트 보호', 'noop') + mkBig('통합 문서 보호', IC.lock, '문서 보호', 'noop'));
    }
    if (tab === '보기') {
      return mkGrp('통합 문서 보기', mkBig('기본', IC.tblFmt, '기본', 'noop') + mkBig('페이지 나누기 미리 보기', IC.pageSet, '페이지 나누기', 'noop'))
        + mkGrp('창', mkBig('틀 고정', IC.freeze, '틀 고정', 'noop'));
    }
    if (tab === '개발 도구') {
      return mkGrp('코드', mkBig('Visual Basic', IC.vba, 'Visual Basic', 'dlg_vba') + mkBig('매크로', IC.macro, '매크로', 'dlg_macro') + mkBig('매크로 기록', IC.recDot, '매크로 기록', 'dlg_macro'));
    }
    return '';
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 5. 데이터 정규화 & 단계 적용
  // ═══════════════════════════════════════════════════════════════════════════
  function normalizeSheet(sh, fallbackName) {
    const cells = {};
    const rowsArr = Array.isArray(sh?.rows) ? sh.rows : [];
    const colsArr = Array.isArray(sh?.cols) ? sh.cols : null;
    let rOffset = 0;
    if (colsArr && colsArr.length) {
      colsArr.forEach((hVal, ci) => { cells[`${idxToCol(ci)}1`] = { v: hVal, header: true }; });
      rOffset = 1;
    }
    rowsArr.forEach((row, ri) => {
      if (!Array.isArray(row)) return;
      row.forEach((val, ci) => {
        const addr = `${idxToCol(ci)}${ri + rOffset + 1}`;
        const isFirstHeader = !colsArr && ri === 0 && sh?.firstRowHeader !== false;
        if (val && typeof val === 'object' && !Array.isArray(val)) {
          cells[addr] = { ...val, ...(isFirstHeader && val.header === undefined ? { header: true } : {}) };
        } else {
          const s = String(val ?? '');
          const isF = s.startsWith('=') || s.startsWith('{=');
          cells[addr] = { ...(isF ? { f: s } : { v: val }), ...(isFirstHeader ? { header: true } : {}) };
        }
      });
    });
    if (sh?.cells && typeof sh.cells === 'object') {
      for (const [k, raw] of Object.entries(sh.cells)) {
        const ref = parseRef(k);
        if (!ref) continue;
        if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
          cells[ref.addr] = { ...(cells[ref.addr] || {}), ...raw };
        } else {
          const s = String(raw ?? '');
          const isF = s.startsWith('=') || s.startsWith('{=');
          cells[ref.addr] = { ...(cells[ref.addr] || {}), ...(isF ? { f: s, v: undefined } : { v: raw, f: undefined }) };
        }
      }
    }
    return {
      name: String(sh?.name || fallbackName || 'Sheet1'),
      cells,
      colWidths: sh?.colWidths || {},
      minCols: Math.max(7, Number(sh?.minCols) || 0),
      minRows: Math.max(9, Number(sh?.minRows) || 0),
    };
  }

  function applyStepToWorkbook(wb, step) {
    if (!step) return;
    if (step.sheet !== undefined) {
      if (typeof step.sheet === 'number') wb.activeSheet = Math.max(0, Math.min(wb.sheets.length - 1, step.sheet));
      else {
        const idx = wb.sheets.findIndex(s => s.name === step.sheet);
        if (idx >= 0) wb.activeSheet = idx;
      }
    }
    const sh = wb.sheets[wb.activeSheet] || wb.sheets[0];
    if (!sh) return;
    if (step.set && typeof step.set === 'object') {
      for (const [k, raw] of Object.entries(step.set)) {
        const ref = parseRef(k);
        if (!ref) continue;
        const targetSh = ref.sheet ? (wb.sheets.find(s => s.name === ref.sheet) || sh) : sh;
        if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
          targetSh.cells[ref.addr] = { ...(targetSh.cells[ref.addr] || {}), ...raw };
        } else {
          const s = String(raw ?? '');
          const isF = s.startsWith('=') || s.startsWith('{=');
          targetSh.cells[ref.addr] = { ...(targetSh.cells[ref.addr] || {}), ...(isF ? { f: s, v: undefined } : { v: raw, f: undefined }) };
        }
      }
    }
    if (step.fill && step.fill.from && step.fill.to) {
      applyAutoFill(sh, step.fill.from, step.fill.to);
    }
    if (Array.isArray(step.highlights)) {
      for (const hl of step.highlights) {
        const rg = parseRange(hl.range || hl.cell);
        if (!rg) continue;
        for (let r = rg.r1; r <= rg.r2; r++) {
          for (let c = rg.c1; c <= rg.c2; c++) {
            const addr = `${idxToCol(c)}${r + 1}`;
            sh.cells[addr] = {
              ...(sh.cells[addr] || {}),
              ...(hl.bg ? { bg: hl.bg } : {}),
              ...(hl.color ? { color: hl.color } : {}),
              ...(hl.bold !== undefined ? { bold: !!hl.bold } : {}),
              ...(hl.fmt ? { fmt: hl.fmt } : {}),
            };
          }
        }
      }
    }
    if (step.select) wb.select = String(step.select);
    else if (step.fill?.to) wb.select = `${step.fill.from}:${step.fill.to}`;
    if (step.ribbon) wb.ribbon = step.ribbon;
    wb.dialog = step.dialog || null;
    if (step.pivot !== undefined) wb.pivot = step.pivot;
    if (step.note !== undefined) wb.note = step.note;
    if (step.fill !== undefined) wb.lastFill = step.fill;
    else wb.lastFill = null;
  }

  function applyAutoFill(sh, fromAddr, toAddr) {
    const a = parseRef(fromAddr), b = parseRef(toAddr);
    if (!a || !b) return;
    const srcCell = sh.cells[a.addr] || {};
    const srcFormula = srcCell.f != null ? srcCell.f : (String(srcCell.v ?? '').startsWith('=') ? String(srcCell.v) : null);
    const r1 = Math.min(a.row, b.row), r2 = Math.max(a.row, b.row);
    const c1 = Math.min(a.col, b.col), c2 = Math.max(a.col, b.col);
    for (let r = r1; r <= r2; r++) {
      for (let c = c1; c <= c2; c++) {
        if (r === a.row && c === a.col) continue;
        const addr = `${idxToCol(c)}${r + 1}`;
        const nextCell = { ...(sh.cells[addr] || {}) };
        if (srcCell.fmt) nextCell.fmt = srcCell.fmt;
        if (srcCell.align) nextCell.align = srcCell.align;
        if (srcFormula) {
          nextCell.f = shiftFormula(srcFormula, r - a.row, c - a.col);
          delete nextCell.v;
        } else {
          nextCell.v = srcCell.v;
          delete nextCell.f;
        }
        sh.cells[addr] = nextCell;
      }
    }
  }

  function cloneWb(wb) { return JSON.parse(JSON.stringify(wb)); }
  function buildStateAtStep(data, stepIdx) {
    const wb = cloneWb(data.base);
    const limit = Math.max(0, Math.min(stepIdx, data.steps.length - 1));
    for (let i = 0; i <= limit; i++) applyStepToWorkbook(wb, data.steps[i]);
    return wb;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 6. 한국어 MS Excel 2021 실기 대화상자 · 피벗 작업창 렌더러
  // ═══════════════════════════════════════════════════════════════════════════
  function renderDialog(dlg) {
    if (!dlg || typeof dlg !== 'object') return null;
    const kind = String(dlg.kind || 'generic').toLowerCase();
    const titles = {
      advanced_filter: '고급 필터',
      cond_format: '새 서식 규칙',
      subtotal: '부분합',
      goal_seek: '목표값 찾기',
      format_cells: '셀 서식',
      validation: '데이터 유효성 검사',
      macro: '매크로 기록',
      vba: 'Microsoft Visual Basic for Applications',
    };
    const win = h('div', `xl-dlg xl-dlg-${kind}`);
    win.setAttribute('role', 'dialog');
    win.dataset.skSpot = dlg.title || titles[kind] || '대화상자';

    const bar = h('div', 'xl-dlg-bar');
    bar.append(h('span', 'xl-dlg-title', esc(dlg.title || titles[kind] || 'Excel 대화상자')));
    bar.append(h('span', 'xl-dlg-x', '×'));
    win.append(bar);

    const body = h('div', 'xl-dlg-body');
    const fieldRow = (lbl, val, hi = false) => {
      const r = h('div', `xl-dlg-row${hi ? ' is-hi' : ''}`);
      r.append(h('label', 'xl-dlg-lbl', esc(lbl)));
      const inp = h('div', 'xl-dlg-inp', esc(val ?? ''));
      if (hi) inp.dataset.skSpot = lbl;
      r.append(inp);
      return r;
    };
    const checkRow = (lbl, checked) => h('div', 'xl-dlg-chk', `<span class="xl-chk-box${checked ? ' on' : ''}">${checked ? '✓' : ''}</span><span>${esc(lbl)}</span>`);
    const radioRow = (lbl, checked) => h('div', 'xl-dlg-chk', `<span class="xl-rad-dot${checked ? ' on' : ''}"></span><span>${esc(lbl)}</span>`);

    if (kind === 'advanced_filter') {
      const g = h('div', 'xl-dlg-grp');
      g.append(h('div', 'xl-dlg-grpt', '결과'));
      const copyOut = dlg.copyTo != null || dlg.action === 'copy';
      g.append(radioRow('현재 위치에 필터(F)', !copyOut), radioRow('다른 장소에 복사(O)', copyOut));
      body.append(g);
      body.append(fieldRow('목록 범위(L):', dlg.listRange || '', true));
      body.append(fieldRow('조건 범위(C):', dlg.criteriaRange || '', true));
      if (copyOut) body.append(fieldRow('복사 위치(T):', dlg.copyTo || '', true));
      body.append(checkRow('동일한 레코드 하나만(R)', !!dlg.unique));
    } else if (kind === 'cond_format') {
      body.append(h('div', 'xl-dlg-sub', '규칙 유형 선택(S):'));
      const list = h('div', 'xl-dlg-list');
      for (const item of ['셀 값을 기준으로 모든 셀의 서식 지정', '다음을 포함하는 셀만 서식 지정', '수식을 사용하여 서식을 지정할 셀 결정']) {
        list.append(h('div', `xl-dlg-li${item.includes('수식을 사용') ? ' on' : ''}`, esc(item)));
      }
      body.append(list);
      body.append(h('div', 'xl-dlg-sub', '다음 수식이 참인 값의 서식 지정(O):'));
      body.append(h('div', 'xl-dlg-inp is-formula', esc(dlg.formula || dlg.rule || dlg.expr || '')));
      const prev = h('div', 'xl-dlg-prev');
      prev.append(h('span', 'xl-dlg-lbl', '미리 보기:'));
      const swatch = h('span', 'xl-dlg-swatch', esc(dlg.previewText || '가나다 123'));
      const prevBg = dlg.bg || dlg.fill || '#fef08a';
      if (prevBg) swatch.style.background = prevBg;
      if (dlg.color) swatch.style.color = dlg.color;
      if (dlg.bold) swatch.style.fontWeight = '700';
      prev.append(swatch, h('span', 'xl-dlg-mini-btn', '서식(F)...'));
      body.append(prev);
    } else if (kind === 'subtotal') {
      body.append(fieldRow('그룹화할 항목(A):', dlg.groupBy || '', true));
      body.append(fieldRow('사용할 함수(U):', dlg.func || '합계', true));
      body.append(h('div', 'xl-dlg-sub', '부분합 계산 항목(D):'));
      const box = h('div', 'xl-dlg-list');
      for (const col of [].concat(dlg.columns || [])) {
        const checked = typeof col === 'object' ? col.checked !== false : true;
        const name = typeof col === 'object' ? col.name : col;
        box.append(checkRow(name, checked));
      }
      body.append(box);
      body.append(checkRow('새로운 값으로 대치(C)', dlg.replace !== false));
      body.append(checkRow('데이터 아래에 요약 표시(S)', dlg.summaryBelow !== false));
    } else if (kind === 'goal_seek') {
      body.append(fieldRow('수식 셀(E):', dlg.setCell || '', true));
      body.append(fieldRow('찾는 값(V):', dlg.toValue ?? '', true));
      body.append(fieldRow('값을 바꿀 셀(C):', dlg.changingCell || '', true));
    } else if (kind === 'format_cells') {
      const tabs = h('div', 'xl-dlg-tabs');
      for (const t of ['표시 형식', '맞춤', '글꼴', '테두리', '채우기']) tabs.append(h('span', `xl-dlg-tab${t === (dlg.tab || '표시 형식') ? ' on' : ''}`, t));
      body.append(tabs);
      body.append(fieldRow('범주(C):', dlg.category || '사용자 지정'));
      body.append(fieldRow('형식(T):', dlg.format || '', true));
      if (dlg.preview) body.append(fieldRow('보기:', dlg.preview));
    } else if (kind === 'validation') {
      body.append(fieldRow('제한 대상(A):', dlg.allow || '목록', true));
      body.append(fieldRow(dlg.sourceLabel || '원본(S):', dlg.source || dlg.formula || '', true));
      if (dlg.errorTitle || dlg.errorMsg) body.append(fieldRow('오류 메시지:', `${dlg.errorTitle || ''} ${dlg.errorMsg || ''}`.trim()));
    } else if (kind === 'macro') {
      body.append(fieldRow('매크로 이름(M):', dlg.name || '', true));
      body.append(fieldRow('바로 가기 키(K):', dlg.shortcut ? `Ctrl + ${dlg.shortcut}` : '없음'));
      body.append(fieldRow('저장 위치(S):', dlg.store || '현재 통합 문서'));
      if (dlg.desc) body.append(fieldRow('설명(D):', dlg.desc));
    } else if (kind === 'vba') {
      const pre = h('pre', 'xl-vba-code');
      const lines = Array.isArray(dlg.code) ? dlg.code : String(dlg.code || '').split('\n');
      pre.innerHTML = lines.map(ln => esc(ln).replace(/\b(Private|Public|Sub|End|Dim|As|If|Then|Else|For|Next|With|Range|Cells|MsgBox|Unload|Me)\b/g, '<span class="xl-vba-kw">$1</span>')).join('\n');
      body.append(pre);
    } else if (Array.isArray(dlg.fields)) {
      for (const f of dlg.fields) body.append(fieldRow(f.label || '', f.value || '', !!f.highlight));
    }

    win.append(body);
    if (kind !== 'vba') {
      const foot = h('div', 'xl-dlg-foot');
      foot.append(h('span', 'xl-dlg-btn is-ok', '확인'), h('span', 'xl-dlg-btn', '취소'));
      win.append(foot);
    }
    return win;
  }

  function renderPivotPane(pv) {
    if (!pv || typeof pv !== 'object') return null;
    const pane = h('div', 'xl-pivot-pane');
    pane.dataset.skSpot = '피벗 테이블 필드';
    pane.append(h('div', 'xl-pv-hd', '피벗 테이블 필드'));
    if (Array.isArray(pv.fields) && pv.fields.length) {
      const fl = h('div', 'xl-pv-fields');
      const used = new Set([...(pv.filters || []), ...(pv.cols || []), ...(pv.rows || []), ...(pv.values || [])].map(x => String(x).replace(/^(합계|평균|개수|최대값|최소값)\s*:\s*/, '')));
      for (const f of pv.fields) {
        const on = used.has(f);
        fl.append(h('div', `xl-pv-fi${on ? ' on' : ''}`, `<span class="xl-chk-box${on ? ' on' : ''}">${on ? '✓' : ''}</span><span>${esc(f)}</span>`));
      }
      pane.append(fl);
    }
    const quads = h('div', 'xl-pv-quads');
    const mkQ = (icon, title, items) => {
      const q = h('div', 'xl-pv-q');
      q.append(h('div', 'xl-pv-qt', `${icon} ${title}`));
      const box = h('div', 'xl-pv-qb');
      for (const it of [].concat(items || [])) box.append(h('span', 'xl-pv-chip', esc(it)));
      q.append(box);
      return q;
    };
    quads.append(mkQ('▽', '필터', pv.filters), mkQ('⊞', '열', pv.cols), mkQ('≡', '행', pv.rows), mkQ('Σ', '값', pv.values));
    pane.append(quads);
    return pane;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 7. 오버레이 선택 박스 · 참조 컬러 테두리 · 한글 IME 완벽 지원 인라인 셀 편집기
  // ═══════════════════════════════════════════════════════════════════════════
  function colorizedFormulaHtml(formula) {
    const refs = extractRefs(formula);
    if (!refs.length) return esc(formula);
    let out = '', cur = 0;
    for (const r of refs) {
      out += esc(formula.slice(cur, r.start));
      out += `<span class="xl-fx-ref" style="color:${r.color};background:${r.color}16">${esc(r.token)}</span>`;
      cur = r.end;
    }
    out += esc(formula.slice(cur));
    return out;
  }

  function getCellEl(card, r, c) {
    return card.querySelector(`.xl-cell[data-r="${r}"][data-c="${c}"]`);
  }

  function boxForRange(card, r1, c1, r2, c2) {
    const a = getCellEl(card, Math.min(r1, r2), Math.min(c1, c2));
    const b = getCellEl(card, Math.max(r1, r2), Math.max(c1, c2));
    if (!a || !b) return null;
    return {
      left: a.offsetLeft,
      top: a.offsetTop,
      width: (b.offsetLeft + b.offsetWidth) - a.offsetLeft,
      height: (b.offsetTop + b.offsetHeight) - a.offsetTop,
    };
  }

  function positionOverlays(card) {
    const rt = card._xlRt;
    if (!rt) return;
    const wb = rt.wb;
    const sh = wb.sheets[wb.activeSheet] || wb.sheets[0];
    const sel = rt.sel; // { r1, c1, r2, c2, ar, ac }
    const selBox = card.querySelector('.xl-sel-box');
    const fillPrev = card.querySelector('.xl-fill-preview');
    const copyBox = card.querySelector('.xl-copy-box');
    const refLayer = card.querySelector('.xl-ref-layer');
    const editor = card.querySelector('.xl-cell-editor');

    const bSel = boxForRange(card, sel.r1, sel.c1, sel.r2, sel.c2);
    if (selBox && bSel) {
      selBox.style.left = `${bSel.left - 1}px`;
      selBox.style.top = `${bSel.top - 1}px`;
      selBox.style.width = `${bSel.width + 1}px`;
      selBox.style.height = `${bSel.height + 1}px`;
      selBox.hidden = false;
    }

    // 인라인 셀 편집기 위치 (항상 활성 셀 위에 밀착 — 비편집 시 투명 포커스 유지로 한글 첫 자모 유실 ZERO!)
    const activeTd = getCellEl(card, sel.ar, sel.ac);
    if (editor && activeTd) {
      editor.style.left = `${activeTd.offsetLeft}px`;
      editor.style.top = `${activeTd.offsetTop}px`;
      editor.style.minWidth = `${activeTd.offsetWidth}px`;
      editor.style.height = `${activeTd.offsetHeight}px`;
      if (rt.editing) {
        editor.style.width = `${Math.max(activeTd.offsetWidth, Math.min(360, (editor.value.length + 3) * 8 + 16))}px`;
      } else {
        editor.style.width = `${activeTd.offsetWidth}px`;
      }
    }

    // 채우기 핸들 드래그 미리보기 박스
    if (fillPrev) {
      if (rt.fillDragTarget) {
        const ft = rt.fillDragTarget;
        const bf = boxForRange(card, ft.r1, ft.c1, ft.r2, ft.c2);
        if (bf) {
          fillPrev.style.left = `${bf.left - 1}px`;
          fillPrev.style.top = `${bf.top - 1}px`;
          fillPrev.style.width = `${bf.width + 1}px`;
          fillPrev.style.height = `${bf.height + 1}px`;
          fillPrev.hidden = false;
        }
      } else {
        fillPrev.hidden = true;
      }
    }

    // Ctrl+C 복사 점선(Marching Ants)
    if (copyBox) {
      if (rt.clipboard && rt.clipboard.sheet === sh.name) {
        const cb = rt.clipboard;
        const bc = boxForRange(card, cb.r1, cb.c1, cb.r2, cb.c2);
        if (bc) {
          copyBox.style.left = `${bc.left - 1}px`;
          copyBox.style.top = `${bc.top - 1}px`;
          copyBox.style.width = `${bc.width + 1}px`;
          copyBox.style.height = `${bc.height + 1}px`;
          copyBox.hidden = false;
        }
      } else {
        copyBox.hidden = true;
      }
    }

    // 수식 참조 범위 컬러 박스 (현재 편집 중인 수식 우선, 아니면 활성 셀 수식)
    if (refLayer) {
      refLayer.replaceChildren();
      const activeAddr = `${idxToCol(sel.ac)}${sel.ar + 1}`;
      const cell = sh.cells[activeAddr] || {};
      const formulaStr = rt.editing ? (editor?.value ?? '') : (cell.f != null ? cell.f : (cell.v != null ? String(cell.v) : ''));
      const refs = extractRefs(formulaStr).filter(rf => !rf.range.sheet || rf.range.sheet === sh.name);
      for (const rf of refs) {
        const br = boxForRange(card, rf.range.r1, rf.range.c1, rf.range.r2, rf.range.c2);
        if (!br) continue;
        const box = h('div', 'xl-ref-box');
        box.style.left = `${br.left}px`;
        box.style.top = `${br.top}px`;
        box.style.width = `${br.width}px`;
        box.style.height = `${br.height}px`;
        box.style.setProperty('--ref-c', rf.color);
        refLayer.append(box);
      }
    }
  }

  function syncSelectionUi(card, { focusEditor = false } = {}) {
    const rt = card._xlRt;
    if (!rt) return;
    const wb = rt.wb;
    const sh = wb.sheets[wb.activeSheet] || wb.sheets[0];
    const sel = rt.sel;
    const minR = Math.min(sel.r1, sel.r2), maxR = Math.max(sel.r1, sel.r2);
    const minC = Math.min(sel.c1, sel.c2), maxC = Math.max(sel.c1, sel.c2);
    const selStr = rangeToStr(minR, minC, maxR, maxC);
    const activeAddr = `${idxToCol(sel.ac)}${sel.ar + 1}`;
    wb.select = selStr;

    // 행/열 머리글 활성 표시
    card.querySelectorAll('.xl-col-h').forEach(th => {
      const c = Number(th.dataset.c);
      th.classList.toggle('is-sel', c >= minC && c <= maxC);
    });
    card.querySelectorAll('.xl-row-h').forEach(th => {
      const r = Number(th.dataset.r);
      th.classList.toggle('is-sel', r >= minR && r <= maxR);
    });
    // 셀 선택 음영 (실제 엑셀: 범위 선택 시 활성 앵커 셀만 흰색, 나머지 선택 셀은 옅은 회색/초록)
    const multi = minR !== maxR || minC !== maxC;
    card.querySelectorAll('.xl-cell').forEach(td => {
      const r = Number(td.dataset.r), c = Number(td.dataset.c);
      const inS = r >= minR && r <= maxR && c >= minC && c <= maxC;
      const isA = r === sel.ar && c === sel.ac;
      td.classList.toggle('is-in-sel', inS && multi && !isA);
      td.classList.toggle('is-active', isA);
    });

    // 이름 상자 & fx 수식 입력줄 동기화
    const nameInp = card.querySelector('.xl-namebox-inp');
    if (nameInp && document.activeElement !== nameInp) nameInp.value = selStr;

    const cell = sh.cells[activeAddr] || {};
    const rawF = cell.f != null ? cell.f : (cell.v != null ? String(cell.v) : '');
    const fxInput = card.querySelector('.xl-fx-input');
    const fxOverlay = card.querySelector('.xl-fx-overlay');
    if (fxInput) fxInput.setAttribute('aria-label', `${activeAddr} 수식 입력줄`);
    if (!rt.editing) {
      if (fxInput && document.activeElement !== fxInput) fxInput.value = rawF;
      if (fxOverlay) fxOverlay.innerHTML = colorizedFormulaHtml(rawF);
    }

    // 상태 표시줄: 모드(준비/입력/편집) + 선택 범위 실시간 평균·개수·합계
    const modeEl = card.querySelector('.xl-st-mode');
    if (modeEl) {
      if (rt.editing) modeEl.textContent = rt.editKind === 'edit' ? '편집' : '입력';
      else modeEl.textContent = rawF.startsWith('{=') ? '배열 수식 (Ctrl+Shift+Enter)' : '준비';
    }
    const aggEl = card.querySelector('.xl-st-agg');
    if (aggEl) {
      const shVals = rt.valsBySheet?.get(sh.name) || new Map();
      const nums = [];
      let cnt = 0;
      for (let r = minR; r <= maxR; r++) {
        for (let c = minC; c <= maxC; c++) {
          const v = shVals.get(`${idxToCol(c)}${r + 1}`);
          if (v !== undefined && v !== '') {
            cnt++;
            if (typeof v === 'number' && Number.isFinite(v)) nums.push(v);
          }
        }
      }
      aggEl.textContent = nums.length >= 2
        ? `평균: ${formatNum(nums.reduce((a, b) => a + b, 0) / nums.length, '#,##0.#')}   개수: ${cnt}   합계: ${formatNum(nums.reduce((a, b) => a + b, 0), '#,##0.#')}`
        : '';
    }

    // 홈 탭 글꼴·맞춤·표시 형식 활성 버튼 상태 동기화 (편집 중엔 불필요한 DOM 재구성 방지)
    if (!rt.editing && (wb.ribbon?.tab || '홈') === '홈') {
      const rb = card.querySelector('.xl-ribbon');
      if (rb) rb.innerHTML = renderRibbonHtml('홈', wb.ribbon?.click || '', cell);
    }

    // 인라인 셀 편집기 상태 & 위치 갱신
    const editor = card.querySelector('.xl-cell-editor');
    if (editor) {
      editor.classList.toggle('is-editing', !!rt.editing);
      if (!rt.editing) {
        editor.value = '';
      }
    }
    positionOverlays(card);

    if (focusEditor && editor) {
      editor.focus({ preventScroll: true });
      const activeTd = getCellEl(card, sel.ar, sel.ac);
      if (activeTd && activeTd.scrollIntoView) {
        const sc = card.querySelector('.xl-grid-scroll');
        if (sc) {
          const pad = 26;
          if (activeTd.offsetTop < sc.scrollTop + pad) sc.scrollTop = Math.max(0, activeTd.offsetTop - pad);
          else if (activeTd.offsetTop + activeTd.offsetHeight > sc.scrollTop + sc.clientHeight) sc.scrollTop = activeTd.offsetTop + activeTd.offsetHeight - sc.clientHeight + 8;
          if (activeTd.offsetLeft < sc.scrollLeft + 36) sc.scrollLeft = Math.max(0, activeTd.offsetLeft - 36);
          else if (activeTd.offsetLeft + activeTd.offsetWidth > sc.scrollLeft + sc.clientWidth) sc.scrollLeft = activeTd.offsetLeft + activeTd.offsetWidth - sc.clientWidth + 8;
        }
      }
    }
  }

  function refreshGridCells(card, animateFill = false) {
    const rt = card._xlRt;
    if (!rt) return;
    const wb = rt.wb;
    const valsBySheet = recalcWorkbook(wb);
    rt.valsBySheet = valsBySheet;
    const sh = wb.sheets[wb.activeSheet] || wb.sheets[0];
    const shVals = valsBySheet.get(sh.name) || new Map();
    const fillRange = wb.lastFill?.from && wb.lastFill?.to ? parseRange(`${wb.lastFill.from}:${wb.lastFill.to}`) : null;

    card.querySelectorAll('.xl-cell').forEach(td => {
      const r = Number(td.dataset.r), c = Number(td.dataset.c);
      const addr = td.dataset.addr;
      const cell = sh.cells[addr] || {};
      const val = shVals.get(addr);
      const disp = wb.showFormulas && cell.f ? cell.f : (val !== undefined ? formatNum(val, cell.fmt) : '');
      const isNum = !wb.showFormulas && typeof val === 'number';
      const isError = isErr(val);
      const isFillNew = animateFill && fillRange && r >= fillRange.r1 && r <= fillRange.r2 && c >= fillRange.c1 && c <= fillRange.c2 && !(r === fillRange.r1 && c === fillRange.c1);

      td.className = 'xl-cell';
      if (cell.header) td.classList.add('is-hdr');
      if (isNum) td.classList.add('is-num');
      if (isError) td.classList.add('is-err');
      if (cell.bordered) td.classList.add('is-bd');
      if (isFillNew) {
        td.classList.add('is-fill-anim');
        td.style.animationDelay = `${((r - fillRange.r1) + (c - fillRange.c1)) * 90}ms`;
      }
      td.style.background = cell.bg || '';
      td.style.color = cell.color || '';
      td.style.fontWeight = cell.bold ? '700' : '';
      td.style.fontStyle = cell.italic ? 'italic' : '';
      td.style.textDecoration = cell.underline ? 'underline' : '';
      td.style.textAlign = cell.align || '';
      td.textContent = disp;
    });

    const noteEl = card.querySelector('.xl-st-note');
    if (noteEl) noteEl.textContent = wb.note || '';
    syncSelectionUi(card);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 8. 메인 렌더러 (paintExcel) — MS Excel 2021 Fluent UI 풀 크롬 렌더링
  // ═══════════════════════════════════════════════════════════════════════════
  function paintExcel(card, data, stepIdx, animateFill = false, opts = {}) {
    data.curStep = Math.max(0, Math.min(stepIdx, data.steps.length - 1));
    const wb = data._liveWb || buildStateAtStep(data, data.curStep);
    data._renderedWb = wb;
    const valsBySheet = recalcWorkbook(wb);
    const sh = wb.sheets[wb.activeSheet] || wb.sheets[0];

    let maxR = sh.minRows - 1, maxC = sh.minCols - 1;
    for (const addr of Object.keys(sh.cells || {})) {
      const ref = parseRef(addr);
      if (ref) { maxR = Math.max(maxR, ref.row); maxC = Math.max(maxC, ref.col); }
    }
    const selRange = parseRange(wb.select || 'A1') || { r1: 0, c1: 0, r2: 0, c2: 0, raw: 'A1' };
    maxR = Math.min(Math.max(maxR, selRange.r2) + 2, 22);
    maxC = Math.min(Math.max(maxC, selRange.c2) + 2, 14);

    const prevRt = card._xlRt || {};
    const rt = {
      wb,
      valsBySheet,
      maxR,
      maxC,
      sel: { r1: selRange.r1, c1: selRange.c1, r2: selRange.r2, c2: selRange.c2, ar: selRange.r1, ac: selRange.c1 },
      editing: false,
      editKind: 'enter',
      editOrig: '',
      clipboard: prevRt.clipboard || null,
      undoStack: prevRt.undoStack || [],
      redoStack: prevRt.redoStack || [],
      zoom: prevRt.zoom || 100,
      viewMode: prevRt.viewMode || 'normal',
      draggingSel: false,
      draggingFill: false,
      fillDragTarget: null,
    };
    card._xlRt = rt;

    const activeAddr = `${idxToCol(selRange.c1)}${selRange.r1 + 1}`;
    const activeCell = sh.cells[activeAddr] || {};
    const activeRawFormula = activeCell.f != null ? activeCell.f : (activeCell.v != null ? String(activeCell.v) : '');
    const activeRibbonTab = RIBBON_TABS.includes(wb.ribbon?.tab) ? wb.ribbon.tab : '홈';
    const activeClickBtn = String(wb.ribbon?.click || '');

    card.replaceChildren();
    card.className = 'sk-card sk-excelboard xl-win';
    card.dataset.skCmd = 'excelboard';

    // 1) MS Excel 2021 타이틀바 (Excel SVG 로고 · 자동저장 · QAT · 파일명 · 검색창 Alt+Q · Windows 11 창 단추)
    const titleBar = h('div', 'xl-titlebar');
    const qat = h('div', 'xl-qat');
    qat.innerHTML =
      `<span class="xl-app-ic">${IC.excelApp}</span>` +
      `<span class="xl-autosave">자동 저장 <span class="xl-toggle"></span> 끔</span>` +
      `<button type="button" class="xl-qat-btn" title="저장 (Ctrl+S)" data-xl-cmd="save">${IC.save}</button>` +
      `<button type="button" class="xl-qat-btn" title="실행 취소 (Ctrl+Z)" data-xl-cmd="undo">${IC.undo}</button>` +
      `<button type="button" class="xl-qat-btn" title="다시 실행 (Ctrl+Y)" data-xl-cmd="redo">${IC.redo}</button>`;
    const bookName = data.workbook || `${data.title || '통합 문서1'}.xlsx - Excel`;
    const titleCenter = h('div', 'xl-tb-center');
    titleCenter.append(
      h('span', 'xl-tb-name', esc(bookName)),
      h('span', 'xl-tb-search', `${IC.search}<span>검색 (Alt+Q)</span>`)
    );
    const winBtns = h('div', 'xl-win-btns',
      `<span class="xl-wbtn">${IC.winMin}</span><span class="xl-wbtn">${IC.winMax}</span><span class="xl-wbtn is-close">${IC.winClose}</span>`);
    titleBar.append(qat, titleCenter, winBtns);
    card.append(titleBar);

    // 2) 리본 탭 바 (Office 2021 스타일)
    const tabBar = h('div', 'xl-tabs');
    tabBar.append(h('span', 'xl-tab xl-tab-file', '파일'));
    for (const t of RIBBON_TABS) {
      const b = h('button', `xl-tab${t === activeRibbonTab ? ' on' : ''}`, esc(t));
      b.type = 'button';
      b.dataset.xlTab = t;
      b.dataset.skSpot = `${t} 탭`;
      tabBar.append(b);
    }
    card.append(tabBar);

    // 3) 리본 도구 모음 (Office 2021 2줄 컴팩트 그룹)
    const ribbon = h('div', 'xl-ribbon', renderRibbonHtml(activeRibbonTab, activeClickBtn, activeCell));
    card.append(ribbon);

    // 4) Office 2021 오목 수식 입력줄 (이름 상자 + ✕ ✓ fx + 수식 입력칸)
    const fxBar = h('div', 'xl-fxbar');
    const nameBox = h('div', 'xl-namebox');
    nameBox.dataset.skSpot = '이름 상자';
    const nameInp = document.createElement('input');
    nameInp.type = 'text';
    nameInp.className = 'xl-namebox-inp';
    nameInp.value = wb.select || activeAddr;
    nameInp.setAttribute('aria-label', '이름 상자');
    nameBox.append(nameInp, h('span', 'xl-nb-chev', IC.chevD));

    const fxIcons = h('div', 'xl-fx-icons',
      `<button type="button" class="xl-fx-btn" title="취소 (Esc)" data-xl-cmd="fx_cancel">✕</button>` +
      `<button type="button" class="xl-fx-btn" title="입력 (Enter)" data-xl-cmd="fx_ok">✓</button>` +
      `<button type="button" class="xl-fx-btn xl-fx-sym" title="함수 삽입" data-xl-cmd="insert_fx">fx</button>`);

    const fxWrap = h('div', 'xl-fx-wrap');
    fxWrap.dataset.skSpot = '수식 입력줄';
    const fxInput = document.createElement('input');
    fxInput.type = 'text';
    fxInput.className = 'xl-fx-input';
    fxInput.value = activeRawFormula;
    fxInput.setAttribute('aria-label', `${activeAddr} 수식 입력줄`);
    fxInput.placeholder = '셀을 클릭하고 바로 키보드로 값이나 수식(=SUM, =VLOOKUP 등)을 입력하세요';
    const fxOverlay = h('div', 'xl-fx-overlay', colorizedFormulaHtml(activeRawFormula));
    fxWrap.append(fxOverlay, fxInput, h('span', 'xl-fx-exp', IC.chevD));
    fxBar.append(nameBox, h('span', 'xl-fx-grip'), fxIcons, fxWrap);
    card.append(fxBar);

    // 5) 메인 워크시트 영역 (격자 + 오버레이 선택박스/참조박스/인라인 셀 편집기 + 피벗 + 모달 대화상자)
    const work = h('div', 'xl-work');
    const gridScroll = h('div', 'xl-grid-scroll');
    const gridWrap = h('div', 'xl-grid-wrap');
    if (rt.zoom !== 100) gridWrap.style.zoom = `${rt.zoom}%`;

    const tbl = h('table', 'xl-grid');
    const thead = document.createElement('thead');
    const trH = document.createElement('tr');
    trH.append(h('th', 'xl-corner', '<span class="xl-tri"></span>'));
    for (let c = 0; c <= maxC; c++) {
      const colL = idxToCol(c);
      const th = h('th', 'xl-col-h', colL);
      th.dataset.c = String(c);
      if (sh.colWidths?.[colL]) th.style.minWidth = `${sh.colWidths[colL]}px`;
      trH.append(th);
    }
    thead.append(trH);
    tbl.append(thead);

    const tbody = document.createElement('tbody');
    for (let r = 0; r <= maxR; r++) {
      const tr = document.createElement('tr');
      const rth = h('th', 'xl-row-h', String(r + 1));
      rth.dataset.r = String(r);
      tr.append(rth);
      for (let c = 0; c <= maxC; c++) {
        const addr = `${idxToCol(c)}${r + 1}`;
        const td = h('td', 'xl-cell');
        td.dataset.addr = addr;
        td.dataset.r = String(r);
        td.dataset.c = String(c);
        td.dataset.skSpot = addr;
        tr.append(td);
      }
      tbody.append(tr);
    }
    tbl.append(tbody);
    gridWrap.append(tbl);

    // 오버레이 계층: 참조 컬러 테두리 · 복사 점선 · 채우기 미리보기 · 초록 선택 박스(+ ■ 채우기 핸들) · 인라인 셀 편집기
    const refLayer = h('div', 'xl-ref-layer');
    const copyBox = h('div', 'xl-copy-box'); copyBox.hidden = true;
    const fillPrev = h('div', 'xl-fill-preview'); fillPrev.hidden = true;
    const selBox = h('div', 'xl-sel-box');
    const handle = h('span', `xl-handle${animateFill ? ' is-dragging' : ''}`);
    handle.title = '드래그하여 수식/값 자동 채우기';
    selBox.append(handle);

    const cellEditor = document.createElement('input');
    cellEditor.type = 'text';
    cellEditor.className = 'xl-cell-editor';
    cellEditor.autocomplete = 'off';
    cellEditor.spellcheck = false;
    cellEditor.setAttribute('aria-label', '엑셀 셀 직접 입력');

    gridWrap.append(refLayer, copyBox, fillPrev, selBox, cellEditor);
    gridScroll.append(gridWrap);
    work.append(gridScroll);

    if (wb.pivot) { const pvEl = renderPivotPane(wb.pivot); if (pvEl) work.append(pvEl); }
    if (wb.dialog) { const dlgEl = renderDialog(wb.dialog); if (dlgEl) work.append(dlgEl); }
    card.append(work);

    // 6) 시트 탭 바 + 실제 엑셀 가로 스크롤바 트랙
    const sheetBar = h('div', 'xl-sheetbar');
    sheetBar.append(h('span', 'xl-sh-arrows', `${IC.chevL}${IC.chevR}`));
    const shList = h('div', 'xl-sh-list');
    wb.sheets.forEach((s, idx) => {
      const tab = h('button', `xl-shtab${idx === wb.activeSheet ? ' on' : ''}`, esc(s.name));
      tab.type = 'button';
      tab.dataset.xlSheet = String(idx);
      tab.dataset.skSpot = s.name;
      shList.append(tab);
    });
    const plusBtn = h('button', 'xl-sh-plus', IC.plusCircle);
    plusBtn.type = 'button';
    plusBtn.title = '새 시트 추가';
    plusBtn.dataset.xlCmd = 'add_sheet';
    shList.append(plusBtn);
    sheetBar.append(shList);

    if (data.practice) {
      const pWrap = h('div', 'xl-prac-bar');
      const chkBtn = h('button', 'xl-prac-btn', '✓ 채점'); chkBtn.type = 'button'; chkBtn.dataset.xlAct = 'check';
      const rstBtn = h('button', 'xl-prac-btn is-sub', '↺ 초기화'); rstBtn.type = 'button'; rstBtn.dataset.xlAct = 'reset';
      pWrap.append(chkBtn, rstBtn);
      sheetBar.append(pWrap);
    } else {
      sheetBar.append(h('div', 'xl-hscroll', `<span class="xl-hs-arw">${IC.chevL}</span><span class="xl-hs-track"><span class="xl-hs-thumb"></span></span><span class="xl-hs-arw">${IC.chevR}</span>`));
    }
    card.append(sheetBar);

    // 7) Office 2021 하단 밝은 회색 상태 표시줄 (준비/입력/편집 · 매크로 · 평균/개수/합계 · 단계 · 보기 3종 · 확대/축소)
    const statusBar = h('div', 'xl-statusbar');
    const leftSt = h('div', 'xl-st-left');
    leftSt.append(
      h('span', 'xl-st-mode', '준비'),
      h('span', 'xl-st-macro', IC.macroMini),
      h('span', 'xl-st-note', esc(wb.note || ''))
    );
    statusBar.append(leftSt);

    const rightSt = h('div', 'xl-st-right');
    rightSt.append(h('span', 'xl-st-agg', ''));
    if (data.steps.length > 1) {
      const nav = h('div', 'xl-step-nav');
      const bPrev = h('button', 'xl-step-btn', '◀'); bPrev.type = 'button'; bPrev.dataset.xlStep = '-1'; bPrev.disabled = data.curStep <= 0;
      const bNext = h('button', 'xl-step-btn', '▶'); bNext.type = 'button'; bNext.dataset.xlStep = '1'; bNext.disabled = data.curStep >= data.steps.length - 1;
      nav.append(bPrev, h('span', 'xl-step-cnt', `${data.curStep + 1} / ${data.steps.length}`), bNext);
      const bPlay = h('button', 'xl-cu-replay', '▶ AI 시연'); bPlay.type = 'button'; bPlay.title = 'AI 마우스·키보드 조작 다시 보기';
      rightSt.append(nav, bPlay);
    }
    const views = h('div', 'xl-st-views',
      `<button type="button" class="xl-st-vbtn${rt.viewMode === 'normal' ? ' on' : ''}" title="기본" data-xl-view="normal">${IC.viewNorm}</button>` +
      `<button type="button" class="xl-st-vbtn${rt.viewMode === 'page' ? ' on' : ''}" title="페이지 레이아웃" data-xl-view="page">${IC.viewPage}</button>` +
      `<button type="button" class="xl-st-vbtn${rt.viewMode === 'break' ? ' on' : ''}" title="페이지 나누기 미리 보기" data-xl-view="break">${IC.viewBreak}</button>`);
    const zoom = h('div', 'xl-st-zoom',
      `<button type="button" class="xl-zm-btn" data-xl-zoom="-10" title="축소">−</button>` +
      `<span class="xl-zm-track"><span class="xl-zm-knob" style="left:${Math.max(0, Math.min(100, ((rt.zoom - 70) / 60) * 100))}%"></span></span>` +
      `<button type="button" class="xl-zm-btn" data-xl-zoom="10" title="확대">+</button>` +
      `<span class="xl-zm-pct">${rt.zoom}%</span>`);
    rightSt.append(views, zoom);
    statusBar.append(rightSt);
    card.append(statusBar);

    refreshGridCells(card, animateFill);
    // 레이아웃 확정 후 오버레이 좌표 재정렬
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        positionOverlays(card);
        if (opts.focusEditor) card.querySelector('.xl-cell-editor')?.focus({ preventScroll: true });
      });
    }
  }

  function saveState(card, data) {
    const clean = { title: data.title, workbook: data.workbook, base: data.base, steps: data.steps, curStep: data.curStep, practice: data.practice };
    try { card.dataset.skState = JSON.stringify(clean); } catch {}
    card._xlData = data;
  }
  function loadState(card) {
    if (card._xlData) return card._xlData;
    try {
      const raw = card.dataset.skState;
      if (raw) return (card._xlData = JSON.parse(raw));
    } catch {}
    return null;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 9. 실제 엑셀 키보드(한글 IME·방향키·F2·F4·CSE·Ctrl+C/V/Z) & 마우스 드래그 바인딩
  // ═══════════════════════════════════════════════════════════════════════════
  function pushUndo(rt) {
    rt.undoStack.push(cloneWb(rt.wb));
    if (rt.undoStack.length > 40) rt.undoStack.shift();
    rt.redoStack.length = 0;
  }

  function canPickFormulaRef(val, caret) {
    const s = String(val || '');
    if (!s.startsWith('=') && !s.startsWith('{=')) return false;
    const before = s.slice(0, caret).trimEnd();
    return /[=(,+\-*/&<>:^]$/.test(before);
  }

  function insertRefIntoInput(inp, addrStr) {
    const start = inp.selectionStart ?? inp.value.length;
    const end = inp.selectionEnd ?? inp.value.length;
    const next = inp.value.slice(0, start) + addrStr + inp.value.slice(end);
    inp.value = next;
    const pos = start + addrStr.length;
    try { inp.setSelectionRange(pos, pos); } catch {}
    return next;
  }

  function bindExcel(card) {
    if (card._xlBound) return;
    card._xlBound = true;

    const ensureLive = () => {
      const data = loadState(card);
      if (!data) return null;
      const rt = card._xlRt;
      if (!rt) return null;
      if (!data._liveWb) data._liveWb = rt.wb;
      return { data, rt, wb: rt.wb, sh: rt.wb.sheets[rt.wb.activeSheet] || rt.wb.sheets[0] };
    };

    const startEditing = (mode = 'edit', seedVal = null) => {
      const ctx = ensureLive();
      if (!ctx) return;
      const { rt, sh } = ctx;
      const editor = card.querySelector('.xl-cell-editor');
      const fxInput = card.querySelector('.xl-fx-input');
      const fxOverlay = card.querySelector('.xl-fx-overlay');
      if (!editor) return;
      const activeAddr = `${idxToCol(rt.sel.ac)}${rt.sel.ar + 1}`;
      const cell = sh.cells[activeAddr] || {};
      const orig = cell.f != null ? cell.f : (cell.v != null ? String(cell.v) : '');
      rt.editing = true;
      rt.editKind = mode;
      rt.editOrig = orig;
      const val = seedVal !== null ? seedVal : orig;
      editor.value = val;
      editor.classList.add('is-editing');
      if (fxInput) fxInput.value = val;
      if (fxOverlay) fxOverlay.innerHTML = colorizedFormulaHtml(val);
      editor.focus({ preventScroll: true });
      try { editor.setSelectionRange(val.length, val.length); } catch {}
      syncSelectionUi(card);
    };

    const commitEdit = (rawInput, { moveDr = 0, moveDc = 0, asArray = false, keepFocus = true } = {}) => {
      const ctx = ensureLive();
      if (!ctx) return;
      const { rt, wb, sh } = ctx;
      const activeAddr = `${idxToCol(rt.sel.ac)}${rt.sel.ar + 1}`;
      let raw = String(rawInput ?? '');
      const trimmed = raw.trim();
      if (asArray && trimmed.startsWith('=') && !trimmed.startsWith('{=')) raw = `{${trimmed}}`;
      pushUndo(rt);
      const t = raw.trim();
      const isF = t.startsWith('=') || t.startsWith('{=');
      if (raw === '') {
        if (sh.cells[activeAddr]) {
          delete sh.cells[activeAddr].v;
          delete sh.cells[activeAddr].f;
        }
      } else {
        sh.cells[activeAddr] = {
          ...(sh.cells[activeAddr] || {}),
          ...(isF ? { f: t, v: undefined } : { v: raw, f: undefined }),
        };
      }
      wb.lastFill = null;
      wb.note = isF ? `${activeAddr} 수식 계산 완료` : `${activeAddr} 입력 완료`;
      rt.editing = false;
      rt.editKind = 'enter';

      // 이동 (Enter -> 아래, Shift+Enter -> 위, Tab -> 오른쪽, Shift+Tab -> 왼쪽)
      if (moveDr || moveDc) {
        const nr = Math.max(0, Math.min(rt.maxR, rt.sel.ar + moveDr));
        const nc = Math.max(0, Math.min(rt.maxC, rt.sel.ac + moveDc));
        rt.sel = { r1: nr, c1: nc, r2: nr, c2: nc, ar: nr, ac: nc };
      }
      refreshGridCells(card, false);
      if (keepFocus) syncSelectionUi(card, { focusEditor: true });
    };

    const cancelEdit = () => {
      const ctx = ensureLive();
      if (!ctx) return;
      const { rt } = ctx;
      rt.editing = false;
      rt.editKind = 'enter';
      const editor = card.querySelector('.xl-cell-editor');
      if (editor) { editor.value = ''; editor.classList.remove('is-editing'); }
      syncSelectionUi(card, { focusEditor: true });
    };

    const mutateSelectedCells = (fn, noteMsg) => {
      const ctx = ensureLive();
      if (!ctx) return;
      const { rt, wb, sh } = ctx;
      pushUndo(rt);
      const r1 = Math.min(rt.sel.r1, rt.sel.r2), r2 = Math.max(rt.sel.r1, rt.sel.r2);
      const c1 = Math.min(rt.sel.c1, rt.sel.c2), c2 = Math.max(rt.sel.c1, rt.sel.c2);
      for (let r = r1; r <= r2; r++) {
        for (let c = c1; c <= c2; c++) {
          const addr = `${idxToCol(c)}${r + 1}`;
          sh.cells[addr] = sh.cells[addr] ? { ...sh.cells[addr] } : {};
          fn(sh.cells[addr], addr, r, c);
        }
      }
      if (noteMsg) wb.note = noteMsg;
      refreshGridCells(card, false);
      syncSelectionUi(card, { focusEditor: true });
    };

    // ── 마우스 다운: 셀 선택 · 드래그 범위 선택 · 채우기 핸들 드래그 · 수식 참조 클릭 삽입 ──
    card.addEventListener('mousedown', e => {
      if (card._xlCuActive && !e.target.closest('.xl-cu-replay, .xl-step-btn')) stopComputerUse(card, true);
      const ctx = ensureLive();
      if (!ctx) return;
      const { rt, sh } = ctx;

      // 채우기 핸들 ■ 드래그 시작
      if (e.target.closest('.xl-handle')) {
        e.preventDefault();
        rt.draggingFill = true;
        rt.fillDragTarget = { r1: Math.min(rt.sel.r1, rt.sel.r2), c1: Math.min(rt.sel.c1, rt.sel.c2), r2: Math.max(rt.sel.r1, rt.sel.r2), c2: Math.max(rt.sel.c1, rt.sel.c2) };
        positionOverlays(card);
        return;
      }

      // 열 머리글 클릭 -> 열 전체 선택
      const colTh = e.target.closest('.xl-col-h[data-c]');
      if (colTh) {
        e.preventDefault();
        const c = Number(colTh.dataset.c);
        if (rt.editing) commitEdit(card.querySelector('.xl-cell-editor')?.value ?? '');
        rt.sel = { r1: 0, c1: c, r2: rt.maxR, c2: c, ar: 0, ac: c };
        syncSelectionUi(card, { focusEditor: true });
        return;
      }
      // 행 머리글 클릭 -> 행 전체 선택
      const rowTh = e.target.closest('.xl-row-h[data-r]');
      if (rowTh) {
        e.preventDefault();
        const r = Number(rowTh.dataset.r);
        if (rt.editing) commitEdit(card.querySelector('.xl-cell-editor')?.value ?? '');
        rt.sel = { r1: r, c1: 0, r2: r, c2: rt.maxC, ar: r, ac: 0 };
        syncSelectionUi(card, { focusEditor: true });
        return;
      }
      // 전체 선택 코너 ▲
      if (e.target.closest('.xl-corner')) {
        e.preventDefault();
        if (rt.editing) commitEdit(card.querySelector('.xl-cell-editor')?.value ?? '');
        rt.sel = { r1: 0, c1: 0, r2: rt.maxR, c2: rt.maxC, ar: 0, ac: 0 };
        syncSelectionUi(card, { focusEditor: true });
        return;
      }

      // 셀 클릭
      const cellEl = e.target.closest('.xl-cell[data-r]');
      if (!cellEl) return;
      const r = Number(cellEl.dataset.r), c = Number(cellEl.dataset.c);
      const addr = cellEl.dataset.addr;

      // 수식 입력 중 셀 클릭 -> 해당 셀 주소를 수식에 자동 삽입 (실제 엑셀 동작!)
      const activeInp = document.activeElement?.classList?.contains('xl-fx-input')
        ? document.activeElement
        : (rt.editing ? card.querySelector('.xl-cell-editor') : null);
      if (activeInp && canPickFormulaRef(activeInp.value, activeInp.selectionStart ?? activeInp.value.length)) {
        e.preventDefault();
        const nextVal = insertRefIntoInput(activeInp, addr);
        const other = activeInp.classList.contains('xl-fx-input') ? card.querySelector('.xl-cell-editor') : card.querySelector('.xl-fx-input');
        if (other && rt.editing) other.value = nextVal;
        const ov = card.querySelector('.xl-fx-overlay');
        if (ov) ov.innerHTML = colorizedFormulaHtml(nextVal);
        rt.formulaPickAnchor = { r, c, inp: activeInp, startLen: (activeInp.selectionStart ?? nextVal.length) - addr.length, curTokLen: addr.length };
        positionOverlays(card);
        return;
      }

      // 일반 셀 클릭: 이전 편집이 있었다면 자동 확정!
      if (rt.editing) {
        commitEdit(card.querySelector('.xl-cell-editor')?.value ?? '', { keepFocus: false });
      }
      e.preventDefault();
      if (e.shiftKey) {
        rt.sel = { r1: rt.sel.ar, c1: rt.sel.ac, r2: r, c2: c, ar: rt.sel.ar, ac: rt.sel.ac };
      } else {
        rt.sel = { r1: r, c1: c, r2: r, c2: c, ar: r, ac: c };
        rt.draggingSel = true;
      }
      ctx.wb.lastFill = null;
      syncSelectionUi(card, { focusEditor: true });
    });

    // ── 마우스 이동: 범위 드래그 / 수식 범위 드래그 / 채우기 핸들 드래그 ──
    card.addEventListener('mousemove', e => {
      const rt = card._xlRt;
      if (!rt || (!rt.draggingSel && !rt.draggingFill && !rt.formulaPickAnchor)) return;
      const cellEl = e.target.closest('.xl-cell[data-r]');
      if (!cellEl) return;
      const r = Number(cellEl.dataset.r), c = Number(cellEl.dataset.c);

      if (rt.formulaPickAnchor) {
        const fp = rt.formulaPickAnchor;
        const tok = rangeToStr(fp.r, fp.c, r, c);
        const inp = fp.inp;
        const before = inp.value.slice(0, fp.startLen);
        const after = inp.value.slice(fp.startLen + fp.curTokLen);
        inp.value = before + tok + after;
        fp.curTokLen = tok.length;
        try { inp.setSelectionRange(fp.startLen + tok.length, fp.startLen + tok.length); } catch {}
        const other = inp.classList.contains('xl-fx-input') ? card.querySelector('.xl-cell-editor') : card.querySelector('.xl-fx-input');
        if (other && rt.editing) other.value = inp.value;
        const ov = card.querySelector('.xl-fx-overlay');
        if (ov) ov.innerHTML = colorizedFormulaHtml(inp.value);
        positionOverlays(card);
        return;
      }

      if (rt.draggingSel) {
        if (rt.sel.r2 !== r || rt.sel.c2 !== c) {
          rt.sel.r2 = r;
          rt.sel.c2 = c;
          syncSelectionUi(card);
        }
        return;
      }

      if (rt.draggingFill) {
        const r1 = Math.min(rt.sel.r1, rt.sel.r2), r2 = Math.max(rt.sel.r1, rt.sel.r2);
        const c1 = Math.min(rt.sel.c1, rt.sel.c2), c2 = Math.max(rt.sel.c1, rt.sel.c2);
        const dr = Math.abs(r - r2), dc = Math.abs(c - c2);
        if (dr >= dc) {
          rt.fillDragTarget = { r1: Math.min(r1, r), c1, r2: Math.max(r2, r), c2 };
        } else {
          rt.fillDragTarget = { r1, c1: Math.min(c1, c), r2, c2: Math.max(c2, c) };
        }
        positionOverlays(card);
      }
    });

    const endMouseDrag = () => {
      if (!card.isConnected) { window.removeEventListener('mouseup', endMouseDrag); return; }
      const rt = card._xlRt;
      if (!rt) return;
      if (rt.formulaPickAnchor) {
        rt.formulaPickAnchor = null;
      }
      if (rt.draggingSel) {
        rt.draggingSel = false;
        syncSelectionUi(card, { focusEditor: true });
      }
      if (rt.draggingFill) {
        rt.draggingFill = false;
        const ft = rt.fillDragTarget;
        rt.fillDragTarget = null;
        const ctx = ensureLive();
        if (ctx && ft) {
          const fromAddr = `${idxToCol(rt.sel.ac)}${rt.sel.ar + 1}`;
          const toAddr = `${idxToCol(ft.c2)}${ft.r2 + 1}`;
          if (fromAddr !== toAddr) {
            pushUndo(rt);
            applyAutoFill(ctx.sh, fromAddr, toAddr);
            ctx.wb.lastFill = { from: fromAddr, to: toAddr };
            ctx.wb.note = `${fromAddr}:${toAddr} 자동 채우기 완료`;
            rt.sel = { r1: ft.r1, c1: ft.c1, r2: ft.r2, c2: ft.c2, ar: ft.r1, ac: ft.c1 };
            refreshGridCells(card, true);
          }
        }
        syncSelectionUi(card, { focusEditor: true });
      }
    };
    window.addEventListener('mouseup', endMouseDrag);

    // 창 크기 변경 시 오버레이 박스 자동 재정렬
    if (typeof ResizeObserver === 'function') {
      new ResizeObserver(() => { if (card.isConnected) positionOverlays(card); }).observe(card);
    }

    // 인라인 셀 편집기 포커스 이탈 시 입력 중이던 내용 자동 확정 (수식 입력줄/리본 클릭 제외)
    card.addEventListener('focusout', e => {
      if (!e.target.classList?.contains('xl-cell-editor')) return;
      const rt = card._xlRt;
      if (!rt || !rt.editing || rt.formulaPickAnchor) return;
      const rel = e.relatedTarget;
      if (rel && card.contains(rel) && (rel.closest('.xl-fx-wrap, .xl-fx-icons, .xl-cell'))) return;
      commitEdit(e.target.value, { keepFocus: false });
    });

    // ── 더블클릭: 기존 내용 유지한 채 인라인 편집(F2와 동일) ──
    card.addEventListener('dblclick', e => {
      const cellEl = e.target.closest('.xl-cell[data-r]');
      if (!cellEl) return;
      const rt = card._xlRt;
      if (!rt) return;
      const r = Number(cellEl.dataset.r), c = Number(cellEl.dataset.c);
      rt.sel = { r1: r, c1: c, r2: r, c2: c, ar: r, ac: c };
      startEditing('edit');
    });

    // ── 인라인 셀 편집기 입력 (한글 IME 조합 포함! 첫 글자 누락 0%) ──
    card.addEventListener('compositionstart', e => {
      if (!e.target.classList?.contains('xl-cell-editor')) return;
      const rt = card._xlRt;
      if (!rt || rt.editing) return;
      rt.editing = true;
      rt.editKind = 'enter';
      e.target.classList.add('is-editing');
      syncSelectionUi(card);
    });

    card.addEventListener('input', e => {
      const rt = card._xlRt;
      if (!rt) return;
      if (e.target.classList?.contains('xl-cell-editor')) {
        if (!rt.editing) {
          rt.editing = true;
          rt.editKind = 'enter';
          e.target.classList.add('is-editing');
        }
        const fxInput = card.querySelector('.xl-fx-input');
        const fxOverlay = card.querySelector('.xl-fx-overlay');
        if (fxInput) fxInput.value = e.target.value;
        if (fxOverlay) fxOverlay.innerHTML = colorizedFormulaHtml(e.target.value);
        const modeEl = card.querySelector('.xl-st-mode');
        if (modeEl) modeEl.textContent = rt.editKind === 'edit' ? '편집' : '입력';
        positionOverlays(card);
        return;
      }
      if (e.target.classList?.contains('xl-fx-input')) {
        const ov = card.querySelector('.xl-fx-overlay');
        if (ov) ov.innerHTML = colorizedFormulaHtml(e.target.value);
        const ed = card.querySelector('.xl-cell-editor');
        if (ed) {
          rt.editing = true;
          rt.editKind = 'edit';
          ed.value = e.target.value;
          ed.classList.add('is-editing');
        }
        positionOverlays(card);
      }
    });

    // ── 키보드 이벤트: 셀 탐색 · 직접 입력 · F2 · F4($) · CSE · Ctrl+C/V/Z/Y/B/I/U · 전역 단축키 차단 ──
    card.addEventListener('keydown', e => {
      if (card._xlCuActive) stopComputerUse(card, true);
      // 엑셀 안에서 누르는 키는 드로터의 전역 단축키(배속 X/C/Z, 쪽 넘김 ←/→, 다시 듣기 Space, 필기 Ctrl+Z)로 절대 새지 않게 차단
      e.stopPropagation();

      const ctx = ensureLive();
      if (!ctx) return;
      const { rt, wb, sh } = ctx;
      const target = e.target;

      // 1) 이름 상자에서 Enter -> 해당 셀/범위로 즉시 점프
      if (target.classList?.contains('xl-namebox-inp')) {
        if (e.key === 'Enter') {
          e.preventDefault();
          const rg = parseRange(target.value);
          if (rg) {
            rt.sel = {
              r1: Math.min(rt.maxR, rg.r1), c1: Math.min(rt.maxC, rg.c1),
              r2: Math.min(rt.maxR, rg.r2), c2: Math.min(rt.maxC, rg.c2),
              ar: Math.min(rt.maxR, rg.r1), ac: Math.min(rt.maxC, rg.c1),
            };
          }
          syncSelectionUi(card, { focusEditor: true });
        } else if (e.key === 'Escape') {
          e.preventDefault();
          syncSelectionUi(card, { focusEditor: true });
        }
        return;
      }

      // 2) 상단 fx 수식 입력줄 키 처리
      if (target.classList?.contains('xl-fx-input')) {
        if (e.isComposing) return;
        if (e.key === 'F4') {
          e.preventDefault();
          const res = cycleAbsRef(target.value, target.selectionStart ?? target.value.length);
          target.value = res.value;
          try { target.setSelectionRange(res.caret, res.caret); } catch {}
          const ov = card.querySelector('.xl-fx-overlay');
          if (ov) ov.innerHTML = colorizedFormulaHtml(res.value);
          positionOverlays(card);
          return;
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          commitEdit(target.value, { moveDr: e.shiftKey ? -1 : 1, asArray: (e.ctrlKey || e.metaKey) && e.shiftKey });
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          cancelEdit();
          return;
        }
        return;
      }

      // 3) 인라인 셀 편집기(.xl-cell-editor)
      if (!target.classList?.contains('xl-cell-editor')) return;

      // IME 조합 중에는 Enter/방향키 가로채지 않음
      if (e.isComposing || e.keyCode === 229) return;

      const mod = e.ctrlKey || e.metaKey;

      // [A] 편집 중일 때 (editing === true)
      if (rt.editing) {
        if (e.key === 'F4') {
          e.preventDefault();
          const res = cycleAbsRef(target.value, target.selectionStart ?? target.value.length);
          target.value = res.value;
          try { target.setSelectionRange(res.caret, res.caret); } catch {}
          const fxInput = card.querySelector('.xl-fx-input');
          const ov = card.querySelector('.xl-fx-overlay');
          if (fxInput) fxInput.value = res.value;
          if (ov) ov.innerHTML = colorizedFormulaHtml(res.value);
          positionOverlays(card);
          return;
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          commitEdit(target.value, { moveDr: e.shiftKey ? -1 : 1, asArray: mod && e.shiftKey });
          return;
        }
        if (e.key === 'Tab') {
          e.preventDefault();
          commitEdit(target.value, { moveDc: e.shiftKey ? -1 : 1 });
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          cancelEdit();
          return;
        }
        // '입력(enter)' 모드에서 위/아래 방향키를 누르면 확정 후 이동 (실제 엑셀과 동일!)
        if (rt.editKind === 'enter' && !target.value.startsWith('=') && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
          e.preventDefault();
          commitEdit(target.value, { moveDr: e.key === 'ArrowUp' ? -1 : 1 });
          return;
        }
        return;
      }

      // [B] 탐색(준비) 모드일 때 (editing === false)
      const k = e.key;
      const kl = k.toLowerCase();

      if (mod && kl === 'z') {
        e.preventDefault();
        if (rt.undoStack.length) {
          rt.redoStack.push(cloneWb(wb));
          const prev = rt.undoStack.pop();
          ctx.data._liveWb = prev;
          paintExcel(card, ctx.data, ctx.data.curStep, false, { focusEditor: true });
        }
        return;
      }
      if (mod && kl === 'y') {
        e.preventDefault();
        if (rt.redoStack.length) {
          rt.undoStack.push(cloneWb(wb));
          const next = rt.redoStack.pop();
          ctx.data._liveWb = next;
          paintExcel(card, ctx.data, ctx.data.curStep, false, { focusEditor: true });
        }
        return;
      }
      if (mod && kl === 'c') {
        e.preventDefault();
        const r1 = Math.min(rt.sel.r1, rt.sel.r2), r2 = Math.max(rt.sel.r1, rt.sel.r2);
        const c1 = Math.min(rt.sel.c1, rt.sel.c2), c2 = Math.max(rt.sel.c1, rt.sel.c2);
        const cells = [];
        for (let r = r1; r <= r2; r++) {
          const row = [];
          for (let c = c1; c <= c2; c++) row.push(sh.cells[`${idxToCol(c)}${r + 1}`] ? { ...sh.cells[`${idxToCol(c)}${r + 1}`] } : null);
          cells.push(row);
        }
        rt.clipboard = { sheet: sh.name, r1, c1, r2, c2, cells };
        wb.note = `${rangeToStr(r1, c1, r2, c2)} 복사됨 — 붙여넣을 셀에서 Ctrl+V`;
        const noteEl = card.querySelector('.xl-st-note');
        if (noteEl) noteEl.textContent = wb.note;
        positionOverlays(card);
        return;
      }
      if (mod && kl === 'v') {
        if (!rt.clipboard) return;
        e.preventDefault();
        pushUndo(rt);
        const cb = rt.clipboard;
        const baseR = rt.sel.ar, baseC = rt.sel.ac;
        const dR = baseR - cb.r1, dC = baseC - cb.c1;
        cb.cells.forEach((row, ri) => row.forEach((srcCell, ci) => {
          const tr = baseR + ri, tc = baseC + ci;
          if (tr > rt.maxR || tc > rt.maxC) return;
          const addr = `${idxToCol(tc)}${tr + 1}`;
          if (!srcCell) { delete sh.cells[addr]; return; }
          const copy = { ...srcCell };
          if (copy.f) copy.f = shiftFormula(copy.f, dR, dC);
          sh.cells[addr] = copy;
        }));
        wb.note = `${rangeToStr(baseR, baseC, Math.min(rt.maxR, baseR + (cb.r2 - cb.r1)), Math.min(rt.maxC, baseC + (cb.c2 - cb.c1)))} 붙여넣기 완료`;
        refreshGridCells(card, false);
        syncSelectionUi(card, { focusEditor: true });
        return;
      }
      if (mod && kl === 'b') { e.preventDefault(); const on = !(sh.cells[`${idxToCol(rt.sel.ac)}${rt.sel.ar + 1}`]?.bold); mutateSelectedCells(c => { c.bold = on; }, '굵게 적용'); return; }
      if (mod && kl === 'i') { e.preventDefault(); const on = !(sh.cells[`${idxToCol(rt.sel.ac)}${rt.sel.ar + 1}`]?.italic); mutateSelectedCells(c => { c.italic = on; }, '기울임꼴 적용'); return; }
      if (mod && kl === 'u') { e.preventDefault(); const on = !(sh.cells[`${idxToCol(rt.sel.ac)}${rt.sel.ar + 1}`]?.underline); mutateSelectedCells(c => { c.underline = on; }, '밑줄 적용'); return; }

      if (k === 'F2') {
        e.preventDefault();
        startEditing('edit');
        return;
      }
      if (k === 'Escape') {
        if (rt.clipboard) { rt.clipboard = null; positionOverlays(card); }
        return;
      }
      if (k === 'Delete') {
        e.preventDefault();
        mutateSelectedCells(c => { delete c.v; delete c.f; }, '선택 셀 내용 지움');
        return;
      }
      if (k === 'Backspace') {
        e.preventDefault();
        startEditing('enter', '');
        return;
      }
      if (k === 'Enter') {
        e.preventDefault();
        const nr = Math.max(0, Math.min(rt.maxR, rt.sel.ar + (e.shiftKey ? -1 : 1)));
        rt.sel = { r1: nr, c1: rt.sel.ac, r2: nr, c2: rt.sel.ac, ar: nr, ac: rt.sel.ac };
        syncSelectionUi(card, { focusEditor: true });
        return;
      }
      if (k === 'Tab') {
        e.preventDefault();
        const nc = Math.max(0, Math.min(rt.maxC, rt.sel.ac + (e.shiftKey ? -1 : 1)));
        rt.sel = { r1: rt.sel.ar, c1: nc, r2: rt.sel.ar, c2: nc, ar: rt.sel.ar, ac: nc };
        syncSelectionUi(card, { focusEditor: true });
        return;
      }
      if (k === 'ArrowUp' || k === 'ArrowDown' || k === 'ArrowLeft' || k === 'ArrowRight') {
        e.preventDefault();
        const dr = k === 'ArrowUp' ? -1 : k === 'ArrowDown' ? 1 : 0;
        const dc = k === 'ArrowLeft' ? -1 : k === 'ArrowRight' ? 1 : 0;
        if (e.shiftKey) {
          rt.sel.r2 = Math.max(0, Math.min(rt.maxR, rt.sel.r2 + dr));
          rt.sel.c2 = Math.max(0, Math.min(rt.maxC, rt.sel.c2 + dc));
        } else {
          const nr = Math.max(0, Math.min(rt.maxR, rt.sel.ar + dr));
          const nc = Math.max(0, Math.min(rt.maxC, rt.sel.ac + dc));
          rt.sel = { r1: nr, c1: nc, r2: nr, c2: nc, ar: nr, ac: nc };
        }
        syncSelectionUi(card, { focusEditor: true });
        return;
      }
      if (k === 'Home') {
        e.preventDefault();
        const nr = mod ? 0 : rt.sel.ar;
        rt.sel = { r1: nr, c1: 0, r2: nr, c2: 0, ar: nr, ac: 0 };
        syncSelectionUi(card, { focusEditor: true });
        return;
      }
      // 그 외 모든 인쇄 가능 키(영문·숫자·=·기호)는 인라인 편집기가 자연스럽게 받아 input 이벤트에서 편집 모드 진입!
    });

    // ── 클릭 이벤트: 리본 탭·리본 도구·시트 탭·단계 이동·대화상자·확대축소·채점 ──
    card.addEventListener('click', e => {
      const ctx = ensureLive();
      if (!ctx) return;
      const { data, rt, wb, sh } = ctx;

      const replayBtn = e.target.closest('.xl-cu-replay');
      if (replayBtn) {
        const targetIdx = data.curStep > 0 ? data.curStep : Math.min(data.steps.length - 1, 1);
        runComputerUseStep(card, data, Math.max(0, targetIdx - 1), targetIdx, { pace: 1 });
        return;
      }
      const stepBtn = e.target.closest('.xl-step-btn');
      if (stepBtn) {
        const d = Number(stepBtn.dataset.xlStep || 0);
        const nextIdx = Math.max(0, Math.min(data.steps.length - 1, data.curStep + d));
        delete data._liveWb;
        if (d > 0 && nextIdx > data.curStep) {
          runComputerUseStep(card, data, data.curStep, nextIdx, { pace: 1 });
        } else {
          stopComputerUse(card, false);
          paintExcel(card, data, nextIdx, false);
          saveState(card, data);
        }
        return;
      }
      const tabBtn = e.target.closest('.xl-tab[data-xl-tab]');
      if (tabBtn) {
        wb.ribbon = { tab: tabBtn.dataset.xlTab, click: '' };
        data._liveWb = wb;
        paintExcel(card, data, data.curStep, false, { focusEditor: true });
        return;
      }
      const shBtn = e.target.closest('.xl-shtab[data-xl-sheet]');
      if (shBtn) {
        wb.activeSheet = Number(shBtn.dataset.xlSheet || 0);
        wb.select = 'A1';
        data._liveWb = wb;
        paintExcel(card, data, data.curStep, false, { focusEditor: true });
        return;
      }
      if (e.target.closest('.xl-dlg-x, .xl-dlg-btn')) {
        wb.dialog = null;
        data._liveWb = wb;
        paintExcel(card, data, data.curStep, false, { focusEditor: true });
        return;
      }
      const viewBtn = e.target.closest('.xl-st-vbtn[data-xl-view]');
      if (viewBtn) {
        rt.viewMode = viewBtn.dataset.xlView;
        card.querySelectorAll('.xl-st-vbtn').forEach(b => b.classList.toggle('on', b === viewBtn));
        card.classList.toggle('is-page-view', rt.viewMode !== 'normal');
        return;
      }
      const zmBtn = e.target.closest('.xl-zm-btn[data-xl-zoom]');
      if (zmBtn) {
        rt.zoom = Math.max(70, Math.min(130, rt.zoom + Number(zmBtn.dataset.xlZoom || 0)));
        const gw = card.querySelector('.xl-grid-wrap');
        if (gw) gw.style.zoom = `${rt.zoom}%`;
        const pct = card.querySelector('.xl-zm-pct');
        if (pct) pct.textContent = `${rt.zoom}%`;
        const knob = card.querySelector('.xl-zm-knob');
        if (knob) knob.style.left = `${((rt.zoom - 70) / 60) * 100}%`;
        positionOverlays(card);
        return;
      }

      // 리본 / QAT / 수식줄 버튼 실제 실행!
      const cmdEl = e.target.closest('[data-xl-cmd]');
      if (cmdEl) {
        const cmd = cmdEl.dataset.xlCmd;
        const activeAddr = `${idxToCol(rt.sel.ac)}${rt.sel.ar + 1}`;
        const curCell = sh.cells[activeAddr] || {};
        if (cmd === 'fx_cancel') { cancelEdit(); return; }
        if (cmd === 'fx_ok') { commitEdit(rt.editing ? (card.querySelector('.xl-cell-editor')?.value ?? '') : (card.querySelector('.xl-fx-input')?.value ?? '')); return; }
        if (cmd === 'undo' && rt.undoStack.length) { rt.redoStack.push(cloneWb(wb)); data._liveWb = rt.undoStack.pop(); paintExcel(card, data, data.curStep, false, { focusEditor: true }); return; }
        if (cmd === 'redo' && rt.redoStack.length) { rt.undoStack.push(cloneWb(wb)); data._liveWb = rt.redoStack.pop(); paintExcel(card, data, data.curStep, false, { focusEditor: true }); return; }
        if (cmd === 'save') { wb.note = '통합 문서가 저장되었습니다.'; refreshGridCells(card); return; }
        if (cmd === 'bold') { const on = !curCell.bold; mutateSelectedCells(c => { c.bold = on; }, '굵게 적용'); return; }
        if (cmd === 'italic') { const on = !curCell.italic; mutateSelectedCells(c => { c.italic = on; }, '기울임꼴 적용'); return; }
        if (cmd === 'underline') { const on = !curCell.underline; mutateSelectedCells(c => { c.underline = on; }, '밑줄 적용'); return; }
        if (cmd === 'border') { const on = !curCell.bordered; mutateSelectedCells(c => { c.bordered = on; }, '모든 테두리 적용'); return; }
        if (cmd === 'fill_bg') { const nextBg = curCell.bg ? '' : '#fff2cc'; mutateSelectedCells(c => { c.bg = nextBg; }, nextBg ? '채우기 색 적용' : '채우기 색 해제'); return; }
        if (cmd === 'font_color') { const nextC = curCell.color ? '' : '#c00000'; mutateSelectedCells(c => { c.color = nextC; }, nextC ? '글꼴 색 적용' : '글꼴 색 기본값'); return; }
        if (cmd === 'align_left') { mutateSelectedCells(c => { c.align = 'left'; }, '왼쪽 맞춤'); return; }
        if (cmd === 'align_center') { mutateSelectedCells(c => { c.align = 'center'; }, '가운데 맞춤'); return; }
        if (cmd === 'align_right') { mutateSelectedCells(c => { c.align = 'right'; }, '오른쪽 맞춤'); return; }
        if (cmd === 'fmt_won') { mutateSelectedCells(c => { c.fmt = '₩#,##0'; }, '통화 서식(₩) 적용'); return; }
        if (cmd === 'fmt_pct') { mutateSelectedCells(c => { c.fmt = '0.0%'; }, '백분율 서식(%) 적용'); return; }
        if (cmd === 'fmt_comma') { mutateSelectedCells(c => { c.fmt = '#,##0'; }, '쉼표 스타일(,) 적용'); return; }
        if (cmd === 'fmt_dec_up') { mutateSelectedCells(c => { c.fmt = '#,##0.00'; }, '소수 자릿수 늘림'); return; }
        if (cmd === 'fmt_dec_dn') { mutateSelectedCells(c => { c.fmt = '#,##0'; }, '소수 자릿수 줄임'); return; }
        if (cmd === 'clear') { mutateSelectedCells(c => { delete c.v; delete c.f; }, '셀 내용 지움'); return; }
        if (cmd === 'copy') {
          const r1 = Math.min(rt.sel.r1, rt.sel.r2), r2 = Math.max(rt.sel.r1, rt.sel.r2);
          const c1 = Math.min(rt.sel.c1, rt.sel.c2), c2 = Math.max(rt.sel.c1, rt.sel.c2);
          const cells = [];
          for (let r = r1; r <= r2; r++) {
            const row = [];
            for (let c = c1; c <= c2; c++) row.push(sh.cells[`${idxToCol(c)}${r + 1}`] ? { ...sh.cells[`${idxToCol(c)}${r + 1}`] } : null);
            cells.push(row);
          }
          rt.clipboard = { sheet: sh.name, r1, c1, r2, c2, cells };
          wb.note = `${rangeToStr(r1, c1, r2, c2)} 복사됨`;
          positionOverlays(card);
          return;
        }
        if (cmd === 'paste' && rt.clipboard) {
          pushUndo(rt);
          const cb = rt.clipboard, baseR = rt.sel.ar, baseC = rt.sel.ac;
          const dR = baseR - cb.r1, dC = baseC - cb.c1;
          cb.cells.forEach((row, ri) => row.forEach((srcCell, ci) => {
            const tr = baseR + ri, tc = baseC + ci;
            if (tr > rt.maxR || tc > rt.maxC || !srcCell) return;
            const copy = { ...srcCell };
            if (copy.f) copy.f = shiftFormula(copy.f, dR, dC);
            sh.cells[`${idxToCol(tc)}${tr + 1}`] = copy;
          }));
          wb.note = '붙여넣기 완료';
          refreshGridCells(card, false);
          return;
        }
        if (cmd === 'autosum') {
          // 위쪽 연속 숫자 범위 자동 감지해서 =SUM(...) 삽입!
          let rTop = rt.sel.ar - 1;
          while (rTop >= 0 && typeof rt.valsBySheet?.get(sh.name)?.get(`${idxToCol(rt.sel.ac)}${rTop + 1}`) === 'number') rTop--;
          const startR = rTop + 1;
          const f = startR < rt.sel.ar
            ? `=SUM(${idxToCol(rt.sel.ac)}${startR + 1}:${idxToCol(rt.sel.ac)}${rt.sel.ar})`
            : '=SUM(';
          startEditing('edit', f);
          return;
        }
        if (cmd === 'fill_down') {
          const r1 = Math.min(rt.sel.r1, rt.sel.r2), r2 = Math.max(rt.sel.r1, rt.sel.r2);
          if (r2 > r1) {
            pushUndo(rt);
            applyAutoFill(sh, `${idxToCol(rt.sel.ac)}${r1 + 1}`, `${idxToCol(rt.sel.ac)}${r2 + 1}`);
            wb.lastFill = { from: `${idxToCol(rt.sel.ac)}${r1 + 1}`, to: `${idxToCol(rt.sel.ac)}${r2 + 1}` };
            wb.note = '아래쪽 자동 채우기 완료';
            refreshGridCells(card, true);
          }
          return;
        }
        if (cmd === 'insert_fx') { startEditing('edit', '='); return; }
        if (cmd === 'insert_if') { startEditing('edit', '=IF('); return; }
        if (cmd === 'insert_vlookup') { startEditing('edit', '=VLOOKUP('); return; }
        if (cmd === 'insert_text') { startEditing('edit', '=TEXT('); return; }
        if (cmd === 'toggle_formulas') { wb.showFormulas = !wb.showFormulas; wb.note = wb.showFormulas ? '수식 표시 모드 켜짐' : '계산 결과 표시 모드'; refreshGridCells(card); return; }
        if (cmd === 'toggle_pivot') {
          wb.pivot = wb.pivot ? null : { fields: Object.values(sh.cells).filter(c => c.header).map(c => c.v).filter(Boolean), rows: [], cols: [], values: [] };
          data._liveWb = wb;
          paintExcel(card, data, data.curStep, false);
          return;
        }
        if (cmd === 'add_sheet') {
          const n = wb.sheets.length + 1;
          wb.sheets.push(normalizeSheet({ name: `Sheet${n}` }, `Sheet${n}`));
          wb.activeSheet = wb.sheets.length - 1;
          wb.select = 'A1';
          data._liveWb = wb;
          paintExcel(card, data, data.curStep, false, { focusEditor: true });
          return;
        }
        if (cmd.startsWith('dlg_')) {
          const kind = cmd.slice(4);
          const defaults = {
            format_cells: { kind: 'format_cells', tab: '표시 형식', category: '사용자 지정', format: curCell.fmt || '#,##0"원"', preview: formatNum(rt.valsBySheet?.get(sh.name)?.get(activeAddr) ?? 125000, curCell.fmt || '#,##0"원"') },
            cond_format: { kind: 'cond_format', formula: `=$${idxToCol(rt.sel.ac)}2>=80`, bg: '#fff2cc', color: '#c00000', bold: true },
            advanced_filter: { kind: 'advanced_filter', listRange: '$A$1:$E$6', criteriaRange: '$A$8:$B$9', copyTo: '$A$11' },
            subtotal: { kind: 'subtotal', groupBy: '부서', func: '합계', columns: ['매출액'] },
            goal_seek: { kind: 'goal_seek', setCell: activeAddr, toValue: '1000000', changingCell: 'C2' },
            validation: { kind: 'validation', allow: '목록', source: '영업,개발,기획' },
            macro: { kind: 'macro', name: '서식적용', store: '현재 통합 문서' },
            vba: { kind: 'vba', code: ['Private Sub cmd입력_Click()', '    Range("A2").Value = txt이름.Value', 'End Sub'] },
          };
          wb.dialog = defaults[kind] || null;
          data._liveWb = wb;
          paintExcel(card, data, data.curStep, false);
          return;
        }
        return;
      }

      // 실습 채점 / 초기화
      const pBtn = e.target.closest('.xl-prac-btn');
      if (pBtn && data.practice) {
        if (pBtn.dataset.xlAct === 'reset') {
          delete data._liveWb;
          paintExcel(card, data, data.curStep, false, { focusEditor: true });
          return;
        }
        const vals = recalcWorkbook(wb);
        const targetRef = parseRef(data.practice.cell || wb.select || 'A1');
        if (targetRef) {
          const got = vals.get(sh.name)?.get(targetRef.addr);
          const exp = data.practice.expected;
          const ok = exp !== undefined && (String(got) === String(exp) || (Number.isFinite(Number(got)) && Number.isFinite(Number(exp)) && Math.abs(Number(got) - Number(exp)) < 1e-6));
          wb.note = ok ? `✓ 정답입니다! (${targetRef.addr} = ${formatNum(got)})` : `✕ 현재 값: ${isErr(got) ? got.code : formatNum(got)} (목표: ${exp}) — 수식을 다시 확인해 보세요!`;
          refreshGridCells(card, false);
        }
      }
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 9.5. 컴퓨터 유즈(Computer Use) 실시간 AI 마우스·키보드 시연 엔진
  // ═══════════════════════════════════════════════════════════════════════════
  const CU_PTR_SVG = '<svg class="xl-cu-ptr" width="18" height="22" viewBox="0 0 18 22"><path d="M2 1.5L15.5 11.8L9.6 12.6L12.4 19.2L9.7 20.4L6.9 13.7L2.6 17.5Z" fill="#181c22" stroke="#ffffff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  const CU_CROSS_SVG = '<svg class="xl-cu-cross" width="18" height="18" viewBox="0 0 18 18"><path d="M9 2V16M2 9H16" stroke="#ffffff" stroke-width="4" stroke-linecap="square"/><path d="M9 2V16M2 9H16" stroke="#111111" stroke-width="2" stroke-linecap="square"/></svg>';

  function ensureCuLayer(card) {
    let layer = card.querySelector(':scope > .xl-cu-layer');
    if (!layer) {
      layer = h('div', 'xl-cu-layer');
      layer.innerHTML =
        `<div class="xl-cu-cursor">${CU_PTR_SVG}${CU_CROSS_SVG}<span class="xl-cu-tag">AI</span></div>` +
        `<div class="xl-cu-hud"><span class="xl-cu-dot"></span><span class="xl-cu-hud-txt">AI 조작 중</span></div>` +
        `<div class="xl-cu-keycap"></div>`;
      card.append(layer);
    }
    return {
      layer,
      cursor: layer.querySelector('.xl-cu-cursor'),
      hud: layer.querySelector('.xl-cu-hud'),
      hudTxt: layer.querySelector('.xl-cu-hud-txt'),
      keycap: layer.querySelector('.xl-cu-keycap'),
    };
  }

  function stopComputerUse(card, snapToTarget = false) {
    card._xlCuGen = (card._xlCuGen || 0) + 1;
    card._xlCuActive = false;
    const layer = card.querySelector(':scope > .xl-cu-layer');
    if (layer) {
      layer.querySelector('.xl-cu-cursor')?.classList.remove('is-on', 'is-down', 'is-cross');
      layer.querySelector('.xl-cu-hud')?.classList.remove('is-on');
      layer.querySelector('.xl-cu-keycap')?.classList.remove('is-on');
    }
    card.querySelectorAll('.xl-cu-hit').forEach(n => n.classList.remove('xl-cu-hit'));
    if (snapToTarget && card._xlCuTarget) {
      const { data, nextIdx } = card._xlCuTarget;
      card._xlCuTarget = null;
      delete data._liveWb;
      paintExcel(card, data, nextIdx, false);
      saveState(card, data);
    }
  }

  async function runComputerUseStep(card, data, prevIdx, nextIdx, opts = {}) {
    const gen = (card._xlCuGen || 0) + 1;
    card._xlCuGen = gen;
    card._xlCuActive = true;
    card._xlCuTarget = { data, nextIdx };

    const paceMul = Math.max(0.45, Math.min(2.2, Number(opts?.pace) || 1));
    const alive = () => card.isConnected && card._xlCuGen === gen && (opts?.alive ? opts.alive() : true);
    const wait = ms => new Promise(res => setTimeout(res, Math.max(16, Math.round(ms * paceMul))));
    const raf = () => new Promise(res => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(res) : setTimeout(res, 16)));

    // 1) 직전 단계 화면부터 출발해 AI가 실제로 조작하는 과정을 보여줌
    if (data.curStep !== prevIdx || !card._xlRt) {
      delete data._liveWb;
      paintExcel(card, data, prevIdx, false);
    }
    await raf();
    if (!alive()) return;

    const step = data.steps[nextIdx] || {};
    let ui = ensureCuLayer(card);
    const setHud = msg => {
      ui = ensureCuLayer(card);
      ui.hudTxt.textContent = msg;
      ui.hud.classList.add('is-on');
    };
    const showKey = (keysHtml, desc) => {
      ui = ensureCuLayer(card);
      ui.keycap.innerHTML = `${keysHtml}<span>${esc(desc)}</span>`;
      ui.keycap.classList.add('is-on');
      clearTimeout(card._xlCuKeyTimer);
      card._xlCuKeyTimer = setTimeout(() => ui.keycap?.classList.remove('is-on'), Math.round(1050 * paceMul));
    };
    const relPoint = (el, ax = 0.5, ay = 0.5) => {
      if (!el) return null;
      const layer = ensureCuLayer(card).layer;
      const cr = layer.getBoundingClientRect();
      const er = el.getBoundingClientRect();
      const lw = layer.clientWidth || card.clientWidth || card.offsetWidth;
      const lh = layer.clientHeight || card.clientHeight || card.offsetHeight;
      if (!cr.width || !cr.height || !er.width || !lw || !lh) return null;
      const sx = cr.width / lw;
      const sy = cr.height / lh;
      const lx = (er.left - cr.left + er.width * ax) / sx;
      const ly = (er.top - cr.top + er.height * ay) / sy;
      return {
        x: Math.max(8, Math.min(lw - 14, lx)),
        y: Math.max(8, Math.min(lh - 14, ly)),
      };
    };
    const moveTo = async (pt, dur = 360, cross = false) => {
      if (!pt || !alive()) return;
      ui = ensureCuLayer(card);
      ui.cursor.classList.toggle('is-cross', cross);
      ui.cursor.style.transitionDuration = `${Math.max(90, Math.round(dur * paceMul))}ms`;
      ui.cursor.classList.add('is-on');
      await raf();
      ui.cursor.style.transform = `translate3d(${pt.x.toFixed(1)}px, ${pt.y.toFixed(1)}px, 0)`;
      card._xlCuPos = pt;
      await wait(dur + 40);
    };
    const clickAt = async (pt, el = null) => {
      if (!pt || !alive()) return;
      ui = ensureCuLayer(card);
      ui.cursor.classList.add('is-down');
      if (el) el.classList.add('xl-cu-hit');
      const rip = h('div', 'xl-cu-ripple');
      rip.style.left = `${pt.x.toFixed(1)}px`;
      rip.style.top = `${pt.y.toFixed(1)}px`;
      ui.layer.append(rip);
      setTimeout(() => rip.remove(), 480);
      await wait(135);
      ui.cursor.classList.remove('is-down');
      if (el) setTimeout(() => el.classList.remove('xl-cu-hit'), 260);
      await wait(90);
    };

    // 시작 커서 위치 초기화
    const initPt = card._xlCuPos || { x: Math.max(60, card.clientWidth * 0.72), y: 84 };
    ui.cursor.style.transitionDuration = '0ms';
    ui.cursor.style.transform = `translate3d(${initPt.x}px, ${initPt.y}px, 0)`;
    ui.cursor.classList.add('is-on');

    const getCtx = () => {
      const rt = card._xlRt;
      if (!rt) return null;
      return { rt, wb: rt.wb, sh: rt.wb.sheets[rt.wb.activeSheet] || rt.wb.sheets[0] };
    };

    // ── A. 시트 탭 전환 시연 ──
    if (step.sheet !== undefined && step.sheet !== null) {
      const ctx = getCtx();
      if (ctx) {
        const idx = typeof step.sheet === 'number'
          ? step.sheet
          : ctx.wb.sheets.findIndex(s => s.name === step.sheet);
        if (idx >= 0 && idx !== ctx.wb.activeSheet) {
          const shBtn = card.querySelector(`.xl-shtab[data-xl-sheet="${idx}"]`);
          const pt = relPoint(shBtn);
          if (pt) {
            setHud(`AI 조작 중 · '${ctx.wb.sheets[idx].name}' 시트 클릭`);
            await moveTo(pt, 360);
            if (!alive()) return;
            await clickAt(pt, shBtn);
            ctx.wb.activeSheet = idx;
            data._liveWb = ctx.wb;
            paintExcel(card, data, prevIdx, false);
            await raf();
            if (!alive()) return;
          }
        }
      }
    }

    // ── B. 리본 탭 전환 & 버튼 클릭 시연 ──
    if (step.ribbon) {
      const ctx = getCtx();
      if (ctx && step.ribbon.tab && ctx.wb.ribbon?.tab !== step.ribbon.tab) {
        const tabBtn = card.querySelector(`.xl-tab[data-xl-tab="${CSS.escape(step.ribbon.tab)}"]`);
        const pt = relPoint(tabBtn);
        if (pt) {
          setHud(`AI 조작 중 · [${step.ribbon.tab}] 리본 탭 클릭`);
          await moveTo(pt, 340);
          if (!alive()) return;
          await clickAt(pt, tabBtn);
          ctx.wb.ribbon = { tab: step.ribbon.tab, click: step.ribbon.click || '' };
          data._liveWb = ctx.wb;
          paintExcel(card, data, prevIdx, false);
          await raf();
          if (!alive()) return;
        }
      }
      if (step.ribbon.click) {
        const needle = String(step.ribbon.click).trim();
        const btns = [...card.querySelectorAll('.xl-ribbon [data-xl-cmd], .xl-ribbon button')];
        const hitBtn = btns.find(b => b.dataset.xlCmd === needle || (b.textContent || '').replace(/\s+/g, '').includes(needle.replace(/\s+/g, '')));
        const pt = relPoint(hitBtn);
        if (pt) {
          setHud(`AI 조작 중 · '${needle}' 메뉴 클릭`);
          await moveTo(pt, 320);
          if (!alive()) return;
          await clickAt(pt, hitBtn);
        }
      }
    }

    // ── C. 셀 선택 & 실시간 글자별 수식/값 타이핑 시연 ──
    const setEntries = step.set && typeof step.set === 'object' ? Object.entries(step.set) : [];
    for (const [rawAddr, rawVal] of setEntries) {
      if (!alive()) return;
      const ref = parseRef(rawAddr);
      const ctx = getCtx();
      if (!ref || !ctx) continue;
      const cellEl = card.querySelector(`.xl-cell[data-addr="${ref.addr}"]`);
      const pt = relPoint(cellEl, 0.55, 0.55);
      setHud(`AI 조작 중 · ${ref.addr} 셀 클릭`);
      if (pt) {
        await moveTo(pt, 340);
        if (!alive()) return;
        await clickAt(pt, cellEl);
      }
      ctx.rt.sel = { r1: ref.row, c1: ref.col, r2: ref.row, c2: ref.col, ar: ref.row, ac: ref.col };
      syncSelectionUi(card);

      const isObj = rawVal && typeof rawVal === 'object';
      const textToType = String(isObj ? (rawVal.f ?? rawVal.v ?? '') : (rawVal ?? ''));
      const isFormula = textToType.trim().startsWith('=') || textToType.trim().startsWith('{=');
      const isArray = textToType.trim().startsWith('{=');
      const editor = card.querySelector('.xl-cell-editor');
      const fxInput = card.querySelector('.xl-fx-input');
      const fxOverlay = card.querySelector('.xl-fx-overlay');
      const modeEl = card.querySelector('.xl-st-mode');

      if (editor && textToType.length) {
        ctx.rt.editing = true;
        ctx.rt.editKind = 'enter';
        editor.classList.add('is-editing');
        editor.value = '';
        if (fxInput) fxInput.value = '';
        if (fxOverlay) fxOverlay.innerHTML = '';
        if (modeEl) modeEl.textContent = '입력';
        setHud(isFormula ? `AI 조작 중 · ${ref.addr} 수식 입력 중` : `AI 조작 중 · ${ref.addr} 값 입력 중`);

        // 긴 수식도 답답하지 않게 한 글자당 24~42ms로 탄력 조절
        const charMs = Math.max(38, Math.min(68, Math.round(1750 / Math.max(10, textToType.length))));
        let showedF4 = false;
        const displayStr = isArray ? textToType.slice(1, -1) : textToType;
        for (let i = 1; i <= displayStr.length; i++) {
          if (!alive()) return;
          const partial = displayStr.slice(0, i);
          editor.value = partial;
          if (fxInput) fxInput.value = partial;
          if (fxOverlay) fxOverlay.innerHTML = colorizedFormulaHtml(partial);
          positionOverlays(card);
          if (isFormula && !showedF4 && displayStr[i - 1] === '$') {
            showedF4 = true;
            showKey('<kbd>F4</kbd>', '절대참조($) 고정');
          }
          await wait(charMs);
        }
        await wait(160);
        if (!alive()) return;
        if (isArray) showKey('<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Enter</kbd>', '배열수식 확정');
        else if (isFormula) showKey('<kbd>Enter</kbd>', '수식 계산 확정');
        await wait(140);
        if (!alive()) return;
        ctx.rt.editing = false;
        editor.classList.remove('is-editing');
      }

      // 셀 반영 및 실시간 계산
      if (isObj) {
        ctx.sh.cells[ref.addr] = { ...(ctx.sh.cells[ref.addr] || {}), ...rawVal };
      } else {
        const s = String(rawVal ?? '');
        ctx.sh.cells[ref.addr] = {
          ...(ctx.sh.cells[ref.addr] || {}),
          ...(s.trim().startsWith('=') || s.trim().startsWith('{=') ? { f: s.trim(), v: undefined } : { v: rawVal, f: undefined }),
        };
      }
      refreshGridCells(card, false);
      syncSelectionUi(card);
      await wait(160);
    }

    // ── D. 범위 선택 드래그 시연 (set에 없던 별도 select 또는 다중 범위) ──
    if (step.select) {
      const rg = parseRange(step.select);
      const ctx = getCtx();
      const alreadySet = setEntries.length === 1 && rg && rg.r1 === rg.r2 && rg.c1 === rg.c2 && parseRef(setEntries[0][0])?.addr === `${idxToCol(rg.c1)}${rg.r1 + 1}`;
      if (rg && ctx && !alreadySet) {
        const startEl = card.querySelector(`.xl-cell[data-addr="${idxToCol(rg.c1)}${rg.r1 + 1}"]`);
        const endEl = card.querySelector(`.xl-cell[data-addr="${idxToCol(rg.c2)}${rg.r2 + 1}"]`);
        const p1 = relPoint(startEl, 0.5, 0.5);
        const p2 = relPoint(endEl, 0.5, 0.5);
        if (p1) {
          const isMulti = rg.r1 !== rg.r2 || rg.c1 !== rg.c2;
          setHud(isMulti ? `AI 조작 중 · ${step.select} 범위 드래그 선택` : `AI 조작 중 · ${step.select} 셀 선택`);
          await moveTo(p1, 320);
          if (!alive()) return;
          if (isMulti && p2) {
            ui.cursor.classList.add('is-down');
            ctx.rt.sel = { r1: rg.r1, c1: rg.c1, r2: rg.r1, c2: rg.c1, ar: rg.r1, ac: rg.c1 };
            syncSelectionUi(card);
            await moveTo(p2, 420);
            if (!alive()) return;
            ctx.rt.sel = { r1: rg.r1, c1: rg.c1, r2: rg.r2, c2: rg.c2, ar: rg.r1, ac: rg.c1 };
            syncSelectionUi(card);
            ui.cursor.classList.remove('is-down');
            await wait(120);
          } else {
            await clickAt(p1, startEl);
            ctx.rt.sel = { r1: rg.r1, c1: rg.c1, r2: rg.r2, c2: rg.c2, ar: rg.r1, ac: rg.c1 };
            syncSelectionUi(card);
          }
        }
      }
    }

    // ── E. 채우기 핸들(+) 실시간 드래그 자동 채우기 시연 ──
    if (step.fill && step.fill.from && step.fill.to) {
      const fA = parseRef(step.fill.from), fB = parseRef(step.fill.to);
      const ctx = getCtx();
      if (fA && fB && ctx) {
        ctx.rt.sel = { r1: fA.row, c1: fA.col, r2: fA.row, c2: fA.col, ar: fA.row, ac: fA.col };
        syncSelectionUi(card);
        await raf();
        const handleEl = card.querySelector('.xl-handle');
        const hPt = relPoint(handleEl, 0.5, 0.5);
        const toEl = card.querySelector(`.xl-cell[data-addr="${fB.addr}"]`);
        const toPt = relPoint(toEl, 0.92, 0.92);
        if (hPt && toPt) {
          setHud(`AI 조작 중 · 채우기 핸들 드래그 (${fA.addr} → ${fB.addr})`);
          await moveTo(hPt, 340, true);
          if (!alive()) return;
          ui.cursor.classList.add('is-down');
          ctx.rt.draggingFill = true;
          const stepsCnt = Math.max(1, Math.abs(fB.row - fA.row) + Math.abs(fB.col - fA.col));
          const dr = Math.sign(fB.row - fA.row), dc = Math.sign(fB.col - fA.col);
          for (let s = 1; s <= stepsCnt; s++) {
            if (!alive()) return;
            const curR = fA.row + dr * Math.min(s, Math.abs(fB.row - fA.row));
            const curC = fA.col + dc * Math.min(s, Math.abs(fB.col - fA.col));
            const stepEl = card.querySelector(`.xl-cell[data-addr="${idxToCol(curC)}${curR + 1}"]`);
            const sPt = relPoint(stepEl, 0.92, 0.92);
            ctx.rt.fillDragTarget = {
              r1: Math.min(fA.row, curR), c1: Math.min(fA.col, curC),
              r2: Math.max(fA.row, curR), c2: Math.max(fA.col, curC),
            };
            positionOverlays(card);
            if (sPt) await moveTo(sPt, 190, true);
          }
          ctx.rt.draggingFill = false;
          ctx.rt.fillDragTarget = null;
          ui.cursor.classList.remove('is-down', 'is-cross');
          applyAutoFill(ctx.sh, fA.addr, fB.addr);
          ctx.wb.lastFill = { from: fA.addr, to: fB.addr };
          ctx.rt.sel = {
            r1: Math.min(fA.row, fB.row), c1: Math.min(fA.col, fB.col),
            r2: Math.max(fA.row, fB.row), c2: Math.max(fA.col, fB.col),
            ar: fA.row, ac: fA.col,
          };
          refreshGridCells(card, true);
          syncSelectionUi(card);
          await wait(240);
        }
      }
    }

    if (!alive()) return;

    // ── F. 최종 단계 확정(대화상자·피벗·노트 포함) ──
    delete data._liveWb;
    paintExcel(card, data, nextIdx, false);
    saveState(card, data);

    // 대화상자가 열렸다면 잠시 보여 준 뒤 확인 버튼을 직접 클릭하고 닫아 시트가 가려지지 않게 함
    if (step.dialog) {
      await raf();
      await wait(480);
      if (!alive()) return;
      const okBtn = card.querySelector('.xl-dlg-btn.is-ok, .xl-dlg-btn.is-primary, .xl-dlg-btn');
      const pt = relPoint(okBtn);
      if (pt) {
        setHud('AI 조작 중 · 대화상자 확인 클릭');
        await moveTo(pt, 340);
        if (!alive()) return;
        await clickAt(pt, okBtn);
        if (!alive()) return;
        await wait(220);
        card.querySelector('.xl-dlg')?.remove();
      }
    }

    // 마무리: HUD와 커서를 부드럽게 정리해 학생이 바로 이어서 실습할 수 있게 함
    card._xlCuActive = false;
    card._xlCuTarget = null;
    ui = ensureCuLayer(card);
    ui.hud.classList.remove('is-on');
    await wait(260);
    if (card._xlCuGen === gen) {
      ui.cursor.classList.remove('is-on', 'is-down', 'is-cross');
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 10. 공개 API (StageKit에서 호출)
  // ═══════════════════════════════════════════════════════════════════════════
  function render(c) {
    const rawSheets = Array.isArray(c.sheets) && c.sheets.length
      ? c.sheets.map((s, i) => normalizeSheet(s, `Sheet${i + 1}`))
      : [normalizeSheet({ name: c.sheetName || '계산작업', cols: c.cols, rows: c.rows, cells: c.cells, colWidths: c.colWidths, firstRowHeader: c.firstRowHeader }, '계산작업')];

    const base = {
      sheets: rawSheets,
      activeSheet: Math.max(0, Number(c.activeSheet) || 0),
      select: c.select || 'A1',
      ribbon: c.ribbon || { tab: '홈', click: '' },
      dialog: c.dialog || null,
      pivot: c.pivot || null,
      note: c.note || '',
      lastFill: null,
    };
    const initSteps = Array.isArray(c.steps) && c.steps.length
      ? c.steps
      : [{ select: c.select, set: c.set, fill: c.fill, highlights: c.highlights, ribbon: c.ribbon, dialog: c.dialog, pivot: c.pivot, note: c.note }];

    const data = {
      title: c.title || '컴활 실기',
      workbook: c.workbook || '',
      base,
      steps: initSteps,
      curStep: 0,
      practice: c.practice || null,
    };

    const card = h('div', 'sk-card sk-excelboard xl-win');
    card.dataset.skCmd = 'excelboard';
    paintExcel(card, data, 0, !!initSteps[0]?.fill);
    saveState(card, data);
    bindExcel(card);
    return card;
  }

  function update(card, c, instant = false, opts = null) {
    const data = loadState(card);
    if (!data) return false;
    const prevIdx = Math.max(0, data.curStep || 0);
    delete data._liveWb;
    data.steps.push({
      sheet: c.sheet,
      select: c.select,
      set: c.set,
      fill: c.fill,
      highlights: c.highlights,
      ribbon: c.ribbon,
      dialog: c.dialog,
      pivot: c.pivot,
      note: c.note,
    });
    const nextIdx = data.steps.length - 1;
    if (instant || typeof document === 'undefined') {
      stopComputerUse(card, false);
      paintExcel(card, data, nextIdx, false);
      saveState(card, data);
      return true;
    }
    saveState(card, data);
    return runComputerUseStep(card, data, prevIdx, nextIdx, opts || {});
  }

  function hydrate(card) {
    if (card?.dataset?.skCmd !== 'excelboard') return;
    const data = loadState(card);
    if (data && !card._xlRt) {
      paintExcel(card, data, data.curStep || 0, false);
    }
    bindExcel(card);
  }

  function findSpot(itemEl, part) {
    if (!itemEl || !part) return null;
    const raw = String(part).trim();
    const rg = parseRange(raw);
    if (rg) {
      const a = itemEl.querySelector(`.xl-cell[data-addr="${idxToCol(rg.c1)}${rg.r1 + 1}"]`);
      const b = itemEl.querySelector(`.xl-cell[data-addr="${idxToCol(rg.c2)}${rg.r2 + 1}"]`);
      if (a && b) {
        const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
        if (ra.width > 0 && rb.width > 0) {
          const left = Math.min(ra.left, rb.left), top = Math.min(ra.top, rb.top);
          const right = Math.max(ra.right, rb.right), bottom = Math.max(ra.bottom, rb.bottom);
          return { left, top, right, bottom, width: right - left, height: bottom - top };
        }
      }
    }
    return null;
  }

  const api = { evalFormula, recalcWorkbook, parseRef, parseRange, shiftFormula, cycleAbsRef, extractRefs, formatNum, render, update, hydrate, findSpot, runComputerUseStep, stopComputerUse };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ExcelKit = api;
})(typeof self !== 'undefined' ? self : globalThis);
