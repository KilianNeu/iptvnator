import { createBrowserUserDataStorage } from '../user-data-storage';
import {
    writeXtreamUserDataMap,
    XTREAM_RESTORE_RECEIPTS,
    XTREAM_USER_DATA_KEYS,
} from '../xtream-user-data-keys';
import { sourceProfileName } from './source-connection';
import { createSourceProfileUserDataStorage } from './source-profile-user-data';

/**
 * Copies the local library's Xtream favorites, history and positions to the
 * same accounts in the connected library. Only this browser's storage changes;
 * uploading them stays behind each collection's own preview and import.
 * Entries the connected library already has win.
 */
export function adoptLocalUserData(sourceIds: ReadonlyMap<string, string>) {
    const profile = sourceProfileName();
    if (profile === 'iptvnator' || window.electron) return;
    const local = createBrowserUserDataStorage();
    const shared = createSourceProfileUserDataStorage(profile);
    for (const key of Object.values(XTREAM_USER_DATA_KEYS)) {
        const from = readMap(local.getItem(key));
        const to = readMap(shared.getItem(key));
        let changed = false;
        for (const [localId, sourceId] of sourceIds) {
            const value = from[localId];
            if (!value || typeof value !== 'object') continue;
            to[sourceId] = Array.isArray(value)
                ? mergeLists(to[sourceId], value, sourceId)
                : { ...value, ...(to[sourceId] as object | undefined) };
            changed = true;
        }
        if (!changed) continue;
        // writeXtreamUserDataMap carries the receipts over itself.
        delete to[XTREAM_RESTORE_RECEIPTS];
        writeXtreamUserDataMap(shared, key, to);
    }
}

function mergeLists(current: unknown, added: unknown[], playlistId: string) {
    const kept = Array.isArray(current) ? current : [];
    const known = new Set(kept.map(entryKey));
    return [
        ...kept,
        ...added
            .filter((entry) => !known.has(entryKey(entry)))
            .map((entry) =>
                isRecord(entry) && 'playlistId' in entry
                    ? { ...entry, playlistId }
                    : entry
            ),
    ];
}

/** Favorites are strings, history entries have an id, positions a type and content id. */
function entryKey(entry: unknown): string {
    if (!isRecord(entry)) return String(entry);
    return String(
        entry['id'] ?? `${entry['contentType']}:${entry['contentXtreamId']}`
    );
}

function readMap(raw: string | null): Record<string, unknown> {
    try {
        const map: unknown = JSON.parse(raw ?? '{}');
        return isRecord(map) ? map : {};
    } catch {
        return {};
    }
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}
