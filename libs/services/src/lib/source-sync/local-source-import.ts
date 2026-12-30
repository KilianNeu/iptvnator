import { sourceFromPlaylist } from '@iptvnator/shared/interfaces/source-definition';
import { adoptLocalUserData } from './local-user-data-import';
import { requestSourceServer } from './source-api';
import {
    createRandomId,
    sourceIdentity,
    type Playlist,
    type SourceInventory,
} from '@iptvnator/shared/interfaces';

export async function readLocalSourcesForImport(): Promise<Playlist[]> {
    if (window.electron?.sourceSyncLocalSources)
        return window.electron.sourceSyncLocalSources();
    return readStandaloneStore([], (store) => store.getAll());
}

export async function countLocalSources(): Promise<number> {
    if (window.electron?.sourceSyncLocalCount)
        return window.electron.sourceSyncLocalCount();
    if (window.electron?.sourceSyncLocalSources)
        throw new Error('SOURCE_SYNC.REQUEST_FAILED');
    return readStandaloneStore(0, (store) => store.count());
}

function readStandaloneStore<T>(
    empty: T,
    query: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open('iptvnator');
        request.onupgradeneeded = () => {
            request.transaction?.abort();
        };
        request.onerror = () =>
            request.error?.name === 'AbortError'
                ? resolve(empty)
                : reject(new Error('SOURCE_SYNC.IMPORT_FAILED'));
        request.onsuccess = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains('playlists')) {
                db.close();
                resolve(empty);
                return;
            }
            const read = query(
                db.transaction('playlists', 'readonly').objectStore('playlists')
            );
            read.onsuccess = () => {
                db.close();
                resolve(read.result);
            };
            read.onerror = () => {
                db.close();
                reject(new Error('SOURCE_SYNC.IMPORT_FAILED'));
            };
        };
    });
}

/**
 * Adds local sources to the connected library. In a browser, an account the
 * library already has is reused, so a second device does not duplicate it, and
 * the local favorites and history follow their source.
 */
export async function importLocalSources(playlists: Playlist[]): Promise<void> {
    const existing = window.electron
        ? new Map<string, string>()
        : await sharedAccounts();
    const sourceIds = new Map<string, string>();
    for (const playlist of playlists) {
        const identity = accountIdentity(playlist);
        const shared = identity && existing.get(identity);
        if (shared) {
            sourceIds.set(playlist._id, shared);
            continue;
        }
        const source = {
            ...sourceFromPlaylist(playlist),
            id: createRandomId(),
        };
        const response = await requestSourceServer({
            operation: 'create',
            id: source.id,
            source,
        });
        if (response.status >= 400)
            throw new Error('SOURCE_SYNC.IMPORT_FAILED');
        sourceIds.set(playlist._id, source.id);
        if (identity) existing.set(identity, source.id);
    }
    adoptLocalUserData(sourceIds);
}

async function sharedAccounts(): Promise<Map<string, string>> {
    const response = await requestSourceServer({ operation: 'list' });
    if (response.status >= 400) throw new Error('SOURCE_SYNC.IMPORT_FAILED');
    const accounts = new Map<string, string>();
    for (const { source } of (response.body as SourceInventory).entries) {
        const identity = accountIdentity(source);
        if (identity) accounts.set(identity, source.id);
    }
    return accounts;
}

/** Only Xtream accounts: their content ids belong to the account, not the import. */
function accountIdentity(
    source: Pick<Playlist, 'serverUrl' | 'username'>
): string | null {
    return source.serverUrl && source.username
        ? sourceIdentity(source as Playlist)
        : null;
}
