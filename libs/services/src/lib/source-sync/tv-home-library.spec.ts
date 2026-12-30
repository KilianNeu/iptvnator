import {
    CONNECTION_KEY,
    DISABLED_KEY,
    prepareSourceConnection,
    sourceConnection,
    tokenKey,
} from './source-connection';
import { disconnectBrowserSourceConnection } from './source-browser-settings';

const SERVER = {
    apiUrl: 'http://home.example/api',
    instanceId: 'synthetic-home',
};
const shell = globalThis as { __tvShell?: unknown };

describe('home server of the TV shell', () => {
    beforeEach(() => {
        localStorage.clear();
        sessionStorage.clear();
        shell.__tvShell = {};
        localStorage.setItem(tokenKey(SERVER), 'synthetic-token');
        localStorage.setItem(DISABLED_KEY, JSON.stringify(SERVER));
    });
    afterEach(() => delete shell.__tvShell);

    it('is used again on the next start', async () => {
        await prepareSourceConnection();
        expect(sourceConnection()).toEqual(SERVER);
        expect(localStorage.getItem(DISABLED_KEY)).toBeNull();
    });

    it('leaves the local library alone until the app starts again', async () => {
        localStorage.setItem(CONNECTION_KEY, JSON.stringify(SERVER));
        disconnectBrowserSourceConnection();
        await prepareSourceConnection();
        expect(sourceConnection()).toBeNull();
        sessionStorage.clear(); // a new start
        await prepareSourceConnection();
        expect(sourceConnection()).toEqual(SERVER);
    });

    it('is not used without its token, or outside the TV shell', async () => {
        localStorage.removeItem(tokenKey(SERVER));
        await prepareSourceConnection();
        expect(sourceConnection()).toBeNull();
        localStorage.setItem(tokenKey(SERVER), 'synthetic-token');
        delete shell.__tvShell;
        await prepareSourceConnection();
        expect(sourceConnection()).toBeNull();
    });
});
