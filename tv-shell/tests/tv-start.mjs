/**
 * Starting on the TV: the saved server is used again without asking, and the
 * household is asked who is watching even when that server answers late. Then
 * favorites and recents open on films and series, live TV by choice, and a
 * film handed to another player is remembered. Needs devserver/run-dev.sh and
 * a home server at HOME_SERVER with HOME_TOKEN.
 */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('@playwright/test');
const HOME = process.env.HOME_SERVER ?? 'http://127.0.0.1:4333';
const TOKEN = process.env.HOME_TOKEN ?? 'test1234';
const APP = 'http://127.0.0.1:43330';
const PIN = '2468';
const DAY = 86400;
const now = Math.floor(Date.now() / 1000);
let failures = 0;
const check = (ok, message) => {
    if (!ok) failures += 1;
    console.log((ok ? '  ✓ ' : '  ✗ ') + message);
};
const groups = [
    { category_id: '1', category_name: 'DE | KINO', parent_id: 0 },
    { category_id: '2', category_name: 'DE | KINDER', parent_id: 0 },
    { category_id: '3', category_name: 'NETFLIX', parent_id: 0 },
];
const row = (id, category, name, more) => ({
    num: id,
    name,
    category_id: category,
    added: String(now - 90 * DAY),
    tmdb: String(5000 + id),
    ...more,
});
const film = (id, category, name) =>
    row(id, category, name, {
        stream_type: 'movie',
        stream_id: id,
        stream_icon: '',
        container_extension: 'mp4',
    });
const show = (id, category, name) =>
    row(id, category, name, { series_id: id, cover: '', last_modified: '1' });
const channel = (id, category, name) =>
    row(id, category, name, { stream_type: 'live', stream_id: id });
const vods = [
    film(101, '1', 'Thriller Nacht'),
    film(102, '2', 'Igel Abenteuer'),
    film(103, '3', 'Nacht Serie'),
    film(104, '2', 'Nacht im Zoo'),
    ...(process.env.FSK
        ? [film(105, '1', 'Familienfilm'), film(106, '2', 'Kinderhorror')]
        : []),
];
const shows = [show(201, '1', 'Krimi Nacht'), show(202, '2', 'Biber Bande')];
const lives = [channel(301, '1', 'Kino TV'), channel(302, '2', 'Kinder TV')];
const episode = (id, days) => ({
    id: String(id),
    episode_num: id - 900,
    title: `Folge ${id - 900}`,
    container_extension: 'mp4',
    info: {},
    added: String(now - days * DAY),
    season: 1,
});
const answers = {
    get_vod_categories: () => groups,
    get_series_categories: () => groups,
    get_live_categories: () => groups,
    get_vod_streams: () => vods,
    get_series: () => shows,
    get_live_streams: () => lives,
    get_vod_info: (q) => ({
        info: {
            name: 'Film',
            plot: 'x',
            backdrop_path: [],
            tmdb_id: 5000 + Number(q.get('vod_id')),
        },
        movie_data: vods.find((v) => String(v.stream_id) === q.get('vod_id')),
    }),
    get_series_info: () => ({
        seasons: [],
        info: { name: 'Krimi Nacht', cover: '', plot: 'x', backdrop_path: [] },
        episodes: { 1: [episode(901, 90), episode(902, 3), episode(903, 1)] },
    }),
};
const b = await chromium.launch(
    process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}
);
const context = await b.newContext({ viewport: { width: 1280, height: 720 } });
const page = await context.newPage();
page.on('pageerror', (e) => console.log('ERR', e.message.slice(0, 200)));
await page.route(/\/xtream\b.*action=/, (r) => {
    const q = new URL(r.request().url()).searchParams;
    const payload = answers[q.get('action')]?.(q);
    return payload
        ? r.fulfill({ json: { action: q.get('action'), payload } })
        : r.continue();
});
const pause = (ms) => page.waitForTimeout(ms);
/** A cold start asks who is watching; the profile used last stays. */
let watching;
const open = async (path, ms = 3500) => {
    await page.goto(`${APP}${path}`);
    if (watching) {
        await page.locator(`[data-test-id="profile-tile-${watching}"]`).click();
    }
    await pause(ms);
};
const text = async (selector) =>
    (await page.locator(selector).allTextContents())
        .join('|')
        .replace(/\s+/g, ' ');
const api = async (path, method = 'GET', body) => {
    const info = await (
        await fetch(`${HOME}/api/v1/instance`, {
            headers: { Authorization: `Bearer ${TOKEN}` },
        })
    ).json();
    const response = await fetch(`${HOME}${path}`, {
        method,
        headers: {
            Authorization: `Bearer ${TOKEN}`,
            'Content-Type': 'application/json',
            'x-iptvnator-instance-id': info.instanceId,
        },
        body: body && JSON.stringify(body),
    });
    return response.json();
};
const enterPin = async () => {
    await page.locator('[data-test-id=parental-lock-pin]').fill(PIN);
    const again = page.locator('[data-test-id=parental-lock-pin-confirm]');
    if (await again.count()) await again.fill(PIN);
    await page.locator('[data-test-id=parental-lock-pin-submit]').click();
    await pause(1200);
};

