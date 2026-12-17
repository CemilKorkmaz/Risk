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

  function emptyState() {
    return { v: 1, reports: [], manual: [] };
  }

  function normalize(s) {
    if (!s || typeof s !== 'object') return emptyState();
    var out = { v: 1, reports: [], manual: [] };
    if (Array.isArray(s.reports)) out.reports = s.reports.filter(function (r) { return r && r.reportDate; });
    if (Array.isArray(s.manual)) out.manual = s.manual.filter(function (m) { return m && m.name; });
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
