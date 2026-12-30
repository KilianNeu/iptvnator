import { Injectable, signal } from '@angular/core';
import { activePersonalScope } from '@iptvnator/services/profiles/active-scope';
import { houseRequest } from './house-ratings';
import type { MdblistMediaType } from './mdblist-ratings.service';

export type Verdict = 'great' | 'fine' | 'bad';

const REFRESH_MS = 30 * 60 * 1000;

/**
 * "How was it?", kept per person on the home server. Suggestions are made
 * from it. Without that server there is nowhere to keep it and nothing is
 * asked.
 */
@Injectable({ providedIn: 'root' })
export class HouseVerdictsService {
    private readonly known = signal<ReadonlyMap<string, Verdict> | undefined>(
        undefined
    );
    private scope?: string;
    private loadedAt = 0;

    async load(): Promise<void> {
        const scope = activePersonalScope();
        if (scope === this.scope && Date.now() - this.loadedAt < REFRESH_MS)
            return;
        if (scope !== this.scope) this.known.set(undefined);
        this.scope = scope;
        this.loadedAt = Date.now();
        const answer = await ask(`verdicts?scope=${encodeURIComponent(scope)}`);
        if (scope !== this.scope) return;
        const items = (answer as { items?: Row[] } | undefined)?.items;
        if (!Array.isArray(items)) {
            this.loadedAt = 0;
            return;
        }
        this.known.set(
            new Map(
                items.map((row) => [
                    `${row.mediaType}:${row.tmdbId}`,
                    row.verdict,
                ])
            )
        );
    }

    /** Whether answers can be stored; false until the server has answered. */
    ready(): boolean {
        return this.known() !== undefined;
    }

    get(mediaType: MdblistMediaType, tmdbId: number): Verdict | undefined {
        return this.known()?.get(`${mediaType}:${tmdbId}`);
    }

    /** Shown at once and taken back when the server did not store it. */
    async set(
        mediaType: MdblistMediaType,
        tmdbId: number,
        title: string,
        verdict: Verdict | null
    ): Promise<boolean> {
        const scope = activePersonalScope();
        const before = this.get(mediaType, tmdbId) ?? null;
        this.put(mediaType, tmdbId, verdict);
        const body = { scope, mediaType, tmdbId, title, verdict };
        if (await ask('verdicts', body)) return true;
        if (scope === this.scope) this.put(mediaType, tmdbId, before);
        return false;
    }

    private put(
        mediaType: MdblistMediaType,
        tmdbId: number,
        verdict: Verdict | null
    ): void {
        const next = new Map(this.known());
        if (verdict) next.set(`${mediaType}:${tmdbId}`, verdict);
        else next.delete(`${mediaType}:${tmdbId}`);
        this.known.set(next);
    }
}

interface Row {
    readonly mediaType: MdblistMediaType;
    readonly tmdbId: number;
    readonly verdict: Verdict;
}

async function ask(path: string, body?: object): Promise<unknown> {
    try {
        const response = await houseRequest(path, body);
        return response?.ok ? await response.json() : undefined;
    } catch {
        return undefined;
    }
}
