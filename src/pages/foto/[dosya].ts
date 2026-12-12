// İş fotoğrafları yetki denetimiyle verilir: değerlendirme fotoğrafları herkese, diğerleri yalnız işin
// müşterisine, temizlikçisine ve yönetime. Yetkisiz istek ile olmayan dosya aynı yanıtı alır (404).
import type { APIRoute } from 'astro';
import { fotoOku } from '../../lib/foto.ts';

export const GET: APIRoute = ({ params, locals }) => {
  const icerik = fotoOku(params.dosya ?? '', locals.kullanici ?? null);
  if (!icerik) return new Response('Bulunamadı', { status: 404 });
  return new Response(new Uint8Array(icerik), {
    headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' },
  });
};
