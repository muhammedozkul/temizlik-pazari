// Düzenli temizlik: müşteri onayladığı bir işten sonra aynı temizlikçiyle tekrar eden bir plan önerir,
// temizlikçi kabul eder. Sistem her ziyareti bir hafta önceden ayrı bir iş olarak açar ve test ödemesini
// emanete alır (yayında: kayıtlı karttan çekim). Her ziyaret normal iş gibi tamamlanır, onaylanır, iptal edilir.
import { calistir, hepsi, islem, tek } from './db.ts';
import { bildir } from './bildirim.ts';
import { KullaniciHatasi } from './hata.ts';
import { HIZMETLER, hizmetMi, type Hizmet } from './ortak.ts';
import type { Rol } from './oturum.ts';
import { cakisanIs, musterininTalebi, odemeAc, odemeGetir } from './pazar.ts';
import { tlYaz } from './para.ts';
import { metindenAn, simdiMetin, tarihYaz } from './zaman.ts';

export const SIKLIKLAR = {
  haftalik: { ad: 'Her hafta', gun: 7 },
  iki_hafta: { ad: 'İki haftada bir', gun: 14 },
  aylik: { ad: 'Dört haftada bir', gun: 28 },
} as const;
export type Siklik = keyof typeof SIKLIKLAR;
export const siklikMi = (x: string): x is Siklik => Object.hasOwn(SIKLIKLAR, x);

export const PLAN_DURUMLARI = {
  bekliyor: { ad: 'Temizlikçinin yanıtı bekleniyor', ton: 'sari' },
  aktif: { ad: 'Aktif', ton: 'yesil' },
  duraklatildi: { ad: 'Duraklatıldı', ton: 'notr' },
  bitti: { ad: 'Sona erdi', ton: 'notr' },
  reddedildi: { ad: 'Kabul edilmedi', ton: 'kirmizi' },
} as const;
export type PlanDurumu = keyof typeof PLAN_DURUMLARI;

export type Plan = {
  id: number; musteri_id: number; temizlikci_id: number; kaynak_talep: number | null; hizmet: Hizmet; ilce_id: number; adres: string;
  oda_sayisi: number; metrekare: number; saat: string; sure_saat: number; liste: string; notlar: string; siklik: Siklik; tutar: number;
  sonraki: string; durum: PlanDurumu; olusturma: string; musteri_ad: string; temizlikci_ad: string; il: string; ilce: string;
  ziyaret_sayisi: number;
};

const PLAN_SQL = `
  SELECT p.*, m.ad AS musteri_ad, t.ad AS temizlikci_ad, i.il, i.ad AS ilce,
    (SELECT COUNT(*) FROM talepler z WHERE z.plan_id = p.id AND z.durum <> 'iptal') AS ziyaret_sayisi
  FROM duzenli_planlar p JOIN kullanicilar m ON m.id = p.musteri_id JOIN kullanicilar t ON t.id = p.temizlikci_id
  JOIN ilceler i ON i.id = p.ilce_id`;

