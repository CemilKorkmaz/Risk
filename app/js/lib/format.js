/* Risk Takip - Biçimlendirme yardımcıları */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Fmt = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var moneyFmt = null;
  var moneyFmt0 = null;
  try {
    moneyFmt = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    moneyFmt0 = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
  } catch (e) { /* yedek aşağıda */ }

  function fallbackMoney(n, dec) {
    var s = Math.abs(n).toFixed(dec);
    var parts = s.split('.');
    var int = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    var out = dec > 0 ? int + ',' + parts[1] : int;
    return out;
  }

  /** Para biçimli metin: 12.345,67 ₺ */
  function money(n, opts) {
    opts = opts || {};
    if (n === null || n === undefined || isNaN(n)) return '—';
    var sym = opts.symbol === false ? '' : ' ₺';
    var abs = Math.abs(n);
    var body;
    if (opts.decimals === 0) {
      body = moneyFmt0 ? moneyFmt0.format(abs) : fallbackMoney(abs, 0);
    } else {
      body = moneyFmt ? moneyFmt.format(abs) : fallbackMoney(abs, 2);
    }
    return (n < 0 ? '-' : '') + body + sym;
  }

  /** Sayı: 1.234 */
  function int(n) {
    if (n === null || n === undefined || isNaN(n)) return '—';
    return moneyFmt0 ? moneyFmt0.format(n) : fallbackMoney(n, 0);
  }

  /** Yüzde: %64,2 */
  function pct(n, dec) {
    if (n === null || n === undefined || isNaN(n) || !isFinite(n)) return '—';
    var d = dec === undefined ? 1 : dec;
    var v = Math.abs(n).toFixed(d).replace('.', ',');
    return (n < 0 ? '-' : '') + '%' + v;
  }

  /**
   * Türkçe sayı ayrıştırma: "175.000,00 TL", "1.234", "0,00", "-50,5" -> sayı.
   * Sayı değilse null.
   */
  function parseNumber(str) {
    if (str === null || str === undefined) return null;
    var s = String(str).trim();
    if (!s || s === '-' || s === '–' || s === '—') return null;
    s = s.replace(/\s*₺\s*$/i, '').replace(/\s*TL\s*$/i, '').trim();
    if (!s) return null;
    // Sadece sayısal karakterler + binlik/ayraç işaretleri olmalı
    if (!/^[-+]?[\d.,\s]+$/.test(s)) return null;
    if (/\d\s+\d/.test(s)) return null; // "175.000,00 132.866,00" gibi birleşik hücre
    s = s.replace(/\s/g, '');
    var lastComma = s.lastIndexOf(',');
    var lastDot = s.lastIndexOf('.');
    if (lastComma > -1 && lastDot > -1) {
      if (lastComma > lastDot) {
        s = s.replace(/\./g, '').replace(',', '.'); // 1.234,56
      } else {
        s = s.replace(/,/g, ''); // 1,234.56 (İngilizce biçim)
      }
    } else if (lastComma > -1) {
      var after = s.length - lastComma - 1;
      if (after === 3 && s.indexOf(',') !== lastComma) {
        s = s.replace(/,/g, ''); // 1,234 -> binlik
      } else {
        s = s.replace(',', '.'); // 12,5 -> ondalık
      }
    } else if (lastDot > -1) {
      var afterD = s.length - lastDot - 1;
      var dotCount = (s.match(/\./g) || []).length;
      if (dotCount > 1) {
        s = s.replace(/\./g, ''); // 1.234.567
      } else if (afterD === 3) {
        s = s.replace(/\./g, ''); // 1.234 -> binlik
      }
      // tek nokta, 1-2 hane: ondalık olarak kalır
    }
    var n = parseFloat(s);
    return isNaN(n) ? null : n;
  }

  /** Giriş alanından gelen tutarı ayrıştır ("15000,50", "15.000") */
  function parseInput(str) {
    return parseNumber(str);
  }

  /** dd/MM/yyyy -> Date (başarısızsa null) */
  function parseDate(dmy) {
    if (!dmy) return null;
    var m = String(dmy).trim().match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
    if (!m) return null;
    var d = parseInt(m[1], 10), mo = parseInt(m[2], 10), y = parseInt(m[3], 10);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    return new Date(y, mo - 1, d);
  }

  /** dd/MM/yyyy -> dd.MM.yyyy */
  function dateTR(dmy) {
    var m = String(dmy || '').trim().match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
    if (!m) return dmy || '—';
    return pad(m[1]) + '.' + pad(m[2]) + '.' + m[3];
  }

  function pad(x) { return x.length < 2 ? '0' + x : x; }

  /** ISO tarih -> dd.MM.yyyy HH:mm */
  function dateTimeLocal(iso) {
    var d = iso ? new Date(iso) : null;
    if (!d || isNaN(d)) return '—';
    return pad(String(d.getDate())) + '.' + pad(String(d.getMonth() + 1)) + '.' + d.getFullYear() +
      ' ' + pad(String(d.getHours())) + ':' + pad(String(d.getMinutes()));
  }

  /** Karşılaştırma için mutlak değişim bilgisi */
  function deltaInfo(n) {
    if (n === null || n === undefined || isNaN(n)) return { text: '—', dir: 'flat', value: null };
    if (Math.abs(n) < 0.005) return { text: '±0,00 ₺', dir: 'flat', value: n };
    return {
      text: (n > 0 ? '▲ +' : '▼ −') + money(Math.abs(n)),
      dir: n > 0 ? 'up' : 'down',
      value: n
    };
  }

  function escapeHtml(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  return {
    money: money,
    int: int,
    pct: pct,
    parseNumber: parseNumber,
    parseInput: parseInput,
    parseDate: parseDate,
    dateTR: dateTR,
    dateTimeLocal: dateTimeLocal,
    deltaInfo: deltaInfo,
    escapeHtml: escapeHtml
  };
});
