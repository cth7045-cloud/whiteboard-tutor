// 질문에 맞는 참고 자료를 고르는 잣대 (의존성 없음). shelf.mjs의 개념 카드와 실전 스킬이 함께 쓴다.
// 예전에는 글자가 들어 있기만 하면 맞은 것으로 쳐서 '복소수'에 '소수의 곱셈'이, '삼각함수 그래프'에 초2 '표를 그래프로'가 붙었다. 그래서:
//   1) 낱말은 첫머리부터 통째로 맞아야 한다 (복소수 ≠ 소수, 비문학 ≠ 비). 조사는 떼고, 붙여 쓴 말은 아는 낱말로 나눈다 (삼각함수그래프 = 삼각함수 + 그래프)
//   2) 뜻·성질·조건·설명 같은 흔한 말은 단원을 정하지 못한다. 드문 말일수록 무겁게 친다
//   3) 질문의 중요한 말을 자료가 얼마나 덮는지(cover)와, 그 자료가 바로 그 이야기인지(focus)를 함께 본다. 덮는 것이 모자라면 안 붙인다

const words = s => String(s || '').toLowerCase().replace(/(^|\s)수로(?=\s|$)/g, '$1수').split(/[^가-힣a-z0-9]+/).filter(w => w && !/^[와과의을를은는이가에로도]$/.test(w));   // 식 뒤에 혼자 남은 조사는 버린다
// 띄어쓰기·줄표만 다른 이름과 두 가지로 부르는 이름을 하나로 맞춘다
const SAME = [
  [/(^|[^\d.])0\s*\/\s*0(?![\d.])(?:\s*(?:꼴|부정형))?/g, '$1부정형 '],   [/구구단/g, '곱셈구구'], [/편도함수/g, '편미분'], [/덮개\s*공간/g, '피복공간'], [/조른의|촐른의|쵸른의/g, '초른의'], [/수렴\s*반지름/g, '수렴반경'], [/박스\s*플롯/g, '상자그림'],
  [/라디안/g, '호도법'], [/크래머/g, '크라메르'], [/스투름/g, '스튀름'], [/(^|[^가-힣])대부등식/g, '$1절대부등식'], [/마이너스/g, '음수'], [/플러스/g, '양수'], [/고윳값/g, '고유값'], [/특잇값/g, '특이값'],
  [/최댓값/g, '최대값'], [/최솟값/g, '최소값'], [/극댓값|극값/g, '극대'], [/극솟값/g, '극소'], [/최대\s*가능도|최우\s*추정/g, '최대우도'], [/(^|[^a-z])p\s*-?\s*(?:값|value|밸류)/g, '$1p값'], [/그래디언트|그레이디언트/g, '기울기 벡터'], [/비틀림률/g, '비틀림'], [/벤\s*다이어그램/g, '벤다이어그램'],
  [/경우의\s*수/g, '경우의수'], [/(^|[^가-힣])(한|두|세|네|다섯)\s*자리/g, '$1$2자리'], [/곱하기/g, '곱셈'], [/더하기/g, '덧셈'], [/나누기/g, '나눗셈'], [/(^|[^가-힣])빼기/g, '$1뺄셈'], [/엄밀(?:한|하게|히)/g, '엄밀'], [/ε/g, '엡실론'], [/δ/g, '델타'],
  [/상미분방정식/g, '미분방정식'], [/연립일차방정식/g, '연립방정식'], [/(^|[^a-z])ode(?![a-z])/g, '$1미분방정식'], [/(^|[^a-z])pde(?![a-z])/g, '$1편미분방정식'], [/선형방정식/g, '선형 방정식'],
  [/다익스트라|다이크스트라/g, '데이크스트라'], [/(?:신장|스패닝)\s*(?:트리|나무)/g, '신장나무'], [/룬게/g, '룽게'], [/마코프/g, '마르코프'], [/마르코프\s*체인/g, '마르코프 연쇄'], [/심슨(?=\s*(?:의\s*)?(?:공식|법칙|적분|방법))/g, '심프슨'],
  [/입체도형/g, '입체'], [/단면적/g, '단면 넓이'], [/좌표계/g, '좌표'], [/(콤팩트|연결)공간/g, '$1 공간'],
];
export const same = s => SAME.reduce((t, [a, b]) => t.replace(a, b), String(s || '').toLowerCase());

