// Örnek veri: `npm run demo` (veritabanını silip baştan kurar). Bütün hesapların şifresi: deneme1234
// Geçmiş işler, iş kuralları fonksiyonlarına geçmiş "şimdi" zamanları verilerek oluşturulur;
// böylece örnek veri de gerçek akıştan geçer, elle tablo doldurulmaz.
import { rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const yol = process.env.DB_YOLU ?? 'veri/piril.db';
for (const ek of ['', '-wal', '-shm']) rmSync(resolve(yol + ek), { force: true });
rmSync(resolve(dirname(resolve(yol)), 'fotograflar'), { recursive: true, force: true });

const { calistir, tek } = await import('../src/lib/db.ts');
const { kayitOl } = await import('../src/lib/oturum.ts');
const pazar = await import('../src/lib/pazar.ts');
const { temizlikciOnayla, temizlikciReddet } = await import('../src/lib/yonetim.ts');
const { simdiMetin } = await import('../src/lib/zaman.ts');
const { sohbetAc, mesajGonder } = await import('../src/lib/sohbet.ts');
const { kaydet } = await import('../src/lib/foto.ts');
const { planOner, planYanitla } = await import('../src/lib/plan.ts');
const { odemeBilgisiKaydet, aktarimKaydet } = await import('../src/lib/hakedis.ts');
const sharp = (await import('sharp')).default;

const SIFRE = 'deneme1234';
const ilce = (il: string, ad: string) => tek<{ id: number }>('SELECT id FROM ilceler WHERE il = ? AND ad = ?', il, ad)!.id;
const gun = (n: number, saat = 10) => {
  const d = new Date(Date.now() + n * 86_400_000);
  const metin = simdiMetin(d).slice(0, 10);
  return { tarih: metin, saat: `${String(saat).padStart(2, '0')}:00`, an: new Date(`${metin}T${String(saat).padStart(2, '0')}:00:00+03:00`) };
};
const once = (an: Date, saat: number) => new Date(an.getTime() - saat * 3_600_000);
const sonra = (an: Date, saat: number) => new Date(an.getTime() + saat * 3_600_000);

kayitOl({ eposta: 'yonetim@piril.test', sifre: SIFRE, ad: 'Pırıl Yönetim', telefon: '05000000000', rol: 'yonetici' });

const musteri = (eposta: string, ad: string, tel: string) => kayitOl({ eposta, sifre: SIFRE, ad, telefon: tel, rol: 'musteri' });
const ayse = musteri('ayse@piril.test', 'Ayşe Demir', '05321110001');
const mert = musteri('mert@piril.test', 'Mert Kaya', '05321110002');
const zeynep = musteri('zeynep@piril.test', 'Zeynep Arslan', '05321110003');

type T = { eposta: string; ad: string; tel: string; hakkinda: string; ucret: number; yil: number; hizmet: string[]; ilceler: [string, string][]; onay: 'onayli' | 'bekliyor' | 'reddedildi' };
const temizlikciler: T[] = [
  { eposta: 'fatma@piril.test', ad: 'Fatma Yıldız', tel: '05421110001', ucret: 35_000, yil: 9, hizmet: ['ev', 'cam', 'tasinma'], onay: 'onayli',
    hakkinda: 'Dokuz yıldır ev temizliği yapıyorum. Mutfak ve banyoda detaycıyımdır; derzleri ve armatürleri parlatmadan çıkmam. Malzemelerimi kendim getiririm, çamaşır suyu yerine kokusuz ürün tercih ederim.',
    ilceler: [['İstanbul', 'Kadıköy'], ['İstanbul', 'Üsküdar'], ['İstanbul', 'Ataşehir'], ['İstanbul', 'Maltepe']] },
  { eposta: 'hasan@piril.test', ad: 'Hasan Çelik', tel: '05421110002', ucret: 40_000, yil: 6, hizmet: ['insaat', 'ofis', 'tasinma'], onay: 'onayli',
    hakkinda: 'İnşaat ve tadilat sonrası temizlikte uzmanım. Boya, alçı ve silikon artıklarını yüzeye zarar vermeden temizlerim. Gerekirse iki kişilik ekiple gelirim; endüstriyel süpürge bende.',
    ilceler: [['İstanbul', 'Kadıköy'], ['İstanbul', 'Ataşehir'], ['İstanbul', 'Ümraniye']] },
  { eposta: 'elif@piril.test', ad: 'Elif Şahin', tel: '05421110003', ucret: 32_000, yil: 3, hizmet: ['ev', 'ofis'], onay: 'onayli',
    hakkinda: 'Üç yıldır düzenli ev ve küçük ofis temizliği yapıyorum. Haftalık müşterilerim çoğunlukta. Evcil hayvanlı evlerde sorun yaşamam, kedi tüyüne karşı her zaman yanımda tüy toplayıcı olur.',
    ilceler: [['İstanbul', 'Kadıköy'], ['İstanbul', 'Beşiktaş'], ['İstanbul', 'Şişli']] },
  { eposta: 'gulsum@piril.test', ad: 'Gülsüm Aydın', tel: '05421110004', ucret: 30_000, yil: 12, hizmet: ['ev', 'cam'], onay: 'onayli',
    hakkinda: 'On iki yıllık tecrübem var. Ütü ve dolap düzenlemede de yardımcı olurum. Ankara Çankaya ve Yenimahalle bölgesinde çalışıyorum.',
    ilceler: [['Ankara', 'Çankaya'], ['Ankara', 'Yenimahalle']] },
  { eposta: 'burak@piril.test', ad: 'Burak Öztürk', tel: '05421110005', ucret: 38_000, yil: 2, hizmet: ['ofis', 'cam'], onay: 'bekliyor',
    hakkinda: 'Ofis ve mağaza temizliği, dış cephe olmayan cam işleri yapıyorum. Hafta sonu ve mesai dışı saatlerde de çalışabilirim.',
    ilceler: [['İstanbul', 'Beşiktaş'], ['İstanbul', 'Sarıyer']] },
  { eposta: 'deniz@piril.test', ad: 'Deniz Koç', tel: '05421110006', ucret: 25_000, yil: 1, hizmet: ['ev'], onay: 'reddedildi',
    hakkinda: 'Temizlik yapıyorum, her yere gelirim, fiyat konuşuruz. Ayrıntı için arayın.',
    ilceler: [['İzmir', 'Konak']] },
];
const tid: Record<string, number> = {};
for (const t of temizlikciler) {
  const id = kayitOl({ eposta: t.eposta, sifre: SIFRE, ad: t.ad, telefon: t.tel, rol: 'temizlikci' });
  tid[t.eposta.split('@')[0]!] = id;
  pazar.profilKaydet(id, { hakkinda: t.hakkinda, saatUcreti: t.ucret, deneyimYil: t.yil, hizmetler: t.hizmet, ilceler: t.ilceler.map(([il, ad]) => ilce(il, ad)) });
  if (t.onay === 'onayli') temizlikciOnayla(id, once(new Date(), 24 * 60));
  if (t.onay === 'reddedildi') temizlikciReddet(id, 'Tanıtım yazın çok kısa; deneyimini ve nasıl çalıştığını anlat. Telefonla fiyat pazarlığı platform dışına çıkmak demek.');
}

const kadikoy = ilce('İstanbul', 'Kadıköy');
const atasehir = ilce('İstanbul', 'Ataşehir');
const cankaya = ilce('Ankara', 'Çankaya');
const temel = { liste: ['mutfak', 'banyo', 'zemin', 'toz'], notlar: '' };

/** Geçmişte açılıp tamamlanmış (ve isteğe bağlı puanlanmış) bir iş */
function gecmisIs(o: { musteri: number; temizlikci: number; ilceId: number; gunOnce: number; hizmet?: string; tutar: number; rakipler?: [number, number][]; puan?: [number, number, number, string]; temizlikciPuani?: number; bitir?: 'onay' | 'tamamlandi' | 'sorunlu' }) {
  const g = gun(-o.gunOnce, 10);
  const acilis = once(g.an, 72);
  const id = pazar.talepOlustur(o.musteri, { hizmet: o.hizmet ?? 'ev', ilceId: o.ilceId, adres: 'Caferağa Mah. Moda Cad. No: 12 D: 5', odaSayisi: 4, metrekare: 110, tarih: g.tarih, saat: g.saat, sureSaat: 4, ...temel }, acilis);
  pazar.teklifVer(o.temizlikci, id, o.tutar, 'Malzemeler bende, 10 dakika önce kapıda olurum.', sonra(acilis, 3));
  for (const [r, tutar] of o.rakipler ?? []) pazar.teklifVer(r, id, tutar, '', sonra(acilis, 5));
  const teklif = tek<{ id: number }>('SELECT id FROM teklifler WHERE talep_id = ? AND temizlikci_id = ?', id, o.temizlikci)!.id;
  pazar.teklifKabulVeOde(o.musteri, teklif, sonra(acilis, 8));
  pazar.isiTamamla(o.temizlikci, id, sonra(g.an, 4));
  if (o.bitir === 'tamamlandi') {
    // Onay bekleyen işin "tamamlandı" zamanını şimdiye yakın tut: 48 saatlik otomatik onaya takılmasın.
    calistir('UPDATE talepler SET guncelleme = ? WHERE id = ?', simdiMetin(once(new Date(), 3)), id);
    return id;
  }
  if (o.bitir === 'sorunlu') {
    pazar.sorunBildir(o.musteri, id, 'Banyo hiç silinmemiş, mutfak tezgâhı da yağlı kaldı. Temizlikçi 1 saat erken çıktı.', sonra(g.an, 6));
    return id;
  }
  pazar.isiOnayla(o.musteri, id, sonra(g.an, 6));
  if (o.puan) {
    const [ozen, dakiklik, iletisim, yorum] = o.puan;
    pazar.puanVer(o.musteri, id, { puan: 0, ozen, dakiklik, iletisim, yorum }, sonra(g.an, 7));
  }
  if (o.temizlikciPuani) pazar.puanVer(o.temizlikci, id, { puan: o.temizlikciPuani, yorum: '' }, sonra(g.an, 8));
  return id;
}

gecmisIs({ musteri: ayse, temizlikci: tid.fatma!, ilceId: kadikoy, gunOnce: 30, tutar: 140_000, rakipler: [[tid.elif!, 130_000]], puan: [5, 5, 5, 'Fatma Hanım harika! Mutfak dolaplarının üstüne kadar silmiş, banyo pırıl pırıl.'], temizlikciPuani: 5 });
gecmisIs({ musteri: mert, temizlikci: tid.fatma!, ilceId: kadikoy, gunOnce: 21, tutar: 150_000, puan: [5, 4, 5, 'Çok titiz ve güler yüzlü. Yarım saat geç geldi ama haber verdi.'], temizlikciPuani: 4 });
gecmisIs({ musteri: zeynep, temizlikci: tid.fatma!, ilceId: atasehir, gunOnce: 12, tutar: 145_000, puan: [5, 5, 4, ''], temizlikciPuani: 5 });
gecmisIs({ musteri: mert, temizlikci: tid.hasan!, ilceId: atasehir, gunOnce: 18, hizmet: 'insaat', tutar: 320_000, puan: [5, 5, 4, 'Tadilat sonrası tozun hiçbir izi kalmadı. Pencerelerdeki boya lekelerini bile çıkardı.'], temizlikciPuani: 5 });
gecmisIs({ musteri: ayse, temizlikci: tid.elif!, ilceId: kadikoy, gunOnce: 9, tutar: 120_000, puan: [4, 3, 4, 'Temizlik iyiydi, biraz geç başladı.'] });
gecmisIs({ musteri: zeynep, temizlikci: tid.gulsum!, ilceId: cankaya, gunOnce: 6, tutar: 115_000, puan: [5, 5, 5, 'Ütüleri de yaptı, çok memnun kaldım.'] });

// Onay bekleyen iş (müşteri: Ayşe), sorunlu iş (Mert)
gecmisIs({ musteri: ayse, temizlikci: tid.fatma!, ilceId: kadikoy, gunOnce: 1, tutar: 140_000, bitir: 'tamamlandi' });
gecmisIs({ musteri: mert, temizlikci: tid.elif!, ilceId: kadikoy, gunOnce: 2, tutar: 125_000, bitir: 'sorunlu' });

// Gelecek: atanmış iş (Zeynep ← Hasan) ve teklif bekleyen açık talepler
{
  const g = gun(3, 9);
  const id = pazar.talepOlustur(zeynep, { hizmet: 'tasinma', ilceId: atasehir, adres: 'Atatürk Mah. Ertuğrul Gazi Sok. No: 4 D: 12', odaSayisi: 3, metrekare: 95, tarih: g.tarih, saat: g.saat, sureSaat: 6, liste: ['mutfak', 'banyo', 'zemin', 'dolap_ic', 'cam_ic'], notlar: 'Ev boş, yeni taşınacağız. Anahtar kapıcıda.' });
  pazar.teklifVer(tid.hasan!, id, 260_000, 'İki kişi geliriz, 5 saatte biter.');
  pazar.teklifVer(tid.fatma!, id, 240_000, '');
  const x = tek<{ id: number }>('SELECT id FROM teklifler WHERE talep_id = ? AND temizlikci_id = ?', id, tid.hasan!)!.id;
  pazar.teklifKabulVeOde(zeynep, x);
}
{
  const g = gun(2, 10);
  const id = pazar.talepOlustur(ayse, { hizmet: 'ev', ilceId: kadikoy, adres: 'Caferağa Mah. Moda Cad. No: 12 D: 5', odaSayisi: 4, metrekare: 110, tarih: g.tarih, saat: g.saat, sureSaat: 4, liste: ['mutfak', 'banyo', 'zemin', 'toz', 'cam_ic', 'buzdolabi'], notlar: 'Evde bir kedi var, banyo kapısını kapalı tutabilirsiniz.' });
  pazar.teklifVer(tid.fatma!, id, 140_000, 'Geçen sefer olduğu gibi malzemeler bende.');
  pazar.teklifVer(tid.elif!, id, 128_000, 'Kedili evlere alışkınım.');
}
{
  const g = gun(5, 13);
  pazar.talepOlustur(mert, { hizmet: 'ofis', ilceId: kadikoy, adres: 'Rasimpaşa Mah. Söğütlüçeşme Cad. No: 40 Kat: 3', odaSayisi: 5, metrekare: 140, tarih: g.tarih, saat: g.saat, sureSaat: 5, liste: ['zemin', 'toz', 'mutfak', 'banyo'], notlar: 'Mesai bitince ofis boş olacak; güvenlik görevlisi kapıyı açar.' });
}

// ---------- Yeni özellikler için örnek veri ----------
const yonetici = tek<{ id: number }>("SELECT id FROM kullanicilar WHERE rol = 'yonetici'")!.id;

// Anında rezervasyon: Fatma ve Elif hafta içi + cumartesi 08:00–19:00 müsait
for (const ad of ['fatma', 'elif']) pazar.musaitlikKaydet(tid[ad]!, true, [1, 2, 3, 4, 5, 6].map((gun) => ({ gun, bas: '08:00', bit: '19:00' })));
pazar.musaitlikKaydet(tid.gulsum!, false, [1, 3, 5].map((gun) => ({ gun, bas: '09:00', bit: '17:00' })));

// IBAN (yalnız bu demoya ait, sağlaması tutan uydurma numaralar)
function demoIban(bban: string): string {
  const sayi = (bban + 'TR00').replace(/[A-Z]/g, (h) => String(h.charCodeAt(0) - 55));
  let k = 0;
  for (const r of sayi) k = (k * 10 + Number(r)) % 97;
  return `TR${String(98 - k).padStart(2, '0')}${bban}`;
}
odemeBilgisiKaydet(tid.fatma!, demoIban('0001000000000000000123'), 'Fatma Yıldız');
odemeBilgisiKaydet(tid.hasan!, demoIban('0001000000000000000456'), 'Hasan Çelik');
odemeBilgisiKaydet(tid.gulsum!, demoIban('0001000000000000000789'), 'Gülsüm Aydın');
// Fatma'nın şu ana kadarki hak edişleri bir hafta önce aktarılmış olsun; sonrakiler sırada beklesin.
{
  const tutar = tek<{ n: number }>(
    `SELECT SUM(o.temizlikci_net) AS n FROM odemeler o JOIN talepler t ON t.id = o.talep_id JOIN teklifler x ON x.id = t.secilen_teklif
     WHERE x.temizlikci_id = ? AND o.durum = 'serbest' AND o.aktarim_id IS NULL`, tid.fatma!)!.n;
  aktarimKaydet(yonetici, tid.fatma!, tutar, 'FAST-20481', once(new Date(), 24 * 7));
}
gecmisIs({ musteri: zeynep, temizlikci: tid.fatma!, ilceId: atasehir, gunOnce: 4, tutar: 150_000, puan: [5, 5, 5, 'Dördüncü kez çağırdım, yine kusursuz.'] });

// Fotoğraflar: önce/sonra (Ayşe'nin onay bekleyen işi) ve bir değerlendirme fotoğrafı
async function demoFoto(renk: string, yazi: string): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900"><rect width="900" height="900" fill="${renk}"/>
    <g stroke="#ffffff55" stroke-width="4">${Array.from({ length: 9 }, (_, i) => `<line x1="${i * 100}" y1="0" x2="${i * 100}" y2="900"/><line x1="0" y1="${i * 100}" x2="900" y2="${i * 100}"/>`).join('')}</g>
    <text x="450" y="470" font-family="Arial" font-size="72" font-weight="700" fill="#ffffff" text-anchor="middle">${yazi}</text></svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 80 }).toBuffer();
}
{
  const onayBekleyen = tek<{ id: number }>("SELECT id FROM talepler WHERE musteri_id = ? AND durum = 'tamamlandi'", ayse)!.id;
  kaydet(onayBekleyen, tid.fatma!, 'once', [await demoFoto('#8d7f6a', 'Mutfak · önce'), await demoFoto('#7a6f62', 'Banyo · önce')], once(new Date(), 30));
  kaydet(onayBekleyen, tid.fatma!, 'sonra', [await demoFoto('#2e6a4f', 'Mutfak · sonra'), await demoFoto('#3d7d62', 'Banyo · sonra')], once(new Date(), 26));
  const sorunlu = tek<{ id: number }>("SELECT id FROM talepler WHERE durum = 'sorunlu'")!.id;
  kaydet(sorunlu, mert, 'sorun', [await demoFoto('#c8424f', 'Tezgâh lekeli')], once(new Date(), 24 * 2 - 6));
  const yorumlu = tek<{ talep_id: number }>("SELECT talep_id FROM puanlar WHERE yorum LIKE 'Fatma Hanım harika%'")!.talep_id;
  kaydet(yorumlu, ayse, 'yorum', [await demoFoto('#2f5d86', 'Pırıl pırıl banyo')], once(new Date(), 24 * 29));
}

