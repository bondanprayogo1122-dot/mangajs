import 'dotenv/config';
import Database from 'better-sqlite3';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const origin = 'https://manhwadesu.email';
const slugs = ['sticky-rangers', 'love-quest', 'queen-bee'];

async function fetchHtml(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`${url} merespons HTTP ${response.status}`);
  return response.text();
}

function seriesCover(html) {
  const thumb = html.match(/<div\b[^>]*class="thumb"[^>]*>([\s\S]*?)<\/div>/i)?.[1] || '';
  for (const [tag] of thumb.matchAll(/<img\b[^>]*>/gi)) {
    const src = tag.match(/\bdata-orig-file="(https?:\/\/[^"]+)"/i)?.[1]
      || tag.match(/\bdata-lazy-src="(https?:\/\/[^"]+)"/i)?.[1]
      || tag.match(/\ssrc="(https?:\/\/[^"]+)"/i)?.[1];
    if (!src) continue;
    const url = new URL(src.replace(/&amp;/g, '&'));
    if (/^i\d\.wp\.com$/i.test(url.hostname) && url.pathname.startsWith('/manhwadesu.email/')) {
      const original = new URL(origin + url.pathname.slice('/manhwadesu.email'.length));
      original.search = url.search;
      for (const key of ['resize', 'fit', 'w', 'h', 'quality']) original.searchParams.delete(key);
      return original.href;
    }
    return url.href;
  }
  throw new Error('Cover utama seri tidak ditemukan');
}

function seriesRating(html) {
  const match = html.match(/itemprop="ratingValue"\s+content="(\d+(?:\.\d+)?)"/i);
  if (!match) return null;
  const score = Number(match[1]);
  return score <= 10 ? score : null;
}

async function readSample(slug) {
  const series = await fetchHtml(`${origin}/komik/${slug}/`);
  const title = series.match(/<h1[^>]*>([^<]+)<\/h1>/i)?.[1]?.trim();
  const cover = seriesCover(series);
  const chapter = series.match(/<li data-num="([\d.]+)">\s*<div class="chbox">\s*<div class="eph-num">\s*<a href="([^"]+)"/i);
  if (!title || !cover || !chapter) throw new Error(`Data seri belum lengkap: ${slug}`);
  const pages = await readPages(chapter[2]);
  return {
    title, cover, pages, rating: seriesRating(series), number: Number(chapter[1]),
    author: series.match(/Author\s*<i>([^<]+)<\/i>/i)?.[1] || 'Unknown',
    status: series.match(/Status\s*<i>(Completed|Hiatus)<\/i>/i)?.[1].toLowerCase() || 'ongoing',
  };
}

async function readPages(url) {
  const html = await fetchHtml(url);
  const config = html.match(/ts_reader\.run\((\{[^]*?\})\);/);
  const pages = config && JSON.parse(config[1]).sources?.find(s => s.images?.length)?.images;
  if (!pages?.length || !pages.every(url => /^https?:\/\//i.test(url))) {
    throw new Error('URL halaman tidak lengkap: ' + url);
  }
  return pages;
}

async function syncChapters(seriesSlugs = slugs, allowNewSeries = false) {
  const db = new Database(process.env.DB_FILE || 'manga.db', { fileMustExist: true });
  db.pragma('foreign_keys = ON');
  const existing = db.prepare('SELECT pages FROM chapters WHERE manga_id = ? AND number = ?');
  const save = db.prepare('INSERT INTO chapters (manga_id, number, pages) VALUES (?, ?, ?) ON CONFLICT(manga_id,number) DO UPDATE SET pages=excluded.pages');
  let failed = 0;
  try {
    for (const slug of seriesSlugs) {
      const html = await fetchHtml(origin + '/komik/' + slug + '/');
      const title = html.match(/<h1[^>]*>([^<]+)<\/h1>/i)?.[1]?.trim();
      if (!title) throw new Error('Judul tidak ditemukan: ' + slug);
      const chapters = new Map();
      for (const item of html.matchAll(/<li data-num="([^"]+)"[^>]*>([\s\S]*?)<\/li>/gi)) {
        const number = Number(item[1]);
        const url = item[2].match(/<a href="([^"]+)"/i)?.[1];
        if (!Number.isFinite(number) || !url || new URL(url).origin !== origin) {
          throw new Error('Entri chapter ambigu: ' + item[1]);
        }
        const previous = chapters.get(number);
        if (previous && previous !== url) {
          const original = link => link.replace(/-fix\/$/i, '/');
          if (original(previous) !== original(url)) throw new Error('Entri chapter ambigu: ' + number);
          if (previous !== original(previous)) continue;
        }
        chapters.set(number, url);
      }
      if (!chapters.size) throw new Error('Daftar chapter kosong: ' + slug);
      const series = db.transaction(() => {
        const found = db.prepare('SELECT id FROM manga WHERE title=? AND posted_by=?').get(title, 'Manhwadesu');
        const cover = seriesCover(html);
        const rating = seriesRating(html);
        if (found) {
          db.prepare('UPDATE manga SET cover_url=?, rating=? WHERE id=?').run(cover, rating, found.id);
          return found;
        }
        if (!allowNewSeries) throw new Error('Seri lokal tidak ditemukan: ' + slug);
        const author = html.match(/Author\s*<i>([^<]+)<\/i>/i)?.[1] || 'Unknown';
        const status = html.match(/Status\s*<i>(Completed|Hiatus)<\/i>/i)?.[1].toLowerCase() || 'ongoing';
        const type = html.match(/Type\s*<i>(Manhwa|Manga|Manhua)<\/i>/i)?.[1] || 'Manhwa';
        const result = db.prepare('INSERT INTO manga (title, author, cover_url, status, type, posted_by, rating) VALUES (?, ?, ?, ?, ?, ?, ?)').run(title, author, cover, status, type, 'Manhwadesu', rating);
        return { id: result.lastInsertRowid };
      }).immediate();
      let complete = 0;
      for (const [number, url] of chapters) {
        if (!JSON.parse(existing.get(series.id, number)?.pages || '[]').length) {
          try {
            save.run(series.id, number, JSON.stringify(await readPages(url)));
          } catch (error) {
            console.error(url, error.message);
            failed++;
            continue;
          }
        }
        complete++;
        if (complete % 50 === 0) console.log(title, complete, '/', chapters.size);
      }
      db.prepare('UPDATE manga SET updated_at=CURRENT_TIMESTAMP WHERE id=?').run(series.id);
      console.log(title, complete, '/', chapters.size);
    }
  } finally {
    db.close();
  }
  if (failed) throw new Error(failed + ' chapter gagal diambil');
}

