// @ts-check
import { defineConfig } from 'astro/config';
import node from '@astrojs/node';

// Sayfalar her istekte sunucuda üretilir; talepler, teklifler ve ödemeler veritabanından canlı okunur.
// security.checkOrigin (varsayılan açık): başka bir siteden gönderilen formlar 403 ile reddedilir.
export default defineConfig({
  output: 'server',
  // Fotoğraf yüklemeleri için istek gövdesi en çok 40 MB (tek dosya ayrıca 10 MB ile sınırlı).
  adapter: node({ mode: 'standalone', bodySizeLimit: 40 * 1024 * 1024 }),
  security: { checkOrigin: true },
  devToolbar: { enabled: false },
});
