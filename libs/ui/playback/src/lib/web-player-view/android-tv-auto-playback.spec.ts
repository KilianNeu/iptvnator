import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ResolvedPortalPlayback } from '@iptvnator/shared/interfaces';
import {
    bindAndroidTvAutoPlayback,
    createAndroidAudioMove,
} from './android-tv-auto-playback';

describe('silent playback on the TV', () => {
    const shell = globalThis as { __tvShell?: unknown };
    const playback = (url: string) =>
        ({ streamUrl: url }) as ResolvedPortalPlayback;
    const setup = (live: boolean) => {
        const open = vi.fn();
        const back = vi.fn();
        const frame = document.createElement('section');
        frame.className = 'player-shell';
        frame.innerHTML =
            '<button class="player-shell__close"></button><div></div>';
        frame.querySelector('button')?.addEventListener('click', back);
        const surface = frame.querySelector('div') as HTMLElement;
        const resolvedPlayback = signal(playback('http://tv.example/1.ts'));
        const state = {
            suspended: signal(false),
            pending: signal(false),
            failed: signal(false),
            unavailable: signal(false),
        };
        const host = {
            androidPlayback: { canOpen: () => true, open, ...state },
            resolvedPlayback,
            resolvedIsLive: signal(live),
            effectiveStartTime: signal(42),
            showCaptions: signal(false),
            fullscreenSurface: surface,
        };
        const move = createAndroidAudioMove(host);
        return { open, move, resolvedPlayback, host, state, back };
    };
    beforeEach(() => (shell.__tvShell = {}));
    afterEach(() => delete shell.__tvShell);

    it('continues in the native player, once per tune', () => {
        const { open, move, resolvedPlayback } = setup(true);
        expect(move(5)).toBe(true);
        expect(open.mock.calls[0].slice(1, 3)).toEqual([true, 0]);
        expect(move(5)).toBe(false);
        resolvedPlayback.set(playback('http://tv.example/2.ts'));
        expect(move(5)).toBe(true);
    });

    it('takes the position of a film along', () => {
        const { open, move } = setup(false);
        move(125);
        expect(open.mock.calls[0].slice(1, 3)).toEqual([false, 125]);
    });

    it('leaves other platforms to their notice', () => {
        delete shell.__tvShell;
        const { open, move } = setup(true);
        expect(move(5)).toBe(false);
        expect(open).not.toHaveBeenCalled();
    });

    it('starts films natively at their position and leaves the page player after', () => {
        vi.useFakeTimers();
        const { open, host, state, back } = setup(false);
        TestBed.runInInjectionContext(() => bindAndroidTvAutoPlayback(host));
        TestBed.tick();
        expect(open.mock.calls[0].slice(1, 3)).toEqual([false, 42]);
        state.suspended.set(true);
        state.pending.set(true);
        TestBed.tick();
        vi.advanceTimersByTime(5000);
        expect(back).not.toHaveBeenCalled();
        state.pending.set(false);
        TestBed.tick();
        vi.advanceTimersByTime(1000);
        expect(back).toHaveBeenCalledTimes(1);
        vi.useRealTimers();
    });

    it('opens live TV natively for fullscreen and for the channel tuned there', () => {
        document.documentElement.classList.add('tv-shell');
        const { open, host, state, resolvedPlayback } = setup(true);
        const returnToWeb = vi.fn();
        TestBed.runInInjectionContext(() =>
            bindAndroidTvAutoPlayback({
                ...host,
                recoveryActions: { returnToWeb },
            })
        );
        TestBed.tick();
        expect(open).not.toHaveBeenCalled();
        const exit = vi.fn(async () => undefined);
        Object.assign(document, { exitFullscreen: exit });
        Object.defineProperty(document, 'fullscreenElement', {
            configurable: true,
            value: host.fullscreenSurface,
        });
        document.dispatchEvent(new Event('fullscreenchange'));
        expect(open).toHaveBeenCalledTimes(1);
        expect(exit).toHaveBeenCalledTimes(1);

        const zap = (stay: boolean) =>
            window.dispatchEvent(
                new CustomEvent('iptvnator:android-live-zap', {
                    detail: { stay },
                })
            );
        zap(false);
        TestBed.tick();
        expect(open).toHaveBeenCalledTimes(1);
        resolvedPlayback.set(playback('http://tv.example/2.ts'));
        TestBed.tick();
        expect(open).toHaveBeenCalledTimes(2);
        // Chosen in the page later on: a preview again.
        resolvedPlayback.set(playback('http://tv.example/3.ts'));
        TestBed.tick();
        expect(open).toHaveBeenCalledTimes(2);
        zap(true);
        expect(open).toHaveBeenCalledTimes(3);

        // Back without another channel: the preview goes on by itself.
        vi.useFakeTimers();
        state.suspended.set(true);
        TestBed.tick();
        vi.advanceTimersByTime(1000);
        expect(returnToWeb).toHaveBeenCalledTimes(1);
        state.suspended.set(false);
        vi.useRealTimers();

        // What the native player cannot play stays in the page.
        state.failed.set(true);
        TestBed.tick();
        document.dispatchEvent(new Event('fullscreenchange'));
        expect(open).toHaveBeenCalledTimes(3);
        Reflect.deleteProperty(document, 'fullscreenElement');
        document.documentElement.classList.remove('tv-shell');
    });

    it('keeps the choice of players open after a failure, and live TV in the page', () => {
        vi.useFakeTimers();
        const film = setup(false);
        const live = setup(true);
        TestBed.runInInjectionContext(() => {
            bindAndroidTvAutoPlayback(film.host);
            bindAndroidTvAutoPlayback(live.host);
        });
        film.state.suspended.set(true);
        film.state.failed.set(true);
        TestBed.tick();
        vi.advanceTimersByTime(5000);
        expect(film.back).not.toHaveBeenCalled();
        expect(live.open).not.toHaveBeenCalled();
        vi.useRealTimers();
    });
});
