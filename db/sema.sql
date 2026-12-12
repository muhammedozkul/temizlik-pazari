-- Pırıl veritabanı şeması. Tutarlar kuruş (tam sayı), zamanlar İstanbul saatiyle 'YYYY-AA-GG SS:DD' metni:
-- bu biçimde metin sıralaması zaman sıralamasıyla aynıdır.

CREATE TABLE IF NOT EXISTS kullanicilar (
  id           INTEGER PRIMARY KEY,
  eposta       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  sifre_ozeti  TEXT NOT NULL,                 -- scrypt: tuz:özet (hex)
  ad           TEXT NOT NULL,
  telefon      TEXT NOT NULL,
  rol          TEXT NOT NULL CHECK (rol IN ('musteri', 'temizlikci', 'yonetici')),
  durum        TEXT NOT NULL DEFAULT 'aktif' CHECK (durum IN ('aktif', 'askida')),
  olusturma    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS oturumlar (
  anahtar_ozeti TEXT PRIMARY KEY,             -- çerezdeki anahtarın SHA-256 özeti; anahtarın kendisi saklanmaz
  kullanici_id  INTEGER NOT NULL REFERENCES kullanicilar(id) ON DELETE CASCADE,
  bitis         TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ilceler (
  id  INTEGER PRIMARY KEY,
  il  TEXT NOT NULL,
  ad  TEXT NOT NULL,
  UNIQUE (il, ad)
);

-- Temizlikçinin pazar yerindeki vitrini. Yönetici onaylamadan teklif veremez.
CREATE TABLE IF NOT EXISTS temizlikci_profilleri (
  kullanici_id     INTEGER PRIMARY KEY REFERENCES kullanicilar(id) ON DELETE CASCADE,
  hakkinda         TEXT NOT NULL DEFAULT '',
  saat_ucreti      INTEGER NOT NULL DEFAULT 0,  -- kuruş; teklif verirken öneri olarak kullanılır
  deneyim_yil      INTEGER NOT NULL DEFAULT 0,
  hizmetler        TEXT NOT NULL DEFAULT '',    -- virgülle ayrılmış hizmet kodları (ortak.ts → HIZMETLER)
  onay             TEXT NOT NULL DEFAULT 'bekliyor' CHECK (onay IN ('bekliyor', 'onayli', 'reddedildi')),
  red_nedeni       TEXT,
  onay_tarihi      TEXT
);

CREATE TABLE IF NOT EXISTS temizlikci_ilceleri (
  kullanici_id INTEGER NOT NULL REFERENCES kullanicilar(id) ON DELETE CASCADE,
  ilce_id      INTEGER NOT NULL REFERENCES ilceler(id),
  PRIMARY KEY (kullanici_id, ilce_id)
);

-- Müşterinin kapıya astığı "lütfen temizleyin" askısı.
CREATE TABLE IF NOT EXISTS talepler (
  id              INTEGER PRIMARY KEY,
  musteri_id      INTEGER NOT NULL REFERENCES kullanicilar(id),
  hizmet          TEXT NOT NULL,
  ilce_id         INTEGER NOT NULL REFERENCES ilceler(id),
  adres           TEXT NOT NULL,                -- yalnız seçilen temizlikçiye, ödemeden sonra gösterilir
  oda_sayisi      INTEGER NOT NULL,
  metrekare       INTEGER NOT NULL,
  baslangic       TEXT NOT NULL,                -- 'YYYY-AA-GG SS:DD'
  sure_saat       INTEGER NOT NULL,
  liste           TEXT NOT NULL DEFAULT '',     -- istenen işler (ortak.ts → KONTROL_LISTESI), virgülle
  notlar          TEXT NOT NULL DEFAULT '',
  durum           TEXT NOT NULL DEFAULT 'acik'
                  CHECK (durum IN ('acik', 'atandi', 'tamamlandi', 'onaylandi', 'sorunlu', 'iptal')),
  secilen_teklif  INTEGER,
  sorun_notu      TEXT,
  olusturma       TEXT NOT NULL,
  guncelleme      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS talepler_durum ON talepler (durum, ilce_id, baslangic);
CREATE INDEX IF NOT EXISTS talepler_musteri ON talepler (musteri_id);

CREATE TABLE IF NOT EXISTS teklifler (
  id             INTEGER PRIMARY KEY,
  talep_id       INTEGER NOT NULL REFERENCES talepler(id),
  temizlikci_id  INTEGER NOT NULL REFERENCES kullanicilar(id),
  tutar          INTEGER NOT NULL,              -- kuruş, müşterinin ödeyeceği toplam
  mesaj          TEXT NOT NULL DEFAULT '',
  durum          TEXT NOT NULL DEFAULT 'bekliyor'
                 CHECK (durum IN ('bekliyor', 'kabul', 'reddedildi', 'geri_cekildi')),
  olusturma      TEXT NOT NULL,
  UNIQUE (talep_id, temizlikci_id)
);

-- Ödeme platformda emanette durur; iş onaylanınca temizlikçiye net tutar, platforma komisyon.
-- Komisyon oranı ödeme anında dondurulur: sonradan ayar değişse de eski işlerin hesabı değişmez.
CREATE TABLE IF NOT EXISTS odemeler (
  id              INTEGER PRIMARY KEY,
  talep_id        INTEGER NOT NULL UNIQUE REFERENCES talepler(id),
  tutar           INTEGER NOT NULL,
  komisyon_binde  INTEGER NOT NULL,
  komisyon        INTEGER NOT NULL,
  temizlikci_net  INTEGER NOT NULL,
  durum           TEXT NOT NULL DEFAULT 'emanette' CHECK (durum IN ('emanette', 'serbest', 'iade')),
  referans        TEXT NOT NULL UNIQUE,
  odeme_tarihi    TEXT NOT NULL,
  sonuc_tarihi    TEXT
);

-- Karşılıklı değerlendirme: müşteri temizlikçiyi üç boyutta, temizlikçi müşteriyi tek puanla değerlendirir.
CREATE TABLE IF NOT EXISTS puanlar (
  id         INTEGER PRIMARY KEY,
  talep_id   INTEGER NOT NULL REFERENCES talepler(id),
  veren_id   INTEGER NOT NULL REFERENCES kullanicilar(id),
  alan_id    INTEGER NOT NULL REFERENCES kullanicilar(id),
  puan       INTEGER NOT NULL CHECK (puan BETWEEN 1 AND 5),
  ozen       INTEGER CHECK (ozen BETWEEN 1 AND 5),
  dakiklik   INTEGER CHECK (dakiklik BETWEEN 1 AND 5),
  iletisim   INTEGER CHECK (iletisim BETWEEN 1 AND 5),
  yorum      TEXT NOT NULL DEFAULT '',
  olusturma  TEXT NOT NULL,
  UNIQUE (talep_id, veren_id)
);
CREATE INDEX IF NOT EXISTS puanlar_alan ON puanlar (alan_id);

CREATE TABLE IF NOT EXISTS ayarlar (
  anahtar TEXT PRIMARY KEY,
  deger   TEXT NOT NULL
);
INSERT OR IGNORE INTO ayarlar (anahtar, deger) VALUES ('komisyon_binde', '150');
