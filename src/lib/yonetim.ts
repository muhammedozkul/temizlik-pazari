// Aracı platformun (yönetici) işleri: temizlikçi onayı, hesap askıya alma, sorun çözümü, kasa ve komisyon.
import { calistir, hepsi, islem, tek } from './db.ts';
import { bildir } from './bildirim.ts';
import { HAKEDIS_KOSULU } from './pazar.ts';
import { KullaniciHatasi } from './hata.ts';
import type { Hizmet, TalepDurumu } from './ortak.ts';
import { simdiMetin } from './zaman.ts';

export function kasaOzeti() {
  return tek<{ emanette: number; komisyon: number; hakedis: number; aktarilacak: number; aktarilan: number; iade: number; gec_iptal: number; islem: number }>(
    `SELECT
       COALESCE(SUM(CASE WHEN o.durum = 'emanette' THEN o.tutar END), 0) AS emanette,
       COALESCE(SUM(CASE WHEN ${HAKEDIS_KOSULU} THEN o.komisyon END), 0) AS komisyon,
       COALESCE(SUM(CASE WHEN ${HAKEDIS_KOSULU} THEN o.temizlikci_net END), 0) AS hakedis,
       COALESCE(SUM(CASE WHEN ${HAKEDIS_KOSULU} AND o.aktarim_id IS NULL THEN o.temizlikci_net END), 0) AS aktarilacak,
       COALESCE(SUM(CASE WHEN ${HAKEDIS_KOSULU} AND o.aktarim_id IS NOT NULL THEN o.temizlikci_net END), 0) AS aktarilan,
       COALESCE(SUM(CASE WHEN o.durum = 'iade' THEN o.iade_tutari END), 0) AS iade,
       COALESCE(SUM(o.iptal_ucreti), 0) AS gec_iptal,
       COUNT(*) AS islem
     FROM odemeler o`,
  )!;
}

export function sayilar() {
  return tek<{ bekleyen_onay: number; sorunlu: number; acik: number; temizlikci: number; musteri: number }>(
    `SELECT
       (SELECT COUNT(*) FROM temizlikci_profilleri p JOIN kullanicilar k ON k.id = p.kullanici_id
          WHERE p.onay = 'bekliyor' AND k.durum = 'aktif' AND p.hakkinda <> '') AS bekleyen_onay,
       (SELECT COUNT(*) FROM talepler WHERE durum = 'sorunlu') AS sorunlu,
       (SELECT COUNT(*) FROM talepler WHERE durum IN ('acik', 'atandi', 'tamamlandi')) AS acik,
       (SELECT COUNT(*) FROM kullanicilar WHERE rol = 'temizlikci') AS temizlikci,
       (SELECT COUNT(*) FROM kullanicilar WHERE rol = 'musteri') AS musteri`,
  )!;
}

export type TemizlikciSatiri = {
  id: number; ad: string; eposta: string; telefon: string; durum: 'aktif' | 'askida'; olusturma: string;
  onay: 'bekliyor' | 'onayli' | 'reddedildi'; hakkinda: string; deneyim_yil: number; saat_ucreti: number; hizmetler: string;
  red_nedeni: string | null; ilceler: string | null; ortalama: number | null; is_sayisi: number;
};

export const temizlikciler = (filtre: 'bekliyor' | 'onayli' | 'reddedildi' | 'hepsi') =>
  hepsi<TemizlikciSatiri>(
    `SELECT k.id, k.ad, k.eposta, k.telefon, k.durum, k.olusturma, p.onay, p.hakkinda, p.deneyim_yil, p.saat_ucreti, p.hizmetler, p.red_nedeni,
       (SELECT GROUP_CONCAT(i.ad, ', ') FROM temizlikci_ilceleri ti JOIN ilceler i ON i.id = ti.ilce_id WHERE ti.kullanici_id = k.id) AS ilceler,
       (SELECT ROUND(AVG(puan), 1) FROM puanlar WHERE alan_id = k.id) AS ortalama,
       (SELECT COUNT(*) FROM teklifler y JOIN talepler z ON z.secilen_teklif = y.id WHERE y.temizlikci_id = k.id AND z.durum = 'onaylandi') AS is_sayisi
     FROM kullanicilar k JOIN temizlikci_profilleri p ON p.kullanici_id = k.id
     WHERE (? = 'hepsi' OR p.onay = ?)
     ORDER BY p.onay = 'bekliyor' DESC, k.olusturma DESC`,
    filtre, filtre,
  );

