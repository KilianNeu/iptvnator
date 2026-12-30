import { filterByMinRating, getNumericRating } from './with-selection.feature';
import { sharedRatingOf, sortByMode } from './with-selection-content.util';

type RatingItem = Parameters<typeof getNumericRating>[0];

const item = (fields: Record<string, unknown>): RatingItem =>
    fields as RatingItem;

describe('with-selection rating helpers', () => {
    describe('getNumericRating', () => {
        it('prefers rating_imdb over the generic rating', () => {
            expect(
                getNumericRating(item({ rating_imdb: '7.4', rating: '6.5' }))
            ).toBe(7.4);
        });

        it('falls back to the generic rating and parses numbers + strings', () => {
            expect(getNumericRating(item({ rating: '6.5' }))).toBe(6.5);
            expect(getNumericRating(item({ rating: 8 }))).toBe(8);
        });

        it('reads the nested info object when the list shape lacks a rating', () => {
            expect(getNumericRating(item({ info: { rating: '5.5' } }))).toBe(
                5.5
            );
        });

        it('returns null for missing or unparseable ratings', () => {
            expect(getNumericRating(item({ rating: 'N/A' }))).toBeNull();
            expect(getNumericRating(item({ rating: '' }))).toBeNull();
            expect(getNumericRating(item({}))).toBeNull();
        });
    });

    describe('filterByMinRating', () => {
        const items = [
            item({ name: 'A', rating: '8.5' }),
            item({ name: 'B', rating: '6.0' }),
            item({ name: 'C' }),
        ];

        it('keeps only items at or above the threshold and drops unrated ones', () => {
            expect(
                filterByMinRating(items, 7).map(
                    (i) => (i as { name: string }).name
                )
            ).toEqual(['A']);
        });

        it('is inclusive of the exact threshold value', () => {
            expect(
                filterByMinRating(items, 6).map(
                    (i) => (i as { name: string }).name
                )
            ).toEqual(['A', 'B']);
        });

        it('returns the original array when the threshold is null or non-positive', () => {
            expect(filterByMinRating(items, null)).toBe(items);
            expect(filterByMinRating(items, 0)).toBe(items);
        });
    });
});

describe('sharedRatingOf', () => {
    const items = [
        { title: 'A', rating: '9', tmdb: '1' },
        { title: 'B', rating: '3', tmdb_id: 2 },
        { title: 'C', rating: '8' },
    ] as unknown as RatingItem[];
    const ratingOf = sharedRatingOf((id) => ({ 1: 61, 2: 78 })[id] ?? 0);

    it('filters and sorts by the MDBList average, else by the provider', () => {
        const titles = (rows: RatingItem[]) => rows.map((row) => row.title);
        expect(titles(filterByMinRating(items, 7.5, ratingOf))).toEqual([
            'B',
            'C',
        ]);
        expect(
            titles(sortByMode(items, 'rating-desc', false, ratingOf))
        ).toEqual(['C', 'B', 'A']);
    });
});
