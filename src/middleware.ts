// Her istekten önce: oturumdaki kullanıcıyı yükler ve bölümleri role göre kilitler.
// Sayfadaki her işlem ayrıca kendi sahiplik denetimini yapar; buradaki kilit yalnız ilk kapıdır.
import { defineMiddleware } from 'astro:middleware';
import { ANA_SAYFA, oturumKullanicisi, type Rol } from './lib/oturum.ts';
import { hatirlatmalar, sureliOnaylar } from './lib/pazar.ts';
import { planlariIsle } from './lib/plan.ts';

const BOLUMLER: [RegExp, Rol][] = [
  [/^\/musteri(\/|$)/, 'musteri'],
  [/^\/temizlikci(\/|$)/, 'temizlikci'],
  [/^\/yonetim(\/|$)/, 'yonetici'],
];
// Rolü fark etmeyen ama giriş isteyen bölümler
const GIRISLI = /^\/(mesajlar|bildirimler)(\/|$)/;

// Zamanlanmış işler (dakikada bir, ayrı bir cron gerekmez): 48 saat onaylanmayan işin ödemesini aktarmak,
// düzenli planların gelecek haftaki ziyaretlerini açmak, 24 saat kala hatırlatma göndermek.
let sonKontrol = 0;

export const onRequest = defineMiddleware((context, next) => {
  if (Date.now() - sonKontrol > 60_000) {
    sonKontrol = Date.now();
    for (const [ad, is] of [['Otomatik onay', sureliOnaylar], ['Düzenli plan', planlariIsle], ['Hatırlatma', hatirlatmalar]] as const) {
      try {
        is();
      } catch (hata) {
        console.error(`${ad} çalışmadı:`, hata);
      }
    }
  }

  const kullanici = oturumKullanicisi(context.cookies);
  context.locals.kullanici = kullanici;
  const yol = context.url.pathname;
  const bolum = BOLUMLER.find(([desen]) => desen.test(yol));
  if (!kullanici && GIRISLI.test(yol)) return context.redirect(`/giris?sonra=${encodeURIComponent(yol)}`);
  if (bolum) {
    if (!kullanici) return context.redirect(`/giris?sonra=${encodeURIComponent(yol)}`);
    if (kullanici.rol !== bolum[1]) return context.redirect(ANA_SAYFA[kullanici.rol]);
  }
  return next();
});
