// Site içi bildirimler (zil). E-posta/SMS sağlayıcısı bağlandığında aynı noktadan oraya da gönderilir.
// "anahtar" verilirse aynı konudaki okunmamış bildirim çoğalmaz, yerinde güncellenir (ör. yeni mesajlar).
import { calistir, hepsi, tek } from './db.ts';
import { simdiMetin } from './zaman.ts';

export type Bildirim = { id: number; metin: string; baglanti: string; okundu: number; olusturma: string };

export function bildir(kullaniciId: number, metin: string, baglanti: string, anahtar: string | null = null, simdi = new Date()): void {
  const s = simdiMetin(simdi);
  if (anahtar) {
    const r = calistir(
      'UPDATE bildirimler SET metin = ?, baglanti = ?, olusturma = ? WHERE kullanici_id = ? AND anahtar = ? AND okundu = 0',
      metin, baglanti, s, kullaniciId, anahtar,
    );
    if (r.changes > 0) return;
  }
  calistir('INSERT INTO bildirimler (kullanici_id, metin, baglanti, anahtar, olusturma) VALUES (?, ?, ?, ?, ?)', kullaniciId, metin, baglanti, anahtar, s);
}

/** Bütün etkin yöneticilere */
export function yoneticilereBildir(metin: string, baglanti: string, anahtar: string | null = null, simdi = new Date()): void {
  for (const { id } of hepsi<{ id: number }>("SELECT id FROM kullanicilar WHERE rol = 'yonetici' AND durum = 'aktif'")) {
    bildir(id, metin, baglanti, anahtar, simdi);
  }
}

export const bildirimListesi = (kullaniciId: number, sinir = 60) =>
  hepsi<Bildirim>('SELECT id, metin, baglanti, okundu, olusturma FROM bildirimler WHERE kullanici_id = ? ORDER BY id DESC LIMIT ?', kullaniciId, sinir);

export const okunmamisBildirim = (kullaniciId: number) =>
  tek<{ n: number }>('SELECT COUNT(*) AS n FROM bildirimler WHERE kullanici_id = ? AND okundu = 0', kullaniciId)!.n;

/** Tek bildirimi okundu yapar ve gidilecek yolu döner (başkasının bildirimi: null). */
export function bildirimAc(kullaniciId: number, id: number): string | null {
  const b = tek<{ baglanti: string }>('SELECT baglanti FROM bildirimler WHERE id = ? AND kullanici_id = ?', id, kullaniciId);
  if (!b) return null;
  calistir('UPDATE bildirimler SET okundu = 1 WHERE id = ?', id);
  return b.baglanti;
}

export const hepsiniOku = (kullaniciId: number) => calistir('UPDATE bildirimler SET okundu = 1 WHERE kullanici_id = ? AND okundu = 0', kullaniciId);
