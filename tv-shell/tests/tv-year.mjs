/**
 * The catalogue's year filter with the D-pad: a first and a last year from
 * the Refine menu. Needs devserver/run-dev.sh; SHOTS and ART as in
 * tv-looks.mjs.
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
        name: `${TITLES[name]} ${round} (${1990 + round * 6 + index})`,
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

await open(`${base}/vod/1`, 3500);
const at = () =>
    page.evaluate(() => {
        const el =
            document.querySelector('.tvshell-focus') ?? document.activeElement;
        return el.matches('button, a')
            ? el.innerText.replace(/\s+/g, ' ').trim()
            : '';
    });
const press = async (key) => {
    await page.keyboard.press(key);
    await pause(300);
    return at();
};
const downTo = async (pattern) => {
    let text = await at();
    for (let i = 0; i < 45 && !pattern.test(text); i++)
        text = await press('ArrowDown');
    return text;
};
await page.locator('.refine-action').last().focus();
await press('Enter');
await downTo(/calendar_today (Year|Jahr)/);
await press('Enter');
await downTo(/(From|Von)/);
await press('Enter');
await shot('year-list');
await downTo(/1995/);
let row = await press('Enter');
check(/(From|Von) 1995/.test(row), `back on the first year: "${row}"`);
row = await press('ArrowDown');
check(/(To|Bis) …/.test(row), `the last year follows: "${row}"`);
await press('Enter');
await downTo(/1999/);
row = await press('Enter');
check(/(To|Bis) 1999/.test(row), `back on the last year: "${row}"`);
await shot('year-span');
const years = await page.evaluate(() =>
    [...document.body.innerText.matchAll(/\d \((\d{4})\)/g)].map((m) => +m[1])
);
check(
    years.length === 5 && years.every((y) => y >= 1995 && y <= 1999),
    `only films of the span: ${years.join(', ')}`
);
await b.close();
process.exit(failures ? 1 : 0);
