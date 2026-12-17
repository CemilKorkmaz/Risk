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
ok(!doc.getElementById('dash-demo'), 'örnek veri düğmesi kaldırıldı');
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
ok(!doc.getElementById('manual-add'), 'manuel ekleme butonu kaldırıldı');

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

// Manuel kart formu: ekleme yok, yalnız mevcut kartı düzenleme
window.UI.openManualForm(null);
await new Promise((r) => setTimeout(r, 30));
ok(!doc.querySelector('.modal'), 'openManualForm(null) form açmaz (ekleme kaldırıldı)');
const mId = window.Store.get().manual[0].id;
window.UI.openManualForm(mId);
await new Promise((r) => setTimeout(r, 30));
modal = doc.querySelector('.modal');
ok(modal && modal.querySelector('#mf-save'), 'mevcut manuel kart düzenleme formu açıldı');
ok(modal && modal.textContent.includes('Kartı Düzenle'), 'form başlığı: düzenleme');
ok(modal && modal.querySelector('#mf-name').value.length > 0, 'kart adı dolu: ' + (modal && modal.querySelector('#mf-name').value));
window.UI.closeTopModal();
await new Promise((r) => setTimeout(r, 260));

// Manuel kart yokken panelde "Manuel Kart" kutusu görünmez
const manualBak = window.Store.get().manual;
window.Store.saveNow({ v: 1, reports: window.Store.get().reports, manual: [], settings: window.Store.get().settings });
window.UI.setTab('dashboard');
window.UI.render();
ok(!doc.getElementById('view-dashboard').textContent.includes('Manuel Kart'),
  'manuel yokken panelde Manuel Kart kutusu yok');
window.Store.saveNow({ v: 1, reports: window.Store.get().reports, manual: manualBak, settings: window.Store.get().settings });
window.UI.render();

// Ayarlar modalı (önceki modalın kapanmasını bekle)
await new Promise((r) => setTimeout(r, 300));
doc.getElementById('btn-settings').click();
await new Promise((r) => setTimeout(r, 30));
modal = doc.querySelector('.modal');
ok(modal && modal.textContent.includes('Veriyi dışa aktar'), 'ayarlar açıldı');
ok(!modal.querySelector('[data-menu="manual"]'), 'ayarlar: manuel ekleme girişi yok');
ok(!modal.querySelector('[data-menu="demo"]'), 'ayarlar: örnek veri girişi yok');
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
// Varsayılan: 1. ve 3. Cuma modu seçili, gün girdisi yok, önizleme var
ok(modal.querySelector('#rm-mode button[data-m="friday"]').classList.contains('active'),
  'varsayılan 1. ve 3. Cuma seçili');
ok(!modal.querySelector('.rm-day'), 'friday modda gün girdisi yok');
ok(modal.textContent.includes('1. cuma'), 'sıradaki cuma önizlemesi görünüyor');
// 1 bildirim → zamanlama etiketi "1. Cuma" olur
modal.querySelectorAll('#rm-count button').forEach((b) => {
  if (b.getAttribute('data-c') === '1') b.click();
});
ok(modal.querySelector('#rm-mode button[data-m="friday"]').textContent === '1. Cuma',
  '1 bildirimde etiket: 1. Cuma (' + modal.querySelector('#rm-mode button[data-m="friday"]').textContent + ')');
ok(!modal.querySelector('#rm-when').textContent.includes('3. cuma'),
  '1 bildirimde 3. cuma önizlemede yok');
modal.querySelectorAll('#rm-count button').forEach((b) => {
  if (b.getAttribute('data-c') === '2') b.click();
});
ok(modal.querySelector('#rm-mode button[data-m="friday"]').textContent === '1. ve 3. Cuma',
  '2 bildirimde etiket geri: 1. ve 3. Cuma');
