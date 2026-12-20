/* ==========================================================================
   Defterim — Tema Uyumlu Soft Pastel Türkçe Tarih Seçici Takvim
   Masaüstü/tablette tetikleyici yanında açılır, telefonda alt panel olur.
   ========================================================================== */

(function (global) {
  const MONTHS_TR = [
    'Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
    'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'
  ];
  const MONTHS_SHORT_TR = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
  const WEEKDAYS_SHORT = ['Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct', 'Pz'];

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function toISO(dateObj) {
    return `${dateObj.getFullYear()}-${pad2(dateObj.getMonth() + 1)}-${pad2(dateObj.getDate())}`;
  }

  function parseISO(iso) {
    if (!iso) return null;
    const parts = String(iso).split('-').map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return null;
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }

  function formatDisplay(iso) {
    const d = parseISO(iso);
    if (!d) return '';
    return `${d.getDate()} ${MONTHS_SHORT_TR[d.getMonth()]} ${d.getFullYear()}`;
  }

  function calendarIconSVG() {
    return `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="18" rx="2"></rect>
      <line x1="16" y1="2" x2="16" y2="6"></line>
      <line x1="8" y1="2" x2="8" y2="6"></line>
      <line x1="3" y1="10" x2="21" y2="10"></line>
    </svg>`;
  }

  class DefterimDatePickerManager {
    constructor() {
      this.popover = null;
      this.backdrop = null;
      this.isOpen = false;
      this.viewYear = new Date().getFullYear();
      this.viewMonth = new Date().getMonth();
      this.selectedISO = '';
      this.activeTrigger = null;
      this.onSelect = null;
      this.activeOptions = {};
      this.boundInputs = new Map();
      this.getMarkedDates = null;

      this._boundDocClick = this._onDocClick.bind(this);
      this._boundKeyDown = this._onKeyDown.bind(this);
      this._boundReposition = this._reposition.bind(this);
    }

    setMarkedDatesProvider(fn) {
      this.getMarkedDates = typeof fn === 'function' ? fn : null;
    }

    _ensureDOM() {
      if (this.popover) return;

      this.backdrop = document.createElement('div');
      this.backdrop.id = 'softDatePickerBackdrop';
      this.backdrop.className = 'soft-datepicker-backdrop';
      this.backdrop.addEventListener('click', () => this.close());

      this.popover = document.createElement('div');
      this.popover.id = 'softDatePickerPopover';
      this.popover.className = 'soft-datepicker';
      this.popover.setAttribute('role', 'dialog');
      this.popover.setAttribute('aria-label', 'Tarih seçici takvim');
      this.popover.addEventListener('click', (e) => this._handlePopoverClick(e));

      document.body.appendChild(this.backdrop);
      document.body.appendChild(this.popover);
    }

    attachInput(inputEl, options) {
      if (!inputEl || this.boundInputs.has(inputEl)) return;
      const opts = Object.assign(
        {
          placeholder: 'Tarih seçin...',
          emptyLabel: '',
          allowClear: false
        },
        options || {}
      );

      inputEl.classList.add('sdp-native-hidden');
      inputEl.setAttribute('tabindex', '-1');
      inputEl.setAttribute('aria-hidden', 'true');
      inputEl.removeAttribute('required');

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'form-input soft-date-trigger';
      btn.setAttribute('aria-haspopup', 'dialog');
      if (inputEl.id) {
        btn.setAttribute('data-sdp-for', inputEl.id);
      }

      inputEl.parentNode.insertBefore(btn, inputEl.nextSibling);

      this.boundInputs.set(inputEl, { btn, opts });
      this.syncDisplay(inputEl);

      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (this.isOpen && this.activeTrigger === btn) {
          this.close();
          return;
        }
        this.openForButton(
          btn,
          inputEl.value || '',
          (iso) => {
            inputEl.value = iso || '';
            this.syncDisplay(inputEl);
            inputEl.dispatchEvent(new Event('input', { bubbles: true }));
            inputEl.dispatchEvent(new Event('change', { bubbles: true }));
          },
          opts
        );
      });

      inputEl.addEventListener('change', () => this.syncDisplay(inputEl));
    }

    syncDisplay(inputEl) {
      const entry = this.boundInputs.get(inputEl);
      if (!entry) return;
      const { btn, opts } = entry;
      const val = inputEl.value || '';
      const hasVal = Boolean(val);
      btn.classList.toggle('is-empty', !hasVal);
      const labelText = hasVal ? formatDisplay(val) : opts.emptyLabel || opts.placeholder;
      btn.innerHTML = `<span class="sdp-trigger-text">${labelText}</span><span class="sdp-trigger-icon">${calendarIconSVG()}</span>`;
    }

    syncAll() {
      this.boundInputs.forEach((_, inputEl) => this.syncDisplay(inputEl));
    }

    openForInput(inputEl) {
      const entry = this.boundInputs.get(inputEl);
      if (entry && entry.btn) {
        entry.btn.click();
      }
    }

    openForButton(triggerBtn, currentISO, onSelect, options) {
      this._ensureDOM();
      this.activeTrigger = triggerBtn;
      this.selectedISO = currentISO || '';
      this.onSelect = typeof onSelect === 'function' ? onSelect : null;
      this.activeOptions = Object.assign({ allowClear: false, title: '' }, options || {});

      const baseDate = parseISO(this.selectedISO) || new Date();
      this.viewYear = baseDate.getFullYear();
      this.viewMonth = baseDate.getMonth();

      this._render();
      this.isOpen = true;
      this.backdrop.classList.add('open');
      this.popover.classList.add('open');
      this._reposition();

      setTimeout(() => {
        document.addEventListener('click', this._boundDocClick);
        document.addEventListener('keydown', this._boundKeyDown);
        global.addEventListener('resize', this._boundReposition);
      }, 0);
    }

    close() {
      if (!this.isOpen) return;
      this.isOpen = false;
      if (this.popover) this.popover.classList.remove('open');
      if (this.backdrop) this.backdrop.classList.remove('open');
      this.activeTrigger = null;
      document.removeEventListener('click', this._boundDocClick);
      document.removeEventListener('keydown', this._boundKeyDown);
      global.removeEventListener('resize', this._boundReposition);
    }

    _onDocClick(e) {
      if (!this.isOpen || !this.popover) return;
      if (this.popover.contains(e.target)) return;
      if (this.activeTrigger && this.activeTrigger.contains(e.target)) return;
      this.close();
    }

    _onKeyDown(e) {
      if (e.key === 'Escape') {
        e.stopPropagation();
        this.close();
      }
    }

    _reposition() {
      if (!this.isOpen || !this.popover || !this.activeTrigger) return;
      if (global.innerWidth <= 640) {
        this.popover.style.top = '';
        this.popover.style.left = '';
        return;
      }

      const rect = this.activeTrigger.getBoundingClientRect();
      const popRect = this.popover.getBoundingClientRect();
      const popW = popRect.width || 292;
      const popH = popRect.height || 344;
      const margin = 12;

      let left = rect.left;
      if (left + popW > global.innerWidth - margin) {
        left = Math.max(margin, rect.right - popW);
      }
      left = Math.max(margin, Math.min(left, global.innerWidth - popW - margin));

      let top = rect.bottom + 8;
      if (top + popH > global.innerHeight - margin) {
        top = Math.max(margin, rect.top - popH - 8);
      }

      this.popover.style.left = `${Math.round(left)}px`;
      this.popover.style.top = `${Math.round(top)}px`;
    }

    _render() {
      const todayISO = toISO(new Date());
      const marked = this.getMarkedDates ? this.getMarkedDates() : new Set();

      const firstOfMonth = new Date(this.viewYear, this.viewMonth, 1);
      const startOffset = (firstOfMonth.getDay() + 6) % 7; // Pazartesi = 0
      const gridStart = new Date(this.viewYear, this.viewMonth, 1 - startOffset);

      let cellsHTML = '';
      for (let i = 0; i < 42; i++) {
        const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
        const iso = toISO(d);
        const isOutside = d.getMonth() !== this.viewMonth;
        const isToday = iso === todayISO;
        const isSelected = iso === this.selectedISO;
        const hasDot = marked && marked.has && marked.has(iso);

        const cls = ['sdp-day'];
        if (isOutside) cls.push('is-outside');
        if (isToday) cls.push('is-today');
        if (isSelected) cls.push('is-selected');
        if (hasDot) cls.push('has-dot');

        cellsHTML += `<button type="button" class="${cls.join(' ')}" data-sdp-date="${iso}" aria-label="${d.getDate()} ${MONTHS_TR[d.getMonth()]} ${d.getFullYear()}">${d.getDate()}</button>`;
      }

      const clearBtn = this.activeOptions.allowClear
        ? `<button type="button" class="sdp-foot-btn muted" data-sdp-action="clear">Temizle (Havuz)</button>`
        : `<span></span>`;

      this.popover.innerHTML = `
        <div class="sdp-header">
          <div class="sdp-nav-group">
            <button type="button" class="sdp-nav-btn" data-sdp-action="prev-year" title="Önceki yıl" aria-label="Önceki yıl">«</button>
            <button type="button" class="sdp-nav-btn" data-sdp-action="prev-month" title="Önceki ay" aria-label="Önceki ay">‹</button>
          </div>
          <div class="sdp-month-title">${MONTHS_TR[this.viewMonth]} ${this.viewYear}</div>
          <div class="sdp-nav-group">
            <button type="button" class="sdp-nav-btn" data-sdp-action="next-month" title="Sonraki ay" aria-label="Sonraki ay">›</button>
            <button type="button" class="sdp-nav-btn" data-sdp-action="next-year" title="Sonraki yıl" aria-label="Sonraki yıl">»</button>
          </div>
        </div>

        <div class="sdp-weekdays">
          ${WEEKDAYS_SHORT.map((w) => `<span>${w}</span>`).join('')}
        </div>

        <div class="sdp-grid">
          ${cellsHTML}
        </div>

        <div class="sdp-footer">
          ${clearBtn}
          <button type="button" class="sdp-foot-btn accent" data-sdp-action="today">Bugün</button>
        </div>
      `;
    }

    _handlePopoverClick(e) {
      const actionBtn = e.target.closest('[data-sdp-action]');
      if (actionBtn) {
        const action = actionBtn.getAttribute('data-sdp-action');
        if (action === 'prev-month') {
          this.viewMonth--;
          if (this.viewMonth < 0) {
            this.viewMonth = 11;
            this.viewYear--;
          }
          this._render();
          this._reposition();
        } else if (action === 'next-month') {
          this.viewMonth++;
          if (this.viewMonth > 11) {
            this.viewMonth = 0;
            this.viewYear++;
          }
          this._render();
          this._reposition();
        } else if (action === 'prev-year') {
          this.viewYear--;
          this._render();
          this._reposition();
        } else if (action === 'next-year') {
          this.viewYear++;
          this._render();
          this._reposition();
        } else if (action === 'today') {
          const iso = toISO(new Date());
          if (this.onSelect) this.onSelect(iso);
          this.close();
        } else if (action === 'clear') {
          if (this.onSelect) this.onSelect('');
          this.close();
        }
        return;
      }

      const dayBtn = e.target.closest('[data-sdp-date]');
      if (dayBtn) {
        const iso = dayBtn.getAttribute('data-sdp-date');
        if (this.onSelect) this.onSelect(iso);
        this.close();
      }
    }
  }

  global.DefterimDatePicker = new DefterimDatePickerManager();
})(window);
