// Hesaplar ve oturumlar. Şifre scrypt ile (tuz + yavaş özet) saklanır; çerezde rastgele anahtar,
// veritabanında yalnız o anahtarın SHA-256 özeti durur: veritabanı sızsa bile oturum çalınamaz.
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { AstroCookies } from 'astro';
import { calistir, islem, tek } from './db.ts';
import { KullaniciHatasi } from './hata.ts';
import { simdiMetin } from './zaman.ts';

export type Rol = 'musteri' | 'temizlikci' | 'yonetici';
export type Kullanici = { id: number; eposta: string; ad: string; telefon: string; rol: Rol; durum: 'aktif' | 'askida' };

const CEREZ = 'piril_oturum';
const OTURUM_GUN = 14;
const ozet = (metin: string) => createHash('sha256').update(metin).digest('hex');

export function sifreOzetle(sifre: string): string {
  const tuz = randomBytes(16);
  return `${tuz.toString('hex')}:${scryptSync(sifre, tuz, 64).toString('hex')}`;
}

export function sifreDogruMu(sifre: string, kayitli: string): boolean {
  const [tuz, beklenen] = kayitli.split(':');
  if (!tuz || !beklenen) return false;
  const hesap = scryptSync(sifre, Buffer.from(tuz, 'hex'), 64);
  return timingSafeEqual(hesap, Buffer.from(beklenen, 'hex'));
}

// ---------- Doğrulama ----------

const EPOSTA = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i;

export function epostaDuzelt(x: string): string {
  const e = x.trim().toLowerCase();
  if (!EPOSTA.test(e)) throw new KullaniciHatasi('Geçerli bir e-posta adresi yaz (ör. ad@ornek.com).', 'eposta');
  return e;
}

/** 0532 123 45 67 / +90 532… / 532… → '05321234567' */
export function telefonDuzelt(x: string): string {
  let r = x.replace(/[\s()-]/g, '');
  if (r.startsWith('+90')) r = `0${r.slice(3)}`;
  else if (/^5\d{9}$/.test(r)) r = `0${r}`;
  if (!/^05\d{9}$/.test(r)) throw new KullaniciHatasi('Cep telefonunu 05XX XXX XX XX biçiminde yaz.', 'telefon');
  return r;
}

/** '05321234567' → '0532 123 45 67' */
export const telefonYaz = (t: string): string => (/^0\d{10}$/.test(t) ? `${t.slice(0, 4)} ${t.slice(4, 7)} ${t.slice(7, 9)} ${t.slice(9)}` : t);

export function adDuzelt(x: string): string {
  const ad = x.trim().replace(/\s+/g, ' ');
  if (ad.length < 2 || ad.length > 60) throw new KullaniciHatasi('Adını ve soyadını yaz (2–60 harf).', 'ad');
  return ad;
}

export function sifreKontrol(sifre: string): string {
  if (sifre.length < 8) throw new KullaniciHatasi('Şifre en az 8 karakter olmalı.', 'sifre');
  if (sifre.length > 200) throw new KullaniciHatasi('Şifre çok uzun.', 'sifre');
  return sifre;
}

// ---------- Kayıt ve giriş ----------

export function kayitOl(girdi: { eposta: string; sifre: string; ad: string; telefon: string; rol: Rol }): number {
  const eposta = epostaDuzelt(girdi.eposta);
  const ad = adDuzelt(girdi.ad);
  const telefon = telefonDuzelt(girdi.telefon);
  sifreKontrol(girdi.sifre);
  return islem(() => {
    if (tek('SELECT 1 FROM kullanicilar WHERE eposta = ?', eposta)) {
      throw new KullaniciHatasi('Bu e-postayla bir hesap zaten var. Giriş yapmayı dene.', 'eposta');
    }
    const id = Number(
      calistir(
        'INSERT INTO kullanicilar (eposta, sifre_ozeti, ad, telefon, rol, olusturma) VALUES (?, ?, ?, ?, ?, ?)',
        eposta, sifreOzetle(girdi.sifre), ad, telefon, girdi.rol, simdiMetin(),
      ).lastInsertRowid,
    );
    if (girdi.rol === 'temizlikci') calistir('INSERT INTO temizlikci_profilleri (kullanici_id) VALUES (?)', id);
    return id;
  });
}

// Kaba kuvvet engeli: aynı e-postaya 15 dakikada 8 yanlış şifreden sonra bekletir (bellekte tutulur).
const denemeler = new Map<string, { sayi: number; ilk: number }>();
const DENEME = { sinir: 8, pencereMs: 15 * 60_000 };