// Android köprüsü (uyarımları yakala)
let bridgedReminder = null;
let bridgedOverdue = null;
window.AndroidBridge = {
  setReminder: (j) => { bridgedReminder = JSON.parse(j); return 'ok'; },
  setOverdueReminder: (j) => { bridgedOverdue = JSON.parse(j); return 'ok'; }
};
// Test harness'ında main state ile Store hafızası ayrıştı; raporları hafızaya tohumla
window.Store.saveNow({
  v: 1,
  reports: window.__sampleState.reports,
  manual: window.Store.get().manual || [],
  settings: window.Store.get().settings
});
// Varsayılanı olduğu gibi kaydet
modal.querySelector('#rm-save').click();
await new Promise((r) => setTimeout(r, 320));
ok(bridgedReminder && bridgedReminder.count === 2 && bridgedReminder.mode === 'friday',
  'varsayılan köprüye gitti: ' + JSON.stringify(bridgedReminder));
ok(!doc.querySelector('.modal'), 'kapatıldıktan sonra modal yok');
let remState = window.Store.get().settings && window.Store.get().settings.reminder;
ok(remState && remState.count === 2 && remState.mode === 'friday',
  'state friday varsayılan: ' + JSON.stringify(remState));
ok(window.Store.get().reports.length === 2,
  'hatırlatıcı kaydı raporları silmez (bulunan: ' + window.Store.get().reports.length + ')');
// Özel gün moduna geç: 7 ve 17
doc.getElementById('btn-settings').click();
await new Promise((r) => setTimeout(r, 30));
modal = doc.querySelector('.modal');
modal.querySelector('[data-menu="reminder"]').click();
await new Promise((r) => setTimeout(r, 320));
modal = doc.querySelector('.modal');
modal.querySelector('#rm-mode button[data-m="custom"]').click();
ok(modal.querySelectorAll('.rm-day').length === 2,
  'özel günde 2 gün girdisi: ' + modal.querySelectorAll('.rm-day').length);
modal.querySelectorAll('.rm-day')[0].value = '7';
modal.querySelectorAll('.rm-day')[1].value = '17';
modal.querySelector('#rm-time').value = '09:00';
modal.querySelector('#rm-save').click();
await new Promise((r) => setTimeout(r, 320));
ok(bridgedReminder && bridgedReminder.mode === 'custom' && bridgedReminder.days.join(',') === '7,17',
  'özel gün köprüye gitti: ' + JSON.stringify(bridgedReminder));
remState = window.Store.get().settings && window.Store.get().settings.reminder;
ok(remState && remState.mode === 'custom' && remState.days.join(',') === '7,17' && remState.time === '09:00',
  'ayarlar state\'te: ' + JSON.stringify(remState));
// normalize: geçersiz günler süzülür; gün'siz eski kayıt friday'e düşer
window.Store.saveNow({
  v: 1,
  reports: window.Store.get().reports,
  manual: window.Store.get().manual,
  settings: { reminder: { count: 2, mode: 'custom', days: [7, 17, 40, 'x'], time: '09:00' } }
});
let nr = window.Store.get().settings.reminder;
ok(nr.days.join(',') === '7,17', 'normalize geçersiz günleri süzer: ' + JSON.stringify(nr.days));
ok(nr.mode === 'custom', 'normalize modu korur: ' + nr.mode);
window.Store.saveNow({
  v: 1,
  reports: window.Store.get().reports,
  manual: window.Store.get().manual,
  settings: { reminder: { count: 2, days: [], time: '09:00' } }
});
nr = window.Store.get().settings.reminder;
ok(nr.mode === 'friday', 'günü olmayan kayıt friday varsayılanına düşer: ' + nr.mode);
// Gecikmeli borç: yüklemeden 5 gün sonra tek bildirim (tutar + iptal)
window.__syncOverdue({ credits: [{ over: 0 }, { over: 9923 }, { over: 12918 }] });
ok(bridgedOverdue && bridgedOverdue.amount === 22841,
  'gecikmeli borç toplamı köprüye gitti: ' + JSON.stringify(bridgedOverdue));
window.__syncOverdue({ credits: [] });
ok(bridgedOverdue && bridgedOverdue.amount === 0,
  'gecikmeli borç yoksa bekleyen bildirim iptal (0): ' + JSON.stringify(bridgedOverdue));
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
ok(!modal.textContent.includes('Manuel'), 'FAB menüsünde manuel ekleme yok');
window.UI.closeTopModal();

ok(errors.length === 0, 'JS hatası yok: ' + errors.join(' | '));

console.log('OK — arayüz duman testi: ' + passed + ' kontrol başarılı');
