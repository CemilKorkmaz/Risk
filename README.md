# Risk Takip 📊

**e-Devlet Risk Merkezi Raporu** (TBB) için kişisel borç takip uygulaması.

e-Devlet'ten indirdiğiniz risk raporu PDF'ini uygulamaya yükleyin; kredi kartlarınız,
limitleriniz, borçlarınız ve gecikmeleriniz düzenli bir panoda toplansın. **Her yeni
rapor yüklendiğinde önceki rapora göre artış/azalışlar renkli olarak gösterilsin** —
tıpkı klasik borç takip uygulamaları gibi.

## Özellikler

- 📥 **PDF içe aktarma** — e-Devlet'ten indirdiğiniz TBB Risk Merkezi Raporu'nu seçin,
  uygulama özet tablosunu, kart/kredi detaylarını, başvuru ve durum bilgilerini çıkarsın.
- 🔀 **Artış / azalış takibi** — Yapı Kredi borcunuz geçen aya göre arttı mı azaldı mı?
  Her kart için fark (▲ kırmızı / ▼ yeşil) ve toplam borç trendi grafiği.
- 💳 **Manuel kart ekleme** — raporda görünmeyen kartlarınızı kendiniz ekleyin,
  limitini ve borcunu dilediğiniz zaman güncelleyin.
- 📋 **Rapor gezgini** — istediğiniz tarihteki raporu açın, özet + detay + başvurular +
  diğer bilgiler (çek, senet, ihale, fatura…) tek ekranda.
- 📊 **Kontenjan sayacı** — rapor haklarınız (günde 1, ayda 4, yılda 24) panelde
  sayılır; **🌐 e-Devlet'ten Rapor Al** düğmesi doğrudan başvuru sayfasına götürür
  (e-Devlet Kapısı uygulaması telefondaysa önce onda açılır).
- ⏰ **Rapor hatırlatıcısı** — ayda 1 veya 2 bildirim, **varsayılan ayın 1. ve 3.
  haftasının cuması** 09:00'da «Risk raporunuzu çıkarınız»; isterseniz özel
  gün(ler) de seçebilirsiniz. Cihaz yeniden başlatıldığında otomatik kurulur.
- ⚠️ **Gecikmeli borç hatırlatması** — raporunuzda gecikmeli borç varsa, yüklemeden
  5 gün sonra «Gecikmeli borcunuzu ödemeyi unutmayın — borcunuz: …» tek seferlik
  bildirimi gelir.
- 🕐 **Geçmiş** — her yükleme zaman çizelgesinde birikir; rapor rapor karşılaştırın.
- 🔒 **Tamamen yerel** — tüm veriler yalnızca telefonunuzda saklanır; hiçbir sunucuya
  gönderilmez. İnternet bağlantısı bile gerekmez.
- 📤 **Yedekleme** — verilerinizi JSON olarak dışa aktarıp geri yükleyin.

## APK indirme ve kurulum

1. [Releases](../../releases) sayfasından en son sürümün `RiskTakip-vX.Y.Z.apk`
   dosyasını indirin.
2. Telefonda dosyaya tıklayın; **"Bilinmeyen uygulamalara izin ver"** isteği çıkarsa
   izin verin (Play Store dışı APK kurulumu normaldir).
3. Uygulamayı açın → **PDF'den Rapor Yükle** → e-Devlet'ten indirdiğiniz raporu seçin.

> Raporunuzu e-Devlet'ten alın: **e-Devlet → "Risk Merkezi Raporu Başvurusu" →
> Raporu Görüntüle → PDF İndir**. Günde 1, ayda 4, yılda 24 rapor ücretsizdir.

### Önemli

- Lütfen raporu **orijinal haliyle** yükleyin. PDF'i bir düzenleme aracıyla
  düzenlemek/ekran görüntüsünden yeniden PDF üretmek metin katmanını siler;
  uygulama bu durumda "metin bulunamadı" uyarısı verir.
- Şifre korumalı PDF'lerde rapor şifresi sorulur; yanlış şifrede tekrar sorar,
  vazgeçilebilir.
- e-Devlet'in e-imza ile imzaladığı dosyalar (PKCS7/CMS sarmalı içinde şifresiz +
  şifreli kopya bulundurur) otomatik olarak açılır — şifre gerekmez.

## Teknik yapı

| Parça | Teknoloji |
|---|---|
| Arayüz | Saf HTML/CSS/JS (app/ klasörü) — hem web'de hem Android'de aynı kod |
| PDF ayrıştırma | [pdf.js](https://mozilla.github.io/pdf.js/) (yerel varlık olarak) |
| Android kabuğu | Kotlin tek aktivite + WebView, yerel 127.0.0.1 varlık sunucusu |
| Depolama | `filesDir/risk_data.json` (köprü) + localStorage yedeği |
| Derleme | GitHub Actions → imzalı APK → GitHub Release |

### Geliştirme

```bash
npm install          # test bağımlılıkları
npm test             # parser + entegrasyon + arayüz testleri
npm run serve        # arayüzü tarayıcıda önizle: http://localhost:8080
```

Testler:
- `tests/parser.test.mjs` — sentetik rapor düzeni üzerinde birim testler
- `tests/integration.test.mjs` — gerçek PDF → pdf.js → parser zinciri
- `tests/ui.smoke.test.mjs` — jsdom ile arayüz duman testi

### APK derleme (CI)

`v*` etiketi itildiğinde `.github/workflows/release.yml` çalışır:

```bash
git tag v1.0.0 && git push origin v1.0.0
```

Workflow; Java 17 + Gradle ile `assembleRelease` derler, imzalar ve
`RiskTakip-v1.0.0.apk` dosyasını GitHub Release'e ekler. Manuel tetikleme
(deploy menüsü → Run workflow) de mümkündür; çıktı artifact olarak yüklenir.

## Gizlilik

Uygulama analiz, reklam veya telemetri içermez. Yüklediğiniz raporlar ve eklediğiniz
kartlar cihaz dışına çıkmaz; Android yedekleme (`allowBackup`) etkinse sistem
yedeklemesine dahil olur.

---

Türkiye Bankalar Birliği Risk Merkezi Raporu verilerini kullanır. Bu uygulama TBB
tarafından geliştirilmemiştir; resmî bir kurum ürünü değildir.