export async function scrapeBatch(limit) {
  const db = new Database(process.env.DB_FILE || 'manga.db', { fileMustExist: true });
  try {
    db.exec('CREATE TABLE IF NOT EXISTS scrape_queue (slug TEXT PRIMARY KEY, last_attempt INTEGER NOT NULL DEFAULT 0)');
    const enqueue = db.prepare('INSERT OR IGNORE INTO scrape_queue (slug, last_attempt) VALUES (?, ?)');
    const discovered = Date.now();
    try {
      const home = await fetchHtml(origin + '/');
      const links = home.matchAll(/href=["'](?:https:\/\/manhwadesu\.email)?\/komik\/([a-z0-9-]+)\/?["']/gi);
      for (const [, slug] of links) enqueue.run(slug, discovered);
    } catch (error) {
      console.error('Gagal membaca beranda:', error.message);
    }
    for (const slug of [...slugs, 'i-became-an-apartment-security-manager', 'i-will-teach-you-self-defense', 'stop-smoking']) enqueue.run(slug, discovered);
    const batch = db.prepare('SELECT slug FROM scrape_queue ORDER BY last_attempt, rowid LIMIT ?').all(limit);
    for (const { slug } of batch) {
      db.prepare('UPDATE scrape_queue SET last_attempt=? WHERE slug=?').run(Date.now(), slug);
      try {
        await syncChapters([slug], true);
      } catch (error) {
        console.error('Sinkronisasi gagal:', slug, error.message);
      }
    }
  } finally {
    db.close();
  }
}

async function runCli() {
  if (process.argv[2] === '--add') {
    const requested = [...new Set(process.argv.slice(3))];
    if (!requested.length || requested.some(slug => !/^[a-z0-9-]+$/.test(slug))) {
      throw new Error('Gunakan --add diikuti slug seri dari Manhwadesu.');
    }
    await syncChapters(requested, true);
  } else if (process.argv.includes('--chapters')) {
    await syncChapters();
  } else {
    const samples = [];
    for (const slug of slugs) samples.push(await readSample(slug));
    if (!process.argv.includes('--replace')) {
      console.table(samples.map(({ title, number, pages }) => ({ title, chapter: number, pages: pages.length })));
    } else {
      const file = path.resolve(process.env.DB_FILE || 'manga.db');
      const db = new Database(file, { fileMustExist: true });
      try {
        db.pragma('foreign_keys = ON');
        const backup = `${file}.before-manhwadesu-${Date.now()}`;
        await db.backup(backup);
        const insertSeries = db.prepare('INSERT INTO manga (title, author, cover_url, status, type, posted_by, rating) VALUES (?, ?, ?, ?, ?, ?, ?)');
        const insertChapter = db.prepare('INSERT INTO chapters (manga_id, number, pages) VALUES (?, ?, ?)');
        db.transaction(() => {
          db.prepare('DELETE FROM manga').run();
          for (const s of samples) {
            const row = insertSeries.run(s.title, s.author, s.cover, s.status, 'Manhwa', 'Manhwadesu', s.rating);
            insertChapter.run(row.lastInsertRowid, s.number, JSON.stringify(s.pages));
          }
        })();
        console.log('Cadangan:', backup);
      } finally {
        db.close();
      }
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await runCli();
}
