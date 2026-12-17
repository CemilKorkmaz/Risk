import { createRequire } from 'module';
import assert from 'assert';
import { samplePages, line } from './fixture.mjs';

const require = createRequire(import.meta.url);
const RiskParser = require('../app/js/lib/parser.js');
const Fmt = require('../app/js/lib/format.js');
const Diff = require('../app/js/lib/diff.js');

let passed = 0;
function ok(cond, msg) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exitCode = 1;
    throw new Error(msg);
  }
  passed++;
}

// ---------- parseNumber ----------
ok(Fmt.parseNumber('175.000,00 TL') === 175000, 'parseNumber 175.000,00 TL');
ok(Fmt.parseNumber('1.234,56') === 1234.56, 'parseNumber 1.234,56');
ok(Fmt.parseNumber('0,00') === 0, 'parseNumber 0,00');
ok(Fmt.parseNumber('-') === null, 'parseNumber -');
ok(Fmt.parseNumber('49.418,00 ₺') === 49418, 'parseNumber 49.418,00 ₺');
ok(Fmt.parseNumber('1.234.567') === 1234567, 'parseNumber 1.234.567');
ok(Fmt.parseNumber('abc') === null, 'parseNumber abc');
ok(Fmt.parseNumber('175.000,00 132.866,00') === null, 'parseNumber birleşik hücre');

// ---------- sentetik rapor ayrıştırma ----------
const pages = samplePages();
const report = RiskParser.parsePages(pages);

if (report.error) {
  console.error('PARSE ERROR:', report.error, report.message);
  if (report.lines) console.error(report.lines.join('\n'));
  process.exit(1);
}

ok(report.reportDate === '17/12/2026', 'rapor tarihi: ' + report.reportDate);
ok(report.name === 'CEMİL KORKMAZ', 'ad soyad: ' + report.name);

// özet
ok(report.summaryRows.length === 2, 'özet satırı sayısı: ' + report.summaryRows.length);
const kk = report.summaryRows.find((r) => r.type === 'Kredi Kartı');
ok(kk && kk.count === 3 && kk.limit === 175000 && kk.debt === 132866, 'kredi kartı özeti: ' + JSON.stringify(kk));
const kmh = report.summaryRows.find((r) => r.type === 'Kredili Mevduat Hesabı');
ok(kmh && kmh.count === 1 && kmh.limit === 97900 && kmh.debt === 105730, 'KMH özeti: ' + JSON.stringify(kmh));

ok(report.summaryTotals && report.summaryTotals.bireysel, 'bireysel toplam var');
ok(report.summaryTotals.bireysel.count === 4 && report.summaryTotals.bireysel.debt === 238596, 'bireysel toplam değeri');
ok(report.summaryTotals.genel.limit === 272900, 'genel toplam limit');
ok(report.summaryTotals.yasal.debt === 0, 'yasal takip 0');
ok(report.summaryTotals.varlik.count === 0, 'varlık yönetim 0');

// detay
ok(report.credits.length === 4, 'detay kredisi sayısı: ' + report.credits.length + '\n' + report.credits.map(c=>c.bank+'|'+c.type).join('\n'));
const fib = report.credits.find((c) => c.bank.indexOf('FIBABANKA') === 0);
ok(fib, 'fibabanka bulundu: ' + report.credits.map(c=>c.bank).join(', '));
ok(fib.type === 'Kredi Kartı', 'fiba tür: ' + fib.type);
ok(fib.limit === 50000, 'fiba limit: ' + fib.limit);
ok(fib.debt === 49418, 'fiba borç: ' + fib.debt);
ok(fib.overdue === 0, 'fiba gecikme: ' + fib.overdue);
ok(fib.installment === 539, 'fiba taksit: ' + fib.installment);
ok(fib.lastUpdate === '15/12/2026', 'fiba güncelleme: ' + fib.lastUpdate);

const zir = report.credits.find((c) => c.bank.indexOf('ZİRAAT') > -1);
ok(zir && zir.debt === 47843 && zir.overdue === 9923 && zir.limit === 50000, 'ziraat: ' + JSON.stringify(zir));

const yapi = report.credits.find((c) => c.bank.indexOf('YAPI') > -1);
ok(yapi && yapi.debt === 35605 && yapi.limit === 75000 && yapi.installment === 33830, 'yapı kredi: ' + JSON.stringify(yapi));

const qnb = report.credits.find((c) => c.type === 'Kredili Mevduat Hesabı');
ok(qnb && qnb.bank === 'QNB BANK A.Ş.', 'qnb bank: ' + (qnb && qnb.bank));
ok(qnb && qnb.debt === 105730 && qnb.limit === 97900 && qnb.overdue === 12918, 'qnb değerler: ' + JSON.stringify(qnb));
ok(qnb && qnb.openDate === '02/04/2025', 'qnb açılış: ' + (qnb && qnb.openDate));
ok(qnb && (qnb.installment === null || qnb.installment === undefined), 'qnb taksit yok');

