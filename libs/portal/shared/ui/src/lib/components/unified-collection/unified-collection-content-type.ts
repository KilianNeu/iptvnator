import { computed, Signal, signal, WritableSignal } from '@angular/core';
import {
    CollectionContentType,
    UnifiedCollectionItem,
} from '@iptvnator/portal/shared/util';

/**
 * The Live / Movies / Series tab of a unified collection, plus the item
 * partition it selects from. Favorite folders keep Live accessible even when
 * there are no saved channels.
 */
export interface CollectionContentTypeState {
    readonly selected: WritableSignal<CollectionContentType>;
    readonly liveItems: Signal<UnifiedCollectionItem[]>;
    readonly movieItems: Signal<UnifiedCollectionItem[]>;
    readonly seriesItems: Signal<UnifiedCollectionItem[]>;
    readonly hasLive: Signal<boolean>;
    readonly hasMovies: Signal<boolean>;
    readonly hasSeries: Signal<boolean>;
    readonly availableTypes: Signal<CollectionContentType[]>;
    /** The tabs in their order; on the TV films and series always have one. */
    readonly tabs: Signal<CollectionContentType[]>;
    readonly tabLabels: Record<CollectionContentType, string>;
    readonly showToggle: Signal<boolean>;
    readonly currentTypeItems: Signal<UnifiedCollectionItem[]>;
    readonly currentTypeLabelKey: Signal<string>;
    select(value: CollectionContentType): void;
    /** Move off a tab the collection no longer has items for. */
    autoSelect(): void;
}

const COLLECTION_TAB_LABELS: Record<CollectionContentType, string> = {
    live: 'PORTALS.LIVE_TV',
    movie: 'PORTALS.MOVIES',
    series: 'PORTALS.SERIES',
};

/** On the TV films and series are what one comes back for; channels follow. */
const filmsFirst = () => '__tvShell' in globalThis;

export function createCollectionContentTypeState(
    allItems: Signal<readonly UnifiedCollectionItem[]>,
    storedType: CollectionContentType | undefined,
    favoriteFolders?: { enabled: Signal<boolean>; hasFolders: () => boolean }
): CollectionContentTypeState {
    const selected = signal<CollectionContentType>(
        storedType ?? (filmsFirst() ? 'movie' : 'live')
    );
    let explicitlySelectedLive = false;
    const itemsOfType = (contentType: CollectionContentType) =>
        computed(() =>
            allItems().filter((item) => item.contentType === contentType)
        );

    const liveItems = itemsOfType('live');
    const movieItems = itemsOfType('movie');
    const seriesItems = itemsOfType('series');

    const hasLive = computed(() => liveItems().length > 0);
    const hasMovies = computed(() => movieItems().length > 0);
    const hasSeries = computed(() => seriesItems().length > 0);

    const availableTypes = computed(() => {
        const types: CollectionContentType[] = [];
        if (hasLive()) types.push('live');
        if (hasMovies()) types.push('movie');
        if (hasSeries()) types.push('series');
        return filmsFirst() ? byFilmsFirst(types) : types;
    });
    const tabs = computed(() => {
        const types = availableTypes();
        const live = types.includes('live') || favoriteFolders?.enabled();
        if (filmsFirst())
            return types.length || live
                ? byFilmsFirst(['movie', 'series', ...(live ? LIVE : [])])
                : [];
        return [...(live ? LIVE : []), ...types.filter((t) => t !== 'live')];
    });

    const currentTypeItems = computed(() => {
        switch (selected()) {
            case 'live':
                return liveItems();
            case 'movie':
                return movieItems();
            case 'series':
                return seriesItems();
        }
    });

    const currentTypeLabelKey = computed(() => {
        return COLLECTION_TAB_LABELS[selected()];
    });

    return {
        selected,
        liveItems,
        movieItems,
        seriesItems,
        hasLive,
        hasMovies,
        hasSeries,
        availableTypes,
        tabs,
        tabLabels: COLLECTION_TAB_LABELS,
        showToggle: computed(() => {
            return tabs().length > 1;
        }),
        currentTypeItems,
        currentTypeLabelKey,
        select(value: CollectionContentType): void {
            explicitlySelectedLive = value === 'live';
            selected.set(value);
        },
        autoSelect(): void {
            const types = availableTypes();
            if (favoriteFolders?.enabled()) {
                if (!types.length) {
                    if (!filmsFirst()) selected.set('live');
                    return;
                }
                if (
                    selected() === 'live' &&
                    (explicitlySelectedLive || favoriteFolders.hasFolders())
                ) {
                    return;
                }
            }
            if (types.length > 0 && !types.includes(selected())) {
                selected.set(types[0]);
            }
        },
    };
}

const LIVE: readonly CollectionContentType[] = ['live'];
const ORDER: readonly CollectionContentType[] = ['movie', 'series', 'live'];

function byFilmsFirst(
    types: readonly CollectionContentType[]
): CollectionContentType[] {
    return ORDER.filter((type) => types.includes(type));
}
