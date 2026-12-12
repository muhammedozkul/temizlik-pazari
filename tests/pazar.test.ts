// İş kuralları testleri: dosyasız (bellekte) veritabanıyla. Çalıştırma: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.DB_YOLU = ':memory:';
const { tek, calistir } = await import('../src/lib/db.ts');
const { kayitOl, girisYap } = await import('../src/lib/oturum.ts');
const p = await import('../src/lib/pazar.ts');
const y = await import('../src/lib/yonetim.ts');
const { komisyonHesapla, kurusOku } = await import('../src/lib/para.ts');
const { simdiMetin, metindenAn } = await import('../src/lib/zaman.ts');
const { KullaniciHatasi } = await import('../src/lib/hata.ts');

let sayac = 0;
const eposta = () => `k${++sayac}@ornek.com`;
const musteri = () => kayitOl({ eposta: eposta(), sifre: 'deneme1234', ad: 'Ayşe Demir', telefon: '0532 111 22 33', rol: 'musteri' });
const ilceId = (ad: string) => tek<{ id: number }>('SELECT id FROM ilceler WHERE ad = ?', ad)!.id;
const KADIKOY = ilceId('Kadıköy');

function temizlikci(onayli = true, ilceler = [KADIKOY], hizmetler = ['ev']) {
  const id = kayitOl({ eposta: eposta(), sifre: 'deneme1234', ad: 'Fatma Yıldız', telefon: '05421110001', rol: 'temizlikci' });
  p.profilKaydet(id, { hakkinda: 'Dokuz yıldır ev temizliği yapıyorum, detaycıyım.', saatUcreti: 35_000, deneyimYil: 9, hizmetler, ilceler });
  if (onayli) y.temizlikciOnayla(id);
  return id;
}

const gunSonra = (n: number, saat = '10:00') => simdiMetin(new Date(Date.now() + n * 86_400_000)).slice(0, 10) + ' ' + saat;
function talep(m: number, baslangic = gunSonra(3)) {
  return p.talepOlustur(m, {
    hizmet: 'ev', ilceId: KADIKOY, adres: 'Caferağa Mah. Moda Cad. No: 12', odaSayisi: 4, metrekare: 110,
    tarih: baslangic.slice(0, 10), saat: baslangic.slice(11), sureSaat: 4, liste: ['mutfak', 'banyo', 'yok_boyle'], notlar: '',
  });
}
const hataBekle = (fn: () => unknown, parca: RegExp) =>
  assert.throws(fn, (h: unknown) => h instanceof KullaniciHatasi && parca.test(h.message));
const teklifId = (talepId: number, tid: number) => tek<{ id: number }>('SELECT id FROM teklifler WHERE talep_id = ? AND temizlikci_id = ?', talepId, tid)!.id;

test('para: kuruş okuma ve komisyon', () => {
  assert.equal(kurusOku('1.250,50'), 125_050);
  assert.equal(kurusOku('1250'), 125_000);
  assert.equal(kurusOku('1250,5'), 125_050);
  assert.equal(kurusOku('12.50'), null); // nokta binlik ayıracıdır
  assert.equal(kurusOku('abc'), null);
  assert.deepEqual(komisyonHesapla(140_000, 150), { komisyon: 21_000, net: 119_000 });
  assert.deepEqual(komisyonHesapla(99, 150), { komisyon: 14, net: 85 }); // kuruş aşağı, kalan temizlikçinin
});

test('zaman: takvimde olmayan gün reddedilir', () => {
  assert.equal(metindenAn('2026-02-30 10:00'), null);
  assert.ok(metindenAn('2026-02-28 10:00'));
});

test('kayıt ve giriş: aynı e-posta, telefon biçimi, yanlış şifre', () => {
  const e = eposta();
  kayitOl({ eposta: e.toUpperCase(), sifre: 'deneme1234', ad: 'Mert Kaya', telefon: '+90 532 111 22 33', rol: 'musteri' });
  hataBekle(() => kayitOl({ eposta: e, sifre: 'deneme1234', ad: 'Mert', telefon: '05321112233', rol: 'musteri' }), /zaten var/);
  hataBekle(() => kayitOl({ eposta: eposta(), sifre: 'deneme1234', ad: 'Mert', telefon: '12345', rol: 'musteri' }), /05XX/);
  hataBekle(() => kayitOl({ eposta: eposta(), sifre: 'kisa', ad: 'Mert', telefon: '05321112233', rol: 'musteri' }), /8 karakter/);
  assert.equal(girisYap(e, 'deneme1234').telefon, '05321112233');
  hataBekle(() => girisYap(e, 'yanlis-sifre'), /yanlış/);
});

