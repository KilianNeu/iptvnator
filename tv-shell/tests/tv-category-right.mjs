/** Right from the category list: the page beside it, never the list's own toolbar. Down in the side rail: Settings. Needs devserver/run-dev.sh. */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('@playwright/test');
const b = await chromium.launch(
    process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}
);
const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();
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
const active = () => page.evaluate(() => window.__tvShell.state().active);
const press = async (key) => {
    await page.keyboard.press(key);
    await page.waitForTimeout(250);
    return active();
};
const focusCategory = (n) =>
    page.evaluate(
        (i) => document.querySelectorAll('.category-item')[i].focus(),
        n
    );
let failures = 0;
const check = (ok, message) => {
    if (!ok) failures += 1;
    console.log((ok ? '  ✓ ' : '  ✗ ') + message);
};
for (const n of [0, 1, 3, 5, 9]) {
    await focusCategory(n);
    const landed = await press('ArrowRight');
    check(
        /play-btn/.test(landed),
        `Right from category ${n} beside a movie page: ${landed}`
    );
}
check(
    /category-item/.test(await press('ArrowLeft')),
    'Left from Play returns to the categories'
);
await page.locator('.category-item').nth(3).click();
await page.waitForTimeout(2000);
for (const n of [0, 4]) {
    await focusCategory(n);
    const landed = await press('ArrowRight');
    check(
        /mat-card/.test(landed),
        `Right from category ${n} beside the grid: ${landed}`
    );
}
// Down walks the whole side rail to Settings, also beside a category list.
await page.evaluate(() => document.querySelector('.app-rail a').focus());
let foot = '';
for (let n = 0; n < 14; n += 1) {
    await press('ArrowDown');
    foot = await page.evaluate(() =>
        document.activeElement.getAttribute('aria-label')
    );
}
check(
    foot === 'Open settings',
    `Down through the rail ends on Settings: ${foot}`
);
await press('ArrowUp');
check(
    await page.evaluate(() => !!document.activeElement.closest('.app-rail')),
    'Up from Settings stays in the rail'
);
await b.close();
process.exit(failures ? 1 : 0);
