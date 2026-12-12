// Sunucuda ve sayfalarda ortak kullanılan sabitler. Hizmet ve durum adları yalnız burada yazılır.
import type { IkonAdi } from './ikonlar.ts';

export const HIZMETLER = {
  ev: { ad: 'Ev temizliği', ikon: 'ev' },
  ofis: { ad: 'Ofis temizliği', ikon: 'ofis' },
  insaat: { ad: 'İnşaat sonrası', ikon: 'insaat' },
  tasinma: { ad: 'Taşınma temizliği', ikon: 'kutu' },
  cam: { ad: 'Cam ve balkon', ikon: 'pencere' },
} as const satisfies Record<string, { ad: string; ikon: IkonAdi }>;
export type Hizmet = keyof typeof HIZMETLER;
export const hizmetMi = (x: string): x is Hizmet => Object.hasOwn(HIZMETLER, x);

/** Kapı askısının arka yüzündeki işaretli liste: müşteri istediği işleri seçer. */
export const KONTROL_LISTESI = {
  mutfak: 'Mutfak ve tezgâh',
  banyo: 'Banyo ve tuvalet',
  zemin: 'Zemin silme',
  toz: 'Toz alma',
  cam_ic: 'Camların içi',
  buzdolabi: 'Buzdolabı içi',
  firin: 'Fırın içi',
  utu: 'Ütü',
  balkon: 'Balkon',
  dolap_ic: 'Dolap içleri',
} as const;
export type KontrolMaddesi = keyof typeof KONTROL_LISTESI;
export const kontrolMaddesiMi = (x: string): x is KontrolMaddesi => Object.hasOwn(KONTROL_LISTESI, x);

export type TalepDurumu = 'acik' | 'atandi' | 'tamamlandi' | 'onaylandi' | 'sorunlu' | 'iptal';
export const TALEP_DURUMLARI: Record<TalepDurumu, { ad: string; ton: 'sari' | 'yesil' | 'notr' | 'kirmizi' | 'mavi' }> = {
  acik: { ad: 'Teklif bekliyor', ton: 'sari' },
  atandi: { ad: 'Temizlikçi atandı', ton: 'mavi' },
  tamamlandi: { ad: 'Onayını bekliyor', ton: 'sari' },
  onaylandi: { ad: 'Temiz', ton: 'yesil' },
  sorunlu: { ad: 'Sorun bildirildi', ton: 'kirmizi' },
  iptal: { ad: 'İptal edildi', ton: 'notr' },
};

export const TEKLIF_DURUMLARI = {
  bekliyor: 'Değerlendiriliyor',
  kabul: 'Kabul edildi',
  reddedildi: 'Seçilmedi',
  geri_cekildi: 'Geri çekildi',
} as const;

export const ODEME_DURUMLARI = { emanette: 'Emanette', serbest: 'Temizlikçiye aktarıldı', iade: 'Müşteriye iade' } as const;

/** Talep kuralları */
export const KURAL = {
  enErkenSaat: 3, // talep en erken şu kadar saat sonrası için açılabilir
  enGecGun: 60,
  sureSaat: { en: 2, cok: 12 },
  tutarTl: { en: 100, cok: 50_000 },
  ucretsizIptalSaat: 24, // temizlikçi atandıktan sonra başlangıca bu kadar saat kalana kadar iptal + iade
  bitirmePayDk: 30, // temizlikçi işi başlangıçtan en erken bu kadar dakika sonra "bitti" diye işaretleyebilir
} as const;

export const ILCELER: Record<string, string[]> = {
  İstanbul: ['Adalar', 'Arnavutköy', 'Ataşehir', 'Avcılar', 'Bağcılar', 'Bahçelievler', 'Bakırköy', 'Başakşehir', 'Bayrampaşa', 'Beşiktaş', 'Beykoz', 'Beylikdüzü', 'Beyoğlu', 'Büyükçekmece', 'Çatalca', 'Çekmeköy', 'Esenler', 'Esenyurt', 'Eyüpsultan', 'Fatih', 'Gaziosmanpaşa', 'Güngören', 'Kadıköy', 'Kağıthane', 'Kartal', 'Küçükçekmece', 'Maltepe', 'Pendik', 'Sancaktepe', 'Sarıyer', 'Silivri', 'Sultanbeyli', 'Sultangazi', 'Şile', 'Şişli', 'Tuzla', 'Ümraniye', 'Üsküdar', 'Zeytinburnu'],
  Ankara: ['Akyurt', 'Altındağ', 'Ayaş', 'Bala', 'Beypazarı', 'Çamlıdere', 'Çankaya', 'Çubuk', 'Elmadağ', 'Etimesgut', 'Evren', 'Gölbaşı', 'Güdül', 'Haymana', 'Kahramankazan', 'Kalecik', 'Keçiören', 'Kızılcahamam', 'Mamak', 'Nallıhan', 'Polatlı', 'Pursaklar', 'Sincan', 'Şereflikoçhisar', 'Yenimahalle'],
  İzmir: ['Aliağa', 'Balçova', 'Bayındır', 'Bayraklı', 'Bergama', 'Beydağ', 'Bornova', 'Buca', 'Çeşme', 'Çiğli', 'Dikili', 'Foça', 'Gaziemir', 'Güzelbahçe', 'Karabağlar', 'Karaburun', 'Karşıyaka', 'Kemalpaşa', 'Kınık', 'Kiraz', 'Konak', 'Menderes', 'Menemen', 'Narlıdere', 'Ödemiş', 'Seferihisar', 'Selçuk', 'Tire', 'Torbalı', 'Urla'],
  Kütahya: ['Altıntaş', 'Aslanapa', 'Çavdarhisar', 'Domaniç', 'Dumlupınar', 'Emet', 'Gediz', 'Hisarcık', 'Merkez', 'Pazarlar', 'Simav', 'Şaphane', 'Tavşanlı'],
};

/** Virgüllü metin listesini doğrulanmış koda çevirir; bilinmeyenler atılır. */
export function listeCoz<T extends string>(metin: string, gecerliMi: (x: string) => x is T): T[] {
  return metin.split(',').map((s) => s.trim()).filter(gecerliMi);
}
