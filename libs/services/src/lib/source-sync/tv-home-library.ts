import {
    SOURCE_SERVER_CONNECTION_KEY as CONNECTION_KEY,
    SOURCE_SERVER_DISABLED_KEY as DISABLED_KEY,
    type SourceServerConnection,
} from '@iptvnator/shared/interfaces';

const LIBRARIES_KEY = 'iptvnator:source-libraries';
const LOCAL_SESSION_KEY = 'iptvnator:tv-local-session';
const UPLOADED_PREFIX = 'iptvnator:tv-library-uploaded:';

const onTv = () => '__tvShell' in globalThis;

/** The local library was chosen: respected until the app is started again. */
export function keepLocalForThisSession(): void {
    if (onTv()) sessionStorage.setItem(LOCAL_SESSION_KEY, '1');
}

/**
 * A TV belongs to the household and its home server. A server it has been
 * connected to is used again on every start, also after someone switched to
 * the local library, which has neither profiles nor shared ratings.
 */
export function resumeHomeServer(
    parse: (raw: string) => SourceServerConnection,
    hasToken: (server: SourceServerConnection) => boolean
): void {
    if (
        !onTv() ||
        localStorage.getItem(CONNECTION_KEY) ||
        sessionStorage.getItem(LOCAL_SESSION_KEY)
    )
        return;
    const disabled = localStorage.getItem(DISABLED_KEY);
    const saved = readList(localStorage.getItem(LIBRARIES_KEY));
    const known = [
        ...(disabled?.startsWith('{') ? [disabled] : []),
        ...saved.map((item) => JSON.stringify(item)),
    ];
    for (const raw of known) {
        try {
            const server = parse(raw);
            if (!hasToken(server)) continue;
            localStorage.setItem(CONNECTION_KEY, JSON.stringify(server));
            localStorage.removeItem(DISABLED_KEY);
            return;
        } catch {
            // An unreadable entry is not a server to go back to.
        }
    }
}

/**
 * The first connection brings the sources of this TV along, once per server:
 * an empty library would only send people back to the local one. Accounts the
 * server has are reused; playlists without an account go to an empty server
 * only, since they could not be told from the ones already there.
 */
export async function uploadLocalLibraryOnce(
    connection: SourceServerConnection,
    serverIsEmpty: () => Promise<boolean>
): Promise<void> {
    const key = UPLOADED_PREFIX + connection.instanceId;
    if (!onTv() || localStorage.getItem(key)) return;
    try {
        const { importLocalSources, readLocalSourcesForImport } =
            await import('./local-source-import');
        const local = await readLocalSourcesForImport();
        const empty = local.length > 0 && (await serverIsEmpty());
        const own = local.filter(
            (source) => empty || (source.serverUrl && source.username)
        );
        if (own.length) await importLocalSources(own);
        localStorage.setItem(key, '1');
    } catch {
        // Tried again with the next synchronisation.
    }
}

function readList(raw: string | null): unknown[] {
    try {
        const list: unknown = JSON.parse(raw ?? '[]');
        return Array.isArray(list) ? list : [];
    } catch {
        return [];
    }
}
