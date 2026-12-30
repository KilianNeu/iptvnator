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
const SCORE_STORAGE = 'iptvnator.mdblist.scores';
const SCORE_LIMIT = 5000;
const SCORE_BATCH = 100;
/** After a refusal (daily limit, key, offline) the cards keep the provider's rating this long. */
const SCORE_PAUSE_MS = 15 * 60 * 1000;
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
    /** `movie:550` to [score 0-100, time]; score 0 means MDBList has none. */
    private readonly scores = signal<Record<string, [number, number]>>(
        readRecord(SCORE_STORAGE)
    );
    private readonly asking = new Set<string>();
    private readonly pausedUntil = signal(0);

    isAvailable(): boolean {
        return '__tvShell' in globalThis;
    }

    /** Stores the key; an empty one switches the feature off. */
    saveApiKey(value: string): boolean {
        const apiKey = value.trim();
        const saved = write(KEY_STORAGE, apiKey);
        if (saved) {
            this.key.set(apiKey);
            this.pausedUntil.set(0);
        }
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
        const cached = readRecord<CachedRatings>(CACHE_STORAGE)[id];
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

    /**
     * The average score of a card: a number, 0 when there is none and the
     * card falls back to the provider's rating, undefined while it is asked.
     */
    score(mediaType: MdblistMediaType, tmdbId: number): number | undefined {
        if (!this.key() || !this.isAvailable() || !(tmdbId > 0)) return 0;
        const known = this.scores()[`${mediaType}:${tmdbId}`];
        return known ? known[0] : this.pausedUntil() ? 0 : undefined;
    }

    /** Asks for the scores not known yet, up to 100 titles per request. */
    async loadScores(
        mediaType: MdblistMediaType,
        tmdbIds: readonly number[]
    ): Promise<void> {
        const apiKey = this.key();
        if (!apiKey || !this.isAvailable()) return;
        if (this.pausedUntil() > Date.now()) return;
        const known = this.scores();
        const ids = Array.from(new Set(tmdbIds))
            .filter((id) => {
                const key = `${mediaType}:${id}`;
                const age = Date.now() - (known[key]?.[1] ?? 0);
                return id > 0 && age > CACHE_TTL_MS && !this.asking.has(key);
            })
            .slice(0, SCORE_BATCH);
        if (!ids.length) return;
        ids.forEach((id) => this.asking.add(`${mediaType}:${id}`));
        const answer = await this.post({ apiKey, mediaType, tmdbIds: ids });
        ids.forEach((id) => this.asking.delete(`${mediaType}:${id}`));
        if (answer.status !== 'ok') {
            this.pausedUntil.set(Date.now() + SCORE_PAUSE_MS);
            return;
        }
        this.pausedUntil.set(0);
        const found = (answer.scores ?? {}) as Record<string, unknown>;
        const next = { ...this.scores() };
        for (const id of ids) {
            const score = Number(found[id]);
            const valid = score > 0 && score <= 100;
            next[`${mediaType}:${id}`] = [
                valid ? Math.round(score) : 0,
                Date.now(),
            ];
        }
        dropOldest(next, SCORE_LIMIT);
        this.scores.set(next);
        write(SCORE_STORAGE, JSON.stringify(next));
    }

    private async request(
        mediaType: MdblistMediaType,
        tmdbId: number,
        apiKey: string
    ): Promise<{ status: MdblistStatus; ratings: ExternalRating[] }> {
        const answer = await this.post({ apiKey, mediaType, tmdbId });
        return {
            status: answer.status,
            ratings: answer.status === 'ok' ? toRatings(answer.ratings) : [],
        };
    }

    private async post(body: object): Promise<{
        status: MdblistStatus;
        ratings?: unknown;
        scores?: unknown;
    }> {
        try {
            const response = await fetch('/api/mdblist', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            });
            const answer = await response.json();
            return response.ok && answer.status ? answer : { status: 'error' };
        } catch {
            return { status: 'error' };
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

function readRecord<T>(key: string): Record<string, T> {
    try {
        const parsed: unknown = JSON.parse(read(key) ?? '{}');
        return parsed && typeof parsed === 'object'
            ? (parsed as Record<string, T>)
            : {};
    } catch {
        return {};
    }
}

function dropOldest(cache: Record<string, unknown>, limit: number): void {
    const keys = Object.keys(cache);
    for (const key of keys.slice(0, Math.max(0, keys.length - limit))) {
        delete cache[key];
    }
}

function remember(id: string, ratings: ExternalRating[]): void {
    const cache = readRecord<CachedRatings>(CACHE_STORAGE);
    delete cache[id];
    cache[id] = { at: Date.now(), ratings };
    dropOldest(cache, CACHE_LIMIT);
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
