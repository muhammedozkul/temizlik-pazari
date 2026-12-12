// SQLite bağlantısı: Node.js'in kendi node:sqlite modülü, ek paket yok.
// DB_YOLU ortam değişkeni ':memory:' olursa testler için dosyasız veritabanı açılır.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { ILCELER } from './ortak.ts';

export function veritabaniAc(yol: string): DatabaseSync {
  const bellekte = yol === ':memory:';
  if (!bellekte) mkdirSync(dirname(resolve(yol)), { recursive: true });
  const db = new DatabaseSync(bellekte ? yol : resolve(yol));
  // WAL: okurken yazma beklemez. busy_timeout: dosya meşgulse hemen hata verme, 3 sn bekle.
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
  db.exec(readFileSync(resolve('db', 'sema.sql'), 'utf8'));
  gocleriUygula(db);
  const ekle = db.prepare('INSERT OR IGNORE INTO ilceler (il, ad) VALUES (?, ?)');
  db.exec('BEGIN');
  for (const [il, ilceler] of Object.entries(ILCELER)) for (const ad of ilceler) ekle.run(il, ad);
  db.exec('COMMIT');
  return db;
}

/**
 * Göçler: db/gocler/NNN-ad.sql sırayla, bir kez uygulanır. Sürüm veritabanında PRAGMA user_version'da durur.
 * Sürüm 1 = db/sema.sql. Var olan veritabanına yeni sütun/tablo eklemek için yeni bir göç dosyası yazılır.
 */
function gocleriUygula(db: DatabaseSync): void {
  const surum = () => (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
  if (surum() === 0) db.exec('PRAGMA user_version = 1');
  const dosyalar = readdirSync(resolve('db', 'gocler')).filter((d) => /^\d{3}-.+\.sql$/.test(d)).sort();
  for (const dosya of dosyalar) {
    const no = Number.parseInt(dosya, 10);
    if (no <= surum()) continue;
    db.exec('BEGIN');
    try {
      db.exec(readFileSync(resolve('db', 'gocler', dosya), 'utf8'));
      db.exec(`PRAGMA user_version = ${no}`);
      db.exec('COMMIT');
    } catch (hata) {
      db.exec('ROLLBACK');
      throw new Error(`Göç uygulanamadı: ${dosya}`, { cause: hata });
    }
  }
}

export const db = veritabaniAc(process.env.DB_YOLU ?? 'veri/piril.db');

/**
 * İşlemi tek parça çalıştırır. IMMEDIATE: yazma kilidi baştan alınır, iki istek aynı teklifi aynı anda kabul edemez.
 * İç içe çağrılırsa (ör. anında rezervasyon → teklif kabulü) içteki çağrı dıştaki işleme katılır.
 */
let derinlik = 0;
export function islem<T>(is: () => T): T {
  if (derinlik > 0) return is();
  db.exec('BEGIN IMMEDIATE');
  derinlik++;
  try {
    const sonuc = is();
    derinlik--;
    db.exec('COMMIT');
    return sonuc;
  } catch (hata) {
    derinlik--;
    db.exec('ROLLBACK');
    throw hata;
  }
}

export const tek = <T>(sql: string, ...p: (string | number | null)[]) => db.prepare(sql).get(...p) as T | undefined;
export const hepsi = <T>(sql: string, ...p: (string | number | null)[]) => db.prepare(sql).all(...p) as T[];
export const calistir = (sql: string, ...p: (string | number | null)[]) => db.prepare(sql).run(...p);

export function ayar(anahtar: string): string | undefined {
  return tek<{ deger: string }>('SELECT deger FROM ayarlar WHERE anahtar = ?', anahtar)?.deger;
}
