import {
    categoryLanguage,
    dropForeignCategories,
    dropForeignTitles,
    isForeignTitle,
    setOnlyGermanAndEnglish,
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
    ])('drops %s', (name) => expect(categoryLanguage(name)).toBe('foreign'));

    it.each([
        'DE | ACTION',
        '|EN| NETFLIX',
        'DE - KINOFILME 2026',
        'GERMAN 4K',
        'UK SERIES',
        'MULTI SUBS',
    ])('keeps %s', (name) => expect(categoryLanguage(name)).toBe('kept'));

    it.each(['NETFLIX', 'KINO 4K', 'Anime', 'NEU IM PROGRAMM', 'No Name', ''])(
        'does not know %s',
        (name) => expect(categoryLanguage(name)).toBe('unknown')
    );
});

it('reads titles by their tag only', () => {
    expect(isForeignTitle('FR - Le Film (2026)')).toBe(true);
    expect(isForeignTitle('|TR| Film')).toBe(true);
    for (const title of [
        'IT: Chapter Two',
        'IT - Welcome to Derry',
        'The French Dispatch',
        'DE - Der Film',
        'No Time to Die',
        'Es',
    ])
        expect(isForeignTitle(title)).toBe(false);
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

    it('keeps German, English and unmarked rows', () => {
        const left = dropForeignCategories(categories);
        expect(left.map((row) => row.category_id)).toEqual(['1', '3']);
        expect(dropForeignTitles(rows, left)).toEqual([rows[0], rows[2]]);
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
