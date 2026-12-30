import {
    categoryLanguage,
    dropForeignCategories,
    dropForeignTitles,
    setOnlyGermanAndEnglish,
    GERMAN_GROUP_ID,
    isGermanCategory,
    withGermanGroup,
} from './catalog-language';

describe('language of a provider category', () => {
    it.each([
        'FR | ACTION',
        '|TR| DIZI',
        '[PL] FILMY',
        'IT - COMMEDIA',
        'VOD | AR | 2026',
        '4K | ES | CINE',
        'EX-YU | FILMOVI',
        'Netflix France',
        'BOLLYWOOD HINDI',
        'PT/BR SERIE',
        'PT/BR - TERROR',
        'QC - ANIMATION',
        'LA - INFANTILES',
        'BELGIUM KIDS (FR)',
        'ASIA MOVIES (MULTI-SUBS)',
        'SUOMI SARJA',
    ])('drops %s', (name) => expect(categoryLanguage(name)).toBe('foreign'));

    it.each([
        'DE | ACTION',
        '|EN| NETFLIX',
        'DE - KINOFILME 2026',
        'GERMAN 4K',
        'UK SERIES',
        'MULTI SUBS',
        'TOP KIDS BLURAY (MULTI-SUBS)',
        'GERMANY SERIE',
        'ENGLISH SERIES (TR)',
    ])('keeps %s', (name) => expect(categoryLanguage(name)).toBe('kept'));

    it.each(['NETFLIX', 'KINO 4K', 'Anime', 'NEU IM PROGRAMM', 'No Name', ''])(
        'does not know %s',
        (name) => expect(categoryLanguage(name)).toBe('unknown')
    );
});

it('counts Joyn as German', () => {
    expect(isGermanCategory('JOYN SERIES')).toBe(true);
    expect(isGermanCategory('NETFLIX SERIES')).toBe(false);
});

describe('dropping rows', () => {
    const categories = [
        { category_id: '1', category_name: 'DE | FILME' },
        { category_id: '2', category_name: 'FR | FILMS' },
        { category_id: '3', category_name: 'NETFLIX' },
    ];
    const rows = [
        { category_id: 1, name: 'FR - Original in a German category' },
        { category_id: 2, name: 'Le Film' },
        { category_id: 3, name: 'Film' },
        { category_id: 3, name: 'PL - Film' },
    ];
    beforeEach(() => {
        localStorage.clear();
        Reflect.set(globalThis, '__tvShell', {});
    });
    afterEach(() => Reflect.deleteProperty(globalThis, '__tvShell'));

    it('drops foreign groups with their titles and nothing else', () => {
        const left = dropForeignCategories(categories);
        expect(left.map((row) => row.category_id)).toEqual(['1', '3']);
        expect(dropForeignTitles(rows, left)).toEqual([
            rows[0],
            rows[2],
            rows[3],
        ]);
    });

    it('shows everything when switched off, outside the shell or when nothing were left', () => {
        setOnlyGermanAndEnglish(false);
        expect(dropForeignCategories(categories)).toBe(categories);
        setOnlyGermanAndEnglish(true);
        const foreign = [categories[1]];
        expect(dropForeignCategories(foreign)).toBe(foreign);
        Reflect.deleteProperty(globalThis, '__tvShell');
        expect(dropForeignTitles(rows, categories)).toBe(rows);
    });
});

describe('the group over all German ones', () => {
    const rows = (...names: string[]) =>
        names.map((category_name, index) => ({
            category_id: String(index + 1),
            category_name,
        }));

    beforeEach(() => Object.assign(globalThis, { __tvShell: {} }));
    afterEach(() => Reflect.deleteProperty(globalThis, '__tvShell'));

    it('knows German groups', () => {
        expect(
            ['DE | ACTION', '[GER] Film', 'Deutsche Filme'].every(
                isGermanCategory
            )
        ).toBe(true);
        expect(
            ['EN | ACTION', 'NETFLIX', 'FR | DE FUNES'].some(isGermanCategory)
        ).toBe(false);
    });

    it('comes first and only where it says something', () => {
        const mixed = rows('EN | ACTION', 'DE | ACTION', 'DE | DRAMA');
        expect(withGermanGroup(mixed)[0].category_id).toBe(
            String(GERMAN_GROUP_ID)
        );
        expect(withGermanGroup(mixed)).toHaveLength(4);
        const one = rows('EN | ACTION', 'DE | ACTION');
        expect(withGermanGroup(one)).toBe(one);
        const all = rows('DE | ACTION', 'DE | DRAMA');
        expect(withGermanGroup(all)).toBe(all);
    });
});
