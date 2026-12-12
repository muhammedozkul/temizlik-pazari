// Pazar yerinin iş kuralları: talep → teklif → ödeme (emanet) → iş → onay → puan.
// Her durum değişikliği "şu durumdaysa şuna geç" koşuluyla yazılır; iki sekmeden aynı anda basılan
// düğme ikinci kez etki etmez. Yetki her fonksiyonun içinde, sahiplik koşuluyla denetlenir.
import { randomBytes } from 'node:crypto';
import { ayar, calistir, hepsi, islem, tek } from './db.ts';
import { bildir, yoneticilereBildir } from './bildirim.ts';
import { KullaniciHatasi } from './hata.ts';
import { HIZMETLER, KONTROL_LISTESI, KURAL, hizmetMi, kontrolMaddesiMi, type Hizmet, type TalepDurumu } from './ortak.ts';
import { komisyonHesapla, tlYaz } from './para.ts';
import { metindenAn, saatEkle, simdiMetin, tarihYaz } from './zaman.ts';

export type Talep = {
  id: number; musteri_id: number; hizmet: Hizmet; ilce_id: number; adres: string; oda_sayisi: number; metrekare: number;
  baslangic: string; sure_saat: number; liste: string; notlar: string; durum: TalepDurumu; secilen_teklif: number | null;
  sorun_notu: string | null; olusturma: string; guncelleme: string; plan_id: number | null; anlik: number;
  il: string; ilce: string; musteri_ad: string; teklif_sayisi: number;
  temizlikci_id: number | null; temizlikci_ad: string | null; tutar: number | null;
};

export type Teklif = {
  id: number; talep_id: number; temizlikci_id: number; tutar: number; mesaj: string;
  durum: 'bekliyor' | 'kabul' | 'reddedildi' | 'geri_cekildi'; olusturma: string;
  temizlikci_ad: string; ortalama: number | null; puan_sayisi: number; is_sayisi: number; deneyim_yil: number;
};

export type Odeme = {
  id: number; talep_id: number; tutar: number; komisyon_binde: number; komisyon: number; temizlikci_net: number;
  durum: 'emanette' | 'serbest' | 'iade'; referans: string; odeme_tarihi: string; sonuc_tarihi: string | null;
  iade_tutari: number; iptal_ucreti: number; aktarim_id: number | null;
};

/** Temizlikçinin hak ettiği net: onaylanan iş ya da geç iptal ücreti. Kasa ve aktarım hesapları bunu kullanır. */
export const HAKEDIS_KOSULU = "(o.durum = 'serbest' OR (o.durum = 'iade' AND o.iptal_ucreti > 0))";
export const gecIptalYuzde = (): number => Number(ayar('gec_iptal_yuzde') ?? 30);
const hizmetAd = (h: string) => (hizmetMi(h) ? HIZMETLER[h].ad : h);

const talepSql = (ekSutun = '') => `
  SELECT t.*,${ekSutun} i.il, i.ad AS ilce, m.ad AS musteri_ad,
    (SELECT COUNT(*) FROM teklifler x WHERE x.talep_id = t.id AND x.durum IN ('bekliyor', 'kabul')) AS teklif_sayisi,
    s.temizlikci_id, tk.ad AS temizlikci_ad, s.tutar
  FROM talepler t
  JOIN ilceler i ON i.id = t.ilce_id
  JOIN kullanicilar m ON m.id = t.musteri_id
  LEFT JOIN teklifler s ON s.id = t.secilen_teklif
  LEFT JOIN kullanicilar tk ON tk.id = s.temizlikci_id`;
const TALEP_SQL = talepSql();

const PUAN_ALT_SORGU = `
  (SELECT ROUND(AVG(puan), 1) FROM puanlar p WHERE p.alan_id = k.id) AS ortalama,
  (SELECT COUNT(*) FROM puanlar p WHERE p.alan_id = k.id) AS puan_sayisi,
  (SELECT COUNT(*) FROM teklifler y JOIN talepler z ON z.secilen_teklif = y.id
     WHERE y.temizlikci_id = k.id AND z.durum = 'onaylandi') AS is_sayisi`;

export const komisyonBinde = (): number => Number(ayar('komisyon_binde') ?? 150);

// ---------- Müşteri: talep ----------

export type TalepGirdisi = {
  hizmet: string; ilceId: number; adres: string; odaSayisi: number; metrekare: number;
  tarih: string; saat: string; sureSaat: number; liste: string[]; notlar: string;
};

