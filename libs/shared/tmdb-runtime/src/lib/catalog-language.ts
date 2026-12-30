/**
 * Providers group movies and series by language and mark the group: "FR | ACTION",
 * "|TR| Dizi", "[PL] Film". Groups marked with another language than German or
 * English are dropped. Unmarked groups stay, and so does every title of a group
 * that stays, wherever it was made.
 */
const STORAGE = 'iptvnator.catalog.languages';

const KEPT =
    /(^|[^A-Z])(DE|GER|DEU|AT|CH|EN|ENG|UK|US|USA|GB|GERMAN|GERMANY|DEUTSCH|DEUTSCHLAND|ENGLISH|ENGLISCH)(?![A-Z])/;

const FOREIGN_CODES = new Set(
    (
        'FR FRA IT ITA ES ESP SPA PT POR BR NL NLD BE PL POL TR TUR AR ARA ARAB RU RUS UA UKR ' +
        'RO ROM RUM BG BUL GR GRE HR CRO RS SR SRB BA SI SLO MK AL ALB HU HUN CZ CZE SK SVK SE SWE SV ' +
        'NO NOR DK DAN DEN FI FIN IN IND HI HIN PK PAK UR IR IRN FA PER IL HEB CN CHN ZH JP JPN KR KOR ' +
        'TH THA VN VIE PH FIL LAT LATAM MX KU KURD EXYU EX-YU YU TA TAM TE TEL BN BEN PB LT LV EE GE AZ KZ ' +
        'MA DZ TN EG SA AF SO QC LA MT EX'
    ).split(' ')
);

const FOREIGN_WORDS =
    /(^|[^\p{L}])(FRANCE|FRENCH|FRANCAIS|FRANÇAIS|ITALY|ITALIA|ITALIAN|ITALIANO|SPAIN|SPANISH|ESPAÑA|ESPANA|ESPAÑOL|LATINO|PORTUGAL|PORTUGUESE|BRAZIL|BRASIL|NETHERLANDS|NEDERLAND|NEDERLANDS|DUTCH|POLAND|POLISH|POLSKA|POLSKIE|TURKEY|TURKISH|TÜRK|TÜRKÇE|TURK|TÜRKIYE|ARABIC|ARAB|RUSSIA|RUSSIAN|UKRAINE|ROMANIA|ROMANIAN|BULGARIA|BULGARIAN|GREECE|GREEK|CROATIA|SERBIA|SERBIAN|BOSNIA|ALBANIA|ALBANIAN|SHQIP|HUNGARY|HUNGARIAN|CZECH|SLOVAK|SLOVENIA|SWEDEN|SWEDISH|SVENSKA|NORWAY|NORWEGIAN|NORSK|DENMARK|DANISH|DANSK|FINLAND|FINNISH|NORDIC|SCANDINAVIA|INDIA|INDIAN|HINDI|PUNJABI|TAMIL|TELUGU|BANGLA|PAKISTAN|URDU|IRAN|PERSIAN|FARSI|KURDISH|ISRAEL|HEBREW|CHINESE|KOREAN|THAI|VIETNAM|FILIPINO|AFRICA|SOMALI|EX-YU|EXYU|PT\/BR|QUÉBEC|QUEBEC|BELGIUM|LUXEMBOURG|DANSKE|NORGE|SVENSK|SUOMI|SUOMEN|ICELAND|ÍSLANDS|ISLANDS|VIAPLAY|VIDEOLAND|BULGARIYA|RUSSAIN|TURKSIH|CHINA|JAPAN|KOREA|ASIA|PHILIPPINES|TAGALOG|MALTA|MENA|OSN)(?![\p{L}])/u;

/** The upper-case tag a name starts with, behind neutral ones like "VOD" or "4K". */
const TAG =
    /^(?:[^\p{L}\p{N}]*(?:VOD|SERIES|SERIEN|MOVIES|FILME|4K|UHD|FHD|HD)\b(?=\s*[|:\-\])}✦★•┃▎]))*[^\p{L}\p{N}]*([A-Z]{2,5}(?:-YU)?)\s*[|:\])}✦★•┃▎]/u;
