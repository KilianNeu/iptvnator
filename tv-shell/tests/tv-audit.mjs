/**
 * Walks every page with the D-pad alone and reports what a remote cannot reach,
 * where the ring is lost or covered, and how long a press takes. Needs
 * devserver/run-dev.sh. THROTTLE=6 slows the CPU, ONLY=vod runs matching pages.
 */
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
const KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
const report = [];
async function audit(title, prepare, max = 70) {
    if (process.env.ONLY && !title.includes(process.env.ONLY)) return;
    await prepare();
    await wait(400);
    const first = await page.evaluate(() => __state());
    const seen = new Map([[first.id, first]]);
    const queue = [first.id];
    const edges = new Map();
    const issues = new Set();
    if (first.id === 'BODY') issues.add('no focus after opening');
    while (queue.length && seen.size < max) {
        const id = queue.shift();
        for (const key of KEYS) {
            const back = await page.evaluate((want) => {
                const el =
                    __stops().find((e) => __id(e) === want) ??
                    [...document.querySelectorAll('*')].find(
                        (e) => e.__aid === want
                    );
                if (!el || !el.isConnected) return false;
                el.scrollIntoView({
                    block: 'nearest',
                    inline: 'nearest',
                    behavior: 'instant',
                });
                el.focus({ preventScroll: true });
                return document.activeElement === el;
            }, id);
            if (!back) break;
            const url = page.url();
            await page.keyboard.press(key);
            await wait(90);
            const now = await page.evaluate(() => __state());
            if (page.url() !== url) {
                issues.add(
                    `${key} changed the page from ${seen.get(id).label}`
                );
                await prepare();
                break;
            }
            edges.set(`${id}:${key}`, now.id);
            if (now.id === 'BODY')
                issues.add(`focus lost: ${key} from ${seen.get(id).label}`);
            if (now.off)
                issues.add(
                    `off screen: ${key} from ${seen.get(id).label} to ${now.label}`
                );
            if (now.covered) issues.add(`covered: ${now.label}`);
            if (!seen.has(now.id) && now.id !== 'BODY') {
                seen.set(now.id, now);
                queue.push(now.id);
            }
        }
    }
    const missed = await page.evaluate(
        (ids) =>
            __stops()
                .filter((e) => !ids.includes(__id(e)))
                .map(__label),
        [...seen.keys()]
    );
    console.log(
        `\n== ${title}: ${seen.size} stops${seen.size >= max ? ' (capped)' : ''}, start ${first.label}`
    );
    if (seen.size < max && missed.length)
        console.log(
            '  not reached:',
            [...new Set(missed)].slice(0, 12).join(' | ')
        );
    for (const issue of issues) console.log('  !', issue);
    report.push({ title, missed: missed.length, issues: issues.size });
}
const open = (path) => async () => {
    await page.goto(
        path.startsWith('http') ? path : `${APP}/workspace/${path}`
    );
    await wait(3500);
};
const click = (path, selector) => async () => {
    await open(path)();
    await page
        .locator(selector)
        .first()
        .evaluate((e) => {
            e.focus();
        });
    await page.keyboard.press('Enter');
    await wait(900);
};
await audit('dashboard', open('dashboard'));
await audit('sources', open('sources'));
await audit(
    'sources add dialog',
    click('sources', '[data-test-id=header-add-source]')
);
await audit('vod grid', open(`${base}/vod`), 60);
await audit('vod category', open(`${base}/vod/3`), 60);
await audit('vod refine menu', click(`${base}/vod/3`, '.refine-action'));
await audit('vod detail', open(`${base}/vod/3/3`));
await audit('series detail', open(`${base}/series/3/3`));
await audit('live', open(`${base}/live`), 60);
await audit('favorites', open('global-favorites'));
await audit('recent', open('global-recent'));
await audit('xtream search', open(`${base}/search?q=Nacht`), 60);
await audit('recently added', open(`${base}/recently-added`), 60);
for (const s of [
    'general',
    'appearance',
    'playback',
    'epg',
    'dashboard',
    'tmdb',
    'parental',
    'server',
    'backup',
    'about',
    'labs',
])
    await audit(`settings ${s}`, open(`settings/${s}`), 90);

// How long a press takes until the ring is drawn, and how a held key runs.
async function pace(title, path, key, steps) {
    if (process.env.ONLY && !title.includes(process.env.ONLY)) return;
    await open(path)();
    await page.evaluate(() => {
        const c = document.querySelector(
            'app-grid-list .grid-list__item, app-grid-list mat-card, .category-item'
        );
        c?.focus();
    });
    await wait(300);
    const times = await page.evaluate(
        async ({ key, steps }) => {
            const out = [];
            for (let i = 0; i < steps; i++) {
                const start = performance.now();
                document.activeElement.dispatchEvent(
                    new KeyboardEvent('keydown', {
                        key,
                        bubbles: true,
                        cancelable: true,
                    })
                );
                const handler = performance.now() - start;
                await new Promise((done) =>
                    requestAnimationFrame(() => setTimeout(done, 0))
                );
                out.push([handler, performance.now() - start]);
                document.dispatchEvent(
                    new KeyboardEvent('keyup', { key, bubbles: true })
                );
                await new Promise((done) => setTimeout(done, 30));
            }
            return out;
        },
        { key, steps }
    );
    const at = (rows, q) =>
        rows
            .map((r) => r)
            .sort((x, y) => x - y)
            [Math.floor(rows.length * q)].toFixed(0);
    const total = times.map((t) => t[1]),
        handler = times.map((t) => t[0]);
    console.log(
        `  ${title.padEnd(26)} drawn p50 ${at(total, 0.5)} p90 ${at(total, 0.9)} max ${Math.max(...total).toFixed(0)} ms, handler p50 ${at(handler, 0.5)} p90 ${at(handler, 0.9)}`
    );
}
console.log('\n== pace');
await pace('pace grid down', `${base}/vod`, 'ArrowDown', 25);
await pace('pace grid right', `${base}/vod`, 'ArrowRight', 20);
await pace('pace categories down', `${base}/vod/3`, 'ArrowDown', 25);
await pace('pace dashboard', 'dashboard', 'ArrowDown', 15);
await pace('pace settings down', 'settings/playback', 'ArrowDown', 20);
await b.close();
