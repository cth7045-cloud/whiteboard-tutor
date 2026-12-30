// 프로그램이 회원 계정으로 AI와 목소리를 자동으로 돌리는 것을 막는다 (2026-12-31 사용자 결정: 횟수 상한을 두지 않고 자동 프로그램만 막기).
// 사람이 쓰는 화면에는 걸리지 않게 넉넉히 잡고, 걸려도 잠깐 뒤 저절로 풀린다. 하루·한 달 횟수는 세지 않는다. 한 계정을 여러 기기에서 여러 명이 함께 써도 된다.
// 화면(index.html의 window.fetch)은 열릴 때 '화면 표'를 하나 받아 질문과 목소리 요청에 붙이고, 사람이 누르거나 쓴 횟수를 함께 알린다.
import { randomBytes } from 'node:crypto';

// [한꺼번에 쓸 수 있는 만큼, 1분에 다시 차는 만큼]. page는 화면 하나, who는 계정 하나(여러 화면을 더한 것)
export const PACE = {
  ask: { page: [[30, 12], [400, 6]], who: [[200, 60], [2000, 20]] },
  voice: { page: [[200, 90]], who: [[1000, 240]] },
  open: [[40, 2]], openFine: 8,          // openFine: 자동으로 보여 멈춘 화면이 있으면 새 화면 표가 그만큼 준다
  live: { page: 6, who: 40 },             // 한꺼번에 답을 받는 수
  still: 25,                              // 사람 손이 한 번도 안 닿은 채 이어진 질문 (한 질문은 자동 이어 받기까지 많아야 5번)
  rush: 25, breath: 1500, rest: 60_000,   // 답이 끝나자마자(breath 안에) 쉬지 않고 이어진 질문 → rest 동안 쉼
};
const BROWSER = /^Mozilla\/5\.0 /, ROBOT = /HeadlessChrome|PhantomJS/i;

// 이 사이트의 화면에서 브라우저가 보낸 요청인지 (다른 곳에서 만든 요청은 이 머리말이 없거나 다르다. 진짜 브라우저의 이름은 모두 Mozilla/5.0으로 시작한다)
export function fromScreen(req) {
  const h = req.headers, ua = String(h['user-agent'] || '');
  let same = h['sec-fetch-site'] === 'same-origin';
  if (!same && !h['sec-fetch-site']) { try { same = new URL(h.origin).host === h.host; } catch { } }   // 예전 브라우저는 origin만 보낸다
  return same && BROWSER.test(ua) && !ROBOT.test(ua);
}

export function pageGuard({ pace = PACE, now = Date.now } = {}) {
  const pages = new Map(), people = new Map();
  const jars = list => list.map(([size, fill]) => ({ size, fill: fill / 60_000, n: size, at: now() }));
  // 모든 통에 남아 있으면 덜어 내고 0, 하나라도 모자라면 그대로 두고 기다릴 시간(ms)
  const take = (list, cost = 1) => {
    const t = now(); let wait = 0;
    for (const j of list) { j.n = Math.min(j.size, j.n + (t - j.at) * j.fill); j.at = t; if (j.n < cost) wait = Math.max(wait, (cost - j.n) / j.fill); }
    if (!wait) for (const j of list) j.n -= cost;
    return Math.ceil(wait);
  };
  const give = (list, cost) => { for (const j of list) j.n = Math.min(j.size, j.n + cost); };
  const tidy = (m, max, idle) => { if (m.size < max) return; const t = now(); for (const [k, v] of m) if (!v.live && t - v.seen > idle) m.delete(k); while (m.size >= max) m.delete(m.keys().next().value); };
  const person = uid => {
    let w = people.get(uid);
    if (!w) { tidy(people, 5000, 3 * 3600_000); people.set(uid, w = { ask: jars(pace.ask.who), voice: jars(pace.voice.who), open: jars(pace.open), live: 0 }); }
    w.seen = now();
    return w;
  };
  const no = (stop, wait = 0) => ({ stop, wait });
  const rest = (p, w, why) => { give(w.open, -pace.openFine); return no(why, Math.max(1000, (p.until || 0) - now())); };
  return {
    // 화면 표 하나. driver: 자동으로 움직이는 브라우저라고 브라우저 스스로 알린 것
    open(uid, { driver = false } = {}) {
      const w = person(uid), wait = take(w.open);
      if (wait) return no('slow', wait);
      tidy(pages, 20_000, 3 * 3600_000);
      const id = randomBytes(15).toString('base64url');
      pages.set(id, { uid, driver, ask: jars(pace.ask.page), voice: jars(pace.voice.page), live: 0, doneAt: -Infinity, still: 0, rush: 0, until: 0, seen: now() });
      return { id };
    },
    // 질문 하나. hand: 앞 질문 뒤로 사람이 누르거나 쓴 횟수(모르면 null). 괜찮으면 { done }을 주고, 답이 끝나면 done()을 부른다
    ask(uid, id, hand = null) {
      const w = person(uid), p = pages.get(id), t = now();
      if (p && p.uid === uid) {
        p.seen = t;
        if (p.driver) return no('driver');
        if (p.until > t) return no('robot', p.until - t);
        if (hand > 0) p.still = 0; else if (hand === 0 && ++p.still > pace.still) return rest(p, w, 'still');
        if (p.live || t - p.doneAt < pace.breath) p.rush++; else p.rush = 0;
        if (p.rush > pace.rush) { p.rush = pace.rush - 10; p.until = t + pace.rest; return rest(p, w, 'robot'); }
      } else if (id !== undefined) return no('page');
      if ((p?.live ?? 0) >= pace.live.page || w.live >= pace.live.who) return no('slow', 3000);
      const wait = take([...(p?.ask ?? []), ...w.ask]);
      if (wait) return no('slow', wait);
      if (p) p.live++;
      w.live++;
      let open = true;
      return { done() { if (!open) return; open = false; w.live--; if (p) { p.live--; p.doneAt = now(); } } };
    },
    // 목소리 한 토막(130자마다 하나로 셈). 이미 만들어 둔 소리였으면 back()으로 돌려받는다
    voice(uid, id, chars = 0) {
      const w = person(uid), p = pages.get(id), cost = Math.max(1, Math.ceil(chars / 130));
      if (p && p.uid === uid) { p.seen = now(); if (p.driver) return no('driver'); } else if (id !== undefined) return no('page');
      const list = [...(p?.voice ?? []), ...w.voice], wait = take(list, cost);
      return wait ? no('slow', wait) : { back: () => give(list, cost) };
    },
    size: () => [pages.size, people.size],
  };
}
