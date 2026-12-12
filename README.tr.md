[English](README.md) · **Türkçe**

# Pırıl · temizlik pazar yeri

Evini ya da ofisini temizletmek isteyenlerle temizlikçileri buluşturan aracı platform.
Müşteri talebini "kapıya asar", bölgedeki onaylı temizlikçiler teklif verir, müşteri birini seçip öder.
Ödeme iş bitip müşteri onaylayana kadar platformda **emanette** durur; onayda temizlikçiye net tutar,
platforma komisyon geçer.

<p align="center"><img src="media/ana-sayfa.png" alt="Pırıl ana sayfası: kapı askısı biçiminde temizlik talebi kartı" width="900"></p>

## Çalıştırma

- Mac: `Pırıl.command` dosyasına çift tıkla → http://127.0.0.1:8782
- Elle: `npm install` → `npm run demo` (örnek veri) → `npm run dev`

Örnek hesaplar (şifre hepsinde `deneme1234`):

| Rol | E-posta |
|---|---|
| Yönetici | yonetim@piril.test |
| Müşteri | ayse@piril.test, mert@piril.test, zeynep@piril.test |
| Temizlikçi | fatma@piril.test, hasan@piril.test, elif@piril.test, gulsum@piril.test (onaylı) · burak@piril.test (onay bekliyor) · deniz@piril.test (reddedildi) |

`npm run demo` veritabanını **silip** baştan kurar.

## Akış

1. **Müşteri** talep açar: hizmet türü, oda/m², tarih-saat, süre, ilçe, açık adres, yapılacak işler listesi.
2. **Temizlikçi** profilini doldurur (tanıtım, saat ücreti, hizmetler, ilçeler); **yönetici** onaylar.
3. Onaylı temizlikçi, bölgesindeki ve verdiği hizmetteki açık taleplere teklif verir (güncelleyebilir, geri çekebilir).
4. Müşteri teklifleri puan ve iş sayısıyla karşılaştırır, birini seçip öder → ödeme emanette, diğer teklifler kapanır,
   adres temizlikçiye açılır. **Telefon numaraları kimseye gösterilmez**; yalnız Pırıl ekibi görür.
5. Temizlikçi iş başladıktan sonra "İşi tamamladım" der. Müşteri onaylar ya da sorun bildirir;
   48 saat sessiz kalırsa ödeme kendiliğinden temizlikçiye geçer.
6. Sorunlu işte yönetici iki tarafı dinleyip "temizlikçiye öde" ya da "müşteriye iade et" kararı verir.
7. Onaydan sonra karşılıklı puan: müşteri özen, dakiklik, iletişim; temizlikçi müşteriye genel puan.

İptal: açık talep her zaman; temizlikçi atanmışsa başlangıca 24 saatten fazla varken tam iade.
24 saatten az kalınca **geç iptal ücreti** (varsayılan %30, yönetim ayarlarından değişir) kesilir, kalanı iade edilir;
ücret komisyon düşülerek temizlikçiye geçer. Müşteri ücreti görüp onay kutusunu işaretlemeden iptal edemez.

### Sonradan eklenenler

- **Sohbet:** her müşteri–temizlikçi çifti için tek yazışma (teklif ya da plan varsa açılır). Telefon, e-posta, IBAN,
  bağlantı, @kullanıcı adı, uygulama adları (ekleriyle: "whatsapptan"), yazıyla ya da parça parça yazılmış numaralar
  karşı tarafa `[gizlendi]` olarak gider; asıl metin yalnız yönetimde görünür ve sohbet işaretlenir (`src/lib/sohbet.ts`).
- **Düzenli temizlik:** onaylanan işten sonra müşteri haftalık / iki haftada / dört haftada bir plan önerir,
  temizlikçi kabul eder. Ziyaretler bir hafta önceden kendiliğinden açılır, ödemesi emanete alınır; çakışma olursa
  o ziyaret atlanır. Duraklat / devam / bitir (`src/lib/plan.ts`).
- **Fotoğraflar:** temizlikçi iş öncesi/sonrası (en çok 6), müşteri sorun bildirimine ve değerlendirmeye (en çok 4)
  fotoğraf ekler. Sunucuda döndürülür, 1600 px'e küçültülür, konum dahil EXIF silinir. İş fotoğraflarını yalnız
  iki taraf ve yönetim görür; değerlendirme fotoğrafları temizlikçinin sayfasında herkese açık (`src/lib/foto.ts`).
- **Bildirimler:** site içi zil + sayaç (teklif, kabul, iş bitti, onay, sorun, mesaj, plan, aktarım, 24 saat kala hatırlatma).
- **Anında rezervasyon:** temizlikçi "Takvim"den haftalık saatlerini girip anında rezervasyonu açar; müşteri o saatte
  boşta olanları liste fiyatıyla (saat ücreti × süre) görür ve teklif beklemeden ayırır. Aynı temizlikçiye
  60 dakika ara bırakmadan iki iş verilemez.
- **Temizlikçiye ödeme kaydı:** temizlikçi "Kazancım"da IBAN'ını girer (TR + sağlama kontrolü). Yönetim
  "Aktarımlar"da biriken tutarı görür, bankadan gönderdikten sonra kaydeder; o hak edişler aktarıma bağlanır.
  Bu bir kayıt defteri; para göndermez.

## Teknik

- Astro 7 (sunucu tarafı, `@astrojs/node`) + TypeScript, veritabanı SQLite (`node:sqlite`, `veri/piril.db`).
- İş kuralları `src/lib/pazar.ts`, yönetim `src/lib/yonetim.ts`, hesap/oturum `src/lib/oturum.ts`, şema `db/sema.sql`;
  şema değişiklikleri `db/gocler/NNN-*.sql` dosyalarıyla sırayla uygulanır (`PRAGMA user_version`).
- Zamanlı işler (48 saat otomatik onay, plan ziyaretleri, hatırlatmalar) istek gelince en çok dakikada bir çalışır.
- Fotoğraflar `veri/fotograflar/` içinde rastgele adlarla; `/foto/<ad>` yetki denetler.
- Para kuruş cinsinden tam sayı; komisyon oranı ödeme anında sabitlenir (`odemeler.komisyon_binde`).
- Şifreler scrypt; oturum çerezinde rastgele anahtar, veritabanında yalnız özeti. Başka siteden gelen formlar 403.
- Her durum değişikliği yazma kilidi altında ve "şu durumdaysa" koşuluyla yapılır (çift ödeme / çift onay olmaz).
- Testler: `npm test` (17 test, iş kuralları), tür denetimi: `npm run check`.

## Yayına almadan önce

- **Ödeme test modunda.** Gerçek para için pazar yeri (alt üye işyeri) modelini destekleyen bir ödeme kuruluşu
  (ör. iyzico, PayTR) bağlanmalı; kart bilgisi bu sunucuya hiç girmemeli.
- E-posta/SMS doğrulaması, şifre sıfırlama ve e-posta/anlık bildirim yok (bildirimler yalnız site içi).
- Temizlikçi aktarımları elle; gerçek kullanımda ödeme kuruluşunun alt üye işyeri hak ediş akışına bağlanmalı.
- Sohbet gizlemesi kural tabanlı; kararlı biri yine aşabilir. Yönetimin işaretli sohbetlere bakması gerekir.
- Kullanım koşulları ve KVKK aydınlatma metni yazılmalı (kayıt formunda onay kutusu var, metinler yok).
- Temizlikçi kimlik/adli sicil kontrolü şu an yöneticinin elle yaptığı bir adım.
- `npm run build` → `npm start` (HTTPS arkasında çalıştır).
