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
});
