/*
 * e-Devlet Risk Merkezi Raporu düzenine dayalı sentetik pdf.js ögeleri.
 * Koordinatlar A4 (595x842) sayfa birimlerindedir.
 */
export function line(text, x, y, opts = {}) {
  const h = opts.h ?? 9;
  const words = String(text).split(' ');
  const items = [];
  let cx = x;
  const charW = h * 0.5;
  for (const w of words) {
    const width = Math.max(w.length * charW, 1);
    items.push({ str: w, x: cx, y, w: width, h });
    cx += width + h * 0.3;
  }
  return items;
}

/** "etiket : değeri" tek çiftli satır */
export function pairLine(label, value, x, y, opts = {}) {
  const h = opts.h ?? 9;
  const colX = opts.colX ?? 175;
  const valX = opts.valX ?? 195;
  const items = [];
  items.push({ str: label, x, y, w: Math.max(label.length * h * 0.5, 1), h });
  items.push({ str: ':', x: colX, y, w: 4, h });
  if (value !== '') {
    items.push({ str: value, x: valX, y, w: Math.max(String(value).length * h * 0.5, 1), h });
  }
  return items;
}

/** İki çiftli satır (sol kolon + sağ kolon) */
export function pairLine2(l1, v1, l2, v2, x, y, opts = {}) {
  const h = opts.h ?? 9;
  const items = [];
  const push = (label, value, lx, cx, vx) => {
    if (label === '') return; // boş sütun: etikon ve ikon da yok
    items.push({ str: label, x: lx, y, w: Math.max(label.length * h * 0.5, 1), h });
    items.push({ str: ':', x: cx, y, w: 4, h });
    if (value !== '') items.push({ str: value, x: vx, y, w: Math.max(String(value).length * h * 0.5, 1), h });
  };
  push(l1, v1, x, opts.colX ?? 175, opts.valX ?? 195);
  push(l2, v2, opts.x2 ?? 310, opts.colX2 ?? 430, opts.valX2 ?? 450);
  return items;
}

/** Tablo satırı */
export function tableRow(cells, xs, y, opts = {}) {
  const h = opts.h ?? 9;
  const items = [];
  for (let i = 0; i < cells.length; i++) {
    const c = String(cells[i]);
    const rightAligned = opts.rightAligned && i > 0;
    const w = Math.max(c.length * h * 0.5, 1);
    const x = rightAligned ? xs[i] - w : xs[i];
    items.push({ str: c, x, y, w, h });
  }
  return items;
}

export function page(items) {
  return { items };
}

