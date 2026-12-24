// 사진·PDF 속 인쇄된 그림(도형·그래프)에서 꼭짓점·교점·끝점을 찾아 번호를 붙인다.
// AI가 좌표를 눈대중으로 맞히면 표시가 옆으로 빗나간다 → 화면이 점을 먼저 정확히 찾아 번호를 매겨 보내고,
// AI는 "A는 3번 점"처럼 번호만 고른다. 그러면 덧그리는 선이 인쇄된 꼭짓점에 딱 맞는다.
// 화면(브라우저)과 시험(Node) 양쪽에서 쓰도록 픽셀 배열만 받는다. 외부 라이브러리 없음.
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make(); else root.FigScan = make();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ── 1. 잉크만 남기기: 종이 색·그림자가 있어도 되게 둘레 평균보다 확실히 어두운 점만
  function inkMask(img) {
    const { data, width: w, height: h } = img, n = w * h;
    const v = new Uint8Array(n);
    // 색 선도 잡히게 세 색 중 가장 어두운 값을 많이 본다
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      const r = data[p], g = data[p + 1], b = data[p + 2];
      v[i] = (Math.min(r, g, b) * 2 + (r + g + b) / 3) / 3;
    }
    const W1 = w + 1, sum = new Float64Array(W1 * (h + 1));
    for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += v[y * w + x]; sum[(y + 1) * W1 + x + 1] = sum[y * W1 + x + 1] + row; } }
    const R = Math.max(12, Math.round(Math.max(w, h) / 60)), m = new Uint8Array(n);
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - R), y1 = Math.min(h, y + R + 1);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - R), x1 = Math.min(w, x + R + 1);
        const mean = (sum[y1 * W1 + x1] - sum[y0 * W1 + x1] - sum[y1 * W1 + x0] + sum[y0 * W1 + x0]) / ((x1 - x0) * (y1 - y0));
        if (v[y * w + x] < mean - 26 && v[y * w + x] < mean * 0.86) m[y * w + x] = 1;
      }
    }
    return { m, v, R };
  }

  // ── 2. 이어진 덩어리
  function components(m, w, h) {
    const lab = new Int32Array(w * h), comps = [], st = [];
    for (let s = 0; s < w * h; s++) {
      if (!m[s] || lab[s]) continue;
      const id = comps.length + 1, c = { id, x0: w, y0: h, x1: 0, y1: 0, n: 0 };
      lab[s] = id; st.push(s);
      while (st.length) {
        const i = st.pop(), x = i % w, y = (i / w) | 0;
        c.n++; if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const j = yy * w + xx;
          if (m[j] && !lab[j]) { lab[j] = id; st.push(j); }
        }
      }
      c.w = c.x1 - c.x0 + 1; c.h = c.y1 - c.y0 + 1;
      comps.push(c);
    }
    return { lab, comps };
  }
  const gapOf = (a, b) => Math.hypot(Math.max(0, a.x0 - b.x1, b.x0 - a.x1), Math.max(0, a.y0 - b.y1, b.y0 - a.y1));

  // ── 3. 가늘게(뼈대): Zhang–Suen
  function thin(sub, w, h) {
    const a = sub.slice(); let changed = true, guard = 0;
    const P = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : a[y * w + x]);
    while (changed && guard++ < 60) {
      changed = false;
      for (const step of [0, 1]) {
        const del = [];
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          if (!a[y * w + x]) continue;
          const p2 = P(x, y - 1), p3 = P(x + 1, y - 1), p4 = P(x + 1, y), p5 = P(x + 1, y + 1), p6 = P(x, y + 1), p7 = P(x - 1, y + 1), p8 = P(x - 1, y), p9 = P(x - 1, y - 1);
          const B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          if (B < 2 || B > 6) continue;
          const A = (!p2 && p3) + (!p3 && p4) + (!p4 && p5) + (!p5 && p6) + (!p6 && p7) + (!p7 && p8) + (!p8 && p9) + (!p9 && p2);
          if (A !== 1) continue;
          if (step === 0 ? (p2 * p4 * p6 || p4 * p6 * p8) : (p2 * p4 * p8 || p2 * p6 * p8)) continue;
          del.push(y * w + x);
        }
        if (del.length) { changed = true; for (const i of del) a[i] = 0; }
      }
    }
    return a;
  }

  // 점들에 맞는 직선 (방향·중심)
  function fitLine(ps) {
    let mx = 0, my = 0; for (const p of ps) { mx += p[0]; my += p[1]; } mx /= ps.length; my /= ps.length;
    let xx = 0, xy = 0, yy = 0; for (const p of ps) { const dx = p[0] - mx, dy = p[1] - my; xx += dx * dx; xy += dx * dy; yy += dy * dy; }
    const t = 0.5 * Math.atan2(2 * xy, xx - yy), ux = Math.cos(t), uy = Math.sin(t);
    let err = 0; for (const p of ps) err = Math.max(err, Math.abs(-(p[0] - mx) * uy + (p[1] - my) * ux));
    return { mx, my, ux, uy, err };
  }
  function cross(a, b) {
    const d = a.ux * b.uy - a.uy * b.ux; if (Math.abs(d) < 0.2) return null;
    const t = ((b.mx - a.mx) * b.uy - (b.my - a.my) * b.ux) / d;
    return [a.mx + a.ux * t, a.my + a.uy * t];
  }

  // ── 4. 뼈대에서 끝점·교점·모서리·꼭대기 찾기
  function features(sk, w, h, S) {
    const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : sk[y * w + x]);
    const N8 = [[0, -1], [1, 0], [0, 1], [-1, 0], [1, -1], [1, 1], [-1, 1], [-1, -1]];
    const nb = i => { const x = i % w, y = (i / w) | 0, o = []; for (const [dx, dy] of N8) if (at(x + dx, y + dy)) o.push((y + dy) * w + x + dx); return o; };
    // 대각선 이웃이 직선 이웃과 붙어 있으면 한 가지로 센다
    const deg = i => { const x = i % w, y = (i / w) | 0, r = [at(x, y - 1), at(x + 1, y - 1), at(x + 1, y), at(x + 1, y + 1), at(x, y + 1), at(x - 1, y + 1), at(x - 1, y), at(x - 1, y - 1)]; let t = 0; for (let k = 0; k < 8; k++) if (!r[k] && r[(k + 1) % 8]) t++; return t; };
    const node = new Int32Array(w * h); const nodes = [];
    const isJ = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) if (sk[i] && deg(i) >= 3) isJ[i] = 1;
    // 붙어 있는 교점 점들은 하나로
    for (let i = 0; i < w * h; i++) {
      if (!isJ[i] || node[i]) continue;
      const id = nodes.length + 1, st = [i], ps = []; node[i] = id;
      while (st.length) { const j = st.pop(); ps.push(j); for (const k of nb(j)) if (isJ[k] && !node[k]) { node[k] = id; st.push(k); } }
      let sx = 0, sy = 0; for (const j of ps) { sx += j % w; sy += (j / w) | 0; }
      nodes.push({ id, kind: 'J', x: sx / ps.length, y: sy / ps.length, ps, br: [] });
    }
    for (let i = 0; i < w * h; i++) if (sk[i] && !node[i] && deg(i) <= 1) { const id = nodes.length + 1; node[i] = id; nodes.push({ id, kind: 'E', x: i % w, y: (i / w) | 0, ps: [i], br: [] }); }
    // 가지 따라가기
    const used = new Uint8Array(w * h), branches = [];
    const walk = (from, first) => {
      const path = [[from % w, (from / w) | 0], [first % w, (first / w) | 0]]; let prev = from, cur = first;
      while (!node[cur]) {
        used[cur] = 1;
        const nx = nb(cur).filter(k => k !== prev && !used[k]);
        const back = k => path.length < 5 && node[k] && node[k] === node[from];   // 막 떠난 교점으로 되돌아가지 않게
        const hit = nx.find(k => node[k] && !back(k)) ?? nx.find(k => !node[k]);
        if (hit == null) break;
        prev = cur; cur = hit; path.push([cur % w, (cur / w) | 0]);
      }
      return { path, a: node[from], b: node[cur] || 0 };
    };
    for (const nd of nodes) for (const p of nd.ps) for (const k of nb(p)) if (!node[k] && !used[k]) branches.push(walk(p, k));
    // 교점 없는 고리(원·삼각형)
    for (let i = 0; i < w * h; i++) if (sk[i] && !node[i] && !used[i]) { used[i] = 1; const n0 = nb(i).filter(k => !used[k]); if (n0.length) { const b = walk(i, n0[0]); b.loop = true; branches.push(b); } }
    const len = b => { let L = 0; for (let i = 1; i < b.path.length; i++) L += Math.hypot(b.path[i][0] - b.path[i - 1][0], b.path[i][1] - b.path[i - 1][1]); return L; };
    branches.forEach(b => { b.len = len(b); });
    // 짧은 잔가지(굵은 선을 가늘게 할 때 생기는 털)는 버린다
    const E = id => nodes[id - 1];
    const live = branches.filter(b => !(b.a && b.a === b.b && b.len < 12 * S) && !(b.len < 9 * S && ((b.a && E(b.a).kind === 'E') || (b.b && E(b.b).kind === 'E'))));
    live.forEach(b => { if (b.a) E(b.a).br.push({ b, rev: false }); if (b.b) E(b.b).br.push({ b, rev: true }); });
    // 두 선이 얕은 각도로 엇갈리면 굵기 때문에 교점이 둘로 갈라진다 → 짧은 가지로 이어진 두 교점은 하나로 합친다
    for (const b of [...live]) {
      if (!b.a || !b.b || b.a === b.b || b.len > 34 * S) continue;
      const p = E(b.a), q = E(b.b); if (p.kind !== 'J' || q.kind !== 'J' || p.dead || q.dead || p.br.length !== 3 || q.br.length !== 3) continue;
      const own = nd => nd.br.filter(x => x.b !== b).map(x => { const P = x.rev ? [...x.b.path].reverse() : x.b.path; return P.slice(Math.round(6 * S), Math.round(30 * S)); }).filter(P => P.length > 5);
      const A = own(p), B = own(q); if (A.length < 2 || B.length < 2) continue;
      // 서로 맞은편으로 곧게 이어지는 짝끼리 직선을 맞춰 만나는 자리
      const pair = (i, j) => fitLine([...A[i], ...B[j]]);
      const c1 = [pair(0, 0), pair(1, 1)], c2 = [pair(0, 1), pair(1, 0)], e1 = Math.max(c1[0].err, c1[1].err), e2 = Math.max(c2[0].err, c2[1].err);
      const c = e1 < e2 ? c1 : c2, e = Math.min(e1, e2); if (e > 9 * S) continue;
      const d = c[0].ux * c[1].uy - c[0].uy * c[1].ux; let X = (p.x + q.x) / 2, Y = (p.y + q.y) / 2;
      if (e <= 3.2 * S && Math.abs(d) > 0.03) {   // 곡선에 접하는 선(극값에서 그은 수평선)은 가운데가 곧 접점
         const t = ((c[1].mx - c[0].mx) * c[1].uy - (c[1].my - c[0].my) * c[1].ux) / d, x = c[0].mx + c[0].ux * t, y = c[0].my + c[0].uy * t; if (Math.hypot(x - X, y - Y) < b.len * 0.6 + 3) { X = x; Y = y; } }
      p.dead = q.dead = true; nodes.push({ id: -1, kind: 'X', x: X, y: Y, ps: [], br: [] });
    }
    // 접하는 자리: 곡선이 직선을 따라 살짝 겹치면 겹친 구간 양끝이 교점으로 잡힌다. 두 끝에서 모든 가지가 거의 같은 방향이면 가운데 하나로
    for (const b of live) {
      if (!b.a || !b.b || b.a === b.b || b.len < 6 * S || b.len > 48 * S) continue;
      const p = E(b.a), q = E(b.b); if (p.kind !== 'J' || q.kind !== 'J' || p.dead || q.dead) continue;
      const bx = q.x - p.x, by = q.y - p.y, bl = Math.hypot(bx, by) || 1;
      const flat = nd => nd.br.every(x => { const P = x.rev ? [...x.b.path].reverse() : x.b.path; if (x.b === b || P.length < 8) return true; const e = P[Math.min(P.length - 1, Math.round(11 * S))], dx = e[0] - nd.x, dy = e[1] - nd.y, dl = Math.hypot(dx, dy) || 1; return Math.abs(dx * bx + dy * by) / (dl * bl) > 0.74; });
      if (!flat(p) || !flat(q)) continue;
      p.dead = q.dead = true; nodes.push({ id: -1, kind: 'X', x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, ps: [], br: [], touch: true });
    }
    const out = [];
    const arm = (path, rev, i0, i1) => { const p = rev ? [...path].reverse() : path; return p.slice(i0, i1); };
    for (const nd of nodes) {
      if (nd.kind === 'E') { if (nd.br.length) out.push({ x: nd.x, y: nd.y, t: 'end', s: 2 + Math.min(1.5, nd.br[0].b.len / (80 * S)) }); continue; }
      if (nd.kind === 'X') { out.push({ x: nd.x, y: nd.y, t: nd.touch ? 'touch' : 'cross', s: 4.2 }); continue; }
      if (nd.dead || nd.br.length < 2) continue;
      // 여러 가지에 직선을 맞춰 서로 만나는 자리로 다듬는다 (굵은 선에서도 1~2칸 안으로)
      const a0 = Math.round(5 * S), a1 = Math.round(26 * S);
      const ls = nd.br.map(q => arm(q.b.path, q.rev, a0, a1)).filter(p => p.length >= 6).map(fitLine).filter(l => l.err < 2.2 * S);
      let best = null;
      for (let i = 0; i < ls.length; i++) for (let j = i + 1; j < ls.length; j++) { const c = cross(ls[i], ls[j]); if (c && Math.hypot(c[0] - nd.x, c[1] - nd.y) < 7 * S) { best = best ? [best[0] + c[0], best[1] + c[1], best[2] + 1] : [c[0], c[1], 1]; } }
      const x = best ? best[0] / best[2] : nd.x, y = best ? best[1] / best[2] : nd.y;
      // 가지가 둘뿐이고 곧게 이어지면(털이 떨어진 자리) 교점이 아니다
      if (nd.br.length === 2) {
        if (ls.length === 2) { const dot = Math.abs(ls[0].ux * ls[1].ux + ls[0].uy * ls[1].uy); if (dot > 0.9) continue; } else continue;
      }
      out.push({ x, y, t: nd.br.length === 2 ? 'corner' : 'cross', s: 4 });
    }
    for (const b of live) {
      const p = b.path, n = p.length, k = Math.max(6, Math.round(11 * S));
      if (n < k * 1.6) continue;
      const get = b.loop ? i => p[(i % n + n) % n] : i => p[Math.max(0, Math.min(n - 1, i))];
      const turn = new Float32Array(n);
      const from = b.loop ? 0 : Math.round(k * 0.7), to = b.loop ? n : n - Math.round(k * 0.7);
      const ang = (i, q) => { const o = get(i), a = get(i - q), c = get(i + q); const u = [o[0] - a[0], o[1] - a[1]], v = [c[0] - o[0], c[1] - o[1]]; const d = Math.hypot(...u) * Math.hypot(...v); return d ? Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / d))) : 0; };
      for (let i = from; i < to; i++) turn[i] = ang(i, k);
      const taken = [];
      const idx = [...turn.keys()].filter(i => turn[i] > 0.52).sort((i, j) => turn[j] - turn[i]);
      for (const i of idx) {
        if (taken.some(j => Math.min(Math.abs(i - j), b.loop ? n - Math.abs(i - j) : 1e9) < k * 1.4)) continue;
        taken.push(i);
        // 곡선은 넓게 봐도 좁게 봐도 조금씩 휘고, 모서리는 좁게 봐도 확 꺾인다
        const sharp = Math.max(ang(i, Math.max(3, Math.round(k * 0.5))), ang(i - 1, Math.max(3, Math.round(k * 0.5))), ang(i + 1, Math.max(3, Math.round(k * 0.5))));
        const L1 = [], L2 = []; for (let q = 4; q <= Math.round(20 * S); q++) { if (b.loop || i - q >= 0) L1.push(get(i - q)); if (b.loop || i + q < n) L2.push(get(i + q)); }
        if (L1.length < 5 || L2.length < 5) continue;
        const l1 = fitLine(L1), l2 = fitLine(L2);
        if (sharp < turn[i] * 0.68 || l1.err > 2 * S || l2.err > 2 * S) continue;
        const c = cross(l1, l2) || get(i);
        if (Math.hypot(c[0] - get(i)[0], c[1] - get(i)[1]) > 8 * S) continue;
        out.push({ x: c[0], y: c[1], t: 'corner', s: 5 });
      }
      // 곡선의 꼭대기·골 (포물선 꼭짓점, 극대·극소)
      if (fitLine(p).err > 6 * S) {
        const R = Math.round(16 * S);
        let i = R;
        while (i < n - R) {
          const y = p[i][1]; let up = true, dn = true;
          for (let q = 1; q <= R; q++) { if (p[i - q][1] < y || p[i + q][1] < y) up = false; if (p[i - q][1] > y || p[i + q][1] > y) dn = false; }
          if (up || dn) {
            // 같은 높이로 평평한 가운데
            let a = i, z = i; while (a > 0 && p[a - 1][1] === y) a--; while (z < n - 1 && p[z + 1][1] === y) z++;
            const l = Math.abs(p[Math.max(0, i - R)][1] - y), r = Math.abs(p[Math.min(n - 1, i + R)][1] - y);
            if (l >= 1.4 * S && r >= 1.4 * S && z - a < R * 1.7) {
              // 포물선을 맞춰 꼭짓점을 칸보다 곱게
              const g = p.slice(Math.max(0, i - R), i + R + 1); let sx = 0; for (const q of g) sx += q[0]; const mx = sx / g.length;
              let s4 = 0, s3 = 0, s2 = 0, s1 = 0, s0 = g.length, t2 = 0, t1 = 0, t0 = 0;
              for (const q of g) { const u = q[0] - mx; s4 += u ** 4; s3 += u ** 3; s2 += u * u; s1 += u; t2 += u * u * q[1]; t1 += u * q[1]; t0 += q[1]; }
              const det = (a1, b1, c1, a2, b2, c2, a3, b3, c3) => a1 * (b2 * c3 - b3 * c2) - b1 * (a2 * c3 - a3 * c2) + c1 * (a2 * b3 - a3 * b2);
              const D = det(s4, s3, s2, s3, s2, s1, s2, s1, s0);
              let X = (p[a][0] + p[z][0]) / 2, Y = y;
              if (Math.abs(D) > 1e-6) { const A = det(t2, s3, s2, t1, s2, s1, t0, s1, s0) / D, B = det(s4, t2, s2, s3, t1, s1, s2, t0, s0) / D, C = det(s4, s3, t2, s3, s2, t1, s2, s1, t0) / D; const vx = -B / (2 * A); if (Math.abs(A) > 1e-5 && Math.abs(vx + mx - X) < 6 * S) { X = vx + mx; Y = C - B * B / (4 * A); } }
              out.push({ x: X, y: Y, t: up ? 'top' : 'bottom', s: 4.5 });
              i = z + R; continue;
            }
          }
          i++;
        }
      }
    }
    return { out, branches: live };
  }

  // 원이 있으면 중심을 계산해 넣는다 (인쇄된 점이 없어도 "중심 O"를 쓸 수 있게)
  function circles(branches, S) {
    const pts = []; for (const b of branches) for (let i = 0; i < b.path.length; i += 2) pts.push(b.path[i]);
    const found = []; if (pts.length < 40) return found;
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let pool = pts;
    for (let round = 0; round < 3 && pool.length > 60; round++) {
      let best = null;
      for (let it = 0; it < 500; it++) {
        const [a, b, c] = [0, 0, 0].map(() => pool[(rnd() * pool.length) | 0]);
        const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1])); if (Math.abs(d) < 400 * S * S) continue;
        const q = p => p[0] * p[0] + p[1] * p[1];
        const x = (q(a) * (b[1] - c[1]) + q(b) * (c[1] - a[1]) + q(c) * (a[1] - b[1])) / d, y = (q(a) * (c[0] - b[0]) + q(b) * (a[0] - c[0]) + q(c) * (b[0] - a[0])) / d;
        const r = Math.hypot(a[0] - x, a[1] - y); if (r < 28 * S || r > 420 * S) continue;
        let n = 0; const sec = new Uint8Array(36);
        for (const p of pool) if (Math.abs(Math.hypot(p[0] - x, p[1] - y) - r) < 1.8 * S) { n++; sec[((Math.atan2(p[1] - y, p[0] - x) + Math.PI) / (2 * Math.PI) * 35.99) | 0] = 1; }
        const cov = sec.reduce((s, v) => s + v, 0) / 36;
        // 우연히 스친 점들이 아니라 정말 이어진 호여야 한다: 지나는 칸마다 점이 빽빽하고, 반 바퀴 넘게 이어질 것 (점은 두 칸에 하나씩 뽑아 둠)
        if (cov < 0.46 || n < 0.4 * 2 * Math.PI * r * cov) continue;
        let run = 0, longest = 0; for (let q = 0; q < 72; q++) { if (sec[q % 36]) longest = Math.max(longest, ++run); else run = 0; }
        if (Math.min(36, longest) < 15) continue;
        if (!best || n * cov > best.sc) best = { x, y, r, sc: n * cov, cov };
      }
      if (!best) break;
      // 안쪽 점들로 한 번 더 맞춘다
      const ins = pool.filter(p => Math.abs(Math.hypot(p[0] - best.x, p[1] - best.y) - best.r) < 2.4 * S);
      let { x, y, r } = best;
      for (let k = 0; k < 12; k++) { let gx = 0, gy = 0, gr = 0; for (const p of ins) { const d = Math.hypot(p[0] - x, p[1] - y) || 1, e = d - r; gx -= e * (p[0] - x) / d; gy -= e * (p[1] - y) / d; gr -= e; } x -= gx * 1.6 / ins.length; y -= gy * 1.6 / ins.length; r -= gr / ins.length; }
      if (!found.some(f => Math.hypot(f.x - x, f.y - y) < 4 * S && Math.abs(f.r - r) < 4 * S)) found.push({ x, y, r, cov: best.cov });
      pool = pool.filter(p => Math.abs(Math.hypot(p[0] - best.x, p[1] - best.y) - best.r) >= 3 * S);
    }
    return found;
  }

  // 점선: 한 줄로 늘어선 짧은 토막들을 이어 한 직선으로 본다. 입체도형의 숨은 모서리나 점선 수선은 덩어리가 잘게 끊겨 있어서
  // 이어진 선만 보면 그 끝(예: 직육면체의 안 보이는 꼭짓점)을 통째로 놓친다
  function dashes(cand, lab, w, S) {
    const D = [];
    for (const c of cand) {
      let n = 0, sx = 0, sy = 0; const px = [];
      for (let y = c.y0; y <= c.y1; y++) for (let x = c.x0; x <= c.x1; x++) if (lab[y * w + x] === c.id) { px.push(x, y); n++; sx += x; sy += y; }
      const mx = sx / n, my = sy / n; let a = 0, b = 0, d = 0;
      for (let i = 0; i < px.length; i += 2) { const u = px[i] - mx, v = px[i + 1] - my; a += u * u; b += u * v; d += v * v; }
      const th = 0.5 * Math.atan2(2 * b, a - d), ux = Math.cos(th), uy = Math.sin(th); let lo = 0, hi = 0, wl = 0, wh = 0;
      for (let i = 0; i < px.length; i += 2) { const u = px[i] - mx, v = px[i + 1] - my, t = u * ux + v * uy, q = v * ux - u * uy; if (t < lo) lo = t; if (t > hi) hi = t; if (q < wl) wl = q; if (q > wh) wh = q; }
      const len = hi - lo + 1, wid = wh - wl + 1;
      if (len < 3 * S || wid > 7 * S || n < len * wid * 0.45) continue;
      D.push({ c, x: mx, y: my, ux, uy, len, wid, dot: len < wid * 1.7 }); // dot: 토막이 짧아 점처럼 보이는 것. 방향은 못 믿고 줄 선 모양만 본다
    }
    const lines = [], used = new Set();
    const at = (l, p) => { const u = p.x - l.x, v = p.y - l.y; return [u * l.ux + v * l.uy, Math.abs(v * l.ux - u * l.uy)]; };
    for (const seed of [...D].sort((p, q) => q.len - p.len)) {
      if (used.has(seed)) continue;
      let u0 = [seed.ux, seed.uy];
      if (seed.dot) { // 점 하나로는 방향을 모른다 → 가장 가까운 이웃 쪽으로
        const q = D.filter(p => p !== seed && !used.has(p) && Math.hypot(p.x - seed.x, p.y - seed.y) < seed.len * 3.2).sort((p, q) => Math.hypot(p.x - seed.x, p.y - seed.y) - Math.hypot(q.x - seed.x, q.y - seed.y))[0];
        if (!q) continue; const m = Math.hypot(q.x - seed.x, q.y - seed.y); u0 = [(q.x - seed.x) / m, (q.y - seed.y) / m];
      }
      const on = [seed]; let l = { x: seed.x, y: seed.y, ux: u0[0], uy: u0[1] }, lo = -seed.len / 2, hi = seed.len / 2, gap = seed.len * 1.5;
      for (let more = true; more;) {
        more = false; let best = null;
        for (const p of D) {
          if (used.has(p) || on.includes(p)) continue;
          const [t, off] = at(l, p), g = t > hi ? t - p.len / 2 - hi : t < lo ? lo - t - p.len / 2 : -1;
          if (g < 0.8 * S || g > gap || p.len > seed.len * 1.7 || p.len < seed.len * 0.35) continue;
          if (off > (1.6 + (on.length < 3 ? g * 0.09 : g * 0.03)) * S || (!p.dot && Math.abs(p.ux * l.ux + p.uy * l.uy) < (p.len < 9 * S ? 0.86 : 0.95))) continue;
          if (!best || g < best.g) best = { p, g };
        }
        if (!best) break;
        on.push(best.p); more = true;
        const f = fitLine(on.map(q => [q.x, q.y])); // 가운데들로 다시 맞춘다
        const s = f.ux * l.ux + f.uy * l.uy < 0 ? -1 : 1; l = { x: f.mx, y: f.my, ux: f.ux * s, uy: f.uy * s };
        lo = 1e9; hi = -1e9; for (const q of on) { const t = at(l, q)[0]; lo = Math.min(lo, t - q.len / 2); hi = Math.max(hi, t + q.len / 2); }
        // 실선과 엇갈리는 자리에서는 토막 하나가 실선에 붙어 사라진다 → 토막 하나 빠진 만큼은 건너뛴다
        const gs = on.map(q => at(l, q)[0]).sort((a, b) => a - b), st = gs.slice(1).map((v, i) => v - gs[i]).sort((a, b) => a - b)[(on.length - 1) >> 1]; gap = Math.max(4 * S, st * 2.3 - seed.len);
      }
      if (on.length < (seed.dot ? 7 : 4) || hi - lo < 34 * S) continue;
      for (const q of on) used.add(q);
      const ts = on.map(q => at(l, q)[0]).sort((a, b) => a - b), step = ts.slice(1).map((v, i) => v - ts[i]).sort((a, b) => a - b)[(on.length - 1) >> 1];
      lines.push({ ...l, lo, hi, step, on });
    }
    return lines;
  }
  // 점선끼리 만나는 자리와, 점선 끝이 실선에 닿는 자리
  function dashPoints(lines, ink, S) {
    const out = [], P = (l, t) => [l.x + l.ux * t, l.y + l.uy * t], near = (l, t) => (t < l.lo ? l.lo - t : t > l.hi ? t - l.hi : Math.min(t - l.lo, l.hi - t));
    for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
      const a = lines[i], b = lines[j], den = a.ux * b.uy - a.uy * b.ux; if (Math.abs(den) < 0.2) continue;
      const u = b.x - a.x, v = b.y - a.y, ta = (u * b.uy - v * b.ux) / den, tb = (u * a.uy - v * a.ux) / den, ra = a.step * 1.15 + 3 * S, rb = b.step * 1.15 + 3 * S;
      if (ta < a.lo - ra || ta > a.hi + ra || tb < b.lo - rb || tb > b.hi + rb) continue;
      const [x, y] = P(a, ta), end = near(a, ta) < ra && near(b, tb) < rb;
      out.push({ x, y, t: end ? 'corner' : 'cross', s: end ? 4.6 : 3.7 });
    }
    for (const l of lines) for (const dir of [-1, 1]) {
      const t0 = dir < 0 ? l.lo : l.hi, far = l.step * 1.9 + 3 * S; let inT = null, outT = null;
      for (let q = 1; q <= far + l.step * 1.5; q += 0.5) {
        const [x, y] = P(l, t0 + dir * q), hit = ink(Math.round(x), Math.round(y));
        if (hit) { if (inT === null) { if (q > far) break; inT = q; } outT = q; } else if (inT !== null && q - outT > 1.5) break;
      }
      if (inT === null || outT - inT > l.step * 1.4) continue;
      const [x, y] = P(l, t0 + dir * (outT - Math.min(1.2 * S, (outT - inT) / 2)));
      out.push({ x, y, t: 'cross', s: 3.8, tip: true });
    }
    // 한 꼭짓점에 점선이 셋 모이면 둘씩 만난 자리가 조금씩 다르다 → 가운데로 모은다
    const done = []; for (const p of out.sort((a, b) => b.s - a.s)) { const q = done.find(d => d.t === p.t && Math.hypot(d.x / d.k - p.x, d.y / d.k - p.y) < 9 * S); if (q) { q.x += p.x; q.y += p.y; q.k++; } else done.push({ ...p, k: 1 }); }
    return done.map(d => ({ x: d.x / d.k, y: d.y / d.k, t: d.t, s: d.s, tip: d.tip }));
  }

  const TYPE_KO = { corner: '모서리', cross: '만나는 점', end: '선 끝', top: '꼭대기', bottom: '골', center: '원의 중심', mark: '찍힌 점', touch: '닿는 점' };

  // ── 5. 한 장에서 그림들을 찾는다. img: { data(RGBA), width, height }
  // 돌려주는 값: [{ x, y, w, h (원본 칸), dots: [{ n, x, y, t }], circles }]
  function scan(img, opt = {}) {
    const w = img.width, h = img.height, { m, v, R } = inkMask(img), base = Math.min(w, h * 1.1);
    const S = Math.max(0.55, Math.min(2.2, w / 1000));
    const { lab, comps } = components(m, w, h);
    const big = c => Math.max(c.w, c.h) >= base * (opt.min || 0.1) && Math.min(c.w, c.h) >= base * 0.035;
    const small = comps.filter(c => c.n >= 4 && Math.max(c.w, c.h) < base * 0.05);
    const isBoxOrTable = c => {
      // 조건 상자·표: 가로세로 곧은 선뿐이고 안에 글자가 많다
      let edge = 0, tot = 0;
      const rowN = new Uint32Array(c.h), colN = new Uint32Array(c.w);
      for (let y = c.y0; y <= c.y1; y++) for (let x = c.x0; x <= c.x1; x++) if (lab[y * w + x] === c.id) { rowN[y - c.y0]++; colN[x - c.x0]++; tot++; }
      for (let y = c.y0; y <= c.y1; y++) for (let x = c.x0; x <= c.x1; x++) if (lab[y * w + x] === c.id && (rowN[y - c.y0] > c.w * 0.55 || colN[x - c.x0] > c.h * 0.55)) edge++;
      if (edge / tot < 0.9) return false;
      let txt = 0; for (const s of small) if (s.x0 > c.x0 && s.x1 < c.x1 && s.y0 > c.y0 && s.y1 < c.y1) txt++;
      return txt >= 12 || c.w > w * 0.8;
    };
    // 사진 가장자리에 걸린 종이 끝·책상 그림자는 그림이 아니다
    const edgeJunk = c => (c.x0 <= 2 || c.y0 <= 2 || c.x1 >= w - 3 || c.y1 >= h - 3) && (c.w > w * 0.45 || c.h > h * 0.45);
    const frame = c => {
      if (c.w < w * 0.4 && c.h < h * 0.4) return false;
      let near = 0, tot = 0; const bx = w * 0.09, by = h * 0.09;
      for (let y = c.y0; y <= c.y1; y += 2) for (let x = c.x0; x <= c.x1; x++) if (lab[y * w + x] === c.id) { tot++; if (x < bx || x > w - bx || y < by || y > h - by) near++; }
      return near > tot * 0.75 && c.n < c.w * c.h * 0.03 && small.length > 25;
    };
    // 종이 끝·그림자·색칠 경계는 한쪽만 밝고, 진짜 선은 양쪽이 다 밝다
    const D = R + 5, V = (x, y) => v[Math.max(0, Math.min(h - 1, y)) * w + Math.max(0, Math.min(w - 1, x))];
    const step = c => {
      let two = 0, tot = 0;
      for (let y = c.y0; y <= c.y1; y++) for (let x = c.x0 + (y % 3); x <= c.x1; x += 3) if (lab[y * w + x] === c.id) {
        const t = V(x, y) + 14; tot++;
        if ((V(x - D, y) > t && V(x + D, y) > t) || (V(x, y - D) > t && V(x, y + D) > t) || (V(x - 6, y) > t && V(x + 6, y) > t) || (V(x, y - 6) > t && V(x, y + 6) > t)) two++;
      }
      return two < tot * 0.45;
    };
    const junk = new Set(comps.filter(c => big(c) && (edgeJunk(c) || frame(c) || step(c))).map(c => c.id));
    const mains = comps.filter(c => big(c) && !junk.has(c.id) && !isBoxOrTable(c));
    // 가까운 큰 덩어리끼리 한 그림으로
    const regs = mains.map(c => ({ x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1, ids: [c.id] }));
    for (let again = true; again;) {
      again = false;
      for (let i = 0; i < regs.length && !again; i++) for (let j = i + 1; j < regs.length; j++) if (gapOf(regs[i], regs[j]) < base * 0.012) {
        const a = regs[i], b = regs[j]; a.x0 = Math.min(a.x0, b.x0); a.y0 = Math.min(a.y0, b.y0); a.x1 = Math.max(a.x1, b.x1); a.y1 = Math.max(a.y1, b.y1); a.ids.push(...b.ids); regs.splice(j, 1); again = true; break;
      }
    }
    const figs = [];
    for (const r of regs) {
      const core = { ...r };
      if (Math.min(core.x1 - core.x0, core.y1 - core.y0) < base * 0.09) continue;   // 납작한 것은 근호·분수선 같은 큰 수식이다
      // 이름표(A, B, 10 …)까지 품는다. 글줄(가로로 길게 이어진 글자들)은 빼려고 그림에 바짝 붙은 것만
      const near = small.filter(s => gapOf(core, s) < base * 0.03);
      for (const s of near) {
        const row = small.filter(q => q !== s && Math.abs((q.y0 + q.y1) / 2 - (s.y0 + s.y1) / 2) < base * 0.012 && gapOf(q, s) < base * 0.02 && gapOf(core, q) >= base * 0.03).length;
        if (row > 2) continue;
        r.x0 = Math.min(r.x0, s.x0); r.y0 = Math.min(r.y0, s.y0); r.x1 = Math.max(r.x1, s.x1); r.y1 = Math.max(r.y1, s.y1);
      }
      const pad = Math.round(base * 0.02);
      const X0 = Math.max(0, r.x0 - pad), Y0 = Math.max(0, r.y0 - pad), X1 = Math.min(w, r.x1 + pad + 1), Y1 = Math.min(h, r.y1 + pad + 1);
      const cw = X1 - X0, ch = Y1 - Y0, sub = new Uint8Array(cw * ch), ids = new Set(r.ids);
      // 이 그림에 속한 큰 덩어리 + 그림 안의 선 조각(글자보다 긴 것)
      for (const c of comps) if (!ids.has(c.id) && !junk.has(c.id) && c.x0 >= X0 && c.x1 < X1 && c.y0 >= Y0 && c.y1 < Y1 && Math.max(c.w, c.h) >= base * 0.05) ids.add(c.id);
      const dl = dashes(comps.filter(c => !r.ids.includes(c.id) && !junk.has(c.id) && c.x0 >= X0 && c.x1 < X1 && c.y0 >= Y0 && c.y1 < Y1 && c.n >= 6 && Math.max(c.w, c.h) < base * 0.08), lab, w, S);
      for (const l of dl) for (const q of l.on) ids.delete(q.c.id);
      let ink = 0;
      for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) if (ids.has(lab[(y + Y0) * w + x + X0])) { sub[y * cw + x] = 1; ink++; }
      if (ink / (cw * ch) > 0.33) continue;                      // 사진·로고 같은 까만 덩어리
      const { out, branches } = features(thin(sub, cw, ch), cw, ch, S);
      const cs = circles(branches, S);
      for (const c of cs) out.push({ x: c.x, y: c.y, t: 'center', s: 4.6 });
      // 그림 속 까만 동그란 점(•)도 이름 있는 점이다
      for (const s of small) if (s.x0 >= core.x0 && s.x1 <= core.x1 && s.y0 >= core.y0 && s.y1 <= core.y1 && s.w >= 3 * S && s.w < 13 * S && Math.abs(s.w - s.h) <= 2 && s.n > s.w * s.h * 0.7) out.push({ x: (s.x0 + s.x1) / 2 - X0, y: (s.y0 + s.y1) / 2 - Y0, t: 'mark', s: 4 });
      const dp = dashPoints(dl, (x, y) => x >= X0 && y >= Y0 && x < X1 && y < Y1 && sub[(y - Y0) * cw + x - X0], S);
      if (dp.length <= 14) for (const p of dp) {
        const q = { x: p.x - X0, y: p.y - Y0, t: p.t, s: p.s }; // (점이 이보다 많으면 모눈종이 같은 점선 격자라서 뺀다)
        // 접선처럼 비스듬히 닿은 자리는 뼈대가 옆으로 밀린다. 거기 닿은 점선 끝이 더 정확하다
        const o = p.tip && out.find(o => o.t === 'touch' && Math.hypot(o.x - q.x, o.y - q.y) < 13 * S && Math.hypot(o.x - q.x, o.y - q.y) > 4 * S);
        if (o) { o.x = q.x; o.y = q.y; } else out.push(q);
      }
      out.sort((a, b) => b.s - a.s);
      const keep = []; for (const p of out) if (p.x > -2 && p.y > -2 && p.x < cw + 2 && p.y < ch + 2 && !keep.some(q => Math.hypot(p.x - q.x, p.y - q.y) < 11 * S)) keep.push(p);
      if (keep.length > 36) continue;                            // 삽화처럼 점이 너무 많은 그림은 번호를 붙여도 쓸모가 없다
      const dots = keep.slice(0, 30).sort((a, b) => a.y - b.y || a.x - b.x).map((p, i) => ({ n: i + 1, x: +(p.x + X0).toFixed(1), y: +(p.y + Y0).toFixed(1), t: p.t }));
      if (dots.length < 2) continue;
      figs.push({ x: X0, y: Y0, w: cw, h: ch, core: [core.x0, core.y0, core.x1, core.y1], dots, circles: cs.map(c => ({ x: c.x + X0, y: c.y + Y0, r: c.r })), ink });
    }
    figs.sort((a, b) => b.w * b.h - a.w * a.h);
    return figs.slice(0, opt.max || 4).sort((a, b) => a.y - b.y || a.x - b.x);
  }

  // ── 글줄 찾기: 사진 속 인쇄된 글을 한 줄씩. 두 단짜리 시험지는 왼쪽 단을 다 센 뒤 오른쪽 단
  // skip: scan이 찾은 그림들(그 안의 글자는 글줄이 아니다). 돌려주는 값: [{ n, x0, y0, x1, y1, col }]
  // ponytail: 기울기를 바로잡지 않는다. 한 줄이 옆줄 높이까지 기운 사진(약 2도 넘게)에서는 줄이 섞일 수 있다
  function textLines(img, { skip = [], max = 70 } = {}) {
    const { width: w, height: h } = img, { m } = inkMask(img), all = components(m, w, h).comps.filter(c => c.n > 5 && c.h < h / 8);
    const hs = all.filter(c => c.h > 6 && c.w < c.h * 4).map(c => c.h).sort((a, b) => a - b); if (hs.length < 4) return [];
    const S = hs[Math.floor(hs.length * .72)], inFig = c => skip.some(g => { const [a, b, x, y] = g.core ?? [g.x, g.y, g.x + g.w, g.y + g.h], X = (c.x0 + c.x1) / 2, Y = (c.y0 + c.y1) / 2; return X > a - 2 && X < x + 2 && Y > b - 2 && Y < y + 2; });
    // 긴 가로·세로줄(표 테두리, 밑줄, 단 사이 선)은 글자가 아니다. 짧은 가로줄은 분수일 수 있어 둔다
    const cs = all.filter(c => c.h < S * 4.5 && c.w < S * 14 && !inFig(c)).sort((a, b) => a.y0 - b.y0), up = cs.map((_, i) => i), find = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
    for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length && cs[j].y0 < cs[i].y1 + S * .4; j++) {
      const a = cs[i], b = cs[j], oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0), ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), bar = [a, b].some(c => c.w > c.h * 5 && c.w > S * .7);
      if ((oy >= Math.min(a.h, b.h) * .45 && ox > -S * 1.5) || (ox > 0 && oy > -S * (bar ? .4 : .22))) up[find(j)] = find(i);
    }
    const box = L => { const o = { x0: w, y0: h, x1: 0, y1: 0, n: 0 }; for (const c of L) { o.x0 = Math.min(o.x0, c.x0); o.y0 = Math.min(o.y0, c.y0); o.x1 = Math.max(o.x1, c.x1); o.y1 = Math.max(o.y1, c.y1); o.n += c.n; } return o; };
    const by = new Map(); cs.forEach((c, i) => { const r = find(i); by.has(r) ? by.get(r).push(c) : by.set(r, [c]); });
    let G = [...by.values()].map(box).filter(g => g.x1 - g.x0 > S * .3 || g.y1 - g.y0 > S * .3);
    // 두 단: 가운데쯤에 거의 아무 글도 지나지 않는 세로 띠가 있고, 양쪽에 긴 글이 여럿이면
    let gut = null; for (let x = w * .3; x < w * .7; x += 3) {
      const over = G.filter(g => g.x0 < x - S * .2 && g.x1 > x + S * .2).length, L = G.filter(g => g.x1 <= x && g.x1 - g.x0 > S * 6), Rr = G.filter(g => g.x0 >= x && g.x1 - g.x0 > S * 6);
      if (over > Math.max(1, G.length * .05) || L.length < 3 || Rr.length < 3) continue;
      const room = Math.min(...G.filter(g => g.x0 >= x).map(g => g.x0)) - Math.max(...G.filter(g => g.x1 <= x).map(g => g.x1)); if (!gut || room > gut.room) gut = { x, room };
    }
    if (gut && gut.room < S * 1.2) gut = null;
    for (const g of G) g.col = gut && g.x0 >= gut.x ? 1 : 0;
    // 같은 단에서 높이가 겹치는 조각은 한 줄 (선택지 ① ② ③처럼 띄엄띄엄 있는 것도)
    G.sort((a, b) => a.y0 - b.y0); const rows = [];
    for (const g of G) { const r = rows.find(q => q.col === g.col && Math.min(q.y1, g.y1) - Math.max(q.y0, g.y0) > Math.min(q.y1 - q.y0, g.y1 - g.y0) * .5); if (r) Object.assign(r, box([r, g]), { col: r.col }); else rows.push({ ...g }); }
    return rows.filter(r => r.y1 - r.y0 > S * .45 && r.x1 - r.x0 > S * .8).sort((a, b) => a.col - b.col || a.y0 - b.y0).slice(0, max).map((r, i) => ({ n: i + 1, x0: r.x0, y0: r.y0, x1: r.x1 + 1, y1: r.y1 + 1, col: r.col }));
  }
  // 한 줄에서 잉크가 없는 세로 틈 [[시작, 끝]…]
  function gapsOf(m, w, { x0, y0, x1, y1 }) {
    const out = []; let a = null;
    for (let x = Math.max(0, Math.floor(x0)); x <= x1; x++) { let on = 0; for (let y = Math.max(0, Math.floor(y0)); y < y1; y++) if (m[y * w + x]) { on = 1; break; } if (!on) a ??= x; else if (a != null) { if (x - a >= Math.max(2, (y1 - y0) * .08)) out.push([a, x]); a = null; } }
    return out;
  }
  // 줄마다 왼쪽에 번호를 붙인다 (AI에게만 보여 주는 그림). 왼쪽 여백 pad만큼 종이를 넓혀 둔 그림에 그린다
  function tagLines(ctx, lines, pad = 0) {
    ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#e6007e'; ctx.strokeStyle = '#e6007e'; ctx.lineWidth = 1.5;
    for (const l of lines) { const y = (l.y0 + l.y1) / 2, r = 13, x = Math.max(r + 2, l.x0 + pad - r - 6); ctx.font = `bold ${l.n > 9 ? 15 : 17}px Arial, sans-serif`; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.stroke(); ctx.fillStyle = '#e6007e'; ctx.fillText(String(l.n), x, y + .5); }
    ctx.restore();
  }

  // ── 화면용 도구 (canvas) ────────────────────────────────────────────────────────
  // 사진 종이를 스캔한 것처럼 하얗게: 종이 밝기를 완만한 곡면(2차식)으로 맞춰 나눈다. 색칠된 부분은 종이보다 어두우니 그대로 남는다
  function whiten(img) {
    const { width: w, height: h, data: d } = img, B = Math.max(10, Math.round(Math.max(w, h) / 36)), blk = [];
    for (let y0 = 0; y0 < h; y0 += B) for (let x0 = 0; x0 < w; x0 += B) {
      const px = []; for (let y = y0; y < Math.min(h, y0 + B); y += 2) for (let x = x0; x < Math.min(w, x0 + B); x += 2) { const i = (y * w + x) * 4; px.push([d[i] + d[i + 1] + d[i + 2], i]); }
      px.sort((a, b) => a[0] - b[0]); const q = px[Math.floor(px.length * .75)], X = (x0 + B / 2) / w * 2 - 1, Y = (y0 + B / 2) / h * 2 - 1; blk.push({ s: q[0], c: [d[q[1]], d[q[1] + 1], d[q[1] + 2]], b: [1, X, Y, X * X, X * Y, Y * Y] });
    }
    const solve = (set, val) => { // 최소제곱 6×6
      const A = Array.from({ length: 6 }, () => new Float64Array(7)); for (const k of set) { const v = val(k); for (let i = 0; i < 6; i++) { for (let j = 0; j < 6; j++) A[i][j] += k.b[i] * k.b[j]; A[i][6] += k.b[i] * v; } }
      for (let i = 0; i < 6; i++) A[i][i] += 1e-3 * set.length;
      for (let i = 0; i < 6; i++) { let p = i; for (let r = i + 1; r < 6; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r; [A[i], A[p]] = [A[p], A[i]]; for (let r = 0; r < 6; r++) if (r !== i) { const f = A[r][i] / A[i][i]; for (let c = i; c < 7; c++) A[r][c] -= f * A[i][c]; } }
      return A.map((r, i) => r[6] / r[i]);
    };
    const top = blk.map(k => k.s).sort((a, b) => a - b), lim = top[Math.floor(top.length * .5)];
    let set = blk.filter(k => k.s >= lim - 90); if (set.length < 12) set = blk;
    for (let it = 0; it < 5; it++) { const f = solve(set, k => k.s), on = blk.filter(k => { const e = k.s - k.b.reduce((t, v, i) => t + v * f[i], 0); return e > -18 && e < 90; }); if (on.length < 12 || on.length === set.length) break; set = on; }
    const F = [0, 1, 2].map(c => solve(set, k => k.c[c]));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, X = x / w * 2 - 1, Y = y / h * 2 - 1;
      for (let c = 0; c < 3; c++) { const f = F[c], bg = f[0] + f[1] * X + f[2] * Y + f[3] * X * X + f[4] * X * Y + f[5] * Y * Y; let v = d[i + c] * 255 / Math.max(50, bg); v = (v - 30) * 255 / 212; d[i + c] = v < 0 ? 0 : v > 255 ? 255 : v; }
    }
    return img;
  }
  // 흰 종이를 투명하게 (선·글자·색칠만 남긴다)
  function clear(cv) {
    const ctx = cv.getContext('2d'), im = ctx.getImageData(0, 0, cv.width, cv.height), d = im.data;
    for (let i = 0; i < d.length; i += 4) { const a = 255 - Math.min(d[i], d[i + 1], d[i + 2]); if (a < 10) { d[i + 3] = 0; continue; } for (let c = 0; c < 3; c++) d[i + c] = Math.max(0, 255 - (255 - d[i + c]) * 255 / a); d[i + 3] = a; }
    ctx.putImageData(im, 0, 0);
    return cv;
  }
  // 찾은 점마다 번호표를 붙인다 (AI에게만 보여 주는 그림). 번호표는 인쇄된 글자·선을 덜 가리는 쪽에
  function tag(ctx, dots, k = 1) {
    const W = ctx.canvas.width, H = ctx.canvas.height, im = ctx.getImageData(0, 0, W, H).data, r = 11 * k, put = [];
    const dark = (x, y) => { let n = 0, t = 0; for (let b = -r; b <= r; b += 2) for (let a = -r; a <= r; a += 2) { const X = Math.round(x + a), Y = Math.round(y + b); if (X < 0 || Y < 0 || X >= W || Y >= H) { n += 2; t++; continue; } t++; const i = (Y * W + X) * 4; if (im[i] + im[i + 1] + im[i + 2] < 480) n++; } return n / t; };
    ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `bold ${Math.round(15 * k)}px Arial, sans-serif`; ctx.lineWidth = 1.6 * k;
    for (const d of dots) {
      let best = null;
      for (const R of [18, 27, 38]) for (let i = 0; i < 12; i++) {
        const a = i * Math.PI / 6 - Math.PI / 4, x = d.x + R * k * Math.cos(a), y = d.y + R * k * Math.sin(a); let c = dark(x, y) * 60 + R * .25;
        for (const q of put) { const g = Math.hypot(q[0] - x, q[1] - y); if (g < 2.1 * r) c += 60; } for (const q of dots) if (q !== d && Math.hypot(q.x - x, q.y - y) < r + 5 * k) c += 25;
        if (!best || c < best.c) best = { c, x, y };
      }
      put.push([best.x, best.y]);
      ctx.strokeStyle = ctx.fillStyle = '#e6007e'; ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(best.x, best.y); ctx.stroke();
      ctx.beginPath(); ctx.arc(d.x, d.y, 3.6 * k, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(best.x, best.y, r, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); ctx.stroke(); ctx.fillStyle = '#e6007e'; ctx.fillText(String(d.n), best.x, best.y + .5 * k);
    }
    ctx.restore();
  }

  return { scan, inkMask, whiten, clear, tag, textLines, gapsOf, tagLines, TYPE_KO };
});
