import { Injectable, signal } from '@angular/core';
import { genreNames, houseRequest, toReportedRow } from './house-ratings';

export type MdblistMediaType = 'movie' | 'show';

export interface ExternalRating {
    readonly source: 'imdb' | 'tomatoes' | 'metacritic' | 'letterboxd';
    readonly value: number;
}

export type MdblistStatus = 'ok' | 'key' | 'limit' | 'error';

/** A suggestion the library holds, as the house server lists it. */
export interface HousePick {
    readonly mediaType: MdblistMediaType;
    readonly tmdbId: number;
    readonly title: string;
    readonly year: number | null;
    readonly reason: string;
    readonly score: number;
    readonly playlistId: string;
    readonly xtreamId: number;
    readonly categoryId: number;
    readonly poster: string;
}

/** TMDB ids by the German rating, `maxFsk` being a parent's choice. */
export interface KidsTitleAnswer {
    readonly maxFsk: number;
    readonly movie: { readonly allowed: number[]; readonly blocked: number[] };
    readonly show: { readonly allowed: number[]; readonly blocked: number[] };
}

export interface TitleFacts {
    /** 0 when unknown */
    readonly year: number;
    /** English names, comma separated */
    readonly genre: string;
}

/** `[tmdb, score, year, genres]`; bit N of the last stands for `genres[N]`. */
interface HouseScores {
    readonly at: number;
    readonly genres?: readonly string[];
    readonly scores: readonly [number, number, number?, number?][];
}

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
/** The house server is left alone this long after it did not answer. */
const HOUSE_PAUSE_MS = 5 * 60 * 1000;
const HOUSE_REFRESH_MS = 30 * 60 * 1000;
const TITLES_STORAGE = 'iptvnator.mdblist.reported';
const TITLES_EVERY_MS = 20 * 60 * 60 * 1000;
const TITLES_CHUNK = 1000;
const KIDS_TITLES_MS = 60 * 60 * 1000;
const GROUP_TYPES = { vod: 'movie', series: 'show', live: 'live' } as const;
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
    /** Every score the house server knows, by TMDB id. */
    private readonly house = signal<
        Record<MdblistMediaType, ReadonlyMap<number, number>>
    >({ movie: new Map(), show: new Map() });
    private readonly facts = signal<
        Record<MdblistMediaType, ReadonlyMap<number, TitleFacts>>
    >({ movie: new Map(), show: new Map() });
    private readonly houseAt = { movie: 0, show: 0 };
    private readonly houseAsked = { movie: 0, show: 0 };
    private readonly houseReady = signal(false);
    private housePausedUntil = 0;
    private kidsTitles?: Promise<KidsTitleAnswer | undefined>;
    private kidsTitlesAt = 0;
    private kidsGroups?: Promise<string[] | undefined>;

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
        if (!this.isAvailable()) return [];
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
        if (!this.isAvailable() || !(tmdbId > 0)) return 0;
        const shared = this.house()[mediaType].get(tmdbId);
        if (shared) return shared;
        if (!this.key() && !this.houseReady()) return 0;
        const known = this.scores()[`${mediaType}:${tmdbId}`];
        return known ? known[0] : this.pausedUntil() ? 0 : undefined;
    }

    /** Asks for the scores not known yet, up to 100 titles per request. */
    async loadScores(
        mediaType: MdblistMediaType,
        tmdbIds: readonly number[]
    ): Promise<void> {
        const apiKey = this.key();
        if (!this.isAvailable()) return;
        await this.loadHouseScores(mediaType);
        if (!apiKey && !this.houseReady()) return;
        if (this.pausedUntil() > Date.now()) return;
        const known = this.scores();
        const shared = this.house()[mediaType];
        const ids = Array.from(new Set(tmdbIds))
            .filter((id) => {
                const key = `${mediaType}:${id}`;
                const age = Date.now() - (known[key]?.[1] ?? 0);
                return (
                    id > 0 &&
                    !shared.has(id) &&
                    age > CACHE_TTL_MS &&
                    !this.asking.has(key)
                );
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

    /** On-demand score for sorting and filtering whole lists; 0 when unknown. */
    knownScore(mediaType: MdblistMediaType, tmdbId: number): number {
        return (
            this.house()[mediaType].get(tmdbId) ??
            this.scores()[`${mediaType}:${tmdbId}`]?.[0] ??
            0
        );
    }

    /** Fetches what the house server has learned since the last time. */
    async loadHouseScores(mediaType: MdblistMediaType): Promise<void> {
        const now = Date.now();
        if (!this.isAvailable()) return;
        if (now - this.houseAsked[mediaType] < HOUSE_REFRESH_MS) return;
        this.houseAsked[mediaType] = now;
        const answer = (await this.askHouse(
            `scores?type=${mediaType}&since=${this.houseAt[mediaType]}`
        )) as HouseScores | undefined;
        if (!answer || !Array.isArray(answer.scores)) {
            this.houseAsked[mediaType] =
                now - HOUSE_REFRESH_MS + HOUSE_PAUSE_MS;
            return;
        }
        this.houseAt[mediaType] = answer.at;
        this.houseReady.set(true);
        if (!answer.scores.length) return;
        const next = new Map(this.house()[mediaType]);
        const facts = new Map(this.facts()[mediaType]);
        const genres = new Map<number, string>();
        for (const [id, score, year, mask] of answer.scores) {
            next.set(id, score);
            if (!year && !mask) continue;
            let text = genres.get(mask ?? 0);
            if (text === undefined) {
                text = genreNames(mask ?? 0, answer.genres ?? []);
                genres.set(mask ?? 0, text);
            }
            facts.set(id, { year: year ?? 0, genre: text });
        }
        this.house.update((house) => ({ ...house, [mediaType]: next }));
        this.facts.update((all) => ({ ...all, [mediaType]: facts }));
    }

    /** Release year and genres, which the provider's film lists do not have. */
    titleFacts(
        mediaType: MdblistMediaType,
        tmdbId: number
    ): TitleFacts | undefined {
        return this.facts()[mediaType].get(tmdbId);
    }

    async loadPicks(): Promise<HousePick[]> {
        if (!this.isAvailable()) return [];
        const answer = (await this.askHouse('picks')) as
            { items?: HousePick[] } | undefined;
        return Array.isArray(answer?.items) ? answer.items : [];
    }

    /** Group names a parent has allowed for kids; undefined when unknown. */
    async loadKidsGroups(): Promise<string[] | undefined> {
        if (!this.isAvailable()) return undefined;
        this.kidsGroups ??= this.askHouse('kids').then((answer) => {
            const groups = (answer as { groups?: unknown })?.groups;
            if (Array.isArray(groups)) return groups.map(String);
            this.kidsGroups = undefined;
            return undefined;
        });
        return this.kidsGroups;
    }

    /** Which titles the German rating allows or forbids; fresh every session hour. */
    async loadKidsTitles(): Promise<KidsTitleAnswer | undefined> {
        if (!this.isAvailable()) return undefined;
        if (Date.now() - this.kidsTitlesAt > KIDS_TITLES_MS) {
            this.kidsTitlesAt = Date.now();
            this.kidsTitles = this.askHouse('kids-titles').then((answer) => {
                const titles = answer as KidsTitleAnswer | undefined;
                if (Array.isArray(titles?.movie?.allowed)) return titles;
                this.kidsTitlesAt = 0;
                return undefined;
            });
        }
        return this.kidsTitles;
    }

    /** The house server learns what the category numbers of the titles mean. */
    async reportGroups(
        playlistId: string,
        type: 'vod' | 'series' | 'live',
        categories: readonly {
            category_id?: string | number;
            category_name?: string;
        }[]
    ): Promise<void> {
        if (!this.isAvailable() || !categories.length) return;
        await this.askHouse('groups', {
            playlistId,
            mediaType: GROUP_TYPES[type],
            rows: categories.map((row) => [
                Number(row.category_id),
                row.category_name ?? '',
            ]),
        });
    }

    /**
     * Tells the house server once a day which titles this library holds, so
     * that it can rate them ahead of time and place suggestions.
     */
    async reportTitles(
        playlistId: string,
        mediaType: MdblistMediaType,
        titles: readonly object[]
    ): Promise<void> {
        if (!this.isAvailable()) return;
        const run = Date.now();
        const reported = readRecord<number>(TITLES_STORAGE);
        const key = `${playlistId}:${mediaType}`;
        if (run - (reported[key] ?? 0) < TITLES_EVERY_MS) return;
        for (let start = 0; start < titles.length; start += TITLES_CHUNK) {
            const answer = await this.askHouse('titles', {
                playlistId,
                mediaType,
                run,
                rows: titles
                    .slice(start, start + TITLES_CHUNK)
                    .map(toReportedRow),
                done: start + TITLES_CHUNK >= titles.length,
            });
            if (!answer) return;
            // The stick is showing the catalog meanwhile.
            await new Promise((resolve) => setTimeout(resolve, 100));
        }
        write(TITLES_STORAGE, JSON.stringify({ ...reported, [key]: run }));
    }

    private async askHouse(path: string, body?: object): Promise<unknown> {
        if (Date.now() < this.housePausedUntil) return undefined;
        try {
            const response = await houseRequest(path, body);
            if (response?.ok) return await response.json();
            if (response) this.housePausedUntil = Date.now() + HOUSE_PAUSE_MS;
        } catch {
            this.housePausedUntil = Date.now() + HOUSE_PAUSE_MS;
        }
        return undefined;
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
        const shared = (await this.askHouse('mdblist', body)) as
            { status: MdblistStatus } | undefined;
        // Only a server that cannot be reached is worth a second question.
        if (shared?.status && shared.status !== 'error') return shared;
        if (!(body as { apiKey: string }).apiKey) return { status: 'key' };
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
