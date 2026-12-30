import {
    patchState,
    signalStoreFeature,
    type,
    withMethods,
} from '@ngrx/signals';
import {
    type CatalogScrollState,
    matchesCurrentSelection,
    MAX_SAVED_CATALOG_SCROLLS,
    type SelectionState,
} from './with-selection.models';

/** Scroll positions of catalog lists; the state lives in `withSelection`. */
export function withCatalogScroll() {
    return signalStoreFeature(
        { state: type<SelectionState>() },
        withMethods((store) => ({
            /**
             * Capture the grid scroll offset together with the selection
             * coordinates it belongs to. One snapshot per selection identity:
             * re-saving the same list replaces its entry, saving another list
             * (a tab detour's destroy hook) leaves it intact, and the oldest
             * entry falls out past the bound.
             */
            saveCatalogScrollState(scrollTop: number): void {
                const snapshot: CatalogScrollState = {
                    contentType: store.selectedContentType(),
                    categoryId: store.selectedCategoryId(),
                    searchTerm: store.categorySearchTerm(),
                    sortMode: store.contentSortMode(),
                    minRating: store.minRating(),
                    genre: store.genreFilter(),
                    year: store.yearFilter(),
                    watchStateFilter: store.watchStateFilter(),
                    visibleCount: store.visibleCount(),
                    scrollTop,
                };

                patchState(store, {
                    savedCatalogScrolls: [
                        ...store
                            .savedCatalogScrolls()
                            .filter(
                                (saved) =>
                                    !matchesCurrentSelection(saved, snapshot)
                            ),
                        snapshot,
                    ].slice(-MAX_SAVED_CATALOG_SCROLLS),
                });
            },

            /**
             * If a snapshot exists for the current selection, restore its
             * render window, remove it, and return the scroll offset to
             * re-apply. Returns null (leaving other snapshots intact)
             * otherwise, so a detour through another list never destroys a
             * saved spot.
             */
            consumeCatalogScrollState(): number | null {
                const current = {
                    contentType: store.selectedContentType(),
                    categoryId: store.selectedCategoryId(),
                    searchTerm: store.categorySearchTerm(),
                    sortMode: store.contentSortMode(),
                    minRating: store.minRating(),
                    genre: store.genreFilter(),
                    year: store.yearFilter(),
                    watchStateFilter: store.watchStateFilter(),
                };
                const saved = store
                    .savedCatalogScrolls()
                    .find((snapshot) =>
                        matchesCurrentSelection(snapshot, current)
                    );
                if (!saved) {
                    return null;
                }

                patchState(store, {
                    visibleCount: saved.visibleCount,
                    savedCatalogScrolls: store
                        .savedCatalogScrolls()
                        .filter((snapshot) => snapshot !== saved),
                });
                return saved.scrollTop;
            },
        }))
    );
}