test('talep: geçmiş tarih, gece saati ve kontrol listesi süzme', () => {
  const m = musteri();
  hataBekle(() => talep(m, gunSonra(-1)), /en az/);
  hataBekle(() => talep(m, gunSonra(2, '22:00')), /07:00/);
  const id = talep(m);
  assert.equal(p.talepGetir(id)!.liste, 'mutfak,banyo'); // bilinmeyen madde atıldı
});

test('teklif: onaysız, bölge dışı ve hizmet dışı temizlikçi teklif veremez', () => {
  const m = musteri();
  const id = talep(m);
  hataBekle(() => p.teklifVer(temizlikci(false), id, 140_000, ''), /onaylanınca/);
  hataBekle(() => p.teklifVer(temizlikci(true, [ilceId('Çankaya')]), id, 140_000, ''), /bölgende değil/);
  hataBekle(() => p.teklifVer(temizlikci(true, [KADIKOY], ['insaat']), id, 140_000, ''), /hizmet türü/);
  hataBekle(() => p.teklifVer(temizlikci(), id, 5_000, ''), /arasında/);
});

test('uçtan uca: teklif → ödeme (emanet) → tamamla → onay → komisyon → puan', () => {
  const m = musteri();
  const a = temizlikci();
  const b = temizlikci();
  const id = talep(m);
  p.teklifVer(a, id, 140_000, 'Malzemeler bende');
  p.teklifVer(b, id, 120_000, '');
  p.teklifVer(a, id, 135_000, 'Güncel'); // aynı temizlikçinin ikinci teklifi günceller
  assert.equal(p.talepTeklifleri(id).length, 2);

  const odeme = p.teklifKabulVeOde(m, teklifId(id, a));
  assert.equal(odeme.durum, 'emanette');
  assert.equal(odeme.tutar, 135_000);
  assert.equal(odeme.komisyon + odeme.temizlikci_net, 135_000);
  assert.equal(p.talepGetir(id)!.durum, 'atandi');
  assert.equal(tek<{ durum: string }>('SELECT durum FROM teklifler WHERE id = ?', teklifId(id, b))!.durum, 'reddedildi');
  // İkinci kez ödeme olmaz
  hataBekle(() => p.teklifKabulVeOde(m, teklifId(id, b)), /zaten bir temizlikçi/);

  // Başlamadan bitirilemez; başkası bitiremez
  hataBekle(() => p.isiTamamla(a, id), /başlamadan/);
  hataBekle(() => p.isiTamamla(b, id), /bulunamadı/);
  const bas = metindenAn(p.talepGetir(id)!.baslangic)!;
  p.isiTamamla(a, id, new Date(bas.getTime() + 4 * 3_600_000));
  hataBekle(() => p.puanVer(m, id, { puan: 5, ozen: 5, dakiklik: 5, iletisim: 5, yorum: '' }), /onaylanan/);

  // Başka müşteri onaylayamaz
  hataBekle(() => p.isiOnayla(musteri(), id), /bulunamadı/);
  p.isiOnayla(m, id);
  const son = p.odemeGetir(id)!;
  assert.equal(son.durum, 'serbest');
  assert.equal(p.temizlikciKazanci(a).odenen, son.temizlikci_net);
  assert.equal(y.kasaOzeti().komisyon >= son.komisyon, true);

  p.puanVer(m, id, { puan: 0, ozen: 5, dakiklik: 4, iletisim: 5, yorum: 'Harika' });
  hataBekle(() => p.puanVer(m, id, { puan: 0, ozen: 5, dakiklik: 5, iletisim: 5, yorum: '' }), /zaten/);
  p.puanVer(a, id, { puan: 4, yorum: '' });
  const profil = p.profilGetir(a)!;
  assert.equal(profil.ortalama, 5);
  assert.equal(profil.is_sayisi, 1);
});

