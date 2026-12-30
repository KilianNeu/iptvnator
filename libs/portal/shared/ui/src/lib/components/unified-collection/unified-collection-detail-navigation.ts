import { ownPersonalNavigationState } from '@iptvnator/services/profiles';
import {
    buildGlobalCollectionDetailNavigationTarget,
    getUnifiedCollectionDetailNavigation,
    getUnifiedCollectionNavigation,
    SeriesResumeTarget,
    STALKER_RETURN_TO_STATE_KEY,
    UnifiedCollectionItem,
    WorkspaceNavigationTarget,
} from '@iptvnator/portal/shared/util';

/**
 * Whether the route on screen may host this item's detail inline. A portal's
 * own favorites/recent tabs render only their own provider's items, while the
 * global collections host both portal providers; anything else falls back to
 * the portal type the page was configured with.
 */
export function canRenderCollectionDetailOnRoute(
    routerUrl: string,
    portalType: string | undefined,
    item: UnifiedCollectionItem
): boolean {
    if (routerUrl.includes('/workspace/xtreams/')) {
        return item.sourceType === 'xtream';
    }

    if (routerUrl.includes('/workspace/stalker/')) {
        return item.sourceType === 'stalker';
    }

    if (
        routerUrl.includes('/workspace/global-favorites') ||
        routerUrl.includes('/workspace/global-recent')
    ) {
        return item.sourceType === 'xtream' || item.sourceType === 'stalker';
    }

    return !portalType || portalType === item.sourceType;
}

/**
 * On the TV a film or series of an Xtream account opens on its own page, the
 * one the catalog leads to: it brings its catalog along, waits for the kids
 * lock and has the remote's focus. The detail drawn over the list has none of
 * that right after a start. Null where the list's own detail is used.
 */
export function buildTvDetailNavigation(
    item: UnifiedCollectionItem
): WorkspaceNavigationTarget | null {
    return '__tvShell' in globalThis && item.sourceType === 'xtream'
        ? getUnifiedCollectionDetailNavigation(item)
        : null;
}

/**
 * Route to the item's detail inside the matching global collection. Live
 * channels and M3U items have no such detail, so they keep the ordinary
 * in-portal navigation below.
 */
export function buildCollectionDetailNavigation(
    mode: 'favorites' | 'recent',
    item: UnifiedCollectionItem,
    seriesResume?: SeriesResumeTarget | null
): WorkspaceNavigationTarget | null {
    if (
        item.contentType === 'live' ||
        (item.sourceType !== 'xtream' && item.sourceType !== 'stalker')
    ) {
        return null;
    }

    const navigation = buildGlobalCollectionDetailNavigationTarget(
        mode,
        item,
        seriesResume
    );
    return {
        ...navigation,
        state: ownPersonalNavigationState(navigation.state),
    };
}

/**
 * Ordinary navigation into the item's own portal. A Stalker detail carries
 * the current URL so its back affordance returns to this collection instead
 * of the portal's catalog root.
 */
export function buildCollectionPortalNavigation(
    item: UnifiedCollectionItem,
    routerUrl: string
): WorkspaceNavigationTarget | null {
    const navigation = getUnifiedCollectionNavigation(item);
    if (!navigation) {
        return null;
    }

    if (item.sourceType !== 'stalker' || item.contentType === 'live') {
        return navigation;
    }

    return {
        ...navigation,
        state: {
            ...(navigation.state ?? {}),
            [STALKER_RETURN_TO_STATE_KEY]: routerUrl,
        },
    };
}

/** Where an item opens that this page cannot show itself. */
export function leaveForDetail(
    mode: 'favorites' | 'recent',
    item: UnifiedCollectionItem,
    routerUrl: string
): WorkspaceNavigationTarget | null {
    return (
        buildCollectionDetailNavigation(mode, item) ??
        buildCollectionPortalNavigation(item, routerUrl)
    );
}
