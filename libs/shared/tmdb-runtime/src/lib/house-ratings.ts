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
    if (connection.apiUrl === `${location.origin}/api`) return undefined;
    const token = readBrowserSourceToken(connection);
    if (!token) return undefined;
    return fetch(`${connection.apiUrl.slice(0, -4)}/ratings/${path}`, {
        method: body ? 'POST' : 'GET',
        headers: {
            Authorization: `Bearer ${token}`,
            ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(20_000),
    });
}
