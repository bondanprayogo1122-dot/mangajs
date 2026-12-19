import 'dotenv/config';
import db from './db.js';

// Pemakaian: npm run import -- [jumlah=30] [halaman=1] [negara=JP,KR,CN]
//   JP = Manga, KR = Manhwa, CN = Manhua. Jumlah berlaku per negara (maks 50).
// Sumber: AniList GraphQL API (publik). Hanya metadata, tanpa isi chapter.
const count = Math.min(Math.max(parseInt(process.argv[2]) || 30, 1), 50);
const page = Math.max(parseInt(process.argv[3]) || 1, 1);
const typeMap = { JP: 'Manga', KR: 'Manhwa', CN: 'Manhua' };
const countries = (process.argv[4] || 'JP,KR,CN')
  .toUpperCase()
  .split(',')
  .map((c) => c.trim())
  .filter((c) => typeMap[c]);
if (!countries.length) {
  console.error('Negara tidak valid. Pilih dari: JP, KR, CN');
  process.exit(1);
}

const query = `
query ($page: Int, $perPage: Int, $country: CountryCode) {
  Page(page: $page, perPage: $perPage) {
    media(type: MANGA, countryOfOrigin: $country, sort: POPULARITY_DESC, isAdult: false) {
      title { romaji english }
      description(asHtml: false)
      status
      genres
      countryOfOrigin
      averageScore
      favourites
      startDate { year }
      coverImage { large }
      bannerImage
      staff(perPage: 8, sort: RELEVANCE) { edges { role node { name { full } } } }
    }
  }
}`;

const statusMap = {
  RELEASING: 'ongoing',
  FINISHED: 'completed',
  HIATUS: 'hiatus',
  CANCELLED: 'completed',
  NOT_YET_RELEASED: 'ongoing',
};

const clean = (s) =>
  (s || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

const exists = db.prepare('SELECT 1 FROM manga WHERE lower(title) = lower(?)');
const insert = db.prepare(
  `INSERT INTO manga (title, author, description, status, genres, cover_url, banner_url, type, released, artist, rating, followers)
   VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`
);
// Manga yang sudah ada hanya dilengkapi metadatanya (cover/banner hanya diisi jika masih kosong)
const refresh = db.prepare(
  `UPDATE manga SET type=?, released=?, artist=?, rating=?, followers=?, cover_url=COALESCE(cover_url, ?), banner_url=COALESCE(banner_url, ?)
   WHERE lower(title) = lower(?)`
);

async function fetchPage(country) {
  const res = await fetch('https://graphql.anilist.co', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ query, variables: { page, perPage: count, country } }),
  });
  if (!res.ok) throw new Error(`AniList error ${res.status}: ${await res.text()}`);
  const json = await res.json();
  if (json.errors) throw new Error(JSON.stringify(json.errors));
  return json.data.Page.media;
}

let totalAdded = 0;
let totalUpdated = 0;
for (const country of countries) {
  let items;
  try {
    items = await fetchPage(country);
  } catch (e) {
    console.error(`[${typeMap[country]}] gagal: ${e.message}`);
    continue;
  }
  let added = 0;
  let updated = 0;
  for (const m of items) {
    const title = m.title.english || m.title.romaji;
    if (!title) continue;
    const names = (re) =>
      [...new Set(m.staff.edges.filter((e) => re.test(e.role)).map((e) => e.node.name.full))];
    const story = names(/story/i);
    const art = names(/art/i);
    const all = [...new Set(m.staff.edges.map((e) => e.node.name.full))];
    const author = (story.length ? story : all).slice(0, 2).join(', ') || 'Unknown';
    const artist = (art.length ? art : story.length ? story : all).slice(0, 2).join(', ');
    const type = typeMap[m.countryOfOrigin] || typeMap[country];
    const rating = m.averageScore ? m.averageScore / 10 : null;
    const cover = m.coverImage?.large || null;
    const banner = m.bannerImage || null;

    if (exists.get(title)) {
      refresh.run(type, m.startDate?.year ?? null, artist, rating, m.favourites || 0, cover, banner, title);
      updated++;
      continue;
    }
    insert.run(
      title,
      author,
      clean(m.description),
      statusMap[m.status] || 'ongoing',
      JSON.stringify((m.genres || []).map((g) => g.toLowerCase())),
      cover,
      banner,
      type,
      m.startDate?.year ?? null,
      artist,
      rating,
      m.favourites || 0
    );
    added++;
  }
  console.log(`[${typeMap[country]}] ${added} ditambahkan, ${updated} diperbarui`);
  totalAdded += added;
  totalUpdated += updated;
}
console.log(`Impor selesai: ${totalAdded} manga ditambahkan, ${totalUpdated} yang sudah ada diperbarui metadatanya.`);
