/*
 * Risk Takip — arayüz katmanı.
 */
(function () {
  'use strict';

  var F, D, S; // Fmt, Diff, Store (init'de bağlanır)
  var actions = {};
  var activeTab = 'dashboard';
  var cardsSeg = 'report';
  var selectedReportIndex = 0;
  var modalStack = [];

  /* ---------- küçük yardımcılar ---------- */

  function esc(s) {
    return F.escapeHtml(s);
  }

  function money(n, o) { return F.money(n, o); }

  function chipFor(delta, opts) {
    opts = opts || {};
    if (delta === null || delta === undefined) return '<span class="chip flat">—</span>';
    var info = F.deltaInfo(delta);
    var dir = info.dir;
    if (dir === 'flat') return '<span class="chip flat">±0 ₺</span>';
    // Borçta artış = kötü (kırmızı), azalış = iyi (yeşil)
    var cls = dir === 'up' ? 'up' : 'down';
    if (opts.invert) cls = dir === 'up' ? 'down' : 'up';
    var label = opts.hideArrow ? money(Math.abs(delta)) : info.text;
    return '<span class="chip ' + cls + '">' + esc(label) + '</span>';
  }

  function deltaClass(delta, opts) {
    if (delta === null || delta === undefined || Math.abs(delta) < 0.005) return 'delta-flat';
    var up = delta > 0;
    if (opts && opts.invert) up = !up;
    return up ? 'delta-up' : 'delta-down';
  }

  function typeBadge(t) {
    var type = t || 'Kredi';
    return '<span class="badge">' + esc(type) + '</span>';
  }

  function utilBar(debt, limit) {
    if (!limit || limit <= 0) return '';
    var pct = Math.max(0, Math.min(100, (debt / limit) * 100));
    var warn = pct >= 90 ? ' class="warn"' : '';
    return '<div class="meter"><i' + warn + ' style="width:' + pct.toFixed(1) + '%"></i></div>';
  }

  function toast(msg, kind) {
    var root = document.getElementById('toast-root');
    var t = document.createElement('div');
    t.className = 'toast' + (kind ? ' ' + kind : '');
    t.textContent = msg;
    root.appendChild(t);
    requestAnimationFrame(function () { t.classList.add('show'); });
    setTimeout(function () {
      t.classList.remove('show');
      setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 300);
    }, 2600);
  }

  function busy(show, text) {
    var b = document.getElementById('busy-root');
    if (text) document.getElementById('busy-text').textContent = text;
    if (show) b.removeAttribute('hidden'); else b.setAttribute('hidden', '');
  }

  /* ---------- modal altyapısı ---------- */

  function openModal(html, opts) {
    opts = opts || {};
    var root = document.getElementById('modal-root');
    var veil = document.createElement('div');
    veil.className = 'modal-veil';
    var modal = document.createElement('div');
    modal.className = 'modal';
    modal.innerHTML = (opts.grab === false ? '' : '<div class="modal-grab"></div>') + html;
    root.appendChild(veil);
    root.appendChild(modal);
    var entry = { veil: veil, modal: modal, onClose: opts.onClose, dismissable: opts.dismissable !== false };
    modalStack.push(entry);
    requestAnimationFrame(function () {
      veil.classList.add('show');
      modal.classList.add('show');
    });
    if (entry.dismissable) {
      veil.addEventListener('click', function () { closeModal(entry); });
    }
    entry.close = function () { closeModal(entry); };
    return entry;
  }

  function closeModal(entry) {
    entry = entry || modalStack[modalStack.length - 1];
    if (!entry) return;
    var i = modalStack.indexOf(entry);
    if (i < 0) return;
    modalStack.splice(i, 1);
    entry.veil.classList.remove('show');
    entry.modal.classList.remove('show');
    setTimeout(function () {
      if (entry.veil.parentNode) entry.veil.parentNode.removeChild(entry.veil);
      if (entry.modal.parentNode) entry.modal.parentNode.removeChild(entry.modal);
    }, 230);
    if (entry.onClose) { try { entry.onClose(); } catch (e) { /* yoksay */ } }
  }

  function closeTopModal() {
    if (!modalStack.length) return false;
    var top = modalStack[modalStack.length - 1];
    if (top.dismissable === false) return true; // kapatılamaz (ör. meşgul) — tüket
    closeModal(top);
    return true;
  }

  function confirmDialog(title, message, okLabel, danger) {
    return new Promise(function (resolve) {
      var m = openModal(
        '<h3>' + esc(title) + '</h3>' +
        '<p class="desc">' + esc(message) + '</p>' +
        '<div class="modal-actions">' +
        '<button class="btn btn-ghost" data-act="no">Vazgeç</button>' +
        '<button class="btn ' + (danger ? 'btn-danger' : 'btn-primary') + '" data-act="yes">' + esc(okLabel || 'Onayla') + '</button>' +
        '</div>',
        { onClose: function () { resolve(false); } }
      );
      m.modal.querySelector('[data-act="no"]').onclick = function () { closeModal(m); };
      m.modal.querySelector('[data-act="yes"]').onclick = function () {
        m.onClose = null; resolve(true); closeModal(m);
      };
    });
  }

  /* ---------- veri sorguları ---------- */

  function reportsSorted() { return S.sortedReports(); }

  function reportPair(index) {
    var list = reportsSorted();
    return { cur: list[index] || null, prev: list[index + 1] || null, list: list };
  }

  function manualTotals() {
    var st = S.get();
    var t = { count: st.manual.length, debt: 0, limit: 0, overdue: 0 };
    st.manual.forEach(function (m) {
      t.debt += m.debt || 0;
      t.limit += m.limit || 0;
      t.overdue += m.overdue || 0;
    });
    return t;
  }

  function creditHistory(key) {
    var list = reportsSorted().slice().reverse(); // eskiden yeniye
    var out = [];
    list.forEach(function (r, i) {
      var match = matchInReport(r, key);
      if (match) {
        out.push({ report: r, credit: match });
      }
    });
    return out;
  }

  function matchInReport(report, key) {
    var cands = report.credits || [];
    for (var i = 0; i < cands.length; i++) {
      if (D.creditKey(cands[i]) === key) return cands[i];
    }
    return null;
  }

  /* ---------- görünüm: Panel ---------- */

  /** Rapor kontenjanı kartı: günde 1, ayda 4, yılda 24 + e-Devlet butonu. */
  function quotaHtml() {
    var q = Quota.compute(S.get().reports, new Date());
    function cell(c, label) {
      var cls = c.remaining === 0 ? 'q-zero'
        : (c.used / c.limit >= 0.75 ? 'q-low' : 'q-ok');
      return '<div class="quota-cell">' +
        '<div class="quota-num ' + cls + '">' + c.remaining + '</div>' +
        '<div class="quota-label">' + label + '</div>' +
        '<div class="quota-sub">' + c.used + '/' + c.limit + ' kullanıldı</div>' +
        '</div>';
    }
    return '<div class="card quota-card">' +
      '<div class="section-title" style="margin-top:0">Rapor Kontenjanı</div>' +
      '<div class="quota-grid">' +
      cell(q.day, 'Bugün') +
      cell(q.month, 'Bu Ay') +
      cell(q.year, 'Bu Yıl') +
      '</div>' +
      '<button class="btn btn-primary" id="dash-gov" style="width:100%">🌐 e-Devlet\'ten Rapor Al</button>' +
      '<div class="small muted" style="text-align:center;margin-top:8px">Günde 1, ayda 4, yılda 24 hakkınız var. Sayaç, uygulamaya eklediğiniz raporlara göre hesaplanır.</div>' +
      '</div>';
  }

  function renderDashboard() {
    var v = document.getElementById('view-dashboard');
    var st = S.get();
    var list = reportsSorted();

    if (!list.length && !st.manual.length) {
      v.innerHTML =
        '<div class="card empty">' +
        '<div class="empty-icon">' +
        '<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="#fff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' +
        '<path d="M7 3.5h7.5L19 8v12.5H7z"/><path d="M14 3.5V8h5"/><path d="M10 13h6M10 16.5h6"/></svg>' +
        '</div>' +
        '<h3>Raporunuzu yükleyin</h3>' +
        '<p>e-Devlet\'ten indirdiğiniz <b>TBB Risk Merkezi Raporu</b> PDF\'ini yükleyin; kartlarınız, limitleriniz ve borçlarınız burada listelensin, her yeni raporla artış/azalışları takip edin.</p>' +
        '<button class="btn btn-primary" id="dash-import">PDF\'den Rapor Yükle</button>' +
        '</div>' +
        quotaHtml() +
        '<div class="card card-tight">' +
        '<div class="section-title" style="margin-top:0">Nasıl çalışır?</div>' +
        '<div class="row"><div class="row-main"><div class="row-title">1. Raporu alın</div><div class="row-sub">e-Devlet → Risk Merkezi Raporu Başvurusu → PDF indir</div></div></div>' +
        '<div class="row"><div class="row-main"><div class="row-title">2. Yükleyin</div><div class="row-sub">Her ay ya da istediğinizde; veriler cihazınızda kalır</div></div></div>' +
        '<div class="row"><div class="row-main"><div class="row-title">3. Takip edin</div><div class="row-sub">Yeni raporda artış/azalışlar renkli olarak görünür</div></div></div>' +
        '</div>';
      var bi = document.getElementById('dash-import');
      if (bi) bi.onclick = function () { actions.pickPdf(); };
      var bg0 = document.getElementById('dash-gov');
      if (bg0) bg0.onclick = function () { actions.openGov(); };
      return;
    }

    var latest = list[0];
    var pair = reportPair(0);
    var html = '';

    if (latest) {
      var totals = D.reportTotals(latest);
      var d = pair.prev ? D.diffReports(pair.prev, latest) : null;
      var mt = manualTotals();
      var allDebt = totals.debt + mt.debt;

      html +=
        '<div class="hero">' +
        '<div class="hero-label">Toplam Borç' + (mt.count ? ' (rapor + manuel)' : '') + '</div>' +
        '<div class="hero-amount">' + esc(money(allDebt)) + '</div>' +
        '<div class="hero-sub">' +
        (d ? chipFor(d.totals.debtDelta) + '<span>önceki rapora göre</span>' : '<span class="chip">ilk rapor</span>') +
        '<span>・</span><span>Rapor: ' + esc(F.dateTR(latest.reportDate)) + '</span>' +
        '</div></div>';

      // Uyarı
      var totalOverdue = totals.overdue + mt.overdue;
      if (totalOverdue > 0) {
        html += '<div class="notice danger">⚠ <span><b>' + esc(money(totalOverdue)) + '</b> gecikmeli borç görünüyor. Gecikmeli borç kredi notunuzu hızlı düşürür — ödemeyi önceliklendirin.</span></div>';
      }

      // İstatistikler
      var ulim = totals.usageLimit > 0 ? totals.usageLimit : totals.limit;
      var udebt = totals.usageLimit > 0 ? totals.usageDebt : totals.debt;
      html += '<div class="stat-grid">' +
        statTile('Toplam Limit', money(totals.limit), d ? chipFor(d.totals.limitDelta, { invert: true }) : '') +
        statTile('Gecikmeli Borç', money(totals.overdue), d ? chipFor(d.totals.overdueDelta) : '') +
        statTile('Limit Kullanımı', pctText(totals), '<span class="chip info">' + esc(money(udebt, { symbol: false })) + ' / ' + esc(money(ulim, { symbol: false })) + '</span>') +
        (mt.count
          ? statTile('Manuel Kart', money(mt.debt), '<span class="chip info">' + mt.count + ' kart</span>')
          : '') +
        '</div>';

      // Kullanım çubuğu
      if (ulim > 0) {
        html += '<div class="card card-tight"><div class="stat-foot" style="justify-content:space-between"><span class="small muted">Limit kullanımı</span><b class="small">' + esc(pctNum(totals)) + '</b></div>' + utilBar(udebt, ulim) + '</div>';
      }

      // Rapor kontenjanı sayacı
      html += quotaHtml();

      // Grafik
      html += '<div class="card"><div class="section-title" style="margin-top:0">Borç Trendi</div>' + chartHtml(list.slice().reverse()) + '</div>';

      // Değişen kartlar
      if (d && d.credits.length) {
        var movers = d.credits.filter(function (c) { return c.status === 'both' && c.debtDelta; });
        if (movers.length) {
          html += '<div class="section-title">Bu Dönem Değişen Kartlar</div><div class="card">';
          movers.slice(0, 6).forEach(function (c) {
            html +=
              '<div class="row" data-key="' + esc(c.key) + '">' +
              '<div class="row-main">' +
              '<div class="row-title">' + esc(c.bank || 'Banka') + '</div>' +
              '<div class="row-sub">' + esc(c.type || '') + ' ・ ' + esc(money(c.prev.debt)) + ' → <b>' + esc(money(c.cur.debt)) + '</b></div>' +
              '</div>' +
              '<div class="row-end"><div class="row-delta ' + deltaClass(c.debtDelta) + '">' + esc(F.deltaInfo(c.debtDelta).text) + '</div></div>' +
              '</div>';
          });
          html += '</div>';
        }
        var news = d.credits.filter(function (c) { return c.status === 'new'; });
        if (news.length) {
          html += '<div class="notice info">🆕 Yeni görünen kart/lar: ' + news.map(function (c) { return esc(c.bank || c.type); }).join(', ') + '</div>';
        }
        var gones = d.credits.filter(function (c) { return c.status === 'gone'; });
        if (gones.length) {
          html += '<div class="notice">Kapanan/kaldırılan: ' + gones.map(function (c) { return esc(c.bank || c.type); }).join(', ') + '</div>';
        }
      }
    } else {
      html += '<div class="card"><p class="desc center muted">Henüz rapor yok. Aşağıdaki <b>+</b> düğmesiyle PDF yükleyebilirsiniz.</p></div>';
    }

    // Manuel kart özeti
    if (st.manual.length) {
      html += '<div class="section-title">Manuel Kartlar</div><div class="card">';
      st.manual.forEach(function (m) {
        html +=
          '<div class="row" data-manual="' + esc(m.id) + '">' +
          '<div class="row-main"><div class="row-title">' + esc(m.name) + '</div>' +
          '<div class="row-sub"><span class="badge manual">Manuel</span> ' + esc(m.type || '') + '</div></div>' +
          '<div class="row-end"><div class="row-amount">' + esc(money(m.debt)) + '</div>' +
          '<div class="row-sub" style="justify-content:flex-end">limit ' + esc(money(m.limit, { symbol: false })) + '</div></div>' +
          '</div>';
      });
      html += '</div>';
    }

    v.innerHTML = html;

    // Olaylar
    v.querySelectorAll('.row[data-key]').forEach(function (row) {
      row.onclick = function () { openCreditDetail(row.getAttribute('data-key')); };
    });
    v.querySelectorAll('.row[data-manual]').forEach(function (row) {
      row.onclick = function () { openManualForm(row.getAttribute('data-manual')); };
    });
    var bg = document.getElementById('dash-gov');
    if (bg) bg.onclick = function () { actions.openGov(); };
  }

  function pctText(t) {
    var u = D.utilization(t);
    return u === null ? '—' : F.pct(u, 0);
  }
  function pctNum(t) {
    var u = D.utilization(t);
    return u === null ? '—' : F.pct(u, 1);
  }

  function statTile(label, value, foot) {
    return '<div class="stat"><div class="stat-label">' + esc(label) + '</div>' +
      '<div class="stat-value">' + value + '</div>' +
      '<div class="stat-foot">' + (foot || '') + '</div></div>';
  }

  /* ---------- grafik ---------- */

  function chartHtml(list) {
    var pts = [];
    list.forEach(function (r) {
      var t = D.reportTotals(r);
      if (t.debt !== null) pts.push({ x: r.reportDate, debt: t.debt, limit: t.limit || 0 });
    });
    if (pts.length === 0) return '<p class="muted small center">Grafik için veri yok.</p>';
    if (pts.length === 1) return '<p class="muted small center">Trend için ikinci bir rapor yükleyin.</p>';

    var W = 340, H = 150, padL = 8, padR = 8, padT = 12, padB = 26;
    var maxV = 0;
    pts.forEach(function (p) { maxV = Math.max(maxV, p.debt, p.limit); });
    maxV = maxV * 1.12 || 1;
    var innerW = W - padL - padR, innerH = H - padT - padB;
    function X(i) { return padL + (pts.length === 1 ? innerW / 2 : (innerW * i) / (pts.length - 1)); }
    function Y(v) { return padT + innerH - (v / maxV) * innerH; }

    var debtLine = pts.map(function (p, i) { return X(i).toFixed(1) + ',' + Y(p.debt).toFixed(1); }).join(' ');
    var limitLine = pts.map(function (p, i) { return X(i).toFixed(1) + ',' + Y(p.limit).toFixed(1); }).join(' ');
    var area = 'M' + X(0).toFixed(1) + ',' + (padT + innerH) + ' L' + debtLine.replace(/ /g, ' L') + ' L' + X(pts.length - 1).toFixed(1) + ',' + (padT + innerH) + ' Z';

    var dots = pts.map(function (p, i) {
      return '<circle cx="' + X(i).toFixed(1) + '" cy="' + Y(p.debt).toFixed(1) + '" r="4" fill="#1d4ed8" stroke="#fff" stroke-width="2"><title>' +
        esc(F.dateTR(p.x)) + ': ' + esc(money(p.debt)) + '</title></circle>';
    }).join('');

    var labels = pts.map(function (p, i) {
      if (pts.length > 6 && i % 2 === 1 && i !== pts.length - 1) return '';
      var anchor = i === 0 ? 'start' : (i === pts.length - 1 ? 'end' : 'middle');
      return '<text x="' + X(i).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="' + anchor + '" font-size="10" fill="#7a86a1">' + esc(shortDate(p.x)) + '</text>';
    }).join('');

    return '<div class="chart-wrap">' +
      '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Borç trendi">' +
      '<defs><linearGradient id="ag" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" stop-color="#1d4ed8" stop-opacity=".28"/><stop offset="100%" stop-color="#1d4ed8" stop-opacity="0"/>' +
      '</linearGradient></defs>' +
      '<path d="' + area + '" fill="url(#ag)"/>' +
      '<polyline points="' + limitLine + '" fill="none" stroke="#b9c6e6" stroke-width="2" stroke-dasharray="5 5"/>' +
      '<polyline points="' + debtLine + '" fill="none" stroke="#1d4ed8" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>' +
      dots + labels +
      '</svg>' +
      '<div class="chart-legend"><span><i style="background:#1d4ed8"></i>Borç</span><span><i style="background:#b9c6e6"></i>Limit</span></div>' +
      '</div>';
  }

  function shortDate(dmy) {
    var m = String(dmy || '').match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
    if (!m) return dmy || '';
    return m[1] + '.' + m[2];
  }

  /* ---------- görünüm: Kartlar ---------- */

  function renderCards() {
    var v = document.getElementById('view-cards');
    var st = S.get();
    var list = reportsSorted();

    // Manuel sekmesi yoksa (elle eklenen kart yoksa) rapor segmentine dön
    if (cardsSeg === 'manual' && !st.manual.length) cardsSeg = 'report';

    var html =
      '<div class="seg">' +
      '<button data-seg="report" class="' + (cardsSeg === 'report' ? 'active' : '') + '">Rapor Kartları' + (list.length ? ' (' + list[0].credits.length + ')' : '') + '</button>' +
      (st.manual.length
        ? '<button data-seg="manual" class="' + (cardsSeg === 'manual' ? 'active' : '') + '">Manuel (' + st.manual.length + ')</button>'
        : '') +
      '</div>';

    if (cardsSeg === 'report') {
      if (!list.length) {
        html += '<div class="card empty"><h3>Henüz rapor yok</h3><p>Kartlarınızı görmek için e-Devlet risk raporunuzu yükleyin.</p>' +
          '<button class="btn btn-primary" id="cards-import">PDF\'den Rapor Yükle</button></div>';
      } else {
        var latest = list[0];
        var prev = list[1];
        var d = prev ? D.diffReports(prev, latest) : null;
        var totals = D.reportTotals(latest);
        var mt = manualTotals();

        html += '<div class="total-strip">' +
          '<div class="ts"><div class="ts-k">Rapor Borcu</div><div class="ts-v">' + esc(money(totals.debt)) + '</div></div>' +
          '<div class="ts"><div class="ts-k">Manuel</div><div class="ts-v">' + esc(money(mt.debt)) + '</div></div>' +
          '<div class="ts"><div class="ts-k">Genel</div><div class="ts-v">' + esc(money(totals.debt + mt.debt)) + '</div></div>' +
          '</div>';

        var credits = latest.credits.slice().sort(function (a, b) { return (b.debt || 0) - (a.debt || 0); });
        credits.forEach(function (c) {
          var key = D.creditKey(c);
          var change = null;
          if (d) {
            for (var i = 0; i < d.credits.length; i++) {
              if (d.credits[i].key === key && d.credits[i].status === 'both') { change = d.credits[i]; break; }
            }
          }
          html += creditCardHtml(c, change, latest);
        });

        if (!credits.length) {
          html += '<div class="card center muted">Bu raporda kredi/kart detayı bulunamadı.</div>';
        }
      }
    } else {
      if (!st.manual.length) {
        html += '<div class="card empty"><h3>Manuel kart yok</h3>' +
          '<p>Eklediğiniz manuel kartlar burada listelenir.</p></div>';
      } else {
        var mt2 = manualTotals();
        html += '<div class="total-strip">' +
          '<div class="ts"><div class="ts-k">Kart Sayısı</div><div class="ts-v">' + mt2.count + '</div></div>' +
          '<div class="ts"><div class="ts-k">Toplam Limit</div><div class="ts-v">' + esc(money(mt2.limit)) + '</div></div>' +
          '<div class="ts"><div class="ts-k">Toplam Borç</div><div class="ts-v">' + esc(money(mt2.debt)) + '</div></div>' +
          '</div>';
        st.manual.slice().sort(function (a, b) { return (b.debt || 0) - (a.debt || 0); }).forEach(function (m) {
          html +=
            '<div class="credit-card" data-manual="' + esc(m.id) + '">' +
            '<div class="credit-head"><div>' +
            '<div class="credit-bank">' + esc(m.name) + '</div>' +
            '<div class="credit-badges"><span class="badge manual">Manuel</span>' + typeBadge(m.type) +
            (m.overdue > 0 ? '<span class="badge danger">' + esc(money(m.overdue)) + ' gecikme</span>' : '') +
            '</div></div></div>' +
            '<div class="credit-figures"><span class="credit-debt">' + esc(money(m.debt)) + '</span>' +
            '<span class="credit-limit">/ limit ' + esc(money(m.limit)) + '</span></div>' +
            utilBar(m.debt, m.limit) +
            '<div class="credit-meta"><span>' + esc(m.note || '') + '</span><span>Düzenle ›</span></div>' +
            '</div>';
        });
      }
    }

    v.innerHTML = html;

    v.querySelectorAll('[data-seg]').forEach(function (b) {
      b.onclick = function () { cardsSeg = b.getAttribute('data-seg'); renderCards(); };
    });
    v.querySelectorAll('.credit-card[data-credit]').forEach(function (card) {
      card.onclick = function () { openCreditDetail(card.getAttribute('data-credit')); };
    });
    v.querySelectorAll('[data-manual]').forEach(function (card) {
      card.onclick = function () { openManualForm(card.getAttribute('data-manual')); };
    });
    var ci = document.getElementById('cards-import');
    if (ci) ci.onclick = function () { actions.pickPdf(); };
  }

  function creditCardHtml(c, change, report) {
    var key = D.creditKey(c);
    var deltaHtml = '';
    if (change && change.debtDelta !== null && change.debtDelta !== undefined) {
      deltaHtml = chipFor(change.debtDelta);
    }
    return '<div class="credit-card" data-credit="' + esc(key) + '">' +
      '<div class="credit-head"><div>' +
      '<div class="credit-bank">' + esc(c.bank || 'Bilinmeyen banka') + '</div>' +
      '<div class="credit-badges">' + typeBadge(c.type) +
      (c.relation ? '<span class="badge">' + esc(c.relation) + '</span>' : '') +
      (c.overdue > 0 ? '<span class="badge danger">' + esc(money(c.overdue)) + ' gecikme</span>' : '') +
      '</div></div>' +
      '<div>' + deltaHtml + '</div>' +
      '</div>' +
      '<div class="credit-figures"><span class="credit-debt">' + esc(money(c.debt)) + '</span>' +
      '<span class="credit-limit">/ limit ' + esc(money(c.limit)) + '</span></div>' +
      utilBar(c.debt, c.limit) +
      '<div class="credit-meta">' +
      '<span>' + (c.lastUpdate ? 'Son güncelleme: ' + esc(F.dateTR(c.lastUpdate)) : '') + '</span>' +
      '<span>' + (c.installment !== null && c.installment !== undefined ? 'Kalan taksit: ' + esc(money(c.installment)) : '') + '</span>' +
      '</div></div>';
  }

  /* ---------- görünüm: Rapor ---------- */

  function renderReport() {
    var v = document.getElementById('view-report');
    var list = reportsSorted();

    if (!list.length) {
      v.innerHTML = '<div class="card empty"><h3>Rapor yok</h3><p>İlk risk raporunuzu yükleyin; tüm detayları burada görün.</p>' +
        '<button class="btn btn-primary" id="rep-import">PDF\'den Rapor Yükle</button></div>';
      var ri = document.getElementById('rep-import');
      if (ri) ri.onclick = function () { actions.pickPdf(); };
      return;
    }

    if (selectedReportIndex >= list.length) selectedReportIndex = 0;
    var pair = reportPair(selectedReportIndex);
    var r = pair.cur;
    var d = pair.prev ? D.diffReports(pair.prev, r) : null;

    var html =
      '<div class="report-picker">' +
      '<select id="report-select">' +
      list.map(function (x, i) {
        return '<option value="' + i + '"' + (i === selectedReportIndex ? ' selected' : '') + '>' +
          esc(F.dateTR(x.reportDate)) + ' raporu' + (i === 0 ? ' — güncel' : '') + '</option>';
      }).join('') +
      '</select></div>';

    // Künye
    html += '<div class="card">' +
      '<div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start">' +
      '<div><div class="stat-label">Rapor Tarihi</div><div style="font-weight:800;font-size:1.15rem;margin-top:3px">' + esc(F.dateTR(r.reportDate)) + '</div></div>' +
      '<div style="text-align:right"><div class="stat-label">Yükleme</div><div class="small" style="margin-top:5px;font-weight:700">' + esc(F.dateTimeLocal(r.importedAt)) + '</div></div>' +
      '</div>' +
      (r.name ? '<div class="row-sub" style="margin-top:8px">Rapor sahibi: <b>' + esc(r.name) + '</b></div>' : '') +
      (r.warnings && r.warnings.length ? '<div class="notice" style="margin-top:11px;margin-bottom:0">⚠ ' + r.warnings.map(esc).join(' ・ ') + '</div>' : '') +
      '</div>';

    // Toplam şerit + delta
    var totals = D.reportTotals(r);
    html += '<div class="total-strip">' +
      '<div class="ts"><div class="ts-k">Kart / Kredi</div><div class="ts-v">' + totals.count + '</div></div>' +
      '<div class="ts"><div class="ts-k">Limit</div><div class="ts-v">' + esc(money(totals.limit)) + '</div></div>' +
      '<div class="ts"><div class="ts-k">Borç</div><div class="ts-v">' + esc(money(totals.debt)) + '</div></div>' +
      '</div>';
    if (d) {
      html += '<div class="notice info" style="align-items:center">Bu rapor bir önceki rapora göre: ' +
        '<span style="margin-left:auto">' + chipFor(d.totals.debtDelta) + '</span></div>';
    }

    // Özet tablosu
    if (r.summaryRows && r.summaryRows.length) {
      html += '<div class="section-title">Kredilerim Özet</div><div class="card" style="padding:6px 12px 10px">' +
        '<table class="summary-table"><thead><tr>' +
        '<th>Kredi Türü</th><th class="num">Adet</th><th class="num">Limit (₺)</th><th class="num">Borç (₺)</th>' +
        '</tr></thead><tbody>';
      r.summaryRows.forEach(function (row) {
        html += '<tr><td>' + esc(row.type) + '</td>' +
          '<td class="num">' + esc(F.int(row.count)) + '</td>' +
          '<td class="num">' + esc(row.limit === null || row.limit === undefined ? '—' : money(row.limit, { symbol: false })) + '</td>' +
          '<td class="num">' + esc(row.debt === null || row.debt === undefined ? '—' : money(row.debt, { symbol: false })) + '</td></tr>';
      });
      if (r.summaryTotals) {
        ['bireysel', 'yasal', 'varlik', 'genel'].forEach(function (k) {
          var t = r.summaryTotals[k];
          if (!t) return;
          var cls = k === 'genel' ? 'total' : 'sub';
          var label = { bireysel: 'BİREYSEL TOPLAM', yasal: 'YASAL TAKİP TOPLAM', varlik: 'VARLIK YÖNETİM TOPLAM', genel: 'GENEL TOPLAM' }[k];
          html += '<tr class="' + cls + '"><td>' + label + '</td>' +
            '<td class="num">' + esc(F.int(t.count)) + '</td>' +
            '<td class="num">' + esc(t.limit === null || t.limit === undefined ? '—' : money(t.limit, { symbol: false })) + '</td>' +
            '<td class="num">' + esc(t.debt === null || t.debt === undefined ? '—' : money(t.debt, { symbol: false })) + '</td></tr>';
        });
      }
      html += '</tbody></table></div>';
    }

    // Detay
    if (r.credits && r.credits.length) {
      html += '<div class="section-title">Kredilerim Detay (' + r.credits.length + ')</div>';
      r.credits.forEach(function (c) {
        var key = D.creditKey(c);
        var change = null;
        if (d) {
          for (var i = 0; i < d.credits.length; i++) {
            if (d.credits[i].key === key && d.credits[i].status === 'both') { change = d.credits[i]; break; }
          }
        }
        html += creditCardHtml(c, change, r);
      });
    }

    // Başvurular
    if (r.applications && r.applications.length) {
      html += '<div class="section-title">Bireysel Kredi Başvuruları</div><div class="card">';
      r.applications.forEach(function (a) {
        html += '<div class="app-row">' +
          '<div class="app-date">' + esc(F.dateTR(a.date)) + '</div>' +
          '<div class="app-main"><div class="app-bank">' + esc(a.member) + '</div>' +
          '<div class="app-sub">' + esc(a.type || '') + (a.channel ? ' ・ ' + esc(a.channel) : '') + (a.amount !== null && a.amount !== undefined ? ' ・ ' + esc(money(a.amount)) : '') + '</div></div>' +
          '</div>';
      });
      html += '</div>';
    }

    // Durum bölümleri
    if (r.statuses && r.statuses.length) {
      html += '<div class="section-title">Diğer Bilgiler</div><div class="card">';
      r.statuses.forEach(function (s) {
        html += '<div class="status-item">' +
          '<div class="status-ico ' + (s.ok ? 'ok' : 'bad') + '">' + (s.ok ? '✓' : '!') + '</div>' +
          '<div class="status-body"><div class="status-title">' + esc(s.title) + '</div>' +
          (s.text ? '<div class="status-text">' + esc(s.text) + '</div>' : '') +
          '</div></div>';
      });
      html += '</div>';
    }

    v.innerHTML = html;

    var sel = document.getElementById('report-select');
    if (sel) sel.onchange = function () {
      selectedReportIndex = parseInt(sel.value, 10) || 0;
      renderReport();
      document.getElementById('views').scrollTop = 0;
    };
    v.querySelectorAll('.credit-card[data-credit]').forEach(function (card) {
      card.onclick = function () { openCreditDetail(card.getAttribute('data-credit'), selectedReportIndex); };
    });
  }

  /* ---------- görünüm: Geçmiş ---------- */

  function renderHistory() {
    var v = document.getElementById('view-history');
    var list = reportsSorted();

    if (!list.length) {
      v.innerHTML = '<div class="card empty"><h3>Geçmiş boş</h3><p>Her yüklediğiniz rapor burada birikecek; artış/azalışları zaman içinde takip edebileceksiniz.</p>' +
        '<button class="btn btn-primary" id="hist-import">PDF\'den Rapor Yükle</button></div>';
      var hi = document.getElementById('hist-import');
      if (hi) hi.onclick = function () { actions.pickPdf(); };
      return;
    }

    var html = '<div class="section-title">' + list.length + ' Rapor</div>';
    list.forEach(function (r, i) {
      var totals = D.reportTotals(r);
      var older = list[i + 1];
      var delta = null;
      if (older) delta = D.reportTotals(older).debt !== null && totals.debt !== null ? totals.debt - D.reportTotals(older).debt : null;
      html +=
        '<div class="history-item" data-idx="' + i + '">' +
        '<div class="history-dot">' + esc(shortDate(r.reportDate)) + '</div>' +
        '<div class="history-main">' +
        '<div class="history-date">' + esc(F.dateTR(r.reportDate)) + '</div>' +
        '<div class="history-sub">' + totals.count + ' kart ・ limit ' + esc(money(totals.limit, { symbol: false })) + ' ・ ' + esc(F.dateTimeLocal(r.importedAt)) + '</div>' +
        '</div>' +
        '<div class="history-end">' +
        '<div class="history-debt">' + esc(money(totals.debt)) + '</div>' +
        '<div style="margin-top:4px">' + (delta !== null ? chipFor(delta) : '<span class="chip flat">ilk rapor</span>') + '</div>' +
        '</div>' +
        '<button class="icon-btn" style="color:var(--muted);width:36px;height:36px" data-del="' + i + '" aria-label="Sil">' +
        '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h16M9.5 7V5a1.5 1.5 0 0 1 1.5-1.5h2A1.5 1.5 0 0 1 14.5 5v2M6.5 7l.8 12a2 2 0 0 0 2 1.9h5.4a2 2 0 0 0 2-1.9l.8-12"/></svg>' +
        '</button>' +
        '</div>';
    });

    v.innerHTML = html;

    v.querySelectorAll('.history-item').forEach(function (item) {
      item.onclick = function (e) {
        if (e.target.closest('[data-del]')) return;
        selectedReportIndex = parseInt(item.getAttribute('data-idx'), 10) || 0;
        setTab('report');
      };
    });
    v.querySelectorAll('[data-del]').forEach(function (btn) {
      btn.onclick = function (e) {
        e.stopPropagation();
        var idx = parseInt(btn.getAttribute('data-del'), 10);
        var r = list[idx];
        confirmDialog('Rapor silinsin mi?', F.dateTR(r.reportDate) + ' tarihli rapor ve karşılaştırmalar silinecek. Bu işlem geri alınamaz.', 'Sil', true)
          .then(function (yes) { if (yes) actions.deleteReport(r.id); });
      };
    });
  }

  /* ---------- kredi detay modalı ---------- */

  function openCreditDetail(key, reportIndex) {
    var list = reportsSorted();
    var idx = reportIndex || 0;
    var pair = reportPair(idx);
    var r = pair.cur;
    if (!r) return;
    var c = matchInReport(r, key);
    if (!c) return;

    var change = null;
    if (pair.prev) {
      var d = D.diffReports(pair.prev, r);
      d.credits.forEach(function (x) {
        if (x.key === key && x.status === 'both') change = x;
      });
    }

    var hist = creditHistory(key);
    var util = (c.limit && c.limit > 0) ? ((c.debt || 0) / c.limit) * 100 : null;

    var html =
      '<h3>' + esc(c.bank || 'Kredi detayı') + '</h3>' +
      '<div class="credit-badges" style="margin-bottom:4px">' + typeBadge(c.type) +
      (c.relation ? '<span class="badge">' + esc(c.relation) + '</span>' : '') +
      (change ? chipFor(change.debtDelta) : '') + '</div>' +
      '<div class="detail-grid">' +
      cell('Toplam Borç', money(c.debt), c.overdue > 0 ? 'danger' : '') +
      cell('Limit', money(c.limit)) +
      cell('Gecikmeli Borç', money(c.overdue), c.overdue > 0 ? 'danger' : '') +
      cell('Kalan Taksit', c.installment !== null && c.installment !== undefined ? money(c.installment) : '—') +
      (c.lastUpdate ? cell('Son Güncelleme', F.dateTR(c.lastUpdate)) : '') +
      (c.openDate ? cell('Açılış Tarihi', F.dateTR(c.openDate)) : '') +
      (util !== null ? '<div class="detail-cell wide"><div class="k">Limit Kullanımı</div><div class="v">' + F.pct(util, 1) + '</div>' + utilBar(c.debt, c.limit) + '</div>' : '') +
      '</div>';

    if (hist.length > 1) {
      html += '<div class="section-title">Raporlara Göre Değişim</div>' +
        '<table class="hist-table"><thead><tr><th>Rapor</th><th class="num">Borç</th><th class="num">Değişim</th></tr></thead><tbody>';
      for (var i = hist.length - 1; i >= 0; i--) {
        var h = hist[i];
        var prevVal = i > 0 ? hist[i - 1].credit.debt : null;
        var dd = (prevVal !== null && prevVal !== undefined && h.credit.debt !== null) ? h.credit.debt - prevVal : null;
        html += '<tr><td>' + esc(F.dateTR(h.report.reportDate)) + '</td>' +
          '<td class="num">' + esc(money(h.credit.debt, { symbol: false })) + '</td>' +
          '<td class="num ' + (dd === null ? 'delta-flat' : deltaClass(dd)) + '">' + (dd === null ? '—' : esc(F.deltaInfo(dd).text.replace(' ₺', ''))) + '</td></tr>';
      }
      html += '</tbody></table>';
    }

    html += '<div class="modal-actions"><button class="btn btn-ghost btn-block" data-close>Kapat</button></div>';

    var m = openModal(html);
    m.modal.querySelector('[data-close]').onclick = function () { closeModal(m); };
  }

  function cell(k, v, cls) {
    return '<div class="detail-cell"><div class="k">' + esc(k) + '</div><div class="v ' + (cls || '') + '">' + esc(v) + '</div></div>';
  }

  /* ---------- manuel kart formu ---------- */

  /** Yalnızca mevcut manuel kartları düzenler/siler (yeni ekleme yok). */
  function openManualForm(id) {
    var st = S.get();
    var item = null;
    if (id) {
      st.manual.forEach(function (m) { if (m.id === id) item = m; });
    }
    if (!item) return; // ekleme seçeneği kaldırıldı

    var types = ['Kredi Kartı', 'Kredili Mevduat Hesabı', 'İhtiyaç Kredisi', 'Konut Kredisi', 'Taşıt Kredisi', 'Ticari Kredi', 'Diğer'];

    var html =
      '<h3>Kartı Düzenle</h3>' +
      '<p class="desc">Manuel kartınızın limitini, borcunu ve notunu güncelleyin.</p>' +
      '<div class="field"><label>Kart / Banka Adı *</label><input id="mf-name" maxlength="60" placeholder="Örn: Garanti BBVA" value="' + esc(item.name || '') + '"></div>' +
      '<div class="field-row">' +
      '<div class="field"><label>Tür</label><select id="mf-type">' +
      types.map(function (t) { return '<option' + (t === item.type ? ' selected' : '') + '>' + esc(t) + '</option>'; }).join('') +
      '</select></div>' +
      '<div class="field"><label>Limit (₺)</label><input id="mf-limit" inputmode="decimal" placeholder="0,00" value="' + esc(item.limit === '' || item.limit === null || item.limit === undefined ? '' : F.money(item.limit, { symbol: false })) + '"></div>' +
      '</div>' +
      '<div class="field-row">' +
      '<div class="field"><label>Toplam Borç (₺)</label><input id="mf-debt" inputmode="decimal" placeholder="0,00" value="' + esc(item.debt === '' || item.debt === null || item.debt === undefined ? '' : F.money(item.debt, { symbol: false })) + '"></div>' +
      '<div class="field"><label>Gecikmeli Borç (₺)</label><input id="mf-overdue" inputmode="decimal" placeholder="0,00" value="' + esc(!item.overdue ? '' : F.money(item.overdue, { symbol: false })) + '"></div>' +
      '</div>' +
      '<div class="field"><label>Not</label><input id="mf-note" maxlength="90" placeholder="İsteğe bağlı" value="' + esc(item.note || '') + '"></div>' +
      '<div class="modal-actions">' +
      '<button class="btn btn-danger" id="mf-del">Sil</button>' +
      '<button class="btn btn-ghost" id="mf-cancel">Vazgeç</button>' +
      '<button class="btn btn-primary" id="mf-save">Kaydet</button>' +
      '</div>';

    var m = openModal(html);
    m.modal.querySelector('#mf-cancel').onclick = function () { closeModal(m); };
    m.modal.querySelector('#mf-save').onclick = function () {
      var name = m.modal.querySelector('#mf-name').value.trim();
      if (!name) { toast('Kart adı gerekli', 'err'); return; }
      var data = {
        name: name,
        type: m.modal.querySelector('#mf-type').value,
        limit: F.parseInput(m.modal.querySelector('#mf-limit').value) || 0,
        debt: F.parseInput(m.modal.querySelector('#mf-debt').value) || 0,
        overdue: F.parseInput(m.modal.querySelector('#mf-overdue').value) || 0,
        note: m.modal.querySelector('#mf-note').value.trim()
      };
      closeModal(m);
      actions.updateManual(id, data);
    };
    var del = m.modal.querySelector('#mf-del');
    if (del) {
      del.onclick = function () {
        closeModal(m);
        confirmDialog('Kart silinsin mi?', item.name + ' manuel kartı silinecek.', 'Sil', true)
          .then(function (yes) { if (yes) actions.deleteManual(id); });
      };
    }
  }

  /* ---------- ayarlar / veri ---------- */

  function openSettings() {
    var st = S.get();
    var html =
      '<h3>Ayarlar</h3>' +
      '<div class="menu-list">' +
      menuItem('import', '📥', 'PDF\'den rapor yükle', 'e-Devlet risk raporu (.pdf)') +
      '<hr style="border:0;border-top:1px solid var(--line);margin:8px 4px">' +
      menuItem('export', '📤', 'Veriyi dışa aktar', st.reports.length + ' rapor, ' + st.manual.length + ' manuel kart') +
      menuItem('importjson', '📥', 'Veriyi içe aktar', 'Yedek JSON dosyası veya yapıştırma') +
      '<hr style="border:0;border-top:1px solid var(--line);margin:8px 4px">' +
      menuItem('reminder', '⏰', 'Rapor hatırlatıcısı', reminderSummary()) +
      menuItem('wipe', '🗑', 'Tüm verileri sil', 'Raporlar ve manuel kartlar', true) +
      menuItem('about', 'ℹ️', 'Hakkında', 'Sürüm 1.0.6') +
      '</div>';

    var m = openModal(html);
    m.modal.querySelectorAll('[data-menu]').forEach(function (b) {
      b.onclick = function () {
        var act = b.getAttribute('data-menu');
        closeModal(m);
        setTimeout(function () { handleMenu(act); }, 60);
      };
    });
  }

  function menuItem(id, ico, title, sub, danger) {
    return '<button class="menu-item' + (danger ? ' danger' : '') + '" data-menu="' + id + '">' +
      '<span class="mi-ico">' + ico + '</span>' +
      '<span>' + title + '<span class="mi-sub">' + esc(sub) + '</span></span></button>';
  }

  function handleMenu(act) {
    if (act === 'import') actions.pickPdf();
    else if (act === 'export') openExport();
    else if (act === 'importjson') openImportJson();
    else if (act === 'wipe') {
      confirmDialog('Tüm veriler silinsin mi?', 'Tüm raporlarınız ve manuel kartlarınız kalıcı olarak silinecek. Önce yedek almanız önerilir.', 'Hepsini Sil', true)
        .then(function (yes) { if (yes) actions.clearAll(); });
    } else if (act === 'reminder') openReminder();
    else if (act === 'about') openAbout();
  }

  /** Ayarlar menüsünde hatırlatıcı özeti: "Kapalı" ya da "1. ve 3. Cuma · 09:00" */
  function reminderSummary() {
    var st = S.get();
    var r = (st.settings && st.settings.reminder) || null;
    if (!r || !r.count) return 'Kapalı — ayda bir kaç kez hatırlat';
    var t = r.time || '09:00';
    if (r.mode !== 'custom') {
      return (r.count === 1 ? '1. Cuma' : '1. ve 3. Cuma') + ' · ' + t;
    }
    var days = (r.days || []).slice(0, r.count).join(' ve ');
    return days + ' · ' + t;
  }

  /** Ayın n. cumasının (1 → 1-7, 3 → 15-21) gelecek tarihini bulur. */
  function nextNthFriday(week) {
    var now = new Date();
    for (var off = 0; off < 4; off++) {
      var base = new Date(now.getFullYear(), now.getMonth() + off, 1);
      var first = new Date(base.getFullYear(), base.getMonth(), 1 + ((5 - base.getDay() + 7) % 7));
      var target = new Date(first.getFullYear(), first.getMonth(), first.getDate() + (week - 1) * 14);
      if (target.getTime() > now.getTime()) return target;
    }
    return null;
  }

  function friLabel(d) {
    return d ? d.getDate() + '.' + (d.getMonth() + 1) + '.' + d.getFullYear() : '';
  }

  /** Cuma modu etiketi: 1 bildirim → yalnız 1. Cuma */
  function fridayLabel(count) {
    return count === 1 ? '1. Cuma' : '1. ve 3. Cuma';
  }

  /**
   * Rapor hatırlatıcısı: ayda 1 veya 2 bildirim.
   * Zamanlama: varsayılan ayın 1. ve 3. haftasının cuması; istenirse özel gün(ler).
   * Kayıt → state.settings.reminder + Android köprüsü (AlarmManager).
   */
  function openReminder() {
    var st = S.get();
    var r = (st.settings && st.settings.reminder) || {};
    var sel = r.count === 0 ? 0 : (r.count === 1 || r.count === 2 ? r.count : 2);
    var mode = r.mode === 'custom' ? 'custom' : 'friday';
    var dayVals = (Array.isArray(r.days) && r.days.length ? r.days.slice() : [7, 17]).slice(0, 2);
    while (dayVals.length < 2) dayVals.push(7);
    var time = r.time || '09:00';

    var html =
      '<h3>Rapor Hatırlatıcısı</h3>' +
      '<p class="desc">Rapor hakkınızı hatırlayan bildirimler gelir — varsayılan her ayın <b>1. ve 3. haftasının cuması</b> ' +
      '<b>09:00</b>\'da «Risk raporunuzu çıkarınız».</p>' +
      '<div class="field"><label>Bildirim sayısı</label>' +
      '<div class="seg" id="rm-count">' +
      '<button data-c="0" class="' + (sel === 0 ? 'active' : '') + '">Kapalı</button>' +
      '<button data-c="1" class="' + (sel === 1 ? 'active' : '') + '">1 bildirim</button>' +
      '<button data-c="2" class="' + (sel === 2 ? 'active' : '') + '">2 bildirim</button>' +
      '</div></div>' +
      '<div id="rm-body"' + (sel ? '' : ' style="display:none"') + '>' +
      '<div class="field"><label>Zamanlama</label>' +
      '<div class="seg" id="rm-mode">' +
      '<button data-m="friday" class="' + (mode === 'friday' ? 'active' : '') + '">' + fridayLabel(sel) + '</button>' +
      '<button data-m="custom" class="' + (mode === 'custom' ? 'active' : '') + '">Özel gün</button>' +
      '</div></div>' +
      '<div class="field"><label id="rm-when-label">Sıradaki bildirimler</label><div id="rm-when"></div></div>' +
      '<div class="field"><label>Saat</label><input type="time" id="rm-time" value="' + esc(time) + '">' +
      '<div class="hint">Bildirimler en az bir gün önce planlanır; cihaz yeniden başlatıldığında otomatik kurulur.</div></div>' +
      '</div>' +
      '<div class="modal-actions">' +
      '<button class="btn btn-ghost" id="rm-cancel">Vazgeç</button>' +
      '<button class="btn btn-primary" id="rm-save">Kaydet</button>' +
      '</div>';

    var m = openModal(html, { dismissable: false });

    function renderWhen() {
      var box = m.modal.querySelector('#rm-when');
      var label = m.modal.querySelector('#rm-when-label');
      if (!box) return;
      if (mode === 'friday') {
        label.textContent = 'Sıradaki bildirimler';
        var parts = [];
        var f1 = nextNthFriday(1);
        if (f1) parts.push(friLabel(f1) + ' (1. cuma)');
        if (sel >= 2) {
          var f3 = nextNthFriday(3);
          if (f3) parts.push(friLabel(f3) + ' (3. cuma)');
        }
        box.innerHTML = '<div class="hint" style="margin:0">Her ayın 1. ve 3. haftasının cuması — sıradaki: <b>' +
          esc(parts.join(' ve ')) + '</b></div>';
      } else {
        label.textContent = 'Ayın hangi gün(leri)';
        var html2 = '<div class="rm-days">';
        var n = sel || 0;
        for (var i = 0; i < n; i++) {
          html2 +=
            '<label class="rm-day-item">Ayın ' +
            '<input type="number" class="rm-day" min="1" max="31" value="' + esc(String(dayVals[i] || '')) + '">' +
            ' günü</label>';
        }
        html2 += '</div>';
        box.innerHTML = html2;
      }
    }
    renderWhen();

    m.modal.querySelectorAll('#rm-count button').forEach(function (b) {
      b.onclick = function () {
        sel = parseInt(b.getAttribute('data-c'), 10) || 0;
        m.modal.querySelectorAll('#rm-count button').forEach(function (x) { x.classList.remove('active'); });
        b.classList.add('active');
        var body = m.modal.querySelector('#rm-body');
        body.style.display = sel ? '' : 'none';
        var fl = m.modal.querySelector('#rm-mode button[data-m="friday"]');
        if (fl) fl.textContent = fridayLabel(sel);
        if (sel) renderWhen();
      };
    });

    m.modal.querySelectorAll('#rm-mode button').forEach(function (b) {
      b.onclick = function () {
        mode = b.getAttribute('data-m') === 'custom' ? 'custom' : 'friday';
        m.modal.querySelectorAll('#rm-mode button').forEach(function (x) { x.classList.remove('active'); });
        b.classList.add('active');
        renderWhen();
      };
    });

    m.modal.querySelector('#rm-cancel').onclick = function () { closeModal(m); };
    m.modal.querySelector('#rm-save').onclick = function () {
      var days = dayVals.filter(function (d) { return d >= 1 && d <= 31; }).slice(0, 2);
      if (mode === 'custom' && sel) {
        var inputs = m.modal.querySelectorAll('.rm-day');
        if (inputs.length !== sel) { toast('Gün seçin', 'err'); return; }
        days = [];
        for (var i = 0; i < inputs.length; i++) {
          var v = parseInt(inputs[i].value, 10);
          if (!(v >= 1 && v <= 31)) { toast('Gün 1 ile 31 arasında olmalı', 'err'); return; }
          if (days.indexOf(v) >= 0) { toast('Günler farklı olmalı', 'err'); return; }
          days.push(v);
        }
      }
      var tv = m.modal.querySelector('#rm-time').value || '09:00';
      if (!/^\d{1,2}:\d{2}$/.test(tv)) { toast('Geçerli bir saat seçin', 'err'); return; }
      closeModal(m);
      actions.saveReminder({ count: sel, mode: mode, days: days, time: tv });
    };
  }

  function openExport() {
    var st = S.get();
    var json = JSON.stringify(st, null, 2);
    var html =
      '<h3>Veriyi Dışa Aktar</h3>' +
      '<p class="desc">Aşağıdaki metni kopyalayıp güvenli bir yere yapıştırın ya da dosya olarak indirin.</p>' +
      '<pre class="json-box" id="export-box">' + esc(json) + '</pre>' +
      '<div class="modal-actions">' +
      '<button class="btn btn-ghost" id="ex-copy">Kopyala</button>' +
      '<button class="btn btn-primary" id="ex-dl">Dosya İndir</button>' +
      '</div>';
    var m = openModal(html);
    m.modal.querySelector('#ex-copy').onclick = function () {
      var ta = document.createElement('textarea');
      ta.value = json;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        toast('Kopyalandı', 'ok');
      } catch (e) {
        toast('Kopyalanamadı', 'err');
      }
      document.body.removeChild(ta);
    };
    m.modal.querySelector('#ex-dl').onclick = function () {
      try {
        var blob = new Blob([json], { type: 'application/json' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'risk-takip-yedek.json';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
        toast('İndirme başlatıldı', 'ok');
      } catch (e) {
        toast('İndirme desteklenmiyor — metni kopyalayın', 'err');
      }
    };
  }

  function openImportJson() {
    var html =
      '<h3>Veriyi İçe Aktar</h3>' +
      '<p class="desc">Yedek JSON dosyasını seçin veya metni aşağıya yapıştırın. Mevcut verilerin üzerine yazılır.</p>' +
      '<button class="btn btn-ghost btn-block" id="im-file">JSON Dosyası Seç</button>' +
      '<div class="field" style="margin-top:13px"><textarea id="im-text" placeholder="veya JSON metnini buraya yapıştırın"></textarea></div>' +
      '<div class="modal-actions">' +
      '<button class="btn btn-ghost" id="im-cancel">Vazgeç</button>' +
      '<button class="btn btn-primary" id="im-load">İçe Aktar</button>' +
      '</div>';
    var m = openModal(html);
    m.modal.querySelector('#im-cancel').onclick = function () { closeModal(m); };
    m.modal.querySelector('#im-file').onclick = function () {
      var input = document.getElementById('json-input');
      input.value = '';
      input.onchange = function () {
        var f = input.files && input.files[0];
        if (!f) return;
        var reader = new FileReader();
        reader.onload = function () {
          m.modal.querySelector('#im-text').value = String(reader.result || '');
        };
        reader.readAsText(f);
      };
      input.click();
    };
    m.modal.querySelector('#im-load').onclick = function () {
      var txt = m.modal.querySelector('#im-text').value.trim();
      if (!txt) { toast('Önce dosya seçin veya metin yapıştırın', 'err'); return; }
      var parsed;
      try { parsed = JSON.parse(txt); } catch (e) { toast('Geçersiz JSON', 'err'); return; }
      if (!parsed || !Array.isArray(parsed.reports)) { toast('Bu bir Risk Takip yedeği değil', 'err'); return; }
      closeModal(m);
      actions.importData(parsed);
    };
  }

  function openAbout() {
    var html =
      '<h3>Risk Takip</h3>' +
      '<p class="desc">e-Devlet üzerinden aldığınız <b>TBB Risk Merkezi Raporu</b> PDF\'lerini yükleyip kartlarınızı, limitlerinizi ve borçlarınızı takip eder. Her yeni raporda önceki rapora göre artış/azalışları gösterir.</p>' +
      '<div class="notice info" style="margin-bottom:10px">🔒 Tüm veriler yalnızca cihazınızda saklanır; hiçbir sunucuya gönderilmez.</div>' +
      '<div class="detail-grid">' +
      cell('Sürüm', '1.0.6') +
      cell('Kaynak', 'TBB Risk Merkezi') +
      '</div>' +
      '<p class="desc small">Raporunuzu e-Devlet\'ten alın: <b>e-Devlet → Risk Merkezi Raporu Başvurusu → Raporu Görüntüle → PDF İndir</b>. Günde 1, ayda 4 rapor ücretsizdir.</p>' +
      '<div class="modal-actions"><button class="btn btn-primary btn-block" data-close>Kapat</button></div>';
    var m = openModal(html);
    m.modal.querySelector('[data-close]').onclick = function () { closeModal(m); };
  }

  /* ---------- hata / şifre modalları ---------- */

  function showError(kind, detail, meta, fileName) {
    var title = 'Rapor okunamadı';
    var msg = '';
    if (kind === 'NO_TEXT') {
      title = 'PDF\'de metin bulunamadı';
      if (meta && meta.passwordUsed) {
        msg = 'Şifreyi doğru girdiniz, dosya açıldı fakat metin katmanı bulunamadı. Bu genellikle raporun bir görüntü düzenleme aracıyla düzenlenmesi ya da ekran görüntüsünden PDF oluşturulmasıyla olur. e-Devlet\'ten <b>orijinal PDF\'yi</b> indirip tekrar deneyin.';
      } else if (meta && meta.encrypted) {
        msg = 'Dosya şifre korumalı görünüyor fakat açıldığında metin bulunamadı. e-Devlet\'ten indirdiğiniz <b>özgün (düzenlenmemiş) PDF\'yi</b> yüklemeyi deneyin — WhatsApp gibi yerlerden gelen kopyalar metin katmanı içermez.';
      } else {
        msg = 'Bu dosya metin katmanı içermiyor. Muhtemelen raporu bir görüntü düzenleme aracıyla düzenlediniz ya da ekran görüntüsünden PDF oluşturdunuz. e-Devlet\'ten <b>orijinal PDF\'yi</b> indirip tekrar deneyin.';
      }
    } else if (kind === 'PARSE_FAILED') {
      title = 'Rapor biçimi tanınmadı';
      msg = 'Dosyada metin var fakat beklenen TBB Risk Merkezi Raporu tabloları bulunamadı. Raporun tam ve orijinal sürümünü yüklediğinizden emin olun.';
    } else if (kind === 'NOT_PDF') {
      title = 'Bu bir PDF değil';
      msg = 'Lütfen e-Devlet\'ten indirdiğiniz rapor PDF dosyasını seçin.';
    } else if (kind === 'CANCELLED') {
      return;
    } else {
      title = 'Beklenmedik hata';
      msg = 'Rapor işlenirken bir sorun oluştu. Dosyayı tekrar deneyin.';
    }
    // Tanılama: şifre/parça bilgisi + dosya adı teknik detaya eklenir.
    var diag = [];
    if (meta && (meta.parts || typeof meta.chars === 'number')) {
      diag.push(
        'parça=' + meta.parts +
        ' kullanılan=' + meta.usedPart +
        ' şifreli=' + (meta.encrypted ? 'evet' : 'hayır') +
        ' şifreKullanıldı=' + (meta.passwordUsed ? 'evet' : 'hayır') +
        ' metin=' + meta.chars
      );
    }
    if (fileName) diag.push('dosya=' + fileName);
    var fullDetail = [detail || '', diag.join('\n')].filter(Boolean).join('\n');
    var head = fileName
      ? '<p class="small muted" style="margin:0 0 8px">Dosya: ' + esc(fileName) + '</p>'
      : '';
    var html =
      '<h3>' + esc(title) + '</h3>' +
      head +
      '<p class="desc">' + msg + '</p>' +
      (fullDetail ? '<details style="margin-bottom:8px"><summary class="small muted" style="cursor:pointer">Teknik detay</summary><pre class="json-box" style="margin-top:8px">' + esc(fullDetail) + '</pre></details>' : '') +
      '<div class="modal-actions">' +
      '<button class="btn btn-ghost" data-close>Kapat</button>' +
      '<button class="btn btn-primary" data-retry>Tekrar Dene</button>' +
      '</div>';
    var m = openModal(html);
    m.modal.querySelector('[data-close]').onclick = function () { closeModal(m); };
    m.modal.querySelector('[data-retry]').onclick = function () { closeModal(m); actions.pickPdf(); };
  }

  function askPassword(incorrect) {
    return new Promise(function (resolve) {
      var html =
        '<h3>Rapor Şifresi</h3>' +
        '<p class="desc">PDF şifre korumalı. <b>Rapor şifrenizi</b> girin (e-Devlet rapor şifresi / SMS ile gelen şifre).' +
        (incorrect ? '<br><span style="color:var(--red)">Şifre hatalı, tekrar deneyin.</span>' : '') + '</p>' +
        '<div class="field"><input id="pw-input" type="password" inputmode="text" autocomplete="off" placeholder="Rapor şifresi"' +
        (incorrect ? ' style="border-color:var(--red)"' : '') + '></div>' +
        '<div class="modal-actions">' +
        '<button class="btn btn-ghost" id="pw-cancel">Vazgeç</button>' +
        '<button class="btn btn-primary" id="pw-ok">Aç</button>' +
        '</div>';
      var m = openModal(html, { dismissable: false });
      function finish(val) {
        m.onClose = null;
        closeModal(m);
        resolve(val);
      }
      m.modal.querySelector('#pw-cancel').onclick = function () { finish(null); };
      m.modal.querySelector('#pw-ok').onclick = function () {
        var v = m.modal.querySelector('#pw-input').value;
        if (v) finish(v);
      };
      m.modal.querySelector('#pw-input').onkeydown = function (e) {
        if (e.key === 'Enter') {
          var v = m.modal.querySelector('#pw-input').value;
          if (v) finish(v);
        }
      };
      setTimeout(function () {
        var el = m.modal.querySelector('#pw-input');
        if (el) { el.focus(); if (incorrect && el.select) el.select(); }
      }, 250);
    });
  }

  /* ---------- sekmeler ---------- */

  function setTab(name) {
    activeTab = name;
    document.querySelectorAll('.view').forEach(function (s) { s.classList.remove('active'); });
    document.querySelectorAll('.tab').forEach(function (t) {
      t.classList.toggle('active', t.getAttribute('data-tab') === name);
    });
    var v = document.getElementById('view-' + name);
    if (v) v.classList.add('active');
    render();
    var views = document.getElementById('views');
    if (views) views.scrollTop = 0;
  }

  function render() {
    if (activeTab === 'dashboard') renderDashboard();
    else if (activeTab === 'cards') renderCards();
    else if (activeTab === 'report') renderReport();
    else if (activeTab === 'history') renderHistory();
  }

  /* ---------- dışa açılan arayüz ---------- */

  function init(state, act) {
    F = window.Fmt;
    D = window.Diff;
    S = window.Store;
    actions = act;

    document.querySelectorAll('.tab').forEach(function (t) {
      t.onclick = function () { setTab(t.getAttribute('data-tab')); };
    });
    document.getElementById('btn-settings').onclick = openSettings;
    document.getElementById('fab').onclick = function () {
      var m = openModal(
        '<h3>Ekle</h3><div class="menu-list">' +
        menuItem('f-import', '📥', 'PDF\'den rapor yükle', 'e-Devlet Risk Merkezi Raporu') +
        menuItem('f-gov', '🌐', 'e-Devlet\'ten rapor al', 'TBB Risk Merkezi başvurusu') +
        '</div>'
      );
      m.modal.querySelectorAll('[data-menu]').forEach(function (b) {
        b.onclick = function () {
          var act2 = b.getAttribute('data-menu');
          closeModal(m);
          setTimeout(function () {
            if (act2 === 'f-import') actions.pickPdf();
            else actions.openGov();
          }, 60);
        };
      });
    };

    setTab('dashboard');
  }

  window.UI = {
    init: init,
    render: render,
    setTab: setTab,
    toast: toast,
    busy: busy,
    openModal: openModal,
    closeModal: closeModal,
    closeTopModal: closeTopModal,
    confirm: confirmDialog,
    showError: showError,
    askPassword: askPassword,
    openCreditDetail: openCreditDetail,
    openManualForm: openManualForm,
    getActiveTab: function () { return activeTab; },
    setSelectedReport: function (i) { selectedReportIndex = i; }
  };
})();
