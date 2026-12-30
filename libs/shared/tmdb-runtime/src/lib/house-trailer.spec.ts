import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { houseRequest } from './house-ratings';
import { houseTrailer, type TrailerQuery } from './house-trailer';

vi.mock('./house-ratings', () => ({ houseRequest: vi.fn() }));

const film: TrailerQuery = {
    type: 'movie',
    tmdb: 550,
    title: 'Der Film',
    year: 2020,
    known: 'englishvide',
};
const answer = (video: string) =>
    ({ ok: true, json: async () => ({ video }) }) as Response;
const settle = async () => {
    TestBed.tick();
    await new Promise((resolve) => setTimeout(resolve));
};

describe('houseTrailer', () => {
    beforeEach(() => {
        vi.stubGlobal('__tvShell', {});
        vi.mocked(houseRequest).mockReset();
    });
    afterEach(() => vi.unstubAllGlobals());

    const create = (query: TrailerQuery | null) => {
        const source = signal(query);
        const trailer = TestBed.runInInjectionContext(() =>
            houseTrailer(source)
        );
        return { source, trailer };
    };

    it('replaces the known trailer with the one of the house', async () => {
        vi.mocked(houseRequest).mockResolvedValue(answer('germanvideo'));
        const { trailer } = create(film);
        await settle();
        expect(trailer()).toBe('germanvideo');
        expect(vi.mocked(houseRequest).mock.calls[0][0]).toContain('tmdb=550');
    });

    it('keeps the known trailer when the house does not answer', async () => {
        vi.mocked(houseRequest).mockRejectedValue(new Error('offline'));
        const { trailer } = create(film);
        await settle();
        expect(trailer()).toBe('englishvide');
    });

    it('drops a trailer that YouTube has deleted', async () => {
        vi.mocked(houseRequest).mockResolvedValue(answer(''));
        const { trailer } = create(film);
        await settle();
        expect(trailer()).toBe('');
    });

    it('never shows the trailer of the title before', async () => {
        vi.mocked(houseRequest).mockResolvedValue(answer('germanvideo'));
        const { source, trailer } = create(film);
        await settle();
        vi.mocked(houseRequest).mockReturnValue(new Promise(() => undefined));
        source.set({ ...film, tmdb: 551, known: '' });
        await settle();
        expect(trailer()).toBe('');
    });

    it('asks nobody without a number, or a title and year', async () => {
        create({ ...film, tmdb: 0, year: 0 });
        await settle();
        expect(houseRequest).not.toHaveBeenCalled();
    });
});
