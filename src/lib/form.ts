// Formlar Post/Redirect/Get kalıbıyla çalışır: başarılı gönderimden sonra 303 yönlendirme, sayfa yenilenince
// form tekrar gönderilmez. Sonuç mesajı kısa ömürlü bir çerezle bir sonraki sayfaya taşınır.
import type { AstroCookies, AstroGlobal } from 'astro';
import { KullaniciHatasi, hataMesaji } from './hata.ts';

export class Form {
  veri: FormData;
  constructor(veri: FormData) {
    this.veri = veri;
  }
  metin(ad: string, enCok = 2000): string {
    const d = this.veri.get(ad);
    return typeof d === 'string' ? d.slice(0, enCok) : '';
  }
  sayi(ad: string): number {
    const m = this.metin(ad, 20).trim();
    return m === '' ? Number.NaN : Number(m);
  }
  liste(ad: string): string[] {
    return this.veri.getAll(ad).filter((d): d is string => typeof d === 'string').slice(0, 100);
  }
  /** Hata sonrası formu yeniden doldurmak için (şifreler hariç) */
  eski(): Record<string, string> {
    const r: Record<string, string> = {};
    for (const [k, v] of this.veri) if (typeof v === 'string' && !k.includes('sifre')) r[k] = k in r ? `${r[k]},${v}` : v;
    return r;
  }
}

export type BildirimTuru = 'basari' | 'bilgi' | 'hata';
const BILDIRIM = 'piril_bildirim';

export function bildirimYaz(cookies: AstroCookies, metin: string, tur: BildirimTuru = 'basari'): void {
  cookies.set(BILDIRIM, JSON.stringify({ metin, tur }), { path: '/', httpOnly: true, sameSite: 'lax', maxAge: 60 });
}

export function bildirimAl(cookies: AstroCookies): { metin: string; tur: BildirimTuru } | null {
  const c = cookies.get(BILDIRIM)?.value;
  if (!c) return null;
  cookies.delete(BILDIRIM, { path: '/' });
  try {
    const b = JSON.parse(c) as { metin?: unknown; tur?: unknown };
    const tur = b.tur === 'bilgi' || b.tur === 'hata' ? b.tur : 'basari';
    return typeof b.metin === 'string' ? { metin: b.metin.slice(0, 300), tur } : null;
  } catch {
    return null;
  }
}

export type FormSonucu = { hata: string; alan?: string; eski: Record<string, string> } | null;
export type Basari = { git: string; mesaj?: string; tur?: BildirimTuru };

/**
 * Sayfa üst kısmında: POST ise formu işler. Başarıda yönlendirme yanıtı döner; kullanıcı hatasında
 * formu yeniden göstermek için hata + eski değerler döner. GET'te null.
 */
export async function formIsle(Astro: AstroGlobal, is: (f: Form) => Basari | Promise<Basari>): Promise<Response | FormSonucu> {
  if (Astro.request.method !== 'POST') return null;
  let form: Form;
  try {
    form = new Form(await Astro.request.formData());
  } catch {
    return { hata: 'Form okunamadı. Sayfayı yenileyip yeniden dene.', eski: {} };
  }
  try {
    const s = await is(form);
    if (s.mesaj) bildirimYaz(Astro.cookies, s.mesaj, s.tur);
    return Astro.redirect(s.git, 303);
  } catch (hata) {
    if (!(hata instanceof KullaniciHatasi)) console.error(hata);
    Astro.response.status = hata instanceof KullaniciHatasi ? 422 : 500;
    return { hata: hataMesaji(hata), alan: hata instanceof KullaniciHatasi ? hata.alan : undefined, eski: form.eski() };
  }
}

/** Formdan gelen kimlik: pozitif tam sayı değilse kullanıcı hatası */
export function kimlik(x: string | number | undefined): number {
  const n = Number(x);
  if (!Number.isSafeInteger(n) || n <= 0) throw new KullaniciHatasi('Kayıt bulunamadı.');
  return n;
}
