import type { APIRoute } from 'astro';
import { bildirimYaz } from '../lib/form.ts';
import { oturumKapat } from '../lib/oturum.ts';

// Çıkış yalnız POST ile: başka sitedeki bir bağlantı ya da resim kullanıcıyı çıkış yaptıramasın.
export const POST: APIRoute = ({ cookies, redirect }) => {
  oturumKapat(cookies);
  bildirimYaz(cookies, 'Çıkış yaptın. Görüşmek üzere.', 'bilgi');
  return redirect('/', 303);
};
