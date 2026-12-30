/** The ways a viewer takes with nothing but the D-pad, OK and Back. Needs devserver/run-dev.sh. */
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('@playwright/test');
const APP = 'http://127.0.0.1:43330';
const b = await chromium.launch(
    process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}
);
const ctx = await b.newContext({
    viewport: { width: 1280, height: 720 },
    locale: 'de-DE',
});
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('ERR', e.message.slice(0, 200)));
const N = Number(process.env.TITLES ?? 6000);
const cat = (n, name) =>
    [...Array(n)].map((_, i) => ({
        category_id: String(i + 1),
        category_name: `DE - ${name} ${i + 1}`,
        parent_id: 0,
    }));
const words =
    'Nacht Schatten Wald Licht Insel Sturm Haus Fluss Berg Feuer Winter Spur'.split(
        ' '
    );
const name = (i) =>
    `${words[i % 12]} ${words[(i * 7) % 12]} ${i} (20${10 + (i % 16)})`;
const vods = [...Array(N)].map((_, i) => ({
    num: i,
    name: name(i),
    stream_type: 'movie',
    stream_id: i + 1,
    stream_icon: '',
    rating: String(5 + (i % 50) / 10),
    category_id: String((i % 80) + 1),
    container_extension: 'mp4',
    added: String(1700000000 + i),
    tmdb: String(i + 10),
}));
const series = [...Array(400)].map((_, i) => ({
    num: i,
    name: name(i),
    series_id: i + 1,
    cover: '',
    rating: '7',
    category_id: String((i % 20) + 1),
    last_modified: String(1700000000 + i),
    tmdb: String(i + 10),
}));
const live = [...Array(800)].map((_, i) => ({
    num: i,
    name: `Sender ${i}`,
    stream_type: 'live',
    stream_id: 90000 + i,
    stream_icon: '',
    epg_channel_id: '',
    category_id: String((i % 20) + 1),
    tv_archive: 0,
}));
const info = {
    name: 'Film',
    plot: 'Eine lange Beschreibung der Handlung. '.repeat(14),
    genre: 'Thriller, Drama',
    director: 'R. Beispiel',
    cast: 'Anna A, Bert B, Carl C, Dora D, Emil E, Fred F',
    releasedate: '2026-01-01',
    rating: '7.4',
    youtube_trailer: 'abc12345678',
    backdrop_path: [],
    cover: '',
    movie_image: '',
    duration: '02:01:00',
    duration_secs: 7260,
};
await page.route(/\/xtream\b.*action=/, async (r) => {
    const u = new URL(r.request().url());
    const a = u.searchParams.get('action');
    const c = u.searchParams.get('category_id');
    const pick = (rows) => (c ? rows.filter((v) => v.category_id === c) : rows);
    const eps = (s) =>
        [...Array(12)].map((_, k) => ({
            id: String(7000 + s * 100 + k),
            episode_num: k + 1,
            title: `Folge ${k + 1}`,
            container_extension: 'mp4',
            season: s,
            info: { plot: 'Kurztext', duration: '00:45:00' },
        }));
    const payload = {
        get_vod_categories: () => cat(80, 'FILME'),
        get_series_categories: () => cat(20, 'SERIEN'),
        get_live_categories: () => cat(20, 'TV'),
        get_vod_streams: () => pick(vods),
        get_series: () => pick(series),
        get_live_streams: () => pick(live),
        get_vod_info: () => ({
            info,
            movie_data: vods[Number(u.searchParams.get('vod_id')) - 1],
        }),
        get_series_info: () => ({
            info,
            seasons: [1, 2, 3].map((s) => ({
                season_number: s,
                name: `Staffel ${s}`,
                episode_count: 12,
            })),
            episodes: { 1: eps(1), 2: eps(2), 3: eps(3) },
        }),
    }[a]?.();
    return payload ? r.fulfill({ json: { action: a, payload } }) : r.continue();
});
await page.goto(`${APP}/workspace/sources`);
await page.waitForTimeout(1500);
await page
    .getByRole('button', { name: /Xtream/ })
    .first()
    .click();
