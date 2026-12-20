/* ==========================================================================
   Defterim — Basınç Duyarlı Tablet Kalemi / Apple Pencil / S Pen Tuvali
   HiDPI keskin çizim, kuadratik Bézier yumuşatma ve avuç içi engelleme.
   ========================================================================== */

(function (global) {
  const WIDTH_PRESETS = {
    thin: 2,
    medium: 3.6,
    thick: 6.4
  };

  function round1(n) {
    return Math.round(n * 10) / 10;
  }

  class DefterimInkPad {
    constructor(canvasEl, options) {
      this.canvas = canvasEl;
      this.ctx = canvasEl ? canvasEl.getContext('2d') : null;
      this.opts = options || {};
      this.onChange = typeof this.opts.onChange === 'function' ? this.opts.onChange : null;
      this.onStrokeStart = typeof this.opts.onStrokeStart === 'function' ? this.opts.onStrokeStart : null;

      this.strokes = [];
      this.inkHeight = 320;
      this.tool = 'pen'; // 'pen' | 'highlighter' | 'eraser'
      this.color = '#2C302E';
      this.sizeKey = 'medium';
      this.palmRejection = false; // Açıkken yalnızca kalem (pen) ve fare (mouse) kabul edilir

      this.isDrawing = false;
      this.activePointerId = null;
      this.currentStroke = null;
      this.logicalWidth = 0;
      this.logicalHeight = 320;
      this.dpr = Math.max(1, Math.min(3, global.devicePixelRatio || 1));

      this._resizeObserver = null;
      this._boundPointerDown = this._onPointerDown.bind(this);
      this._boundPointerMove = this._onPointerMove.bind(this);
      this._boundPointerUp = this._onPointerUp.bind(this);
      this._boundResize = this.resize.bind(this);

      if (this.canvas && this.ctx) {
        this._bindEvents();
        this.resize();
      }
    }

    _bindEvents() {
      this.canvas.addEventListener('pointerdown', this._boundPointerDown);
      this.canvas.addEventListener('pointermove', this._boundPointerMove);
      this.canvas.addEventListener('pointerup', this._boundPointerUp);
      this.canvas.addEventListener('pointercancel', this._boundPointerUp);
      this.canvas.addEventListener('lostpointercapture', this._boundPointerUp);

      // Safari / iPadOS dokunmatik kaydırma çakışmasını çizim sırasında engelle
      this.canvas.addEventListener(
        'touchstart',
        (e) => {
          if (e.touches && e.touches.length === 1 && !this.palmRejection) {
            e.preventDefault();
          }
        },
        { passive: false }
      );

      global.addEventListener('resize', this._boundResize);

      if (typeof global.ResizeObserver === 'function' && this.canvas.parentElement) {
        this._resizeObserver = new global.ResizeObserver(() => {
          this.resize();
        });
        this._resizeObserver.observe(this.canvas.parentElement);
      }
    }

    setTool(tool) {
      if (tool === 'pen' || tool === 'highlighter' || tool === 'eraser') {
        this.tool = tool;
      }
    }

    setColor(hex) {
      this.color = hex || '#2C302E';
      if (this.tool === 'eraser') {
        this.tool = 'pen';
      }
    }

    setSize(sizeKey) {
      if (WIDTH_PRESETS[sizeKey]) {
        this.sizeKey = sizeKey;
      }
    }

    setPalmRejection(enabled) {
      this.palmRejection = Boolean(enabled);
    }

    load(strokes, inkHeight) {
      this.strokes = Array.isArray(strokes)
        ? strokes.map((s) => ({
            t: s.t || 'pen',
            c: s.c || '#2C302E',
            w: Number(s.w) || 3.6,
            p: Array.isArray(s.p) ? s.p.slice() : []
          }))
        : [];
      this.inkHeight = typeof inkHeight === 'number' ? Math.max(220, Math.min(1200, inkHeight)) : 320;
      this.applyHeight();
      this.resize();
    }

    applyHeight() {
      if (!this.canvas) return;
      this.canvas.style.height = `${this.inkHeight}px`;
      if (this.canvas.parentElement) {
        this.canvas.parentElement.style.minHeight = `${this.inkHeight}px`;
      }
    }

    expandHeight(delta) {
      const next = Math.min(1200, this.inkHeight + (delta || 180));
      if (next === this.inkHeight) return false;
      this.inkHeight = next;
      this.applyHeight();
      this.resize();
      this._emitChange();
      return true;
    }

    undo() {
      if (this.strokes.length === 0) return false;
      this.strokes.pop();
      this.redraw();
      this._emitChange();
      return true;
    }

    clear() {
      if (this.strokes.length === 0) return false;
      this.strokes = [];
      this.redraw();
      this._emitChange();
      return true;
    }

    getStrokeCount() {
      return this.strokes.length;
    }

    resize() {
      if (!this.canvas || !this.ctx) return;
      const rect = this.canvas.getBoundingClientRect();
      const width = Math.max(0, Math.floor(rect.width));
      const height = Math.max(0, Math.floor(rect.height || this.inkHeight));
      if (width === 0 || height === 0) return;

      this.dpr = Math.max(1, Math.min(3, global.devicePixelRatio || 1));
      const targetW = Math.floor(width * this.dpr);
      const targetH = Math.floor(height * this.dpr);

      if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
        this.canvas.width = targetW;
        this.canvas.height = targetH;
      }

      this.logicalWidth = width;
      this.logicalHeight = height;
      this.redraw();
    }

    _getPointerPoint(e) {
      const rect = this.canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      // Stylus gerçek basınç değeri; fare/dokunmatikte 0 veya 0.5 gelir
      let pressure = typeof e.pressure === 'number' && e.pressure > 0 ? e.pressure : 0.5;
      if (e.pointerType !== 'pen' && pressure === 0.5) {
        pressure = 0.52;
      }
      pressure = Math.max(0.15, Math.min(1, pressure));
      return [round1(x), round1(y), Math.round(pressure * 100) / 100];
    }

    _onPointerDown(e) {
      if (this.isDrawing) return;
      if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;

      // Avuç içi engelleme modu açıkken dokunmatik temasları yoksay (kalem & fare çalışır)
      if (this.palmRejection && e.pointerType === 'touch') {
        return;
      }

      e.preventDefault();
      this.resize();

      const pt = this._getPointerPoint(e);
      const baseWidth = WIDTH_PRESETS[this.sizeKey] || 3.6;

      this.currentStroke = {
        t: this.tool,
        c: this.color,
        w:
          this.tool === 'highlighter'
            ? baseWidth * 4.2
            : this.tool === 'eraser'
            ? baseWidth * 5.2
            : baseWidth,
        p: [pt]
      };

      this.isDrawing = true;
      this.activePointerId = e.pointerId;
      if (this.onStrokeStart) {
        this.onStrokeStart();
      }

      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch (_) {}

      this.redraw();
    }

    _onPointerMove(e) {
      if (!this.isDrawing || e.pointerId !== this.activePointerId || !this.currentStroke) return;
      e.preventDefault();

      const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
      let added = false;

      for (let i = 0; i < events.length; i++) {
        const pt = this._getPointerPoint(events[i]);
        const pts = this.currentStroke.p;
        const last = pts[pts.length - 1];
        const dx = pt[0] - last[0];
        const dy = pt[1] - last[1];
        // Hem akıcı eğri hem küçük veritabanı boyutu için minimum mesafe filtresi
        if (dx * dx + dy * dy >= 4.8) {
          pts.push(pt);
          added = true;
        }
      }

      if (added) {
        this.redraw();
      }
    }

    _onPointerUp(e) {
      if (!this.isDrawing || (e && this.activePointerId !== null && e.pointerId !== this.activePointerId)) {
        return;
      }

      if (this.currentStroke && this.currentStroke.p.length > 0) {
        this.strokes.push(this.currentStroke);
        this._emitChange();
      }

      this.isDrawing = false;
      this.activePointerId = null;
      this.currentStroke = null;
      this.redraw();
    }

    _drawStroke(ctx, stroke) {
      const pts = stroke.p;
      if (!pts || pts.length === 0) return;

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (stroke.t === 'eraser') {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.strokeStyle = 'rgba(0,0,0,1)';
        ctx.fillStyle = 'rgba(0,0,0,1)';
        ctx.globalAlpha = 1;
      } else if (stroke.t === 'highlighter') {
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = stroke.c;
        ctx.fillStyle = stroke.c;
        ctx.globalAlpha = 0.28;
      } else {
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = stroke.c;
        ctx.fillStyle = stroke.c;
        ctx.globalAlpha = 1;
      }

      if (pts.length === 1) {
        const radius = Math.max(1, (stroke.w * (0.55 + pts[0][2] * 0.75)) / 2);
        ctx.beginPath();
        ctx.arc(pts[0][0], pts[0][1], radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        return;
      }

      if (stroke.t === 'pen') {
        // Kalem için basınç duyarlı yumuşatılmış segment çizimi
        for (let i = 1; i < pts.length; i++) {
          const prev = pts[i - 1];
          const curr = pts[i];
          const next = pts[i + 1];
          const pressureFactor = 0.55 + ((prev[2] + curr[2]) / 2) * 0.85;
          ctx.lineWidth = Math.max(0.8, stroke.w * pressureFactor);

          ctx.beginPath();
          if (i === 1) {
            ctx.moveTo(prev[0], prev[1]);
          } else {
            const p0 = pts[i - 2];
            ctx.moveTo((p0[0] + prev[0]) / 2, (p0[1] + prev[1]) / 2);
          }
          if (next) {
            const midX = (prev[0] + curr[0]) / 2;
            const midY = (prev[1] + curr[1]) / 2;
            ctx.quadraticCurveTo(prev[0], prev[1], midX, midY);
          } else {
            ctx.quadraticCurveTo(prev[0], prev[1], curr[0], curr[1]);
          }
          ctx.stroke();
        }
      } else {
        // Fosforlu ve silgi için tek kesintisiz yarı-saydam yol (ek yerleri koyulaşmasın)
        ctx.lineWidth = stroke.w;
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length - 1; i++) {
          const midX = (pts[i][0] + pts[i + 1][0]) / 2;
          const midY = (pts[i][1] + pts[i + 1][1]) / 2;
          ctx.quadraticCurveTo(pts[i][0], pts[i][1], midX, midY);
        }
        const last = pts[pts.length - 1];
        ctx.lineTo(last[0], last[1]);
        ctx.stroke();
      }

      ctx.restore();
    }

    redraw() {
      if (!this.canvas || !this.ctx) return;
      const ctx = this.ctx;
      ctx.save();
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.clearRect(0, 0, this.logicalWidth, this.logicalHeight);

      for (let i = 0; i < this.strokes.length; i++) {
        this._drawStroke(ctx, this.strokes[i]);
      }
      if (this.currentStroke) {
        this._drawStroke(ctx, this.currentStroke);
      }

      ctx.restore();
    }

    _emitChange() {
      if (this.onChange) {
        const snapshot = this.strokes.map((s) => ({
          t: s.t,
          c: s.c,
          w: s.w,
          p: s.p.slice()
        }));
        this.onChange(snapshot, this.inkHeight);
      }
    }
  }

  global.DefterimInkPad = DefterimInkPad;
})(window);
