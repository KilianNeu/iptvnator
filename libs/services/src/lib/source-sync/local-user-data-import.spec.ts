import { importLocalSources } from './local-source-import';
import { requestSourceServer } from './source-api';
import {
    CONNECTION_KEY,
    prepareSourceConnection,
    sourceProfileName,
} from './source-connection';

jest.mock('./source-api', () => ({ requestSourceServer: jest.fn() }));

const account = {
    _id: 'local',
    title: 'Sample',
    count: 0,
    autoRefresh: false,
    importDate: '',
    lastUsage: '',
    serverUrl: 'http://panel.test:8080/',
    username: 'user',
    password: 'synthetic',
};

describe('local favorites and history of an imported account', () => {
    const send = jest.mocked(requestSourceServer);
    const shared = (key: string) =>
        JSON.parse(
            localStorage.getItem(`${sourceProfileName()}:${key}`) ?? 'null'
        );

    beforeEach(async () => {
        Reflect.deleteProperty(window, 'electron');
        localStorage.clear();
        localStorage.setItem(
            CONNECTION_KEY,
            JSON.stringify({ apiUrl: 'http://nas.test/api', instanceId: 'nas' })
        );
        await prepareSourceConnection();
        send.mockReset();
    });

    const serve = (entries: unknown[]) =>
        send.mockImplementation(async ({ operation }) =>
            operation === 'list'
                ? { status: 200, body: { entries } }
                : { status: 201, body: null }
        );

    it('follows the new source and keeps the local library', async () => {
        serve([]);
        localStorage.setItem(
            'xtream-favorites',
            JSON.stringify({ local: ['movie:1'], other: ['movie:9'] })
        );
        localStorage.setItem(
            'xtream-playback-positions',
            JSON.stringify({
                local: [
                    {
                        playlistId: 'local',
                        contentXtreamId: 1,
                        contentType: 'vod',
                    },
                ],
            })
        );
        await importLocalSources([account]);
        const id = send.mock.calls.find(
            ([request]) => request.operation === 'create'
        )![0].id!;
        expect(shared('xtream-favorites')).toEqual({ [id]: ['movie:1'] });
        expect(shared('xtream-playback-positions')[id][0].playlistId).toBe(id);
        expect(
            JSON.parse(localStorage.getItem('xtream-favorites')!).local
        ).toEqual(['movie:1']);
    });

    it('reuses the account another device imported and merges its entries', async () => {
        serve([
            {
                revision: '1',
                source: {
                    id: 'shared',
                    title: 'Sample',
                    kind: 'xtream',
                    serverUrl: 'http://panel.test:8080',
                    username: 'user',
                },
            },
        ]);
        localStorage.setItem(
            'xtream-recent-items',
            JSON.stringify({
                local: [
                    { id: 'movie:1', viewedAt: 'old' },
                    { id: 'movie:2', viewedAt: 'old' },
                ],
            })
        );
        localStorage.setItem(
            `${sourceProfileName()}:xtream-recent-items`,
            JSON.stringify({ shared: [{ id: 'movie:1', viewedAt: 'new' }] })
        );
        await importLocalSources([account]);
        expect(
            send.mock.calls.some(([request]) => request.operation === 'create')
        ).toBe(false);
        expect(shared('xtream-recent-items').shared).toEqual([
            { id: 'movie:1', viewedAt: 'new' },
            { id: 'movie:2', viewedAt: 'old' },
        ]);
    });
});