/** Örnek raporun sentetik sayfası (görsel örneğe göre) */
export function samplePages() {
  let y = 800;
  const all = [];
  const add = (items) => all.push(...items);

  // Başlık
  add([{ str: 'TÜRKİYE BANKALAR BİRLİĞİ', x: 45, y: (y -= 30), w: 200, h: 20 }]);
  add([{ str: 'RİSK MERKEZİ RAPORU', x: 45, y: (y -= 26), w: 170, h: 18 }]);

  // Künye
  y -= 26;
  add(pairLine('Adı Soyadı', 'CEMİL KORKMAZ', 45, y, { colX: 120, valX: 135 }));
  add([
    { str: 'Rapor Tarihi', x: 330, y, w: 54, h: 9 },
    { str: ':', x: 400, y, w: 4, h: 9 },
    { str: '17/12/2026', x: 415, y, w: 45, h: 9 }
  ]);
  y -= 18;
  add([
    { str: 'Müşteri TCKN', x: 45, y, w: 54, h: 9 },
    { str: ':', x: 120, y, w: 4, h: 9 },
    { str: '00000000000', x: 135, y, w: 55, h: 9 }
  ]);
  add([
    { str: 'Başvuru Numarası', x: 330, y, w: 72, h: 9 },
    { str: ':', x: 400, y, w: 4, h: 9 },
    { str: '12345678', x: 415, y, w: 40, h: 9 }
  ]);

  // Bölüm başlığı
  y -= 30;
  add([{ str: 'KREDİ LİMİT VE BORÇ BİLGİLERİ', x: 45, y, w: 230, h: 16 }]);

  // Özet
  y -= 26;
  add([{ str: 'KREDİLERİM ÖZET', x: 60, y, w: 120, h: 14 }]);
  y -= 22;
  const sx = [45, 258, 355, 470];
  add(tableRow(['KREDİ TÜRÜ', 'KREDİ ADEDİ', 'KREDİ LİMİTİ (TL)', 'BORÇ TOPLAMI (TL)'], sx, y, { h: 9 }));
  const sumRows = [
    ['Kredi Kartı', '3', '175.000,00', '132.866,00'],
    ['Kredili Mevduat Hesabı', '1', '97.900,00', '105.730,00'],
    ['BİREYSEL TOPLAM*', '4', '272.900,00', '238.596,00'],
    ['YASAL TAKİP TOPLAM*', '0', '-', '0,00'],
    ['VARLIK YÖNETİM ŞİRKETİ TOPLAM*', '0', '-', '0,00'],
    ['GENEL TOPLAM', '4', '272.900,00', '238.596,00']
  ];
  for (const r of sumRows) {
    y -= 16;
    add(tableRow(r, sx, y, { rightAligned: true }));
  }
  y -= 18;
  add([{ str: '* Bireysel kredilere ait bilgiler, 15/12/2026 tarihindeki durumunuzu göstermektedir.', x: 45, y, w: 330, h: 7 }]);

  // Detay
  y -= 30;
  add([{ str: 'KREDİLERİM DETAY', x: 60, y, w: 130, h: 14 }]);

  const block = (bank, rowBuilders) => {
    y -= 26;
    if (bank) add([{ str: bank, x: 55, y, w: bank.length * 7, h: 13 }]);
    for (const build of rowBuilders) {
      y -= 16;
      const items = build();
      add(items.map((it) => ({ ...it, y })));
    }
  };

  block('FIBABANKA A.Ş.', [
    () => pairLine2('Son Güncelleme Tarihi', '15/12/2026', 'Limit', '50.000,00 TL', 55, 0),
    () => pairLine2('Kredi Türü', 'Kredi Kartı', 'Kalan Toplam Taksit Tutarı', '539,00 TL', 55, 0),
    () => pairLine2('', '', 'Gecikmeli Borç', '0,00 TL', 55, 0),
    () => pairLine2('', '', 'Toplam Borç', '49.418,00 TL', 55, 0)
  ]);
  block('T.C. ZİRAAT BANKASI A Ş', [
    () => pairLine2('Son Güncelleme Tarihi', '15/12/2026', 'Limit', '50.000,00 TL', 55, 0),
    () => pairLine2('Kredi Türü', 'Kredi Kartı', 'Kalan Toplam Taksit Tutarı', '319,00 TL', 55, 0),
    () => pairLine2('', '', 'Gecikmeli Borç', '9.923,00 TL', 55, 0),
    () => pairLine2('', '', 'Toplam Borç', '47.843,00 TL', 55, 0)
  ]);
  block('YAPI VE KREDİ BANKASI A.Ş.', [
    () => pairLine2('Son Güncelleme Tarihi', '10/12/2026', 'Limit', '75.000,00 TL', 55, 0),
    () => pairLine2('Kredi Türü', 'Kredi Kartı', 'Kalan Toplam Taksit Tutarı', '33.830,00 TL', 55, 0),
    () => pairLine2('', '', 'Gecikmeli Borç', '0,00 TL', 55, 0),
    () => pairLine2('', '', 'Toplam Borç', '35.605,00 TL', 55, 0)
  ]);
  block('QNB BANK A.Ş.', [
    () => pairLine2('Son Güncelleme Tarihi', '15/12/2026', 'Limit', '97.900,00 TL', 55, 0),
    () => pairLine2('Kredi Türü', 'Kredili Mevduat Hesabı', 'Gecikmeli Borç', '12.918,00 TL', 55, 0),
    () => pairLine2('Açılış Tarihi', '02/04/2025', 'Toplam Borç', '105.730,00 TL', 55, 0)
  ]);

  // Başvurular
  y -= 30;
  add([{ str: 'BİREYSEL KREDİ BAŞVURU BİLGİLERİ', x: 45, y, w: 250, h: 16 }]);
  y -= 22;
  const ax = [45, 145, 285, 395, 500];
  add(tableRow(['BAŞVURU TARİHİ', 'ÜYE ADI', 'BAŞVURU KANALI', 'KREDİ TÜRÜ', 'KREDİ TUTARI'], ax, y, { h: 9 }));
  const apps = [
    ['12/09/2026', 'QNB BANK A.Ş.', 'Bilinmiyor', 'İhtiyaç Kredisi', '-'],
    ['21/10/2026', 'QNB BANK A.Ş.', 'Bilinmiyor', 'Kredi Kartı', '-'],
    ['03/09/2026', 'T.C. ZİRAAT BANKASI A Ş', 'Bilinmiyor', 'İhtiyaç Kredisi', '-'],
    ['09/09/2026', 'TÜRKİYE İŞ BANKASI A.Ş.', 'Bilinmiyor', 'İhtiyaç Kredisi', '-']
  ];
  for (const a of apps) {
    y -= 16;
    add(tableRow(a, ax, y));
  }
  y -= 18;
  add([{ str: '* Rapor tarihi itibarıyla, son 6 aya ait başvurular içerisinde yer alan, başvuru tarihine en yakın 10 kayıt görüntülenmektedir.', x: 45, y, w: 400, h: 7 }]);

  // Durum bölümleri
  const status = (title, body) => {
    y -= 28;
    add([{ str: title, x: 45, y, w: title.length * 8, h: 15 }]);
    y -= 18;
    add([{ str: body, x: 55, y, w: Math.min(body.length * 5, 520), h: 9 }]);
  };
  status('TELEFON VE İNTERNET GECİKMELİ FATURA BİLGİLERİ',
    'Operatörlerce bildirilen herhangi bir ödenmemiş/gecikmeli fatura bilginiz bulunmamaktadır.');
  status('İHALE YASAKLISI BİLGİLERİ', 'Herhangi bir ihale yasağınız bulunmamaktadır.');
  status('SENET BİLGİLERİ',
    'Bankalarca ödenen, protestolu, ödemesi protestosu kaldırılan, ileri vadeli türlerinde herhangi bir senet bilginiz bildirilmemiştir.');
  status('ÇEK BİLGİLERİ',
    'Bankalarca ibrazında ödenen, karşılıksız işlemi yapılmış ve halen ödenmemiş, karşılıksız işlemi yapılmış ve sonradan ödenen, ileri keşide tarihli türlerinde herhangi bir çek bilgisi bildirilmemiştir.');
  status('ÇEK YASAKLAMA VE KALDIRI KARAR BİLGİLERİ',
    'UYAP tarafından bildirilen herhangi bir çek düzenleme ve çek hesabı açma yasağınız ile yasağın ortadan kaldırılma kararı bulunmamaktadır.');
  status('KURUL KARARINI ( 10746 SAYILI ) AŞAN KREDİ BİLGİLERİ',
    'Kurul kararını aşan kredi bilgisi bulunamamıştır.');
  status('RİSK MERKEZİ RAPORU BAŞVURU VE TESLİM BİLGİLERİ', 'Rapor bulunmamaktadır.');

  // Alt bilgi
  y -= 40;
  add([{ str: 'Bu rapor "E-imza" ile imzalanmıştır.', x: 45, y, w: 180, h: 7 }]);
  y -= 12;
  add([{ str: '1', x: 570, y, w: 6, h: 10 }]);

  return [page(all)];
}
