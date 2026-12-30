import { MdblistRatingsService, toRatings } from './mdblist-ratings.service';

describe('MdblistRatingsService', () => {
    const originalFetch = globalThis.fetch;
    let calls: unknown[];
    const answer = (body: unknown) => {
        globalThis.fetch = (async (_url: string, init: RequestInit) => {
            calls.push(JSON.parse(String(init.body)));
            return new Response(JSON.stringify(body));
        }) as typeof fetch;
    };

    beforeEach(() => {
        calls = [];
        localStorage.clear();
        (globalThis as Record<string, unknown>)['__tvShell'] = {};
    });
    afterEach(() => {
        globalThis.fetch = originalFetch;
        delete (globalThis as Record<string, unknown>)['__tvShell'];
    });

    it('orders known sources and drops missing scores', () => {
        expect(
            toRatings([
                { source: 'letterboxd', value: 3.9 },
                { source: 'trakt', value: 80 },
                { source: 'metacritic', value: null },
                { source: 'tomatoes', value: 0 },
                null,
                { source: 'imdb', value: 7.4 },
            ])
        ).toEqual([
            { source: 'imdb', value: 7.4 },
            { source: 'letterboxd', value: 3.9 },
        ]);
        expect(toRatings({ error: 'x' })).toEqual([]);
    });

    it('sends nothing without a key', async () => {
        answer({ status: 'ok', ratings: [] });
        expect(
            await new MdblistRatingsService().getRatings('movie', 1)
        ).toEqual([]);
        expect(calls).toEqual([]);
    });

    it('asks once per title, also for parallel and later reads', async () => {
        answer({ status: 'ok', ratings: [{ source: 'imdb', value: 7.4 }] });
        const service = new MdblistRatingsService();
        service.saveApiKey(' key ');
        await Promise.all([
            service.getRatings('movie', 1),
            service.getRatings('movie', 1),
        ]);
        expect(
            await new MdblistRatingsService().getRatings('movie', 1)
        ).toEqual([{ source: 'imdb', value: 7.4 }]);
        expect(calls).toEqual([
            { apiKey: 'key', mediaType: 'movie', tmdbId: 1 },
        ]);
    });

    it('does not remember a failed lookup', async () => {
        const service = new MdblistRatingsService();
        service.saveApiKey('key');
        answer({ status: 'limit' });
        expect(await service.getRatings('show', 2)).toEqual([]);
        expect(await service.checkApiKey('key')).toBe('limit');
        answer({ status: 'ok', ratings: [{ source: 'imdb', value: 8 }] });
        expect(await service.getRatings('show', 2)).toHaveLength(1);
    });

    it('loads card scores in one request and remembers unknown titles', async () => {
        const service = new MdblistRatingsService();
        expect(service.score('movie', 1)).toBe(0);
        service.saveApiKey('key');
        expect(service.score('movie', 1)).toBeUndefined();
        answer({ status: 'ok', scores: { 1: 77.6 } });
        await service.loadScores('movie', [1, 2, 2, 0]);
        await service.loadScores('movie', [1, 2]);
        expect(calls).toEqual([
            { apiKey: 'key', mediaType: 'movie', tmdbIds: [1, 2] },
        ]);
        expect(service.score('movie', 1)).toBe(78);
        expect(service.score('movie', 2)).toBe(0);
        expect(new MdblistRatingsService().score('movie', 1)).toBe(78);
    });

    it('falls back for unknown titles and stops asking at the daily limit', async () => {
        const service = new MdblistRatingsService();
        service.saveApiKey('key');
        answer({ status: 'ok', scores: { 1: 80 } });
        await service.loadScores('movie', [1]);
        answer({ status: 'limit' });
        await service.loadScores('movie', [3]);
        await service.loadScores('movie', [4]);
        expect(calls).toHaveLength(2);
        expect(service.score('movie', 1)).toBe(80);
        expect(service.score('movie', 3)).toBe(0);
    });
});
