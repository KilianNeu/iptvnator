import { Injectable, signal } from '@angular/core';

export type MdblistMediaType = 'movie' | 'show';

export interface ExternalRating {
    readonly source: 'imdb' | 'tomatoes' | 'metacritic' | 'letterboxd';
    readonly value: number;
}

export type MdblistStatus = 'ok' | 'key' | 'limit' | 'error';

interface CachedRatings {
    readonly at: number;
    readonly ratings: ExternalRating[];
}

const KEY_STORAGE = 'iptvnator.mdblist.key';
const CACHE_STORAGE = 'iptvnator.mdblist.ratings';
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CACHE_LIMIT = 300;
const SOURCES: readonly ExternalRating['source'][] = [
    'imdb',
    'tomatoes',
    'metacritic',
    'letterboxd',
];

/**
 * Ratings from MDBList with the user's own key. Only the TV shell's embedded
 * backend has the `/mdblist` route, so the feature exists only there. The key
 * lives outside the settings object, which backups export.
 */
@Injectable({ providedIn: 'root' })
export class MdblistRatingsService {
    private readonly key = signal(read(KEY_STORAGE) ?? '');
    private readonly pending = new Map<string, Promise<ExternalRating[]>>();
    readonly apiKey = this.key.asReadonly();

    isAvailable(): boolean {
        return '__tvShell' in globalThis;
    }

    /** Stores the key; an empty one switches the feature off. */
    saveApiKey(value: string): boolean {
        const apiKey = value.trim();
        const saved = write(KEY_STORAGE, apiKey);
        if (saved) this.key.set(apiKey);
        return saved;
    }

    /** Asks for a well-known film to find out whether the key works. */
    async checkApiKey(value: string): Promise<MdblistStatus> {
        return (await this.request('movie', 550, value.trim())).status;
    }

    /** Never rejects: a detail page works the same without ratings. */
    async getRatings(
        mediaType: MdblistMediaType,
        tmdbId: number
    ): Promise<ExternalRating[]> {
        const apiKey = this.key();
        if (!apiKey || !this.isAvailable()) return [];
        const id = `${mediaType}:${tmdbId}`;
        const cached = readCache()[id];
        if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
            return cached.ratings;
        }
        const running = this.pending.get(id);
        if (running) return running;
        const load = this.request(mediaType, tmdbId, apiKey)
            .then(({ status, ratings }) => {
                if (status === 'ok') remember(id, ratings);
                return ratings;
            })
            .finally(() => this.pending.delete(id));
        this.pending.set(id, load);
        return load;
    }

    private async request(
        mediaType: MdblistMediaType,
        tmdbId: number,
        apiKey: string
    ): Promise<{ status: MdblistStatus; ratings: ExternalRating[] }> {
        try {
            const response = await fetch('/api/mdblist', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ apiKey, mediaType, tmdbId }),
            });
            const body = (await response.json()) as {
                status?: MdblistStatus;
                ratings?: unknown;
            };
            if (!response.ok || body.status !== 'ok') {
                return { status: body.status ?? 'error', ratings: [] };
            }
            return { status: 'ok', ratings: toRatings(body.ratings) };
        } catch {
            return { status: 'error', ratings: [] };
        }
    }
}

/** Known sources with a real score, in display order. */
export function toRatings(raw: unknown): ExternalRating[] {
    const rows: { source?: unknown; value?: unknown }[] = Array.isArray(raw)
        ? raw.filter((row) => row && typeof row === 'object')
        : [];
    const ratings: ExternalRating[] = [];
    for (const source of SOURCES) {
        const value = rows.find((row) => row.source === source)?.value;
        if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
            ratings.push({ source, value });
        }
    }
    return ratings;
}

function readCache(): Record<string, CachedRatings> {
    try {
        const parsed: unknown = JSON.parse(read(CACHE_STORAGE) ?? '{}');
        return parsed && typeof parsed === 'object'
            ? (parsed as Record<string, CachedRatings>)
            : {};
    } catch {
        return {};
    }
}

function remember(id: string, ratings: ExternalRating[]): void {
    const cache = readCache();
    delete cache[id];
    const oldest = Object.keys(cache);
    for (const key of oldest.slice(0, oldest.length + 1 - CACHE_LIMIT)) {
        delete cache[key];
    }
    cache[id] = { at: Date.now(), ratings };
    write(CACHE_STORAGE, JSON.stringify(cache));
}

function read(key: string): string | null {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
}

function write(key: string, value: string): boolean {
    try {
        localStorage.setItem(key, value);
        return true;
    } catch {
        return false;
    }
}
