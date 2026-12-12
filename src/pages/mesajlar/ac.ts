// Talep sayfasındaki "Mesaj yaz" bağlantısı: iki taraf arasındaki sohbeti bulur ya da açar, oraya götürür.
import type { APIRoute } from 'astro';
import { KullaniciHatasi } from '../../lib/hata.ts';
import { bildirimYaz } from '../../lib/form.ts';
import { sohbetAc } from '../../lib/sohbet.ts';

export const GET: APIRoute = ({ url, locals, redirect, cookies }) => {
  const k = locals.kullanici!;
  const kisi = Number(url.searchParams.get('kisi'));
  const talep = Number(url.searchParams.get('talep'));
  if (k.rol === 'yonetici' || !Number.isSafeInteger(kisi) || kisi <= 0) return redirect('/mesajlar');
  try {
    const id = k.rol === 'musteri' ? sohbetAc(k.id, kisi) : sohbetAc(kisi, k.id);
    return redirect(`/mesajlar/${id}${Number.isSafeInteger(talep) && talep > 0 ? `?talep=${talep}` : ''}`);
  } catch (hata) {
    if (!(hata instanceof KullaniciHatasi)) throw hata;
    bildirimYaz(cookies, hata.message, 'hata');
    return redirect('/mesajlar');
  }
};
