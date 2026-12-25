/* ==========================================================================
   Defterim — Haftalık Ajanda, Eczane • İş & Proje Paneli ve Not Defteri
   ========================================================================== */

(function () {
  const { uid, formatISODate, getMondayOfDate, addDays } = window.DefterimUtils;
  const db = window.plannerDB;

  const DAY_NAMES_TR = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
  const DAY_SHORT_TR = ['Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct', 'Pz'];
  const MONTHS_TR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  const MONTHS_SHORT_TR = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];

  const PASTEL_COLOR_MAP = {
    sage: { bg: 'var(--pastel-sage-bg)', fg: 'var(--pastel-sage-fg)', hex: '#638B78' },
    blush: { bg: 'var(--pastel-blush-bg)', fg: 'var(--pastel-blush-fg)', hex: '#C97C84' },
    lavender: { bg: 'var(--pastel-lavender-bg)', fg: 'var(--pastel-lavender-fg)', hex: '#7F74A8' },
    sky: { bg: 'var(--pastel-sky-bg)', fg: 'var(--pastel-sky-fg)', hex: '#5E92B0' },
    butter: { bg: 'var(--pastel-butter-bg)', fg: 'var(--pastel-butter-fg)', hex: '#C4923E' },
    cream: { bg: 'var(--pastel-cream-bg)', fg: 'var(--pastel-cream-fg)', hex: '#8A8173' }
  };

  const PRIORITY_META = {
    high: { label: 'Yüksek', bg: 'var(--prio-high-bg)', fg: 'var(--prio-high-fg)', weight: 3 },
    medium: { label: 'Orta', bg: 'var(--prio-med-bg)', fg: 'var(--prio-med-fg)', weight: 2 },
    low: { label: 'Düşük', bg: 'var(--prio-low-bg)', fg: 'var(--prio-low-fg)', weight: 1 }
  };

  const MARKER_META = {
    urgent: { icon: '❗', label: 'Acil / Çok Önemli', cls: 'marker-urgent' },
    star: { icon: '⭐', label: 'Önemli', cls: 'marker-star' },
    warn: { icon: '⚠️', label: 'Dikkat', cls: 'marker-warn' },
    pin: { icon: '📌', label: 'Sabit / Hatırla', cls: 'marker-pin' },
    med: { icon: '💊', label: 'SUT / Eczane', cls: 'marker-med' }
  };

  const state = {
    activeView: 'weekly', // 'weekly' | 'pharmacy' | 'notebook'
    activePhTab: 'receteler', // 'receteler' | 'raporlar' | 'notlar' | 'takas'
    receteStatusFilter: 'all',
    receteMonday: getMondayOfDate(new Date()),
    raporFilter: 'all',
    takasFilter: 'all',
    haberFilter: 'all',
    currentMonday: getMondayOfDate(new Date()),
    selectedCategory: 'all',
    searchQuery: '',
    noteFilter: 'all',
    activeNoteId: null,
    noteFontSize: 15.2,
    noteInkOpen: false,
    noteFocusMode: false,
    quickModalMode: null, // 'habit' | 'category'
    draggedTaskId: null
  };

  let inkPadInstance = null;

  let focusDebounceTimer = null;
  let noteSaveDebounceTimer = null;

  /* ---------------- Yardımcı Fonksiyonlar ---------------- */
  function escapeHTML(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatCurrencyTR(val) {
    return (
      Number(val || 0).toLocaleString('tr-TR', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      }) + ' ₺'
    );
  }

  function parseISODateLocal(iso) {
    if (!iso) return null;
    const parts = String(iso).split('-').map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return null;
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }

  function getDaysLeft(dateStr) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const target = parseISODateLocal(dateStr);
    if (!target) return 0;
    target.setHours(0, 0, 0, 0);
    return Math.ceil((target - today) / 86400000);
  }

  function formatReadableDate(iso) {
    if (!iso) return '📌 Genel Havuz';
    const d = parseISODateLocal(iso);
    if (!d) return iso;
    const todayISO = formatISODate(new Date());
    const tomorrowISO = formatISODate(addDays(new Date(), 1));
    const base = `${d.getDate()} ${MONTHS_SHORT_TR[d.getMonth()]}`;
    if (iso === todayISO) return `${base} (Bugün)`;
    if (iso === tomorrowISO) return `${base} (Yarın)`;
    return base;
  }

  function formatDateTimeTR(isoString) {
    if (!isoString) return '-';
    try {
      const d = new Date(isoString);
      return d.toLocaleString('tr-TR', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch (_) {
      return isoString;
    }
  }

  function formatShortStamp(isoString) {
    if (!isoString) return '';
    try {
      const d = new Date(isoString);
      if (isNaN(d.getTime())) return '';
      const day = d.getDate();
      const mon = MONTHS_SHORT_TR[d.getMonth()];
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      return `${day} ${mon} ${hh}:${mm}`;
    } catch (_) {
      return '';
    }
  }

  function formatShortDayLabel(iso) {
    if (!iso) return 'Havuz';
    const d = parseISODateLocal(iso);
    if (!d) return iso;
    const dayIdx = (d.getDay() + 6) % 7;
    return `${d.getDate()} ${MONTHS_SHORT_TR[d.getMonth()]} ${DAY_SHORT_TR[dayIdx]}`;
  }

  function formatFullDayHeading(iso) {
    if (!iso) return 'Tarihsiz Notlar';
    const d = parseISODateLocal(iso);
    if (!d) return iso;
    const todayISO = formatISODate(new Date());
    const yesterdayISO = formatISODate(addDays(new Date(), -1));
    const dayName = DAY_NAMES_TR[(d.getDay() + 6) % 7];
    const base = `${d.getDate()} ${MONTHS_TR[d.getMonth()]} ${d.getFullYear()} ${dayName}`;
    if (iso === todayISO) return `Bugün • ${base}`;
    if (iso === yesterdayISO) return `Dün • ${base}`;
    return base;
  }

  function statusBadgeClass(status) {
    if (status === 'Yapıldı') return 'st-yapildi';
    if (status === 'Yapılmadı') return 'st-yapilmadi';
    return 'st-bekliyor';
  }

  function updateLastActivityDisplay() {
    const el = document.getElementById('lastActivityText');
    if (!el) return;
    const ts = db.cache.settings && db.cache.settings.lastSavedAt;
    if (!ts) {
      el.textContent = 'Son işlem: —';
      return;
    }
    el.textContent = `Son işlem: ${formatShortStamp(ts)}`;
  }

  function getISOWeekNumber(dateObj) {
    const temp = new Date(Date.UTC(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate()));
    const dayNum = temp.getUTCDay() || 7;
    temp.setUTCDate(temp.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(temp.getUTCFullYear(), 0, 1));
    return Math.ceil(((temp - yearStart) / 86400000 + 1) / 7);
  }

  function formatWeekRangeLabel(monday) {
    const sunday = addDays(monday, 6);
    const weekNo = getISOWeekNumber(monday);
    if (monday.getMonth() === sunday.getMonth()) {
      return `${monday.getDate()} – ${sunday.getDate()} ${MONTHS_TR[monday.getMonth()]} ${monday.getFullYear()} • ${weekNo}. Hafta`;
    }
    return `${monday.getDate()} ${MONTHS_SHORT_TR[monday.getMonth()]} – ${sunday.getDate()} ${MONTHS_SHORT_TR[sunday.getMonth()]} ${sunday.getFullYear()} • ${weekNo}. Hafta`;
  }

  function getCategoryMeta(catId) {
    const cats = db.cache.settings.categories || [];
    const found = cats.find((c) => c.id === catId) || {
      id: 'personal',
      name: 'Genel',
      colorKey: 'sage',
      hex: '#638B78'
    };
    const palette = PASTEL_COLOR_MAP[found.colorKey] || PASTEL_COLOR_MAP.sage;
    return Object.assign({}, found, palette);
  }

  function showToast(message) {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.innerHTML = `<span style="color:var(--accent);font-weight:700;">✓</span><span>${escapeHTML(message)}</span>`;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(8px)';
      el.style.transition = 'all 0.25s ease';
      setTimeout(() => el.remove(), 260);
    }, 2400);
  }

  function checkIconSVG() {
    return `<svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"></polyline></svg>`;
  }

  /* ---------------- Mobil Çekmece Kontrolü ---------------- */
  function openMobileSidebar() {
    document.getElementById('sidebar').classList.add('mobile-open');
    document.getElementById('sidebarBackdrop').classList.add('open');
  }

  function closeMobileSidebar() {
    document.getElementById('sidebar').classList.remove('mobile-open');
    document.getElementById('sidebarBackdrop').classList.remove('open');
  }

  const THEME_META_COLORS = {
    sage: '#F7F5F0',
    blush: '#FBF6F5',
    lavender: '#F7F6FB',
    night: '#1E2124'
  };

  /* ---------------- Bulut Senkronizasyon (Google Login) Arayüzü ---------------- */
  function renderGoogleAuthStatus(status) {
    const outView = document.getElementById('googleSignedOutView');
    const inView = document.getElementById('googleSignedInView');
    const avatarEl = document.getElementById('googleUserAvatar');
    const nameEl = document.getElementById('googleUserName');
    const syncEl = document.getElementById('googleSyncStatus');
    if (!outView || !inView) return;

    if (status && status.signedIn && status.user) {
      outView.classList.add('ph-hidden');
      inView.classList.remove('ph-hidden');
      if (avatarEl) {
        if (status.user.picture) {
          avatarEl.src = status.user.picture;
          avatarEl.style.display = 'block';
        } else {
          avatarEl.style.display = 'none';
        }
      }
      if (nameEl) nameEl.textContent = status.user.name || status.user.email || 'Google Hesabı';
      if (syncEl) {
        if (status.syncing) {
          syncEl.textContent = 'Eşitleniyor...';
        } else if (status.error) {
          syncEl.textContent = status.error;
        } else if (status.lastSyncedAt) {
          syncEl.textContent = `Bulut: ${formatDateTimeTR(status.lastSyncedAt)}`;
        } else {
          syncEl.textContent = 'Bulut bağlı';
        }
      }
    } else {
      outView.classList.remove('ph-hidden');
      inView.classList.add('ph-hidden');
    }
  }

  /* ---------------- Başlatma ---------------- */
  async function bootstrap() {
    const cloudSync = window.defterimCloudSync;
    db.onSaveCallback = () => {
      updateLastActivityDisplay();
      if (cloudSync) cloudSync.schedulePush();
    };
    if (cloudSync) {
      cloudSync.onStatusChange = renderGoogleAuthStatus;
      cloudSync.onRemoteApplied = (msg) => {
        applyTheme(db.cache.settings.theme || 'sage', false);
        refreshCategorySelectors();
        state.activeNoteId =
          db.cache.notes.length > 0 && db.cache.notes.some((n) => n.id === state.activeNoteId)
            ? state.activeNoteId
            : db.cache.notes[0]
            ? db.cache.notes[0].id
            : null;
        renderAll();
    updateLastActivityDisplay();
        if (msg) showToast(msg);
      };
    }

    await db.init();

    applyTheme(db.cache.settings.theme || 'sage', false);

    if (db.cache.notes.length > 0) {
      state.activeNoteId = db.cache.notes[0].id;
    }

    const enTarih = document.getElementById('enTarih');
    if (enTarih && !enTarih.value) {
      enTarih.value = formatISODate(new Date());
    }
    const rTarih = document.getElementById('rTarih');
    if (rTarih && !rTarih.value) {
      rTarih.value = formatISODate(new Date());
    }
    const tkTarih = document.getElementById('tkTarih');
    if (tkTarih && !tkTarih.value) {
      tkTarih.value = formatISODate(new Date());
    }

    initCustomDatePickers();
    initNotebookInkPad();

    bindEvents();
    refreshCategorySelectors();
    toggleUcretTutarField();
    renderAll();
    updateLastActivityDisplay();

    if (cloudSync) {
      renderGoogleAuthStatus(cloudSync.getStatus());
      cloudSync.initOnLoad();
    }

    // Çevrimdışı PWA & iOS Ana Ekran desteği için Service Worker kaydı
    if (
      'serviceWorker' in navigator &&
      (window.location.protocol === 'https:' || window.location.protocol === 'http:')
    ) {
      navigator.serviceWorker.register('sw.js').catch((err) => {
        console.warn('Service Worker kaydedilemedi:', err);
      });
    }
  }

  function initCustomDatePickers() {
    if (!window.DefterimDatePicker) return;
    window.DefterimDatePicker.setMarkedDatesProvider(() => {
      const marked = new Set();
      db.cache.tasks.forEach((t) => {
        if (t.date && !t.completed) marked.add(t.date);
      });
      db.cache.receteler.forEach((r) => {
        if (r.tarih && r.durum === 'Bekliyor') marked.add(r.tarih);
      });
      db.cache.takaslar.forEach((tk) => {
        if (tk.tarih && !tk.tamamlandi) marked.add(tk.tarih);
      });
      return marked;
    });

    window.DefterimDatePicker.attachInput(document.getElementById('taskFormDate'), {
      placeholder: 'Tarih seçin...',
      emptyLabel: '📌 Genel Havuz (Tarihsiz)',
      allowClear: true
    });
    window.DefterimDatePicker.attachInput(document.getElementById('rTarih'), {
      placeholder: 'Girilecek tarih seçin',
      allowClear: false
    });
    window.DefterimDatePicker.attachInput(document.getElementById('enTarih'), {
      placeholder: 'Not tarihi seçin',
      allowClear: false
    });
    window.DefterimDatePicker.attachInput(document.getElementById('tkTarih'), {
      placeholder: 'Takas tarihi seçin',
      allowClear: false
    });
  }

  function initNotebookInkPad() {
    const canvas = document.getElementById('noteInkCanvas');
    if (!canvas || !window.DefterimInkPad) return;

    inkPadInstance = new window.DefterimInkPad(canvas, {
      onStrokeStart: () => updateInkHint(1),
      onChange: (strokes, inkHeight) => {
        updateInkHint(strokes.length);
        scheduleActiveNoteSave({ inkStrokes: strokes, inkHeight });
      }
    });
  }

  function updateInkHint(strokeCount) {
    const hint = document.getElementById('inkCanvasHint');
    if (hint) {
      hint.classList.toggle('hidden', strokeCount > 0);
    }
  }

  function autoResizeNoteTextarea() {
    const el = document.getElementById('noteContentInput');
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(220, el.scrollHeight)}px`;
  }

  function syncNoteInkVisibility(note) {
    const section = document.getElementById('noteInkSection');
    const toggleBtn = document.getElementById('noteInkToggleBtn');
    if (!section) return;
    const hasStrokes = Boolean(note && Array.isArray(note.inkStrokes) && note.inkStrokes.length > 0);
    const show = Boolean(note) && (state.noteInkOpen || hasStrokes);
    section.classList.toggle('ph-hidden', !show);
    if (toggleBtn) toggleBtn.classList.toggle('is-active', show);
    if (show && inkPadInstance) {
      requestAnimationFrame(() => inkPadInstance.resize());
    }
  }

  /* ---------------- Tema & Görünüm Yönetimi ---------------- */
  function applyTheme(themeKey, persist) {
    document.documentElement.setAttribute('data-theme', themeKey);
    const metaTheme = document.getElementById('metaThemeColor');
    if (metaTheme) {
      metaTheme.setAttribute('content', THEME_META_COLORS[themeKey] || '#F7F5F0');
    }
    document.querySelectorAll('[data-theme-pick]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-theme-pick') === themeKey);
    });
    if (persist) {
      db.saveSetting('theme', themeKey);
    }
  }

  function switchView(viewName) {
    state.activeView = viewName;
    document.querySelectorAll('.nav-btn[data-view]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-view') === viewName);
    });
    document.querySelectorAll('.mobile-nav-btn[data-view]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-view') === viewName);
    });
    document.querySelectorAll('.view-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === `view-${viewName}`);
    });

    const weekNav = document.getElementById('weekNavControls');
    const primaryLabel = document.getElementById('primaryActionLabel');
    const titleEl = document.getElementById('topbarTitle');
    const subtitleEl = document.getElementById('topbarSubtitle');

    if (viewName === 'weekly') {
      weekNav.style.display = 'flex';
      primaryLabel.textContent = 'Yeni Görev';
      titleEl.textContent = 'Haftalık Ajanda';
      subtitleEl.textContent = formatWeekRangeLabel(state.currentMonday);
    } else if (viewName === 'pharmacy') {
      weekNav.style.display = 'none';
      primaryLabel.textContent = 'Hızlı Kayıt';
      titleEl.textContent = 'Eczane • İş & Proje';
      const now = new Date();
      subtitleEl.textContent = now.toLocaleDateString('tr-TR', {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric'
      });
    } else if (viewName === 'notebook') {
      weekNav.style.display = 'none';
      primaryLabel.textContent = 'Yeni Sayfa';
      titleEl.textContent = 'Not Defteri';
      subtitleEl.textContent = 'Çizgili ve noktalı pastel çalışma sayfaları';
    }

    closeMobileSidebar();
    const scrollArea = document.getElementById('viewScrollArea');
    if (scrollArea) scrollArea.scrollTo({ top: 0, behavior: 'smooth' });
    renderAll();
    updateLastActivityDisplay();
  }

  function switchPharmacyTab(tabName) {
    state.activePhTab = tabName;
    document.querySelectorAll('.ph-subtab-btn[data-ph-tab]').forEach((btn) => {
      const isActive = btn.getAttribute('data-ph-tab') === tabName;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });
    document.querySelectorAll('.ph-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === `ph-panel-${tabName}`);
    });
    renderPharmacyView();
  }

  /* ---------------- Kategoriler & Yan Menü ---------------- */
  function refreshCategorySelectors() {
    const cats = db.cache.settings.categories || [];
    const taskCat = document.getElementById('taskFormCategory');
    const noteCat = document.getElementById('noteCategorySelect');

    const optionsHTML = cats
      .map((c) => `<option value="${escapeHTML(c.id)}">${escapeHTML(c.name)}</option>`)
      .join('');

    if (taskCat) taskCat.innerHTML = optionsHTML;
    if (noteCat) noteCat.innerHTML = optionsHTML;
  }

  function renderSidebarCategories() {
    const container = document.getElementById('sidebarCategoryList');
    if (!container) return;
    const cats = db.cache.settings.categories || [];
    const tasks = db.cache.tasks;

    const allCount = tasks.filter((t) => !t.completed).length;

    let html = `
      <button type="button" class="category-chip-btn ${state.selectedCategory === 'all' ? 'active' : ''}" data-cat-filter="all">
        <span class="cat-left">
          <span class="cat-dot" style="background:var(--accent);"></span>
          <span>Tüm Kayıtlar</span>
        </span>
        <span class="cat-count">${allCount}</span>
      </button>
    `;

    cats.forEach((c) => {
      const palette = PASTEL_COLOR_MAP[c.colorKey] || PASTEL_COLOR_MAP.sage;
      const cCount = tasks.filter((t) => t.category === c.id && !t.completed).length;
      html += `
        <button type="button" class="category-chip-btn ${state.selectedCategory === c.id ? 'active' : ''}" data-cat-filter="${escapeHTML(c.id)}">
          <span class="cat-left">
            <span class="cat-dot" style="background:${palette.hex};"></span>
            <span>${escapeHTML(c.name)}</span>
          </span>
          <span class="cat-count">${cCount}</span>
        </button>
      `;
    });

    container.innerHTML = html;
  }

  /* ---------------- Genel Render Orkestrasyonu ---------------- */
  function renderAll() {
    renderSidebarBadges();
    renderSidebarCategories();
    updateWeeklyProgressRing();
    updatePharmacyStats();
    renderPinnedMemos();

    if (state.activeView === 'weekly') {
      document.getElementById('topbarSubtitle').textContent = formatWeekRangeLabel(state.currentMonday);
      renderWeeklyView();
    } else if (state.activeView === 'pharmacy') {
      renderPharmacyView();
    } else if (state.activeView === 'notebook') {
      renderNotebookList();
      renderActiveNoteEditor();
    }
  }

  function renderSidebarBadges() {
    const weekDates = new Set();
    for (let i = 0; i < 7; i++) {
      weekDates.add(formatISODate(addDays(state.currentMonday, i)));
    }
    const weeklyPending = db.cache.tasks.filter((t) => weekDates.has(t.date) && !t.completed).length;
    const pendingRecete = db.cache.receteler.filter((r) => r.durum === 'Bekliyor').length;
    const pendingRapor = db.cache.raporlar.filter((r) => !r.kontrolEdildi).length;
    const pendingTakas = db.cache.takaslar.filter((t) => !t.tamamlandi).length;
    const pendingHaber = db.getHaberList().filter((h) => (h.status || 'Bekliyor') === 'Bekliyor').length;
    const totalNotes = db.cache.notes.length;

    document.getElementById('badgeWeekly').textContent = weeklyPending;
    document.getElementById('badgePharmacy').textContent = pendingRecete + pendingRapor + pendingTakas + pendingHaber;
    document.getElementById('badgeNotebook').textContent = totalNotes;
  }

  function updateWeeklyProgressRing() {
    const weekDates = new Set();
    for (let i = 0; i < 7; i++) {
      weekDates.add(formatISODate(addDays(state.currentMonday, i)));
    }
    const weekTasks = db.cache.tasks.filter((t) => weekDates.has(t.date));
    const total = weekTasks.length;
    const done = weekTasks.filter((t) => t.completed).length;
    const pct = total === 0 ? 0 : Math.round((done / total) * 100);

    const circumference = 87.96; // 2 * PI * 14
    const offset = circumference - (pct / 100) * circumference;

    const ring = document.getElementById('progressRingFill');
    if (ring) ring.style.strokeDashoffset = String(offset);

    document.getElementById('progressPercentText').textContent = `%${pct}`;
    document.getElementById('progressCountText').textContent = `${done}/${total} bu hafta`;
  }

  /* ---------------- GÖRÜNÜM 1: Haftalık Ajanda Render ---------------- */
  function renderWeeklyView() {
    const monISO = formatISODate(state.currentMonday);
    const focusInput = document.getElementById('weeklyFocusInput');
    if (focusInput && document.activeElement !== focusInput) {
      const meta = db.cache.weeklyMeta[monISO];
      focusInput.value = meta && meta.focusGoal ? meta.focusGoal : '';
    }

    renderHabitStrip();
    renderWeeklyCards();
  }

  function renderHabitStrip() {
    const container = document.getElementById('habitListContainer');
    if (!container) return;

    const habits = db.cache.habits;
    if (habits.length === 0) {
      container.innerHTML = `<div style="font-size:0.78rem;color:var(--text-muted);font-style:italic;padding:4px 0;">Henüz haftalık alışkanlık eklenmedi. Sağ üstten "+ Alışkanlık" ile ekleyebilirsin.</div>`;
      return;
    }

    const weekIsos = [];
    for (let i = 0; i < 7; i++) {
      weekIsos.push(formatISODate(addDays(state.currentMonday, i)));
    }

    container.innerHTML = habits
      .map((habit) => {
        const logs = habit.logs || {};
        const dayButtons = weekIsos
          .map((iso, idx) => {
            const isDone = Boolean(logs[iso]);
            return `<button type="button" class="habit-day-btn ${isDone ? 'done' : ''}" data-habit-toggle="${escapeHTML(habit.id)}" data-habit-date="${iso}" title="${DAY_NAMES_TR[idx]} (${iso})">${DAY_SHORT_TR[idx]}</button>`;
          })
          .join('');

        return `
          <div class="habit-row">
            <div class="habit-name-group">
              <span class="habit-name">${escapeHTML(habit.title)}</span>
              <button type="button" class="habit-delete-btn" data-habit-delete="${escapeHTML(habit.id)}" title="Alışkanlığı sil">✕</button>
            </div>
            <div class="habit-days">${dayButtons}</div>
          </div>
        `;
      })
      .join('');
  }

  function matchesTaskGlobalFilters(task) {
    if (state.selectedCategory !== 'all' && task.category !== state.selectedCategory) {
      return false;
    }
    if (state.searchQuery) {
      const q = state.searchQuery.toLowerCase();
      const inTitle = (task.title || '').toLowerCase().includes(q);
      const inDesc = (task.description || '').toLowerCase().includes(q);
      if (!inTitle && !inDesc) return false;
    }
    return true;
  }

  function sortDayTasks(tasks) {
    return tasks.slice().sort((a, b) => {
      if (a.completed !== b.completed) return a.completed ? 1 : -1;
      if (a.time && b.time && a.time !== b.time) return a.time.localeCompare(b.time);
      if (a.time && !b.time) return -1;
      if (!a.time && b.time) return 1;
      const pwA = (PRIORITY_META[a.priority] || PRIORITY_META.medium).weight;
      const pwB = (PRIORITY_META[b.priority] || PRIORITY_META.medium).weight;
      if (pwB !== pwA) return pwB - pwA;
      return (a.order || 0) - (b.order || 0);
    });
  }

  function renderWeeklyCards() {
    const grid = document.getElementById('weeklyGrid');
    if (!grid) return;

    const todayISO = formatISODate(new Date());
    const slots = [];

    for (let i = 0; i < 7; i++) {
      const dateObj = addDays(state.currentMonday, i);
      const iso = formatISODate(dateObj);
      slots.push({
        iso,
        title: DAY_NAMES_TR[i],
        subDate: `${dateObj.getDate()} ${MONTHS_SHORT_TR[dateObj.getMonth()]}`,
        isToday: iso === todayISO,
        isBacklog: false
      });
    }

    slots.push({
      iso: '',
      title: '📌 Genel Havuz',
      subDate: 'Tarihsiz',
      isToday: false,
      isBacklog: true
    });

    grid.innerHTML = slots
      .map((slot, idx) => {
        const dayTasks = sortDayTasks(
          db.cache.tasks.filter((t) => (t.date || '') === slot.iso && matchesTaskGlobalFilters(t))
        );
        const total = dayTasks.length;
        const done = dayTasks.filter((t) => t.completed).length;
        const pct = total === 0 ? 0 : Math.round((done / total) * 100);

        const tasksHTML =
          dayTasks.length === 0
            ? `<div class="day-empty-hint">${slot.isBacklog ? 'Tarihi henüz belli olmayan görevleri burada tutabilir veya günlere sürükleyebilirsin.' : 'Planlanmış görev yok'}</div>`
            : dayTasks
                .map((task) => {
                  const cat = getCategoryMeta(task.category);
                  const prio = PRIORITY_META[task.priority] || PRIORITY_META.medium;
                  const statusLabel = task.status || (task.completed ? 'Yapıldı' : 'Bekliyor');
                  const statusCls = statusBadgeClass(statusLabel);
                  const hasTransfer = task.movedFrom !== undefined && task.movedFrom !== task.date;
                  const stamp = formatShortStamp(task.updatedAt || task.createdAt);
                  const marker = task.marker && MARKER_META[task.marker] ? MARKER_META[task.marker] : null;
                  return `
                    <div class="task-item ${task.completed ? 'completed' : ''} ${marker ? marker.cls : ''}" draggable="true" data-task-id="${escapeHTML(task.id)}">
                      <button type="button" class="task-check-btn" data-toggle-task="${escapeHTML(task.id)}" aria-label="Tamamlandı işaretle">
                        ${checkIconSVG()}
                      </button>
                      <div class="task-body" data-edit-task="${escapeHTML(task.id)}">
                        <div class="task-title-text">${escapeHTML(task.title)}</div>
                        <div class="task-badges">
                          <span class="mini-tag" style="background:${cat.bg};color:${cat.fg};">${escapeHTML(cat.name)}</span>
                          <button type="button" class="task-status-badge ${statusCls}" data-cycle-task-status="${escapeHTML(task.id)}" title="Durumu değiştir (Bekliyor / Yapıldı / Yapılmadı)">${escapeHTML(statusLabel)}</button>
                          ${task.time ? `<span class="mini-tag" style="background:var(--bg-elevated);color:var(--text-secondary);border:1px solid var(--border-soft);">🕒 ${escapeHTML(task.time)}</span>` : ''}
                          ${task.priority === 'high' ? `<span class="mini-tag" style="background:${prio.bg};color:${prio.fg};">Önemli</span>` : ''}
                          ${hasTransfer ? `<span class="task-transfer-badge" title="Aktarılan görev">↪ ${escapeHTML(formatShortDayLabel(task.movedFrom))} → ${escapeHTML(formatShortDayLabel(task.date))}</span>` : ''}
                        </div>
                        ${stamp ? `<div class="task-corner-ts"><span class="item-corner-ts">${escapeHTML(stamp)}</span></div>` : ''}
                      </div>
                      <button type="button" class="task-marker-btn ${marker ? 'has-marker' : ''}" data-cycle-task-marker="${escapeHTML(task.id)}" title="${marker ? `${marker.label} (değiştirmek için tıkla)` : 'Renkli sembol ekle (❗ ⭐ ⚠️ 📌 💊)'}" aria-label="Sembol işareti">
                        ${marker ? marker.icon : '⚑'}
                      </button>
                      <div class="task-hover-actions">
                        <button type="button" class="task-mini-action" data-edit-task="${escapeHTML(task.id)}" title="Düzenle">✎</button>
                        <button type="button" class="task-mini-action delete" data-delete-task="${escapeHTML(task.id)}" title="Sil">✕</button>
                      </div>
                    </div>
                  `;
                })
                .join('');

        return `
          <article
            class="day-card ${slot.isToday ? 'is-today' : ''} ${slot.isBacklog ? 'is-backlog' : ''}"
            data-drop-date="${slot.iso}"
            style="animation-delay:${idx * 0.03}s"
          >
            <div class="day-progress-strip">
              <div class="day-progress-fill" style="width:${pct}%"></div>
            </div>
            <div class="day-card-header">
              <div class="day-title-wrap">
                <h3 class="day-name">${escapeHTML(slot.title)}</h3>
                ${slot.isToday ? `<span class="today-badge">Bugün</span>` : ''}
              </div>
              <div class="day-meta">
                <span>${escapeHTML(slot.subDate)}</span>
                ${total > 0 ? `<span class="day-count-pill">${done}/${total}</span>` : ''}
              </div>
            </div>

            <form class="day-quick-add" data-quick-add-date="${slot.iso}">
              <input type="text" placeholder="+ Görev ekle..." aria-label="${escapeHTML(slot.title)} için hızlı görev ekle" />
              <button type="submit" class="day-quick-btn" title="Hızlı ekle">+</button>
            </form>

            <div class="day-tasks-list">
              ${tasksHTML}
            </div>
          </article>
        `;
      })
      .join('');
  }

  /* ---------------- GÖRÜNÜM 2: Eczane • İş & Proje ---------------- */
  function toggleUcretTutarField() {
    const durumEl = document.getElementById('rUcretDurum');
    const wrap = document.getElementById('rUcretTutarWrap');
    const input = document.getElementById('rUcretTutar');
    if (!durumEl || !wrap || !input) return;

    if (durumEl.value === 'Alındı') {
      wrap.classList.remove('ph-hidden');
      input.required = true;
    } else {
      wrap.classList.add('ph-hidden');
      input.required = false;
      input.value = '';
    }
  }

  function updatePharmacyStats() {
    const bekleyenRecete = db.cache.receteler.filter((r) => r.durum === 'Bekliyor').length;
    const toplamUcret = db.cache.receteler
      .filter((r) => r.ucretDurum === 'Alındı')
      .reduce((sum, r) => sum + (Number(r.ucretTutar) || 0), 0);
    const bekleyenRapor = db.cache.raporlar.filter((r) => !r.kontrolEdildi).length;

    document.getElementById('statRecete').textContent = bekleyenRecete;
    document.getElementById('statUcret').textContent = formatCurrencyTR(toplamUcret);
    document.getElementById('statRapor').textContent = bekleyenRapor;
    document.getElementById('statEczaneNot').textContent = db.cache.eczaneNotlar.length;
  }

  function renderPharmacyView() {
    updatePharmacyStats();
    renderReceteler();
    renderRaporlar();
    renderEczaneNotlar();
    renderTakaslar();
    renderHaberler();
  }

  function renderReceteler() {
    const grid = document.getElementById('receteWeeklyGrid');
    const weekLabel = document.getElementById('receteWeekLabel');
    if (!grid) return;

    if (weekLabel) {
      weekLabel.textContent = formatWeekRangeLabel(state.receteMonday);
    }

    const localQ = (document.getElementById('rSearch').value || '').trim().toLowerCase();
    const globalQ = (state.searchQuery || '').toLowerCase();

    const filtered = db.cache.receteler.filter((r) => {
      if (state.receteStatusFilter !== 'all' && r.durum !== state.receteStatusFilter) return false;
      const haystack = `${r.hasta} ${r.no} ${r.kurum} ${r.not}`.toLowerCase();
      if (localQ && !haystack.includes(localQ)) return false;
      if (globalQ && !haystack.includes(globalQ)) return false;
      return true;
    });

    const todayISO = formatISODate(new Date());
    const slots = [];
    const weekIsoSet = new Set();

    for (let i = 0; i < 7; i++) {
      const dateObj = addDays(state.receteMonday, i);
      const iso = formatISODate(dateObj);
      weekIsoSet.add(iso);
      slots.push({
        iso,
        title: DAY_NAMES_TR[i],
        subDate: `${dateObj.getDate()} ${MONTHS_SHORT_TR[dateObj.getMonth()]}`,
        isToday: iso === todayISO,
        items: filtered.filter((r) => r.tarih === iso)
      });
    }

    const undatedItems = filtered.filter((r) => !r.tarih);
    if (undatedItems.length > 0) {
      slots.push({
        iso: '',
        title: 'Tarihsiz',
        subDate: 'Eski Kayıtlar',
        isToday: false,
        items: undatedItems
      });
    }

    const renderCardItem = (r) => {
      const isDone = r.durum === 'Girildi';
      const cls =
        r.durum === 'Girildi'
          ? 'ph-badge-girildi'
          : r.durum === 'İptal'
          ? 'ph-badge-iptal'
          : 'ph-badge-bekliyor';
      const stamp = formatShortStamp(r.updatedAt || r.createdAt);
      const ucretHtml =
        r.ucretDurum === 'Alındı'
          ? `<span class="ph-badge ph-badge-tamam" style="font-size:0.68rem;padding:2px 7px;">${formatCurrencyTR(r.ucretTutar)}</span>`
          : `<span class="ph-badge ph-badge-bekliyor" style="font-size:0.68rem;padding:2px 7px;">Ücret yok</span>`;

      return `
        <div class="recete-week-item ${isDone ? 'completed' : ''}">
          <div class="recete-item-top">
            <button type="button" class="task-check-btn" data-rec-done="${escapeHTML(r.id)}" title="${isDone ? 'Bekliyor yap' : 'Halledildi (Girildi) işaretle'}" aria-label="Halledildi işaretle" style="${isDone ? 'background:var(--accent);border-color:var(--accent);' : ''}">
              <svg viewBox="0 0 24 24" style="${isDone ? 'stroke-dashoffset:0;' : ''}"><polyline points="20 6 9 17 4 12"></polyline></svg>
            </button>
            <div class="recete-item-info">
              <div class="recete-item-hasta">${escapeHTML(r.hasta)}</div>
              <div class="recete-item-meta">${escapeHTML(r.kurum)}${r.no ? ` • ${escapeHTML(r.no)}` : ''}</div>
            </div>
          </div>
          ${r.not ? `<div class="recete-item-note">${escapeHTML(r.not)}</div>` : ''}
          <div class="recete-item-badges">
            <button type="button" class="ph-badge ph-badge-clickable ${cls}" data-rec-cycle="${escapeHTML(r.id)}" style="font-size:0.68rem;padding:2px 8px;" title="Durumu değiştir">
              ${escapeHTML(r.durum)}
            </button>
            ${ucretHtml}
          </div>
          <div class="recete-item-footer">
            <span class="item-corner-ts">${escapeHTML(stamp)}</span>
            <div class="ph-note-footer-actions">
              <button type="button" class="ph-action-btn promote" data-rec-promote="${escapeHTML(r.id)}" style="font-size:0.69rem;padding:3px 7px;" title="Haftalık Ajandaya ekle">📅 Ajanda</button>
              <button type="button" class="ph-action-btn danger" data-rec-del="${escapeHTML(r.id)}" style="font-size:0.69rem;padding:3px 7px;">Sil</button>
            </div>
          </div>
        </div>
      `;
    };

    grid.innerHTML = slots
      .map((slot) => {
        const doneCount = slot.items.filter((i) => i.durum === 'Girildi').length;
        return `
          <div class="recete-day-card ${slot.isToday ? 'is-today' : ''}">
            <div class="recete-day-header">
              <span class="recete-day-title">${escapeHTML(slot.title)}</span>
              <span class="recete-day-date">${escapeHTML(slot.subDate)}${slot.items.length ? ` • ${doneCount}/${slot.items.length}` : ''}</span>
            </div>
            <div class="recete-day-list">
              ${slot.items.length ? slot.items.map(renderCardItem).join('') : `<div class="day-empty-hint" style="padding:16px 6px;font-size:0.74rem;">Reçete yok</div>`}
            </div>
          </div>
        `;
      })
      .join('');
  }

  function renderRaporlar() {
    const body = document.getElementById('raporTableBody');
    if (!body) return;

    const localQ = (document.getElementById('rpSearch').value || '').trim().toLowerCase();
    const globalQ = (state.searchQuery || '').toLowerCase();

    const list = db.cache.raporlar
      .filter((r) => {
        const grup = r.grup || 'A Grubu';
        if (state.raporFilter === 'pending' && r.kontrolEdildi) return false;
        if (state.raporFilter === 'checked' && !r.kontrolEdildi) return false;
        if (['A Grubu', 'B Grubu', 'C Grubu'].includes(state.raporFilter) && grup !== state.raporFilter) return false;

        const haystack = `${r.hasta} ${grup} ${r.not || ''}`.toLowerCase();
        if (localQ && !haystack.includes(localQ)) return false;
        if (globalQ && !haystack.includes(globalQ)) return false;
        return true;
      })
      .sort((a, b) => (a.kontrolEdildi ? 1 : -1) - (b.kontrolEdildi ? 1 : -1));

    if (!list.length) {
      body.innerHTML = `<tr><td colspan="5" class="ph-empty-state">Kayıtlı rapor bulunamadı.</td></tr>`;
      return;
    }

    body.innerHTML = list
      .map((r) => {
        const grup = r.grup || 'A Grubu';
        const gCls =
          grup === 'A Grubu'
            ? 'ph-badge-grup-a'
            : grup === 'B Grubu'
            ? 'ph-badge-grup-b'
            : grup === 'C Grubu'
            ? 'ph-badge-grup-c'
            : 'ph-badge-grup-d';

        const durumBadge = r.kontrolEdildi
          ? `<button type="button" class="ph-badge ph-badge-clickable ph-badge-tamam" data-rap-toggle="${escapeHTML(r.id)}">Kontrol Edildi</button>`
          : `<button type="button" class="ph-badge ph-badge-clickable ph-badge-bekliyor" data-rap-toggle="${escapeHTML(r.id)}">Bekliyor</button>`;
        const stamp = formatShortStamp(r.updatedAt || r.createdAt);

        return `
          <tr>
            <td data-label="Hasta"><strong>${escapeHTML(r.hasta)}</strong>${stamp ? `<div class="item-corner-ts">${escapeHTML(stamp)}</div>` : ''}</td>
            <td data-label="Grup"><span class="ph-badge ${gCls}">${escapeHTML(grup)}</span></td>
            <td data-label="Not">${escapeHTML(r.not || '-')}</td>
            <td data-label="Durum">${durumBadge}</td>
            <td data-label="İşlem">
              <div class="ph-row-actions">
                <button type="button" class="ph-action-btn promote" data-rap-promote="${escapeHTML(r.id)}" title="Haftalık Ajandaya Rapor Hatırlatması Ekle">📅 Ajanda</button>
                <button type="button" class="ph-action-btn danger" data-rap-del="${escapeHTML(r.id)}">Sil</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  function renderTakaslar() {
    const body = document.getElementById('takasTableBody');
    if (!body) return;

    const localQ = (document.getElementById('tkSearch').value || '').trim().toLowerCase();
    const globalQ = (state.searchQuery || '').toLowerCase();

    const list = db.cache.takaslar
      .filter((t) => {
        if (state.takasFilter === 'pending' && t.tamamlandi) return false;
        if (state.takasFilter === 'done' && !t.tamamlandi) return false;
        if ((state.takasFilter === 'Alınacak' || state.takasFilter === 'Verilecek') && t.tur !== state.takasFilter) return false;

        const haystack = `${t.eczane} ${t.ilac} ${t.tur} ${t.not || ''}`.toLowerCase();
        if (localQ && !haystack.includes(localQ)) return false;
        if (globalQ && !haystack.includes(globalQ)) return false;
        return true;
      })
      .sort((a, b) => Number(Boolean(a.tamamlandi)) - Number(Boolean(b.tamamlandi)) || (a.tarih || '').localeCompare(b.tarih || ''));

    if (!list.length) {
      body.innerHTML = `<tr><td colspan="7" class="ph-empty-state">Kayıtlı takas görevi bulunamadı.</td></tr>`;
      return;
    }

    body.innerHTML = list
      .map((t) => {
        const done = Boolean(t.tamamlandi);
        const turCls = t.tur === 'Verilecek' ? 'ph-badge-verilecek' : 'ph-badge-alinacak';
        const st = t.status || (done ? 'Yapıldı' : 'Bekliyor');
        const stCls = statusBadgeClass(st);
        const stamp = formatShortStamp(t.updatedAt || t.createdAt);
        return `
          <tr>
            <td data-label="Durum">
              <div style="display:flex;align-items:center;gap:6px;">
                <button type="button" class="task-check-btn" data-tk-toggle="${escapeHTML(t.id)}" aria-label="Takas tamamlandı işaretle" style="${done ? 'background:var(--accent);border-color:var(--accent);' : ''}">
                  <svg viewBox="0 0 24 24" style="${done ? 'stroke-dashoffset:0;' : ''}"><polyline points="20 6 9 17 4 12"></polyline></svg>
                </button>
                <button type="button" class="task-status-badge ${stCls}" data-tk-status="${escapeHTML(t.id)}" title="Durumu değiştir (Bekliyor / Yapıldı / Yapılmadı)">${escapeHTML(st)}</button>
              </div>
            </td>
            <td data-label="Eczane"><strong class="${done ? 'tk-done-text' : ''}">${escapeHTML(t.eczane)}</strong>${stamp ? `<div class="item-corner-ts">${escapeHTML(stamp)}</div>` : ''}</td>
            <td data-label="İlaç / Adet" class="${done ? 'tk-done-text' : ''}">${escapeHTML(t.ilac)}</td>
            <td data-label="Tür"><span class="ph-badge ${turCls}">${escapeHTML(t.tur)}</span></td>
            <td data-label="Tarih">${escapeHTML(formatReadableDate(t.tarih))}</td>
            <td data-label="Not">${escapeHTML(t.not || '-')}</td>
            <td data-label="İşlem">
              <div class="ph-row-actions">
                <button type="button" class="ph-action-btn promote" data-tk-promote="${escapeHTML(t.id)}" title="Haftalık Ajandaya ekle">📅 Ajanda</button>
                <button type="button" class="ph-action-btn danger" data-tk-del="${escapeHTML(t.id)}">Sil</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  function renderEczaneNotlar() {
    const grid = document.getElementById('eczaneNotesGrid');
    if (!grid) return;

    const localQ = (document.getElementById('enSearch').value || '').trim().toLowerCase();
    const globalQ = (state.searchQuery || '').toLowerCase();

    const list = db.cache.eczaneNotlar
      .filter((n) => {
        const haystack = `${n.baslik} ${n.icerik} ${n.tarih} ${n.status || 'Bekliyor'}`.toLowerCase();
        if (localQ && !haystack.includes(localQ)) return false;
        if (globalQ && !haystack.includes(globalQ)) return false;
        return true;
      })
      .sort((a, b) => (b.tarih || '').localeCompare(a.tarih || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));

    if (!list.length) {
      grid.innerHTML = `<div class="ph-empty-state">Henüz gün veya devir notu eklenmemiş.</div>`;
      return;
    }

    // Tarih tarih grupla
    const groups = new Map();
    list.forEach((n) => {
      const key = n.tarih || '';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(n);
    });

    let html = '';
    groups.forEach((items, dateKey) => {
      const cardsHtml = items
        .map((n) => {
          const st = n.status || 'Bekliyor';
          const stCls = statusBadgeClass(st);
          const stamp = formatShortStamp(n.updatedAt || n.createdAt);
          return `
            <article class="ph-note-card">
              <div class="ph-note-header">
                <div style="min-width:0;flex:1;">
                  <div class="ph-note-title">${escapeHTML(n.baslik)}</div>
                  <div class="ph-note-date">${escapeHTML(formatReadableDate(n.tarih))}</div>
                </div>
                <button type="button" class="task-status-badge ${stCls}" data-en-status="${escapeHTML(n.id)}" title="Durumu değiştir (Bekliyor / Yapıldı / Yapılmadı)">${escapeHTML(st)}</button>
              </div>
              <div class="ph-note-body">${escapeHTML(n.icerik)}</div>
              <div class="ph-note-footer">
                <span class="item-corner-ts">${escapeHTML(stamp)}</span>
                <div class="ph-note-footer-actions">
                  <button type="button" class="ph-action-btn promote" data-en-promote="${escapeHTML(n.id)}" title="Bu notu Haftalık Ajandaya görev olarak gönder">📅 Ajandaya Aktar</button>
                  <button type="button" class="ph-action-btn danger" data-en-del="${escapeHTML(n.id)}">Sil</button>
                </div>
              </div>
            </article>
          `;
        })
        .join('');

      html += `
        <div class="ph-date-group">
          <div class="ph-date-group-header">
            <span class="ph-date-group-title">${escapeHTML(formatFullDayHeading(dateKey))}</span>
            <span class="ph-date-group-count">${items.length} not</span>
          </div>
          <div class="pharmacy-notes-grid">${cardsHtml}</div>
        </div>
      `;
    });

    grid.innerHTML = html;
  }

  function renderHaberler() {
    const body = document.getElementById('haberTableBody');
    if (!body) return;

    const localQ = (document.getElementById('hbSearch').value || '').trim().toLowerCase();
    const globalQ = (state.searchQuery || '').toLowerCase();

    const list = db.getHaberList()
      .filter((h) => {
        const st = h.status || (h.tamamlandi ? 'Haber Verildi' : 'Bekliyor');
        if (state.haberFilter !== 'all' && st !== state.haberFilter) return false;
        const haystack = `${h.isim} ${h.tel} ${h.not || ''} ${st}`.toLowerCase();
        if (localQ && !haystack.includes(localQ)) return false;
        if (globalQ && !haystack.includes(globalQ)) return false;
        return true;
      })
      .sort((a, b) => Number(Boolean(a.tamamlandi)) - Number(Boolean(b.tamamlandi)) || (b.createdAt || '').localeCompare(a.createdAt || ''));

    if (!list.length) {
      body.innerHTML = `<tr><td colspan="5" class="ph-empty-state">Kayıtlı kişi bulunamadı.</td></tr>`;
      return;
    }

    body.innerHTML = list
      .map((h) => {
        const done = Boolean(h.tamamlandi);
        const st = h.status || (done ? 'Haber Verildi' : 'Bekliyor');
        const stCls = st === 'Haber Verildi' ? 'st-yapildi' : st === 'Ulaşılamadı' ? 'st-yapilmadi' : 'st-bekliyor';
        const stamp = formatShortStamp(h.updatedAt || h.createdAt);
        const telHref = String(h.tel || '').replace(/[^\d+]/g, '');

        return `
          <tr>
            <td data-label="Durum">
              <div style="display:flex;align-items:center;gap:6px;">
                <button type="button" class="task-check-btn" data-hb-toggle="${escapeHTML(h.id)}" aria-label="Haber verildi işaretle" style="${done ? 'background:var(--accent);border-color:var(--accent);' : ''}">
                  <svg viewBox="0 0 24 24" style="${done ? 'stroke-dashoffset:0;' : ''}"><polyline points="20 6 9 17 4 12"></polyline></svg>
                </button>
                <button type="button" class="task-status-badge ${stCls}" data-hb-status="${escapeHTML(h.id)}" title="Durumu değiştir (Bekliyor / Haber Verildi / Ulaşılamadı)">${escapeHTML(st)}</button>
              </div>
            </td>
            <td data-label="İsim Soyisim"><strong class="${done ? 'tk-done-text' : ''}">${escapeHTML(h.isim)}</strong>${stamp ? `<div class="item-corner-ts">${escapeHTML(stamp)}</div>` : ''}</td>
            <td data-label="Tel No">
              <a href="tel:${escapeHTML(telHref)}" style="color:var(--accent);font-weight:600;text-decoration:none;white-space:nowrap;">📞 ${escapeHTML(h.tel)}</a>
            </td>
            <td data-label="Not">${escapeHTML(h.not || '-')}</td>
            <td data-label="İşlem">
              <div class="ph-row-actions">
                <button type="button" class="ph-action-btn promote" data-hb-promote="${escapeHTML(h.id)}" title="Haftalık Ajandaya ekle">📅 Ajanda</button>
                <button type="button" class="ph-action-btn danger" data-hb-del="${escapeHTML(h.id)}">Sil</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  /* ---------------- GÖRÜNÜM 3: Not Defteri ---------------- */
  function getFilteredNotes() {
    return db.cache.notes
      .filter((note) => {
        if (state.noteFilter === 'pinned' && !note.pinned) return false;
        if (state.selectedCategory !== 'all' && note.category !== state.selectedCategory) return false;
        if (state.searchQuery) {
          const q = state.searchQuery.toLowerCase();
          const hit =
            (note.title || '').toLowerCase().includes(q) ||
            (note.content || '').toLowerCase().includes(q);
          if (!hit) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
        return (b.updatedAt || '').localeCompare(a.updatedAt || '');
      });
  }

  function renderNotebookList() {
    const container = document.getElementById('notesListContainer');
    if (!container) return;

    const notes = getFilteredNotes();

    if (notes.length > 0 && !notes.some((n) => n.id === state.activeNoteId)) {
      state.activeNoteId = notes[0].id;
    } else if (notes.length === 0) {
      state.activeNoteId = null;
    }

    if (notes.length === 0) {
      container.innerHTML = `
        <div style="text-align:center;padding:28px 12px;color:var(--text-muted);font-size:0.81rem;font-style:italic;">
          Gösterilecek not sayfası yok. "+ Yeni Sayfa" ile ilk yaprağını açabilirsin.
        </div>
      `;
      return;
    }

    container.innerHTML = notes
      .map((note) => {
        const cat = getCategoryMeta(note.category);
        const isActive = note.id === state.activeNoteId;
        const preview = (note.content || '').trim() || 'Henüz metin yazılmadı...';
        const chkCount = Array.isArray(note.checklist) ? note.checklist.length : 0;

        return `
          <div class="note-list-card note-bg-${escapeHTML(note.color || 'cream')} ${isActive ? 'active' : ''}" data-select-note="${escapeHTML(note.id)}">
            <div class="note-card-top">
              <div class="note-card-title">${escapeHTML(note.title || 'Başlıksız Sayfa')}</div>
              ${note.pinned ? `<span class="note-pin-badge" title="Sabitlenmiş">📌</span>` : ''}
            </div>
            <div class="note-card-preview">${escapeHTML(preview)}</div>
            <div class="note-card-meta">
              <span class="mini-tag" style="background:${cat.bg};color:${cat.fg};">${escapeHTML(cat.name)}</span>
              <span>${chkCount > 0 ? `☑ ${chkCount} • ` : ''}${formatDateTimeTR(note.updatedAt)}</span>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function renderActiveNoteEditor() {
    const sheet = document.getElementById('noteEditorSheet');
    const scroll = document.getElementById('noteSheetScroll');
    const titleInput = document.getElementById('noteTitleInput');
    const contentInput = document.getElementById('noteContentInput');
    const catSelect = document.getElementById('noteCategorySelect');
    const pinBtn = document.getElementById('notePinBtn');

    const note = db.cache.notes.find((n) => n.id === state.activeNoteId);

    if (!note) {
      titleInput.value = '';
      contentInput.value = '';
      titleInput.disabled = true;
      contentInput.disabled = true;
      titleInput.placeholder = 'Yeni bir defter sayfası oluşturun...';
      document.getElementById('noteChecklistItems').innerHTML = '';
      document.getElementById('noteChecklistProgress').textContent = '0/0';
      document.getElementById('noteUpdatedText').textContent = '-';
      document.getElementById('noteWordCountText').textContent = '0 kelime';
      return;
    }

    titleInput.disabled = false;
    contentInput.disabled = false;
    titleInput.placeholder = 'Sayfa Başlığı...';

    ['cream', 'sage', 'blush', 'lavender', 'sky', 'butter'].forEach((c) => {
      sheet.classList.toggle(`note-bg-${c}`, (note.color || 'cream') === c);
    });
    document.querySelectorAll('[data-note-color]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-note-color') === (note.color || 'cream'));
    });

    const style = note.paperStyle || 'lined';
    scroll.classList.remove('paper-lined', 'paper-dotted', 'paper-plain');
    scroll.classList.add(`paper-${style}`);
    document.querySelectorAll('[data-paper]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-paper') === style);
    });

    if (document.activeElement !== titleInput) {
      titleInput.value = note.title || '';
    }
    if (document.activeElement !== contentInput) {
      contentInput.value = note.content || '';
    }

    if (catSelect) catSelect.value = note.category || 'idea';
    if (pinBtn) {
      pinBtn.style.background = note.pinned ? 'var(--accent-soft)' : '';
      pinBtn.style.color = note.pinned ? 'var(--accent)' : '';
      pinBtn.textContent = note.pinned ? '📌 Sabitlendi' : '📌 Sabitle';
    }

    updateNoteMetaCounts(note);
    renderNoteChecklist(note);

    // Yazı boyutu ve otomatik yükseklik ayarı
    contentInput.style.fontSize = `${state.noteFontSize}px`;
    autoResizeNoteTextarea();

    // Kalem / el yazısı alanı senkronizasyonu
    const hasStrokes = Array.isArray(note.inkStrokes) && note.inkStrokes.length > 0;
    if (inkPadInstance) {
      inkPadInstance.load(note.inkStrokes || [], note.inkHeight || 320);
      updateInkHint(hasStrokes ? note.inkStrokes.length : 0);
    }
    syncNoteInkVisibility(note);
  }

  function updateNoteMetaCounts(note) {
    const words = (note.content || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean).length;
    document.getElementById('noteUpdatedText').textContent = `Son kayıt: ${formatDateTimeTR(note.updatedAt)}`;
    document.getElementById('noteWordCountText').textContent = `${words} kelime`;
  }

  function renderNoteChecklist(note) {
    const listEl = document.getElementById('noteChecklistItems');
    const progEl = document.getElementById('noteChecklistProgress');
    const items = Array.isArray(note.checklist) ? note.checklist : [];
    const done = items.filter((i) => i.done).length;
    progEl.textContent = `${done}/${items.length} tamamlandı`;

    if (items.length === 0) {
      listEl.innerHTML = `<div style="font-size:0.78rem;color:var(--text-muted);font-style:italic;">Bu sayfaya özel alt kontrol maddeleri ekleyebilirsin.</div>`;
      return;
    }

    listEl.innerHTML = items
      .map(
        (item) => `
        <div class="note-check-row task-item ${item.done ? 'completed' : ''}" style="padding:6px 9px;cursor:default;">
          <button type="button" class="task-check-btn" data-note-chk-toggle="${escapeHTML(item.id)}">
            ${checkIconSVG()}
          </button>
          <span class="${item.done ? 'done' : ''}" style="flex:1;">${escapeHTML(item.text)}</span>
          <button type="button" class="add-mini-btn" data-note-chk-promote="${escapeHTML(item.id)}" title="Bugünün Haftalık Ajandasına Görev Olarak Gönder" style="font-size:0.68rem;">
            📅 Ajandaya Aktar
          </button>
          <button type="button" class="task-mini-action delete" data-note-chk-del="${escapeHTML(item.id)}" title="Maddeyi sil">✕</button>
        </div>
      `
      )
      .join('');
  }

  /* ---------------- Sabit Notlar / SUT Render ---------------- */
  function renderPinnedMemos() {
    const memos = db.getPinnedMemos();
    const badge = document.getElementById('pinnedNotesBadge');
    if (badge) badge.textContent = memos.length;

    const buildHTML = (emptyText) => {
      if (!memos.length) {
        return `<div class="day-empty-hint" style="padding:10px 4px;font-size:0.74rem;">${emptyText}</div>`;
      }
      return memos
        .map((m) => {
          const meta = MARKER_META[m.marker] || MARKER_META.med;
          const stamp = formatShortStamp(m.updatedAt);
          return `
            <div class="pinned-memo-item ${meta.cls}">
              <button type="button" class="pinned-memo-marker-btn" data-memo-marker="${escapeHTML(m.id)}" title="${meta.label} (değiştir)">${meta.icon}</button>
              <div class="pinned-memo-text">
                <div>${escapeHTML(m.text)}</div>
                ${stamp ? `<div class="pinned-memo-meta">${escapeHTML(stamp)}</div>` : ''}
              </div>
              <button type="button" class="task-mini-action delete" data-memo-del="${escapeHTML(m.id)}" title="Sil">✕</button>
            </div>
          `;
        })
        .join('');
    };

    const ribbonList = document.getElementById('ribbonMemoList');
    if (ribbonList) ribbonList.innerHTML = buildHTML('SUT veya sürekli hatırlamak istediğin notları buraya yaz.');
    const drawerList = document.getElementById('drawerMemoList');
    if (drawerList) drawerList.innerHTML = buildHTML('Henüz sabit not eklenmedi. Haftalar değişse de burada kalır.');
  }

  function openPinnedDrawer() {
    renderPinnedMemos();
    document.getElementById('pinnedDrawer').classList.add('open');
    document.getElementById('pinnedDrawerBackdrop').classList.add('open');
    setTimeout(() => document.getElementById('drawerMemoInput').focus(), 80);
  }

  function closePinnedDrawer() {
    document.getElementById('pinnedDrawer').classList.remove('open');
    document.getElementById('pinnedDrawerBackdrop').classList.remove('open');
  }

  /* ---------------- Görev Modalı (Ekle / Düzenle) ---------------- */
  function openTaskModal(taskOrDefaults) {
    const modal = document.getElementById('taskModal');
    const titleHeader = document.getElementById('taskModalTitle');
    const delBtn = document.getElementById('taskModalDeleteBtn');

    const isEdit = Boolean(taskOrDefaults && taskOrDefaults.id);
    titleHeader.textContent = isEdit ? 'Görevi Düzenle' : 'Yeni Görev Planla';
    delBtn.style.display = isEdit ? 'inline-flex' : 'none';

    document.getElementById('taskFormId').value = isEdit ? taskOrDefaults.id : '';
    document.getElementById('taskFormTitle').value = (taskOrDefaults && taskOrDefaults.title) || '';
    document.getElementById('taskFormDesc').value = (taskOrDefaults && taskOrDefaults.description) || '';
    document.getElementById('taskFormDate').value =
      taskOrDefaults && taskOrDefaults.date !== undefined
        ? taskOrDefaults.date
        : formatISODate(new Date());
    if (window.DefterimDatePicker) {
      window.DefterimDatePicker.syncDisplay(document.getElementById('taskFormDate'));
    }
    document.getElementById('taskFormTime').value = (taskOrDefaults && taskOrDefaults.time) || '';
    document.getElementById('taskFormCategory').value =
      (taskOrDefaults && taskOrDefaults.category) ||
      (state.selectedCategory !== 'all' ? state.selectedCategory : 'personal');
    document.getElementById('taskFormPriority').value =
      (taskOrDefaults && taskOrDefaults.priority) || 'medium';
    document.getElementById('taskFormMarker').value =
      (taskOrDefaults && taskOrDefaults.marker) || '';

    modal.classList.add('open');
    setTimeout(() => document.getElementById('taskFormTitle').focus(), 60);
  }

  function closeModal(modalId) {
    const el = document.getElementById(modalId);
    if (el) el.classList.remove('open');
  }

  /* ---------------- Olay Dinleyicileri ---------------- */
  function bindEvents() {
    // Mobil çekmece aç / kapat
    document.getElementById('mobileMenuBtn').addEventListener('click', openMobileSidebar);
    document.getElementById('mobileSidebarCloseBtn').addEventListener('click', closeMobileSidebar);
    document.getElementById('sidebarBackdrop').addEventListener('click', closeMobileSidebar);

    // Görünüm sekmeleri (hem masaüstü yan menü hem mobil alt çubuk)
    document.querySelectorAll('.nav-btn[data-view], .mobile-nav-btn[data-view]').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.getAttribute('data-view')));
    });

    // Soft Tema Paleti Seçici
    document.querySelectorAll('[data-theme-pick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        applyTheme(btn.getAttribute('data-theme-pick'), true);
        showToast('Soft renk paleti güncellendi');
      });
    });

    // Google Bulut Giriş & Senkronizasyon Kontrolleri (Firebase)
    const googleSignInBtn = document.getElementById('googleSignInBtn');
    if (googleSignInBtn) {
      googleSignInBtn.addEventListener('click', async () => {
        if (!window.defterimCloudSync) return;
        const result = await window.defterimCloudSync.signIn();
        if (result && result.error) {
          showToast(result.error);
        }
      });
    }

    const googleSyncNowBtn = document.getElementById('googleSyncNowBtn');
    if (googleSyncNowBtn) {
      googleSyncNowBtn.addEventListener('click', async () => {
        if (!window.defterimCloudSync) return;
        const result = await window.defterimCloudSync.syncNow();
        if (result && result.error) {
          showToast(result.error);
        } else if (result && result.synced) {
          showToast('Bulut ile eşitlendi');
        }
      });
    }

    const googleSignOutBtn = document.getElementById('googleSignOutBtn');
    if (googleSignOutBtn) {
      googleSignOutBtn.addEventListener('click', async () => {
        if (!window.defterimCloudSync) return;
        await window.defterimCloudSync.signOut();
        showToast('Google hesabından çıkış yapıldı');
      });
    }

    // Yan menü kategori filtresi
    document.getElementById('sidebarCategoryList').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-cat-filter]');
      if (!btn) return;
      state.selectedCategory = btn.getAttribute('data-cat-filter');
      closeMobileSidebar();
      renderAll();
    updateLastActivityDisplay();
    });

    // Genel Arama
    document.getElementById('globalSearchInput').addEventListener('input', (e) => {
      state.searchQuery = e.target.value.trim();
      renderAll();
    updateLastActivityDisplay();
    });

    // Hafta Gezinme
    document.getElementById('prevWeekBtn').addEventListener('click', () => {
      state.currentMonday = addDays(state.currentMonday, -7);
      renderAll();
    updateLastActivityDisplay();
    });
    document.getElementById('nextWeekBtn').addEventListener('click', () => {
      state.currentMonday = addDays(state.currentMonday, 7);
      renderAll();
    updateLastActivityDisplay();
    });
    document.getElementById('todayWeekBtn').addEventListener('click', () => {
      state.currentMonday = getMondayOfDate(new Date());
      renderAll();
    updateLastActivityDisplay();
    });
    const jumpDateBtn = document.getElementById('jumpDateBtn');
    if (jumpDateBtn) {
      jumpDateBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!window.DefterimDatePicker) return;
        window.DefterimDatePicker.openForButton(
          jumpDateBtn,
          formatISODate(state.currentMonday),
          (iso) => {
            const d = parseISODateLocal(iso);
            if (d) {
              state.currentMonday = getMondayOfDate(d);
              renderAll();
    updateLastActivityDisplay();
            }
          },
          { allowClear: false }
        );
      });
    }

    // Sağ üst Ana Aksiyon Butonu
    document.getElementById('primaryActionBtn').addEventListener('click', async () => {
      if (state.activeView === 'notebook') {
        await createNewNotePage();
      } else if (state.activeView === 'pharmacy') {
        const focusId =
          state.activePhTab === 'receteler'
            ? 'rHasta'
            : state.activePhTab === 'raporlar'
            ? 'rpHasta'
            : state.activePhTab === 'takas'
            ? 'tkEczane'
            : state.activePhTab === 'haber'
            ? 'hbIsim'
            : 'enBaslik';
        const target = document.getElementById(focusId);
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
          setTimeout(() => target.focus(), 220);
        }
      } else {
        const todayISO = formatISODate(new Date());
        const monISO = formatISODate(state.currentMonday);
        const sunISO = formatISODate(addDays(state.currentMonday, 6));
        const defaultDate = todayISO >= monISO && todayISO <= sunISO ? todayISO : monISO;
        openTaskModal({ date: defaultDate });
      }
    });

    // Haftanın Odağı Otomatik Kayıt
    document.getElementById('weeklyFocusInput').addEventListener('input', (e) => {
      const val = e.target.value;
      const monISO = formatISODate(state.currentMonday);
      const hint = document.getElementById('focusSavedHint');
      if (hint) hint.textContent = 'Kaydediliyor...';
      clearTimeout(focusDebounceTimer);
      focusDebounceTimer = setTimeout(async () => {
        await db.saveWeeklyFocus(monISO, val);
        if (hint) hint.textContent = 'Kaydedildi ✓';
      }, 350);
    });

    // Alışkanlık Etkileşimleri
    document.getElementById('habitListContainer').addEventListener('click', async (e) => {
      const toggleBtn = e.target.closest('[data-habit-toggle]');
      if (toggleBtn) {
        await db.toggleHabitDay(
          toggleBtn.getAttribute('data-habit-toggle'),
          toggleBtn.getAttribute('data-habit-date')
        );
        renderHabitStrip();
        return;
      }
      const delBtn = e.target.closest('[data-habit-delete]');
      if (delBtn) {
        await db.deleteHabit(delBtn.getAttribute('data-habit-delete'));
        renderHabitStrip();
        showToast('Alışkanlık kaldırıldı');
      }
    });

    // Hızlı Alışkanlık & Kategori Ekleme Modalı
    document.getElementById('addHabitBtn').addEventListener('click', () => {
      state.quickModalMode = 'habit';
      document.getElementById('quickModalTitle').textContent = 'Yeni Haftalık Alışkanlık';
      document.getElementById('quickInputLabel').textContent = 'Alışkanlık Adı';
      document.getElementById('quickInputField').placeholder = 'Örn: 20 dk Yürüyüş veya Su Takibi';
      document.getElementById('quickInputField').value = '';
      document.getElementById('quickColorRow').style.display = 'none';
      document.getElementById('quickInputModal').classList.add('open');
      setTimeout(() => document.getElementById('quickInputField').focus(), 60);
    });

    document.getElementById('addCategoryBtn').addEventListener('click', () => {
      state.quickModalMode = 'category';
      document.getElementById('quickModalTitle').textContent = 'Yeni Etiket / Kategori';
      document.getElementById('quickInputLabel').textContent = 'Kategori Adı';
      document.getElementById('quickInputField').placeholder = 'Örn: Alışveriş, Nöbet, Finans...';
      document.getElementById('quickInputField').value = '';
      document.getElementById('quickColorRow').style.display = 'flex';
      document.getElementById('quickInputModal').classList.add('open');
      setTimeout(() => document.getElementById('quickInputField').focus(), 60);
    });

    document.getElementById('quickInputForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const val = document.getElementById('quickInputField').value.trim();
      if (!val) return;

      if (state.quickModalMode === 'habit') {
        await db.saveHabit(val);
        showToast('Yeni alışkanlık eklendi');
      } else if (state.quickModalMode === 'category') {
        const colorKey = document.getElementById('quickColorSelect').value || 'sage';
        const palette = PASTEL_COLOR_MAP[colorKey] || PASTEL_COLOR_MAP.sage;
        const cats = (db.cache.settings.categories || []).slice();
        cats.push({
          id: uid('cat'),
          name: val,
          colorKey,
          hex: palette.hex
        });
        await db.saveSetting('categories', cats);
        refreshCategorySelectors();
        showToast(`"${val}" kategorisi oluşturuldu`);
      }

      closeModal('quickInputModal');
      renderAll();
    updateLastActivityDisplay();
    });

    // Haftalık Izgara Etkileşimleri + Sürükle & Bırak
    const weeklyGrid = document.getElementById('weeklyGrid');

    weeklyGrid.addEventListener('submit', async (e) => {
      const form = e.target.closest('[data-quick-add-date]');
      if (!form) return;
      e.preventDefault();
      const input = form.querySelector('input');
      const title = (input.value || '').trim();
      if (!title) return;
      const targetDate = form.getAttribute('data-quick-add-date') || '';
      await db.saveTask({
        title,
        date: targetDate,
        category: state.selectedCategory !== 'all' ? state.selectedCategory : 'personal',
        priority: 'medium'
      });
      input.value = '';
      renderAll();
    updateLastActivityDisplay();
    });

    document.getElementById('viewScrollArea').addEventListener('click', async (e) => {
      const markerBtn = e.target.closest('[data-cycle-task-marker]');
      if (markerBtn) {
        const updated = await db.cycleTaskMarker(markerBtn.getAttribute('data-cycle-task-marker'));
        renderWeeklyCards();
        if (updated) {
          const m = MARKER_META[updated.marker];
          showToast(m ? `${m.icon} ${m.label}` : 'Sembol kaldırıldı');
        }
        return;
      }

      const statusBtn = e.target.closest('[data-cycle-task-status]');
      if (statusBtn) {
        const updated = await db.cycleTaskStatus(statusBtn.getAttribute('data-cycle-task-status'));
        renderAll();
        if (updated) showToast(`Durum: ${updated.status}`);
        return;
      }

      const toggleBtn = e.target.closest('[data-toggle-task]');
      if (toggleBtn) {
        await db.toggleTask(toggleBtn.getAttribute('data-toggle-task'));
        renderAll();
    updateLastActivityDisplay();
        return;
      }

      const delBtn = e.target.closest('[data-delete-task]');
      if (delBtn) {
        await db.deleteTask(delBtn.getAttribute('data-delete-task'));
        renderAll();
    updateLastActivityDisplay();
        showToast('Görev silindi');
        return;
      }

      const editTrigger = e.target.closest('[data-edit-task]');
      if (editTrigger) {
        const taskId = editTrigger.getAttribute('data-edit-task');
        const task = db.cache.tasks.find((t) => t.id === taskId);
        if (task) openTaskModal(task);
      }
    });

    weeklyGrid.addEventListener('dragstart', (e) => {
      const item = e.target.closest('.task-item[data-task-id]');
      if (!item) return;
      state.draggedTaskId = item.getAttribute('data-task-id');
      item.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', state.draggedTaskId);
    });

    weeklyGrid.addEventListener('dragend', (e) => {
      const item = e.target.closest('.task-item[data-task-id]');
      if (item) item.classList.remove('dragging');
      document.querySelectorAll('.day-card.drag-over').forEach((c) => c.classList.remove('drag-over'));
      state.draggedTaskId = null;
    });

    weeklyGrid.addEventListener('dragover', (e) => {
      const card = e.target.closest('.day-card[data-drop-date]');
      if (!card) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      card.classList.add('drag-over');
    });

    weeklyGrid.addEventListener('dragleave', (e) => {
      const card = e.target.closest('.day-card[data-drop-date]');
      if (card && !card.contains(e.relatedTarget)) {
        card.classList.remove('drag-over');
      }
    });

    weeklyGrid.addEventListener('drop', async (e) => {
      const card = e.target.closest('.day-card[data-drop-date]');
      if (!card) return;
      e.preventDefault();
      card.classList.remove('drag-over');
      const taskId = state.draggedTaskId || e.dataTransfer.getData('text/plain');
      if (!taskId) return;
      const newDate = card.getAttribute('data-drop-date') || '';
      const task = db.cache.tasks.find((t) => t.id === taskId);
      if (task && (task.date || '') !== newDate) {
        await db.moveTaskToDate(taskId, newDate);
        renderAll();
    updateLastActivityDisplay();
        showToast(`Görev taşındı → ${formatReadableDate(newDate)}`);
      }
    });

    // Görev Modalı Formu
    document.getElementById('taskForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = document.getElementById('taskFormId').value;
      const title = document.getElementById('taskFormTitle').value.trim();
      if (!title) return;

      await db.saveTask({
        id: id || undefined,
        title,
        description: document.getElementById('taskFormDesc').value.trim(),
        date: document.getElementById('taskFormDate').value || '',
        time: document.getElementById('taskFormTime').value || '',
        category: document.getElementById('taskFormCategory').value || 'personal',
        priority: document.getElementById('taskFormPriority').value || 'medium',
        marker: document.getElementById('taskFormMarker').value || ''
      });

      closeModal('taskModal');
      renderAll();
    updateLastActivityDisplay();
      showToast(id ? 'Görev güncellendi' : 'Görev planlandı');
    });

    document.getElementById('taskModalDeleteBtn').addEventListener('click', async () => {
      const id = document.getElementById('taskFormId').value;
      if (!id) return;
      await db.deleteTask(id);
      closeModal('taskModal');
      renderAll();
    updateLastActivityDisplay();
      showToast('Görev silindi');
    });

    /* ---------------- Eczane Paneli Olayları ---------------- */
    document.getElementById('pharmacySubtabs').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-ph-tab]');
      if (!btn) return;
      switchPharmacyTab(btn.getAttribute('data-ph-tab'));
    });

    document.getElementById('rUcretDurum').addEventListener('change', toggleUcretTutarField);

    document.getElementById('receteForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const ucretDurum = document.getElementById('rUcretDurum').value;
      const ucretTutar =
        ucretDurum === 'Alındı' ? parseFloat(document.getElementById('rUcretTutar').value) || 0 : 0;
      const tarihVal = document.getElementById('rTarih').value || formatISODate(new Date());

      await db.saveRecete({
        hasta: document.getElementById('rHasta').value.trim(),
        no: document.getElementById('rNo').value.trim(),
        kurum: document.getElementById('rKurum').value,
        tarih: tarihVal,
        durum: document.getElementById('rDurum').value,
        ucretDurum,
        ucretTutar,
        not: document.getElementById('rNot').value.trim()
      });

      const d = parseISODateLocal(tarihVal);
      if (d) state.receteMonday = getMondayOfDate(d);

      e.target.reset();
      document.getElementById('rTarih').value = formatISODate(new Date());
      if (window.DefterimDatePicker) window.DefterimDatePicker.syncDisplay(document.getElementById('rTarih'));
      toggleUcretTutarField();
      renderSidebarBadges();
      renderPharmacyView();
      showToast('Reçete kaydı eklendi');
    });

    document.getElementById('recetePrevWeekBtn').addEventListener('click', () => {
      state.receteMonday = addDays(state.receteMonday, -7);
      renderReceteler();
    });
    document.getElementById('receteTodayWeekBtn').addEventListener('click', () => {
      state.receteMonday = getMondayOfDate(new Date());
      renderReceteler();
    });
    document.getElementById('receteNextWeekBtn').addEventListener('click', () => {
      state.receteMonday = addDays(state.receteMonday, 7);
      renderReceteler();
    });

    document.getElementById('receteStatusPills').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-rec-status]');
      if (!btn) return;
      state.receteStatusFilter = btn.getAttribute('data-rec-status');
      document.querySelectorAll('#receteStatusPills .seg-pill').forEach((p) => p.classList.toggle('active', p === btn));
      renderReceteler();
    });

    document.getElementById('rSearch').addEventListener('input', renderReceteler);

    document.getElementById('receteWeeklyGrid').addEventListener('click', async (e) => {
      const doneBtn = e.target.closest('[data-rec-done]');
      if (doneBtn) {
        const updated = await db.toggleReceteDone(doneBtn.getAttribute('data-rec-done'));
        renderSidebarBadges();
        renderPharmacyView();
        if (updated) showToast(updated.durum === 'Girildi' ? 'Reçete halledildi ✓' : 'Reçete bekliyor durumuna alındı');
        return;
      }
      const cycleBtn = e.target.closest('[data-rec-cycle]');
      if (cycleBtn) {
        const updated = await db.cycleReceteStatus(cycleBtn.getAttribute('data-rec-cycle'));
        renderSidebarBadges();
        renderPharmacyView();
        if (updated) showToast(`Reçete durumu: ${updated.durum}`);
        return;
      }
      const delBtn = e.target.closest('[data-rec-del]');
      if (delBtn) {
        await db.deleteRecete(delBtn.getAttribute('data-rec-del'));
        renderSidebarBadges();
        renderPharmacyView();
        showToast('Reçete silindi');
        return;
      }
      const promoteBtn = e.target.closest('[data-rec-promote]');
      if (promoteBtn) {
        const rec = db.cache.receteler.find((r) => r.id === promoteBtn.getAttribute('data-rec-promote'));
        if (rec) {
          await db.saveTask({
            title: `Reçete takibi: ${rec.hasta}${rec.no ? ` (${rec.no})` : ''}`,
            description: `${rec.kurum} • ${rec.durum}${rec.not ? ` — ${rec.not}` : ''}`,
            date: rec.tarih || formatISODate(new Date()),
            category: 'work',
            priority: rec.durum === 'Bekliyor' ? 'high' : 'medium'
          });
          renderSidebarBadges();
          updateWeeklyProgressRing();
          showToast('Reçete Haftalık Ajandaya eklendi');
        }
      }
    });

    document.getElementById('raporForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      await db.saveRapor({
        hasta: document.getElementById('rpHasta').value.trim(),
        grup: document.getElementById('rpGrup').value,
        not: document.getElementById('rpNot').value.trim(),
        kontrolEdildi: false
      });

      e.target.reset();
      renderSidebarBadges();
      renderPharmacyView();
      showToast('Rapor takip kaydı eklendi');
    });

    document.getElementById('raporFilterPills').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-rap-filter]');
      if (!btn) return;
      state.raporFilter = btn.getAttribute('data-rap-filter');
      document.querySelectorAll('#raporFilterPills .seg-pill').forEach((p) => p.classList.toggle('active', p === btn));
      renderRaporlar();
    });

    document.getElementById('rpSearch').addEventListener('input', renderRaporlar);

    document.getElementById('raporTableBody').addEventListener('click', async (e) => {
      const toggleBtn = e.target.closest('[data-rap-toggle]');
      if (toggleBtn) {
        const updated = await db.toggleRaporKontrol(toggleBtn.getAttribute('data-rap-toggle'));
        renderSidebarBadges();
        renderPharmacyView();
        if (updated) showToast(updated.kontrolEdildi ? 'Rapor kontrol edildi' : 'Rapor bekliyor durumuna alındı');
        return;
      }
      const delBtn = e.target.closest('[data-rap-del]');
      if (delBtn) {
        await db.deleteRapor(delBtn.getAttribute('data-rap-del'));
        renderSidebarBadges();
        renderPharmacyView();
        showToast('Rapor kaydı silindi');
        return;
      }
      const promoteBtn = e.target.closest('[data-rap-promote]');
      if (promoteBtn) {
        const rap = db.cache.raporlar.find((r) => r.id === promoteBtn.getAttribute('data-rap-promote'));
        if (rap) {
          await db.saveTask({
            title: `Rapor kontrol: ${rap.hasta} — ${rap.grup || 'A Grubu'}`,
            description: rap.not || '',
            date: formatISODate(new Date()),
            category: 'work',
            priority: 'medium'
          });
          renderSidebarBadges();
          updateWeeklyProgressRing();
          showToast('Rapor hatırlatması Haftalık Ajandaya eklendi');
        }
      }
    });

    document.getElementById('takasForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      await db.saveTakas({
        eczane: document.getElementById('tkEczane').value.trim(),
        ilac: document.getElementById('tkIlac').value.trim(),
        tur: document.getElementById('tkTur').value,
        tarih: document.getElementById('tkTarih').value || formatISODate(new Date()),
        not: document.getElementById('tkNot').value.trim(),
        tamamlandi: false
      });

      e.target.reset();
      document.getElementById('tkTarih').value = formatISODate(new Date());
      if (window.DefterimDatePicker) window.DefterimDatePicker.syncDisplay(document.getElementById('tkTarih'));
      renderSidebarBadges();
      renderTakaslar();
      showToast('Takas görevi eklendi');
    });

    document.getElementById('takasFilterPills').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-tk-filter]');
      if (!btn) return;
      state.takasFilter = btn.getAttribute('data-tk-filter');
      document.querySelectorAll('#takasFilterPills .seg-pill').forEach((p) => p.classList.toggle('active', p === btn));
      renderTakaslar();
    });

    document.getElementById('tkSearch').addEventListener('input', renderTakaslar);

    document.getElementById('takasTableBody').addEventListener('click', async (e) => {
      const statusBtn = e.target.closest('[data-tk-status]');
      if (statusBtn) {
        const updated = await db.cycleTakasStatus(statusBtn.getAttribute('data-tk-status'));
        renderSidebarBadges();
        renderTakaslar();
        if (updated) showToast(`Takas durumu: ${updated.status}`);
        return;
      }
      const toggleBtn = e.target.closest('[data-tk-toggle]');
      if (toggleBtn) {
        const updated = await db.toggleTakas(toggleBtn.getAttribute('data-tk-toggle'));
        renderSidebarBadges();
        renderTakaslar();
        if (updated) showToast(updated.tamamlandi ? 'Takas tamamlandı ✓' : 'Takas bekliyor durumuna alındı');
        return;
      }
      const delBtn = e.target.closest('[data-tk-del]');
      if (delBtn) {
        await db.deleteTakas(delBtn.getAttribute('data-tk-del'));
        renderSidebarBadges();
        renderTakaslar();
        showToast('Takas görevi silindi');
        return;
      }
      const promoteBtn = e.target.closest('[data-tk-promote]');
      if (promoteBtn) {
        const tk = db.cache.takaslar.find((t) => t.id === promoteBtn.getAttribute('data-tk-promote'));
        if (tk) {
          await db.saveTask({
            title: `Takas (${tk.tur}): ${tk.eczane} — ${tk.ilac}`,
            description: tk.not || '',
            date: tk.tarih || formatISODate(new Date()),
            category: 'work',
            priority: 'medium'
          });
          renderSidebarBadges();
          updateWeeklyProgressRing();
          showToast('Takas görevi Haftalık Ajandaya eklendi');
        }
      }
    });

    document.getElementById('haberForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      await db.saveHaber({
        isim: document.getElementById('hbIsim').value.trim(),
        tel: document.getElementById('hbTel').value.trim(),
        not: document.getElementById('hbNot').value.trim()
      });
      e.target.reset();
      renderSidebarBadges();
      renderHaberler();
      showToast('Kişi listeye eklendi');
    });

    document.getElementById('haberFilterPills').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-hb-filter]');
      if (!btn) return;
      state.haberFilter = btn.getAttribute('data-hb-filter');
      document.querySelectorAll('#haberFilterPills .seg-pill').forEach((p) => p.classList.toggle('active', p === btn));
      renderHaberler();
    });

    document.getElementById('hbSearch').addEventListener('input', renderHaberler);

    document.getElementById('haberTableBody').addEventListener('click', async (e) => {
      const statusBtn = e.target.closest('[data-hb-status]');
      if (statusBtn) {
        const updated = await db.cycleHaberStatus(statusBtn.getAttribute('data-hb-status'));
        renderSidebarBadges();
        renderHaberler();
        if (updated) showToast(`Durum: ${updated.status}`);
        return;
      }
      const toggleBtn = e.target.closest('[data-hb-toggle]');
      if (toggleBtn) {
        const updated = await db.toggleHaberDone(toggleBtn.getAttribute('data-hb-toggle'));
        renderSidebarBadges();
        renderHaberler();
        if (updated) showToast(updated.tamamlandi ? 'Haber verildi ✓' : 'Bekliyor durumuna alındı');
        return;
      }
      const delBtn = e.target.closest('[data-hb-del]');
      if (delBtn) {
        await db.deleteHaber(delBtn.getAttribute('data-hb-del'));
        renderSidebarBadges();
        renderHaberler();
        showToast('Kayıt silindi');
        return;
      }
      const promoteBtn = e.target.closest('[data-hb-promote]');
      if (promoteBtn) {
        const hb = db.getHaberList().find((h) => h.id === promoteBtn.getAttribute('data-hb-promote'));
        if (hb) {
          await db.saveTask({
            title: `Haber ver: ${hb.isim} (${hb.tel})`,
            description: hb.not || '',
            date: formatISODate(new Date()),
            category: 'work',
            priority: 'medium'
          });
          renderSidebarBadges();
          updateWeeklyProgressRing();
          showToast('Kayıt Haftalık Ajandaya eklendi');
        }
      }
    });

    document.getElementById('eczaneNotForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      await db.saveEczaneNot({
        baslik: document.getElementById('enBaslik').value.trim(),
        tarih: document.getElementById('enTarih').value || formatISODate(new Date()),
        icerik: document.getElementById('enIcerik').value.trim()
      });

      e.target.reset();
      document.getElementById('enTarih').value = formatISODate(new Date());
      if (window.DefterimDatePicker) {
        window.DefterimDatePicker.syncDisplay(document.getElementById('enTarih'));
      }
      renderPharmacyView();
      showToast('Eczane notu kaydedildi');
    });

    document.getElementById('enSearch').addEventListener('input', renderEczaneNotlar);

    document.getElementById('eczaneNotesGrid').addEventListener('click', async (e) => {
      const statusBtn = e.target.closest('[data-en-status]');
      if (statusBtn) {
        const updated = await db.cycleEczaneNotStatus(statusBtn.getAttribute('data-en-status'));
        renderPharmacyView();
        if (updated) showToast(`Not durumu: ${updated.status}`);
        return;
      }
      const delBtn = e.target.closest('[data-en-del]');
      if (delBtn) {
        await db.deleteEczaneNot(delBtn.getAttribute('data-en-del'));
        renderPharmacyView();
        showToast('Eczane notu silindi');
        return;
      }
      const promoteBtn = e.target.closest('[data-en-promote]');
      if (promoteBtn) {
        const note = db.cache.eczaneNotlar.find((n) => n.id === promoteBtn.getAttribute('data-en-promote'));
        if (note) {
          await db.saveTask({
            title: note.baslik,
            description: note.icerik,
            date: note.tarih || formatISODate(new Date()),
            category: 'work',
            priority: 'medium'
          });
          renderSidebarBadges();
          updateWeeklyProgressRing();
          showToast('Not Haftalık Ajandaya görev olarak eklendi');
        }
      }
    });

    /* ---------------- Not Defteri Etkileşimleri ---------------- */
    document.getElementById('newNoteInlineBtn').addEventListener('click', createNewNotePage);

    document.getElementById('noteFilterPills').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-note-filter]');
      if (!btn) return;
      state.noteFilter = btn.getAttribute('data-note-filter');
      document.querySelectorAll('#noteFilterPills .seg-pill').forEach((p) => p.classList.toggle('active', p === btn));
      renderNotebookList();
      renderActiveNoteEditor();
    });

    document.getElementById('notesListContainer').addEventListener('click', (e) => {
      const card = e.target.closest('[data-select-note]');
      if (!card) return;
      state.activeNoteId = card.getAttribute('data-select-note');
      renderNotebookList();
      renderActiveNoteEditor();
    });

    document.getElementById('noteTitleInput').addEventListener('input', (e) => {
      scheduleActiveNoteSave({ title: e.target.value });
    });

    document.getElementById('noteContentInput').addEventListener('input', (e) => {
      autoResizeNoteTextarea();
      scheduleActiveNoteSave({ content: e.target.value });
    });

    // Tablet Odak Modu
    const noteFocusModeBtn = document.getElementById('noteFocusModeBtn');
    if (noteFocusModeBtn) {
      noteFocusModeBtn.addEventListener('click', () => {
        state.noteFocusMode = !state.noteFocusMode;
        const layout = document.querySelector('.notebook-layout');
        if (layout) layout.classList.toggle('focus-mode', state.noteFocusMode);
        noteFocusModeBtn.classList.toggle('is-active', state.noteFocusMode);
        noteFocusModeBtn.textContent = state.noteFocusMode ? '⤢ Listeyi Göster' : '⛶ Odak';
        if (inkPadInstance && state.noteInkOpen) {
          requestAnimationFrame(() => inkPadInstance.resize());
        }
      });
    }

    // Tablet Kalem Alanı Aç / Kapat
    const noteInkToggleBtn = document.getElementById('noteInkToggleBtn');
    if (noteInkToggleBtn) {
      noteInkToggleBtn.addEventListener('click', () => {
        const note = db.cache.notes.find((n) => n.id === state.activeNoteId);
        if (!note) return;
        const section = document.getElementById('noteInkSection');
        const currentlyVisible = section && !section.classList.contains('ph-hidden');
        state.noteInkOpen = !currentlyVisible;
        if (section) section.classList.toggle('ph-hidden', !state.noteInkOpen);
        noteInkToggleBtn.classList.toggle('is-active', state.noteInkOpen);
        if (state.noteInkOpen && inkPadInstance) {
          requestAnimationFrame(() => {
            inkPadInstance.resize();
            section.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          });
        }
      });
    }

    // Tablet Hızlı Biçimlendirme & Yazı Boyutu Şeridi
    const noteQuickBar = document.getElementById('noteQuickBar');
    if (noteQuickBar) {
      noteQuickBar.addEventListener('click', (e) => {
        const contentInput = document.getElementById('noteContentInput');
        if (!contentInput || contentInput.disabled) return;

        const insertBtn = e.target.closest('[data-note-insert]');
        if (insertBtn) {
          const kind = insertBtn.getAttribute('data-note-insert');
          const now = new Date();
          let snippet = '';
          if (kind === 'bullet') snippet = '\n• ';
          else if (kind === 'check') snippet = '\n☐ ';
          else if (kind === 'date') snippet = `${now.getDate()} ${MONTHS_SHORT_TR[now.getMonth()]} ${now.getFullYear()} `;
          else if (kind === 'time') snippet = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} `;
          else if (kind === 'divider') snippet = '\n────────────────────\n';

          const start = contentInput.selectionStart || contentInput.value.length;
          const end = contentInput.selectionEnd || contentInput.value.length;
          const before = contentInput.value.slice(0, start);
          const after = contentInput.value.slice(end);
          contentInput.value = before + snippet + after;
          const cursor = start + snippet.length;
          contentInput.focus();
          contentInput.setSelectionRange(cursor, cursor);
          autoResizeNoteTextarea();
          scheduleActiveNoteSave({ content: contentInput.value });
          return;
        }

        const fontBtn = e.target.closest('[data-note-font]');
        if (fontBtn) {
          const dir = fontBtn.getAttribute('data-note-font');
          state.noteFontSize =
            dir === 'inc'
              ? Math.min(24, Math.round((state.noteFontSize + 1.5) * 10) / 10)
              : Math.max(13, Math.round((state.noteFontSize - 1.5) * 10) / 10);
          contentInput.style.fontSize = `${state.noteFontSize}px`;
          autoResizeNoteTextarea();
        }
      });
    }

    // Kalem Araç Çubuğu Olayları
    document.querySelectorAll('[data-ink-tool]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!inkPadInstance) return;
        const tool = btn.getAttribute('data-ink-tool');
        inkPadInstance.setTool(tool);
        document.querySelectorAll('[data-ink-tool]').forEach((b) => b.classList.toggle('active', b === btn));
      });
    });

    const inkColorSwatches = document.getElementById('inkColorSwatches');
    if (inkColorSwatches) {
      inkColorSwatches.addEventListener('click', (e) => {
        const dot = e.target.closest('[data-ink-color]');
        if (!dot || !inkPadInstance) return;
        inkPadInstance.setColor(dot.getAttribute('data-ink-color'));
        inkColorSwatches.querySelectorAll('.ink-color-dot').forEach((d) => d.classList.toggle('active', d === dot));
        if (document.getElementById('inkToolEraser').classList.contains('active')) {
          document.querySelectorAll('[data-ink-tool]').forEach((b) => {
            b.classList.toggle('active', b.getAttribute('data-ink-tool') === 'pen');
          });
        }
      });
    }

    const inkSizeBtns = document.getElementById('inkSizeBtns');
    if (inkSizeBtns) {
      inkSizeBtns.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-ink-size]');
        if (!btn || !inkPadInstance) return;
        inkPadInstance.setSize(btn.getAttribute('data-ink-size'));
        inkSizeBtns.querySelectorAll('.ink-size-btn').forEach((b) => b.classList.toggle('active', b === btn));
      });
    }

    const inkPalmToggle = document.getElementById('inkPalmToggle');
    if (inkPalmToggle) {
      inkPalmToggle.addEventListener('click', () => {
        if (!inkPadInstance) return;
        const next = !inkPadInstance.palmRejection;
        inkPadInstance.setPalmRejection(next);
        inkPalmToggle.classList.toggle('active', next);
        showToast(next ? 'Avuç içi engelleme açık (sadece kalem)' : 'Hem kalem hem dokunmatik açık');
      });
    }

    const inkUndoBtn = document.getElementById('inkUndoBtn');
    if (inkUndoBtn) {
      inkUndoBtn.addEventListener('click', () => {
        if (inkPadInstance) inkPadInstance.undo();
      });
    }

    const inkExpandBtn = document.getElementById('inkExpandBtn');
    if (inkExpandBtn) {
      inkExpandBtn.addEventListener('click', () => {
        if (inkPadInstance && inkPadInstance.expandHeight(180)) {
          showToast('Çizim sayfası genişletildi');
        }
      });
    }

    const inkClearBtn = document.getElementById('inkClearBtn');
    if (inkClearBtn) {
      inkClearBtn.addEventListener('click', () => {
        if (inkPadInstance && inkPadInstance.clear()) {
          showToast('Çizim alanı temizlendi');
        }
      });
    }

    document.getElementById('noteColorDots').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-note-color]');
      if (!btn || !state.activeNoteId) return;
      await updateActiveNoteImmediate({ color: btn.getAttribute('data-note-color') });
    });

    document.getElementById('paperStylePills').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-paper]');
      if (!btn || !state.activeNoteId) return;
      await updateActiveNoteImmediate({ paperStyle: btn.getAttribute('data-paper') });
    });

    document.getElementById('noteCategorySelect').addEventListener('change', async (e) => {
      if (!state.activeNoteId) return;
      await updateActiveNoteImmediate({ category: e.target.value });
    });

    document.getElementById('notePinBtn').addEventListener('click', async () => {
      const note = db.cache.notes.find((n) => n.id === state.activeNoteId);
      if (!note) return;
      await updateActiveNoteImmediate({ pinned: !note.pinned });
      showToast(note.pinned ? 'Sayfa üst sıraya sabitlendi' : 'Sabitleme kaldırıldı');
    });

    document.getElementById('noteDeleteBtn').addEventListener('click', async () => {
      if (!state.activeNoteId) return;
      await db.deleteNote(state.activeNoteId);
      state.activeNoteId = db.cache.notes[0] ? db.cache.notes[0].id : null;
      renderAll();
    updateLastActivityDisplay();
      showToast('Defter sayfası silindi');
    });

    const addNoteCheckItem = async () => {
      const note = db.cache.notes.find((n) => n.id === state.activeNoteId);
      const input = document.getElementById('noteCheckNewInput');
      const text = (input.value || '').trim();
      if (!note || !text) return;
      const list = Array.isArray(note.checklist) ? note.checklist.slice() : [];
      list.push({ id: uid('chk'), text, done: false });
      input.value = '';
      await updateActiveNoteImmediate({ checklist: list });
    };

    document.getElementById('noteCheckAddBtn').addEventListener('click', addNoteCheckItem);
    document.getElementById('noteCheckNewInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addNoteCheckItem();
      }
    });

    document.getElementById('noteChecklistItems').addEventListener('click', async (e) => {
      const note = db.cache.notes.find((n) => n.id === state.activeNoteId);
      if (!note || !Array.isArray(note.checklist)) return;

      const toggleBtn = e.target.closest('[data-note-chk-toggle]');
      if (toggleBtn) {
        const chkId = toggleBtn.getAttribute('data-note-chk-toggle');
        const list = note.checklist.map((item) =>
          item.id === chkId ? Object.assign({}, item, { done: !item.done }) : item
        );
        await updateActiveNoteImmediate({ checklist: list });
        return;
      }

      const delBtn = e.target.closest('[data-note-chk-del]');
      if (delBtn) {
        const chkId = delBtn.getAttribute('data-note-chk-del');
        const list = note.checklist.filter((item) => item.id !== chkId);
        await updateActiveNoteImmediate({ checklist: list });
        return;
      }

      const promoteBtn = e.target.closest('[data-note-chk-promote]');
      if (promoteBtn) {
        const chkId = promoteBtn.getAttribute('data-note-chk-promote');
        const item = note.checklist.find((i) => i.id === chkId);
        if (item) {
          await db.saveTask({
            title: item.text,
            description: `"${note.title || 'Not Defteri'}" sayfasından aktarıldı.`,
            date: formatISODate(new Date()),
            category: note.category || 'idea',
            priority: 'medium'
          });
          renderSidebarBadges();
          updateWeeklyProgressRing();
          showToast('Madde bugünün Haftalık Ajandasına eklendi');
        }
      }
    });

    // Modal Kapatma
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.getAttribute('data-close-modal')));
    });

    document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) backdrop.classList.remove('open');
      });
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        document.querySelectorAll('.modal-backdrop.open').forEach((m) => m.classList.remove('open'));
        closeMobileSidebar();
        closePinnedDrawer();
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        document.getElementById('globalSearchInput').focus();
      }
    });

    // Sabit Notlar / SUT Çekmecesi & Formlar
    document.getElementById('pinnedNotesBtn').addEventListener('click', openPinnedDrawer);
    document.getElementById('pinnedDrawerCloseBtn').addEventListener('click', closePinnedDrawer);
    document.getElementById('pinnedDrawerBackdrop').addEventListener('click', closePinnedDrawer);

    const bindMemoForm = (formId, inputId, markerId) => {
      const form = document.getElementById(formId);
      if (!form) return;
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const input = document.getElementById(inputId);
        const marker = document.getElementById(markerId).value || 'med';
        const text = (input.value || '').trim();
        if (!text) return;
        await db.savePinnedMemo({ text, marker });
        input.value = '';
        renderPinnedMemos();
        showToast('Sabit not eklendi');
      });
    };
    bindMemoForm('ribbonMemoForm', 'ribbonMemoInput', 'ribbonMemoMarker');
    bindMemoForm('drawerMemoForm', 'drawerMemoInput', 'drawerMemoMarker');

    const handleMemoListClick = async (e) => {
      const markerBtn = e.target.closest('[data-memo-marker]');
      if (markerBtn) {
        await db.cyclePinnedMemoMarker(markerBtn.getAttribute('data-memo-marker'));
        renderPinnedMemos();
        return;
      }
      const delBtn = e.target.closest('[data-memo-del]');
      if (delBtn) {
        await db.deletePinnedMemo(delBtn.getAttribute('data-memo-del'));
        renderPinnedMemos();
        showToast('Sabit not silindi');
      }
    };
    document.getElementById('ribbonMemoList').addEventListener('click', handleMemoListClick);
    document.getElementById('drawerMemoList').addEventListener('click', handleMemoListClick);
  }

  /* ---------------- Not Defteri Yardımcıları ---------------- */
  async function createNewNotePage() {
    const colors = ['cream', 'sage', 'blush', 'lavender', 'sky', 'butter'];
    const randomColor = colors[db.cache.notes.length % colors.length];
    const created = await db.saveNote({
      title: '',
      content: '',
      color: randomColor,
      paperStyle: 'lined',
      category: state.selectedCategory !== 'all' ? state.selectedCategory : 'idea',
      pinned: false,
      checklist: []
    });
    state.activeNoteId = created.id;
    if (state.activeView !== 'notebook') {
      switchView('notebook');
    } else {
      renderAll();
    updateLastActivityDisplay();
    }
    setTimeout(() => document.getElementById('noteTitleInput').focus(), 60);
  }

  function scheduleActiveNoteSave(patch) {
    const note = db.cache.notes.find((n) => n.id === state.activeNoteId);
    if (!note) return;
    Object.assign(note, patch, { updatedAt: new Date().toISOString() });
    updateNoteMetaCounts(note);
    renderNotebookList();

    clearTimeout(noteSaveDebounceTimer);
    noteSaveDebounceTimer = setTimeout(async () => {
      await db.saveNote(note);
    }, 320);
  }

  async function updateActiveNoteImmediate(patch) {
    const note = db.cache.notes.find((n) => n.id === state.activeNoteId);
    if (!note) return;
    Object.assign(note, patch);
    await db.saveNote(note);
    renderNotebookList();
    renderActiveNoteEditor();
  }

  document.addEventListener('DOMContentLoaded', bootstrap);
})();
