import { computed } from '@angular/core';
import {
    catalogYearBound,
    catalogYearLabel,
    catalogYearOptions,
    catalogYears,
    type CatalogYearKey,
    withCatalogYearBound,
} from '@iptvnator/portal/shared/util';
import type { PortalCatalogFacade } from '@iptvnator/portal/shared/util';

/** Release years beside the rating filter, where the provider supports both. */
export function createCatalogYearFilter(
    catalog: Pick<
        PortalCatalogFacade,
        'supportsRatingSort' | 'yearFilter' | 'setYearFilter'
    >
) {
    const value = computed(() => catalog.yearFilter?.() ?? null);
    return {
        supported: computed(
            () =>
                catalog.supportsRatingSort === true &&
                typeof catalog.setYearFilter === 'function'
        ),
        value,
        options: catalogYearOptions(new Date().getFullYear()),
        label: catalogYearLabel,
        /** Single years for the first and last year of an own span. */
        years: catalogYears(new Date().getFullYear()),
        bound: (end: 'from' | 'to') => catalogYearBound(value(), end),
        setBound: (end: 'from' | 'to', year: number | null): void =>
            catalog.setYearFilter?.(withCatalogYearBound(value(), end, year)),
        set: (year: CatalogYearKey | null): void =>
            catalog.setYearFilter?.(year),
    };
}