const DASH_TAG = /^[^\p{L}\p{N}]*([A-Z]{2,5}(?:-YU)?)\s+[-–]\s/u;

type Language = 'kept' | 'foreign' | 'unknown';

function tagOf(name: string): string | undefined {
    return TAG.exec(name)?.[1] ?? DASH_TAG.exec(name)?.[1];
}

export function categoryLanguage(name: string): Language {
    const tag = tagOf(name);
    if (tag && FOREIGN_CODES.has(tag)) return 'foreign';
    const upper = name.toUpperCase();
    if (KEPT.test(upper)) return 'kept';
    if (FOREIGN_WORDS.test(upper)) return 'foreign';
    return /(^|[^A-Z])MULTI(?![A-Z])/.test(upper) ? 'kept' : 'unknown';
}

const GERMAN =
    /(^|[^A-Z])(DE|GER|DEU|AT|CH|GERMAN|GERMANY|DEUTSCHE?|DEUTSCHLAND|JOYN)(?![A-Z])/;

/**
 * A group over all German ones, first in the list. Its number is far above
 * what providers use and only digits, as routes expect.
 */
export const GERMAN_GROUP_ID = 990_000_049;

/** What a kids profile may see from any group, by the German rating. */
export const KIDS_GROUP_ID = 990_000_050;

/** Groups over other groups: their titles are counted there already. */
export function isGroupOfGroups(id: number): boolean {
    return id === GERMAN_GROUP_ID || id === KIDS_GROUP_ID;
}

export function withKidsGroup<T extends Category>(
    rows: T[],
    maxFsk: number,
    template: T | undefined
): T[] {
    if (!template) return rows;
    return [
        {
            ...template,
            category_id: String(KIDS_GROUP_ID),
            category_name: `★ Alles bis FSK ${maxFsk}`,
        },
        ...rows,
    ];
}

export function isGermanCategory(name: string): boolean {
    const tag = tagOf(name);
    const upper = name.toUpperCase();
    return tag && (tag === 'EN' || FOREIGN_CODES.has(tag))
        ? false
        : GERMAN.test(upper);
}

/** Puts the group first where it is neither empty, one group nor everything. */
export function withGermanGroup<T extends Category>(rows: T[]): T[] {
    if (!('__tvShell' in globalThis) || !rows.length) return rows;
    const german = rows.filter((row) =>
        isGermanCategory(row.category_name ?? '')
    );
    if (german.length < 2 || german.length === rows.length) return rows;
    return [
        {
            ...german[0],
            category_id:
                typeof german[0].category_id === 'number'
                    ? GERMAN_GROUP_ID
                    : String(GERMAN_GROUP_ID),
            category_name: '★ Alle deutschen',
        },
        ...rows,
    ];
}

/** On by default, and only in the TV shell. */
export function onlyGermanAndEnglish(): boolean {
    if (!('__tvShell' in globalThis)) return false;
    try {
        return localStorage.getItem(STORAGE) !== 'all';
    } catch {
        return true;
    }
}

export function setOnlyGermanAndEnglish(on: boolean): void {
    if (on) localStorage.removeItem(STORAGE);
    else localStorage.setItem(STORAGE, 'all');
}

interface Category {
    readonly category_id?: string | number;
    readonly category_name?: string;
}

export function dropForeignCategories<T extends Category>(rows: T[]): T[] {
    if (!onlyGermanAndEnglish()) return rows;
    const kept = rows.filter(
        (row) => categoryLanguage(row.category_name ?? '') !== 'foreign'
    );
    return kept.length ? kept : rows;
}

/**
 * Rows of the dropped categories go with them; a French film in a German group
 * stays. `categories` are the ones left by {@link dropForeignCategories}.
 */
export function dropForeignTitles<T extends { category_id?: string | number }>(
    rows: T[],
    categories: readonly Category[] | undefined
): T[] {
    if (!onlyGermanAndEnglish() || !categories?.length) return rows;
    const ids = new Set(categories.map((row) => String(row.category_id)));
    const kept = rows.filter(
        (row) => !row.category_id || ids.has(String(row.category_id))
    );
    return kept.length ? kept : rows;
}
