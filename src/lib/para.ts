// Para her yerde kuruş cinsinden tam sayı; kayan nokta yuvarlama hatası olmaz.
const TL_TAM = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', maximumFractionDigits: 0 });
const TL_KURUS = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 140000 → '₺1.400', 488750 → '₺4.887,50' (kuruş varsa iki hane) */
export const tlYaz = (kurus: number): string => (kurus % 100 === 0 ? TL_TAM : TL_KURUS).format(kurus / 100);

/** '1.250,50' / '1250,5' / '1250' → 125050 kuruş. Geçersizse null. */
export function kurusOku(metin: string): number | null {
  const temiz = metin.trim().replace(/\s|₺|TL/gi, '');
  if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$|^\d+(,\d{1,2})?$/.test(temiz)) return null;
  const [tam, kesir = ''] = temiz.replaceAll('.', '').split(',');
  return Number(tam) * 100 + Number(kesir.padEnd(2, '0'));
}

/** Komisyon binde cinsinden: 150 = %15. Kuruş aşağı yuvarlanır, kalan temizlikçinin. */
export function komisyonHesapla(tutar: number, binde: number): { komisyon: number; net: number } {
  const komisyon = Math.floor((tutar * binde) / 1000);
  return { komisyon, net: tutar - komisyon };
}
