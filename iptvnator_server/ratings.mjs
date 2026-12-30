/**
 * One MDBList cache for every device in the house. Answers the same protocol as
 * the TV shell's own backend, fills itself in the background from the titles
 * the devices report, and keeps the list behind the "For you" row.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { trailers } from './trailers.mjs';

const env = process.env;
const Database = createRequire(
    env.RATINGS_REQUIRE_FROM ?? '/opt/iptvnator/web-backend/main.cjs'
)('better-sqlite3');
const PORT = Number(env.RATINGS_PORT ?? 3100);
const TOKEN = env.IPTVNATOR_ACCESS_TOKEN ?? '';
const ORIGIN = env.CLIENT_URL ?? '';
const HOST = env.MDBLIST_URL ?? 'https://api.mdblist.com';
const FILL_EVERY_MS = Number(env.RATINGS_FILL_MS ?? 20_000);
const DAY = 86_400_000;
/** Ratings of new titles still move, those of old ones hardly do. */
const FRESH_NEW_MS = DAY;
const FRESH_OLD_MS = 7 * DAY;
const NEW_TITLE_MS = 90 * DAY;
const BATCH = 100;
/** The background leaves this much of the daily quota for what is on screen. */
const RESERVE = 300;
const MAX_BODY = 8 * 1024 * 1024;
const TMDB_HOST = env.TMDB_URL ?? 'https://api.themoviedb.org/3';
const TMDB_KEY = (env.TMDB_KEY ?? '').trim();
/** TMDB answers one title at a time and has no daily limit. */
const FSK_AT_ONCE = 5;
const FSK_EVERY_MS = Number(env.FSK_EVERY_MS ?? 1000);
const FSK_AGES = [0, 6, 12, 16, 18];
const FSK_KNOWN_MS = 180 * DAY;
const FSK_UNKNOWN_MS = 30 * DAY;
const KIDS_MAX_FSK = FSK_AGES.includes(Number(env.KIDS_MAX_FSK || NaN)) ? Number(env.KIDS_MAX_FSK) : 12;
const VERDICTS = ['great', 'fine', 'bad'];
/** Parts of further group names a kids profile may see, from the app's options. */
const KIDS_GROUPS = (() => {
    try {
        const list = JSON.parse(env.KIDS_GROUPS ?? '[]');
        return Array.isArray(list) ? list.map((name) => String(name).trim()).filter(Boolean) : [];
    } catch {
        return [];
    }
})();
const SOURCES = ['imdb', 'tomatoes', 'metacritic', 'letterboxd'];

const db = new Database(env.RATINGS_DB ?? '/data/ratings.db');
db.pragma('journal_mode = WAL');
db.exec(`
CREATE TABLE IF NOT EXISTS ratings (
    type TEXT NOT NULL, tmdb INTEGER NOT NULL, score INTEGER NOT NULL,
    ratings TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (type, tmdb)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS ratings_at ON ratings (type, at);
CREATE TABLE IF NOT EXISTS titles (
    playlist TEXT NOT NULL, type TEXT NOT NULL, xtream INTEGER NOT NULL,
    tmdb INTEGER NOT NULL, category INTEGER NOT NULL, title TEXT NOT NULL,
    poster TEXT NOT NULL, added INTEGER NOT NULL, seen INTEGER NOT NULL,
    PRIMARY KEY (playlist, type, xtream)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS titles_tmdb ON titles (type, tmdb);
CREATE TABLE IF NOT EXISTS picks (
    position INTEGER PRIMARY KEY, type TEXT NOT NULL, tmdb INTEGER NOT NULL,
    title TEXT NOT NULL, year INTEGER, reason TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS groups (
    playlist TEXT NOT NULL, type TEXT NOT NULL, id INTEGER NOT NULL, name TEXT NOT NULL,
    PRIMARY KEY (playlist, type, id)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS verdicts (
    scope TEXT NOT NULL, type TEXT NOT NULL, tmdb INTEGER NOT NULL,
    title TEXT NOT NULL, verdict TEXT NOT NULL, at INTEGER NOT NULL,
    PRIMARY KEY (scope, type, tmdb)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS fsk (
    type TEXT NOT NULL, tmdb INTEGER NOT NULL, age INTEGER, at INTEGER NOT NULL,
    PRIMARY KEY (type, tmdb)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
`);

