import { ratingsTmdbId } from './ratings-tmdb-id';

describe('ratingsTmdbId', () => {
    it('takes the first usable number of either field', () => {
        expect(ratingsTmdbId({ tmdb_id: '550' })).toBe(550);
        expect(ratingsTmdbId({ tmdb_id: 0, tmdb: '1399' })).toBe(1399);
        expect(ratingsTmdbId({ tmdb: '' }, undefined, { tmdb: 66732 })).toBe(
            66732
        );
        expect(ratingsTmdbId({ tmdb: 'N/A' }, null, [])).toBe(0);
    });
});
