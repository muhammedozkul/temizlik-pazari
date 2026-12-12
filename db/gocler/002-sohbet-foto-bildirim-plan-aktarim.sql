-- Göç 002 (2026-12-12): sohbet, fotoğraf, bildirim, düzenli temizlik, anında rezervasyon,
-- geç iptal ücreti ve temizlikçiye ödeme aktarımı.

-- Müşteri ile temizlikçi arasındaki tek sohbet (işten işe sürer). Yönetici hepsini görür.
CREATE TABLE sohbetler (
  id             INTEGER PRIMARY KEY,
  musteri_id     INTEGER NOT NULL REFERENCES kullanicilar(id),
  temizlikci_id  INTEGER NOT NULL REFERENCES kullanicilar(id),
  olusturma      TEXT NOT NULL,
  son_mesaj      TEXT NOT NULL,
  isaretli       INTEGER NOT NULL DEFAULT 0,   -- içinde gizlenmiş iletişim bilgisi denemesi var
  UNIQUE (musteri_id, temizlikci_id)
);

CREATE TABLE mesajlar (
  id          INTEGER PRIMARY KEY,
  sohbet_id   INTEGER NOT NULL REFERENCES sohbetler(id),
  gonderen_id INTEGER NOT NULL REFERENCES kullanicilar(id),
  metin       TEXT NOT NULL,                   -- karşı tarafın gördüğü (iletişim bilgisi gizlenmiş) metin
  ham_metin   TEXT,                            -- gizleme yapıldıysa asıl metin; yalnız yönetici görür
  talep_id    INTEGER REFERENCES talepler(id), -- mesaj hangi iş sayfasından yazıldı (isteğe bağlı)
  olusturma   TEXT NOT NULL
);
CREATE INDEX mesajlar_sohbet ON mesajlar (sohbet_id, id);

CREATE TABLE sohbet_okuma (
  sohbet_id    INTEGER NOT NULL REFERENCES sohbetler(id),
  kullanici_id INTEGER NOT NULL REFERENCES kullanicilar(id),
  son_okunan   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (sohbet_id, kullanici_id)
);

-- Fotoğraflar: işten önce/sonra (temizlikçi), değerlendirme ve sorun kanıtı (müşteri).
CREATE TABLE fotograflar (
  id           INTEGER PRIMARY KEY,
  talep_id     INTEGER NOT NULL REFERENCES talepler(id),
  yukleyen_id  INTEGER NOT NULL REFERENCES kullanicilar(id),
  tur          TEXT NOT NULL CHECK (tur IN ('once', 'sonra', 'yorum', 'sorun')),
  dosya        TEXT NOT NULL UNIQUE,
  olusturma    TEXT NOT NULL
);
CREATE INDEX fotograflar_talep ON fotograflar (talep_id, tur);

CREATE TABLE bildirimler (
  id           INTEGER PRIMARY KEY,
  kullanici_id INTEGER NOT NULL REFERENCES kullanicilar(id),
  metin        TEXT NOT NULL,
  baglanti     TEXT NOT NULL,
  anahtar      TEXT,                           -- aynı konudaki okunmamış bildirim tekrar eklenmez, güncellenir
  okundu       INTEGER NOT NULL DEFAULT 0,
  olusturma    TEXT NOT NULL
);
CREATE INDEX bildirimler_kisi ON bildirimler (kullanici_id, okundu, id);

-- Düzenli temizlik: aynı temizlikçiyle belirli aralıkla tekrar eden iş. Her ziyaret ayrı bir talep olarak açılır.
CREATE TABLE duzenli_planlar (
  id             INTEGER PRIMARY KEY,
  musteri_id     INTEGER NOT NULL REFERENCES kullanicilar(id),
  temizlikci_id  INTEGER NOT NULL REFERENCES kullanicilar(id),
  kaynak_talep   INTEGER REFERENCES talepler(id),
  hizmet         TEXT NOT NULL,
  ilce_id        INTEGER NOT NULL REFERENCES ilceler(id),
  adres          TEXT NOT NULL,
  oda_sayisi     INTEGER NOT NULL,
  metrekare      INTEGER NOT NULL,
  saat           TEXT NOT NULL,                -- 'SS:DD'
  sure_saat      INTEGER NOT NULL,
  liste          TEXT NOT NULL DEFAULT '',
  notlar         TEXT NOT NULL DEFAULT '',
  siklik         TEXT NOT NULL CHECK (siklik IN ('haftalik', 'iki_hafta', 'aylik')),
  tutar          INTEGER NOT NULL,             -- ziyaret başına, kuruş
  sonraki        TEXT NOT NULL,                -- açılacak sıradaki ziyaretin günü 'YYYY-AA-GG'
  durum          TEXT NOT NULL DEFAULT 'bekliyor'
                 CHECK (durum IN ('bekliyor', 'aktif', 'duraklatildi', 'bitti', 'reddedildi')),
  olusturma      TEXT NOT NULL
);

-- Yönetimin temizlikçiye yaptığı banka aktarımları (hakediş ödemesi).
CREATE TABLE aktarimlar (
  id             INTEGER PRIMARY KEY,
  temizlikci_id  INTEGER NOT NULL REFERENCES kullanicilar(id),
  tutar          INTEGER NOT NULL,
  iban           TEXT NOT NULL,
  hesap_sahibi   TEXT NOT NULL,
  referans       TEXT NOT NULL DEFAULT '',
  yonetici_id    INTEGER NOT NULL REFERENCES kullanicilar(id),
  tarih          TEXT NOT NULL
);

CREATE TABLE temizlikci_musaitlik (
  kullanici_id INTEGER NOT NULL REFERENCES kullanicilar(id) ON DELETE CASCADE,
  gun          INTEGER NOT NULL CHECK (gun BETWEEN 1 AND 7),   -- 1 = Pazartesi
  bas          TEXT NOT NULL,
  bit          TEXT NOT NULL,
  PRIMARY KEY (kullanici_id, gun)
);

ALTER TABLE talepler ADD COLUMN plan_id INTEGER REFERENCES duzenli_planlar(id);
ALTER TABLE talepler ADD COLUMN anlik INTEGER NOT NULL DEFAULT 0;        -- anında rezervasyonla atandı
ALTER TABLE talepler ADD COLUMN hatirlatma INTEGER NOT NULL DEFAULT 0;   -- 24 saat kala hatırlatma gönderildi
ALTER TABLE odemeler ADD COLUMN iade_tutari INTEGER NOT NULL DEFAULT 0;
ALTER TABLE odemeler ADD COLUMN iptal_ucreti INTEGER NOT NULL DEFAULT 0;
ALTER TABLE odemeler ADD COLUMN aktarim_id INTEGER REFERENCES aktarimlar(id);
ALTER TABLE temizlikci_profilleri ADD COLUMN anlik INTEGER NOT NULL DEFAULT 0;
ALTER TABLE temizlikci_profilleri ADD COLUMN iban TEXT;
ALTER TABLE temizlikci_profilleri ADD COLUMN hesap_sahibi TEXT;

-- Eski iade kayıtlarında iade edilen tutar = ödenen tutar
UPDATE odemeler SET iade_tutari = tutar WHERE durum = 'iade';

INSERT OR IGNORE INTO ayarlar (anahtar, deger) VALUES ('gec_iptal_yuzde', '30');
