/*
 * Arayüz duman testi: jsdom içinde gerçek sayfayı yükler, örnek veriyle
 * her sekmeyi ve önemli modalları açar.
 * Çalıştırma: node tests/ui.smoke.test.mjs
 */
import { createRequire } from 'module';
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { JSDOM } from 'jsdom';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.join(__dirname, '..', 'app');

let passed = 0;
function ok(cond, msg) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exitCode = 1;
    throw new Error(msg);
  }
  passed++;
}

let html = fs.readFileSync(path.join(appDir, 'index.html'), 'utf8');
// pdf.js bu ortamda yüklenmez (duman testine dahil değil)
html = html.replace('<script src="js/vendor/pdf.min.js"></script>', '');
html = html.replace('<script src="js/lib/extract.js"></script>', '');

const dom = new JSDOM(html, {
  url: 'http://localhost/',
  runScripts: 'dangerously',
  pretendToBeVisual: true
});
const { window } = dom;

// Hataları yakala
const errors = [];
window.addEventListener('error', (e) => errors.push(e.message || String(e.error)));

function loadScript(rel) {
  const code = fs.readFileSync(path.join(appDir, rel), 'utf8');
  const script = window.document.createElement('script');
  script.textContent = code;
  window.document.body.appendChild(script);
}

loadScript('js/lib/format.js');
loadScript('js/lib/parser.js');
loadScript('js/lib/diff.js');
loadScript('js/lib/quota.js');
loadScript('js/lib/store.js');
loadScript('js/lib/sample.js');
loadScript('js/ui.js');
loadScript('js/main.js');

ok(window.Fmt && window.RiskParser && window.Diff && window.Store && window.Sample && window.UI, 'kütüphaneler yüklendi');

// DOMContentLoaded tetiklendi (jsdom otomatik ateşler); Store.load Promise zinciri kurulsun
await new Promise((r) => setTimeout(r, 50));

const doc = window.document;
ok(doc.getElementById('view-dashboard').classList.contains('active'), 'panel sekmesi aktif');

// Boş durum görünümü
ok(doc.getElementById('dash-import'), 'boş durum içe aktarma düğmesi');
ok(doc.getElementById('dash-demo'), 'örnek veri düğmesi');
ok(doc.getElementById('dash-gov'), 'boş durumda Rapor Al butonu');
ok(doc.getElementById('view-dashboard').querySelectorAll('.quota-cell').length === 3, 'boş durumda kontenjan hücreleri');

// Örnek veriyi yükle
window.__sampleState = window.Sample.build();
window.Store.saveNow(window.__sampleState);
window.UI.render();

const dash = doc.getElementById('view-dashboard');
ok(dash.textContent.includes('Toplam Borç'), 'panel başlık');
ok(dash.textContent.includes('238.596'), 'panel toplam borç: ' + dash.textContent.slice(0, 400));
ok(dash.textContent.includes('47.843'), 'ziraat borcu panelde');
ok(dash.querySelector('.chart-wrap svg'), 'grafik çizildi');
ok(dash.textContent.includes('Değişen'), 'değişen kartlar bölümü');

// Kontenjan sayacı
ok(dash.textContent.includes('Kontenjan'), 'kontenjan kartı görünüyor');
const qcells = dash.querySelectorAll('.quota-cell');
ok(qcells.length === 3, '3 kontenjan hücresi: ' + qcells.length);
ok(dash.textContent.includes('Bu Yıl') && dash.textContent.includes('Bu Ay'), 'ay/yıl etiketleri');
ok(qcells[2].querySelector('.quota-num').textContent === '24',
  'örnek veri sayılmıyor (yıl 24 kalan): ' + qcells[2].textContent);
ok(dash.textContent.includes('Günde 1, ayda 4, yılda 24'), 'kota açıklaması');
ok(doc.getElementById('dash-gov'), 'panelde Rapor Al butonu');

// openGov — web yolu (Android köprüsü yok)
let openedUrl = null;
window.open = (u) => { openedUrl = u; return {}; };
doc.getElementById('dash-gov').click();
ok(openedUrl && openedUrl.includes('turkiye.gov.tr/turkiye-bankalar-birligi-risk-merkezi-raporu-basvurusu'),
  'web: e-Devlet adresi açıldı: ' + openedUrl);