test('iptal: atanmış işte 24 saatten fazla varsa iade, azsa reddedilir', () => {
  const m = musteri();
  const a = temizlikci();
  const id = talep(m, gunSonra(3));
  p.teklifVer(a, id, 140_000, '');
  p.teklifKabulVeOde(m, teklifId(id, a));
  assert.equal(p.talepIptal(m, id), 'iade');
  assert.equal(p.odemeGetir(id)!.durum, 'iade');

  const id2 = talep(m, gunSonra(3));
  p.teklifVer(a, id2, 140_000, '');
  p.teklifKabulVeOde(m, teklifId(id2, a));
  const bas = metindenAn(p.talepGetir(id2)!.baslangic)!;
  hataBekle(() => p.talepIptal(m, id2, new Date(bas.getTime() - 3_600_000)), /saatten az/);
});

test('sorun: yönetici iade kararı verir; 48 saat sessiz kalınca ödeme temizlikçiye geçer', () => {
  const m = musteri();
  const a = temizlikci();
  const bitir = (id: number) => {
    p.teklifVer(a, id, 140_000, '');
    p.teklifKabulVeOde(m, teklifId(id, a));
    p.isiTamamla(a, id, new Date(metindenAn(p.talepGetir(id)!.baslangic)!.getTime() + 4 * 3_600_000));
  };
  const id = talep(m);
  bitir(id);
  hataBekle(() => p.sorunBildir(m, id, 'kötü'), /en az 10/);
  p.sorunBildir(m, id, 'Banyo hiç silinmemiş.');
  y.sorunCoz(id, 'iade');
  assert.equal(p.odemeGetir(id)!.durum, 'iade');
  assert.equal(p.talepGetir(id)!.durum, 'iptal');

  const id2 = talep(m);
  bitir(id2);
  calistir('UPDATE talepler SET guncelleme = ? WHERE id = ?', simdiMetin(new Date(Date.now() - 49 * 3_600_000)), id2);
  assert.equal(p.sureliOnaylar(), 1);
  assert.equal(p.odemeGetir(id2)!.durum, 'serbest');
});

test('askıya alınan temizlikçinin bekleyen teklifleri geri çekilir', () => {
  const yonetici = kayitOl({ eposta: eposta(), sifre: 'deneme1234', ad: 'Yönetici', telefon: '05000000000', rol: 'yonetici' });
  const m = musteri();
  const a = temizlikci();
  const id = talep(m);
  p.teklifVer(a, id, 140_000, '');
  y.hesapDurumu(yonetici, a, 'askida');
  assert.equal(p.talepTeklifleri(id)[0]!.durum, 'geri_cekildi');
  hataBekle(() => y.hesapDurumu(yonetici, yonetici, 'askida'), /Kendi/);
});

test('komisyon ayarı ödeme anında sabitlenir', () => {
  y.komisyonAyarla('20');
  const m = musteri();
  const a = temizlikci();
  const id = talep(m);
  p.teklifVer(a, id, 100_000, '');
  p.teklifKabulVeOde(m, teklifId(id, a));
  y.komisyonAyarla('10');
  assert.equal(p.odemeGetir(id)!.komisyon, 20_000);
  hataBekle(() => y.komisyonAyarla('55'), /%0 ile %40/);
  y.komisyonAyarla('15');
});

// ---------- Sohbet, geç iptal, anında rezervasyon, düzenli plan, aktarım ----------
const s = await import('../src/lib/sohbet.ts');
const pl = await import('../src/lib/plan.ts');
const hk = await import('../src/lib/hakedis.ts');
const f = await import('../src/lib/foto.ts');

/** Atanmış (ödemesi emanette) bir iş kurar */
function atanmisIs(baslangic = gunSonra(3)) {
  const m = musteri();
  const t = temizlikci();
  const id = talep(m, baslangic);
  p.teklifVer(t, id, 140_000, '');
  p.teklifKabulVeOde(m, teklifId(id, t));
  return { m, t, id };
}

