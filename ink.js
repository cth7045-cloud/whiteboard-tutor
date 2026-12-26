// Samsung Notes / GoodNotes-Grade Vector Ink Engine for Study Overlay Mode
(function () {
  const PEN_COLORS = [
    { id: "ink", hex: "#1e293b", label: "검정" },
    { id: "white", hex: "#f8fafc", label: "분필 흰색" },
    { id: "red", hex: "#dc2626", label: "빨강" },
    { id: "blue", hex: "#2563eb", label: "파랑" },
    { id: "green", hex: "#16a34a", label: "초록" },
    { id: "purple", hex: "#7c3aed", label: "보라" },
    { id: "orange", hex: "#ea580c", label: "주황" },
    { id: "yellow", hex: "#fde047", label: "노랑" },
  ];

  const HIGHLIGHTER_COLORS = [
    { id: "hl-yellow", hex: "#fef08a", label: "노랑" },
    { id: "hl-mint", hex: "#a7f3d0", label: "민트" },
    { id: "hl-pink", hex: "#fbcfe8", label: "핑크" },
    { id: "hl-sky", hex: "#bae6fd", label: "하늘" },
  ];

  const TOOL_WIDTH_SPEC = {
    fountain:      { min: 0.5, max: 12, step: 0.1, nudge: 0.2, def: 3.2, presets: { s: 1.4, m: 3.2, l: 5.8 } },
    pen:           { min: 0.5, max: 12, step: 0.1, nudge: 0.2, def: 2.8, presets: { s: 1.2, m: 2.8, l: 5.2 } },
    highlighter:   { min: 6,   max: 48, step: 1,   nudge: 2,   def: 22,  presets: { s: 14,  m: 22,  l: 34  } },
    area_eraser:   { min: 6,   max: 48, step: 1,   nudge: 2,   def: 18,  presets: { s: 10,  m: 18,  l: 32  } },
    stroke_eraser: { min: 6,   max: 32, step: 1,   nudge: 2,   def: 15,  presets: { s: 10,  m: 15,  l: 24  } },
  };
  const SIZE_PRESETS = {
    s: { pen: 1.2, fountain: 1.4, highlighter: 14, area_eraser: 10, stroke_eraser: 10 },
    m: { pen: 2.8, fountain: 3.2, highlighter: 22, area_eraser: 18, stroke_eraser: 15 },
    l: { pen: 5.2, fountain: 5.8, highlighter: 34, area_eraser: 32, stroke_eraser: 24 },
  };

  // 화면 해상도(태블릿·폰은 2~3배)에 맞춰 캔버스를 촘촘하게 만들 배율. 아주 큰 캔버스는 메모리 한도 안에서 줄인다
  const MAX_INK_PIXELS = 12e6;
  function inkCanvasScale(cssW, cssH) {
    const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
    const byArea = Math.sqrt(MAX_INK_PIXELS / Math.max(1, cssW * cssH));
    return Math.max(1, Math.min(dpr, byArea));
  }

  // S펜 옆 버튼(buttons 2) · 지우개 끝(buttons 32)을 누른 채 닿으면 지우개로 쓴다
  function isPenEraserGesture(e) {
    if (!e || e.pointerType !== "pen") return false;
    const b = Number(e.buttons) || 0;
    return (b & 2) !== 0 || (b & 32) !== 0 || e.button === 2 || e.button === 5;
  }

  // 펜 버튼으로 길게 누름·오른쪽 클릭 메뉴가 뜨지 않게: 펜이 막 닿았거나 떠 있는 동안의 contextmenu는 막는다
  let lastPenTs = 0;
  if (typeof document !== "undefined" && !window.__studyInkCtxGuard) {
    window.__studyInkCtxGuard = true;
    const mark = (e) => { if (e.pointerType === "pen") lastPenTs = performance.now(); };
    document.addEventListener("pointerdown", mark, true);
    document.addEventListener("pointermove", mark, true);
    document.addEventListener("pointerup", mark, true);
    document.addEventListener("contextmenu", (e) => {
      if (performance.now() - lastPenTs < 1200 || e.target?.closest?.("canvas")) e.preventDefault();
    }, true);
  }

  function distPt(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function pointToSegDistPx(px, py, ax, ay, bx, by) {
    const vx = bx - ax;
    const vy = by - ay;
    const lenSq = vx * vx + vy * vy;
    if (lenSq < 1e-6) return Math.hypot(px - ax, py - ay);
    const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / lenSq));
    return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
  }

  class StudyInkEngine {
    constructor(canvasEl, opts = {}) {
      this.canvas = canvasEl;
      this.ctx = canvasEl ? canvasEl.getContext("2d") : null;
      this.opts = opts;

      this.tool = "fountain"; // fountain | pen | highlighter | stroke_eraser | area_eraser (펜·마우스는 늘 이 도구로, 손가락은 화면 이동)
      this.lastDrawTool = "fountain";
      this.lastEraserTool = "stroke_eraser";   // S펜 옆 버튼을 누른 채 그을 때 쓸 지우개
      this._btnErasing = false;                // 지금 획이 펜 버튼 지우개로 지우는 중
      this.penColor = "#1e293b";   // 검정 잉크 (빨강은 AI 빨간펜 첨삭과 헷갈려서)
      this.hlColor = "#fef08a";
      this.sizePreset = "m"; // s | m | l
      this.toolWidths = {
        fountain: TOOL_WIDTH_SPEC.fountain.def,
        pen: TOOL_WIDTH_SPEC.pen.def,
        highlighter: TOOL_WIDTH_SPEC.highlighter.def,
        area_eraser: TOOL_WIDTH_SPEC.area_eraser.def,
        stroke_eraser: TOOL_WIDTH_SPEC.stroke_eraser.def,
      };

      this.pageKey = "default";
      this.pages = new Map(); // pageKey -> { strokes: [], undoStack: [], redoStack: [] }

      this.drawing = false;
      this.activePointerId = null;
      this.activePenPointerId = null;
      this.lastPenUpTs = 0;
      this.currentStroke = null;
      this.lastErased = false;
      this._pan = null;       // 손가락으로 화면 끄는 중
      this._flingRaf = 0;

      // Hold-to-snap GoodNotes shape assist
      this.snapTimer = null;
      this.snapAnchorPt = null;
      this.commitTimer = null;

      if (this.canvas) this._bindEvents();
    }

    _ensurePage(key = this.pageKey) {
      const k = String(key || "default");
      if (!this.pages.has(k)) {
        this.pages.set(k, { strokes: [], undoStack: [], redoStack: [] });
      }
      return this.pages.get(k);
    }

    _cloneStrokes(strokes) {
      return strokes.map((s) => ({
        tool: s.tool,
        color: s.color,
        baseWidth: s.baseWidth,
        refW: s.refW || undefined,
        points: s.points.map((p) => ({ x: p.x, y: p.y, p: p.p })),
        snapped: s.snapped ? { ...s.snapped } : null,
      }));
    }

    // 캔버스 크기가 바뀔 때 글씨가 화면에서 제자리에 있도록 (좌표는 캔버스 크기 대비 비율로 저장돼 있다)
    // sx = 옛 너비 / 새 너비, sy = 옛 높이 / 새 높이
    rescale(sx, sy) {
      if (sx === 1 && sy === 1) return;
      this.cancelActiveStroke();
      const fix = (list) => list.forEach((s) => {
        s.points.forEach((p) => { p.x *= sx; p.y *= sy; });
        const sn = s.snapped;
        if (sn?.kind === "ellipse") { sn.cx *= sx; sn.cy *= sy; sn.rx *= sx; sn.ry *= sy; }
        if (sn?.kind === "line") { sn.x1 *= sx; sn.x2 *= sx; sn.y1 *= sy; sn.y2 *= sy; }
      });
      for (const pg of this.pages.values()) {
        fix(pg.strokes);
        pg.undoStack.forEach(fix);
        pg.redoStack.forEach(fix);
      }
    }

    _pushUndo(pg) {
      pg.undoStack.push(this._cloneStrokes(pg.strokes));
      if (pg.undoStack.length > 40) pg.undoStack.shift();
      pg.redoStack = [];
    }

    setPage(pageKey) {
      this.cancelActiveStroke();
      this.pageKey = String(pageKey || "default");
      this._ensurePage(this.pageKey);
      this.redraw();
      this.opts.onInkChange?.();
    }

    setTool(tool) {
      this.tool = tool || "fountain";
      if (tool === "fountain" || tool === "pen" || tool === "highlighter") {
        this.lastDrawTool = tool;
      }
      if (tool === "stroke_eraser" || tool === "area_eraser") this.lastEraserTool = tool;
      this.updateCursor();
    }

    setColor(hex) {
      if (!hex) return;
      if (this.tool === "highlighter") this.hlColor = hex;
      else this.penColor = hex;
    }

    getWidth(tool = this.tool) {
      const k = TOOL_WIDTH_SPEC[tool] ? tool : "fountain";
      const spec = TOOL_WIDTH_SPEC[k];
      const v = Number(this.toolWidths?.[k]);
      return Number.isFinite(v) ? Math.max(spec.min, Math.min(spec.max, v)) : spec.def;
    }

    setWidth(width, tool = this.tool) {
      const k = TOOL_WIDTH_SPEC[tool] ? tool : "fountain";
      const spec = TOOL_WIDTH_SPEC[k];
      const raw = Number(width);
      if (!Number.isFinite(raw)) return this.getWidth(k);
      const clamped = Math.max(spec.min, Math.min(spec.max, raw));
      const rounded = spec.step < 1 ? Math.round(clamped * 10) / 10 : Math.round(clamped);
      this.toolWidths[k] = rounded;
      return rounded;
    }

    setAllWidths(map) {
      if (!map || typeof map !== "object") return;
      for (const k of Object.keys(TOOL_WIDTH_SPEC)) {
        if (map[k] != null) this.setWidth(map[k], k);
      }
    }

    setSizePreset(sz, tool = this.tool) {
      if (!SIZE_PRESETS[sz]) return;
      this.sizePreset = sz;
      const k = TOOL_WIDTH_SPEC[tool] ? tool : "fountain";
      const v = TOOL_WIDTH_SPEC[k].presets[sz];
      if (v != null) this.setWidth(v, k);
    }

    getActiveColor() {
      return this.tool === "highlighter" ? this.hlColor : this.penColor;
    }

    updateCursor() {
      if (!this.canvas) return;
      this.canvas.style.touchAction = "none";
      this.canvas.style.cursor = this.tool === "stroke_eraser" || this.tool === "area_eraser" ? "cell" : "crosshair";
    }

    // 캔버스 실제 픽셀 / 화면(CSS) 픽셀. 호스트가 canvas.width를 화면 크기 × 배율로 잡아 두면 선이 또렷해진다
    pixelRatio() {
      const c = this.canvas;
      if (!c) return 1;
      const cw = c.clientWidth;
      if (cw > 0 && c.width > 0) this._ds = Math.max(1, Math.min(4, c.width / cw));
      return this._ds || 1;
    }

    hasInk(key = this.pageKey) {
      const pg = this.pages.get(String(key || "default"));
      return !!(pg && pg.strokes.length > 0);
    }

    canUndo() {
      const pg = this._ensurePage();
      return pg.undoStack.length > 0;
    }

    canRedo() {
      const pg = this._ensurePage();
      return pg.redoStack.length > 0;
    }

    undo() {
      const pg = this._ensurePage();
      if (!pg.undoStack.length) return false;
      pg.redoStack.push(this._cloneStrokes(pg.strokes));
      pg.strokes = pg.undoStack.pop();
      this.redraw();
      this.opts.onInkChange?.();
      this._scheduleStrokeCommit();
      return true;
    }

    redo() {
      const pg = this._ensurePage();
      if (!pg.redoStack.length) return false;
      pg.undoStack.push(this._cloneStrokes(pg.strokes));
      pg.strokes = pg.redoStack.pop();
      this.redraw();
      this.opts.onInkChange?.();
      this._scheduleStrokeCommit();
      return true;
    }

    clearPage(recordUndo = true) {
      const pg = this._ensurePage();
      if (!pg.strokes.length) return;
      if (recordUndo) this._pushUndo(pg);
      pg.strokes = [];
      this.redraw();
      this.opts.onInkChange?.();
    }

    resize(cssW, cssH) {
      if (!this.canvas) return;
      const w = Math.max(320, Math.round(cssW));
      const h = Math.max(240, Math.round(cssH));
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w;
        this.canvas.height = h;
      }
      this.redraw();
    }

    cancelActiveStroke() {
      this._clearSnapTimer();
      this.drawing = false;
      this.activePointerId = null;
      this.activePenPointerId = null;
      this.currentStroke = null;
    }

    // ── 손가락 = 화면 이동. 캔버스는 touch-action:none(펜이 늘 바로 써지게)이라 스크롤을 직접 굴린다
    _scroller() {
      for (let el = this.canvas.parentElement; el; el = el.parentElement) {
        const o = getComputedStyle(el);
        if (/auto|scroll/.test(o.overflowY + o.overflowX)) return el;
      }
      return document.scrollingElement;
    }

    stopPan() {
      this._pan = null;
      cancelAnimationFrame(this._flingRaf);
    }

    _panStart(e) {
      cancelAnimationFrame(this._flingRaf);
      if (this._pan) { this._pan = null; return; }   // 두 번째 손가락: 확대·축소는 교재 쪽이 맡는다
      const el = this._scroller();
      this._pan = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, vx: 0, vy: 0, el, x0: e.clientX, y0: e.clientY, t0: e.timeStamp, sl: el.scrollLeft, z: this._zoomOf(el) };
      try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
    }

    // 확대해 보여 주는 칠판: 손가락이 움직인 만큼만 따라오게 배율로 나눈다
    _zoomOf(el) {
      const w = el.offsetWidth, z = w ? el.getBoundingClientRect().width / w : 1;
      return z > 0 && Math.abs(z - 1) > 0.01 ? z : 1;
    }

    _panMove(e) {
      const p = this._pan, dx = e.clientX - p.x, dy = e.clientY - p.y, dt = Math.max(1, e.timeStamp - p.t);
      p.el.scrollLeft -= dx / p.z;
      p.el.scrollTop -= dy / p.z;
      p.vx = 0.7 * (dx / dt) + 0.3 * p.vx;
      p.vy = 0.7 * (dy / dt) + 0.3 * p.vy;
      p.x = e.clientX; p.y = e.clientY; p.t = e.timeStamp;
    }

    _panEnd(e) {
      const p = this._pan;
      this._pan = null;
      // 옆으로 휙 밀기 = 쪽 넘기기 (칠판). 옆으로 스크롤되는 넓은 판이면 그냥 이동
      const dx = e.clientX - p.x0, dy = e.clientY - p.y0;
      if (this.opts.onSwipe && e.type === "pointerup" && Math.abs(dx) > 56 && Math.abs(dx) > 1.8 * Math.abs(dy) && e.timeStamp - p.t0 < 800 && Math.abs(p.el.scrollLeft - p.sl) < 2) {
        if (this.opts.onSwipe(dx < 0 ? 1 : -1)) return;
      }
      if (e.type === "pointercancel" || e.timeStamp - p.t > 90) return;   // 멈췄다 떼면 미끄러지지 않음
      let { vx, vy } = p, last = performance.now();
      const step = (now) => {   // 손을 떼도 휙 민 만큼 부드럽게 더 미끄러짐
        const dt = Math.min(40, now - last); last = now;
        p.el.scrollLeft -= vx * dt / p.z;
        p.el.scrollTop -= vy * dt / p.z;
        const k = Math.pow(0.996, dt); vx *= k; vy *= k;
        if (Math.hypot(vx, vy) > 0.03) this._flingRaf = requestAnimationFrame(step);
      };
      this._flingRaf = requestAnimationFrame(step);
    }

    _clearSnapTimer() {
      if (this.snapTimer) {
        clearTimeout(this.snapTimer);
        this.snapTimer = null;
      }
      this.snapAnchorPt = null;
    }

    _scheduleStrokeCommit() {
      if (!this.opts.onStrokeCommit) return;
      if (this.commitTimer) clearTimeout(this.commitTimer);
      this.commitTimer = setTimeout(() => {
        this.commitTimer = null;
        this.opts.onStrokeCommit?.();
      }, 1100);
    }

    _normPoint(e) {
      const rect = this.canvas.getBoundingClientRect();
      const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
      const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
      const rawP = Number(e.pressure);
      const p = e.pointerType === "pen" && rawP > 0 ? Math.max(0.15, Math.min(1.0, rawP)) : 0.52;
      return { x: nx, y: ny, p, cx: e.clientX - rect.left, cy: e.clientY - rect.top };
    }

    _tryHoldShapeSnap() {
      const st = this.currentStroke;
      if (!st || st.snapped || st.points.length < 6) return;
      const ds = this.pixelRatio();
      const W = Math.max(1, this.canvas.width / ds);
      const H = Math.max(1, this.canvas.height / ds);
      const ptsPx = st.points.map((pt) => ({ x: pt.x * W, y: pt.y * H }));
      let totalLen = 0;
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (let i = 0; i < ptsPx.length; i++) {
        const pt = ptsPx[i];
        if (pt.x < minX) minX = pt.x;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.y > maxY) maxY = pt.y;
        if (i > 0) totalLen += distPt(ptsPx[i - 1], pt);
      }
      if (totalLen < 38) return;

      const first = ptsPx[0];
      const last = ptsPx[ptsPx.length - 1];
      const closeDist = distPt(first, last);
      const bw = maxX - minX;
      const bh = maxY - minY;
      const ratio = bw / Math.max(1, bh);

      // Snap closed roughly circular/oval strokes -> ellipse
      if (closeDist < totalLen * 0.28 && bw >= 22 && bh >= 22 && ratio >= 0.45 && ratio <= 2.2) {
        st.snapped = {
          kind: "ellipse",
          cx: ((minX + maxX) * 0.5) / W,
          cy: ((minY + maxY) * 0.5) / H,
          rx: (bw * 0.5) / W,
          ry: (bh * 0.5) / H,
        };
        this.redraw();
        return;
      }

      // Snap straightish open strokes -> straight line (with slight 0/90 deg axis assist)
      let dx = last.x - first.x;
      let dy = last.y - first.y;
      if (Math.hypot(dx, dy) >= 34) {
        if (Math.abs(dy) < Math.abs(dx) * 0.08) dy = 0;
        else if (Math.abs(dx) < Math.abs(dy) * 0.08) dx = 0;
        st.snapped = {
          kind: "line",
          x1: first.x / W,
          y1: first.y / H,
          x2: (first.x + dx) / W,
          y2: (first.y + dy) / H,
        };
        this.redraw();
      }
    }

    _eraseAtNorm(ptNorm, mode) {
      const pg = this._ensurePage();
      if (!pg.strokes.length) return false;
      const W = Math.max(1, this.canvas.width);
      const H = Math.max(1, this.canvas.height);
      const px = ptNorm.x * W;
      const py = ptNorm.y * H;

      if (mode === "stroke_eraser") {
        const hitRadius = this.getWidth("stroke_eraser") * this.pixelRatio();
        const kept = pg.strokes.filter((s) => {
          if (s.snapped?.kind === "line") {
            return pointToSegDistPx(px, py, s.snapped.x1 * W, s.snapped.y1 * H, s.snapped.x2 * W, s.snapped.y2 * H) > hitRadius;
          }
          if (s.snapped?.kind === "ellipse") {
            const dx = (px - s.snapped.cx * W) / Math.max(1, s.snapped.rx * W);
            const dy = (py - s.snapped.cy * H) / Math.max(1, s.snapped.ry * H);
            return Math.abs(Math.hypot(dx, dy) - 1) * Math.min(s.snapped.rx * W, s.snapped.ry * H) > hitRadius;
          }
          for (let i = 0; i < s.points.length; i++) {
            const a = s.points[i];
            if (i === 0) {
              if (Math.hypot(px - a.x * W, py - a.y * H) <= hitRadius) return false;
            } else {
              const prev = s.points[i - 1];
              if (pointToSegDistPx(px, py, prev.x * W, prev.y * H, a.x * W, a.y * H) <= hitRadius) return false;
            }
          }
          return true;
        });
        if (kept.length !== pg.strokes.length) {
          if (!this.lastErased) {
            this._pushUndo(pg);
            this.lastErased = true;
          }
          pg.strokes = kept;
          this.redraw();
          return true;
        }
        return false;
      }

      // area_eraser: split strokes by erasing points inside adjustable radius
      const areaR = this.getWidth("area_eraser") * this.pixelRatio();
      let changed = false;
      const nextStrokes = [];
      for (const s of pg.strokes) {
        if (s.snapped) {
          // Convert snapped to sampled polyline only if hit
          let hit = false;
          if (s.snapped.kind === "line") {
            hit = pointToSegDistPx(px, py, s.snapped.x1 * W, s.snapped.y1 * H, s.snapped.x2 * W, s.snapped.y2 * H) <= areaR;
          } else if (s.snapped.kind === "ellipse") {
            const dx = (px - s.snapped.cx * W) / Math.max(1, s.snapped.rx * W);
            const dy = (py - s.snapped.cy * H) / Math.max(1, s.snapped.ry * H);
            hit = Math.abs(Math.hypot(dx, dy) - 1) * Math.min(s.snapped.rx * W, s.snapped.ry * H) <= areaR;
          }
          if (!hit) nextStrokes.push(s);
          else changed = true;
          continue;
        }
        let chunk = [];
        let splitHit = false;
        for (const p of s.points) {
          if (Math.hypot(px - p.x * W, py - p.y * H) <= areaR) {
            splitHit = true;
            if (chunk.length >= 2) {
              nextStrokes.push({ ...s, points: chunk });
            }
            chunk = [];
          } else {
            chunk.push(p);
          }
        }
        if (chunk.length >= 2 || (!splitHit && chunk.length === 1)) {
          nextStrokes.push({ ...s, points: chunk });
        }
        if (splitHit) changed = true;
      }

      if (changed) {
        if (!this.lastErased) {
          this._pushUndo(pg);
          this.lastErased = true;
        }
        pg.strokes = nextStrokes;
        this.redraw();
        return true;
      }
      return false;
    }

    // 펜이 실제로 화면에 닿아 있나 (버튼만 누른 채 띄워 둔 상태와 구별)
    _penTouching(e) {
      const b = Number(e.buttons) || 0;
      return (b & 1) !== 0 || Number(e.pressure) > 0;
    }

    _strokeTool() {
      if (this._btnErasing) return this.tool === "area_eraser" || this.tool === "stroke_eraser" ? this.tool : this.lastEraserTool;
      return this.tool;
    }

    handlePointerDown(e) {
      if (this._handledDownEvent === e) return;
      this._handledDownEvent = e;
      const sc = this.canvas;
      if (!sc) return;
      const isPen = e.pointerType === "pen";
      const now = performance.now();

      // 손가락은 그리지 않고 화면만 움직인다. 펜을 쓰는 중·떼거나 띄운 직후의 손바닥은 무시
      if (e.pointerType === "touch") {
        if (this.activePenPointerId === null && now - this.lastPenUpTs >= 450) this._panStart(e);
        return;
      }
      if (e.pointerType === "mouse" && e.button !== 0) return;

      e.preventDefault();
      // 펜을 띄운 채 옆 버튼만 눌렀다: 아직 닿지 않았으니 그리지 않는다 (닿으면 pointermove에서 지우기 시작)
      if (isPen && isPenEraserGesture(e) && !this._penTouching(e)) {
        this.activePenPointerId = e.pointerId;
        this.stopPan();
        return;
      }
      if (isPen) {
        this.activePenPointerId = e.pointerId;
        this.stopPan();   // 손바닥이 먼저 닿아 화면이 끌리던 중이면 멈춤
      }
      try { sc.setPointerCapture(e.pointerId); } catch (_) {}

      this.drawing = true;
      this.activePointerId = e.pointerId;
      this.lastErased = false;
      // S펜 옆 버튼을 누른 채 닿으면 이번 획만 지우개 (떼면 원래 도구 그대로)
      this._btnErasing = isPenEraserGesture(e);
      const activeTool = this._strokeTool();
      const pt = this._normPoint(e);

      if (activeTool === "stroke_eraser" || activeTool === "area_eraser") {
        this.currentStroke = null;
        if (this._eraseAtNorm(pt, activeTool)) this.opts.onInkChange?.();
        return;
      }

      const baseWidth = this.getWidth(activeTool);
      const color = activeTool === "highlighter" ? this.hlColor : this.penColor;
      const refW = this.opts.scaleWithWidth ? Math.max(1, (this.canvas.width || 760) / this.pixelRatio()) : undefined;
      const pg = this._ensurePage();
      this._pushUndo(pg);

      this.currentStroke = {
        tool: activeTool,
        color,
        baseWidth,
        refW,
        points: [{ x: pt.x, y: pt.y, p: pt.p }],
        snapped: null,
      };
      pg.strokes.push(this.currentStroke);
      this.snapAnchorPt = { x: pt.cx, y: pt.cy };
      this.redraw();
      this.opts.onInkChange?.();
    }

    _bindEvents() {
      const sc = this.canvas;
      sc.addEventListener("pointerdown", (e) => this.handlePointerDown(e));

      sc.addEventListener("pointermove", (e) => {
        if (this._pan?.id === e.pointerId) return this._panMove(e);
        if (e.pointerType === "pen" && isPenEraserGesture(e)) {
          const touching = this._penTouching(e);
          // 옆 버튼을 누른 채 띄워 두었다가 닿았다 → 지우기 시작
          if (!this.drawing && touching) { this.handlePointerDown(e); return; }
          // 버튼을 누른 채 펜을 들었다 → 이번 지우기 끝
          if (this.drawing && e.pointerId === this.activePointerId && this._btnErasing && !touching) { stop(e, true); return; }
        }
        if (e.pointerType === "pen" && !this.drawing) {   // 펜을 화면 위에 띄워 둔 동안도 손바닥 무시
          this.lastPenUpTs = performance.now();
          this.stopPan();
        }
        if (!this.drawing || e.pointerId !== this.activePointerId) return;
        const pt = this._normPoint(e);
        // 긋는 도중에 옆 버튼을 누르면 거기서부터 지우개로
        if (!this._btnErasing && isPenEraserGesture(e)) {
          this._btnErasing = true;
          this._clearSnapTimer();
          if (this.currentStroke) {
            const cs = this.currentStroke;
            if (cs.points.length < 2) {   // 점 하나뿐이면 획을 남기지 않는다
              const pg0 = this._ensurePage();
              pg0.strokes = pg0.strokes.filter((x) => x !== cs);
            }
            this.currentStroke = null;
            this.redraw();
          }
        }
        const activeTool = this._strokeTool();

        if (activeTool === "stroke_eraser" || activeTool === "area_eraser") {
          if (this._eraseAtNorm(pt, activeTool)) this.opts.onInkChange?.();
          return;
        }
        if (!this.currentStroke || this.currentStroke.snapped) return;

        const pts = this.currentStroke.points;
        const prev = pts[pts.length - 1];
        const ds = this.pixelRatio();
        const W = Math.max(1, sc.width / ds);
        const H = Math.max(1, sc.height / ds);
        if (Math.hypot((pt.x - prev.x) * W, (pt.y - prev.y) * H) >= 1.4) {
          pts.push({ x: pt.x, y: pt.y, p: pt.p });
          this.redraw();
        }

        // GoodNotes hold-to-snap: if nib pauses within 6px for 400ms, snap line or circle!
        if (!this.snapAnchorPt || Math.hypot(pt.cx - this.snapAnchorPt.x, pt.cy - this.snapAnchorPt.y) > 6) {
          this.snapAnchorPt = { x: pt.cx, y: pt.cy };
          if (this.snapTimer) clearTimeout(this.snapTimer);
          this.snapTimer = setTimeout(() => this._tryHoldShapeSnap(), 400);
        }
      });

      const stop = (e, lifted = false) => {
        if (e.pointerType === "pen" && !lifted) {
          this.lastPenUpTs = performance.now();
          if (this.activePenPointerId === e.pointerId) this.activePenPointerId = null;
        }
        if (this._pan?.id === e.pointerId) return this._panEnd(e);
        if (!this.drawing || e.pointerId !== this.activePointerId) return;
        this._clearSnapTimer();
        this.drawing = false;
        this.activePointerId = null;
        this._btnErasing = false;
        if (this.currentStroke) {
          // Ensure single-tap dot renders cleanly
          if (this.currentStroke.points.length === 1) {
            const p0 = this.currentStroke.points[0];
            this.currentStroke.points.push({ x: Math.min(1, p0.x + 0.0012), y: p0.y, p: p0.p });
          }
          this.currentStroke = null;
          this.redraw();
          this.opts.onInkChange?.();
          this._scheduleStrokeCommit();
        } else if (this.lastErased) {
          this.opts.onInkChange?.();
          this._scheduleStrokeCommit();
        }
      };

      sc.addEventListener("pointerup", stop);
      sc.addEventListener("pointercancel", stop);
    }

    _drawStroke(ctx, s, W, H, scaleRatio = 1) {
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      const isHl = s.tool === "highlighter";
      ctx.strokeStyle = s.color;
      ctx.globalAlpha = isHl ? 0.55 : 1.0;

      const strokeScale = this.opts.scaleWithWidth
        ? W / Math.max(1, s.refW || 760)
        : scaleRatio;
      const wBase = s.baseWidth * strokeScale;

      if (s.snapped?.kind === "line") {
        ctx.lineWidth = wBase;
        ctx.beginPath();
        ctx.moveTo(s.snapped.x1 * W, s.snapped.y1 * H);
        ctx.lineTo(s.snapped.x2 * W, s.snapped.y2 * H);
        ctx.stroke();
        ctx.restore();
        return;
      }

      if (s.snapped?.kind === "ellipse") {
        ctx.lineWidth = wBase;
        ctx.beginPath();
        ctx.ellipse(s.snapped.cx * W, s.snapped.cy * H, Math.max(2, s.snapped.rx * W), Math.max(2, s.snapped.ry * H), 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
        return;
      }

      const pts = s.points;
      if (!pts || !pts.length) {
        ctx.restore();
        return;
      }

      // 첫 번째 펜(진한 펜): 필압·속도와 상관없이 늘 같은 굵기·같은 진하기. 아주 가늘게 골라도
      // 화면 픽셀 하나보다 얇아져 흐릿해지지 않게 실제 픽셀 1.3개 이상으로 그린다.
      if (s.tool === "fountain") ctx.lineWidth = Math.max(wBase, 1.3);
      else ctx.lineWidth = wBase;
      if (pts.length === 1) {
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(pts[0].x * W, pts[0].y * H, ctx.lineWidth / 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        return;
      }
      ctx.beginPath();
      ctx.moveTo(pts[0].x * W, pts[0].y * H);
      for (let i = 1; i < pts.length; i++) {
        const p0 = pts[i - 1];
        const p1 = pts[i];
        const mx = ((p0.x + p1.x) * 0.5) * W;
        const my = ((p0.y + p1.y) * 0.5) * H;
        ctx.quadraticCurveTo(p0.x * W, p0.y * H, mx, my);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last.x * W, last.y * H);
      ctx.stroke();
      ctx.restore();
    }

    redraw() {
      if (!this.ctx || !this.canvas) return;
      const W = this.canvas.width;
      const H = this.canvas.height;
      this.ctx.clearRect(0, 0, W, H);
      const pg = this.pages.get(this.pageKey);
      if (!pg || !pg.strokes.length) return;
      const ds = this.pixelRatio();
      for (const s of pg.strokes) {
        this._drawStroke(this.ctx, s, W, H, ds);
      }
    }

    renderPageOnto(pageKey, targetCtx, outW, outH) {
      const pg = this.pages.get(String(pageKey || "default"));
      if (!pg || !pg.strokes.length || !targetCtx) return;
      const cssW = (this.canvas?.width || outW) / this.pixelRatio();
      const ratio = outW / Math.max(1, cssW);
      // Draw highlighters first in multiply blend so printed math remains razor-sharp
      targetCtx.save();
      targetCtx.globalCompositeOperation = "multiply";
      for (const s of pg.strokes) {
        if (s.tool === "highlighter") this._drawStroke(targetCtx, s, outW, outH, ratio);
      }
      targetCtx.restore();

      for (const s of pg.strokes) {
        if (s.tool !== "highlighter") this._drawStroke(targetCtx, s, outW, outH, ratio);
      }
    }

    renderOnto(targetCtx, outW, outH) {
      this.renderPageOnto(this.pageKey, targetCtx, outW, outH);
    }
  }

  window.StudyInk = { StudyInkEngine, PEN_COLORS, HIGHLIGHTER_COLORS, TOOL_WIDTH_SPEC, inkCanvasScale, isPenEraserGesture };
})();
