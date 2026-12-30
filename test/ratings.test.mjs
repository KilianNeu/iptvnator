import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

let calls = [], quota = 1000, refuse = false;
const mdb = createServer(async (q, s) => {
    let raw = ''; for await (const c of q) raw += c;
    const key = new URL(q.url, 'http://x').searchParams.get('apikey');
    const { ids } = JSON.parse(raw);
    calls.push({ path: q.url.split('?')[0], ids });
    const h = { 'Content-Type': 'application/json', 'X-RateLimit-Remaining': String(--quota), 'X-RateLimit-Reset': String(Math.floor(Date.now() / 1000) + 3600) };
    if (key !== 'good') { s.writeHead(403, h); return s.end('{}'); }
    if (refuse) { s.writeHead(429, { ...h, 'Retry-After': '1' }); return s.end('{}'); }
    s.writeHead(200, h);
    s.end(JSON.stringify(ids.filter((id) => id !== 404).map((id) => ({ ids: { tmdb: id }, year: 1990 + (id % 40), genres: [{ id: 1, title: 'action' }, { id: 2, title: id % 2 ? 'science-fiction' : 'drama' }], age_rating: 12, score: 10, score_average: id % 100, ratings: [{ source: 'imdb', value: 7.4 }, { source: 'letterboxd', value: 7.8 }, { source: 'trakt', value: 80 }] }))));
}).listen(0);
await new Promise((r) => mdb.once('listening', r));
const tmdbAsked = [];
const tmdb = createServer((q, s) => {
    const url = new URL(q.url, 'http://x');
    tmdbAsked.push(url.pathname);
    const [, kind, id] = url.pathname.split('/');
    const de = Number(id) % 4;
    const json = { 'Content-Type': 'application/json' };
    if (url.searchParams.get('api_key') !== 'tk') { s.writeHead(401, json); return s.end('{}'); }
    if (de === 3) { s.writeHead(404, json); return s.end('{}'); }
    s.writeHead(200, json);
    s.end(JSON.stringify({ results: [{ iso_3166_1: 'US', release_dates: [{ certification: 'R' }], rating: 'TV-MA' }, ...(kind === 'movie' && de < 2 ? [{ iso_3166_1: 'DE', release_dates: [{ certification: '' }, { certification: '6' }, { certification: de ? 'FSK 16' : '12' }] }] : [])] }));
}).listen(0);
await new Promise((r) => tmdb.once('listening', r));
const child = spawn(process.execPath, ['iptvnator_server/ratings.mjs'], { stdio: 'inherit', env: { ...process.env, RATINGS_PORT: '3199', TMDB_KEY: 'tk', TMDB_URL: `http://127.0.0.1:${tmdb.address().port}`, FSK_EVERY_MS: '10', KIDS_GROUPS: '["DE | FAMILIE", " "]', RATINGS_DB: join(mkdtempSync(join(tmpdir(), 'r-')), 'r.db'), RATINGS_FILL_MS: '300', MDBLIST_URL: `http://127.0.0.1:${mdb.address().port}`, IPTVNATOR_ACCESS_TOKEN: 'secret-token', CLIENT_URL: 'http://127.0.0.1:43330' } });
const call = async (path, body, token = 'secret-token') => {
    const r = await fetch(`http://127.0.0.1:3199/ratings/${path}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, Origin: 'http://127.0.0.1:43330' }, body: body && JSON.stringify(body) });
    return { code: r.status, origin: r.headers.get('access-control-allow-origin'), ...(await r.json()) };
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await wait(700);
test.after(() => { child.kill(); mdb.close(); tmdb.close(); });

test('needs the token', async () => { assert.equal((await call('status', null, 'x')).code, 401); });
test('a device without a key gets "key" until the house has one', async () => {
    assert.equal((await call('mdblist', { mediaType: 'movie', tmdbId: 1 })).status, 'key');
    assert.equal((await call('mdblist', { apiKey: 'bad', mediaType: 'movie', tmdbId: 1 })).status, 'key');
    assert.equal((await call('mdblist', { apiKey: 'good', mediaType: 'movie', tmdbId: 170 })).status, 'ok');
});
test('asks once for all devices, also without their own key', async () => {
    calls = [];
    const first = await call('mdblist', { mediaType: 'movie', tmdbIds: [150, 151, 404] });
    assert.deepEqual(first.scores, { 150: 50, 151: 51, 404: 0 });
    assert.equal(first.origin, 'http://127.0.0.1:43330');
    await call('mdblist', { mediaType: 'movie', tmdbIds: [151, 150, 404] });
    const detail = await call('mdblist', { mediaType: 'movie', tmdbId: 151 });
    assert.deepEqual(detail.ratings, [{ source: 'imdb', value: 7.4 }, { source: 'letterboxd', value: 3.9 }]);
    assert.equal(calls.length, 1);
});
test('fills reported titles in batches and forgets removed ones', async () => {
    calls = [];
    const rows = [...Array(250)].map((_, i) => [i + 1, 10001 + i, 7, `Film ${i}`, 'p', i]);
    await call('titles', { playlistId: 'a', mediaType: 'movie', run: 1, rows, done: true });
    await wait(1500);
    assert.deepEqual(calls.map((c) => c.ids.length), [100, 100, 50]);
    assert.equal(calls[0].ids[0], 10250);
    assert.equal((await call('status')).open, 0);
    await call('titles', { playlistId: 'a', mediaType: 'movie', run: 2, rows: rows.slice(0, 99), done: true });
    assert.equal((await call('status')).titles, 99);
    const all = await call('scores?type=movie');
    assert.ok(all.scores.some(([id, score]) => id === 10099 && score === 99));
    assert.equal((await call(`scores?type=movie&since=${all.at}`)).scores.length, 0);
});
test('titles of German groups are asked for first', async () => {
    await call('groups', { playlistId: 'g', mediaType: 'show', rows: [[1, 'NETFLIX'], [2, 'GERMANY KINDER'], [3, 'DE - SERIEN']] });
    calls = [];
    const rows = [...Array(150)].map((_, i) => [i + 1, 30001 + i, i < 2 ? i + 2 : 1, `Serie ${i}`, 'p', i]);
    await call('titles', { playlistId: 'g', mediaType: 'show', run: 1, rows, done: true });
    await wait(900);
    assert.deepEqual(calls[0].ids.slice(0, 3), [30002, 30001, 30150]);
    await call('titles', { playlistId: 'g', mediaType: 'show', run: 2, rows: [], done: true });
    await call('groups', { playlistId: 'g', mediaType: 'show', rows: [] });
});
test('picks show only what the library holds', async () => {
    const saved = await call('picks', { items: [{ mediaType: 'movie', tmdbId: 10099, title: 'Da', year: 2026, reason: 'weil' }, { mediaType: 'movie', tmdbId: 5, title: 'Fehlt' }] });
    assert.equal(saved.items.length, 2);
    const { items } = await call('picks');
    assert.equal(items.length, 1);
    assert.deepEqual([items[0].playlistId, items[0].xtreamId, items[0].score, items[0].reason], ['a', 99, 99, 'weil']);
    assert.equal((await call('search?q=film%209&min=90')).items.length, 9);
});
test('the background keeps a reserve, a refusal pauses and known scores stay', async () => {
    quota = 201; await call('mdblist', { mediaType: 'movie', tmdbIds: [777] }); calls = [];
    await call('titles', { playlistId: 'a', mediaType: 'show', run: 1, rows: [[1, 60, 1, 'S', '', 1]], done: true });
    await wait(900);
    assert.equal(calls.length, 0);
    refuse = true;
    assert.equal((await call('mdblist', { mediaType: 'show', tmdbIds: [61] })).status, 'limit');
    assert.equal((await call('mdblist', { mediaType: 'movie', tmdbIds: [150, 99999] })).scores[150], 50);
});

test('verdicts belong to a person and take a title out of the picks', async () => {
    const film = { scope: 'shared', mediaType: 'movie', tmdbId: 10099, title: 'Da' };
    assert.equal((await call('verdicts', { ...film, verdict: 'super' })).code, 400);
    assert.equal((await call('picks')).items.length, 1);
    await call('verdicts', { ...film, verdict: 'great' });
    assert.equal((await call('verdicts?scope=shared')).items[0].verdict, 'great');
    assert.equal((await call('verdicts?scope=other')).items.length, 0);
    assert.equal((await call('verdicts')).items.length, 1);
    assert.equal((await call('picks')).items.length, 0);
    await call('verdicts', { ...film, verdict: null });
    assert.equal((await call('verdicts')).items.length, 0);
    assert.equal((await call('picks')).items.length, 1);
});
test('groups and the kids option', async () => {
    assert.deepEqual((await call('kids')).groups, ['DE | FAMILIE']);
    await call('groups', { playlistId: 'a', mediaType: 'movie', rows: [[7, 'DE | KINDER'], [8, 'Alt']] });
    await call('groups', { playlistId: 'a', mediaType: 'movie', rows: [[7, 'DE | KINDER']] });
    assert.deepEqual((await call('groups')).items, [{ mediaType: 'movie', id: 7, name: 'DE | KINDER', titles: 99 }]);
});

test('scores carry year and genres in small numbers', async () => {
    const { genres, scores } = await call('scores?type=movie');
    const [, score, year, mask] = scores.find(([id]) => id === 10099);
    assert.equal(score, 99);
    assert.equal(year, 1990 + (10099 % 40));
    assert.deepEqual(genres.filter((_, bit) => Math.floor(mask / 2 ** bit) % 2).sort(), ['action', 'science fiction']);
    assert.equal((await call('search?genre=science&min=99')).items[0].tmdbId, 10099);
});

test('kids titles follow the strictest German rating', async () => {
    await wait(1500);
    const { maxFsk, movie } = await call('kids-titles');
    assert.equal(maxFsk, 12);
    assert.ok(movie.allowed.length > 10 && movie.allowed.every((id) => id % 4 === 0));
    assert.ok(movie.blocked.length > 10 && movie.blocked.every((id) => id % 4 === 1));
    const { fsk } = await call('status');
    assert.ok(fsk.checked > fsk.known && fsk.problem === null);
    const before = tmdbAsked.length;
    await wait(900);
    assert.equal(tmdbAsked.length, before);
});

test('the key from the options needs no device to send one', async () => {
    const other = spawn(process.execPath, [new URL('../iptvnator_server/ratings.mjs', import.meta.url).pathname], {
        env: { ...process.env, RATINGS_PORT: '3197', RATINGS_DB: ':memory:', IPTVNATOR_ACCESS_TOKEN: 't', MDBLIST_KEY: ' k1 ' },
    });
    await wait(700);
    const answer = await fetch('http://127.0.0.1:3197/ratings/status', { headers: { Authorization: 'Bearer t' } });
    assert.equal((await answer.json()).hasKey, true);
    other.kill();
});
