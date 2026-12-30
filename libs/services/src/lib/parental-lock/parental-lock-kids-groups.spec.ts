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
});
