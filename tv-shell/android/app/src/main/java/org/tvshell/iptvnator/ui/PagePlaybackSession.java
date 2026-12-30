package org.tvshell.iptvnator.ui;

import android.content.Context;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;

/**
 * Tells the system whether the page plays or is paused, so that a smart home can read it over ADB
 * (`dumpsys media_session`). It carries no title and takes no media keys: the page handles those.
 */
final class PagePlaybackSession {
    private MediaSession session;

    void set(Context context, boolean playing) {
        if (session == null) {
            if (!playing) return;
            session = new MediaSession(context, "page");
        }
        session.setPlaybackState(new PlaybackState.Builder()
            .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                PlaybackState.PLAYBACK_POSITION_UNKNOWN, playing ? 1f : 0f)
            .build());
    }

    /** Another player has its own session; two of one app could not be told apart. */
    void release() {
        if (session == null) return;
        session.release();
        session = null;
    }
}