// başvurular
ok(report.applications.length === 4, 'başvuru sayısı: ' + report.applications.length);
const a0 = report.applications[0];
ok(a0 && a0.date === '12/09/2026', 'başvuru tarih: ' + JSON.stringify(a0));
ok(a0 && a0.member === 'QNB BANK A.Ş.', 'başvuru üye: ' + (a0 && a0.member));
ok(a0 && a0.channel === 'Bilinmiyor', 'başvuru kanal: ' + (a0 && a0.channel));
ok(a0 && a0.type === 'İhtiyaç Kredisi', 'başvuru tür: ' + (a0 && a0.type));
ok(a0 && a0.amount === null, 'başvuru tutar boş');

// durum bölümleri
ok(report.statuses.length === 7, 'durum bölümü sayısı: ' + report.statuses.length + ' -> ' + report.statuses.map(s=>s.key).join(','));
report.statuses.forEach((s) => ok(s.ok === true, 'durum temiz: ' + s.key));

// ---------- NO_TEXT ----------
const empty = RiskParser.parsePages([{ items: [] }]);
ok(empty.error === 'NO_TEXT', 'boş PDF -> NO_TEXT');

// ---------- diff ----------
const prev = JSON.parse(JSON.stringify(report));
prev.reportDate = '18/11/2026';
// önceki ay: fib 45.000, ziraat 52.000, yapı 30.000, qnb 100.000
prev.credits.find((c) => c.bank.indexOf('FIBABANKA') === 0).debt = 45000;
prev.credits.find((c) => c.bank.indexOf('ZİRAAT') > -1).debt = 52000;
prev.credits.find((c) => c.bank.indexOf('YAPI') > -1).debt = 30000;
prev.credits.find((c) => c.type === 'Kredili Mevduat Hesabı').debt = 100000;
prev.summaryTotals.bireysel.debt = 227000;
prev.summaryTotals.genel.debt = 227000;

const d = Diff.diffReports(prev, report);
ok(d.credits.length === 4, 'diff kredi sayısı: ' + d.credits.length);
const dFib = d.credits.find((c) => c.bank.indexOf('FIBABANKA') === 0);
ok(dFib && dFib.debtDelta === 4418, 'fiba delta: ' + (dFib && dFib.debtDelta));
const dZir = d.credits.find((c) => c.bank.indexOf('ZİRAAT') > -1);
ok(dZir && dZir.debtDelta === -4157, 'ziraat delta (azalış): ' + (dZir && dZir.debtDelta));
ok(d.totals.debtDelta === 11596, 'toplam delta: ' + d.totals.debtDelta);

const t = Diff.reportTotals(report);
ok(t.count === 4 && t.debt === 238596 && t.limit === 272900, 'toplam hesabı: ' + JSON.stringify(t));
ok(Math.round(Diff.utilization(t) * 10) === 874 || Diff.utilization(t) > 87, 'kullanım: ' + Diff.utilization(t));

// Limiti olmayan kayıt (ihtiyaç kredisi) kullanım oranını etkilemez
const tLoan = Diff.reportTotals({
  credits: [
    { bank: 'X BANK', type: 'Kredi Kartı', limit: 10000, debt: 8500 },
    { bank: 'Y BANK', type: 'İhtiyaç Kredisi', limit: null, debt: 50000 }
  ]
});
ok(Math.abs(Diff.utilization(tLoan) - 85) < 0.01,
  'limiti olmayan kayıt dışlanır (%85 beklenen): ' + Diff.utilization(tLoan));
ok(tLoan.debt === 58500, 'toplam borç hâlâ her şeyi içerir: ' + tLoan.debt);
ok(tLoan.usageLimit === 10000 && tLoan.usageDebt === 8500,
  'kullanım payı/paydası yalnız limitli kayıtlar: ' + tLoan.usageLimit + '/' + tLoan.usageDebt);
const tNoLimit = Diff.reportTotals({ credits: [{ bank: 'Y BANK', type: 'İhtiyaç Kredisi', limit: null, debt: 50000 }] });
ok(Diff.utilization(tNoLimit) === null, 'sadece limitsiz kayıt → oran yok');

// yeni kart durumu
const cur2 = JSON.parse(JSON.stringify(report));
cur2.credits.push({ bank: 'AKBANK T.A.Ş.', type: 'Kredi Kartı', limit: 20000, debt: 1500, overdue: 0, installment: null, lastUpdate: '16/12/2026', openDate: '', relation: '', extra: {} });
const d2 = Diff.diffReports(report, cur2);
const yeni = d2.credits.filter((c) => c.status === 'new');
ok(yeni.length === 1 && yeni[0].bank.indexOf('AKBANK') === 0, 'yeni kart tespiti');

// silinen kart durumu
const d3 = Diff.diffReports(cur2, report);
const gone = d3.credits.filter((c) => c.status === 'gone');
ok(gone.length === 1 && gone[0].bank.indexOf('AKBANK') === 0, 'silinen kart tespiti');

console.log('OK — ' + passed + ' kontrol başarılı');
