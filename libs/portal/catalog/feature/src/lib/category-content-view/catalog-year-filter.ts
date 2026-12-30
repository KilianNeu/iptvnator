import { computed } from '@angular/core';
import {
    catalogYearLabel,
    catalogYearOptions,
    type CatalogYearKey,
} from '@iptvnator/portal/shared/util';
import type { PortalCatalogFacade } from '@iptvnator/portal/shared/util';

/** Release years beside the rating filter, where the provider supports both. */
export function createCatalogYearFilter(
    catalog: Pick<
        PortalCatalogFacade,
        'supportsRatingSort' | 'yearFilter' | 'setYearFilter'
    >
) {
    return {
        supported: computed(
            () =>
                catalog.supportsRatingSort === true &&
                typeof catalog.setYearFilter === 'function'
        ),
        value: computed(() => catalog.yearFilter?.() ?? null),
        options: catalogYearOptions(new Date().getFullYear()),
        label: catalogYearLabel,
        set: (year: CatalogYearKey | null): void =>
            catalog.setYearFilter?.(year),
    };
}
