import { isCollectionItemClosed } from './collection-opening';

describe('isCollectionItemClosed', () => {
    const film = {
        catalogStatus: 'unknown',
        contentType: 'movie',
        sourceType: 'xtream',
        xtreamId: 101,
    } as const;
    const shell = globalThis as { __tvShell?: unknown };
    afterEach(() => delete shell.__tvShell);

    it('keeps unconfirmed items closed outside the TV shell', () => {
        expect(isCollectionItemClosed(film)).toBe(true);
        expect(
            isCollectionItemClosed({ ...film, catalogStatus: 'present' })
        ).toBe(false);
    });

    it('opens films and series by their id in the TV shell', () => {
        shell.__tvShell = {};
        expect(isCollectionItemClosed(film)).toBe(false);
        expect(isCollectionItemClosed({ ...film, contentType: 'live' })).toBe(
            true
        );
        expect(isCollectionItemClosed({ ...film, xtreamId: undefined })).toBe(
            true
        );
    });
});
