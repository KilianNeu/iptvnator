import { TestBed } from '@angular/core/testing';
import { PwaXtreamDataSource } from './pwa-xtream-data-source';
import {
    XtreamApiService,
    XtreamCredentials,
} from '../services/xtream-api.service';
import { ParentalLockService } from '@iptvnator/services';

describe('PwaXtreamDataSource category visibility', () => {
    let dataSource: PwaXtreamDataSource;
    let apiService: {
        getStreams: jest.Mock;
        getCategories: jest.Mock;
    };
    const credentials: XtreamCredentials = {
        serverUrl: 'http://localhost:3211',
        username: 'demo',
        password: 'secret',
    };

    beforeEach(() => {
        localStorage.clear();

        apiService = {
            getStreams: jest.fn(),
            getCategories: jest.fn(),
        };
        TestBed.configureTestingModule({
            providers: [
                PwaXtreamDataSource,
                {
                    provide: ParentalLockService,
                    useValue: {
                        active: () => false,
                        lockedXtreamIds: () => [],
                    },
                },
                {
                    provide: XtreamApiService,
                    useValue: apiService,
                },
            ],
        });

        dataSource = TestBed.inject(PwaXtreamDataSource);
    });

    afterEach(() => {
        localStorage.clear();
    });

    it.each([
        ['live', 'live'],
        ['vod', 'movie'],
        ['series', 'series'],
    ] as const)(
        'asks for German and English %s groups only in the TV shell',
        async (categoryType, streamType) => {
            apiService.getCategories.mockResolvedValue([
                { category_id: '1', category_name: 'DE | KINO' },
                { category_id: '2', category_name: 'FR | CINEMA' },
                { category_id: '3', category_name: 'SPORT' },
            ]);
            apiService.getStreams.mockResolvedValue([
                { stream_id: 1, series_id: 1, category_id: '1' },
                { stream_id: 2, series_id: 2, category_id: '2' },
            ]);
            Reflect.set(globalThis, '__tvShell', {});
            try {
                const rows = await dataSource.getContent(
                    'source',
                    credentials,
                    streamType
                );
                expect(rows).toHaveLength(1);
                expect(apiService.getStreams).toHaveBeenCalledWith(
                    credentials,
                    streamType,
                    { onlyCategories: ['1', '3'] }
                );
                localStorage.setItem('iptvnator.catalog.languages', 'all');
                await dataSource.getContent('other', credentials, streamType);
                expect(apiService.getStreams).toHaveBeenLastCalledWith(
                    credentials,
                    streamType
                );
            } finally {
                Reflect.deleteProperty(globalThis, '__tvShell');
            }
        }
    );

    it.each([
        ['live', 'live', 'live', { stream_id: 1 }],
        ['vod', 'movie', 'movies', { stream_id: 1 }],
        ['series', 'series', 'series', { series_id: 1 }],
    ] as const)(
        'filters persisted %s visibility on cold and cached reads',
        async (categoryType, streamType, dbType, identity) => {
            apiService.getCategories.mockResolvedValue([
                { category_id: '007', category_name: 'Hidden genre' },
                { category_id: '8', category_name: 'Visible genre' },
            ]);
            apiService.getStreams.mockResolvedValue([
                { ...identity, name: 'Synthetic title', category_id: '007' },
            ]);
            localStorage.setItem(
                'xtream-category-visibility:source',
                JSON.stringify({
                    version: 1,
                    categories: [
                        { categoryType: dbType, xtreamId: 7, hidden: true },
                    ],
                })
            );

            expect(
                await dataSource.getCategories(
                    'source',
                    credentials,
                    categoryType
                )
            ).toEqual([{ category_id: '8', category_name: 'Visible genre' }]);
            expect(
                await dataSource.getContent(
                    'source',
                    credentials,
                    streamType,
                    undefined,
                    undefined,
                    { includeHidden: true }
                )
            ).toHaveLength(1);
            expect(
                await dataSource.getContent('source', credentials, streamType)
            ).toEqual([]);
            expect(
                await dataSource.getContent(
                    'source',
                    credentials,
                    streamType,
                    undefined,
                    undefined,
                    { includeHidden: true }
                )
            ).toHaveLength(1);
            expect(
                await dataSource.searchContent(
                    'source',
                    'synthetic',
                    [streamType],
                    true
                )
            ).toEqual([]);
            expect(
                await dataSource.searchContent(
                    'source',
                    'synthetic',
                    [streamType],
                    false
                )
            ).toHaveLength(1);
            expect(await dataSource.getAllCategories('source', dbType)).toEqual(
                [
                    expect.objectContaining({ xtream_id: 7, hidden: true }),
                    expect.objectContaining({ xtream_id: 8, hidden: false }),
                ]
            );
            expect(
                await dataSource.getContent(
                    'another-source',
                    credentials,
                    streamType
                )
            ).toHaveLength(1);

            localStorage.removeItem('xtream-category-visibility:source');
            expect(
                await dataSource.getContent('source', credentials, streamType)
            ).toHaveLength(1);
            expect(
                await dataSource.getCategories(
                    'source',
                    credentials,
                    categoryType
                )
            ).toHaveLength(2);
        }
    );
    it('keeps browsing available if storage is damaged and clears the preference on deletion', async () => {
        const key = 'xtream-category-visibility:source';
        localStorage.setItem(key, '{');
        apiService.getCategories.mockResolvedValue([
            { category_id: '7', category_name: 'Synthetic genre' },
            { category_id: '', category_name: 'Missing ID' },
        ]);
        expect(
            await dataSource.getCategories('source', credentials, 'live')
        ).toHaveLength(2);
        expect(await dataSource.getAllCategories('source', 'live')).toEqual([
            expect.objectContaining({ xtream_id: 7, hidden: false }),
        ]);
        await dataSource.deletePlaylist('source');
        expect(localStorage.getItem(key)).toBeNull();
    });
});
