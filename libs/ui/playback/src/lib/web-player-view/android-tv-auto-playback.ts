import { effect, InjectionToken, untracked, type Signal } from '@angular/core';
import type { ResolvedPortalPlayback } from '@iptvnator/shared/interfaces';
import type { AndroidTvPlayback } from './android-tv-playback';

/** Moves a silent playback to Android's own player; false when it stays. */
export type AndroidAudioMove = (position: number) => boolean;

export const WEB_PLAYER_ANDROID_AUDIO_MOVE =
    new InjectionToken<AndroidAudioMove>('WEB_PLAYER_ANDROID_AUDIO_MOVE');

export interface AndroidAudioMoveHost {
    readonly androidPlayback: Pick<
        AndroidTvPlayback,
        'canOpen' | 'open' | 'suspended' | 'pending' | 'failed' | 'unavailable'
    >;
    readonly resolvedPlayback: Signal<ResolvedPortalPlayback>;
    readonly resolvedIsLive: Signal<boolean>;
    readonly effectiveStartTime: Signal<number>;
    readonly showCaptions: Signal<boolean>;
    readonly fullscreenSurface: HTMLElement;
}

/** Played natively before: coming back from there must not send one away again. */
const moved = new WeakSet<ResolvedPortalPlayback>();

/**
 * The TV shell's page cannot decode Dolby and DTS sound, its native player
 * can. On a TV nobody wants to pick a player for that, so the switch happens
 * on its own, once per tune.
 */
export function createAndroidAudioMove(
    host: AndroidAudioMoveHost
): AndroidAudioMove {
    return (position) => {
        const playback = host.resolvedPlayback();
        if (
            !('__tvShell' in globalThis) ||
            moved.has(playback) ||
            !host.androidPlayback.canOpen(playback)
        )
            return false;
        moved.add(playback);
        const live = host.resolvedIsLive();
        host.androidPlayback.open(
            playback,
            live,
            live ? 0 : position,
            host.showCaptions(),
            host.fullscreenSurface
        );
        return true;
    };
}

/** Leaves the host time to go on with the next episode by itself. */
const LEAVE_AFTER_MS = 700;
const REFOCUS_AFTER_MS = 400;

/**
 * Films and episodes start in the native player on a TV: the Fire TV page
 * keeps its video at the inline size, or black, once it goes fullscreen.
 * Leaving the native player leaves the empty player of the page as well.
 * Must run in an injection context.
 */
export function bindAndroidTvAutoPlayback(host: AndroidAudioMoveHost): void {
    const move = createAndroidAudioMove(host);
    const { androidPlayback: native } = host;
    let opened: ResolvedPortalPlayback | null = null;
    effect(() => {
        const playback = host.resolvedPlayback();
        if (host.resolvedIsLive() || !native.canOpen(playback)) return;
        untracked(() => {
            if (move(host.effectiveStartTime())) opened = playback;
        });
    });
    effect((onCleanup) => {
        if (
            host.resolvedPlayback() !== opened ||
            !native.suspended() ||
            native.pending() ||
            native.failed() ||
            native.unavailable()
        )
            return;
        const timer = setTimeout(() => {
            opened = null;
            // The portal player closes itself; other hosts keep their view.
            host.fullscreenSurface
                .closest('.player-shell')
                ?.querySelector<HTMLElement>('.player-shell__close')
                ?.click();
            // The button that started the film, not the search field on top.
            setTimeout(
                () =>
                    document
                        .querySelector<HTMLElement>(
                            '[data-testid$="-primary-action"]'
                        )
                        ?.focus(),
                REFOCUS_AFTER_MS
            );
        }, LEAVE_AFTER_MS);
        onCleanup(() => clearTimeout(timer));
    });
}
