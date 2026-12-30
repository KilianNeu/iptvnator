import type { ParentalLockService } from '@iptvnator/services';
import {
    isGermanCategory,
    type MdblistRatingsService,
} from '@iptvnator/shared/tmdb-runtime';

/**
 * Brings the ratings a kids profile goes by from the home server to the lock.
 * Without an answer only children's groups are shown.
 */
export async function loadKidsTitles(
    lock: ParentalLockService,
    ratings: MdblistRatingsService
): Promise<void> {
    if (!lock.kidsOnly?.()) return;
    const answer = await ratings.loadKidsTitles();
    if (!answer) return;
    const ids = (list: { allowed: number[]; blocked: number[] }) => ({
        allowed: new Set(list.allowed),
        blocked: new Set(list.blocked),
    });
    lock.kids.titles.set({
        maxFsk: answer.maxFsk,
        movies: ids(answer.movie),
        series: ids(answer.show),
    });
}

/** Marks the groups dubbed in German; "SUBS" ones only have German subtitles. */
export function withSpokenGroups<T extends { category_name?: string }>(
    rows: readonly T[]
): (T & { spoken: boolean })[] {
    return rows.map((row) => {
        const name = row.category_name ?? '';
        return {
            ...row,
            spoken: isGermanCategory(name) && !/\bSUBS?\b/i.test(name),
        };
    });
}
