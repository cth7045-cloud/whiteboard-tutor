// 사이트 도서관 · 참고 책장 로더 및 검색기 (의존성 없음).
// 1) 사이트 기본 도서관 폴더(library/*.json)의 책을 불러 학생이 도서관에서 펼쳐 보고 AI 선생님도 수업에 자동 참고한다.
// 2) 선택적으로 data/shelf/*.json, 환경 변수(TUTOR_SHELF_B64*), 원격 주소(TUTOR_SHELF_URL)로 추가 책도 실을 수 있다.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { GRADES } from './course.mjs';
import { gcsConfigured, localObjectFile } from './gcs.mjs';
import { detectSubject } from './subjects.mjs';

// ── 스위치: 수업에 연결할 참고 자료의 과목 ──
// 지금은 수학만 연다 (2026-12-31 사용자: 수학으로 먼저 출시하니 다른 과목 자료는 일단 닫아 두기).
//   모두 다시 열기: null   ·   과학만 더 열기: ['math', 'phys_chem', 'physics', 'bio_earth']   (과목 이름은 자료 파일의 "subject")
// 자료 파일은 그대로 다 읽어 두고, 수업(강의·과외·교재·공부 상담)에 꽂을 때만 거른다. 개념북·스킬북·로드맵, 원격으로 받은 책, 직접 고른 단원까지 모두 여기를 지난다.
// 여러 과목이 섞인 로드맵은 파일에 "serves": ["math"]라고 적힌 것만 함께 열린다(수학 공부 순서나 방법이 들어 있는 것).
export const OPEN_SUBJECTS = ['math'];
const isOpen = (open, subject) => !open || open.includes(String(subject || '').trim().toLowerCase());
// 닫힌 과목을 뚜렷이 묻는 질문인가. 'lang_general'은 과목을 못 알아본 질문에도 붙는 이름이라 여기서는 치지 않는다
const asksClosed = (open, subject) => Boolean(subject) && subject !== 'all' && subject !== 'lang_general' && !isOpen(open, subject);

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(__dirname, 'library');
const NOTES_DIR = join(__dirname, 'library', 'notes');
const SKILLS_DIR = join(__dirname, 'library', 'skills');
const ROADMAPS_DIR = join(__dirname, 'library', 'roadmaps');
const PRIVATE_DIR = join(__dirname, 'data', 'shelf');

