import {
    readBrowserSourceToken,
    sourceConnection,
} from '@iptvnator/services/source-sync/connection';

/**
 * The home server of this fork keeps the ratings for every device beside the
 * source library: `http://home:4333/api` has them under `/ratings`. Undefined
 * without a connection, for example when this device uses its local library.
 */
export async function houseRequest(
    path: string,
    body?: object
): Promise<Response | undefined> {
    const connection = sourceConnection();
    if (!connection || !connection.apiUrl.endsWith('/api')) return undefined;
    // The Android app opens a server's library itself: its bridge carries the
    // request there and adds the token, which this page never sees.
    const bridged = 'HostedAccessApi' in window;
    if (connection.apiUrl === `${location.origin}/api` && !bridged)
        return undefined;
    const token = readBrowserSourceToken(connection);
    if (!token && !bridged) return undefined;
    return fetch(`${connection.apiUrl.slice(0, -4)}/ratings/${path}`, {
        method: body ? 'POST' : 'GET',
        headers: {
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(20_000),
    });
}

/** The numbers can need more than the 32 bits of JavaScript's operators. */
export function genreNames(mask: number, names: readonly string[]): string {
    return names
        .filter((_, bit) => Math.floor(mask / 2 ** bit) % 2 === 1)
        .join(', ');
}

/** `[xtream, tmdb, category, title, poster, added]`, the house server's row. */
export function toReportedRow(row: object): unknown[] {
    const title = row as Record<string, unknown>;
    const poster =
        title['poster_url'] ?? title['cover'] ?? title['stream_icon'] ?? '';
    return [
        Number(title['xtream_id'] ?? title['stream_id'] ?? title['series_id']),
        Number(title['tmdb_id'] ?? title['tmdb']) || 0,
        Number(title['category_id']) || 0,
        String(title['name'] ?? title['title'] ?? ''),
        String(poster),
        Number(title['added'] ?? title['last_modified']) || 0,
    ];
}
