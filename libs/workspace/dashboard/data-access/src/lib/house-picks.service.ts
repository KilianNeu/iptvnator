import { inject, Injectable, signal } from '@angular/core';
import {
    type HousePick,
    MdblistRatingsService,
} from '@iptvnator/shared/tmdb-runtime';

const REFRESH_MS = 30 * 60 * 1000;

/** The suggestions kept on the home server, for the "For you" row. */
@Injectable({ providedIn: 'root' })
export class HousePicksService {
    private readonly ratings = inject(MdblistRatingsService);
    private readonly picks = signal<readonly HousePick[]>([]);
    private loadedAt = 0;
    readonly items = this.picks.asReadonly();

    async load(): Promise<void> {
        if (Date.now() - this.loadedAt < REFRESH_MS) return;
        this.loadedAt = Date.now();
        const picks = await this.ratings.loadPicks();
        if (picks.length) this.picks.set(picks);
        else if (!this.picks().length) this.loadedAt = 0;
    }
}
