/**
 * The TMDB number for a ratings lookup. Panels put it in `tmdb_id` (movies)
 * or `tmdb` (series, catalogue rows); the first usable one of the detail
 * answer and the catalogue row wins. 0 when none has one.
 */
export function ratingsTmdbId(...sources: unknown[]): number {
    for (const source of sources) {
        if (!source || typeof source !== 'object') continue;
        const { tmdb_id, tmdb } = source as {
            tmdb_id?: unknown;
            tmdb?: unknown;
        };
        for (const value of [tmdb_id, tmdb]) {
            const id = Number(value);
            if (Number.isSafeInteger(id) && id > 0) return id;
        }
    }
    return 0;
}