// 학생이 대학 미분학 용어·기법을 콕 집어 물었는지 판별 (고등 교육과정에서도 '로피탈로 풀어 줘'처럼 직접 물으면 course.mjs 규칙대로 답한다)
const EXPLICIT_UNIV = /로피탈|l['’`]?hopital|테일러|매클로린|taylor|maclaurin|역삼각|arcsin|arccos|arctan|arccot|arcsec|arccsc|sin\s*\^\s*-1|cos\s*\^\s*-1|tan\s*\^\s*-1|쌍곡선\s*함수|역쌍곡선|arsinh|arcosh|artanh|arcoth|sinh|cosh|tanh|sech|csch|coth|오즈번|오스본|라이프니츠|leibniz|코시\s*평균값|뉴턴법|뉴턴-?랩슨|선형근사|국소적\s*선형|극좌표|극곡선|심장형|리마송|렘니스케이트|로그\s*미분|라그랑주\s*나머지|엡실론\s*-?\s*델타|ε\s*-?\s*δ|이항급수|수렴반경|편입\s*수학/i;
// 다변수·미분방정식·적분 전용 질문에 일변수 미분 기초 카드(2.1)가 잘못 걸리지 않도록 가드
const OTHER_CALC = /편미분|전미분|미분\s*방정식|상미분|편미분방정식|야코비안|라플라스\s*변환|푸리에|중적분|선적분|면적분|부정적분|치환적분|부분적분|이상적분/;
const PREFIX_BLOCK_21 = /(?:편|전|음|역|로그|고계|매개변수)\s*미분/;

const rankOf = g => GRADES.indexOf(String(g || '').trim());

export function packShelf(data) {
  return gzipSync(Buffer.from(JSON.stringify(data), 'utf8'), { level: 9 }).toString('base64');
}

export function unpackShelf(b64) {
  const s = String(b64 || '').trim();
  if (!s) return [];
  const raw = JSON.parse(gunzipSync(Buffer.from(s, 'base64')).toString('utf8'));
  return normalizeBooks(raw);
}

function normalizeBooks(raw) {
  if (raw && !Array.isArray(raw) && typeof raw === 'object' && raw.hidden) return [];
  const arr = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? (Array.isArray(raw.books) ? raw.books : [raw]) : [];
  return arr.filter(b => b && typeof b === 'object' && !b.hidden && Array.isArray(b.cards) && b.cards.length);
}

// 검색용 정규화: LaTeX 분수·명령 기호를 평문 수식으로 정리해 매칭 정확도를 높인다
function norm(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/\\d?frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, '$1/$2')
    .replace(/\\(?:left|right|text|mathrm|operatorname|displaystyle|quad|qquad|,|;|!)/g, ' ')
    .replace(/\\([a-z]+)/g, '$1')
    .replace(/[−–—]/g, '-')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/㎠/g, 'cm^2')
    .replace(/㎡/g, 'm^2')
    .replace(/㎢/g, 'km^2')
    .replace(/㎤/g, 'cm^3')
    .replace(/㎥/g, 'm^3')
    .replace(/고윳값/g, '고유값')
    .replace(/특잇값/g, '특이값')
    .replace(/최댓값/g, '최대값')
    .replace(/최솟값/g, '최소값')
    .replace(/[·⋅×]/g, '*')
    .replace(/[$`{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const compact = s => s.replace(/\s+/g, '');
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const textOf = (v, sep = ' | ') => (Array.isArray(v) ? v.map(x => String(x || '').trim()).filter(Boolean).join(sep) : String(v || '').trim());

function hasTerm(qNorm, qCompact, term) {
  const t = norm(term);
  if (!t) return false;
  if (/^[a-z]{2,8}$/.test(t)) return new RegExp(`(?<![a-z])${escRe(t)}(?![a-z])`).test(qNorm);
  if (qNorm.includes(t)) return true;
  const tc = compact(t);
  return tc.length >= 2 && /[가-힣\d^/()]/.test(tc) && qCompact.includes(tc);
}

export function createShelf(initialBooks = [], { open = null } = {}) {
  const byId = new Map(), closed = new Set();   // closed: 과목이 닫혀 있어 수업에는 연결하지 않는 책 (도서관 목록과 PDF에는 그대로 남는다)
  const addBooks = raw => {
    for (const b of normalizeBooks(raw)) {
      const id = String(b.id || b.title || `book-${byId.size + 1}`);
      byId.set(id, { ...b, id });
      // 과목이 안 적힌 책은 제목으로 가린다. 그래도 모르면 닫아 둔다
      if (isOpen(open, b.subject || detectSubject([b.title, b.subtitle, b.category, id].filter(Boolean).join(' ')).id)) closed.delete(id); else closed.add(id);
    }
  };
  addBooks(initialBooks);

  function stats() {
    let cards = 0, openCards = 0;
    for (const b of byId.values()) { cards += b.cards.length; if (!closed.has(b.id)) openCards += b.cards.length; }
    return { books: byId.size, cards, openBooks: byId.size - closed.size, openCards };
  }

  // 도서관 목록(가벼운 목차·검색용 요약, order 순 정렬)
  function catalog() {
    return [...byId.values()].sort((a, b) => (a.order ?? 999) - (b.order ?? 999)).map(b => ({
      id: b.id,
      order: b.order ?? 999,
      title: b.title || b.id,
      subtitle: b.subtitle || '',
      category: b.category || '기타',
      levelLabel: b.levelLabel || (b.level === 'univ' ? '대학 · 편입' : '초 · 중 · 고'),
      subject: b.subject || '',
      color: b.color || '#1f2b4d',
      badge: b.badge || '',
      cover: b.cover || '',
      description: b.description || '',
      hasPdf: Boolean(b.pdfFile || b.pdfUrl || b.pdfObject),
      hasAudio: Boolean(b.hasAudio),
      pdfPages: Number(b.pdfPages) || 0,
      pdfOffset: Number(b.pdfOffset) || 0,
      version: Number(b.version) || 1,
      pdfUrl: b.pdfUrl || '',
      chapters: Array.isArray(b.chapters) ? b.chapters : [],
      cardCount: b.cards.length,
      sections: b.cards.map(c => ({
        id: c.id,
        chapter: c.chapter || '',
        title: c.title,
        pages: c.pages || '',
        minGrade: c.minGrade || '',
        keys: [...(c.strong || []), ...(c.keys || [])].slice(0, 12),
      })),
    }));
  }

  // 도서관에서 책 한 권 펼치기
  function bookOf(id) {
    const b = byId.get(String(id || ''));
    if (!b) return null;
    return {
      id: b.id,
      order: b.order ?? 999,
      title: b.title || b.id,
      subtitle: b.subtitle || '',
      category: b.category || '기타',
      levelLabel: b.levelLabel || '',
      subject: b.subject || '',
      color: b.color || '#1f2b4d',
      badge: b.badge || '',
      cover: b.cover || '',
      description: b.description || '',
      hasPdf: Boolean(b.pdfFile || b.pdfUrl || b.pdfObject),
      hasAudio: Boolean(b.hasAudio),
      pdfPages: Number(b.pdfPages) || 0,
      pdfOffset: Number(b.pdfOffset) || 0,
      version: Number(b.version) || 1,
      pdfUrl: b.pdfUrl || '',
      chapters: Array.isArray(b.chapters) ? b.chapters : [],
      cards: b.cards.map(c => ({
        id: c.id,
        chapter: c.chapter || '',
        pages: c.pages || '',
        title: c.title,
        minGrade: c.minGrade || '',
        core: textOf(c.core, ' '),
        flow: textOf(c.flow, ' → '),
        formulas: textOf(c.formulas, ' | '),
        traps: Array.isArray(c.traps) ? c.traps : [],
        keys: [...(c.strong || []), ...(c.keys || [])].slice(0, 16),
      })),
    };
  }

  function find(query, { grade = '', scope = 'course', max = 2, pin = null } = {}) {
    if (!byId.size) return [];
    const hits = [];

    // 도서관에서 학생이 직접 골라 시작한 단원이면 최우선으로 꽂는다
    let pinnedKey = '';
    if (pin && typeof pin === 'object' && pin.bookId && pin.cardId) {
      const pb = byId.get(String(pin.bookId));
      const pc = pb?.cards?.find(c => String(c.id) === String(pin.cardId));
      if (pb && pc && !closed.has(pb.id)) {
        pinnedKey = `${pb.id}:${pc.id}`;
        hits.push({ book: pb, card: pc, score: 999, strongHits: 99, useHigh: false });
      }
    }

    const qNorm = norm(plainQuery(query));
    if (qNorm.length >= 2) {
      const qCompact = compact(qNorm);
      // 닫힌 과목의 질문에는 그 과목 카드가 빠진 자리에 엉뚱한 카드가 올라오기 쉽다('비문학' → '비의 뜻'). 그때는 카드의 핵심어나 제목이 통째로 들어 있어야 꽂는다
      const about = detectSubject(plainQuery(query)), strict = about.score > 0 && !isOpen(open, about.id);
      const gRank = rankOf(grade);
      const wide = scope === 'wide';
      const explicitUniv = EXPLICIT_UNIV.test(qNorm);
      const isOtherCalc = OTHER_CALC.test(qNorm) && !explicitUniv;
      const isPrefix21 = PREFIX_BLOCK_21.test(qNorm);
      const queryLevel = /초등|초\s*[1-6]/.test(qNorm) ? 'elem'
        : /중학|중\s*[1-3]/.test(qNorm) ? 'mid'
        : /고등|고\s*[1-3]|수능|모의고사/.test(qNorm) ? 'high'
        : '';

      for (const book of byId.values()) {
        if (closed.has(book.id)) continue;
        if (book.catalogOnly) continue;   // 목차·열람 전용 책은 도서관에서 직접 골랐을 때(pin)만 수업에 연결해 오매칭을 막는다
        for (const card of book.cards) {
          if (`${book.id}:${card.id}` === pinnedKey) continue;
          const defGrade = book.level === 'univ' ? '대1' : '초1';
          const cRank = Math.max(0, rankOf(card.minGrade || defGrade));
          const isUnivCard = cRank >= 12 && (!book.level || book.level === 'univ' || book.subject === 'math' || book.subject === 'phys_chem' || book.subject === 'bio_earth');

          // 학년 · 교육과정 범위 안전 가드 (course.mjs 규칙을 절대 깨지 않음)
          if (isUnivCard) {
            if (gRank >= 0 && gRank < 12) {
              if (gRank < 9 && !explicitUniv) continue;
              if (!wide && !explicitUniv) continue;
            } else if (gRank < 0 && !wide && !explicitUniv) {
              continue;
            }
          } else if (gRank >= 0 && gRank < cRank && !wide) {
            const directStrong = (card.strong || []).some(k => hasTerm(qNorm, qCompact, k));
            if (!directStrong) continue;
            const sameBand = (gRank < 6 && cRank < 6) || (gRank >= 6 && gRank < 9 && cRank >= 6 && cRank < 9) || (gRank >= 9 && gRank < 12 && cRank >= 9 && cRank < 12);
            const isDualMath = Boolean(card.highCore || card.highTitle || !book.level) && (card.id === '2.1' || card.id === '1.1');
            if (gRank < 9 && !sameBand && !isDualMath) continue;
            if (gRank === 9 && (!book.subject || book.subject === 'math') && card.id === '2.1' && !/미분계수|도함수|미분이\s*뭐|미분이란|미분\s*기초|미분\s*개념|미분가능/.test(qNorm)) continue;
          }

          if (isOtherCalc && card.id === '2.1') continue;

          let score = 0;
          let strongHits = 0;
          for (const k of card.strong || []) {
            if (card.id === '2.1' && isPrefix21 && /^미분/.test(k)) continue;
            if (hasTerm(qNorm, qCompact, k)) { score += 6; strongHits++; }
          }
          for (const pair of card.combos || []) {
            if (Array.isArray(pair) && pair.length >= 2 && pair.every(k => hasTerm(qNorm, qCompact, k))) {
              score += 7;
              strongHits++;
            }
          }
          for (const k of card.keys || []) {
            if (hasTerm(qNorm, qCompact, k)) score += 2;
          }
          if (card.title && hasTerm(qNorm, qCompact, card.title)) score += 6;
          else if (card.title) {
            // 제목의 핵심 키워드 조각(2글자 이상)이 질문에 들어 있으면 가산점 부여 (46권 확장 도서관 매칭 정확도 향상)
            const STOP_W = new Set(['함수', '대한', '성질', '계산', '정리', '개념', '기초', '응용', '활용', '방법', '여러', '가지', '그리고', '의미', '종합', '문제', '유형']);
            const parts = norm(card.title)
              .split(/[\s,*·/(),]+/)
              .map(w => w.replace(/(에서|으로|대한|와|과|의|에|을|를|은|는|로|및)$/, ''))
              .filter(w => w.length >= 2 && !STOP_W.has(w));
            let titleHits = 0;
            for (const w of parts) {
              if (hasTerm(qNorm, qCompact, w)) titleHits++;
            }
            if (titleHits >= 2) score += 5;
            else if (titleHits === 1 && parts.length <= 3) score += 4;
          }

          // 학년과 책 수준이 일치하면 우선순위 가산점(초등→elem, 중등→mid, 고등→high, 대학→univ, 동학년 정확 일치 +2)
          if (score >= 2) {
            if (score >= 4) {
              if (gRank >= 0 && gRank < 6 && book.level === 'elem') score += 4;
              else if (gRank >= 6 && gRank < 9 && book.level === 'mid') score += 4;
              else if (gRank >= 9 && gRank < 12 && book.level === 'high' && !explicitUniv) score += 3;
              else if (gRank >= 12 && book.level === 'univ') score += 3;
              else if (gRank < 0 && queryLevel && book.level === queryLevel) score += 3;
              if (gRank >= 0 && cRank === gRank) score += 2;
            }
            // 질문에 시험명·교재명 핵심어(동의어·급수 포함)가 직접 들어 있으면 해당 책에 강한 가산점
            const bNorm = norm(book.title || '');
            const bComp = compact(bNorm);
            const CERT_GROUPS = [
              ['공인중개사'], ['공무원'], ['전기기사'], ['산업안전기사'],
              ['전산회계'], ['전산세무'], ['재경관리사'], ['투자자산운용사'], ['매경test', 'tesat'],
              ['한능검', '한국사능력검정', '한국사능력검정시험'],
              ['토익', 'toeic'], ['토플', 'toefl'], ['오픽', 'opic'], ['아이엘츠', 'ielts'],
              ['jlpt', '일본어능력시험'], ['hsk'], ['컴활', '컴퓨터활용능력'],
              ['정보처리기사', '정처기'], ['sqld'], ['adsp'], ['빅데이터분석기사'],
              ['운전면허'], ['파이썬', 'python'], ['자료구조'], ['운영체제'], ['네트워크'], ['정보보안'],
              ['미시경제', '미시경제학'], ['거시경제', '거시경제학'],
              ['부동산 세법'], ['민법총칙'], ['물권법'], ['계약법'], ['민사특별법'], ['부동산등기법'], ['지적법'], ['행정법'], ['헌법'], ['행정학'],
            ];
            let certHit = false;
            for (const grp of CERT_GROUPS) {
              if (grp.some(t => hasTerm(qNorm, qCompact, t)) && grp.some(t => hasTerm(bNorm, bComp, t))) {
                score += 12;
                certHit = true;
              }
            }
            // 급수·레벨 정확 일치 보너스 (1급/2급/N1~N5/3급~6급)
            const qLvl = qNorm.match(/(?:[1-6]급|n[1-5])/i)?.[0];
            if (certHit && qLvl && hasTerm(bNorm, bComp, qLvl)) score += 6;
            if (!certHit && (book.level === 'elem' || book.level === 'mid' || book.level === 'high') && /공인중개사|공무원|전기기사|산업안전기사|전산회계|전산세무|재경관리사|한능검|한국사능력검정|토익|toeic|jlpt|hsk|컴활|정보처리기사|정처기|sqld|adsp|빅데이터분석기사/i.test(qNorm)) {
              score -= 10;
            }
          }

          const ownLevelBook = (gRank >= 0 && gRank < 6 && book.level === 'elem') || (gRank >= 6 && gRank < 9 && book.level === 'mid');
          if (gRank >= 0 && gRank < 9 && !wide && !strongHits && !ownLevelBook) continue;
          if (score < 4) continue;
          if (strict && !strongHits && !hasTerm(qNorm, qCompact, card.title || '')) continue;

          const useHigh = !isUnivCard && !explicitUniv && (gRank < 12) && !wide;
          hits.push({ book, card, score, strongHits, useHigh });
        }
      }
    }

    hits.sort((a, b) => b.score - a.score || b.strongHits - a.strongHits);
    if (!hits.length) return [];
    const top = [hits[0]];
    if (max > 1 && hits[1]) {
      const secondOk = pinnedKey ? hits[1].score >= 6 : hits[1].score >= Math.max(4, hits[0].score * 0.5);
      if (secondOk) top.push(hits[1]);
    }
    return top;
  }

  function formatCard(hit) {
    const { book, card, useHigh, score } = hit;
    const title = (useHigh && card.highTitle) || card.title || '';
    const core = textOf((useHigh && card.highCore) || card.core, ' ');
    const flow = textOf((useHigh && card.highFlow) || card.flow, ' → ');
    const traps = (useHigh && card.highTraps) || card.traps || [];
    const formulas = textOf((useHigh && card.highFormulas) || card.formulas, ' | ');
    const ch = (book?.chapters || []).find(x => x.id === card.chapter)?.title || '';
    const lines = [score >= 999 && book ? `[${book.title}${book.subtitle ? ` (${book.subtitle})` : ''} · ${ch ? `${ch} · ` : ''}${card.id} ${title}]` : `[${ch ? `${ch} · ` : ''}${title}]`];
    if (core) lines.push(`- 핵심: ${core}`);
    if (flow) lines.push(`- 풀이·사고 흐름: ${flow}`);
    if (formulas) lines.push(`- 핵심 식: ${formulas}`);
    if (traps.length) lines.push(`- 자주 틀리는 함정: ${traps.join(' / ')}`);
    const exs = Array.isArray(card.examples) ? card.examples : [];
    if (exs.length) {
      lines.push(`- 대표 예제: ${exs.slice(0, 2).map(e => typeof e === 'string' ? e : `${e.q || ''}${e.a ? ` → 답: ${e.a}` : ''}${e.point ? ` (${e.point})` : ''}`).join(' // ')}`);
    }
    const probs = Array.isArray(card.problems) ? card.problems : [];
    if (probs.length) {
      lines.push(`- 확인·기출 문제(학생이 확인 문제를 요청하면 여기서 출제): ${probs.slice(0, 3).map((p, i) => typeof p === 'string' ? `${i + 1}) ${p}` : `${i + 1}) ${p.q || ''}${p.a ? ` [정답: ${p.a}]` : ''}${p.trap ? ` (함정: ${p.trap})` : ''}`).join(' // ')}`);
    }
    return lines.join('\n');
  }

  function prompt(query, opts = {}) {
    const hits = find(query, opts);
    if (!hits.length) return '';
    const pinned = Boolean(opts.pin && opts.pin.bookId && opts.pin.cardId && hits[0]?.score >= 999);
    const body = hits.map(formatCard).join('\n\n').slice(0, 6000);
    if (pinned) {
      return `\n\nPINNED LIBRARY TEXTBOOK SECTION (the student opened this exact textbook chapter from the Site Library — treat this section as the PRIMARY SYLLABUS of this lesson, NOT optional background!
- Cover EVERY key concept, formula, decision/transformation strategy, growth/comparison rule, and major pitfall listed below across the lesson (in a 2-part concept lecture: Part 1 builds intuition & visuals; Part 2 MUST explicitly teach this section's core formulas, strategic methods like which factor to move to the denominator or growth hierarchy, and all listed traps — do NOT stop at a surface high-school-only intro).
- Pick a representative worked example (예제) that matches THIS textbook's real level and showcases its core strategy/trap cleanly without circular reasoning.
- Teach in your own warm voice without verbatim copying or citing page numbers, and NEVER add forced everyday-life analogies):\n${body}`;
    }
    return `\n\nSITE LIBRARY REFERENCE (verified curriculum guide from the tutor's built-in library — weave its conceptual progression, decision rules, formulas, and pitfall warnings naturally into your teaching; NEVER copy verbatim or cite page numbers; ALWAYS obey the student's grade/curriculum scope above first, and NEVER add forced everyday-life analogies):\n${body}`;
  }

  function pdfSource(id) {
    const b = byId.get(String(id || ''));
    if (!b) return null;
    if (b.pdfObject) {
      const local = localObjectFile(b.pdfObject);
      if (local) return { file: local, name: `${b.id}.pdf` };
    }
    if (b.pdfFile) {
      const safe = basename(String(b.pdfFile));
      const file = join(PUBLIC_DIR, 'pdfs', safe);
      if (existsSync(file)) return { file, name: safe };
    }
    if (b.pdfObject && gcsConfigured()) return { gcsObject: String(b.pdfObject), name: `${b.id}.pdf` };
    if (b.pdfUrl) return { url: String(b.pdfUrl), name: `${b.id}.pdf` };
    return null;
  }

  return { addBooks, stats, catalog, bookOf, pdfSource, find, prompt };
}

// ── 시험 성격(목표 시험) 자동 감지 + 시험별 실전개념 스킬북(library/skills/*.json) ──
const EXAM_META = {
  school: {
    label: '학교 내신 · 서술형',
    guide: 'TARGET EXAM: 학교 내신·서술형 대비. 감점 방지(정의역·진수/밑 조건·판별식 등호·단위·예외 조건)와 단계별 논리 서술을 빠짐없이 챙기고, 서술형 감점 포인트를 빨간 경고(tone:"trap")로 짚어라.',
  },
  csat: {
    label: '수능 · 모의고사',
    guide: 'TARGET EXAM: 수능·모의고사 실전 대비. 교과서 원리를 이해시키되, 문제 속 조건 신호(비율관계·대칭성·차함수·넓이공식·선지 1:1 소거·도표 분수 틀 등)를 보자마자 실전 도구로 시간을 줄이는 사고 흐름을 반드시 연결하라.',
  },
  // 근거: 대학이 스스로 낸 논술 가이드북·채점 기준(작업기록 2026-12-31). 가르치는 차례가 아니라 '점수가 되는 답안'이 무엇인지만 적는다
  essay: {
    label: '수리논술 · 자연계 논술',
    guide: `TARGET EXAM: 대학 수리논술(자연계 논술전형) 대비. 채점자는 답보다 그 답에 이르는 근거가 이어지는지를 보고 단계마다 점수를 나눠 준다. 답만 있으면 점수가 거의 없고, 끝까지 못 가도 맞게 간 데까지는 점수가 된다. 수학 문제를 풀 때는 칠판에 남은 줄을 옮겨 적으면 그대로 답안이 되게 하라.
- 점수가 되는 답안: 조건과 문자의 범위를 식으로 옮기며 시작한다. 정리를 쓰면 이름과 함께 그 조건이 여기서 맞는지(이 구간에서 연속인지, 미분가능한지, 0으로 나누지 않는지) 밝힌다. 경우를 나누면 빠진 경우가 없다. 부등식과 최대·최소는 왜 그런지와 등호가 되는 때까지 적는다. 앞 소문항의 결과를 쓰면 그렇다고 적고, 물은 것에 답하는 한 줄로 끝낸다.
- 점수가 안 되는 답안: 그림이나 값 몇 개만 보고 내린 결론, 설명 없이 늘어놓은 식, 교과서에 없는 공식(로피탈 등은 검산에만 쓴다).
- 이런 근거는 말로만 하지 말고 식 줄 끝의 짧은 말로 판서에도 남긴다.
- 학생이 쓴 답안을 볼 때는 답이 맞아도 근거가 빠진 줄을 짚고, 거기 들어갈 말을 학생이 먼저 써 보게 한다. 배점을 모르면 점수를 지어내지 않는다.`,
  },
  transfer: {
    label: '편입 · 대학 전공',
    guide: 'TARGET EXAM: 편입·대학 전공 시험 대비. 고속 계산 기법(로피탈·테일러·왈리스·야코비안·대칭/치환 단축 등)과 전공 핵심 정리의 적용 조건을 명확히 짚어 빠르고 정확하게 풀어라.',
  },
  toeic: {
    label: '토익 · 어학시험',
    guide: 'TARGET EXAM: 토익·어학시험 실전 대비. 불필요한 전체 해석을 과감히 끊고, 빈칸 앞뒤 품사 슬롯·접미사·고정 짝표현·오답 소거로 3초 안에 판별하는 시험장 루틴을 먼저 보여 주어라.',
  },
  cert: {
    label: '자격증 · 공무원',
    guide: 'TARGET EXAM: 국가자격증·공무원 객관식 대비. 방대한 조문 통암기 대신 출제 신호어·원칙 vs 예외 분기·오답 함정어 1글자 교정·두문자 암기 코드로 5초 판별 루틴을 훈련시켜라.',
  },
};

// 수리논술: 이름을 또렷이 말하면 먼저 고르고, 그냥 '논술'이면 다른 시험의 말이 없을 때만. 학교의 '서·논술형 평가'와 인문·취업 논술은 아니다
const ESSAY = /수리\s*논술|(?:자연계열?|이과)\s*논술(?!형)/;
const ESSAY_MAYBE = /(?:수학|(?<!시)대|대학교)\s*논술(?!형)|논술\s*(?:전형|고사|기출|모의|답안|시험|문제|수학)/;
const ESSAY_NOT = /인문|사회|상경|경영|경제|언어|국어|영어|역사|독서|토론|글쓰기|취업|입사|로스쿨|초등|서\s*[·ㆍ・,]?\s*논술|논술형/;

export function detectExam(query = '', explicit = '') {
  const ex = String(explicit || '').trim().toLowerCase();
  if (EXAM_META[ex]) return ex;
  const s = String(query || '');
  if (!s) return '';
  if (ESSAY.test(s) && !/편입/.test(s)) return 'essay';
  if (/편입|대학\s*수학|공학\s*수학|선형대수|미적분학|해석학|다변수|푸비니|라그랑주/i.test(s)) return 'transfer';
  if (/토익|TOEIC|파트\s*[1-7]|part\s*[1-7]|텝스|TEPS|토플|TOEFL|아이엘츠|IELTS|오픽|OPIc|JLPT|HSK/i.test(s)) return 'toeic';
  if (/한능검|한국사능력검정|전산회계|전산세무|재경관리사|투자자산운용사|공인중개사|공무원|운전면허|산업안전|전기기사|전기산업기사|정보처리기사|정처기|컴활|SQLD|ADsP|빅데이터분석기사|자격증|행정법|민법\s*제/i.test(s)) return 'cert';
  if (/내신|서술형|중간고사|기말고사|수행평가|학교\s*시험/i.test(s)) return 'school';
  if (/수능|평가원|모의고사|모평|학평|킬러|준킬러|실전\s*개념|비율\s*관계|차함수/i.test(s)) return 'csat';
  if (ESSAY_MAYBE.test(s) && !ESSAY_NOT.test(s)) return 'essay';
  return '';
}
// 자료를 찾을 때만: 수리논술의 '논술'이라는 말이 글쓰기·취업 논술 자료를 불러오지 않게 뺀다
const plainQuery = q => (detectExam(q) === 'essay' ? String(q).replace(/(?:수리|자연계열?|이과)?\s*논술/g, ' ') : q);

export function createSkillBook(initialPacks = [], { open = null } = {}) {
  const skills = [];
  const addPack = raw => {
    if (!raw || typeof raw !== 'object' || raw.hidden) return;
    const packs = Array.isArray(raw) ? raw : Array.isArray(raw.packs) ? raw.packs : [raw];
    for (const p of packs) {
      if (!p || typeof p !== 'object' || p.hidden) continue;
      const list = Array.isArray(p.skills) ? p.skills : Array.isArray(p.cards) ? p.cards : [];
      for (const sk of list) {
        if (!sk || typeof sk !== 'object' || !sk.title) continue;
        skills.push({
          id: String(sk.id || `sk-${skills.length + 1}`),
          exam: String(sk.exam || p.exam || 'all').toLowerCase(),
          subject: String(sk.subject || p.subject || 'all').toLowerCase(),
          title: String(sk.title),
          triggers: [...(sk.triggers || []), ...(sk.strong || [])],
          keys: [...(sk.keys || [])],
          cue: String(sk.cue || ''),
          tool: String(sk.tool || sk.formula || ''),
          steps: String(sk.steps || sk.flow || ''),
          avoid: String(sk.avoid || (Array.isArray(sk.traps) ? sk.traps.join(' / ') : sk.traps || '')),
        });
      }
    }
  };
  for (const p of initialPacks) addPack(p);

  function find(query, { exam = '', subject = '', max = 2 } = {}) {
    if (!skills.length) return [];
    const qNorm = norm(query);
    if (qNorm.length < 2) return [];
    const qCompact = compact(qNorm);
    const hits = [];
    for (const sk of skills) {
      if (!isOpen(open, sk.subject)) continue;
      if (exam && sk.exam !== 'all' && sk.exam !== exam) continue;
      if (subject && sk.subject !== 'all' && sk.subject !== subject && !(exam === 'cert' && sk.exam === 'cert')) continue;
      let score = 0, trigHits = 0;
      for (const t of sk.triggers) {
        if (hasTerm(qNorm, qCompact, t)) { score += 6; trigHits++; }
      }
      for (const k of sk.keys) {
        if (hasTerm(qNorm, qCompact, k)) score += 2;
      }
      if (hasTerm(qNorm, qCompact, sk.title)) score += 6;
      if (score < 4) continue;
      if (exam && sk.exam === exam) score += 3;
      if (subject && sk.subject === subject) score += 2;
      hits.push({ sk, score, trigHits });
    }
    hits.sort((a, b) => b.score - a.score || b.trigHits - a.trigHits);
    return hits.slice(0, max).map(h => h.sk);
  }

  function prompt(query, { exam = '', subject = '', style = 'standard' } = {}) {
    const resolvedExam = detectExam(query, exam);
    const parts = [];
    if (resolvedExam && EXAM_META[resolvedExam]) {
      parts.push(EXAM_META[resolvedExam].guide);
    }
    // 정석 위주 + 내신 서술형·수리논술이면 실전 단축 스킬을 강제로 꽂지 않는다
    const allowSkills = style !== 'standard' || (resolvedExam && resolvedExam !== 'school' && resolvedExam !== 'essay');
    const matched = allowSkills ? find(query, { exam: resolvedExam, subject, max: 2 }) : [];
    if (matched.length) {
      const body = matched.map(sk => {
        const ls = [`[실전 스킬: ${sk.title}]`];
        if (sk.cue) ls.push(`- 발동 신호: ${sk.cue}`);
        if (sk.tool) ls.push(`- 핵심 도구: ${sk.tool}`);
        if (sk.steps) ls.push(`- 시험장 적용: ${sk.steps}`);
        if (sk.avoid) ls.push(`- 쓰면 안 되는 예외: ${sk.avoid}`);
        return ls.join('\n');
      }).join('\n\n').slice(0, 1600);
      parts.push(`EXAM PRACTICAL SKILLBOOK (match these verified exam-room shortcuts whenever the problem's conditions satisfy the trigger cue; respect the student's 정석/실전 style setting and never skip checking the exception):\n${body}`);
    }
    return parts.length ? `\n\n${parts.join('\n\n')}` : '';
  }

  return { addPack, find, prompt, count: () => skills.length, openCount: () => skills.filter(sk => isOpen(open, sk.subject)).length };
}

// ── 학습 로드맵 · 교육과정 · 시험 준비 상담 카드(library/roadmaps/*.json) ──
const COUNSELING_RE = /(어떻게\s*(공부|준비|시작|잡|짜)|공부\s*(방법|법|순서|계획|전략|루틴|팁)|학습\s*(방법|순서|계획|전략|로드맵|상담)|준비\s*(방법|과정|순서|기간|전략)|커리큘럼|로드맵|합격\s*(전략|로드맵|비법|기준|기간)|독학|비전공자|노베이스|단기\s*(합격|완성|준비)|동차|시간\s*배분|회독|(?:어디|뭐|무엇)부터\s*(?:시작|공부|봐|해야|어떤)|(?:어떤|무슨)\s*순서로\s*(?:공부|준비|시작|배워)|먼저\s*공부|과목\s*(선택|추천|조합)|선택\s*과목|(?:뭐|뭘|무엇을?|어떤\s*과목)\s*(?:고를|골라|선택)|몇\s*(?:개월|달|주)\s*(?:걸|안|만|준비|공부)|선행\s*(학습|해야|할까|기준|순서)|고교학점제|2022\s*개정|교육과정\s*(변화|구조|정리|안내|설명)|시험\s*(구조|과목|일정|구성|준비)|과락|공부\s*상담|입시\s*상담|진도\s*(상담|계획|추천))/i;

export function detectCounseling(query = '') {
  const s = String(query || '').trim();
  if (s.length < 3) return false;
  return COUNSELING_RE.test(s);
}

export function createRoadmapBook(initialPacks = [], { open = null } = {}) {
  const cards = [];
  const canUse = rm => isOpen(open, rm.subject) || rm.serves.some(s => isOpen(open, s));
  const addPack = raw => {
    if (!raw || typeof raw !== 'object' || raw.hidden) return;
    const packs = Array.isArray(raw) ? raw : Array.isArray(raw.packs) ? raw.packs : [raw];
    for (const p of packs) {
      if (!p || typeof p !== 'object' || p.hidden) continue;
      const list = Array.isArray(p.roadmaps) ? p.roadmaps : Array.isArray(p.cards) ? p.cards : (p.title && p.overview ? [p] : []);
      for (const rm of list) {
        if (!rm || typeof rm !== 'object' || !rm.title) continue;
        cards.push({
          id: String(rm.id || `rm-${cards.length + 1}`),
          title: String(rm.title),
          category: String(rm.category || p.category || ''),
          level: String(rm.level || p.level || 'all').toLowerCase(),
          exam: String(rm.exam || p.exam || 'all').toLowerCase(),
          subject: String(rm.subject || p.subject || 'all').toLowerCase(),
          serves: Array.isArray(rm.serves) ? rm.serves : [],
          triggers: [...(rm.triggers || []), ...(rm.strong || [])],
          combos: Array.isArray(rm.combos) ? rm.combos : [],
          keys: [...(rm.keys || [])],
          overview: textOf(rm.overview, ' '),
          tracks: Array.isArray(rm.tracks) ? rm.tracks : (rm.tracks ? [rm.tracks] : []),
          sequence: Array.isArray(rm.sequence) ? rm.sequence : (rm.sequence ? [rm.sequence] : []),
          connections: Array.isArray(rm.connections) ? rm.connections : (rm.connections ? [rm.connections] : []),
          strategy: textOf(rm.strategy, ' / '),
          pitfalls: Array.isArray(rm.pitfalls) ? rm.pitfalls : (rm.pitfalls ? [rm.pitfalls] : []),
          startWith: Array.isArray(rm.startWith) ? rm.startWith : (rm.startWith ? [rm.startWith] : []),
        });
      }
    }
  };
  for (const p of initialPacks) addPack(p);

  function find(query, { grade = '', exam = '', subject = '', max = 2 } = {}) {
    if (asksClosed(open, subject)) return [];   // '초3 영어 공부 순서'에 수학 로드맵을 꽂지 않는다
    if (!cards.length || detectExam(query) === 'essay') return [];   // 수리논술 로드맵은 아직 없다. 수능이나 글쓰기 로드맵을 대신 꽂지 않는다
    const qNorm = norm(query);
    if (qNorm.length < 2) return [];
    const qCompact = compact(qNorm);
    const gRank = rankOf(grade);
    const resolvedExam = detectExam(query, exam);
    const gLevel = gRank >= 0 && gRank < 6 ? 'elem'
      : gRank >= 6 && gRank < 9 ? 'mid'
      : gRank >= 9 && gRank < 12 ? 'high'
      : gRank >= 12 ? 'univ' : '';
    const hits = [];
    for (const rm of cards) {
      if (!canUse(rm)) continue;
      let score = 0, trigHits = 0;
      for (const t of rm.triggers) {
        if (hasTerm(qNorm, qCompact, t)) { score += 6; trigHits++; }
      }
      for (const pair of rm.combos) {
        if (Array.isArray(pair) && pair.length >= 2 && pair.every(k => hasTerm(qNorm, qCompact, k))) {
          score += 7;
          trigHits++;
        }
      }
      for (const k of rm.keys) {
        if (hasTerm(qNorm, qCompact, k)) score += 2;
      }
      if (hasTerm(qNorm, qCompact, rm.title)) score += 6;
      else {
        const STOP_W = new Set(['로드맵', '합격', '공부', '준비', '학습', '상담', '전략', '교육과정', '대비', '가이드', '기초', '입문']);
        const parts = norm(rm.title)
          .split(/[\s,*·/(),]+/)
          .map(w => w.replace(/(에서|으로|대한|와|과|의|에|을|를|은|는|로|및)$/, ''))
          .filter(w => w.length >= 2 && !STOP_W.has(w));
        let titleHits = 0;
        for (const w of parts) if (hasTerm(qNorm, qCompact, w)) titleHits++;
        if (titleHits >= 2) score += 5;
        else if (titleHits === 1 && parts.length <= 3) score += 4;
      }
      if (score < 4) continue;
      if (resolvedExam && rm.exam === resolvedExam) score += 3;
      if (subject && subject !== 'all' && rm.subject === subject) score += 2;
      if (gLevel && rm.level === gLevel) score += 3;
      hits.push({ rm, score, trigHits });
    }
    hits.sort((a, b) => b.score - a.score || b.trigHits - a.trigHits);
    if (!hits.length) return [];
    const top = [hits[0]];
    if (max > 1 && hits[1] && hits[1].score >= Math.max(6, hits[0].score * 0.6)) top.push(hits[1]);
    return top.map(h => h.rm);
  }

  function formatRoadmap(rm) {
    const ls = [`[학습 로드맵: ${rm.title}]`];
    if (rm.overview) ls.push(`- 과정·시험 개요: ${rm.overview}`);
    if (rm.tracks.length) {
      const tStr = rm.tracks.map(t => typeof t === 'string' ? t : `${t.name || ''}${t.duration ? ` (${t.duration})` : ''}${t.target ? ` [${t.target}]` : ''}: ${t.plan || ''}`).join(' // ');
      ls.push(`- 수준·기간별 트랙: ${tStr}`);
    }
    if (rm.sequence.length) ls.push(`- 추천 공부 순서: ${rm.sequence.map((s, i) => `${i + 1}) ${typeof s === 'string' ? s : JSON.stringify(s)}`).join(' → ')}`);
    if (rm.connections.length) {
      const cStr = rm.connections.map(c => typeof c === 'string' ? c : `${c.type ? `[${c.type}] ` : ''}${c.target || ''}${c.detail ? `: ${c.detail}` : ''}`).join(' // ');
      ls.push(`- 과목 간 유기적 연계(선수·병행·후속·복구): ${cStr}`);
    }
    if (rm.strategy) ls.push(`- 핵심 전략·시간 배분: ${rm.strategy}`);
    if (rm.pitfalls.length) ls.push(`- 자주 실패하는 공부법 함정: ${rm.pitfalls.join(' / ')}`);
    const start = open && rm.serves.length ? rm.startWith.filter(s => isOpen(open, detectSubject(s).id)) : rm.startWith;   // 섞인 카드에서는 열린 과목의 단원만 권한다
    if (start.length) ls.push(`- 드로터 바로 시작 추천 단원: ${start.join(', ')}`);
    return ls.join('\n');
  }

  function prompt(query, { grade = '', exam = '', subject = '', force = false } = {}) {
    if (!force && !detectCounseling(query)) return '';
    const matched = find(query, { grade, exam, subject, max: 2 });
    const guide = `STUDY & EXAM ROADMAP COUNSELING MODE (the student is asking for a curriculum overview, study plan, exam-prep sequence, or learning advice — act as a warm, sharp 1-on-1 study & exam consultant using the whiteboard visually):
- Do NOT dump a wall of chat text or jump into solving a random chapter problem.
- Emit a clear top roadmap bar (e.g. {"cmd":"roadmap","steps":["① 과정·시험 구조","② 공부 순서","③ 기간별 플랜","④ 실패 함정"],"active":0}) and advance it cleanly.
- Use a crisp whiteboard table ({"cmd":"table",...}) for subject priorities / weekly or monthly time allocation, short chalk steps (write), red pitfall warnings (tone:"trap"), and a final one-line prescription card (tone:"summary").
- End warmly by asking any missing personalization info (current level, target score/grade, remaining time) OR inviting the student to start Step 1 right now on Drawtor.`;
    if (!matched.length) return `\n\n${guide}`;
    const body = matched.map(formatRoadmap).join('\n\n').slice(0, 4500);
    return `\n\n${guide}\n\nVERIFIED ROADMAP CARDS (base your curriculum facts, exam structure, study sequence, time allocation, and pitfall warnings strictly on these verified cards — never invent fake exam rules or outdated curriculum info):\n${body}`;
  }

  return { addPack, find, prompt, count: () => cards.length, openCount: () => cards.filter(canUse).length };
}

const activeShelf = createShelf([], { open: OPEN_SUBJECTS });
const activeSkills = createSkillBook([], { open: OPEN_SUBJECTS });
const activeRoadmaps = createRoadmapBook([], { open: OPEN_SUBJECTS });

function loadDir(dir) {
  if (!dir || !existsSync(dir)) return;
  for (const f of readdirSync(dir).filter(n => n.endsWith('.json')).sort()) {
    try {
      activeShelf.addBooks(JSON.parse(readFileSync(join(dir, f), 'utf8')));
    } catch (e) {
      console.warn(`도서관 책 읽기 실패(${f}):`, e.message);
    }
  }
}

function loadSkillsDir(dir) {
  if (!dir || !existsSync(dir)) return;
  for (const f of readdirSync(dir).filter(n => n.endsWith('.json')).sort()) {
    try {
      activeSkills.addPack(JSON.parse(readFileSync(join(dir, f), 'utf8')));
    } catch (e) {
      console.warn(`실전개념 스킬북 읽기 실패(${f}):`, e.message);
    }
  }
}

function loadRoadmapsDir(dir) {
  if (!dir || !existsSync(dir)) return;
  for (const f of readdirSync(dir).filter(n => n.endsWith('.json')).sort()) {
    try {
      activeRoadmaps.addPack(JSON.parse(readFileSync(join(dir, f), 'utf8')));
    } catch (e) {
      console.warn(`학습 로드맵 카드 읽기 실패(${f}):`, e.message);
    }
  }
}

export function initShelf({ dirs = [PUBLIC_DIR, NOTES_DIR, PRIVATE_DIR], skillDirs = [SKILLS_DIR], roadmapDirs = [ROADMAPS_DIR], env = process.env, skipUrl = false } = {}) {
  for (const d of dirs) loadDir(d);
  for (const d of skillDirs) loadSkillsDir(d);
  for (const d of roadmapDirs) loadRoadmapsDir(d);
  const keys = ['TUTOR_SHELF_B64', ...Array.from({ length: 20 }, (_, i) => `TUTOR_SHELF_B64_${i + 1}`)];
  for (const k of keys) {
    if (!env[k]) continue;
    try {
      activeShelf.addBooks(unpackShelf(env[k]));
    } catch (e) {
      console.warn(`도서관 환경 변수 읽기 실패(${k}):`, e.message);
    }
  }
  if (!skipUrl && env.TUTOR_SHELF_URL) {
    const headers = env.TUTOR_SHELF_TOKEN ? { authorization: `Bearer ${env.TUTOR_SHELF_TOKEN}` } : {};
    fetch(env.TUTOR_SHELF_URL, { headers })
      .then(async r => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const ct = r.headers.get('content-type') || '';
        const data = /gzip/.test(ct) || env.TUTOR_SHELF_URL.endsWith('.gz')
          ? JSON.parse(gunzipSync(Buffer.from(await r.arrayBuffer())).toString('utf8'))
          : await r.json();
        activeShelf.addBooks(data);
        const st = activeShelf.stats();
        console.log(`도서관(원격) 연결: ${st.books}권 · ${st.cards}개 단원 (수업에 연결 ${st.openBooks}권 · ${st.openCards}개 단원)`);
      })
      .catch(e => console.warn('도서관 원격 불러오기 실패:', e.message));
  }
  return shelfStats();
}

export const shelfPrompt = (query, opts) => activeShelf.prompt(query, opts);
export const skillPrompt = (query, opts) => activeSkills.prompt(query, opts);
export const roadmapPrompt = (query, opts) => activeRoadmaps.prompt(query, opts);
export const shelfStats = () => ({ ...activeShelf.stats(), skills: activeSkills.count(), openSkills: activeSkills.openCount(), roadmaps: activeRoadmaps.count(), openRoadmaps: activeRoadmaps.openCount() });
export const findShelfCards = (query, opts) => activeShelf.find(query, opts);
export const findSkills = (query, opts) => activeSkills.find(query, opts);
export const findRoadmapCards = (query, opts) => activeRoadmaps.find(query, opts);
export const libraryCatalog = () => activeShelf.catalog();
export const libraryBook = id => activeShelf.bookOf(id);
export const libraryPdfSource = id => activeShelf.pdfSource(id);
