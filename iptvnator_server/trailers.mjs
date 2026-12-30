/**
 * A trailer for a title, German if there is one. Asks TMDB, then KinoCheck,
 * and leaves out videos YouTube no longer has.
 */
const DAY = 86_400_000;
const GERMAN_MS = 60 * DAY;
/** A German trailer or any at all may still turn up. */
const OTHER_MS = 7 * DAY;
const NONE_MS = 2 * DAY;
const LANGUAGES = 'de,en,fr,es,it,ja,ko,pl,sv,da,no,nl,tr,ru,hi,zh,null';
const VIDEO_ID = /^[\w-]{11}$/;
const SAYS_GERMAN = /\b(deutsch\w*|german)\b/i;
const NOT_DUBBED = /\b(ov|omu|original version|originalfassung)\b|untertitel|german sub/i;

/** The id in what a provider sends: the bare id or one of YouTube's links. */
export function videoId(text) {
    const raw = String(text ?? '').trim();
    const id = /(?:[?&]v=|\/embed\/|\/shorts\/|youtu\.be\/)([\w-]{11})/.exec(raw)?.[1] ?? raw;
    return VIDEO_ID.test(id) ? id : '';
}

/** Lower is better: German trailers, German teasers, English, anything else. */
export function rank({ language, type, name, official }) {
    const dubbed = SAYS_GERMAN.test(name) || language === 'de';
    const german = dubbed && !NOT_DUBBED.test(name);
    const kind = type === 'Trailer' ? 0 : 5;
    const tongue = german ? 0 : language === 'en' ? 10 : dubbed ? 20 : 30;
    return tongue + kind + (official ? 0 : 1);
}
export const isGerman = (video) => rank(video) < 10;

/** "DE - Der Film (2020) 4K" → "der film", to compare two titles. */
export function plainTitle(title) {
    return String(title ?? '')
        .replace(/^\s*[|[(]?\s*[A-Z0-9]{2,4}\s*[|\])]?\s*[-:|]\s+/, '')
        .replace(/^\s*\|[A-Z0-9]{2,4}\|\s*/, '')
        .replace(/[([][^)\]]*[)\]]/g, ' ')
        .replace(/\b(4k|uhd|fhd|hd|hdr|hevc|multi)\b/gi, ' ')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
}

