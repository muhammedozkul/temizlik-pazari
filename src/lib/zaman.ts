// Türkiye 2016'dan beri yıl boyu UTC+3 kullanır; yaz saati yok. Zamanlar 'YYYY-AA-GG SS:DD' metni olarak tutulur.
const UTC3 = 3 * 3_600_000;

/** Verilen anı İstanbul saatiyle 'YYYY-AA-GG SS:DD' metnine çevirir. */
export function simdiMetin(an: Date = new Date()): string {
  return new Date(an.getTime() + UTC3).toISOString().slice(0, 16).replace('T', ' ');
}

/** 'YYYY-AA-GG SS:DD' (İstanbul) → Date. Biçim bozuksa null. */
export function metindenAn(metin: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(metin)) return null;
  const an = new Date(`${metin.replace(' ', 'T')}:00+03:00`);
  // 2026-02-30 gibi takvimde olmayan günleri ele: geri çevirince aynı metin çıkmalı.
  return Number.isNaN(an.getTime()) || simdiMetin(an) !== metin ? null : an;
}

export function saatEkle(metin: string, saat: number): string {
  const an = metindenAn(metin);
  return an ? simdiMetin(new Date(an.getTime() + saat * 3_600_000)) : metin;
}

const GUN = new Intl.DateTimeFormat('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Istanbul' });
const KISA = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', timeZone: 'Europe/Istanbul' });

/** '2026-12-14 10:00' → '14 Aralık Pazartesi, 10:00' */
export function tarihYaz(metin: string, kisa = false): string {
  const an = metindenAn(metin);
  if (!an) return metin;
  return `${(kisa ? KISA : GUN).format(an)}, ${metin.slice(11)}`;
}

/** '3 gün önce' gibi göreli zaman */
export function gecenZaman(metin: string, simdi = new Date()): string {
  const an = metindenAn(metin);
  if (!an) return metin;
  const dk = Math.round((simdi.getTime() - an.getTime()) / 60_000);
  if (dk < 1) return 'az önce';
  if (dk < 60) return `${dk} dk önce`;
  if (dk < 60 * 24) return `${Math.floor(dk / 60)} saat önce`;
  return `${Math.floor(dk / 1440)} gün önce`;
}
