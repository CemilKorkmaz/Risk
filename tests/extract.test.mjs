/*
 * extract.js testleri: CMS sarmalı bölme + şifreli PDF akışı.
 * Node: node tests/extract.test.mjs
 */
import { createRequire } from 'module';
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const Extract = require('../app/js/lib/extract.js');
const RiskParser = require('../app/js/lib/parser.js');

let passed = 0;
function ok(cond, msg) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exitCode = 1;
    throw new Error(msg);
  }
  passed++;
}

const plainPath = path.join(__dirname, 'fixtures', 'rapor_ornek.pdf');
const encPath = path.join(__dirname, 'fixtures', 'rapor_sifreli.pdf');
const realPath = path.join(__dirname, '..', 'google_drive', 'RiskMerkeziRaporu.pdf');

for (const p of [plainPath, encPath]) {
  if (!fs.existsSync(p)) {
    console.error('Eksik fixture:', p);
    process.exit(1);
  }
}
const plainBytes = new Uint8Array(fs.readFileSync(plainPath));
const encBytes = new Uint8Array(fs.readFileSync(encPath));

/** Sahte CMS başlığı/sonu (PKCS7 görünümlü artıklar). */
const FAKE_HDR = Uint8Array.from([
  0x30, 0x83, 0x01, 0x02, 0x03, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x02,
  0xa0, 0x83, 0x01, 0x00, 0x04, 0x83, 0x01, 0x00
]);
const FAKE_TAIL = Uint8Array.from([0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x01, 0x30, 0x0b, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x09, 0x10, 0x01]);

function concat(...arrs) {
  const len = arrs.reduce((s, a) => s + a.length, 0);
  const out = new Uint8Array(len);
  let off = 0;
  for (const a of arrs) { out.set(a, off); off += a.length; }
  return out;
}

/* ---------- splitPdfParts ---------- */

{
  const parts = Extract.splitPdfParts(plainBytes);
  ok(parts.length === 1, `normal dosya tek parça olmalı (gelen: ${parts.length})`);
  ok(parts[0][0] === 0x25 && parts[0][1] === 0x50, 'parça %PDF ile başlamalı');
  const tail = new TextDecoder().decode(parts[0].slice(-8)).replace(/\s+$/, '');
  ok(tail.endsWith('%%EOF'), `parça %%EOF ile bitmeli (gelen: ${JSON.stringify(tail)})`);
}

{
  const wrap = concat(
    FAKE_HDR, plainBytes, Uint8Array.from([1, 2, 3, 4, 5]),
    encBytes, FAKE_TAIL
  );
  const parts = Extract.splitPdfParts(wrap);
  ok(parts.length === 2, `CMS sarmalı 2 parça vermeli (gelen: ${parts.length})`);
  ok(parts[0].length === plainBytes.length || parts[0].length <= plainBytes.length + 1,
    '1. parça normal PDF ile aynı');
  const tail2 = new TextDecoder().decode(parts[1].slice(-8)).replace(/\s+$/, '');
  ok(tail2.endsWith('%%EOF'), `2. parça %%EOF ile bitmeli (gelen: ${JSON.stringify(tail2)})`);
}

{
  // %%EOF sonrası artıklar kırpılır
  const junk = Uint8Array.from([9, 9, 9, 9, 9, 9, 9, 9]);
  const parts = Extract.splitPdfParts(concat(plainBytes, junk));
  ok(parts.length === 1 && parts[0].length === plainBytes.length,
    'son %%EOF sonrası artıklar kırpılmalı');
}

/* ---------- şifresiz açılış ---------- */

{
  const codes = [];
  const res = await Extract.extractPages(plainBytes, {
    onPassword: (code) => { codes.push(code); return Promise.resolve(null); }
  });
  ok(res.pages.length >= 1, 'şifresiz dosya sayfa içermeli');
  ok(res.meta.chars >= Extract.NO_TEXT_MIN, `metin yeterli olmalı (${res.meta.chars})`);
  ok(res.meta.parts === 1, 'tek parça rapor');
  ok(res.meta.passwordUsed === false, 'şifre kullanılmamalı');
  ok(codes.length === 0, 'şifre sorulmamalı');
}

/* ---------- şifreli açılış: ilk yanlış, sonra doğru ---------- */

{
  const codes = [];
  const res = await Extract.extractPages(encBytes, {
    onPassword: (code) => {
      codes.push(code);
      return Promise.resolve(codes.length === 1 ? 'yanlis-sifre' : 'sifre123');
    }
  });
  ok(res.meta.chars >= Extract.NO_TEXT_MIN, `şifreli dosya açılınca metin gelmeli (${res.meta.chars})`);
  ok(res.meta.passwordUsed === true, 'passwordUsed=true olmalı');
  ok(codes[0] === 1, `ilk istek kodu 1 olmalı (gelen: ${codes[0]})`);
  ok(codes.includes(2), `yanlış şifreden sonra kod 2 gelmeli (gelen: ${JSON.stringify(codes)})`);
}

/* ---------- şifre doğrudan verilirse soru sorulmaz ---------- */

