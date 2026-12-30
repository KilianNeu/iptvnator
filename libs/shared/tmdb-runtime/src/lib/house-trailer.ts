import { effect, type Signal, signal, untracked } from '@angular/core';
import { houseRequest } from './house-ratings';

export interface TrailerQuery {
    readonly type: 'movie' | 'show';
    /** 0 when unknown; the house server then goes by title and year. */
    readonly tmdb: number;
    readonly title: string;
    readonly year: number;
    /** What the provider or TMDB named, in any of YouTube's forms. */
    readonly known: string;
}

/**
 * The trailer for a detail page. The house server knows German ones and drops
 * videos YouTube has deleted; without it the known trailer stays. Call it in
 * an injection context.
 */
export function houseTrailer(
    query: Signal<TrailerQuery | null>
): Signal<string> {
    const trailer = signal('');
    let shown = '';
    effect((onCleanup) => {
        const current = query();
        const title = `${current?.type}:${current?.tmdb || current?.title}`;
        // The details fill in step by step: keep a found trailer meanwhile.
        if (title !== shown || !untracked(trailer)) {
            trailer.set(current?.known ?? '');
        }
        shown = title;
        if (!current || !('__tvShell' in globalThis)) return;
        if (!current.tmdb && !(current.title && current.year)) return;
        let wanted = true;
        onCleanup(() => (wanted = false));
        void ask(current).then((video) => {
            if (wanted && video !== undefined) trailer.set(video);
        });
    });
    return trailer.asReadonly();
}

/** A YouTube id, '' for none, undefined when the server did not say. */
async function ask(query: TrailerQuery): Promise<string | undefined> {
    const params = new URLSearchParams({
        type: query.type,
        tmdb: String(query.tmdb),
        title: query.title,
        year: String(query.year),
        known: query.known,
    });
    try {
        const response = await houseRequest(`trailer?${params}`);
        if (!response?.ok) return undefined;
        const { video } = (await response.json()) as { video?: unknown };
        return typeof video === 'string' ? video : undefined;
    } catch {
        return undefined;
    }
}