export function temizlikciOnayla(id: number, simdi = new Date()): void {
  const p = tek<{ hakkinda: string }>('SELECT hakkinda FROM temizlikci_profilleri WHERE kullanici_id = ?', id);
  if (!p) throw new KullaniciHatasi('Temizlikçi bulunamadı.');
  if (!p.hakkinda) throw new KullaniciHatasi('Profili henüz doldurulmamış; onaylanamaz.');
  calistir("UPDATE temizlikci_profilleri SET onay = 'onayli', red_nedeni = NULL, onay_tarihi = ? WHERE kullanici_id = ?", simdiMetin(simdi), id);
  bildir(id, 'Profilin onaylandı. Bölgendeki taleplere teklif verebilirsin.', '/temizlikci', null, simdi);
}

export function temizlikciReddet(id: number, nedenHam: string): void {
  const neden = nedenHam.trim();
  if (neden.length < 5) throw new KullaniciHatasi('Temizlikçinin neyi düzelteceğini anlaması için bir neden yaz.', 'neden');
  const r = calistir("UPDATE temizlikci_profilleri SET onay = 'reddedildi', red_nedeni = ? WHERE kullanici_id = ?", neden.slice(0, 300), id);
  if (r.changes === 0) throw new KullaniciHatasi('Temizlikçi bulunamadı.');
  bildir(id, `Profilin onaylanmadı: ${neden.slice(0, 120)}. Düzeltip yeniden kaydedebilirsin.`, '/temizlikci/profil');
}

/** Askıya alınan hesabın oturumları silinir: kişi anında dışarı düşer. Yönetici kendini askıya alamaz. */
export function hesapDurumu(yoneticiId: number, id: number, durum: 'aktif' | 'askida'): void {
  if (yoneticiId === id) throw new KullaniciHatasi('Kendi hesabını askıya alamazsın.');
  islem(() => {
    const r = calistir("UPDATE kullanicilar SET durum = ? WHERE id = ? AND rol <> 'yonetici'", durum, id);
    if (r.changes === 0) throw new KullaniciHatasi('Hesap bulunamadı.');
    if (durum === 'askida') {
      calistir('DELETE FROM oturumlar WHERE kullanici_id = ?', id);
      // Askıdaki temizlikçinin bekleyen teklifleri müşterilere görünmesin; düzenli planları durur.
      calistir("UPDATE teklifler SET durum = 'geri_cekildi' WHERE temizlikci_id = ? AND durum = 'bekliyor'", id);
      calistir("UPDATE duzenli_planlar SET durum = 'duraklatildi' WHERE (temizlikci_id = ? OR musteri_id = ?) AND durum = 'aktif'", id, id);
    }
  });
}

export type YonetimTalebi = {
  id: number; hizmet: Hizmet; durum: TalepDurumu; baslangic: string; olusturma: string; sorun_notu: string | null;
  il: string; ilce: string; musteri_id: number; musteri_ad: string; musteri_tel: string; temizlikci_id: number | null; temizlikci_ad: string | null; temizlikci_tel: string | null;
  tutar: number | null; odeme_durum: string | null; referans: string | null; komisyon: number | null; iptal_ucreti: number | null; plan_id: number | null; anlik: number;
};

export const yonetimTalepleri = (durum: TalepDurumu | 'hepsi', sinir = 200) =>
  hepsi<YonetimTalebi>(
    `SELECT t.id, t.hizmet, t.durum, t.baslangic, t.olusturma, t.sorun_notu, i.il, i.ad AS ilce,
       t.musteri_id, m.ad AS musteri_ad, m.telefon AS musteri_tel, s.temizlikci_id, tk.ad AS temizlikci_ad, tk.telefon AS temizlikci_tel,
       o.tutar, o.durum AS odeme_durum, o.referans, o.komisyon, o.iptal_ucreti, t.plan_id, t.anlik
     FROM talepler t JOIN ilceler i ON i.id = t.ilce_id JOIN kullanicilar m ON m.id = t.musteri_id
     LEFT JOIN teklifler s ON s.id = t.secilen_teklif LEFT JOIN kullanicilar tk ON tk.id = s.temizlikci_id
     LEFT JOIN odemeler o ON o.talep_id = t.id
     WHERE (? = 'hepsi' OR t.durum = ?)
     ORDER BY t.durum = 'sorunlu' DESC, t.guncelleme DESC LIMIT ?`,
    durum, durum, sinir,
  );