test('sohbet: iletişim bilgisi gizlenir, yalnız ilgili kişiler yazışır, yönetim asıl metni görür', () => {
  assert.equal(s.iletisimGizle('Yarın 12.12.2026 10:00 gelirim, fiyat 1.500 TL').gizlendi, false);
  for (const m of ['0532 111 22 33', 'whatsapptan yaz', 'ayse@gmail.com', 'IBAN TR12 0001 0000 0000 0000 0000 12', 'sıfır beş üç iki bir bir', 'insta @temizfatma']) {
    assert.equal(s.iletisimGizle(m).gizlendi, true, m);
  }
  const m = musteri();
  const t = temizlikci();
  const yabanci = temizlikci();
  hataBekle(() => s.sohbetAc(m, t), /teklif aldığın/); // aralarında iş yok
  const id = talep(m);
  p.teklifVer(t, id, 140_000, '');
  const sohbet = s.sohbetAc(m, t);
  assert.equal(s.sohbetAc(m, t), sohbet); // ikinci kez açınca aynı sohbet
  assert.equal(s.mesajGonder(m, sohbet, 'Buzdolabının içi de olur mu?'), false);
  assert.equal(s.mesajGonder(t, sohbet, 'Olur, numaram 0542 111 00 01'), true);
  hataBekle(() => s.mesajGonder(yabanci, sohbet, 'merhaba'), /bulunamadı/);
  const liste = s.mesajlar(sohbet, m);
  assert.match(liste[1]!.metin, /\[gizlendi\]/);
  assert.doesNotMatch(liste[1]!.metin, /0542/);
  assert.match(liste[1]!.ham_metin!, /0542/);
  assert.equal(tek<{ isaretli: number }>('SELECT isaretli FROM sohbetler WHERE id = ?', sohbet)!.isaretli, 1);
  // Parça parça numara: 15 dakika içinde toplam 10+ rakam
  const sohbet2 = (() => { const id2 = talep(m); const t2 = temizlikci(); p.teklifVer(t2, id2, 100_000, ''); return { id: s.sohbetAc(m, t2), t2 }; })();
  s.mesajGonder(sohbet2.t2, sohbet2.id, '05421');
  assert.equal(s.mesajGonder(sohbet2.t2, sohbet2.id, '110001'), true);
  // Okunmamış sayacı: ilk sohbet yukarıda okundu, ikincideki iki mesaj yeni
  assert.equal(s.okunmamisMesaj(m, 'musteri'), 2);
  s.mesajlar(sohbet2.id, m);
  assert.equal(s.okunmamisMesaj(m, 'musteri'), 0);
  s.mesajGonder(t, sohbet, 'Yarın görüşürüz.');
  assert.equal(s.okunmamisMesaj(m, 'musteri'), 1);
});

test('geç iptal: 24 saatten az kala ücret kesilir, onaysız iptal edilemez, başladıktan sonra hiç edilemez', () => {
  const erken = atanmisIs(gunSonra(3));
  assert.equal(p.talepIptal(erken.m, erken.id), 'iade');
  assert.equal(p.odemeGetir(erken.id)!.iade_tutari, 140_000);

  const { m, t, id } = atanmisIs(gunSonra(3));
  const baslangic = metindenAn(p.talepGetir(id)!.baslangic)!;
  const gec = new Date(baslangic.getTime() - 5 * 3_600_000);
  hataBekle(() => p.talepIptal(m, id, gec), /geç iptal/);
  assert.equal(p.talepIptal(m, id, gec, true), 'gec');
  const o = p.odemeGetir(id)!;
  assert.equal(o.iptal_ucreti, 42_000); // %30
  assert.equal(o.iade_tutari, 98_000);
  assert.equal(o.komisyon + o.temizlikci_net, 42_000);
  assert.equal(p.temizlikciKazanci(t).aktarilacak, o.temizlikci_net);

  const b = atanmisIs(gunSonra(3));
  const sonra = new Date(metindenAn(p.talepGetir(b.id)!.baslangic)!.getTime() + 3_600_000);
  hataBekle(() => p.talepIptal(b.m, b.id, sonra, true), /başladı/);
});

