/**
 * Ratings shared through the home server, German and English titles only, the
 * rating filter and the "For you" row. Needs devserver/run-dev.sh and a home
 * server at HOME_SERVER with the token HOME_TOKEN.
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
    { category_id: '1', category_name: 'DE | KINO', parent_id: 0 },
    { category_id: '2', category_name: 'FR | CINEMA', parent_id: 0 },
    { category_id: '3', category_name: 'NETFLIX', parent_id: 0 },
];
const film = (id, category, name) => ({
    num: id,
    name,
    stream_type: 'movie',
    stream_id: id,
    stream_icon: '',
    rating: '5',
    category_id: category,
    container_extension: 'mp4',
    added: String(1700000000 + id),
    tmdb: String(5000 + id),
});
const vods = [
    ...[...Array(40)].map((_, k) => film(100 + k, '1', `Film ${100 + k}`)),
    ...[...Array(10)].map((_, k) => film(200 + k, '2', `Film français ${k}`)),
    film(300, '3', 'Netflix Film'),
    film(301, '3', 'PL - Film polski'),
];
async function tv() {
    const context = await b.newContext({
        viewport: { width: 1280, height: 720 },
    });
    const page = await context.newPage();
    page.on('pageerror', (e) => console.log('ERR', e.message.slice(0, 200)));
    page.asked = [];
    page.on('request', (r) => page.asked.push(new URL(r.url())));
    await page.route(/\/xtream\b.*action=/, async (r) => {
        const u = new URL(r.request().url());
        const a = u.searchParams.get('action');
        const payload =
            a === 'get_vod_categories'
                ? cats
                : a === 'get_vod_streams'
                  ? vods
                  : a === 'get_vod_info'
                    ? {
                          info: {
                              name: 'Film',
                              movie_image: '',
                              plot: 'x',
                              backdrop_path: [],
                              youtube_trailer: 'abc12345678',
                          },
                          movie_data: vods.find(
                              (v) =>
                                  String(v.stream_id) ===
                                  u.searchParams.get('vod_id')
                          ),
                      }
                    : null;
        return payload
            ? r.fulfill({ json: { action: a, payload } })
            : r.continue();
    });
    return page;
}
const home = async (path, body) =>
    (
        await fetch(`${HOME}/ratings/${path}`, {
            method: body ? 'POST' : 'GET',
            headers: {
                Authorization: `Bearer ${TOKEN}`,
                'Content-Type': 'application/json',
            },
            body: body && JSON.stringify(body),
        })
    ).json();
const ratings = (page) =>
    page
        .locator('app-grid-list [data-test-id=grid-meta] .rating')
        .allTextContents()
        .then((all) => all.map((t) => t.replace(/\s+/g, ' ').trim()));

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
const rail = (await page.locator('.category-item').allTextContents()).join('|');
check(
    /KINO/.test(rail) && /NETFLIX/.test(rail) && !/CINEMA/.test(rail),
    `categories: ${rail.replace(/\s+/g, ' ')}`
);
const provider = page.asked.filter((u) =>
    /provider-targets|\/xtream$/.test(u.pathname)
);
check(
    provider.length > 3 && provider.every((u) => u.origin === APP),
    'provider requests stay on the device'
);
check(
    (await home('status')).titles === 42,
    `reported titles: ${(await home('status')).titles}`
);

await page.goto(`${APP}/workspace/settings/tmdb`);
await page.waitForTimeout(2500);
await page.locator('[data-test-id=mdblist-api-key]').fill('good-key');
await page.locator('[data-test-id=mdblist-save]').click();
await page.waitForTimeout(1500);
check(
    /works/.test(
        await page.locator('[data-test-id=mdblist-status]').textContent()
    ),
    'key accepted through the home server'
);
await page.waitForTimeout(3000);
const state = await home('status');
check(
    state.open === 0 && state.hasKey,
    `filled in the background: ${JSON.stringify(state)}`
);

// A second device: no key of its own.
const other = await tv();
await other.goto(`${APP}/workspace/settings/server`);
await other.locator('[data-test-id=source-server-url]').fill(HOME);
await other.locator('[data-test-id=source-server-token]').fill(TOKEN);
await other.locator('[data-test-id=source-server-connect]').click();
await other.waitForTimeout(5000);
await other.goto(`${vod}/1`);
await other.waitForTimeout(5000);
const shown = await ratings(other);
check(
    shown.length > 5 && shown.every((r) => /\d+ %/.test(r)),
    `cards on the second device: ${shown.slice(0, 5)}`
);
check(
    !other.asked.some((u) => u.pathname === '/api/mdblist'),
    'the second device never asks MDBList itself'
);
await other.locator('.refine-action').click();
await other.locator('.refine-rating-trigger').click();
await other.waitForTimeout(400);
await other.locator('.refine-rating-menu button', { hasText: '7.5' }).click();
await other.waitForTimeout(1200);
const good = (await ratings(other)).map((r) =>
    Number.parseInt(r.replace(/\D/g, ''), 10)
);
check(good.length > 0 && good.every((r) => r >= 75), `7.5 and higher: ${good}`);
await other.screenshot({ path: '/tmp/discover-filter.png' });

await home('picks', {
    items: [
        {
            mediaType: 'movie',
            tmdbId: 5105,
            title: 'Film 105',
            year: 2026,
            reason: 'wie Dark',
        },
        { mediaType: 'movie', tmdbId: 99, title: 'Nicht im Angebot' },
    ],
});
await other.goto(`${APP}/workspace/dashboard`);
await other.waitForTimeout(4000);
const picks = other.locator('[data-test-id=dashboard-house-picks-rail]');
const text = (await picks.count())
    ? (await picks.innerText()).replace(/\s+/g, ' ')
    : '';
check(
    /Film 105/.test(text) && /wie Dark/.test(text) && !/Nicht im/.test(text),
    `For you: ${text}`
);
await other.screenshot({ path: '/tmp/discover-picks.png' });
await picks
    .locator('a, button')
    .filter({ hasText: 'Film 105' })
    .first()
    .click();
await other.waitForTimeout(3000);
check(/\/vod\/1\/105$/.test(other.url()), `opens ${other.url()}`);
await other.evaluate(() => {
    window.__tvShellYoutube = true;
    window.__asked = [];
    const open = window.__tvShell.openYoutube;
    window.__tvShell.openYoutube = (id) => {
        window.__asked.push(id);
        return open(id);
    };
});
const trailer = other.locator('main button', { hasText: /trailer/i }).first();
if (!(await trailer.count()))
    await other.locator('main button:has-text("more_horiz")').click();
await other.waitForTimeout(500);
await other
    .locator('button, [role=menuitem]')
    .filter({ hasText: /trailer/i })
    .first()
    .click();
await other.waitForTimeout(600);
check(
    (await other.evaluate(() => window.__asked.join())) === 'abc12345678' &&
        !(await other.locator('app-trailer-dialog').count()),
    'the trailer goes to the YouTube app'
);
await b.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
