/** A release year or a span of years, both ends included: `2026-2026`. */
export type CatalogYearKey = `${number}-${number}`;

/** Before the oldest decade offered on its own. */
const FIRST_DECADE = 1980;

/** The last three years, then decades, then everything before. */
export function catalogYearOptions(currentYear: number): CatalogYearKey[] {
    const options: CatalogYearKey[] = [0, 1, 2].map(
        (back): CatalogYearKey => `${currentYear - back}-${currentYear - back}`
    );
    let decade = Math.floor(currentYear / 10) * 10;
    while (decade >= FIRST_DECADE) {
        options.push(`${decade}-${decade + 9}`);
        decade -= 10;
    }
    options.push(`1-${FIRST_DECADE - 1}`);
    return options;
}

/** `2026`, `2010–2019`, `… 1979`: the same in every language. */
export function catalogYearLabel(key: CatalogYearKey): string {
    const [from, to] = key.split('-');
    return from === to ? from : from === '1' ? `… ${to}` : `${from}–${to}`;
}

export function filterByCatalogYear<T>(
    items: T[],
    key: CatalogYearKey | null,
    yearOf: (item: T) => number
): T[] {
    if (!key) return items;
    const [from, to] = key.split('-').map(Number);
    return items.filter((item) => {
        const year = yearOf(item);
        return year >= from && year <= to;
    });
}

const plausible = (year: number): number =>
    year > 1870 && year < 2200 ? year : 0;

/** The year a catalog row itself names, 0 for none. */
export function catalogItemYear(item: {
    readonly [key: string]: unknown;
}): number {
    for (const field of ['year', 'releaseDate', 'release_date']) {
        const year = plausible(
            Number(String(item[field] ?? '').match(/^\d{4}/)?.[0])
        );
        if (year) return year;
    }
    // "Film (2024)" and "Film - 2024"; a bare "Blade Runner 2049" is a name.
    const title = String(item['name'] ?? item['title'] ?? '');
    const tagged = /[([](\d{4})[)\]]|\s[-–|]\s(\d{4})\s*$/.exec(title);
    return plausible(Number(tagged?.[1] ?? tagged?.[2]));
}
