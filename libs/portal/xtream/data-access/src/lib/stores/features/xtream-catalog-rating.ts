import { computed, inject, type Signal } from '@angular/core';
import {
    catalogItemGenreText,
    catalogItemYear,
} from '@iptvnator/portal/shared/util';
import {
    GERMAN_GROUP_ID,
    isGermanCategory,
    KIDS_GROUP_ID,
    MdblistRatingsService,
} from '@iptvnator/shared/tmdb-runtime';
import type { ContentType } from '../../xtream-state';
import { type RatingOf, sharedRatingOf } from './with-selection-content.util';
import type {
    XtreamSelectionCategory,
    XtreamSelectionItem,
} from './with-selection.models';

export interface CatalogFacts {
    /** The rating the catalog sorts and filters by. */
    readonly ratingOf: RatingOf;
    readonly yearOf: (item: XtreamSelectionItem) => number;
    readonly genreTextOf: (item: XtreamSelectionItem) => string | null;
    /** Whether the row is in the group, "All German" included. */
    readonly isIn: (item: XtreamSelectionItem, categoryId: number) => boolean;
    readonly withGermanCount: (
        counts: Map<number, number>,
        categories: readonly XtreamSelectionCategory[]
    ) => Map<number, number>;
}

/**
 * What is known about a catalog row: its own fields, else what the home server
 * has learned from MDBList, else what the group's name tells ("DE | ACTION").
 * Call from an injection context.
 */
export function injectCatalogFacts(
    type: Signal<ContentType>,
    categories: () => readonly XtreamSelectionCategory[]
): CatalogFacts {
    const ratings = inject(MdblistRatingsService);
    const mediaType = () => (type() === 'series' ? 'show' : 'movie');
    const known = (item: XtreamSelectionItem) => {
        const id = Number(item['tmdb_id'] ?? item['tmdb']);
        return id > 0 ? ratings.titleFacts(mediaType(), id) : undefined;
    };
    const names = computed(
        () =>
            new Map(
                categories().map((row) => [
                    Number(row.category_id ?? row.id),
                    String(row.category_name ?? row.name ?? ''),
                ])
            )
    );
    const german = computed(() => germanIds(categories()));
    return {
        ratingOf: sharedRatingOf((id) => ratings.knownScore(mediaType(), id)),
        yearOf: (item) => known(item)?.year || catalogItemYear(item),
        genreTextOf: (item) =>
            catalogItemGenreText(item) ||
            known(item)?.genre ||
            names().get(Number(item.category_id)) ||
            null,
        isIn: (item, categoryId) =>
            // The catalog of a kids profile holds nothing else.
            categoryId === KIDS_GROUP_ID ||
            (categoryId === GERMAN_GROUP_ID
                ? german().has(Number(item.category_id))
                : Number(item.category_id) === categoryId),
        withGermanCount: (counts, rows) => {
            if (rows.some((row) => categoryIdOf(row) === KIDS_GROUP_ID)) {
                let every = 0;
                counts.forEach((count) => (every += count));
                return counts.set(KIDS_GROUP_ID, every);
            }
            if (!rows.some((row) => categoryIdOf(row) === GERMAN_GROUP_ID))
                return counts;
            let total = 0;
            germanIds(rows).forEach((id) => (total += counts.get(id) ?? 0));
            return counts.set(GERMAN_GROUP_ID, total);
        },
    };
}

const categoryIdOf = (row: XtreamSelectionCategory) =>
    Number(row.category_id ?? row.id);

function germanIds(
    rows: readonly XtreamSelectionCategory[]
): ReadonlySet<number> {
    return new Set(
        rows
            .filter((row) =>
                isGermanCategory(String(row.category_name ?? row.name ?? ''))
            )
            .map(categoryIdOf)
    );
}
