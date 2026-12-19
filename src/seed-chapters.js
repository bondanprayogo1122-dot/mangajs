import 'dotenv/config';
import db from './db.js';

// Pemakaian: npm run seed:chapters -- [jumlahChapter=5] [halamanPerChapter=3]
// Mengisi CHAPTER CONTOH (gambar placeholder) untuk semua manga yang belum punya chapter.
// Isi chapter asli harus ditambahkan admin dari sumber yang berlisensi / milik sendiri.
const chapters = Math.min(Math.max(parseInt(process.argv[2]) || 5, 1), 100);
const pagesPer = Math.min(Math.max(parseInt(process.argv[3]) || 3, 1), 20);

const targets = db
  .prepare('SELECT id, title FROM manga WHERE id NOT IN (SELECT DISTINCT manga_id FROM chapters)')
  .all();
const insert = db.prepare(
  'INSERT OR IGNORE INTO chapters (manga_id, number, title, pages) VALUES (?,?,?,?)'
);
const touch = db.prepare('UPDATE manga SET updated_at = CURRENT_TIMESTAMP WHERE id = ?');

const page = (title, ch, p) =>
  `https://placehold.co/800x1200/1a1d24/ffffff/png?text=${encodeURIComponent(`${title}\nChapter ${ch}\nHalaman ${p}\n(contoh)`)}`;

let added = 0;
db.transaction(() => {
  for (const m of targets) {
    for (let ch = 1; ch <= chapters; ch++) {
      const pages = Array.from({ length: pagesPer }, (_, i) => page(m.title, ch, i + 1));
      added += insert.run(m.id, ch, `Chapter contoh ${ch}`, JSON.stringify(pages)).changes;
    }
    touch.run(m.id);
  }
})();
console.log(`${targets.length} manga diisi, ${added} chapter contoh ditambahkan.`);
