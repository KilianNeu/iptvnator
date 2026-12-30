/** TMDB poster sizes wider than a card on a television. */
const LARGE_TMDB_POSTER =
    /^(https?:\/\/image\.tmdb\.org\/t\/p\/)(?:original|w500|w780|w1280|w600_and_h900\w*|w1000_and_h\w*)\//;

/**
 * Providers link TMDB posters at up to 2000x3000 pixels. A Fire TV Stick decodes
 * every one of them while the grid scrolls, so the TV shell asks for the size
 * that fits a card.
 */
export function gridPosterSource(url: string): string {
    return '__tvShell' in globalThis
        ? url.replace(LARGE_TMDB_POSTER, '$1w342/')
        : url;
}
