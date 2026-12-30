import { inject, type Signal } from '@angular/core';
import { MdblistRatingsService } from '@iptvnator/shared/tmdb-runtime';
import type { ContentType } from '../../xtream-state';
import { type RatingOf, sharedRatingOf } from './with-selection-content.util';

/** The rating the catalog sorts and filters by. Call from an injection context. */
export function injectCatalogRating(type: Signal<ContentType>): RatingOf {
    const ratings = inject(MdblistRatingsService);
    return sharedRatingOf((tmdbId) =>
        ratings.knownScore(type() === 'series' ? 'show' : 'movie', tmdbId)
    );
}
