import {
    computed,
    effect,
    inject,
    Injectable,
    Injector,
    untracked,
} from '@angular/core';
import type { XtreamSerieEpisode } from '@iptvnator/shared/interfaces';
import {
    DashboardDataService,
    type DashboardFavoriteItem,
} from './dashboard-data.service';
import {
    createDashboardSeriesEpisodesRequest,
    type DashboardSeriesEpisodesRequest,
} from './dashboard-series-episodes-request';
import { DashboardSeriesEpisodesService } from './dashboard-series-episodes.service';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Without a visit to compare with, this counts as new. */
const NEW_MS = 14 * DAY_MS;
/** A series left alone for longer does not come back with its whole backlog. */
const LONGEST_MS = 60 * DAY_MS;
/** One lookup per series; the newest favorites are asked first. */
const SERIES_LIMIT = 30;
/** The dashboard draws its own rails first. */
const START_AFTER_MS = 4000;

export interface NewEpisodesItem {
    readonly series: DashboardFavoriteItem;
    readonly count: number;
    readonly newestAt: number;
}

/**
 * Favorite series with episodes the provider has added since the series was
 * last watched. Favorites and history are synchronized, so every device comes
 * to the same answer without keeping a list of its own.
 */
@Injectable({ providedIn: 'root' })
export class NewEpisodesService {
    private readonly data = inject(DashboardDataService);
    private readonly injector = inject(Injector);
    private readonly consumer = {};
    private round = 0;

    private readonly requests = computed(() =>
        this.data
            .globalFavoriteItems()
            .filter(
                (item) => item.type === 'series' && item.source === 'xtream'
            )
            .slice(0, SERIES_LIMIT)
            .map((series) => ({
                series,
                request: createDashboardSeriesEpisodesRequest(
                    series,
                    this.data
                        .playlists()
                        .find(({ _id }) => _id === series.playlist_id),
                    Number(series.xtream_id)
                ),
            }))
            .filter(
                (
                    entry
                ): entry is {
                    series: DashboardFavoriteItem;
                    request: DashboardSeriesEpisodesRequest;
                } => entry.request !== null
            )
    );

    readonly items = computed<NewEpisodesItem[]>(() => {
        const requests = this.requests();
        if (!requests.length) return [];
        const episodes = this.episodes();
        episodes.episodes();
        const recent = this.data.globalRecentItems();
        const now = Date.now();
        const items: NewEpisodesItem[] = [];
        for (const { series, request } of requests) {
            const entry = episodes.get(request);
            if (entry?.status !== 'loaded') continue;
            const visit = recent.find(
                (item) =>
                    item.type === 'series' &&
                    item.playlist_id === series.playlist_id &&
                    Number(item.xtream_id) === Number(series.xtream_id)
            );
            const all: XtreamSerieEpisode[] = [];
            for (const season of Object.values(entry.seasons)) {
                if (Array.isArray(season)) all.push(...season);
            }
            const found = newEpisodes(
                all,
                Date.parse(visit?.viewed_at ?? ''),
                now
            );
            if (found.count) items.push({ series, ...found });
        }
        return items.sort((a, b) => b.newestAt - a.newestAt);
    });

    /** Only a favorite series needs the provider. */
    private episodes(): DashboardSeriesEpisodesService {
        return this.injector.get(DashboardSeriesEpisodesService);
    }

    constructor() {
        effect((onCleanup) => {
            const requests = this.requests().map(({ request }) => request);
            if (!requests.length) return;
            const timer = setTimeout(
                () =>
                    untracked(() =>
                        this.episodes().request(
                            requests,
                            this.round,
                            this.consumer
                        )
                    ),
                START_AFTER_MS
            );
            onCleanup(() => clearTimeout(timer));
        });
    }

    /** Asks again on a later visit; lists younger than an hour are kept. */
    refresh(): void {
        this.round++;
        const requests = this.requests().map(({ request }) => request);
        if (requests.length)
            this.episodes().request(requests, this.round, this.consumer);
    }
}

/** What was added after the last visit, `visitedAt` being NaN without one. */
export function newEpisodes(
    episodes: readonly XtreamSerieEpisode[],
    visitedAt: number,
    now: number
): { count: number; newestAt: number } {
    const since = Number.isFinite(visitedAt)
        ? Math.max(visitedAt, now - LONGEST_MS)
        : now - NEW_MS;
    const added = episodes
        .map((episode) => Number(episode?.added) * 1000)
        .filter((at) => at > 0 && at <= now + DAY_MS);
    const fresh = added.filter((at) => at > since);
    // A series that is new as a whole (or was imported again) has no news.
    if (!fresh.length || fresh.length === added.length)
        return { count: 0, newestAt: 0 };
    return { count: fresh.length, newestAt: Math.max(...fresh) };
}
