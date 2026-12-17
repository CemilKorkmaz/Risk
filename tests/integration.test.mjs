/*
 * pdf.js üzerinden tam entegrasyon: PDF -> metin ögeleri -> parser.
 * Node'da çalışır: node tests/integration.test.mjs
 */
import { createRequire } from 'module';
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const RiskParser = require('../app/js/lib/parser.js');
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

const pdfPath = path.join(__dirname, 'fixtures', 'rapor_ornek.pdf');
if (!fs.existsSync(pdfPath)) {
  console.error('Eksik fixture:', pdfPath, '— once: python3 tests/make_fixture_pdf.py');
  process.exit(1);
}

const pdfjs = require('pdfjs-dist/legacy/build/pdf.js');
pdfjs.GlobalWorkerOptions.workerSrc = require.resolve('pdfjs-dist/legacy/build/pdf.worker.js');

/** pdf.js metin ögelerini parser girdisine dönüştürür (uygulama ile aynı) */
function toPages(textContents) {
  return textContents.map((tc) => ({
    items: tc.items
      .filter((it) => typeof it.str === 'string')
      .map((it) => ({
        str: it.str,
        x: it.transform[4],
        y: it.transform[5],
        w: it.width,
        h: it.height
      }))
  }));
}

const data = new Uint8Array(fs.readFileSync(pdfPath));
const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
ok(doc.numPages >= 1, 'sayfa sayısı');

const tcs = [];
for (let i = 1; i <= doc.numPages; i++) {
  const page = await doc.getPage(i);
  tcs.push(await page.getTextContent());
}
await doc.destroy();

const pages = toPages(tcs);
const totalItems = pages.reduce((n, p) => n + p.items.length, 0);
ok(totalItems > 100, 'pdf.js metin ögesi sayısı: ' + totalItems);

// Boş öge kontrolü: yükseklik ve konum dolu mu
const some = pages[0].items[0];
ok(typeof some.x === 'number' && typeof some.y === 'number', 'x/y sayısal');
ok(some.h > 0, 'h > 0: ' + some.h);

const report = RiskParser.parsePages(pages);
if (report.error) {
  console.error('PARSE ERROR:', report.error, report.message);
  if (report.lines) console.error(report.lines.join('\n'));
  process.exit(1);
}

ok(report.reportDate === '17/12/2026', 'rapor tarihi: ' + report.reportDate);
ok(report.name === 'CEMİL KORKMAZ', 'ad: ' + report.name);
ok(report.credits.length === 4, 'kredi sayısı: ' + report.credits.length + ' -> ' + report.credits.map((c) => c.bank).join(' | '));

const fib = report.credits.find((c) => c.bank.indexOf('FIBABANKA') === 0);
ok(fib && fib.debt === 49418 && fib.limit === 50000 && fib.overdue === 0 && fib.installment === 539,
  'fiba: ' + JSON.stringify(fib));
const zir = report.credits.find((c) => c.bank.indexOf('ZİRAAT') > -1);
ok(zir && zir.debt === 47843 && zir.overdue === 9923, 'ziraat: ' + JSON.stringify(zir));
const yapi = report.credits.find((c) => c.bank.indexOf('YAPI') > -1);
ok(yapi && yapi.debt === 35605 && yapi.limit === 75000, 'yapı: ' + JSON.stringify(yapi));
const qnb = report.credits.find((c) => c.type === 'Kredili Mevduat Hesabı');
ok(qnb && qnb.debt === 105730 && qnb.openDate === '02/04/2025', 'qnb: ' + JSON.stringify(qnb));

ok(report.summaryRows.length === 2, 'özet satırı: ' + report.summaryRows.length);
ok(report.summaryTotals && report.summaryTotals.genel && report.summaryTotals.genel.debt === 238596,
  'genel toplam: ' + JSON.stringify(report.summaryTotals));
ok(report.applications.length === 4, 'başvuru: ' + report.applications.length);
ok(report.statuses.length === 7, 'durum bölümü: ' + report.statuses.length + ' -> ' + report.statuses.map((s) => s.key).join(','));
report.statuses.forEach((s) => ok(s.ok === true, 'durum temiz: ' + s.key));

const totals = Diff.reportTotals(report);
ok(totals.debt === 238596 && totals.count === 4, 'toplam: ' + JSON.stringify(totals));

// NO_TEXT denemesi: metinsiz PDF (kullanıcının düzenlenmiş örneği)
const editedPath = '/tmp/arena-coding-uploads/riskk-edited.pdf';
if (fs.existsSync(editedPath)) {
  const edata = new Uint8Array(fs.readFileSync(editedPath));
  const edoc = await pdfjs.getDocument({ data: edata, isEvalSupported: false }).promise;
  const etcs = [];
  for (let i = 1; i <= edoc.numPages; i++) {
    const p = await edoc.getPage(i);
    etcs.push(await p.getTextContent());
  }
  await edoc.destroy();
  const eres = RiskParser.parsePages(toPages(etcs));
  ok(eres.error === 'NO_TEXT', 'düzenlenmiş PDF -> NO_TEXT: ' + (eres.error || 'hata yok!'));
}

console.log('OK — entegrasyon: ' + passed + ' kontrol başarılı');