export function talepOlustur(musteriId: number, g: TalepGirdisi, simdi = new Date()): number {
  if (!hizmetMi(g.hizmet)) throw new KullaniciHatasi('Bir hizmet türü seç.', 'hizmet');
  if (!tek('SELECT 1 FROM ilceler WHERE id = ?', g.ilceId)) throw new KullaniciHatasi('İlçeyi seç.', 'ilce');
  const adres = g.adres.trim();
  if (adres.length < 10 || adres.length > 300) throw new KullaniciHatasi('Açık adresi yaz (mahalle, sokak, bina, daire).', 'adres');
  if (!Number.isInteger(g.odaSayisi) || g.odaSayisi < 1 || g.odaSayisi > 15) throw new KullaniciHatasi('Oda sayısı 1 ile 15 arasında olmalı.', 'oda');
  if (!Number.isInteger(g.metrekare) || g.metrekare < 10 || g.metrekare > 2000) throw new KullaniciHatasi('Metrekare 10 ile 2000 arasında olmalı.', 'metrekare');
  const { en, cok } = KURAL.sureSaat;
  if (!Number.isInteger(g.sureSaat) || g.sureSaat < en || g.sureSaat > cok) throw new KullaniciHatasi(`Süre ${en}–${cok} saat arasında olmalı.`, 'sure');

  const baslangic = `${g.tarih} ${g.saat}`;
  const an = metindenAn(baslangic);
  if (!an) throw new KullaniciHatasi('Geçerli bir tarih ve saat seç.', 'tarih');
  const saat = Number(g.saat.slice(0, 2));
  if (saat < 7 || saat > 20) throw new KullaniciHatasi('Temizlik 07:00 ile 20:00 arasında başlayabilir.', 'saat');
  if (an.getTime() < simdi.getTime() + KURAL.enErkenSaat * 3_600_000) {
    throw new KullaniciHatasi(`Temizlikçilerin teklif verebilmesi için en az ${KURAL.enErkenSaat} saat sonrası bir zaman seç.`, 'tarih');
  }
  if (an.getTime() > simdi.getTime() + KURAL.enGecGun * 86_400_000) throw new KullaniciHatasi(`En çok ${KURAL.enGecGun} gün sonrası için talep açabilirsin.`, 'tarih');

  const liste = [...new Set(g.liste.filter(kontrolMaddesiMi))];
  const notlar = g.notlar.trim().slice(0, 1000);
  const acikSayisi = tek<{ n: number }>("SELECT COUNT(*) AS n FROM talepler WHERE musteri_id = ? AND durum = 'acik'", musteriId)!.n;
  if (acikSayisi >= 5) throw new KullaniciHatasi('Aynı anda en çok 5 açık talebin olabilir. Önce birini sonuçlandır ya da iptal et.');

  const s = simdiMetin(simdi);
  return islem(() => {
    const id = Number(
      calistir(
        `INSERT INTO talepler (musteri_id, hizmet, ilce_id, adres, oda_sayisi, metrekare, baslangic, sure_saat, liste, notlar, olusturma, guncelleme)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        musteriId, g.hizmet, g.ilceId, adres, g.odaSayisi, g.metrekare, baslangic, g.sureSaat, liste.join(','), notlar, s, s,
      ).lastInsertRowid,
    );
    // Bölgesinde bu hizmeti veren onaylı temizlikçilere tek, birikmeyen bir haber.
    const ilce = tek<{ ad: string }>('SELECT ad FROM ilceler WHERE id = ?', g.ilceId)!.ad;
    for (const { kullanici_id } of hepsi<{ kullanici_id: number }>(
      `SELECT p.kullanici_id FROM temizlikci_profilleri p JOIN kullanicilar k ON k.id = p.kullanici_id
       JOIN temizlikci_ilceleri ti ON ti.kullanici_id = p.kullanici_id AND ti.ilce_id = ?
       WHERE p.onay = 'onayli' AND k.durum = 'aktif' AND instr(',' || p.hizmetler || ',', ?) > 0`,
      g.ilceId, `,${g.hizmet},`,
    )) {
      bildir(kullanici_id, `Bölgende yeni talep: ${hizmetAd(g.hizmet)}, ${ilce} · ${tarihYaz(baslangic, true)}`, `/temizlikci/talep/${id}`, 'pano', simdi);
    }
    return id;
  });
}

export const talepGetir = (id: number) => tek<Talep>(`${TALEP_SQL} WHERE t.id = ?`, id);

export const musteriTalepleri = (musteriId: number) =>
  hepsi<Talep>(
    `${TALEP_SQL} WHERE t.musteri_id = ?
     ORDER BY CASE t.durum WHEN 'tamamlandi' THEN 0 WHEN 'sorunlu' THEN 1 WHEN 'acik' THEN 2 WHEN 'atandi' THEN 3 ELSE 4 END, t.baslangic DESC`,
    musteriId,
  );

/** Müşterinin talebi; başkasının talebi "yok" sayılır (varlığı bile sızmaz). */
export function musterininTalebi(musteriId: number, talepId: number): Talep {
  const t = talepGetir(talepId);
  if (!t || t.musteri_id !== musteriId) throw new KullaniciHatasi('Bu talep bulunamadı.');
  return t;
}

/** Atanmış işi şimdi iptal etmenin bedeli: başlangıca 24 saatten az kaldıysa geç iptal ücreti kesilir. */
export function iptalHesabi(t: Pick<Talep, 'durum' | 'baslangic'>, tutar: number, simdi = new Date()) {
  const kalanSaat = (metindenAn(t.baslangic)!.getTime() - simdi.getTime()) / 3_600_000;
  const gec = t.durum === 'atandi' && kalanSaat <= KURAL.ucretsizIptalSaat;
  const ucret = gec ? Math.floor((tutar * gecIptalYuzde()) / 100) : 0;
  return { mumkun: t.durum === 'acik' || (t.durum === 'atandi' && kalanSaat > 0), gec, ucret, iade: tutar - ucret, kalanSaat };
}

export function talepIptal(musteriId: number, talepId: number, simdi = new Date(), gecUcretiKabul = false): 'iptal' | 'iade' | 'gec' {
  return islem(() => {
    const t = musterininTalebi(musteriId, talepId);
    const s = simdiMetin(simdi);
    if (t.durum === 'acik') {
      calistir("UPDATE talepler SET durum = 'iptal', guncelleme = ? WHERE id = ? AND durum = 'acik'", s, t.id);
      calistir("UPDATE teklifler SET durum = 'reddedildi' WHERE talep_id = ? AND durum = 'bekliyor'", t.id);
      return 'iptal';
    }
    if (t.durum === 'atandi') {
      const o = odemeGetir(t.id)!;
      const h = iptalHesabi(t, o.tutar, simdi);
      if (!h.mumkun) throw new KullaniciHatasi('İş başladı; artık iptal edilemez. Bir sorun varsa iş bitince bildir.');
      if (h.gec && !gecUcretiKabul) throw new KullaniciHatasi(`Başlangıca ${KURAL.ucretsizIptalSaat} saatten az kaldı. İptal için ${tlYaz(h.ucret)} geç iptal ücretini onaylaman gerekiyor.`, 'gec_onay');
      calistir("UPDATE talepler SET durum = 'iptal', guncelleme = ? WHERE id = ? AND durum = 'atandi'", s, t.id);
      if (h.gec) {
        // Ücret temizlikçinin zararını karşılar; komisyon ücretin üzerinden alınır.
        const { komisyon, net } = komisyonHesapla(h.ucret, o.komisyon_binde);
        calistir(
          "UPDATE odemeler SET durum = 'iade', iade_tutari = ?, iptal_ucreti = ?, komisyon = ?, temizlikci_net = ?, sonuc_tarihi = ? WHERE id = ? AND durum = 'emanette'",
          h.iade, h.ucret, komisyon, net, s, o.id,
        );
        bildir(t.temizlikci_id!, `${tarihYaz(t.baslangic, true)} işi son anda iptal edildi. Geç iptal ücretinden payın: ${tlYaz(net)}.`, `/temizlikci/talep/${t.id}`, null, simdi);
      } else {
        calistir("UPDATE odemeler SET durum = 'iade', iade_tutari = tutar, sonuc_tarihi = ? WHERE id = ? AND durum = 'emanette'", s, o.id);
        bildir(t.temizlikci_id!, `${tarihYaz(t.baslangic, true)} işi müşteri tarafından iptal edildi.`, `/temizlikci/talep/${t.id}`, null, simdi);
      }
      return h.gec ? 'gec' : 'iade';
    }
    throw new KullaniciHatasi('Bu talep artık iptal edilemez.');
  });
}

// ---------- Teklifler ----------

export const talepTeklifleri = (talepId: number) =>
  hepsi<Teklif>(
    `SELECT x.*, k.ad AS temizlikci_ad, p.deneyim_yil, ${PUAN_ALT_SORGU}
     FROM teklifler x JOIN kullanicilar k ON k.id = x.temizlikci_id JOIN temizlikci_profilleri p ON p.kullanici_id = k.id
     WHERE x.talep_id = ? ORDER BY x.durum = 'kabul' DESC, x.durum = 'bekliyor' DESC, x.tutar`,
    talepId,
  );

function temizlikciTeklifVerebilirMi(temizlikciId: number): void {
  const p = tek<{ onay: string; durum: string }>(
    'SELECT p.onay, k.durum FROM temizlikci_profilleri p JOIN kullanicilar k ON k.id = p.kullanici_id WHERE p.kullanici_id = ?',
    temizlikciId,
  );
  if (!p || p.durum !== 'aktif') throw new KullaniciHatasi('Hesabın teklif vermeye uygun değil.');
  if (p.onay !== 'onayli') throw new KullaniciHatasi('Profilin onaylanınca teklif verebilirsin.');
}

export function teklifVer(temizlikciId: number, talepId: number, tutar: number, mesajHam: string, simdi = new Date()): void {
  const { en, cok } = KURAL.tutarTl;
  if (!Number.isInteger(tutar) || tutar < en * 100 || tutar > cok * 100) {
    throw new KullaniciHatasi(`Teklif ${en} ile ${cok.toLocaleString('tr-TR')} TL arasında olmalı.`, 'tutar');
  }
  const mesaj = mesajHam.trim().slice(0, 500);
  islem(() => {
    temizlikciTeklifVerebilirMi(temizlikciId);
    const t = talepGetir(talepId);
    if (!t || t.durum !== 'acik') throw new KullaniciHatasi('Bu talep artık teklif almıyor.');
    if (t.baslangic <= simdiMetin(simdi)) throw new KullaniciHatasi('Bu talebin zamanı geçti.');
    if (!tek('SELECT 1 FROM temizlikci_ilceleri WHERE kullanici_id = ? AND ilce_id = ?', temizlikciId, t.ilce_id)) {
      throw new KullaniciHatasi('Bu ilçe hizmet bölgende değil. Profilinden bölge ekleyebilirsin.');
    }
    const { hizmetler } = tek<{ hizmetler: string }>('SELECT hizmetler FROM temizlikci_profilleri WHERE kullanici_id = ?', temizlikciId)!;
    if (!hizmetler.split(',').includes(t.hizmet)) throw new KullaniciHatasi('Bu hizmet türü profilinde yok. Profilinden ekleyebilirsin.');
    const onceki = tek<{ id: number; durum: string }>('SELECT id, durum FROM teklifler WHERE talep_id = ? AND temizlikci_id = ?', talepId, temizlikciId);
    if (onceki && onceki.durum !== 'bekliyor' && onceki.durum !== 'geri_cekildi') throw new KullaniciHatasi('Bu teklif artık değiştirilemez.');
    if (onceki) {
      calistir("UPDATE teklifler SET tutar = ?, mesaj = ?, durum = 'bekliyor', olusturma = ? WHERE id = ?", tutar, mesaj, simdiMetin(simdi), onceki.id);
    } else {
      calistir('INSERT INTO teklifler (talep_id, temizlikci_id, tutar, mesaj, olusturma) VALUES (?, ?, ?, ?, ?)', talepId, temizlikciId, tutar, mesaj, simdiMetin(simdi));
    }
    const ad = tek<{ ad: string }>('SELECT ad FROM kullanicilar WHERE id = ?', temizlikciId)!.ad;
    bildir(t.musteri_id, `${ad} ${hizmetAd(t.hizmet).toLocaleLowerCase('tr')} talebine ${tlYaz(tutar)} teklif verdi.`, `/musteri/talep/${t.id}`, `teklif-${t.id}`, simdi);
  });
}

export function teklifGeriCek(temizlikciId: number, talepId: number): void {
  const r = calistir(
    "UPDATE teklifler SET durum = 'geri_cekildi' WHERE talep_id = ? AND temizlikci_id = ? AND durum = 'bekliyor'",
    talepId, temizlikciId,
  );
  if (r.changes === 0) throw new KullaniciHatasi('Geri çekilecek bekleyen bir teklifin yok.');
}

/**
 * Müşteri teklifi seçer ve öder. Test ödemesi: gerçek para hareketi yok, ödeme kaydı "emanette" açılır.
 * Yayında burada ödeme sağlayıcısının (alt üye işyeri / pazar yeri modeli) onayı beklenir.
 */
export function teklifKabulVeOde(musteriId: number, teklifId: number, simdi = new Date(), anlik = false): Odeme {
  return islem(() => {
    const x = tek<{ talep_id: number; temizlikci_id: number; tutar: number; durum: string }>('SELECT * FROM teklifler WHERE id = ?', teklifId);
    if (!x) throw new KullaniciHatasi('Teklif bulunamadı.');
    const t = musterininTalebi(musteriId, x.talep_id);
    if (t.durum !== 'acik') throw new KullaniciHatasi('Bu talep için zaten bir temizlikçi seçilmiş.');
    if (x.durum !== 'bekliyor') throw new KullaniciHatasi('Bu teklif artık geçerli değil.');
    if (t.baslangic <= simdiMetin(simdi)) throw new KullaniciHatasi('Talebin zamanı geçti; yeni bir tarihle talep aç.');
    const aktif = tek("SELECT 1 FROM kullanicilar k JOIN temizlikci_profilleri p ON p.kullanici_id = k.id WHERE k.id = ? AND k.durum = 'aktif' AND p.onay = 'onayli'", x.temizlikci_id);
    if (!aktif) throw new KullaniciHatasi('Bu temizlikçi şu an iş alamıyor. Başka bir teklif seç.');
    if (cakisanIs(x.temizlikci_id, t.baslangic, t.sure_saat)) throw new KullaniciHatasi('Bu temizlikçi o saatte başka bir işe atandı. Başka bir teklif seç.');

    const s = simdiMetin(simdi);
    calistir("UPDATE teklifler SET durum = 'kabul' WHERE id = ?", teklifId);
    const digerleri = hepsi<{ temizlikci_id: number }>("SELECT temizlikci_id FROM teklifler WHERE talep_id = ? AND id <> ? AND durum = 'bekliyor'", t.id, teklifId);
    calistir("UPDATE teklifler SET durum = 'reddedildi' WHERE talep_id = ? AND id <> ? AND durum = 'bekliyor'", t.id, teklifId);
    calistir("UPDATE talepler SET durum = 'atandi', secilen_teklif = ?, anlik = ?, guncelleme = ? WHERE id = ?", teklifId, anlik ? 1 : 0, s, t.id);
    bildir(x.temizlikci_id, `${anlik ? 'Anında rezervasyon' : 'Teklifin kabul edildi'}: ${hizmetAd(t.hizmet)}, ${t.ilce} · ${tarihYaz(t.baslangic, true)}. Ödeme emanette.`, `/temizlikci/talep/${t.id}`, null, simdi);
    for (const d of digerleri) bildir(d.temizlikci_id, `${t.ilce} talebi için başka bir teklif seçildi.`, `/temizlikci/talep/${t.id}`, null, simdi);
    odemeAc(t.id, x.tutar, s);
    return odemeGetir(t.id)!;
  });
}

/** Test ödemesi: para emanete alınır, komisyon oranı o anki ayardan dondurulur. */
export function odemeAc(talepId: number, tutar: number, s: string): void {
  const binde = komisyonBinde();
  const { komisyon, net } = komisyonHesapla(tutar, binde);
  const referans = `PRL-${randomBytes(4).toString('hex').toUpperCase()}`;
  calistir(
    'INSERT INTO odemeler (talep_id, tutar, komisyon_binde, komisyon, temizlikci_net, referans, odeme_tarihi) VALUES (?, ?, ?, ?, ?, ?, ?)',
    talepId, tutar, binde, komisyon, net, referans, s,
  );
}

export const odemeGetir = (talepId: number) => tek<Odeme>('SELECT * FROM odemeler WHERE talep_id = ?', talepId);

// ---------- İşin yürütülmesi ----------

/** Temizlikçiye atanmış talep; başkasının işi "yok" sayılır. */
export function temizlikcininIsi(temizlikciId: number, talepId: number): Talep {
  const t = talepGetir(talepId);
  if (!t || t.temizlikci_id !== temizlikciId) throw new KullaniciHatasi('Bu iş bulunamadı.');
  return t;
}

export function isiTamamla(temizlikciId: number, talepId: number, simdi = new Date()): void {
  islem(() => {
    const t = temizlikcininIsi(temizlikciId, talepId);
    if (t.durum !== 'atandi') throw new KullaniciHatasi('Bu iş zaten işaretlenmiş.');
    const enErken = metindenAn(t.baslangic)!.getTime() + KURAL.bitirmePayDk * 60_000;
    if (simdi.getTime() < enErken) throw new KullaniciHatasi('İş başlamadan "tamamlandı" diyemezsin.');
    calistir("UPDATE talepler SET durum = 'tamamlandi', guncelleme = ? WHERE id = ? AND durum = 'atandi'", simdiMetin(simdi), t.id);
    bildir(t.musteri_id, `${t.temizlikci_ad} işi bitirdi. Kontrol edip onayla; ${OTOMATIK_ONAY_SAAT} saat içinde yanıt vermezsen iş onaylanmış sayılır.`, `/musteri/talep/${t.id}`, null, simdi);
  });
}

/** Müşteri onaylar: emanetteki para serbest kalır (temizlikçiye net, platforma komisyon). */
export function isiOnayla(musteriId: number, talepId: number, simdi = new Date()): void {
  islem(() => {
    const t = musterininTalebi(musteriId, talepId);
    if (t.durum !== 'tamamlandi') throw new KullaniciHatasi('Bu iş onay beklemiyor.');
    serbestBirak(t.id, simdiMetin(simdi));
  });
}

function serbestBirak(talepId: number, s: string, otomatik = false): void {
  calistir("UPDATE talepler SET durum = 'onaylandi', guncelleme = ? WHERE id = ?", s, talepId);
  calistir("UPDATE odemeler SET durum = 'serbest', sonuc_tarihi = ? WHERE talep_id = ? AND durum = 'emanette'", s, talepId);
  const t = talepGetir(talepId)!;
  const o = odemeGetir(talepId);
  if (t.temizlikci_id && o) {
    bildir(t.temizlikci_id, `${otomatik ? 'Süre dolduğu için iş onaylandı' : `${t.musteri_ad} işi onayladı`}. Hak edişin: ${tlYaz(o.temizlikci_net)}.`, `/temizlikci/talep/${talepId}`, null, metindenAn(s) ?? new Date());
  }
}

export function sorunBildir(musteriId: number, talepId: number, notHam: string, simdi = new Date()): void {
  const not = notHam.trim();
  if (not.length < 10) throw new KullaniciHatasi('Ne olduğunu birkaç cümleyle anlat (en az 10 harf).', 'sorun');
  islem(() => {
    const t = musterininTalebi(musteriId, talepId);
    if (t.durum !== 'tamamlandi') throw new KullaniciHatasi('Sorun yalnız onay bekleyen bir iş için bildirilebilir.');
    calistir("UPDATE talepler SET durum = 'sorunlu', sorun_notu = ?, guncelleme = ? WHERE id = ?", not.slice(0, 1000), simdiMetin(simdi), t.id);
    yoneticilereBildir(`Sorun bildirildi: talep #${t.id} (${t.musteri_ad} · ${t.temizlikci_ad}).`, '/yonetim/talepler?durum=sorunlu', null, simdi);
    if (t.temizlikci_id) bildir(t.temizlikci_id, `${t.musteri_ad} bu işte bir sorun bildirdi. Pırıl ekibi inceleyip karar verecek.`, `/temizlikci/talep/${t.id}`, null, simdi);
  });
}

/** Müşteri 48 saat içinde ne onaylar ne sorun bildirirse ödeme kendiliğinden temizlikçiye geçer. */
export const OTOMATIK_ONAY_SAAT = 48;
export function sureliOnaylar(simdi = new Date()): number {
  const sinir = simdiMetin(new Date(simdi.getTime() - OTOMATIK_ONAY_SAAT * 3_600_000));
  return islem(() => {
    const bekleyen = hepsi<{ id: number }>("SELECT id FROM talepler WHERE durum = 'tamamlandi' AND guncelleme <= ?", sinir);
    for (const { id } of bekleyen) serbestBirak(id, simdiMetin(simdi), true);
    return bekleyen.length;
  });
}

// ---------- Puanlar ----------

export type PuanGirdisi = { puan: number; ozen?: number; dakiklik?: number; iletisim?: number; yorum: string };

export function puanVer(verenId: number, talepId: number, g: PuanGirdisi, simdi = new Date()): void {
  const t = talepGetir(talepId);
  if (!t || t.durum !== 'onaylandi') throw new KullaniciHatasi('Yalnız tamamlanıp onaylanan işler değerlendirilebilir.');
  const musteriMi = t.musteri_id === verenId;
  if (!musteriMi && t.temizlikci_id !== verenId) throw new KullaniciHatasi('Bu iş bulunamadı.');
  const gecerli = (n: number | undefined) => n !== undefined && Number.isInteger(n) && n >= 1 && n <= 5;
  let puan = g.puan;
  if (musteriMi) {
    if (![g.ozen, g.dakiklik, g.iletisim].every(gecerli)) throw new KullaniciHatasi('Üç başlığın hepsine 1–5 arası yıldız ver.');
    puan = Math.round((g.ozen! + g.dakiklik! + g.iletisim!) / 3); // genel puan üç başlığın ortalaması
  } else if (!gecerli(puan)) throw new KullaniciHatasi('1–5 arası bir puan seç.');
  const alan = musteriMi ? t.temizlikci_id! : t.musteri_id;
  try {
    calistir(
      'INSERT INTO puanlar (talep_id, veren_id, alan_id, puan, ozen, dakiklik, iletisim, yorum, olusturma) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      talepId, verenId, alan, puan, musteriMi ? g.ozen! : null, musteriMi ? g.dakiklik! : null, musteriMi ? g.iletisim! : null,
      g.yorum.trim().slice(0, 600), simdiMetin(simdi),
    );
  } catch {
    throw new KullaniciHatasi('Bu işi zaten değerlendirdin.');
  }
  bildir(alan, `${musteriMi ? t.musteri_ad : t.temizlikci_ad} seni ${puan} yıldızla değerlendirdi.`, musteriMi ? `/temizlikci/talep/${t.id}` : `/musteri/talep/${t.id}`, null, simdi);
}

export const verdigimPuan = (verenId: number, talepId: number) =>
  tek<{ puan: number; yorum: string }>('SELECT puan, yorum FROM puanlar WHERE talep_id = ? AND veren_id = ?', talepId, verenId);

export const aldigiYorumlar = (alanId: number, sinir = 20) =>
  hepsi<{ talep_id: number; puan: number; ozen: number | null; dakiklik: number | null; iletisim: number | null; yorum: string; olusturma: string; veren_ad: string; hizmet: Hizmet }>(
    `SELECT p.*, k.ad AS veren_ad, t.hizmet FROM puanlar p JOIN kullanicilar k ON k.id = p.veren_id JOIN talepler t ON t.id = p.talep_id
     WHERE p.alan_id = ? ORDER BY p.olusturma DESC LIMIT ?`,
    alanId, sinir,
  );

// ---------- Temizlikçi tarafı ----------

export type Profil = {
  kullanici_id: number; ad: string; durum: string; olusturma: string; anlik: number; iban: string | null; hesap_sahibi: string | null;
  hakkinda: string; saat_ucreti: number; deneyim_yil: number; hizmetler: string; onay: 'bekliyor' | 'onayli' | 'reddedildi';
  red_nedeni: string | null; onay_tarihi: string | null;
  ortalama: number | null; puan_sayisi: number; is_sayisi: number;
  ozen: number | null; dakiklik: number | null; iletisim: number | null;
};

export const profilGetir = (id: number) =>
  tek<Profil>(
    `SELECT p.*, k.ad, k.durum, k.olusturma, ${PUAN_ALT_SORGU},
       (SELECT ROUND(AVG(ozen), 1) FROM puanlar p2 WHERE p2.alan_id = k.id) AS ozen,
       (SELECT ROUND(AVG(dakiklik), 1) FROM puanlar p2 WHERE p2.alan_id = k.id) AS dakiklik,
       (SELECT ROUND(AVG(iletisim), 1) FROM puanlar p2 WHERE p2.alan_id = k.id) AS iletisim
     FROM temizlikci_profilleri p JOIN kullanicilar k ON k.id = p.kullanici_id WHERE p.kullanici_id = ?`,
    id,
  );

// SQLite'ın ORDER BY'ı Türkçe alfabeyi bilmez (Ç, Ş, İ sona düşer); ilçeler JavaScript'te Türkçe sıralanır.
const TR = new Intl.Collator('tr');
const ilceSirala = <T extends { il: string; ad: string }>(liste: T[]) => liste.sort((a, b) => TR.compare(a.il, b.il) || TR.compare(a.ad, b.ad));

export const profilIlceleri = (id: number) =>
  ilceSirala(hepsi<{ id: number; il: string; ad: string }>(
    'SELECT i.id, i.il, i.ad FROM temizlikci_ilceleri ti JOIN ilceler i ON i.id = ti.ilce_id WHERE ti.kullanici_id = ?',
    id,
  ));

export function profilKaydet(id: number, g: { hakkinda: string; saatUcreti: number; deneyimYil: number; hizmetler: string[]; ilceler: number[] }): void {
  const hakkinda = g.hakkinda.trim();
  if (hakkinda.length < 30) throw new KullaniciHatasi('Kendini en az birkaç cümleyle anlat (30 harf). Müşteriler buna bakarak seçiyor.', 'hakkinda');
  if (hakkinda.length > 1200) throw new KullaniciHatasi('Tanıtım yazısı en çok 1200 harf olabilir.', 'hakkinda');
  if (!Number.isInteger(g.saatUcreti) || g.saatUcreti < 5_000 || g.saatUcreti > 500_000) throw new KullaniciHatasi('Saat ücreti 50 ile 5.000 TL arasında olmalı.', 'saat_ucreti');
  if (!Number.isInteger(g.deneyimYil) || g.deneyimYil < 0 || g.deneyimYil > 50) throw new KullaniciHatasi('Deneyim 0–50 yıl arasında olmalı.', 'deneyim');
  const hizmetler = [...new Set(g.hizmetler.filter(hizmetMi))];
  if (hizmetler.length === 0) throw new KullaniciHatasi('Verdiğin en az bir hizmeti seç.', 'hizmetler');
  const ilceler = [...new Set(g.ilceler.filter(Number.isInteger))];
  if (ilceler.length === 0) throw new KullaniciHatasi('Çalıştığın en az bir ilçe seç.', 'ilceler');
  if (ilceler.length > 40) throw new KullaniciHatasi('En çok 40 ilçe seçebilirsin.', 'ilceler');
  islem(() => {
    const onceki = tek<{ onay: string }>('SELECT onay FROM temizlikci_profilleri WHERE kullanici_id = ?', id);
    if (!onceki) throw new KullaniciHatasi('Profil bulunamadı.');
    // Reddedilen profil düzeltilince yeniden incelemeye girer.
    const onay = onceki.onay === 'reddedildi' ? 'bekliyor' : onceki.onay;
    calistir(
      'UPDATE temizlikci_profilleri SET hakkinda = ?, saat_ucreti = ?, deneyim_yil = ?, hizmetler = ?, onay = ? WHERE kullanici_id = ?',
      hakkinda, g.saatUcreti, g.deneyimYil, hizmetler.join(','), onay, id,
    );
    calistir('DELETE FROM temizlikci_ilceleri WHERE kullanici_id = ?', id);
    for (const ilce of ilceler) {
      if (!tek('SELECT 1 FROM ilceler WHERE id = ?', ilce)) throw new KullaniciHatasi('Listede olmayan bir ilçe seçildi.', 'ilceler');
      calistir('INSERT INTO temizlikci_ilceleri (kullanici_id, ilce_id) VALUES (?, ?)', id, ilce);
    }
    if (onay === 'bekliyor') {
      const ad = tek<{ ad: string }>('SELECT ad FROM kullanicilar WHERE id = ?', id)!.ad;
      yoneticilereBildir(`${ad} profilini doldurdu, onay bekliyor.`, '/yonetim/temizlikciler', `basvuru-${id}`);
    }
  });
}

/** Temizlikçinin bölgesindeki, teklif alan talepler (adres gizli). */
export const acikTalepler = (temizlikciId: number, simdi = new Date()) =>
  hepsi<Talep & { benim_teklif: number | null; benim_durum: string | null }>(
    `${talepSql(`
       (SELECT tutar FROM teklifler b WHERE b.talep_id = t.id AND b.temizlikci_id = ? AND b.durum = 'bekliyor') AS benim_teklif,
       (SELECT durum FROM teklifler b WHERE b.talep_id = t.id AND b.temizlikci_id = ?) AS benim_durum,`)}
     WHERE t.durum = 'acik' AND t.baslangic > ?
       AND t.ilce_id IN (SELECT ilce_id FROM temizlikci_ilceleri WHERE kullanici_id = ?)
       AND instr(',' || (SELECT hizmetler FROM temizlikci_profilleri WHERE kullanici_id = ?) || ',', ',' || t.hizmet || ',') > 0
     ORDER BY t.baslangic`,
    temizlikciId, temizlikciId, simdiMetin(simdi), temizlikciId, temizlikciId,
  );

export const temizlikciIsleri = (temizlikciId: number) =>
  hepsi<Talep>(
    `${TALEP_SQL} WHERE s.temizlikci_id = ? AND t.secilen_teklif IS NOT NULL
     ORDER BY CASE t.durum WHEN 'atandi' THEN 0 WHEN 'tamamlandi' THEN 1 WHEN 'sorunlu' THEN 2 ELSE 3 END, t.baslangic`,
    temizlikciId,
  );

/**
 * bekleyen: emanette (iş sürüyor) · odenen: hak edilen toplam · aktarilacak: hak edilip henüz bankaya
 * gönderilmemiş · aktarilan: yönetimin kaydettiği banka aktarımları.
 */
export function temizlikciKazanci(temizlikciId: number) {
  const satir = tek<{ bekleyen: number; odenen: number; aktarilacak: number; aktarilan: number; is_sayisi: number }>(
    `SELECT
       COALESCE(SUM(CASE WHEN o.durum = 'emanette' THEN o.temizlikci_net END), 0) AS bekleyen,
       COALESCE(SUM(CASE WHEN ${HAKEDIS_KOSULU} THEN o.temizlikci_net END), 0) AS odenen,
       COALESCE(SUM(CASE WHEN ${HAKEDIS_KOSULU} AND o.aktarim_id IS NULL THEN o.temizlikci_net END), 0) AS aktarilacak,
       COALESCE(SUM(CASE WHEN ${HAKEDIS_KOSULU} AND o.aktarim_id IS NOT NULL THEN o.temizlikci_net END), 0) AS aktarilan,
       COUNT(CASE WHEN o.durum = 'serbest' THEN 1 END) AS is_sayisi
     FROM odemeler o JOIN talepler t ON t.id = o.talep_id JOIN teklifler x ON x.id = t.secilen_teklif
     WHERE x.temizlikci_id = ?`,
    temizlikciId,
  );
  return satir ?? { bekleyen: 0, odenen: 0, aktarilacak: 0, aktarilan: 0, is_sayisi: 0 };
}

export type HakedisSatiri = { talep_id: number; hizmet: Hizmet; baslangic: string; tutar: number; temizlikci_net: number; iptal_ucreti: number; sonuc_tarihi: string | null; aktarim_id: number | null };
export const hakedisler = (temizlikciId: number) =>
  hepsi<HakedisSatiri>(
    `SELECT o.talep_id, t.hizmet, t.baslangic, o.tutar, o.temizlikci_net, o.iptal_ucreti, o.sonuc_tarihi, o.aktarim_id
     FROM odemeler o JOIN talepler t ON t.id = o.talep_id JOIN teklifler x ON x.id = t.secilen_teklif
     WHERE x.temizlikci_id = ? AND ${HAKEDIS_KOSULU} ORDER BY o.sonuc_tarihi DESC LIMIT 100`,
    temizlikciId,
  );

// ---------- Takvim çakışması ve anında rezervasyon ----------

const ARA_PAYI_DK = 60; // iki iş arasında yol payı

/** Temizlikçinin bu zaman aralığına (yol payıyla) değen atanmış bir işi var mı? */
export function cakisanIs(temizlikciId: number, baslangic: string, sureSaat: number, haricTalep = 0): boolean {
  const bas = metindenAn(baslangic)!.getTime();
  const bit = bas + sureSaat * 3_600_000;
  const isler = hepsi<{ baslangic: string; sure_saat: number }>(
    `SELECT t.baslangic, t.sure_saat FROM talepler t JOIN teklifler x ON x.id = t.secilen_teklif
     WHERE x.temizlikci_id = ? AND t.durum IN ('atandi', 'tamamlandi') AND t.id <> ? AND substr(t.baslangic, 1, 10) BETWEEN ? AND ?`,
    temizlikciId, haricTalep, simdiMetin(new Date(bas - 86_400_000)).slice(0, 10), simdiMetin(new Date(bit + 86_400_000)).slice(0, 10),
  );
  return isler.some((i) => {
    const b = metindenAn(i.baslangic)!.getTime();
    const e = b + i.sure_saat * 3_600_000;
    return b < bit + ARA_PAYI_DK * 60_000 && e + ARA_PAYI_DK * 60_000 > bas;
  });
}

export const GUNLER = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'] as const;
/** 'YYYY-AA-GG ...' → 1 (Pazartesi) … 7 (Pazar) */
export const haftaGunu = (metin: string) => ((new Date(`${metin.slice(0, 10)}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;

export type Musaitlik = { gun: number; bas: string; bit: string };
export const musaitlikGetir = (id: number) => hepsi<Musaitlik>('SELECT gun, bas, bit FROM temizlikci_musaitlik WHERE kullanici_id = ? ORDER BY gun', id);

const SAAT = /^([01]\d|2[0-3]):[0-5]\d$/;
export function musaitlikKaydet(id: number, anlik: boolean, gunler: Musaitlik[]): void {
  for (const g of gunler) {
    if (!Number.isInteger(g.gun) || g.gun < 1 || g.gun > 7 || !SAAT.test(g.bas) || !SAAT.test(g.bit)) throw new KullaniciHatasi('Saatleri SS:DD biçiminde seç.', `gun${g.gun}`);
    if (g.bit <= g.bas) throw new KullaniciHatasi(`${GUNLER[g.gun - 1]} için bitiş saati başlangıçtan sonra olmalı.`, `gun${g.gun}`);
  }
  if (anlik && gunler.length === 0) throw new KullaniciHatasi('Anında rezervasyon için en az bir gün ve saat aralığı seç.', 'anlik');
  islem(() => {
    calistir('UPDATE temizlikci_profilleri SET anlik = ? WHERE kullanici_id = ?', anlik ? 1 : 0, id);
    calistir('DELETE FROM temizlikci_musaitlik WHERE kullanici_id = ?', id);
    for (const g of gunler) calistir('INSERT INTO temizlikci_musaitlik (kullanici_id, gun, bas, bit) VALUES (?, ?, ?, ?)', id, g.gun, g.bas, g.bit);
  });
}

export type AnlikAday = { id: number; ad: string; saat_ucreti: number; tutar: number; deneyim_yil: number; ortalama: number | null; puan_sayisi: number; is_sayisi: number };

/** Talebin gün ve saatinde müsait, bölgesinde bu hizmeti veren, anında rezervasyonu açık temizlikçiler. */
export function anlikAdaylar(t: Talep): AnlikAday[] {
  const gun = haftaGunu(t.baslangic);
  const bas = t.baslangic.slice(11);
  const bit = saatEkle(t.baslangic, t.sure_saat);
  const gunAsar = bit.slice(0, 10) !== t.baslangic.slice(0, 10);
  if (gunAsar) return [];
  const adaylar = hepsi<Omit<AnlikAday, 'tutar'>>(
    `SELECT k.id, k.ad, p.saat_ucreti, p.deneyim_yil, ${PUAN_ALT_SORGU}
     FROM temizlikci_profilleri p JOIN kullanicilar k ON k.id = p.kullanici_id
     JOIN temizlikci_musaitlik m ON m.kullanici_id = k.id AND m.gun = ? AND m.bas <= ? AND m.bit >= ?
     WHERE p.anlik = 1 AND p.onay = 'onayli' AND k.durum = 'aktif'
       AND EXISTS (SELECT 1 FROM temizlikci_ilceleri ti WHERE ti.kullanici_id = k.id AND ti.ilce_id = ?)
       AND instr(',' || p.hizmetler || ',', ?) > 0`,
    gun, bas, bit.slice(11), t.ilce_id, `,${t.hizmet},`,
  );
  return adaylar
    .filter((a) => !cakisanIs(a.id, t.baslangic, t.sure_saat))
    .map((a) => ({ ...a, tutar: a.saat_ucreti * t.sure_saat }))
    .sort((a, b) => a.tutar - b.tutar);
}

/** Müşteri teklif beklemeden müsait bir temizlikçiyi liste fiyatıyla (saat ücreti × süre) ayırır ve öder. */
export function anindaAyir(musteriId: number, talepId: number, temizlikciId: number, simdi = new Date()): Odeme {
  return islem(() => {
    const t = musterininTalebi(musteriId, talepId);
    if (t.durum !== 'acik') throw new KullaniciHatasi('Bu talep için zaten bir temizlikçi seçilmiş.');
    if (t.baslangic <= simdiMetin(simdi)) throw new KullaniciHatasi('Talebin zamanı geçti; yeni bir tarihle talep aç.');
    const aday = anlikAdaylar(t).find((a) => a.id === temizlikciId);
    if (!aday) throw new KullaniciHatasi('Bu temizlikçi o saatte artık müsait değil. Listeden başka birini seç.');
    const onceki = tek<{ id: number }>('SELECT id FROM teklifler WHERE talep_id = ? AND temizlikci_id = ?', talepId, temizlikciId);
    const s = simdiMetin(simdi);
    let teklifId: number;
    if (onceki) {
      calistir("UPDATE teklifler SET tutar = ?, mesaj = 'Anında rezervasyon (liste fiyatı)', durum = 'bekliyor', olusturma = ? WHERE id = ?", aday.tutar, s, onceki.id);
      teklifId = onceki.id;
    } else {
      teklifId = Number(calistir("INSERT INTO teklifler (talep_id, temizlikci_id, tutar, mesaj, olusturma) VALUES (?, ?, ?, 'Anında rezervasyon (liste fiyatı)', ?)", talepId, temizlikciId, aday.tutar, s).lastInsertRowid);
    }
    return teklifKabulVeOde(musteriId, teklifId, simdi, true);
  });
}

// ---------- Hatırlatmalar ----------

/** Başlangıca 24 saat kalan işler için iki tarafa bir kez hatırlatma. */
export function hatirlatmalar(simdi = new Date()): number {
  const sinir = simdiMetin(new Date(simdi.getTime() + 24 * 3_600_000));
  const isler = hepsi<Talep>(`${TALEP_SQL} WHERE t.durum = 'atandi' AND t.hatirlatma = 0 AND t.baslangic <= ? AND t.baslangic > ?`, sinir, simdiMetin(simdi));
  for (const t of isler) {
    calistir('UPDATE talepler SET hatirlatma = 1 WHERE id = ?', t.id);
    bildir(t.musteri_id, `Hatırlatma: ${t.temizlikci_ad} ${tarihYaz(t.baslangic)} geliyor.`, `/musteri/talep/${t.id}`, null, simdi);
    if (t.temizlikci_id) bildir(t.temizlikci_id, `Hatırlatma: ${tarihYaz(t.baslangic)} ${t.ilce} işin var.`, `/temizlikci/talep/${t.id}`, null, simdi);
  }
  return isler.length;
}

export const ilceListesi = () => ilceSirala(hepsi<{ id: number; il: string; ad: string }>('SELECT * FROM ilceler'));

export const hizmetAdi = (h: string) => (hizmetMi(h) ? HIZMETLER[h].ad : h);
export const kontrolAdi = (k: string) => (kontrolMaddesiMi(k) ? KONTROL_LISTESI[k] : k);
export { saatEkle };
