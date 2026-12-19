import { Router } from "express";
import { z } from "zod";
import db from "../db.js";
import { requireAuth, requireAdmin } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";

const router = Router();
const admin = [requireAuth, requireAdmin];

const mangaSchema = z.object({
  title: z.string().min(1),
  author: z.string().min(1),
  description: z.string().optional().default(""),
  status: z.enum(["ongoing", "completed", "hiatus"]).default("ongoing"),
  genres: z.array(z.string()).default([]),
  cover_url: z.string().url().nullable().optional(),
  banner_url: z.string().url().nullable().optional(),
  type: z.enum(["Manga", "Manhwa", "Manhua"]).default("Manga"),
  released: z.number().int().min(1900).max(2100).nullable().optional(),
  artist: z.string().optional().default(""),
  is_color: z.boolean().default(false),
});
const chapterSchema = z.object({
  number: z.number().positive(),
  title: z.string().optional().default(""),
  pages: z.array(z.string().url()).default([]),
});

const fmt = (m) => ({
  ...m,
  genres: JSON.parse(m.genres),
  is_color: !!m.is_color,
  updated_at: m.updated_at || m.created_at,
});

// GET /api/manga?q=naruto&genre=action&status=ongoing&page=1&limit=10
router.get("/", (req, res) => {
  const page = Math.max(parseInt(req.query.page) || 1, 1);
  const limit = Math.min(Math.max(parseInt(req.query.limit) || 10, 1), 50);
  const where = [];
  const params = [];
  if (req.query.q) {
    where.push("(title LIKE ? OR author LIKE ?)");
    params.push(`%${req.query.q}%`, `%${req.query.q}%`);
  }
  if (req.query.status) {
    where.push("status = ?");
    params.push(req.query.status);
  }
  if (req.query.genre) {
    where.push("genres LIKE ?");
    params.push(`%"${req.query.genre}"%`);
  }
  if (req.query.type) {
    where.push("type = ?");
    params.push(req.query.type);
  }
  const updates = req.query.sort === "updated";
  if (updates) where.push("EXISTS (SELECT 1 FROM chapters WHERE manga_id = manga.id)");
  const order = updates ? "(SELECT MAX(created_at) FROM chapters WHERE manga_id = manga.id) DESC, manga.id DESC"
    : req.query.sort === "today" ? "CASE WHEN view_day = date('now','localtime') THEN daily_views ELSE 0 END DESC, views DESC, id DESC"
    : req.query.sort === "popular" ? "views DESC, id DESC"
    : req.query.sort === "rating" ? "rating DESC, id DESC" : "id DESC";
  const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const total = db
    .prepare(`SELECT COUNT(*) AS n FROM manga ${clause}`)
    .get(...params).n;
  const rows = db
    .prepare(`SELECT manga.*, (SELECT MAX(number) FROM chapters WHERE manga_id = manga.id) AS latest_chapter
      FROM manga ${clause} ORDER BY ${order} LIMIT ? OFFSET ?`)
    .all(...params, limit, (page - 1) * limit);
  res.json({
    data: rows.map(fmt),
    meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
});

// Daftar bookmark milik user yang login (harus sebelum '/:id')
router.get("/bookmarks/mine", requireAuth, (req, res) => {
  const rows = db
    .prepare(
      "SELECT m.* FROM manga m JOIN bookmarks b ON b.manga_id = m.id WHERE b.user_id = ? ORDER BY b.created_at DESC",
    )
    .all(req.user.id);
  res.json({ data: rows.map(fmt) });
});

// ?view=0 -> tidak menambah hitungan views
router.get("/:id", (req, res) => {
  const m = db.prepare("SELECT * FROM manga WHERE id = ?").get(req.params.id);
  if (!m) return res.status(404).json({ error: "Manga tidak ditemukan" });
  if (req.query.view !== "0") {
    db.prepare(`UPDATE manga SET views = views + 1,
      daily_views = CASE WHEN view_day = date('now','localtime') THEN daily_views + 1 ELSE 1 END,
      view_day = date('now','localtime') WHERE id = ?`).run(m.id);
    m.views += 1;
  }
  const { n } = db
    .prepare("SELECT COUNT(*) AS n FROM chapters WHERE manga_id = ?")
    .get(m.id);
  const { b } = db
    .prepare("SELECT COUNT(*) AS b FROM bookmarks WHERE manga_id = ?")
    .get(m.id);
  res.json({ ...fmt(m), chapter_count: n, followed_by: m.followers + b });
});

router.get("/:id/bookmark", requireAuth, (req, res) => {
  const row = db
    .prepare("SELECT 1 FROM bookmarks WHERE user_id = ? AND manga_id = ?")
    .get(req.user.id, req.params.id);
  res.json({ bookmarked: !!row });
});

// Series terkait: manga lain dengan genre paling banyak yang sama
router.get("/:id/related", (req, res) => {
  const m = db
    .prepare("SELECT id, genres FROM manga WHERE id = ?")
    .get(req.params.id);
  if (!m) return res.status(404).json({ error: "Manga tidak ditemukan" });
  const mine = new Set(JSON.parse(m.genres));
  const limit = Math.min(Math.max(parseInt(req.query.limit) || 7, 1), 20);
  const rows = db
    .prepare(
      `SELECT x.*, (SELECT MAX(number) FROM chapters WHERE manga_id = x.id) AS latest_chapter
       FROM manga x WHERE x.id != ?`,
    )
    .all(m.id)
    .map((x) => ({
      ...fmt(x),
      score: JSON.parse(x.genres).filter((g) => mine.has(g)).length,
    }))
    .sort((a, b) => b.score - a.score || (b.rating ?? 0) - (a.rating ?? 0))
    .slice(0, limit)
    .map(({ score, ...rest }) => rest);
  res.json({ data: rows });
});

router.post("/:id/bookmark", requireAuth, (req, res) => {
  if (!db.prepare("SELECT 1 FROM manga WHERE id = ?").get(req.params.id)) {
    return res.status(404).json({ error: "Manga tidak ditemukan" });
  }
  db.prepare(
    "INSERT OR IGNORE INTO bookmarks (user_id, manga_id) VALUES (?, ?)",
  ).run(req.user.id, req.params.id);
  res.status(201).json({ bookmarked: true });
});

router.delete("/:id/bookmark", requireAuth, (req, res) => {
  db.prepare("DELETE FROM bookmarks WHERE user_id = ? AND manga_id = ?").run(
    req.user.id,
    req.params.id,
  );
  res.status(204).end();
});

router.post("/", admin, validate(mangaSchema), (req, res) => {
  const {
    title,
    author,
    description,
    status,
    genres,
    cover_url,
    banner_url,
    type,
    released,
    artist,
    is_color,
  } = req.body;
  const poster =
    db.prepare("SELECT name FROM users WHERE id = ?").get(req.user.id)?.name ||
    "admin";
  const { lastInsertRowid } = db
    .prepare(
      "INSERT INTO manga (title, author, description, status, genres, cover_url, banner_url, type, released, artist, is_color, posted_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    .run(
      title,
      author,
      description,
      status,
      JSON.stringify(genres),
      cover_url ?? null,
      banner_url ?? null,
      type,
      released ?? null,
      artist,
      is_color ? 1 : 0,
      poster,
    );
  const m = db.prepare("SELECT * FROM manga WHERE id = ?").get(lastInsertRowid);
  res.status(201).json(fmt(m));
});

router.put("/:id", admin, validate(mangaSchema), (req, res) => {
  const {
    title,
    author,
    description,
    status,
    genres,
    cover_url,
    banner_url,
    type,
    released,
    artist,
    is_color,
  } = req.body;
  const info = db
    .prepare(
      "UPDATE manga SET title=?, author=?, description=?, status=?, genres=?, cover_url=?, banner_url=?, type=?, released=?, artist=?, is_color=?, updated_at=CURRENT_TIMESTAMP WHERE id=?",
    )
    .run(
      title,
      author,
      description,
      status,
      JSON.stringify(genres),
      cover_url ?? null,
      banner_url ?? null,
      type,
      released ?? null,
      artist,
      is_color ? 1 : 0,
      req.params.id,
    );
  if (!info.changes)
    return res.status(404).json({ error: "Manga tidak ditemukan" });
  res.json(
    fmt(db.prepare("SELECT * FROM manga WHERE id = ?").get(req.params.id)),
  );
});

router.delete("/:id", admin, (req, res) => {
  const info = db.prepare("DELETE FROM manga WHERE id = ?").run(req.params.id);
  if (!info.changes)
    return res.status(404).json({ error: "Manga tidak ditemukan" });
  res.status(204).end();
});

// ---- Chapters ----
router.get("/:id/chapters", (req, res) => {
  const rows = db
    .prepare(
      "SELECT id, number, title, created_at FROM chapters WHERE manga_id = ? ORDER BY number",
    )
    .all(req.params.id);
  res.json(rows);
});

router.get("/:id/chapters/:number", (req, res) => {
  const c = db
    .prepare("SELECT * FROM chapters WHERE manga_id = ? AND number = ?")
    .get(req.params.id, req.params.number);
  if (!c) return res.status(404).json({ error: "Chapter tidak ditemukan" });
  res.json({ ...c, pages: JSON.parse(c.pages) });
});

router.post("/:id/chapters", admin, validate(chapterSchema), (req, res) => {
  if (!db.prepare("SELECT 1 FROM manga WHERE id = ?").get(req.params.id)) {
    return res.status(404).json({ error: "Manga tidak ditemukan" });
  }
  const { number, title, pages } = req.body;
  try {
    const { lastInsertRowid } = db
      .prepare(
        "INSERT INTO chapters (manga_id, number, title, pages) VALUES (?,?,?,?)",
      )
      .run(req.params.id, number, title, JSON.stringify(pages));
    db.prepare(
      "UPDATE manga SET updated_at = CURRENT_TIMESTAMP WHERE id = ?",
    ).run(req.params.id);
    res
      .status(201)
      .json({
        id: lastInsertRowid,
        manga_id: +req.params.id,
        number,
        title,
        pages,
      });
  } catch (e) {
    if (String(e.message).includes("UNIQUE")) {
      return res.status(409).json({ error: "Nomor chapter sudah ada" });
    }
    throw e;
  }
});

router.delete("/:id/chapters/:number", admin, (req, res) => {
  const info = db
    .prepare("DELETE FROM chapters WHERE manga_id = ? AND number = ?")
    .run(req.params.id, req.params.number);
  if (!info.changes)
    return res.status(404).json({ error: "Chapter tidak ditemukan" });
  res.status(204).end();
});

export default router;
