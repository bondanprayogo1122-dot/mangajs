# Manga API (Node.js + Express + SQLite)

## Menjalankan
```bash
npm install
cp .env.example .env     # lalu isi JWT_SECRET
npm run dev
npm run seed             # opsional: data contoh
```

## Scraping otomatis

Server menjalankan scraper Manhwadesu saat mulai dan 6 jam setelah setiap proses selesai.
Scraper mencari seri dari beranda, menyimpan antrean di SQLite, dan memeriksa 3 seri
per proses untuk memperbarui cover, rating, dan chapter. Gambar dimuat dari URL sumber.
Atur `SCRAPE_INTERVAL_MINUTES`, `SCRAPE_BATCH_SIZE`, atau `SCRAPE_ENABLED=false` di
`.env`, lalu jalankan ulang server agar perubahan berlaku.

## Endpoint
| Method | Path | Akses |
|---|---|---|
| POST | /api/auth/register | publik |
| POST | /api/auth/login | publik |
| GET | /api/auth/me | login |
| GET | /api/manga?q=&genre=&status=&page=&limit= | publik |
| GET | /api/manga/:id | publik |
| POST | /api/manga | admin |
| PUT | /api/manga/:id | admin |
| DELETE | /api/manga/:id | admin |
| GET | /api/manga/:id/chapters | publik |
| GET | /api/manga/:id/chapters/:number | publik |
| POST | /api/manga/:id/chapters | admin |
| DELETE | /api/manga/:id/chapters/:number | admin |

Kirim token di header: `Authorization: Bearer <token>`.
Daftar dengan email yang sama dengan `ADMIN_EMAIL` untuk jadi admin.

## Contoh
```bash
curl -X POST localhost:3000/api/manga \
  -H "Authorization: Bearer TOKEN" -H "Content-Type: application/json" \
  -d '{"title":"Berserk","author":"Kentaro Miura","genres":["dark fantasy"]}'
```
