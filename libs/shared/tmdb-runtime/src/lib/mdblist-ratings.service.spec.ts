import {
    CONNECTION_KEY,
    prepareSourceConnection,
} from '@iptvnator/services/source-sync/connection';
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

    describe('with the home server', () => {
        const connection = {
            apiUrl: 'http://home.test:4333/api',
            instanceId: 'home',
        };
        let paths: string[];
        const house = (answers: Record<string, unknown>) => {
            globalThis.fetch = (async (url: string, init?: RequestInit) => {
                const path = String(url).replace(
                    'http://home.test:4333/ratings/',
                    ''
                );
                paths.push(path);
                calls.push(init?.body && JSON.parse(String(init.body)));
                const body = answers[path.split('?')[0]];
                if (!body) throw new TypeError('offline');
                expect(path.startsWith('/api') || init?.headers).toBeTruthy();
                return new Response(JSON.stringify(body));
            }) as typeof fetch;
        };
        beforeEach(async () => {
            paths = [];
            localStorage.setItem(
                'iptvnator:server-token:' +
                    JSON.stringify([connection.apiUrl, 'home']),
                'synthetic'
            );
            localStorage.setItem(CONNECTION_KEY, JSON.stringify(connection));
            await prepareSourceConnection();
        });
        afterEach(async () => {
            localStorage.clear();
            await prepareSourceConnection();
        });

        it('shows shared scores without an own key and asks only for new ones', async () => {
            house({
                scores: { at: 5, scores: [[7, 81]] },
                mdblist: { status: 'ok', scores: { 8: 62 } },
            });
            const service = new MdblistRatingsService();
            await service.loadScores('movie', [7, 8]);
            expect(service.score('movie', 7)).toBe(81);
            expect(service.score('movie', 8)).toBe(62);
            expect(service.knownScore('movie', 7)).toBe(81);
            expect(calls[1]).toMatchObject({ tmdbIds: [8] });
            await service.loadScores('movie', [7, 8]);
            expect(paths).toEqual(['scores?type=movie&since=0', 'mdblist']);
        });

        it('falls back to the own backend when the server is off', async () => {
            house({ '/api/mdblist': { status: 'ok', scores: { 8: 62 } } });
            const service = new MdblistRatingsService();
            service.saveApiKey('k');
            await service.loadScores('movie', [8]);
            expect(service.score('movie', 8)).toBe(62);
            expect(paths.pop()).toBe('/api/mdblist');
        });

        it('reports a library once a day, in parts', async () => {
            house({ titles: { ok: true } });
            const service = new MdblistRatingsService();
            const titles = Array.from({ length: 1001 }, (_, id) => ({
                xtream_id: id + 1,
                tmdb: String(id + 5),
                category_id: '3',
                name: 'Film',
                stream_icon: 'p',
            }));
            await service.reportTitles('a', 'movie', titles);
            await service.reportTitles('a', 'movie', titles);
            expect(calls).toHaveLength(2);
            expect(calls[0]).toMatchObject({ done: false });
            expect(calls[1]).toMatchObject({
                done: true,
                rows: [[1001, 1005, 3, 'Film', 'p', 0]],
            });
        });
    });
});
