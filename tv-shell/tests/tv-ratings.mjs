/** MDBList ratings: off without a key, saved in Settings with the remote, shown on a movie page. Needs devserver/run-dev.sh. */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('@playwright/test');
const b = await chromium.launch(
    process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}
);
const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();
const asked = [];
page.on(
    'request',
    (r) => r.url().endsWith('/api/mdblist') && asked.push(r.postDataJSON())
);
const cats = [...Array(60)].map((_, i) => ({
    category_id: String(100 + i),
    category_name: 'DE - KATEGORIE ' + i,
    parent_id: 0,
}));
const vods = cats.flatMap((c, i) =>
    [...Array(20)].map((_, k) => ({
        num: 1,
        name: `Film ${i}-${k} (2026)`,
        stream_type: 'movie',
        stream_id: 10000 + i * 100 + k,
        stream_icon: '',
        rating: '7',
        category_id: c.category_id,
        container_extension: 'mp4',
        added: '1700000000',
    }))
);
await page.route(/\/xtream\b.*action=/, async (r) => {
    const u = new URL(r.request().url());
    const a = u.searchParams.get('action');
    let p;
    if (a === 'get_vod_categories') p = cats;
    if (a === 'get_vod_streams') {
        const c = u.searchParams.get('category_id');
        p = c ? vods.filter((v) => v.category_id === c) : vods;
    }
    if (a === 'get_vod_info')
        p = {
            info: {
                tmdb_id: 550,
                rating_imdb: '6.1',
                name: 'Film',
                movie_image: '',
                plot: 'Im Jahr 2006 macht sich der Moderator daran, Fernsehgeschichte zu schreiben. '.repeat(
                    8
                ),
                releasedate: '2026-01-01',
                genre: 'Thriller, Drama, Krimi',
                country: 'English',
                director: 'Lance O',
                cast: 'Anna A, Bert B, Carl C, Dora D, Emil E, Fred F, Gus G, Hans H',
                youtube_trailer: 'abc12345678',
                backdrop_path: [],
            },
            movie_data: { ...vods[0], container_extension: 'mp4' },
        };
    if (p) return r.fulfill({ json: { action: a, payload: p } });
    return r.continue();
});
await page.goto('http://127.0.0.1:43330/workspace/sources');
await page.getByRole('button', { name: 'Add Xtream', exact: true }).click();
await page.waitForTimeout(800);
const f = page.locator('mat-dialog-container input:visible');
const n = await f.count();
const vals = ['Mock', 'http://127.0.0.1:43331', 'user', 'pass'];
for (let i = 0, j = 0; i < n && j < 4; i++) {
    const t = await f.nth(i).getAttribute('type');
    if (['checkbox', 'radio'].includes(t)) continue;
    await f.nth(i).fill(vals[j++]);
}
await page
    .locator('mat-dialog-container')
    .getByRole('button', { name: /^Add/ })
    .last()
    .click();
await page.waitForTimeout(4000);
await page.goto(
    page.url().replace(/\/(live|vod|series|dashboard).*$/, '') + '/vod'
);
await page.waitForTimeout(4000);
await page.locator('.category-item').nth(0).click();
await page.waitForTimeout(1500);
await page
    .locator(
        'main .grid-list__item, main [data-test-id*=card], main mat-card, main .card'
    )
    .first()
    .click();
await page.waitForTimeout(2500);
let failures = 0;
const check = (ok, message) => {
    if (!ok) failures += 1;
    console.log((ok ? '  ✓ ' : '  ✗ ') + message);
};
const chips = async () =>
    (
        await page
            .locator('app-external-ratings app-meta-chip')
            .allTextContents()
    ).map((t) => t.trim());
const moviePage = page.url();
check(
    (await chips()).join('|') === '★ 6.1',
    `without a key only the provider score: ${await chips()}`
);
check(asked.length === 0, 'without a key nothing is asked');

await page.goto('http://127.0.0.1:43330/workspace/settings/tmdb');
await page.waitForTimeout(3000);
const field = page.locator('[data-test-id=mdblist-api-key]');
const save = page.locator('[data-test-id=mdblist-save]');
const status = page.locator('[data-test-id=mdblist-status]');
await page.screenshot({ path: '/tmp/settings.png' });
await field.evaluate((e) => e.focus());
await page.keyboard.press('ArrowDown');
await page.waitForTimeout(300);
check(
    await save.evaluate((e) => e === document.activeElement),
    'Down from the key field reaches Save'
);
await field.fill('wrong');
await save.click();
await page.waitForTimeout(500);
check(
    /rejects/.test(await status.textContent()),
    `wrong key: ${await status.textContent()}`
);
await field.fill('good-key');
await save.click();
await page.waitForTimeout(500);
check(
    /works/.test(await status.textContent()),
    `good key: ${await status.textContent()}`
);

asked.length = 0;
await page.goto(moviePage);
await page.waitForTimeout(5000);
check(
    (await chips()).join('|') ===
        'IMDb 7.4|RT 88 %|Metacritic 71|Letterboxd 3.9',
    `with a key: ${await chips()}`
);
await page.screenshot({ path: '/tmp/movie.png' });
await page.reload();
await page.waitForTimeout(5000);
check(
    (await chips()).length === 4 && asked.length === 1,
    `the second visit is served from the cache (${asked.length} request)`
);
await b.close();
process.exit(failures ? 1 : 0);
