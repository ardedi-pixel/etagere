import { createRequire } from 'module';
const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.env.BASE || 'http://localhost:8123';
const browser = await chromium.launch();
const page = await browser.newPage();
page.on('console', m => console.log('[console]', m.text()));
page.on('pageerror', e => console.log('[pageerror]', e.message));
await page.goto(base + '/tests/ocr-harness.html');
await page.waitForFunction(() => window.ready);
const cases = (process.argv[2] || 'film.png:watchlist,series.png:watchlist,book.png:watchlist,manga.png:watchlist,product.png:wishlist,product.png:watchlist,blank.jpg:watchlist').split(',');
for (const c of cases) {
  const [file, space] = c.split(':');
  const r = await page.evaluate(([f, s]) => window.runOcr(f, s), [file, space]);
  console.log(`\n=== ${file} (${space}) ${r.ms} ms`);
  if (process.env.LINES) console.log(r.lines);
  console.log(JSON.stringify({ title: r.title, cands: r.titleCandidates, type: r.type, category: r.category, why: r.categoryReasons, conf: r.confidence, creator: r.creator, price: r.price, domain: r.domain, url: r.visibleUrl }, null, 1));
}
await browser.close();