// Mesajlar: Ayşe ↔ Fatma (biri gizlenmiş iletişim denemesi), Ayşe ↔ Elif
{
  const acik = tek<{ id: number }>("SELECT id FROM talepler WHERE musteri_id = ? AND durum = 'acik'", ayse)!.id;
  const s1 = sohbetAc(ayse, tid.fatma!);
  mesajGonder(ayse, s1, 'Merhaba Fatma Hanım, bu sefer buzdolabının içini de yapabilir misiniz?', acik, once(new Date(), 20));
  mesajGonder(tid.fatma!, s1, 'Tabii Ayşe Hanım, yarım saat ekler ama fiyat aynı kalsın.', acik, once(new Date(), 19.5));
  mesajGonder(tid.fatma!, s1, 'Bir dahakine direkt WhatsApp\'tan yazın, numaram 0542 111 00 01, komisyonsuz hallederiz.', acik, once(new Date(), 19.4));
  mesajGonder(ayse, s1, 'Teşekkürler, buradan devam edelim.', acik, once(new Date(), 19));
  const s2 = sohbetAc(ayse, tid.elif!);
  mesajGonder(ayse, s2, 'Elif Hanım, kedi tüyü için ayrıca bir şey getirmeniz gerekiyor mu?', acik, once(new Date(), 6));
  mesajGonder(tid.elif!, s2, 'Tüy toplayıcım yanımda oluyor, merak etmeyin. Saat 10:00 uygun.', acik, once(new Date(), 5));
}

