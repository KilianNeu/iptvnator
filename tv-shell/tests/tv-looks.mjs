/**
 * The TV looks (Kinosaal, Wohnzimmer, Nachtruhe): chosen in Settings, kept
 * after a restart, readable and reachable with the D-pad. Needs
 * devserver/run-dev.sh. SHOTS=<dir> saves pictures, ART=<dir> serves
 * <name>.jpg and <name>-breit.jpg as covers and backdrops.
 */
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('@playwright/test');
const APP = 'http://127.0.0.1:43330';
const { SHOTS, ART } = process.env;
const now = Math.floor(Date.now() / 1000);
let failures = 0;
const check = (ok, message) => {
    if (!ok) failures += 1;
    console.log((ok ? '  ✓ ' : '  ✗ ') + message);
};
const TITLES = {
    leuchtturm: 'Der letzte Leuchtturm',
    nordlicht: 'Nordlicht',
    stadt: 'Stadt ohne Schatten',
    wueste: 'Wüstenfunk',
    tiefsee: 'Tiefsee 9',
    baumhaus: 'Das Baumhaus',
};
const names = Object.keys(TITLES);
const cover = (name) => `http://art.example/${name}.jpg`;
const groups = [{ category_id: '1', category_name: 'DE | KINO', parent_id: 0 }];
const vods = [0, 1, 2].flatMap((round) =>
    names.map((name, index) => ({
        num: index + 1,
        name: round ? `${TITLES[name]} ${round + 1}` : TITLES[name],
        category_id: '1',
        added: String(now - (round * 6 + index) * 3600),
        stream_type: 'movie',
        stream_id: 100 + round * 10 + index,
        stream_icon: cover(name),
        rating: String(9 - index / 4),
        container_extension: 'mp4',
    }))
);
const lives = ['Sender Eins', 'Kinderkanal', 'Sport Live'].map((name, i) => ({
    num: i + 1,
    name,
    category_id: '1',
    added: String(now),
    stream_type: 'live',
    stream_id: 300 + i,
}));
const answers = {
    get_vod_categories: () => groups,
    get_series_categories: () => groups,
    get_live_categories: () => groups,
    get_vod_streams: () => vods,
    get_series: () => [],
    get_live_streams: () => lives,
    get_vod_info: (q) => {
        const movie = vods.find((v) => String(v.stream_id) === q.get('vod_id'));
        const name = names[(Number(q.get('vod_id')) - 100) % 10];
        return {
            info: {
                name: movie.name,
                plot: 'Ein Wärter, eine Insel und ein Licht, das jede Nacht jemand anderes einschaltet.',
                genre: 'Mystery, Drama',
                releasedate: '2025-03-01',
                rating: movie.rating,
                duration: '01:52:00',
                duration_secs: 6720,
                movie_image: cover(name),
                backdrop_path: [cover(`${name}-breit`)],
            },
            movie_data: movie,
        };
    },
};
const b = await chromium.launch(
    process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}
);
const context = await b.newContext({
    viewport: { width: 1280, height: 720 },
    locale: 'de-DE',
});
const page = await context.newPage();
page.on('pageerror', (e) => console.log('ERR', e.message.slice(0, 200)));
await page.route('http://art.example/**', (r) => {
    const file = `${ART}${new URL(r.request().url()).pathname}`;
    return ART && existsSync(file)
        ? r.fulfill({
              body: readFileSync(file),
              contentType: 'image/jpeg',
              headers: { 'access-control-allow-origin': '*' },
          })
        : r.fulfill({ status: 404 });
});
await page.route(/\/xtream\b.*action=/, (r) => {
    const q = new URL(r.request().url()).searchParams;
    const payload = answers[q.get('action')]?.(q);
    return payload
        ? r.fulfill({ json: { action: q.get('action'), payload } })
        : r.continue();
});
const pause = (ms) => page.waitForTimeout(ms);
const open = async (path, ms = 3500) => {
    await page.goto(`${APP}${path}`);
    await pause(ms);
};
const shot = (name) =>
    SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png` });

await open('/workspace/sources');
await page
    .getByRole('button', { name: /Add Xtream|Xtream hinzufügen/ })
    .first()
    .click();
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
    .getByRole('button', { name: /^Add|hinzufügen/ })
    .last()
    .click();
await pause(5000);
const base = new URL(page.url()).pathname.replace(
    /\/(live|vod|series|dashboard).*$/,
    ''
);
for (const id of [105, 104, 103, 102, 101, 100]) {
    await open(`${base}/vod/1/${id}`, 2200);
    await page
        .locator(
            'button[data-testid*=favorite], [data-testid*=favorite] button'
        )
        .first()
        .click();
    await pause(500);
}
await open(`${base}/live/1`, 3000);
const stars = page.locator('app-channel-list-item .action-buttons button:first-child');
for (let i = 0; i < 3; i++) {
    await stars.nth(i).click({ force: true });
    await pause(400);
}

const LOOKS = {
    KINOSAAL_THEME: ['kinosaal', 'Outfit', 'top'],
    WOHNZIMMER_THEME: ['wohnzimmer', 'Nunito', 'side'],
    NACHTRUHE_THEME: ['nachtruhe', 'Figtree', 'top'],
};
const focus = () =>
    page.evaluate(() => {
        const el =
            document.querySelector('.tvshell-focus') ?? document.activeElement;
        return {
            region: el.closest('main')
                ? 'page'
                : el.closest('.app-rail')
                  ? 'menu'
                  : el.closest('header')
                    ? 'header'
                    : '',
            text: el.dataset?.label ?? el.getAttribute('aria-label') ?? '',
        };
    });
const press = async (key, times = 1) => {
    for (let i = 0; i < times; i++) {
        await page.keyboard.press(key);
        await pause(250);
    }
    return focus();
};
for (const [value, [id, font, place]] of Object.entries(LOOKS)) {
    await open('/workspace/settings/appearance', 2500);
    await page.locator(`[data-test-id="${value}"]`).first().click();
    await pause(1200);
    await shot(`${id}-settings`);
    const save = page.locator('.settings-save-button');
    if (await save.count()) await save.first().click();
    await pause(1200);
    await open('/workspace/dashboard');
    const seen = await page.evaluate(() => {
        const box = (selector) => {
            const r = document.querySelector(selector)?.getBoundingClientRect();
            return r && { x: r.x, y: r.y, w: r.width, h: r.height };
        };
        return {
            theme: document.body.dataset.appTheme,
            font: getComputedStyle(document.querySelector('.hero__title'))
                .fontFamily,
            menu: box('.app-rail'),
            hero: box('.hero'),
            live: box('[data-test-id="dashboard-live-favorites-rail"]'),
            header: box('.workspace-header'),
            wide: document.documentElement.scrollWidth > innerWidth,
            items: [...document.querySelectorAll('.app-rail .nav-item')].map(
                (el) => {
                    const r = el.getBoundingClientRect();
                    return [r.left, r.top, r.right, r.bottom];
                }
            ),
        };
    });
    check(seen.theme === id, `${id}: still there after a restart`);
    check(seen.font.includes(font), `${id}: written in ${font}`);
    check(
        place === 'top' ? seen.menu.w > seen.menu.h : seen.menu.h > seen.menu.w,
        `${id}: menu at the ${place}`
    );
    check(
        !seen.wide &&
            seen.items.every(
                ([l, t, r, b2]) => l >= 0 && t >= 0 && r <= 1280 && b2 <= 720
            ),
        `${id}: the whole menu is on the screen`
    );
    if (place === 'top')
        check(
            seen.items.every(([, , r]) => r <= seen.header.x + 1),
            `${id}: menu and search do not overlap`
        );
    check(!!seen.live, `${id}: favorite channels are on the start page`);
    if (id === 'wohnzimmer')
        check(
            seen.live?.x > seen.hero.x + seen.hero.w - 1 &&
                seen.live.y < seen.hero.y + 60,
            `${id}: live TV stands beside the film`
        );
    await shot(`${id}-start`);
    let at = await focus();
    for (let i = 0; i < 12 && at.region !== 'menu'; i++)
        at = await press(place === 'top' ? 'ArrowUp' : 'ArrowLeft');
    check(at.region === 'menu', `${id}: the D-pad reaches the menu`);
    at = await press(place === 'top' ? 'ArrowDown' : 'ArrowRight');
    check(at.region === 'page', `${id}: and goes back to the page`);
    await press('ArrowDown', 3);
    await shot(`${id}-start-down`);
    await open(`${base}/vod/1`, 3000);
    await shot(`${id}-films`);
    await open(`${base}/vod/1/100`, 2500);
    await shot(`${id}-detail`);
    await open(`${base}/live/1`, 2500);
    await shot(`${id}-live`);
}
await b.close();
process.exit(failures ? 1 : 0);