export function girisYap(epostaHam: string, sifre: string): Kullanici {
  const eposta = epostaHam.trim().toLowerCase();
  const kayit = denemeler.get(eposta);
  if (kayit && Date.now() - kayit.ilk < DENEME.pencereMs && kayit.sayi >= DENEME.sinir) {
    throw new KullaniciHatasi('Çok fazla yanlış deneme. 15 dakika sonra yeniden dene.');
  }
  const satir = tek<Kullanici & { sifre_ozeti: string }>('SELECT * FROM kullanicilar WHERE eposta = ?', eposta);
  // Hesap yoksa da aynı uzunlukta işlem yap: cevap süresinden hangi e-postaların kayıtlı olduğu anlaşılmasın.
  const dogru = satir ? sifreDogruMu(sifre, satir.sifre_ozeti) : (sifreDogruMu(sifre, `${'0'.repeat(32)}:${'0'.repeat(128)}`), false);
  if (!satir || !dogru) {
    const k = kayit && Date.now() - kayit.ilk < DENEME.pencereMs ? kayit : { sayi: 0, ilk: Date.now() };
    denemeler.set(eposta, { sayi: k.sayi + 1, ilk: k.ilk });
    throw new KullaniciHatasi('E-posta ya da şifre yanlış.');
  }
  if (satir.durum === 'askida') throw new KullaniciHatasi('Hesabın askıya alınmış. Destek için bize yaz.');
  denemeler.delete(eposta);
  return { id: satir.id, eposta: satir.eposta, ad: satir.ad, telefon: satir.telefon, rol: satir.rol, durum: satir.durum };
}

export function oturumAc(cookies: AstroCookies, kullaniciId: number, httpsMi: boolean): void {
  const anahtar = randomBytes(32).toString('base64url');
  const bitis = new Date(Date.now() + OTURUM_GUN * 86_400_000);
  calistir('DELETE FROM oturumlar WHERE bitis < ?', simdiMetin());
  calistir('INSERT INTO oturumlar (anahtar_ozeti, kullanici_id, bitis) VALUES (?, ?, ?)', ozet(anahtar), kullaniciId, simdiMetin(bitis));
  cookies.set(CEREZ, anahtar, { httpOnly: true, sameSite: 'lax', secure: httpsMi, path: '/', maxAge: OTURUM_GUN * 86_400 });
}

/** Çerezdeki oturumun kullanıcısı; askıya alınan hesabın oturumu anında geçersiz olur. */
export function oturumKullanicisi(cookies: AstroCookies): Kullanici | null {
  const anahtar = cookies.get(CEREZ)?.value;
  if (!anahtar) return null;
  return (
    tek<Kullanici>(
      `SELECT k.id, k.eposta, k.ad, k.telefon, k.rol, k.durum FROM oturumlar o JOIN kullanicilar k ON k.id = o.kullanici_id
       WHERE o.anahtar_ozeti = ? AND o.bitis > ? AND k.durum = 'aktif'`,
      ozet(anahtar), simdiMetin(),
    ) ?? null
  );
}

export function oturumKapat(cookies: AstroCookies): void {
  const anahtar = cookies.get(CEREZ)?.value;
  if (anahtar) calistir('DELETE FROM oturumlar WHERE anahtar_ozeti = ?', ozet(anahtar));
  cookies.delete(CEREZ, { path: '/' });
}

export function sifreDegistir(kullaniciId: number, eski: string, yeni: string): void {
  const satir = tek<{ sifre_ozeti: string }>('SELECT sifre_ozeti FROM kullanicilar WHERE id = ?', kullaniciId);
  if (!satir || !sifreDogruMu(eski, satir.sifre_ozeti)) throw new KullaniciHatasi('Şu anki şifren yanlış.', 'eski');
  sifreKontrol(yeni);
  calistir('UPDATE kullanicilar SET sifre_ozeti = ? WHERE id = ?', sifreOzetle(yeni), kullaniciId);
}

/** Rolün ana sayfası */
export const ANA_SAYFA: Record<Rol, string> = { musteri: '/musteri', temizlikci: '/temizlikci', yonetici: '/yonetim' };

export function hesapGuncelle(kullaniciId: number, adHam: string, telefonHam: string): void {
  calistir('UPDATE kullanicilar SET ad = ?, telefon = ? WHERE id = ?', adDuzelt(adHam), telefonDuzelt(telefonHam), kullaniciId);
}
