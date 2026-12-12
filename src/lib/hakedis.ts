// Temizlikçiye ödeme: hak edilen net tutarlar platformda birikir, yönetim bankadan aktarımı yapıp burada
// kaydeder. Kayıt, o ana kadar aktarılmamış tüm hak edişleri bu aktarıma bağlar (iki kez ödenmez).
// Gerçek para hareketi yok; yayında ödeme kuruluşunun alt üye işyeri ödemesi bu kaydı besler.
import { randomBytes } from 'node:crypto';
import { calistir, hepsi, islem, tek } from './db.ts';
import { bildir } from './bildirim.ts';
import { KullaniciHatasi } from './hata.ts';
import { HAKEDIS_KOSULU } from './pazar.ts';
import { tlYaz } from './para.ts';
import { simdiMetin } from './zaman.ts';

/** TR IBAN: 26 karakter, mod-97 sağlaması. Boşluklu yazılabilir; boşluksuz büyük harfe çevrilir. */
export function ibanDuzelt(ham: string): string {
  const iban = ham.replace(/\s+/g, '').toUpperCase();
  if (!/^TR\d{24}$/.test(iban)) throw new KullaniciHatasi('IBAN TR ile başlamalı ve 26 karakter olmalı.', 'iban');
  const duzen = iban.slice(4) + iban.slice(0, 4);
  const sayi = duzen.replace(/[A-Z]/g, (h) => String(h.charCodeAt(0) - 55));
  let kalan = 0;
  for (const r of sayi) kalan = (kalan * 10 + Number(r)) % 97;
  if (kalan !== 1) throw new KullaniciHatasi('Bu IBAN geçerli görünmüyor; rakamları kontrol et.', 'iban');
  return iban;
}

export const ibanYaz = (iban: string) => iban.replace(/(.{4})/g, '$1 ').trim();
/** Ekranda yalnız son 4 hane: TR•• … 0123 */
export const ibanGizle = (iban: string) => `TR•• … ${iban.slice(-4)}`;

export function odemeBilgisiKaydet(temizlikciId: number, ibanHam: string, sahipHam: string): void {
  const iban = ibanDuzelt(ibanHam);
  const sahip = sahipHam.trim().replace(/\s+/g, ' ');
  if (sahip.length < 5 || sahip.length > 80) throw new KullaniciHatasi('Hesap sahibinin adını ve soyadını bankadaki gibi yaz.', 'hesap_sahibi');
  calistir('UPDATE temizlikci_profilleri SET iban = ?, hesap_sahibi = ? WHERE kullanici_id = ?', iban, sahip, temizlikciId);
}

export type AktarimBekleyen = { id: number; ad: string; iban: string | null; hesap_sahibi: string | null; tutar: number; adet: number; en_eski: string };

/** Aktarım bekleyen temizlikçiler: hak edip henüz bankaya gönderilmemiş tutarlar. */
export const aktarimBekleyenler = () =>
  hepsi<AktarimBekleyen>(
    `SELECT k.id, k.ad, p.iban, p.hesap_sahibi, SUM(o.temizlikci_net) AS tutar, COUNT(*) AS adet, MIN(o.sonuc_tarihi) AS en_eski
     FROM odemeler o JOIN talepler t ON t.id = o.talep_id JOIN teklifler x ON x.id = t.secilen_teklif
     JOIN kullanicilar k ON k.id = x.temizlikci_id JOIN temizlikci_profilleri p ON p.kullanici_id = k.id
     WHERE ${HAKEDIS_KOSULU} AND o.aktarim_id IS NULL AND o.temizlikci_net > 0
     GROUP BY k.id ORDER BY en_eski`,
  );

export type Aktarim = { id: number; temizlikci_id: number; ad: string; tutar: number; iban: string; hesap_sahibi: string; referans: string; tarih: string; adet: number };
const AKTARIM_SQL = `SELECT a.*, k.ad, (SELECT COUNT(*) FROM odemeler o WHERE o.aktarim_id = a.id) AS adet
  FROM aktarimlar a JOIN kullanicilar k ON k.id = a.temizlikci_id`;
export const sonAktarimlar = (sinir = 50) => hepsi<Aktarim>(`${AKTARIM_SQL} ORDER BY a.id DESC LIMIT ?`, sinir);
export const temizlikciAktarimlari = (id: number) => hepsi<Aktarim>(`${AKTARIM_SQL} WHERE a.temizlikci_id = ? ORDER BY a.id DESC`, id);

/** Yönetici bankadan gönderdiği aktarımı kaydeder. beklenen: ekranda gördüğü tutar (arada değiştiyse uyarır). */
export function aktarimKaydet(yoneticiId: number, temizlikciId: number, beklenen: number, referansHam: string, simdi = new Date()): number {
  const referans = referansHam.trim().slice(0, 60) || `AKT-${randomBytes(3).toString('hex').toUpperCase()}`;
  return islem(() => {
    const p = tek<{ iban: string | null; hesap_sahibi: string | null }>('SELECT iban, hesap_sahibi FROM temizlikci_profilleri WHERE kullanici_id = ?', temizlikciId);
    if (!p) throw new KullaniciHatasi('Temizlikçi bulunamadı.');
    if (!p.iban || !p.hesap_sahibi) throw new KullaniciHatasi('Temizlikçi IBAN bilgisini girmemiş; önce onun girmesi gerekiyor.');
    const odemeler = hepsi<{ id: number; temizlikci_net: number }>(
      `SELECT o.id, o.temizlikci_net FROM odemeler o JOIN talepler t ON t.id = o.talep_id JOIN teklifler x ON x.id = t.secilen_teklif
       WHERE x.temizlikci_id = ? AND ${HAKEDIS_KOSULU} AND o.aktarim_id IS NULL AND o.temizlikci_net > 0`,
      temizlikciId,
    );
    const tutar = odemeler.reduce((t, o) => t + o.temizlikci_net, 0);
    if (tutar === 0) throw new KullaniciHatasi('Bu temizlikçinin aktarılacak bir hak edişi yok.');
    if (tutar !== beklenen) throw new KullaniciHatasi(`Tutar değişti (yeni tutar ${tlYaz(tutar)}). Sayfayı yenileyip yeniden kontrol et.`);
    const id = Number(
      calistir(
        'INSERT INTO aktarimlar (temizlikci_id, tutar, iban, hesap_sahibi, referans, yonetici_id, tarih) VALUES (?, ?, ?, ?, ?, ?, ?)',
        temizlikciId, tutar, p.iban, p.hesap_sahibi, referans, yoneticiId, simdiMetin(simdi),
      ).lastInsertRowid,
    );
    for (const o of odemeler) calistir('UPDATE odemeler SET aktarim_id = ? WHERE id = ?', id, o.id);
    bildir(temizlikciId, `${tlYaz(tutar)} hesabına aktarıldı (${odemeler.length} iş, ref. ${referans}).`, '/temizlikci/kazanc', null, simdi);
    return id;
  });
}
