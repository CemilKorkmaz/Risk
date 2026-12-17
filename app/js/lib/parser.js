/*
 * TBB Risk Merkezi Raporu (e-Devlet) PDF ayriştirici.
 *
 * Girdi: sayfa bazli metin ögeleri  [{ items: [{ str, x, y, w, h }] }]
 * Çıktı: yapilandirilmis rapor nesnesi.
 *
 * Not: Metin katmani olmayan (düzenleme araclariyla "duzlestirilmis" / görsel
 * olarak disa aktarilmis) PDF'lerde metin bulunamaz; NO_TEXT hatasi döner.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RiskParser = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var TITLES = [
    { key: 'ozet', match: 'kredilerim özet' },
    { key: 'detay', match: 'kredilerim detay' },
    { key: 'basvuru', match: 'bireysel kredi başvuru bilgileri' },
    { key: 'fatura', match: 'telefon ve internet gecikmeli fatura' },
    { key: 'ihale', match: 'ihale yasaklısı' },
    { key: 'senet', match: 'senet bilgileri' },
    { key: 'cekYasak', match: 'çek yasaklama' },
    { key: 'cek', match: 'çek bilgileri' },
    { key: 'kurul', match: 'kurul kararını' },
    { key: 'teslim', match: 'raporu başvuru ve teslim bilgileri' },
    { key: 'baslik', match: 'kredi limit ve borç bilgileri' }
  ];

  var FIELD_MAP = {
    'son güncelleme tarihi': { name: 'lastUpdate', kind: 'raw' },
    'kredi türü': { name: 'type', kind: 'raw' },
    'kredi turu': { name: 'type', kind: 'raw' },
    'açılış tarihi': { name: 'openDate', kind: 'raw' },
    'limit': { name: 'limit', kind: 'money' },
    'kalan toplam taksit tutarı': { name: 'installment', kind: 'money' },
    'kalan toplam taksit': { name: 'installment', kind: 'money' },
    'gecikmeli borç': { name: 'overdue', kind: 'money' },
    'toplam borç': { name: 'debt', kind: 'money' },
    'kredi ile ilişkisi': { name: 'relation', kind: 'raw' }
  };

  var TOTAL_KEYS = [
    { key: 'bireysel', match: 'bireysel toplam' },
    { key: 'yasal', match: 'yasal takip toplam' },
    { key: 'varlik', match: 'varlık yönetim şirketi toplam' },
    { key: 'genel', match: 'genel toplam' }
  ];

  /* ---------- metin yardımcıları ---------- */

  function lowerTr(s) {
    try { return String(s).toLocaleLowerCase('tr'); }
    catch (e) { return String(s).toLowerCase(); }
  }

  /** Etiket normalizasyonu: "Toplam Borç:" -> "toplam borç" */
  function normLabel(s) {
    return lowerTr(s)
      .replace(/[*]/g, '')
      .replace(/[.:]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /** Başlık eşleme normalizasyonu */
  function normTitle(s) {
    return lowerTr(s)
      .replace(/[*]/g, '')
      .replace(/[().:]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function isFootnote(text) {
    var t = String(text || '').trim();
    return t.charAt(0) === '*' || t.charAt(0) === '•';
  }

  function isPageJunk(text) {
    var t = String(text || '').trim();
    if (!t) return true;
    if (/^\d{1,2}$/.test(t)) return true; // sayfa numarasi
    // e-imza footer'i ("Bu rapor \"E-imza\" ile imzalanmıştır.") her uzunlukta
    if (/imzalanmıştır/i.test(t)) return true;
    if (t.length > 80 && /bu rapor|risk merkezi nezdindeki bilgiler/i.test(t)) return true;
    return false;
  }

  /* ---------- ögeler -> satirlar ---------- */

  function joinSegs(segs) {
    var s = '';
    var prev = null;
    for (var i = 0; i < segs.length; i++) {
      var it = segs[i];
      if (prev) {
        var gap = it.x - (prev.x + prev.w);
        var size = Math.max(prev.h || 9, it.h || 9);
        // Kelime aralığı (boşluk) ile dizgi farkını ayır
        if (gap > Math.max(1.2, size * 0.2)) s += ' ';
      }
      s += it.str;
      prev = it;
    }
    return cleanup(s);
  }

  function cleanup(s) {
    return String(s)
      .replace(/[\u00A0\u2007\u202F]/g, ' ')
      .replace(/[ \t]+/g, ' ')
      .replace(/\s+([.,;:)\]%])/g, '$1')
      .replace(/([(\[])\s+/g, '$1')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * pdf.js ögelerini satirlara gruplar.
   * pages: [{ items: [{str,x,y,w,h}] }]
   */
  function itemsToLines(pages) {
    var lines = [];
    for (var p = 0; p < pages.length; p++) {
      var items = (pages[p].items || []).filter(function (it) {
        // Boşluk-only ögeler pdf.js'in konum atlama çözümlemesidir;
        // geometriyi bozmamak için çıkarılır, kelime aralıkları koordinattan hesaplanır.
        return it && typeof it.str === 'string' && it.str.trim().length > 0;
      }).map(function (it) {
        return {
          str: it.str,
          x: Number(it.x) || 0,
          y: Number(it.y) || 0,
          w: Number(it.w) || 0,
          h: Number(it.h) || Number(it.height) || 0
        };
      });
      items.sort(function (a, b) {
        if (Math.abs(b.y - a.y) > 0.01) return b.y - a.y;
        return a.x - b.x;
      });
      var cur = null;
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        var tol = Math.max(2.5, (it.h || 9) * 0.5);
        if (cur && Math.abs(it.y - cur.ySum / cur.n) <= tol && cur.page === p) {
          cur.items.push(it);
          cur.ySum += it.y;
          cur.n++;
        } else {
          if (cur) lines.push(finishLine(cur, p));
          cur = { items: [it], ySum: it.y, n: 1, page: p };
        }
      }
      if (cur) lines.push(finishLine(cur, p));
    }
    return lines;
  }

  function finishLine(cur, page) {
    cur.items.sort(function (a, b) { return a.x - b.x; });
    var h = 0;
    for (var i = 0; i < cur.items.length; i++) h = Math.max(h, cur.items[i].h || 0);
    return {
      page: page,
      y: cur.ySum / cur.n,
      h: h || 9,
      items: cur.items,
      text: joinSegs(cur.items)
    };
  }

  /* ---------- satır -> etiket/değer çiftleri ---------- */

  function colonPositions(str) {
    var pos = [];
    for (var i = 0; i < str.length; i++) {
      if (str.charCodeAt(i) !== 58) continue; // ':'
      var prevCh = i > 0 ? str.charAt(i - 1) : '';
      var nextCh = i < str.length - 1 ? str.charAt(i + 1) : '';
      var prevDigit = prevCh >= '0' && prevCh <= '9';
      var nextDigit = nextCh >= '0' && nextCh <= '9';
      if (prevDigit && nextDigit) continue; // saat: 10:30
      pos.push(i);
    }
    return pos;
  }

  /** Bir ögeyi ayirici ikonlara böler: [ {str,x,w,h,colon} ] */
  function splitItem(item) {
    var positions = colonPositions(item.str);
    if (!positions.length) return [{ str: item.str, x: item.x, w: item.w, h: item.h, colon: false }];
    var out = [];
    var last = 0;
    var x = item.x;
    var totalLen = item.str.length || 1;
    for (var k = 0; k < positions.length; k++) {
      var idx = positions[k];
      var before = item.str.slice(last, idx);
      if (before) {
        out.push({ str: before, x: x, w: item.w * (before.length / totalLen), h: item.h, colon: false });
        x += item.w * (before.length / totalLen);
      }
      out.push({ str: ':', x: x, w: Math.max(1, item.w / totalLen), h: item.h, colon: true });
      x += Math.max(1, item.w / totalLen);
      last = idx + 1;
    }
    var rest = item.str.slice(last);
    if (rest) out.push({ str: rest, x: x, w: item.w * (rest.length / totalLen), h: item.h, colon: false });
    return out;
  }

  function lineSegs(line) {
    var segs = [];
    for (var i = 0; i < line.items.length; i++) {
      var parts = splitItem(line.items[i]);
      for (var j = 0; j < parts.length; j++) segs.push(parts[j]);
    }
    return segs;
  }

  /** Satirdaki "etiket : değer" çiftlerini çıkarır. */
  function parsePairs(line) {
    var segs = lineSegs(line);
    var colonIdx = [];
    for (var i = 0; i < segs.length; i++) if (segs[i].colon) colonIdx.push(i);
    if (!colonIdx.length) return [];

    if (colonIdx.length === 1) {
      var ci = colonIdx[0];
      var label = joinSegs(segs.slice(0, ci));
      var value = joinSegs(segs.slice(ci + 1));
      if (!label) return [];
      return [{ label: label, value: value }];
    }

    // Ardışik ikonları ayıran geçerli bölme noktalarını bul:
    // aday boşluklar büyükten küçüğe denenir; sol taraf eksiksiz bir
    // "etiket : değer" çifti, sağ taraf ise yeni bir çiftin başlangıcı
    // (boş olmayan etiket) oluşturuyorsa bölünür.
    function leftValid(a, b) {
      var colon = -1;
      for (var q = a; q <= b; q++) if (segs[q].colon) { colon = q; break; }
      if (colon < 0 || colon >= b) return false; // ikon yoksa veya değeri yoksa
      return joinSegs(segs.slice(a, colon)) !== '';
    }
    function rightStartsPair(a) {
      var colon = -1;
      for (var q = a; q < segs.length; q++) if (segs[q].colon) { colon = q; break; }
      if (colon < 0 || colon >= segs.length - 1) return false;
      return joinSegs(segs.slice(a, colon)) !== '';
    }

    var cuts = [];
    var rangeStart = 0;
    for (var k = 0; k < colonIdx.length - 1; k++) {
      var ib = colonIdx[k + 1];
      var candidates = [];
      for (var j = colonIdx[k]; j < ib; j++) {
        var gap = segs[j + 1].x - (segs[j].x + segs[j].w);
        if (gap >= 10) candidates.push({ at: j, gap: gap });
      }
      candidates.sort(function (m, n) { return n.gap - m.gap; });
      var chosen = -1;
      for (var ci2 = 0; ci2 < candidates.length; ci2++) {
        var cut = candidates[ci2].at;
        if (leftValid(rangeStart, cut) && rightStartsPair(cut + 1)) { chosen = cut; break; }
      }
      cuts.push(chosen);
      if (chosen >= 0) rangeStart = chosen + 1;
    }

    var ranges = [];
    var start = 0;
    for (var c = 0; c < cuts.length; c++) {
      if (cuts[c] >= 0) { ranges.push([start, cuts[c]]); start = cuts[c] + 1; }
    }
    ranges.push([start, segs.length - 1]);

    var pairs = [];
    for (var r = 0; r < ranges.length; r++) {
      var a = ranges[r][0], b = ranges[r][1];
      var colon = -1;
      for (var q = a; q <= b; q++) if (segs[q].colon) { colon = q; break; }
      if (colon < 0) continue;
      var lb = joinSegs(segs.slice(a, colon));
      var vl = joinSegs(segs.slice(colon + 1, b + 1));
      if (lb) pairs.push({ label: lb, value: vl });
    }
    return pairs;
  }

  /* ---------- boşlukla hücrelere bölme (tablolar) ---------- */

  function splitCells(line, minGap) {
    var cells = [];
    var cur = null;
    for (var i = 0; i < line.items.length; i++) {
      var it = line.items[i];
      if (cur) {
        var gap = it.x - (cur.x + cur.w);
        if (gap >= minGap) {
          cells.push(cur);
          cur = { items: [it], x: it.x, w: it.w };
        } else {
          cur.items.push(it);
          cur.w = (it.x + it.w) - cur.x;
        }
      } else {
        cur = { items: [it], x: it.x, w: it.w };
      }
    }
    if (cur) cells.push(cur);
    return cells.map(function (c) {
      return { text: joinSegs(c.items), x: c.x, w: c.w, center: c.x + c.w / 2 };
    });
  }

  var DATE_RE = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/;

  function isDateCell(t) { return DATE_RE.test(String(t || '').trim()); }

  function isNumericCell(t) {
    var s = String(t || '').trim();
    if (s === '-' || s === '–' || s === '—') return true;
    return FmtRef.parseNumber(s) !== null;
  }

  /* Para çözümleyici: mümkünse Fmt, değilse yerel yedek */
  var FmtRef = (function () {
    var g = typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : {});
    if (typeof module === 'object' && module.exports) {
      try { return require('./format.js'); } catch (e) { /* yedek */ }
    }
    if (g.Fmt && typeof g.Fmt.parseNumber === 'function') return g.Fmt;
    return { parseNumber: function (s) {
      var t = String(s || '').trim().replace(/\s*₺\s*$/i, '').replace(/\s*TL\s*$/i, '').trim();
      if (!t || !/^[-+]?[\d.,\s]+$/.test(t)) return null;
      if (/\d\s+\d/.test(t)) return null; // iki ayrı sayı birleşmiş
      t = t.replace(/\s/g, '');
      var lc = t.lastIndexOf(','), ld = t.lastIndexOf('.');
      if (lc > -1 && ld > -1) t = lc > ld ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
      else if (lc > -1) t = (t.length - lc - 1 === 3 && t.indexOf(',') !== lc) ? t.replace(/,/g, '') : t.replace(',', '.');
      else if (ld > -1) {
        var dots = (t.match(/\./g) || []).length;
        if (dots > 1 || (t.length - ld - 1 === 3)) t = t.replace(/\./g, '');
      }
      var n = parseFloat(t);
      return isNaN(n) ? null : n;
    } };
  })();

  /* ---------- başlık tespiti ---------- */

  function matchTitle(line) {
    var nt = normTitle(line.text);
    if (!nt || nt.length < 5) return null;
    var best = null;
    for (var i = 0; i < TITLES.length; i++) {
      var m = TITLES[i].match;
      if (nt.indexOf(m) > -1) {
        if (!best || m.length > best.match.length) best = TITLES[i];
      }
    }
    if (!best) return null;
    // Uzun cümleler başlık olamaz
    if (nt.length > best.match.length + 60) return null;
    return best;
  }

  function median(values) {
    if (!values.length) return 9;
    var s = values.slice().sort(function (a, b) { return a - b; });
    return s[Math.floor(s.length / 2)];
  }

  /* ---------- ana ayrıştırma ---------- */

  function parsePages(pages) {
    var lines = itemsToLines(pages);
    var chars = 0;
    var sizes = [];
    for (var i = 0; i < lines.length; i++) {
      chars += lines[i].text.length;
      if (lines[i].h > 0) sizes.push(lines[i].h);
    }
    if (chars < 40) {
      return { error: 'NO_TEXT', message: 'PDF içinde metin bulunamadı.' };
    }
    var bodySize = median(sizes);

    // Başlık satırlarını işaretle (boyut kapısı ile sahte başlıkları ele)
    var marked = [];
    for (var li = 0; li < lines.length; li++) {
      var t = matchTitle(lines[li]);
      var isTitle = false;
      if (t) {
        if (!lines[li].h || lines[li].h >= bodySize * 1.25) isTitle = true;
        // Başlık metnine çok yakın kısa satırlar boyut kapısına takılmayabilir
        else if (normTitle(lines[li].text).length <= t.match.length + 12) isTitle = true;
      }
      marked.push(isTitle ? t : null);
    }

    var report = {
      reportDate: null,
      name: null,
      summaryRows: [],
      summaryTotals: null,
      credits: [],
      applications: [],
      statuses: [],
      warnings: []
    };

    // 1) Genel başlık çiftleri (rapor tarihi, ad soyad)
    for (var hi = 0; hi < lines.length; hi++) {
      if (marked[hi]) continue;
      var pairs0 = parsePairs(lines[hi]);
      for (var pi = 0; pi < pairs0.length; pi++) {
        var nl = normLabel(pairs0[pi].label);
        if (nl === 'rapor tarihi' && !report.reportDate) report.reportDate = pairs0[pi].value.trim();
        if (nl === 'adı soyadı' && !report.name) report.name = pairs0[pi].value.trim();
        if (nl === 'müşteri tckn' || nl === 'başvuru numarası') {
          // kişisel veri saklanmaz
        }
      }
    }

    // 2) Bölüm sınırları
    function findSection(key, from) {
      for (var i = from || 0; i < marked.length; i++) {
        if (marked[i] && marked[i].key === key) return i;
      }
      return -1;
    }
    function nextTitleAfter(idx) {
      for (var i = idx + 1; i < marked.length; i++) if (marked[i]) return i;
      return lines.length;
    }

    // 3) Özet tablosu
    var ozetStart = findSection('ozet');
    if (ozetStart >= 0) {
      var ozetEnd = Math.min(nextTitleAfter(ozetStart), findSection('detay') >= 0 ? findSection('detay') : lines.length);
      if (ozetEnd <= ozetStart) ozetEnd = nextTitleAfter(ozetStart);
      for (var zi = ozetStart + 1; zi < ozetEnd; zi++) {
        var zl = lines[zi];
        if (isFootnote(zl.text) || isPageJunk(zl.text)) continue;
        parseSummaryRow(zl, report);
      }
    }

    // 4) Detay blokları
    var detayStart = findSection('detay');
    if (detayStart >= 0) {
      var detayEnd = nextTitleAfter(detayStart);
      parseDetail(lines, marked, detayStart + 1, detayEnd, report);
    }

    // 5) Bireysel kredi başvuruları
    var basvuruStart = findSection('basvuru');
    if (basvuruStart >= 0) {
      var basvuruEnd = nextTitleAfter(basvuruStart);
      for (var bi = basvuruStart + 1; bi < basvuruEnd; bi++) {
        var bl = lines[bi];
        if (isFootnote(bl.text) || isPageJunk(bl.text)) continue;
        var app = parseApplicationRow(bl);
        if (app) report.applications.push(app);
      }
    }

    // 6) Durum bölümleri (fatura, ihale, senet, çek, kurul, teslim)
    var STATUS_KEYS = { fatura: 1, ihale: 1, senet: 1, cek: 1, cekYasak: 1, kurul: 1, teslim: 1 };
    for (var si = 0; si < marked.length; si++) {
      if (!marked[si] || !STATUS_KEYS[marked[si].key]) continue;
      var secEnd = nextTitleAfter(si);
      var bodyLines = [];
      var titleText = lines[si].text;
      for (var sj = si + 1; sj < secEnd; sj++) {
        var st = lines[sj].text;
        if (isFootnote(st) || isPageJunk(st)) continue;
        if (st) bodyLines.push(st);
      }
      var body = bodyLines.join(' ').replace(/\s+/g, ' ').trim();
      var ok = /bulunmamaktadır|bildirilmemiştir|bulunamamıştır|bulunmamaktadır\.?/i.test(body) ||
               body.length === 0;
      report.statuses.push({ key: marked[si].key, title: titleText, text: body, ok: ok });
    }

    // Doğrulama
    if (!report.credits.length && !report.summaryRows.length) {
      return {
        error: 'PARSE_FAILED',
        message: 'Rapor metni bulundu fakat tanınan bir tablo yapısı oluşturulamadı.',
        lines: lines.slice(0, 40).map(function (l) { return l.text; })
      };
    }
    if (!report.reportDate) {
      report.warnings.push('Rapor tarihi okunamadı.');
      var d = new Date();
      report.reportDate = pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear();
    }
    if (!report.credits.length && report.summaryRows.length) {
      report.warnings.push('Detay bölümü boş görünüyor, özet tablosu kullanıldı.');
    }
    return report;
  }

  function pad(x) { return x < 10 ? '0' + x : String(x); }

  function parseSummaryRow(line, report) {
    if (isFootnote(line.text) || isPageJunk(line.text)) return;
    // Baştan itibaren metin hücreleri, sonda en az 3 sayısal hücre
    var cells = splitCells(line, 28);
    if (cells.length < 4) return;
    var tail = cells.slice(cells.length - 3);
    if (!tail.every(function (c) { return isNumericCell(c.text); })) return;
    var labelCells = cells.slice(0, cells.length - 3);
    var label = labelCells.map(function (c) { return c.text; }).join(' ').trim();
    if (!label) return;
    // Başlık satırı değil (içinde "kredi türü" varsa atla)
    var nlabel = normLabel(label);
    if (nlabel === 'kredi türü' || nlabel.indexOf('kredi limiti') === 0) return;

    var nums = tail.map(function (c) { return FmtRef.parseNumber(c.text); });
    var row = { type: label, count: nums[0], limit: nums[1], debt: nums[2] };

    var totalKey = null;
    for (var i = 0; i < TOTAL_KEYS.length; i++) {
      if (nlabel.indexOf(TOTAL_KEYS[i].match) > -1) { totalKey = TOTAL_KEYS[i].key; break; }
    }
    if (totalKey) {
      if (!report.summaryTotals) report.summaryTotals = {};
      report.summaryTotals[totalKey] = row;
    } else {
      // Aynı tür tekrar varsa birleştir
      var existing = null;
      for (var j = 0; j < report.summaryRows.length; j++) {
        if (normLabel(report.summaryRows[j].type) === nlabel) { existing = report.summaryRows[j]; break; }
      }
      if (existing) {
        existing.count = (existing.count || 0) + (row.count || 0);
        if (row.limit !== null) existing.limit = (existing.limit || 0) + row.limit;
        if (row.debt !== null) existing.debt = (existing.debt || 0) + row.debt;
      } else {
        report.summaryRows.push(row);
      }
    }
  }

  function parseDetail(lines, marked, from, to, report) {
    var pendingBank = '';
    var lastBank = '';
    var cur = null;

    function push() {
      if (!cur) return;
      if (cur.debt === null && cur.limit === null && !cur.type) {
        // anlamsız blok
        report.warnings.push('Eksik detay bloğu atlandı' + (cur.bank ? ' (' + cur.bank + ')' : '') + '.');
      } else {
        report.credits.push(finalizeCredit(cur));
      }
      cur = null;
    }

    for (var i = from; i < to; i++) {
      var line = lines[i];
      if (marked[i] || isFootnote(line.text) || isPageJunk(line.text)) continue;
      var pairs = parsePairs(line);

      if (!pairs.length) {
        // Düz metin satiri = bir sonraki banka başliği (veya ilk bloktan önce)
        var txt = cleanup(line.text);
        if (txt && txt.length <= 70 && !/imzalan/i.test(txt)) pendingBank = txt;
        continue;
      }

      var starts = false;
      for (var p = 0; p < pairs.length; p++) {
        if (normLabel(pairs[p].label) === 'son güncelleme tarihi') { starts = true; break; }
      }
      if (starts) {
        push();
        // Sayfa geçişinde banka başlığı düşmüşse (ör. kayıt sayfa 2'de
        // başlıyorsa) önceki kaydın bankasından devral.
        var bank = pendingBank || lastBank || '';
        cur = { bank: bank, extra: {}, debt: null, limit: null, overdue: null, installment: null };
        if (bank) lastBank = bank;
        pendingBank = '';
      }
      if (!cur) {
        // detay başlangıcından önce çiftler (özet vb.) — yok say
        continue;
      }
      for (var q = 0; q < pairs.length; q++) {
        applyPair(cur, pairs[q]);
      }
    }
    push();
  }

  function applyPair(credit, pair) {
    var nl = normLabel(pair.label);
    var mapped = FIELD_MAP[nl];
    if (mapped) {
      if (mapped.kind === 'money') credit[mapped.name] = FmtRef.parseNumber(pair.value);
      else credit[mapped.name] = pair.value;
    } else if (nl) {
      credit.extra[nl] = pair.value;
    }
  }

  function finalizeCredit(cur) {
    return {
      bank: cur.bank || '',
      type: cur.type || '',
      lastUpdate: cur.lastUpdate || '',
      openDate: cur.openDate || '',
      limit: cur.limit === undefined ? null : cur.limit,
      installment: cur.installment === undefined ? null : cur.installment,
      overdue: cur.overdue === undefined ? null : cur.overdue,
      debt: cur.debt === undefined ? null : cur.debt,
      relation: cur.relation || '',
      extra: cur.extra || {}
    };
  }

  function parseApplicationRow(line) {
    var cells = splitCells(line, 28);
    var dateIdx = -1;
    var dateText = '';
    var inlineMember = '';
    for (var i = 0; i < cells.length; i++) {
      var ct = String(cells[i].text || '').trim();
      // Dar kolon aralığında tarih ile üye adı tek hücrede kalabilir:
      // "12/09/2026 QNB BANK A.Ş."
      var m = ct.match(/^(\d{1,2}\/\d{1,2}\/\d{4})\s+([\s\S]*)$/);
      if (m && isDateCell(m[1])) {
        dateIdx = i; dateText = m[1]; inlineMember = m[2].trim(); break;
      }
      if (isDateCell(ct)) {
        dateIdx = i; dateText = ct; inlineMember = ''; break;
      }
    }
    if (dateIdx < 0) return null;
    var rest = cells.slice(dateIdx + 1);
    if (inlineMember) rest = [{ text: inlineMember }].concat(rest);
    if (rest.length < 2) return null;
    var amount = null;
    var last = rest[rest.length - 1];
    if (isNumericCell(last.text)) {
      amount = FmtRef.parseNumber(last.text);
      rest = rest.slice(0, rest.length - 1);
    }
    if (rest.length < 1) return null;
    return {
      date: dateText,
      member: rest[0] ? rest[0].text : '',
      channel: rest[1] ? rest[1].text : '',
      type: rest[2] ? rest[2].text : '',
      amount: amount
    };
  }

  /* ---------- dışa açılanlar ---------- */

  return {
    parsePages: parsePages,
    itemsToLines: itemsToLines,
    parsePairs: parsePairs,
    splitCells: splitCells,
    normLabel: normLabel,
    matchTitle: matchTitle
  };
});
