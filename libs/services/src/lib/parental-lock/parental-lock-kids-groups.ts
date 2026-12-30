import { computed, signal } from '@angular/core';
import type { ParentalLockXtreamCategoryType } from '@iptvnator/shared/interfaces';

/** Names that can only mean children; "Familie", "Disney+" or "Anime" cannot. */
const KIDS =
    /(^|[^\p{L}])(KINDER|KINDERFILME?|KINDERSERIEN?|KINDERKANÄLE|KINDERSENDER|KINDERFERNSEHEN|KINDERPROGRAMM|KINDERTV|KIDS?|CHILDREN|ZEICHENTRICK|ZEICHENTRICKFILME?|ZEICHENTRICKSERIEN?|CARTOONS?|JUNIOR|DISNEY JR|NICK JR|NICKELODEON|KIKA|TOGGO|MÄRCHEN|MÄRCHENFILME?)(?![\p{L}])/u;
const NOT_KIDS =
    /XXX|ADULT|ERWACHSEN|EROTI|PORN|HORROR|18 ?\+|\+ ?18|(FSK|AB) ?-?(12|16|18)/;
/** Never for children, whatever a title in there is rated. */
const ADULT = /XXX|ADULT|ERWACHSEN|EROTI|PORN|18 ?\+|\+ ?18/;
const STORAGE = 'iptvnator.kids.groups';

export function isKidsGroup(name: string, extra: readonly string[]): boolean {
    const upper = name.toUpperCase();
    if (NOT_KIDS.test(upper)) return false;
    return (
        KIDS.test(upper) ||
        extra.some((part) => upper.includes(part.toUpperCase()))
    );
}

interface NamedCategory {
    readonly category_id?: string | number;
    readonly category_name?: string;
    /** Known to be dubbed in the household's language. */
    readonly spoken?: boolean;
}

/** What the home server knows about the German ratings of titles. */
export interface KidsTitles {
    /** Titles rated above this are never shown. */
    readonly maxFsk: number;
    readonly movies: KidsTitleIds;
    readonly series: KidsTitleIds;
}

interface KidsTitleIds {
    readonly allowed: ReadonlySet<number>;
    readonly blocked: ReadonlySet<number>;
}

interface CatalogTitle {
    readonly category_id?: string | number;
    readonly tmdb_id?: unknown;
    readonly tmdb?: unknown;
}

/**
 * The groups a kids profile may see. The parental lock withholds what a parent
 * has locked; a kids profile of the TV shell works the other way round and
 * shows nothing but children's groups and, where the German rating (FSK) is
 * known, every title up to the age a parent has set. A category whose name is
 * not known is withheld.
 */
export class ParentalLockKidsGroups {
    private readonly names = signal<
        ReadonlyMap<string, readonly NamedCategory[]>
    >(new Map());
    private readonly extra = signal<readonly string[]>(readExtra());
    private readonly allowed = computed(() => {
        const extra = this.extra();
        return new Map(
            Array.from(this.names(), ([key, rows]) => [
                key,
                new Set(
                    rows
                        .filter(
                            (row) =>
                                isUnderstood(row, rows) &&
                                isKidsGroup(row.category_name ?? '', extra)
                        )
                        .map((row) => canonicalId(row.category_id))
                ),
            ])
        );
    });
    /** Withheld whatever a title in there is rated. */
    private readonly closed = computed(
        () =>
            new Map(
                Array.from(this.names(), ([key, rows]) => [
                    key,
                    new Set(
                        rows
                            .filter(
                                (row) =>
                                    !isUnderstood(row, rows) ||
                                    ADULT.test(
                                        (row.category_name ?? '').toUpperCase()
                                    )
                            )
                            .map((row) => canonicalId(row.category_id))
                    ),
                ])
            )
    );
    readonly revision = signal(0);
    readonly titles = signal<KidsTitles | undefined>(undefined);

    /** Remembers the provider's names; the lock itself only knows ids. */
    note(
        playlistId: string,
        type: ParentalLockXtreamCategoryType,
        rows: readonly NamedCategory[]
    ): void {
        this.names.update((names) =>
            new Map(names).set(`${playlistId}:${type}`, rows)
        );
    }

    /** Further group names a parent has allowed, as parts of the name. */
    allow(groups: readonly string[]): void {
        if (JSON.stringify(groups) === JSON.stringify(this.extra())) return;
        this.extra.set(groups);
        this.revision.update((value) => value + 1);
        try {
            localStorage.setItem(STORAGE, JSON.stringify(groups));
        } catch {
            // Asked for again on the next start.
        }
    }

    allowsXtream(
        playlistId: string,
        type: ParentalLockXtreamCategoryType,
        id: string | number
    ): boolean {
        return (
            this.allowed()
                .get(`${playlistId}:${type}`)
                ?.has(canonicalId(id)) === true
        );
    }

    /** The rating decides; without one, the group does. */
    allowsTitle(
        playlistId: string,
        type: 'movies' | 'series',
        title: CatalogTitle
    ): boolean {
        const known = this.titles()?.[type];
        const id = Number(title.tmdb_id ?? title.tmdb);
        if (known && id > 0) {
            if (known.blocked.has(id)) return false;
            if (known.allowed.has(id))
                return !this.closed()
                    .get(`${playlistId}:${type}`)
                    ?.has(canonicalId(title.category_id));
        }
        return this.allowsXtream(playlistId, type, title.category_id ?? '');
    }

    allowsName(name: string): boolean {
        return isKidsGroup(name, this.extra());
    }
}

/**
 * Children cannot follow a foreign dub: where the provider marks groups in the
 * household's language, only those count.
 */
function isUnderstood(
    row: NamedCategory,
    rows: readonly NamedCategory[]
): boolean {
    return row.spoken === true || !rows.some((other) => other.spoken);
}

/** Providers write `"001"` where the routes and locks have `1`. */
function canonicalId(id: string | number | undefined): string {
    const raw = String(id ?? '').trim();
    return raw && Number.isFinite(Number(raw)) ? String(Number(raw)) : raw;
}

function readExtra(): readonly string[] {
    try {
        const list: unknown = JSON.parse(localStorage.getItem(STORAGE) ?? '[]');
        return Array.isArray(list)
            ? list.filter((part) => typeof part === 'string' && part.trim())
            : [];
    } catch {
        return [];
    }
}
