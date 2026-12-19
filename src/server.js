import "dotenv/config";

if (!process.env.JWT_SECRET) {
  console.error("JWT_SECRET belum diatur di file .env");
  process.exit(1);
}

const { default: app } = await import("./app.js");
const { scrapeBatch } = await import("./import-manhwadesu.js");
const port = process.env.PORT || 3000;
const interval = Number(process.env.SCRAPE_INTERVAL_MINUTES || 360);
const batchSize = Number(process.env.SCRAPE_BATCH_SIZE || 3);
const enabled = process.env.SCRAPE_ENABLED !== "false";
if (
  enabled &&
  (!Number.isSafeInteger(interval) ||
    interval < 1 ||
    interval > 35791 ||
    !Number.isSafeInteger(batchSize) ||
    batchSize < 1)
) {
  throw new Error(
    "Interval scraping harus 1–35791 menit dan ukuran batch harus bilangan bulat positif.",
  );
}

async function runScraper() {
  try {
    await scrapeBatch(batchSize);
  } catch (error) {
    console.error("Scraper:", error.message);
  } finally {
    setTimeout(runScraper, interval * 60000).unref();
  }
}

app.listen(port, () => {
  console.log(`Manga API berjalan di http://localhost:${port}`);
  if (enabled) void runScraper();
});