// 단원을 정하지 못하는 흔한 말: 점수가 같을 때 앞뒤를 가리는 데만 조금 쓴다
const NOUN1 = new Set('합곱수원비각변점식값군환체근해현호구면선몫표차핵'.split(''));
const PLAIN = new Set(`위로 아래로 왼쪽 오른쪽 하나 둘 셋 넷 다섯 여섯 일곱 여덟 아홉 초등 루틴 컷 체크 점검 검산 즉시 신호 단축 필수 sin cos tan log ln lim dx dy max min 개 그리기 읽기 재기 구하기 바꾸기 만들기 보기 뜻 의미 정의 성질 관계 차이 조건 공식 증명 유도 문제 풀이 방법 활용 응용 개념 기본 기초 원리 이유 종류 특징 예 예시 예제 비교 해석 이용 표현 여러 가지 여러가지 이해 정리 이론 문항 유형 실전 핵심 종합
 완전 기술 전략 과정 선택 결정 존재 존재성 유일성 입문 직관 구성 요소 확인 사용 방식 기준 대표 언어 약속 지도 연결 계산 계산하기 나타내기 구하기 알아보기 찾기 만들기 쓰기 읽기 읽고 쓰고 비교하기 해결하기 해석하기 있는 없는 같은 다른 되는 하는
 이용한 이용하여 대한 관한 위한 의한 그리고 및 또는 수 식 값 것 경우 형태 꼴 때 두 세 네 한 몇 전 각각 서로 모든 어떤 간단한 복잡한 일반 특수한 큰 작은 새로운 실생활 생활 속 상황 문장제 연습 연습문제 심화 총정리 요약 단원 부분 전체 이야기 주제 내용 용어 기호 표기 처리 판단
 vs the of a an 장 제 부록 상 하 위 아래 안 밖 앞 뒤 다음 이전 사이 바로 직접 빠른 고속 스킬 필수 주요 빈출 최빈출 함정 주의 실수 방어
 법 가능 주어진 나타낸 포함한 둘러싸인 이루어진 설명 사고 흐름 도구 그림 표시 모습 개수 결과 사례 반례 간의 사이의 그것 자신 스스로 두가지 세가지 몇가지`.split(/\s+/).filter(Boolean));
// 물음에만 쓰는 말: 아예 세지 않는다
const ASK = /^(?:왜|뭐|뭘|뭔|뭐가|뭐야|뭐예요|뭐에요|뭐임|뭔지|뭔가요|뭔데|무슨|무엇.*|어떻게|어떡해|어떠한|언제|어디|어디서|얼마|얼마나|얼마입니까|얼마예요|누가|좀|더|덜|다시|또|계속|먼저|처음|처음부터|기본부터|기초부터|쉽게|자세히|자세하게|천천히|간단히|빨리|제발|혹시|그냥|진짜|정말|너무|제일|가장|잘|꼭|안|못|이|그|저|이거|그거|저거|이게|그게|이건|그건|이런|그런|저런|이렇게|그렇게|저렇게|거|거야|거예요|건|건지|건가요|게|걸|줄|때|때문|때문에|나|내|제|우리|선생님|쌤|수학|공부|서술형|감점|답안|배점|채점|학교|숙제|시험|시험문제|수능|모의고사|내신|기출|단원평가|학년|초등|초등학교|중학|중학교|고등|고등학교|대학|대학교|대학수학|편입|편입수학|오늘|어제|내일|지금|이제|방금|아까|안녕|안녕하세요|네|응|음|아니|그럼|그러면|근데|그런데|하지만|그래서|그리고|만약|만약에|의|를|을|은|는|이랑|및|등|예를|들어|들면|초[1-6]|중[1-3]|고[1-3]|대[1-4]|\\d+번|\\d+)$/;
const ASK_STEM = /^(?:그대로|작으면|작은가|크면|커지|커져|작아|좋은|좋아|높으|낮으|그리는|그려|그릴|그리면|재는|읽는|읽고|보는|보고|쓰나|써|설명|알려|가르|도와|부탁|궁금|모르|이해|헷갈|헛갈|어려|어렵|힘들|풀어|풀이해|풀고|푸는|풀면|구하|구해|구할|해줘|해주|보여|말해|써줘|써야|쓰는|쓰면|하나요|되나요|인가요|한가요|나와|나오|배워|배우|외워|외우|공부하|시작|이어서|했는데|하는데|바꾸|바꿔|만드|만들어|다른가|달라|있어|있나|없어|없나|같아|같은가|맞아|맞나|틀렸|틀린|생각|왜냐|던지|던질|만족|나타나|나타낼|구별|구분하|나누는|나눠|곱해|곱하는|더해|빼는|나온|되는지|하는지|인지|일때)/;