const ONCEDEN_GUN = 7; // ziyaretler bu kadar gün önceden açılır
const gunEkle = (gun: string, n: number) => new Date(Date.parse(`${gun}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const bugun = (simdi: Date) => simdiMetin(simdi).slice(0, 10);
const hizmetAd = (h: string) => (hizmetMi(h) ? HIZMETLER[h].ad : h);

export function planlarim(kullaniciId: number, rol: Rol): Plan[] {
  if (rol === 'yonetici') return hepsi<Plan>(`${PLAN_SQL} ORDER BY p.durum = 'aktif' DESC, p.id DESC LIMIT 200`);
  return hepsi<Plan>(`${PLAN_SQL} WHERE p.${rol === 'musteri' ? 'musteri_id' : 'temizlikci_id'} = ? ORDER BY p.durum = 'bekliyor' DESC, p.durum = 'aktif' DESC, p.id DESC`, kullaniciId);
}

export function planGetir(kullaniciId: number, rol: Rol, planId: number): Plan {
  const p = tek<Plan>(`${PLAN_SQL} WHERE p.id = ?`, planId);
  if (!p || (rol !== 'yonetici' && p.musteri_id !== kullaniciId && p.temizlikci_id !== kullaniciId)) throw new KullaniciHatasi('Plan bulunamadı.');
  return p;
}

/** Müşteri ile temizlikçi arasındaki bitmemiş plan (bir çiftin aynı anda tek planı olur) */
export const ciftinPlani = (musteriId: number, temizlikciId: number) =>
  tek<Plan>(`${PLAN_SQL} WHERE p.musteri_id = ? AND p.temizlikci_id = ? AND p.durum IN ('bekliyor', 'aktif', 'duraklatildi')`, musteriId, temizlikciId);

export function planOner(musteriId: number, talepId: number, siklik: string, ilkGun: string, simdi = new Date()): number {
  if (!siklikMi(siklik)) throw new KullaniciHatasi('Ne sıklıkla gelsin? Birini seç.', 'siklik');
  return islem(() => {
    const t = musterininTalebi(musteriId, talepId);
    if (t.durum !== 'onaylandi' || !t.temizlikci_id || !t.tutar) throw new KullaniciHatasi('Düzenli temizlik, onayladığın bir işten sonra başlatılabilir.');
    if (tek("SELECT 1 FROM duzenli_planlar WHERE musteri_id = ? AND temizlikci_id = ? AND durum IN ('bekliyor', 'aktif', 'duraklatildi')", musteriId, t.temizlikci_id)) {
      throw new KullaniciHatasi(`${t.temizlikci_ad} ile zaten bir düzenli planın var. Planlarım sayfasından yönetebilirsin.`);
    }
    const saat = t.baslangic.slice(11);
    const ilk = metindenAn(`${ilkGun} ${saat}`);
    if (!ilk) throw new KullaniciHatasi('İlk ziyaret için geçerli bir gün seç.', 'ilk_gun');
    if (ilk.getTime() < simdi.getTime() + 24 * 3_600_000) throw new KullaniciHatasi('İlk ziyaret en erken yarından sonraki bir gün olabilir.', 'ilk_gun');
    if (ilk.getTime() > simdi.getTime() + 60 * 86_400_000) throw new KullaniciHatasi('İlk ziyaret en çok 60 gün sonra olabilir.', 'ilk_gun');
    const id = Number(
      calistir(
        `INSERT INTO duzenli_planlar (musteri_id, temizlikci_id, kaynak_talep, hizmet, ilce_id, adres, oda_sayisi, metrekare, saat, sure_saat, liste, notlar, siklik, tutar, sonraki, olusturma)
         SELECT t.musteri_id, ?, t.id, t.hizmet, t.ilce_id, t.adres, t.oda_sayisi, t.metrekare, ?, t.sure_saat, t.liste, t.notlar, ?, ?, ?, ? FROM talepler t WHERE t.id = ?`,
        t.temizlikci_id, saat, siklik, t.tutar, ilkGun, simdiMetin(simdi), t.id,
      ).lastInsertRowid,
    );
    bildir(t.temizlikci_id, `${t.musteri_ad} seninle düzenli temizlik istiyor: ${SIKLIKLAR[siklik].ad.toLocaleLowerCase('tr')}, ziyaret başı ${tlYaz(t.tutar)}.`, '/temizlikci/planlar', null, simdi);
    return id;
  });
}

export function planYanitla(temizlikciId: number, planId: number, kabul: boolean, simdi = new Date()): void {
  islem(() => {
    const p = planGetir(temizlikciId, 'temizlikci', planId);
    if (p.temizlikci_id !== temizlikciId) throw new KullaniciHatasi('Plan bulunamadı.');
    if (p.durum !== 'bekliyor') throw new KullaniciHatasi('Bu plan artık yanıt beklemiyor.');
    calistir('UPDATE duzenli_planlar SET durum = ? WHERE id = ?', kabul ? 'aktif' : 'reddedildi', planId);
    bildir(p.musteri_id, kabul ? `${p.temizlikci_ad} düzenli temizlik planını kabul etti. İlk ziyaret: ${tarihYaz(`${p.sonraki} ${p.saat}`)}.` : `${p.temizlikci_ad} düzenli temizlik planını şu an kabul edemiyor.`, '/musteri/planlar', null, simdi);
    if (kabul) planlariIsle(simdi, planId);
  });
}

export type PlanEylemi = 'duraklat' | 'devam' | 'bitir';
export function planDegistir(kullaniciId: number, rol: Rol, planId: number, eylem: PlanEylemi, simdi = new Date()): void {
  islem(() => {
    const p = planGetir(kullaniciId, rol, planId);
    const musteri = p.musteri_id === kullaniciId;
    if (eylem === 'bitir') {
      if (!['bekliyor', 'aktif', 'duraklatildi'].includes(p.durum)) throw new KullaniciHatasi('Bu plan zaten sona ermiş.');
      calistir("UPDATE duzenli_planlar SET durum = 'bitti' WHERE id = ?", planId);
      const kime = musteri ? p.temizlikci_id : p.musteri_id;
      bildir(kime, `${musteri ? p.musteri_ad : p.temizlikci_ad} düzenli temizlik planını sonlandırdı. Açılmış ziyaretler geçerli.`, musteri ? '/temizlikci/planlar' : '/musteri/planlar', null, simdi);
      return;
    }
    if (!musteri) throw new KullaniciHatasi('Planı yalnız müşteri duraklatabilir.');
    if (eylem === 'duraklat') {
      if (p.durum !== 'aktif') throw new KullaniciHatasi('Yalnız aktif plan duraklatılabilir.');
      calistir("UPDATE duzenli_planlar SET durum = 'duraklatildi' WHERE id = ?", planId);
      bildir(p.temizlikci_id, `${p.musteri_ad} düzenli temizliği duraklattı.`, '/temizlikci/planlar', null, simdi);
    } else {
      if (p.durum !== 'duraklatildi') throw new KullaniciHatasi('Yalnız duraklatılmış plan devam ettirilebilir.');
      let sonraki = p.sonraki;
      const enErken = gunEkle(bugun(simdi), 2);
      while (sonraki < enErken) sonraki = gunEkle(sonraki, SIKLIKLAR[p.siklik].gun);
      calistir("UPDATE duzenli_planlar SET durum = 'aktif', sonraki = ? WHERE id = ?", sonraki, planId);
      bildir(p.temizlikci_id, `${p.musteri_ad} düzenli temizliğe devam ediyor. Sıradaki: ${tarihYaz(`${sonraki} ${p.saat}`)}.`, '/temizlikci/planlar', null, simdi);
      planlariIsle(simdi, planId);
    }
  });
}

/** Aktif planların bir hafta içindeki ziyaretlerini iş olarak açar. Dönen: açılan ziyaret sayısı. */
export function planlariIsle(simdi = new Date(), yalniz?: number): number {
  return islem(() => {
    const sinir = gunEkle(bugun(simdi), ONCEDEN_GUN);
    const planlar = hepsi<Plan>(`${PLAN_SQL} WHERE p.durum = 'aktif' AND p.sonraki <= ?${yalniz ? ' AND p.id = ?' : ''}`, ...(yalniz ? [sinir, yalniz] : [sinir]));
    let acilan = 0;
    for (const p of planlar) {
      const uygun = tek("SELECT 1 FROM kullanicilar k JOIN temizlikci_profilleri tp ON tp.kullanici_id = k.id WHERE k.id = ? AND k.durum = 'aktif' AND tp.onay = 'onayli'", p.temizlikci_id);
      if (!uygun) {
        calistir("UPDATE duzenli_planlar SET durum = 'duraklatildi' WHERE id = ?", p.id);
        bildir(p.musteri_id, `${p.temizlikci_ad} şu an iş alamıyor; düzenli temizlik planın duraklatıldı.`, '/musteri/planlar', null, simdi);
        continue;
      }
      let sonraki = p.sonraki;
      while (sonraki <= sinir) {
        const baslangic = `${sonraki} ${p.saat}`;
        const an = metindenAn(baslangic);
        if (an && an.getTime() > simdi.getTime() + 2 * 3_600_000) {
          if (cakisanIs(p.temizlikci_id, baslangic, p.sure_saat)) {
            bildir(p.musteri_id, `${tarihYaz(baslangic, true)} ziyareti atlandı: ${p.temizlikci_ad} o saatte başka bir işte.`, '/musteri/planlar', null, simdi);
            bildir(p.temizlikci_id, `${tarihYaz(baslangic, true)} düzenli ziyareti başka işinle çakıştığı için açılmadı.`, '/temizlikci/planlar', null, simdi);
          } else {
            ziyaretAc(p, baslangic, simdi);
            acilan++;
          }
        }
        sonraki = gunEkle(sonraki, SIKLIKLAR[p.siklik].gun);
      }
      calistir('UPDATE duzenli_planlar SET sonraki = ? WHERE id = ?', sonraki, p.id);
    }
    return acilan;
  });
}

function ziyaretAc(p: Plan, baslangic: string, simdi: Date): void {
  const s = simdiMetin(simdi);
  const talepId = Number(
    calistir(
      `INSERT INTO talepler (musteri_id, hizmet, ilce_id, adres, oda_sayisi, metrekare, baslangic, sure_saat, liste, notlar, durum, plan_id, olusturma, guncelleme)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'atandi', ?, ?, ?)`,
      p.musteri_id, p.hizmet, p.ilce_id, p.adres, p.oda_sayisi, p.metrekare, baslangic, p.sure_saat, p.liste, p.notlar, p.id, s, s,
    ).lastInsertRowid,
  );
  const teklifId = Number(
    calistir("INSERT INTO teklifler (talep_id, temizlikci_id, tutar, mesaj, durum, olusturma) VALUES (?, ?, ?, 'Düzenli temizlik planı', 'kabul', ?)", talepId, p.temizlikci_id, p.tutar, s).lastInsertRowid,
  );
  calistir('UPDATE talepler SET secilen_teklif = ? WHERE id = ?', teklifId, talepId);
  odemeAc(talepId, p.tutar, s);
  const ref = odemeGetir(talepId)!.referans;
  bildir(p.musteri_id, `Düzenli temizlik: ${tarihYaz(baslangic)} ziyareti açıldı, ${tlYaz(p.tutar)} emanete alındı (${ref}).`, `/musteri/talep/${talepId}`, null, simdi);
  bildir(p.temizlikci_id, `Düzenli işin: ${hizmetAd(p.hizmet)}, ${p.ilce} · ${tarihYaz(baslangic)}.`, `/temizlikci/talep/${talepId}`, null, simdi);
}
