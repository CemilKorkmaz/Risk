/*
 * Raporlar arası karşılaştırma: kart/borç değişimleri (artış/azalış).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Diff = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function compact(s) {
    var t = String(s || '');
    try { t = t.toLocaleLowerCase('tr'); } catch (e) { t = t.toLowerCase(); }
    return t.replace(/[^a-zçğıöşü0-9]/gi, '');
  }

  function creditKey(c) {
    return compact(c.bank) + '|' + compact(c.type);
  }

  function group(report) {
    var map = {};
    var list = (report && report.credits) || [];
    for (var i = 0; i < list.length; i++) {
      var k = creditKey(list[i]);
      if (!map[k]) map[k] = [];
      map[k].push(list[i]);
    }
    return map;
  }

  function num(n) { return (n === null || n === undefined || isNaN(n)) ? null : n; }
  function d(a, b) {
    if (a === null || b === null || a === undefined || b === undefined) return null;
    return b - a;
  }

  /**
   * prev (eski rapor) ile cur (yeni rapor) karşılaştırması.
   * cur - prev yönünde fark alınır (artı = artış).
   */
  function diffReports(prev, cur) {
    var gPrev = group(prev);
    var gCur = group(cur);
    var keys = {};
    Object.keys(gPrev).forEach(function (k) { keys[k] = 1; });
    Object.keys(gCur).forEach(function (k) { keys[k] = 1; });

    var credits = [];
    Object.keys(keys).forEach(function (k) {
      var a = gPrev[k] || [];
      var b = gCur[k] || [];

      // Çoklu kayıt (aynı banka + tür): borç değerine göre en yakın eşleştir
      var pairs = [];
      var usedB = {};
      for (var i = 0; i < a.length; i++) {
        var best = -1, bestGap = Infinity;
        for (var j = 0; j < b.length; j++) {
          if (usedB[j]) continue;
          var da = num(a[i].debt), db = num(b[j].debt);
          var gap = (da === null || db === null) ? Math.abs(j - i) * 0.5 : Math.abs(db - da);
          if (gap < bestGap) { bestGap = gap; best = j; }
        }
        if (best >= 0) { usedB[best] = 1; pairs.push([a[i], b[best]]); }
        else pairs.push([a[i], null]);
      }
      for (var m = 0; m < b.length; m++) if (!usedB[m]) pairs.push([null, b[m]]);

      pairs.forEach(function (pr) {
        var pv = pr[0], cv = pr[1];
        credits.push({
          key: k,
          bank: (cv || pv).bank,
          type: (cv || pv).type,
          prev: pv,
          cur: cv,
          status: pv && cv ? 'both' : (cv ? 'new' : 'gone'),
          debtDelta: d(pv ? num(pv.debt) : null, cv ? num(cv.debt) : null),
          limitDelta: d(pv ? num(pv.limit) : null, cv ? num(cv.limit) : null),
          overdueDelta: d(pv ? num(pv.overdue) : null, cv ? num(cv.overdue) : null)
        });
      });
    });

    // Sıralama: mutlak borç değişimine göre (en büyük hareket üstte)
    credits.sort(function (x, y) {
      var ax = Math.abs(x.debtDelta || 0), ay = Math.abs(y.debtDelta || 0);
      return ay - ax;
    });

    var tPrev = reportTotals(prev);
    var tCur = reportTotals(cur);
    var totals = {
      prev: tPrev,
      cur: tCur,
      debtDelta: d(tPrev.debt, tCur.debt),
      limitDelta: d(tPrev.limit, tCur.limit),
      overdueDelta: d(tPrev.overdue, tCur.overdue),
      countDelta: d(tPrev.count, tCur.count)
    };

    return { credits: credits, totals: totals };
  }

  /**
   * Rapor toplamları: özet tablosu varsa GENEL TOPLAM, yoksa detay toplamı.
   * Gecikmeli borç her zaman detaydan toplanır (özet tablosunda yok).
   */
  function reportTotals(report) {
    var out = { count: 0, limit: null, debt: null, overdue: null, usageLimit: 0, usageDebt: 0 };
    if (!report) return out;
    var credits = report.credits || [];
    var sumLimit = 0, sumDebt = 0, sumOverdue = 0, hasLimit = false, hasDebt = false;
    var sumUsedLimit = 0, sumUsedDebt = 0;
    for (var i = 0; i < credits.length; i++) {
      var c = credits[i];
      if (c.limit !== null && c.limit !== undefined) { sumLimit += c.limit; hasLimit = true; }
      if (c.debt !== null && c.debt !== undefined) { sumDebt += c.debt; hasDebt = true; }
      if (c.overdue) sumOverdue += c.overdue;
      // Limit kullanım oranı: limiti olmayan kayıtlar (ihtiyaç kredisi vb.)
      // hem paya hem paydaya girmez
      if (c.limit !== null && c.limit !== undefined && c.limit > 0) {
        sumUsedLimit += c.limit;
        if (c.debt !== null && c.debt !== undefined) sumUsedDebt += c.debt;
      }
    }
    out.usageLimit = sumUsedLimit;
    out.usageDebt = sumUsedDebt;
    var st = report.summaryTotals;
    if (st && st.genel) {
      out.count = st.genel.count || 0;
      out.limit = st.genel.limit;
      out.debt = st.genel.debt;
    } else if (st && st.bireysel) {
      out.count = st.bireysel.count || credits.length;
      out.limit = st.bireysel.limit;
      out.debt = st.bireysel.debt;
    } else {
      out.count = credits.length;
      out.limit = hasLimit ? sumLimit : null;
      out.debt = hasDebt ? sumDebt : null;
    }
    out.overdue = sumOverdue;
    return out;
  }

  /**
   * Kullanım oranı: limiti olan kayıtların borcu / limiti (yüzde).
   * Limiti olmayan kayıtlar (ihtiyaç kredisi vb.) oranı etkilemez.
   */
  function utilization(totals) {
    if (!totals) return null;
    var hasUsage = totals.usageLimit > 0;
    var limit = hasUsage ? totals.usageLimit : totals.limit;
    var debt = hasUsage ? totals.usageDebt : totals.debt;
    if (!limit || limit <= 0 || debt === null || debt === undefined) return null;
    return (debt / limit) * 100;
  }

  return {
    creditKey: creditKey,
    diffReports: diffReports,
    reportTotals: reportTotals,
    utilization: utilization,
    compact: compact
  };
});
