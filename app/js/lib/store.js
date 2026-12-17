/*
 * Veri deposu: Android köprüsü (dosya) birincil, localStorage yedek.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Store = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var KEY = 'risk_takip_v1';
  var memory = null;
  var saveTimer = null;

  function bridge() {
    try {
      if (typeof window !== 'undefined' && window.AndroidBridge &&
          typeof window.AndroidBridge.loadData === 'function') {
        return window.AndroidBridge;
      }
    } catch (e) { /* yoksay */ }
    return null;
  }

  function emptyReminder() {
    // Varsayılan: ayda 2 bildirim — ayın 1. ve 3. haftasının cuması
    return { count: 2, mode: 'friday', days: [], time: '09:00' };
  }

  function emptyState() {
    return { v: 1, reports: [], manual: [], settings: { reminder: emptyReminder() } };
  }

  /**
   * Ayar doğrulama: bildirim hatırlatıcısı
   * {count:0|1|2, mode:'friday'|'custom', days:[1..31], time:'HH:mm'}
   * - friday: ayın 1. ve 3. haftasının cuması (varsayılan)
   * - custom: days alanındaki ay günleri
   * Henüz ayarlanmamışsa (boş/nested olmayan) friday varsayılanı döner.
   */
  function normalizeReminder(rm) {
    var out = emptyReminder();
    if (!rm || typeof rm !== 'object') return out;
    if (rm.count === 0 || rm.count === 1 || rm.count === 2) out.count = rm.count;
    var days = [];
    if (Array.isArray(rm.days)) {
      var seen = {};
      days = rm.days.filter(function (d) {
        var n = typeof d === 'number' ? d : parseInt(d, 10);
        if (!(n >= 1 && n <= 31) || seen[n]) return false;
        seen[n] = 1;
        return true;
      }).slice(0, 2).map(Number);
    }
    out.days = days;
    // Mod: açıkça 'custom' ya da gün dolu (eski kayıt) → özel; değilse friday
    if (rm.mode === 'custom' || (!rm.mode && days.length)) out.mode = 'custom';
    else out.mode = 'friday';
    if (typeof rm.time === 'string' && /^\d{1,2}:\d{2}$/.test(rm.time)) out.time = rm.time;
    return out;
  }

  function normalize(s) {
    if (!s || typeof s !== 'object') return emptyState();
    var out = { v: 1, reports: [], manual: [], settings: { reminder: emptyReminder() } };
    if (Array.isArray(s.reports)) out.reports = s.reports.filter(function (r) { return r && r.reportDate; });
    if (Array.isArray(s.manual)) out.manual = s.manual.filter(function (m) { return m && m.name; });
    if (s.settings && typeof s.settings === 'object') {
      out.settings.reminder = normalizeReminder(s.settings.reminder);
    }
    return out;
  }

  function load() {
    if (memory) return Promise.resolve(memory);
    var raw = null;
    var b = bridge();
    if (b) {
      try { raw = b.loadData(); } catch (e) { raw = null; }
    }
    if (!raw) {
      try { raw = (typeof localStorage !== 'undefined') ? localStorage.getItem(KEY) : null; } catch (e) { raw = null; }
    }
    try {
      memory = raw ? normalize(JSON.parse(raw)) : emptyState();
    } catch (e) {
      memory = emptyState();
    }
    return Promise.resolve(memory);
  }

  function persist() {
    var raw = '';
    try { raw = JSON.stringify(memory); } catch (e) { return; }
    var b = bridge();
    if (b) {
      try { b.saveData(raw); } catch (e) { /* yoksay */ }
    }
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, raw);
    } catch (e) { /* kota dolu olabilir */ }
  }

  function save(state) {
    memory = normalize(state);
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(persist, 250);
    return memory;
  }

  function saveNow(state) {
    memory = normalize(state);
    if (saveTimer) clearTimeout(saveTimer);
    persist();
    return memory;
  }

  function get() {
    return memory || emptyState();
  }

  /** Raporları tarihe göre yeniden eskiye sıralar */
  function sortedReports(state) {
    var list = (state || get()).reports.slice();
    var F = rootRef().Fmt;
    list.sort(function (a, b) {
      var da = F.parseDate(a.reportDate), db = F.parseDate(b.reportDate);
      var ta = da ? da.getTime() : 0, tb = db ? db.getTime() : 0;
      if (tb !== ta) return tb - ta;
      return String(b.importedAt || '').localeCompare(String(a.importedAt || ''));
    });
    return list;
  }

  function rootRef() {
    if (typeof module === 'object' && module.exports) {
      try { return { Fmt: require('./format.js') }; } catch (e) { /* yoksay */ }
    }
    var g = typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : {});
    return g;
  }

  return {
    load: load,
    save: save,
    saveNow: saveNow,
    get: get,
    emptyState: emptyState,
    sortedReports: sortedReports,
    KEY: KEY
  };
});
