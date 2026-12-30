// Star-Tutor Exam-Sheet Ink Engine for 화이트보드 튜터
// Direct problem checks · Printed graph overlays (pixel-snapped) · Callout arrows · Auto-shrink across every margin
(function () {
  const SVG_NS = "http://www.w3.org/2000/svg";
  const MATH_DELIMS = [
    { left: "$$", right: "$$", display: true },
    { left: "$", right: "$", display: false },
  ];
  const PEN_HEX = { ink: "#1e293b", blue: "#1d4ed8", red: "#dc2626", green: "#15803d", yellow: "#fde047" };
  const MIN_ZOOM = 0.75;
  const MAX_ZOOM = 4.0;
  const MAX_BASE_SIDE = 3200;
  const MAX_BASE_PIXELS = 7_500_000;
  const MAX_TILE_SIDE = 3600;
  const MAX_TILE_PIXELS = 9_500_000;
  const REF_STAGE_W = 760;

  function esc(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  const BARE_LATEX_RE = /\\(?:d?frac|tfrac|sqrt|partial|i{1,3}nt|oint|sum|prod|lim|vec|hat|bar|overline|underline|cdot|times|div|pm|mp|le|leq|ge|geq|ne|neq|approx|equiv|infty|alpha|beta|gamma|delta|theta|lambda|mu|pi|sigma|omega|phi|psi|sin|cos|tan|csc|sec|cot|ln|log|exp|left|right|text|mathbf|mathrm|mathbb|binom)\b/;

  function autoWrapBareLatex(raw) {
    if (window.LangKit && window.LangKit.now !== "ko") return String(raw ?? "");     // 아래 규칙은 한글과 식을 가리는 것이다. 다른 말은 MendKit.text가 이미 감쌌다
    // $...$ 구분자가 없는 줄에 \frac, \sqrt 같은 LaTeX 명령이 그대로 들어온 경우 자동으로 $...$로 감싼다
    return String(raw ?? "").split("\n").map((line) => {
      if (!BARE_LATEX_RE.test(line)) return line;
      // 이미 $...$ / \(...\) / \[...\] 로 감싸진 구간은 건드리지 않고, 바깥 구간만 처리한다
      const parts = line.split(/(\$\$[\s\S]*?\$\$|\$[^$]+\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\])/g);
      return parts.map((seg, idx) => {
        if (idx % 2 === 1 || !BARE_LATEX_RE.test(seg)) return seg;
        // 앞의 한글/기호 접두사(예: "∴ ", "답: ")와 뒤의 한글 설명을 살리고 가운데 수식만 $...$로 감싼다
        const m = /^([\s∴∵①-⑩\d.)가-힣:·→⇒-]*?)([\\a-zA-Z0-9({\[].*?[}\]a-zA-Z0-9)!])([\s가-힣.,!?~·]*)$/.exec(seg);
        if (m && BARE_LATEX_RE.test(m[2])) {
          return `${m[1]}$${m[2].trim()}$${m[3]}`;
        }
        return `$${seg.trim()}$`;
      }).join("");
    }).join("\n");
  }

  function renderRichMath(text) {
    const raw = autoWrapBareLatex(window.MendKit ? window.MendKit.text(text) : text);   // $ 짝·괄호 짝부터 맞춘다
    const div = document.createElement("div");
    div.innerHTML = (window.MendKit ? window.MendKit.tiny(esc(raw)) : esc(raw)).replace(/\n/g, "<br>");
    if (window.renderMathInElement) {
      try {
        window.renderMathInElement(div, { delimiters: MATH_DELIMS, throwOnError: false });
      } catch (_) {}
    }
    return div.innerHTML;
  }

  function renderTexInline(tex) {
    const clean = String(tex ?? "").trim().replace(/^\$\$|\$\$$/g, "");
    if (!clean) return "";
    if (window.katex) {
      try {
        return window.katex.renderToString(clean, { displayMode: false, throwOnError: false });
      } catch (_) {}
    }
    return `<span>${esc(clean)}</span>`;
  }

  function initPdfWorker() {
    if (window.pdfjsLib?.GlobalWorkerOptions && !window.pdfjsLib.GlobalWorkerOptions.workerSrc) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc =
        "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";
    }
  }

  class WorkbookController {
    constructor(opts = {}) {
      this.opts = opts;
      this.sourceType = ""; // '' | 'pdf' | 'image' | 'sample'
      this.studyMode = "explain"; // 'explain' | 'review' | 'tiki'
      this.tool = "fountain";
      this.zoom = 1.0;

      this.pdfDoc = null;
      this.pdfPage = 1;
      this.pdfTotal = 0;
      this.pdfPageCache = new Map();
      this.pdfRenderTask = null;
      this.pdfPrefetchTimer = null;
      this._pdfRenderSeq = 0;
      this.pdfDetailTask = null;
      this.pdfDetailTimer = null;
      this._pdfDetailSeq = 0;
      this._pdfMeta = null;
      this._detailBounds = null;
      this._pageTurnSeq = 0;
      this._turningPage = false;

      // 세로 연속 스크롤 가상화 슬롯 상태
      this._pageSlots = [];
      this._pageRatios = new Map();
      this._imgNatW = new Map();
      this._defaultPageRatio = 1.414;
      this._activePageNum = 0;
      this._visSyncSeq = 0;
      this._scrollSyncTimer = 0;
      this._scrollDockTimer = 0;
      this._scrollRaf = 0;

      this.imageUrls = [];
      this.imageIdx = 0;
      this.pageLabel = "";
      this.coverThumb = "";     // 교재함 표지 미리보기 (가벼운 JPEG data URL)
      this.files = [];          // 지금 펼친 원본 파일 (수업과 함께 저장)
      this.libMeta = null;      // 도서관에서 펼친 PDF 책 정보 ({ id, title, cover })
      this.restoring = false;   // 저장된 수업을 다시 펼치는 중

      this.overlays = [];
      this.pageOverlaysMap = new Map();
      this.tikiHistory = [];
      this.activeTikiEntry = null;
      this._playSeq = 0;
      this._cancelAudio = null;
      this._snapGridCache = null;
      this.svgW = 1000;
      this.svgH = 674;

      this._bindDom();
      this._initInk();
      this._bindEvents();
      this._syncUi();
    }

    _bindDom() {
      this.rootEl = document.getElementById("wbPane");
      this.launcherEl = document.getElementById("wbLauncher");
      this.viewportEl = document.getElementById("wbViewport");
      this.stageWrapEl = document.getElementById("wbStageWrap");
      this.pagesListEl = document.getElementById("wbPagesList");
      this.activeLayerEl = document.getElementById("wbActiveLayer");
      this.mediaStageEl = null;
      this.pdfCanvas = null;
      this.pdfCtx = null;
      this.pdfDetailCanvas = document.getElementById("wbPdfDetail");
      this.imageView = null;
      this.inkCanvas = document.getElementById("wbInkCanvas");
      this.aiSvg = document.getElementById("wbAiSvg");
      this.marginLayer = document.getElementById("wbMarginLayer");
      this.paperExt = document.getElementById("wbPaperExt");

      this.pageCtrlEl = document.getElementById("wbPageCtrl");
      this.pageLabelEl = document.getElementById("wbPageLabel");
      this.pageInputEl = document.getElementById("wbPageInput");
      this.pageTotalEl = document.getElementById("wbPageTotal");
      this.btnPrevPage = document.getElementById("wbPrevPage");
      this.btnNextPage = document.getElementById("wbNextPage");
      this.btnEdgePrev = document.getElementById("wbEdgePrev");
      this.btnEdgeNext = document.getElementById("wbEdgeNext");
      this.swipeHintEl = document.getElementById("wbSwipeHint");

      this.pdfInput = document.getElementById("wbPdfInput");
      this.imgInput = document.getElementById("wbImgInput");
      this.camInput = document.getElementById("wbCamInput");
    }

    _initInk() {
      if (!window.StudyInk || !this.inkCanvas) return;
      this.inkEngine = new window.StudyInk.StudyInkEngine(this.inkCanvas, {
        scaleWithWidth: true,
        onInkChange: () => this.opts.onInkChange?.(),
        onAutoToolChange: (t) => {
          this.tool = t;
          this.opts.onAutoToolChange?.(t);
        },
      });
    }

    _bindEvents() {
      document.getElementById("wbCardPdf")?.addEventListener("click", () => this.pdfInput?.click());
      document.getElementById("wbCardImg")?.addEventListener("click", () => this.imgInput?.click());
      document.getElementById("wbCardCam")?.addEventListener("click", () => this.camInput?.click());
      document.getElementById("wbCardSample")?.addEventListener("click", () => this.loadSampleWorkbook());

      this.pdfInput?.addEventListener("change", () => {
        const f = this.pdfInput.files?.[0];
        if (f) this.loadPdfFile(f);
        this.pdfInput.value = "";
      });
      this.imgInput?.addEventListener("change", () => {
        if (this.imgInput.files?.length) this.loadImageFiles(this.imgInput.files);
        this.imgInput.value = "";
      });
      this.camInput?.addEventListener("change", () => {
        if (this.camInput.files?.length) this.loadImageFiles(this.camInput.files);
        this.camInput.value = "";
      });

      this.btnPrevPage?.addEventListener("click", () => this.stepPage(-1, -1));
      this.btnNextPage?.addEventListener("click", () => this.stepPage(1, 1));
      this.btnEdgePrev?.addEventListener("click", () => this.stepPage(-1, -1));
      this.btnEdgeNext?.addEventListener("click", () => this.stepPage(1, 1));

      if (this.pageInputEl) {
        let skipBlur = false;
        let justFocused = false;
        const commitPageInput = () => {
          const cur = this.sourceType === "pdf" ? this.pdfPage : this.imageIdx + 1;
          const tot = this.sourceType === "pdf" ? this.pdfTotal : this.imageUrls.length;
          const raw = this.pageInputEl.value.trim();
          const num = parseInt(raw, 10);
          if (!raw || !Number.isFinite(num)) {
            this.pageInputEl.value = String(cur);
            return;
          }
          const clamped = Math.max(1, Math.min(tot || 1, num));
          this.pageInputEl.value = String(clamped);
          if (clamped !== cur) this.goToPage(clamped);
        };
        this.pageInputEl.addEventListener("focus", () => {
          skipBlur = false;
          justFocused = true;
          this.pageInputEl.select();
          setTimeout(() => {
            if (document.activeElement === this.pageInputEl) {
              try { this.pageInputEl.select(); } catch (_) {}
            }
          }, 30);
        });
        this.pageInputEl.addEventListener("mouseup", (e) => {
          if (justFocused) {
            e.preventDefault();
            justFocused = false;
          }
        });
        this.pageInputEl.addEventListener("input", () => {
          const cleaned = this.pageInputEl.value.replace(/[^\d]/g, "");
          if (cleaned !== this.pageInputEl.value) this.pageInputEl.value = cleaned;
        });
        this.pageInputEl.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commitPageInput();
            skipBlur = true;
            this.pageInputEl.blur();
          } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            const cur = this.sourceType === "pdf" ? this.pdfPage : this.imageIdx + 1;
            this.pageInputEl.value = String(cur);
            skipBlur = true;
            this.pageInputEl.blur();
          }
        });
        this.pageInputEl.addEventListener("blur", () => {
          justFocused = false;
          if (skipBlur) {
            skipBlur = false;
            return;
          }
          commitPageInput();
        });
      }

      document.getElementById("wbZoomOut")?.addEventListener("click", () => this.zoomBy(-0.2));
      document.getElementById("wbZoomIn")?.addEventListener("click", () => this.zoomBy(0.2));
      document.getElementById("wbClearAi")?.addEventListener("click", () => this.clearAiOverlays(true));

      document.querySelectorAll(".wmode-btn[data-wmode]").forEach((btn) => {
        btn.addEventListener("click", () => this.setStudyMode(btn.dataset.wmode));
      });

      this._bindSwipeAndKeys();

      // 창 크기·태블릿 방향이 바뀌면 모든 페이지를 새 너비에 다시 맞춘다 (필기·AI 필기는 비율 좌표라 같이 따라온다)
      let fitT = 0;
      // refit(): 말하는 동안 칠판 칸을 넓혔다 좁힐 때(bigboard.js)는 다음 화면을 그리기 전에 바로 부른다
      this.refit = () => {
        const w = this.viewportEl?.clientWidth;
        if (!w || !this.hasSource() || this.restoring || Math.abs(w - (this._fitW || 0)) < 8) return;
        const curSlot = this._pageSlots[Math.max(0, this._activePageNum - 1)];
        const relFrac = curSlot ? (this.viewportEl.scrollTop - curSlot.offsetTop) / Math.max(1, curSlot.offsetHeight) : 0;
        this._clearPdfDetail();
        this._resizeAllSlots();
        if (curSlot) {
          this._ignoreScrollDockUntil = performance.now() + 260;
          this.viewportEl.scrollTop = Math.max(0, curSlot.offsetTop + relFrac * curSlot.offsetHeight);
        }
        clearTimeout(fitT);
        fitT = setTimeout(() => this.setZoom(this.zoom), 150);
      };
      if (this.viewportEl && window.ResizeObserver) new ResizeObserver(() => this.refit()).observe(this.viewportEl);
    }

    hasSource() {
      return !!this.sourceType;
    }

    hasStudentInk() {
      return this.inkEngine ? this.inkEngine.hasInk(this._currentPageKey()) : false;
    }

    _currentPageKey() {
      if (this.sourceType === "pdf") return `pdf:${this.pdfPage}`;
      if (this.sourceType === "image") return `img:${this.imageIdx}`;
      if (this.sourceType === "sample") return "sample:1";
      return "none";
    }

    setStudyMode(mode) {
      const next = mode === "review" || mode === "tiki" ? mode : "explain";
      this.studyMode = next;
      document.querySelectorAll(".wmode-btn[data-wmode]").forEach((b) => {
        b.classList.toggle("active", b.dataset.wmode === next);
      });
      if (next !== "tiki") {
        this.tikiHistory = [];
        this.activeTikiEntry = null;
        this.opts.onTikiChips?.([]);
      }
      this.opts.onContextChange?.();
    }

    setTool(tool) {
      this.tool = tool || "fountain";
      this.inkEngine?.setTool(this.tool);
      this._syncUi();
    }

    _showViewport() {
      this.launcherEl?.classList.add("hidden");
      this.viewportEl?.classList.remove("hidden");
      this._syncUi();
      this.opts.onContextChange?.();
    }

    _syncUi() {
      const showPager =
        (this.sourceType === "pdf" && this.pdfTotal > 0) ||
        (this.sourceType === "image" && this.imageUrls.length > 1);
      this.pageCtrlEl?.classList.toggle("hidden", !showPager);
      let cur = 1;
      let tot = 1;
      if (showPager) {
        cur = this.sourceType === "pdf" ? this.pdfPage : this.imageIdx + 1;
        tot = this.sourceType === "pdf" ? this.pdfTotal : this.imageUrls.length;
        if (this.pageInputEl) {
          if (document.activeElement !== this.pageInputEl) this.pageInputEl.value = String(cur);
          const digits = Math.max(2, String(tot).length);
          this.pageInputEl.style.width = `${(digits + 0.8).toFixed(1)}ch`;
          this.pageInputEl.maxLength = Math.max(4, String(tot).length + 1);
        }
        if (this.pageTotalEl) this.pageTotalEl.textContent = String(tot);
        else if (this.pageLabelEl) this.pageLabelEl.textContent = `${cur} / ${tot}`;
      }
      if (this.btnPrevPage) this.btnPrevPage.disabled = !showPager || cur <= 1;
      if (this.btnNextPage) this.btnNextPage.disabled = !showPager || cur >= tot;
      // 세로 스크롤 방식이므로 양옆 가로 넘기기 버튼과 힌트는 숨김 유지
      this.btnEdgePrev?.classList.add("hidden");
      this.btnEdgeNext?.classList.add("hidden");
      this.swipeHintEl?.classList.add("hidden");

      this.opts.onInkChange?.();
    }

    _hideAllMediaNodes() {
      this._clearPdfDetail();
    }

    _availPageWidth() {
      return Math.max(260, (this.viewportEl?.clientWidth || 760) - (innerWidth > 640 ? 80 : 28));   // 도구 막대가 쪽의 오른쪽 끝(글씨)을 가리지 않게 그만큼 비운다. index.html의 .wb-viewport 오른쪽 여백과 짝
    }

    _slotSizeFor(pNum) {
      const availW = this._availPageWidth();
      if (this.sourceType === "sample") {
        const w = Math.max(260, Math.round(Math.min(availW, 920) * this.zoom));
        return { w, h: Math.max(200, Math.round(w * (620 / 920))) };
      }
      if (this.sourceType === "image") {
        const natW = this._imgNatW.get(pNum) || availW;
        const ratio = this._pageRatios.get(pNum) || this._defaultPageRatio;
        const w = Math.max(260, Math.round(Math.min(availW, natW) * this.zoom));
        return { w, h: Math.max(200, Math.round(w * ratio)) };
      }
      const ratio = this._pageRatios.get(pNum) || this._defaultPageRatio;
      const w = Math.max(260, Math.round(availW * this.zoom));
      return { w, h: Math.max(200, Math.round(w * ratio)) };
    }

    _detachActiveLayer() {
      if (this.activeLayerEl && this.stageWrapEl) {
        this.activeLayerEl.classList.add("hidden");
        this.stageWrapEl.appendChild(this.activeLayerEl);
      }
      if (this.paperExt && this.stageWrapEl) {
        this.paperExt.classList.add("hidden");
        this.stageWrapEl.appendChild(this.paperExt);
      }
      this.mediaStageEl = null;
      this.pdfCanvas = null;
      this.pdfCtx = null;
      this.imageView = null;
      this._activePageNum = 0;
    }

    _buildPageSlots(count) {
      if (!this.restoring) window.BookBoard?.forget();      // 다른 교재를 새로 폈다: 앞 교재 위에 쓴 판서는 치운다
      this._detachActiveLayer();
      if (!this.pagesListEl) return;
      this.pagesListEl.replaceChildren();
      const frag = document.createDocumentFragment();
      for (let p = 1; p <= count; p++) {
        const slot = document.createElement("div");
        slot.className = "wb-page-slot";
        slot.dataset.page = String(p);
        const { w, h } = this._slotSizeFor(p);
        slot.style.width = `${w}px`;
        slot.style.height = `${h}px`;
        slot.style.setProperty("--wb-scale", Math.max(0.35, w / REF_STAGE_W).toFixed(4));
        const num = document.createElement("span");
        num.className = "wb-slot-num";
        num.textContent = `${p}`;
        slot.appendChild(num);
        frag.appendChild(slot);
      }
      this.pagesListEl.appendChild(frag);
      this._pageSlots = Array.from(this.pagesListEl.children);
      window.BookBoard?.paint();
      this._fitW = this.viewportEl?.clientWidth || 0;
    }

    _resizeAllSlots() {
      this._fitW = this.viewportEl?.clientWidth || 0;
      for (let i = 0; i < this._pageSlots.length; i++) {
        const p = i + 1;
        const slot = this._pageSlots[i];
        const { w, h } = this._slotSizeFor(p);
        slot.style.width = `${w}px`;
        slot.style.height = `${h}px`;
        slot.style.setProperty("--wb-scale", Math.max(0.35, w / REF_STAGE_W).toFixed(4));
        if (p !== this._activePageNum && slot.querySelector(".wb-slot-ink")) {
          this._paintSlotInkPreview(p);
        }
      }
      if (this._activePageNum > 0 && this.mediaStageEl) {
        const { w, h } = this._slotSizeFor(this._activePageNum);
        this._setMediaDisplaySize(w, h);
      }
    }

    _pageKeyFor(pNum) {
      if (this.sourceType === "pdf") return `pdf:${pNum}`;
      if (this.sourceType === "image") return `img:${pNum - 1}`;
      if (this.sourceType === "sample") return "sample:1";
      return "none";
    }

    // 튜터 글씨는 지금 쪽에만 살아 있다. 떠나는 쪽에는 그 모습 그대로 베껴 두어, 두 쪽이 함께 보일 때 앞 쪽의 풀이가 사라지지 않게 한다
    // ponytail: 이번에 열어 본 쪽만. 저장된 교재를 새로 열면 아직 안 간 쪽의 글씨는 그 쪽에 가야 보인다
    _keepNotesPicture(pNum) {
      const slot = this._pageSlots[pNum - 1];
      if (!slot || !this.overlays.length) return;
      for (const src of [this.aiSvg, this.marginLayer]) if (src) { const c = src.cloneNode(true); c.removeAttribute("id"); c.classList.add("wb-slot-ai"); c.inert = true; slot.appendChild(c); }
    }

    _paintSlotInkPreview(pNum) {
      const slot = this._pageSlots[pNum - 1];
      if (!slot || pNum === this._activePageNum) return;
      const key = this._pageKeyFor(pNum);
      let c = slot.querySelector(".wb-slot-ink");
      if (!this.inkEngine?.hasInk(key)) {
        if (c) { c.width = 0; c.height = 0; c.remove(); }
        return;
      }
      const w = Math.max(1, slot.offsetWidth || parseInt(slot.style.width, 10) || 760);
      const h = Math.max(1, slot.offsetHeight || parseInt(slot.style.height, 10) || 980);
      if (!c) {
        c = document.createElement("canvas");
        c.className = "wb-slot-ink";
        slot.appendChild(c);
      }
      c.width = w;
      c.height = h;
      const ctx = c.getContext("2d");
      ctx.clearRect(0, 0, w, h);
      this.inkEngine.renderPageOnto(key, ctx, w, h);
    }

    _findVisibleRange() {
      const slots = this._pageSlots;
      const vp = this.viewportEl;
      if (!slots.length || !vp) return { firstVis: 1, lastVis: 1, centerPage: 1 };
      const vpTop = vp.scrollTop;
      const vpH = Math.max(200, vp.clientHeight || 600);
      const vpBot = vpTop + vpH;
      const centerY = vpTop + vpH * 0.45;

      // 이진 탐색으로 보이는 첫 페이지 찾기 (386쪽에서도 즉시 계산)
      let lo = 0, hi = slots.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (slots[mid].offsetTop + slots[mid].offsetHeight < vpTop - vpH * 0.5) lo = mid + 1;
        else hi = mid;
      }
      let firstVis = lo + 1;
      let lastVis = firstVis;
      for (let i = lo; i < slots.length; i++) {
        if (slots[i].offsetTop > vpBot + vpH * 0.5) break;
        lastVis = i + 1;
      }

      let centerPage = firstVis;
      if (vpTop <= 4) {
        centerPage = 1;
      } else {
        let bestDist = Infinity;
        for (let i = Math.max(0, firstVis - 1); i < Math.min(slots.length, lastVis); i++) {
          const s = slots[i];
          const top = s.offsetTop, bot = top + s.offsetHeight;
          if (centerY >= top && centerY <= bot) { centerPage = i + 1; break; }
          const d = Math.min(Math.abs(centerY - top), Math.abs(centerY - bot));
          if (d < bestDist) { bestDist = d; centerPage = i + 1; }
        }
      }
      return { firstVis, lastVis, centerPage };
    }

    _dockActiveLayer(pNum, opts = {}) {
      const slot = this._pageSlots[pNum - 1];
      if (!slot || !this.activeLayerEl) return;
      const prevPage = this._activePageNum;
      const changed = prevPage !== pNum;

      if (changed && prevPage > 0 && !opts.skipSave) {
        this._saveCurrentPageOverlays();
        this.tikiHistory = [];
        this.activeTikiEntry = null;
        this._keepNotesPicture(prevPage);
        this.clearAiOverlays(false);
      }
      slot.querySelectorAll(".wb-slot-ai").forEach((n) => n.remove());

      this._activePageNum = pNum;
      if (this.sourceType === "pdf") this.pdfPage = pNum;
      else if (this.sourceType === "image") this.imageIdx = pNum - 1;

      // 직전 페이지에 내가 쓴 S펜 필기가 있었다면 정적 미리보기로 남겨 둔다
      if (changed && prevPage > 0) this._paintSlotInkPreview(prevPage);

      // 새 활성 페이지에서는 정적 필기 미리보기를 치우고 실시간 필기 레이어를 올린다
      const oldPreview = slot.querySelector(".wb-slot-ink");
      if (oldPreview) { oldPreview.width = 0; oldPreview.height = 0; oldPreview.remove(); }

      this._clearPdfDetail();
      this.activeLayerEl.classList.remove("hidden");
      slot.appendChild(this.activeLayerEl);
      if (this.paperExt) slot.after(this.paperExt);

      this.mediaStageEl = slot;
      const slotCanvas = slot.querySelector(".wb-slot-canvas");
      this.pdfCanvas = slotCanvas || null;
      this.pdfCtx = slotCanvas ? slotCanvas.getContext("2d") : null;
      this.imageView = slot.querySelector("img.wb-media-node") || null;

      const sz = this._slotSizeFor(pNum);
      const w = slot.offsetWidth || sz.w;
      const h = slot.offsetHeight || sz.h;
      this._setMediaDisplaySize(w, h);

      if (this.sourceType === "pdf") {
        const availW = this._availPageWidth();
        const k = `${pNum}@${this.zoom.toFixed(2)}@${Math.round(availW)}`;
        this._pdfMeta = this.pdfPageCache.get(k) || null;
        this.pageLabel = `PDF 교재 ${this.pdfPage}/${this.pdfTotal}쪽`;
      } else if (this.sourceType === "image") {
        this._pdfMeta = null;
        this.pageLabel = `교재 이미지 ${this.imageIdx + 1}/${this.imageUrls.length}`;
      } else if (this.sourceType === "sample") {
        this._pdfMeta = null;
        this.pageLabel = "샘플 수학 문제집 (1쪽)";
      }

      this.inkEngine?.setPage(this._currentPageKey());
      if (changed && !opts.skipRestore) {
        this.clearAiOverlays(false);
        this._restorePageOverlays(this._currentPageKey());
      }
      this._syncUi();
      if (this.sourceType === "pdf" && this._pdfMeta?.needsDetail && !opts.skipDetail) {
        this._schedulePdfDetail(40);
      }
    }

    async _syncVisiblePages(force = false) {
      if (!this.hasSource() || !this._pageSlots.length) return;
      const { firstVis, lastVis, centerPage } = this._findVisibleRange();
      if (this.pageInputEl && document.activeElement !== this.pageInputEl) {
        this.pageInputEl.value = String(centerPage);
      }

      if (this.sourceType === "image") {
        for (let p = firstVis; p <= lastVis; p++) {
          if (p !== this._activePageNum) this._paintSlotInkPreview(p);
        }
        return;
      }
      if (this.sourceType !== "pdf" || !this.pdfDoc) return;

      const seq = ++this._visSyncSeq;
      const availW = this._availPageWidth();
      if (this.pdfRenderTask && (force || this._renderingPdfPage < firstVis - 1 || this._renderingPdfPage > lastVis + 1)) {
        try { this.pdfRenderTask.cancel(); } catch (_) {}
        this.pdfRenderTask = null;
      }

      // 멀리 벗어난 페이지의 캔버스 메모리는 즉시 회수 (386쪽 PDF도 가볍게 유지)
      const keepLo = Math.max(1, firstVis - 2);
      const keepHi = Math.min(this.pdfTotal, lastVis + 2);
      for (let i = 0; i < this._pageSlots.length; i++) {
        const p = i + 1;
        if ((p >= keepLo && p <= keepHi) || p === this._activePageNum) continue;
        const slot = this._pageSlots[i];
        const c = slot.querySelector(".wb-slot-canvas");
        if (c) { c.width = 0; c.height = 0; c.remove(); }
        const ic = slot.querySelector(".wb-slot-ink");
        if (ic) { ic.width = 0; ic.height = 0; ic.remove(); }
      }

      // 가운데(지금 보는) 페이지 먼저 → 바로 아래/위 이웃 → 나머지 보이는 페이지 순서로 렌더
      const order = [];
      const addP = (p) => { if (p >= 1 && p <= this.pdfTotal && !order.includes(p)) order.push(p); };
      addP(centerPage);
      addP(centerPage + 1);
      addP(centerPage - 1);
      for (let p = firstVis; p <= lastVis; p++) addP(p);

      const vp = this.viewportEl;
      for (const p of order) {
        if (seq !== this._visSyncSeq || this.sourceType !== "pdf" || !this.pdfDoc) return;
        const slot = this._pageSlots[p - 1];
        if (!slot) continue;
        const wantKey = `${p}@${this.zoom.toFixed(2)}@${Math.round(availW)}`;
        let canvas = slot.querySelector(".wb-slot-canvas");
        if (!force && canvas && canvas.dataset.renderKey === wantKey && canvas.width > 0) {
          if (p === this._activePageNum) {
            this.pdfCanvas = canvas;
            this.pdfCtx = canvas.getContext("2d");
            this._pdfMeta = this.pdfPageCache.get(wantKey) || this._pdfMeta;
          } else {
            this._paintSlotInkPreview(p);
          }
          continue;
        }
        let rendered;
        try {
          rendered = await this._renderPdfPageToOffscreen(p);
        } catch (err) {
          if (seq !== this._visSyncSeq || err?.name === "RenderingCancelledException") return;
          console.warn(`PDF ${p}쪽 렌더 실패:`, err);
          continue;
        }
        if (seq !== this._visSyncSeq || !rendered) return;

        // 페이지 고유 비율이 기본과 다르면(예: 가로 페이지 섞임) 높이 보정
        const ratio = rendered.cssH / Math.max(1, rendered.cssW);
        this._pageRatios.set(p, ratio);
        const newW = Math.max(260, Math.round(rendered.cssW));
        const newH = Math.max(200, Math.round(rendered.cssH));
        const oldH = slot.offsetHeight || newH;
        if (Math.abs(newH - oldH) > 3 || Math.abs(newW - (slot.offsetWidth || newW)) > 3) {
          slot.style.width = `${newW}px`;
          slot.style.height = `${newH}px`;
          slot.style.setProperty("--wb-scale", Math.max(0.35, newW / REF_STAGE_W).toFixed(4));
          if (vp && p < centerPage) vp.scrollTop += (newH - oldH);
        }

        if (!canvas) {
          canvas = document.createElement("canvas");
          canvas.className = "wb-media-node wb-slot-canvas";
          slot.prepend(canvas);
        }
        canvas.width = rendered.hiW;
        canvas.height = rendered.hiH;
        canvas.dataset.renderKey = wantKey;
        const ctx = canvas.getContext("2d");
        ctx.clearRect(0, 0, rendered.hiW, rendered.hiH);
        ctx.drawImage(rendered.canvas, 0, 0);
        window.BookBoard?.invalidate?.(p);

        if (p === 1 && !this.coverThumb) this._captureCoverFromSource(canvas);

        if (p === this._activePageNum) {
          this.pdfCanvas = canvas;
          this.pdfCtx = ctx;
          this._pdfMeta = rendered;
          this._snapGridCache = null;
          if (Math.abs(newH - oldH) > 3) this._setMediaDisplaySize(newW, newH);
          if (rendered.needsDetail && !this._zooming) this._schedulePdfDetail(30);
        } else {
          this._paintSlotInkPreview(p);
        }
      }
    }

    _setMediaDisplaySize(cssW, cssH) {
      this._fitW = this.viewportEl?.clientWidth || 0;   // 이 너비에 맞춰 그렸다 (창이 바뀌면 다시 맞춘다)
      const w = Math.max(260, Math.round(cssW));
      const h = Math.max(200, Math.round(cssH));
      this._fitSize = { w, h };
      if (this.mediaStageEl) {
        this.mediaStageEl.style.width = `${w}px`;
        this.mediaStageEl.style.height = `${h}px`;
        this.mediaStageEl.style.setProperty("--wb-scale", Math.max(0.35, w / REF_STAGE_W).toFixed(4));
      }
      if (this.paperExt) {
        this.paperExt.style.width = `${w}px`;
        this.paperExt.style.setProperty("--wb-scale", Math.max(0.35, w / REF_STAGE_W).toFixed(4));
      }
      if (this.inkCanvas) {
        // 실제 픽셀은 화면 해상도만큼 촘촘하게(가는 펜 선도 또렷하게). 화면 크기는 CSS(100%)가 맞춘다
        const ds = window.StudyInk?.inkCanvasScale?.(w, h) || 1;
        this.inkCanvas.width = Math.round(w * ds);
        this.inkCanvas.height = Math.round(h * ds);
        this.inkEngine?.redraw();
      }
      this.svgW = 1000;
      this.svgH = Math.max(360, Math.round(1000 * (h / w)));
      if (this.aiSvg) {
        this.aiSvg.setAttribute("viewBox", `0 0 ${this.svgW} ${this.svgH}`);
      }
      this._snapGridCache = null;
    }

    _sx(nx) {
      return Math.max(0, Math.min(this.svgW, Number(nx) || 0));
    }

    _sy(ny) {
      const h = this.svgH || 674;
      return Math.max(0, Math.min(h, ((Number(ny) || 0) / 1000) * h));
    }

    _clearPdfCache() {
      this.pdfPageCache.clear();
    }

    _pdfTargetDpr() {
      // 태블릿·휴대폰의 실제 고해상도(DPR 2~3)에 맞춰 확대해도 PDF 글씨·수식이 깨지지 않게 렌더링
      return Math.max(1.5, Math.min(window.devicePixelRatio || 1, 3));
    }

    _clampRenderScale(baseW, baseH, desiredScale, maxSide, maxPixels) {
      const w = Math.max(1, baseW), h = Math.max(1, baseH);
      const bySide = Math.min(maxSide / w, maxSide / h);
      const byArea = Math.sqrt(maxPixels / (w * h));
      return Math.max(0.2, Math.min(desiredScale, bySide, byArea));
    }

    _clearPdfDetail() {
      this._pdfDetailSeq += 1;
      if (this.pdfDetailTimer) { clearTimeout(this.pdfDetailTimer); this.pdfDetailTimer = null; }
      if (this.pdfDetailTask) { try { this.pdfDetailTask.cancel(); } catch (_) {} this.pdfDetailTask = null; }
      this._detailBounds = null;
      this.pdfDetailCanvas?.classList.add("hidden");
    }

    _getVisibleStageRect() {
      const st = this.mediaStageEl, vp = this.viewportEl;
      if (!st || !vp) return null;
      const stageW = this._fitSize?.w || st.offsetWidth;
      const stageH = this._fitSize?.h || st.offsetHeight;
      if (!stageW || !stageH) return null;
      const sr = st.getBoundingClientRect();
      const vr = vp.getBoundingClientRect();
      const left = Math.max(0, Math.floor(vr.left - sr.left));
      const top = Math.max(0, Math.floor(vr.top - sr.top));
      const right = Math.min(stageW, Math.ceil(vr.right - sr.left));
      const bottom = Math.min(stageH, Math.ceil(vr.bottom - sr.top));
      if (right <= left || bottom <= top) return null;
      return { left, top, right, bottom, stageW, stageH, vpW: vr.width, vpH: vr.height };
    }

    _schedulePdfDetail(delay = 110) {
      if (this.pdfDetailTimer) clearTimeout(this.pdfDetailTimer);
      if (this.sourceType !== "pdf" || !this.pdfDoc || !this._pdfMeta?.needsDetail) return;
      if (this._zooming || this._turningPage) return;
      this.pdfDetailTimer = setTimeout(() => {
        this.pdfDetailTimer = null;
        this._renderPdfDetailNow();
      }, delay);
    }

    // 크게 확대했을 때: 전체 페이지는 메모리 안전한 베이스 캔버스로 유지하고, 지금 눈앞에 보이는 영역만 실제 화면 해상도 벡터로 선명하게 덧그린다
    async _renderPdfDetailNow() {
      if (this.sourceType !== "pdf" || !this.pdfDoc || !this.pdfDetailCanvas || !this._pdfMeta?.needsDetail) return;
      if (this._zooming || this._turningPage) return;
      const vis = this._getVisibleStageRect();
      if (!vis) return;
      const meta = this._pdfMeta;
      const pNum = this.pdfPage;
      const zoomSnap = this.zoom;

      const padX = Math.round(vis.vpW * 0.18);
      const padY = Math.round(vis.vpH * 0.18);
      const tileL = Math.max(0, vis.left - padX);
      const tileT = Math.max(0, vis.top - padY);
      const tileR = Math.min(vis.stageW, vis.right + padX);
      const tileB = Math.min(vis.stageH, vis.bottom + padY);
      const tileW = Math.max(1, tileR - tileL);
      const tileH = Math.max(1, tileB - tileT);

      const targetDpr = this._pdfTargetDpr();
      const effDpr = this._clampRenderScale(tileW, tileH, targetDpr, MAX_TILE_SIDE, MAX_TILE_PIXELS);
      const cssScaleX = vis.stageW / Math.max(1, meta.baseW);
      const renderScale = cssScaleX * effDpr;
      if (renderScale <= meta.renderScale * 1.04) return;

      const seq = ++this._pdfDetailSeq;
      if (this.pdfDetailTask) { try { this.pdfDetailTask.cancel(); } catch (_) {} this.pdfDetailTask = null; }

      try {
        const page = await this.pdfDoc.getPage(pNum);
        if (seq !== this._pdfDetailSeq || this.sourceType !== "pdf" || this.pdfPage !== pNum || Math.abs(this.zoom - zoomSnap) > 0.001) return;

        const hiW = Math.max(1, Math.round(tileW * effDpr));
        const hiH = Math.max(1, Math.round(tileH * effDpr));
        const off = document.createElement("canvas");
        off.width = hiW;
        off.height = hiH;
        const ctx = off.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, hiW, hiH);

        const tileVp = page.getViewport({ scale: renderScale });
        const ox = tileL * effDpr;
        const oy = tileT * effDpr;
        const task = page.render({
          canvasContext: ctx,
          viewport: tileVp,
          transform: [1, 0, 0, 1, -ox, -oy],
          intent: "display",
        });
        this.pdfDetailTask = task;
        try {
          await task.promise;
        } finally {
          if (this.pdfDetailTask === task) this.pdfDetailTask = null;
        }
        if (seq !== this._pdfDetailSeq || this.sourceType !== "pdf" || this.pdfPage !== pNum || Math.abs(this.zoom - zoomSnap) > 0.001) return;

        const dc = this.pdfDetailCanvas;
        dc.width = hiW;
        dc.height = hiH;
        dc.style.left = `${tileL}px`;
        dc.style.top = `${tileT}px`;
        dc.style.width = `${tileW}px`;
        dc.style.height = `${tileH}px`;
        const dctx = dc.getContext("2d");
        dctx.clearRect(0, 0, hiW, hiH);
        dctx.drawImage(off, 0, 0);
        dc.classList.remove("hidden");
        this._detailBounds = { left: tileL, top: tileT, right: tileR, bottom: tileB, zoom: zoomSnap, page: pNum, effDpr };
      } catch (err) {
        if (err?.name !== "RenderingCancelledException") console.warn("고해상도 PDF 부분 렌더 실패:", err);
      }
    }

    async _renderPdfPageToOffscreen(pNum) {
      const availW = this._availPageWidth();
      const key = `${pNum}@${this.zoom.toFixed(2)}@${Math.round(availW)}`;
      if (this.pdfPageCache.has(key)) {
        const hit = this.pdfPageCache.get(key);
        this.pdfPageCache.delete(key);
        this.pdfPageCache.set(key, hit);
        return hit;
      }
      const page = await this.pdfDoc.getPage(pNum);
      const baseVp = page.getViewport({ scale: 1.0 });
      const fitScale = (availW / baseVp.width) * this.zoom;
      const cssVp = page.getViewport({ scale: fitScale });
      const targetDpr = this._pdfTargetDpr();
      const idealScale = fitScale * targetDpr;
      const renderScale = this._clampRenderScale(baseVp.width, baseVp.height, idealScale, MAX_BASE_SIDE, MAX_BASE_PIXELS);
      const hiVp = page.getViewport({ scale: renderScale });

      const off = document.createElement("canvas");
      off.width = Math.max(1, Math.round(hiVp.width));
      off.height = Math.max(1, Math.round(hiVp.height));
      const offCtx = off.getContext("2d");
      offCtx.fillStyle = "#ffffff";
      offCtx.fillRect(0, 0, off.width, off.height);
      const task = page.render({ canvasContext: offCtx, viewport: hiVp, intent: "display" });
      this.pdfRenderTask = task;
      this._renderingPdfPage = pNum;
      try {
        await task.promise;
      } finally {
        if (this.pdfRenderTask === task) {
          this.pdfRenderTask = null;
          this._renderingPdfPage = 0;
        }
      }
      const needsDetail = renderScale < idealScale * 0.96;
      const entry = {
        canvas: off,
        cssW: cssVp.width,
        cssH: cssVp.height,
        hiW: off.width,
        hiH: off.height,
        baseW: baseVp.width,
        baseH: baseVp.height,
        fitScale,
        renderScale,
        idealScale,
        needsDetail,
      };
      this.pdfPageCache.set(key, entry);
      if (this.pdfPageCache.size > 7) {
        const oldest = this.pdfPageCache.keys().next().value;
        if (oldest) this.pdfPageCache.delete(oldest);
      }
      return entry;
    }

    _captureCoverFromSource(src) {
      if (!src) return;
      try {
        const sw = src.naturalWidth || src.width || 0;
        const sh = src.naturalHeight || src.height || 0;
        if (!sw || !sh) return;
        const tw = 300;
        const th = Math.max(160, Math.min(480, Math.round((tw / sw) * sh)));
        const c = document.createElement("canvas");
        c.width = tw;
        c.height = th;
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, tw, th);
        ctx.drawImage(src, 0, 0, sw, sh, 0, 0, tw, th);
        this.coverThumb = c.toDataURL("image/jpeg", 0.72);
      } catch (_) {}
    }

    // restoring: 저장된 수업을 다시 펼칠 때. 이땐 "새 파일을 열었다"고 알리지 않는다 (다시 저장할 필요 없음)
    async loadPdfFile(file, restoring = false, initialPage = 1) {
      this._figScan = null;
      if (!file) return;
      if (!window.pdfjsLib) {
        this.opts.onError?.("PDF 뷰어를 불러오지 못했어요. 인터넷 연결을 확인하거나 문제 사진으로 열어 보세요.");
        return;
      }
      initPdfWorker();
      this._clearPdfCache();
      this._clearPdfDetail();
      this._pageRatios.clear();
      this._imgNatW.clear();
      if (!restoring) { this.coverThumb = ""; this.zoom = 1.0; }
      this.pageOverlaysMap.clear();
      this.inkEngine?.pages.clear();
      this.clearAiOverlays(true);

      const buf = await file.arrayBuffer();
      let doc;
      try {
        doc = await window.pdfjsLib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false }).promise;
      } catch (_) {
        doc = await window.pdfjsLib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, disableWorker: true }).promise;
      }
      this.pdfDoc = doc;
      this.pdfTotal = doc.numPages || 1;
      const startPage = Math.max(1, Math.min(this.pdfTotal, Math.trunc(Number(initialPage) || 1)));
      this.pdfPage = startPage;
      this.sourceType = "pdf";
      this.files = [file];
      this.libMeta = null;

      try {
        const p1 = await doc.getPage(1);
        const bvp = p1.getViewport({ scale: 1.0 });
        this._defaultPageRatio = Math.max(0.4, Math.min(3.0, bvp.height / Math.max(1, bvp.width)));
        this._pageRatios.set(1, this._defaultPageRatio);
      } catch (_) {
        this._defaultPageRatio = 1.414;
      }

      this._showViewport();
      await new Promise((r) => requestAnimationFrame(r));
      this._buildPageSlots(this.pdfTotal);
      if (this.viewportEl) {
        this._ignoreScrollDockUntil = performance.now() + 260;
        const targetSlot = this._pageSlots[startPage - 1];
        this.viewportEl.scrollTop = startPage > 1 && targetSlot ? Math.max(0, targetSlot.offsetTop - 12) : 0;
      }
      this._dockActiveLayer(startPage, { skipSave: true, skipRestore: true, skipDetail: true });
      await this._syncVisiblePages(true);
      this.pageLabel = `${file.name} (${this.pdfPage}/${this.pdfTotal}쪽)`;
      this._syncUi();
      if (!restoring) this.opts.onSourceChange?.(file.name);
    }

    // 도서관의 PDF 책을 Range 스트리밍으로 바로 펼친다 (원하는 쪽부터 필기·AI 첨삭 가능)
    async loadPdfUrl(url, meta = {}, restoring = false, initialPage = 1) {
      this._figScan = null;
      if (!url) return;
      if (!window.pdfjsLib) {
        this.opts.onError?.("PDF 뷰어를 불러오지 못했어요. 잠시 후 다시 열어 주세요.");
        return;
      }
      initPdfWorker();
      this._clearPdfCache();
      this._clearPdfDetail();
      this._pageRatios.clear();
      this._imgNatW.clear();
      if (!restoring) { this.coverThumb = meta.cover || ""; this.zoom = 1.0; }
      this.pageOverlaysMap.clear();
      this.inkEngine?.pages.clear();
      this.clearAiOverlays(true);

      const srcOpt = { isEvalSupported: false, url, httpHeaders: meta.headers || {}, disableAutoFetch: true, disableStream: false };
      let doc;
      try {
        doc = await window.pdfjsLib.getDocument(srcOpt).promise;
      } catch (_) {
        doc = await window.pdfjsLib.getDocument({ ...srcOpt, disableWorker: true }).promise;
      }
      this.pdfDoc = doc;
      this.pdfTotal = doc.numPages || 1;
      const startPage = Math.max(1, Math.min(this.pdfTotal, Math.trunc(Number(initialPage) || 1)));
      this.pdfPage = startPage;
      this.sourceType = "pdf";
      this.files = [];
      this.libMeta = meta.id ? { id: meta.id, title: meta.title || "", cover: meta.cover || "" } : null;

      try {
        const p1 = await doc.getPage(startPage);
        const bvp = p1.getViewport({ scale: 1.0 });
        this._defaultPageRatio = Math.max(0.4, Math.min(3.0, bvp.height / Math.max(1, bvp.width)));
        this._pageRatios.set(startPage, this._defaultPageRatio);
      } catch (_) {
        this._defaultPageRatio = 1.414;
      }

      this._showViewport();
      await new Promise((r) => requestAnimationFrame(r));
      this._buildPageSlots(this.pdfTotal);
      if (this.viewportEl) {
        this._ignoreScrollDockUntil = performance.now() + 260;
        const targetSlot = this._pageSlots[startPage - 1];
        this.viewportEl.scrollTop = startPage > 1 && targetSlot ? Math.max(0, targetSlot.offsetTop - 12) : 0;
      }
      this._dockActiveLayer(startPage, { skipSave: true, skipRestore: true, skipDetail: true });
      await this._syncVisiblePages(true);
      const title = meta.title || "도서관 교재";
      this.pageLabel = `${title} (${this.pdfPage}/${this.pdfTotal}쪽)`;
      this._syncUi();
      if (!restoring) this.opts.onSourceChange?.(title);
    }

    async _renderPdfPage(pageNum) {
      return this.goToPage(pageNum);
    }

    loadImageFiles(fileList, restoring = false) {
      this._figScan = null;
      const files = Array.from(fileList || []).filter((f) => (f.type || "").startsWith("image/"));
      if (!files.length) return;
      this.files = files;
      this.libMeta = null;
      this._clearPdfDetail();
      this._pageRatios.clear();
      this._imgNatW.clear();
      this._defaultPageRatio = 1.35;
      if (!restoring) { this.coverThumb = ""; this.zoom = 1.0; }
      this.pageOverlaysMap.clear();
      this.inkEngine?.pages.clear();
      this.tikiHistory = [];
      this.activeTikiEntry = null;
      this.imageUrls.forEach((u) => URL.revokeObjectURL(u));
      this.imageUrls = files.map((f) => URL.createObjectURL(f));
      this.imageIdx = 0;
      this.sourceType = "image";
      this.clearAiOverlays(true);
      this._showViewport();
      this._buildPageSlots(this.imageUrls.length);

      this.imageUrls.forEach((url, idx) => {
        const p = idx + 1;
        const slot = this._pageSlots[idx];
        if (!slot) return;
        const img = document.createElement("img");
        img.className = "wb-media-node";
        img.loading = idx < 2 ? "eager" : "lazy";
        img.alt = `교재 이미지 ${p}`;
        const onFit = () => {
          const nw = img.naturalWidth || 960;
          const nh = img.naturalHeight || 640;
          this._imgNatW.set(p, nw);
          this._pageRatios.set(p, nh / Math.max(1, nw));
          const { w, h } = this._slotSizeFor(p);
          const oldH = slot.offsetHeight || h;
          slot.style.width = `${w}px`;
          slot.style.height = `${h}px`;
          slot.style.setProperty("--wb-scale", Math.max(0.35, w / REF_STAGE_W).toFixed(4));
          if (this.viewportEl && p < this._activePageNum && Math.abs(h - oldH) > 2) {
            this.viewportEl.scrollTop += (h - oldH);
          }
          if (p === this._activePageNum) {
            this.imageView = img;
            this._setMediaDisplaySize(w, h);
          } else if (slot.querySelector(".wb-slot-ink")) {
            this._paintSlotInkPreview(p);
          }
          if (p === 1 && !this.coverThumb) {
            this._captureCoverFromSource(img);
            this.opts.onInkChange?.();
          }
        };
        img.onload = onFit;
        img.src = url;
        slot.prepend(img);
        if (img.complete && img.naturalWidth) onFit();
      });

      if (this.viewportEl) {
        this._ignoreScrollDockUntil = performance.now() + 260;
        this.viewportEl.scrollTop = 0;
      }
      this._dockActiveLayer(1, { skipSave: true, skipRestore: true });
      if (!restoring) this.opts.onSourceChange?.(files.length > 1 ? `문제 사진 ${files.length}장` : files[0].name || "문제 사진");
    }

    loadSampleWorkbook(restoring = false) {
      this._figScan = null;
      this.files = [];
      this._clearPdfDetail();
      this._pageRatios.clear();
      this._imgNatW.clear();
      this._defaultPageRatio = 620 / 920;
      if (!restoring) { this.coverThumb = ""; this.zoom = 1.0; }
      this.pageOverlaysMap.clear();
      this.inkEngine?.pages.clear();
      this.tikiHistory = [];
      this.activeTikiEntry = null;
      this.sourceType = "sample";
      this.pageLabel = "샘플 수학 문제집 (1쪽)";
      this.clearAiOverlays(true);
      this._showViewport();
      this._buildPageSlots(1);
      const slot = this._pageSlots[0];
      if (slot) {
        const c = document.createElement("canvas");
        c.className = "wb-media-node wb-slot-canvas";
        slot.prepend(c);
      }
      if (this.viewportEl) this.viewportEl.scrollTop = 0;
      this._dockActiveLayer(1, { skipSave: true, skipRestore: true });
      this._renderSampleWorkbook();
      requestAnimationFrame(() => { if (this.sourceType === "sample") this._renderSampleWorkbook(); });
      if (!restoring) this.opts.onSourceChange?.("샘플 문제");
    }

    _renderSampleWorkbook() {
      const slot = this._pageSlots[0];
      if (!slot) return;
      let canvas = this.pdfCanvas || slot.querySelector(".wb-slot-canvas");
      if (!canvas) {
        canvas = document.createElement("canvas");
        canvas.className = "wb-media-node wb-slot-canvas";
        slot.prepend(canvas);
      }
      this.pdfCanvas = canvas;
      this.pdfCtx = canvas.getContext("2d");
      if (!this.pdfCtx) return;

      const baseW = 920;
      const baseH = 620;
      const { w: cssW, h: cssH } = this._slotSizeFor(1);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      this._hideAllMediaNodes();
      this.pdfCanvas.classList.remove("hidden");
      this.pdfCanvas.width = Math.round(baseW * dpr);
      this.pdfCanvas.height = Math.round(baseH * dpr);
      this._setMediaDisplaySize(cssW, cssH);

      const ctx = this.pdfCtx;
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, baseW, baseH);

      ctx.fillStyle = "#1f2a44";
      ctx.font = "800 18px 'Malgun Gothic', sans-serif";
      ctx.fillText("개념 확인 워크북  |  II. 이차함수와 그래프", 36, 44);
      ctx.fillStyle = "#64748b";
      ctx.font = "600 12.5px 'Malgun Gothic', sans-serif";
      ctx.textAlign = "right";
      ctx.fillText("p. 42", baseW - 36, 44);
      ctx.textAlign = "left";
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(36, 58);
      ctx.lineTo(baseW - 36, 58);
      ctx.stroke();

      ctx.fillStyle = "#0f172a";
      ctx.font = "800 16px 'Malgun Gothic', sans-serif";
      ctx.fillText("01.", 36, 110);
      ctx.font = "600 15.5px 'Malgun Gothic', sans-serif";
      ctx.fillText("이차함수  y = x² - 4x + 7  의 그래프에 대하여", 70, 110);
      ctx.fillText("꼭짓점의 좌표와 최솟값을 구하시오.", 70, 138);

      ctx.strokeStyle = "#94a3b8";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(95, 290); ctx.lineTo(315, 290);
      ctx.moveTo(155, 175); ctx.lineTo(155, 325);
      ctx.stroke();
      ctx.strokeStyle = "#2563eb";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (let px = 0; px <= 140; px += 4) {
        const dx = (px - 75) / 22;
        const py = 252 - dx * dx * 8.5;
        if (px === 0) ctx.moveTo(155 + px - 15, py);
        else ctx.lineTo(155 + px - 15, py);
      }
      ctx.stroke();
      ctx.fillStyle = "#475569";
      ctx.font = "500 12.5px 'Malgun Gothic', sans-serif";
      ctx.fillText("(참고) 아래로 볼록한 포물선 y = (x - p)² + q", 70, 344);

      ctx.strokeStyle = "#e2e8f0";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(36, 385);
      ctx.lineTo(baseW - 36, 385);
      ctx.stroke();

      ctx.fillStyle = "#0f172a";
      ctx.font = "800 16px 'Malgun Gothic', sans-serif";
      ctx.fillText("02.", 36, 420);
      ctx.font = "600 15px 'Malgun Gothic', sans-serif";
      ctx.fillText("직선 y = 2x + k 가 포물선 y = x² - 2x + 5 와 서로 다른 두 점에서 만나도록 하는", 70, 420);
      ctx.fillText("실수 k 의 값의 범위를 판별식 D 를 이용하여 구한 것은? [4점]", 70, 448);

      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(70, 466, baseW - 106, 62);
      ctx.strokeStyle = "#cbd5e1";
      ctx.strokeRect(70, 466, baseW - 106, 62);
      ctx.fillStyle = "#334155";
      ctx.font = "500 13.5px 'Malgun Gothic', sans-serif";
      ctx.fillText("<보기>  두 식을 같다고 놓으면  x² - 4x + (5 - k) = 0  이고,  서로 다른 두 실근 ⇔ D/4 > 0", 86, 494);
      ctx.fillText("주의: 접할 때는 D = 0, 만나지 않을 때는 D < 0 인 성질을 정확히 구분해야 한다.", 86, 518);

      ctx.fillStyle = "#1e293b";
      ctx.font = "600 14.5px 'Malgun Gothic', sans-serif";
      ctx.fillText("① k > 1          ② k ≥ 1          ③ k < 1          ④ k > -1          ⑤ k < 5", 70, 566);

      ctx.restore();
      if (!this.coverThumb) this._captureCoverFromSource(this.pdfCanvas);
      this._snapGridCache = null;
      this._syncUi();
    }

    _saveCurrentPageOverlays() {
      const key = this._currentPageKey();
      const saved = this.overlays
        .filter((ov) => ov.res)
        .map((ov) => ({ res: ov.res, marginBox: ov.marginBox ? { ...ov.marginBox } : null, isExt: !!ov.isExt, coBoxes: ov.coBoxes }));
      this.pageOverlaysMap.set(key, saved);
    }

    _restorePageOverlays(key) {
      const items = this.pageOverlaysMap.get(key) || [];
      for (const it of items) {
        this.renderOverlayAnswer(it.res, true, it.marginBox, it.isExt, it.coBoxes);
      }
    }

    async goToPage(pageNum) {
      const targetNum = Math.trunc(Number(pageNum));
      if (!Number.isFinite(targetNum) || !this._pageSlots.length) {
        this._syncUi();
        return false;
      }
      const tot = this.sourceType === "pdf" ? this.pdfTotal : this.sourceType === "image" ? this.imageUrls.length : 1;
      if (tot < 1) {
        this._syncUi();
        return false;
      }
      const target = Math.max(1, Math.min(tot, targetNum));
      const slot = this._pageSlots[target - 1];
      if (!slot) {
        this._syncUi();
        return false;
      }

      if (this._scrollDockTimer) { clearTimeout(this._scrollDockTimer); this._scrollDockTimer = null; }
      this._turningPage = true;
      const turnSeq = ++this._pageTurnSeq;
      try {
        if (this.viewportEl) {
          this._ignoreScrollDockUntil = performance.now() + 280;
          this.viewportEl.scrollTop = Math.max(0, slot.offsetTop - 12);
        }
        this._dockActiveLayer(target);
        await this._syncVisiblePages();
        if (turnSeq !== this._pageTurnSeq) return false;
        this._syncUi();
        return true;
      } finally {
        if (turnSeq === this._pageTurnSeq) this._turningPage = false;
      }
    }

    async stepPage(delta) {
      const step = Math.trunc(Number(delta) || 0);
      if (!step) return false;
      const cur = this.sourceType === "pdf" ? this.pdfPage : this.imageIdx + 1;
      return this.goToPage(cur + step);
    }

    _findSlotAtClientY(clientY) {
      if (!this._pageSlots.length) return this.mediaStageEl;
      const { firstVis, lastVis } = this._findVisibleRange();
      let best = this.mediaStageEl || this._pageSlots[0];
      let bestDist = Infinity;
      for (let p = Math.max(1, firstVis - 1); p <= Math.min(this._pageSlots.length, lastVis + 1); p++) {
        const s = this._pageSlots[p - 1];
        const r = s.getBoundingClientRect();
        if (clientY >= r.top && clientY <= r.bottom) return s;
        const d = Math.min(Math.abs(clientY - r.top), Math.abs(clientY - r.bottom));
        if (d < bestDist) { bestDist = d; best = s; }
      }
      return best;
    }

    async setZoom(nextZoom, opts = {}) {
      this.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number(nextZoom) || 1.0));
      this._clearPdfCache();
      this._clearPdfDetail();
      this._resizeAllSlots();
      if (this.sourceType === "pdf") {
        await this._syncVisiblePages(true);
      } else if (this.sourceType === "sample") {
        this._renderSampleWorkbook();
      } else if (this.sourceType === "image") {
        await this._syncVisiblePages(true);
      }
    }

    // 손가락 확대·축소, −/+ 버튼: 손가락(또는 화면 가운데) 아래 지점이 제자리에 머물게 확대한다.
    // 386쪽 전체를 변형하지 않고 지금 보이는 한 쪽만 확대 애니메이션한 뒤 전체 슬롯 크기를 한 번에 갱신한다.
    async _zoomAround(z, anchorSlot, rx, ry, sx, sy, wait = 0) {
      const st = anchorSlot || this.mediaStageEl;
      const vp = this.viewportEl;
      if (!st || !vp || this._zooming) return;
      this._zooming = true;
      const anchorPage = Number(st.dataset.page) || this._activePageNum || 1;
      try {
        if (wait) await new Promise((r) => setTimeout(r, wait));
        this.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number(z) || 1.0));
        this._clearPdfCache();
        this._clearPdfDetail();
        this._resizeAllSlots();
        st.classList.remove("zooming");
        st.style.transition = "";
        st.style.transform = "";
        st.style.transformOrigin = "";
        const nr = st.getBoundingClientRect();
        this._ignoreScrollDockUntil = performance.now() + 280;
        vp.scrollLeft += nr.left + rx * nr.width - sx;
        vp.scrollTop += nr.top + ry * nr.height - sy;
        if (anchorPage !== this._activePageNum) {
          this._dockActiveLayer(anchorPage, { skipDetail: true });
        }
        if (this.sourceType === "pdf") {
          await this._syncVisiblePages(true);
        } else if (this.sourceType === "sample") {
          this._renderSampleWorkbook();
        } else if (this.sourceType === "image") {
          await this._syncVisiblePages(true);
        }
      } finally {
        st.classList.remove("zooming");
        st.style.transition = "";
        st.style.transform = "";
        st.style.transformOrigin = "";
        this._zooming = false;
      }
      if (this.sourceType === "pdf" && this._pdfMeta?.needsDetail) {
        this._renderPdfDetailNow();
      }
    }

    zoomBy(dz) {
      const vp = this.viewportEl;
      if (!vp || this._zooming || !this.hasSource()) return;
      const z = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, this.zoom + dz));
      if (Math.abs(z - this.zoom) < 0.01) return;
      const vr = vp.getBoundingClientRect();
      const cx = vr.left + vr.width / 2;
      const cy = vr.top + vr.height * 0.45;
      const st = this._findSlotAtClientY(cy);
      if (!st) return;
      const sr = st.getBoundingClientRect();
      const ox = cx - sr.left;
      const oy = cy - sr.top;
      const rx = ox / Math.max(1, sr.width);
      const ry = oy / Math.max(1, sr.height);
      st.classList.add("zooming");
      st.style.transformOrigin = `${ox}px ${oy}px`;
      st.style.transition = "transform .16s ease-out";
      st.style.transform = `scale(${(z / this.zoom).toFixed(3)})`;
      this._zoomAround(z, st, rx, ry, cx, cy, 160);
    }

    _scheduleDockCheck(delay = 95) {
      if (this._scrollDockTimer) clearTimeout(this._scrollDockTimer);
      this._scrollDockTimer = setTimeout(() => {
        this._scrollDockTimer = null;
        if (!this.hasSource() || this._zooming || this._turningPage) return;
        if (performance.now() < (this._ignoreScrollDockUntil || 0)) return;
        // 손가락으로 밀거나 펜으로 쓰는 도중에는 캔버스를 다른 쪽으로 옮기지 않고 끝난 뒤 옮긴다
        if (this.inkEngine?.drawing || this.inkEngine?._pan) {
          this._scheduleDockCheck(120);
          return;
        }
        const { centerPage } = this._findVisibleRange();
        if (centerPage !== this._activePageNum) {
          this._dockActiveLayer(centerPage);
        }
      }, delay);
    }

    _bindSwipeAndKeys() {
      const vp = this.viewportEl;
      if (!vp) return;
      const isChild = (t) => !!(t && t.closest && t.closest(".wb-ink-flow, button, a, input"));
      // 펜으로 쓰는 중·직후의 터치(손바닥, 펜이 함께 보내는 터치)는 확대에 쓰지 않는다
      const penBusy = () => !!this.inkEngine && (this.inkEngine.activePenPointerId !== null || performance.now() - this.inkEngine.lastPenUpTs < 450);

      // 두 손가락 확대·축소 (세로 스크롤은 기본 스크롤·손가락 이동으로 자연스럽게 처리)
      let pinch = null;
      vp.addEventListener("touchstart", (e) => {
        if (penBusy()) return;
        if (e.touches.length === 2) {
          this.inkEngine?.stopPan?.();
          if (this._zooming || !this.hasSource()) return;
          const a = e.touches[0], b = e.touches[1];
          const mx = (a.clientX + b.clientX) / 2, my = (a.clientY + b.clientY) / 2;
          const anchor = this._findSlotAtClientY(my);
          if (!anchor) return;
          const r = anchor.getBoundingClientRect();
          const ox = mx - r.left, oy = my - r.top;
          pinch = {
            anchor,
            dist: Math.max(10, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)),
            base: this.zoom,
            next: this.zoom,
            ox, oy,
            rx: ox / Math.max(1, r.width),
            ry: oy / Math.max(1, r.height),
            mx, my, cx: mx, cy: my,
          };
          anchor.classList.add("zooming");
          anchor.style.transition = "";
          anchor.style.transformOrigin = `${ox}px ${oy}px`;
        }
      }, { passive: true });

      for (const ev of ["wheel", "touchmove"]) vp.addEventListener(ev, () => { this._follow = false; }, { passive: true });
      vp.addEventListener("touchmove", (e) => {
        if (!pinch || e.touches.length !== 2) return;
        e.preventDefault();
        const a = e.touches[0], b = e.touches[1];
        const d = Math.max(10, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY));
        pinch.next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, pinch.base * (d / pinch.dist)));
        pinch.cx = (a.clientX + b.clientX) / 2;
        pinch.cy = (a.clientY + b.clientY) / 2;
        pinch.anchor.style.transform =
          `translate(${(pinch.cx - pinch.mx).toFixed(1)}px, ${(pinch.cy - pinch.my).toFixed(1)}px) scale(${(pinch.next / pinch.base).toFixed(3)})`;
      }, { passive: false });

      const endTouch = (commit) => {
        if (!pinch) return;
        const p = pinch;
        pinch = null;
        if (commit && Math.abs(p.next - this.zoom) > 0.02) {
          this._zoomAround(p.next, p.anchor, p.rx, p.ry, p.cx, p.cy);
          return;
        }
        const st = p.anchor;
        if (st) {
          st.style.transition = "transform .18s ease-out";
          st.style.transform = "";
          setTimeout(() => { st.classList.remove("zooming"); st.style.transition = ""; st.style.transformOrigin = ""; }, 200);
        }
      };
      vp.addEventListener("touchend", () => endTouch(true), { passive: true });
      vp.addEventListener("touchcancel", () => endTouch(false), { passive: true });

      // S펜을 다른 페이지 위에 가까이 대거나 바로 찍으면 그 페이지로 즉시 필기 레이어 이동
      if (this.pagesListEl) {
        this.pagesListEl.addEventListener("pointermove", (e) => {
          if (e.pointerType !== "pen" || !this.hasSource() || this._zooming || this.inkEngine?.drawing || this.inkEngine?._pan) return;
          const slot = e.target?.closest?.(".wb-page-slot");
          const p = Number(slot?.dataset.page);
          if (p && p !== this._activePageNum) this._dockActiveLayer(p);
        });
        this.pagesListEl.addEventListener("pointerdown", (e) => {
          if (!this.hasSource() || this._zooming || isChild(e.target)) return;
          const isPen = e.pointerType === "pen";
          const isMouse = e.pointerType === "mouse" && e.button === 0;
          if (!isPen && !isMouse) return;
          const slot = e.target?.closest?.(".wb-page-slot");
          const p = Number(slot?.dataset.page);
          if (!p || p === this._activePageNum) return;
          this._dockActiveLayer(p);
          this.inkEngine?.handlePointerDown(e);
        });
      }

      // 세로 스크롤: 현재 보고 있는 쪽 표시 실시간 갱신 + 보이는 쪽만 선명하게 렌더 + 멀리 벗어난 쪽 메모리 회수
      vp.addEventListener("scroll", () => {
        if (!this.hasSource() || this._zooming) return;
        if (!this._scrollRaf) {
          this._scrollRaf = requestAnimationFrame(() => {
            this._scrollRaf = 0;
            if (!this.hasSource() || this._zooming) return;
            if (performance.now() < (this._ignoreScrollDockUntil || 0)) return;
            const { centerPage } = this._findVisibleRange();
            if (this.pageInputEl && document.activeElement !== this.pageInputEl) {
              this.pageInputEl.value = String(centerPage);
            }
          });
        }
        if (this._scrollSyncTimer) clearTimeout(this._scrollSyncTimer);
        this._scrollSyncTimer = setTimeout(() => {
          this._scrollSyncTimer = null;
          if (this.hasSource() && !this._zooming) this._syncVisiblePages();
        }, 55);
        this._scheduleDockCheck(95);

        // 확대된 상태에서 다른 곳으로 스크롤하면 새로 보이는 부분을 고해상도 벡터로 다시 선명하게 그림
        if (this.sourceType === "pdf" && this._pdfMeta?.needsDetail && !this._turningPage) {
          const vis = this._getVisibleStageRect();
          if (vis) {
            const b = this._detailBounds;
            const covered = b && b.page === this.pdfPage && Math.abs(b.zoom - this.zoom) < 0.001 &&
              vis.left >= b.left + 4 && vis.top >= b.top + 4 && vis.right <= b.right - 4 && vis.bottom <= b.bottom - 4;
            if (!covered) this._schedulePdfDetail(110);
          }
        }
      }, { passive: true });

      // 트랙패드 두 손가락 확대·Ctrl+휠 확대도 선명하게 재렌더
      vp.addEventListener("wheel", (e) => {
        if (!e.ctrlKey || !this.opts.isVisible?.() || !this.hasSource()) return;
        e.preventDefault();
        this.zoomBy(e.deltaY < 0 ? 0.2 : -0.2);
      }, { passive: false });

      window.addEventListener("keydown", (e) => {
        if (!this.opts.isVisible?.() || !this.hasSource()) return;
        const tag = (document.activeElement?.tagName || "").toUpperCase();
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || document.activeElement?.isContentEditable) return;
        if (document.body.classList.contains("replaying")) return;
        if (e.key === "ArrowLeft") { e.preventDefault(); this.stepPage(-1); }
        else if (e.key === "ArrowRight") { e.preventDefault(); this.stepPage(1); }
      });
    }

    stopAudio() {
      this._playSeq += 1;
      if (this._cancelAudio) { try { this._cancelAudio(); } catch (_) {} this._cancelAudio = null; }
      this.overlays.forEach((ov) => { this._cancelEntryAnim(ov); this._applyProgress(ov, 1); });
      if (this._onPlayEnd) { const cb = this._onPlayEnd; this._onPlayEnd = null; try { cb(); } catch (_) {} }
    }

    clearAiOverlays(clearSaved = true) {
      this.stopAudio();
      this.overlays = [];
      this.activeTikiEntry = null;
      this.opts.onTikiChips?.([]);
      if (clearSaved) {
        this.pageOverlaysMap.delete(this._currentPageKey());
        this.tikiHistory = [];
      }
      if (this.aiSvg) this.aiSvg.innerHTML = "";
      if (this.marginLayer) this.marginLayer.innerHTML = "";
      if (this.paperExt) { this.paperExt.innerHTML = ""; this.paperExt.classList.add("hidden"); }
    }

    captureCompositeDataUrl() {
      if (!this.hasSource() || !this.mediaStageEl) return "";
      const cw = Math.max(320, this.mediaStageEl.clientWidth || this.inkCanvas.width);
      const ch = Math.max(240, this.mediaStageEl.clientHeight || this.inkCanvas.height);
      // 화면 폭과 상관없이 가로 1600칸으로 보낸다 (태블릿 화면 폭 그대로면 800칸쯤이라 작은 수식이 뭉개짐)
      const scale = 1600 / cw;
      const outW = Math.round(cw * scale), outH = Math.round(ch * scale);
      const off = document.createElement("canvas");
      off.width = outW; off.height = outH;
      const octx = off.getContext("2d");
      octx.fillStyle = "#ffffff";
      octx.fillRect(0, 0, outW, outH);
      if (this.sourceType === "image" && this.imageView?.complete) octx.drawImage(this.imageView, 0, 0, outW, outH);
      else if (this.pdfCanvas) octx.drawImage(this.pdfCanvas, 0, 0, outW, outH);
      if (this.inkEngine && this.inkEngine.hasInk(this._currentPageKey())) {
        this.inkEngine.renderOnto(octx, outW, outH);
      }
      return off.toDataURL("image/jpeg", 0.86);
    }

    // PDF 교재는 저해상도 화면 캔버스를 억지로 늘리지 않고 pdf.js 원본 벡터에서 가로 1600px 선명하게 직접 렌더링한다
    async _captureHighResDataUrl(pageNum = this._activePageNum) {
      if (this.sourceType === "pdf" && this.pdfDoc && ((this.pdfCanvas?.width || 0) < 1500 || pageNum !== this._activePageNum)) {
        try {
          const pg = await this.pdfDoc.getPage(pageNum);
          const vp1 = pg.getViewport({ scale: 1 });
          const sc = 1600 / Math.max(1, vp1.width);
          const vp = pg.getViewport({ scale: sc });
          const outW = Math.round(vp.width), outH = Math.round(vp.height);
          const off = document.createElement("canvas");
          off.width = outW; off.height = outH;
          const octx = off.getContext("2d");
          octx.fillStyle = "#ffffff";
          octx.fillRect(0, 0, outW, outH);
          await pg.render({ canvasContext: octx, viewport: vp, intent: "display" }).promise;
          if (this.inkEngine && this.inkEngine.hasInk(this._pageKeyFor(pageNum))) {
            this.inkEngine.renderPageOnto(this._pageKeyFor(pageNum), octx, outW, outH);
          }
          return off.toDataURL("image/jpeg", 0.90);
        } catch (_) {}
      }
      return this.captureCompositeDataUrl();
    }

    // ── 인쇄된 그림(도형·그래프)의 점 찾기: 점마다 번호를 붙인 도움 그림을 AI에게 함께 보낸다.
    // AI는 "A는 3번"처럼 번호만 고르고, 긋는 자리는 화면이 찾은 점 그대로라 인쇄된 꼭짓점에 정확히 맞는다
    _scanFigures(focus = null) {
      if (!window.FigScan || !window.FigKit) return null;
      const key = this._currentPageKey();
      if (this._figScan?.key !== key) {
        const src = this.sourceType === "image" ? (this.imageView?.complete ? this.imageView : null) : this.pdfCanvas;
        const sw = src?.naturalWidth || src?.width, sh = src?.naturalHeight || src?.height;
        if (!sw || !sh) return null;
        const w = Math.min(1240, sw), h = Math.round(w * sh / sw), cv = document.createElement("canvas");
        cv.width = w; cv.height = h;
        const ctx = cv.getContext("2d", { willReadFrequently: true });
        ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h); ctx.drawImage(src, 0, 0, w, h);
        this._figScan = { key, cv, w, h, figs: window.FigScan.scan(ctx.getImageData(0, 0, w, h), { max: 6 }).filter((g) => g.dots.length >= 3) };
      }
      const { cv, w, h } = this._figScan;
      let figs = this._figScan.figs;
      // 고른 부분이 있으면 그 둘레(같은 문제)의 그림만 보낸다
      if (focus?.box?.length === 4) {
        const [y0, x0, y1, x1] = focus.box.map((v, i) => (v / 1000) * (i % 2 ? w : h));
        figs = figs.filter((g) => Math.hypot(Math.max(0, x0 - g.x - g.w, g.x - x1), Math.max(0, y0 - g.y - g.h, g.y - y1)) < h * 0.24);
      }
      figs = [...figs].sort((a, b) => b.w * b.h - a.w * a.h).slice(0, 4).sort((a, b) => a.y - b.y || a.x - b.x);
      if (!figs.length) return null;
      let n = 0; const dots = [], desc = [], tiles = [];
      for (const g of figs) {
        const k = Math.max(1, Math.min(2, 760 / Math.max(g.w, g.h))), t = document.createElement("canvas");
        t.width = Math.round(g.w * k); t.height = Math.round(g.h * k);
        const c = t.getContext("2d", { willReadFrequently: true });
        c.drawImage(cv, g.x, g.y, g.w, g.h, 0, 0, t.width, t.height);
        const mine = g.dots.map((d) => ({ n: ++n, x: d.x, y: d.y, t: d.t }));
        window.FigScan.tag(c, mine.map((d) => ({ n: d.n, x: (d.x - g.x) * k, y: (d.y - g.y) * k })), Math.max(1, t.width / 640));
        for (const d of mine) dots.push([d.n, +(d.x / w).toFixed(5), +(d.y / h).toFixed(5)]);
        desc.push(`그림(위치 [${[g.y / h, g.x / w, (g.y + g.h) / h, (g.x + g.w) / w].map((v) => Math.round(v * 1000)).join(", ")}]): ${mine.map((d) => `${d.n}=${window.FigScan.TYPE_KO[d.t] || "점"}`).join(" ")}`);
        tiles.push(t);
      }
      const gap = 20, W = Math.max(...tiles.map((t) => t.width)), H = tiles.reduce((a, t) => a + t.height + gap, -gap), all = document.createElement("canvas");
      all.width = W; all.height = H;
      const a = all.getContext("2d"); a.fillStyle = "#fff"; a.fillRect(0, 0, W, H);
      let y = 0; for (const t of tiles) { a.drawImage(t, 0, y); y += t.height + gap; }
      return {
        image: all.toDataURL("image/jpeg", 0.85), desc: desc.join(" / "), dots,
        boxes: figs.map((g) => ({ x: (g.x / w) * 1000, y: (g.y / h) * 1000, w: (g.w / w) * 1000, h: (g.h / h) * 1000, core: g.core?.map((v, i) => +((v / (i % 2 ? h : w)) * 1000).toFixed(1)) })),
      };
    }

    // 이 답이 덧그릴 교재 그림 판: 점 이름 → 인쇄된 점의 자리
    _figFrame(res) {
      const FK = window.FigKit, named = Object.entries(res?.fig_points || {});
      if (!FK || !res?.fig?.dots?.length) return null;
      const W = this.svgW, H = this.svgH, at = new Map(res.fig.dots.map(([n, x, y]) => [n, [x * W, y * H]]));
      // 이름을 짝지은 점 + 이름 없이 번호로 바로 적은 점({"ring": 4})
      const nums = [], dig = (v, d = 0) => { if (d > 5 || v == null) return; if (typeof v === "number" || (typeof v === "string" && /^#?\d+$/.test(v.trim()))) nums.push(Number(String(v).replace("#", ""))); else if (typeof v === "object") for (const q of Object.values(v)) dig(q, d + 1); };
      for (const b of res.beats || []) for (const m of b.do || []) for (const k of ["line", "poly", "arrow", "len", "angle", "right", "tick", "fill", "glow", "arc", "ring", "pt", "near", "axis", "vline", "hline"]) dig(m[k]);
      const used = [...named.map(([, n]) => Number(n)), ...nums].map((n) => at.get(n)).filter(Boolean);
      if (!used.length) return null;
      const inBox = (b, p) => p[0] >= (b.x / 1000) * W - 4 && p[0] <= ((b.x + b.w) / 1000) * W + 4 && p[1] >= (b.y / 1000) * H - 4 && p[1] <= ((b.y + b.h) / 1000) * H + 4;
      const box = (res.fig.boxes || []).map((b) => [b, used.filter((p) => inBox(b, p)).length]).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
      const figW = box ? (box.w / 1000) * W : 300;
      const F = FK.newFrame({ kind: "page", w: W, h: H, a: [1, 0, 1, 0], k: Math.max(0.62, Math.min(1.1, figW / 390)) });
      F.dots = Object.fromEntries([...at].map(([n, p]) => [n, p]));
      F.inkAt = (x, y, w, h) => this._boxInkRatio({ x: (x / W) * 1000, y: (y / H) * 1000, w: (w / W) * 1000, h: (h / H) * 1000 });
      // 늘인 직선(대칭축 따위)은 이 그림 언저리까지만
      const xs = used.map((p) => p[0]), ys = used.map((p) => p[1]), B = box ? [(box.x / 1000) * W, (box.y / 1000) * H, ((box.x + box.w) / 1000) * W, ((box.y + box.h) / 1000) * H] : [Math.min(...xs) - 40, Math.min(...ys) - 40, Math.max(...xs) + 40, Math.max(...ys) + 40];
      // core는 글자를 뺀 선만의 자리. 상자(box)는 둘레의 문제 글까지 조금 품어서 그대로 쓰면 축이 글 위를 지난다
      const C = box?.core?.length === 4 ? box.core.map((v, i) => (v / 1000) * (i % 2 ? H : W)) : null, e = C ? 8 : 6, [x0, y0, x1, y1] = C || B;
      F.clip = [Math.max(4, x0 - e), Math.max(4, y0 - e), Math.min(W - 4, x1 + e), Math.min(H - 4, y1 + e)];
      // 교재에 이미 인쇄된 이름은 다시 쓰지 않는다
      for (const [k, n] of named) { const p = at.get(Number(n)), name = FK.clean(k); if (p && name) { F.pts[name] = p; F.seen.push(name); } }
      return { F, box };
    }

    // 그림 위 표시들을 말 토막(beat) 순서대로 그려 두고, 나타나는 차례(segments)를 만든다
    _buildFigBeats(res, group, segments, host = null) {
      const FK = window.FigKit;
      if (!FK || !(res.beats || []).some((b) => b.do?.length || b.points)) return null;
      const fr = this._figFrame(res);
      if (!fr) return null;
      if (host?._fig) { // 티키타카: 앞 턴까지 그린 그림에 이어서
        const F = host._fig; Object.assign(F.pts, fr.F.pts); F.dots = fr.F.dots; F.inkAt = fr.F.inkAt; for (const n of fr.F.seen) if (!F.seen.includes(n)) F.seen.push(n);
      } else {
        host = document.createElementNS(SVG_NS, "g");
        host.setAttribute("class", "wb-fig");
        host._fig = fr.F;
        // 같은 그림을 또 물었을 때: 앞 답이 적어 둔 이름표 자리를 비켜 쓴다
        for (const ov of this.overlays) if (ov.figHost?._fig?.boxes) fr.F.boxes.push(...ov.figHost._fig.boxes);
        group.appendChild(host);
      }
      FK.foresee(host._fig, res.beats);
      let drew = 0;
      res.beats.forEach((b, bi) => {
        if (!b.do?.length && !b.points) return;
        let r = null;
        try { r = FK.mark(host, { points: b.points, do: b.do || [], fresh: b.fresh, wipe: b.wipe }); } catch (e) { console.warn("그림 표시 실패", e); }
        if (!r) return;
        if (r.bad.length) console.warn("그리지 못한 표시", r.bad);
        for (const [el, v] of r.old) segments.push({ kind: "dim", el, to: v, from: Number(el.getAttribute("opacity") || 1), weight: 0, beat: bi });
        for (const [el, v] of r.old) el.setAttribute("opacity", v);
        const cues = r.items.length && b.say ? FK.cues(r.items, b.say) : [];
        r.items.forEach((it, i) => it.steps.forEach((st, k) => segments.push(this._figSeg(st, r, host, { beat: bi, cue: k ? null : cues[i] ?? null, sure: cues.sure?.[i], more: k > 0 }))));
        drew += r.items.length;
      });
      host.removeAttribute("data-fig");
      return drew ? { host, box: fr.box } : null;
    }

    // 같은 인쇄 그림에 두 번 덧그렸으면 지금 설명하는 것만 또렷하게, 앞 답의 표시는 흐리게 (선생님이 살짝 지우고 다시 그리듯)
    _frontFig(entry) {
      const b = entry?.figBox; if (!entry?.figHost || !b) return;
      entry.figHost.style.transition = "opacity .4s"; entry.figHost.style.opacity = "";
      for (const ov of this.overlays) {
        const o = ov.figBox; if (ov === entry || !ov.figHost || !o || ov.figHost === entry.figHost) continue;
        if (ov.res?.study_mode === "tiki" && entry.res?.study_mode === "tiki") continue;   // 티키타카에서 자리를 옮겨 이어 쓴 것은 한 설명이다
        const w = Math.min(b.x + b.w, o.x + o.w) - Math.max(b.x, o.x), h = Math.min(b.y + b.h, o.y + o.h) - Math.max(b.y, o.y);
        if (w > 0 && h > 0 && w * h > 0.6 * Math.min(b.w * b.h, o.w * o.h)) { ov.figHost.style.transition = "opacity .4s"; ov.figHost.style.opacity = ".28"; }
      }
    }

    _figSeg(st, r, host, o) {
      const FK = window.FigKit, seg = { kind: "fk", st, el: st.n, weight: FK.costs(st) / 760, ...o };
      if (st.k === "s" && !st.dash) { st.n.setAttribute("pathLength", "1"); st.n.setAttribute("stroke-dasharray", "1"); }
      else if (st.k === "s" || st.k === "a") { // 점선·색칠은 가리개를 따라 드러난다
        const F = host._fig, id = `wbm${Math.random().toString(36).slice(2, 9)}`, m = document.createElementNS(SVG_NS, "mask"), q = document.createElementNS(SVG_NS, "path");
        for (const [k, v] of Object.entries({ id, maskUnits: "userSpaceOnUse", x: -40, y: -40, width: F.w + 80, height: F.h + 80 })) m.setAttribute(k, v);
        for (const [k, v] of Object.entries({ d: (st.k === "a" && st.b?.d) || st.n.getAttribute("d"), fill: "none", stroke: "#fff", "stroke-width": st.k === "a" ? st.b?.w || 30 : 12 * F.k, "stroke-linecap": "round", "stroke-linejoin": "round", pathLength: 1, "stroke-dasharray": 1 })) q.setAttribute(k, v);
        m.appendChild(q); host.appendChild(m);
        seg.mask = q; seg.maskId = id;
      }
      return seg;
    }

    // ── Clean Page Pixel Sampler & Text/Curve Ink Snappers
    _getCleanPageSample() {
      const G = 400;
      if (this._snapGridCache && this._snapGridCache.key === this._currentPageKey()) {
        return this._snapGridCache;
      }
      const off = document.createElement("canvas");
      off.width = G; off.height = G;
      const ctx = off.getContext("2d", { willReadFrequently: true });
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, G, G);
      try {
        if (this.sourceType === "image" && this.imageView?.complete) ctx.drawImage(this.imageView, 0, 0, G, G);
        else if (this.pdfCanvas) ctx.drawImage(this.pdfCanvas, 0, 0, G, G);
      } catch (_) {
        return null;
      }
      const data = ctx.getImageData(0, 0, G, G).data;
      // Estimate dominant paper background color from brightest border pixels
      const border = [];
      for (let k = 4; k < G - 4; k += 8) {
        for (const [bx, by] of [[k, 4], [k, G - 5], [4, k], [G - 5, k]]) {
          const i = (by * G + bx) * 4;
          border.push({ r: data[i], g: data[i + 1], b: data[i + 2], l: data[i] + data[i + 1] + data[i + 2] });
        }
      }
      border.sort((a, b) => b.l - a.l);
      const top = border.slice(0, Math.max(4, Math.floor(border.length * 0.35)));
      let bgR = 255, bgG = 255, bgB = 255;
      if (top.length) {
        bgR = Math.round(top.reduce((s, p) => s + p.r, 0) / top.length);
        bgG = Math.round(top.reduce((s, p) => s + p.g, 0) / top.length);
        bgB = Math.round(top.reduce((s, p) => s + p.b, 0) / top.length);
      }
      this._snapGridCache = { key: this._currentPageKey(), data, G, bgR, bgG, bgB };
      return this._snapGridCache;
    }

    _isDarkInkAt(sample, gx, gy) {
      if (!sample || gx < 0 || gy < 0 || gx >= sample.G || gy >= sample.G) return false;
      const i = (gy * sample.G + gx) * 4;
      const d = Math.abs(sample.data[i] - sample.bgR) + Math.abs(sample.data[i + 1] - sample.bgG) + Math.abs(sample.data[i + 2] - sample.bgB);
      return d > 58;
    }

    _isNonBlankAt(sample, gx, gy) {
      if (!sample || gx < 0 || gy < 0 || gx >= sample.G || gy >= sample.G) return false;
      const i = (gy * sample.G + gx) * 4;
      const d = Math.abs(sample.data[i] - sample.bgR) + Math.abs(sample.data[i + 1] - sample.bgG) + Math.abs(sample.data[i + 2] - sample.bgB);
      return d > 11;
    }

    _boxInkRatio(box, darkOnly = false) {
      const sample = this._getCleanPageSample();
      if (!sample || !box) return 0;
      const G = sample.G;
      const x1 = Math.max(0, Math.floor((box.x / 1000) * G));
      const y1 = Math.max(0, Math.floor((box.y / 1000) * G));
      const x2 = Math.min(G - 1, Math.ceil(((box.x + box.w) / 1000) * G));
      const y2 = Math.min(G - 1, Math.ceil(((box.y + box.h) / 1000) * G));
      let total = 0, hits = 0;
      for (let py = y1; py <= y2; py++) {
        for (let px = x1; px <= x2; px++) {
          total++;
          if (darkOnly ? this._isDarkInkAt(sample, px, py) : this._isNonBlankAt(sample, px, py)) hits++;
        }
      }
      return total ? hits / total : 0;
    }

    // 실제로 써진 필기 줄(.wb-step 등)이 인쇄된 글자 위에 얹혔는지 본다. 상자 전체 비율로 보면 몇 글자 겹침이 묻혀 버린다
    _flowInkRatio(flowEl) {
      const st = this.mediaStageEl;
      if (!flowEl || !st) return 0;
      const sr = st.getBoundingClientRect();
      if (!sr.width || !sr.height) return 0;
      let worst = 0;
      flowEl.querySelectorAll(".wb-step, .wb-block, .wb-final-ans, .wb-tiki-prompt").forEach((row) => {
        const r = row.getBoundingClientRect();
        if (!r.width || !r.height) return;
        const box = {
          x: ((r.left - sr.left) / sr.width) * 1000,
          y: ((r.top - sr.top) / sr.height) * 1000,
          w: (r.width / sr.width) * 1000,
          h: (r.height / sr.height) * 1000,
        };
        worst = Math.max(worst, this._boxInkRatio(box, true));
      });
      return worst;
    }

    _rectsOverlap(a, b, pad = 2) {
      if (!a || !b) return false;
      return !(a.x + a.w + pad <= b.x || b.x + b.w + pad <= a.x || a.y + a.h + pad <= b.y || b.y + b.h + pad <= a.y);
    }

    // Snap approximate text mark/callout boxes onto the exact printed text line & word gaps
    _snapTextBox(rawBox, lastLine = false) {   // lastLine: 상자가 여러 줄을 덮으면 맨 아랫줄에 (구하는 것은 대개 문장 끝에 있다)
      if (!rawBox) return null;
      const sample = this._getCleanPageSample();
      if (!sample) return { ...rawBox };
      const G = sample.G;
      const gx1 = Math.max(1, Math.round((rawBox.x / 1000) * G));
      const gy1 = Math.max(1, Math.round((rawBox.y / 1000) * G));
      const gx2 = Math.min(G - 2, Math.round(((rawBox.x + rawBox.w) / 1000) * G));
      const gy2 = Math.min(G - 2, Math.round(((rawBox.y + rawBox.h) / 1000) * G));
      if (gx2 <= gx1 + 1 || gy2 <= gy1 + 1) return { ...rawBox };

      const sx1 = Math.max(1, gx1 - 6), sx2 = Math.min(G - 2, gx2 + 6);
      const sy1 = Math.max(1, gy1 - 14), sy2 = Math.min(G - 2, gy2 + 14);
      const spanW = Math.max(1, sx2 - sx1 + 1);

      // Horizontal projection to find real printed text line bands
      const rowCnt = new Int16Array(sy2 - sy1 + 1);
      for (let py = sy1; py <= sy2; py++) {
        let c = 0;
        for (let px = sx1; px <= sx2; px++) if (this._isDarkInkAt(sample, px, py)) c++;
        rowCnt[py - sy1] = c;
      }
      const bands = [];
      let inBand = false, bStart = 0;
      for (let i = 0; i < rowCnt.length; i++) {
        // Ignore thin horizontal divider rules (> 82% full solid line of 1-2px)
        const active = rowCnt[i] >= 2;
        if (active && !inBand) { inBand = true; bStart = i; }
        else if (!active && inBand) {
          inBand = false;
          const bEnd = i - 1, bh = bEnd - bStart + 1;
          let maxC = 0;
          for (let k = bStart; k <= bEnd; k++) if (rowCnt[k] > maxC) maxC = rowCnt[k];
          const isDivider = bh <= 2 && maxC > spanW * 0.72;
          if (!isDivider && bh >= 3) bands.push({ top: sy1 + bStart, bot: sy1 + bEnd });
        }
      }
      if (inBand) {
        const bEnd = rowCnt.length - 1, bh = bEnd - bStart + 1;
        if (bh >= 3) bands.push({ top: sy1 + bStart, bot: sy1 + bEnd });
      }
      if (!bands.length) return { ...rawBox };

      const targetCy = (gy1 + gy2) * 0.5;
      bands.sort((a, b) => Math.abs((a.top + a.bot) * 0.5 - targetCy) - Math.abs((b.top + b.bot) * 0.5 - targetCy));
      let chosen = bands[0];
      if (lastLine) for (const b of bands) { const c = (b.top + b.bot) * 0.5; if (c > gy1 && c < gy2 && b.top > chosen.top) chosen = b; }
      // Guard against overly tall band (e.g., graph or merged lines)
      if (chosen.bot - chosen.top > 24) return { ...rawBox };

      // Column projection on that exact text line to snap cleanly to word boundaries
      const cxMin = Math.max(1, gx1 - 12), cxMax = Math.min(G - 2, gx2 + 12);
      const colHas = new Uint8Array(G);
      for (let px = cxMin; px <= cxMax; px++) {
        for (let py = chosen.top; py <= chosen.bot; py++) {
          if (this._isDarkInkAt(sample, px, py)) { colHas[px] = 1; break; }
        }
      }
      const snapEdge = (pos, isLeft) => {
        // If edge slices inside a dark glyph, snap to nearest clean >=2px whitespace gap (preferring inward slightly so adjacent words aren't swallowed)
        if (!colHas[pos]) return pos;
        let bestGap = pos, bestCost = 4.5;   // 가까운 틈이 없으면 그 자리 그대로: 안쪽으로 멀리 물러나면 끝 글자를 빼먹는다
        for (let d = -10; d <= 10; d++) {
          const p = pos + d;
          if (p < cxMin + 1 || p > cxMax - 1) continue;
          if (colHas[p]) continue;
          if (rawBox.aimed && (isLeft ? d < -3 || d > 1 : d > 3 || d < -1)) continue;   // 인쇄된 글자로 이미 맞춘 상자(_aimMarks): 안쪽으로 밀면 끝 글자가 빠진다
          const thin = colHas[p + (isLeft ? -1 : 1)];   // 한 칸짜리 틈("3에"의 3과 에 사이)도 쓴다: 안 쓰면 끝 글자가 통째로 빠진다
          const inward = isLeft ? d > 0 : d < 0;
          const cost = Math.abs(d) + (inward ? 0 : 1.8) + (thin ? 1.2 : 0);
          if (cost < bestCost) { bestCost = cost; bestGap = p; }
        }
        return bestGap;
      };
      let left = snapEdge(gx1, true);
      let right = snapEdge(gx2, false);
      while (left < right - 4 && !colHas[left]) left++;
      while (right > left + 4 && !colHas[right]) right--;
      if (right - left < 5) return { ...rawBox };

      return {
        x: Math.round((left / G) * 1000),
        y: Math.round((chosen.top / G) * 1000),
        w: Math.max(14, Math.round(((right - left + 1) / G) * 1000)),
        h: Math.max(14, Math.round(((chosen.bot - chosen.top + 1) / G) * 1000)),
        snapped: true,
      };
    }

    _snapGraphPoint(normX, normY, snapMode = "curve") {
      if (!snapMode || snapMode === "none") return { x: normX, y: normY };
      const sample = this._getCleanPageSample();
      if (!sample) return { x: normX, y: normY };
      const { data, G } = sample;
      const cx = Math.round((normX / 1000) * G), cy = Math.round((normY / 1000) * G);
      const rad = Math.round(((snapMode === "vertex" ? 115 : 28) / 1000) * G);

      let coloredPts = [];
      let darkPts = [];
      for (let py = Math.max(0, cy - rad); py <= Math.min(G - 1, cy + rad); py++) {
        for (let px = Math.max(0, cx - rad); px <= Math.min(G - 1, cx + rad); px++) {
          const i = (py * G + px) * 4;
          const r = data[i], g = data[i + 1], b = data[i + 2];
          if (r > 224 && g > 224 && b > 224) continue;
          const chroma = Math.max(r, g, b) - Math.min(r, g, b);
          const dist = Math.hypot(px - cx, py - cy);
          const pt = { x: (px / G) * 1000, y: (py / G) * 1000, dist, chroma };
          if (chroma > 26) coloredPts.push(pt);
          else darkPts.push(pt);
        }
      }
      let pool = coloredPts.length ? coloredPts : darkPts;
      if (!pool.length) return { x: normX, y: normY };

      if (snapMode === "vertex") pool = this._curveOnly(pool, G, cx, cy, rad);
      if (snapMode === "vertex" && pool.length) {
        let minY = Infinity, maxY = -Infinity;
        for (const pt of pool) {
          if (pt.y < minY) minY = pt.y;
          if (pt.y > maxY) maxY = pt.y;
        }
        // Distinguish true turning-point vertex (single tight cluster) from open mouth of parabola (2 separated tips)
        const spanOf = (targetY) => {
          const b = pool.filter((pt) => Math.abs(pt.y - targetY) <= 8);
          if (!b.length) return 999;
          let lo = Infinity, hi = -Infinity;
          for (const pt of b) { if (pt.x < lo) lo = pt.x; if (pt.x > hi) hi = pt.x; }
          return hi - lo;
        };
        const topSpan = spanOf(minY);
        const botSpan = spanOf(maxY);
        let useBottom;
        if (topSpan > botSpan + 22) useBottom = true;
        else if (botSpan > topSpan + 22) useBottom = false;
        else useBottom = Math.abs(maxY - normY) <= Math.abs(normY - minY);

        const targetY = useBottom ? maxY : minY;
        const band = pool.filter((pt) => Math.abs(pt.y - targetY) <= 4.5);
        if (band.length) {
          let sumX = 0, sumY = 0;
          for (const pt of band) { sumX += pt.x; sumY += pt.y; }
          return {
            x: Math.round(sumX / band.length),
            y: Math.round(sumY / band.length),
            curveTop: Math.round(minY),
            curveBot: Math.round(maxY),
          };
        }
      }
      pool.sort((a, b) => a.dist - b.dist);
      return { x: Math.round(pool[0].x), y: Math.round(pool[0].y) };
    }

    // 꼭짓점 찾기용: 좌표축처럼 길게 곧은 선은 빼고, 찍으려던 자리에서 가장 가까운 곡선 한 줄기만 남긴다
    // (예전엔 y축 아래 끝을 '가장 낮은 점'으로 잘못 잡아 꼭짓점이 엉뚱한 곳에 찍혔다)
    _curveOnly(pool, G, cx, cy, rad) {
      const N = rad * 2 + 1, x0 = cx - rad, y0 = cy - rad;
      const m = new Uint8Array(N * N), at = new Map();
      for (const pt of pool) {
        const px = Math.round((pt.x / 1000) * G) - x0, py = Math.round((pt.y / 1000) * G) - y0;
        if (px < 0 || py < 0 || px >= N || py >= N) continue;
        m[py * N + px] = 1; at.set(py * N + px, pt);
      }
      const longRun = (get) => { let best = 0, run = 0; for (let k = 0; k < N; k++) { if (get(k)) { run++; if (run > best) best = run; } else run = 0; } return best; };
      const cut = Math.max(12, Math.round(N * 0.42));
      const dropCols = [], dropRows = [];
      for (let c = 0; c < N; c++) if (longRun((k) => m[k * N + c]) >= cut) dropCols.push(c);
      for (let r = 0; r < N; r++) if (longRun((k) => m[r * N + k]) >= cut) dropRows.push(r);
      for (const c of dropCols) for (let k = 0; k < N; k++) m[k * N + c] = 0;
      for (const r of dropRows) for (let k = 0; k < N; k++) m[r * N + k] = 0;
      // 찍으려던 자리에서 가장 가까운 남은 점
      let start = -1, bd = Infinity;
      for (let i = 0; i < N * N; i++) if (m[i]) { const d = Math.hypot((i % N) - rad, Math.floor(i / N) - rad); if (d < bd) { bd = d; start = i; } }
      if (start < 0) return pool;
      const seen = new Uint8Array(N * N), out = [], q = [start]; seen[start] = 1;
      while (q.length) {
        const i = q.pop(), x = i % N, y = Math.floor(i / N);
        if (at.has(i)) out.push(at.get(i));
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {   // 지운 축 한 줄은 건너뛰어 이어 준다
          const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
          const j = ny * N + nx; if (m[j] && !seen[j]) { seen[j] = 1; q.push(j); }
        }
      }
      return out.length >= 4 ? out : pool;
    }

    // graph_overlays가 가리킨 점에서 이어진 인쇄 선(축·곡선·변)을 따라가 그림 하나의 범위를 잡는다
    _figureBoxes(gOvs) {
      const sample = this._getCleanPageSample();
      if (!sample || !gOvs.length) return [];
      const { data, G } = sample;
      const ink = (px, py) => { const i = (py * G + px) * 4; return !(data[i] > 200 && data[i + 1] > 200 && data[i + 2] > 200); };
      const pts = [];
      for (const ov of gOvs) {
        if (!ov) continue;
        if (ov.x || ov.y) pts.push([ov.x, ov.y]);
        if (ov.x1 || ov.y1) pts.push([ov.x1, ov.y1]);
        if (ov.x2 || ov.y2) pts.push([ov.x2, ov.y2]);
        for (const p of ov.points || []) pts.push(p);
      }
      const seen = new Uint8Array(G * G), boxes = [];
      for (const [nx, ny] of pts) {
        const cx = Math.round((nx / 1000) * G), cy = Math.round((ny / 1000) * G);
        let start = -1, bd = 1e9;
        for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) {
          const x = cx + dx, y = cy + dy; if (x < 0 || y < 0 || x >= G || y >= G || !ink(x, y)) continue;
          const d = dx * dx + dy * dy; if (d < bd) { bd = d; start = y * G + x; }
        }
        if (start < 0 || seen[start]) continue;
        let x0 = G, y0 = G, x1 = 0, y1 = 0, n = 0; const q = [start]; seen[start] = 1;
        while (q.length && n < 30000) {
          const i = q.pop(), x = i % G, y = (i / G) | 0; n++;
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= G || yy >= G) continue;
            const j = yy * G + xx; if (!seen[j] && ink(xx, yy)) { seen[j] = 1; q.push(j); }
          }
        }
        const b = { x: (x0 / G) * 1000, y: (y0 / G) * 1000, w: ((x1 - x0 + 1) / G) * 1000, h: ((y1 - y0 + 1) / G) * 1000 };
        // 글자 한 자처럼 작은 덩어리나, 페이지 대부분을 덮는 덩어리(테두리 등)는 그림으로 치지 않는다
        if (b.w < 60 || b.h < 60 || b.w * b.h > 600000) continue;
        boxes.push({ x: Math.max(0, b.x - 12), y: Math.max(0, b.y - 10), w: b.w + 24, h: b.h + 20 });
      }
      return boxes;
    }

    _findCleanNoteSpot(box, noteText, usedRects, realW = 0, realH = 0) {
      if (!box || !noteText) return null;
      const estW = Math.ceil(realW) || Math.min(200, Math.max(46, Math.round(noteText.length * 10.5)));
      const estH = Math.ceil(realH) || 26;
      const cx = box.x + box.w * 0.5;
      const cands = [
        { x: Math.round(box.x), y: Math.round(box.y - estH - 4), w: estW, h: estH },
        { x: Math.round(cx - estW * 0.5), y: Math.round(box.y - estH - 4), w: estW, h: estH },
        { x: Math.round(box.x), y: Math.round(box.y + box.h + 8), w: estW, h: estH },
        { x: Math.round(cx - estW * 0.5), y: Math.round(box.y + box.h + 8), w: estW, h: estH },
        { x: Math.round(box.x + box.w + 8), y: Math.round(box.y - 3), w: estW, h: estH },
        { x: Math.round(box.x - estW - 8), y: Math.round(box.y - 3), w: estW, h: estH },
      ];
      const wall = (from, to) => {
        const sm = this._getCleanPageSample(); if (!sm) return to;
        const g = (v) => Math.round((v / 1000) * sm.G), y1 = g(box.y - 6), y2 = g(box.y + box.h + 6), s = Math.sign(to - from);
        for (let px = g(from); px !== g(to); px += s) { let n = 0; for (let py = y1; py <= y2; py++) if (this._isDarkInkAt(sm, px, py)) n++; if (n >= (y2 - y1 + 1) * 0.9) return (px / sm.G) * 1000; }
        return to;
      };
      const right = wall(box.x + box.w, 988), left = wall(box.x, 8);
      for (let d = 20; d <= 520 && box.x + box.w + d + estW < right - 4; d += 12) cands.push({ x: Math.round(box.x + box.w + d), y: Math.round(box.y - 3), w: estW, h: estH });
      for (let d = 20; d <= 260 && box.x - estW - d > left + 4; d += 12) cands.push({ x: Math.round(box.x - estW - d), y: Math.round(box.y - 3), w: estW, h: estH });
      for (const c of cands) {
        if (c.x < left || c.y < 6 || c.x + c.w > right || c.y + c.h > 988) continue;
        if (this._boxInkRatio(c, false) > 0.03) continue;
        if (usedRects.some((r) => this._rectsOverlap(c, r, 3))) continue;
        return c;
      }
      return null;
    }

    // ── Hand-Drawn SVG Ink Primitives (True Aspect Ratio — Zero Distortion)
    _svgPath(d, stroke, sw, extra = {}, animated = true) {
      const p = document.createElementNS(SVG_NS, "path");
      p.setAttribute("d", d);
      p.setAttribute("fill", "none");
      p.setAttribute("stroke", stroke);
      p.setAttribute("stroke-width", String(sw));
      p.setAttribute("stroke-linecap", "round");
      p.setAttribute("stroke-linejoin", "round");
      if (animated) {
        p.setAttribute("pathLength", "1");
        p.setAttribute("stroke-dasharray", "1");
        p.setAttribute("stroke-dashoffset", "1");
      }
      for (const [k, v] of Object.entries(extra)) p.setAttribute(k, String(v));
      return p;
    }

    // Sleek hand-drawn superellipse/pill (hugs formulas tightly without slicing corner characters)
    _drawHandOval(x, y, w, h, colorHex = "#dc2626") {
      if (w > 215) return this._drawUnderline(x, y + h, w, colorHex);
      const sx1 = this._sx(x), sy1 = this._sy(y);
      const sw = Math.max(16, this._sx(x + w) - sx1);
      const sh = Math.max(12, this._sy(y + h) - sy1);
      const cx = sx1 + sw * 0.5, cy = sy1 + sh * 0.5;
      const rx = sw * 0.5 + 7, ry = sh * 0.5 + 4.8;
      const exp = sw > sh * 2.2 ? 0.72 : 0.88; // Squircle/pill for wide equations, softer oval for short tokens
      let d = "";
      const N = 40;
      for (let i = 0; i <= N; i++) {
        const t = -0.25 + (i * (Math.PI * 2 + 0.24)) / N;
        const ct = Math.cos(t), st = Math.sin(t);
        const px = Math.sign(ct) * Math.pow(Math.abs(ct), exp);
        const py = Math.sign(st) * Math.pow(Math.abs(st), exp);
        const wob = 1 + Math.sin(i * 1.45 + cx * 0.05) * 0.015;
        d += `${i ? " L" : "M"} ${(cx + rx * wob * px).toFixed(1)} ${(cy + ry * wob * py).toFixed(1)}`;
      }
      return this._svgPath(d, colorHex, 1.9);
    }

    _drawUnderline(x, y, w, colorHex) {   // 자 없이 한 번에 죽 긋는 밑줄
      const x1 = this._sx(x) - 1, x2 = this._sx(x + w) + 2, y1 = this._sy(y) + 4.4;
      return this._svgPath(`M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${((x1 + x2) / 2).toFixed(1)} ${(y1 + 1.8).toFixed(1)} ${x2.toFixed(1)} ${(y1 - 0.7).toFixed(1)}`, colorHex, 1.9);
    }

    _drawHandBox(x, y, w, h, colorHex) {
      const x1 = this._sx(x) - 6, x2 = this._sx(x + w) + 6, y1 = this._sy(y) - 4, y2 = this._sy(y + h) + 4.5, p = (a, b) => `${a.toFixed(1)} ${b.toFixed(1)}`;
      return this._svgPath(`M ${p(x1, y1 - 1)} L ${p(x1 + 0.8, y2)} L ${p(x2, y2 - 0.8)} L ${p(x2 - 0.6, y1)} L ${p(x1 - 3, y1 + 0.8)}`, colorHex, 1.9);
    }

    _drawSlash(x, y, h, colorHex) {   // 조건이 끝나는 곳에 / 를 그어 끊어 읽는다
      const cx = this._sx(x) + 3.5, y1 = this._sy(y) - 4, y2 = this._sy(y + h) + 4;
      return this._svgPath(`M ${(cx + 3.5).toFixed(1)} ${y1.toFixed(1)} L ${(cx - 3.5).toFixed(1)} ${y2.toFixed(1)}`, colorHex, 2.1);
    }

    _drawHandCross(x, y, h, colorHex) {
      const cx = Math.max(10, this._sx(x) - 12), cy = Math.max(10, this._sy(y + h * 0.5)), r = 5.6;
      return [[-r, -r, r, r], [r, -r, -r, r]].map(([a, b, c, d]) => this._svgPath(`M ${(cx + a).toFixed(1)} ${(cy + b).toFixed(1)} L ${(cx + c).toFixed(1)} ${(cy + d).toFixed(1)}`, colorHex, 2.2));
    }

    _drawPick(x, y, w, h, colorHex) {   // 정답 선택지: 번호 위에 크게 체크
      const cy = this._sy(y + h / 2), cx = this._sx(x) + Math.min(this._sx(w), this._sy(h)) / 2;   // 상자가 "④ ㄱ, ㄷ"까지 넓어도 번호 위에
      return this._svgPath(`M ${(cx - 11).toFixed(1)} ${(cy - 2).toFixed(1)} L ${(cx - 2).toFixed(1)} ${(cy + 9).toFixed(1)} L ${(cx + 17).toFixed(1)} ${(cy - 17).toFixed(1)}`, colorHex, 3);
    }

    _drawWavyUnderline(x, y, w, colorHex = "#dc2626") {
      const sx = this._sx(x), sy = this._sy(y) + 4.2;
      const sw = Math.max(14, this._sx(x + w) - sx);
      const waves = Math.max(2, Math.min(14, Math.round(sw / 19)));
      const seg = sw / waves;
      let d = `M ${sx.toFixed(1)} ${sy.toFixed(1)}`;
      for (let i = 0; i < waves; i++) {
        const mx = sx + (i + 0.5) * seg, ex = sx + (i + 1) * seg, amp = i % 2 === 0 ? -1.75 : 1.75;
        d += ` Q ${mx.toFixed(1)} ${(sy + amp).toFixed(1)} ${ex.toFixed(1)} ${sy.toFixed(1)}`;
      }
      return this._svgPath(d, colorHex, 1.85);
    }

    _drawHighlighterBrush(x, y, w, h, colorHex = "#fde047") {
      const sx1 = this._sx(x) - 2, sx2 = this._sx(x + w) + 2;
      const sy1 = this._sy(y), sy2 = this._sy(y + h);
      const cy = (sy1 + sy2) * 0.52;
      const thick = Math.max(11, Math.min(22, (sy2 - sy1) * 0.92));
      const d = `M ${sx1.toFixed(1)} ${(cy + 1).toFixed(1)} Q ${((sx1 + sx2) * 0.5).toFixed(1)} ${(cy - 1.2).toFixed(1)} ${sx2.toFixed(1)} ${cy.toFixed(1)}`;
      return this._svgPath(d, colorHex, thick, { "stroke-opacity": "0.34" });
    }

    _drawHandCheck(x, y, h, colorHex = "#dc2626") {
      const cx = Math.max(10, this._sx(x) - 13), cy = Math.max(10, this._sy(y + h * 0.5));
      const d = `M ${(cx - 5.5).toFixed(1)} ${(cy - 0.5).toFixed(1)} L ${(cx - 1).toFixed(1)} ${(cy + 4.8).toFixed(1)} L ${(cx + 7.5).toFixed(1)} ${(cy - 6.5).toFixed(1)}`;
      return this._svgPath(d, colorHex, 2.2);
    }

    _drawHandStar(x, y, h, colorHex = "#dc2626") {
      const cx = Math.max(10, this._sx(x) - 13), cy = Math.max(10, this._sy(y + h * 0.5)), rOut = 6.8, rIn = 3.0;
      let d = "";
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const r = i % 2 === 0 ? rOut : rIn;
        d += `${i ? " L" : "M"} ${(cx + r * Math.cos(a)).toFixed(1)} ${(cy + r * Math.sin(a)).toFixed(1)}`;
      }
      return this._svgPath(d + " Z", colorHex, 1.75);
    }

    _drawHandStrike(x, y, w, h, colorHex = "#dc2626") {
      const sx1 = this._sx(x), sy1 = this._sy(y);
      const sx2 = this._sx(x + w), sy2 = this._sy(y + h);
      const d = `M ${sx1.toFixed(1)} ${sy2.toFixed(1)} L ${sx2.toFixed(1)} ${sy1.toFixed(1)}`;
      return this._svgPath(d, colorHex, 2.1);
    }

    // Ink-Aware Curved Arrow FROM sourceBox -> TO destBox (arches cleanly around printed text!)
    _computeSmartArrow(fromBox, toBox, colorHex = "#1d4ed8") {
      const sample = this._getCleanPageSample();
      const sH = this.svgH || 674;
      const fx1 = this._sx(fromBox.x), fy1 = this._sy(fromBox.y);
      const fx2 = this._sx(fromBox.x + fromBox.w), fy2 = this._sy(fromBox.y + fromBox.h);
      const fcx = (fx1 + fx2) * 0.5, fcy = (fy1 + fy2) * 0.5;

      const tx1 = this._sx(toBox.x), ty1 = this._sy(toBox.y);
      const tx2 = this._sx(toBox.x + toBox.w), ty2 = this._sy(toBox.y + toBox.h);
      const tcx = (tx1 + tx2) * 0.5, tcy = (ty1 + ty2) * 0.5;

      let sx = fcx, sy = fcy, ex = tcx, ey = tcy;
      if (tx1 >= fx2 - 12) {
        // Dest is to the RIGHT
        const gap = Math.max(0, tx1 - fx2);
        const pad = Math.min(7, Math.max(2, gap * 0.25));
        sx = Math.min(this.svgW - 6, fx2 + pad);
        sy = fcy;
        ex = Math.max(sx + 8, tx1 - pad);
        ey = Math.max(ty1 + 10, Math.min(ty2 - 10, tcy));
      } else if (tx2 <= fx1 + 12) {
        // Dest is to the LEFT
        const gap = Math.max(0, fx1 - tx2);
        const pad = Math.min(7, Math.max(2, gap * 0.25));
        sx = Math.max(6, fx1 - pad);
        sy = fcy;
        ex = Math.min(sx - 8, tx2 + pad);
        ey = Math.max(ty1 + 10, Math.min(ty2 - 10, tcy));
      } else if (ty2 <= fy1 + 10) {
        // Dest is ABOVE
        sx = Math.max(fx1 + 12, Math.min(fx2 - 12, tcx));
        sy = Math.max(6, fy1 - 5);
        ex = Math.max(tx1 + 14, Math.min(tx2 - 14, sx));
        ey = Math.min(sH - 6, ty2 + 5);
      } else {
        // Dest is BELOW
        sx = Math.max(fx1 + 12, Math.min(fx2 - 12, tcx));
        sy = Math.min(sH - 6, fy2 + 6);
        ex = Math.max(tx1 + 14, Math.min(tx2 - 14, sx));
        ey = Math.max(6, ty1 - 5);
      }

      const dx = ex - sx, dy = ey - sy;
      const dist = Math.max(10, Math.hypot(dx, dy));
      const nx = -dy / dist, ny = dx / dist;
      const mx = (sx + ex) * 0.5, my = (sy + ey) * 0.5;

      // Test smooth arc heights: keep short arrows gentle so the head always points cleanly into toBox
      const offsets = dist < 48 ? [-0.14, 0.14, -0.06, 0.06] : [-0.26, -0.16, 0.16, 0.26, -0.38, 0.38, -0.08];
      let bestCtrl = { cx: mx, cy: Math.max(8, my - Math.min(14, dist * 0.18)) };
      let bestScore = Infinity;

      for (const mult of offsets) {
        const amp = Math.min(54, dist * Math.abs(mult));
        const sign = mult >= 0 ? 1 : -1;
        const cx = Math.max(6, Math.min(this.svgW - 6, mx + nx * amp * sign));
        const cy = Math.max(6, Math.min(sH - 6, my + ny * amp * sign));
        let hits = 0;
        if (sample) {
          const G = sample.G;
          for (let k = 2; k <= 16; k++) {
            const t = k / 18, it = 1 - t;
            const bx = it * it * sx + 2 * it * t * cx + t * t * ex;
            const by = it * it * sy + 2 * it * t * cy + t * t * ey;
            const gx = Math.round((bx / this.svgW) * G);
            const gy = Math.round((by / sH) * G);
            if (this._isDarkInkAt(sample, gx, gy) || this._isDarkInkAt(sample, gx, Math.max(0, gy - 1)) || this._isDarkInkAt(sample, gx, Math.min(G - 1, gy + 1))) {
              hits++;
            }
          }
        }
        // Slight preference for gentle upward arch when tied
        const score = hits * 10 + Math.abs(mult) * 4 + (cy > my ? 0.5 : 0);
        if (score < bestScore) { bestScore = score; bestCtrl = { cx, cy }; }
      }

      const { cx, cy } = bestCtrl;
      const ang = Math.atan2(ey - cy, ex - cx), aLen = 8.5;
      const lx = ex - aLen * Math.cos(ang - 0.5), ly = ey - aLen * Math.sin(ang - 0.5);
      const rx = ex - aLen * Math.cos(ang + 0.5), ry = ey - aLen * Math.sin(ang + 0.5);
      return {
        shaft: this._svgPath(`M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`, colorHex, 1.85),
        head: this._svgPath(`M ${lx.toFixed(1)} ${ly.toFixed(1)} L ${ex.toFixed(1)} ${ey.toFixed(1)} M ${rx.toFixed(1)} ${ry.toFixed(1)} L ${ex.toFixed(1)} ${ey.toFixed(1)}`, colorHex, 1.85),
        hits: Math.floor(bestScore / 10),
      };
    }

    _placeGraphLabel(labelText, candidates, colorHex, usedLabelRects, extraInlineNodes, segs) {
      if (!labelText || !candidates?.length) return;
      const estW = Math.min(130, Math.max(36, Math.round(labelText.length * 10.5)));
      const estH = 26;
      let chosen = candidates[0];
      let bestCost = Infinity;
      for (const c of candidates) {
        const rect = { x: Math.max(6, Math.min(988 - estW, Math.round(c.x))), y: Math.max(8, Math.min(984 - estH, Math.round(c.y - estH * 0.5))), w: estW, h: estH };
        // 바로 옆에 붙어서 '12M'처럼 한 덩어리로 읽히지 않게 둘레까지 본다
        const ink = this._boxInkRatio({ x: rect.x - 10, y: rect.y + 2, w: rect.w + 20, h: rect.h - 4 }, true);
        const collide = usedLabelRects.some((r) => this._rectsOverlap(rect, r, 4)) ? 10 : 0;
        const cost = collide + ink * 80 + (c.pen || 0); // 인쇄 글자(예: 변 길이 12) 위에 이름표를 겹쳐 쓰지 않게
        if (cost < bestCost) { bestCost = cost; chosen = { ...c, rect }; }
      }
      usedLabelRects.push(chosen.rect);
      const lb = document.createElement("div");
      lb.className = "wb-graph-label";
      lb.style.color = colorHex === PEN_HEX.yellow ? "#b45309" : colorHex;
      lb.style.left = `${(chosen.rect.x / 10).toFixed(2)}%`;
      lb.style.top = `${((chosen.rect.y + estH * 0.5) / 10).toFixed(2)}%`;
      lb.innerHTML = renderRichMath(labelText);
      this.marginLayer?.appendChild(lb);
      extraInlineNodes.push(lb);
      segs.push({ kind: "wipe", el: lb, weight: 0.35 });
    }

    _buildGraphOverlay(ov, group, extraInlineNodes, snappedVertices = [], usedLabelRects = []) {
      const hex = PEN_HEX[ov.color] || PEN_HEX.red;
      const segs = [];
      let labelCands = null;

      if (ov.kind === "dot") {
        const pt = this._snapGraphPoint(ov.x, ov.y, ov.snap || "curve");
        if (ov.snap === "vertex" || pt.curveTop !== undefined) {
          snappedVertices.push(pt);
        }
        const c = document.createElementNS(SVG_NS, "circle");
        c.setAttribute("cx", this._sx(pt.x).toFixed(1));
        c.setAttribute("cy", this._sy(pt.y).toFixed(1));
        c.setAttribute("r", "4.2");
        c.setAttribute("fill", hex);
        c.setAttribute("stroke", "#ffffff");
        c.setAttribute("stroke-width", "1.6");
        c.style.opacity = "0";
        group.appendChild(c);
        segs.push({ kind: "fade", el: c, weight: 0.42 });
        labelCands = [
          { x: pt.x + 12, y: pt.y + 18, pen: 0 },
          { x: pt.x + 14, y: pt.y - 16, pen: 0.3 },
          { x: pt.x + 14, y: pt.y + 2, pen: 0.4 },
          { x: pt.x - 30, y: pt.y + 22, pen: 0.5 },
          { x: pt.x - 62, y: pt.y + 18, pen: 0.6 },
          { x: pt.x - 62, y: pt.y - 16, pen: 0.8 },
          { x: pt.x - 30, y: pt.y - 20, pen: 0.9 },
        ];
      } else if (ov.kind === "line" || ov.kind === "dashed") {
        let p1 = this._snapGraphPoint(ov.x1, ov.y1, ov.snap === "none" ? "none" : "curve");
        let p2 = this._snapGraphPoint(ov.x2, ov.y2, ov.snap === "none" ? "none" : "curve");
        // Align vertical symmetry axis strictly to snapped vertex dot & keep inside printed graph vertical bounds
        const isVert = Math.abs(p1.x - p2.x) <= 28;
        if (isVert && snappedVertices.length) {
          const nearV = snappedVertices.find((v) => Math.abs(v.x - (p1.x + p2.x) * 0.5) <= 75);
          if (nearV) {
            p1 = { x: nearV.x, y: Math.min(p1.y, p2.y) };
            p2 = { x: nearV.x, y: Math.max(p1.y, p2.y) };
            if (nearV.curveTop !== undefined) {
              // Never poke up above the printed curve into problem text!
              p1.y = Math.max(p1.y, nearV.curveTop - 10);
              p2.y = Math.max(p2.y, nearV.y + 52);
              p2.y = Math.min(p2.y, nearV.y + 92);
            }
          }
        }
        const isDashed = ov.kind === "dashed";
        const dStr = `M ${this._sx(p1.x).toFixed(1)} ${this._sy(p1.y).toFixed(1)} L ${this._sx(p2.x).toFixed(1)} ${this._sy(p2.y).toFixed(1)}`;
        const p = this._svgPath(
          dStr,
          hex,
          isDashed ? 1.75 : 2.1,
          isDashed ? { "stroke-dasharray": "6 5", "stroke-opacity": "0.85" } : {},
          !isDashed
        );
        if (isDashed) p.style.opacity = "0";
        group.appendChild(p);
        segs.push({ kind: isDashed ? "fade" : "svg", el: p, weight: 0.5 });
        const midX = Math.round((p1.x + p2.x) * 0.5);
        const upperY = Math.round(Math.min(p1.y, p2.y) + Math.abs(p2.y - p1.y) * 0.34);
        labelCands = [
          { x: midX + 10, y: upperY, pen: 0 },
          { x: midX - 48, y: upperY, pen: 0.4 },
          { x: midX + 10, y: Math.round((p1.y + p2.y) * 0.5), pen: 0.6 },
        ];
      } else if (ov.kind === "arrow") {
        const p1 = this._snapGraphPoint(ov.x1, ov.y1, ov.snap === "none" ? "none" : "curve");
        const p2 = this._snapGraphPoint(ov.x2, ov.y2, ov.snap === "none" ? "none" : "curve");
        const sx1 = this._sx(p1.x), sy1 = this._sy(p1.y), sx2 = this._sx(p2.x), sy2 = this._sy(p2.y);
        const ang = Math.atan2(sy2 - sy1, sx2 - sx1), aLen = 9.5;
        const lx = sx2 - aLen * Math.cos(ang - 0.48), ly = sy2 - aLen * Math.sin(ang - 0.48);
        const rx = sx2 - aLen * Math.cos(ang + 0.48), ry = sy2 - aLen * Math.sin(ang + 0.48);
        const shaft = this._svgPath(`M ${sx1.toFixed(1)} ${sy1.toFixed(1)} L ${sx2.toFixed(1)} ${sy2.toFixed(1)}`, hex, 2.0);
        const head = this._svgPath(`M ${lx.toFixed(1)} ${ly.toFixed(1)} L ${sx2.toFixed(1)} ${sy2.toFixed(1)} M ${rx.toFixed(1)} ${ry.toFixed(1)} L ${sx2.toFixed(1)} ${sy2.toFixed(1)}`, hex, 2.0);
        group.appendChild(shaft); group.appendChild(head);
        segs.push({ kind: "svg", el: shaft, weight: 0.45 }, { kind: "svg", el: head, weight: 0.18 });
        const midX = Math.round((p1.x + p2.x) * 0.5), midY = Math.round((p1.y + p2.y) * 0.5);
        labelCands = [{ x: midX + 10, y: midY - 12, pen: 0 }, { x: midX - 42, y: midY + 12, pen: 0.4 }];
      } else if (ov.kind === "measure") {
        // 중간 길이 표시: 선분 옆 빈 쪽으로 살짝 휘는 점선 호 + 양끝 짧은 눈금 + 꼭대기 길이 라벨
        const sx1 = this._sx(ov.x1), sy1 = this._sy(ov.y1);
        const sx2 = this._sx(ov.x2), sy2 = this._sy(ov.y2);
        const dx = sx2 - sx1, dy = sy2 - sy1;
        const dist = Math.hypot(dx, dy);
        if (dist >= 8) {
          const nx = -dy / dist, ny = dx / dist;
          const mx = (sx1 + sx2) * 0.5, my = (sy1 + sy2) * 0.5;
          const amp = Math.max(12, Math.min(28, dist * 0.15));
          const sW = this.svgW || 1000, sH = this.svgH || 1000;
          const toNorm = (px, py) => ({ x: (px / sW) * 1000, y: (py / sH) * 1000 });
          let side = ov.side === -1 || ov.side === 1 ? ov.side : 0;
          if (!side) {
            const pPos = toNorm(mx + nx * (amp + 10), my + ny * (amp + 10));
            const pNeg = toNorm(mx - nx * (amp + 10), my - ny * (amp + 10));
            const rPos = { x: Math.max(4, pPos.x - 24), y: Math.max(4, pPos.y - 12), w: 48, h: 24 };
            const rNeg = { x: Math.max(4, pNeg.x - 24), y: Math.max(4, pNeg.y - 12), w: 48, h: 24 };
            const inkPos = this._boxInkRatio(rPos, true);
            const inkNeg = this._boxInkRatio(rNeg, true);
            side = inkPos <= inkNeg ? 1 : -1;
          }
          const cx = mx + nx * amp * side * 1.45;
          const cy = my + ny * amp * side * 1.45;
          const tLen = 4.2;
          const arcD = `M ${sx1.toFixed(1)} ${sy1.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${sx2.toFixed(1)} ${sy2.toFixed(1)}`;
          const ticksD = `M ${(sx1 - nx * tLen * 0.4).toFixed(1)} ${(sy1 - ny * tLen * 0.4).toFixed(1)} L ${(sx1 + nx * tLen * side).toFixed(1)} ${(sy1 + ny * tLen * side).toFixed(1)} `
            + `M ${(sx2 - nx * tLen * 0.4).toFixed(1)} ${(sy2 - ny * tLen * 0.4).toFixed(1)} L ${(sx2 + nx * tLen * side).toFixed(1)} ${(sy2 + ny * tLen * side).toFixed(1)}`;
          const arcEl = this._svgPath(arcD, hex, 1.55, { "stroke-dasharray": "4 3.5", "stroke-opacity": "0.88" }, false);
          arcEl.style.opacity = "0";
          const ticksEl = this._svgPath(ticksD, hex, 1.55, { "stroke-opacity": "0.88" }, false);
          ticksEl.style.opacity = "0";
          group.appendChild(arcEl); group.appendChild(ticksEl);
          segs.push({ kind: "fade", el: arcEl, weight: 0.35 }, { kind: "fade", el: ticksEl, weight: 0.15 });
          // 곡선 꼭대기(t=0.5) 바깥쪽에 길이 라벨 배치
          const apexX = 0.25 * sx1 + 0.5 * cx + 0.25 * sx2;
          const apexY = 0.25 * sy1 + 0.5 * cy + 0.25 * sy2;
          const lb1 = toNorm(apexX + nx * 13 * side, apexY + ny * 13 * side);
          const lb2 = toNorm(apexX - nx * 13 * side, apexY - ny * 13 * side);
          labelCands = [
            { x: lb1.x - 16, y: lb1.y, pen: 0 },
            { x: lb1.x + 6, y: lb1.y, pen: 0.2 },
            { x: lb2.x - 16, y: lb2.y, pen: 0.8 },
          ];
        }
      } else if (ov.kind === "right_angle") {
        // 직각 표시(┐): 꼭짓점 (x,y)에서 두 변 (x1,y1), (x2,y2) 방향으로 작은 정사각형 기호
        const ax = this._sx(ov.x), ay = this._sy(ov.y);
        const bx = this._sx(ov.x1), by = this._sy(ov.y1);
        const cx = this._sx(ov.x2), cy = this._sy(ov.y2);
        const d1 = Math.hypot(bx - ax, by - ay), d2 = Math.hypot(cx - ax, cy - ay);
        if (d1 >= 4 && d2 >= 4) {
          const ux = (bx - ax) / d1, uy = (by - ay) / d1;
          const vx = (cx - ax) / d2, vy = (cy - ay) / d2;
          const sz = Math.min(13, Math.max(8, Math.min(d1, d2) * 0.22));
          const p1x = ax + ux * sz, p1y = ay + uy * sz;
          const p2x = p1x + vx * sz, p2y = p1y + vy * sz;
          const p3x = ax + vx * sz, p3y = ay + vy * sz;
          const sq = this._svgPath(`M ${p1x.toFixed(1)} ${p1y.toFixed(1)} L ${p2x.toFixed(1)} ${p2y.toFixed(1)} L ${p3x.toFixed(1)} ${p3y.toFixed(1)}`, hex, 1.8);
          group.appendChild(sq);
          segs.push({ kind: "svg", el: sq, weight: 0.32 });
          if (ov.label) {
            const sW = this.svgW || 1000, sH = this.svgH || 1000;
            const lx = ((p2x + (ux + vx) * 8) / sW) * 1000;
            const ly = ((p2y + (uy + vy) * 8) / sH) * 1000;
            labelCands = [{ x: lx, y: ly, pen: 0 }];
          }
        }
      } else if (ov.kind === "angle") {
        // 각도 호: 꼭짓점 (x,y)에서 두 변 (x1,y1), (x2,y2) 사이 작은 각에 호 + 각도 라벨
        const ax = this._sx(ov.x), ay = this._sy(ov.y);
        const bx = this._sx(ov.x1), by = this._sy(ov.y1);
        const cx = this._sx(ov.x2), cy = this._sy(ov.y2);
        const d1 = Math.hypot(bx - ax, by - ay), d2 = Math.hypot(cx - ax, cy - ay);
        if (d1 >= 6 && d2 >= 6) {
          const a1 = Math.atan2(by - ay, bx - ax);
          const a2 = Math.atan2(cy - ay, cx - ax);
          let da = a2 - a1;
          while (da <= -Math.PI) da += 2 * Math.PI;
          while (da > Math.PI) da -= 2 * Math.PI;
          const r = Math.min(22, Math.max(12, Math.min(d1, d2) * 0.28));
          const sx1 = ax + r * Math.cos(a1), sy1 = ay + r * Math.sin(a1);
          const sx2 = ax + r * Math.cos(a2), sy2 = ay + r * Math.sin(a2);
          const sweep = da >= 0 ? 1 : 0;
          const arcEl = this._svgPath(`M ${sx1.toFixed(1)} ${sy1.toFixed(1)} A ${r.toFixed(1)} ${r.toFixed(1)} 0 0 ${sweep} ${sx2.toFixed(1)} ${sy2.toFixed(1)}`, hex, 1.85);
          group.appendChild(arcEl);
          segs.push({ kind: "svg", el: arcEl, weight: 0.35 });
          const midA = a1 + da * 0.5;
          const sW = this.svgW || 1000, sH = this.svgH || 1000;
          const lx = ((ax + (r + 15) * Math.cos(midA)) / sW) * 1000;
          const ly = ((ay + (r + 15) * Math.sin(midA)) / sH) * 1000;
          labelCands = [{ x: lx - 14, y: ly, pen: 0 }, { x: lx + 6, y: ly, pen: 0.3 }];
        }
      } else if (ov.kind === "tick") {
        // 같은 길이 표시: 선분 중앙에 짧은 수직 눈금 1~3개
        const sx1 = this._sx(ov.x1), sy1 = this._sy(ov.y1);
        const sx2 = this._sx(ov.x2), sy2 = this._sy(ov.y2);
        const dx = sx2 - sx1, dy = sy2 - sy1, dist = Math.hypot(dx, dy);
        if (dist >= 8) {
          const tx = dx / dist, ty = dy / dist;
          const nx = -ty, ny = tx;
          const mx = (sx1 + sx2) * 0.5, my = (sy1 + sy2) * 0.5;
          const cnt = Math.max(1, Math.min(3, ov.count || 1));
          const gap = 4.2, half = 5.5;
          let dStr = "";
          for (let i = 0; i < cnt; i++) {
            const off = (i - (cnt - 1) * 0.5) * gap;
            const cx = mx + tx * off, cy = my + ty * off;
            dStr += `${i ? " " : ""}M ${(cx - nx * half).toFixed(1)} ${(cy - ny * half).toFixed(1)} L ${(cx + nx * half).toFixed(1)} ${(cy + ny * half).toFixed(1)}`;
          }
          const tk = this._svgPath(dStr, hex, 1.9);
          group.appendChild(tk);
          segs.push({ kind: "svg", el: tk, weight: 0.28 });
        }
      } else if (ov.kind === "circle") {
        // 원 작도(외접원·내접원·보조원): 중심 (x,y), 원 위의 점 (x2,y2) 또는 반지름 r
        const cx = this._sx(ov.x), cy = this._sy(ov.y);
        const rPx = ov.r > 2
          ? ov.r * ((this.svgW || 1000) / 1000)
          : Math.hypot(this._sx(ov.x2) - cx, this._sy(ov.y2) - cy);
        if (rPx >= 5) {
          const dStr = `M ${(cx - rPx).toFixed(1)} ${cy.toFixed(1)} A ${rPx.toFixed(1)} ${rPx.toFixed(1)} 0 1 0 ${(cx + rPx).toFixed(1)} ${cy.toFixed(1)} A ${rPx.toFixed(1)} ${rPx.toFixed(1)} 0 1 0 ${(cx - rPx).toFixed(1)} ${cy.toFixed(1)}`;
          const cEl = this._svgPath(dStr, hex, 1.75, { "stroke-dasharray": "6 5", "stroke-opacity": "0.85" }, false);
          cEl.style.opacity = "0";
          group.appendChild(cEl);
          segs.push({ kind: "fade", el: cEl, weight: 0.45 });
          if (ov.label) {
            const sW = this.svgW || 1000, sH = this.svgH || 1000;
            labelCands = [
              { x: ((cx + rPx * 0.72) / sW) * 1000, y: ((cy - rPx * 0.72) / sH) * 1000, pen: 0 },
              { x: ov.x + 10, y: ov.y - 12, pen: 0.5 },
            ];
          }
        }
      } else if (ov.kind === "polyline" || ov.kind === "polygon" || ov.kind === "highlight_seg") {
        const rawPts = (ov.points && ov.points.length >= 2)
          ? ov.points
          : (ov.kind === "highlight_seg" ? [[ov.x1, ov.y1], [ov.x2, ov.y2]] : []);
        const pts = rawPts.map((pt) =>
          ov.snap && ov.snap !== "none" ? this._snapGraphPoint(pt[0], pt[1], ov.snap) : { x: pt[0], y: pt[1] }
        );
        if (pts.length >= 2) {
          let d = pts.map((pt, i) => `${i ? "L" : "M"} ${this._sx(pt.x).toFixed(1)} ${this._sy(pt.y).toFixed(1)}`).join(" ");
          if (ov.kind === "polygon") d += " Z";
          if (ov.kind === "polygon" && ov.fill_tint) {
            const fillEl = document.createElementNS(SVG_NS, "path");
            fillEl.setAttribute("d", d); fillEl.setAttribute("fill", hex);
            fillEl.setAttribute("fill-opacity", "0.13"); fillEl.setAttribute("stroke", "none");
            fillEl.style.opacity = "0";
            // 칠한 영역은 맨 아래 층에: 보조선·점·직각 표시를 덮지 않게
            group.insertBefore(fillEl, group.firstChild);
            segs.push({ kind: "fade", el: fillEl, weight: 0.35 });
          }
          const isHl = ov.kind === "highlight_seg";
          const tintEdge = ov.kind === "polygon" && ov.fill_tint;
          const pathEl = this._svgPath(d, isHl ? (PEN_HEX[ov.color] || "#fde047") : hex, isHl ? 9 : (tintEdge ? 1.6 : 2.1), isHl ? { "stroke-opacity": "0.38" } : (tintEdge ? { "stroke-opacity": "0.55" } : {}));
          if (tintEdge) group.insertBefore(pathEl, group.firstChild?.nextSibling || null);
          else group.appendChild(pathEl);
          segs.push({ kind: "svg", el: pathEl, weight: 0.6 });
          const last = pts[pts.length - 1];
          labelCands = [{ x: last.x + 10, y: last.y - 10, pen: 0 }, { x: last.x + 10, y: last.y + 14, pen: 0.4 }];
        }
      } else if (ov.kind === "label") {
        labelCands = [{ x: ov.x, y: ov.y, pen: 0 }];
      }

      if (ov.label && labelCands) {
        this._placeGraphLabel(ov.label, labelCands, hex, usedLabelRects, extraInlineNodes, segs);
      }
      return segs;
    }

    // ── Multi-Pocket Blank Margin Allocator (exhausts EVERY real blank space on the page!)
    _findBlankPockets(target, geminiBox, needGraph = false, isCallout = false, extraMaskBoxes = [], limit = 6) {
      const G = 100, S = 3, W = G * S;
      const off = document.createElement("canvas");
      off.width = W; off.height = W;
      const ctx = off.getContext("2d", { willReadFrequently: true });
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, W, W);
      try {
        if (this.sourceType === "image" && this.imageView?.complete) ctx.drawImage(this.imageView, 0, 0, W, W);
        else if (this.pdfCanvas) ctx.drawImage(this.pdfCanvas, 0, 0, W, W);
        if (this.inkEngine && this.inkEngine.hasInk(this._currentPageKey())) {
          this.inkEngine.renderOnto(ctx, W, W);
        }
      } catch (_) {
        return geminiBox ? [geminiBox] : [];
      }

      const data = ctx.getImageData(0, 0, W, W).data;
      const sample = this._getCleanPageSample();
      const bgR = sample?.bgR ?? 255, bgG = sample?.bgG ?? 255, bgB = sample?.bgB ?? 255;

      const raw = new Uint8Array(G * G);
      for (let gy = 0; gy < G; gy++) {
        for (let gx = 0; gx < G; gx++) {
          let cellWhite = 1;
          for (let sy = 0; sy < S && cellWhite; sy++) {
            const py = gy * S + sy;
            for (let sx = 0; sx < S; sx++) {
              const px = gx * S + sx;
              const idx = (py * W + px) * 4;
              const diff = Math.abs(data[idx] - bgR) + Math.abs(data[idx + 1] - bgG) + Math.abs(data[idx + 2] - bgB);
              if (diff > 11) { cellWhite = 0; break; }
            }
          }
          raw[gy * G + gx] = cellWhite;
        }
      }
      // Light 4-neighbor (cross) erosion keeps real breathing room around ink without eating narrow bottom/side margins
      const grid = new Int8Array(G * G);
      for (let y = 0; y < G; y++) {
        for (let x = 0; x < G; x++) {
          let ok = raw[y * G + x];
          if (ok && y > 0 && !raw[(y - 1) * G + x]) ok = 0;
          if (ok && y < G - 1 && !raw[(y + 1) * G + x]) ok = 0;
          if (ok && x > 0 && !raw[y * G + (x - 1)]) ok = 0;
          if (ok && x < G - 1 && !raw[y * G + (x + 1)]) ok = 0;
          grid[y * G + x] = ok;
        }
      }

      const maskRect = (box, pad = 8) => {
        if (!box) return;
        const x1 = Math.max(0, Math.floor((box.x - pad) / 10));
        const y1 = Math.max(0, Math.floor((box.y - pad) / 10));
        const x2 = Math.min(G - 1, Math.ceil((box.x + box.w + pad) / 10));
        const y2 = Math.min(G - 1, Math.ceil((box.y + box.h + pad) / 10));
        for (let yy = y1; yy <= y2; yy++) for (let xx = x1; xx <= x2; xx++) grid[yy * G + xx] = -100;   // 0이면 "2%쯤은 물려도 된다"에 묻혀, 방금 적은 메모 위에 풀이를 겹쳐 쓴다
      };
      // IMPORTANT: Do NOT blindly mask target_box (actual ink pixels are already masked above!).
      // Only mask explicitly claimed callouts/marks and already rendered overlays.
      for (const mb of extraMaskBoxes || []) maskRect(mb, 8);

      const sw = Math.max(1, this.mediaStageEl?.clientWidth || 1);
      const sh = Math.max(1, this.mediaStageEl?.clientHeight || 1);
      this.overlays.forEach((ov) => {
        // 풀이가 아래 종이로 넘어간 답도, 여백으로 빼 온 메모는 이 쪽에 남아 있다 (안 세면 다음 답이 그 위에 겹쳐 쓴다)
        const nodes = [ov.isExt ? null : ov.card, ...(ov.allDomNodes || []).filter((n) => n !== ov.card)].filter((el) => el?.isConnected && el.offsetWidth > 0);
        for (const el of nodes) {
          maskRect({
            x: (el.offsetLeft / sw) * 1000,
            y: (el.offsetTop / sh) * 1000,
            w: (el.offsetWidth / sw) * 1000,
            h: (el.offsetHeight / sh) * 1000,
          }, 8);
        }
        if (!nodes.length && ov.marginBox) maskRect(ov.marginBox, 8);
      });

      const stride = G + 1;
      const pref = new Int32Array(stride * stride);
      for (let y = 1; y <= G; y++) {
        let rs = 0;
        for (let x = 1; x <= G; x++) {
          rs += grid[(y - 1) * G + (x - 1)];
          pref[y * stride + x] = pref[(y - 1) * stride + x] + rs;
        }
      }
      const rectPurity = (gx, gy, gw, gh) => {
        const x1 = Math.max(0, Math.min(G - 1, gx)), y1 = Math.max(0, Math.min(G - 1, gy));
        const x2 = Math.max(x1 + 1, Math.min(G, gx + gw)), y2 = Math.max(y1 + 1, Math.min(G, gy + gh));
        const sum = pref[y2 * stride + x2] - pref[y1 * stride + x2] - pref[y2 * stride + x1] + pref[y1 * stride + x1];
        return sum / Math.max(1, (x2 - x1) * (y2 - y1));
      };
      // Expand maximally in ALL 4 directions (up, down, left, right) inside [1..99]
      const expandCleanBox = (gx, gy, gw, gh) => {
        let cx = gx, cy = gy, cw = gw, ch = gh;
        while (ch > 5 && rectPurity(cx, cy, cw, 1) < 0.99) { cy += 1; ch -= 1; }   // 윗줄이 인쇄된 글자 끝을 물고 있으면 그만큼 내려서 쓴다
        while (cx > 1 && rectPurity(cx - 1, cy, 1, ch) >= 0.99) { cx -= 1; cw += 1; }
        while (cx + cw < G - 1 && rectPurity(cx + cw, cy, 1, ch) >= 0.99) cw += 1;
        while (cy > 1 && rectPurity(cx, cy - 1, cw, 1) >= 0.99) { cy -= 1; ch += 1; }
        while (cy + ch < G - 1 && rectPurity(cx, cy + ch, cw, 1) >= 0.99) ch += 1;
        return { x: cx * 10, y: cy * 10, w: cw * 10, h: ch * 10 };
      };

      const tcx = target.x + target.w * 0.5, tcy = target.y + target.h * 0.5;
      // Detect horizontal section divider lines (solid OR dotted/dashed) so solutions stay in the same problem region!
      const dividerYs = [];
      for (let gy = 14; gy <= G - 12; gy++) {
        let nonWhite = 0, firstX = -1, lastX = -1;
        for (let gx = 8; gx <= 92; gx++) {
          if (!raw[gy * G + gx]) {
            nonWhite++;
            if (firstX < 0) firstX = gx;
            lastX = gx;
          }
        }
        const span = firstX >= 0 ? (lastX - firstX) : 0;
        // Solid line (>=58 cells) OR dotted divider line spanning >=58% of page width with clean space above & below
        let isDottedDiv = false;
        if (nonWhite >= 22 && span >= 58) {
          let aboveInk = 0, belowInk = 0;
          for (let gx = firstX; gx <= lastX; gx++) {
            if (!raw[(gy - 1) * G + gx]) aboveInk++;
            if (!raw[(gy + 1) * G + gx]) belowInk++;
          }
          if (aboveInk <= 8 && belowInk <= 8) isDottedDiv = true;
        }
        if (nonWhite >= 58 || isDottedDiv) {
          const yNorm = gy * 10;
          if (!dividerYs.length || yNorm - dividerYs[dividerYs.length - 1] > 40) dividerYs.push(yNorm);
        }
      }
      const crossesDivider = (yA, yB) => {
        const lo = Math.min(yA, yB), hi = Math.max(yA, yB);
        return dividerYs.some((dy) => dy > lo + 15 && dy < hi - 15);
      };

      const scored = [];

      const scorePocket = (box, bonus = 0) => {
        // 문제 옆이나 아래로 길게 빈 칸은 한가운데가 아니라 글이 시작될 윗부분까지의 거리로 본다 (넓을수록 멀다고 보고 제목 위 좁은 틈에 풀이를 쓰던 문제)
        const deep = !isCallout && box.y >= target.y + target.h * 0.65;
        const bx = box.x + box.w * 0.5, by = box.y + (!isCallout && box.y >= target.y - 20 ? Math.min(box.h, 240) : box.h) * 0.5;
        const dx = deep ? Math.max(0, box.x - tcx, tcx - box.x - box.w) : bx - tcx;   // 넓은 빈칸은 문제 바로 밑에서 시작해 쓰므로 옆으로는 멀지 않다
        const besideOther = !isCallout && box.x < target.x - 60 && box.x + box.w - target.x < 260 ? 160 : deep ? Math.max(0, box.x - target.x - 30) * 0.8 : 0;   // 문제보다 왼쪽에서 시작할 수밖에 없는 틈은 옆 문제의 자리다. 문제 아래라면 문제의 왼쪽 끝에 맞춰 쓴다
        const thin = isCallout ? 0 : Math.max(0, 380 - box.x - box.w + (deep ? Math.max(box.x, target.x) : box.x)) * 0.8;   // 두어 줄 내려가더라도 넓은 데에 쓴다 (옆의 좁은 틈에 열 글자씩 꺾어 쓰지 않게)
        const above = !isCallout && box.y + box.h <= target.y + 10 ? 250 : 0;   // 제목 위나 앞 문제 밑의 틈에는 이 문제의 풀이를 쓰지 않는다
        const area = box.w * box.h;
        const dy = Math.abs(by - tcy);
        const dist = besideOther + above + thin + Math.hypot(dx * 0.85, dy * 2.25) + (dy > 300 ? (dy - 300) * 1.4 : 0);
        const rightOrBelow = (box.x >= target.x + target.w * 0.52 || box.y >= target.y + target.h * 0.65) ? -80 : 0;
        const dividerPen = crossesDivider(tcy, by) ? 950 : 0;
        const sizePref = isCallout
          ? -Math.min(160, Math.sqrt(area) * 0.55)
          : -Math.min(320, Math.sqrt(area) * 0.95);
        return dist + rightOrBelow + dividerPen + sizePref + bonus;
      };

      if (geminiBox && geminiBox.w >= 95 && geminiBox.h >= 48) {
        const gx = Math.round(geminiBox.x / 10), gy = Math.round(geminiBox.y / 10);
        const gw = Math.round(geminiBox.w / 10), gh = Math.round(geminiBox.h / 10);
        if (rectPurity(gx, gy, gw, gh) >= 0.96) {
          // Gemini가 준 여백이 글자 끝을 살짝 물고 있으면(96%만 깨끗) 그대로 넓히지 말고 글자 쪽 가장자리를 먼저 깎는다
          let sx = gx, sy = gy, sw2 = gw, sh2 = gh;
          for (let guard = 0; guard < 200 && sw2 >= 10 && sh2 >= 5; guard++) {
            const edges = [
              ["l", rectPurity(sx, sy, 1, sh2)],
              ["r", rectPurity(sx + sw2 - 1, sy, 1, sh2)],
              ["t", rectPurity(sx, sy, sw2, 1)],
              ["b", rectPurity(sx, sy + sh2 - 1, sw2, 1)],
            ].sort((a, b) => a[1] - b[1]);
            if (edges[0][1] >= 0.99) break;
            const e = edges[0][0];
            if (e === "l") { sx += 1; sw2 -= 1; }
            else if (e === "r") sw2 -= 1;
            else if (e === "t") { sy += 1; sh2 -= 1; }
            else sh2 -= 1;
          }
          if (sw2 >= 10 && sh2 >= 5 && rectPurity(sx, sy, sw2, sh2) >= 0.99) {
            const exp = expandCleanBox(sx, sy, sw2, sh2);
            scored.push({ box: exp, score: scorePocket(exp, -85) });
          }
        }
      }

      const candidates = isCallout
        ? [[32, 14], [26, 12], [22, 10], [18, 9], [14, 7], [11, 6], [36, 7], [28, 6]]
        : needGraph
          ? [[50, 28], [42, 24], [34, 20], [28, 16], [22, 14], [18, 12], [60, 12], [44, 11], [28, 10]]
          : [
              [52, 26], [42, 22], [34, 18], [28, 14], [22, 12],
              [84, 7], [74, 8], [62, 8], [48, 8], [34, 8], [70, 6], [46, 6],
              [28, 11], [22, 10], [16, 9], [14, 18],
            ];

      for (const [gw, gh] of candidates) {
        let localBest = null, localScore = Infinity;
        for (let gy = 1; gy <= G - gh - 1; gy += 1) {
          for (let gx = 1; gx <= G - gw - 1; gx += 2) {
            const pur = rectPurity(gx, gy, gw, gh);
            if (pur < 0.98) continue;
            const rawBox = { x: gx * 10, y: gy * 10, w: gw * 10, h: gh * 10 };
            const sc = scorePocket(rawBox) + (1 - pur) * 600;
            if (sc < localScore) { localScore = sc; localBest = { gx, gy, gw, gh }; }
          }
        }
        if (localBest) {
          const exp = expandCleanBox(localBest.gx, localBest.gy, localBest.gw, localBest.gh);
          scored.push({ box: exp, score: scorePocket(exp) });
        }
      }

      scored.sort((a, b) => a.score - b.score);
      const unique = [];
      for (const it of scored) {
        if (unique.some((u) => {
          const ix1 = Math.max(u.x, it.box.x), iy1 = Math.max(u.y, it.box.y);
          const ix2 = Math.min(u.x + u.w, it.box.x + it.box.w), iy2 = Math.min(u.y + u.h, it.box.y + it.box.h);
          if (ix2 <= ix1 || iy2 <= iy1) return false;
          const ov = ((ix2 - ix1) * (iy2 - iy1)) / Math.max(1, Math.min(u.w * u.h, it.box.w * it.box.h));
          return ov > 0.62;
        })) continue;
        unique.push(it.box);
        if (unique.length >= limit) break;
      }
      return unique;
    }

    _findSmartBlankMargin(target, geminiBox, needGraph = false, isCallout = false, extraMaskBoxes = []) {
      const list = this._findBlankPockets(target, geminiBox, needGraph, isCallout, extraMaskBoxes, 1);
      return list[0] || null;
    }

    _niceStep(span) {
      if (!Number.isFinite(span) || span <= 0) return 1;
      const rough = span / 5, mag = Math.pow(10, Math.floor(Math.log10(rough))), n = rough / mag;
      return (n <= 1.5 ? 1 : n <= 3 ? 2 : n <= 7 ? 5 : 10) * mag;
    }

    _fmtTick(v) {
      if (Math.abs(v) < 1e-6) return "0";
      if (Math.abs(v - Math.round(v)) < 1e-4) return String(Math.round(v));
      return Number(v.toFixed(2)).toString();
    }

    _buildAnimatedGraph(graphCfg) {
      if (!graphCfg?.curves?.length) return null;
      const validCurves = graphCfg.curves.filter((c) => Array.isArray(c.computed_samples) && c.computed_samples.length >= 2);
      if (!validCurves.length) return null;
      const W = 310, H = 172, padL = 32, padR = 16, padT = 16, padB = 22, pw = W - padL - padR, ph = H - padT - padB;
      const xr = Array.isArray(graphCfg.x_range) && graphCfg.x_range.length === 2 ? graphCfg.x_range : [-3, 6];
      const yr = Array.isArray(graphCfg.y_range) && graphCfg.y_range.length === 2 ? graphCfg.y_range : [-2, 10];
      const xmin = Number(xr[0]), xmax = Number(xr[1]) > xmin ? Number(xr[1]) : xmin + 6;
      const ymin = Number(yr[0]), ymax = Number(yr[1]) > ymin ? Number(yr[1]) : ymin + 8;
      const xSpan = xmax - xmin, ySpan = ymax - ymin;
      const toX = (x) => padL + ((x - xmin) / xSpan) * pw;
      const toY = (y) => padT + ((ymax - y) / ySpan) * ph;

      const wrapEl = document.createElement("div");
      wrapEl.className = "wb-mini-graph-wrap";
      const svg = document.createElementNS(SVG_NS, "svg");
      svg.setAttribute("class", "wb-mini-graph");
      svg.setAttribute("viewBox", `0 0 ${W} ${H}`);

      const axisGroup = document.createElementNS(SVG_NS, "g");
      const axisPaths = [], tickEls = [];
      const yAxisOrigin = Math.max(padT + 8, Math.min(padT + ph - 6, toY(0)));
      const xAxisOrigin = Math.max(padL + 6, Math.min(padL + pw - 8, toX(0)));

      const xStep = this._niceStep(xSpan);
      for (let xv = Math.ceil(xmin / xStep) * xStep; xv <= xmax + 1e-6; xv += xStep) {
        const px = toX(xv);
        if (px < padL + 4 || px > W - padR - 4) continue;
        const t = document.createElementNS(SVG_NS, "line");
        t.setAttribute("x1", px.toFixed(1)); t.setAttribute("y1", (yAxisOrigin - 3).toFixed(1));
        t.setAttribute("x2", px.toFixed(1)); t.setAttribute("y2", (yAxisOrigin + 3).toFixed(1));
        t.setAttribute("stroke", "#475569"); t.setAttribute("stroke-width", "1.1");
        axisGroup.appendChild(t); tickEls.push(t);
        if (Math.abs(px - xAxisOrigin) > 12) {
          const lb = document.createElementNS(SVG_NS, "text");
          lb.setAttribute("x", px.toFixed(1)); lb.setAttribute("y", Math.min(H - 4, yAxisOrigin + 14).toFixed(1));
          lb.setAttribute("text-anchor", "middle"); lb.setAttribute("font-size", "12"); lb.setAttribute("fill", "#475569");
          lb.textContent = this._fmtTick(xv);
          axisGroup.appendChild(lb); tickEls.push(lb);
        }
      }
      const yStep = this._niceStep(ySpan);
      for (let yv = Math.ceil(ymin / yStep) * yStep; yv <= ymax + 1e-6; yv += yStep) {
        const py = toY(yv);
        if (py < padT + 4 || py > padT + ph - 4) continue;
        const t = document.createElementNS(SVG_NS, "line");
        t.setAttribute("x1", (xAxisOrigin - 3).toFixed(1)); t.setAttribute("y1", py.toFixed(1));
        t.setAttribute("x2", (xAxisOrigin + 3).toFixed(1)); t.setAttribute("y2", py.toFixed(1));
        t.setAttribute("stroke", "#475569"); t.setAttribute("stroke-width", "1.1");
        axisGroup.appendChild(t); tickEls.push(t);
        if (Math.abs(py - yAxisOrigin) > 12) {
          const lb = document.createElementNS(SVG_NS, "text");
          lb.setAttribute("x", Math.max(padL - 5, xAxisOrigin - 6).toFixed(1)); lb.setAttribute("y", (py + 4).toFixed(1));
          lb.setAttribute("text-anchor", "end"); lb.setAttribute("font-size", "12"); lb.setAttribute("fill", "#475569");
          lb.textContent = this._fmtTick(yv);
          axisGroup.appendChild(lb); tickEls.push(lb);
        }
      }
      const mkAxis = (d) => {
        const p = this._svgPath(d, "#334155", 1.7);
        axisGroup.appendChild(p); axisPaths.push(p);
      };
      mkAxis(`M ${padL} ${yAxisOrigin.toFixed(1)} L ${W - padR + 4} ${yAxisOrigin.toFixed(1)} M ${W - padR - 2} ${(yAxisOrigin - 4).toFixed(1)} L ${W - padR + 4} ${yAxisOrigin.toFixed(1)} L ${W - padR - 2} ${(yAxisOrigin + 4).toFixed(1)}`);
      mkAxis(`M ${xAxisOrigin.toFixed(1)} ${padT + ph} L ${xAxisOrigin.toFixed(1)} ${padT - 5} M ${(xAxisOrigin - 4).toFixed(1)} ${(padT + 1).toFixed(1)} L ${xAxisOrigin.toFixed(1)} ${padT - 5} L ${(xAxisOrigin + 4).toFixed(1)} ${(padT + 1).toFixed(1)}`);
      svg.appendChild(axisGroup);

      const curveItems = [];
      for (const cv of validCurves) {
        const parts = []; let drawing = false, lastPt = null;
        for (const pt of cv.computed_samples) {
          if (!Array.isArray(pt) || pt.length < 2) { drawing = false; continue; }
          const xv = Number(pt[0]), yv = Number(pt[1]);
          if (!Number.isFinite(xv) || !Number.isFinite(yv) || yv < ymin - 0.3 * ySpan || yv > ymax + 0.3 * ySpan) { drawing = false; continue; }
          const sx = toX(xv), sy = toY(yv);
          parts.push(`${drawing ? "L" : "M"} ${sx.toFixed(1)} ${sy.toFixed(1)}`);
          drawing = true;
          if (sy >= padT + 4 && sy <= padT + ph - 4) lastPt = { x: sx, y: sy };
        }
        if (parts.length < 2) continue;
        const cHex = PEN_HEX[cv.color] || PEN_HEX.blue;
        const pathEl = this._svgPath(parts.join(" "), cHex, 2.5);
        svg.appendChild(pathEl);
        let labelEl = null;
        if (cv.label && lastPt) {
          labelEl = document.createElementNS(SVG_NS, "text");
          const lx = Math.max(padL + 10, Math.min(W - padR - 4, lastPt.x - 6));
          const ly = Math.max(padT + 12, Math.min(padT + ph - 6, lastPt.y - 6));
          labelEl.setAttribute("x", lx.toFixed(1)); labelEl.setAttribute("y", ly.toFixed(1));
          labelEl.setAttribute("text-anchor", lx > W * 0.65 ? "end" : "middle");
          labelEl.setAttribute("font-size", "13.5"); labelEl.setAttribute("font-weight", "700"); labelEl.setAttribute("fill", cHex);
          labelEl.textContent = cv.label;
          svg.appendChild(labelEl);
        }
        curveItems.push({ pathEl, colorHex: cHex, labelEl });
      }
      if (!curveItems.length) return null;

      const rank = { extremum: 0, intersection: 1, point: 2, tangent: 3, root: 4 };
      const pts = (graphCfg.points || [])
        .filter((p) => p && Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y)))
        .filter((p) => Number(p.x) >= xmin && Number(p.x) <= xmax && Number(p.y) >= ymin && Number(p.y) <= ymax)
        .sort((a, b) => (rank[a.kind] ?? 5) - (rank[b.kind] ?? 5));
      const pointItems = [];
      for (const pt of pts) {
        if (pointItems.length >= 3) break;
        const px = toX(Number(pt.x)), py = toY(Number(pt.y));
        if (pointItems.some((ex) => Math.hypot(ex.px - px, ex.py - py) < 22)) continue;
        const g = document.createElementNS(SVG_NS, "g");
        const dot = document.createElementNS(SVG_NS, "circle");
        dot.setAttribute("cx", px.toFixed(1)); dot.setAttribute("cy", py.toFixed(1));
        dot.setAttribute("r", "3.8"); dot.setAttribute("fill", pt.kind === "extremum" ? PEN_HEX.red : PEN_HEX.blue);
        g.appendChild(dot);
        if (pt.label) {
          const anchorRight = px > W * 0.62, placeAbove = py > padT + 26;
          const lb = document.createElementNS(SVG_NS, "text");
          lb.setAttribute("x", Math.max(padL + 8, Math.min(W - padR - 8, anchorRight ? px - 7 : px + 7)).toFixed(1));
          lb.setAttribute("y", Math.max(padT + 12, Math.min(padT + ph - 6, placeAbove ? py - 8 : py + 15)).toFixed(1));
          lb.setAttribute("text-anchor", anchorRight ? "end" : "start");
          lb.setAttribute("font-size", "13.5"); lb.setAttribute("font-weight", "700");
          lb.setAttribute("fill", pt.kind === "extremum" ? PEN_HEX.red : PEN_HEX.blue);
          lb.textContent = pt.label;
          g.appendChild(lb);
        }
        svg.appendChild(g);
        pointItems.push({ el: g, px, py });
      }
      wrapEl.appendChild(svg);
      if (graphCfg.caption) {
        const cap = document.createElement("div");
        cap.className = "wb-sg-caption";
        cap.textContent = graphCfg.caption;
        wrapEl.appendChild(cap);
      }
      return { wrapEl, svg, W, H, axisPaths, tickEls, curveItems, pointItems };
    }

    _renderStepsHtml(res) {
      const praise = res.review_praise ? `<div class="wb-review-praise wb-block">✓ ${renderRichMath(res.review_praise)}</div>` : "";
      const mistake = res.review_mistake ? `<div class="wb-review-mistake wb-block">✗ ${renderRichMath(res.review_mistake)}</div>` : "";
      const steps = (res.steps || []).map((st) => {
        const col = `step-c-${st.color || "ink"}`;
        const ul = st.underline ? " has-underline" : "";
        const hl = st.highlight ? " has-highlight" : "";
        const lbl = st.label ? `<span class="wb-st-label">${esc(st.label)}</span> ` : "";
        const math0 = st.math_latex ? `<span class="wb-st-math">${renderTexInline(st.math_latex)}</span>` : "";
        const math = math0 && st.circle ? `<span class="wb-ringed">${math0}<svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><path d="M92 9C70 1 24 0 8 10C-3 20 4 35 30 38C62 41 97 36 98 21C98 11 84 5 66 4"/></svg></span>` : math0;
        const txt = st.text ? `<span class="wb-st-text">${renderRichMath(st.text)}</span>` : "";
        return `<div class="wb-step ${col}${ul}${hl}">${lbl}${math}${math && txt ? " &nbsp;" : ""}${txt}</div>`;
      }).join("");
      const ans = res.final_answer ? `<div class="wb-final-ans">${renderRichMath(res.final_answer)}</div>` : "";
      const prompt = res.next_prompt ? `<div class="wb-tiki-prompt wb-block">${renderRichMath(res.next_prompt)}</div>` : "";
      return `${praise}${mistake}${steps}${ans}${prompt}`;
    }

    _collectFlowSegments(targetRoot, graphObj, segs, beats = null) {
      const from = segs.length;
      const ink = (el) => el && segs.push({ kind: "ink", el, weight: Math.max(0.4, window.Rhythm.strokeMs(el) / 760) });   // weight 1 = 0.76초
      targetRoot.querySelectorAll(".wb-block:not(.wb-tiki-prompt)").forEach(ink);
      Array.from(targetRoot.querySelectorAll(".wb-step")).forEach((stepEl, si) => {
        const at = segs.length;
        ink(stepEl.querySelector(".wb-st-label"));
        ink(stepEl.querySelector(".wb-st-math"));
        const ring = stepEl.querySelector(".wb-ringed > svg");
        if (ring) segs.push({ kind: "wipe", el: ring, weight: 0.5 });
        ink(stepEl.querySelector(".wb-st-text"));
        if (stepEl.classList.contains("has-highlight")) segs.push({ kind: "hl", el: stepEl, weight: 0.7 });   // 형광펜은 다 쓴 다음에
        if (beats) for (let i = at; i < segs.length; i++) segs[i].beat = beats.of(si + 1);
      });
      if (graphObj) segs.push({ kind: "graph", graphObj, weight: 3.0 });
      const fin = targetRoot.querySelector(".wb-final-ans");
      if (fin) { ink(fin); segs.push({ kind: "hl", el: fin, weight: 0.7 }); }
      ink(targetRoot.querySelector(".wb-tiki-prompt"));
      if (beats) for (let i = from; i < segs.length; i++) segs[i].beat ??= beats.last;
    }

    // 몇 번째 줄(step)을 어느 말 토막에서 쓰는지. AI가 빠뜨린 줄은 바로 앞 줄과 같은 토막에
    _beatPlan(res) {
      const bs = res?.beats || [];
      if (!bs.some((b) => b.say)) return null;
      const map = new Map(); let prev = 0;
      bs.forEach((b, i) => (b.steps || []).forEach((n) => { if (!map.has(n)) map.set(n, i); }));
      const total = (res.steps || []).length, of = [];
      for (let n = 1; n <= total; n++) { prev = Math.max(prev, map.get(n) ?? prev); of[n] = prev; }
      if (!map.size) for (let n = 1; n <= total; n++) of[n] = Math.min(bs.length - 1, Math.floor(((n - 0.5) / total) * bs.length));   // 짝을 하나도 안 적었으면 고르게
      return { of: (n) => of[n] ?? bs.length - 1, last: bs.length - 1, beats: bs };
    }

    // 말 토막마다: 말에 나오는 글자는 그 말이 나올 때 쓰고, 그림 표시는 그 이름을 말할 때 긋는다 (rhythm.js beatPlan).
    // 시간은 전체 길이(말 + 다 못 쓴 글씨를 마저 쓰는 틈)에 대한 비율(0~1)로 적어 둔다
    _beatTimeline(segments, plan) {
      const R = window.Rhythm, UNIT = 760, parts = [], points = [];   // weight 1 = 0.76초
      const laid = plan.beats.map((b, bi) => {
        const T = R.talkFor(b.say || ""), mine = segments.filter((g) => Math.max(0, Math.min(plan.last, g.beat ?? 0)) === bi);
        const aims = R.aims(T, b.point || []), stops = aims.map((o) => ({ t: Math.max(0, o.f * T.ms1 - 300), ms: 900 }));
        let from = 0;
        const plan1 = (g) => {
          const need = g.weight * UNIT; if (g.cue != null) return { need, cue: Math.max(0, g.cue - 180 / T.ms1) };
          if (!g.el || !["ink", "wipe"].includes(g.kind)) return { need };
          const c = R.cueMarks(g.el, T.tl, from); from = c.next; return { need, marks: c.marks };
        };
        // 인쇄 위 표시를 끼워 넣는다: 조건 표시는 그 조건으로 쓰는 글씨보다 먼저, 맞다·틀리다는 말하는 차례에, 정답 체크는 맨 끝에
        const rows = mine.filter((g) => g.weight > 0 && !g.mark && g.kind !== "fk").map((g) => ({ g, it: plan1(g) }));
        for (let i = rows.length - 1, k = 2; i >= 0; i--) k = rows[i].k = rows[i].it.cue ?? rows[i].it.marks?.[0]?.at ?? k;
        const put = (g, i, it, k) => rows.splice(i < 0 ? rows.length : i, 0, { g, it, k });
        // 그림에 긋는 것도 그 이름을 말하는 차례에. 말에 없는 것은 바로 읽는 글씨가 늦어지지 않게 그 글씨를 쓴 다음에
        let prev = null, was = false; for (const g of mine) if (g.kind === "fk" && g.weight > 0) {
          const it = plan1(g), after = rows.findIndex((r) => r.g === prev) + 1, k = it.cue ?? rows[after - 1]?.k ?? 0, j = rows.findIndex((r) => r.it.marks?.length);
          const late = g.sure === false && j >= 0 && rows[j].it.marks[0].at * T.ms1 < rows.slice(0, j).reduce((a, r) => a + r.it.need, it.need);
          put(g, after && (g.more || (late && was)) ? after : late ? j + 1 : rows.findIndex((r) => r.k > k), late ? { need: it.need } : it, k); prev = g; was = late;
        }
        // 메모는 읽는 글씨를 가장 덜 늦추는 자리에 (메모 하나를 먼저 쓰느라 그 문장의 식이 3초 넘게 늦던 것, 2026-12-25)
        const lateness = (L) => { let t = 0; return L.reduce((a, r) => { const at = Math.min(r.k, 1) * T.ms1, d = Math.max(0, t - at); t = Math.max(t, at) + r.it.need; return a + d * (r.g.mark ? 0.3 : 1); }, 0); };
        const best = (r) => { let i = 0, m = Infinity; for (let j = 0; j <= rows.length; j++) { const v = lateness([...rows.slice(0, j), r, ...rows.slice(j)]); if (v < m - 1) [i, m] = [j, v]; } return i; };
        for (const g of mine) if (g.mark) { const it = plan1(g), k = it.cue ?? 0, i = g.last ? -1 : g.kind === "ink" ? best({ g, it, k }) : rows.findIndex((r) => r.k > (g.verdict || r.g.mark || r.g.kind === "fk" ? k : k - 1000 / T.ms1)); put(g, i, it, k); }
        const pens = rows.map((r) => r.g), items = rows.map((r) => r.it);
        const { maps, tail } = R.beatPlan(items, T.ms1, stops);
        parts.push({ text: b.say || "", ms: T.ms1, tail, T });
        return { mine, pens, maps, aims, T };
      });
      const sum = parts.reduce((a, q) => a + q.ms + q.tail, 0) || 1;
      let acc = 0;
      laid.forEach(({ mine, pens, maps, aims, T }, bi) => {
        const at = (ms) => (acc + ms) / sum;
        for (const g of mine) if (!(g.weight > 0)) { g.start = at(0); g.end = at(Math.min(parts[bi].ms, 450)); }
        pens.forEach((g, i) => { g.warp = maps[i].map(([p, t]) => [p, at(t)]); g.start = g.warp[0][1]; g.end = Math.max(g.start + 1e-6, g.warp.at(-1)[1]); });
        for (const o of aims) points.push({ ...o, p: at(Math.max(0, o.f * T.ms1 - 300)) });
        acc += parts[bi].ms + parts[bi].tail;
      });
      return { segments, totalWeight: segments.reduce((a, g) => a + g.weight, 0), beats: true, parts, points };
    }

    _finalizeTimeline(segments, plan = null) {
      if (plan) return this._beatTimeline(segments, plan);
      let acc = 0;
      const totalWeight = Math.max(1, segments.reduce((s, g) => s + g.weight, 0));
      for (const seg of segments) { seg.start = acc / totalWeight; acc += seg.weight; seg.end = acc / totalWeight; }
      return { segments, totalWeight };
    }

    _applyProgress(entry, progress) {
      const tl = entry?.timeline;
      if (!tl) return;
      const p = Math.max(0, Math.min(1, Number(progress) || 0));
      for (const seg of tl.segments) {
        const sp = p >= seg.end && p > 0 ? 1 : p <= seg.start ? 0 : seg.warp ? window.Rhythm.warp(seg.warp, p) : (p - seg.start) / Math.max(1e-5, seg.end - seg.start);
        seg.sp = sp;
        if (seg.kind === "fk") {
          const el = seg.el, off = sp <= 0.001;
          el.style.visibility = off ? "hidden" : "";
          if (seg.mask) {
            if (sp >= 0.999) el.removeAttribute("mask");
            else { el.setAttribute("mask", `url(#${seg.maskId})`); seg.mask.style.strokeDashoffset = (1 - sp).toFixed(4); }
          } else if (seg.st.k === "s") el.style.strokeDashoffset = (1 - sp).toFixed(4);
          else if (seg.st.k === "d") el.style.opacity = sp.toFixed(2);
          else el.style.clipPath = sp >= 0.999 ? "none" : `inset(-10% ${((1 - sp) * 104 - 4).toFixed(1)}% -10% -4%)`;
        } else if (seg.kind === "dim") {
          seg.el.setAttribute("opacity", (seg.from + (seg.to - seg.from) * sp).toFixed(3));
        } else if (seg.kind === "svg") {
          seg.el.style.strokeDashoffset = (1 - sp).toFixed(4);
        } else if (seg.kind === "fade") {
          seg.el.style.opacity = sp.toFixed(2);
        } else if (seg.kind === "wipe") {
          seg.el.style.opacity = sp <= 0.001 ? "0" : "1";
          seg.el.style.clipPath = sp >= 0.999 ? "none" : `inset(0 ${((1 - sp) * 100).toFixed(1)}% 0 0)`;
        } else if (seg.kind === "hl") {
          if (sp >= 0.999) seg.el.style.removeProperty("--hl"); else seg.el.style.setProperty("--hl", `${(sp * 100).toFixed(1)}%`);
        } else if (seg.kind === "ink") {     // 획을 따라 쓴다 (strokekit.js)
          const el = seg.el;
          if (seg.w && (sp <= 0.001 || sp >= 0.999 || seg.w.width !== el.offsetWidth)) { seg.w.clear(); seg.w = seg.pen = null; }
          el.style.opacity = sp <= 0.001 ? "0" : "1";
          if (sp > 0.001 && sp < 0.999) { seg.w ??= window.StrokeKit.writer(el); seg.pen = seg.w.show(sp * seg.w.N); }
        } else if (seg.kind === "graph") {
          const g = seg.graphObj;
          g.wrapEl.style.opacity = sp <= 0.001 ? "0" : "1";
          const axP = Math.min(1, sp / 0.22);
          g.axisPaths.forEach((ap, i) => { ap.style.strokeDashoffset = (1 - Math.max(0, Math.min(1, axP * g.axisPaths.length - i))).toFixed(4); });
          g.tickEls.forEach((te) => { te.style.opacity = axP > 0.5 ? String(Math.min(1, (axP - 0.5) * 2)) : "0"; });
          const cvP = sp <= 0.22 ? 0 : Math.min(1, (sp - 0.22) / 0.58);
          g.curveItems.forEach((ci, i) => {
            const sub = Math.max(0, Math.min(1, cvP * g.curveItems.length - i));
            ci.pathEl.style.strokeDashoffset = (1 - sub).toFixed(4);
            if (ci.labelEl) ci.labelEl.style.opacity = sub > 0.8 ? String(Math.min(1, (sub - 0.8) * 5)) : "0";
          });
          const ptP = sp <= 0.8 ? 0 : Math.min(1, (sp - 0.8) / 0.2);
          g.pointItems.forEach((pi, i) => { pi.el.style.opacity = Math.max(0, Math.min(1, ptP * Math.max(1, g.pointItems.length) - i)).toFixed(2); });
        }
      }
    }

    _cancelEntryAnim(entry) {
      if (entry?.rafId) { cancelAnimationFrame(entry.rafId); entry.rafId = 0; }
    }

    _playOverlayWithSync(entry, narrationText, onFinished = null, opts = {}) {
      this._playSeq += 1;
      const seq = this._playSeq;
      if (this._cancelAudio) { try { this._cancelAudio(); } catch (_) {} this._cancelAudio = null; }
      if (this._onPlayEnd) { const prevCb = this._onPlayEnd; this._onPlayEnd = null; try { prevCb(); } catch (_) {} }
      this._onPlayEnd = onFinished;
      const finish = () => {
        if (seq !== this._playSeq) return;
        this._cancelEntryAnim(entry);
        this._applyProgress(entry, 1);
        this.opts.penRest?.();
        const cb = this._onPlayEnd;
        this._onPlayEnd = null;
        if (cb) { try { cb(); } catch (_) {} }
      };
      this.overlays.forEach((ov) => { if (ov !== entry) { this._cancelEntryAnim(ov); this._applyProgress(ov, 1); } });
      this._frontFig(entry);
      const tl = entry.timeline || {}, write = (tl.totalWeight || 7) * 760;
      const one = () => { const ms = narrationText ? window.Rhythm.talkFor(narrationText).ms1 : Math.max(3800, Math.min(13000, write)); return [{ text: narrationText || "", ms, tail: Math.max(0, Math.min(16000, write / 1.35 - ms)) }]; };
      const parts = tl.beats ? tl.parts : one();
      const startP = Math.max(0, Math.min(1, Number(opts.startProgress) || 0));
      this._applyProgress(entry, tl.beats ? startP : Math.max(0.04, startP));
      this._follow = true; this._followed = null; this._hold = 0;
      (tl.points || []).forEach((o) => { o.hit = o.p < startP - 0.002; });
      if (opts.paused) {
        this._cancelAudio = null;
        this.opts.penRest?.();
        return;
      }
      this._cancelAudio = this.opts.playBeats(parts, (p) => {
        if (seq !== this._playSeq) return;
        this._applyProgress(entry, tl.beats ? p : Math.max(0.04, p));
        this._moveHand(entry, p);
        opts.onTick?.(p);
      }, finish, { startProgress: startP });
    }

    // 펜: 짚을 때가 되면 그곳을 짚고, 아니면 써지는 글씨 끝을 따라간다
    _moveHand(entry, p) {
      const tl = entry.timeline;
      for (const o of tl.points || []) if (!o.hit && p >= o.p) { o.hit = true; let t = null; try { t = this._pointTarget(entry, o); } catch (e) { console.warn("짚기 실패", e); } if (t) this.opts.point?.(t); }
      let on = null; for (const g of tl.segments) if (g.weight > 0 && g.sp > 0 && g.sp < 1 && (!on || g.start >= on.start)) on = g;
      if (on && on !== this._followed && performance.now() > this._hold) { this._followed = on; this._show((on.el || on.graphObj?.wrapEl)?.getBoundingClientRect?.()); }
      const q = on && this._penTip(on); if (q) this.opts.pen?.(q.bd, q.x, q.y);
    }

    // 지금 긋거나 짚는 자리가 화면 밖이면 그 자리로 화면을 옮긴다. 학생이 직접 화면을 움직였으면 이번 설명 동안은 가만히 둔다
    _show(r, hold = 0) {
      const vp = this.viewportEl; if (!vp || !this._follow || !r || !(r.width || r.height)) return;
      if (hold) { this._hold = performance.now() + hold; this._followed = null; }
      const v = vp.getBoundingClientRect(), top = r.top < v.top + 24 || r.bottom > v.bottom - 84 ? (r.top + r.bottom) / 2 - (v.top + v.height * 0.42) : 0, left = r.right > v.right - 12 || r.left < v.left ? (r.left + r.right) / 2 - (v.left + v.width * 0.5) : 0;
      if (top || left) vp.scrollBy({ top, left, behavior: "smooth" });
    }

    _penTip(g) {   // 지금 써지는 끝 (화면 좌표)
      const bd = (g.el || g.graphObj?.wrapEl)?.closest?.("#wbPaperExt") || this.mediaStageEl;
      const along = (n, k, ctmOf = n) => { const len = n.getTotalLength?.(), m = ctmOf.getScreenCTM?.(); if (!len || !m) return null; const o = n.getPointAtLength(len * k); return { bd, x: m.a * o.x + m.c * o.y + m.e, y: m.b * o.x + m.d * o.y + m.f }; };
      const box = (n, k) => { const r = n.getBoundingClientRect(); return r.width || r.height ? { bd, x: r.left + r.width * k, y: r.top + r.height * 0.78 } : null; };
      if (g.kind === "ink") { if (!g.pen) return null; const [x, y] = g.w.out(g.pen), up = g.pen.up ? 3 : 0; return { bd, x: x + up * 0.6, y: y - up }; }
      if (g.kind === "wipe" || g.kind === "hl") return box(g.el, g.sp);
      if (g.kind === "svg") return along(g.el, g.sp) || box(g.el, g.sp);
      if (g.kind === "fk") return (g.st.k === "s" || g.st.k === "a") && along(g.mask || g.el, g.sp, g.el.parentNode) || box(g.el, g.sp);
      if (g.kind === "graph") { const c = g.graphObj.curveItems, k = Math.max(0, Math.min(0.999, (g.sp - 0.22) / 0.58)) * c.length, i = Math.floor(k); return g.sp > 0.22 && g.sp < 0.8 && c[i] ? along(c[i].pathEl, k - i) : null; }
      return null;
    }

    // 짚을 곳: { box } 인쇄된 글·식·그림 · { step: n, part } 여백에 쓴 줄(의 일부) · { part: "AB" } 그림의 점·변·삼각형
    _pointTarget(entry, o) {
      const R = window.Rhythm, st = this.mediaStageEl, k = { bd: st, k: 1 };
      if (o.step) {
        const turns = entry.card?.querySelectorAll(".wb-tiki-turn"), root = turns?.length ? turns[turns.length - 1] : entry.card, el = root?.querySelectorAll(".wb-step")[o.step - 1];
        if (!el || entry.timeline.segments.some((g) => g.sp < 0.95 && g.el && el.contains(g.el))) return null;   // 아직 안 쓴 줄은 못 짚는다
        this._show(el.getBoundingClientRect(), 1200);
        return R.target(el, o, { bd: el.closest("#wbPaperExt") || st, k: 1 });
      }
      if (o.part != null && entry.figHost) { const t = R.inFigure(entry.figHost, o.part, k); if (t) return t; }
      if (o.box) {
        const r = st.getBoundingClientRect(), b = o.box, q = { left: r.left + (b.x / 1000) * r.width, right: r.left + ((b.x + b.w) / 1000) * r.width, top: r.top + (b.y / 1000) * r.height, bottom: r.top + ((b.y + b.h) / 1000) * r.height };
        this._show({ ...q, width: q.right - q.left, height: q.bottom - q.top }, 1200);
        if (q.bottom - q.top < 64) return R.under(q, k);
        const f = R.toStage(k); return { ...k, kind: "area", pts: [f(q.left, q.top), f(q.right, q.top), f(q.right, q.bottom), f(q.left, q.bottom)], h: 26 };   // 큰 그림은 둘레를 한 바퀴
      }
      return null;
    }

    replayTurn(turn, onFinished = null, onReady = null) {
      const bindEntry = (entry) => {
        if (!entry) { onFinished?.(); return false; }
        if (entry.card?.isConnected) {
          if (!entry.timeline?.beats) try { entry.card.scrollIntoView({ behavior: "smooth", block: "nearest" }); } catch (_) {}
        }
        const tl = entry.timeline || {}, write = (tl.totalWeight || 7) * 760;
        const narration = entry.res?.spoken_narration || "";
        const parts = tl.beats ? tl.parts : [{ text: narration, ms: narration ? window.Rhythm.talkFor(narration).ms1 : Math.max(3800, Math.min(13000, write)), tail: Math.max(0, Math.min(16000, write / 1.35 - (narration ? window.Rhythm.talkFor(narration).ms1 : 4000))) }];
        const totalMs = Math.max(1000, parts.reduce((a, q) => a + q.ms + q.tail, 0));
        const ctrl = {
          parts,
          totalMs,
          playAt: (p, paused, onTick) => this._playOverlayWithSync(entry, narration, onFinished, { startProgress: p, paused, onTick }),
          previewAt: (p) => { this._applyProgress(entry, tl.beats ? p : Math.max(0.04, p)); },
        };
        if (onReady) onReady(ctrl);
        else ctrl.playAt(0, false);
        return true;
      };
      const local = [...this.overlays].reverse().find((ov) => ov.res?.turn === turn);
      if (local) return bindEntry(local);
      // 다른 쪽에 저장된 필기라면 해당 쪽으로 이동한 뒤 재생한다
      let targetPage = 0;
      for (const [k, items] of this.pageOverlaysMap) {
        if (Array.isArray(items) && items.some((it) => it?.res?.turn === turn)) {
          const [kind, numStr] = String(k).split(":");
          const n = Number(numStr);
          if (kind === "pdf" && Number.isFinite(n)) targetPage = n;
          else if (kind === "img" && Number.isFinite(n)) targetPage = n + 1;
          else targetPage = 1;
          break;
        }
      }
      if (!targetPage) return false;
      const mySeq = ++this._playSeq;
      this.goToPage(targetPage).then(() => {
        if (mySeq !== this._playSeq) return;
        const found = [...this.overlays].reverse().find((ov) => ov.res?.turn === turn);
        bindEntry(found);
      }).catch(() => { if (mySeq === this._playSeq) onFinished?.(); });
      return true;
    }

    _autoFitFlow(flowEl, box, stageH, isCallout = false, onRelocateExt = null, minFz = 0, asSaved = false) {
      if (!this.mediaStageEl || !flowEl.isConnected || !box) return false;
      const stageW = Math.max(1, this.mediaStageEl.clientWidth || REF_STAGE_W);
      const wbScale = Math.max(0.35, stageW / REF_STAGE_W);
      const availPxW = Math.max(80, (box.w / 1000) * stageW);
      const availPxH = Math.max(36, (box.h / 1000) * stageH);
      const normW = availPxW / wbScale;
      const normH = availPxH / wbScale;
      const graphEl = flowEl.querySelector(".wb-mini-graph-wrap");
      const bodyEl = flowEl.querySelector(".wb-ink-body");
      const stepCount = bodyEl ? bodyEl.querySelectorAll(".wb-step").length : 0;

      // Try single column first when height is comfortable; switch to multi-column on shallow wide strips!
      // All font/gap/graph sizes multiply by var(--wb-scale) so AI handwriting scales 1:1 with PDF zoom!
      const runLadder = (colClass) => {
        if (bodyEl) {
          bodyEl.style.gap = "";
          bodyEl.classList.remove("wb-2col", "wb-3col");
          if (colClass) bodyEl.classList.add(colClass);
        }
        if (graphEl) graphEl.style.maxWidth = "calc(190px * var(--wb-scale, 1))";
        const stepsFz = isCallout
          ? [17.5, 16, 14.5, 13, 12, 11, 10, 9.2]
          : [19.5, 18, 16.5, 15, 13.5, 12.5, 11.5, 10.5, 9.6, 9.0];
        for (const fz of stepsFz) {
          flowEl.style.fontSize = `calc(${fz}px * var(--wb-scale, 1))`;
          flowEl.style.lineHeight = fz <= 10.5 ? "1.02" : fz <= 13.5 ? "1.06" : (isCallout ? "1.1" : "1.12");
          if (bodyEl && fz <= 13.5) bodyEl.style.gap = "calc(1px * var(--wb-scale, 1))";
          if (graphEl) {
            const gw = fz >= 16.5 ? 185 : fz >= 13.5 ? 150 : fz >= 11 ? 122 : 98;
            graphEl.style.maxWidth = `calc(${gw}px * var(--wb-scale, 1))`;
          }
          if (flowEl.offsetHeight <= availPxH * 1.04 && flowEl.offsetTop + flowEl.offsetHeight <= stageH - 2) {
            return fz;
          }
        }
        return 0;
      };

      const canMulti = !isCallout && !graphEl && stepCount >= 2 && normW >= 290 && normW > normH * 2.1;
      const multiClass = stepCount >= 3 && normW >= 510 && normH <= 76 ? "wb-3col" : "wb-2col";
      let fittedFz = 0;
      // 예전에 저장한 수업은 여백의 높이 대신 "다 쓴 글씨의 높이"만 남아 있어, 다시 열면 얕은 여백으로 잘못 알고 두 줄 단으로 갈랐다.
      // 그래서 한 단과 여러 단으로 다 써 보고, 저장된 높이(글씨 높이 + 4)에 더 가까운 쪽을 원래 모양으로 본다
      if (asSaved && canMulti) {
        const gap = (cls) => { const fz = runLadder(cls); return fz ? { fz, off: Math.abs(availPxH - 4 - flowEl.offsetHeight) } : null; };
        const many = gap(multiClass), one = gap("");
        if (one && (!many || one.off < many.off)) fittedFz = one.fz;
      }
      if (fittedFz) { /* 저장된 그대로 */ } else if (canMulti && normH < 96) {
        fittedFz = runLadder(multiClass) || runLadder("");
      } else {
        fittedFz = runLadder("");
        if ((!fittedFz || fittedFz < 12.5) && canMulti) {
          const mfz = runLadder(multiClass);
          if (mfz > fittedFz) fittedFz = mfz;
          else if (fittedFz) runLadder("");
        }
      }
      const fits = fittedFz > 0 && fittedFz >= minFz;
      if (!fits && onRelocateExt) onRelocateExt();
      return fits;
    }

    // 인쇄된 문제 위 표시: 그 조건을 말하는 순간 하나씩 긋고, 뜻·값은 인쇄 바로 옆(막혀 있으면 그 줄 끝)에 적는다.
    // 돌려주는 값: 새로 만든 것들 (자리를 옮겨 다시 그릴 때 치우려고)
    _buildMarks(res, preparedCallouts, group, segments, claimedBoxes) {
      const verdict = (m) => ["check", "cross", "strike"].includes(m.kind);
      const R = window.Rhythm, marks = (res.problem_marks || []).filter((m) => m?.box), cue = new Map(), said = new Map(), placed = [], made = [];
      (res.beats || []).forEach((b, bi) => { const mine = marks.filter((m) => m.beat === bi); if (!mine.length || !b.say) return; const T = R.talkFor(b.say); R.aims(T, mine).forEach((o, i) => cue.set(mine[i], verdict(mine[i]) && !R.phraseAt(b.say, mine[i].say) ? 0.85 : o.f)); for (const m of mine) if (m.note) said.set(m, R.markAt(T, { t: m.note })?.f); });   // 말에서 못 찾은 맞다·틀리다는 그 말이 끝날 무렵에. 메모는 그 내용을 말할 때
      const st = this.mediaStageEl?.getBoundingClientRect(), used = [];
      if (st?.width) this.marginLayer?.querySelectorAll(".wb-inline-note, .wb-ink-flow").forEach((n) => { const r = n.getBoundingClientRect(); used.push({ x: ((r.left - st.left) / st.width) * 1000, y: ((r.top - st.top) / st.height) * 1000, w: (r.width / st.width) * 1000, h: (r.height / st.height) * 1000 }); });
      const boxes = new Map(marks.map((m) => [m, this._snapTextBox(m.box, ["underline", "wavy", "highlight"].includes(m.kind))]));
      // 글자 옆에 붙는 표시( / ✓ ✕ ★ )의 자리도 메모가 비켜 가게 먼저 맡아 둔다
      for (const [m, b] of boxes) if (b && ["slash", "check", "cross", "star"].includes(m.kind)) used.push(m.kind === "slash" ? { x: b.x + b.w, y: b.y, w: 12, h: b.h } : { x: b.x - 26, y: b.y, w: 26, h: b.h });
      for (const pm of marks) {
        const box = boxes.get(pm);
        if (!box) continue;
        // AI가 빈 종이를 가리켰으면 긋지 않는다. ponytail: 학생이 쓴 글씨가 있는 쪽에서는 그 글씨를 가리킨 것일 수 있어 그대로 둔다
        if (!this.inkEngine?.hasInk(this._currentPageKey()) && this._boxInkRatio(box, true) <= 0.004) continue;
        // 화살표 메모로 빼 온 식에 또 치거나, 같은 자리에 같은 표시를 두 번 하지 않는다
        if (["circle", "box", "underline"].includes(pm.kind) && preparedCallouts.some((pc) => pc.fromBox && pc.co.circle_source && this._rectsOverlap(box, pc.fromBox, -4))) continue;
        if (placed.some((q) => q.kind === pm.kind && this._rectsOverlap(box, q.box, -4))) continue;
        placed.push({ kind: pm.kind, box });
        const hex = PEN_HEX[pm.color] || PEN_HEX.red, { x, y, w, h } = box, when = { beat: pm.beat, cue: cue.get(pm), mark: pm.beat != null, verdict: verdict(pm), last: pm.kind === "pick" };
        const long = 0.25 + w * 0.0025, round = 0.4 + w * 0.0018;   // 실제 손풀이 영상에서 잰 빠르기: 밑줄 0.25~0.55초, 동그라미 0.35~0.6초
        const [els, weight] = pm.kind === "check" ? [[this._drawHandCheck(x, y, h, hex)], 0.36]
          : pm.kind === "cross" ? [this._drawHandCross(x, y, h, hex), 0.2]
          : pm.kind === "pick" ? [[this._drawPick(x, y, w, h, hex)], 0.45]
          : pm.kind === "star" ? [[this._drawHandStar(x, y, h, hex)], 0.5]
          : pm.kind === "circle" ? [[this._drawHandOval(x, y, w, h, hex)], round]
          : pm.kind === "box" ? [[this._drawHandBox(x, y, w, h, hex)], round]
          : pm.kind === "highlight" ? [[this._drawHighlighterBrush(x, y, w, h, PEN_HEX.yellow)], long]
          : pm.kind === "strike" ? [[this._drawHandStrike(x, y, w, h, hex)], 0.36]
          : pm.kind === "slash" ? [[this._drawSlash(x + w, y, h, hex)], 0.3]
          : pm.kind === "wavy" ? [[this._drawWavyUnderline(x, y + h, w, hex)], long * 1.4]
          : [[this._drawUnderline(x, y + h, w, hex)], long];
        for (const el of els) { group.appendChild(el); made.push(el); segments.push({ kind: "svg", el, weight, ...when }); }
        if (!pm.note || !this.marginLayer) continue;
        const lbl = document.createElement("div");
        lbl.className = "wb-inline-note";
        lbl.style.color = hex === PEN_HEX.yellow ? "#b45309" : hex;
        lbl.innerHTML = renderRichMath(pm.note);
        this.marginLayer.appendChild(lbl);
        const plain = pm.note.replace(/\\[a-z]+|[${}\s]/gi, "");
        let spot = null;
        for (const small of [false, true]) {   // 좁으면 조금 작게 한 번 더
          if (small) lbl.style.fontSize = "calc(11.4px * var(--wb-scale, 1))";
          spot ??= this._findCleanNoteSpot(box, plain, used, (lbl.offsetWidth / (st?.width || 1)) * 1000, (lbl.offsetHeight / (st?.height || 1)) * 1000);
          if (spot) break;
        }
        if (!spot) { lbl.remove(); continue; }
        used.push(spot); claimedBoxes.push(spot); made.push(lbl);
        lbl.style.left = `${(spot.x / 10).toFixed(2)}%`;
        lbl.style.top = `${(spot.y / 10).toFixed(2)}%`;
        segments.push({ kind: "ink", el: lbl, weight: Math.max(0.5, window.Rhythm.inkMs(plain) / 760), ...when, ...(said.get(pm) > (when.cue ?? 0) ? { cue: said.get(pm) } : {}) });
      }
      return made;
    }

    // forcedBox·forcedExt·coBoxes: 저장해 둔 자리 (예전에 저장한 필기에는 coBoxes가 없다 → 그때와 같은 방법으로 자리를 찾는다)
    renderOverlayAnswer(res, instant = false, forcedBox = null, forcedExt = null, coBoxes = null) {
      if (!res || !this.aiSvg) return;
      const target = res.target_box || { x: 80, y: 120, w: 340, h: 200 };
      const stageW = Math.max(1, this.mediaStageEl?.clientWidth || 720);
      const stageH = Math.max(1, this.mediaStageEl?.clientHeight || 500);

      if (res.study_mode === "tiki") {
        this.opts.onTikiChips?.(res.tiki_done ? [] : (res.quick_replies || []));
      } else {
        this.opts.onTikiChips?.([]);
      }

      if (res.study_mode === "tiki" && !instant && this.activeTikiEntry?.card?.isConnected) {
        const prev = this.activeTikiEntry;
        const bodyEl = prev.card.querySelector(".wb-ink-body");
        if (bodyEl) {
          const prevSnapHtml = bodyEl.innerHTML;
          prev.res = res;
          const segs = [];
          bodyEl.querySelectorAll(".wb-tiki-prompt").forEach((n) => n.remove());
          const turn = document.createElement("div");
          turn.className = "wb-tiki-turn";
          turn.innerHTML = this._renderStepsHtml(res);
          bodyEl.appendChild(turn);
          let gObj = null;
          if (res.graph) {
            gObj = this._buildAnimatedGraph(res.graph);
            if (gObj) {
              const anchor = turn.querySelector(".wb-final-ans") || turn.querySelector(".wb-tiki-prompt");
              if (anchor) turn.insertBefore(gObj.wrapEl, anchor);
              else turn.appendChild(gObj.wrapEl);
            }
          }
          const plan = this._beatPlan(res);
          const drawn0 = prev.figHost ? prev.figHost.childElementCount : 0;
          const marked = this._buildMarks(res, [], prev.group, segs, []);
          const fb = this._buildFigBeats(res, prev.group, segs, prev.figHost);
          if (fb) prev.figHost = fb.host;
          this._collectFlowSegments(turn, gObj, segs, plan);
          prev.timeline = this._finalizeTimeline(segs, plan);
          if (!prev.isExt && prev.maxCleanH && this.mediaStageEl) {
            const ok = this._autoFitFlow(prev.card, { w: prev.marginBox?.w || 300, h: prev.maxCleanH }, stageH, false, null);
            if (!ok) {
              bodyEl.innerHTML = prevSnapHtml;
              marked.forEach((n) => n.remove());
              if (fb) while (fb.host.childElementCount > drawn0) fb.host.lastElementChild.remove();   // 새 자리에 다시 그리므로 여기 그린 것은 치운다
              this._applyProgress(prev, 1);
              this.activeTikiEntry = null;
              this.renderOverlayAnswer(res, false);
              return;
            }
          }
          prev.allDomNodes.push(...marked);
          this._playOverlayWithSync(prev, res.spoken_narration || "");
          if (res.tiki_done) this.activeTikiEntry = null;
          return;
        }
      }

      const plan = this._beatPlan(res);
      const group = document.createElementNS(SVG_NS, "g");
      const allDomNodes = [];
      const segments = [];
      const claimedBoxes = window.BookBoard?.boxes(this._activePageNum) ?? [];      // 이 쪽에 칠판 수업으로 쓴 것 위에는 겹쳐 쓰지 않는다

      // Pre-snap callout source boxes so problem_marks never create duplicate tangled circles over the exact same formula
      const rawCallouts = Array.isArray(res.callouts) ? res.callouts : [];
      const preparedCallouts = rawCallouts.map((co) => ({
        co,
        fromBox: co.from_box ? this._snapTextBox(co.from_box) : null,
      }));

      // ── Zone A: 인쇄된 문제 위 표시 (밑줄·동그라미·/·옆에 적는 값)
      const markNodes = this._buildMarks(res, preparedCallouts, group, segments, claimedBoxes);
      allDomNodes.push(...markNodes);

      // ── Zone B: Direct graph_overlays ON TOP OF printed graphs/figures (dots first so axes lock onto true vertex!)
      const gOvs = Array.isArray(res.graph_overlays) ? res.graph_overlays : [];
      const orderedGOvs = [...gOvs].sort((a, b) => (a?.kind === "dot" ? 0 : 1) - (b?.kind === "dot" ? 0 : 1));
      const snappedVertices = [];
      const usedGraphLabels = [];
      for (const gov of orderedGOvs) {
        const ovSegs = this._buildGraphOverlay(gov, group, allDomNodes, snappedVertices, usedGraphLabels);
        for (const g of ovSegs) segments.push({ ...g, beat: gov.beat });
      }
      // 그림의 점을 찾아 둔 쪽: 말 토막마다 생각을 그림 위에 차례로 덧그린다
      const figBeats = this._buildFigBeats(res, group, segments);
      if (figBeats?.box) { const b = figBeats.box; claimedBoxes.push({ x: Math.max(0, b.x - 12), y: Math.max(0, b.y - 10), w: b.w + 24, h: b.h + 20 }); }
      for (const lr of usedGraphLabels) claimedBoxes.push(lr);
      // 덧그린 인쇄 그림(그래프·도형) 전체를 비켜 쓴다: 그림 안 빈 곳(포물선 두 팔 사이 등)에 글씨가 끼지 않게
      for (const fb of this._figureBoxes(gOvs)) claimedBoxes.push(fb);
      // 이번 답이 그림에 아무것도 안 그렸어도 인쇄된 그림 안에는 풀이를 쓰지 않는다
      for (const b of res.fig?.boxes || []) if (b.core?.length === 4) { const [x0, y0, x1, y1] = b.core; claimedBoxes.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 }); }

      // ── Zone C: Callouts pulling circled/underlined printed conditions into adjacent clean blank pockets
      const calloutFlows = [], coPlaced = [], old = (forcedBox || forcedExt) && !coBoxes;
      for (const [ci, { co, fromBox }] of preparedCallouts.entries()) {
        const c0 = segments.length;
        const hex = PEN_HEX[co.color] || PEN_HEX.blue;
        const printed = !fromBox || this._boxInkRatio(fromBox, true) > 0.01;   // AI가 빈 종이를 가리켰으면 동그라미도 화살표도 긋지 않고 문제 곁에 적기만 한다
        const anchorBox = (printed || old) && fromBox || target;
        const cPockets = coBoxes?.[ci] ? [coBoxes[ci]] : this._findBlankPockets(anchorBox, co.prefer_box, false, true, claimedBoxes, 7);
        if (!cPockets.length) continue;

        const coEl = document.createElement("div");
        coEl.className = "wb-ink-flow wb-callout";
        coEl.innerHTML = `<div class="wb-ink-body">${this._renderStepsHtml({
          steps: (co.lines || []).map((ln) => ({ label: "", math_latex: ln.math_latex, text: ln.text, color: co.color, underline: ln.underline, highlight: ln.highlight })),
        })}</div>`;
        this.marginLayer?.appendChild(coEl);

        let chosenBox = null, fitFallback = null;
        for (const cand of coBoxes?.[ci] ? [] : cPockets) {
          // 문제 아래의 넓은 빈칸이면 옆 문제 밑이 아니라 이 문제 밑에서 시작한다
          const under = !old && cand.y >= anchorBox.y + anchorBox.h - 10 && cand.x + cand.w - anchorBox.x >= 260 ? Math.max(0, anchorBox.x - 24 - cand.x) : 0;
          if (under) { cand.x += under; cand.w -= under; }
          const padL = cand.x > 120 ? 12 : 0;
          const safeX = Math.min(cand.x + padL, 880);
          const safeW = Math.min(Math.max(105, cand.w - padL), Math.max(105, 988 - safeX));
          const testBox = { x: safeX, y: cand.y, w: safeW, h: cand.h };
          coEl.style.left = `${(testBox.x / 10).toFixed(2)}%`;
          coEl.style.top = `${(testBox.y / 10).toFixed(2)}%`;
          coEl.style.width = `${(testBox.w / 10).toFixed(2)}%`;
          if (this._autoFitFlow(coEl, testBox, stageH, true, null) && this._flowInkRatio(coEl) <= 0.002) {
            // 동그라미에서 화살표를 깨끗하게 이을 수 있는 자리를 먼저 고른다 (제목·문제 글자를 가로지르는 먼 자리는 뒤로)
            const hN = Math.max(36, Math.ceil(((coEl.offsetHeight + 4) / stageH) * 1000));
            const probe = { x: testBox.x, y: testBox.y, w: testBox.w, h: Math.min(testBox.h, hN) };
            const dist = Math.hypot((probe.x + probe.w / 2) - (anchorBox.x + anchorBox.w / 2), (probe.y + probe.h / 2) - (anchorBox.y + anchorBox.h / 2));
            let linkable = dist <= 420;
            if (linkable) { try { linkable = this._computeSmartArrow(anchorBox, probe, hex).hits <= 1; } catch (_) {} }
            if (linkable) { chosenBox = testBox; break; }
            if (!fitFallback) fitFallback = testBox;
          }
        }
        if (!chosenBox && fitFallback) {
          chosenBox = fitFallback;
          coEl.style.left = `${(chosenBox.x / 10).toFixed(2)}%`;
          coEl.style.top = `${(chosenBox.y / 10).toFixed(2)}%`;
          coEl.style.width = `${(chosenBox.w / 10).toFixed(2)}%`;
          this._autoFitFlow(coEl, chosenBox, stageH, true, null);
        }
        if (!chosenBox) {
          const fb = cPockets[0];
          const padL = fb.x > 120 && !coBoxes?.[ci] ? 12 : 0;
          const safeX = Math.min(fb.x + padL, 880);
          const safeW = Math.min(Math.max(105, fb.w - padL), Math.max(105, 988 - safeX));
          chosenBox = { x: safeX, y: fb.y, w: safeW, h: fb.h };
          coEl.style.left = `${(chosenBox.x / 10).toFixed(2)}%`;
          coEl.style.top = `${(chosenBox.y / 10).toFixed(2)}%`;
          coEl.style.width = `${(chosenBox.w / 10).toFixed(2)}%`;
          this._autoFitFlow(coEl, chosenBox, stageH, true, null);
        }

        // Claim ONLY the actual text bounds used by the callout (so arrow lands cleanly at the real text edge!)
        const usedNormH = Math.max(36, Math.ceil(((coEl.offsetHeight + 4) / stageH) * 1000));
        let usedNormW = chosenBox.w;
        try {
          const stageRect = this.mediaStageEl.getBoundingClientRect();
          const sw = Math.max(1, stageRect.width);
          let maxRight = 0;
          coEl.querySelectorAll(".wb-step").forEach((stEl) => {
            const r = stEl.getBoundingClientRect();
            if (r.width > 0) maxRight = Math.max(maxRight, r.right - stageRect.left);
          });
          if (maxRight > 0) {
            const tightW = Math.ceil(((maxRight / sw) * 1000) - chosenBox.x + 8);
            if (tightW >= 40 && tightW < chosenBox.w) usedNormW = tightW;
          }
        } catch (_) {}
        const actualBox = { x: chosenBox.x, y: chosenBox.y, w: usedNormW, h: Math.min(chosenBox.h, usedNormH) };
        claimedBoxes.push(actualBox);
        coPlaced[ci] = chosenBox;

        if (co.circle_source && fromBox && printed) {
          const circ = this._drawHandOval(fromBox.x, fromBox.y, fromBox.w, fromBox.h, hex);
          group.appendChild(circ);
          segments.push({ kind: "svg", el: circ, weight: 0.36 });
        }
        const cDist = Math.hypot(
          (actualBox.x + actualBox.w * 0.5) - (anchorBox.x + anchorBox.w * 0.5),
          (actualBox.y + actualBox.h * 0.5) - (anchorBox.y + anchorBox.h * 0.5)
        );
        if (cDist <= 420 && printed) {
          const ap = this._computeSmartArrow(anchorBox, actualBox, hex);
          if (ap.hits <= 1) {   // 인쇄된 글을 여러 줄 가로지르는 화살표는 긋지 않는다 (실제 손풀이에도 없었다)
            group.appendChild(ap.shaft);
            group.appendChild(ap.head);
            segments.push({ kind: "svg", el: ap.shaft, weight: 0.42 });
            segments.push({ kind: "svg", el: ap.head, weight: 0.18 });
          }
        }

        calloutFlows.push(coEl);
        allDomNodes.push(coEl);
        this._collectFlowSegments(coEl, null, segments);
        for (const g of segments.slice(c0)) g.beat = co.beat;
      }

      // ── Zone D: Main Handwritten Margin Flow (exhausts ALL on-page blank pockets synchronously before #wbPaperExt!)
      const hasMain =
        (res.steps && res.steps.length > 0) ||
        !!res.review_praise ||
        !!res.review_mistake ||
        !!res.final_answer ||
        !!res.next_prompt ||
        !!res.graph;

      let resolvedBox = null;
      let useExt = false;
      let flowEl = null;

      if (hasMain) {
        flowEl = document.createElement("div");
        flowEl.className = "wb-ink-flow";
        flowEl.innerHTML = `<div class="wb-ink-tools"><button type="button" class="wb-mn-btn" data-act="speak" title="다시 듣기">🔊</button><button type="button" class="wb-mn-btn" data-act="close" title="필기 지우기">✕</button></div><div class="wb-ink-body">${this._renderStepsHtml(res)}</div>`;
        const bodyEl = flowEl.querySelector(".wb-ink-body");
        let graphObj = null;
        if (res.graph) {
          graphObj = this._buildAnimatedGraph(res.graph);
          if (graphObj) {
            const anchor = bodyEl.querySelector(".wb-final-ans") || bodyEl.querySelector(".wb-tiki-prompt");
            if (anchor) bodyEl.insertBefore(graphObj.wrapEl, anchor);
            else bodyEl.appendChild(graphObj.wrapEl);
          }
        }

        const candidatePockets = forcedExt
          ? []
          : forcedBox
            ? [{ ...forcedBox, h: forcedBox.fitH || forcedBox.h }]
            : this._findBlankPockets(target, res.blank_space_box, !!res.graph, false, claimedBoxes, 6);

        if (candidatePockets.length && this.marginLayer) {
          this.marginLayer.appendChild(flowEl);
          let bestTight = null;
          // 자세한 필기는 줄이 많다: 먼저 문제 가까이에서 읽기 편한 글씨(13.5) 이상으로 들어가는 여백을 찾고, 없으면 가까운 여백에 맞춰 줄인다
          const tcyMain = target.y + target.h * 0.5;
          // 오른쪽에 다른 문제가 나란히 있으면(빈 띠 다음에 또 글씨) 그 칸으로 넘어가지 않게 폭을 줄여 먼저 써 본다
          let colEnd = 988;
          for (let x = target.x + target.w - 20, gap = 0; x < 960; x += 5) {
            if (this._boxInkRatio({ x, y: target.y, w: 5, h: target.h }, true) <= 0.002) gap += 5;
            else if (gap >= 20) { colEnd = x - 12; break; }
            else gap = 0;
          }
          // 그래도 12보다 작아야만 들어가는 틈이나 다른 문제 옆의 먼 여백에는 쓰지 않고 아래 종이로 간다(깨알 글씨, 엉뚱한 문제 옆 풀이를 막는다)
          for (const [minFz, end] of forcedBox ? [[0, 988]] : colEnd < 988 ? [[13.5, colEnd], [13.5, 988], [12, 988]] : [[13.5, 988], [12, 988]]) {
          if (resolvedBox) break;
          for (const cand of candidatePockets) {
            const under = cand.y - (target.y + target.h);   // 문제 바로 아래에서 시작하는 긴 빈칸은 한가운데가 멀어도 가까운 자리다
            if (minFz > 0 && Math.abs((cand.y + cand.h * 0.5) - tcyMain) > 320 && !(under > -40 && under <= 200)) continue;
            const inset = minFz > 0 && under > -40 && cand.x + cand.w - target.x >= 260 ? Math.max(0, target.x - 12 - cand.x) : 0;
            if (end < 988 && end - cand.x - inset < 200) continue;
            const safeW = Math.min(Math.max(115, cand.w - inset), Math.max(115, end - cand.x - inset));
            const safeX = Math.min(cand.x + inset, Math.max(10, 988 - safeW));
            const testBox = { x: safeX, y: cand.y, w: safeW, h: cand.h };
            flowEl.style.left = `${(testBox.x / 10).toFixed(2)}%`;
            flowEl.style.top = `${(testBox.y / 10).toFixed(2)}%`;
            flowEl.style.width = `${(testBox.w / 10).toFixed(2)}%`;
            const fits = this._autoFitFlow(flowEl, testBox, stageH, false, null, minFz, Boolean(forcedBox && !forcedBox.fitH)) && this._flowInkRatio(flowEl) <= 0.002;
            if (fits) {
              const usedH = Math.max(40, Math.ceil(((flowEl.offsetHeight + 4) / stageH) * 1000));
              resolvedBox = { x: testBox.x, y: testBox.y, w: testBox.w, h: Math.min(testBox.h, usedH), maxCleanH: testBox.h };
              break;
            }
            // Track near-fit fallback (stays cleanly inside page bounds & doesn't overlap dark ink)
            const actualHNorm = Math.ceil((flowEl.offsetHeight / stageH) * 1000);
            const actualRect = { x: testBox.x, y: testBox.y, w: testBox.w, h: actualHNorm };
            const overflow = flowEl.offsetHeight - (testBox.h / 1000) * stageH;
            if (
              forcedBox && flowEl.offsetTop + flowEl.offsetHeight <= stageH - 2 &&
              this._boxInkRatio(actualRect, true) <= 0.025 &&
              this._flowInkRatio(flowEl) <= 0.002 &&
              (!bestTight || overflow < bestTight.overflow)
            ) {
              bestTight = { box: { ...testBox, h: actualHNorm, maxCleanH: Math.max(testBox.h, actualHNorm) }, overflow };
            }
          }
          }
          if (!resolvedBox && bestTight) {
            resolvedBox = bestTight.box;
            flowEl.style.left = `${(resolvedBox.x / 10).toFixed(2)}%`;
            flowEl.style.top = `${(resolvedBox.y / 10).toFixed(2)}%`;
            flowEl.style.width = `${(resolvedBox.w / 10).toFixed(2)}%`;
            this._autoFitFlow(flowEl, resolvedBox, stageH, false, null);
          }
          if (!resolvedBox) {
            flowEl.remove();
            flowEl.style.left = ""; flowEl.style.top = ""; flowEl.style.width = ""; flowEl.style.fontSize = ""; flowEl.style.lineHeight = "";
            bodyEl?.classList.remove("wb-2col", "wb-3col");
            useExt = true;
          }
        } else {
          useExt = true;
        }

        this._collectFlowSegments(bodyEl, graphObj, segments, plan);
        allDomNodes.push(flowEl);
      }

      this.aiSvg.appendChild(group);
      const timeline = this._finalizeTimeline(segments, plan);
      const entry = {
        res,
        marginBox: resolvedBox ? { x: resolvedBox.x, y: resolvedBox.y, w: resolvedBox.w, h: resolvedBox.h, fitH: forcedBox && !forcedBox.fitH ? undefined : resolvedBox.maxCleanH || resolvedBox.h } : null,
        maxCleanH: resolvedBox ? (resolvedBox.maxCleanH || resolvedBox.h) : null,
        isExt: useExt,
        coBoxes: old ? undefined : coPlaced,
        group,
        card: flowEl,
        calloutFlows,
        allDomNodes,
        timeline,
        figHost: figBeats?.host || null,
        figBox: figBeats?.box || null,
        rafId: 0,
      };
      this.overlays.push(entry);
      this._frontFig(entry);
      if (flowEl && res.study_mode === "tiki" && !res.tiki_done && !instant) this.activeTikiEntry = entry;

      const removeEntry = () => this._removeEntry(entry);

      if (flowEl) {
        flowEl.querySelector('[data-act="speak"]')?.addEventListener("click", () => {
          this._playOverlayWithSync(entry, entry.res?.spoken_narration || "");
        });
        flowEl.querySelector('[data-act="close"]')?.addEventListener("click", removeEntry);

        if (useExt && this.paperExt) {
          this.paperExt.classList.remove("hidden");
          this.paperExt.appendChild(flowEl);
        }
      }

      if (instant) this._applyProgress(entry, 1);
      else this._playOverlayWithSync(entry, res.spoken_narration || "");
    }

    _removeEntry(entry) {
      this._cancelEntryAnim(entry);
      entry.group.remove();
      entry.allDomNodes.forEach((n) => n.remove());
      this.overlays = this.overlays.filter((x) => x !== entry);
      if (entry.figHost) this._frontFig([...this.overlays].reverse().find((o) => o.figHost && o.figBox && entry.figBox && Math.hypot(o.figBox.x - entry.figBox.x, o.figBox.y - entry.figBox.y) < 60));
      if (this.activeTikiEntry === entry) { this.activeTikiEntry = null; this.opts.onTikiChips?.([]); }
      if (this.paperExt && !this.paperExt.querySelector(".wb-ink-flow")) this.paperExt.classList.add("hidden");
    }

    // turn번째 질문부터 그 뒤에 AI가 쓴 필기를 모든 페이지에서 지운다 (다시 설명·수정할 때)
    // ponytail: 티키타카는 한 카드에 여러 턴이 이어 붙어서, 카드의 마지막 턴이 turn 이후면 카드째 지운다
    dropTurnsFrom(turn) {
      const late = (e) => (e.res?.turn ?? -1) >= turn;
      this.overlays.filter(late).forEach((e) => this._removeEntry(e));
      for (const [k, items] of this.pageOverlaysMap) this.pageOverlaysMap.set(k, items.filter((it) => !late(it)));
      this.tikiHistory = [];
    }

    // ── 수업과 함께 저장·복원: 연 파일은 index.html이 따로 저장하고, 여기선 페이지·필기·AI 필기만 넘긴다
    state() {
      if (!this.hasSource()) return null;
      this._saveCurrentPageOverlays();
      const ink = {};
      for (const [k, pg] of this.inkEngine?.pages ?? []) if (pg.strokes.length) ink[k] = this.inkEngine._cloneStrokes(pg.strokes);
      return {
        type: this.sourceType,
        page: this.sourceType === "pdf" ? this.pdfPage : this.imageIdx,
        total: this.sourceType === "pdf" ? this.pdfTotal : this.sourceType === "image" ? this.imageUrls.length : 1,
        cover: this.coverThumb || undefined,
        ...(this.libMeta ? { lib: this.libMeta } : {}),
        mode: this.studyMode,
        ink,
        notes: Object.fromEntries(this.pageOverlaysMap),
      };
    }

    async restore(files, type, st = {}) {
      this.restoring = true;
      try { await this._restore(files, type, st); } finally { this.restoring = false; }
    }

    async _restore(files, type, st) {
      this.coverThumb = st.cover || "";
      if (type === "pdf" && st.lib?.id) {
        const headers = (await this.opts.getAuthHeaders?.()) || {};
        await this.loadPdfUrl(`/api/library/pdf?id=${encodeURIComponent(st.lib.id)}`, { ...st.lib, headers }, true, st.page > 1 ? st.page : 1);
      } else if (type === "pdf") await this.loadPdfFile(files?.[0], true, st.page > 1 ? st.page : 1);
      else if (type === "image") this.loadImageFiles(files, true);
      else if (type === "sample") this.loadSampleWorkbook(true);
      if (!this.hasSource()) return;
      this.setStudyMode(st.mode === "review" ? "review" : "explain");
      this._takeNotes(st);
      if (type === "image" && st.page > 0) {
        await this.goToPage(Math.min(st.page + 1, this.imageUrls.length));
      }
      await this._mediaReady();
      this._showNotes();
    }

    // 저장된 필기를 받아 둔다 · 받은 필기를 화면에 펼친다
    _takeNotes(st) {
      for (const [k, strokes] of Object.entries(st.ink || {})) this.inkEngine._ensurePage(k).strokes = strokes;
      this.pageOverlaysMap = new Map(Object.entries(st.notes || {}));
    }

    // 다른 곳에서 더한 필기를 합친 뒤: 펼쳐 둔 교재는 그대로 두고 필기만 갈아 끼운다
    adopt(st) {
      if (!this.hasSource()) return;
      this.inkEngine?.pages.clear();
      this._takeNotes(st || {});
      this._showNotes();
    }

    _showNotes() {
      this.inkEngine?.setPage(this._currentPageKey());
      const { firstVis, lastVis } = this._findVisibleRange();
      for (let p = firstVis; p <= lastVis; p++) {
        if (p !== this._activePageNum) this._paintSlotInkPreview(p);
      }
      this.clearAiOverlays(false);
      this._restorePageOverlays(this._currentPageKey());
      this._syncUi();
    }

    // 페이지 그림과 크기가 자리 잡을 때까지 기다린다 (AI 필기는 인쇄된 글씨 위치를 보고 놓이기 때문)
    async _mediaReady() {
      const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      await frame();
      if (this.sourceType === "image" && this.imageView && !this.imageView.complete) {
        await new Promise((r) => this.imageView.addEventListener("load", r, { once: true }));
        await frame();
      }
    }

    // 교재를 닫고 처음 고르기 화면으로 (새 수업·다른 수업으로 갈 때)
    reset() {
      this._figScan = null;
      this.stopAudio();
      this.clearAiOverlays(true);
      this.pageOverlaysMap.clear();
      this.inkEngine?.pages.clear();
      this.inkEngine?.setPage("none");
      if (this._scrollSyncTimer) { clearTimeout(this._scrollSyncTimer); this._scrollSyncTimer = null; }
      if (this._scrollDockTimer) { clearTimeout(this._scrollDockTimer); this._scrollDockTimer = null; }
      if (this._scrollRaf) { cancelAnimationFrame(this._scrollRaf); this._scrollRaf = 0; }
      this._visSyncSeq += 1;
      if (this.pdfRenderTask) { try { this.pdfRenderTask.cancel(); } catch (_) {} this.pdfRenderTask = null; }
      this._renderingPdfPage = 0;
      this._detachActiveLayer();
      if (this.pagesListEl) this.pagesListEl.replaceChildren();
      this._pageSlots = [];
      this._pageRatios.clear();
      this._imgNatW.clear();
      this._defaultPageRatio = 1.414;
      this.imageUrls.forEach((u) => URL.revokeObjectURL(u));
      this.imageUrls = [];
      this.pdfDoc = null;
      this.pdfTotal = 0;
      this.pdfPage = 1;
      this.imageIdx = 0;
      this.libMeta = null;
      this._pageTurnSeq += 1;
      this._turningPage = false;
      this._pdfMeta = null;
      this._clearPdfDetail();
      this._clearPdfCache();
      this.sourceType = "";
      this.zoom = 1.0;
      this.coverThumb = "";
      this.files = [];
      this._hideAllMediaNodes();
      this.viewportEl?.classList.add("hidden");
      this.launcherEl?.classList.remove("hidden");
      this.setStudyMode("explain");
      this._syncUi();
    }

    // ── 골라서 질문하기 ────────────────────────────────────────────
    // 화면에서 고른 사각형(화면 좌표)이 몇 쪽의 어디인지. 상자는 그 쪽 전체를 0~1000으로 본 [위, 왼쪽, 아래, 오른쪽]
    focusFromClientRect(r) {
      if (!this.hasSource() || !this._pageSlots?.length || !r) return null;
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      let best = null, bestD = Infinity;
      this._pageSlots.forEach((slot, i) => {
        const s = slot.getBoundingClientRect();
        if (!s.width || !s.height) return;
        const dx = cx < s.left ? s.left - cx : cx > s.right ? cx - s.right : 0;
        const dy = cy < s.top ? s.top - cy : cy > s.bottom ? cy - s.bottom : 0;
        if (dx + dy < bestD) { bestD = dx + dy; best = { page: i + 1, s }; }
      });
      if (!best) return null;
      const s = best.s, k = (v) => Math.max(0, Math.min(1000, Math.round(v)));
      const box = [k((r.top - s.top) / s.height * 1000), k((r.left - s.left) / s.width * 1000),
        k((r.bottom - s.top) / s.height * 1000), k((r.right - s.left) / s.width * 1000)];
      if (box[2] - box[0] < 3 || box[3] - box[1] < 3) return null;
      return { page: best.page, box };
    }

    _pageKeyFor(p) {
      if (this.sourceType === "pdf") return `pdf:${p}`;
      if (this.sourceType === "image") return `img:${p - 1}`;
      if (this.sourceType === "sample") return "sample:1";
      return "none";
    }

    // PDF 글자층의 줄들 (2단 편집·나란히 놓인 소문제까지 가로 간격으로 분리하고, 2단 구역은 왼쪽 단 → 오른쪽 단 읽기 순서로 정렬)
    // 반환: [{ y, h, x, r, text, items: [{ s, x, r, y, h }] }] (쪽 전체를 0~1로 본 값. 스캔본이면 빈 목록)
    async _pdfLines(page, [y0, x0, y1, x1] = [0, 0, 1000, 1000]) {
      if (this.sourceType !== "pdf" || !this.pdfDoc) return [];
      const pg = await this.pdfDoc.getPage(page), vp = pg.getViewport({ scale: 1 }), tc = await pg.getTextContent();
      const its = [], rawRows = [];
      for (const it of tc.items || []) {
        if (!it.str || !it.str.trim()) continue;
        const t = it.transform || [1, 0, 0, 1, 0, 0];
        const [vx, vy] = vp.convertToViewportPoint(t[4], t[5]);   // 글자 줄의 왼쪽 아래
        const hh = Math.max(4, Math.hypot(t[2], t[3]) || it.height || 10);
        const ww = Math.max(0, it.width || 0);
        const cx = (vx + ww / 2) / vp.width, cy = (vy - hh * 0.4) / vp.height;
        if (cx < x0 / 1000 || cx > x1 / 1000 || cy < y0 / 1000 || cy > y1 / 1000) continue;
        its.push({ s: it.str, x: vx / vp.width, r: (vx + ww) / vp.width, y: cy, h: hh / vp.height });
      }
      its.sort((a, b) => a.y - b.y || a.x - b.x);
      for (const it of its) {
        const ln = rawRows.at(-1);
        if (ln && Math.abs(it.y - ln.y) < Math.max(it.h, ln.h) * 0.58) {
          ln.items.push(it);
          ln.h = Math.max(ln.h, it.h);
        } else {
          rawRows.push({ y: it.y, h: it.h, items: [it] });
        }
      }
      const mkSeg = (y, h, segItems) => {
        let out = "", prev = null;
        for (const it of segItems) {
          if (prev && it.x - prev.r > h * 0.22 && !/\s$/.test(out) && !/^\s/.test(it.s)) out += " ";
          out += it.s; prev = it;
        }
        return {
          y, h,
          x: segItems[0].x,
          r: Math.max(...segItems.map((it) => it.r)),
          text: out.replace(/\s+/g, " ").trim(),
          items: segItems,
        };
      };
      // 같은 가로줄 안에서 단(column) 사이나 나란한 소문제("(1) ...   (2) ...") 사이의 넓은 빈칸을 분리한다
      const segRows = [];
      for (const ln of rawRows) {
        ln.items.sort((a, b) => a.x - b.x);
        const segs = [];
        let cur = [ln.items[0]];
        for (let i = 1; i < ln.items.length; i++) {
          const prev = ln.items[i - 1], it = ln.items[i];
          const gap = it.x - prev.r;
          const isNewSub = /^\s*(?:\(\d{1,2}\)|[①-⑳]|\d{1,2}[.)](?:\s|$))/.test(it.s);
          const prevIsBareNum = cur.length === 1 && /^\s*(?:\d{1,3}[.)]|\(\d{1,2}\)|[①-⑳]|[a-zA-Z가-하]\))\s*$/.test(cur[0].s);
          const splitThr = (prevIsBareNum && !isNewSub) ? 0.09 : (isNewSub ? Math.max(0.020, ln.h * 1.5) : Math.max(0.048, ln.h * 3.0));
          if (gap > splitThr) {
            segs.push(mkSeg(ln.y, ln.h, cur));
            cur = [it];
          } else {
            cur.push(it);
          }
        }
        if (cur.length) segs.push(mkSeg(ln.y, ln.h, cur));
        segRows.push({ y: ln.y, segs });
      }
      // 2단 편집 구역은 왼쪽 단을 위→아래로 먼저 읽고, 이어서 오른쪽 단을 위→아래로 읽도록 정렬한다
      const ordered = [];
      let band = [], prevBandY = -1;
      const flushBand = () => {
        if (!band.length) return;
        const gutters = [];
        let twoColRows = 0;
        for (const row of band) {
          const hasL = row.segs.some((s) => s.r < 0.54);
          const hasR = row.segs.some((s) => s.x > 0.45);
          if (hasL && hasR) {
            twoColRows++;
            for (let i = 0; i < row.segs.length - 1; i++) {
              const mid = (row.segs[i].r + row.segs[i + 1].x) / 2;
              if (mid >= 0.38 && mid <= 0.62) gutters.push(mid);
            }
          }
        }
        if (twoColRows >= 2) {
          gutters.sort((a, b) => a - b);
          const splitX = gutters.length ? gutters[gutters.length >> 1] : 0.50;
          const left = [], right = [];
          for (const row of band) {
            for (const s of row.segs) {
              if ((s.x + s.r) / 2 < splitX) left.push(s);
              else right.push(s);
            }
          }
          left.sort((a, b) => a.y - b.y || a.x - b.x);
          right.sort((a, b) => a.y - b.y || a.x - b.x);
          ordered.push(...left, ...right);
        } else {
          for (const row of band) ordered.push(...row.segs);
        }
        band = [];
        prevBandY = -1;
      };
      for (const row of segRows) {
        const spansMid = row.segs.some((s) => s.x < 0.42 && s.r > 0.58);
        const isSectionHead = row.segs.length === 1 && /^(?:연습문제|종합문제|단원\s*마무리|확인\s*문제)\b/.test(row.segs[0].text);
        if (spansMid || isSectionHead || (prevBandY >= 0 && row.y - prevBandY > 0.06)) {
          flushBand();
        }
        if (spansMid || isSectionHead) {
          ordered.push(...row.segs);
        } else {
          band.push(row);
          prevBandY = row.y;
        }
      }
      flushBand();
      return ordered;
    }

    // 학생 질문에서 "2번의 2번", "2-2번", "2번 (2)", "문제 2의 2", "예제 12.4", "(2)번" 같은 문제 번호 지목을 정확히 추출한다
    _parseProblemRef(q) {
      const s = (window.PageKit ? window.PageKit.mentions(q).rest : String(q || "")).trim();   // "3-4쪽"을 3번의 (4)로 읽지 않게 쪽 이야기는 뺀다
      if (!s) return null;
      const circled = (c) => {
        const idx = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳".indexOf(c);
        return idx >= 0 ? String(idx + 1) : c;
      };
      const normNum = (v) => (/^\d+$/.test(v) ? String(Number(v)) : String(v || "").toLowerCase());
      const kindM = /(예제|유제|연습문제|기본문제|확인문제|필수예제)/.exec(s);
      const kind = kindM ? kindM[1] : "";
      // 1) 큰 문제 + 소문제: "2번의 2번", "2번의 (2)", "2번 (2)", "2-2번", "2-(2)", "문제 2의 2", "2.(2)", "예제 12.4의 (2)", "2번 소문제 2", "2번 2번", "2번에 ②"
      let m;
      if ((m = /(?:(?:문제|예제|유제|기본문제|필수예제|확인문제)\s*(\d{1,3}(?:\.\d+)?)\s*번?\s*(?:의|에|중|에서)?|(?<![\d.])(\d{1,3})\s*(?:번\s*(?:의|에|중|에서)?|(?:의|에|중|에서|\.|-\s*)))\s*(?:소문제\s*)?\(\s*(\d{1,2}|[a-zA-Z가-하])\s*\)\s*번?/.exec(s))) {
        return { kind, main: normNum(m[1] || m[2]), sub: normNum(circled(m[3])) };
      }
      if ((m = /(?:(?:문제|예제|유제|기본문제|필수예제|확인문제)\s*(\d{1,3}(?:\.\d+)?)\s*번?|(?<![\d.])(\d{1,3})\s*번)\s*(?:의|에|중|에서)\s*(?:소문제\s*)?(\d{1,2}|[①-⑳]|[a-zA-Z](?=\s*[)번]))\s*번?(?!\s*(?:승|제곱|째|단계|배|개|차|쪽|페이지|줄|분|초|시|원|점|가지|이상|이하|미만|초과|번\s*(?:더|다시)))/.exec(s))) {
        return { kind, main: normNum(m[1] || m[2]), sub: normNum(circled(m[3])) };
      }
      if ((m = /(?<![\d.])(\d{1,3})\s*(?:의|에)\s*(?:소문제\s*)?(\d{1,2}|[①-⑳])\s*번(?!\s*(?:째|더|다시))/.exec(s))) {
        return { kind, main: normNum(m[1]), sub: normNum(circled(m[2])) };
      }
      if ((m = /(?:문제\s*|예제\s*|유제\s*)?(\d{1,3})\s*번\s+(?:소문제\s*(\d{1,2}|[a-zA-Z])|(\d{1,2})\s*번(?!\s*(?:째|더|다시))|([①-⑳])|([a-zA-Z])\s*[)번])/.exec(s))) {
        return { kind, main: normNum(m[1]), sub: normNum(circled(m[2] || m[3] || m[4] || m[5])) };
      }
      if ((m = /(?<![A-Za-z0-9=+\-*/.])(?:문제\s*|예제\s*|유제\s*)?(\d{1,3})\s*-\s*\(?(\d{1,2}|[a-zA-Z])\)?\s*번?(?=\s|$|[.,?!~풀설알해봐줘을를은는이가의])(?!\s*(?:[=+\-*/\d]|단원|장|절|학기|학년|차|개|원|cm|m|kg|분|초|배))/.exec(s))) {
        return { kind, main: normNum(m[1]), sub: normNum(circled(m[2])) };
      }
      // 2) 소문제만 지목: "(2)번 풀어줘", "소문제 2번"
      const subOnly = /(?:소문제\s*\(?(\d{1,2}|[a-zA-Z])\)?\s*번?|\(\s*(\d{1,2})\s*\)\s*번?(?=\s|$|[.,?!~풀설알해봐줘을를은는이가]))/.exec(s);
      if (subOnly) return { kind, main: null, sub: normNum(subOnly[1] || subOnly[2]) };
      // 3) 큰 문제만 지목: "예제 12.4", "2번 풀어줘", "문제 2" (반복 횟수 "2번 더" · "2번째 줄" 제외)
      const kindNum = /(예제|유제|연습문제|기본문제|확인문제|필수예제)\s*(\d{1,3}(?:\.\d+)?)\s*번?/.exec(s);
      if (kindNum) return { kind: kindNum[1], main: kindNum[2], sub: null };
      const mainOnly = /(?:문제\s*(\d{1,3})\s*번?|(?<![\d.])(\d{1,3})\s*번(?!\s*(?:째|더|다시|정도|씩|만|이나|이상|이하)))/.exec(s);
      if (mainOnly) return { kind, main: normNum(mainOnly[1] || mainOnly[2]), sub: null };
      return null;
    }

    // 현재 PDF 쪽의 전체 원문과 정확한 좌표 [위, 왼쪽, 아래, 오른쪽] (0~1000) 지도 생성
    async _pdfPageMap(page) {
      const segs = await this._pdfLines(page).catch(() => []);
      if (!segs.length) return "";
      const out = [];
      let chars = 0;
      for (const s of segs) {
        if (!s.text) continue;
        const b = [
          Math.max(0, Math.round((s.y - s.h * 0.6) * 1000)),
          Math.max(0, Math.round(s.x * 1000)),
          Math.min(1000, Math.round((s.y + s.h * 0.6) * 1000)),
          Math.min(1000, Math.round(s.r * 1000)),
        ];
        const line = `[${b.join(",")}] ${s.text}`;
        if (chars + line.length > 3600 || out.length >= 85) break;
        out.push(line);
        chars += line.length + 1;
      }
      return out.join("\n");
    }

    // 질문에서 지목한 문제(예: "2번의 2번")를 PDF 글자층에서 자동으로 찾아 본문·소문제·정확한 좌표 상자를 돌려준다
    async _locateProblemInPdf(page, q) {
      const ref = this._parseProblemRef(q);
      if (!ref) return null;
      const segs = await this._pdfLines(page).catch(() => []);
      if (!segs.length) return null;
      const boxOf = (list) => {
        const y0 = Math.max(0, Math.round(Math.min(...list.map((s) => s.y - s.h * 0.65)) * 1000));
        const x0 = Math.max(0, Math.round(Math.min(...list.map((s) => s.x)) * 1000));
        const y1 = Math.min(1000, Math.round(Math.max(...list.map((s) => s.y + s.h * 0.65)) * 1000));
        const x1 = Math.min(1000, Math.round(Math.max(...list.map((s) => s.r)) * 1000));
        return [y0, x0, y1, x1];
      };
      const unionBox = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
      const padBox = (b) => [Math.max(0, b[0] - 10), Math.max(0, b[1] - 12), Math.min(1000, b[2] + 12), Math.min(1000, b[3] + 12)];
      const circled = (c) => {
        const idx = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳".indexOf(c);
        return idx >= 0 ? String(idx + 1) : c;
      };
      const normNum = (v) => (/^\d+$/.test(v) ? String(Number(v)) : String(v || "").toLowerCase());

      // 읽기 순서의 줄들을 큰 문제(1., 2., 예제 12.4 등) → 소문제((1), (2), ① 등) 계층으로 묶는다
      const majors = [];
      let curMajor = null, curSub = null;
      for (const s of segs) {
        const t = s.text;
        if (!t) continue;
        // 머리말·꼬리말(쪽 번호 "300 | 12장 ...", 그림 캡션 등)은 문제 경계로 치지 않는다
        if (s.y > 0.93 || s.y < 0.04 || /^\d{1,4}\s*[|｜]/.test(t) || /^그림\s*\d/.test(t)) continue;
        if (/^(?:연습문제|종합문제|단원\s*마무리|확인\s*문제)\s*\d/.test(t)) { curMajor = null; curSub = null; continue; }
        const km = /^(예제|유제|기본문제|필수예제|확인문제|문제)\s*(\d{1,3}(?:\.\d+)?)\b/.exec(t);
        const mm = !km && /^(\d{1,3})\s*[.)](?!\d)(?:\s*(?![=+\-*×÷,;])\S|\s*$)/.exec(t);
        if (km || mm) {
          curMajor = {
            kind: km ? km[1] : "",
            num: km ? (km[2].includes(".") ? km[2] : normNum(km[2])) : normNum(mm[1]),
            stem: [s],
            subs: [],
            all: [s],
          };
          majors.push(curMajor);
          curSub = null;
          continue;
        }
        const sm = /^(?:\(\s*(\d{1,2}|[a-zA-Z가-하])\s*\)|([①-⑳])|([a-zA-Z가-하])\s*\))\s*\S/.exec(t);
        if (sm && curMajor) {
          curSub = { num: normNum(circled(sm[1] || sm[2] || sm[3])), segs: [s] };
          curMajor.subs.push(curSub);
          curMajor.all.push(s);
          continue;
        }
        if (curSub) {
          // 다음 큰 문제가 아닌 이어지는 줄
          curSub.segs.push(s);
          curMajor.all.push(s);
        } else if (curMajor) {
          curMajor.stem.push(s);
          curMajor.all.push(s);
        }
      }
      if (!majors.length) return null;

      if (ref.main != null) {
        const cands = majors.filter((m) => m.num === ref.main && (!ref.kind || !m.kind || m.kind === ref.kind));
        const major = cands.at(-1);   // 같은 번호가 위쪽 본문과 아래쪽 연습문제에 둘 다 있으면 보통 화면 아래쪽(연습문제)
        if (!major) return null;
        const stemBox = boxOf(major.stem);
        const stemText = major.stem.map((s) => s.text).join(" ");
        if (ref.sub != null) {
          const sub = major.subs.find((sb) => sb.num === ref.sub);
          if (!sub) {
            if (major.subs.length === 0) {
              return {
                refLabel: `${major.kind ? major.kind + " " : ""}${major.num}번의 (${ref.sub})`,
                stemText, stemBox, subText: "", subBox: null,
                box: padBox(boxOf(major.all)),
                allText: major.all.map((s) => s.text).join("\n"),
              };
            }
            return null;
          }
          const subBox = boxOf(sub.segs);
          const subText = sub.segs.map((s) => s.text).join(" ");
          return {
            refLabel: `${major.kind ? major.kind + " " : ""}${major.num}번의 (${sub.num})`,
            stemText, stemBox, subText, subBox,
            box: padBox(unionBox(stemBox, subBox)),
            allText: `${stemText}\n${subText}`,
          };
        }
        return {
          refLabel: `${major.kind ? major.kind + " " : ""}${major.num}번`,
          stemText, stemBox, subText: "", subBox: null,
          box: padBox(boxOf(major.all)),
          allText: major.all.map((s) => s.text).join("\n"),
        };
      }
      if (ref.sub != null) {
        const hits = [];
        for (const m of majors) for (const sb of m.subs) if (sb.num === ref.sub) hits.push({ m, sb });
        if (hits.length === 1) {
          const { m, sb } = hits[0];
          const stemBox = boxOf(m.stem), subBox = boxOf(sb.segs);
          const stemText = m.stem.map((s) => s.text).join(" "), subText = sb.segs.map((s) => s.text).join(" ");
          return {
            refLabel: `${m.num}번의 (${sb.num})`,
            stemText, stemBox, subText, subBox,
            box: padBox(unionBox(stemBox, subBox)),
            allText: `${stemText}\n${subText}`,
          };
        }
      }
      return null;
    }

    // 글자층이 없는 사진·스캔본: 표시할 글자를 비슷한 글꼴로 그려 보고, 그 줄에서 먹이 놓인 모양(세로줄마다의 진하기)이 가장 닮은 자리를 찾는다
    // ponytail: 글자를 읽는 것이 아니라 모양만 견준다. 손글씨체 책이나 기운 사진이면 닮은 곳이 없어 AI 상자를 그대로 쓴다
    _aimByShape(m) {
      const src = this.sourceType === "image" ? this.imageView : this.pdfCanvas, W = src?.naturalWidth || src?.width, H = src?.naturalHeight || src?.height;
      const line = W && this._snapTextBox({ ...m.box, x: Math.max(0, m.box.x - 40), w: m.box.w + 80 }, false);   // 양옆까지 본다: "x²"만 보면 먹이 적어 줄로 치지 않는다
      if (!line?.snapped) return null;
      const reach = 70, tall = 40, x0 = Math.max(0, m.box.x - reach), x1 = Math.min(1000, m.box.x + m.box.w + reach);
      const sc = tall / ((line.h / 1000) * H), off = document.createElement("canvas"), g = off.getContext("2d", { willReadFrequently: true });
      const ink = (w, draw) => {   // 세로줄마다의 진하기 (조금 번지게 해서 글꼴 차이를 덜 탄다)
        off.width = w; off.height = tall; g.fillStyle = "#fff"; g.fillRect(0, 0, w, tall); g.fillStyle = "#000"; draw();
        const d = g.getImageData(0, 0, w, tall).data, c = new Float32Array(w); let top = 0;
        for (let i = 0; i < d.length; i += 4) top = Math.max(top, d[i] + d[i + 1] + d[i + 2]);
        for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < top * 0.72) c[(i / 4) % w]++;
        return c.map((_, x) => { let s = 0, k = 0; for (let j = -2; j <= 2; j++) if (c[x + j] !== undefined) { s += c[x + j] * (3 - Math.abs(j)); k += 3 - Math.abs(j); } return s / k; });
      };
      const wide = Math.round(((x1 - x0) / 1000) * W * sc), page = ink(wide, () => g.drawImage(src, (x0 / 1000) * W, (line.y / 1000) * H, ((x1 - x0) / 1000) * W, (line.h / 1000) * H, 0, 0, wide, tall));
      const guess = ((m.box.x + m.box.w / 2 - x0) / 1000) * W * sc; let best = null;
      for (const font of /[A-Za-z]/.test(m.text) ? ["serif", "italic"] : ["serif"]) for (let f = 0.8; f <= 1.21; f += 0.05) {
        const face = `${font === "italic" ? "italic " : ""}${tall * 1.02}px serif`, set = () => { g.font = face; g.textBaseline = "alphabetic"; g.setTransform(f, 0, 0, 1, 0, 0); g.fillText(m.text, 0, tall * 0.86); g.setTransform(1, 0, 0, 1, 0, 0); };
        g.font = face; const n = Math.round(g.measureText(m.text).width * f); if (n < 8 || n > wide) continue;
        const word = ink(n, set), wm = word.reduce((a, b) => a + b, 0) / n, wv = Math.sqrt(word.reduce((a, b) => a + (b - wm) ** 2, 0)) || 1;
        for (let s = 0; s + n <= wide; s++) {
          let pm = 0; for (let i = 0; i < n; i++) pm += page[s + i]; pm /= n;
          let pv = 0, both = 0; for (let i = 0; i < n; i++) { const d = page[s + i] - pm; pv += d * d; both += d * (word[i] - wm); }
          const like = both / (wv * (Math.sqrt(pv) || 1)), score = like - 0.0022 * Math.abs(s + n / 2 - guess);
          if (!best || score > best.score) best = { score, like, s, n };
        }
      }
      if (!best || best.like < 0.5) return null;
      return { x: x0 + (best.s / sc / W) * 1000, y: line.y, w: (best.n / sc / W) * 1000, h: line.h };
    }

    // AI가 준 상자는 한두 글자씩 빗나간다. 표시할 글자(text)를 같이 받아, PDF 글자층에서 그 글자가 인쇄된 자리를 찾아 상자를 옮긴다
    async _aimMarks(marks, page, anchorBox = null, strictAnchor = false) {
      const want = (marks || []).filter((m) => m?.box && m.text);
      if (!want.length) return;
      const lines = await this._pdfLines(page).catch(() => []), pen = document.createElement("canvas").getContext("2d");
      pen.font = "100px serif";
      const plain = (s) => s.normalize("NFKC").replace(/[−–—]/g, "-").replace(/[\s$\\{}^_]/g, "");
      const rows = lines.map((ln) => {
        const at = []; let str = "";
        for (const it of ln.items) {   // 글자마다의 자리: 토막 너비를 글자 너비 비율로 나눈다
          const cs = [...it.s], w = cs.map((c) => pen.measureText(c).width), all = w.reduce((a, b) => a + b, 0) || 1; let x = it.x;
          cs.forEach((c, i) => { const r = x + ((it.r - it.x) * w[i]) / all; for (const k of plain(c)) { str += k; at.push([x, r]); } x = r; });
        }
        return { ...ln, str, at };
      });
      const outOfAnchor = (cx, cy) => {
        if (!anchorBox) return false;
        const pad = strictAnchor ? 6 : 24;
        return cx < anchorBox.x - pad || cx > anchorBox.x + anchorBox.w + pad || cy < anchorBox.y - pad || cy > anchorBox.y + anchorBox.h + pad;
      };
      const find = (key, b) => {
        let best = null, cost = anchorBox ? 160 : 95;   // 질문한 문제 블록 안에서는 살짝 빗나간 AI 상자도 정확히 끌어당긴다
        for (const ln of rows) for (let i = ln.str.indexOf(key); i >= 0; i = ln.str.indexOf(key, i + 1)) {
          const x = ln.at[i][0] * 1000, r = ln.at[i + key.length - 1][1] * 1000, cx = (x + r) / 2, cy = ln.y * 1000;
          const out = outOfAnchor(cx, cy);
          const dist = Math.abs(cx - b.x - b.w / 2) + 2 * Math.abs(cy - b.y - b.h / 2);
          if (out && (strictAnchor || dist >= 45)) continue;   // 다른 문제 줄(예: 바로 위 (8)번)로 표시가 튀는 현상 차단
          const c = dist + (out ? 85 : 0);
          if (c < cost) { cost = c; best = { x, y: (ln.y - ln.h / 2) * 1000, w: r - x, h: ln.h * 1000 }; }
        }
        return best;
      };
      for (const m of want) {
        const key = plain(m.text), n = key.length; let hit = null;
        const minLen = n >= 4 ? Math.max(3, Math.ceil(n * 0.65)) : n;
        for (let len = n; !hit && len && len >= minLen; len--) for (let i = 0; !hit && i + len <= n; i++) hit = find(key.slice(i, i + len), m.box);   // 두 줄에 걸쳤거나 몇 글자 다르게 옮겼으면 가장 긴 토막으로
        hit ??= page === this._activePageNum ? this._aimByShape(m) : null;
        if (hit) m.box = { ...hit, aimed: true };
      }
    }

    // PDF에 글자층이 있으면 상자 안 글자를 읽는다 (스캔본이면 빈 글 → 확대 그림을 모델이 읽음)
    async _pdfTextIn(page, box) {
      try {
        const text = (await this._pdfLines(page, box)).map((ln) => {
          let out = "", prev = null;
          for (const it of ln.items) {
            if (prev && it.x - prev.r > ln.h * 0.22 && !/\s$/.test(out) && !/^\s/.test(it.s)) out += " ";
            out += it.s; prev = it;
          }
          return out.replace(/\s+/g, " ").trim();
        }).filter(Boolean).join("\n");
        return text.slice(0, 3000);
      } catch (_) {
        return "";
      }
    }

    // 상자 안에 있는 AI 여백 필기 글 (수식은 KaTeX 원문으로)
    _aiTextIn(clientRect) {
      if (!clientRect) return "";
      const out = [];
      const roots = [this.marginLayer, this.paperExt].filter(Boolean);
      for (const root of roots) {
        // 필기 한 줄(.wb-step 등) 단위로 본다: 긴 풀이 덩어리 중 고른 줄만 가져오려고
        const els = root.querySelectorAll(".wb-step, .wb-block, .wb-final-ans, .wb-tiki-prompt, .wb-inline-note, .wb-graph-label, .wb-sg-caption");
        for (const el of els) {
          if (el.parentElement?.closest(".wb-step, .wb-block, .wb-final-ans, .wb-tiki-prompt")) continue;
          const b = el.getBoundingClientRect();
          if (!b.width || !b.height) continue;
          const ix = Math.min(b.right, clientRect.right) - Math.max(b.left, clientRect.left);
          const iy = Math.min(b.bottom, clientRect.bottom) - Math.max(b.top, clientRect.top);
          if (ix <= 0 || iy <= 0 || (ix * iy) / (b.width * b.height) < 0.12) continue;
          const t = (window.TutorMathText ? window.TutorMathText(el) : el.textContent || "").trim();
          if (t && !out.includes(t)) out.push(t);
        }
      }
      return out.join("\n").slice(0, 1500);
    }

    // 고른 부분을 크게 잘라 낸 그림: 원본(PDF는 pdf.js로 다시 그려 선명하게) + 내 필기 + AI 밑줄·화살표
    // long: 긴 변 몇 칸, clean: 인쇄된 것만 (학생 펜·AI 필기 빼고)
    async _cropPng(page, box, { long = 1200, clean = false } = {}) {
      const slot = this._pageSlots[page - 1];
      if (!slot) return "";
      const sw = slot.offsetWidth || 1, sh = slot.offsetHeight || 1;
      const by0 = (box[0] / 1000) * sh, bx0 = (box[1] / 1000) * sw, by1 = (box[2] / 1000) * sh, bx1 = (box[3] / 1000) * sw;
      const padX = Math.max(10, (bx1 - bx0) * 0.06), padY = Math.max(10, (by1 - by0) * 0.06);
      const cx = Math.max(0, bx0 - padX), cy = Math.max(0, by0 - padY);
      const cw = Math.min(sw, bx1 + padX) - cx, ch = Math.min(sh, by1 + padY) - cy;
      if (cw < 4 || ch < 4) return "";
      const sc = Math.max(1, Math.min(4, long / Math.max(cw, ch)));
      const W = Math.round(cw * sc), H = Math.round(ch * sc);
      const off = document.createElement("canvas");
      off.width = W; off.height = H;
      const ctx = off.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, W, H);
      try {
        if (this.sourceType === "pdf" && this.pdfDoc) {
          const pg = await this.pdfDoc.getPage(page);
          const vp1 = pg.getViewport({ scale: 1 });
          const vp = pg.getViewport({ scale: (sw / vp1.width) * sc });
          await pg.render({ canvasContext: ctx, viewport: vp, transform: [1, 0, 0, 1, -cx * sc, -cy * sc], intent: "display" }).promise;
        } else {
          const src = slot.querySelector("img.wb-media-node") || slot.querySelector(".wb-slot-canvas");
          const nw = src?.naturalWidth || src?.width || 0, nh = src?.naturalHeight || src?.height || 0;
          if (src && nw && nh) ctx.drawImage(src, (cx / sw) * nw, (cy / sh) * nh, (cw / sw) * nw, (ch / sh) * nh, 0, 0, W, H);
        }
      } catch (_) {}
      if (this.inkEngine && !clean) {
        ctx.save();
        ctx.translate(-cx * sc, -cy * sc);
        try { this.inkEngine.renderPageOnto(this._pageKeyFor(page), ctx, sw * sc, sh * sc); } catch (_) {}
        ctx.restore();
      }
      if (!clean && this.aiSvg && page === this._activePageNum && this.aiSvg.childElementCount) {
        try {
          const clone = this.aiSvg.cloneNode(true);
          clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
          clone.setAttribute("width", String(sw));
          clone.setAttribute("height", String(sh));
          clone.querySelectorAll("[stroke-dasharray='1'],[stroke-dashoffset]").forEach((n) => {
            n.removeAttribute("stroke-dasharray"); n.removeAttribute("stroke-dashoffset"); n.removeAttribute("pathLength");
          });
          const url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(clone));
          const img = new Image();
          img.src = url;
          await img.decode();
          ctx.globalCompositeOperation = "multiply";
          ctx.drawImage(img, cx, cy, cw, ch, 0, 0, W, H);
          ctx.globalCompositeOperation = "source-over";
        } catch (_) {}
      }
      return off.toDataURL("image/jpeg", 0.9);
    }

    // 고른 부분의 글·그림을 모은다. 그 쪽으로 활성 레이어를 옮겨 AI 필기까지 보이게 한 뒤 읽는다
    async focusContext(focus, clientRect) {
      if (!focus) return null;
      if (focus.page !== this._activePageNum) this._dockActiveLayer(focus.page);
      const [pdf_text, crop] = await Promise.all([this._pdfTextIn(focus.page, focus.box), this._cropPng(focus.page, focus.box)]);
      return { page: focus.page, box: focus.box, pdf_text, ai_text: this._aiTextIn(clientRect), crop, scanned: this.sourceType === "pdf" && !pdf_text };
    }

    // 다시 설명·수정 때: 저장해 둔 쪽·상자만으로 같은 부분을 다시 잘라 낸다
    async focusContextFromBox(focus) {
      if (!focus) return null;
      if (focus.page !== this._activePageNum) this._dockActiveLayer(focus.page);
      const slot = this._pageSlots[focus.page - 1];
      let rect = null;
      if (slot) {
        const s = slot.getBoundingClientRect(), b = focus.box;
        rect = { top: s.top + (b[0] / 1000) * s.height, left: s.left + (b[1] / 1000) * s.width, bottom: s.top + (b[2] / 1000) * s.height, right: s.left + (b[3] / 1000) * s.width };
      }
      return this.focusContext(focus, rect);
    }

    async ask(questionText, extra = {}) {
      if (!this.hasSource()) throw new Error("먼저 PDF 문제집이나 문제 사진을 열어 주세요.");
      const focus = extra.focus || null;
      if (!focus && questionText) await window.BookBoard?.goNamed(questionText).catch((e) => console.warn("말한 쪽 찾기 실패", e));   // "4쪽 봐 줘"라고 하면 그 쪽으로 (책에 인쇄된 번호)
      // 고른 부분이 있으면 그 쪽을, 아니면 지금 화면 가운데 쪽을 캡처한다 (빠르게 스크롤한 직후에도)
      const { firstVis, lastVis, centerPage } = this._findVisibleRange();
      if (focus?.page) {
        if (this._activePageNum !== focus.page) this._dockActiveLayer(focus.page);
      } else if (this._activePageNum < firstVis || this._activePageNum > lastVis) {
        this._dockActiveLayer(centerPage);
      }
      if (this.sourceType === "pdf" && (!this.pdfCanvas || !this.pdfCanvas.width)) {
        await this._syncVisiblePages();
      }
      const mode = this.studyMode || "explain";
      const q = (questionText || "").trim() ||
        (mode === "review"
          ? "내가 펜으로 푼 풀이를 보고 잘한 점과 고쳐야 할 부분을 짚어주세요."
          : mode === "tiki"
            ? "이 문제 어떻게 시작하면 좋을지 첫 단계부터 같이 풀어보자!"
            : "이 부분 풀이 과정을 알기 쉽게 설명해 주세요.");
      const activePage = focus?.page || this._activePageNum;
      const imgData = await this._captureHighResDataUrl(activePage), printed = (await window.BookBoard?.printed(activePage)) || 0;
      if (!imgData) throw new Error("현재 화면 캡처에 실패했습니다.");
      // PDF 교재는 2단 분리·읽기 순서로 정리한 전체 글자+좌표 지도를 함께 보내고, 질문에 문제 번호("2번의 2번" 등)가 있으면 그 문제만 확대 잘라 보내 오독을 막는다
      let pagePdfMap = "", autoFocus = null, autoCrop = "";
      if (this.sourceType === "pdf" && this.pdfDoc) {
        pagePdfMap = await this._pdfPageMap(activePage).catch(() => "");
        if (!focus) {
          autoFocus = await this._locateProblemInPdf(activePage, q).catch(() => null);
          if (autoFocus?.box) autoCrop = await this._cropPng(activePage, autoFocus.box, { long: 1200 }).catch(() => "");
        }
      }
      let fig = null;
      try { fig = this._scanFigures(focus || autoFocus); } catch (e) { console.warn("교재 그림의 점 찾기 실패", e); }

      const payload = {
        question: q,
        image_b64: imgData,
        image_mime: "image/jpeg",
        has_student_ink: this.hasStudentInk(),
        page_label: (this.pageLabel || "교재 화면") + (printed && printed !== activePage ? ` (책에 인쇄된 번호로는 ${printed}쪽)` : ""),
        study_mode: mode,
        tiki_history: mode === "tiki" ? this.tikiHistory.slice(-6) : [],
        // 이 쪽에서 앞서 나눈 질문과 풀이 (이어서 "2번째 줄이 왜요?"처럼 물을 수 있게)
        recent: mode === "tiki" ? [] : this.overlays
          .filter((ov) => ov.res?.question && ov.res.study_mode !== "tiki")
          .slice(-3)
          .map((ov) => ({
            q: ov.res.question,
            a: (ov.res.solution || (ov.res.steps || []).map((s) => `${s.math_latex || ""} ${s.text || ""}`.trim()).join("\n")).slice(0, 1500),
          })),
        profile: extra.profile || "",
        memory: extra.memory || null,
        model: extra.model || "",
        thinking: extra.thinking || "",
        // 학생이 골라서 물은 부분: 그 쪽의 상자(0~1000), PDF 글자층, 그 자리 AI 필기 글, 채팅에서 고른 글, 확대 그림
        focus: focus ? {
          box: Array.isArray(focus.box) ? focus.box : null,
          pdf_text: focus.pdf_text || "",
          ai_text: focus.ai_text || "",
          quote: focus.quote || "",
          scanned: !!focus.scanned,
        } : null,
        page_pdf_map: pagePdfMap,
        auto_focus: autoFocus,
        focus_crop_b64: focus?.crop || autoCrop || "",
        fig_b64: fig?.image || "", fig_desc: fig?.desc || "",   // 인쇄된 그림의 점 번호표 (그림이 있는 쪽만)
        style: extra.style || "",                   // 풀이 스타일 (정석 / 정석+실전 / 실전)
        scope: extra.scope || "", grade: extra.grade || "", exam: extra.exam || "", voiceStyle: extra.voiceStyle || "",   // 배우는 범위·학년·목표 시험·강사 말투
      };
      const res = await (extra.fetch || fetch)("/api/workbook/ask", {   // extra.fetch: 기다림 안내가 달린 요청 (index.html askWorkbook)
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
        signal: extra.signal,                       // 학생이 멈추면 요청도 끊는다
      });
      if (!res.ok) {
        const t = await res.text();
        // 서버가 다시 켜지는 동안엔 Render가 502/503 HTML 쪽을 돌려준다: 학생에게 HTML을 그대로 보여 주지 않는다
        if (res.status >= 500 && /<html|<!doctype/i.test(t)) throw new Error("서버가 잠깐 다시 켜지는 중이에요. 10초쯤 뒤에 '다시 시도'를 눌러 주세요.");
        throw new Error(t.slice(0, 300));
      }
      const data = await res.json();
      const from = (data.callouts || []).map((co) => ({ co, box: co.from_box, text: co.from_text }));
      const anchor = autoFocus?.box
        ? { x: autoFocus.box[1], y: autoFocus.box[0], w: autoFocus.box[3] - autoFocus.box[1], h: autoFocus.box[2] - autoFocus.box[0] }
        : (data.target_box && typeof data.target_box.x === "number" ? data.target_box : null);
      await this._aimMarks([...(data.problem_marks || []), ...from], activePage, anchor, Boolean(autoFocus?.box));
      for (const f of from) f.co.from_box = f.box;
      if (extra.turn != null) data.turn = extra.turn; // 몇 번째 질문의 필기인지 (다시 설명·수정 때 이 뒤 필기를 지운다)
      if (fig) data.fig = { dots: fig.dots, boxes: fig.boxes };   // 점 이름(fig_points)을 비운 답도 번호로 그을 수 있고, 풀이가 인쇄된 그림 안에 끼지 않는다
      data.question = q;                              // 다음 질문 때 "앞서 나눈 질문"으로 같이 보낸다

      if (mode === "tiki") {
        this.tikiHistory.push({ role: "student", text: q });
        const stepTxt = (data.steps || []).map((s) => `${s.label ? s.label + " " : ""}${s.text}`).join(" / ");
        const drew = (data.beats || []).flatMap((b) => b.do || []);
        this.tikiHistory.push({ role: "ai", text: `${stepTxt} ${data.next_prompt || ""}${drew.length ? ` (그림에 그린 것: ${JSON.stringify(drew).slice(0, 400)})` : ""}`.trim() });
        if (data.tiki_done) this.tikiHistory = [];
      }

      this.renderOverlayAnswer(data, false);
      return { question: q, data };
    }
  }

  async function renderBookCover(files, type) {
    const arr = Array.isArray(files) ? files : [];
    if (!arr.length) return null;
    if (type === "pdf") {
      for (let t = 0; t < 35 && !window.pdfjsLib; t++) {
        await new Promise((r) => setTimeout(r, 150));
      }
      if (!window.pdfjsLib) return null;
      initPdfWorker();
      const buf = await arr[0].arrayBuffer();
      let doc = null;
      try {
        try {
          doc = await window.pdfjsLib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false }).promise;
        } catch (_) {
          doc = await window.pdfjsLib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, disableWorker: true }).promise;
        }
        const total = doc.numPages || 1;
        const page = await doc.getPage(1);
        const baseVp = page.getViewport({ scale: 1.0 });
        const tw = 300;
        const scale = tw / Math.max(1, baseVp.width);
        const vp = page.getViewport({ scale });
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(vp.width));
        c.height = Math.max(1, Math.round(vp.height));
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, c.width, c.height);
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
        return { cover: c.toDataURL("image/jpeg", 0.72), total };
      } finally {
        try { await doc?.destroy(); } catch (_) {}
      }
    }
    if (type === "image") {
      const url = URL.createObjectURL(arr[0]);
      try {
        const img = await new Promise((ok, no) => {
          const im = new Image();
          im.onload = () => ok(im);
          im.onerror = no;
          im.src = url;
        });
        const sw = img.naturalWidth || 1, sh = img.naturalHeight || 1;
        const tw = 300;
        const th = Math.max(160, Math.min(480, Math.round((tw / sw) * sh)));
        const c = document.createElement("canvas");
        c.width = tw; c.height = th;
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, tw, th);
        ctx.drawImage(img, 0, 0, sw, sh, 0, 0, tw, th);
        return { cover: c.toDataURL("image/jpeg", 0.72), total: arr.length };
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    return null;
  }

  window.TutorWorkbook = { WorkbookController, renderBookCover };
})();