// openGov — Android köprüsü yolu
openedUrl = null;
let bridgedUrl = null;
window.AndroidBridge = { openUrl: (u) => { bridgedUrl = u; return true; } };
window.open = () => { openedUrl = 'window.open CAGRILMAMALI'; return {}; };
doc.getElementById('dash-gov').click();
ok(bridgedUrl && bridgedUrl.includes('turkiye.gov.tr'), 'android: köprü çağrıldı: ' + bridgedUrl);
ok(openedUrl === null, 'köprü varken window.open çağrılmadı');
delete window.AndroidBridge;

// Sekmeler
for (const tab of ['cards', 'report', 'history', 'dashboard']) {
  window.UI.setTab(tab);
  const v = doc.getElementById('view-' + tab);
  ok(v.classList.contains('active'), tab + ' sekmesi aktif');
  ok(v.innerHTML.length > 100, tab + ' içerik dolu (' + v.innerHTML.length + ' karakter)');
}

// Kartlar sekmesi içerikleri
window.UI.setTab('cards');
const cards = doc.getElementById('view-cards');
ok(cards.textContent.includes('FIBABANKA'), 'fiba kartı görünüyor');
ok(cards.textContent.includes('Manuel'), 'manuel sekmesi etiketi');
// manuel segment
cards.querySelectorAll('[data-seg]').forEach((b) => {
  if (b.getAttribute('data-seg') === 'manual') b.click();
});
ok(doc.getElementById('view-cards').textContent.includes('Garanti'), 'manuel kart listesi');

// Rapor sekmesi
window.UI.setTab('report');
const rep = doc.getElementById('view-report');
ok(rep.querySelector('.summary-table'), 'özet tablosu');
ok(rep.textContent.includes('GENEL TOPLAM'), 'genel toplam satırı');
ok(rep.querySelector('#report-select').options.length === 2, 'rapor seçici 2 rapor');
ok(rep.textContent.includes('BİREYSEL KREDİ BAŞVURU') || rep.textContent.includes('Başvuruları'), 'başvurular bölümü');
ok(rep.querySelectorAll('.status-item').length === 7, '7 durum bölümü');

// Geçmiş sekmesi
window.UI.setTab('history');
const hist = doc.getElementById('view-history');
ok(hist.querySelectorAll('.history-item').length === 2, '2 geçmiş kaydı');

// Kredi detay modalı (rapor segmentine dön)
window.UI.setTab('cards');
doc.querySelectorAll('#view-cards [data-seg]').forEach((b) => {
  if (b.getAttribute('data-seg') === 'report') b.click();
});
const firstCard = doc.querySelector('#view-cards .credit-card[data-credit]');
ok(firstCard, 'kredi kartı var');
firstCard.click();
await new Promise((r) => setTimeout(r, 30));
let modal = doc.querySelector('.modal');
ok(modal, 'kredi detay modalı açıldı');
ok(modal.textContent.includes('Toplam Borç'), 'detay alanları');
ok(modal.textContent.includes('Raporlara Göre Değişim'), 'geçmiş tablosu');
window.UI.closeTopModal();
await new Promise((r) => setTimeout(r, 260));
ok(!doc.querySelector('.modal'), 'modal kapandı');

// Manuel kart formu
window.UI.openManualForm(null);
await new Promise((r) => setTimeout(r, 30));
modal = doc.querySelector('.modal');
ok(modal && modal.querySelector('#mf-save'), 'manuel form açıldı');
modal.querySelector('#mf-name').value = 'Test Bankası';
modal.querySelector('#mf-limit').value = '10.000,50';
modal.querySelector('#mf-debt').value = '2500';
modal.querySelector('#mf-save').click();
await new Promise((r) => setTimeout(r, 30));
const st = window.Store.get();
ok(st.manual.some((m) => m.name === 'Test Bankası'), 'manuel kart kaydedildi');
ok(st.manual.find((m) => m.name === 'Test Bankası').limit === 10000.5, 'limit ayrıştırıldı: ' + st.manual.find((m) => m.name === 'Test Bankası').limit);

