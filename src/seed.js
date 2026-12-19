import 'dotenv/config';
import db from './db.js';

const data = [
  ['One Piece', 'Eiichiro Oda', 'ongoing', ['action', 'adventure']],
  ['Vagabond', 'Takehiko Inoue', 'hiatus', ['action', 'historical']],
  ['Monster', 'Naoki Urasawa', 'completed', ['thriller', 'mystery']],
];
const findManga = db.prepare('SELECT id FROM manga WHERE title = ?');
const addManga = db.prepare('INSERT INTO manga (title, author, status, genres) VALUES (?,?,?,?)');
const addChapter = db.prepare(
  'INSERT OR IGNORE INTO chapters (manga_id, number, title, pages) VALUES (?,?,?,?)'
);

// Halaman contoh berupa gambar placeholder (butuh koneksi internet untuk tampil)
const pageUrl = (title, ch, p) =>
  `https://placehold.co/800x1200/png?text=${encodeURIComponent(`${title}\nChapter ${ch}\nHalaman ${p}`)}`;

let newManga = 0;
let newChapters = 0;
for (const [t, a, s, g] of data) {
  let row = findManga.get(t);
  if (!row) {
    row = { id: addManga.run(t, a, s, JSON.stringify(g)).lastInsertRowid };
    newManga++;
  }
  for (let ch = 1; ch <= 3; ch++) {
    const pages = [1, 2, 3, 4].map((p) => pageUrl(t, ch, p));
    newChapters += addChapter.run(row.id, ch, `Chapter contoh ${ch}`, JSON.stringify(pages)).changes;
  }
}
console.log(`${newManga} manga dan ${newChapters} chapter contoh ditambahkan`);