// 물음의 동사는 제목의 말로 바꿔 흔한 말로만 센다: '그리는 법' → 그리기, '뭐야' → 뜻
const ACT = [[/^곱(?:해|하는|하면|한)/, '곱셈'], [/^더(?:해|하는|하면|한)/, '덧셈'], [/^빼(?:는|면|서)/, '뺄셈'], [/^나(?:눠|누는|누면|눈)/, '나눗셈'], [/^그리(?!고)|^그려|^그릴/, '그리기'], [/^읽/, '읽기'], [/^재(?:는|기|고|면|나|요)/, '재기'], [/^(?:구하|구해|구할)/, '구하기'], [/^나타(?:내|낼)/, '나타내기'], [/^바(?:꾸|꿔|꿀)/, '바꾸기'], [/^만(?:들|드)/, '만들기'], [/^비교/, '비교'], [/^(?:뭐야|뭐예요|뭐에요|뭐임|뭔지|뭔가요|무슨|무엇|헷갈|헛갈|구별|구분(?!구적)|달라|다른가)/, '뜻']];
// 과목 이름: 다른 말과 함께 나오면 어느 책인지 가리는 데만 쓰고, 혼자 나오면 그 책의 첫 단원을 고른다
const COURSE = /^(?:정수론|이산수학|그래프이론|수치해석|실해석|함수해석|확률과정|선형대수|미적분|공학수학|공통수학|집합론|해석학|현대대수|대수학|대수|위상수학|위상기하|복소해석|복소함수론|미분기하|수리통계|확률론|기하|통계|통계학|미적|확통|공인중개사|공무원|전산회계|전산세무|정보처리기사|전기기사|컴활|컴퓨터활용능력|한능검|한국사능력검정|토익|토플|오픽|jlpt|hsk|sqld|adsp|[1-9]급|n[1-5]|파트\d?|part)$/;

// 서로 다른 말이지만 같은 단원을 가리키는 교과서 용어. 통째로 맞은 것보다 조금 낮게 친다
const NEAR = Object.entries({ 미분: '도함수', 사인: '삼각함수', 코사인: '삼각함수', 탄젠트: '삼각함수', 정적분: '적분', 부정적분: '적분', 허수: '복소수', 회전체: '입체', 점화식: '귀납적', 구분구적법: '정적분', 허근: '판별식', 실근: '판별식', 루트: '제곱근' })
  .reduce((m, [a, b]) => { for (const [x, y] of [[a, b], [b, a]]) m.set(x, [...(m.get(x) ?? []), y]); return m; }, new Map());
const DOING = /^(?:하|해|할|한|했|되|돼|된|될|됐|시키|시켜|시킨)[가-힣]{0,7}$/;      // 미분해줘 = 미분, 수렴하는지 = 수렴
const LIKE = { 정의: '뜻', 의미: '뜻', 개념: '뜻' };

const JOSA = ['일', '일때', '하게', '하기', '하여', '하고', '하는', '하며', '하면', '한다', '했을', '되는', '되기', '이라는데', '이라는', '라는', '이라고', '라고', '이란', '란', '으로써', '으로서', '로써', '로서', '에서는', '에서의', '에서', '에게', '으로는', '으로의', '으로', '로는', '로의', '에는', '에도', '까지', '부터', '보다', '처럼', '마다', '밖에', '이랑은', '이랑', '랑은', '랑', '이나', '이든', '와의', '과의', '와는', '과는', '끼리',
  '들의', '들은', '들이', '들을', '들', '이고', '이며', '인데', '인가', '인지', '이야', '이예요', '예요', '이에요', '이다', '입니다', '이면', '이가', '이는', '이를', '은', '는', '이', '가', '을', '를', '의', '에', '로', '와', '과', '도', '만', '요', '야', '나', '인'];
