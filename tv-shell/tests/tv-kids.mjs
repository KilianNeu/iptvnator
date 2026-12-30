/**
 * A kids profile shows children's groups only; the grown-up profile is asked
 * how a film was and told about new episodes of favorite series. Needs
 * devserver/run-dev.sh and a home server at HOME_SERVER with HOME_TOKEN.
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

await open('/workspace/settings/server');
await page.locator('[data-test-id=source-server-url]').fill(HOME);
await page.locator('[data-test-id=source-server-token]').fill(TOKEN);
await page.locator('[data-test-id=source-server-connect]').click();
await pause(5000);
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

// ---- grown-up: rating a film, new episodes
await open(`${base}/vod/1/101`);
const verdict = page.locator('[data-testid=film-verdict]');
check(!(await verdict.count()), 'a film not started yet is not asked about');
await page.locator('[data-testid=vod-primary-action]').focus();
const away = (minutes) =>
    page.evaluate((ms) => {
        window.__tvShell.setForeground(false);
        const real = Date.now;
        Date.now = () => real() + ms;
        window.__tvShell.setForeground(true);
        Date.now = real;
    }, minutes * 60000);
await away(3);
await pause(800);
check(
    !(await verdict.count()),
    'a short look into another player asks nothing'
);
await away(95);
await pause(900);
check(
    (await verdict.count()) === 1 &&
        (await page.evaluate(() => document.activeElement.dataset.testid)) ===
            'film-verdict-great',
    'after 95 minutes in another player the remote is on the first answer'
);
await page.screenshot({ path: '/tmp/verdict.png' });
await page.keyboard.press('ArrowRight');
await page.keyboard.press('ArrowRight');
await page.keyboard.press('Enter');
await pause(700);
let stored = (await api('/ratings/verdicts')).items;
check(
    stored.length === 1 && stored[0].verdict === 'bad' && stored[0].tmdbId > 0,
    `stored: ${JSON.stringify(stored)}`
);
await open(`${base}/vod/1/101`);
check(
    (await page
        .locator('[data-testid=film-verdict-bad]')
        .getAttribute('aria-pressed')) === 'true',
    'the answer is shown on the next visit'
);
await page.locator('[data-testid=film-verdict-bad]').click();
await pause(700);
stored = (await api('/ratings/verdicts')).items;
check(stored.length === 0, 'a second press takes it back');

await open(`${base}/series/1/201`);
await page
    .locator('button[data-testid*=favorite], [data-testid*=favorite] button')
    .first()
    .click();
await pause(1000);
await open('/workspace/dashboard', 10000);
const fresh = await text('[data-test-id=dashboard-new-episodes-rail]');
check(/Krimi Nacht/.test(fresh) && /2 new/.test(fresh), `rail: ${fresh}`);
await page.screenshot({ path: '/tmp/new-episodes.png' });

// ---- the kids profile
await open('/workspace/settings/parental');
await page
    .locator(
        '[data-test-id=parental-lock-enabled] button, [data-test-id=parental-lock-enabled] input'
    )
    .first()
    .click();
await pause(800);
await enterPin();
await api('/api/v1/profiles', 'PATCH', { enabled: true });
const kid = await api('/api/v1/profiles', 'POST', { name: 'Kind', kids: true });
const kidId =
    kid.id ?? kid.profile?.id ?? kid.profiles?.find((p) => p.kids)?.id;
await open('/profile-picker');
const tile = page.locator(`[data-test-id="profile-tile-${kidId}"]`);
await tile.click();
await pause(5000);
await page.screenshot({ path: '/tmp/kids-home.png' });
watching = kidId;
for (const [section, shown, hidden] of [
    ['vod', /Igel|Zoo/, /Thriller|Serie/],
    ['series', /Biber/, /Krimi/],
    ['live', /Kinder TV|KINDER/, /Kino TV/],
]) {
    await open(`${base}/${section}`, 4500);
    const rail = await text('.category-item');
    check(
        /KINDER/.test(rail) && !/KINO|NETFLIX/.test(rail),
        `${section} groups: ${rail}`
    );
    const body = await page.evaluate(() => document.body.innerText);
    check(!hidden.test(body), `${section} shows nothing else`);
    await page.locator('.category-item', { hasText: 'KINDER' }).first().click();
    await pause(1500);
    const inside = await page.evaluate(() => document.body.innerText);
    check(shown.test(inside) && !hidden.test(inside), `${section} group opens`);
    if (section === 'vod') await page.screenshot({ path: '/tmp/kids-vod.png' });
}
await open(`${base}/search?q=Nacht`, 3500);
const searchBox = page.locator('input[type=search], input:visible').first();
await searchBox.fill('Nacht');
await pause(2500);
const found = await page.evaluate(() => document.body.innerText);
check(
    /Nacht im Zoo/.test(found) && !/Thriller|Krimi|Nacht Serie/.test(found),
    "search finds children's films only"
);
await open(`${base}/vod/1/101`);
check(
    (await page.locator('[data-test-id=parental-lock-pin]').count()) > 0 ||
        !/\/101$/.test(page.url()),
    'another film cannot be opened by its address'
);
// ---- German ratings: the test's TMDB knows some titles
if (process.env.FSK) {
    await open(`${base}/vod`, 4500);
    const rail = await text('.category-item');
    check(/Alles bis FSK 12 3/.test(rail), `groups with ratings: ${rail}`);
    await page.locator('.category-item', { hasText: 'FSK' }).click();
    await pause(1500);
    const inside = await page.evaluate(() => document.body.innerText);
    check(
        /Familienfilm/.test(inside) &&
            /Igel/.test(inside) &&
            !/Thriller|Nacht Serie|Kinderhorror/.test(inside),
        'every group up to FSK 12, nothing above it'
    );
    await page.screenshot({ path: '/tmp/kids-fsk.png' });
    await page.getByText('Familienfilm').first().click();
    await pause(3000);
    check(
        (await page.locator('[data-testid=vod-primary-action]').count()) === 1,
        `a film of another group opens: ${new URL(page.url()).pathname}`
    );
    await page.keyboard.press('Escape');
    await pause(1500);
    check(
        !(await page.locator('[data-test-id=parental-lock-pin]').count()),
        'and closes without a PIN'
    );
    await open(`${base}/vod/2/106`);
    check(
        !(await page.locator('[data-testid=vod-primary-action]').count()),
        "a film above it stays shut, in a children's group too"
    );
}
await open('/workspace/dashboard', 5000);
const home = await page.evaluate(() => document.body.innerText);
check(
    !/Krimi|Thriller/.test(home),
    'the dashboard shows nothing of the others'
);
await page.screenshot({ path: '/tmp/kids-dashboard.png' });
await open('/workspace/settings/server', 4000);
await page.locator('[data-test-id=source-server-disconnect]').first().click();
await pause(1500);
check(
    (await page.locator('[data-test-id=parental-lock-pin]').count()) === 1,
    'the local library, which has no profiles, asks for the PIN'
);
await page.keyboard.press('Escape');
await page.goto(`${APP}/profile-picker`);
await pause(2500);
await page.locator('[data-test-id="profile-tile-default"]').click();
await pause(1000);
check(
    (await page.locator('[data-test-id=parental-lock-pin]').count()) === 1,
    'leaving the profile asks for the PIN'
);
await enterPin();
await pause(3000);
watching = 'default';
await open(`${base}/vod`, 4000);
const all = await text('.category-item');
check(/KINO/.test(all) && /NETFLIX/.test(all), `after the PIN: ${all}`);

await b.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
