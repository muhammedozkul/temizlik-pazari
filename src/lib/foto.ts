// İş fotoğrafları: temizlikçi işten önce/sonra, müşteri değerlendirmede ve sorun bildirirken ekler.
// Her dosya sunucuda sharp ile yeniden kodlanır: yön düzeltilir, en çok 1600 px, JPEG; EXIF (konum dahil)
// silinir. Dosyalar veri/fotograflar altında rastgele adla durur ve yalnız /foto/... ucundan, yetki
// denetimiyle verilir. Değerlendirme fotoğrafları temizlikçinin vitrininde herkese açıktır.
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import sharp from 'sharp';
import { calistir, hepsi, tek } from './db.ts';
import { KullaniciHatasi } from './hata.ts';
import type { Rol } from './oturum.ts';
import { simdiMetin } from './zaman.ts';

export type FotoTuru = 'once' | 'sonra' | 'yorum' | 'sorun';
export const FOTO_TURLERI: Record<FotoTuru, { ad: string; enCok: number }> = {
  once: { ad: 'Önce', enCok: 6 },
  sonra: { ad: 'Sonra', enCok: 6 },
  yorum: { ad: 'Değerlendirme', enCok: 4 },
  sorun: { ad: 'Sorun', enCok: 4 },
};
export const fotoTuruMu = (x: string): x is FotoTuru => Object.hasOwn(FOTO_TURLERI, x);

const EN_BUYUK_DOSYA = 10 * 1024 * 1024;
const klasor = () => (process.env.DB_YOLU === ':memory:' ? resolve('veri', 'test-fotograflar') : join(dirname(resolve(process.env.DB_YOLU ?? 'veri/piril.db')), 'fotograflar'));

export type Foto = { id: number; talep_id: number; yukleyen_id: number; tur: FotoTuru; dosya: string; olusturma: string };

/** Formdan gelen dosyalar (boş seçimler atılır). */
export function dosyalar(veri: FormData, ad: string): File[] {
  return veri.getAll(ad).filter((d): d is File => typeof d !== 'string' && d.size > 0);
}

/** Dosyaları doğrular ve küçültür; veritabanına yazmaz (iş kuralı geçince kaydet() çağrılır). */
export async function hazirla(liste: File[], tur: FotoTuru, mevcut = 0): Promise<Buffer[]> {
  const { enCok, ad } = FOTO_TURLERI[tur];
  if (mevcut + liste.length > enCok) throw new KullaniciHatasi(`${ad} fotoğrafı en çok ${enCok} tane olabilir.`, 'foto');
  const cikti: Buffer[] = [];
  for (const d of liste) {
    if (d.size > EN_BUYUK_DOSYA) throw new KullaniciHatasi(`“${d.name.slice(0, 40)}” çok büyük; en çok 10 MB.`, 'foto');
    try {
      const girdi = Buffer.from(await d.arrayBuffer());
      const bilgi = await sharp(girdi).metadata();
      if (!['jpeg', 'png', 'webp', 'heif'].includes(bilgi.format ?? '')) throw new Error('biçim');
      cikti.push(await sharp(girdi).rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 82, mozjpeg: true }).toBuffer());
    } catch {
      throw new KullaniciHatasi(`“${d.name.slice(0, 40)}” açılamadı. JPEG, PNG, WebP ya da HEIC fotoğraf seç.`, 'foto');
    }
  }
  return cikti;
}

/** Hazırlanmış fotoğrafları diske ve veritabanına yazar (çağıran işlem içinde olabilir). */
export function kaydet(talepId: number, yukleyenId: number, tur: FotoTuru, liste: Buffer[], simdi = new Date()): void {
  if (liste.length === 0) return;
  const k = klasor();
  mkdirSync(k, { recursive: true });
  for (const b of liste) {
    const dosya = `${randomBytes(12).toString('hex')}.jpg`;
    writeFileSync(join(k, dosya), b);
    calistir('INSERT INTO fotograflar (talep_id, yukleyen_id, tur, dosya, olusturma) VALUES (?, ?, ?, ?, ?)', talepId, yukleyenId, tur, dosya, simdiMetin(simdi));
  }
}

export const fotoSayisi = (talepId: number, tur: FotoTuru) =>
  tek<{ n: number }>('SELECT COUNT(*) AS n FROM fotograflar WHERE talep_id = ? AND tur = ?', talepId, tur)!.n;

export const talepFotolari = (talepId: number) =>
  hepsi<Foto>('SELECT * FROM fotograflar WHERE talep_id = ? ORDER BY tur, id', talepId);

export function fotoSil(yukleyenId: number, fotoId: number): void {
  const f = tek<{ dosya: string; durum: string; tur: FotoTuru }>(
    'SELECT f.dosya, f.tur, t.durum FROM fotograflar f JOIN talepler t ON t.id = f.talep_id WHERE f.id = ? AND f.yukleyen_id = ?',
    fotoId, yukleyenId,
  );
  if (!f) throw new KullaniciHatasi('Fotoğraf bulunamadı.');
  if (!['atandi', 'tamamlandi'].includes(f.durum) || (f.tur !== 'once' && f.tur !== 'sonra')) throw new KullaniciHatasi('Bu fotoğraf artık silinemez.');
  calistir('DELETE FROM fotograflar WHERE id = ?', fotoId);
  rmSync(join(klasor(), f.dosya), { force: true });
}

/** /foto/<dosya> için: dosyayı görmeye yetkisi varsa içeriği döner. */
export function fotoOku(dosya: string, kullanici: { id: number; rol: Rol } | null): Buffer | null {
  if (!/^[a-f0-9]{24}\.jpg$/.test(dosya)) return null;
  const f = tek<{ tur: FotoTuru; musteri_id: number; temizlikci_id: number | null }>(
    `SELECT f.tur, t.musteri_id, x.temizlikci_id FROM fotograflar f JOIN talepler t ON t.id = f.talep_id
     LEFT JOIN teklifler x ON x.id = t.secilen_teklif WHERE f.dosya = ?`,
    dosya,
  );
  if (!f) return null;
  const herkes = f.tur === 'yorum';
  const yetkili = kullanici && (kullanici.rol === 'yonetici' || kullanici.id === f.musteri_id || kullanici.id === f.temizlikci_id);
  if (!herkes && !yetkili) return null;
  try {
    return readFileSync(join(klasor(), dosya));
  } catch {
    return null;
  }
}

/** Temizlikçinin vitrininde: değerlendirmelere eklenmiş fotoğraflar (talep → dosyalar). */
export function yorumFotolari(temizlikciId: number): Map<number, string[]> {
  const satirlar = hepsi<{ talep_id: number; dosya: string }>(
    `SELECT f.talep_id, f.dosya FROM fotograflar f JOIN talepler t ON t.id = f.talep_id JOIN teklifler x ON x.id = t.secilen_teklif
     WHERE f.tur = 'yorum' AND x.temizlikci_id = ? ORDER BY f.id`,
    temizlikciId,
  );
  const m = new Map<number, string[]>();
  for (const s of satirlar) m.set(s.talep_id, [...(m.get(s.talep_id) ?? []), s.dosya]);
  return m;
}
