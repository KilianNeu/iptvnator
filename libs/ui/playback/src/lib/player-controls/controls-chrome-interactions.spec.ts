import { ControlsChromeInteractions } from './controls-chrome-interactions';

describe('keyboard focus in the player chrome', () => {
    const shell = globalThis as { __tvShell?: unknown };
    const setup = () => {
        const reveal = vi.fn();
        const chrome = new ControlsChromeInteractions({
            reveal,
            surface: { wasPointerInteraction: () => false },
            visibility: { scheduleHide: vi.fn() },
        } as unknown as ConstructorParameters<
            typeof ControlsChromeInteractions
        >[0]);
        return { chrome, reveal };
    };
    afterEach(() => delete shell.__tvShell);

    it('pins the bar for a keyboard', () => {
        const { chrome, reveal } = setup();
        chrome.onFocusIn(new FocusEvent('focusin'));
        expect(chrome.engaged).toBe(true);
        expect(reveal).toHaveBeenLastCalledWith({ scheduleHide: false });
    });

    it('lets the bar go away on a TV, where the remote always has a focus', () => {
        shell.__tvShell = {};
        const { chrome, reveal } = setup();
        chrome.onFocusIn(new FocusEvent('focusin'));
        chrome.onKeyDown();
        expect(chrome.engaged).toBe(false);
        expect(reveal).toHaveBeenLastCalledWith({ scheduleHide: true });
    });
});
