import {
    DestroyRef,
    effect,
    inject,
    InjectionToken,
    untracked,
    type Signal,
} from '@angular/core';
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
    readonly recoveryActions?: { returnToWeb(): void };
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

/** How long a tuned channel may take to arrive and still open natively. */
const ZAP_MS = 10_000;
/** Outlives the component: some hosts rebuild the player for every channel. */
let zappedFrom: { url?: string; until: number } | null = null;

/**
 * Live TV previews in the page, where the picture is inline. Fullscreen has
 * the same fault as films had: the TV's page keeps the video at its inline
 * size in the corner. So fullscreen opens the native player; Back returns to
 * the preview and Up and Down change the channel there.
 */
function bindAndroidTvLive(host: AndroidAudioMoveHost): void {
    if (
        !('__tvShell' in globalThis) ||
        !document.documentElement.classList.contains('tv-shell')
    )
        return;
    const { androidPlayback: native } = host;
    const failed = new WeakSet<ResolvedPortalPlayback>();
    let opened: ResolvedPortalPlayback | null = null;
    const open = (): boolean => {
        const playback = host.resolvedPlayback();
        if (
            !host.resolvedIsLive() ||
            native.suspended() ||
            failed.has(playback) ||
            !native.canOpen(playback)
        )
            return false;
        opened = playback;
        // Its sound needs no second move.
        moved.add(playback);
        native.open(
            playback,
            true,
            0,
            host.showCaptions(),
            host.fullscreenSurface
        );
        return true;
    };
    const fullscreen = () => {
        const element = document.fullscreenElement;
        if (
            element &&
            (element.contains(host.fullscreenSurface) ||
                host.fullscreenSurface.contains(element)) &&
            open()
        )
            void document.exitFullscreen().catch(() => undefined);
    };
    const zap = (event: Event) => {
        if (!host.resolvedIsLive()) return;
        if ((event as CustomEvent<{ stay?: boolean }>).detail?.stay) {
            zappedFrom = null;
            open();
        } else
            zappedFrom = {
                url: host.resolvedPlayback().streamUrl,
                until: Date.now() + ZAP_MS,
            };
    };
    document.addEventListener('fullscreenchange', fullscreen);
    window.addEventListener('iptvnator:android-live-zap', zap);
    inject(DestroyRef).onDestroy(() => {
        document.removeEventListener('fullscreenchange', fullscreen);
        window.removeEventListener('iptvnator:android-live-zap', zap);
    });
    effect(() => {
        const playback = host.resolvedPlayback();
        if (native.failed()) failed.add(playback);
        if (!zappedFrom || playback.streamUrl === zappedFrom.url) return;
        const inTime = Date.now() < zappedFrom.until;
        untracked(() => {
            if (!inTime || open()) zappedFrom = null;
        });
    });
    // Back from there: the preview goes on, with the remote on its channel.
    effect((onCleanup) => {
        const playback = host.resolvedPlayback();
        const back =
            native.suspended() &&
            !native.pending() &&
            !native.failed() &&
            !native.unavailable();
        if (!back || opened !== playback) return;
        const timer = setTimeout(() => {
            if (zappedFrom) return;
            opened = null;
            host.recoveryActions?.returnToWeb();
            (
                globalThis as { __tvShell?: { focusPlaying?: () => void } }
            ).__tvShell?.focusPlaying?.();
        }, PREVIEW_AFTER_MS);
        onCleanup(() => clearTimeout(timer));
    });
}

/** A channel change asked for over there arrives right after the result. */
const PREVIEW_AFTER_MS = 300;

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
    bindAndroidTvLive(host);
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
