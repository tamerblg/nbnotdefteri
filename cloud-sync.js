/* ==========================================================================
   Defterim — Firebase Authentication (Google) & Cloud Firestore Senkronizasyon
   Kullanıcının kendi Firebase hesabı altında tüm cihazlarda anlık senkronize
   çalışır; geçmiş silinse veya başka cihazdan girilse bile veriler korunur.
   ========================================================================== */

(function (global) {
  const FIREBASE_CONFIG = {
    apiKey: 'AIzaSyDWOQ7bsub-yfQL-_15RWsGxslJFcNe6-0',
    authDomain: 'nbdefter.firebaseapp.com',
    projectId: 'nbdefter',
    storageBucket: 'nbdefter.firebasestorage.app',
    messagingSenderId: '973084877740',
    appId: '1:973084877740:web:5ad9136866bafa7b309009',
    measurementId: 'G-3T03Q1563Z'
  };

  function mapFirebaseError(err) {
    const code = (err && err.code) || '';
    switch (code) {
      case 'auth/unauthorized-domain':
        return 'Bu alan adı Firebase Authentication → Authorized domains listesinde ekli değil.';
      case 'auth/operation-not-allowed':
        return 'Firebase Console → Authentication → Sign-in method bölümünden Google girişini açın.';
      case 'auth/popup-closed-by-user':
      case 'auth/cancelled-popup-request':
        return 'Giriş penceresi kapatıldı.';
      case 'auth/network-request-failed':
        return 'İnternet bağlantısı kurulamadı.';
      case 'permission-denied':
        return 'Firestore erişim izni yok. Firestore güvenlik kurallarını kontrol edin.';
      case 'failed-precondition':
      case 'unavailable':
        return 'Firestore henüz hazır değil veya çevrimdışı.';
      default:
        return (err && err.message) || 'Google girişi sırasında bir hata oluştu.';
    }
  }

  class DefterimFirebaseSync {
    constructor() {
      this.app = null;
      this.auth = null;
      this.firestore = null;
      this.analytics = null;
      this.initialized = false;
      this.user = null;
      this.syncing = false;
      this.lastSyncedAt = null;
      this.lastPushedAt = '';
      this.error = null;
      this.pushTimer = null;
      this.unsubscribeSnapshot = null;
      this.onStatusChange = null;
      this.onRemoteApplied = null;
      this.authListenerAttached = false;
    }

    _ensureInit() {
      if (this.initialized) return true;
      if (
        !global.firebase ||
        typeof global.firebase.initializeApp !== 'function' ||
        typeof global.firebase.auth !== 'function' ||
        typeof global.firebase.firestore !== 'function'
      ) {
        return false;
      }

      try {
        this.app = global.firebase.apps && global.firebase.apps.length
          ? global.firebase.app()
          : global.firebase.initializeApp(FIREBASE_CONFIG);
        this.auth = global.firebase.auth();
        this.firestore = global.firebase.firestore();

        // Analytics çevrimdışı veya yerel dosya ortamında hata vermesin
        if (typeof global.firebase.analytics === 'function') {
          try {
            this.analytics = global.firebase.analytics();
          } catch (_) {}
        }

        this.initialized = true;
        return true;
      } catch (err) {
        console.warn('Firebase başlatılamadı:', err);
        this.error = 'Firebase başlatılamadı';
        return false;
      }
    }

    _getStateDocRef(uid) {
      return this.firestore
        .collection('users')
        .doc(uid)
        .collection('defterim')
        .doc('state');
    }

    getStatus() {
      return {
        signedIn: Boolean(this.user),
        syncing: this.syncing,
        user: this.user,
        lastSyncedAt: this.lastSyncedAt,
        error: this.error
      };
    }

    _emitStatus() {
      if (typeof this.onStatusChange === 'function') {
        this.onStatusChange(this.getStatus());
      }
    }

    async initOnLoad() {
      if (!this._ensureInit()) {
        this._emitStatus();
        return;
      }

      // iOS standalone PWA redirect dönüşünü yakala
      this.auth.getRedirectResult().catch((err) => {
        if (err && err.code && err.code !== 'auth/no-current-user') {
          this.error = mapFirebaseError(err);
          this._emitStatus();
        }
      });

      if (this.authListenerAttached) return;
      this.authListenerAttached = true;

      this.auth.onAuthStateChanged(async (fbUser) => {
        this._detachSnapshot();
        clearTimeout(this.pushTimer);

        if (!fbUser) {
          this.user = null;
          this.lastSyncedAt = null;
          this.lastPushedAt = '';
          this.syncing = false;
          this.error = null;
          if (global.plannerDB && global.plannerDB.activeUid !== null) {
            await global.plannerDB.switchAccount(null);
            if (typeof this.onRemoteApplied === 'function') {
              this.onRemoteApplied('');
            }
          }
          this._emitStatus();
          return;
        }

        // Eğer kullanıcı giriş yapmadan hemen önce misafir modunda gerçek düzenleme yaptıysa,
        // sadece İLK KEZ giriş yapılan (bulutta henüz verisi olmayan) yeni Google hesabına aktar.
        let guestMigrationSnapshot = null;
        if (
          global.plannerDB &&
          global.plannerDB.activeUid === null &&
          global.plannerDB.cache &&
          global.plannerDB.cache.settings &&
          global.plannerDB.cache.settings.userModified
        ) {
          try {
            guestMigrationSnapshot = JSON.parse(JSON.stringify(global.plannerDB.exportCloudState()));
          } catch (_) {
            guestMigrationSnapshot = null;
          }
        }

        this.user = {
          uid: fbUser.uid,
          name: fbUser.displayName || fbUser.email || 'Google Hesabı',
          email: fbUser.email || '',
          picture: fbUser.photoURL || ''
        };
        this.error = null;
        this._emitStatus();

        if (global.plannerDB && global.plannerDB.activeUid !== fbUser.uid) {
          await global.plannerDB.switchAccount(fbUser.uid, { skipSeed: true });
        }

        await this.pullOrMerge(guestMigrationSnapshot);
        this._attachSnapshot(fbUser.uid);
      });
    }

    _detachSnapshot() {
      if (typeof this.unsubscribeSnapshot === 'function') {
        try {
          this.unsubscribeSnapshot();
        } catch (_) {}
        this.unsubscribeSnapshot = null;
      }
    }

    _attachSnapshot(uid) {
      this._detachSnapshot();
      try {
        this.unsubscribeSnapshot = this._getStateDocRef(uid).onSnapshot(
          async (doc) => {
            if (!doc.exists || doc.metadata.hasPendingWrites || !global.plannerDB) return;
            const cloudPayload = doc.data();
            if (!cloudPayload || !cloudPayload.data) return;

            const cloudUpdated = String(cloudPayload.updatedAt || '');
            if (cloudUpdated && cloudUpdated === this.lastPushedAt) return;

            const localUpdated = String(global.plannerDB.cache.settings.lastSavedAt || '');
            const cloudTime = Date.parse(cloudUpdated) || 0;
            const localTime = Date.parse(localUpdated) || 0;

            if (cloudTime > localTime) {
              await global.plannerDB.applyCloudState(cloudPayload);
              this.lastSyncedAt = new Date().toISOString();
              this._emitStatus();
              if (typeof this.onRemoteApplied === 'function') {
                this.onRemoteApplied('Diğer cihazdan güncellendi');
              }
            }
          },
          (err) => {
            console.warn('Firestore canlı dinleme uyarısı:', err);
            this.error = mapFirebaseError(err);
            this._emitStatus();
          }
        );
      } catch (err) {
        console.warn('Firestore dinleyici eklenemedi:', err);
      }
    }

    async signIn() {
      if (!this._ensureInit()) {
        const msg = 'Firebase kütüphanesi henüz yüklenmedi. İnternet bağlantınızı kontrol edin.';
        this.error = msg;
        this._emitStatus();
        return { error: msg };
      }

      const provider = new global.firebase.auth.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });

      this.error = null;
      this.syncing = true;
      this._emitStatus();

      try {
        await this.auth.signInWithPopup(provider);
        return { started: true };
      } catch (err) {
        const code = err && err.code;
        if (
          code === 'auth/popup-blocked' ||
          code === 'auth/operation-not-supported-in-this-environment'
        ) {
          try {
            await this.auth.signInWithRedirect(provider);
            return { redirected: true };
          } catch (redirErr) {
            const msg = mapFirebaseError(redirErr);
            this.error = msg;
            this.syncing = false;
            this._emitStatus();
            return { error: msg };
          }
        }
        const msg = mapFirebaseError(err);
        this.error = msg;
        this.syncing = false;
        this._emitStatus();
        return { error: msg };
      }
    }

    async signOut() {
      clearTimeout(this.pushTimer);
      this._detachSnapshot();
      if (!this.auth) return;
      try {
        await this.auth.signOut();
      } catch (err) {
        console.warn('Firebase çıkış hatası:', err);
      }
    }

    async pullOrMerge(guestMigrationSnapshot) {
      if (!this.user || !this.firestore || !global.plannerDB) return;
      this.syncing = true;
      this.error = null;
      this._emitStatus();

      try {
        const docRef = this._getStateDocRef(this.user.uid);
        const snap = await docRef.get();

        if (!snap.exists) {
          const localPayload = global.plannerDB.exportCloudState();
          if (localPayload && localPayload.userModified) {
            await this.pushNow();
            if (typeof this.onRemoteApplied === 'function') {
              this.onRemoteApplied('Bulut verileri güncellendi');
            }
            return;
          }
          if (guestMigrationSnapshot && guestMigrationSnapshot.data) {
            await global.plannerDB.applyCloudState(guestMigrationSnapshot);
            await global.plannerDB.clearGuestData();
            await this.pushNow();
            if (typeof this.onRemoteApplied === 'function') {
              this.onRemoteApplied('Verileriniz Google hesabınıza aktarıldı');
            }
            return;
          }
          await global.plannerDB.ensureSeeded();
          await this.pushNow();
          if (typeof this.onRemoteApplied === 'function') {
            this.onRemoteApplied('Google hesabınız hazır');
          }
          return;
        }

        const cloudPayload = snap.data();
        const localPayload = global.plannerDB.exportCloudState();

        const cloudTime = Date.parse(cloudPayload && cloudPayload.updatedAt) || 0;
        const localTime = Date.parse(localPayload && localPayload.updatedAt) || 0;
        const localUserModified = Boolean(localPayload && localPayload.userModified);

        if (cloudPayload && cloudPayload.data && (!localUserModified || cloudTime >= localTime)) {
          await global.plannerDB.applyCloudState(cloudPayload);
          this.lastPushedAt = String(cloudPayload.updatedAt || '');
          this.lastSyncedAt = new Date().toISOString();
          if (typeof this.onRemoteApplied === 'function') {
            this.onRemoteApplied('Bulut verileri eşitlendi');
          }
        } else {
          await this.pushNow();
          if (typeof this.onRemoteApplied === 'function') {
            this.onRemoteApplied('');
          }
        }
      } catch (err) {
        console.warn('Firestore pullOrMerge hatası:', err);
        this.error = mapFirebaseError(err);
      } finally {
        this.syncing = false;
        this._emitStatus();
      }
    }

    async pushNow() {
      if (!this.user || !this.firestore || !global.plannerDB) return;
      this.syncing = true;
      this.error = null;
      this._emitStatus();

      try {
        const payload = global.plannerDB.exportCloudState();
        const stamp = payload.updatedAt || new Date().toISOString();
        payload.updatedAt = stamp;
        this.lastPushedAt = String(stamp);

        await this._getStateDocRef(this.user.uid).set(payload, { merge: false });
        this.lastSyncedAt = new Date().toISOString();
      } catch (err) {
        console.warn('Firestore yazma hatası:', err);
        this.error = mapFirebaseError(err);
      } finally {
        this.syncing = false;
        this._emitStatus();
      }
    }

    schedulePush() {
      if (!this.user || !this.firestore) return;
      clearTimeout(this.pushTimer);
      this.pushTimer = setTimeout(() => {
        this.pushNow();
      }, 1200);
    }

    async syncNow() {
      if (!this.user) {
        return this.signIn();
      }
      await this.pullOrMerge();
      return { synced: !this.error, error: this.error };
    }
  }

  global.defterimCloudSync = new DefterimFirebaseSync();
})(window);