// Year, genres and age came with 1.2.0; rows from before are asked for again.
if (!db.pragma('table_info(ratings)').some((column) => column.name === 'genres')) {
    db.exec(`
ALTER TABLE ratings ADD COLUMN year INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ratings ADD COLUMN genres TEXT NOT NULL DEFAULT '';
ALTER TABLE ratings ADD COLUMN age INTEGER NOT NULL DEFAULT 0;
UPDATE ratings SET at = 1;`);
}

/** What this household watches is asked for first: titles of German groups. */
const LIBRARY = `
    SELECT t.type, t.tmdb, MAX(t.added) AS added, MAX(g.id IS NOT NULL) AS german
    FROM titles t LEFT JOIN groups g
        ON g.playlist = t.playlist AND g.type = t.type AND g.id = t.category
        AND (g.name GLOB 'DE[ |:-]*' OR g.name LIKE '%GERMAN%' OR g.name LIKE '%DEUTSCH%')
    GROUP BY t.type, t.tmdb`;

const sql = {
    one: db.prepare('SELECT score, ratings, at FROM ratings WHERE type = ? AND tmdb = ?'),
    save: db.prepare('INSERT OR REPLACE INTO ratings VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
    since: db.prepare("SELECT tmdb, score, year, genres FROM ratings WHERE type = ? AND at > ? AND (score > 0 OR year > 0 OR genres <> '')"),
    title: db.prepare('INSERT OR REPLACE INTO titles VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'),
    dropTitles: db.prepare('DELETE FROM titles WHERE playlist = ? AND type = ? AND seen <> ?'),
    due: db.prepare(`
        SELECT t.type, t.tmdb FROM (
            ${LIBRARY}
        ) t LEFT JOIN ratings r ON r.type = t.type AND r.tmdb = t.tmdb
        WHERE t.type = @type AND (
            r.at IS NULL OR r.at < @old
            OR (r.at < @new AND (t.added > @since OR r.year >= @year))
        )
        ORDER BY r.at IS NOT NULL, t.german DESC, t.added DESC LIMIT @limit`),
    get: db.prepare('SELECT value FROM state WHERE key = ?'),
    set: db.prepare('INSERT OR REPLACE INTO state VALUES (?, ?)'),
    picks: db.prepare(`
        SELECT p.*, r.score, (
            SELECT json_object('playlistId', playlist, 'xtreamId', xtream,
                'categoryId', category, 'poster', poster)
            FROM titles t WHERE t.type = p.type AND t.tmdb = p.tmdb
            ORDER BY t.added DESC LIMIT 1
        ) AS copy
        FROM picks p LEFT JOIN ratings r ON r.type = p.type AND r.tmdb = p.tmdb
        ORDER BY p.position`),
};
const state = (key) => sql.get.get(key)?.value;
/** Entered in the app's options: nobody has to type it with a remote. */
if (env.MDBLIST_KEY?.trim()) sql.set.run('key', env.MDBLIST_KEY.trim());

/** Set by a refusal; nothing is asked before. */
let pausedUntil = 0;
let remaining = Number(state('remaining') ?? NaN);
let resetAt = Number(state('resetAt') ?? 0);

async function askMdblist(type, ids, key) {
    if (Date.now() < pausedUntil) return 'limit';
    let response;
    try {
        response = await fetch(`${HOST}/tmdb/${type}/?apikey=${encodeURIComponent(key)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids }),
            signal: AbortSignal.timeout(30_000),
        });
    } catch {
        pausedUntil = Date.now() + 60_000;
        return 'error';
    }
    noteQuota(response.headers);
    if (response.status === 401 || response.status === 403) return 'key';
    if (response.status === 429) return limited(response.headers.get('retry-after'));
    const rows = await response.json().catch(() => null);
    if (!Array.isArray(rows)) {
        const message = String(rows?.error ?? rows?.detail ?? '').toLowerCase();
        if (message.includes('limit')) return limited(null);
        if (message.includes('key')) return 'key';
        pausedUntil = Date.now() + 60_000;
        return 'error';
    }
    const byId = new Map(rows.map((row) => [Number(row?.ids?.tmdb ?? row?.id), row]));
    const now = Date.now();
    db.transaction(() => {
        for (const id of ids) {
            const row = byId.get(id);
            sql.save.run(
                type, id, scoreOf(row), JSON.stringify(ratingsOf(row)), now,
                yearOf(row), genresOf(row), Math.max(0, Number(row?.age_rating) || 0)
            );
        }
    })();
    return 'ok';
}

function noteQuota(headers) {
    const left = Number(headers.get('x-ratelimit-remaining') ?? NaN);
    const reset = Number(headers.get('x-ratelimit-reset') ?? NaN);
    if (Number.isFinite(left)) sql.set.run('remaining', String((remaining = left)));
    if (Number.isFinite(reset)) sql.set.run('resetAt', String((resetAt = reset * 1000)));
}

function limited(retryAfter) {
    const wait = Number(retryAfter);
    const midnight = Math.ceil(Date.now() / DAY) * DAY;
    pausedUntil =
        wait > 0 ? Math.min(Date.now() + wait * 1000, midnight + 60_000) : Date.now() + 15 * 60_000;
    return 'limit';
}

function scoreOf(row) {
    const score = Number(row?.score_average ?? 0) || Number(row?.score ?? 0);
    return score > 0 && score <= 100 ? Math.round(score) : 0;
}

function yearOf(row) {
    const year = Number(row?.year) || Number(String(row?.released ?? '').slice(0, 4));
    return year > 1870 && year < 2200 ? year : 0;
}

/** Genres come as `{ id, title }`, elsewhere as plain names. */
function genresOf(row) {
    const list = Array.isArray(row?.genres) ? row.genres : [];
    return list
        .map((genre) => String(genre?.title ?? genre?.name ?? genre ?? '').toLowerCase().replaceAll('-', ' ').trim())
        .filter((genre) => /^[a-z &]{2,40}$/.test(genre))
        .join(',');
}

/**
 * Every title with its score, year and genres. The genres are numbers whose
 * bits stand for the names in `genres`: thousands of titles, one small answer.
 */
function listScores(type, since) {
    const at = Date.now();
    const names = [];
    const masks = new Map();
    const maskOf = (text) => {
        if (!masks.has(text)) {
            let mask = 0;
            for (const name of text ? new Set(text.split(',')) : []) {
                if (!names.includes(name) && names.length < 50) names.push(name);
                const bit = names.indexOf(name);
                if (bit >= 0) mask += 2 ** bit;
            }
            masks.set(text, mask);
        }
        return masks.get(text);
    };
    const scores = sql.since.raw().all(type, since)
        .map(([id, score, year, genres]) => [id, score, year, maskOf(genres)]);
    return { at, genres: names, scores };
}

/** Batch answers give Letterboxd out of 10, a single title out of 5. */
function ratingsOf(row) {
    const list = Array.isArray(row?.ratings) ? row.ratings : [];
    return SOURCES.flatMap((source) => {
        const value = Number(list.find((entry) => entry?.source === source)?.value);
        if (!(value > 0)) return [];
        return [{ source, value: source === 'letterboxd' ? value / 2 : value }];
    });
}

/** The same request a device would send to its own backend. */
async function mdblist(body) {
    const type = body.mediaType;
    if (type !== 'movie' && type !== 'show') return { status: 'error' };
    const single = body.tmdbIds === undefined;
    const ids = (single ? [body.tmdbId] : body.tmdbIds)
        .map(Number)
        .filter((id) => Number.isSafeInteger(id) && id > 0)
        .slice(0, BATCH);
    const given = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
    const key = given || state('key') || '';
    if (!key) return { status: 'key' };

    // A key the house does not know yet is always tried, so that the settings
    // page reports on the key itself and not on the cache.
    const newKey = given !== '' && given !== state('key');
    const missing = newKey ? ids : ids.filter((id) => !sql.one.get(type, id));
    const status = missing.length ? await askMdblist(type, missing, key) : 'ok';
    if (newKey && status === 'ok') sql.set.run('key', given);

    const known = ids.map((id) => [id, sql.one.get(type, id)]).filter(([, row]) => row);
    if (newKey ? status !== 'ok' : !known.length && ids.length) return { status };
    return single
        ? { status: 'ok', ratings: JSON.parse(known[0]?.[1].ratings ?? '[]') }
        : {
              status: 'ok',
              scores: Object.fromEntries(known.map(([id, row]) => [id, row.score])),
          };
}

let fskPausedUntil = 0;
let fskProblem = TMDB_KEY ? null : 'no key';

/**
 * The German rating of one title: a number, null when TMDB has none and
 * undefined when it did not answer. Of several cuts the strictest counts.
 */
async function askFsk(type, id) {
    const path = type === 'movie' ? `/movie/${id}/release_dates` : `/tv/${id}/content_ratings`;
    const token = TMDB_KEY.length > 40;
    let response;
    try {
        response = await fetch(`${TMDB_HOST}${path}${token ? '' : `?api_key=${encodeURIComponent(TMDB_KEY)}`}`, {
            headers: token ? { Authorization: `Bearer ${TMDB_KEY}` } : {},
            signal: AbortSignal.timeout(15_000),
        });
    } catch {
        fskPausedUntil = Date.now() + 60_000;
        return undefined;
    }
    if (response.status === 404) return null;
    if (!response.ok) {
        const refused = response.status === 401 || response.status === 403;
        fskProblem = refused ? 'key refused' : `status ${response.status}`;
        fskPausedUntil = Date.now() + (refused ? 60 : 1) * 60_000;
        return undefined;
    }
    const body = await response.json().catch(() => null);
    if (!Array.isArray(body?.results)) return undefined;
    fskProblem = null;
    const german = body.results.filter((row) => row?.iso_3166_1 === 'DE');
    const ages = german
        .flatMap((row) => (type === 'movie' ? (row.release_dates ?? []).map((entry) => entry?.certification) : [row.rating]))
        .map((text) => /\d+/.exec(String(text ?? ''))?.[0])
        .filter((text) => text !== undefined)
        .map(Number)
        .filter((age) => FSK_AGES.includes(age));
    return ages.length ? Math.max(...ages) : null;
}

const fskDue = db.prepare(`
    SELECT t.type, t.tmdb FROM (
        ${LIBRARY}
    ) t LEFT JOIN fsk f ON f.type = t.type AND f.tmdb = t.tmdb
    WHERE f.at IS NULL OR f.at < CASE WHEN f.age IS NULL THEN @unknown ELSE @known END
    ORDER BY f.at IS NOT NULL, t.german DESC, t.added DESC LIMIT @limit`);
const fskSave = db.prepare('INSERT OR REPLACE INTO fsk VALUES (?, ?, ?, ?)');

let fskQueue = [];
let fskRunning = false;
let fskIdleUntil = 0;
async function fillFsk() {
    const now = Date.now();
    if (fskRunning || !TMDB_KEY || now < fskPausedUntil) return;
    if (!fskQueue.length) {
        if (now < fskIdleUntil) return;
        fskQueue = fskDue.all({ limit: 500, unknown: now - FSK_UNKNOWN_MS, known: now - FSK_KNOWN_MS });
        if (!fskQueue.length) {
            fskIdleUntil = now + 60 * FSK_EVERY_MS;
            return;
        }
    }
    fskRunning = true;
    try {
        const titles = fskQueue.splice(0, FSK_AT_ONCE);
        const ages = await Promise.all(titles.map((title) => askFsk(title.type, title.tmdb)));
        db.transaction(() => {
            titles.forEach((title, index) => {
                if (ages[index] !== undefined) fskSave.run(title.type, title.tmdb, ages[index], now);
            });
        })();
        if (!fskQueue.length) console.log(`[ratings] fsk: ${db.prepare('SELECT COUNT(age) n FROM fsk').get().n} known${fskProblem ? `, ${fskProblem}` : ''}`);
    } catch (error) {
        console.error('[ratings] fsk failed:', error?.message);
    } finally {
        fskRunning = false;
    }
}
setInterval(fillFsk, FSK_EVERY_MS).unref();

/** Titles a kids profile may see, and those it may not see in any group. */
function kidsTitles(type) {
    const ids = (condition) =>
        db.prepare(`SELECT tmdb FROM fsk WHERE type = ? AND age ${condition} ?`).pluck().all(type, KIDS_MAX_FSK);
    return { allowed: ids('<='), blocked: ids('>') };
}

function saveTitles(body) {
    const { playlistId, mediaType, run, rows, done } = body;
    if (
        typeof playlistId !== 'string' || !playlistId || playlistId.length > 200 ||
        (mediaType !== 'movie' && mediaType !== 'show') ||
        !Number.isSafeInteger(run) || !Array.isArray(rows) || rows.length > 5000
    ) return null;
    db.transaction(() => {
        for (const [xtream, tmdb, category, title, poster, added] of rows) {
            if (!(Number(xtream) > 0) || !(Number(tmdb) > 0)) continue;
            sql.title.run(
                playlistId, mediaType, Number(xtream), Number(tmdb), Number(category) || 0,
                String(title ?? '').slice(0, 300), String(poster ?? '').slice(0, 500),
                Number(added) || 0, run
            );
        }
        if (done) sql.dropTitles.run(playlistId, mediaType, run);
    })();
    return { ok: true };
}

function savePicks(body) {
    if (!Array.isArray(body.items) || body.items.length > 50) return null;
    const insert = db.prepare('INSERT INTO picks VALUES (?, ?, ?, ?, ?, ?)');
    db.transaction(() => {
        db.exec('DELETE FROM picks');
        body.items.forEach((item, index) => {
            if (item.mediaType !== 'movie' && item.mediaType !== 'show') return;
            if (!(Number(item.tmdbId) > 0)) return;
            insert.run(
                index, item.mediaType, Number(item.tmdbId), String(item.title ?? ''),
                Number(item.year) || null, String(item.reason ?? '').slice(0, 200)
            );
        });
    })();
    return listPicks(true);
}

/** Devices get what the library holds; `all` also names what it does not. */
function listPicks(all) {
    const items = sql.picks.all().map((row) => ({
        mediaType: row.type, tmdbId: row.tmdb, title: row.title, year: row.year,
        reason: row.reason, score: row.score ?? 0, ...(row.copy ? JSON.parse(row.copy) : {}),
    }));
    if (all) return { items };
    // What somebody has rated has been seen.
    const seen = new Set(db.prepare('SELECT type, tmdb FROM verdicts').all().map((row) => `${row.type}:${row.tmdb}`));
    return {
        items: items.filter((item) => item.playlistId && !seen.has(`${item.mediaType}:${item.tmdbId}`)),
    };
}

/** The names behind the category numbers of the titles, films, series and live. */
function saveGroups({ playlistId, mediaType, rows }) {
    if (
        typeof playlistId !== 'string' || !playlistId || playlistId.length > 200 ||
        !['movie', 'show', 'live'].includes(mediaType) || !Array.isArray(rows) || rows.length > 5000
    ) return null;
    const insert = db.prepare('INSERT OR REPLACE INTO groups VALUES (?, ?, ?, ?)');
    db.transaction(() => {
        db.prepare('DELETE FROM groups WHERE playlist = ? AND type = ?').run(playlistId, mediaType);
        for (const [id, name] of rows) {
            if (Number(id) > 0) insert.run(playlistId, mediaType, Number(id), String(name ?? '').slice(0, 200));
        }
    })();
    return { ok: true };
}

const listGroups = () => ({
    items: db.prepare(`
        SELECT g.type AS mediaType, g.id, g.name, (
            SELECT COUNT(*) FROM titles t
            WHERE t.playlist = g.playlist AND t.type = g.type AND t.category = g.id
        ) AS titles FROM groups g ORDER BY g.type, g.name`).all(),
});

/** One person's answer to "how was it?"; `verdict: null` takes it back. */
function saveVerdict({ scope, mediaType, tmdbId, title, verdict }) {
    if (
        typeof scope !== 'string' || !scope || scope.length > 100 ||
        (mediaType !== 'movie' && mediaType !== 'show') || !(Number(tmdbId) > 0) ||
        (verdict !== null && !VERDICTS.includes(verdict))
    ) return null;
    if (verdict === null) {
        db.prepare('DELETE FROM verdicts WHERE scope = ? AND type = ? AND tmdb = ?').run(scope, mediaType, Number(tmdbId));
    } else {
        db.prepare('INSERT OR REPLACE INTO verdicts VALUES (?, ?, ?, ?, ?, ?)').run(
            scope, mediaType, Number(tmdbId), String(title ?? '').slice(0, 300), verdict, Date.now()
        );
    }
    return { ok: true };
}

const listVerdicts = (scope) => ({
    items: db.prepare(`
        SELECT scope, type AS mediaType, tmdb AS tmdbId, title, verdict, at
        FROM verdicts WHERE ? IS NULL OR scope = ? ORDER BY at DESC`).all(scope, scope),
});

/** For whoever writes the picks: what is in the library, best first. */
function search(params) {
    const type = params.get('type') === 'show' ? 'show' : 'movie';
    const text = `%${(params.get('q') ?? '').replace(/[%_\\]/g, '\\$&')}%`;
    return {
        items: db.prepare(`
            SELECT t.tmdb AS tmdbId, MIN(t.title) AS title, MAX(t.added) AS added,
                COALESCE(r.score, 0) AS score, r.year, r.genres, r.age
            FROM titles t LEFT JOIN ratings r ON r.type = t.type AND r.tmdb = t.tmdb
            WHERE t.type = ? AND t.title LIKE ? ESCAPE '\\' AND COALESCE(r.score, 0) >= ?
                AND COALESCE(r.genres, '') LIKE ? AND COALESCE(r.year, 0) >= ?
            GROUP BY t.tmdb ORDER BY score DESC, added DESC LIMIT ?`)
            .all(type, text, Number(params.get('min')) || 0, `%${params.get('genre') ?? ''}%`, Number(params.get('year')) || 0, Math.min(Number(params.get('limit')) || 50, 500)),
    };
}

function status() {
    const count = (query) => db.prepare(query).get().n;
    return {
        hasKey: !!state('key'),
        rated: count('SELECT COUNT(*) n FROM ratings'),
        titles: count('SELECT COUNT(*) n FROM titles'),
        open: count(`SELECT COUNT(*) n FROM (SELECT DISTINCT type, tmdb FROM titles) t
            LEFT JOIN ratings r ON r.type = t.type AND r.tmdb = t.tmdb WHERE r.at IS NULL`),
        remaining: Number.isFinite(remaining) ? remaining : null,
        pausedUntil,
        fsk: { known: count('SELECT COUNT(age) n FROM fsk'), checked: count('SELECT COUNT(*) n FROM fsk'), max: KIDS_MAX_FSK, problem: fskProblem },
    };
}

let filling = false;
async function fill() {
    const key = state('key');
    if (filling || !key || Date.now() < pausedUntil) return;
    if (remaining <= RESERVE && Date.now() < resetAt) return;
    filling = true;
    try {
        for (const type of ['movie', 'show']) {
            const now = Date.now();
            const ids = sql.due.all({
                type, limit: BATCH, old: now - FRESH_OLD_MS, new: now - FRESH_NEW_MS,
                since: (now - NEW_TITLE_MS) / 1000, year: new Date(now).getFullYear() - 1,
            }).map((row) => row.tmdb);
            if (!ids.length) continue;
            const before = remaining;
            const answer = await askMdblist(type, ids, key);
            console.log(`[ratings] ${type}: ${ids.length} titles, ${answer}, quota ${before} -> ${remaining}`);
            break;
        }
    } catch (error) {
        console.error('[ratings] fill failed:', error?.message);
    } finally {
        filling = false;
    }
}
setInterval(fill, FILL_EVERY_MS).unref();

const digest = (value) => createHash('sha256').update(value).digest();
const authorized = (header) =>
    !!TOKEN && timingSafeEqual(digest((header ?? '').replace(/^Bearer\s+/i, '')), digest(TOKEN));

async function readBody(request) {
    const chunks = [];
    let size = 0;
    for await (const chunk of request) {
        size += chunk.length;
        if (size > MAX_BODY) return null;
        chunks.push(chunk);
    }
    try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        return body && typeof body === 'object' ? body : null;
    } catch {
        return null;
    }
}

const trailer = trailers({ db, tmdbHost: TMDB_HOST, tmdbKey: TMDB_KEY, env });

createServer(async (request, response) => {
    const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Origin' };
    if (ORIGIN && request.headers.origin === ORIGIN) {
        headers['Access-Control-Allow-Origin'] = ORIGIN;
        headers['Access-Control-Allow-Headers'] = 'Authorization, Content-Type';
        headers['Access-Control-Max-Age'] = '86400';
    }
    const send = (code, body) => {
        response.writeHead(code, headers);
        response.end(body === undefined ? undefined : JSON.stringify(body));
    };
    try {
        if (request.method === 'OPTIONS') return send(204);
        if (!authorized(request.headers.authorization)) return send(401, { status: 'error' });
        const url = new URL(request.url, 'http://ratings');
        const route = `${request.method} ${url.pathname}`;
        if (route === 'GET /ratings/scores') {
            const type = url.searchParams.get('type') === 'show' ? 'show' : 'movie';
            return send(200, listScores(type, Number(url.searchParams.get('since')) || 0));
        }
        if (route === 'GET /ratings/picks') return send(200, listPicks(url.searchParams.has('all')));
        if (route === 'GET /ratings/search') return send(200, search(url.searchParams));
        if (route === 'GET /ratings/groups') return send(200, listGroups());
        if (route === 'GET /ratings/kids') return send(200, { groups: KIDS_GROUPS });
        if (route === 'GET /ratings/kids-titles') {
            return send(200, { maxFsk: KIDS_MAX_FSK, movie: kidsTitles('movie'), show: kidsTitles('show') });
        }
        if (route === 'GET /ratings/verdicts') return send(200, listVerdicts(url.searchParams.get('scope')));
        if (route === 'GET /ratings/trailer') return send(200, await trailer(url.searchParams));
        if (route === 'GET /ratings/status') return send(200, status());
        if (request.method !== 'POST') return send(404, { status: 'error' });
        const body = await readBody(request);
        if (!body) return send(400, { status: 'error' });
        const answer =
            url.pathname === '/ratings/mdblist' ? await mdblist(body)
            : url.pathname === '/ratings/titles' ? saveTitles(body)
            : url.pathname === '/ratings/groups' ? saveGroups(body)
            : url.pathname === '/ratings/verdicts' ? saveVerdict(body)
            : url.pathname === '/ratings/picks' ? savePicks(body)
            : undefined;
        if (answer === undefined) return send(404, { status: 'error' });
        return send(answer ? 200 : 400, answer ?? { status: 'error' });
    } catch (error) {
        console.error('[ratings] request failed:', error?.message);
        return response.headersSent ? response.end() : send(500, { status: 'error' });
    }
}).listen(PORT, '127.0.0.1', () => console.log(`[ratings] listening on ${PORT}`));
