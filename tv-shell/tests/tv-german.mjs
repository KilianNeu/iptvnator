/**
 * One group over all German ones, filtered by year, rating and genre with the
 * D-pad. Needs devserver/run-dev.sh and a home server at HOME_SERVER whose
 * MDBList answers name year and genres.
 */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('@playwright/test');
const HOME = process.env.HOME_SERVER ?? 'http://127.0.0.1:4333';
const TOKEN = process.env.HOME_TOKEN ?? 'test1234';
const APP = 'http://127.0.0.1:43330';
let failures = 0;
const check = (ok, message) => {
    if (!ok) failures += 1;
    console.log((ok ? '  ✓ ' : '  ✗ ') + message);
};
const b = await chromium.launch(
    process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}
);
const cats = [
    { category_id: '1', category_name: 'EN | MOVIES', parent_id: 0 },
    { category_id: '2', category_name: 'DE | NEU', parent_id: 0 },
    { category_id: '3', category_name: 'DE | WESTERN', parent_id: 0 },
];
const film = (id, category) => ({
    num: id,
    name: `Film ${id}`,
    stream_type: 'movie',
    stream_id: id,
    stream_icon: '',
    category_id: category,
    container_extension: 'mp4',
    added: String(1700000000 + id),
    tmdb: String(5000 + id),
});
const vods = [
    ...[...Array(30)].map((_, k) => film(100 + k, '1')),
    ...[...Array(40)].map((_, k) => film(200 + k, '2')),
    ...[...Array(20)].map((_, k) => film(300 + k, '3')),
];
// What the test's MDBList says about a film.
const yearOf = (id) => 1990 + ((5000 + id) % 37);
const scoreOf = (id) => 50 + ((5000 + id) % 45);
async function tv() {
    const context = await b.newContext({
        viewport: { width: 1280, height: 720 },
    });
    const page = await context.newPage();
    page.on('pageerror', (e) => console.log('ERR', e.message.slice(0, 200)));
    await page.route(/\/xtream\b.*action=/, async (r) => {
        const q = new URL(r.request().url()).searchParams;
        const payload = {
            get_vod_categories: cats,
            get_vod_streams: vods,
            get_vod_info: {
                info: { name: 'Film', plot: 'x', backdrop_path: [] },
                movie_data: vods.find(
                    (v) => String(v.stream_id) === q.get('vod_id')
                ),
            },
        }[q.get('action')];
        return payload
            ? r.fulfill({ json: { action: q.get('action'), payload } })
            : r.continue();
    });
    return page;
}
const page = await tv();
await page.goto(`${APP}/workspace/settings/server`);
await page.locator('[data-test-id=source-server-url]').fill(HOME);
await page.locator('[data-test-id=source-server-token]').fill(TOKEN);
await page.locator('[data-test-id=source-server-connect]').click();
await page.waitForTimeout(5000);
await page.goto(`${APP}/workspace/sources`);
await page.getByRole('button', { name: 'Add Xtream', exact: true }).click();
await page.waitForTimeout(800);
const inputs = page.locator('mat-dialog-container input:visible');
const values = ['Mock', 'http://127.0.0.1:43331', 'user', 'pass'];
for (let i = 0, j = 0; i < (await inputs.count()) && j < 4; i++) {
    if (
        ['checkbox', 'radio'].includes(await inputs.nth(i).getAttribute('type'))
    )
        continue;
    await inputs.nth(i).fill(values[j++]);
}
await page
    .locator('mat-dialog-container')
    .getByRole('button', { name: /^Add/ })
    .last()
    .click();
await page.waitForTimeout(5000);
const vod = page.url().replace(/\/(live|vod|series|dashboard).*$/, '') + '/vod';
await page.goto(vod);
await page.waitForTimeout(4000);
await page.goto(`${APP}/workspace/settings/tmdb`);
await page.waitForTimeout(2500);
await page.locator('[data-test-id=mdblist-api-key]').fill('good-key');
await page.locator('[data-test-id=mdblist-save]').click();
await page.waitForTimeout(5000);
await page.goto(vod);
await page.waitForTimeout(5000);
const groups = (await page.locator('.category-item').allTextContents()).map(
    (t) => t.replace(/\s+/g, ' ').trim()
);
check(/^★ Alle deutschen 60$/.test(groups[0]), `groups: ${groups.join(' | ')}`);
await page.locator('.category-item').first().click();
await page.waitForTimeout(2500);
const ids = () =>
    page
        .locator('app-grid-list')
        .innerText()
        .then((t) => [...t.matchAll(/Film (\d+)/g)].map((m) => Number(m[1])));
let shown = await ids();
check(
    shown.length > 20 && shown.every((id) => id >= 200),
    `German films only: ${shown.length}`
);
const chips = (await page.locator('app-catalog-genre-bar').innerText())
    .replace(/\s+/g, ' ')
    .trim();
check(/Comedy 30/.test(chips) && /Horror 30/.test(chips), `genres: ${chips}`);
await page.screenshot({ path: '/tmp/german.png' });

const pick = async (trigger, menu, text) => {
    await page.locator('.refine-action').click();
    await page.locator(trigger).click();
    await page.waitForTimeout(400);
    await page.locator(`${menu} button`, { hasText: text }).first().click();
    await page.waitForTimeout(900);
};
await page.locator('[data-testid=genre-chip-comedy]').click();
await page.waitForTimeout(700);
shown = await ids();
check(
    shown.length > 0 && shown.every((id) => id % 2 === 1),
    `comedies: ${shown.length}`
);
await pick('.refine-year-trigger', '.refine-year-menu', '2010–2019');
await page.screenshot({ path: '/tmp/german-year.png' });
shown = await ids();
const from2010 = (id) => yearOf(id) >= 2010 && yearOf(id) <= 2019;
const expected = vods.filter(
    (v) => v.stream_id >= 200 && v.stream_id % 2 && from2010(v.stream_id)
).length;
check(
    shown.length === expected && shown.every(from2010),
    `comedies of the 2010s: ${shown.length} of ${expected}`
);
await pick('.refine-rating-trigger', '.refine-rating-menu', '7.0');
shown = await ids();
check(
    shown.every((id) => from2010(id) && id % 2 && scoreOf(id) >= 70),
    `and 7.0 or better: ${shown.join()}`
);
await page.locator('.year-refinement-chip').click();
await page.waitForTimeout(700);
const wider = await ids();
check(wider.length > shown.length, 'the year chip takes the year off again');
await page.locator('.category-item').nth(2).click();
await page.waitForTimeout(1200);
check(
    /DE \| NEU|DE \| WESTERN/.test(
        await page.locator('.category-title').innerText()
    ),
    'the single groups still work'
);
await page.goto(`${vod}/990000049/205`);
await page.waitForTimeout(3000);
check(
    (await page.locator('[data-testid=vod-primary-action]').count()) === 1,
    'a film opens from the group'
);
await b.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