await page.waitForTimeout(900);
const f = page.locator('mat-dialog-container input:visible');
const values = ['Mock', 'http://127.0.0.1:43331', 'user', 'pass'];
for (let i = 0, j = 0; i < (await f.count()) && j < 4; i++) {
    if (['checkbox', 'radio'].includes(await f.nth(i).getAttribute('type')))
        continue;
    await f.nth(i).fill(values[j++]);
}
await page
    .locator('mat-dialog-container button')
    .filter({ hasText: /^\s*(add|\S*\s*)?(Hinzufügen|Add)/i })
    .last()
    .click();
await page.waitForTimeout(5000);
const base = page.url().replace(/\/(live|vod|series|dashboard).*$/, '');
// A favorite and a watched film, so that those pages have cards.
await page.evaluate((id) => {
    const cards = Object.fromEntries(
        [1, 2, 3, 4, 5, 6].map((n) => [
            `movie:${n}`,
            {
                name: `Film ${n}`,
                title: `Film ${n}`,
                stream_id: n,
                xtream_id: n,
                id: n,
                type: 'movie',
                category_id: '1',
                poster_url: '',
            },
        ])
    );
    localStorage.setItem(
        'xtream-favorites',
        JSON.stringify({ [id]: Object.keys(cards) })
    );
    localStorage.setItem(
        'xtream-collection-items',
        JSON.stringify({ [id]: cards })
    );
    localStorage.setItem(
        'xtream-recent-items',
        JSON.stringify({
            [id]: Object.keys(cards).map((k, i) => ({
                id: k,
                viewedAt: new Date(1.79e12 - i * 1e6).toISOString(),
            })),
        })
    );
}, base.split('/').pop());
if (process.env.THROTTLE)
    await (
        await ctx.newCDPSession(page)
    ).send('Emulation.setCPUThrottlingRate', {
        rate: Number(process.env.THROTTLE),
    });

const helpers = () => {
    const SEL =
        'a[href],button,input,select,textarea,summary,video,[tabindex],[role=button],[role=option],[role=menuitem],[role=menuitemradio],[role=menuitemcheckbox],[role=tab],[role=checkbox],[role=radio],[role=switch]';
    window.__id = (el) => {
        if (!el || el === document.body) return 'BODY';
        if (!el.__aid) el.__aid = `${(window.__n = (window.__n || 0) + 1)}`;
        return el.__aid;
    };
    window.__label = (el) => {
        if (!el || el === document.body) return 'BODY';
        const where = el.closest('app-workspace-context-panel')
            ? 'panel'
            : el.closest('.app-rail')
              ? 'rail'
              : el.closest('header')
                ? 'header'
                : el.closest('.cdk-overlay-pane')
                  ? 'overlay'
                  : 'page';
        return `${where}:${(el.getAttribute('data-test-id') || el.getAttribute('aria-label') || el.textContent || el.tagName).replace(/\s+/g, ' ').trim().slice(0, 44)}`;
    };
    window.__stops = () => {
        const scope =
            [...document.querySelectorAll('.cdk-overlay-pane')]
                .filter((p) =>
                    p.querySelector(
                        '[role=dialog],[role=menu],[role=listbox],mat-dialog-container'
                    )
                )
                .pop() ?? document;
        return [...scope.querySelectorAll(SEL)].filter((el) => {
            const r = el.getBoundingClientRect(),
                cs = getComputedStyle(el);
            if (
                r.width < 4 ||
                r.height < 4 ||
                r.bottom < 1 ||
                r.right < 1 ||
                r.top > innerHeight - 1 ||
                r.left > innerWidth - 1
            )
                return false;
            if (
                el.disabled ||
                el.getAttribute('aria-disabled') === 'true' ||
                el.closest('[hidden],[inert],[aria-hidden=true]')
            )
                return false;
            if (cs.visibility === 'hidden' || cs.pointerEvents === 'none')
                return false;
            if (
                el.getAttribute('tabindex') === '-1' &&
                !/^(A|BUTTON|INPUT)$/.test(el.tagName) &&
                !el.getAttribute('role')
            )
                return false;
            if (
                !/^(A|BUTTON|INPUT|SELECT|TEXTAREA|SUMMARY|VIDEO)$/.test(
                    el.tagName
                ) &&
                !el.getAttribute('role') &&
                el.querySelector(SEL)
            )
                return false;
            return true;
        });
    };
    window.__state = () => {
        const el = document.activeElement;
        const r =
            el && el !== document.body ? el.getBoundingClientRect() : null;
        let covered = false,
            off = false;
        if (r) {
            const x = (r.left + r.right) / 2,
                y = (r.top + r.bottom) / 2;
            off =
                x < 0 ||
                y < 0 ||
                x > innerWidth ||
                y > innerHeight ||
                r.top < -4 ||
                (r.bottom > innerHeight + 4 && r.height < innerHeight);
            const top = off ? null : document.elementFromPoint(x, y);
            covered =
                !!top &&
                !el.contains(top) &&
                !top.contains(el) &&
                !(el.tagName === 'INPUT');
        }
        return {
            id: __id(el),
            label: __label(el),
            off,
            covered,
            ring: !!document.querySelector(
                '.tv-focus,[class*=tvshell-focus],[class*=tv-shell-focus]'
            ),
        };
    };
};
await page.addInitScript(helpers);
const wait = (ms) => page.waitForTimeout(ms);
const open = (path) => async () => {
    await page.goto(
        path.startsWith('http') ? path : `${APP}/workspace/${path}`
    );
    await wait(3500);
};