test('anında rezervasyon: müsaitlik, liste fiyatı ve çakışma', () => {
  const t = temizlikci();
  const baslangic = gunSonra(4, '10:00');
  const gun = p.haftaGunu(baslangic);
  p.musaitlikKaydet(t, true, [{ gun, bas: '09:00', bit: '18:00' }]);
  hataBekle(() => p.musaitlikKaydet(t, true, [{ gun, bas: '18:00', bit: '09:00' }]), /bitiş/);
  const m = musteri();
  const id = talep(m, baslangic);
  assert.ok(p.anlikAdaylar(p.talepGetir(id)!).some((a) => a.id === t && a.tutar === 35_000 * 4));
  const o = p.anindaAyir(m, id, t);
  assert.equal(o.tutar, 140_000);
  assert.equal(p.talepGetir(id)!.anlik, 1);
  // Aynı saatte ikinci talep: temizlikçi artık müsait değil (çakışma)
  const id2 = talep(musteri(), baslangic);
  assert.ok(!p.anlikAdaylar(p.talepGetir(id2)!).some((a) => a.id === t));
  hataBekle(() => p.anindaAyir(p.talepGetir(id2)!.musteri_id, id2, t), /müsait değil/);
  // Teklif yoluyla da aynı saate ikinci iş atanamaz
  p.teklifVer(t, id2, 120_000, '');
  hataBekle(() => p.teklifKabulVeOde(p.talepGetir(id2)!.musteri_id, teklifId(id2, t)), /başka bir işe/);
  // Müsait olmadığı gün listede yok
  const id3 = talep(musteri(), gunSonra(5, '10:00'));
  assert.ok(!p.anlikAdaylar(p.talepGetir(id3)!).some((a) => a.id === t));
});

test('düzenli temizlik: öneri, kabul, ziyaretlerin açılması, duraklatma', () => {
  const m = musteri();
  const t = temizlikci();
  const g = new Date(Date.now() - 10 * 86_400_000);
  const id = p.talepOlustur(m, { hizmet: 'ev', ilceId: KADIKOY, adres: 'Caferağa Mah. Moda Cad. No: 12', odaSayisi: 4, metrekare: 110, tarih: simdiMetin(g).slice(0, 10), saat: '10:00', sureSaat: 4, liste: [], notlar: '' }, new Date(g.getTime() - 3 * 86_400_000));
  p.teklifVer(t, id, 140_000, '', new Date(g.getTime() - 2 * 86_400_000));
  p.teklifKabulVeOde(m, teklifId(id, t), new Date(g.getTime() - 86_400_000));
  hataBekle(() => pl.planOner(m, id, 'haftalik', gunSonra(2).slice(0, 10)), /onayladığın/);
  p.isiTamamla(t, id, new Date(g.getTime() + 5 * 3_600_000));
  p.isiOnayla(m, id, new Date(g.getTime() + 6 * 3_600_000));
  hataBekle(() => pl.planOner(m, id, 'yilda_bir', gunSonra(2).slice(0, 10)), /sıklıkla/);
  const plan = pl.planOner(m, id, 'haftalik', gunSonra(2).slice(0, 10));
  hataBekle(() => pl.planOner(m, id, 'haftalik', gunSonra(2).slice(0, 10)), /zaten/);
  assert.equal(tek<{ n: number }>('SELECT COUNT(*) AS n FROM talepler WHERE plan_id = ?', plan)!.n, 0); // kabulden önce ziyaret yok
  pl.planYanitla(t, plan, true);
  const ziyaretler = tek<{ n: number }>("SELECT COUNT(*) AS n FROM talepler WHERE plan_id = ? AND durum = 'atandi'", plan)!.n;
  assert.equal(ziyaretler, 1); // 2 gün sonrası açıldı, 9 gün sonrası henüz değil
  const z = tek<{ id: number }>('SELECT id FROM talepler WHERE plan_id = ?', plan)!.id;
  assert.equal(p.odemeGetir(z)!.durum, 'emanette');
  // Bir hafta sonra işleyince sıradaki ziyaret açılır; duraklatılmışken açılmaz
  pl.planDegistir(m, 'musteri', plan, 'duraklat');
  assert.equal(pl.planlariIsle(new Date(Date.now() + 7 * 86_400_000)), 0);
  hataBekle(() => pl.planDegistir(t, 'temizlikci', plan, 'devam'), /yalnız müşteri/);
  pl.planDegistir(m, 'musteri', plan, 'bitir');
  hataBekle(() => pl.planDegistir(m, 'musteri', plan, 'bitir'), /zaten/);
});