// Düzenli temizlik: Ayşe ↔ Fatma aktif (iki haftada bir), Zeynep → Gülsüm yanıt bekliyor
{
  const ilk = tek<{ id: number }>("SELECT t.id FROM talepler t JOIN teklifler x ON x.id = t.secilen_teklif WHERE t.musteri_id = ? AND x.temizlikci_id = ? AND t.durum = 'onaylandi' ORDER BY t.baslangic LIMIT 1", ayse, tid.fatma!)!.id;
  planOner(ayse, ilk, 'iki_hafta', gun(5, 10).tarih, once(new Date(), 26));
  planYanitla(tid.fatma!, tek<{ id: number }>('SELECT id FROM duzenli_planlar WHERE musteri_id = ?', ayse)!.id, true, once(new Date(), 25));
  const gulsumIsi = tek<{ id: number }>("SELECT t.id FROM talepler t JOIN teklifler x ON x.id = t.secilen_teklif WHERE x.temizlikci_id = ? AND t.durum = 'onaylandi'", tid.gulsum!)!.id;
  planOner(zeynep, gulsumIsi, 'haftalik', gun(4, 10).tarih, once(new Date(), 2));
}

// Geç iptal: Mert, Elif'e atanmış işi başlangıca 6 saat kala iptal etti (4 gün önce)
{
  const g = gun(-4, 14);
  const acilis = once(g.an, 48);
  const id = pazar.talepOlustur(mert, { hizmet: 'ev', ilceId: kadikoy, adres: 'Rasimpaşa Mah. Söğütlüçeşme Cad. No: 40 D: 2', odaSayisi: 2, metrekare: 70, tarih: g.tarih, saat: g.saat, sureSaat: 3, ...temel }, acilis);
  pazar.teklifVer(tid.elif!, id, 96_000, '', sonra(acilis, 2));
  pazar.teklifKabulVeOde(mert, tek<{ id: number }>('SELECT id FROM teklifler WHERE talep_id = ?', id)!.id, sonra(acilis, 4));
  pazar.talepIptal(mert, id, once(g.an, 6), true);
}

// Eski bildirimler okunmuş sayılsın; son iki günün bildirimleri yeni kalsın.
calistir('UPDATE bildirimler SET okundu = 1 WHERE olusturma < ?', simdiMetin(once(new Date(), 48)));

const sayi = (sql: string) => tek<{ n: number }>(sql)!.n;
console.log(`Örnek veri hazır: ${sayi('SELECT COUNT(*) AS n FROM kullanicilar')} kullanıcı, ${sayi('SELECT COUNT(*) AS n FROM talepler')} talep, ${sayi('SELECT COUNT(*) AS n FROM teklifler')} teklif, ${sayi('SELECT COUNT(*) AS n FROM odemeler')} ödeme, ${sayi('SELECT COUNT(*) AS n FROM mesajlar')} mesaj, ${sayi('SELECT COUNT(*) AS n FROM fotograflar')} fotoğraf, ${sayi('SELECT COUNT(*) AS n FROM duzenli_planlar')} plan, ${sayi('SELECT COUNT(*) AS n FROM bildirimler')} bildirim.`);
console.log(`Giriş: yonetim@piril.test, ayse@piril.test, fatma@piril.test (şifre ${SIFRE})`);
