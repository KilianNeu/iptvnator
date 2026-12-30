import {
    isKidsGroup,
    ParentalLockKidsGroups,
} from './parental-lock-kids-groups';

describe('kids groups', () => {
    beforeEach(() => localStorage.clear());

    it.each([
        'DE | KINDER',
        'Kinderfilme',
        'KINDER & FAMILIE',
        '|DE| Kids TV',
        'DE - Zeichentrick',
        'Cartoons',
        'DISNEY JUNIOR',
        'KiKA',
    ])('shows %s', (name) => expect(isKidsGroup(name, [])).toBe(true));

    it.each([
        'DE | FAMILIE',
        'DISNEY+',
        'ANIME',
        'ANIMATION',
        'DE | ACTION',
        'HORROR KIDS',
        'KINDERWUNSCH DOKU',
        'Kinder FSK 16',
        'ADULT CARTOONS',
        'XXX KIDS',
        '',
    ])('withholds %s', (name) => expect(isKidsGroup(name, [])).toBe(false));

    it('shows what a parent has allowed, but never adult groups', () => {
        expect(isKidsGroup('DE | Familie', ['familie'])).toBe(true);
        expect(isKidsGroup('FAMILIE XXX', ['familie'])).toBe(false);
    });

    it('withholds unknown categories and remembers allowed names', () => {
        const kids = new ParentalLockKidsGroups();
        expect(kids.allowsXtream('p', 'movies', 1)).toBe(false);
        kids.note('p', 'movies', [
            { category_id: '001', category_name: 'KINDER' },
            { category_id: 2, category_name: 'FAMILIE' },
        ]);
        expect(kids.allowsXtream('p', 'movies', 1)).toBe(true);
        expect(kids.allowsXtream('p', 'movies', '2')).toBe(false);
        expect(kids.allowsXtream('p', 'series', 1)).toBe(false);

        const revision = kids.revision();
        kids.allow(['FAMILIE']);
        expect(kids.revision()).toBe(revision + 1);
        expect(kids.allowsXtream('p', 'movies', '2')).toBe(true);
        expect(new ParentalLockKidsGroups().allowsName('Familie')).toBe(true);
    });

    it('lets the rating decide and the group where there is none', () => {
        const kids = new ParentalLockKidsGroups();
        kids.note('p', 'movies', [
            { category_id: 1, category_name: 'KINDER' },
            { category_id: 2, category_name: 'ACTION' },
            { category_id: 3, category_name: 'XXX' },
        ]);
        const sees = (category_id: number, tmdb?: number) =>
            kids.allowsTitle('p', 'movies', { category_id, tmdb });
        expect(sees(2, 12)).toBe(false);
        const none = { allowed: new Set<number>(), blocked: new Set<number>() };
        kids.titles.set({
            maxFsk: 12,
            movies: { allowed: new Set([12]), blocked: new Set([16]) },
            series: none,
        });
        expect(sees(2, 12)).toBe(true);
        expect(sees(2, 16)).toBe(false);
        expect(sees(1, 16)).toBe(false);
        expect(sees(1, 99)).toBe(true);
        expect(sees(1)).toBe(true);
        expect(sees(2, 99)).toBe(false);
        expect(sees(3, 12)).toBe(false);
    });

    it('shows only groups in the household language where the provider marks them', () => {
        const kids = new ParentalLockKidsGroups();
        kids.note('p', 'movies', [
            {
                category_id: 1,
                category_name: 'DE - KINDER FILME',
                spoken: true,
            },
            { category_id: 2, category_name: 'NETFLIX KIDS', spoken: false },
            { category_id: 3, category_name: 'DE - FILME', spoken: true },
        ]);
        kids.titles.set({
            maxFsk: 12,
            movies: { allowed: new Set([7]), blocked: new Set([8]) },
            series: { allowed: new Set(), blocked: new Set() },
        });
        expect(kids.allowsXtream('p', 'movies', 1)).toBe(true);
        expect(kids.allowsXtream('p', 'movies', 2)).toBe(false);
        const title = (category_id: number, tmdb_id: number) =>
            kids.allowsTitle('p', 'movies', { category_id, tmdb_id });
        expect(title(3, 7)).toBe(true);
        expect(title(2, 7)).toBe(false);
        expect(title(1, 8)).toBe(false);
        expect(title(1, 9)).toBe(true);
    });
});