/** Sorunlu işte karar: ödeme ya temizlikçiye aktarılır ya da müşteriye iade edilir. */
export function sorunCoz(talepId: number, karar: 'temizlikciye' | 'iade', simdi = new Date()): void {
  islem(() => {
    const t = tek<{ durum: string; musteri_id: number; temizlikci_id: number }>(
      'SELECT t.durum, t.musteri_id, x.temizlikci_id FROM talepler t JOIN teklifler x ON x.id = t.secilen_teklif WHERE t.id = ?', talepId);
    if (!t || t.durum !== 'sorunlu') throw new KullaniciHatasi('Bu talepte çözülecek bir sorun yok.');
    const s = simdiMetin(simdi);
    if (karar === 'temizlikciye') {
      calistir("UPDATE talepler SET durum = 'onaylandi', guncelleme = ? WHERE id = ?", s, talepId);
      calistir("UPDATE odemeler SET durum = 'serbest', sonuc_tarihi = ? WHERE talep_id = ? AND durum = 'emanette'", s, talepId);
      bildir(t.musteri_id, 'Bildirdiğin sorun incelendi: ödeme temizlikçiye aktarıldı. Ayrıntı için destek ekibine yazabilirsin.', `/musteri/talep/${talepId}`, null, simdi);
      bildir(t.temizlikci_id, 'Sorun incelendi; ödemen serbest bırakıldı.', `/temizlikci/talep/${talepId}`, null, simdi);
    } else {
      calistir("UPDATE talepler SET durum = 'iptal', guncelleme = ? WHERE id = ?", s, talepId);
      calistir("UPDATE odemeler SET durum = 'iade', iade_tutari = tutar, sonuc_tarihi = ? WHERE talep_id = ? AND durum = 'emanette'", s, talepId);
      bildir(t.musteri_id, 'Bildirdiğin sorun incelendi: ödemen iade edildi.', `/musteri/talep/${talepId}`, null, simdi);
      bildir(t.temizlikci_id, 'Sorun incelendi; bu işin ödemesi müşteriye iade edildi.', `/temizlikci/talep/${talepId}`, null, simdi);
    }
  });
}

export function komisyonAyarla(yuzdeMetni: string): number {
  const yuzde = Number(yuzdeMetni.replace(',', '.'));
  if (!Number.isFinite(yuzde) || yuzde < 0 || yuzde > 40) throw new KullaniciHatasi('Komisyon %0 ile %40 arasında olmalı.', 'komisyon');
  const binde = Math.round(yuzde * 10);
  calistir("INSERT INTO ayarlar (anahtar, deger) VALUES ('komisyon_binde', ?) ON CONFLICT (anahtar) DO UPDATE SET deger = excluded.deger", String(binde));
  return binde;
}

export function gecIptalAyarla(yuzdeMetni: string): number {
  const yuzde = Number(yuzdeMetni.replace(',', '.'));
  if (!Number.isInteger(yuzde) || yuzde < 0 || yuzde > 100) throw new KullaniciHatasi('Geç iptal ücreti %0 ile %100 arasında bir tam sayı olmalı.', 'gec_iptal');
  calistir("INSERT INTO ayarlar (anahtar, deger) VALUES ('gec_iptal_yuzde', ?) ON CONFLICT (anahtar) DO UPDATE SET deger = excluded.deger", String(yuzde));
  return yuzde;
}

export const musteriler = () =>
  hepsi<{ id: number; ad: string; eposta: string; telefon: string; durum: 'aktif' | 'askida'; olusturma: string; talep_sayisi: number }>(
    `SELECT k.id, k.ad, k.eposta, k.telefon, k.durum, k.olusturma, (SELECT COUNT(*) FROM talepler WHERE musteri_id = k.id) AS talep_sayisi
     FROM kullanicilar k WHERE k.rol = 'musteri' ORDER BY k.olusturma DESC`,
  );
