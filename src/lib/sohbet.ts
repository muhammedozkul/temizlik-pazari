// Müşteri ile temizlikçi arasındaki sohbet. Telefon numaraları paylaşılmaz; iletişim platform içinde kalır.
// Mesajdaki telefon, e-posta, IBAN, bağlantı ve "WhatsApp'tan yaz" gibi ifadeler karşı tarafa gizlenerek gider,
// asıl metin yalnız yönetimde görünür ve sohbet işaretlenir. Yönetim her sohbeti okuyabilir.
import { calistir, hepsi, islem, tek } from './db.ts';
import { bildir, yoneticilereBildir } from './bildirim.ts';
import { KullaniciHatasi } from './hata.ts';
import type { Rol } from './oturum.ts';
import { simdiMetin } from './zaman.ts';

export const GIZLI = '[gizlendi]';

const RAKAM_KELIME = '(?:sıfır|sifir|bir|iki|üç|uc|üc|dört|dort|beş|bes|altı|alti|yedi|sekiz|dokuz|on|yirmi|otuz|kırk|kirk|elli|altmış|altmis|yetmiş|yetmis|seksen|doksan|yüz|yuz)';
const DESENLER: RegExp[] = [
  // e-posta (ad@alan.com, "ad at gmail nokta com")
  /[\p{L}\p{N}._%+-]+\s*(?:@|\(at\)|\[at\]|\bat\b)\s*[\p{L}\p{N}-]+\s*(?:\.|\bnokta\b|\bdot\b)\s*(?:com|net|org|tr|io|me)\b/giu,
  /\S+@\S+/gu,
  // bağlantı ve uygulama kullanıcı adları
  /\b(?:https?:\/\/|www\.)\S+/giu,
  /\b[\p{L}\p{N}-]+\.(?:com|net|org|me|io|com\.tr)(?:\/\S*)?/giu,
  /\b(?:wa\.me|t\.me|instagram\.com)\S*/giu,
  /(?:^|\s)@[\p{L}\p{N}._]{3,}/gu,
  // platform dışına çağıran ifadeler
  // uzun adlar Türkçe ekleriyle ("whatsapptan", "telegramdan"); kısa adlar yalnız tek başına ya da kesmeyle ("wp'den")
  /\b(?:whats?\s?app|vh?ats?\s?ap+|watsap|whatsap|telegram|telgram|instagram|insta|signal|viber|facebook|messenger)[\p{L}']*/giu,
  /\b(?:wp|vp|bip|imo|face|dm)(?:'[\p{L}]+)?\b/giu,
  /\b(?:numaram|numaramı|numarami|numaranı|numarani|numaran|telefonum|telefonumu|telefonunu|beni ara|ara beni|arayın beni|iban(?:ım|im|ı|i)?|hesap numara\w*|elden öde\w*|nakit öde\w*|dışarıdan|disaridan|platform dışı\w*|komisyonsuz)\b/giu,
  // yazıyla numara: art arda en az 5 sayı kelimesi
  new RegExp(`${RAKAM_KELIME}(?:[\\s,.-]+${RAKAM_KELIME}){4,}`, 'giu'),
  // rakamla numara/IBAN: araya boşluk, nokta, tire, parantez konmuş en az 7 rakam
  /(?:tr\s*)?(?:\d[\s.\-_/()*+]*){7,}/giu,
];
// JavaScript'in \b'si yalnız İngilizce harfleri tanır ("yardım" içinde d ile ı arasını sınır sayar).
// Desenlerdeki \b, Türkçe harfleri de kelime sayan bir sınırla değiştirilir.
const HARF = '[\\p{L}\\p{N}_]';
const SINIR = `(?:(?<!${HARF})(?=${HARF})|(?<=${HARF})(?!${HARF}))`;
const DESENLER_TR = DESENLER.map((d) => new RegExp(d.source.replaceAll('\\b', SINIR), d.flags));

// Geçerli tarih (gün ≤ 31, ay ≤ 12) ve saatler numara taramasından önce saklanır, sonra geri konur.
const TARIH_SAAT = /(?<!\d)(?:(?:0?[1-9]|[12]\d|3[01])[./-](?:0?[1-9]|1[0-2])[./-](?:\d{4}|\d{2})|(?:[01]?\d|2[0-3])[:.][0-5]\d)(?!\d)/gu;

/** İletişim bilgisini gizler. gizlendi: en az bir parça değiştirildi mi? */
export function iletisimGizle(metin: string): { metin: string; gizlendi: boolean } {
  const saklanan: string[] = [];
  let sonuc = metin.replace(TARIH_SAAT, (p) => `\u0000${saklanan.push(p) - 1}\u0000`);
  let gizlendi = false;
  for (const desen of DESENLER_TR) {
    sonuc = sonuc.replace(desen, (parca) => {
      if (parca.trim() === GIZLI || /^\s*\u0000\d+\u0000\s*$/u.test(parca)) return parca;
      gizlendi = true;
      return (/^\s/u.test(parca) ? ' ' : '') + GIZLI;
    });
  }
  sonuc = sonuc.replace(/\u0000(\d+)\u0000/gu, (_, i: string) => saklanan[Number(i)] ?? '');
  return { metin: sonuc.replace(/(?:\[gizlendi\]\s*){2,}/gu, `${GIZLI} `).replace(/\s+([,.!?])/gu, '$1').trim(), gizlendi };
}

const rakamSayisi = (m: string) => (m.match(/\d/g) ?? []).length;

export type Sohbet = {
  id: number; musteri_id: number; temizlikci_id: number; musteri_ad: string; temizlikci_ad: string;
  son_mesaj: string; isaretli: number; okunmamis: number; son_metin: string | null; son_gonderen: number | null;
};

/** İki taraf arasında iş ilişkisi var mı: teklif, iş ya da düzenli plan. */
function iliskiVarMi(musteriId: number, temizlikciId: number): boolean {
  return Boolean(
    tek(
      `SELECT 1 FROM teklifler x JOIN talepler t ON t.id = x.talep_id WHERE t.musteri_id = ? AND x.temizlikci_id = ?
       UNION SELECT 1 FROM duzenli_planlar WHERE musteri_id = ? AND temizlikci_id = ? LIMIT 1`,
      musteriId, temizlikciId, musteriId, temizlikciId,
    ),
  );
}

/** Sohbeti bulur ya da açar. Yalnız aralarında teklif/iş olan müşteri ile temizlikçi yazışabilir. */
export function sohbetAc(musteriId: number, temizlikciId: number, simdi = new Date()): number {
  const var_ = tek<{ id: number }>('SELECT id FROM sohbetler WHERE musteri_id = ? AND temizlikci_id = ?', musteriId, temizlikciId);
  if (var_) return var_.id;
  if (!iliskiVarMi(musteriId, temizlikciId)) throw new KullaniciHatasi('Yalnız teklif aldığın ya da iş yaptığın kişiyle yazışabilirsin.');
  const s = simdiMetin(simdi);
  return Number(calistir('INSERT INTO sohbetler (musteri_id, temizlikci_id, olusturma, son_mesaj) VALUES (?, ?, ?, ?)', musteriId, temizlikciId, s, s).lastInsertRowid);
}

const SOHBET_SQL = (kim: 'musteri_id' | 'temizlikci_id' | '1') => `
  SELECT s.*, m.ad AS musteri_ad, t.ad AS temizlikci_ad,
    (SELECT COUNT(*) FROM mesajlar x WHERE x.sohbet_id = s.id AND x.gonderen_id <> ?
       AND x.id > COALESCE((SELECT son_okunan FROM sohbet_okuma o WHERE o.sohbet_id = s.id AND o.kullanici_id = ?), 0)) AS okunmamis,
    (SELECT metin FROM mesajlar x WHERE x.sohbet_id = s.id ORDER BY x.id DESC LIMIT 1) AS son_metin,
    (SELECT gonderen_id FROM mesajlar x WHERE x.sohbet_id = s.id ORDER BY x.id DESC LIMIT 1) AS son_gonderen
  FROM sohbetler s JOIN kullanicilar m ON m.id = s.musteri_id JOIN kullanicilar t ON t.id = s.temizlikci_id
  WHERE ${kim === '1' ? '1' : `s.${kim} = ?`}`;

export function sohbetlerim(kullaniciId: number, rol: Rol): Sohbet[] {
  if (rol === 'yonetici') return [];
  const kim = rol === 'musteri' ? 'musteri_id' : 'temizlikci_id';
  return hepsi<Sohbet>(`${SOHBET_SQL(kim)} ORDER BY s.son_mesaj DESC`, kullaniciId, kullaniciId, kullaniciId);
}

export const tumSohbetler = (yoneticiId: number) =>
  hepsi<Sohbet>(`${SOHBET_SQL('1')} ORDER BY s.isaretli DESC, s.son_mesaj DESC LIMIT 300`, yoneticiId, yoneticiId);

export function okunmamisMesaj(kullaniciId: number, rol: Rol): number {
  return sohbetlerim(kullaniciId, rol).reduce((t, s) => t + s.okunmamis, 0);
}

/** Taraflardan birinin sohbeti; değilse "bulunamadı" (yönetici her sohbeti okur). */
export function sohbetGetir(kullaniciId: number, rol: Rol, sohbetId: number): Sohbet {
  const s = tek<Sohbet>(`${SOHBET_SQL('1')} AND s.id = ?`, kullaniciId, kullaniciId, sohbetId);
  if (!s) throw new KullaniciHatasi('Sohbet bulunamadı.');
  if (rol !== 'yonetici' && s.musteri_id !== kullaniciId && s.temizlikci_id !== kullaniciId) throw new KullaniciHatasi('Sohbet bulunamadı.');
  return s;
}

export type Mesaj = { id: number; gonderen_id: number; metin: string; ham_metin: string | null; talep_id: number | null; olusturma: string };

export function mesajlar(sohbetId: number, okuyanId: number | null): Mesaj[] {
  const liste = hepsi<Mesaj>('SELECT id, gonderen_id, metin, ham_metin, talep_id, olusturma FROM mesajlar WHERE sohbet_id = ? ORDER BY id', sohbetId);
  if (okuyanId !== null && liste.length > 0) {
    calistir(
      `INSERT INTO sohbet_okuma (sohbet_id, kullanici_id, son_okunan) VALUES (?, ?, ?)
       ON CONFLICT (sohbet_id, kullanici_id) DO UPDATE SET son_okunan = MAX(son_okunan, excluded.son_okunan)`,
      sohbetId, okuyanId, liste.at(-1)!.id,
    );
    calistir("UPDATE bildirimler SET okundu = 1 WHERE kullanici_id = ? AND anahtar = ?", okuyanId, `sohbet-${sohbetId}`);
  }
  return liste;
}

/** Mesaj gönderir. Dönen değer: metin gizlendi mi (gönderene uyarı göstermek için). */
export function mesajGonder(gonderenId: number, sohbetId: number, hamMetin: string, talepId: number | null = null, simdi = new Date()): boolean {
  const ham = hamMetin.replace(/\r\n/g, '\n').trim();
  if (ham.length === 0) throw new KullaniciHatasi('Boş mesaj gönderilemez.', 'metin');
  if (ham.length > 1000) throw new KullaniciHatasi('Mesaj en çok 1000 harf olabilir.', 'metin');
  return islem(() => {
    const s = tek<{ musteri_id: number; temizlikci_id: number }>('SELECT musteri_id, temizlikci_id FROM sohbetler WHERE id = ?', sohbetId);
    if (!s || (s.musteri_id !== gonderenId && s.temizlikci_id !== gonderenId)) throw new KullaniciHatasi('Sohbet bulunamadı.');
    const durum = tek<{ durum: string }>('SELECT durum FROM kullanicilar WHERE id = ?', s.musteri_id === gonderenId ? s.temizlikci_id : s.musteri_id);
    if (durum?.durum !== 'aktif') throw new KullaniciHatasi('Bu kişinin hesabı şu an kapalı; mesaj gönderilemiyor.');
    const an = simdiMetin(simdi);
    let { metin, gizlendi } = iletisimGizle(ham);
    // Numarayı parça parça yazma denemesi: son 15 dakikadaki mesajlarla birlikte 10+ rakam.
    const onceki = hepsi<{ metin: string }>(
      'SELECT COALESCE(ham_metin, metin) AS metin FROM mesajlar WHERE sohbet_id = ? AND gonderen_id = ? AND olusturma >= ? ORDER BY id DESC LIMIT 6',
      sohbetId, gonderenId, simdiMetin(new Date(simdi.getTime() - 15 * 60_000)),
    );
    const parcali = !gizlendi && rakamSayisi(ham) > 0 && onceki.length > 0 && onceki.reduce((t, m) => t + rakamSayisi(m.metin), rakamSayisi(ham)) >= 10;
    if (parcali) {
      metin = metin.replace(/\d/g, '•');
      gizlendi = true;
    }
    calistir(
      'INSERT INTO mesajlar (sohbet_id, gonderen_id, metin, ham_metin, talep_id, olusturma) VALUES (?, ?, ?, ?, ?, ?)',
      sohbetId, gonderenId, metin, gizlendi ? ham : null, talepId, an,
    );
    calistir(`UPDATE sohbetler SET son_mesaj = ?${gizlendi ? ', isaretli = 1' : ''} WHERE id = ?`, an, sohbetId);
    const alici = s.musteri_id === gonderenId ? s.temizlikci_id : s.musteri_id;
    const ad = tek<{ ad: string }>('SELECT ad FROM kullanicilar WHERE id = ?', gonderenId)!.ad;
    bildir(alici, `${ad} sana mesaj yazdı: “${metin.slice(0, 80)}${metin.length > 80 ? '…' : ''}”`, `/mesajlar/${sohbetId}`, `sohbet-${sohbetId}`, simdi);
    if (gizlendi) yoneticilereBildir(`${ad} bir mesajda iletişim bilgisi paylaşmaya çalıştı.`, `/yonetim/sohbetler/${sohbetId}`, `isaret-${sohbetId}`, simdi);
    return gizlendi;
  });
}

export const isaretKaldir = (sohbetId: number) => calistir('UPDATE sohbetler SET isaretli = 0 WHERE id = ?', sohbetId);
