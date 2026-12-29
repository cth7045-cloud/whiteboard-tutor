// 드로터(Drawtor) — 한국어 Microsoft Excel 2021 실무 시뮬레이터 & 실시간 수식 계산 엔진
// - 실제 MS Excel 2021 한국어 UI (초록 타이틀바 · 리본 탭 8종 · 이름 상자 · fx 수식 입력줄 · A~Z/1~N 격자 · 시트 탭 · 상태 표시줄)
// - 50+ 컴활 1·2급 핵심 함수 실시간 계산 (VLOOKUP/HLOOKUP/INDEX/MATCH/XLOOKUP, SUMIFS/COUNTIFS/AVERAGEIFS, DSUM~DMIN, RANK, 날짜·텍스트, CSE 배열수식)
// - 수식 참조 범위 컬러 테두리 + 채우기 핸들($ 절대/상대 참조) 자동 채우기 애니메이션 + 실기 핵심 대화상자(고급필터·조건부서식·피벗·부분합·목표값·셀서식·유효성·매크로/VBA)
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
  // 1. 셀 좌표 · 범위 파싱 · 절대/상대 참조 이동 ($A$1 / A1 / $A1 / A$1)
  // ═══════════════════════════════════════════════════════════════════════════
  function colToIdx(letters) {
    let n = 0;
    const s = String(letters || '').toUpperCase();
    for (let i = 0; i < s.length; i++) n = n * 26 + (s.charCodeAt(i) - 64);
    return n - 1; // 0-based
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
  function shiftFormula(formula, dRow, dCol) {
    const src = String(formula || '');
    if (!src.startsWith('=') && !src.startsWith('{=')) return src;
    // 문자열 리터럴("...") 내부는 건드리지 않고 셀 참조만 $ 규칙대로 이동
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

  // 수식 문자열에서 셀/범위 참조 토큰 추출 (컬러 하이라이트용)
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
  // 2. 실시간 엑셀 수식 계산 엔진 (50+ 컴활 핵심 함수 + 배열수식 + D함수)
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
    const cleaned = String(s).replace(/[,원\s]/g, '');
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
      // Excel serial date (1900 epoch)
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
    // 4구역 사용자 지정 형식(양수;음수;0;텍스트)
    const sections = f.split(';');
    if (typeof val === 'string' && !Number.isFinite(Number(val.replace(/,/g, '')))) {
      if (sections[3]) return sections[3].replace(/@/g, val).replace(/"([^"]*)"/g, '$1').replace(/\[[^\]]+\]/g, '');
      return val;
    }
    const n = typeof val === 'number' ? val : Number(String(val).replace(/,/g, ''));
    if (!Number.isFinite(n)) return String(val);
    // 날짜 형식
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
    // 앞뒤 리터럴 추출 (예: #,##0"원", ￦#,##0, ★0)
    const stripped = sec.replace(/"([^"]*)"/g, '$1');
    const prefix = /^[^#0.,?]+/.exec(stripped)?.[0] || '';
    const suffix = /[^#0.,?]+$/.exec(stripped)?.[0] || '';
    if (n === 0 && sections[2] && !/[#0]/.test(sections[2])) return stripped.trim();
    return `${prefix}${absStr}${suffix}`;
  }

  // 토크나이저 & 재귀 하강 파서 (사칙연산·비교·&·배열연산·함수 호출 완전 지원)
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
      // 2글자 연산자
      const two = expr.slice(i, i + 2);
      if (two === '<=' || two === '>=' || two === '<>') { toks.push({ t: 'op', v: two }); i += 2; continue; }
      if ('+-*/^&=<>(),%'.includes(ch)) { toks.push({ t: ch === '(' || ch === ')' || ch === ',' ? ch : 'op', v: ch }); i++; continue; }
      // 숫자
      const nm = /^\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(expr.slice(i));
      if (nm) { toks.push({ t: 'num', v: Number(nm[0]) }); i += nm[0].length; continue; }
      // 시트명!셀범위 또는 셀범위
      const rm = /^(?:(?:'[^']+'|[가-힣A-Za-z0-9_\-]+)!)?\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?(?![A-Za-z0-9_(])/.exec(expr.slice(i));
      if (rm) { toks.push({ t: 'ref', v: rm[0] }); i += rm[0].length; continue; }
      // 함수명 또는 불리언/식별자 (예: RANK.EQ, VLOOKUP, TRUE)
      const idm = /^[A-Za-z_][A-Za-z0-9_.]*/.exec(expr.slice(i));
      if (idm) { toks.push({ t: 'id', v: idm[0] }); i += idm[0].length; continue; }
      // 알 수 없는 문자 건너뛰기
      i++;
    }
    return toks;
  }

  function applyBinary(op, lv, rv) {
    if (isErr(lv)) return lv;
    if (isErr(rv)) return rv;
    // 배열 대 배열 / 배열 대 스칼라 원소별 연산 (CSE 배열수식 지원!)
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
    else fCol = headers.findIndex(h => h.toLowerCase() === String(fieldArg ?? '').trim().toLowerCase());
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
          const dbCol = headers.findIndex(h => h.toLowerCase() === cHeaders[cc].toLowerCase());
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
    // 지연 평가가 필요한 함수(IF, IFERROR, IFS)
    if (fn === 'IF') {
      const cond = rawArgs[0]();
      if (isErr(cond)) return cond;
      if (isArr(cond)) {
        // 배열 IF (예: AVERAGE(IF($B$2:$B$6="영업", $C$2:$C$6)))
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

    // 집계 함수 (배열/범위 내 오류 전파 체크)
    const numList = (arr) => {
      const out = [];
      for (const x of flattenVals(arr)) {
        if (isErr(x)) return x;
        if (typeof x === 'number' && Number.isFinite(x)) out.push(x);
      }
      return out;
    };
    if (fn === 'SUM') {
      const ns = numList(args);
      return isErr(ns) ? ns : ns.reduce((a, b) => a + b, 0);
    }
    if (fn === 'AVERAGE') {
      const ns = numList(args);
      if (isErr(ns)) return ns;
      return ns.length ? ns.reduce((a, b) => a + b, 0) / ns.length : new XlError('#DIV/0!');
    }
    if (fn === 'COUNT') {
      const ns = numList(args);
      return isErr(ns) ? ns : ns.length;
    }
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
      for (let i = 0; i < len; i++) {
        let p = 1;
        for (const f of flat) p *= (f[i] ?? 0);
        sum += p;
      }
      return sum;
    }
    // 조건부 집계 (SUMIF/SUMIFS/COUNTIF/COUNTIFS/AVERAGEIF/AVERAGEIFS/MAXIFS/MINIFS)
    if (fn === 'COUNTIF') {
      const vals = flattenVals([args[0]]), crit = args[1];
      return vals.filter(v => matchCriteria(v, crit)).length;
    }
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
    // 순위 (RANK / RANK.EQ / RANK.AVG)
    if (fn === 'RANK' || fn === 'RANK.EQ' || fn === 'RANK.AVG') {
      const val = toNum(args[0]), ns = numList([args[1]]), asc = args[2] ? toNum(args[2]) !== 0 : false;
      if (isErr(val) || isErr(ns)) return isErr(val) ? val : ns;
      const sorted = [...ns].sort((a, b) => asc ? a - b : b - a);
      const first = sorted.indexOf(val);
      if (first < 0) return new XlError('#N/A');
      if (fn !== 'RANK.AVG') return first + 1;
      const last = sorted.lastIndexOf(val);
      return (first + last) / 2 + 1;
    }
    // 찾기·참조 (VLOOKUP / HLOOKUP / INDEX / MATCH / XLOOKUP / CHOOSE)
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
      if (tbl.length === 1 && args[2] === undefined) {
        return r >= 1 && r <= tbl[0].length ? tbl[0][r - 1] : new XlError('#REF!');
      }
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

    // 논리 함수
    if (fn === 'AND') {
      const vs = flattenVals(args);
      for (const v of vs) { const b = toBool(v); if (isErr(b)) return b; if (!b) return false; }
      return true;
    }
    if (fn === 'OR') {
      const vs = flattenVals(args);
      for (const v of vs) { const b = toBool(v); if (isErr(b)) return b; if (b) return true; }
      return false;
    }
    if (fn === 'NOT') { const b = toBool(args[0]); return isErr(b) ? b : !b; }
    if (fn === 'ISBLANK') { const v = toScalar(args[0]); return v === '' || v === null || v === undefined; }
    if (fn === 'ISNUMBER') return typeof toScalar(args[0]) === 'number';
    if (fn === 'ISTEXT') return typeof toScalar(args[0]) === 'string';

    // 수학 함수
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

    // 텍스트 함수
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
    if (fn === 'REPLACE') {
      const s = toStr(args[0]), st = toNum(args[1]), n = toNum(args[2]), nw = toStr(args[3]);
      return isErr(s) || isErr(st) || isErr(n) || isErr(nw) ? new XlError('#VALUE!') : s.slice(0, st - 1) + nw + s.slice(st - 1 + n);
    }
    if (fn === 'SUBSTITUTE') {
      const s = toStr(args[0]), o = toStr(args[1]), nw = toStr(args[2]);
      if (isErr(s) || isErr(o) || isErr(nw)) return new XlError('#VALUE!');
      if (args[3] !== undefined) {
        const nth = Math.floor(toNum(args[3]));
        let cnt = 0;
        return s.replace(new RegExp(o.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), m => (++cnt === nth ? nw : m));
      }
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

    // 날짜·시간 함수
    if (fn === 'DATE') {
      const y = toNum(args[0]), m = toNum(args[1]), d = toNum(args[2]);
      return isErr(y) || isErr(m) || isErr(d) ? new XlError('#VALUE!') : fmtDateIso(new Date(y, m - 1, d));
    }
    if (fn === 'TODAY') return fmtDateIso(new Date());
    if (fn === 'YEAR') { const d = parseDateVal(args[0]); return d ? d.getFullYear() : new XlError('#VALUE!'); }
    if (fn === 'MONTH') { const d = parseDateVal(args[0]); return d ? d.getMonth() + 1 : new XlError('#VALUE!'); }
    if (fn === 'DAY') { const d = parseDateVal(args[0]); return d ? d.getDate() : new XlError('#VALUE!'); }
    if (fn === 'WEEKDAY') {
      const d = parseDateVal(args[0]), tp = args[1] !== undefined ? toNum(args[1]) : 1;
      if (!d || isErr(tp)) return new XlError('#VALUE!');
      const dow = d.getDay(); // 0=Sun..6=Sat
      if (tp === 1) return dow + 1;
      if (tp === 2) return dow === 0 ? 7 : dow;
      if (tp === 3) return dow === 0 ? 6 : dow - 1;
      return dow + 1;
    }
    if (fn === 'DATEDIF') {
      const d1 = parseDateVal(args[0]), d2 = parseDateVal(args[1]), u = toStr(args[2]).toUpperCase();
      if (!d1 || !d2) return new XlError('#VALUE!');
      if (u === 'D') return dateToSerial(d2) - dateToSerial(d1);
      if (u === 'Y') {
        let y = d2.getFullYear() - d1.getFullYear();
        if (d2.getMonth() < d1.getMonth() || (d2.getMonth() === d1.getMonth() && d2.getDate() < d1.getDate())) y--;
        return y;
      }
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
      while (peek()?.t === 'op' && ['=', '<>', '<', '<=', '>', '>='].includes(peek().v)) {
        const op = next().v;
        left = applyBinary(op, left, parseConcat());
      }
      return left;
    }
    function parseConcat() {
      let left = parseAdd();
      while (peek()?.t === 'op' && peek().v === '&') {
        next();
        left = applyBinary('&', left, parseAdd());
      }
      return left;
    }
    function parseAdd() {
      let left = parseMul();
      while (peek()?.t === 'op' && (peek().v === '+' || peek().v === '-')) {
        const op = next().v;
        left = applyBinary(op, left, parseMul());
      }
      return left;
    }
    function parseMul() {
      let left = parsePow();
      while (peek()?.t === 'op' && (peek().v === '*' || peek().v === '/')) {
        const op = next().v;
        left = applyBinary(op, left, parsePow());
      }
      return left;
    }
    function parsePow() {
      let left = parseUnary();
      while (peek()?.t === 'op' && peek().v === '^') {
        next();
        left = applyBinary('^', left, parseUnary());
      }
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
      if (tk.t === '(') {
        next();
        const v = parseCmp();
        if (peek()?.t === ')') next();
        return v;
      }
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
          next(); // '('
          const argThunks = [];
          if (peek()?.t !== ')') {
            while (pos < toks.length) {
              const startPos = pos;
              // 인수의 끝 찾기 (지연 평가 thunk 구성)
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
              if (sliceEnd - sliceStart === 1 && toks[sliceStart].t === 'ref') {
                thunk.refMeta = parseRange(toks[sliceStart].v);
              }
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

    try {
      const res = parseCmp();
      return toScalar(res);
    } catch {
      return new XlError('#VALUE!');
    }
  }

  // 시트 전체 수식 재계산 (순환 참조 방지 포함)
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
  // 3. 한국어 MS Excel 2021 리본 메뉴 정의 (8개 탭)
  // ═══════════════════════════════════════════════════════════════════════════
  const RIBBON_TABS = ['홈', '삽입', '페이지 레이아웃', '수식', '데이터', '검토', '보기', '개발 도구'];
  const RIBBON_GROUPS = {
    '홈': [
      { name: '클립보드', items: [{ id: '붙여넣기', ico: '📋', big: true }, { id: '서식 복사', ico: '🖌' }] },
      { name: '글꼴', items: [{ id: '맑은 고딕', kind: 'combo', w: 72 }, { id: '11', kind: 'combo', w: 32 }, { id: '굵게', ico: '<b>가</b>' }, { id: '테두리', ico: '⊞' }, { id: '채우기', ico: '🪣' }] },
      { name: '맞춤', items: [{ id: '가운데 맞춤', ico: '≡' }, { id: '병합하고 가운데 맞춤', ico: '⇹', label: '병합' }] },
      { name: '표시 형식', items: [{ id: '표시 형식', kind: 'combo', label: '일반', w: 58 }, { id: '쉼표 스타일', ico: ',' }, { id: '셀 서식', ico: '↘', label: '셀 서식' }] },
      { name: '스타일', items: [{ id: '조건부 서식', ico: '▤', big: true }, { id: '표 서식', ico: '▦' }] },
      { name: '편집', items: [{ id: '자동 합계', ico: '∑' }, { id: '채우기', ico: '↓' }, { id: '정렬 및 필터', ico: '⇵' }] },
    ],
    '삽입': [
      { name: '표', items: [{ id: '피벗 테이블', ico: '⊞', big: true }, { id: '표', ico: '▦' }] },
      { name: '일러스트레이션', items: [{ id: '도형', ico: '◇', big: true }] },
      { name: '차트', items: [{ id: '추천 차트', ico: '📊', big: true }, { id: '세로 막대형', ico: '▮' }, { id: '꺾은선형', ico: '📈' }, { id: '원형', ico: '◔' }] },
      { name: '텍스트', items: [{ id: '머리글/바닥글', ico: '▤' }] },
    ],
    '페이지 레이아웃': [
      { name: '페이지 설정', items: [{ id: '여백', ico: '▯', big: true }, { id: '용지 방향', ico: '▭' }, { id: '인쇄 영역', ico: '🖨' }, { id: '인쇄 제목', ico: '▤' }] },
      { name: '크기 조정', items: [{ id: '너비 자동', kind: 'combo', w: 68 }, { id: '배율 100%', kind: 'combo', w: 64 }] },
    ],
    '수식': [
      { name: '함수 라이브러리', items: [{ id: '함수 삽입', ico: 'fx', big: true }, { id: '자동 합계', ico: '∑' }, { id: '논리', ico: '⊤' }, { id: '텍스트', ico: 'Aa' }, { id: '날짜 및 시간', ico: '📅' }, { id: '찾기/참조 영역', ico: '🔍' }] },
      { name: '정의된 이름', items: [{ id: '이름 관리자', ico: '🏷', big: true }] },
      { name: '수식 분석', items: [{ id: '참조되는 셀 추적', ico: '↗' }, { id: '수식 표시', ico: 'ƒ' }] },
    ],
    '데이터': [
      { name: '정렬 및 필터', items: [{ id: '정렬', ico: '⇵', big: true }, { id: '필터', ico: '▽', big: true }, { id: '고급', ico: '▽+', label: '고급 필터' }] },
      { name: '데이터 도구', items: [{ id: '텍스트 나누기', ico: '◫' }, { id: '중복된 항목 제거', ico: '⊟' }, { id: '데이터 유효성 검사', ico: '✓', big: true }, { id: '통합', ico: '⊞', big: true }] },
      { name: '예측', items: [{ id: '가상 분석', ico: '?', big: true, label: '가상 분석' }] },
      { name: '개요', items: [{ id: '부분합', ico: 'Σ', big: true }] },
    ],
    '검토': [
      { name: '언어 교정', items: [{ id: '맞춤법 검사', ico: 'ABC', big: true }] },
      { name: '보호', items: [{ id: '시트 보호', ico: '🔒', big: true }, { id: '통합 문서 보호', ico: '🔐' }] },
    ],
    '보기': [
      { name: '통합 문서 보기', items: [{ id: '기본', ico: '▦', big: true }, { id: '페이지 나누기 미리 보기', ico: '◫' }] },
      { name: '창', items: [{ id: '틀 고정', ico: '❄', big: true }, { id: '나누기', ico: '⊞' }] },
    ],
    '개발 도구': [
      { name: '코드', items: [{ id: 'Visual Basic', ico: 'VB', big: true }, { id: '매크로', ico: '▶', big: true }, { id: '매크로 기록', ico: '●', big: true }] },
      { name: '컨트롤', items: [{ id: '삽입(단추)', ico: '🧰', big: true }, { id: '디자인 모드', ico: '📐' }] },
    ],
  };

  // ═══════════════════════════════════════════════════════════════════════════
  // 4. 데이터 정규화 (행 배열/셀 맵 모두 수용 -> 표준 워크북 상태)
  // ═══════════════════════════════════════════════════════════════════════════
  function normalizeSheet(sh, fallbackName) {
    const cells = {};
    const rowsArr = Array.isArray(sh?.rows) ? sh.rows : [];
    const colsArr = Array.isArray(sh?.cols) ? sh.cols : null;
    let rOffset = 0;
    if (colsArr && colsArr.length) {
      colsArr.forEach((hVal, ci) => {
        cells[`${idxToCol(ci)}1`] = { v: hVal, header: true };
      });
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
    // 개별 셀 맵 병합 (예: { E2: "=VLOOKUP(...)", C4: { v: 95, bg: "#fde68a", fmt: "#,##0\"원\"" } })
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
      minCols: Math.max(5, Number(sh?.minCols) || 0),
      minRows: Math.max(6, Number(sh?.minRows) || 0),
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
    // 자동 채우기 (fill: { from: "E2", to: "E6" }) — $ 절대/상대 참조 실제 이동!
    if (step.fill && step.fill.from && step.fill.to) {
      const a = parseRef(step.fill.from), b = parseRef(step.fill.to);
      if (a && b) {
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
    }
    // 조건부 서식 / 강조 적용 (highlights: [{ range: "A4:E4", bg: "#fff3cd", color: "#b91c1c", bold: true }])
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
    if (step.dialog !== undefined) wb.dialog = step.dialog;
    if (step.pivot !== undefined) wb.pivot = step.pivot;
    if (step.note !== undefined) wb.note = step.note;
    if (step.fill !== undefined) wb.lastFill = step.fill;
    else wb.lastFill = null;
  }

  function cloneWb(wb) {
    return JSON.parse(JSON.stringify(wb));
  }

  function buildStateAtStep(data, stepIdx) {
    const wb = cloneWb(data.base);
    const limit = Math.max(0, Math.min(stepIdx, data.steps.length - 1));
    for (let i = 0; i <= limit; i++) applyStepToWorkbook(wb, data.steps[i]);
    return wb;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 5. 한국어 MS Excel 2021 실기 대화상자 · 피벗 작업창 렌더러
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
      body.append(h('div', 'xl-dlg-inp is-formula', esc(dlg.formula || '')));
      const prev = h('div', 'xl-dlg-prev');
      prev.append(h('span', 'xl-dlg-lbl', '미리 보기:'));
      const swatch = h('span', 'xl-dlg-swatch', esc(dlg.previewText || '가나다 123'));
      if (dlg.bg) swatch.style.background = dlg.bg;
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
      for (const t of ['표시 형식', '맞춤', '글꼴', '테두리', '채우기']) {
        tabs.append(h('span', `xl-dlg-tab${t === (dlg.tab || '표시 형식') ? ' on' : ''}`, t));
      }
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
    quads.append(
      mkQ('▽', '필터', pv.filters),
      mkQ('⊞', '열', pv.cols),
      mkQ('≡', '행', pv.rows),
      mkQ('Σ', '값', pv.values)
    );
    pane.append(quads);
    return pane;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 6. 메인 렌더러 (paintExcel) & 실시간 편집/체험 이벤트 바인딩
  // ═══════════════════════════════════════════════════════════════════════════
  function colorizedFormulaHtml(formula) {
    const refs = extractRefs(formula);
    if (!refs.length) return esc(formula);
    let out = '', cur = 0;
    for (const r of refs) {
      out += esc(formula.slice(cur, r.start));
      out += `<span class="xl-fx-ref" style="color:${r.color};background:${r.color}18">${esc(r.token)}</span>`;
      cur = r.end;
    }
    out += esc(formula.slice(cur));
    return out;
  }

  function paintExcel(card, data, stepIdx, animateFill = false) {
    data.curStep = Math.max(0, Math.min(stepIdx, data.steps.length - 1));
    const wb = data._liveWb || buildStateAtStep(data, data.curStep);
    data._renderedWb = wb;
    const valsBySheet = recalcWorkbook(wb);
    const sh = wb.sheets[wb.activeSheet] || wb.sheets[0];
    const shVals = valsBySheet.get(sh.name) || new Map();

    // 시트 크기 결정 (최소 행/열 + 실제 데이터 최대 행/열 + 여유 1칸)
    let maxR = sh.minRows - 1, maxC = sh.minCols - 1;
    for (const addr of Object.keys(sh.cells || {})) {
      const ref = parseRef(addr);
      if (ref) { maxR = Math.max(maxR, ref.row); maxC = Math.max(maxC, ref.col); }
    }
    const selRange = parseRange(wb.select || 'A1') || { r1: 0, c1: 0, r2: 0, c2: 0, raw: 'A1' };
    maxR = Math.max(maxR, selRange.r2) + 1;
    maxC = Math.max(maxC, selRange.c2) + 1;
    maxR = Math.min(maxR, 18);
    maxC = Math.min(maxC, 12);

    const activeAddr = `${idxToCol(selRange.c1)}${selRange.r1 + 1}`;
    const activeCell = sh.cells[activeAddr] || {};
    const activeRawFormula = activeCell.f != null ? activeCell.f : (activeCell.v != null ? String(activeCell.v) : '');
    const activeRefs = extractRefs(activeRawFormula).filter(r => !r.range.sheet || r.range.sheet === sh.name);
    const activeRibbonTab = RIBBON_GROUPS[wb.ribbon?.tab] ? wb.ribbon.tab : '홈';
    const activeClickBtn = String(wb.ribbon?.click || '');

    // 이전 내용 갱신
    card.replaceChildren();
    card.className = 'sk-card sk-excelboard xl-win';
    card.dataset.skCmd = 'excelboard';

    // 1) MS Excel 2021 초록 타이틀 바
    const titleBar = h('div', 'xl-titlebar');
    const qat = h('div', 'xl-qat');
    qat.append(
      h('span', 'xl-autosave', '자동 저장 <span class="xl-toggle"></span> 끔'),
      h('span', 'xl-qat-ic', '💾'),
      h('span', 'xl-qat-ic', '↶'),
      h('span', 'xl-qat-ic', '↷')
    );
    const bookName = data.workbook || `${data.title || '컴활실기_통합문서'}.xlsx - Excel`;
    const titleMid = h('div', 'xl-tb-name', esc(bookName));
    const winBtns = h('div', 'xl-win-btns', '<span>─</span><span>▢</span><span>×</span>');
    titleBar.append(qat, titleMid, winBtns);
    card.append(titleBar);

    // 2) 리본 탭 바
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

    // 3) 리본 도구 모음
    const ribbon = h('div', 'xl-ribbon');
    const groups = RIBBON_GROUPS[activeRibbonTab] || RIBBON_GROUPS['홈'];
    for (const g of groups) {
      const grp = h('div', 'xl-rgrp');
      const row = h('div', 'xl-rgrp-items');
      for (const it of g.items) {
        const hit = activeClickBtn && (it.id === activeClickBtn || it.label === activeClickBtn || activeClickBtn.includes(it.id) || it.id.includes(activeClickBtn));
        if (it.kind === 'combo') {
          const cb = h('span', `xl-rcombo${hit ? ' is-click' : ''}`, `${esc(it.label || it.id)} <i>▾</i>`);
          cb.style.minWidth = `${it.w || 54}px`;
          row.append(cb);
        } else {
          const btn = h('span', `xl-rbtn${it.big ? ' is-big' : ''}${hit ? ' is-click' : ''}`);
          btn.dataset.skSpot = it.label || it.id;
          btn.innerHTML = `<span class="xl-rico">${it.ico || '▪'}</span><span class="xl-rlbl">${esc(it.label || it.id)}</span>`;
          row.append(btn);
        }
      }
      grp.append(row, h('div', 'xl-rgrp-name', esc(g.name)));
      ribbon.append(grp);
    }
    card.append(ribbon);

    // 4) 이름 상자 + fx 수식 입력줄 (실제 편집 가능!)
    const fxBar = h('div', 'xl-fxbar');
    const nameBox = h('div', 'xl-namebox', esc(wb.select || activeAddr));
    nameBox.dataset.skSpot = '이름 상자';
    const fxIcons = h('div', 'xl-fx-icons', '<span title="취소">✕</span><span title="입력">✓</span><span class="xl-fx-sym" title="함수 삽입">fx</span>');
    const fxWrap = h('div', 'xl-fx-wrap');
    fxWrap.dataset.skSpot = '수식 입력줄';
    const fxInput = document.createElement('input');
    fxInput.type = 'text';
    fxInput.className = 'xl-fx-input';
    fxInput.value = activeRawFormula;
    fxInput.setAttribute('aria-label', `${activeAddr} 수식 입력줄`);
    fxInput.placeholder = '셀을 클릭해 수식(=SUM, =VLOOKUP 등)을 직접 입력하고 Enter를 눌러 보세요';
    const fxOverlay = h('div', 'xl-fx-overlay', colorizedFormulaHtml(activeRawFormula));
    fxWrap.append(fxOverlay, fxInput);
    fxBar.append(nameBox, fxIcons, fxWrap);
    card.append(fxBar);

    // 5) 메인 작업 영역 (시트 그리드 + 선택적 피벗 작업창 + 선택적 모달 대화상자)
    const work = h('div', 'xl-work');
    const gridScroll = h('div', 'xl-grid-scroll');
    const gridWrap = h('div', 'xl-grid-wrap');
    const tbl = h('table', 'xl-grid');

    // 열 머리글 (A, B, C...)
    const thead = document.createElement('thead');
    const trH = document.createElement('tr');
    trH.append(h('th', 'xl-corner', '<span class="xl-tri"></span>'));
    for (let c = 0; c <= maxC; c++) {
      const colL = idxToCol(c);
      const inSel = c >= selRange.c1 && c <= selRange.c2;
      const th = h('th', `xl-col-h${inSel ? ' is-sel' : ''}`, colL);
      if (sh.colWidths?.[colL]) th.style.minWidth = `${sh.colWidths[colL]}px`;
      trH.append(th);
    }
    thead.append(trH);
    tbl.append(thead);

    // 데이터 행 (1, 2, 3...)
    const tbody = document.createElement('tbody');
    const fillRange = wb.lastFill?.from && wb.lastFill?.to ? parseRange(`${wb.lastFill.from}:${wb.lastFill.to}`) : null;
    for (let r = 0; r <= maxR; r++) {
      const tr = document.createElement('tr');
      const rowInSel = r >= selRange.r1 && r <= selRange.r2;
      tr.append(h('th', `xl-row-h${rowInSel ? ' is-sel' : ''}`, String(r + 1)));
      for (let c = 0; c <= maxC; c++) {
        const addr = `${idxToCol(c)}${r + 1}`;
        const cell = sh.cells[addr] || {};
        const val = shVals.get(addr);
        const disp = val !== undefined ? formatNum(val, cell.fmt) : '';
        const isNum = typeof val === 'number';
        const isError = isErr(val);
        const isSel = r >= selRange.r1 && r <= selRange.r2 && c >= selRange.c1 && c <= selRange.c2;
        const isActive = r === selRange.r1 && c === selRange.c1;
        const isFillNew = animateFill && fillRange && r >= fillRange.r1 && r <= fillRange.r2 && c >= fillRange.c1 && c <= fillRange.c2 && !(r === fillRange.r1 && c === fillRange.c1);

        const td = h('td', 'xl-cell');
        td.dataset.addr = addr;
        td.dataset.skSpot = addr;
        if (cell.header) td.classList.add('is-hdr');
        if (isNum) td.classList.add('is-num');
        if (isError) td.classList.add('is-err');
        if (isSel) td.classList.add('is-in-sel');
        if (isActive) td.classList.add('is-active');
        if (isFillNew) {
          td.classList.add('is-fill-anim');
          td.style.animationDelay = `${((r - fillRange.r1) + (c - fillRange.c1)) * 110}ms`;
        }
        if (cell.bg) td.style.background = cell.bg;
        if (cell.color) td.style.color = cell.color;
        if (cell.bold) td.style.fontWeight = '700';
        if (cell.align) td.style.textAlign = cell.align;

        // 선택 범위 외곽 초록 테두리 + 채우기 핸들 ■
        if (isSel) {
          if (r === selRange.r1) td.classList.add('sel-t');
          if (r === selRange.r2) td.classList.add('sel-b');
          if (c === selRange.c1) td.classList.add('sel-l');
          if (c === selRange.c2) td.classList.add('sel-r');
        }
        // 수식 참조 범위 컬러 테두리 (파랑·빨강·보라·초록)
        for (const rf of activeRefs) {
          const rg = rf.range;
          if (r >= rg.r1 && r <= rg.r2 && c >= rg.c1 && c <= rg.c2) {
            td.style.setProperty('--ref-c', rf.color);
            td.classList.add('is-ref');
            if (r === rg.r1) td.classList.add('ref-t');
            if (r === rg.r2) td.classList.add('ref-b');
            if (c === rg.c1) td.classList.add('ref-l');
            if (c === rg.c2) td.classList.add('ref-r');
            break;
          }
        }

        td.textContent = disp;
        if (r === selRange.r2 && c === selRange.c2) {
          td.append(h('span', `xl-handle${animateFill ? ' is-dragging' : ''}`));
        }
        tr.append(td);
      }
      tbody.append(tr);
    }
    tbl.append(tbody);
    gridWrap.append(tbl);
    gridScroll.append(gridWrap);
    work.append(gridScroll);

    if (wb.pivot) {
      const pvEl = renderPivotPane(wb.pivot);
      if (pvEl) work.append(pvEl);
    }
    if (wb.dialog) {
      const dlgEl = renderDialog(wb.dialog);
      if (dlgEl) work.append(dlgEl);
    }
    card.append(work);

    // 6) 시트 탭 바
    const sheetBar = h('div', 'xl-sheetbar');
    sheetBar.append(h('span', 'xl-sh-arrows', '◀  ▶'));
    wb.sheets.forEach((s, idx) => {
      const tab = h('button', `xl-shtab${idx === wb.activeSheet ? ' on' : ''}`, esc(s.name));
      tab.type = 'button';
      tab.dataset.xlSheet = String(idx);
      tab.dataset.skSpot = s.name;
      sheetBar.append(tab);
    });
    sheetBar.append(h('span', 'xl-sh-plus', '+'));
    if (data.practice) {
      const pWrap = h('div', 'xl-prac-bar');
      const chkBtn = h('button', 'xl-prac-btn', '✓ 채점');
      chkBtn.type = 'button';
      chkBtn.dataset.xlAct = 'check';
      const rstBtn = h('button', 'xl-prac-btn is-sub', '↺ 초기화');
      rstBtn.type = 'button';
      rstBtn.dataset.xlAct = 'reset';
      pWrap.append(chkBtn, rstBtn);
      sheetBar.append(pWrap);
    }
    card.append(sheetBar);

    // 7) 하단 Excel 상태 표시줄 (준비 / 단계 설명 / ◀ 단계 ▶ / 자동 합계·평균·개수 / 100%)
    const statusBar = h('div', 'xl-statusbar');
    const isArrayF = activeRawFormula.startsWith('{=');
    const modeLbl = isArrayF ? '배열 수식 (Ctrl+Shift+Enter)' : (wb.lastFill ? '자동 채우기 완료' : '준비');
    const leftSt = h('div', 'xl-st-left');
    leftSt.append(h('span', 'xl-st-mode', modeLbl));
    if (wb.note) leftSt.append(h('span', 'xl-st-note', esc(wb.note)));
    statusBar.append(leftSt);

    const rightSt = h('div', 'xl-st-right');
    // 선택 범위 실시간 평균/개수/합계 계산
    const selNums = [];
    let selCnt = 0;
    for (let r = selRange.r1; r <= selRange.r2; r++) {
      for (let c = selRange.c1; c <= selRange.c2; c++) {
        const v = shVals.get(`${idxToCol(c)}${r + 1}`);
        if (v !== undefined && v !== '') {
          selCnt++;
          if (typeof v === 'number' && Number.isFinite(v)) selNums.push(v);
        }
      }
    }
    if (selNums.length >= 2) {
      const sum = selNums.reduce((a, b) => a + b, 0);
      const avg = sum / selNums.length;
      rightSt.append(h('span', 'xl-st-agg', `평균: ${formatNum(avg, '#,##0.#')}  개수: ${selCnt}  합계: ${formatNum(sum, '#,##0.#')}`));
    }
    if (data.steps.length > 1) {
      const nav = h('div', 'xl-step-nav');
      const bPrev = h('button', 'xl-step-btn', '◀'); bPrev.type = 'button'; bPrev.dataset.xlStep = '-1'; bPrev.disabled = data.curStep <= 0;
      const bNext = h('button', 'xl-step-btn', '▶'); bNext.type = 'button'; bNext.dataset.xlStep = '1'; bNext.disabled = data.curStep >= data.steps.length - 1;
      nav.append(bPrev, h('span', 'xl-step-cnt', `${data.curStep + 1} / ${data.steps.length}`), bNext);
      rightSt.append(nav);
    }
    rightSt.append(h('span', 'xl-st-zoom', '─●─ 100%'));
    statusBar.append(rightSt);
    card.append(statusBar);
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

  function bindExcel(card) {
    if (card._xlBound) return;
    card._xlBound = true;
    card.addEventListener('click', e => {
      const data = loadState(card);
      if (!data) return;

      // 단계 이동 ◀ / ▶
      const stepBtn = e.target.closest('.xl-step-btn');
      if (stepBtn) {
        const d = Number(stepBtn.dataset.xlStep || 0);
        delete data._liveWb;
        paintExcel(card, data, data.curStep + d, d > 0);
        saveState(card, data);
        return;
      }
      // 리본 탭 전환
      const tabBtn = e.target.closest('.xl-tab[data-xl-tab]');
      if (tabBtn) {
        const wb = data._liveWb || cloneWb(data._renderedWb || buildStateAtStep(data, data.curStep));
        wb.ribbon = { tab: tabBtn.dataset.xlTab, click: '' };
        data._liveWb = wb;
        paintExcel(card, data, data.curStep, false);
        return;
      }
      // 시트 탭 전환
      const shBtn = e.target.closest('.xl-shtab[data-xl-sheet]');
      if (shBtn) {
        const wb = data._liveWb || cloneWb(data._renderedWb || buildStateAtStep(data, data.curStep));
        wb.activeSheet = Number(shBtn.dataset.xlSheet || 0);
        wb.select = 'A1';
        data._liveWb = wb;
        paintExcel(card, data, data.curStep, false);
        return;
      }
      // 모달 대화상자 닫기(× / 취소 / 확인)
      if (e.target.closest('.xl-dlg-x, .xl-dlg-btn')) {
        const wb = data._liveWb || cloneWb(data._renderedWb || buildStateAtStep(data, data.curStep));
        wb.dialog = null;
        data._liveWb = wb;
        paintExcel(card, data, data.curStep, false);
        return;
      }
      // 실습 채점 / 초기화
      const pBtn = e.target.closest('.xl-prac-btn');
      if (pBtn && data.practice) {
        const act = pBtn.dataset.xlAct;
        if (act === 'reset') {
          delete data._liveWb;
          paintExcel(card, data, data.curStep, false);
          return;
        }
        const wb = data._liveWb || data._renderedWb || buildStateAtStep(data, data.curStep);
        const vals = recalcWorkbook(wb);
        const sh = wb.sheets[wb.activeSheet] || wb.sheets[0];
        const targetRef = parseRef(data.practice.cell || wb.select || 'A1');
        if (targetRef) {
          const got = vals.get(sh.name)?.get(targetRef.addr);
          const exp = data.practice.expected;
          const ok = exp !== undefined && (String(got) === String(exp) || (Number.isFinite(Number(got)) && Number.isFinite(Number(exp)) && Math.abs(Number(got) - Number(exp)) < 1e-6));
          wb.note = ok ? `✓ 정답입니다! (${targetRef.addr} = ${formatNum(got)})` : `✕ 현재 값: ${isErr(got) ? got.code : formatNum(got)} (목표: ${exp}) — 수식을 다시 확인해 보세요!`;
          data._liveWb = wb;
          paintExcel(card, data, data.curStep, false);
        }
        return;
      }
      // 셀 클릭 -> 선택 및 fx 수식줄 표시
      const cellEl = e.target.closest('.xl-cell[data-addr]');
      if (cellEl) {
        const wb = data._liveWb || cloneWb(data._renderedWb || buildStateAtStep(data, data.curStep));
        wb.select = cellEl.dataset.addr;
        wb.lastFill = null;
        data._liveWb = wb;
        paintExcel(card, data, data.curStep, false);
      }
    });

    // fx 수식 입력줄 실시간 편집 & Enter 재계산
    card.addEventListener('keydown', e => {
      if (!e.target.classList?.contains('xl-fx-input')) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        const data = loadState(card);
        if (!data) return;
        const wb = data._liveWb || cloneWb(data._renderedWb || buildStateAtStep(data, data.curStep));
        const sh = wb.sheets[wb.activeSheet] || wb.sheets[0];
        const sel = parseRange(wb.select || 'A1') || { r1: 0, c1: 0 };
        const addr = `${idxToCol(sel.c1)}${sel.r1 + 1}`;
        const raw = e.target.value;
        const isF = raw.trim().startsWith('=') || raw.trim().startsWith('{=');
        sh.cells[addr] = { ...(sh.cells[addr] || {}), ...(isF ? { f: raw.trim(), v: undefined } : { v: raw, f: undefined }) };
        wb.note = `${addr} 수식 계산 완료`;
        data._liveWb = wb;
        paintExcel(card, data, data.curStep, false);
      }
    });
    card.addEventListener('input', e => {
      if (!e.target.classList?.contains('xl-fx-input')) return;
      const ov = card.querySelector('.xl-fx-overlay');
      if (ov) ov.innerHTML = colorizedFormulaHtml(e.target.value);
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 7. 공개 API (StageKit에서 호출)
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

  function update(card, c, instant = false) {
    const data = loadState(card);
    if (!data) return false;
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
    paintExcel(card, data, data.steps.length - 1, !instant && !!c.fill);
    saveState(card, data);
    return true;
  }

  function hydrate(card) {
    if (card?.dataset?.skCmd === 'excelboard') bindExcel(card);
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

  const api = { evalFormula, recalcWorkbook, parseRef, parseRange, shiftFormula, extractRefs, formatNum, render, update, hydrate, findSpot };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ExcelKit = api;
})(typeof self !== 'undefined' ? self : globalThis);
