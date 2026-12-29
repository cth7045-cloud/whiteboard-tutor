// 로봇 튜터: 채팅 답 옆에서 움직이는 아이콘과, 칠판에서 연필을 들고 쓰는 작은 로봇 (2026-12-24 사용자가 고른 모습: 학사모, 가슴에 사이트 배지, 다리 없이 떠 있음)
// - 그림은 1200×1590 좌표 한 벌. chat = 아이콘, board = 몸을 돌릴 수 있는 칠판용 (rig가 눈·입·귀·모자·배지를 각도에 맞춰 옮긴다)
// - 채팅: #log를 지켜보다가 답마다 아이콘을 넣는다. 마지막 답의 로봇만 움직인다: 기다림 idle · 생각 think · 말하기 talk · 인사 wave(첫 답, 톡 눌렀을 때) · 끝 cheer
// - 칠판: 연필(rhythm.js Hand)이 가는 대로 몸이 따라온다. 강사처럼 쓸 때는 칠판 쪽으로 돌고, 그림은 뒤돌아 그리고, 손이 쉬면 학생을 본다. 교재에서는 글을 가리지 않게 연필만
// - place()는 이미 쓴 글씨를 덜 가리는 자리를 고른다. server.mjs --selftest에서도 돈다
(function (root, make) { const api = make(root); if (typeof module === 'object' && module.exports) module.exports = api; else root.BotKit = api; })(typeof self !== 'undefined' ? self : globalThis, function (root) {
  'use strict';
  // ── 1. 설 자리: 몸(가로 40, 세로 58)이 글씨(boxes: [왼, 위, 오른, 아래, 무게])를 덜 가리고 연필에서 가까운 곳. s: 크기, view: 보이는 칠판 [왼, 위, 오른, 아래]
  const HALF = [20, 29];
  const hides = (x, y, s, boxes, pad = [0, 0, 0, 0]) => {
    const a = x - (HALF[0] + pad[0]) * s, b = y - (HALF[1] + pad[1]) * s, c = x + (HALF[0] + pad[2]) * s, d = y + (HALF[1] + pad[3]) * s; let sum = 0;
    for (const [l, t, r, m, w = 1] of boxes) sum += Math.max(0, Math.min(c, r) - Math.max(a, l)) * Math.max(0, Math.min(d, m) - Math.max(b, t)) * w;
    return sum / (4 * HALF[0] * HALF[1] * s * s);
  };
  const outside = (x, y, s, v) => (Math.max(0, v[0] + 20 * s - x) + Math.max(0, x + 20 * s - v[2]) + Math.max(0, v[1] + 29 * s - y) + Math.max(0, y + 29 * s - v[3])) / (20 * s);
  const best = (list, cost) => list.reduce((r, p) => { const c = cost(p); return c < r.c ? { c, p } : r; }, { c: Infinity, p: list[0] }).p;
  // 연필 끝 (x, y)에서 몸까지의 거리 (크기 s로 잰 값). 짚을 때는 연필이 아래에서 올라가니 몸도 아래쪽
  const SEATS = [[47, 17], [60, 26], [44, 42], [74, 20], [22, 52], [66, 50], [46, 66]], LOW = [[52, 50], [66, 44], [34, 58], [80, 58], [52, 74], [78, 24]];
  const place = (x, y, s, boxes, view, low = false) => { const L = low ? LOW : SEATS; return best(L, p => hides(x + p[0] * s, y + p[1] * s, s, boxes) * 10 + outside(x + p[0] * s, y + p[1] * s, s, view) * 6 + L.indexOf(p) * .3); };
  // 쉬는 자리: 몸과 연필이 모두 글씨 밖에 있는 가장 가까운 곳. 지금 자리가 괜찮으면 null
  function park(x, y, s, boxes, view) {
    const pad = [8, 26, 6, 4], cost = (X, Y) => hides(X, Y, s, boxes, pad) * 10 + outside(X, Y, s, view) * 8 + Math.hypot(X - x, Y - y) / 90, L = [];
    for (let i = -14; i <= 14; i++) for (let j = -10; j <= 10; j++) L.push([x + i * 26, y + j * 26]);
    const p = best(L, q => cost(...q)); return hides(x, y, s, boxes, pad) < .04 && !outside(x, y, s, view) ? null : cost(...p) < cost(x, y) - .3 ? p : null;
  }
  const pure = { hides, place, park };
  const doc = root.document; if (!doc?.createElementNS) return pure;

  // ── 2. 그림
  const mir = g => `<g transform="matrix(-1 0 0 1 1206 0)">${g}</g>`;
  const CAP = '<path class="c2" d="M436 215V335Q600 425 766 335V215L600 272z"/><path class="c1" d="M600 82 870 178 600 272 328 180z"/><g class="tassel"><path class="l" d="M866 180V296"/><path class="t" d="M846 296H886L898 338Q866 322 834 338z"/></g>';
  const EAR = '<path class="ear" d="M200 572H165C115 572 92 610 92 690 92 770 115 808 165 808H200z"/>';
  const eye = x => `<g class="eye"><ellipse class="pupil" cx="${x}" cy="662" rx="45" ry="61"/><circle class="spark" cx="${x + 15}" cy="638" r="13"/></g>`;
  const FACE = `<g class="look"><g class="oval">${eye(412)}${eye(790)}</g><g class="arc"><path class="l" d="M356 690C370 610 454 610 468 690M734 690C748 610 832 610 846 690"/></g><path class="l grin" d="M516 778Q601 852 688 778"/><ellipse class="say" cx="602" cy="800" rx="42" ry="30"/></g>`;
  const HEAD = `<g class="tip"><g class="head">${EAR}${mir(EAR)}<ellipse class="sh" cx="603" cy="670" rx="420" ry="367"/><path class="dim" d="M892 419A408 355 0 0 1 560 1023 470 430 0 0 0 892 419z"/><path class="shine" d="M322 516Q352 462 424 424"/>${FACE}${CAP}</g></g>`;
  const ARM = '<path class="sh" d="M418 1044C322 1066 176 1228 150 1345 137 1406 164 1420 210 1403 300 1368 398 1230 440 1090z"/>';
  const BADGE = '<g class="badge"><circle class="plate" cx="350" cy="350" r="330"/><g class="b-big" transform="translate(350 350) scale(1.080) translate(-376 -338)"><path class="ai" pathLength="100" d="M212 472C160 490 118 524 130 534 156 544 254 486 352 396 322 440 262 500 284 517 300 526 330 492 352 462M206 464 326 466M374 462C356 490 330 516 352 521 392 526 446 500 504 506 552 512 560 534 520 550"/><circle class="gd" cx="394" cy="438" r="15"/><g class="nib"><path class="pen" d="M500 140 534 106Q590 134 620 176L590 206z"/><path class="pen" d="M470 172 562 236 512 294 432 242z"/><path class="gd" d="M492 134 600 208 582 238 480 166z"/><path class="gd" d="M376 388C398 350 404 312 412 284L438 246 494 282 472 330C442 344 408 364 376 388z"/><path class="slit" d="M380 380 432 304"/><circle class="hole" cx="437" cy="299" r="12"/></g></g><path class="b-sm gd" d="M170 540C230 420 240 330 262 262L370 160 540 330 438 438C370 460 280 470 170 540z"/></g>';
  const BODY = `<path class="sh" d="M428 1010C405 1120 350 1240 318 1350 298 1420 296 1436 298 1455 302 1502 382 1525 602 1527 824 1525 901 1502 905 1455 907 1436 906 1420 886 1350 854 1240 800 1120 777 1010z"/><path class="dim" d="M738 1040C772 1160 812 1290 822 1396 826 1460 806 1500 786 1512 868 1500 891 1484 893 1454 895 1436 893 1420 874 1353 842 1243 790 1120 768 1030z"/><path class="dim" d="M436 1052Q602 1092 770 1052L778 1088Q602 1126 428 1088z"/><g transform="translate(604 1142) scale(.215)">${BADGE}</g>`;
  const SHADE = '<ellipse class="shade" cx="603" cy="1610" rx="230" ry="20"/>';
  const chat = `${SHADE}<g class="hop"><g class="float"><g class="al">${ARM}</g>${mir(`<g class="ar">${ARM}</g>`)}${BODY}${HEAD}</g></g>`;
  const bend = x => `M${x - 56} 690C${x - 42} 610 ${x + 42} 610 ${x + 56} 690`;
  const board = `<g class="float"><g class="t-armB">${mir(`<g class="ar">${ARM}</g>`)}</g>${BODY.replace('<g transform="translate(604 1142)', '<g class="t-badge"><g transform="translate(604 1142)') + '</g>'}<g class="t-armF">${mir(`<g class="ar">${ARM}</g>`)}</g>`
    + `<g class="tip"><g class="head"><g class="t-earL">${EAR}</g><g class="t-earR">${mir(EAR)}</g><ellipse class="sh" cx="603" cy="670" rx="420" ry="367"/><path class="dim" d="M892 419A408 355 0 0 1 560 1023 470 430 0 0 0 892 419z"/><path class="shine" d="M322 516Q352 462 424 424"/>`
    + `<path class="l t-vent" d="M543 610H663M543 670H663M543 730H663"/>${[412, 790].map((x, i) => `<g class="t-eye${i}"><g class="oval">${eye(x)}</g><g class="arc"><path class="l" d="${bend(x)}"/></g></g>`).join('')}<g class="t-mouth"><path class="l grin" d="M516 778Q601 852 688 778"/><ellipse class="say" cx="602" cy="800" rx="42" ry="30"/></g>`
    + `<g class="t-side"><ellipse class="ear" cx="0" cy="690" rx="96" ry="120"/><path class="l pad" d="M-46 628V752"/></g><path class="c2" d="M436 200V335Q600 425 766 335V200z"/><path class="c1 t-cap"/><g class="t-tas"><g class="tassel"><path class="l" d="M866 180V296"/><path class="t" d="M846 296H886L898 338Q866 322 834 338z"/></g></g></g></g></g>`;
  const calm = root.matchMedia?.('(prefers-reduced-motion:reduce)').matches;
  doc.head.append(Object.assign(doc.createElement('style'), { textContent: `
    .rb{--ln:#14294d;--sh:#e8eff5;--dim:#c3d3e1;--c1:#6d86aa;--c2:#5a7296;--ear:#a9bad5;--navy:#101e5c;--gold:#edb46c;--w:23}
    .rb path,.rb ellipse,.rb circle,.rb rect{stroke:var(--ln);stroke-width:var(--w);stroke-linecap:round;stroke-linejoin:round} .rb .l{fill:none} .rb .sh{fill:var(--sh)} .rb .dim{fill:var(--dim);stroke:none} .rb .ear{fill:var(--ear)} .rb .c1{fill:var(--c1)} .rb .c2{fill:var(--c2)} .rb .t{fill:var(--ln);stroke-width:10}
    .rb .pupil{fill:#1d3863;stroke:none} .rb .spark{fill:#fff;stroke:none} .rb .shine{fill:none;stroke:#fff;stroke-width:26} .rb .say{fill:var(--ln);stroke:none;opacity:0;transform-origin:602px 800px} .rb .shade{fill:#14294d;stroke:none;opacity:.16;transform-origin:603px 1610px;animation:rb-shade 3s ease-in-out infinite}
    .rb .plate{fill:var(--navy);stroke:var(--gold);stroke-width:46} .rb .gd{fill:var(--gold);stroke:none} .rb .ai{fill:none;stroke:var(--gold);stroke-width:26} .rb .pen{fill:#3a50b5;stroke:none} .rb .slit{stroke:var(--navy);stroke-width:7} .rb .hole{fill:var(--navy);stroke:none} .rb .b-sm{display:none} .rb .pad{stroke:var(--sh);stroke-width:20} .rb .t-vent{stroke:var(--dim);stroke-width:30}
    .rb .look,.rb .oval,.rb .arc,.rb .tip,.rb .al,.rb .ar,.rb .grin{transition:transform .35s ease,opacity .2s ease}
    .rb .oval,.rb .arc{transform-origin:602px 662px} .rb .arc{opacity:0;transform:translateY(16px)} .rb .eye{transform-origin:602px 662px;animation:rb-blink 4.2s infinite} .rb .tip,.rb .head{transform-origin:602px 1030px} .rb .tassel{transform-origin:866px 180px;animation:rb-swing 2.6s ease-in-out infinite}
    .rb .float{transform-origin:602px 1200px;animation:rb-fly 3s ease-in-out infinite} .rb .head{animation:rb-float 3s -.45s ease-in-out infinite} .rb .al,.rb .ar{transform-origin:410px 1080px;animation:rb-sway 3s ease-in-out infinite} .rb .badge{transform-origin:350px 350px}
    /* 기다릴 때 */ .idle .rb .arc{animation:rb-smile 6s infinite} .idle .rb .oval{animation:rb-smile0 6s infinite}
    /* 생각할 때: 위를 보며, 배지의 펜이 Ai를 쓴다 */ .think .rb .tip{transform:rotate(-6deg)} .think .rb .look{animation:rb-look 2.8s ease-in-out infinite} .think .rb .grin{transform-origin:602px 790px;transform:scaleX(.55)} .think .rb .ai{stroke-dasharray:100;animation:rb-write 2.8s ease-in-out infinite} .think .rb .nib{animation:rb-nib .7s ease-in-out infinite} .think .rb.sm .badge{animation:rb-pulse 1.4s ease-in-out infinite}
    /* 설명할 때 */ .talk .rb .grin{opacity:0} .talk .rb .say{opacity:1;animation:rb-say .9s ease-in-out infinite} .talk .rb .head{animation:rb-nod 1.5s ease-in-out infinite} .talk .rb .ar{animation:rb-point 1.5s ease-in-out infinite}
    /* 인사할 때 */ .wave .rb .arc,.cheer .rb .arc{transform:none;opacity:1} .wave .rb .oval,.cheer .rb .oval{transform:scaleY(.1);opacity:0} .wave .rb .tip{transform:rotate(5deg)} .wave .rb .ar{animation:rb-wave .62s ease-in-out infinite}
    /* 끝났을 때 */ .cheer .rb .hop{transform-origin:602px 1500px;animation:rb-hop 1.3s ease-in-out infinite} .cheer .rb .al,.cheer .rb .ar{animation:rb-up .65s ease-in-out infinite} .cheer .rb .tassel{animation-duration:.6s}
    @keyframes rb-float{50%{transform:translateY(-12px)}} @keyframes rb-fly{0%,100%{transform:rotate(-1.5deg)}50%{transform:translateY(-44px) rotate(1.5deg)}} @keyframes rb-shade{50%{transform:scaleX(.74);opacity:.09}} @keyframes rb-swing{0%,100%{transform:rotate(9deg)}50%{transform:rotate(-9deg)}} @keyframes rb-blink{0%,93%,100%{transform:none}96.5%{transform:scaleY(.08)}}
    @keyframes rb-smile{0%,58%,95%,100%{transform:translateY(16px);opacity:0}61%,92%{transform:none;opacity:1}} @keyframes rb-smile0{0%,57%,95%,100%{transform:none;opacity:1}60%,92%{transform:scaleY(.1);opacity:0}} @keyframes rb-sway{0%,100%{transform:rotate(-2deg)}50%{transform:rotate(9deg)}} @keyframes rb-look{0%,100%{transform:translate(-44px,-34px)}45%,60%{transform:translate(44px,-34px)}}
    @keyframes rb-write{0%{stroke-dashoffset:100}75%,100%{stroke-dashoffset:0}} @keyframes rb-nib{50%{transform:translate(-16px,14px)}} @keyframes rb-pulse{0%,100%{transform:scale(1.3)}50%{transform:scale(1.6)}} @keyframes rb-say{0%,100%{transform:scale(1,.4)}18%{transform:scale(.8,1.3)}36%{transform:scale(1.15,.5)}55%{transform:scale(.7,1.35)}78%{transform:scale(1.1,.8)}} @keyframes rb-nod{0%,100%{transform:rotate(-2deg)}50%{transform:translateY(-14px) rotate(3deg)}}
    @keyframes rb-point{0%,100%{transform:rotate(48deg)}45%{transform:rotate(62deg) translateX(-14px)}} @keyframes rb-wave{0%,100%{transform:rotate(44deg)}50%{transform:rotate(74deg)}} @keyframes rb-up{0%,100%{transform:rotate(58deg)}50%{transform:rotate(76deg)}} @keyframes rb-hop{0%,100%{transform:none}35%{transform:translateY(-46px) rotate(-6deg)}65%{transform:translateY(-46px) rotate(6deg)}}
    /* 작은 크기 */ .rb.sm{--w:36} .rb.sm .spark,.rb.sm .b-big{display:none} .rb.sm .b-sm{display:inline} .rb.sm .badge{transform:scale(1.3)} .rb.sm .plate{stroke-width:80} .rb.sm .t{stroke-width:22}
    /* 채팅 아이콘 */ .bot{position:absolute;left:-5px;top:-7px;width:46px;height:58px;overflow:visible;cursor:pointer;-webkit-tap-highlight-color:transparent;-webkit-user-select:none;user-select:none} .bot:not(.live) *{animation:none!important} body.bb-on #log .bot *{animation-play-state:paused}
    :root[data-theme=dark] .bot .rb{--c1:#8199be;--c2:#6b84aa;--ln:#1c3560}
    /* 칠판 */ .pencil.alone .helper{display:none} .pencil.aim:not(.alone) .bob{transition:none} .helper{transition:opacity .25s} .helper.thin{opacity:.42} .helper .limb{fill:#e8eff5;stroke:#14294d;stroke-linejoin:round} .helper :is(.float,.head,.tassel,.ar){animation:none} body.bot-talk .helper .grin{opacity:0} body.bot-talk .helper .say{opacity:1;animation:rb-say .9s ease-in-out infinite}
    .rb .dots{display:none} .pencil.think .dots{display:inline} .rb .dots circle{fill:var(--c2);stroke:none;opacity:.35;animation:rb-dot 1.2s ease-in-out infinite} .dots circle:nth-child(2){animation-delay:.2s!important} .dots circle:nth-child(3){animation-delay:.4s!important} @keyframes rb-dot{0%,60%,100%{opacity:.35;transform:none}30%{opacity:1;transform:translateY(-34px)}}
    .pencil.smile .arc{transform:none;opacity:1} .pencil.smile .oval{transform:scaleY(.1);opacity:0}
    /* 홈 화면 움직이는 로봇 마스코트 */
    .hero-bot{display:inline-block;width:88px;height:108px;overflow:visible;cursor:pointer;-webkit-tap-highlight-color:transparent;-webkit-user-select:none;user-select:none;filter:drop-shadow(0 10px 18px rgba(16,30,92,.18));transition:transform .22s ease}
    .hero-bot:hover{transform:scale(1.06)}
    .hero-bot:active{transform:scale(.96)}
    :root[data-theme=dark] .hero-bot{filter:drop-shadow(0 0 24px rgba(130,175,255,.22)) drop-shadow(0 10px 20px rgba(0,0,0,.45))}
    :root[data-theme=dark] .hero-bot .rb{--c1:#8ba4cb;--c2:#728cb5;--ln:#19325c;--sh:#eef4fa;--dim:#c9d8e6}
    :root[data-theme=dark] .hero-bot .rb .shade{fill:#8ab4f8;opacity:.22}
    body:not(.fresh) .hero-bot *{animation-play-state:paused}
    @media (prefers-reduced-motion:reduce){.rb *{animation:none!important;transition:none!important}}
` }));

  // 몸 돌리기: 머리와 몸을 둥근 통으로 보고 붙어 있는 것들을 각도에 맞춰 옮긴다. 0 = 학생 쪽, -90 = 칠판 옆모습, -180 = 뒷모습
  function rig(g) {
    const el = {}, sin = d => Math.sin(d * Math.PI / 180), cos = d => Math.cos(d * Math.PI / 180), f = n => n.toFixed(1); let was = [999, 999, false];
    for (const n of g.querySelectorAll('[class*="t-"]')) { const m = /(?:^| )t-(\w+)/.exec(n.getAttribute('class')); if (m) el[m[1]] = n; }
    const set = (k, v) => el[k].setAttribute('transform', v), show = (k, on) => el[k].setAttribute('display', on ? 'inline' : 'none');
    const wrap = (k, x0, R, lon, a) => { const c = cos(lon + a); show(k, c > .04); set(k, `translate(${f(603 + R * sin(lon + a))} 0) scale(${Math.max(.04, c / cos(lon)).toFixed(3)} 1) translate(${-x0} 0)`); };
    return (head, body, hideRight = false) => {
      if (Math.abs(head - was[0]) > .3) {
        was[0] = head; const c = cos(head), e = cos(90 + head);
        wrap('eye0', 412, 406, -28, head); wrap('eye1', 790, 406, 27.5, head); wrap('mouth', 602, 372, 0, head); wrap('vent', 603, 420, 0, head + 180);
        set('earL', `translate(${f(430 * (1 - c))} 0)`); set('earR', `translate(${f(-430 * (1 - c))} 0)`); show('side', e > .06); set('side', `translate(${f(603 + 405 * sin(90 + head))} 0) scale(${(.25 + .75 * e).toFixed(3)} 1)`);
        el.cap.setAttribute('d', 'M' + [0, 90, 180, 270].map(k => f(600 + 271 * sin(k + head)) + ' ' + f(177 + 95 * cos(k + head))).join('L') + 'z'); set('tas', `translate(${f(600 + 266 * sin(90 + head) - 866)} ${f(95 * e)})`);
      }
      if (Math.abs(body - was[1]) > .3 || hideRight !== was[2]) {
        was[1] = body; was[2] = hideRight; const c = 1 - cos(body), near = body < -22, A = `translate(${f(-200 * c)} ${f(18 * sin(-body))}) rotate(${f(34 * c)} 796 1080)`;
        wrap('badge', 678, 232, 19, body); show('armB', !hideRight && !near); show('armF', !hideRight && near); set('armB', A); set('armF', A);
      }
    };
  }

  // ── 3. 칠판의 로봇. H: 연필(rhythm.js Hand)이 알려 주는 것 { svg(), pen(): [x, y, 크기], out(), view(), boxes(쓰는 중인가) }
  const POSE = { face: [0, -8], tell: [-6, -20], look: [-52, -26], write: [-60, -52], glance: [-10, -44], back: [-130, -120] }, clamp = (x, a, z) => Math.max(a, Math.min(z, x)), size = z => clamp(z, .72, 1);
  const REST = [33, -20];                                            // 쉴 때: 팔을 뻗지 않고 연필을 몸 앞에 든다
  function helper(H) {
    let b = null, seat = SEATS[0], sat = 0;
    const parts = svg => { let g = svg.querySelector('.helper'); if (!g) { g = doc.createElementNS('http://www.w3.org/2000/svg', 'g'); g.setAttribute('class', 'helper'); g.innerHTML = `<path class="limb"/><g><g transform="scale(.0375) translate(-603 -800)"><g class="rb sm">${board}<g class="dots">${[440, 603, 766].map(x => `<circle cx="${x}" cy="-90" r="58"/>`).join('')}</g></g></g></g>`; svg.append(g); g._turn = rig(g); } return g; };
    const alone = () => H.svg()?.classList.contains('alone');
    // 연필이 (X, Y)로 옮겨 가기 전에: 쓸 때는 글씨를 덜 가리는 쪽에 서고, 짚을 때는 몸이 따라 움직이지 않는다
    function stand(X, Y, z, low) {
      if (low) return;
      const t = performance.now(); if (alone() || (seat !== REST && t - sat < 700)) return; sat = t;
      const s = size(z), B = H.boxes([X, Y]); seat = place(X, Y, s, B, H.view(), false);
      H.svg()?.querySelector('.helper')?.classList.toggle('thin', hides(X + seat[0] * s, Y + seat[1] * s, s, B) > .16);     // 어디 서도 글씨를 가리면 비쳐 보이게
    }
    // 손이 한참 쉴 때: 글씨가 없는 곳으로 비켜선 연필 자리. 그대로 있어도 되면 null (뻗어 가리키던 손·연필은 차분히 거둔다)
    function aside() {
      if (!b || alone()) return null; const [px, py] = b.visPen ?? H.pen(), [, , z] = H.pen(), s = size(z), B = H.boxes(null), v = H.view(), p = park(b.x, b.y, s, B, v), to = p ?? [b.x, b.y];
      H.svg().querySelector('.helper').classList.toggle('thin', hides(...to, s, B) > .16);
      const rx = to[0] - REST[0] * s, ry = to[1] - REST[1] * s;
      if (!p && seat === REST && Math.hypot(px - rx, py - ry) < 12) return null;
      seat = REST; sat = performance.now(); return [rx, ry];
    }
    const easy = () => { seat = REST; };
    const penAt = () => (b?.visPen ? [...b.visPen] : null);
    const nudge = () => { if (b) b.nudged = performance.now(); };
    function join() { const svg = H.svg(); parts(svg); if (!b) { b = { t: 0 }; requestAnimationFrame(step); } }
    function step(t) {
      const svg = H.svg(); if (!svg?.isConnected || H.out()) { b = null; return; }
      requestAnimationFrame(step); if (alone()) return;
      const g = parts(svg), pen = svg.firstChild, bob = pen.querySelector('.bob'), c = svg.classList, aim = c.contains('aim');
      const m = !aim && root.DOMMatrix && pen.getAnimations().length ? new DOMMatrix(root.getComputedStyle(pen).transform) : null, [x, y, z] = H.pen(), X = m ? m.e : x, Y = m ? m.f : y, s = size(z);
      const first = !b.t, dt = Math.min(80, t - b.t), lp = ms => (first ? 1 : 1 - Math.exp(-dt / ms)), k = lp(170); b.t = t;
      if (first) Object.assign(b, { px: X, py: Y, moved: t, head: 0, body: -8, lean: 0, tilt: -38, pose: 'face', posed: 0, since: 0, aimed: 0, viewed: -1e9, bScale: s, thin0: false, dirX: -0.82, dirY: -0.57, rightArm: false, nudged: 0, visPen: [X, Y, z] });
      if (t - b.viewed > 300) { b.view = H.view(); b.viewed = t; } const v = b.view;
      const dx = X - b.px, dy = Y - b.py, go = m || Math.hypot(dx, dy) > 24 ? 0 : 1; if (Math.hypot(dx, dy) > .4) b.moved = t; b.px = X; b.py = Y;     // go: 쓰는 중에는 연필이 이 뒤에 한 발 더 나간다 → 손이 연필에서 떨어져 보이지 않게 미리 더한다
      // 어디를 볼까: 짚을 때는 그 자리를 잠깐 보고 학생에게 설명 · 쓸 때는 반쯤 돌고, 길게 쓰면 한 번 돌아보고 · 그림은 뒤돌아
      const busy = t - b.moved < 380; if (!aim) b.aimed = 0; else if (Math.hypot(dx, dy) > 4 || !b.aimed) b.aimed = t; if (!busy || aim) b.since = 0; else b.since ||= t; if (t - b.since > 6400) b.since = t;
      const want = calm ? 'face' : aim ? (busy || t - b.aimed < 650 ? 'look' : 'tell') : !busy ? 'face' : c.contains('draw') ? 'back' : t - b.since > 5300 ? 'glance' : 'write';
      if (want !== b.pose && t - b.posed > 600) { b.pose = want; b.posed = t; }

      if (aim) {
        // 짚을 때(aim): 보이는 화면 안에서 대상을 향해 가리킨다. 화면이 굴러가거나 대상이 멀어지면 가까이 따라 내려온다
        const farAim = !first && (outside(b.x, b.y, b.bScale, v) > .22 || Math.hypot(x - b.x, y - b.y) > 420 * b.bScale);
        if (first || (farAim && t - (b.reAimed || 0) > 320)) {
          b.reAimed = t;
          const B = H.boxes(null), bx0 = clamp(v[2] - 68 * s, v[0] + 40 * s, Math.max(v[0] + 40 * s, v[2] - 46 * s)), by0 = clamp(Y + 46 * s, v[1] + 70 * s, Math.max(v[1] + 70 * s, v[3] - 52 * s));
          const pk = park(bx0, by0, s, B, v) ?? [bx0, by0];
          b.aimX = pk[0]; b.aimY = pk[1]; b.bScale = s; b.thin0 = hides(pk[0], pk[1], s, B) > .16;
          if (first) { b.x = pk[0]; b.y = pk[1]; }
        }
        if (b.aimX != null) { const ak = lp(180); b.x += (b.aimX - b.x) * ak; b.y += (b.aimY - b.y) * ak; }
        const bs = b.bScale;
        b.lean *= .85;
        g.classList.toggle('thin', b.thin0 || Math.hypot(x - b.x, y - b.y) < 38 * bs);
        const by = b.y + (calm ? 0 : Math.sin(t / 480) * .9) * bs;
        const dxT = x - b.x, dyT = y - (by + 6 * bs), distT = Math.hypot(dxT, dyT);
        if (distT > 14) { b.dirX = dxT / distT; b.dirY = dyT / distT; }
        const ux = b.dirX, uy = b.dirY;
        const rightArm = b.rightArm ? ux > .12 : ux > .28; b.rightArm = rightArm;
        const sideX = rightArm ? 1 : -1;
        const h = b.pose === 'look' ? clamp(ux * 48, -46, 38) : -6, w = rightArm ? (b.pose === 'look' ? 12 : 6) : (b.pose === 'look' ? -16 : -10);
        const h0 = b.head; b.head += (h - b.head) * lp(130); b.body += (w - b.body) * lp(210); g._turn(b.head, b.body, rightArm);
        const by2 = b.y + (Math.min(2.2, Math.abs(b.head - h0) * .28) + (calm ? 0 : Math.sin(t / 480) * .9)) * bs;
        g.lastChild.setAttribute('transform', `translate(${b.x.toFixed(1)} ${by2.toFixed(1)}) rotate(${b.lean.toFixed(1)}) scale(${bs.toFixed(3)})`);

        // 뻗은 손의 자리: 몸·얼굴을 가리지 않고 대상 방향으로 팔을 뻗는다 (+ 짚을 때 톡 가리키는 손짓)
        const nu = b.nudged ? clamp((t - b.nudged) / 240, 0, 1) : 1;
        const push = nu < 1 ? Math.sin(nu * Math.PI) * 5.5 * bs : 0;
        const lat = Math.abs(ux) < .55 ? sideX * (.55 - Math.abs(ux)) * 26 * bs : 0;
        const reachH = Math.min(31 * bs, Math.max(18 * bs, distT - 34 * bs)) + push;
        const hxT = b.x + ux * reachH + lat, hyT = by2 + 6 * bs + uy * reachH;
        if (b.hx == null) { b.hx = hxT; b.hy = hyT; } else { const hk = lp(90); b.hx += (hxT - b.hx) * hk; b.hy += (hyT - b.hy) * hk; }

        // 손에 든 연필: 손(b.hx, b.hy)이 연필 허리를 쥐고, 연필 끝이 대상(x, y)을 정확히 향한다
        const pdx = x - b.hx, pdy = y - b.hy, pDist = Math.hypot(pdx, pdy) || 1;
        const wantDeg = Math.atan2(pdy, pdx) * 180 / Math.PI + 180;
        if (b.aimDeg == null) b.aimDeg = -38;
        const dDeg = ((wantDeg - b.aimDeg + 540) % 360) - 180;
        b.aimDeg += dDeg * lp(85);
        const rad = b.aimDeg * Math.PI / 180, gripDist = Math.min(34 * bs, Math.max(14 * bs, pDist - 6));
        const tipX = b.hx - Math.cos(rad) * gripDist, tipY = b.hy - Math.sin(rad) * gripDist;
        pen.style.transform = `translate(${tipX.toFixed(1)}px,${tipY.toFixed(1)}px) scale(${bs.toFixed(3)})`;
        if (bob) bob.style.rotate = `${b.aimDeg.toFixed(1)}deg`;
        b.visPen = [tipX, tipY, bs];

        // 팔: 어깨에서 연필을 쥔 손(b.hx, b.hy)까지 자연스럽게 뻗는다
        const r = b.lean * Math.PI / 180, q = sideX * 7 * Math.cos(b.body * Math.PI / 180);
        const sx = b.x + bs * (q * Math.cos(r) - 11 * Math.sin(r)), sy = by2 + bs * (11 * Math.cos(r) + q * Math.sin(r));
        const adx = b.hx - sx, ady = b.hy - sy, an = Math.hypot(adx, ady) || 1, ax = adx / an, ay = ady / an;
        const ex = b.hx + ax * 3.5 * bs, ey = b.hy + ay * 3.5 * bs;
        const F = (d, e) => (sx + (ex - sx) * d - ay * e * bs).toFixed(1) + ' ' + (sy + (ey - sy) * d + ax * e * bs).toFixed(1), limb = g.firstChild; limb.style.strokeWidth = 1.35 * bs;
        limb.setAttribute('d', `M${F(0, -1.5)}C${F(.3, -5)} ${F(.75, -5)} ${F(.96, -2.6)}C${F(1.04, -1)} ${F(1.04, 1)} ${F(.96, 2.6)}C${F(.75, 3.6)} ${F(.3, 3.6)} ${F(0, 1.5)}z`);
        return;
      }

      // 쓸 때·쉴 때(!aim): 연필을 들고 따라가며 쓴다
      b.aimDeg = null; b.aimX = null; b.aimY = null; b.hx = null; b.hy = null; b.rightArm = false; b.nudged = 0;
      if (bob?.style.rotate) bob.style.removeProperty('rotate');
      b.bScale += (s - b.bScale) * lp(150);
      const bs = b.bScale;
      b.tilt += (-38 - b.tilt) * lp(90); const a = b.tilt * Math.PI / 180, gx = X + dx * go + Math.cos(a) * 16.6 * z, gy = Y + dy * go + Math.sin(a) * 16.6 * z;
      const destX = m ? x : X, destY = m ? y : Y, want0 = destX + seat[0] * s, tx = clamp(want0, v[0] + 20 * s, Math.max(v[0] + 20 * s, v[2] - 20 * s)), ty = destY + seat[1] * s + clamp(want0 - tx, 0, Math.max(0, 40 - seat[1]) * s);
      if (first) { b.x = tx; b.y = ty; b.bScale = s; }
      const o = b.x; b.x += (tx - b.x) * k; b.y += (ty - b.y) * k;
      const far = Math.hypot(b.x - tx, b.y - ty), R = 18 * s; if (!m && far > R) { b.x = tx + (b.x - tx) * R / far; b.y = ty + (b.y - ty) * R / far; }
      b.lean = b.lean * .85 + clamp((b.x - o) * 1.6, -8, 8) * .15;
      const [h, w] = POSE[b.pose], h0 = b.head; b.head += (h - b.head) * lp(130); b.body += (w - b.body) * lp(210); g._turn(b.head, b.body, false);
      const by = b.y + (Math.min(2.2, Math.abs(b.head - h0) * .28) + (calm ? 0 : Math.sin(t / 480) * .9)) * bs;     // 둥실둥실
      g.lastChild.setAttribute('transform', `translate(${b.x.toFixed(1)} ${by.toFixed(1)}) rotate(${b.lean.toFixed(1)}) scale(${bs.toFixed(3)})`);
      b.visPen = [X, Y, z];
      // 팔: 어깨에서 연필 쥔 자리까지
      const r = b.lean * Math.PI / 180, q = -7 * Math.cos(b.body * Math.PI / 180), sx = b.x + bs * (q * Math.cos(r) - 11 * Math.sin(r)), sy = by + bs * (11 * Math.cos(r) + q * Math.sin(r));
      const rawDx = gx - sx, rawDy = gy - sy, rawN = Math.hypot(rawDx, rawDy) || 1;
      const cap = m ? Math.min(rawN, 46 * bs) : Math.min(rawN, 68 * bs);
      const ax = rawDx / rawN, ay = rawDy / rawN, ex = sx + ax * (cap + 3.5 * bs), ey = sy + ay * (cap + 3.5 * bs);
      const F = (d, e) => (sx + (ex - sx) * d - ay * e * bs).toFixed(1) + ' ' + (sy + (ey - sy) * d + ax * e * bs).toFixed(1), limb = g.firstChild; limb.style.strokeWidth = 1.35 * bs;
      limb.setAttribute('d', `M${F(0, -1.5)}C${F(.3, -5)} ${F(.75, -5)} ${F(.96, -2.6)}C${F(1.04, -1)} ${F(1.04, 1)} ${F(.96, 2.6)}C${F(.75, 3.6)} ${F(.3, 3.6)} ${F(0, 1.5)}z`);
    }
    const covers = () => !!b && !alone() && hides(b.x, b.y, size(H.pen()[2]), H.boxes(null)) > .1;
    return { join, stand, aside, covers, easy, penAt, nudge };
  }

  // ── 4. 채팅의 로봇
  let timed = '', timer = 0, nap = 0, asleep = false, talking = false, seen = new WeakSet();
  const log = () => doc.getElementById('log');
  function face() {
    const L = log(); if (!L) return; const all = L.querySelectorAll(':scope > .msg.tutor'), last = all[all.length - 1];
    for (const m of all) {
      let v = m.querySelector(':scope > .bot'); if (!v) { m.insertAdjacentHTML('afterbegin', `<svg class="bot" viewBox="-20 40 1260 1590" aria-hidden="true"><g class="rb sm">${chat}</g></svg>`); v = m.firstChild; v.onclick = () => m === last && mood('wave', 2600); }
      const live = m === last && !m.nextElementSibling?.matches('.msg'), wait = live && m.querySelector(':scope > .status:not(.err, .again)');
      const now = timed || (wait ? 'think' : talking ? 'talk' : 'idle');
      if (live && now !== 'idle') { clearTimeout(nap); nap = 0; asleep = false; } else if (live && !nap) nap = setTimeout(() => { asleep = true; face(); }, 20000);     // 한참 할 일이 없으면 가만히 (배터리)
      const c = 'bot' + (live && !asleep ? ' live ' + now : ''); if (v.getAttribute('class') !== c) v.setAttribute('class', c);
    }
    if (last && all.length === 1 && !seen.has(last)) { seen.add(last); if (last.querySelector(':scope > .status')) mood('wave', 1800); }     // 수업의 첫 답: 손부터 흔든다
  }
  function mood(name, ms) { timed = name; clearTimeout(timer); timer = setTimeout(() => { timed = ''; face(); }, ms); face(); }
  function talk(on) { talking = on; doc.body.classList.toggle('bot-talk', on); face(); }
  function mountHero() {
    const slot = doc.querySelector('#hello .mark');
    if (!slot || slot.querySelector('.hero-bot')) return;
    slot.innerHTML = `<svg class="hero-bot live wave" viewBox="-20 40 1260 1590" role="img" aria-label="드로터 AI 튜터 로봇"><g class="rb">${chat}</g></svg>`;
    const svg = slot.firstElementChild;
    let ht = 0, flip = false;
    const setHero = (state, ms = 0) => {
      clearTimeout(ht);
      svg.setAttribute('class', 'hero-bot live ' + state);
      if (ms > 0) ht = setTimeout(() => {
        const msg = doc.getElementById('msg');
        svg.setAttribute('class', 'hero-bot live ' + (msg?.value?.trim() ? 'think' : 'idle'));
      }, ms);
    };
    // 첫 인사 후 자연스럽게 대기 모션으로 전환
    setHero('wave', 2600);
    // 클릭하면 손 흔들기 ↔ 신나게 점프 번갈아 반응
    svg.onclick = () => { flip = !flip; setHero(flip ? 'cheer' : 'wave', 2400); };
    // 질문 입력을 시작하면 호기심 있게 생각하는 표정으로 반응
    const msg = doc.getElementById('msg');
    if (msg) {
      msg.addEventListener('input', () => {
        if (!doc.body.classList.contains('fresh')) return;
        const hasText = !!msg.value.trim();
        if (hasText && !svg.classList.contains('think')) setHero('think');
        else if (!hasText && svg.classList.contains('think')) setHero('idle');
      });
    }
    // 새 수업 화면으로 돌아올 때마다 다시 반갑게 인사
    new MutationObserver(() => {
      if (doc.body.classList.contains('fresh')) setHero('wave', 2400);
    }).observe(doc.body, { attributes: true, attributeFilter: ['class'] });
  }
  const bind = () => { mountHero(); const L = log(); if (L) { new MutationObserver(face).observe(L, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] }); face(); } };
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', bind); else bind();
  return { ...pure, helper, mood, talk };
});