const JOSA_SET = new Set(JOSA);
// 자료 쪽 낱말에서 떼어도 되는 조사: 틀림없는 것과, 떼고 남은 말이 다른 곳에 홀로 나올 때만 떼는 것
const SURE = ['하기', '하여', '하고', '하는', '하며', '하면', '에서의', '에서', '으로의', '으로', '까지', '부터', '와의', '과의', '의', '을', '를', '은', '는', '와', '과'], MAYBE = ['이', '가', '도', '로', '에', '만', '인'];
const KEEP = /^(?:정의|주의|유의|동의|논의|회의|결과|초과|효과|통과|성과|사과|작은|같은|많은|있는|없는|되는|하는|묶는|닮은|쌓은|알맞은|똑같은|나타내는|구하는)$/;
const TAIL = /^(?:법|성|학|량|들)$/;       // 부분적분 = 부분적분법, 콤팩트 = 콤팩트성, 선형대수 = 선형대수학
const base = t => (t.length >= 3 && TAIL.test(t.at(-1)) ? t.slice(0, -1) : t);
const TOPIC = /.(?:함수|정리|법칙|방정식|부등식|수열|급수|적분|미분|분포|행렬|공간|벡터|좌표|변환|확률|곡선|각형)$/;   // 제목에 없어도 단원 이름 같은 말
const VERB = /(?:요|다|야|까|해|줘|려|던|지|고|게|면|서|야|어|아|여|워|니|냐|자|네|죠|래|된|한|할|될|질|릴|릭|기|음|함|임)$/;
const JUNK = /^(?:정답|제\s*\d+\s*[장절]|부록|[ivx]+\.|연습\s*문제|초\d|중\d|고\d|\d학년)|수학$|내신검산|핵심\s*(?:요약|정리)|따라\s*풀|흔한\s*착각|자주\s*하는|기출\s*구조|대표\s*기출|실전\s*(?:N제|연습)|빠른\s*정답|성립\s*조건/i;
// 개념을 배우는 자료가 아닌 것: 시험 회차 묶음, 출제 비중표·참고문헌·용어표
const PAPER = /타임어택|하프\s*모의|실전\s*모의|기초\s*다지기/, SHEET = /비중|빈출 개념 TOP|매트릭스|참고문헌|대조표|체크리스트|로드맵|연결 지도|의존|마스터(?!\s*정리)|박물관|도감|색인|일람표|총괄|총정리$|출제|기호 사전|기호 읽는 법|초대$/;
const WANTS_PAPER = /문제|기출|모의|연습|시험|\d+\s*제|세트|타임어택/, WANTS_SHEET = /비중|출제|참고문헌|용어|로드맵|지도|반례|색인|총정리/;