export function trailers({ db, tmdbHost, tmdbKey, env }) {
    const KINOCHECK = env.KINOCHECK_URL ?? 'https://api.kinocheck.com';
    const YOUTUBE = env.YOUTUBE_URL ?? 'https://www.youtube.com';
    db.exec(`CREATE TABLE IF NOT EXISTS trailers (
        type TEXT NOT NULL, tmdb INTEGER NOT NULL, video TEXT NOT NULL,
        german INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (type, tmdb)
    ) WITHOUT ROWID`);
    const read = db.prepare('SELECT video, german, at FROM trailers WHERE type = ? AND tmdb = ?');
    const save = db.prepare('INSERT OR REPLACE INTO trailers VALUES (?, ?, ?, ?, ?)');
    const seen = new Map();

    /** null: the service has nothing. undefined: it did not answer. */
    async function ask(url, headers = {}) {
        try {
            const response = await fetch(url, { headers, signal: AbortSignal.timeout(6_000) });
            if (response.status === 404) return null;
            return response.ok ? await response.json() : undefined;
        } catch {
            return undefined;
        }
    }

    function tmdb(path, params) {
        if (!tmdbKey) return Promise.resolve(null);
        const token = tmdbKey.length > 40;
        const query = new URLSearchParams({ ...params, ...(token ? {} : { api_key: tmdbKey }) });
        return ask(`${tmdbHost}${path}?${query}`, token ? { Authorization: `Bearer ${tmdbKey}` } : {});
    }

    /** What YouTube calls the video, '' when it is gone, undefined when unsure. */
    async function nameOnYoutube(video) {
        const known = seen.get(video);
        if (known && known.until > Date.now()) return known.name;
        let name;
        try {
            const watch = encodeURIComponent(`https://www.youtube.com/watch?v=${video}`);
            const response = await fetch(`${YOUTUBE}/oembed?format=json&url=${watch}`, { signal: AbortSignal.timeout(6_000) });
            if (response.ok) name = String((await response.json()).title ?? '-') || '-';
            else if (response.status === 400 || response.status === 404) name = '';
            // 401 and 403: it exists and only refuses to be embedded, the YouTube app plays it.
            else if (response.status === 401 || response.status === 403) name = '-';
        } catch {
            return undefined;
        }
        if (name === undefined) return undefined;
        if (seen.size > 2_000) seen.clear();
        seen.set(video, { name, until: Date.now() + DAY });
        return name;
    }

    async function firstAlive(videos) {
        for (const video of videos.slice(0, 6)) {
            if ((await nameOnYoutube(video.id)) !== '') return video;
        }
        return null;
    }

    async function lookUp(type, id) {
        const kind = type === 'show' ? 'tv' : 'movie';
        const listed = await tmdb(`/${kind}/${id}/videos`, { language: 'de-DE', include_video_language: LANGUAGES });
        const found = (listed?.results ?? [])
            .filter((row) => row?.site === 'YouTube' && ['Trailer', 'Teaser'].includes(row.type) && videoId(row.key))
            .map((row) => ({
                id: row.key, language: row.iso_639_1 ?? '', type: row.type,
                name: String(row.name ?? ''), official: row.official === true,
            }));
        const best = (videos) => firstAlive([...videos].sort((a, b) => rank(a) - rank(b)));
        const german = await best(found.filter((video) => isGerman(video) && video.type === 'Trailer'));
        if (german) return { answered: true, video: german };

        const path = type === 'show' ? 'shows' : 'movies';
        const checked = await ask(`${KINOCHECK}/${path}?tmdb_id=${id}&language=de&categories=Trailer`);
        for (const row of [checked?.trailer, ...(checked?.videos ?? [])]) {
            const video = videoId(row?.youtube_video_id);
            if (!video) continue;
            found.push({
                id: video, language: row.language ?? '', type: 'Trailer',
                name: String(row.title ?? ''), official: true,
            });
        }
        return { answered: listed !== undefined && checked !== undefined, video: await best(found) };
    }

    /** Titles without a TMDB number: only the same name in the same year counts. */
    async function numberOf(type, title, year) {
        const wanted = plainTitle(title);
        if (!wanted || !year) return 0;
        const kind = type === 'show' ? 'tv' : 'movie';
        const answer = await tmdb(`/search/${kind}`, { query: wanted, language: 'de-DE' });
        const match = (answer?.results ?? []).find((row) => {
            const date = Number(String(row.release_date ?? row.first_air_date ?? '').slice(0, 4));
            return Math.abs(date - year) <= 1 &&
                [row.title, row.name, row.original_title, row.original_name].some((name) => name && plainTitle(name) === wanted);
        });
        return Number(match?.id) || 0;
    }

    return async function trailer(params) {
        const type = params.get('type') === 'show' ? 'show' : 'movie';
        const id = Number(params.get('tmdb')) ||
            (await numberOf(type, params.get('title')?.slice(0, 200), Number(params.get('year')) || 0));
        let result = null;
        if (Number.isSafeInteger(id) && id > 0) {
            const row = read.get(type, id);
            const lasts = !row?.video ? NONE_MS : row.german ? GERMAN_MS : OTHER_MS;
            if (row && row.at > Date.now() - lasts) result = row;
            else {
                const { answered, video } = await lookUp(type, id);
                result = { video: video?.id ?? '', german: video && isGerman(video) ? 1 : 0 };
                if (answered || result.german) save.run(type, id, result.video, result.german, Date.now());
                else if (!result.video && row) result = row;
            }
        }
        // What the provider sent stays unless there is a German one or it is gone.
        const known = videoId(params.get('known'));
        if (known && !result?.german) {
            const name = await nameOnYoutube(known);
            if (name !== '') result = { video: known, german: SAYS_GERMAN.test(name ?? '') ? 1 : 0 };
        }
        return { video: result?.video ?? '', german: !!result?.german };
    };
}
