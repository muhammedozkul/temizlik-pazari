import type { FormSonucu } from './form.ts';

/** Alanın hata mesajı (yalnız o alana aitse) */
export const alanHatasi = (s: FormSonucu, alan: string) => (s && s.alan === alan ? s.hata : null);

/** Giriş sonrası dönülecek yol: yalnız sitenin kendi yolları (açık yönlendirme açığı olmasın) */
export function guvenliYol(x: string | null | undefined, yedek: string): string {
  if (!x || !x.startsWith('/') || x.startsWith('//') || x.startsWith('/\\')) return yedek;
  return x;
}