{
  const codes = [];
  const res = await Extract.extractPages(encBytes, {
    password: 'sifre123',
    onPassword: (code) => { codes.push(code); return Promise.resolve(null); }
  });
  ok(res.meta.chars >= Extract.NO_TEXT_MIN, 'doğru şifre ile açılır');
  ok(codes.length === 0, 'şifre biliniyorsa soru sorulmaz');
}

/* ---------- iptal ---------- */

{
  let calls = 0;
  let err = null;
  try {
    await Extract.extractPages(encBytes, {
      onPassword: () => { calls++; return Promise.resolve(null); }
    });
  } catch (e) { err = e; }
  ok(err && err.cancelled === true, `iptal cancelled hatası vermeli (gelen: ${err && err.message})`);
  ok(calls === 1, `tek şifre sorusu sonrası iptal (gelen: ${calls})`);
}

/* ---------- CMS sarmalı: şifresiz kopya önce (kullanıcı dosyası gibi) ---------- */

{
  const wrap = concat(FAKE_HDR, plainBytes, Uint8Array.from([7, 7, 7]), encBytes, FAKE_TAIL);
  const codes = [];
  const res = await Extract.extractPages(wrap, {
    onPassword: (code) => { codes.push(code); return Promise.resolve('sifre123'); }
  });
  ok(res.meta.parts === 2, `2 parça bulunmalı (${res.meta.parts})`);
  ok(res.meta.usedPart === 0, `şifresiz 1. parça kullanılmalı (${res.meta.usedPart})`);
  ok(res.meta.chars >= Extract.NO_TEXT_MIN, 'metin yeterli');
  ok(codes.length === 0, 'şifresiz kopya yeterliyken şifre sorulmamalı');
}

/* ---------- CMS sarmalı: şifreli kopya önce, iptal → şifresiz kopyaya düşer ---------- */

{
  const wrap = concat(FAKE_HDR, encBytes, Uint8Array.from([8, 8, 8]), plainBytes, FAKE_TAIL);
  const codes = [];
  const res = await Extract.extractPages(wrap, {
    onPassword: (code) => { codes.push(code); return Promise.resolve(null); }
  });
  ok(codes.length === 1, `iptal sonrası yeniden sorulmamalı (${codes.length})`);
  ok(res.meta.usedPart === 1, `şifresiz 2. parçaya düşmeli (${res.meta.usedPart})`);
  ok(res.meta.chars >= Extract.NO_TEXT_MIN, 'yedek parçadan metin gelmeli');
  ok(res.meta.passwordUsed === false, 'şifre kullanılmadı');
}

/* ---------- gerçek kullanıcı dosyası (varsa) ---------- */

if (fs.existsSync(realPath)) {
  const codes = [];
  const res = await Extract.extractPages(new Uint8Array(fs.readFileSync(realPath)), {
    onPassword: (code) => { codes.push(code); return Promise.resolve('sifre123'); }
  });
  ok(res.meta.parts === 2, `gerçek dosya 2 parça (${res.meta.parts})`);
  ok(res.meta.chars >= Extract.NO_TEXT_MIN, `gerçek dosya metni (${res.meta.chars})`);
  ok(codes.length === 0, 'gerçek dosyada şifre sorulmamalı (şifresiz kopya var)');

  const report = RiskParser.parsePages(res.pages);
  ok(!report.error, `gerçek rapor parse edilmeli (hata: ${report.error})`);
  ok(Array.isArray(report.credits) && report.credits.length >= 3,
    `en az 3 kredi kartı/kredi (${report.credits && report.credits.length})`);
  ok(report.summaryTotals && report.summaryTotals.genel && report.summaryTotals.genel.count === 4,
    'ÖZET GENEL toplamı bulunmalı (4 kredi)');
  ok(report.reportDate === '17/12/2026', `rapor tarihi 17/12/2026 (${report.reportDate})`);
  ok(report.applications && report.applications.length === 4,
    `4 başvuru satırı (${report.applications && report.applications.length})`);
  const badBank = report.credits.filter((c) => /imzalan|bu rapor/i.test(c.bank || ''));
  ok(badBank.length === 0, `footer satırı banka sayılmamalı (${JSON.stringify(badBank.map((c) => c.bank))})`);
  // Sayfa 2'de başlayan KMH kaydının banka başlığı PDF'te yok — önceki
  // kayıttan (Yapı Kredi) devralınmalı.
  const kmh = report.credits.find((c) => c.type === 'Kredili Mevduat Hesabı');
  ok(kmh && kmh.bank === 'YAPI VE KREDİ BANKASI A.Ş.',
    `sayfa geçişinde banka devralınmalı (${kmh && kmh.bank})`);
  console.log('  gerçek dosya:', report.credits.length, 'kredi,', report.applications.length, 'başvuru,',
    'toplam borç:', report.summaryTotals.genel.debt, '| KMH bankası:', kmh.bank);
} else {
  console.log('  (gerçek kullanıcı dosyası yok, atlandı:', realPath + ')');
}

console.log(`extract testleri: ${passed} kontrol geçti`);