let failures = 0;
const at = () => page.evaluate(() => __state());
/** `keys`: U D L R, O for OK, B for Back; the last stop has to match. */
async function way(title, keys, expected) {
    const path = [];
    for (const k of keys) {
        const key = {
            U: 'ArrowUp',
            D: 'ArrowDown',
            L: 'ArrowLeft',
            R: 'ArrowRight',
            O: 'Enter',
            B: 'F9',
        }[k];
        await page.keyboard.press(key);
        await wait(k === 'O' || k === 'B' ? 2500 : 200);
        path.push((await at()).label);
    }
    const last = await at();
    const ok = expected.test(last.label) && !last.off && !last.covered;
    if (!ok) failures += 1;
    console.log(
        `${ok ? '  ✓' : '  ✗'} ${title}: ${last.label}${ok ? '' : `\n      ${path.join(' > ')}`}`
    );
}
await open('dashboard')();
await way(
    'OK on the Movies icon enters the group list',
    'DDDDO',
    /^panel:All categories/
);
await way('OK on a group enters its films', 'DDDO', /^page:.*\(20\d\d\)/);
await way('Up from the leftmost film reaches the filter', 'U', /^page:Refine/);
await way('Up from the filter reaches the header', 'U', /^header:/);
await way('Down from the header returns to the page', 'D', /^page:/);
await open(`${base}/vod/3`)();
await way(
    'Right at the end of a row stays in the row',
    'RRRRRRRRRR',
    /^page:.*\(20\d\d\)/
);
await way(
    'Left from the films returns to the chosen group',
    'LLLLLL',
    /^(panel:DE - FILME 3|rail:Movies)/
);
await open(`${base}/vod/3`)();
await way('a film opens on Play', 'RRO', /^page:play_arrow/);
await way('Down ends at the foot of the page', 'DDDDDD', /^page:/);
await way('Up comes back to the buttons', 'UU', /^page:/);
await way('Back returns to the film', 'B', /^page:.*\(20\d\d\)/);
await open(`${base}/series/3/3`)();
await way('a series opens on Play', '', /^page:play_arrow/);
await way('Down walks through the episodes', 'DDDDDD', /^page:Play episode/);
await way(
    'Up returns to the top of the page',
    'UUUUUUUU',
    /^(page:(play_arrow|More|Trailer)|header:)/
);
await open('settings/general')();
await way(
    'the rail enters the open section',
    'R',
    /^page:settings-section-general|^panel:settings-section-general/
);
await way('Right enters its settings', 'R', /^page:select-/);
await way('Down stays in the settings', 'DDDDDDDD', /^page:/);
await way('Left returns to the open section', 'L', /settings-section-general/);
await way('Left again to the gear', 'L', /^rail:Open settings/);
await way('Up from the gear stays in the rail', 'U', /^rail:/);
await way('Down comes back to the gear', 'D', /^rail:Open settings/);
await open(`${base}/vod/3`)();
await way('the filter menu opens', 'RRUO', /^overlay:/);
await way('its entries follow the arrows', 'DDDDDDD', /^overlay:/);
await way('Back closes it on the filter', 'B', /^page:Refine/);
await b.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