await open('/workspace/sources');
await page.getByRole('button', { name: 'Add Xtream', exact: true }).click();
await pause(800);
const inputs = page.locator('mat-dialog-container input:visible');
const values = ['Mock', 'http://127.0.0.1:43331', 'user', 'pass'];
for (let i = 0, j = 0; i < (await inputs.count()) && j < 4; i++) {
    const type = await inputs.nth(i).getAttribute('type');
    if (!['checkbox', 'radio'].includes(type))
        await inputs.nth(i).fill(values[j++]);
}
await page
    .locator('mat-dialog-container')
    .getByRole('button', { name: /^Add/ })
    .last()
    .click();
await pause(5000);
await open('/workspace/settings/server');
await page.locator('[data-test-id=source-server-url]').fill(HOME);
await page.locator('[data-test-id=source-server-token]').fill(TOKEN);
await page.locator('[data-test-id=source-server-connect]').click();
await pause(5000);
await pause(3000);
const inventory = (await api('/api/v1/sources')).entries;
check(
    inventory.length === 1 && inventory[0].source.title === 'Mock',
    `the first connection brings the local source along: ${inventory.length}`
);
const base = `/workspace/xtreams/${inventory[0]?.source.id}`;
const connected = () =>
    page.evaluate(() => !!localStorage.getItem('iptvnator:source-server'));
await open('/workspace/settings/server', 4000);
await page.locator('[data-test-id=source-server-disconnect]').first().click();
await pause(4000);
check(!(await connected()), 'the local library can be chosen for now');
await page.evaluate(() => sessionStorage.clear()); // a new start of the app
await page.goto(`${APP}/`);
await pause(4000);
check(await connected(), 'and the next start uses the server again');

await api('/api/v1/profiles', 'PATCH', { enabled: true });
await api('/api/v1/profiles', 'POST', { name: 'Zwei', kids: false });
const tile = page.locator('[data-test-id="profile-tile-default"]');
let mode = 'fast';
await page.route(`${HOME}/**`, async (r) => {
    if (mode === 'down') return r.abort();
    if (mode === 'slow') await new Promise((done) => setTimeout(done, 1500));
    return r.continue().catch(() => undefined);
});
const start = async (name) => {
    await page.goto(`${APP}/`);
    await tile.waitFor({ timeout: 16000 }).catch(() => undefined);
    check((await tile.count()) === 1, `${name}: asks who is watching`);
};
await start('server answers at once');
mode = 'slow';
await start('server answers late');
mode = 'down';
setTimeout(() => (mode = 'fast'), 5000);
await start('network comes up after the app');
await tile.click();
await pause(4000);
check(
    /workspace/.test(page.url()) && !/profile-picker/.test(page.url()),
    'the choice opens the library'
);
watching = 'default';

// ---- favorites and recents
await open('/workspace/global-favorites');
check(
    /Movies/.test(await text('.mat-button-toggle-checked')),
    'without any favorite the films are shown, not live TV'
);
const heart = page
    .locator('button[data-testid*=favorite], [data-testid*=favorite] button')
    .first();
for (const path of ['vod/1/101', 'series/1/201']) {
    await open(`${base}/${path}`);
    await heart.click();
    await pause(800);
}
for (const path of ['vod/1/101', 'vod/3/103']) {
    await open(`${base}/${path}`);
    await page.locator('[data-testid=vod-primary-action]').click();
    await pause(600);
    await page.evaluate(() =>
        window.__tvShell.externalOpened('http://other.example/rewritten')
    );
    await pause(1200);
}
const cards = page.locator('app-content-card');
for (const [path, films] of [
    [`${base}/favorites`, 1],
    ['/workspace/global-favorites', 1],
    [`${base}/recent`, 2],
    ['/workspace/global-recent', 2],
]) {
    const name = path.split('/').pop();
    await open(path);
    const tabs = await text('.content-toggle');
    check(
        /^\W*Movies\s+Series/.test(tabs) &&
            /Movies/.test(await text('.mat-button-toggle-checked')),
        `${name}: films first: ${tabs}`
    );
    check((await cards.count()) === films, `${name}: ${films} film(s)`);
    await page.screenshot({ path: `/tmp/start-${name}.png` });
    await cards.first().locator('.content-card__activation').focus();
    await page.keyboard.press('Enter');
    await pause(3000);
    check(
        (await page.locator('[data-testid=vod-primary-action]').count()) === 1,
        `${name}: OK opens the film`
    );
    await page.evaluate(() => window.__tvShell.back());
    await pause(1500);
    check(
        page.url().includes(name) && (await cards.count()) === films,
        `${name}: Back returns to the list`
    );
    if (!/favorites/.test(name)) continue;
    await open(path);
    await page.locator('mat-button-toggle', { hasText: 'Series' }).click();
    await pause(700);
    check(
        /Krimi/.test(await cards.allInnerTexts().then(String)),
        `${name}: series`
    );
}
await b.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
