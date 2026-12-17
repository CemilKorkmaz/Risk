/*
 * Örnek veri: kullanici düzenlenmiş raporun değerlerini temel alir.
 * "Örken Veri" ile yüklenir; istenirse silinebilir.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Sample = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function credit(bank, type, limit, debt, overdue, installment, lastUpdate, openDate) {
    return {
      bank: bank, type: type, limit: limit, debt: debt, overdue: overdue || 0,
      installment: installment, lastUpdate: lastUpdate || '', openDate: openDate || '',
      relation: '', extra: {}
    };
  }

  function build() {
    var now = new Date().toISOString();

    var aralik = {
      id: 'demo-2026-12',
      source: 'demo',
      reportDate: '17/12/2026',
      name: 'CEMİL KORKMAZ',
      importedAt: now,
      summaryRows: [
        { type: 'Kredi Kartı', count: 3, limit: 175000, debt: 132866 },
        { type: 'Kredili Mevduat Hesabı', count: 1, limit: 97900, debt: 105730 }
      ],
      summaryTotals: {
        bireysel: { type: 'BİREYSEL TOPLAM', count: 4, limit: 272900, debt: 238596 },
        yasal: { type: 'YASAL TAKİP TOPLAM', count: 0, limit: null, debt: 0 },
        varlik: { type: 'VARLIK YÖNETİM ŞİRKETİ TOPLAM', count: 0, limit: null, debt: 0 },
        genel: { type: 'GENEL TOPLAM', count: 4, limit: 272900, debt: 238596 }
      },
      credits: [
        credit('FIBABANKA A.Ş.', 'Kredi Kartı', 50000, 49418, 0, 539, '15/12/2026', ''),
        credit('T.C. ZİRAAT BANKASI A Ş', 'Kredi Kartı', 50000, 47843, 9923, 319, '15/12/2026', ''),
        credit('YAPI VE KREDİ BANKASI A.Ş.', 'Kredi Kartı', 75000, 35605, 0, 33830, '10/12/2026', ''),
        credit('QNB BANK A.Ş.', 'Kredili Mevduat Hesabı', 97900, 105730, 12918, null, '15/12/2026', '02/04/2025')
      ],
      applications: [
        { date: '12/09/2026', member: 'QNB BANK A.Ş.', channel: 'Bilinmiyor', type: 'İhtiyaç Kredisi', amount: null },
        { date: '21/10/2026', member: 'QNB BANK A.Ş.', channel: 'Bilinmiyor', type: 'Kredi Kartı', amount: null },
        { date: '03/09/2026', member: 'T.C. ZİRAAT BANKASI A Ş', channel: 'Bilinmiyor', type: 'İhtiyaç Kredisi', amount: null },
        { date: '09/09/2026', member: 'TÜRKİYE İŞ BANKASI A.Ş.', channel: 'Bilinmiyor', type: 'İhtiyaç Kredisi', amount: null }
      ],
      statuses: [
        { key: 'fatura', title: 'TELEFON VE İNTERNET GECİKMELİ FATURA BİLGİLERİ', text: 'Operatörlerce bildirilen herhangi bir ödenmemiş/gecikmeli fatura bilginiz bulunmamaktadır.', ok: true },
        { key: 'ihale', title: 'İHALE YASAKLISI BİLGİLERİ', text: 'Herhangi bir ihale yasağınız bulunmamaktadır.', ok: true },
        { key: 'senet', title: 'SENET BİLGİLERİ', text: 'Herhangi bir senet bilginiz bildirilmemiştir.', ok: true },
        { key: 'cek', title: 'ÇEK BİLGİLERİ', text: 'Herhangi bir çek bilgisi bildirilmemiştir.', ok: true },
        { key: 'cekYasak', title: 'ÇEK YASAKLAMA VE KALDIRI KARAR BİLGİLERİ', text: 'Herhangi bir çek düzenleme yasağınız bulunmamaktadır.', ok: true },
        { key: 'kurul', title: 'KURUL KARARINI ( 10746 SAYILI ) AŞAN KREDİ BİLGİLERİ', text: 'Kurul kararını aşan kredi bilgisi bulunamamıştır.', ok: true },
        { key: 'teslim', title: 'RİSK MERKEZİ RAPORU BAŞVURU VE TESLİM BİLGİLERİ', text: 'Rapor bulunmamaktadır.', ok: true }
      ],
      warnings: []
    };

    var kasim = JSON.parse(JSON.stringify(aralik));
    kasim.id = 'demo-2026-11';
    kasim.reportDate = '18/11/2026';
    kasim.importedAt = new Date(Date.now() - 26 * 86400000).toISOString();
    // önceki ay borçları
    kasim.credits[0].debt = 45000;   // Fibabanka: 49.418 (+4.418)
    kasim.credits[0].overdue = 0;
    kasim.credits[1].debt = 52000;   // Ziraat: 47.843 (-4.157)
    kasim.credits[1].overdue = 14200;
    kasim.credits[2].debt = 30000;   // Yapı Kredi: 35.605 (+5.605)
    kasim.credits[3].debt = 100000;  // QNB KMH: 105.730 (+5.730)
    kasim.credits[3].overdue = 15000;
    kasim.summaryRows[0].debt = 127000;
    kasim.summaryRows[1].debt = 100000;
    kasim.summaryTotals.bireysel.debt = 227000;
    kasim.summaryTotals.genel.debt = 227000;

    var manual = [{
      id: 'demo-manual-1',
      name: 'Garanti BBVA',
      type: 'Kredi Kartı',
      limit: 30000,
      debt: 4250,
      overdue: 0,
      note: 'Risk raporunda görünmüyor — elle eklendi',
      createdAt: now,
      updatedAt: now
    }];

    return { v: 1, reports: [aralik, kasim], manual: manual };
  }

  return { build: build };
});
