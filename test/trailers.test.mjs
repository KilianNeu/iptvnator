import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import test from 'node:test';
import { isGerman, plainTitle, rank, trailers, videoId } from '../iptvnator_server/trailers.mjs';

const Database = createRequire(process.env.RATINGS_REQUIRE_FROM)('better-sqlite3');
const id = (letter) => letter.repeat(11);
const video = (key, language, more = {}) => ({ key: id(key), site: 'YouTube', type: 'Trailer', iso_639_1: language, name: 'Trailer', official: true, ...more });
const tmdbVideos = {
    1: [video('a', 'en'), video('b', 'de')],
    2: [video('a', 'en')],
    3: [video('a', 'en')],
    4: [],
    5: [video('g', 'de'), video('a', 'en')],
    6: [video('a', 'en'), video('c', 'de', { name: 'Trailer OV' })],
};
const kino = { 2: { trailer: { youtube_video_id: id('k'), language: 'de', title: 'Film Trailer German Deutsch' }, videos: [] } };
let asked = [], down = false;
const web = createServer((q, s) => {
    const url = new URL(q.url, 'http://x');
    asked.push(url.pathname);
    const reply = (code, body) => { s.writeHead(code, { 'Content-Type': 'application/json' }); s.end(JSON.stringify(body)); };
    if (url.pathname === '/oembed') {
        const key = url.searchParams.get('url').slice(-11);
        return key === id('g') ? reply(404, {}) : reply(200, { title: key === id('p') ? 'Film | Trailer Deutsch' : 'Film' });
    }
    if (down) return reply(503, {});
    const tmdb = /^\/(?:movie|tv)\/(\d+)\/videos$/.exec(url.pathname);
    if (tmdb) return reply(200, { results: tmdbVideos[tmdb[1]] ?? [] });
    if (url.pathname === '/search/movie') return reply(200, { results: [{ id: 9, title: 'Der Film', release_date: '1990-01-01' }, { id: 1, title: 'Der Film', release_date: '2020-05-01' }] });
    return reply(200, kino[url.searchParams.get('tmdb_id')] ?? { trailer: null, videos: [] });
}).listen(0);
await new Promise((r) => web.once('listening', r));
const host = `http://127.0.0.1:${web.address().port}`;
const trailer = trailers({ db: new Database(':memory:'), tmdbHost: host, tmdbKey: 'k', env: { KINOCHECK_URL: host, YOUTUBE_URL: host } });
const ask = (params) => trailer(new URLSearchParams(params));
test.after(() => web.close());

test('takes the German trailer before the English one', async () => {
    assert.deepEqual(await ask({ tmdb: 1 }), { video: id('b'), german: true });
});
test('asks KinoCheck when TMDB has none in German, and only once', async () => {
    assert.deepEqual(await ask({ tmdb: 2 }), { video: id('k'), german: true });
    asked = [];
    await ask({ tmdb: 2 });
    assert.deepEqual(asked, []);
});
test('falls back to English, and to nothing', async () => {
    assert.deepEqual(await ask({ tmdb: 3 }), { video: id('a'), german: false });
    assert.deepEqual(await ask({ tmdb: 4 }), { video: '', german: false });
});
test('leaves out a video YouTube no longer has', async () => {
    assert.deepEqual(await ask({ tmdb: 5 }), { video: id('a'), german: false });
    assert.deepEqual(await ask({ tmdb: 4, known: id('g') }), { video: '', german: false });
});
test('a German-tagged original version does not count as German', async () => {
    assert.deepEqual(await ask({ tmdb: 6 }), { video: id('a'), german: false });
});
test("keeps the provider's trailer unless there is a German one", async () => {
    assert.deepEqual(await ask({ tmdb: 3, known: `https://www.youtube.com/watch?v=${id('p')}` }), { video: id('p'), german: true });
    assert.deepEqual(await ask({ tmdb: 1, known: id('q') }), { video: id('b'), german: true });
});
test('finds titles without a number by name and year', async () => {
    assert.equal((await ask({ title: 'DE - Der Film (2020) 4K', year: 2020 })).video, id('b'));
    assert.equal((await ask({ title: 'DE - Der Film', year: 2005 })).video, '');
});
test('an outage is not remembered', async () => {
    down = true;
    assert.equal((await ask({ tmdb: 1, type: 'show' })).video, '');
    down = false;
    assert.equal((await ask({ tmdb: 1, type: 'show' })).video, id('b'));
});
test('helpers', () => {
    assert.equal(videoId('https://youtu.be/abcdefghijk?t=1'), 'abcdefghijk');
    assert.equal(videoId('nonsense'), '');
    assert.equal(plainTitle('|DE| Der Film'), 'der film');
    assert.equal(plainTitle('Up - Der Film'), 'up der film');
    assert.ok(isGerman({ language: 'en', type: 'Trailer', name: 'Trailer German Deutsch' }));
    assert.ok(rank({ language: 'de', type: 'Teaser', name: '' }) < rank({ language: 'en', type: 'Trailer', name: '' }));
});
