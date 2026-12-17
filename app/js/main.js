/*
 * Risk Takip — başlatma, dosya içe aktarma ve eylemler.
 */
(function () {
  'use strict';

  var state = null;

  /* ---------- PDF içe aktarma ---------- */

  function pickPdf() {
    var input = document.getElementById('file-input');
    input.value = '';
    input.click();
  }

  /** FileReader ile ArrayBuffer (eski WebView uyumluluğu) */
  function readFileBuffer(file) {
    if (typeof file.arrayBuffer === 'function') {
      return file.arrayBuffer();
    }
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(reader.result); };
      reader.onerror = function () { reject(reader.error || new Error('Dosya okunamadı')); };
      reader.readAsArrayBuffer(file);
    });
  }

  function onFileChosen(ev) {
    var f = ev.target.files && ev.target.files[0];
    if (!f) return;
    importPdf(f);
  }

  function importPdf(file) {
    var name = file.name || 'rapor.pdf';
    if (!/\.pdf$/i.test(name) && file.type && file.type.indexOf('pdf') < 0) {
      UI.showError('NOT_PDF');
      return;
    }
    UI.busy(true, 'Rapor okunuyor…');

    var meta = null;
    var fileName = name;

    readFileBuffer(file)
      .then(function (buf) {
        return Extract.extractPages(buf, {
          onPassword: function (code) {
            // pdf.js şifre ister: kod 1 = ilk soru, kod 2 = yanlış şifre.
            UI.busy(false);
            return UI.askPassword(code === 2).then(function (pw) {
              if (pw === null) {
                UI.toast('İptal edildi');
                return null;
              }
              UI.busy(true, 'Rapor açılıyor…');
              return pw;
            });
          }
        });
      })
      .then(function (res) {
        meta = (res && res.meta) || {};
        UI.busy(true, 'Bilgiler çıkarılıyor…');
        var report = RiskParser.parsePages(res.pages);
        if (report && report.error) {
          UI.busy(false);
          UI.showError(report.error, (report.lines || []).join('\n'), meta, fileName);
          return null;
        }
        report.id = 'r-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
        report.importedAt = new Date().toISOString();
        report.source = 'pdf';
        return addReport(report);
      })
      .then(function (ok) {
        UI.busy(false);
        if (ok) {
          UI.toast('Rapor yüklendi ✓', 'ok');
          UI.setTab('dashboard');
          UI.render();
        }
      })
      .catch(function (err) {
        UI.busy(false);
        if (err && err.cancelled) return;
        if (err && err.message === 'password-cancelled') return;
        if (err && err.name === 'PasswordException') {
          UI.toast('Şifre girilmedi', 'err');
          return;
        }
        console.error('import error', err);
        UI.showError('UNKNOWN', (err && err.message) || '', meta, fileName);
      });
  }

  function addReport(report) {
    var existing = -1;
    state.reports.forEach(function (r, i) {
      if (r.reportDate === report.reportDate) existing = i;
    });
    var proceed = function (replace) {
      if (existing >= 0) {
        if (!replace) return false;
        report.id = state.reports[existing].id;
        state.reports[existing] = report;
      } else {
        state.reports.push(report);
      }
      Store.saveNow(state);
      scheduleOverdueReminder(report);
      return true;
    };

    if (existing >= 0) {
      UI.busy(false);
      return UI.confirm(
        'Bu tarihli rapor zaten var',
        Fmt.dateTR(report.reportDate) + ' tarihli bir rapor yüklenmiş. Yenisiyle değiştirilsin mi?',
        'Değiştir'
      ).then(proceed);
    }
    return Promise.resolve(proceed(true));
  }

  /**
   * Rapor yüklendiğinde gecikmeli borç varsa 5 gün sonra tek seferlik
   * bildirim planlar (Android köprüsü). Toplam borç 0 ise bekleyen
   * bildirimi iptal eder — rapor başına en fazla 1 bildirim gider.
   */
  function scheduleOverdueReminder(report) {
    try {
      if (!window.AndroidBridge || typeof window.AndroidBridge.setOverdueReminder !== 'function') return;
      var credits = (report && report.credits) || [];
      var total = 0;
      credits.forEach(function (c) { total += Number(c && c.over) || 0; });
      window.AndroidBridge.setOverdueReminder(
        JSON.stringify({ amount: Math.round(total * 100) / 100 })
      );
    } catch (e) { /* yoksay */ }
  }
  window.__syncOverdue = scheduleOverdueReminder;

  /* ---------- eylemler ---------- */

  /** e-Devlet TBB Risk Merkezi Raporu başvuru sayfası */
  var GOV_URL = 'https://www.turkiye.gov.tr/turkiye-bankalar-birligi-risk-merkezi-raporu-basvurusu';

  var actions = {
    pickPdf: pickPdf,

    /** e-Devlet rapor başvuru sayfasını açar (uygulama varsa uygulamada). */
    openGov: function () {
      if (window.AndroidBridge && typeof window.AndroidBridge.openUrl === 'function') {
        if (window.AndroidBridge.openUrl(GOV_URL)) return;
      }
      var w = null;
      try { w = window.open(GOV_URL, '_blank'); } catch (e) { w = null; }
      if (!w) UI.toast('Sayfa açılamadı — turkiye.gov.tr', 'err');
    },

    /** Rapor hatırlatıcısı: ayarları kaydeder ve Android'e planlatır. */
    saveReminder: function (cfg) {
      // Kaynak Store hafızası (dışarıdan state değiştirilmiş olabilir)
      var cur = Store.get() || state;
      cur.settings = cur.settings || {};
      cur.settings.reminder = cfg;
      state = cur;
      window.__state = state;
      Store.saveNow(cur);
      var msg = cfg.count > 0
        ? 'Hatırlatıcı kaydedildi: ' + cfg.days.join('. ve ') + '. günler · ' + cfg.time
        : 'Hatırlatıcı kapatıldı';
      if (window.AndroidBridge && typeof window.AndroidBridge.setReminder === 'function') {
        try {
          var res = window.AndroidBridge.setReminder(JSON.stringify(cfg));
          if (res === 'izin') msg = 'Kaydedildi — bildirimler için izin verin';
        } catch (e) { /* yoksay */ }
      } else {
        msg += ' (bildirimler telefonda çalışır)';
      }
      UI.toast(msg, 'ok');
      UI.render();
    },

    updateManual: function (id, data) {
      state.manual.forEach(function (m) {
        if (m.id === id) {
          m.name = data.name;
          m.type = data.type;
          m.limit = data.limit;
          m.debt = data.debt;
          m.overdue = data.overdue;
          m.note = data.note;
          m.updatedAt = new Date().toISOString();
        }
      });
      Store.saveNow(state);
      UI.toast('Kart güncellendi ✓', 'ok');
      UI.render();
    },

    deleteManual: function (id) {
      state.manual = state.manual.filter(function (m) { return m.id !== id; });
      Store.saveNow(state);
      UI.toast('Kart silindi');
      UI.render();
    },

    deleteReport: function (id) {
      state.reports = state.reports.filter(function (r) { return r.id !== id; });
      Store.saveNow(state);
      UI.toast('Rapor silindi');
      UI.render();
    },

    importData: function (data) {
      state = { v: 1, reports: data.reports || [], manual: data.manual || [] };
      Store.saveNow(state);
      UI.toast('Veri içe aktarıldı ✓', 'ok');
      UI.setTab('dashboard');
    },

    clearAll: function () {
      state = Store.emptyState();
      Store.saveNow(state);
      UI.toast('Tüm veriler silindi');
      UI.setTab('dashboard');
    }
  };

  /* ---------- başlat ---------- */

  function backHandler() {
    if (UI.closeTopModal()) return true;
    var tab = UI.getActiveTab();
    if (tab !== 'dashboard') {
      UI.setTab('dashboard');
      return true;
    }
    return false;
  }

  document.addEventListener('DOMContentLoaded', function () {
    document.getElementById('file-input').addEventListener('change', onFileChosen);

    Store.load().then(function (st) {
      state = st;
      window.__state = state;
      UI.init(state, actions);
      window.__onBack = backHandler;
      refreshReminder();
    });
  });

  /** Açılışta hatırlatıcıyı Android tarafında yeniden planla (alarm tazeleme). */
  function refreshReminder() {
    try {
      if (window.AndroidBridge && typeof window.AndroidBridge.setReminder === 'function') {
        var r = (state.settings && state.settings.reminder) ||
          { count: 2, mode: 'friday', days: [], time: '09:00' };
        window.AndroidBridge.setReminder(JSON.stringify(r));
      }
    } catch (e) { /* yoksay */ }
  }
})();
