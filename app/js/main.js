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

    var passwordState = { asked: false, cancelled: false };

    readFileBuffer(file)
      .then(function (buf) {
        return Extract.extractPages(buf, {
          onPassword: function (updatePassword, reason) {
            // reason: 0 ilk istek, 1 yanlış şifre
            if (passwordState.cancelled) return;
            UI.busy(false);
            UI.askPassword(reason === 1).then(function (pw) {
              if (pw === null) {
                passwordState.cancelled = true;
                UI.toast('İptal edildi');
                return;
              }
              UI.busy(true, 'Rapor açılıyor…');
              updatePassword(pw);
            });
          }
        });
      })
      .then(function (pages) {
        if (passwordState.cancelled) throw { cancelled: true };
        UI.busy(true, 'Bilgiler çıkarılıyor…');
        var report = RiskParser.parsePages(pages);
        if (report && report.error) {
          UI.busy(false);
          UI.showError(report.error, (report.lines || []).join('\n'));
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
        if (passwordState.cancelled) return;
        if (err && err.name === 'PasswordException') {
          UI.toast('Şifre girilmedi', 'err');
          return;
        }
        var msg = (err && (err.message || err.toString())) || '';
        if (/password/i.test(msg)) { UI.toast('Şifre hatalı', 'err'); return; }
        console.error('import error', err);
        UI.showError('UNKNOWN', msg);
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

  /* ---------- eylemler ---------- */

  var actions = {
    pickPdf: pickPdf,

    loadDemo: function () {
      state = Sample.build();
      Store.saveNow(state);
      UI.toast('Örnek veri yüklendi', 'ok');
      UI.setTab('dashboard');
    },

    addManual: function (data) {
      var now = new Date().toISOString();
      data.id = 'm-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
      data.createdAt = now;
      data.updatedAt = now;
      state.manual.push(data);
      Store.saveNow(state);
      UI.toast('Kart eklendi ✓', 'ok');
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
    });
  });
})();
