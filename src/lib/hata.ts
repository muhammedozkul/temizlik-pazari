/** Kullanıcıya gösterilebilecek hata: mesajı Türkçe ve ne yapacağını söyler. Diğer hatalar gizlenir. */
export class KullaniciHatasi extends Error {
  alan?: string;
  constructor(mesaj: string, alan?: string) {
    super(mesaj);
    this.alan = alan;
  }
}

export const hataMesaji = (hata: unknown): string =>
  hata instanceof KullaniciHatasi ? hata.message : 'Beklenmeyen bir sorun oldu. Biraz sonra yeniden dene.';
