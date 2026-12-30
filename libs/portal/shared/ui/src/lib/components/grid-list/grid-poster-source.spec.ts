import { gridPosterSource } from './grid-poster-source';

describe('gridPosterSource', () => {
    const tmdb = 'https://image.tmdb.org/t/p/';
    afterEach(() => Reflect.deleteProperty(globalThis, '__tvShell'));

    it('asks TMDB for a card-sized poster in the TV shell only', () => {
        const large = `${tmdb}w600_and_h900_bestv2/a.jpg`;
        expect(gridPosterSource(large)).toBe(large);
        Reflect.set(globalThis, '__tvShell', {});
        expect(gridPosterSource(large)).toBe(`${tmdb}w342/a.jpg`);
        expect(gridPosterSource(`${tmdb}original/a.jpg`)).toBe(
            `${tmdb}w342/a.jpg`
        );
        for (const url of [`${tmdb}w185/a.jpg`, 'https://media.test/a.jpg'])
            expect(gridPosterSource(url)).toBe(url);
    });
});
