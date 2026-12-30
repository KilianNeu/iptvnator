/**
 * Providers mark the language of a movie or series category, and often of each
 * title, with a leading tag: "FR | ACTION", "|TR| Dizi", "[PL] Film". Only rows
 * that carry the tag of another language are dropped; rows without a known tag
 * stay, because a German title must never disappear.
 */
const STORAGE = 'iptvnator.catalog.languages';

const KEPT =
    /(^|[^A-Z])(DE|GER|DEU|AT|CH|EN|ENG|UK|US|USA|GB|MULTI|GERMAN|GERMANY|DEUTSCH|DEUTSCHLAND|ENGLISH|ENGLISCH)(?![A-Z])/;

const FOREIGN_CODES = new Set(
    (
        'FR FRA IT ITA ES ESP SPA PT POR BR NL NLD BE PL POL TR TUR AR ARA ARAB RU RUS UA UKR ' +
        'RO ROM RUM BG BUL GR GRE HR CRO RS SR SRB BA SI SLO MK AL ALB HU HUN CZ CZE SK SVK SE SWE SV ' +
        'NO NOR DK DAN DEN FI FIN IN IND HI HIN PK PAK UR IR IRN FA PER IL HEB CN CHN ZH JP JPN KR KOR ' +
        'TH THA VN VIE PH FIL LAT LATAM MX KU KURD EXYU EX-YU YU TA TAM TE TEL BN BEN PB LT LV EE GE AZ KZ ' +
        'MA DZ TN EG SA AF SO'
    ).split(' ')
);

const FOREIGN_WORDS =
    /(^|[^\p{L}])(FRANCE|FRENCH|FRANCAIS|FRANÇAIS|ITALY|ITALIA|ITALIAN|ITALIANO|SPAIN|SPANISH|ESPAÑA|ESPANA|ESPAÑOL|LATINO|PORTUGAL|PORTUGUESE|BRAZIL|BRASIL|NETHERLANDS|NEDERLAND|NEDERLANDS|DUTCH|POLAND|POLISH|POLSKA|POLSKIE|TURKEY|TURKISH|TÜRK|TÜRKÇE|TURK|TÜRKIYE|ARABIC|ARAB|RUSSIA|RUSSIAN|UKRAINE|ROMANIA|ROMANIAN|BULGARIA|BULGARIAN|GREECE|GREEK|CROATIA|SERBIA|SERBIAN|BOSNIA|ALBANIA|ALBANIAN|SHQIP|HUNGARY|HUNGARIAN|CZECH|SLOVAK|SLOVENIA|SWEDEN|SWEDISH|SVENSKA|NORWAY|NORWEGIAN|NORSK|DENMARK|DANISH|DANSK|FINLAND|FINNISH|NORDIC|SCANDINAVIA|INDIA|INDIAN|HINDI|PUNJABI|TAMIL|TELUGU|BANGLA|PAKISTAN|URDU|IRAN|PERSIAN|FARSI|KURDISH|ISRAEL|HEBREW|CHINESE|KOREAN|THAI|VIETNAM|FILIPINO|AFRICA|SOMALI|EX-YU|EXYU)(?![\p{L}])/u;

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
    return FOREIGN_WORDS.test(upper) ? 'foreign' : 'unknown';
}

/** Titles count by their tag alone: "The French Dispatch" is no French film. */
export function isForeignTitle(name: string): boolean {
    const tag = tagOf(name);
    if (!tag || !FOREIGN_CODES.has(tag)) return false;
    // "IT: Chapter Two" and "IT - Welcome to Derry" are Stephen King's.
    return !/^\W*IT\s*[:\-–]\s*(chapter|kapitel|teil|part|welcome|willkommen|es\b)/i.test(
        name
    );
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

/** `categories` are the ones left by {@link dropForeignCategories}. */
export function dropForeignTitles<
    T extends {
        category_id?: string | number;
        name?: unknown;
        title?: unknown;
    },
>(rows: T[], categories: readonly Category[] | undefined): T[] {
    if (!onlyGermanAndEnglish() || !categories?.length) return rows;
    const languages = new Map(
        categories.map((category) => [
            String(category.category_id),
            categoryLanguage(category.category_name ?? ''),
        ])
    );
    const kept = rows.filter((row) => {
        const language = languages.get(String(row.category_id));
        // A row without a known category is shown as before.
        if (language === undefined) return !row.category_id;
        return (
            language === 'kept' ||
            !isForeignTitle(String(row.name ?? row.title ?? ''))
        );
    });
    return kept.length ? kept : rows;
}