// Ayarlar modalı (önceki modalın kapanmasını bekle)
await new Promise((r) => setTimeout(r, 300));
doc.getElementById('btn-settings').click();
await new Promise((r) => setTimeout(r, 30));
modal = doc.querySelector('.modal');
ok(modal && modal.textContent.includes('Veriyi dışa aktar'), 'ayarlar açıldı');
window.UI.closeTopModal();
await new Promise((r) => setTimeout(r, 260));

// Rapor hatırlatıcısı
doc.getElementById('btn-settings').click();
await new Promise((r) => setTimeout(r, 30));
modal = doc.querySelector('.modal');
ok(modal && modal.textContent.includes('Rapor hatırlatıcısı'), 'ayarlar menüsünde hatırlatıcı girişi');
modal.querySelector('[data-menu="reminder"]').click();
await new Promise((r) => setTimeout(r, 320));
modal = doc.querySelector('.modal');
ok(modal && modal.querySelector('#rm-count'), 'hatırlatıcı modalı açıldı');
ok(modal.querySelectorAll('#rm-count button').length === 3, '3 seçenek: kapalı/1/2');
// 2 bildirim seç → iki gün girdisi çıkar
modal.querySelectorAll('#rm-count button').forEach((b) => {
  if (b.getAttribute('data-c') === '2') b.click();
});
ok(modal.querySelectorAll('.rm-day').length === 2, '2 gün girdisi göründü: ' + modal.querySelectorAll('.rm-day').length);
modal.querySelectorAll('.rm-day')[0].value = '7';
modal.querySelectorAll('.rm-day')[1].value = '17';
modal.querySelector('#rm-time').value = '09:00';
// Android köprüsü (uyarımları yakala)
let bridgedReminder = null;
window.AndroidBridge = { setReminder: (j) => { bridgedReminder = JSON.parse(j); return 'ok'; } };
// Test harness'ında main state ile Store hafızası ayrıştı; raporları hafızaya tohumla
window.Store.saveNow({
  v: 1,
  reports: window.__sampleState.reports,
  manual: window.Store.get().manual || [],
  settings: window.Store.get().settings
});
modal.querySelector('#rm-save').click();
await new Promise((r) => setTimeout(r, 320));
ok(bridgedReminder && bridgedReminder.count === 2 && bridgedReminder.days.join(',') === '7,17',
  'köprüye gönderildi: ' + JSON.stringify(bridgedReminder));
ok(!doc.querySelector('.modal'), 'kapatıldıktan sonra modal yok');
const remState = window.Store.get().settings && window.Store.get().settings.reminder;
ok(remState && remState.count === 2 && remState.days.join(',') === '7,17' && remState.time === '09:00',
  'ayarlar state\'te: ' + JSON.stringify(remState));
ok(window.Store.get().reports.length === 2,
  'hatırlatıcı kaydı raporları silmez (bulunan: ' + window.Store.get().reports.length +
  ', ayar: ' + JSON.stringify(window.Store.get().settings) + ')');
// normalize: geçersiz günler süzülür
window.Store.saveNow({
  v: 1,
  reports: window.Store.get().reports,
  manual: window.Store.get().manual,
  settings: { reminder: { count: 2, days: [7, 17, 40, 'x'], time: '09:00' } }
});
const nr = window.Store.get().settings.reminder;
ok(nr.days.join(',') === '7,17', 'normalize geçersiz günleri süzer: ' + JSON.stringify(nr.days));
delete window.AndroidBridge;

// Geri düğmesi davranışı
doc.getElementById('btn-settings').click();
await new Promise((r) => setTimeout(r, 30));
ok(window.__onBack() === true, 'geri tuşu modalı kapatır');
await new Promise((r) => setTimeout(r, 260));
window.UI.setTab('cards');
ok(window.__onBack() === true, 'geri tuşu panele döner');
ok(window.__onBack() === false, 'panelde geri tuşu pasif');

// FAB
doc.getElementById('fab').click();
await new Promise((r) => setTimeout(r, 30));
modal = doc.querySelector('.modal');
ok(modal && modal.textContent.includes('PDF'), 'FAB menüsü');
ok(modal && modal.textContent.includes('e-Devlet'), 'FAB menüsünde Rapor Al girişi');
window.UI.closeTopModal();

ok(errors.length === 0, 'JS hatası yok: ' + errors.join(' | '));

console.log('OK — arayüz duman testi: ' + passed + ' kontrol başarılı');
