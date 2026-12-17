/**
 * quota.js — TBB Risk Merkezi rapor kontenjanı sayacı.
 *
 * Resmî sınır: günde 1, ayda 4, yılda en fazla 24 rapor.
 * Sayaç yalnızca uygulamaya eklenen e-Devlet kaynaklı raporların
 * (source === 'pdf') rapor tarihlerine göre çalışır; manuel kartlar
 * ve örnek veri (source === 'demo') sayılmaz.
 *
 * UMD (window.Quota / module.exports) — Node testleri için require edilir.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.Quota = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var LIMITS = { day: 1, month: 4, year: 24 };

  /** "17/12/2026" → Date (yerel), geçersizse null. */
  function parseDate(s) {
    var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(s || '').trim());
    if (!m) return null;
    var day = +m[1], month = +m[2], year = +m[3];
    var d = new Date(year, month - 1, day);
    if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
    return d;
  }

  function dayKey(d) {
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }

  function cell(limit, used) {
    return { limit: limit, used: used, remaining: Math.max(0, limit - used) };
  }

  /**
   * @param {Array} reports uygulama raporları (state.reports)
   * @param {Date} [now] testler için sabit zaman
   * @returns {{day: Object, month: Object, year: Object}}
   *   her hücre: {limit, used, remaining}
   */
  function compute(reports, now) {
    now = now instanceof Date ? now : new Date();
    var seen = Object.create(null);
    var list = Array.isArray(reports) ? reports : [];
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (!r || r.source === 'demo') continue; // örnek veri hariç hepsi gerçek rapor sayılır
      var d = parseDate(r.reportDate);
      if (!d) continue;
      seen[dayKey(d)] = d;
    }
    var usedDay = 0, usedMonth = 0, usedYear = 0;
    Object.keys(seen).forEach(function (k) {
      var d = seen[k];
      if (d.getFullYear() !== now.getFullYear()) return;
      usedYear++;
      if (d.getMonth() !== now.getMonth()) return;
      usedMonth++;
      if (d.getDate() === now.getDate()) usedDay++;
    });
    return {
      day: cell(LIMITS.day, usedDay),
      month: cell(LIMITS.month, usedMonth),
      year: cell(LIMITS.year, usedYear)
    };
  }

  return { compute: compute, parseDate: parseDate, LIMITS: LIMITS };
}));
