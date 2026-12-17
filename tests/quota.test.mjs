/*
 * quota.js testleri: kontenjan hesabı (günde 1, ayda 4, yılda 24).
 * Node: node tests/quota.test.mjs
 */
import { createRequire } from 'module';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const Quota = require('../app/js/lib/quota.js');

let passed = 0;
function ok(cond, msg) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exitCode = 1;
    throw new Error(msg);
  }
  passed++;
}

// Sabit "şimdi": 17 Aralık 2026
const NOW = new Date(2026, 11, 17, 14, 30);
const pdf = (reportDate) => ({ reportDate, source: 'pdf' });
const demo = (reportDate) => ({ reportDate, source: 'demo' });

/* ---------- parseDate ---------- */

ok(Quota.parseDate('17/12/2026') instanceof Date, 'geçerli tarih parse edilir');
ok(Quota.parseDate('17/12/2026').getDate() === 17, 'gün doğru');
ok(Quota.parseDate('17/12/2026').getMonth() === 11, 'ay doğru (Aralık=11)');
ok(Quota.parseDate('31/02/2026') === null, 'geçersiz takvim tarihi reddedilir');
ok(Quota.parseDate('yok') === null, 'metin reddedilir');
ok(Quota.parseDate('') === null, 'boş reddedilir');

/* ---------- boş durum ---------- */

{
  const q = Quota.compute([], NOW);
  ok(q.day.limit === 1 && q.day.used === 0 && q.day.remaining === 1, 'boş: gün 0/1');
  ok(q.month.limit === 4 && q.month.remaining === 4, 'boş: ay 4 kaldı');
  ok(q.year.limit === 24 && q.year.remaining === 24, 'boş: yıl 24 kaldı');
}

/* ---------- tek rapor bugün ---------- */

{
  const q = Quota.compute([pdf('17/12/2026')], NOW);
  ok(q.day.used === 1 && q.day.remaining === 0, 'bugün rapor var → gün doldu');
  ok(q.month.used === 1 && q.month.remaining === 3, 'ay: 1/4');
  ok(q.year.used === 1 && q.year.remaining === 23, 'yıl: 1/24');
}

/* ---------- aynı gün tekrar sayılmaz ---------- */

{
  const q = Quota.compute([pdf('17/12/2026'), pdf('17/12/2026')], NOW);
  ok(q.day.used === 1 && q.month.used === 1, 'aynı tarih tek sayılır');
}

/* ---------- önceki günler / aylar ---------- */

{
  const q = Quota.compute([pdf('17/12/2026'), pdf('16/12/2026'), pdf('01/12/2026'), pdf('18/11/2026')], NOW);
  ok(q.day.used === 1, 'dün gün sayacına girmez');
  ok(q.month.used === 3, 'aralık: 3/4 (17, 16, 1)');
  ok(q.year.used === 4, '2026 yılı: 4/24 (kasım dahil)');
}

/* ---------- eski yıl sayılmaz ---------- */

{
  const q = Quota.compute([pdf('31/12/2025'), pdf('05/06/2025'), pdf('17/12/2026')], NOW);
  ok(q.year.used === 1, '2025 raporları 2026 sayacına girmez');
  ok(q.month.used === 1 && q.day.used === 1, 'yalnız bugünkü rapor sayılmıyor değil; sadece o');
}

/* ---------- örnek veri sayılmaz ---------- */

{
  const q = Quota.compute([demo('17/12/2026'), demo('18/11/2026'), pdf('02/12/2026')], NOW);
  ok(q.day.used === 0 && q.day.remaining === 1, 'demo rapor gün sayısını doldurmaz');
  ok(q.month.used === 1, 'yalnız gerçek rapor sayılır');
  ok(q.year.used === 1, 'demo yıla girmez');
}
{
  // kaynak alanı olmayan eski kayıtlar da sayılır (manuel kartlar ayrı listede)
  const q = Quota.compute([{ reportDate: '03/12/2026' }], NOW);
  ok(q.month.used === 1, 'kaynak’sız gerçek rapor sayılır');
}

/* ---------- sınırlar aşılmaz (clamp) ---------- */

{
  const many = ['01/12/2026', '02/12/2026', '03/12/2026', '04/12/2026', '05/12/2026', '06/12/2026'].map(pdf);
  const q = Quota.compute(many, NOW);
  ok(q.month.used === 6, 'fazla kullanım ham değeri gösterir');
  ok(q.month.remaining === 0, 'kalan negatif olmaz');
  ok(q.day.remaining === 1, 'gün sınırı etkilenmez');
}

/* ---------- gelecek tarih (aynı ay) ---------- */

{
  const q = Quota.compute([pdf('20/12/2026')], NOW);
  ok(q.day.used === 0, 'gelecek gün bugünün sayacına girmez');
  ok(q.month.used === 1, 'aynı ay içindeyse aya girer');
  ok(q.year.used === 1, 'yıla girer');
}

/* ---------- bozuk veri dayanıklılığı ---------- */

{
  const q = Quota.compute([null, {}, { reportDate: 'yok' }, { reportDate: '17/12/2026' }], NOW);
  ok(q.day.used === 1, 'bozuk kayıtlar atlanır');
  ok(Quota.compute(undefined, NOW).year.remaining === 24, 'undefined rapor listesi güvenli');
}

console.log(`quota testleri: ${passed} kontrol geçti`);
