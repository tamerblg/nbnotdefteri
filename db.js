/* ==========================================================================
   Defterim — Sessiz Yerel Depolama (IndexedDB v2 + LocalStorage Yedekli)
   ========================================================================== */

(function (global) {
  const DB_NAME = 'DefterimPlannerDB';
  const DB_VERSION = 3;
  const MIRROR_KEY = 'defterim_db_mirror_v2';
  const LEGACY_MIRROR_KEY = 'defterim_db_mirror_v1';

  const DEFAULT_CATEGORIES = [
    { id: 'work', name: 'Eczane & İş', colorKey: 'sage', hex: '#638B78' },
    { id: 'personal', name: 'Kişisel', colorKey: 'blush', hex: '#C97C84' },
    { id: 'study', name: 'Okuma & Eğitim', colorKey: 'lavender', hex: '#7F74A8' },
    { id: 'health', name: 'Sağlık & Rutin', colorKey: 'sky', hex: '#5E92B0' },
    { id: 'idea', name: 'Fikir & Not', colorKey: 'butter', hex: '#C4923E' }
  ];

  function uid(prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }

  function formatISODate(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function getMondayOfDate(dateObj) {
    const d = new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate());
    const day = d.getDay(); // 0=Pazar, 1=Pazartesi...
    const diff = day === 0 ? -6 : 1 - day;
    d.setDate(d.getDate() + diff);
    return d;
  }

  function addDays(dateObj, days) {
    const d = new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate());
    d.setDate(d.getDate() + days);
    return d;
  }

  class DefterimDB {
    constructor() {
      this.db = null;
      this.activeUid = null;
      this.engine = 'IndexedDB';
      this.onSaveCallback = null;
      this._resetCacheToEmpty();
    }

    _getDBName() {
      return this.activeUid ? `${DB_NAME}_${this.activeUid}` : DB_NAME;
    }

    _getMirrorKey() {
      return this.activeUid ? `${MIRROR_KEY}_${this.activeUid}` : MIRROR_KEY;
    }

    _resetCacheToEmpty() {
      this.cache = {
        tasks: [],
        notes: [],
        habits: [],
        weeklyMeta: {},
        receteler: [],
        raporlar: [],
        eczaneNotlar: [],
        takaslar: [],
        settings: {
          theme: 'sage',
          categories: DEFAULT_CATEGORIES.slice(),
          seeded: false,
          pharmacySeeded: false,
          userModified: false,
          lastSavedAt: null
        }
      };
    }

    async ensureSeeded() {
      if (!this.cache.settings.seeded && this.cache.tasks.length === 0 && this.cache.notes.length === 0) {
        await this.seedWelcomeData();
      }
      if (
        !this.cache.settings.pharmacySeeded &&
        this.cache.receteler.length === 0 &&
        this.cache.raporlar.length === 0 &&
        this.cache.eczaneNotlar.length === 0
      ) {
        await this.seedPharmacySampleData();
      }
    }

    async init() {
      return this.switchAccount(null);
    }

    async switchAccount(uid, options) {
      const opts = options || {};
      const nextUid = uid ? String(uid) : null;

      if (this.db) {
        try {
          this.db.close();
        } catch (_) {}
        this.db = null;
      }

      this.activeUid = nextUid;
      this._resetCacheToEmpty();

      try {
        this.db = await this._openIndexedDB();
        this.engine = 'IndexedDB';
        await this._loadFromIndexedDB();
      } catch (err) {
        console.warn('IndexedDB kullanılamadı, LocalStorage motoruna geçiliyor:', err);
        this.engine = 'LocalStorage';
        this._loadFromMirror();
      }

      if (!this.cache.settings.categories || !this.cache.settings.categories.length) {
        this.cache.settings.categories = DEFAULT_CATEGORIES.slice();
      } else {
        const workCat = this.cache.settings.categories.find((c) => c.id === 'work');
        if (workCat && workCat.name === 'İş & Proje') {
          workCat.name = 'Eczane & İş';
          await this._putStore('settings', { key: 'categories', value: this.cache.settings.categories });
        }
      }

      if (!opts.skipSeed) {
        await this.ensureSeeded();
      }

      return this.cache;
    }

    async clearGuestData() {
      try {
        global.localStorage.removeItem(MIRROR_KEY);
        global.localStorage.removeItem(LEGACY_MIRROR_KEY);
        if (global.indexedDB && typeof global.indexedDB.deleteDatabase === 'function') {
          global.indexedDB.deleteDatabase(DB_NAME);
        }
      } catch (_) {}
    }

    _openIndexedDB() {
      return new Promise((resolve, reject) => {
        if (!global.indexedDB) {
          return reject(new Error('IndexedDB desteklenmiyor'));
        }
        const req = global.indexedDB.open(this._getDBName(), DB_VERSION);

        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains('tasks')) {
            const taskStore = db.createObjectStore('tasks', { keyPath: 'id' });
            taskStore.createIndex('date', 'date', { unique: false });
            taskStore.createIndex('category', 'category', { unique: false });
          }
          if (!db.objectStoreNames.contains('notes')) {
            db.createObjectStore('notes', { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains('habits')) {
            db.createObjectStore('habits', { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains('weeklyMeta')) {
            db.createObjectStore('weeklyMeta', { keyPath: 'weekKey' });
          }
          if (!db.objectStoreNames.contains('settings')) {
            db.createObjectStore('settings', { keyPath: 'key' });
          }
          if (!db.objectStoreNames.contains('receteler')) {
            db.createObjectStore('receteler', { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains('raporlar')) {
            db.createObjectStore('raporlar', { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains('eczaneNotlar')) {
            db.createObjectStore('eczaneNotlar', { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains('takaslar')) {
            db.createObjectStore('takaslar', { keyPath: 'id' });
          }
        };

        req.onsuccess = (e) => resolve(e.target.result);
        req.onerror = (e) => reject(e.target.error || new Error('IndexedDB açılamadı'));
      });
    }

    _getAllFromStore(storeName) {
      return new Promise((resolve, reject) => {
        if (!this.db || !this.db.objectStoreNames.contains(storeName)) {
          return resolve([]);
        }
        const tx = this.db.transaction(storeName, 'readonly');
        const store = tx.objectStore(storeName);
        const req = store.getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
    }

    async _loadFromIndexedDB() {
      const [tasks, notes, habits, weeklyArr, settingsArr, receteler, raporlar, eczaneNotlar, takaslar] = await Promise.all([
        this._getAllFromStore('tasks'),
        this._getAllFromStore('notes'),
        this._getAllFromStore('habits'),
        this._getAllFromStore('weeklyMeta'),
        this._getAllFromStore('settings'),
        this._getAllFromStore('receteler'),
        this._getAllFromStore('raporlar'),
        this._getAllFromStore('eczaneNotlar'),
        this._getAllFromStore('takaslar')
      ]);

      // Eğer IndexedDB tamamen boşsa ancak LocalStorage yedeği varsa oradan kurtar
      if (tasks.length === 0 && notes.length === 0 && settingsArr.length === 0) {
        const restored = this._loadFromMirror();
        if (restored) {
          await this._persistAllToIndexedDB();
          return;
        }
      }

      this.cache.tasks = tasks;
      this.cache.notes = notes;
      this.cache.habits = habits;
      this.cache.receteler = receteler;
      this.cache.raporlar = raporlar;
      this.cache.eczaneNotlar = eczaneNotlar;
      this.cache.takaslar = takaslar;

      const metaMap = {};
      weeklyArr.forEach((item) => {
        metaMap[item.weekKey] = item;
      });
      this.cache.weeklyMeta = metaMap;

      settingsArr.forEach((item) => {
        this.cache.settings[item.key] = item.value;
      });
    }

    _loadFromMirror() {
      try {
        const key = this._getMirrorKey();
        const raw =
          global.localStorage.getItem(key) ||
          (this.activeUid === null ? global.localStorage.getItem(LEGACY_MIRROR_KEY) : null);
        if (!raw) return false;
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          this.cache.tasks = Array.isArray(parsed.tasks) ? parsed.tasks : [];
          this.cache.notes = Array.isArray(parsed.notes) ? parsed.notes : [];
          this.cache.habits = Array.isArray(parsed.habits) ? parsed.habits : [];
          this.cache.receteler = Array.isArray(parsed.receteler) ? parsed.receteler : [];
          this.cache.raporlar = Array.isArray(parsed.raporlar) ? parsed.raporlar : [];
          this.cache.eczaneNotlar = Array.isArray(parsed.eczaneNotlar) ? parsed.eczaneNotlar : [];
          this.cache.takaslar = Array.isArray(parsed.takaslar) ? parsed.takaslar : [];
          this.cache.weeklyMeta = parsed.weeklyMeta || {};
          this.cache.settings = Object.assign({}, this.cache.settings, parsed.settings || {});
          return true;
        }
      } catch (e) {
        console.warn('LocalStorage yedeği okunamadı:', e);
      }
      return false;
    }

    _saveMirror() {
      try {
        this.cache.settings.lastSavedAt = new Date().toISOString();
        global.localStorage.setItem(this._getMirrorKey(), JSON.stringify(this.cache));
      } catch (e) {
        console.warn('LocalStorage yazma uyarısı:', e);
      }
    }

    async _putStore(storeName, record) {
      this.cache.settings.userModified = true;
      this._saveMirror();
      if (this.db && this.db.objectStoreNames.contains(storeName)) {
        const txStores = storeName === 'settings' || !this.db.objectStoreNames.contains('settings')
          ? [storeName]
          : [storeName, 'settings'];
        await new Promise((resolve, reject) => {
          const tx = this.db.transaction(txStores, 'readwrite');
          tx.objectStore(storeName).put(record);
          if (txStores.includes('settings') && storeName !== 'settings') {
            tx.objectStore('settings').put({ key: 'userModified', value: true });
          }
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      }
      this._notifySaved();
    }

    async _deleteStore(storeName, key) {
      this.cache.settings.userModified = true;
      this._saveMirror();
      if (this.db && this.db.objectStoreNames.contains(storeName)) {
        const txStores = storeName === 'settings' || !this.db.objectStoreNames.contains('settings')
          ? [storeName]
          : [storeName, 'settings'];
        await new Promise((resolve, reject) => {
          const tx = this.db.transaction(txStores, 'readwrite');
          tx.objectStore(storeName).delete(key);
          if (txStores.includes('settings') && storeName !== 'settings') {
            tx.objectStore('settings').put({ key: 'userModified', value: true });
          }
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      }
      this._notifySaved();
    }

    async _persistAllToIndexedDB(suppressCloudNotify) {
      this._saveMirror();
      if (!this.db) {
        if (!suppressCloudNotify) this._notifySaved();
        return;
      }
      const storeNames = ['tasks', 'notes', 'habits', 'weeklyMeta', 'settings', 'receteler', 'raporlar', 'eczaneNotlar', 'takaslar']
        .filter((name) => this.db.objectStoreNames.contains(name));

      await new Promise((resolve, reject) => {
        const tx = this.db.transaction(storeNames, 'readwrite');
        storeNames.forEach((s) => tx.objectStore(s).clear());

        if (storeNames.includes('tasks')) {
          const tStore = tx.objectStore('tasks');
          this.cache.tasks.forEach((t) => tStore.put(t));
        }
        if (storeNames.includes('notes')) {
          const nStore = tx.objectStore('notes');
          this.cache.notes.forEach((n) => nStore.put(n));
        }
        if (storeNames.includes('habits')) {
          const hStore = tx.objectStore('habits');
          this.cache.habits.forEach((h) => hStore.put(h));
        }
        if (storeNames.includes('weeklyMeta')) {
          const wStore = tx.objectStore('weeklyMeta');
          Object.values(this.cache.weeklyMeta).forEach((w) => wStore.put(w));
        }
        if (storeNames.includes('settings')) {
          const sStore = tx.objectStore('settings');
          Object.entries(this.cache.settings).forEach(([key, value]) => sStore.put({ key, value }));
        }
        if (storeNames.includes('receteler')) {
          const rStore = tx.objectStore('receteler');
          this.cache.receteler.forEach((r) => rStore.put(r));
        }
        if (storeNames.includes('raporlar')) {
          const rpStore = tx.objectStore('raporlar');
          this.cache.raporlar.forEach((rp) => rpStore.put(rp));
        }
        if (storeNames.includes('eczaneNotlar')) {
          const enStore = tx.objectStore('eczaneNotlar');
          this.cache.eczaneNotlar.forEach((en) => enStore.put(en));
        }
        if (storeNames.includes('takaslar')) {
          const tkStore = tx.objectStore('takaslar');
          this.cache.takaslar.forEach((tk) => tkStore.put(tk));
        }

        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      if (!suppressCloudNotify) this._notifySaved();
    }

    _notifySaved() {
      if (typeof this.onSaveCallback === 'function') {
        this.onSaveCallback();
      }
    }

    /* ---------------- Görevler (Tasks CRUD) ---------------- */
    async saveTask(taskInput) {
      const now = new Date().toISOString();
      const idx = this.cache.tasks.findIndex((t) => t.id === taskInput.id);
      let record;

      if (idx >= 0) {
        const prev = this.cache.tasks[idx];
        const nextDate = taskInput.date !== undefined ? (taskInput.date || '') : (prev.date || '');
        const prevDate = prev.date || '';
        const transferMeta =
          prevDate !== nextDate
            ? { movedFrom: prevDate, movedTo: nextDate, movedAt: now }
            : {};
        const nextCompleted = taskInput.completed !== undefined ? Boolean(taskInput.completed) : Boolean(prev.completed);
        const nextStatus = taskInput.status || (nextCompleted ? 'Yapıldı' : (prev.status === 'Yapılmadı' ? 'Yapılmadı' : 'Bekliyor'));
        record = Object.assign({}, prev, taskInput, transferMeta, {
          date: nextDate,
          completed: nextStatus === 'Yapıldı',
          status: nextStatus,
          updatedAt: now
        });
        this.cache.tasks[idx] = record;
      } else {
        const completed = Boolean(taskInput.completed);
        record = {
          id: taskInput.id || uid('task'),
          title: (taskInput.title || '').trim(),
          description: (taskInput.description || '').trim(),
          date: taskInput.date || '',
          time: taskInput.time || '',
          completed,
          status: taskInput.status || (completed ? 'Yapıldı' : 'Bekliyor'),
          priority: taskInput.priority || 'medium',
          marker: taskInput.marker || '',
          category: taskInput.category || 'personal',
          order: typeof taskInput.order === 'number' ? taskInput.order : Date.now(),
          createdAt: now,
          updatedAt: now
        };
        this.cache.tasks.push(record);
      }

      await this._putStore('tasks', record);
      return record;
    }

    async toggleTask(taskId) {
      const task = this.cache.tasks.find((t) => t.id === taskId);
      if (!task) return null;
      task.completed = !task.completed;
      task.status = task.completed ? 'Yapıldı' : 'Bekliyor';
      task.updatedAt = new Date().toISOString();
      await this._putStore('tasks', task);
      return task;
    }

    async cycleTaskStatus(taskId) {
      const task = this.cache.tasks.find((t) => t.id === taskId);
      if (!task) return null;
      const cur = task.status || (task.completed ? 'Yapıldı' : 'Bekliyor');
      const order = ['Bekliyor', 'Yapıldı', 'Yapılmadı'];
      task.status = order[(order.indexOf(cur) + 1) % order.length];
      task.completed = task.status === 'Yapıldı';
      task.updatedAt = new Date().toISOString();
      await this._putStore('tasks', task);
      return task;
    }

    async moveTaskToDate(taskId, newDate) {
      const task = this.cache.tasks.find((t) => t.id === taskId);
      if (!task) return null;
      const prevDate = task.date || '';
      const nextDate = newDate || '';
      if (prevDate !== nextDate) {
        task.movedFrom = prevDate;
        task.movedTo = nextDate;
        task.movedAt = new Date().toISOString();
      }
      task.date = nextDate;
      task.updatedAt = new Date().toISOString();
      await this._putStore('tasks', task);
      return task;
    }

    async deleteTask(taskId) {
      this.cache.tasks = this.cache.tasks.filter((t) => t.id !== taskId);
      await this._deleteStore('tasks', taskId);
    }

    async cycleTaskMarker(taskId) {
      const task = this.cache.tasks.find((t) => t.id === taskId);
      if (!task) return null;
      const order = ['', 'urgent', 'star', 'warn', 'pin', 'med'];
      const cur = task.marker || '';
      task.marker = order[(order.indexOf(cur) + 1) % order.length];
      task.updatedAt = new Date().toISOString();
      await this._putStore('tasks', task);
      return task;
    }

    /* ---------------- Sabit Notlar / SUT (Haftadan Bağımsız) ---------------- */
    getPinnedMemos() {
      return Array.isArray(this.cache.settings.pinnedMemos) ? this.cache.settings.pinnedMemos : [];
    }

    async savePinnedMemo(input) {
      const list = this.getPinnedMemos().slice();
      const now = new Date().toISOString();
      const record = {
        id: input.id || uid('memo'),
        text: (input.text || '').trim(),
        marker: input.marker || 'med',
        updatedAt: now
      };
      if (!record.text) return null;
      const idx = list.findIndex((m) => m.id === record.id);
      if (idx >= 0) list[idx] = record;
      else list.unshift(record);
      await this.saveSetting('pinnedMemos', list);
      return record;
    }

    async cyclePinnedMemoMarker(id) {
      const list = this.getPinnedMemos().slice();
      const item = list.find((m) => m.id === id);
      if (!item) return null;
      const order = ['med', 'urgent', 'star', 'warn', 'pin'];
      item.marker = order[(order.indexOf(item.marker || 'med') + 1) % order.length];
      item.updatedAt = new Date().toISOString();
      await this.saveSetting('pinnedMemos', list);
      return item;
    }

    async deletePinnedMemo(id) {
      const list = this.getPinnedMemos().filter((m) => m.id !== id);
      await this.saveSetting('pinnedMemos', list);
    }

    /* ---------------- Not Defteri (Notes CRUD) ---------------- */
    async saveNote(noteInput) {
      const now = new Date().toISOString();
      const idx = this.cache.notes.findIndex((n) => n.id === noteInput.id);
      let record;

      if (idx >= 0) {
        record = Object.assign({}, this.cache.notes[idx], noteInput, { updatedAt: now });
        this.cache.notes[idx] = record;
      } else {
        record = {
          id: noteInput.id || uid('note'),
          title: noteInput.title !== undefined ? noteInput.title : 'Yeni Not Sayfası',
          content: noteInput.content || '',
          color: noteInput.color || 'cream',
          paperStyle: noteInput.paperStyle || 'lined',
          category: noteInput.category || 'idea',
          pinned: Boolean(noteInput.pinned),
          checklist: Array.isArray(noteInput.checklist) ? noteInput.checklist : [],
          inkStrokes: Array.isArray(noteInput.inkStrokes) ? noteInput.inkStrokes : [],
          inkHeight: typeof noteInput.inkHeight === 'number' ? noteInput.inkHeight : 320,
          createdAt: now,
          updatedAt: now
        };
        this.cache.notes.unshift(record);
      }

      await this._putStore('notes', record);
      return record;
    }

    async deleteNote(noteId) {
      this.cache.notes = this.cache.notes.filter((n) => n.id !== noteId);
      await this._deleteStore('notes', noteId);
    }

    /* ---------------- Eczane: Reçeteler CRUD ---------------- */
    async saveRecete(input) {
      const now = new Date().toISOString();
      const idx = this.cache.receteler.findIndex((r) => r.id === input.id);
      let record;
      const ucretDurum = input.ucretDurum === 'Alındı' ? 'Alındı' : 'Alınmadı';
      const ucretTutar = ucretDurum === 'Alındı' ? (Number(input.ucretTutar) || 0) : 0;

      if (idx >= 0) {
        record = Object.assign({}, this.cache.receteler[idx], input, {
          ucretDurum,
          ucretTutar,
          tarih: input.tarih !== undefined ? input.tarih : (this.cache.receteler[idx].tarih || formatISODate(new Date())),
          updatedAt: now
        });
        this.cache.receteler[idx] = record;
      } else {
        record = {
          id: input.id || uid('rec'),
          hasta: (input.hasta || '').trim(),
          no: (input.no || '').trim(),
          kurum: input.kurum || 'SGK',
          tarih: input.tarih || formatISODate(new Date()),
          durum: input.durum || 'Bekliyor',
          ucretDurum,
          ucretTutar,
          not: (input.not || '').trim(),
          createdAt: now,
          updatedAt: now
        };
        this.cache.receteler.unshift(record);
      }

      await this._putStore('receteler', record);
      return record;
    }

    async toggleReceteDone(id) {
      const item = this.cache.receteler.find((r) => r.id === id);
      if (!item) return null;
      item.durum = item.durum === 'Girildi' ? 'Bekliyor' : 'Girildi';
      item.updatedAt = new Date().toISOString();
      await this._putStore('receteler', item);
      return item;
    }

    async cycleReceteStatus(id) {
      const item = this.cache.receteler.find((r) => r.id === id);
      if (!item) return null;
      const order = ['Bekliyor', 'Girildi', 'İptal'];
      const curIdx = order.indexOf(item.durum);
      item.durum = order[(curIdx + 1) % order.length];
      item.updatedAt = new Date().toISOString();
      await this._putStore('receteler', item);
      return item;
    }

    async deleteRecete(id) {
      this.cache.receteler = this.cache.receteler.filter((r) => r.id !== id);
      await this._deleteStore('receteler', id);
    }

    /* ---------------- Eczane: Rapor Kontrol CRUD ---------------- */
    async saveRapor(input) {
      const now = new Date().toISOString();
      const idx = this.cache.raporlar.findIndex((r) => r.id === input.id);
      let record;

      if (idx >= 0) {
        record = Object.assign({}, this.cache.raporlar[idx], input, { updatedAt: now });
        this.cache.raporlar[idx] = record;
      } else {
        record = {
          id: input.id || uid('rap'),
          hasta: (input.hasta || '').trim(),
          grup: input.grup || 'A Grubu',
          not: (input.not || '').trim(),
          kontrolEdildi: Boolean(input.kontrolEdildi),
          createdAt: now,
          updatedAt: now
        };
        this.cache.raporlar.unshift(record);
      }

      await this._putStore('raporlar', record);
      return record;
    }

    async toggleRaporKontrol(id) {
      const item = this.cache.raporlar.find((r) => r.id === id);
      if (!item) return null;
      item.kontrolEdildi = !item.kontrolEdildi;
      item.updatedAt = new Date().toISOString();
      await this._putStore('raporlar', item);
      return item;
    }

    async deleteRapor(id) {
      this.cache.raporlar = this.cache.raporlar.filter((r) => r.id !== id);
      await this._deleteStore('raporlar', id);
    }

    /* ---------------- Eczane: Takas Görevleri CRUD ---------------- */
    async saveTakas(input) {
      const now = new Date().toISOString();
      const idx = this.cache.takaslar.findIndex((t) => t.id === input.id);
      let record;

      if (idx >= 0) {
        record = Object.assign({}, this.cache.takaslar[idx], input, { updatedAt: now });
        this.cache.takaslar[idx] = record;
      } else {
        record = {
          id: input.id || uid('tks'),
          eczane: (input.eczane || '').trim(),
          ilac: (input.ilac || '').trim(),
          tur: input.tur === 'Verilecek' ? 'Verilecek' : 'Alınacak',
          tarih: input.tarih || formatISODate(new Date()),
          not: (input.not || '').trim(),
          tamamlandi: Boolean(input.tamamlandi),
          createdAt: now,
          updatedAt: now
        };
        this.cache.takaslar.unshift(record);
      }

      await this._putStore('takaslar', record);
      return record;
    }

    async toggleTakas(id) {
      const item = this.cache.takaslar.find((t) => t.id === id);
      if (!item) return null;
      item.tamamlandi = !item.tamamlandi;
      item.status = item.tamamlandi ? 'Yapıldı' : 'Bekliyor';
      item.updatedAt = new Date().toISOString();
      await this._putStore('takaslar', item);
      return item;
    }

    async cycleTakasStatus(id) {
      const item = this.cache.takaslar.find((t) => t.id === id);
      if (!item) return null;
      const cur = item.status || (item.tamamlandi ? 'Yapıldı' : 'Bekliyor');
      const order = ['Bekliyor', 'Yapıldı', 'Yapılmadı'];
      item.status = order[(order.indexOf(cur) + 1) % order.length];
      item.tamamlandi = item.status === 'Yapıldı';
      item.updatedAt = new Date().toISOString();
      await this._putStore('takaslar', item);
      return item;
    }

    async deleteTakas(id) {
      this.cache.takaslar = this.cache.takaslar.filter((t) => t.id !== id);
      await this._deleteStore('takaslar', id);
    }

    /* ---------------- Eczane: Haber Verilecekler (Ayarlar İçinde Otomatik Senkron) ---------------- */
    getHaberList() {
      return Array.isArray(this.cache.settings.haberVerilecekler)
        ? this.cache.settings.haberVerilecekler
        : [];
    }

    async saveHaber(input) {
      const list = this.getHaberList().slice();
      const now = new Date().toISOString();
      const idx = list.findIndex((h) => h.id === input.id);
      let record;

      if (idx >= 0) {
        record = Object.assign({}, list[idx], input, { updatedAt: now });
        list[idx] = record;
      } else {
        const status = input.status || 'Bekliyor';
        record = {
          id: input.id || uid('hbr'),
          isim: (input.isim || '').trim(),
          tel: (input.tel || '').trim(),
          not: (input.not || '').trim(),
          status,
          tamamlandi: status === 'Haber Verildi',
          createdAt: now,
          updatedAt: now
        };
        list.unshift(record);
      }

      await this.saveSetting('haberVerilecekler', list);
      return record;
    }

    async toggleHaberDone(id) {
      const list = this.getHaberList().slice();
      const item = list.find((h) => h.id === id);
      if (!item) return null;
      const nextDone = !item.tamamlandi;
      item.tamamlandi = nextDone;
      item.status = nextDone ? 'Haber Verildi' : 'Bekliyor';
      item.updatedAt = new Date().toISOString();
      await this.saveSetting('haberVerilecekler', list);
      return item;
    }

    async cycleHaberStatus(id) {
      const list = this.getHaberList().slice();
      const item = list.find((h) => h.id === id);
      if (!item) return null;
      const cur = item.status || (item.tamamlandi ? 'Haber Verildi' : 'Bekliyor');
      const order = ['Bekliyor', 'Haber Verildi', 'Ulaşılamadı'];
      item.status = order[(order.indexOf(cur) + 1) % order.length];
      item.tamamlandi = item.status === 'Haber Verildi';
      item.updatedAt = new Date().toISOString();
      await this.saveSetting('haberVerilecekler', list);
      return item;
    }

    async deleteHaber(id) {
      const list = this.getHaberList().filter((h) => h.id !== id);
      await this.saveSetting('haberVerilecekler', list);
    }

    /* ---------------- Eczane: Gün & Devir Notları CRUD ---------------- */
    async saveEczaneNot(input) {
      const now = new Date().toISOString();
      const idx = this.cache.eczaneNotlar.findIndex((n) => n.id === input.id);
      let record;

      if (idx >= 0) {
        record = Object.assign({}, this.cache.eczaneNotlar[idx], input, { updatedAt: now });
        this.cache.eczaneNotlar[idx] = record;
      } else {
        record = {
          id: input.id || uid('enot'),
          baslik: (input.baslik || '').trim(),
          tarih: input.tarih || formatISODate(new Date()),
          icerik: (input.icerik || '').trim(),
          status: input.status || 'Bekliyor',
          createdAt: now,
          updatedAt: now
        };
        this.cache.eczaneNotlar.unshift(record);
      }

      await this._putStore('eczaneNotlar', record);
      return record;
    }

    async cycleEczaneNotStatus(id) {
      const item = this.cache.eczaneNotlar.find((n) => n.id === id);
      if (!item) return null;
      const cur = item.status || 'Bekliyor';
      const order = ['Bekliyor', 'Yapıldı', 'Yapılmadı'];
      item.status = order[(order.indexOf(cur) + 1) % order.length];
      item.updatedAt = new Date().toISOString();
      await this._putStore('eczaneNotlar', item);
      return item;
    }

    async deleteEczaneNot(id) {
      this.cache.eczaneNotlar = this.cache.eczaneNotlar.filter((n) => n.id !== id);
      await this._deleteStore('eczaneNotlar', id);
    }

    /* ---------------- Alışkanlıklar & Haftalık Odak ---------------- */
    async saveHabit(title) {
      const record = {
        id: uid('habit'),
        title: title.trim(),
        logs: {},
        createdAt: new Date().toISOString()
      };
      this.cache.habits.push(record);
      await this._putStore('habits', record);
      return record;
    }

    async toggleHabitDay(habitId, isoDate) {
      const habit = this.cache.habits.find((h) => h.id === habitId);
      if (!habit) return null;
      if (!habit.logs) habit.logs = {};
      if (habit.logs[isoDate]) {
        delete habit.logs[isoDate];
      } else {
        habit.logs[isoDate] = true;
      }
      await this._putStore('habits', habit);
      return habit;
    }

    async deleteHabit(habitId) {
      this.cache.habits = this.cache.habits.filter((h) => h.id !== habitId);
      await this._deleteStore('habits', habitId);
    }

    async saveWeeklyFocus(weekKey, focusGoal) {
      const record = {
        weekKey,
        focusGoal,
        updatedAt: new Date().toISOString()
      };
      this.cache.weeklyMeta[weekKey] = record;
      await this._putStore('weeklyMeta', record);
      return record;
    }

    async saveSetting(key, value) {
      this.cache.settings[key] = value;
      await this._putStore('settings', { key, value });
    }

    /* ---------------- İlk Kurulum Örnek Verileri ---------------- */
    async seedWelcomeData() {
      const today = new Date();
      const monday = getMondayOfDate(today);
      const todayISO = formatISODate(today);
      const monISO = formatISODate(monday);
      const tueISO = formatISODate(addDays(monday, 1));
      const wedISO = formatISODate(addDays(monday, 2));
      const thuISO = formatISODate(addDays(monday, 3));
      const friISO = formatISODate(addDays(monday, 4));
      const satISO = formatISODate(addDays(monday, 5));
      const now = new Date().toISOString();

      this.cache.tasks = [
        {
          id: uid('task'),
          title: 'Haftalık öncelikleri ve hedefleri gözden geçir',
          description: 'Bu hafta tamamlanması gereken en önemli 3 çıktıyı netleştir.',
          date: monISO,
          time: '09:30',
          completed: true,
          priority: 'high',
          category: 'work',
          order: 1,
          createdAt: now,
          updatedAt: now
        },
        {
          id: uid('task'),
          title: 'Depo siparişi ve eksik ilaç kontrolü',
          description: 'Eczane panelindeki devir notlarını kontrol ederek sipariş geç.',
          date: todayISO,
          time: '11:00',
          completed: false,
          priority: 'high',
          category: 'work',
          order: 2,
          createdAt: now,
          updatedAt: now
        },
        {
          id: uid('task'),
          title: '30 dakika açık havada yürüyüş',
          description: 'Öğle molasında veya akşamüstü kısa mola.',
          date: todayISO,
          time: '17:30',
          completed: false,
          priority: 'medium',
          category: 'health',
          order: 3,
          createdAt: now,
          updatedAt: now
        },
        {
          id: uid('task'),
          title: 'Kitap okuma seansı (en az 25 sayfa)',
          description: 'Sessiz modda odaklanarak okuma.',
          date: tueISO === todayISO ? wedISO : tueISO,
          time: '21:00',
          completed: false,
          priority: 'low',
          category: 'study',
          order: 4,
          createdAt: now,
          updatedAt: now
        },
        {
          id: uid('task'),
          title: 'Aylık bütçe ve abonelik kontrolü',
          description: 'Gereksiz abonelikleri gözden geçir.',
          date: thuISO,
          time: '14:00',
          completed: false,
          priority: 'medium',
          category: 'personal',
          order: 5,
          createdAt: now,
          updatedAt: now
        },
        {
          id: uid('task'),
          title: 'Hafta sonu için kısa değerlendirme & dinlenme planı',
          description: 'Gelecek haftaya temiz bir başlangıç hazırlığı.',
          date: friISO,
          time: '16:30',
          completed: false,
          priority: 'medium',
          category: 'personal',
          order: 6,
          createdAt: now,
          updatedAt: now
        },
        {
          id: uid('task'),
          title: 'Ev & çalışma masası sadeleştirmesi',
          description: 'Hafta sonu ferah çalışma alanı düzeni.',
          date: satISO,
          time: '11:30',
          completed: false,
          priority: 'low',
          category: 'personal',
          order: 7,
          createdAt: now,
          updatedAt: now
        },
        {
          id: uid('task'),
          title: 'Yeni fikirler için ilham panosu hazırla',
          description: 'Tarihi henüz belli değil; uygun bir güne sürükleyip bırakabilirsin.',
          date: '',
          time: '',
          completed: false,
          priority: 'low',
          category: 'idea',
          order: 8,
          createdAt: now,
          updatedAt: now
        }
      ];

      this.cache.notes = [
        {
          id: uid('note'),
          title: 'Defterim Kullanım Rehberi',
          content:
            'Hoş geldin! Defterim ile haftalık planını, eczane takip işlemlerini ve kişisel notlarını tek bir sade arayüzde yönetebilirsin.\n\n' +
            '• Tüm değişikliklerin tarayıcında otomatik olarak saklanır.\n' +
            '• Haftalık Ajanda görünümünde görevleri günler arasında sürükleyip bırakabilirsin.\n' +
            '• Eczane • İş & Proje sekmesinden reçete, rapor ve gün/devir notlarını kolayca takip edebilirsin.',
          color: 'sage',
          paperStyle: 'lined',
          category: 'idea',
          pinned: true,
          checklist: [
            { id: uid('chk'), text: 'Bu haftanın ana odağını üst banda yaz', done: true },
            { id: uid('chk'), text: 'Sol alttan favori soft renk paletini dene', done: false },
            { id: uid('chk'), text: 'Eczane panelindeki bekleyen reçeteleri kontrol et', done: false }
          ],
          createdAt: now,
          updatedAt: now
        },
        {
          id: uid('note'),
          title: 'Proje & Yaratıcı Fikirler',
          content:
            'Aklıma gelen taze fikirleri ve mesleki notları burada tutabilirim.\n' +
            'Üstteki araç çubuğundan kağıt dokusunu Çizgili, Noktalı veya Düz olarak değiştirebilir, her sayfaya farklı bir pastel renk verebilirsin.',
          color: 'butter',
          paperStyle: 'dotted',
          category: 'work',
          pinned: false,
          checklist: [
            { id: uid('chk'), text: 'Eczane vitrin düzeni notlarını güncelle', done: false }
          ],
          createdAt: now,
          updatedAt: now
        },
        {
          id: uid('note'),
          title: 'Okuma & Eğitim Listesi',
          content: 'Bu ay vakit ayırmak istediğim kitaplar, mesleki yayınlar ve makaleler.',
          color: 'lavender',
          paperStyle: 'lined',
          category: 'study',
          pinned: false,
          checklist: [
            { id: uid('chk'), text: 'Atomik Alışkanlıklar — Bölüm notları', done: true },
            { id: uid('chk'), text: 'Güncel farmakoterapi bültenini incele', done: false }
          ],
          createdAt: now,
          updatedAt: now
        }
      ];

      this.cache.habits = [
        { id: uid('habit'), title: '2L Su İç', logs: { [monISO]: true, [todayISO]: true }, createdAt: now },
        { id: uid('habit'), title: '25 dk Okuma', logs: { [monISO]: true }, createdAt: now },
        { id: uid('habit'), title: 'Günlük Plan Kontrolü', logs: { [monISO]: true, [todayISO]: true }, createdAt: now }
      ];

      this.cache.weeklyMeta[monISO] = {
        weekKey: monISO,
        focusGoal: 'Sade, odaklı ve dengeli bir hafta geçirmek ✨',
        updatedAt: now
      };

      this.cache.settings.seeded = true;
      await this._persistAllToIndexedDB();
    }

    async seedPharmacySampleData() {
      const today = new Date();
      const todayISO = formatISODate(today);
      const tomorrowISO = formatISODate(addDays(today, 1));
      const now = new Date().toISOString();

      this.cache.receteler = [
        {
          id: uid('rec'),
          hasta: 'Ahmet Yılmaz',
          no: '2A8F9K1',
          kurum: 'SGK',
          tarih: tomorrowISO,
          durum: 'Bekliyor',
          ucretDurum: 'Alındı',
          ucretTutar: 150,
          not: 'Medula sistem hatası nedeniyle yarın tekrar girilecek.',
          createdAt: now,
          updatedAt: now
        },
        {
          id: uid('rec'),
          hasta: 'Zeynep Kaya',
          no: '4M7P2X9',
          kurum: 'Özel Sigorta',
          tarih: todayISO,
          durum: 'Girildi',
          ucretDurum: 'Alınmadı',
          ucretTutar: 0,
          not: 'Provizyon onayı alındı, teslim edildi.',
          createdAt: now,
          updatedAt: now
        }
      ];

      this.cache.raporlar = [
        {
          id: uid('rap'),
          hasta: 'Ayşe Demir',
          grup: 'A Grubu',
          not: 'Hasta telefonla aranıp hatırlatma yapılacak.',
          kontrolEdildi: false,
          createdAt: now,
          updatedAt: now
        },
        {
          id: uid('rap'),
          hasta: 'Mehmet Öz',
          grup: 'C Grubu',
          not: 'Kontrol muayenesi sonrası yenilenecek.',
          kontrolEdildi: false,
          createdAt: now,
          updatedAt: now
        }
      ];

      this.cache.takaslar = [
        {
          id: uid('tks'),
          eczane: 'Merkez Eczanesi',
          ilac: 'Augmentin 1000 mg (2 kutu)',
          tur: 'Alınacak',
          tarih: todayISO,
          not: 'Öğleden sonra kurye ile alınacak.',
          tamamlandi: false,
          createdAt: now,
          updatedAt: now
        }
      ];

      this.cache.eczaneNotlar = [
        {
          id: uid('enot'),
          baslik: 'Akşam Nöbet Teslimi & Depo Hatırlatması',
          tarih: todayISO,
          icerik: 'Soğuk zincir dolap sıcaklığı kontrol edildi (4°C). Sabah depo siparişinde pediatrik antibiyotik stoğu gözden geçirilecek.',
          createdAt: now,
          updatedAt: now
        }
      ];

      this.cache.settings.pharmacySeeded = true;
      await this._persistAllToIndexedDB();
    }

    /* ---------------- Bulut Senkronizasyon (Firebase Firestore) ---------------- */
    exportCloudState() {
      return {
        schemaVersion: 2,
        userModified: Boolean(this.cache.settings.userModified),
        updatedAt: this.cache.settings.lastSavedAt || new Date().toISOString(),
        data: this.cache
      };
    }

    async applyCloudState(payload) {
      const source = payload && payload.data ? payload.data : payload;
      if (!source || typeof source !== 'object') {
        throw new Error('Geçersiz bulut verisi');
      }

      this.cache.tasks = Array.isArray(source.tasks) ? source.tasks : [];
      this.cache.notes = Array.isArray(source.notes) ? source.notes : [];
      this.cache.habits = Array.isArray(source.habits) ? source.habits : [];
      this.cache.receteler = Array.isArray(source.receteler) ? source.receteler : [];
      this.cache.raporlar = Array.isArray(source.raporlar) ? source.raporlar : [];
      this.cache.eczaneNotlar = Array.isArray(source.eczaneNotlar) ? source.eczaneNotlar : [];
      this.cache.takaslar = Array.isArray(source.takaslar) ? source.takaslar : [];
      this.cache.weeklyMeta = source.weeklyMeta && typeof source.weeklyMeta === 'object' ? source.weeklyMeta : {};
      this.cache.settings = Object.assign({}, this.cache.settings, source.settings || {}, {
        seeded: true,
        pharmacySeeded: true,
        userModified: true,
        lastSavedAt: (payload && payload.updatedAt) || (source.settings && source.settings.lastSavedAt) || new Date().toISOString()
      });

      if (!this.cache.settings.categories || !this.cache.settings.categories.length) {
        this.cache.settings.categories = DEFAULT_CATEGORIES.slice();
      }

      // Buluttan uygularken tekrar otomatik bulut yazma döngüsüne girmemek için suppressCloudNotify = true
      const savedTs = this.cache.settings.lastSavedAt;
      await this._persistAllToIndexedDB(true);
      this.cache.settings.lastSavedAt = savedTs;
      try {
        global.localStorage.setItem(this._getMirrorKey(), JSON.stringify(this.cache));
      } catch (_) {}
      return this.cache;
    }
  }

  global.DefterimUtils = {
    uid,
    formatISODate,
    getMondayOfDate,
    addDays
  };
  global.plannerDB = new DefterimDB();
})(window);