test('aktarım: IBAN doğrulama, hak edişlerin bir kez aktarılması', () => {
  hataBekle(() => hk.ibanDuzelt('TR00 1234'), /26 karakter/);
  hataBekle(() => hk.ibanDuzelt('TR000001000000000000000123'), /geçerli/);
  const { m, t, id } = atanmisIs(gunSonra(3));
  const bitis = new Date(metindenAn(p.talepGetir(id)!.baslangic)!.getTime() + 5 * 3_600_000);
  p.isiTamamla(t, id, bitis);
  p.isiOnayla(m, id, bitis);
  const net = p.odemeGetir(id)!.temizlikci_net;
  const yonetici = kayitOl({ eposta: eposta(), sifre: 'deneme1234', ad: 'Yönetici', telefon: '05000000000', rol: 'yonetici' });
  hataBekle(() => hk.aktarimKaydet(yonetici, t, net, ''), /IBAN/);
  // Sağlaması tutan test IBAN'ı
  const bban = '0006100519786457841326';
  const sayi = (bban + 'TR00').replace(/[A-Z]/g, (h) => String(h.charCodeAt(0) - 55));
  let k = 0;
  for (const r of sayi) k = (k * 10 + Number(r)) % 97;
  hk.odemeBilgisiKaydet(t, `TR${String(98 - k).padStart(2, '0')} ${bban}`, 'Fatma Yıldız');
  hataBekle(() => hk.aktarimKaydet(yonetici, t, net + 1, ''), /değişti/);
  hk.aktarimKaydet(yonetici, t, net, 'FAST-1');
  assert.equal(p.temizlikciKazanci(t).aktarilacak, 0);
  assert.equal(p.temizlikciKazanci(t).aktarilan, net);
  hataBekle(() => hk.aktarimKaydet(yonetici, t, 0, ''), /aktarılacak/);
});

test('fotoğraf: yetkisiz kişi göremez, değerlendirme fotoğrafı herkese açık', () => {
  const { m, t, id } = atanmisIs(gunSonra(3));
  const b = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
  f.kaydet(id, t, 'once', [b]);
  f.kaydet(id, m, 'yorum', [b]);
  const [once, yorum] = f.talepFotolari(id).sort((a, c) => a.id - c.id);
  const yabanci = musteri();
  assert.ok(f.fotoOku(once!.dosya, { id: m, rol: 'musteri' }));
  assert.ok(f.fotoOku(once!.dosya, { id: t, rol: 'temizlikci' }));
  assert.equal(f.fotoOku(once!.dosya, { id: yabanci, rol: 'musteri' }), null);
  assert.equal(f.fotoOku(once!.dosya, null), null);
  assert.ok(f.fotoOku(yorum!.dosya, null));
  assert.equal(f.fotoOku('../veri/piril.db', { id: m, rol: 'musteri' }), null);
  hataBekle(() => f.fotoSil(yabanci, once!.id), /bulunamadı/);
  f.fotoSil(t, once!.id);
});

test('bildirimler: teklif gelince müşteriye, kabul edilince temizlikçiye', async () => {
  const b = await import('../src/lib/bildirim.ts');
  const { m, t } = atanmisIs(gunSonra(3));
  assert.ok(b.bildirimListesi(m).some((x) => /teklif verdi/.test(x.metin)));
  assert.ok(b.bildirimListesi(t).some((x) => /kabul edildi/.test(x.metin)));
  const ilk = b.bildirimListesi(m)[0]!;
  assert.equal(b.bildirimAc(t, ilk.id), null); // başkasının bildirimi
  assert.match(b.bildirimAc(m, ilk.id)!, /^\/musteri\/talep\//);
});