// 글은 거의 없고 식만 있는 질문(x^2-5x+6=0 풀어줘)은 식의 모양으로 단원을 안다
const FORMS = [[/\/\s*(\d+)\s*[+]\s*\d+\s*\/\s*(?!\1(?!\d))\d/, '진분수', '분모', '덧셈'], [/\/\s*(\d+)\s*-\s*\d+\s*\/\s*(?!\1(?!\d))\d/, '진분수', '분모', '뺄셈'], [/\d\s*\/\s*\d+\s*\+/, '분수', '덧셈'], [/\d\s*\/\s*\d+\s*-/, '분수', '뺄셈'], [/\d\s*\/\s*\d+\s*(?:\*|x\s*\d)/, '분수', '곱셈'], [/\d\s*\/\s*\d+\s*÷/, '분수', '나눗셈'],
  [/(?<![a-z])(?:sin|cos|tan)\s*\(?\s*\d*\s*[a-zθ]/, '삼각함수'], [/(?<![a-z])(?:sin|cos|tan)\s*\(?\s*\d/, '삼각비'], [/[a-z]\s*\^\s*\d+\s*(?:[*×÷/]|곱|나누|나눗)\s*[가-힣]*\s*[a-z]\s*\^\s*\d/, '지수법칙'], [/\d\.\d+\s*[*×]\s*\d|\d\s*[*×]\s*\d+\.\d/, '소수', '곱셈'], [/\d\.\d+\s*÷\s*\d|\d\s*÷\s*\d+\.\d/, '소수', '나눗셈'], [/\d\s*%/, '백분율'], [/(?<![a-z])(?:e|\d)\s*\^\s*\(?\s*-?\s*\d*[a-z]/, '지수함수'], [/lim(?![a-z])/, '극한'], [/∫|(?<![a-z])int(?![a-z])/, '적분'], [/(?<![a-z])(?:log|ln)(?![a-z])/, '로그'], [/(?:y|f\(x\))\s*=[^=]*x\s*\^\s*3/, '삼차함수'], [/(?:y|f\(x\))\s*=[^=^]*\^\s*2/, '이차함수'], [/(?:y|f\(x\))\s*=[^=^/]*x(?!\s*\^)/, '일차함수'],
  [/x\s*\^\s*2[^=]*[<>≤≥]/, '이차부등식'], [/x\s*\^\s*2[^<>]*=/, '이차방정식'], [/\dx[^=^/]*[<>≤≥]/, '일차부등식'], [/(?:\d|^|[\s(])x[^=^<>/y]*=/, '일차방정식'], [/√|sqrt/, '제곱근']];

export function createPicker(items) {
  // items: [{ title, strong, combos, keys, chapter, book, nth }]  nth: 그 책에서 몇째 단원인가
  const titleKey = new Map(), bare = new Set();
  const cut = (w, list) => { for (const j of list) if (w.length > j.length && w.endsWith(j)) return w.slice(0, -j.length); return ''; };
  const rough = s => words(same(s).replace(/÷/g, ' 나눗셈 ').replace(/×/g, ' 곱셈 '));
  for (const it of items) for (const s of [it.title, ...(it.strong || []), ...(it.keys || [])]) for (const w of rough(s)) { const c = KEEP.test(w) ? '' : cut(w, SURE); if (c) bare.add(c); else if (!MAYBE.some(j => w.endsWith(j)) || w.length <= 2) bare.add(w); }
  const stem = w => { if (KEEP.test(w) || PLAIN.has(w)) return w; const c = cut(w, SURE); if (c) return c; const m = cut(w, MAYBE); return m && (m.length >= 2 ? bare.has(m) : NOUN1.has(m) && /[이가]$/.test(w)) ? m : w; };
  const act = w => ACT.find(([re]) => re.test(w))?.[1];
  const toks = s => rough(s).map(w => { const t = (w.length > 2 && act(w)) || stem(w); return LIKE[t] ?? t; });
  // 자료마다 낱말 묶음(제목 토막, 핵심어, 열쇠말)을 만든다
  const QUALITY = { title: 1, strong: 1, combo: 0.9, key: 0.75, chapter: 0.45, book: 0.4 };
  const docs = items.map(it => {
    const segs = [];
    const add = (s, kind) => { const t = [...new Set(toks(s))]; if (t.length) segs.push({ kind, t, flat: toks(s).join('') }); };
    const title = String(it.title || ''), cuts = /[)\]]\s*[÷×+−-]\s*[([]/.test(title) ? /\s그리고\s/ : /[,·:;—–/()]|\s그리고\s|\svs\s/;   // (대분수)÷(자연수)는 한 토막
    for (const m of title.matchAll(/\(([^()]*)\)|[^()]+/g)) for (const part of (cuts.test(title) ? (m[1] ?? m[0]).split(cuts) : [])) { const n = segs.length; add(part, 'title'); if (segs.length > n && m[1] !== undefined) segs.at(-1).aside = true; }   // 괄호 속은 곁들인 말
    add(title, 'title');
    for (const s of it.strong || []) add(s, 'strong');
    for (const p of it.combos || []) if (Array.isArray(p) && p.length > 1 && p.every(x => String(x).trim().length > 1 && !/^[\d\s.+^²³]+$/.test(x))) add(p.join(' '), 'combo');
    for (const s of it.keys || []) if (!JUNK.test(s)) add(s, 'key');
    if (it.chapter) add(String(it.chapter).replace(/^(?:제\s*\d+\s*장|부록\s*\w*|[IVX]+\.|\d+\.)/, ''), 'chapter');
    if (it.book) add(it.book, 'book');
    const has = new Map();
    for (const g of segs) if (g.kind !== 'combo') for (const t of g.t) { const b = base(t), q = QUALITY[g.kind]; if ((has.get(b) ?? 0) < q) has.set(b, q); }
    return { segs, has, course: new Set(toks(it.book).map(base)), titleWords: new Set(toks(it.title).map(base)), nth: it.nth ?? 0, inChapter: it.inChapter ?? 0, flat: segs.filter(g => g.kind !== 'book' && g.kind !== 'chapter').map(g => g.flat).join('\n'), title: words(same(it.title)).join(''), name: toks(it.title).join('') };
  });
  const df = new Map(), at = new Map(), groups = new Set(), titled = new Set(docs.flatMap(d => d.segs.filter(g => g.kind === 'title').flatMap(g => g.t.map(base))));
  const solid = new Set(docs.flatMap(d => [...d.has.keys()]));
  for (const d of docs) for (const g of d.segs) if (g.kind === 'combo') for (const t of g.t) { const b = base(t); if ((solid.has(b) || /^[a-z]{3,}$/.test(b)) && b.length > 1 && (d.has.get(b) ?? 0) < QUALITY.combo) d.has.set(b, QUALITY.combo); }
  docs.forEach((d, i) => {
    const first = !groups.has(d.title); groups.add(d.title);
    for (const [t, q] of d.has) { if (q < 0.5 && !d.segs.some(g => g.kind === 'chapter' && g.t.some(x => base(x) === t))) { (at.get(t) ?? at.set(t, []).get(t)).push(i); continue; } if (first) df.set(t, (df.get(t) ?? 0) + 1); (at.get(t) ?? at.set(t, []).get(t)).push(i); }
  });
  const G = Math.max(400, groups.size), known = t => at.has(t);
  // 드문 말일수록 무겁다. 어느 단원의 제목에도 안 나오는 말(성립, 주사위)과 숫자는 가볍게
  const weight = t => (PLAIN.has(t) ? 0.3 : /^\d+$/.test(t) ? 1.2 : Math.min(titled.has(t) || TOPIC.test(t) ? 6 : 2.6, Math.log(1 + G / (df.get(t) ?? 1))));
  const longest = [...at.keys()].reduce((m, t) => Math.max(m, t.length), 1) + 1;

  // 붙여 쓴 낱말을 아는 낱말들로 나눈다. 남는 것이 조사뿐이어야 한다
  function split(w, depth = 0) {
    if (!w || (JOSA_SET.has(w) && (depth || !known(w)))) return [];
    for (let n = Math.min(w.length, longest); n >= 1; n--) {
      const h = w.slice(0, n), b = base(h), hit = known(h) || NEAR.has(h) ? h : known(b) ? b : '';
      if (!hit && !PLAIN.has(h)) continue;
      const rest = w.slice(n);
      if (n === 1 && (depth || !(rest === '' || /^(?:의|와|과|은|는|을|를|이|가|로|랑|이랑|하고|도)$/.test(rest)))) continue;
      if (!rest || JOSA_SET.has(rest)) return [hit || h];
      if (depth < 3 && n >= 2) { const r = split(rest, depth + 1); if (r?.length) return [hit || h, ...r]; }
      if (n >= 2 && DOING.test(rest)) return [hit || h];
    }
    return null;
  }

  const flatsOf = docs.map(d => d.flat);
  const named = new Map();      // 붙은 이름(발산정리) → 그 이름이 적힌 자료들
  const nameAt = f => { let v = named.get(f); if (!v) { if (named.size > 4000) named.clear(); named.set(f, v = new Set(flatsOf.flatMap((fl, i) => (fl.includes(f) ? [i] : [])))); } return v; };

  function read(text) {
    const src = same(text).replace(/([가-힣)])\s*([÷×])\s*(?=[(가-힣])/g, (_, a, b) => `${a} ${b === '÷' ? '나눗셈' : '곱셈'} `).replace(/([가-힣]+)\s*(?:말고|빼고|제외하고)(?=\s|$)/g, ' ').replace(/(?:공부|학습|선행)\s*(?:하는\s*)?(?:순서|계획|방법|법)/g, ' ').replace(/(?:그래프|그림|예시|예|표)(?:로|으로)\s*(?:보여|설명|그려|알려|이해)[가-힣]*/g, ' ');   // '회전체 말고'는 묻는 것이 아니다
    // 식 조각(3x+5=20)과 각도의 숫자는 낱말로 세지 않는다
    const raw = words(src.replace(/루트\s*\d+(?:\s*\/\s*\d+)?(?:이?야)?/g, ' ').replace(/[^\s가-힣]*[=+*/^<>≤≥|_×÷][^\s가-힣]*/g, ' ').replace(/\d+\s*(?:도|°)(?:가|는|의|일|이|인|를|로|에서)?(?![가-힣])|\d+\.\d+(?:[이은을의]|보다|예요|이야)?(?![가-힣])|\d+\s*%(?:면|이면|가|는|은|를|을|의|로|할인|인)?/g, ' ').replace(/(야|게|도|안|못)\s+해(?=요?[\s?!.]|요?$)/g, '$1 ')).slice(0, 400), list = [], seen = new Set(), stems = [];
    const put = x => { if (!seen.has(x.t)) { seen.add(x.t); list.push(x); } };
    for (const w of raw) {
      if (/^[a-z](?:가|이|는|은|를|을|와|랑|의|로|도)?$/.test(w)) { stems.push(''); continue; }
      const a = act(w); if (a) put({ t: a, w: weight(a), plain: true });
      if (a || ASK.test(w) || ASK_STEM.test(w)) { stems.push(''); continue; }
      if (PLAIN.has(w)) { const t = LIKE[w] ?? w; put({ t, w: weight(t), plain: true }); stems.push(t); continue; }
      const parts = split(w);
      if (!parts) {
        stems.push(cut(w, JOSA) || w);
        const noun = cut(w, ['이라는', '이란', '란', '에서', '으로', '이랑', '랑', '을', '를', '의', '와', '과', '이', '가', '은', '는']) || w;
        if (noun.length >= 2 && !/^[\da-z]/.test(w) && !VERB.test(noun)) put({ t: noun, w: 2.4, unknown: true });
        continue;
      }
      parts.forEach((t, i) => { parts[i] = LIKE[t] ?? t; });
      const joined = parts.join(''); stems.push(joined);
      if (parts.length > 1 && !parts.some(t => COURSE.test(t)) && nameAt(joined).size) { put({ t: joined, w: Math.max(...parts.map(weight)) + 0.6, at: nameAt(joined), parts: parts.filter(t => !PLAIN.has(t)) }); continue; }
      // 어디에도 없는 합친 말(비율관계)은 조각만 맞은 것이니 가볍게
      const loose = parts.length > 1 && parts.some(t => PLAIN.has(t)) ? 0.6 : 1;
      const scope = /에서$/.test(w) ? 0.6 : 1;       // '경우의 수에서 순열은'의 주인공은 순열
      for (const t of parts) put({ t, w: weight(t) * (PLAIN.has(t) ? 1 : loose * scope), plain: PLAIN.has(t), course: COURSE.test(t) });
    }
    // 이어진 두 낱말이 자료에서도 이어져 있으면(코시-리만, 균등 수렴) 한 이름으로 친다
    const pairs = [];
    for (let i = 0; i + 1 < stems.length && pairs.length < 40; i++) if (stems[i] && stems[i + 1] && stems[i].length + stems[i + 1].length >= 3 && !(PLAIN.has(stems[i]) && PLAIN.has(stems[i + 1])) && !/^\d+\d*$/.test(stems[i + 1])) { const at = nameAt(stems[i] + stems[i + 1]); if (at.size) pairs.push(at); }
    let core = list.filter(x => !x.plain);
    const course = core.filter(x => x.course);
    const onlyCourse = course.length > 0 && core.length === course.length;
    if (course.length && !onlyCourse) core = core.filter(x => !x.course);
    const said = core.reduce((n, x) => n + x.w, 0);
    if (said < 3.5) { const f = FORMS.find(([re]) => re.test(src)); for (const t of f?.slice(1) ?? []) if (known(t) && !seen.has(t)) core = [...core, { t, w: said && t !== '지수법칙' ? Math.min(weight(t), said * 0.4) : weight(t), extra: said > 0 && t !== '지수법칙' }]; }   // 말로 물은 것(적분하면)이 먼저고, 식의 모양(ln x)은 덤이다
    return { flat: stems.join(''), core, course: course.map(x => x.t), onlyCourse, plain: list.filter(x => x.plain), pairs, long: core.length > 7 || /구하시오|구하여라|구하라|하시오|일\s*때|입니까/.test(text), single: core.length === 1, paper: WANTS_PAPER.test(text), sheet: WANTS_SHEET.test(text) };
  }

  // 자료 d에 낱말 t가 얼마나 들어 있나
  const has = (d, t) => Math.max(d.has.get(t) ?? 0, ...(NEAR.get(t) ?? []).map(x => 0.75 * (d.has.get(x) ?? 0)));

  // 신호에 적힌 낱말들이 질문에 그 차례대로 다 있나('결정계수'는 '계수 결정'이 아니다)
  const inOrder = (ts, flat) => { let p = 0; return ts.every(t => { const i = flat.indexOf(base(t), p); p = i + 1; return i >= 0; }); };

  function look(q) {
    const out = new Map(), ks = q.core.filter(x => !x.unknown);
    if (!ks.length) return out;
    const top = (q.long ? ks : q.core).filter(x => !x.extra).map(x => x.w).sort((a, b) => b - a);
    const need = (q.long ? top.slice(0, 3) : top).reduce((s, x) => s + x, 0);
    const head = ks.reduce((a, x) => (x.w > a.w ? x : a));
    const cand = new Set(), qs = new Map(q.plain.map(x => [x.t, x.w]));
    for (const x of ks) for (const t of x.parts ?? [x.t]) { qs.set(base(t), x.w); for (const y of [base(t), ...(NEAR.get(base(t)) ?? [])]) for (const i of at.get(y) ?? []) cand.add(i); }
    for (const i of cand) {
      const d = docs[i]; let got = 0;
      const both = new Set(d.segs.flatMap(g => (g.kind === 'combo' && g.t.every(t => qs.has(base(t))) ? g.t.map(base) : [])));      // 짝으로 적어 둔 말(arcsin + 미분)이 다 나왔으면 둘 다 맞은 것
      for (const x of ks) got += x.w * (x.at ? (x.at.has(i) ? 1 : 0.5 * Math.max(0, ...x.parts.map(t => has(d, base(t))))) : Math.max(has(d, base(x.t)), both.has(base(x.t)) ? QUALITY.combo : 0));
      let focus = 0, about = 0, inTitle = 0, whole = false, exact = false, nth = 0, chapter = false;
      const called = d.name.length >= 4 && d.segs[0]?.t.some(t => !PLAIN.has(t)) && q.flat.includes(d.name);        // 단원 이름을 그대로 불렀다
      for (const x of ks) inTitle += x.w * (x.at ? (x.at.has(i) ? 1 : 0) : d.titleWords.has(base(x.t)) ? 1 : (NEAR.get(base(x.t)) ?? []).some(t => d.titleWords.has(t)) ? 0.75 : 0.65 * ((d.has.get(base(x.t)) ?? 0) >= 1));
      for (const g of d.segs) {
        if (g.kind === 'book') continue;
        let a = 0, b = 0, real = 0, miss = 0;
        for (const t of g.t) { const w = weight(base(t)); b += w; if (qs.has(base(t))) { a += Math.min(w, qs.get(base(t))); if (!PLAIN.has(t)) real++; } else if (!PLAIN.has(t)) miss++; }
        for (const x of ks) if (x.at && x.parts.length && g.flat.includes(x.t)) { b = x.w + (b - a) * 0.5; a = x.w; }   // 붙은 이름이 그대로 있으면(가우스 발산 정리) 앞에 붙은 말은 덜 따진다
        const place = g.kind === 'title' ? (g.aside ? 0.6 : 1 - Math.min(4, nth++) * 0.07) : g.kind === 'strong' ? 0.96 : 1;   // 제목에서 앞에 나온 것이 그 단원의 주인공이다
        if (!real) continue;
        if (!miss && (g.kind === 'strong' || (g.kind === 'title' && !whole))) whole = g.kind;
        if (g.kind === 'strong' && (q.flat.includes(g.flat) || inOrder(g.t, q.flat))) exact = true;     // 흔한 말('정리')까지 빠짐없이 맞음
        focus = Math.max(focus, (a / b) * QUALITY[g.kind] * place * Math.min(1, 0.55 + (a / need) * 0.45));
        if (g.kind === 'title') about = Math.max(about, (a / b) * place * Math.min(1, a / need / 0.6));
        if (g.kind === 'chapter' && a >= need * 0.95 && a >= b * 0.6) chapter = true;
      }
      inTitle = Math.min(1, inTitle / need);
      // 질문의 가장 중요한 말이 제목이나 핵심어에 있으면 조금 더 쳐 주고, 장 이름을 그대로 물었으면(비와 비율, 순열과 조합) 그 장의 앞 단원부터
      const main = head.at ? head.at.has(i) : (d.has.get(base(head.t)) ?? 0) >= 1;
      let cover = Math.min(1, got / need + (main ? 0.1 : 0));
      if (called) cover = Math.max(cover, 0.85);
      if (chapter) { cover = Math.max(cover, 0.95); inTitle = 0.6 + 0.4 * inTitle; }
      const sameBook = q.course.length > 0 && q.course.some(t => d.course.has(base(t)));
      if (q.onlyCourse && !sameBook) continue;
      if (q.onlyCourse) { cover = 1; focus = Math.max(focus, 1 - d.nth * 0.04); about = focus; }
      out.set(i, { cover, focus, about, inTitle, chapter: chapter ? d.inChapter : -1, words: new Set(ks.filter(x => (x.at ? x.at.has(i) : d.has.get(base(x.t)) >= 0.75)).map(x => x.t)), name: q.pairs.filter(s => s.has(i)).length, whole, exact, main, called, plain: q.plain.filter(x => d.titleWords.has(x.t)).length, sameBook });
    }
    return out;
  }
  return { read, look, kindOf: (title, id) => (PAPER.test(title) ? 'paper' : SHEET.test(title) ? 'sheet' : /^[A-Z](?:\.|$)/.test(id) ? 'appendix' : '') };
}
