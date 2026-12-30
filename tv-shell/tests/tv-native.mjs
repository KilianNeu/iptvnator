/**
 * Films start in Android's own player, and leaving it leads back to the page
 * the film was started from. Needs devserver/run-dev.sh.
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
await page.addInitScript(() => {
    window.sent = [];
    window.iptvnatorAndroidPlaybackEnabled = true;
    window.iptvnatorAndroidScopedCheckpoints = true;
    window.TvShell = {
        postMessage: (text) => window.sent.push(JSON.parse(text)),
        addEventListener() {},
    };
});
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
const base = new URL(page.url()).pathname.replace(
    /\/(live|vod|series|dashboard).*$/,
    ''
);
const native = () =>
    page.evaluate(() => window.sent.filter((m) => /native/i.test(m[0])));
await open(`${base}/vod/1/101`);
await page.locator('[data-testid=vod-primary-action]').click();
await pause(2500);
const sent = await native();
check(sent.length === 1, `handed over once: ${sent.map((m) => m[0])}`);
const id = sent[0]?.flat().find((v) => v?.id)?.id ?? sent[0]?.[1];
await page.evaluate(
    (id) =>
        window.dispatchEvent(
            new CustomEvent('iptvnator:android-playback-result', {
                detail: {
                    id,
                    result: {
                        positionMs: 60000,
                        durationMs: 600000,
                        playedMs: 60000,
                        started: true,
                    },
                },
            })
        ),
    typeof id === 'object' ? id.id : id
);
await pause(3000);
check(
    /vod\/1\/101/.test(page.url()) &&
        !(await page.locator('app-web-player-view').count()),
    `Back leads to the film's page: ${new URL(page.url()).pathname}`
);
check((await native()).length === 1, 'and does not start it again');
const focused = await page.evaluate(
    () =>
        document.activeElement?.dataset.testid ??
        document.activeElement?.tagName
);
check(focused !== 'BODY', `the remote is on ${focused}`);
await page.screenshot({ path: '/tmp/native-back.png' });
await open(`${base}/recent`);
check(
    (await page.locator('app-content-card').count()) === 1,
    'the film is in the recently viewed list'
);
await b.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
