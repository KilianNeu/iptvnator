import { isCatalogUnavailable } from '@iptvnator/shared/interfaces';
import type { UnifiedCollectionItem } from './unified-collection-item.interface';

/**
 * Whether selecting a saved item can do nothing at all. The TV shell opens a
 * film or series by its provider id even while the catalog has not confirmed
 * it (shared history arrives before the catalog does): its page says more
 * than a card that ignores OK.
 */
export function isCollectionItemClosed(
    item: Pick<
        UnifiedCollectionItem,
        'catalogStatus' | 'contentType' | 'sourceType' | 'xtreamId'
    >
): boolean {
    if (!isCatalogUnavailable(item)) return false;
    return !(
        '__tvShell' in globalThis &&
        item.sourceType === 'xtream' &&
        item.contentType !== 'live' &&
        Number(item.xtreamId) > 0
    );
}
